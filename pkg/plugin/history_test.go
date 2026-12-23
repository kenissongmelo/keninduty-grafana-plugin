package plugin

import (
	"encoding/json"
	"testing"
)

func TestHistoryFiltersAndPages(t *testing.T) {
	a := testApp(t, `{}`, nil)
	call(a, editor, 1, "PUT", "/config", teamBody)
	for _, b := range []string{
		`{"alerts":[{"status":"firing","labels":{"alertname":"Disk full","team":"infra","severity":"critical"},"fingerprint":"1","startsAt":"2026-12-22T10:00:00Z"}]}`,
		`{"alerts":[{"status":"firing","labels":{"alertname":"High CPU","team":"db","severity":"warning"},"fingerprint":"2","startsAt":"2026-12-22T10:00:00Z"}]}`,
		`{"alerts":[{"status":"firing","labels":{"alertname":"Slow API","team":"api","severity":"warning"},"fingerprint":"3","startsAt":"2026-12-22T10:00:00Z"}]}`,
	} {
		call(a, svc, 1, "POST", "/ingest/grafana", b)
	}
	query := func(q string) history {
		w := call(a, viewer, 1, "GET", "/incidents"+q, "")
		var h history
		if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &h) != nil {
			t.Fatal(w.Code, w.Body.String())
		}
		return h
	}
	for q, want := range map[string]int{
		"": 3, "?team=db": 1, "?team=db&team=api": 2, "?severity=warning": 2, "?state=no_route": 2, "?q=cpu": 1, "?source=grafana": 3, "?source=zabbix": 0,
	} {
		if got := query(q).Total; got != want {
			t.Errorf("%q: %d want %d", q, got, want)
		}
	}
	page := query("?pageSize=2&page=2")
	if page.Total != 3 || len(page.Items) != 1 {
		t.Fatalf("page %d/%d", len(page.Items), page.Total)
	}
	h := query("?days=7&tz=America/Sao_Paulo")
	if len(h.PerDay) != 7 || h.PerDay[6].Count != 3 || h.Stats.Problems != 2 || h.Stats.Open != 1 {
		t.Fatalf("%+v %+v", h.PerDay, h.Stats)
	}
	if len(h.Teams) != 3 || len(h.Severities) != 2 {
		t.Fatalf("options %v %v", h.Teams, h.Severities)
	}
	if w := call(a, viewer, 1, "GET", "/incidents?tz=Nope/Zone&page=-5&pageSize=999999", ""); w.Code != 200 {
		t.Fatal(w.Code)
	}
}
