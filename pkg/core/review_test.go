package core_test

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/kenissonmelo/keninduty/pkg/core"
)

type flakyStore struct {
	core.Store
	failTeam string
}

func (f *flakyStore) Open(ctx context.Context, in core.Incident, keys []string, now, expire time.Time) (bool, error) {
	if in.Team == f.failTeam {
		f.failTeam = ""
		return false, errors.New("disk full")
	}
	return f.Store.Open(ctx, in, keys, now, expire)
}

func (r *rig) list() []core.Incident {
	l, err := r.store.List(context.Background(), 1, 50)
	if err != nil {
		r.t.Fatal(err)
	}
	return l
}

func (r *rig) config(fn func(*core.Config)) {
	c, err := r.store.Config(context.Background(), 1)
	if err != nil {
		r.t.Fatal(err)
	}
	fn(&c)
	if err := r.store.PutConfig(context.Background(), 1, c); err != nil {
		r.t.Fatal(err)
	}
}

func oneMember(c *core.Config) { c.Teams[0].Members = []string{"a"} }

func TestStorageErrorDoesNotLoseAlerts(t *testing.T) {
	r := newRig(t)
	e := core.NewEngine(&flakyStore{Store: r.store, failTeam: "other"}, r.calls, r.opts)
	batch := []core.Alert{firing("1", "infra"), firing("2", "other"), firing("3", "third")}
	if e.Handle(context.Background(), 1, batch) == nil {
		t.Fatal("want error")
	}
	if err := e.Handle(context.Background(), 1, batch); err != nil {
		t.Fatal(err)
	}
	if n := len(r.list()); n != 3 {
		t.Fatalf("incidents %d", n)
	}
}

func TestShutdownDuringCallKeepsSID(t *testing.T) {
	r := newRig(t)
	ctx, cancel := context.WithCancel(context.Background())
	r.calls.onCall = func(c context.Context) error { cancel(); return c.Err() }
	e := r.engine()
	r.handle(e, firing("1", "infra"))
	_ = e.Tick(ctx)
	if got := r.only().CallSID; got != "CA1" {
		t.Fatalf("sid %q state %s", got, r.only().State)
	}
}

func TestProviderErrorDoesNotUseUpThePerson(t *testing.T) {
	r := newRig(t)
	r.config(oneMember)
	r.calls.err = errors.New("twilio: http 503")
	e := r.engine()
	r.handle(e, firing("1", "infra"))
	r.tick(e)
	if r.only().State != core.StatePending {
		t.Fatal(r.only().State)
	}
	r.calls.err = nil
	r.now = r.now.Add(time.Hour)
	r.tick(e)
	if r.only().State != core.StateCalling {
		t.Fatal(r.only().State)
	}
}

func TestPermanentProviderErrorEndsFailed(t *testing.T) {
	r := newRig(t)
	r.calls.err = errors.New("twilio: http 401")
	e := r.engine()
	r.handle(e, firing("1", "infra"))
	for i := 0; i < 20; i++ {
		r.tick(e)
		r.now = r.now.Add(time.Hour)
	}
	if r.only().State != core.StateFailed || r.calls.count() != 5 {
		t.Fatalf("%s after %d", r.only().State, r.calls.count())
	}
}

type brokenAcks struct{}

func (brokenAcks) Acked(context.Context, string) (bool, error) { return false, errors.New("sync down") }

func TestAckOutageStillEscalates(t *testing.T) {
	r := newRig(t)
	r.opts.AckURL, r.opts.Acks = "https://x/ack", brokenAcks{}
	r.calls.status = core.CallStatus{State: "no-answer"}
	e := r.engine()
	r.handle(e, firing("1", "infra"))
	r.tick(e)
	_ = e.Tick(context.Background())
	if r.only().State != core.StatePending {
		t.Fatal(r.only().State)
	}
}

func TestVoiceStepHasDeadline(t *testing.T) {
	r := newRig(t)
	deadline := false
	r.opts.Speak = func(ctx context.Context, _, _ string) (string, error) {
		_, deadline = ctx.Deadline()
		return "", errors.New("slow")
	}
	e := r.engine()
	r.handle(e, firing("1", "infra"))
	r.tick(e)
	if !deadline {
		t.Fatal("no deadline")
	}
}

func TestResolveClosesOlderFiringOfSameAlert(t *testing.T) {
	r := newRig(t)
	e := r.engine()
	old := firing("1", "infra")
	again := old
	again.StartsAt = old.StartsAt.Add(time.Minute)
	r.handle(e, old)
	r.handle(e, again)
	r.handle(e, resolved(again))
	for _, in := range r.list() {
		if in.State != core.StateResolved {
			t.Fatal(in.State)
		}
	}
}

func TestEscalationOrderIsFixedAtOpen(t *testing.T) {
	r := newRig(t)
	r.config(func(c *core.Config) { c.Teams[0].RotationHours, c.Teams[0].RotationStart = 1, r.now })
	r.calls.status = core.CallStatus{State: "busy"}
	e := r.engine()
	r.handle(e, firing("1", "infra"))
	r.tick(e)
	r.tick(e)
	r.now = r.now.Add(time.Hour)
	r.tick(e)
	if len(r.calls.to) != 2 || r.calls.to[0] == r.calls.to[1] {
		t.Fatal(r.calls.to)
	}
}

func TestBlockedPrefixTriesTheNextPerson(t *testing.T) {
	r := newRig(t)
	r.opts.AllowedPrefixes = []string{"+1"}
	e := r.engine()
	r.handle(e, firing("1", "infra"))
	r.tick(e)
	r.now = r.now.Add(time.Hour)
	r.tick(e)
	if len(r.calls.to) != 1 || r.calls.to[0] != "+15550000002" {
		t.Fatal(r.calls.to, r.only().State)
	}
}

func TestResendKeepsDedupeAliveThroughPurge(t *testing.T) {
	r := newRig(t)
	e := r.engine()
	r.handle(e, firing("1", "infra"))
	r.tick(e)
	r.now = r.now.Add(48 * time.Hour)
	r.handle(e, firing("1", "infra")) // repeat interval
	if err := r.store.Purge(context.Background(), 1, r.now.Add(-24*time.Hour)); err != nil {
		t.Fatal(err)
	}
	r.handle(e, firing("1", "infra"))
	for _, in := range r.list() {
		if in.State == core.StatePending {
			t.Fatal("same firing opened a new incident")
		}
	}
}

func TestHugeRotationDoesNotPanic(t *testing.T) {
	team := core.Team{Members: []string{"a"}, RotationHours: 1 << 51}
	if team.OnCall(time.Now(), 0) != "a" {
		t.Fatal("wrong person")
	}
}

func TestConfigRejectsStaleWrite(t *testing.T) {
	r := newRig(t)
	stale, _ := r.store.Config(context.Background(), 1)
	r.config(oneMember)
	if err := r.store.PutConfig(context.Background(), 1, stale); !errors.Is(err, core.ErrConflict) {
		t.Fatal(err)
	}
}
