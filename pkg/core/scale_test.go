package core_test

import (
	"context"
	"sync"
	"testing"
	"time"

	"github.com/kenissonmelo/keninduty/pkg/core"
)

func (r *rig) teams(n int) {
	r.config(func(c *core.Config) {
		c.People, c.Teams = nil, nil
		for i := 0; i < n; i++ {
			id := string(rune('a' + i))
			c.People = append(c.People, core.Person{ID: id, Name: id, Phone: "+551199999000" + id})
			c.Teams = append(c.Teams, core.Team{Name: "t" + id, Members: []string{id}})
		}
	})
}

func TestCallsForDifferentPeopleRunInParallel(t *testing.T) {
	r := newRig(t)
	r.teams(3)
	var wg sync.WaitGroup
	wg.Add(3)
	all := make(chan struct{})
	go func() { wg.Wait(); close(all) }()
	calls := &blockingCalls{started: &wg, release: all, t: t}
	o := r.opts
	o.Render = func(string, []core.Alert) string { return "x" }
	o.TwiML = func(string, string, string, string) (string, error) { return "<Response/>", nil }
	e := core.NewEngine(r.store, calls, o)
	r.handle(e, firing("1", "ta"), firing("2", "tb"), firing("3", "tc"))
	r.tick(e)
	if calls.timedOut {
		t.Fatal("calls were placed one after another")
	}
}

type blockingCalls struct {
	started  *sync.WaitGroup
	release  chan struct{}
	timedOut bool
	mu       sync.Mutex
	t        *testing.T
}

func (b *blockingCalls) Call(context.Context, string, string) (string, error) {
	b.started.Done()
	select {
	case <-b.release:
	case <-time.After(2 * time.Second):
		b.mu.Lock()
		b.timedOut = true
		b.mu.Unlock()
	}
	return "CA", nil
}
func (b *blockingCalls) Status(context.Context, string) (core.CallStatus, error) {
	return core.CallStatus{}, nil
}

func TestPersonOnACallIsNotCalledAgain(t *testing.T) {
	r := newRig(t)
	r.config(oneMember)
	r.calls.status = core.CallStatus{State: "in-progress"}
	e := r.engine()
	r.handle(e, firing("1", "infra"))
	r.handle(e, firing("2", "infra"))
	r.tick(e)
	r.tick(e)
	if r.calls.count() != 1 {
		t.Fatalf("calls %d", r.calls.count())
	}
	for _, in := range r.list() {
		if in.State == core.StatePending && in.Attempts != 0 {
			t.Fatal("waiting must not use up an attempt")
		}
	}
	r.calls.status = core.CallStatus{State: "completed", AnsweredBy: "human"}
	r.tick(e)
	r.tick(e)
	if r.calls.count() != 2 {
		t.Fatalf("calls %d", r.calls.count())
	}
}

func TestResolveReachesIncidentsBeyondTheRecentOnes(t *testing.T) {
	r := newRig(t)
	e := r.engine()
	old := firing("old", "infra")
	r.handle(e, old)
	for i := 0; i < 520; i++ {
		r.now = r.now.Add(time.Second)
		r.handle(e, firing("x"+time.Duration(i).String(), "infra"))
	}
	r.handle(e, resolved(old))
	all, _ := r.store.Between(context.Background(), 1, time.Time{}, r.now.Add(time.Hour))
	for _, in := range all {
		if in.Alerts[0].Fingerprint == "old" && in.State != core.StateResolved {
			t.Fatal(in.State)
		}
	}
}
