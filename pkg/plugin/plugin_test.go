package plugin

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"

	"github.com/grafana/grafana-plugin-sdk-go/backend"
	"github.com/kenissonmelo/keninduty/pkg/core/store/storetest"

	"github.com/kenissonmelo/keninduty/pkg/core"
	"github.com/kenissonmelo/keninduty/pkg/core/source"
)

func TestSecretsNeverSerialize(t *testing.T) {
	s, err := LoadSettings(backend.AppInstanceSettings{
		JSONData:                []byte(`{"twilioAccountSid":"AC1"}`),
		DecryptedSecureJSONData: map[string]string{"twilioAuthToken": "SECRET-TOKEN", "postgresDsn": "postgres://u:SECRET-PW@h/d"},
	})
	if err != nil {
		t.Fatal(err)
	}
	b, _ := json.Marshal(s)
	for _, out := range []string{string(b), fmt.Sprintf("%v %+v %#v", s, s, s)} {
		if strings.Contains(out, "SECRET") {
			t.Fatal("leaked: " + out)
		}
	}
	if s.TwilioAuthToken.Reveal() != "SECRET-TOKEN" {
		t.Fatal("reveal")
	}
}

func TestSettingsDefaults(t *testing.T) {
	s, err := LoadSettings(backend.AppInstanceSettings{})
	if err != nil || s.DefaultLanguage != "pt-BR" || s.DailyCallLimit != 50 || !s.DryRun || s.RetentionDays != 90 {
		t.Fatalf("%+v %v", s, err)
	}
	off, _ := LoadSettings(backend.AppInstanceSettings{JSONData: []byte(`{"dryRun":false,"dailyCallLimit":0}`)})
	if off.DryRun || off.DailyCallLimit != 0 {
		t.Fatal("explicit values must win")
	}
}

func testApp(t *testing.T, jsonData string, secrets map[string]string) *App {
	settings, err := LoadSettings(backend.AppInstanceSettings{JSONData: []byte(jsonData), DecryptedSecureJSONData: secrets})
	if err != nil {
		t.Fatal(err)
	}
	db, err := storetest.Open(os.Getenv("KENINDUTY_TEST_POSTGRES"), t.TempDir()+"/k.db")
	if err != nil {
		t.Fatal(err)
	}
	a := newApp(settings, db)
	t.Cleanup(a.Dispose)
	return a
}

var (
	admin  = &backend.User{Login: "root", Role: "Admin"}
	editor = &backend.User{Login: "ed", Role: "Editor"}
	viewer = &backend.User{Login: "vi", Role: "Viewer"}
	svc    = &backend.User{Login: "sa-1-keninduty", Role: "Editor"}
)

func call(a *App, user *backend.User, org int64, method, path, body string, headers ...string) *httptest.ResponseRecorder {
	ctx := backend.WithPluginContext(context.Background(), backend.PluginContext{OrgID: org, User: user}) //nolint:staticcheck // matches production code
	req := httptest.NewRequest(method, path, strings.NewReader(body)).WithContext(ctx)
	for i := 0; i+1 < len(headers); i += 2 {
		req.Header.Set(headers[i], headers[i+1])
	}
	w := httptest.NewRecorder()
	a.mux.ServeHTTP(w, req)
	return w
}

const alertBody = `{"alerts":[{"status":"firing","labels":{"alertname":"X","team":"infra"},"fingerprint":"f1","startsAt":"2026-12-22T10:00:00Z"}]}`

const teamBody = `{"people":[{"id":"a","name":"Ana","phone":"+5511999999999","language":"pt-BR"}],"teams":[{"name":"infra","members":["a"]}]}`

func TestRoutesEnforceActions(t *testing.T) {
	a := testApp(t, `{}`, nil)
	cases := []struct {
		user         *backend.User
		method, path string
		body         string
		want         int
	}{
		{nil, "GET", "/incidents", "", 401},
		{&backend.User{Role: "Viewer"}, "GET", "/incidents", "", 401},
		{&backend.User{Role: "Viewer"}, "GET", "/config", "", 401},
		{viewer, "GET", "/incidents", "", 200},
		{viewer, "GET", "/config", "", 200},
		{viewer, "PUT", "/config", teamBody, 403},
		{viewer, "GET", "/export", "", 403},
		{viewer, "POST", "/incidents/x/ack", "", 403},
		{viewer, "POST", "/test-call", `{"personId":"a"}`, 403},
		{viewer, "POST", "/ingest/grafana", alertBody, 403},
		{viewer, "GET", "/payloads", "", 403},
		{editor, "PUT", "/config", teamBody, 200},
		{editor, "GET", "/audit", "", 403},
		{admin, "GET", "/audit", "", 200},
		{svc, "POST", "/ingest/grafana", alertBody, 200},
		{&backend.User{Login: "sa-renamed", Role: "Viewer"}, "POST", "/ingest/grafana", alertBody, 403},
		{editor, "POST", "/ingest/grafana", alertBody, 200},
		{svc, "PUT", "/config", teamBody, 403},
		{editor, "DELETE", "/config", "", 405},
	}
	for _, c := range cases {
		if got := call(a, c.user, 1, c.method, c.path, c.body).Code; got != c.want {
			t.Errorf("%v %s %s: got %d want %d", c.user, c.method, c.path, got, c.want)
		}
	}
}

func TestContactsMaskPhone(t *testing.T) {
	a := testApp(t, `{}`, nil)
	call(a, editor, 1, "PUT", "/config", teamBody)
	body := call(a, viewer, 1, "GET", "/config", "").Body.String()
	if !strings.Contains(body, "***9999") || strings.Contains(body, "+5511999999999") {
		t.Fatal(body)
	}
	if w := call(a, editor, 1, "PUT", "/config", body); w.Code != 200 {
		t.Fatal(w.Body.String())
	}
	if exp := call(a, editor, 1, "GET", "/export", "").Body.String(); !strings.Contains(exp, "+5511999999999") {
		t.Fatal("masked value overwrote the phone: " + exp)
	}
}

