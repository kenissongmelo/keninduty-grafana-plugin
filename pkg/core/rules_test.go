package core_test

import (
	"testing"
	"time"

	"github.com/kenissonmelo/keninduty/pkg/core"
)

func TestRuleFor(t *testing.T) {
	c := core.Config{Rules: []core.Rule{
		{Call: false},
		{Severity: "critical", Call: true},
		{Alert: "Disk full", Call: false},
		{Alert: "API down", Team: "backend", Call: true},
	}}
	for name, tc := range map[string]struct {
		alert core.Alert
		call  bool
		team  string
	}{
		"catch all":                {core.Alert{Name: "x", Team: "infra"}, false, "infra"},
		"severity beats catch all": {core.Alert{Name: "x", Team: "infra", Severity: "critical"}, true, "infra"},
		"name beats severity":      {core.Alert{Name: "Disk full", Team: "infra", Severity: "critical"}, false, "infra"},
		"rule sends to a team":     {core.Alert{Name: "API down", Team: "infra"}, true, "backend"},
	} {
		if call, team := c.Route(tc.alert); call != tc.call || team != tc.team {
			t.Errorf("%s: %v %s", name, call, team)
		}
	}
	if call, team := (core.Config{}).Route(core.Alert{Team: "infra"}); !call || team != "infra" {
		t.Error("without rules every alert calls its team")
	}
}

func TestMutedAlertIsRecordedAndNeverCalled(t *testing.T) {
	r := newRig(t)
	r.config(func(c *core.Config) { c.Rules = []core.Rule{{Alert: "n1", Call: false}} })
	e := r.engine()
	r.handle(e, firing("1", "infra"))
	r.tick(e)
	in := r.only()
	if in.State != core.StateMuted || r.calls.count() != 0 || len(in.Calls) != 0 {
		t.Fatal(in.State, r.calls.count(), in.Calls)
	}
	r.handle(e, resolved(firing("1", "infra")))
	if r.only().State != core.StateResolved {
		t.Fatal(r.only().State)
	}
}

func TestEveryCallIsKeptWithItsResult(t *testing.T) {
	r := newRig(t)
	r.teams(2)
	r.config(func(c *core.Config) { c.Teams[0].Members = []string{"a", "b"} })
	r.calls.status = core.CallStatus{State: "busy"}
	e := r.engine()
	r.handle(e, firing("1", "ta"))
	r.tick(e)
	r.tick(e)
	r.now = r.now.Add(time.Minute)
	r.calls.status = core.CallStatus{State: "completed", AnsweredBy: "human"}
	r.tick(e)
	r.tick(e)
	calls := r.only().Calls
	if len(calls) != 2 || calls[0].Person != "a" || calls[0].Result != "call busy" || calls[1].Person != "b" || calls[1].Result != core.CallAnswered {
		t.Fatalf("%+v", calls)
	}
}
