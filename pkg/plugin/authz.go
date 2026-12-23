package plugin

import (
	"context"
	"net/http"
	"strings"
	"sync"

	"github.com/grafana/authlib/authz"
	"github.com/grafana/authlib/cache"
	"github.com/grafana/grafana-plugin-sdk-go/backend"
	"github.com/grafana/grafana-plugin-sdk-go/backend/log"
	"github.com/grafana/grafana-plugin-sdk-go/config"
)

const pluginID = "kenissonmelo-keninduty-app"

// Actions checked by the backend. They are declared in plugin.json.
const (
	ActionRead     = pluginID + ".incidents:read"
	ActionWrite    = pluginID + ".incidents:write"
	ActionContacts = pluginID + ".contacts:write"
	ActionSettings = pluginID + ".settings:write"
	ActionIngest   = pluginID + ".alerts:ingest"
)

// basicRole is the minimum Grafana role for an action when fine grained access
// control is not available.
var basicRole = map[string]int{ActionRead: 1, ActionWrite: 2, ActionContacts: 2, ActionIngest: 2, ActionSettings: 3}

var rank = map[string]int{"Viewer": 1, "Editor": 2, "Admin": 3}

// authorizer uses Grafana RBAC when the plugin has its own service account and
// falls back to the basic role of the user otherwise.
type authorizer struct {
	mu     sync.Mutex
	client *authz.EnforcementClientImpl
	token  string
}

func (a *authorizer) rbac(ctx context.Context) *authz.EnforcementClientImpl {
	cfg := config.GrafanaConfigFromContext(ctx)
	token, err := cfg.PluginAppClientSecret()
	if err != nil || token == "" {
		return nil
	}
	url, err := cfg.AppURL()
	if err != nil || url == "" {
		return nil
	}
	url = strings.TrimRight(url, "/")
	a.mu.Lock()
	defer a.mu.Unlock()
	if a.client == nil || a.token != token {
		client, err := authz.NewEnforcementClient(authz.Config{APIURL: url, Token: token, JWKsURL: url + "/api/signing-keys/keys"},
			authz.WithSearchByPrefix(pluginID), authz.WithCache(cache.NewLocalCache(cache.Config{Expiry: 10e9, CleanupInterval: 60e9})))
		if err != nil {
			log.DefaultLogger.Warn("rbac client unavailable", "error", err)
			return nil
		}
		a.client, a.token = client, token
	}
	return a.client
}

func (a *authorizer) allowed(r *http.Request, user *backend.User, action string) bool {
	// The alert sender's token is for delivering and reading only. A person who
	// takes such a login merely loses rights.
	if strings.HasPrefix(user.Login, "sa-") && action != ActionIngest && action != ActionRead {
		return false
	}
	if idToken := r.Header.Get("X-Grafana-Id"); idToken != "" {
		if client := a.rbac(r.Context()); client != nil {
			ok, err := client.HasAccess(r.Context(), idToken, action)
			if err != nil {
				log.DefaultLogger.Warn("permission check failed", "action", action, "error", err)
				return false
			}
			return ok
		}
	}
	return rank[user.Role] >= basicRole[action]
}

func (a *authorizer) require(action string, next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		user := backend.PluginConfigFromContext(r.Context()).User
		// Anonymous visitors have no login and never see on-call data.
		if user == nil || user.Login == "" {
			http.Error(w, "authentication required", http.StatusUnauthorized)
			return
		}
		if !a.allowed(r, user, action) {
			http.Error(w, "permission denied", http.StatusForbidden)
			return
		}
		next(w, r)
	}
}
