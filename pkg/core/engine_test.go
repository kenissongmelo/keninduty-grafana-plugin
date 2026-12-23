package core_test

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/kenissonmelo/keninduty/pkg/core"
	"github.com/kenissonmelo/keninduty/pkg/core/message"
	"github.com/kenissonmelo/keninduty/pkg/core/store"
	"github.com/kenissonmelo/keninduty/pkg/core/store/storetest"
)

type fakeCalls struct {
	mu     sync.Mutex
	to     []string
	twiml  []string
	status core.CallStatus
	err    error
	onCall func(context.Context) error
}

func (f *fakeCalls) Call(ctx context.Context, to, twiml string) (string, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	if f.onCall != nil {
		if err := f.onCall(ctx); err != nil {
			return "", err
		}
	}
	f.to, f.twiml = append(f.to, to), append(f.twiml, twiml)
	if f.err != nil {
		return "", f.err
	}
	return "CA1", nil
}
func (f *fakeCalls) Status(context.Context, string) (core.CallStatus, error) { return f.status, nil }
func (f *fakeCalls) count() int                                              { f.mu.Lock(); defer f.mu.Unlock(); return len(f.to) }

type fakeAcks struct{ ok bool }

func (f *fakeAcks) Acked(context.Context, string) (bool, error) { return f.ok, nil }

type rig struct {
	t     *testing.T
	store *store.SQL
	calls *fakeCalls
	now   time.Time
	opts  core.Options
}

