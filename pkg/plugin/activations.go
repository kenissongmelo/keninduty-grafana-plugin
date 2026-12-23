package plugin

import (
	"cmp"
	"net/http"
	"slices"
	"time"
)

type activation struct {
	At       time.Time `json:"at"`
	Person   string    `json:"person"`
	Team     string    `json:"team"`
	Alert    string    `json:"alert"`
	Result   string    `json:"result"`
	Incident string    `json:"incident"`
}

type personTotal struct {
	Person   string `json:"person"`
	Calls    int    `json:"calls"`
	Answered int    `json:"answered"`
}

type seenAlert struct {
	Alert    string    `json:"alert"`
	Team     string    `json:"team"`
	Severity string    `json:"severity"`
	Count    int       `json:"count"`
	LastAt   time.Time `json:"lastAt"`
}

// activations is who was called, and every alert that arrived, in a period.
type activations struct {
	Calls  []activation  `json:"calls"`
	People []personTotal `json:"people"`
	Alerts []seenAlert   `json:"alerts"`
}

const maxActivations = 1000

func (a *App) activations(w http.ResponseWriter, r *http.Request, org int64) {
	days := number(r.URL.Query().Get("days"), 30, 1, 366)
	now := time.Now()
	list, err := a.store.Between(r.Context(), org, now.AddDate(0, 0, -days), now.Add(time.Hour))
	if err != nil {
		fail(w, err)
		return
	}
	out := activations{Calls: []activation{}, People: []personTotal{}, Alerts: []seenAlert{}}
	people := map[string]*personTotal{}
	alerts := map[string]*seenAlert{}
	// list is newest first, so the first time an alert shows up is its latest.
	for _, in := range list {
		name := ""
		for _, al := range in.Alerts {
			if name == "" {
				name = al.Name
			}
			// The team of the label, which is what a rule is applied to.
			key := al.Name + "\x00" + al.Team
			if alerts[key] == nil {
				alerts[key] = &seenAlert{Alert: al.Name, Team: al.Team, Severity: al.Severity, LastAt: in.CreatedAt}
			}
			alerts[key].Count++
		}
		for _, c := range in.Calls {
			if people[c.Person] == nil {
				people[c.Person] = &personTotal{Person: c.Person}
			}
			people[c.Person].Calls++
			if c.Result == "answered" || c.Result == "acknowledged" {
				people[c.Person].Answered++
			}
			out.Calls = append(out.Calls, activation{At: c.At, Person: c.Person, Team: in.Team, Alert: name, Result: redact(c.Result), Incident: in.ID})
		}
	}
	slices.SortFunc(out.Calls, func(x, y activation) int { return y.At.Compare(x.At) })
	out.Calls = out.Calls[:min(len(out.Calls), maxActivations)]
	for _, p := range people {
		out.People = append(out.People, *p)
	}
	slices.SortFunc(out.People, func(x, y personTotal) int { return cmp.Or(y.Calls-x.Calls, cmp.Compare(x.Person, y.Person)) })
	for _, s := range alerts {
		out.Alerts = append(out.Alerts, *s)
	}
	slices.SortFunc(out.Alerts, func(x, y seenAlert) int { return cmp.Or(y.LastAt.Compare(x.LastAt), cmp.Compare(x.Alert, y.Alert)) })
	reply(w, out)
}