func TestConfigValidation(t *testing.T) {
	a := testApp(t, `{}`, nil)
	for _, body := range []string{
		`{"people":[{"id":"a","name":"A","phone":"123"}]}`,
		`{"people":[{"id":"a","name":"A","phone":"+5511999999999","language":"fr-FR"}]}`,
		`{"teams":[{"name":"x","members":["ghost"]}]}`,
		`{"people":[{"id":"a","name":"A","phone":"***1234"}]}`,
	} {
		if w := call(a, editor, 1, "PUT", "/config", body); w.Code != 400 {
			t.Errorf("%s: %d", body, w.Code)
		}
	}
}

func TestIngestScopedByOrgAndDryRun(t *testing.T) {
	a := testApp(t, `{}`, nil)
	call(a, editor, 1, "PUT", "/config", teamBody)
	if w := call(a, svc, 1, "POST", "/ingest/grafana", alertBody); w.Code != 200 {
		t.Fatal(w.Body.String())
	}
	a.tick(context.Background())
	var h history
	_ = json.Unmarshal(call(a, viewer, 1, "GET", "/incidents", "").Body.Bytes(), &h)
	list := h.Items
	if len(list) != 1 || list[0].State != core.StateDelivered || !strings.Contains(list[0].Reason, "dry run") {
		t.Fatalf("%+v", list)
	}
	if other := call(a, viewer, 2, "GET", "/incidents", "").Body.String(); !strings.Contains(other, `"total":0`) {
		t.Fatal(other)
	}
}

func TestHMAC(t *testing.T) {
	a := testApp(t, `{}`, map[string]string{"grafanaHmacSecret": "s"})
	if w := call(a, svc, 1, "POST", "/ingest/grafana", alertBody); w.Code != 401 {
		t.Fatal(w.Code)
	}
	sig := source.Sign("s", []byte(alertBody), "")
	if w := call(a, svc, 1, "POST", "/ingest/grafana", alertBody, "X-Grafana-Alerting-Signature", sig); w.Code != http.StatusOK {
		t.Fatal(w.Code, w.Body.String())
	}
}

func TestExternalSourceAndPayloads(t *testing.T) {
	a := testApp(t, `{"sources":[{"name":"zabbix","fields":{"name":"subject","team":"group"}}]}`, nil)
	if w := call(a, svc, 1, "POST", "/ingest/external/zabbix", `{"subject":"Disk","group":"db"}`); w.Code != 200 {
		t.Fatal(w.Body.String())
	}
	if w := call(a, svc, 1, "POST", "/ingest/external/nope", `{"name":"x"}`); w.Code != 404 {
		t.Fatal(w.Code)
	}
	if p := call(a, editor, 1, "GET", "/payloads", "").Body.String(); !strings.Contains(p, "zabbix") {
		t.Fatal(p)
	}
}

func TestTestCallAndStatus(t *testing.T) {
	a := testApp(t, `{}`, map[string]string{"twilioAuthToken": "SECRET-TOKEN"})
	call(a, editor, 1, "PUT", "/config", teamBody)
	// A real person would ring Twilio; the call itself is tested in pkg/core.
	if w := call(a, editor, 1, "POST", "/test-call", `{"personId":"nobody"}`); w.Code != 404 {
		t.Fatal(w.Code, w.Body.String())
	}
	if s := call(a, viewer, 1, "GET", "/status", "").Body.String(); !strings.Contains(s, `"dryRun":true`) || strings.Contains(s, "SECRET") {
		t.Fatal(s)
	}
}

func TestBadChoicesFallBackInsteadOfBreaking(t *testing.T) {
	s, err := LoadSettings(backend.AppInstanceSettings{JSONData: []byte(`{"defaultLanguage":"pt-br","voiceProvider":"Gogle"}`)})
	if err != nil || s.DefaultLanguage != "pt-BR" || s.VoiceProvider != "twilio" {
		t.Fatal(s.DefaultLanguage, s.VoiceProvider, err)
	}
}

func TestStaleConfigIsRejected(t *testing.T) {
	a := testApp(t, `{}`, nil)
	call(a, editor, 1, "PUT", "/config", teamBody)
	if w := call(a, editor, 1, "PUT", "/config", teamBody); w.Code != 409 {
		t.Fatal(w.Code)
	}
}

func TestPayloadsAreMasked(t *testing.T) {
	a := testApp(t, `{"sources":[{"name":"z"}]}`, nil)
	call(a, svc, 1, "POST", "/ingest/external/z", `{"name":"x","phone":"+5511987654321","api_token":"SECRET-TOKEN"}`)
	p := call(a, editor, 1, "GET", "/payloads", "").Body.String()
	if strings.Contains(p, "987654321") || strings.Contains(p, "SECRET-TOKEN") {
		t.Fatal(p)
	}
}

func TestStopHaltsTheEngine(t *testing.T) {
	a := testApp(t, `{}`, nil)
	if w := call(a, editor, 1, "POST", "/stop", ""); w.Code != 403 {
		t.Fatal(w.Code)
	}
	call(a, editor, 1, "PUT", "/config", teamBody)
	if w := call(a, admin, 1, "POST", "/stop", ""); w.Code != 200 {
		t.Fatal(w.Code)
	}
	call(a, svc, 1, "POST", "/ingest/grafana", alertBody)
	a.tick(context.Background())
	if l := call(a, viewer, 1, "GET", "/incidents", "").Body.String(); !strings.Contains(l, `"state":"pending"`) {
		t.Fatal(l)
	}
}
