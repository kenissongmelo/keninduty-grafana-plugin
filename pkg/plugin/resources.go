package plugin

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"regexp"
	"strings"
	"time"

	"github.com/grafana/grafana-plugin-sdk-go/backend"
	"github.com/grafana/grafana-plugin-sdk-go/backend/log"

	"github.com/kenissonmelo/keninduty/pkg/core"
	"github.com/kenissonmelo/keninduty/pkg/core/message"
	"github.com/kenissonmelo/keninduty/pkg/core/source"
	"github.com/kenissonmelo/keninduty/pkg/core/store"
)

const (
	signatureHeader = "X-Grafana-Alerting-Signature"
	timestampHeader = "X-Grafana-Alerting-Timestamp"
	keptPayloads    = 20
)

var (
	secretValue = regexp.MustCompile(`(?i)("[^"]*(token|password|secret|key|authorization)[^"]*"\s*:\s*)"[^"]*"?`)
	phoneLike   = regexp.MustCompile(`\+\d{8,15}|\b\d{10,15}\b`)
)

func redact(s string) string {
	s = secretValue.ReplaceAllString(s, `$1"***"`)
	return phoneLike.ReplaceAllStringFunc(s, core.Mask)
}

var phonePattern = regexp.MustCompile(`^\+[1-9]\d{7,14}$`)

type payload struct {
	At     time.Time `json:"at"`
	Source string    `json:"source"`
	Body   string    `json:"body"`
	Error  string    `json:"error,omitempty"`
}

func (a *App) routes() *http.ServeMux {
	mux := http.NewServeMux()
	handle := func(pattern, action string, h func(w http.ResponseWriter, r *http.Request, org int64)) {
		mux.HandleFunc(pattern, a.auth.require(action, func(w http.ResponseWriter, r *http.Request) {
			if a.store == nil {
				http.Error(w, `{"error":"`+needsDatabase+`"}`, http.StatusServiceUnavailable)
				return
			}
			org := backend.PluginConfigFromContext(r.Context()).OrgID //nolint:staticcheck // OSS identifies organizations by ID
			a.engine(org)
			h(w, r, org)
		}))
	}
	handle("POST /ingest/grafana", ActionIngest, a.ingestGrafana)
	handle("POST /ingest/external/{name}", ActionIngest, a.ingestExternal)
	handle("GET /incidents", ActionRead, a.incidents)
	handle("POST /incidents/{id}/ack", ActionWrite, a.ack)
	handle("GET /config", ActionRead, a.getConfig)
	handle("PUT /config", ActionContacts, a.putConfig)
	handle("GET /export", ActionContacts, a.export)
	handle("GET /oncall", ActionRead, a.onCall)
	handle("GET /schedule", ActionRead, a.schedule)
	handle("GET /activations", ActionRead, a.activations)
	handle("GET /status", ActionRead, a.status)
	handle("POST /test-call", ActionWrite, a.testCall)
	handle("GET /payloads", ActionContacts, a.recentPayloads)
	handle("GET /audit", ActionSettings, a.auditLog)
	handle("POST /stop", ActionSettings, a.stopEngine)
	return mux
}

func reply(w http.ResponseWriter, v any) {
	w.Header().Set("Content-Type", "application/json")
	if err := json.NewEncoder(w).Encode(v); err != nil {
		log.DefaultLogger.Warn("writing answer failed", "error", err)
	}
}

func fail(w http.ResponseWriter, err error) {
	log.DefaultLogger.Error("request failed", "error", err)
	http.Error(w, "internal error", http.StatusInternalServerError)
}

func login(r *http.Request) string {
	if u := backend.PluginConfigFromContext(r.Context()).User; u != nil {
		return u.Login
	}
	return "unknown"
}

func (a *App) audit(ctx context.Context, org int64, user, action string) {
	if err := a.store.Audit(ctx, org, store.AuditEntry{At: time.Now(), User: user, Action: action}); err != nil {
		log.DefaultLogger.Warn("audit failed", "error", err)
	}
}

func readBody(w http.ResponseWriter, r *http.Request) ([]byte, bool) {
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, source.MaxBody))
	if err != nil {
		http.Error(w, "payload too large", http.StatusRequestEntityTooLarge)
		return nil, false
	}
	return body, true
}

