package source

import (
	"strings"
	"testing"
)

const firing = `{"receiver":"k","status":"firing","alerts":[{"status":"firing","labels":{"alertname":"HighCPU","team":"infra","severity":"critical"},"annotations":{"summary":"CPU at 99%"},"startsAt":"2026-12-22T10:00:00Z","fingerprint":"abc"}]}`

func TestParseFiring(t *testing.T) {
	got, err := Grafana{}.Parse([]byte(firing))
	if err != nil || len(got) != 1 {
		t.Fatalf("got %v err %v", got, err)
	}
	a := got[0]
	if a.Team != "infra" || a.Name != "HighCPU" || a.Severity != "critical" || a.Summary != "CPU at 99%" || a.Source != "grafana" || a.Status != "firing" || a.Fingerprint != "abc" || a.StartsAt.IsZero() {
		t.Fatalf("bad alert %+v", a)
	}
}

func TestParseMixed(t *testing.T) {
	body := `{"alerts":[{"status":"firing","fingerprint":"1"},{"status":"resolved","fingerprint":"2"},{"status":"firing","fingerprint":"3"}]}`
	got, err := Grafana{}.Parse([]byte(body))
	if err != nil || len(got) != 3 || got[1].Status != "resolved" || got[2].Status != "firing" {
		t.Fatalf("got %+v err %v", got, err)
	}
}

func TestParseInvalid(t *testing.T) {
	for _, body := range []string{`{}`, `{"alerts":`, `{"alerts":[],"x":"` + strings.Repeat("a", MaxBody) + `"}`} {
		if _, err := (Grafana{}).Parse([]byte(body)); err == nil {
			t.Errorf("no error for %.30s", body)
		}
	}
}

func TestGenericMapping(t *testing.T) {
	g := Generic{Name: "zabbix", Fields: map[string]string{"team": "data.group", "name": "title", "status": "state"}}
	got, err := g.Parse([]byte(`{"data":{"group":"db"},"title":"Disk full","state":"OK"}`))
	if err != nil || len(got) != 1 {
		t.Fatalf("%v %v", got, err)
	}
	a := got[0]
	if a.Team != "db" || a.Name != "Disk full" || a.Status != "resolved" || a.Source != "zabbix" || a.Fingerprint == "" {
		t.Fatalf("bad %+v", a)
	}
}

func TestGenericNeedsName(t *testing.T) {
	if _, err := (Generic{Name: "x"}).Parse([]byte(`{"foo":1}`)); err == nil {
		t.Fatal("want error")
	}
}

func TestVerifyHMAC(t *testing.T) {
	body := []byte(`{"a":1}`)
	if !VerifyHMAC("s", body, Sign("s", body, ""), "") {
		t.Fatal("valid signature rejected")
	}
	if VerifyHMAC("s", body, Sign("other", body, ""), "") || VerifyHMAC("s", body, "", "") {
		t.Fatal("bad signature accepted")
	}
	if VerifyHMAC("s", body, Sign("s", body, "1"), "1") {
		t.Fatal("stale timestamp accepted")
	}
}
