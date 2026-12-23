package core

import (
	"cmp"
	"slices"
	"time"
)

// Kinds of scheduled periods.
const (
	KindOnCall     = "oncall"     // these people are on stand-by for the team
	KindAbsence    = "absence"    // the person cannot be called
	KindNoCoverage = "nocoverage" // nobody is called
)

// Where a chain came from.
const (
	FromRotation = "rotation"
	FromSchedule = "schedule"
	Uncovered    = "uncovered"
)

// Shift is one scheduled period, from Start up to but not including End. An
// empty Team applies to every team.
type Shift struct {
	ID       string    `json:"id"`
	Kind     string    `json:"kind"`
	Team     string    `json:"team"`
	PersonID string    `json:"personId"`
	Order    int       `json:"order"`
	Start    time.Time `json:"start"`
	End      time.Time `json:"end"`
	Note     string    `json:"note,omitempty"`
}

func (s Shift) covers(team string, at time.Time) bool {
	return (s.Team == "" || s.Team == team) && !at.Before(s.Start) && at.Before(s.End)
}

// Chain is the escalation order of a team at a moment. Stand-by periods replace
// the rotation, absent people are skipped, and an uncovered period calls nobody.
func (c Config) Chain(t Team, at time.Time) ([]string, string) {
	absent := map[string]bool{}
	var standby []Shift
	for _, s := range c.Shifts {
		if !s.covers(t.Name, at) {
			continue
		}
		switch s.Kind {
		case KindNoCoverage:
			return nil, Uncovered
		case KindAbsence:
			absent[s.PersonID] = true
		case KindOnCall:
			standby = append(standby, s)
		}
	}
	slices.SortStableFunc(standby, func(a, b Shift) int { return cmp.Compare(a.Order, b.Order) })
	var chain []string
	add := func(id string) {
		if id != "" && !absent[id] && !slices.Contains(chain, id) {
			chain = append(chain, id)
		}
	}
	for _, s := range standby {
		add(s.PersonID)
	}
	if len(chain) > 0 {
		return chain, FromSchedule
	}
	for i := range t.Members {
		add(t.OnCall(at, i))
	}
	return chain, FromRotation
}

// Segment is a stretch of time with the same escalation order.
type Segment struct {
	From   time.Time
	To     time.Time
	Chain  []string
	Source string
}

// Segments splits [from, to) wherever the chain of a team changes.
func (c Config) Segments(t Team, from, to time.Time) []Segment {
	cuts := []time.Time{from, to}
	inside := func(at time.Time) {
		if at.After(from) && at.Before(to) {
			cuts = append(cuts, at)
		}
	}
	for _, s := range c.Shifts {
		if s.Team == "" || s.Team == t.Name {
			inside(s.Start)
			inside(s.End)
		}
	}
	if t.RotationHours > 0 && t.RotationHours <= MaxRotationHours {
		period := time.Duration(t.RotationHours) * time.Hour
		past := from.Sub(t.RotationStart) % period
		if past < 0 {
			past += period
		}
		for at := from.Add(period - past); at.Before(to); at = at.Add(period) {
			inside(at)
		}
	}
	slices.SortFunc(cuts, time.Time.Compare)
	var out []Segment
	for i := 0; i+1 < len(cuts); i++ {
		if !cuts[i].Before(cuts[i+1]) {
			continue
		}
		chain, source := c.Chain(t, cuts[i])
		if n := len(out); n > 0 && out[n-1].Source == source && slices.Equal(out[n-1].Chain, chain) {
			out[n-1].To = cuts[i+1]
			continue
		}
		out = append(out, Segment{From: cuts[i], To: cuts[i+1], Chain: chain, Source: source})
	}
	return out
}