func (a *App) record(org int64, name string, body []byte, err error) {
	p := payload{At: time.Now(), Source: name, Body: redact(string(body[:min(len(body), 4096)]))}
	if err != nil {
		p.Error = err.Error()
	}
	a.mu.Lock()
	defer a.mu.Unlock()
	list := append([]payload{p}, a.payloads[org]...)
	a.payloads[org] = list[:min(len(list), keptPayloads)]
}

func (a *App) ingest(w http.ResponseWriter, r *http.Request, org int64, name string, src source.Source, body []byte) {
	alerts, err := src.Parse(body)
	a.record(org, name, body, err)
	if err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	// The alert is stored even if the sender gives up waiting.
	if err := a.engine(org).Handle(context.WithoutCancel(r.Context()), org, alerts); err != nil {
		fail(w, err)
		return
	}
	reply(w, map[string]int{"received": len(alerts)})
}

func (a *App) ingestGrafana(w http.ResponseWriter, r *http.Request, org int64) {
	body, ok := readBody(w, r)
	if !ok {
		return
	}
	if secret := a.settings.GrafanaHMACSecret.Reveal(); secret != "" &&
		!source.VerifyHMAC(secret, body, r.Header.Get(signatureHeader), r.Header.Get(timestampHeader)) {
		http.Error(w, "invalid signature", http.StatusUnauthorized)
		return
	}
	a.ingest(w, r, org, "grafana", source.Grafana{}, body)
}

func (a *App) ingestExternal(w http.ResponseWriter, r *http.Request, org int64) {
	name := r.PathValue("name")
	for _, s := range a.settings.Sources {
		if s.Name != name || name == "grafana" {
			continue
		}
		if body, ok := readBody(w, r); ok {
			a.ingest(w, r, org, name, source.Generic{Name: name, Fields: s.Fields}, body)
		}
		return
	}
	http.Error(w, "unknown source", http.StatusNotFound)
}

func (a *App) ack(w http.ResponseWriter, r *http.Request, org int64) {
	id := r.PathValue("id")
	if err := a.engine(org).Ack(r.Context(), org, id, login(r)); err != nil {
		http.Error(w, "incident not found or busy", http.StatusNotFound)
		return
	}
	a.audit(r.Context(), org, login(r), "acknowledged incident "+id)
	reply(w, map[string]bool{"ok": true})
}

func masked(c core.Config) core.Config {
	people := make([]core.Person, len(c.People))
	for i, p := range c.People {
		p.Phone = core.Mask(p.Phone)
		people[i] = p
	}
	c.People = people
	return c
}

func (a *App) getConfig(w http.ResponseWriter, r *http.Request, org int64) {
	c, err := a.store.Config(r.Context(), org)
	if err != nil {
		fail(w, err)
		return
	}
	reply(w, masked(c))
}

func (a *App) export(w http.ResponseWriter, r *http.Request, org int64) {
	c, err := a.store.Config(r.Context(), org)
	if err != nil {
		fail(w, err)
		return
	}
	a.audit(r.Context(), org, login(r), "exported people and teams")
	reply(w, c)
}

// validate restores masked phones from the previous configuration and checks c.
func validate(c *core.Config, old core.Config) error {
	ids := map[string]bool{}
	for i, p := range c.People {
		if p.ID == "" || p.Name == "" || ids[p.ID] {
			return errors.New("every person needs a unique id and a name")
		}
		ids[p.ID] = true
		if strings.HasPrefix(p.Phone, "***") {
			prev, ok := old.Person(p.ID)
			if !ok || core.Mask(prev.Phone) != p.Phone {
				return errors.New("type the full phone number of " + p.Name)
			}
			c.People[i].Phone = prev.Phone
		}
		if !phonePattern.MatchString(c.People[i].Phone) {
			return errors.New("phone of " + p.Name + " must be in international format, such as +5511999999999")
		}
		if p.Language != "" && !message.Supported(p.Language) {
			return errors.New("unsupported language for " + p.Name)
		}
	}
	teams := map[string]bool{}
	for _, t := range c.Teams {
		if t.Name == "" || strings.Contains(t.Name, ",") || teams[t.Name] {
			return errors.New("every team needs a unique name without commas")
		}
		teams[t.Name] = true
		for _, m := range t.Members {
			if !ids[m] {
				return errors.New("team " + t.Name + " has an unknown member")
			}
		}
		if t.MaxAttempts < 0 || t.MaxAttempts > 20 || t.RetrySeconds < 0 || t.RetrySeconds > 86400 || t.RotationHours < 0 || t.RotationHours > core.MaxRotationHours {
			return errors.New("team " + t.Name + " has a value out of range")
		}
	}
	return validateShifts(c, ids, teams)
}

