package core

import (
	"slices"
	"testing"
	"time"
)

var (
	base = time.Date(2026, 12, 24, 0, 0, 0, 0, time.UTC)
	team = Team{Name: "infra", Members: []string{"ana", "bruno"}}
)

func shift(kind, teamName, person string, fromHour, toHour, order int) Shift {
	return Shift{Kind: kind, Team: teamName, PersonID: person, Order: order,
		Start: base.Add(time.Duration(fromHour) * time.Hour), End: base.Add(time.Duration(toHour) * time.Hour)}
}

func TestChain(t *testing.T) {
	for name, tc := range map[string]struct {
		shifts []Shift
		hour   int
		want   []string
		source string
	}{
		"rotation when nothing is scheduled": {nil, 1, []string{"ana", "bruno"}, FromRotation},
		"stand-by replaces the rotation in its order": {
			[]Shift{shift(KindOnCall, "infra", "dan", 0, 24, 2), shift(KindOnCall, "infra", "carla", 0, 24, 1)}, 1,
			[]string{"carla", "dan"}, FromSchedule},
		"a window ends exactly at End": {[]Shift{shift(KindOnCall, "infra", "carla", 0, 8, 1)}, 8, []string{"ana", "bruno"}, FromRotation},
		"other team is not affected":   {[]Shift{shift(KindOnCall, "db", "carla", 0, 24, 1)}, 1, []string{"ana", "bruno"}, FromRotation},
		"absent people are skipped":    {[]Shift{shift(KindAbsence, "", "ana", 0, 24, 0)}, 1, []string{"bruno"}, FromRotation},
		"absent stand-by falls back to the rotation": {
			[]Shift{shift(KindOnCall, "infra", "carla", 0, 24, 1), shift(KindAbsence, "", "carla", 0, 24, 0)}, 1,
			[]string{"ana", "bruno"}, FromRotation},
		"no coverage wins": {
			[]Shift{shift(KindOnCall, "infra", "carla", 0, 24, 1), shift(KindNoCoverage, "infra", "", 0, 24, 0)}, 1,
			nil, Uncovered},
		"no coverage for every team": {[]Shift{shift(KindNoCoverage, "", "", 0, 24, 0)}, 1, nil, Uncovered},
	} {
		got, source := Config{Shifts: tc.shifts}.Chain(team, base.Add(time.Duration(tc.hour)*time.Hour))
		if !slices.Equal(got, tc.want) || source != tc.source {
			t.Errorf("%s: %v %s", name, got, source)
		}
	}
}

func TestSegmentsSplitTheDayWhereSomethingChanges(t *testing.T) {
	c := Config{Shifts: []Shift{shift(KindOnCall, "infra", "carla", 18, 30, 1)}}
	got := c.Segments(team, base, base.Add(24*time.Hour))
	if len(got) != 2 || got[0].Source != FromRotation || !got[1].From.Equal(base.Add(18*time.Hour)) || got[1].Chain[0] != "carla" {
		t.Fatalf("%+v", got)
	}
	rotating := Team{Name: "infra", Members: []string{"ana", "bruno"}, RotationHours: 12, RotationStart: base}
	got = Config{}.Segments(rotating, base, base.Add(24*time.Hour))
	if len(got) != 2 || got[1].Chain[0] != "bruno" {
		t.Fatalf("%+v", got)
	}
}