func newRig(t *testing.T) *rig {
	s, err := storetest.Open(os.Getenv("KENINDUTY_TEST_POSTGRES"), filepath.Join(t.TempDir(), "k.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = s.Close() })
	r := &rig{t: t, store: s, calls: &fakeCalls{}, now: time.Date(2026, 1, 5, 12, 0, 0, 0, time.UTC)}
	r.opts = core.Options{Org: 1, DailyLimit: 50, Now: func() time.Time { return r.now }}
	err = s.PutConfig(context.Background(), 1, core.Config{
		People: []core.Person{{ID: "a", Name: "Ana", Phone: "+5511999990001", Language: "pt-BR"}, {ID: "b", Name: "Bo", Phone: "+15550000002", Language: "en-US"}},
		Teams:  []core.Team{{Name: "infra", Members: []string{"a", "b"}}},
	})
	if err != nil {
		t.Fatal(err)
	}
	return r
}

func (r *rig) engine() *core.Engine {
	o := r.opts
	o.Render = message.Render
	o.TwiML = func(lang, text, audio, ack string) (string, error) {
		return message.TwiML(message.Call{Lang: lang, Text: text, AudioURL: audio, AckURL: ack})
	}
	return core.NewEngine(r.store, r.calls, o)
}

func (r *rig) handle(e *core.Engine, alerts ...core.Alert) {
	if err := e.Handle(context.Background(), 1, alerts); err != nil {
		r.t.Fatal(err)
	}
}

func (r *rig) tick(e *core.Engine) {
	if err := e.Tick(context.Background()); err != nil {
		r.t.Fatal(err)
	}
}

func (r *rig) only() core.Incident {
	l, err := r.store.List(context.Background(), 1, 10)
	if err != nil || len(l) != 1 {
		r.t.Fatalf("want one incident, got %d %v", len(l), err)
	}
	return l[0]
}

func firing(fp, team string) core.Alert {
	return core.Alert{Fingerprint: fp, Team: team, Name: "n" + fp, Status: core.Firing, Source: "grafana", StartsAt: time.Unix(100, 0)}
}

func resolved(a core.Alert) core.Alert { a.Status = core.Resolved; return a }

func TestSameAlertTwiceCallsOnce(t *testing.T) {
	r := newRig(t)
	e := r.engine()
	r.handle(e, firing("1", "infra"))
	r.tick(e)
	r.handle(e, firing("1", "infra"))
	r.tick(e)
	if r.calls.count() != 1 {
		t.Fatalf("calls %d", r.calls.count())
	}
}

func TestTwoReplicasConcurrentCallOnce(t *testing.T) {
	r := newRig(t)
	var wg sync.WaitGroup
	for i := 0; i < 10; i++ {
		e := r.engine()
		wg.Add(1)
		go func() {
			defer wg.Done()
			_ = e.Handle(context.Background(), 1, []core.Alert{firing("1", "infra")})
			_ = e.Tick(context.Background())
		}()
	}
	wg.Wait()
	if r.calls.count() != 1 {
		t.Fatalf("calls %d", r.calls.count())
	}
}

func TestResolvedNeverCalls(t *testing.T) {
	r := newRig(t)
	e := r.engine()
	r.handle(e, resolved(firing("9", "infra")))
	r.tick(e)
	r.handle(e, firing("1", "infra"))
	r.handle(e, resolved(firing("1", "infra")))
	r.tick(e)
	if r.calls.count() != 0 || r.only().State != core.StateResolved {
		t.Fatalf("calls %d state %s", r.calls.count(), r.only().State)
	}
}

func TestNoTeamIsNoRoute(t *testing.T) {
	r := newRig(t)
	e := r.engine()
	r.handle(e, firing("1", ""))
	r.tick(e)
	if r.calls.count() != 0 || r.only().State != core.StateNoRoute {
		t.Fatal(r.only().State)
	}
}

func TestOnePerTeamInBatch(t *testing.T) {
	r := newRig(t)
	e := r.engine()
	r.handle(e, firing("1", "infra"), firing("2", "infra"), resolved(firing("3", "infra")))
	r.tick(e)
	if r.calls.count() != 1 || len(r.only().Alerts) != 2 {
		t.Fatalf("calls %d", r.calls.count())
	}
}

func TestPrefixBlockedAndDryRunAndLimit(t *testing.T) {
	cases := []struct {
		name  string
		mod   func(*core.Options)
		state string
	}{
		{"prefix", func(o *core.Options) { o.AllowedPrefixes = []string{"+44"} }, core.StateFailed},
		{"limit", func(o *core.Options) { o.DailyLimit = 0 }, core.StateFailed},
		{"dry", func(o *core.Options) { o.DryRun = true }, core.StateDelivered},
	}
	for _, c := range cases {
		r := newRig(t)
		c.mod(&r.opts)
		e := r.engine()
		r.handle(e, firing("1", "infra"))
		r.tick(e)
		r.now = r.now.Add(time.Hour)
		r.tick(e) // a blocked prefix moves on to the next person first
		if r.calls.count() != 0 || r.only().State != c.state {
			t.Errorf("%s: calls %d state %s", c.name, r.calls.count(), r.only().State)
		}
	}
}

func TestEscalatesToNextPersonThenFails(t *testing.T) {
	r := newRig(t)
	r.calls.status = core.CallStatus{State: "no-answer"}
	e := r.engine()
	r.handle(e, firing("1", "infra"))
	for i := 0; i < 4; i++ {
		r.tick(e) // dial
		r.tick(e) // poll
		r.now = r.now.Add(time.Hour)
	}
	if r.calls.count() != 2 || r.calls.to[0] == r.calls.to[1] || r.only().State != core.StateFailed {
		t.Fatalf("to %v state %s", r.calls.to, r.only().State)
	}
	if !strings.Contains(r.calls.twiml[1], "en-US") {
		t.Error("second call should use the second person's language")
	}
}

func TestStatusTransitions(t *testing.T) {
	cases := []struct {
		st    core.CallStatus
		state string
	}{
		{core.CallStatus{State: "completed", AnsweredBy: "human"}, core.StateDelivered},
		{core.CallStatus{State: "completed", AnsweredBy: "unknown"}, core.StateDelivered},
		{core.CallStatus{State: "completed", AnsweredBy: "machine_start"}, core.StatePending},
		{core.CallStatus{State: "busy"}, core.StatePending},
		{core.CallStatus{State: "failed"}, core.StatePending},
		{core.CallStatus{State: "canceled"}, core.StatePending},
		{core.CallStatus{State: "ringing"}, core.StateCalling},
	}
	for _, c := range cases {
		r := newRig(t)
		r.calls.status = c.st
		e := r.engine()
		r.handle(e, firing("1", "infra"))
		r.tick(e)
		r.tick(r.engine()) // a new engine resumes persisted work
		if got := r.only().State; got != c.state {
			t.Errorf("%+v: %s", c.st, got)
		}
	}
}

func TestDialErrorRecordsReason(t *testing.T) {
	r := newRig(t)
	r.calls.err = errors.New("twilio: status 401")
	e := r.engine()
	r.handle(e, firing("1", "infra"))
	r.tick(e)
	if in := r.only(); in.State != core.StatePending || !strings.Contains(in.Reason, "401") {
		t.Fatalf("%s %s", in.State, in.Reason)
	}
}

func TestStaleClaimIsRetried(t *testing.T) {
	r := newRig(t)
	e := r.engine()
	r.handle(e, firing("1", "infra"))
	in := r.only()
	in.State, in.ClaimedAt = core.StateCalling, r.now.Add(-time.Hour)
	if err := r.store.Update(context.Background(), in); err != nil {
		t.Fatal(err)
	}
	r.tick(e)
	if r.only().State != core.StatePending {
		t.Fatal(r.only().State)
	}
}

func TestAckRequiredWithPressOne(t *testing.T) {
	r := newRig(t)
	acks := &fakeAcks{}
	r.opts.AckURL, r.opts.Acks = "https://x.twil.io/ack", acks
	r.calls.status = core.CallStatus{State: "completed", AnsweredBy: "human"}
	e := r.engine()
	r.handle(e, firing("1", "infra"))
	r.tick(e)
	if !strings.Contains(r.calls.twiml[0], "<Gather") {
		t.Fatal("no gather")
	}
	r.tick(e)
	if r.only().State != core.StatePending {
		t.Fatalf("unconfirmed call should escalate, got %s", r.only().State)
	}
	acks.ok = true
	r.now = r.now.Add(time.Hour)
	r.tick(e)
	r.tick(e)
	if r.only().State != core.StateAcked {
		t.Fatal(r.only().State)
	}
}

func TestManualAckStopsCalls(t *testing.T) {
	r := newRig(t)
	e := r.engine()
	r.handle(e, firing("1", "infra"))
	if err := e.Ack(context.Background(), 1, r.only().ID, "admin"); err != nil {
		t.Fatal(err)
	}
	r.tick(e)
	if r.calls.count() != 0 || r.only().State != core.StateAcked {
		t.Fatal(r.only().State)
	}
}

func TestOrgIsolation(t *testing.T) {
	r := newRig(t)
	e := r.engine()
	r.handle(e, firing("1", "infra"))
	if l, _ := r.store.List(context.Background(), 2, 10); len(l) != 0 {
		t.Fatal("org 2 sees org 1 data")
	}
	if err := e.Ack(context.Background(), 2, r.only().ID, "x"); err == nil {
		t.Fatal("org 2 acked org 1 incident")
	}
}

func TestOnCallRotation(t *testing.T) {
	start := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	team := core.Team{Members: []string{"a", "b"}, RotationHours: 24, RotationStart: start}
	for _, c := range []struct {
		h, offset int
		want      string
	}{{0, 0, "a"}, {25, 0, "b"}, {25, 1, "a"}, {49, 0, "a"}, {-1, 0, "b"}} {
		if got := team.OnCall(start.Add(time.Duration(c.h)*time.Hour), c.offset); got != c.want {
			t.Errorf("%+v got %s", c, got)
		}
	}
}

func TestSourceWithoutStartTimeFiresAgainAfterResolve(t *testing.T) {
	r := newRig(t)
	e := r.engine()
	a := core.Alert{Fingerprint: "g", Team: "infra", Name: "g", Status: core.Firing, Source: "zabbix"}
	r.handle(e, a)
	r.handle(e, resolved(a))
	r.handle(e, a)
	if l, _ := r.store.List(context.Background(), 1, 10); len(l) != 2 {
		t.Fatalf("incidents %d", len(l))
	}
}