func (a *App) putConfig(w http.ResponseWriter, r *http.Request, org int64) {
	body, ok := readBody(w, r)
	if !ok {
		return
	}
	var c core.Config
	if err := json.Unmarshal(body, &c); err != nil {
		http.Error(w, "invalid json", http.StatusBadRequest)
		return
	}
	old, err := a.store.Config(r.Context(), org)
	if err != nil {
		fail(w, err)
		return
	}
	keepShifts(&c, old)
	if err := validate(&c, old); err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	if err := a.store.PutConfig(r.Context(), org, c); errors.Is(err, core.ErrConflict) {
		http.Error(w, "someone else changed the teams: reload the page and try again", http.StatusConflict)
		return
	} else if err != nil {
		fail(w, err)
		return
	}
	c.Version++
	a.audit(r.Context(), org, login(r), "changed people and teams")
	reply(w, masked(c))
}

func (a *App) onCall(w http.ResponseWriter, r *http.Request, org int64) {
	c, err := a.store.Config(r.Context(), org)
	if err != nil {
		fail(w, err)
		return
	}
	type entry struct {
		Team  string   `json:"team"`
		Chain []string `json:"chain"`
	}
	out := []entry{}
	for _, t := range c.Teams {
		e := entry{Team: t.Name, Chain: []string{}}
		chain, _ := c.Chain(t, time.Now())
		e.Chain = names(c, chain)
		out = append(out, e)
	}
	reply(w, out)
}

func (a *App) status(w http.ResponseWriter, _ *http.Request, _ int64) {
	s := a.settings
	names := []string{}
	for _, src := range s.Sources {
		names = append(names, src.Name)
	}
	reply(w, map[string]any{
		"dryRun":           s.DryRun,
		"twilioConfigured": s.TwilioAccountSID != "" && s.TwilioFrom != "" && s.TwilioAuthToken != "",
		"voiceProvider":    s.VoiceProvider,
		"pressOne":         s.AckURL != "" && s.SyncServiceSID != "",
		"hmac":             s.GrafanaHMACSecret != "",
		"sources":          names,
	})
}

func (a *App) testCall(w http.ResponseWriter, r *http.Request, org int64) {
	var req struct {
		PersonID string `json:"personId"`
	}
	body, ok := readBody(w, r)
	if !ok {
		return
	}
	c, err := a.store.Config(r.Context(), org)
	if err != nil {
		fail(w, err)
		return
	}
	_ = json.Unmarshal(body, &req) // an empty id is reported below
	p, ok := c.Person(req.PersonID)
	if !ok {
		http.Error(w, "unknown person", http.StatusNotFound)
		return
	}
	result, err := a.engine(org).TestCall(r.Context(), p)
	if err != nil {
		http.Error(w, err.Error(), http.StatusBadGateway)
		return
	}
	a.audit(r.Context(), org, login(r), "test call to "+p.Name)
	reply(w, map[string]string{"result": result})
}

func (a *App) recentPayloads(w http.ResponseWriter, _ *http.Request, org int64) {
	a.mu.Lock()
	defer a.mu.Unlock()
	reply(w, append([]payload{}, a.payloads[org]...))
}

func (a *App) auditLog(w http.ResponseWriter, r *http.Request, org int64) {
	list, err := a.store.AuditLog(r.Context(), org, 200)
	if err != nil {
		fail(w, err)
		return
	}
	reply(w, list)
}

// stopEngine halts calling before the plugin is disabled. Saving the settings
// again starts a new instance.
func (a *App) stopEngine(w http.ResponseWriter, r *http.Request, org int64) {
	a.halted.Store(true)
	a.halt()
	a.audit(r.Context(), org, login(r), "stopped calling")
	reply(w, map[string]bool{"ok": true})
}
