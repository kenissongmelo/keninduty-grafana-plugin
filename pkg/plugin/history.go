package plugin

import (
	"net/http"
	"slices"
	"strconv"
	"strings"
	"time"
	_ "time/tzdata" // the viewer's time zone must resolve on any server

	"github.com/kenissonmelo/keninduty/pkg/core"
)

type dayCount struct {
	Day   string `json:"day"`
	Count int    `json:"count"`
}

type historyStats struct {
	Open            int `json:"open"`
	Answered        int `json:"answered"`
	Problems        int `json:"problems"`
	SecondsToAnswer int `json:"secondsToAnswer"`
}

// history is one page of incidents plus the numbers of the whole filtered set.
type history struct {
	Total      int             `json:"total"`
	Items      []core.Incident `json:"items"`
	Stats      historyStats    `json:"stats"`
	PerDay     []dayCount      `json:"perDay"`
	Teams      []string        `json:"teams"`
	Sources    []string        `json:"sources"`
	Severities []string        `json:"severities"`
}

const maxPage = 5000

func number(v string, fallback, low, high int) int {
	n, err := strconv.Atoi(v)
	if err != nil {
		return fallback
	}
	return max(low, min(n, high))
}

func matches(in core.Incident, state string, only []string, severity, source, text string) bool {
	if state != "" && in.State != state || len(only) > 0 && !slices.Contains(only, in.Team) {
		return false
	}
	found := text == "" || strings.Contains(strings.ToLower(in.Team+" "+in.Reason), text)
	bySeverity, bySource := severity == "", source == ""
	for _, a := range in.Alerts {
		bySeverity = bySeverity || a.Severity == severity
		bySource = bySource || a.Source == source
		found = found || strings.Contains(strings.ToLower(a.Name+" "+a.Summary), text)
	}
	return found && bySeverity && bySource
}

func summarize(list []core.Incident) historyStats {
	var s historyStats
	var total time.Duration
	var answered int
	for _, in := range list {
		switch in.State {
		case core.StatePending, core.StateCalling:
			s.Open++
		case core.StateFailed, core.StateNoRoute:
			s.Problems++
		}
		for _, e := range in.Events {
			if e.Text == "call answered" || strings.HasPrefix(e.Text, "acknowledged by") {
				total += e.At.Sub(in.CreatedAt)
				answered++
				break
			}
		}
	}
	// From the events, because a resolved incident no longer says it was answered.
	s.Answered = answered
	if answered > 0 {
		s.SecondsToAnswer = int(total.Seconds()) / answered
	}
	return s
}

func distinct(values map[string]bool) []string {
	out := []string{}
	for v := range values {
		if v != "" {
			out = append(out, v)
		}
	}
	slices.Sort(out)
	return out
}

func (a *App) incidents(w http.ResponseWriter, r *http.Request, org int64) {
	q := r.URL.Query()
	zone, err := time.LoadLocation(q.Get("tz"))
	if err != nil {
		zone = time.UTC
	}
	days := number(q.Get("days"), 14, 1, 366)
	now := time.Now().In(zone)
	first := time.Date(now.Year(), now.Month(), now.Day()-days+1, 0, 0, 0, 0, zone)
	all, err := a.store.Between(r.Context(), org, first, now.Add(time.Hour))
	if err != nil {
		fail(w, err)
		return
	}

	teams, sources, severities := map[string]bool{}, map[string]bool{}, map[string]bool{}
	list := []core.Incident{}
	text := strings.ToLower(strings.TrimSpace(q.Get("q")))
	for _, in := range all {
		teams[in.Team] = true
		for _, alert := range in.Alerts {
			sources[alert.Source], severities[alert.Severity] = true, true
		}
		if matches(in, q.Get("state"), q["team"], q.Get("severity"), q.Get("source"), text) {
			list = append(list, in)
		}
	}

	perDay := make([]dayCount, days)
	index := map[string]int{}
	for i := range perDay {
		perDay[i].Day = first.AddDate(0, 0, i).Format(time.DateOnly)
		index[perDay[i].Day] = i
	}
	for _, in := range list {
		if i, ok := index[in.CreatedAt.In(zone).Format(time.DateOnly)]; ok {
			perDay[i].Count++
		}
	}

	size := number(q.Get("pageSize"), 25, 1, maxPage)
	page := number(q.Get("page"), 1, 1, 1_000_000)
	from := min((page-1)*size, len(list))
	reply(w, history{
		Total: len(list), Items: list[from:min(from+size, len(list))], Stats: summarize(list), PerDay: perDay,
		Teams: distinct(teams), Sources: distinct(sources), Severities: distinct(severities),
	})
}
