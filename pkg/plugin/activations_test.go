package plugin

import (
	"context"
	"encoding/json"
	"strings"
	"testing"
)

func TestActivationsAndSeenAlerts(t *testing.T) {
	a := testApp(t, `{"dryRun":true}`, nil)
	cfg := strings.Replace(teamBody, `"teams"`, `"rules":[{"alert":"Noise","call":false}],"teams"`, 1)
	if w := call(a, editor, 1, "PUT", "/config", cfg); w.Code != 200 {
		t.Fatal(w.Code, w.Body.String())
	}
	for _, b := range []string{
		`{"alerts":[{"status":"firing","labels":{"alertname":"Disk full","team":"infra","severity":"critical"},"fingerprint":"1","startsAt":"2026-12-22T10:00:00Z"}]}`,
		`{"alerts":[{"status":"firing","labels":{"alertname":"Noise","team":"infra"},"fingerprint":"2","startsAt":"2026-12-22T10:00:00Z"}]}`,
	} {
		call(a, svc, 1, "POST", "/ingest/grafana", b)
	}
	if err := a.engine(1).Tick(context.Background()); err != nil {
		t.Fatal(err)
	}
	var got activations
	body := call(a, viewer, 1, "GET", "/activations?days=7", "").Body.String()
	if json.Unmarshal([]byte(body), &got) != nil {
		t.Fatal(body)
	}
	if len(got.Calls) != 1 || got.Calls[0].Alert != "Disk full" || got.People[0].Calls != 1 {
		t.Fatal(body)
	}
	if len(got.Alerts) != 2 || strings.Contains(body, "+55") {
		t.Fatal(body)
	}
	// A save that does not mention rules keeps them.
	keep := `{"version":1,"people":[{"id":"a","name":"Ana","phone":"***9999"}],"teams":[{"name":"infra","members":["a"]}]}`
	if w := call(a, editor, 1, "PUT", "/config", keep); !strings.Contains(w.Body.String(), "Noise") {
		t.Fatal(w.Code, w.Body.String())
	}
}
