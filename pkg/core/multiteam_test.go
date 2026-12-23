package core_test

import (
	"context"
	"slices"
	"strings"
	"testing"

	"github.com/kenissonmelo/keninduty/pkg/core"
)

func twoTeams(r *rig, rules ...core.Rule) {
	old, err := r.store.Config(context.Background(), 1)
	if err != nil {
		r.t.Fatal(err)
	}
	err = r.store.PutConfig(context.Background(), 1, core.Config{
		Version: old.Version,
		People:  []core.Person{{ID: "a", Name: "Ana", Phone: "+5511900000001"}, {ID: "b", Name: "Bia", Phone: "+5511900000002"}},
		Teams:   []core.Team{{Name: "infra", Members: []string{"a"}}, {Name: "db", Members: []string{"b"}}},
		Rules:   rules,
	})
	if err != nil {
		r.t.Fatal(err)
	}
}

func byTeam(r *rig) map[string]core.Incident {
	list, err := r.store.List(context.Background(), 1, 10)
	if err != nil {
		r.t.Fatal(err)
	}
	out := map[string]core.Incident{}
	for _, in := range list {
		out[in.Team] = in
	}
	if len(out) != len(list) {
		r.t.Fatalf("a team has two incidents: %d of %d", len(out), len(list))
	}
	return out
}

func TestOneAlertCallsEveryTeamOfItsLabel(t *testing.T) {
	r := newRig(t)
	e := r.engine()
	twoTeams(r)
	a := firing("1", "infra, db")
	r.handle(e, a)
	r.handle(e, a) // sent again
	r.tick(e)
	got := byTeam(r)
	to := slices.Clone(r.calls.to)
	slices.Sort(to)
	if len(got) != 2 || !slices.Equal(to, []string{"+5511900000001", "+5511900000002"}) {
		t.Fatal(got, to)
	}
	for _, x := range r.calls.twiml {
		if strings.Contains(x, "infra, db") {
			t.Fatal("each call names only its own team: ", x)
		}
	}
	r.handle(e, resolved(a))
	for team, in := range byTeam(r) {
		if in.State != core.StateResolved {
			t.Error(team, in.State)
		}
	}
}

func TestRuleCanCallSeveralTeams(t *testing.T) {
	r := newRig(t)
	e := r.engine()
	twoTeams(r, core.Rule{Alert: "n1", Team: "infra,db", Call: true})
	r.handle(e, firing("1", "infra"))
	if got := byTeam(r); len(got) != 2 || len(got["db"].Chain) != 1 {
		t.Fatal(got)
	}
}
