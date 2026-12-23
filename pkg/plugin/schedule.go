package plugin

import (
	"errors"
	"net/http"
	"slices"
	"strings"
	"time"

	"github.com/kenissonmelo/keninduty/pkg/core"
)

const (
	maxShifts      = 2000
	maxShiftLength = 2 * 366 * 24 * time.Hour
)

// keepShifts preserves the schedule when a save does not mention it, dropping
// periods of people or teams that no longer exist. Send [] to clear it.
func keepShifts(c *core.Config, old core.Config) {
	if c.Rules == nil {
		c.Rules = []core.Rule{}
		for _, r := range old.Rules {
			// Teams that no longer exist leave the rule; without any left, it goes.
			left := slices.DeleteFunc(core.TeamNames(r.Team), func(name string) bool {
				_, ok := c.Team(name)
				return !ok
			})
			if r.Team == "" || len(left) > 0 {
				r.Team = strings.Join(left, ",")
				c.Rules = append(c.Rules, r)
			}
		}
	}
	if c.Shifts != nil {
		return
	}
	c.Shifts = []core.Shift{}
	for _, s := range old.Shifts {
		_, person := c.Person(s.PersonID)
		_, team := c.Team(s.Team)
		if (s.PersonID == "" || person) && (s.Team == "" || team) {
			c.Shifts = append(c.Shifts, s)
		}
	}
}

func validateShifts(c *core.Config, people, teams map[string]bool) error {
	if len(c.Rules) > maxShifts {
		return errors.New("too many alert rules")
	}
	seen := map[string]bool{}
	for _, r := range c.Rules {
		key := r.Alert + "\x00" + r.Severity
		if seen[key] {
			return errors.New("two rules for the same alert")
		}
		seen[key] = true
		if slices.ContainsFunc(core.TeamNames(r.Team), func(name string) bool { return !teams[name] }) {
			return errors.New("a rule points to a team that does not exist")
		}
		if len(r.Alert) > 200 || len(r.Severity) > 50 {
			return errors.New("a rule is too long")
		}
	}
	if len(c.Shifts) > maxShifts {
		return errors.New("too many scheduled periods: remove old ones")
	}
	ids := map[string]bool{}
	for _, s := range c.Shifts {
		switch {
		case s.ID == "" || ids[s.ID]:
			return errors.New("every period needs a unique id")
		case s.Kind != core.KindOnCall && s.Kind != core.KindAbsence && s.Kind != core.KindNoCoverage:
			return errors.New("unknown kind of period")
		case s.Team != "" && !teams[s.Team] || s.Team == "" && s.Kind == core.KindOnCall:
			return errors.New("a period points to a team that does not exist")
		case s.PersonID != "" && !people[s.PersonID] || s.PersonID == "" && s.Kind != core.KindNoCoverage:
			return errors.New("a period needs a registered person")
		case !s.End.After(s.Start) || s.End.Sub(s.Start) > maxShiftLength:
			return errors.New("a period must end after it starts and last at most two years")
		case len(s.Note) > 200:
			return errors.New("notes have at most 200 characters")
		}
		ids[s.ID] = true
	}
	return nil
}

func names(c core.Config, ids []string) []string {
	out := []string{}
	for _, id := range ids {
		if p, ok := c.Person(id); ok {
			out = append(out, p.Name)
		}
	}
	return out
}

type segment struct {
	From   string   `json:"from"`
	To     string   `json:"to"`
	Chain  []string `json:"chain"`
	Source string   `json:"source"`
}

type scheduleDay struct {
	Day      string    `json:"day"`
	Segments []segment `json:"segments"`
}

// schedule returns who is called on each day, in the viewer's time zone. It
// carries names only, never phones.
func (a *App) schedule(w http.ResponseWriter, r *http.Request, org int64) {
	c, err := a.store.Config(r.Context(), org)
	if err != nil {
		fail(w, err)
		return
	}
	q := r.URL.Query()
	i := slices.IndexFunc(c.Teams, func(t core.Team) bool { return t.Name == q.Get("team") })
	if i < 0 {
		http.Error(w, "unknown team", http.StatusNotFound)
		return
	}
	zone, err := time.LoadLocation(q.Get("tz"))
	if err != nil {
		zone = time.UTC
	}
	first, err := time.ParseInLocation(time.DateOnly, q.Get("from"), zone)
	if err != nil {
		http.Error(w, "from must be a date such as 2026-01-31", http.StatusBadRequest)
		return
	}
	out := make([]scheduleDay, number(q.Get("days"), 31, 1, 62))
	for n := range out {
		start := first.AddDate(0, 0, n)
		end := first.AddDate(0, 0, n+1)
		out[n] = scheduleDay{Day: start.Format(time.DateOnly), Segments: []segment{}}
		for _, s := range c.Segments(c.Teams[i], start, end) {
			to := s.To.In(zone).Format("15:04")
			if s.To.Equal(end) {
				to = "24:00"
			}
			out[n].Segments = append(out[n].Segments, segment{From: s.From.In(zone).Format("15:04"), To: to, Chain: names(c, s.Chain), Source: s.Source})
		}
	}
	reply(w, out)
}
