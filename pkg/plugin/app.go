// Package plugin is the Grafana facing side of KeninDuty.
package plugin

import (
	"context"
	"errors"
	"net/http"
	"os"
	"path/filepath"
	"sync"
	"sync/atomic"
	"time"

	"github.com/grafana/grafana-plugin-sdk-go/backend"
	"github.com/grafana/grafana-plugin-sdk-go/backend/instancemgmt"
	"github.com/grafana/grafana-plugin-sdk-go/backend/log"
	"github.com/grafana/grafana-plugin-sdk-go/backend/resource/httpadapter"

	"github.com/kenissonmelo/keninduty/pkg/core"
	"github.com/kenissonmelo/keninduty/pkg/core/message"
	"github.com/kenissonmelo/keninduty/pkg/core/provider"
	"github.com/kenissonmelo/keninduty/pkg/core/store"
)

var (
	_ backend.CallResourceHandler   = (*App)(nil)
	_ instancemgmt.InstanceDisposer = (*App)(nil)
	_ backend.CheckHealthHandler    = (*App)(nil)
)

const tickEvery = 5 * time.Second

// App is one app instance, that is, one organization.
type App struct {
	backend.CallResourceHandler
	mux      *http.ServeMux
	settings Settings
	store    *store.SQL
	auth     authorizer

	mu       sync.Mutex
	engines  map[int64]*core.Engine
	payloads map[int64][]payload
	purged   time.Time

	stop context.CancelFunc
	halt func()
	// halted is set when an admin disables the plugin.
	halted atomic.Bool
	done   sync.WaitGroup
}

// NewApp builds an instance from the admin settings.
func NewApp(_ context.Context, app backend.AppInstanceSettings) (instancemgmt.Instance, error) {
	settings, err := LoadSettings(app)
	if err != nil {
		return nil, err
	}
	a := &App{settings: settings, engines: map[int64]*core.Engine{}, payloads: map[int64][]payload{}}
	if dsn := settings.PostgresDSN.Reveal(); dsn != "" {
		a.store, err = store.OpenPostgres(dsn)
		if err != nil {
			// Driver errors can echo the connection string.
			return nil, errors.New("cannot connect to the configured postgres database")
		}
	} else {
		dir, err := dataDir()
		if err != nil {
			return nil, err
		}
		if a.store, err = store.OpenSQLite(filepath.Join(dir, "keninduty.db")); err != nil {
			return nil, err
		}
	}
	a.mux = a.routes()
	a.CallResourceHandler = httpadapter.New(a.mux)
	ctx, cancel := context.WithCancel(context.Background())
	a.stop = cancel
	a.done.Add(1)
	go a.run(ctx)
	a.halt = func() { cancel(); a.done.Wait() }
	return a, nil
}

// dataDir picks a directory that survives plugin upgrades.
func dataDir() (string, error) {
	dir := os.Getenv("KENINDUTY_DATA_DIR")
	if dir == "" {
		if base := os.Getenv("GF_PATHS_DATA"); base != "" {
			dir = filepath.Join(base, "keninduty")
		}
	}
	if dir == "" {
		// Standard layout: <data>/plugins/<plugin id>/<executable>.
		if exe, err := os.Executable(); err == nil {
			plugins := filepath.Dir(filepath.Dir(exe))
			if filepath.Base(plugins) == "plugins" {
				dir = filepath.Join(filepath.Dir(plugins), "keninduty")
			}
		}
	}
	if dir == "" {
		base, err := os.UserConfigDir()
		if err != nil {
			return "", errors.New("no data directory: set KENINDUTY_DATA_DIR or configure postgres")
		}
		dir = filepath.Join(base, "keninduty")
	}
	return dir, os.MkdirAll(dir, 0o700)
}

// engine returns the engine of an organization, creating it on first use.
func (a *App) engine(org int64) *core.Engine {
	a.mu.Lock()
	defer a.mu.Unlock()
	if e, ok := a.engines[org]; ok {
		return e
	}
	s := a.settings
	o := core.Options{
		Org: org, DryRun: s.DryRun, DailyLimit: s.DailyCallLimit, AllowedPrefixes: s.AllowedPrefixes,
		DefaultLanguage: s.DefaultLanguage, Render: message.Render, Speak: a.speaker(),
		Warn: func(msg string, err error) { log.DefaultLogger.Warn(msg, "error", err) },
		TwiML: func(lang, text, audio, ack string) (string, error) {
			return message.TwiML(message.Call{Lang: lang, Text: text, AudioURL: audio, AckURL: ack})
		},
	}
	if s.AckURL != "" && s.SyncServiceSID != "" {
		o.AckURL = s.AckURL
		o.Acks = &provider.SyncAcks{AccountSID: s.TwilioAccountSID, AuthToken: s.TwilioAuthToken.Reveal(), ServiceSID: s.SyncServiceSID}
	}
	e := core.NewEngine(a.store, provider.NewTwilio(s.TwilioAccountSID, s.TwilioAuthToken.Reveal(), s.TwilioFrom), o)
	a.engines[org] = e
	return e
}

type publisher interface {
	Publish(ctx context.Context, audio []byte) (string, error)
}

// speaker returns nil when Twilio itself should speak.
func (a *App) speaker() func(context.Context, string, string) (string, error) {
	s := a.settings
	var voice provider.VoiceProvider
	switch s.VoiceProvider {
	case "google":
		google := &provider.Google{APIKey: s.GoogleAPIKey.Reveal(), Voice: s.GoogleVoice}
		if key := s.GoogleServiceAccount.Reveal(); key != "" {
			account, err := provider.NewServiceAccount([]byte(key))
			if err != nil {
				log.DefaultLogger.Warn("Twilio will speak instead", "error", err)
				return nil
			}
			google.Account = account
		}
		voice = google
	case "elevenlabs":
		voice = &provider.ElevenLabs{APIKey: s.ElevenAPIKey.Reveal(), VoiceID: s.ElevenVoiceID}
	default:
		return nil
	}
	var bucket publisher = &provider.Bucket{Endpoint: s.BucketEndpoint, Region: s.BucketRegion, Name: s.BucketName, Insecure: s.BucketInsecure,
		AccessKey: s.BucketAccessKey.Reveal(), SecretKey: s.BucketSecretKey.Reveal()}
	// Without an S3 endpoint the service account also hosts the audio.
	if g, ok := voice.(*provider.Google); ok && g.Account != nil && s.BucketEndpoint == "" {
		bucket = &provider.CloudStorage{Account: g.Account, Name: s.BucketName}
	}
	return func(ctx context.Context, lang, text string) (string, error) {
		audio, err := voice.Synthesize(ctx, lang, text)
		if err == nil {
			var url string
			if url, err = bucket.Publish(ctx, audio); err == nil {
				return url, nil
			}
		}
		log.DefaultLogger.Warn("voice provider failed, Twilio will speak instead", "error", err)
		return "", err
	}
}

func (a *App) run(ctx context.Context) {
	defer a.done.Done()
	t := time.NewTicker(tickEvery)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
			a.tick(ctx)
		}
	}
}

// tick advances the organizations seen by this instance.
func (a *App) tick(ctx context.Context) {
	if a.halted.Load() {
		return
	}
	defer func() {
		if r := recover(); r != nil {
			log.DefaultLogger.Error("engine panic", "panic", r)
		}
	}()
	a.mu.Lock()
	orgs := make([]int64, 0, len(a.engines))
	for org := range a.engines {
		orgs = append(orgs, org)
	}
	purge := a.settings.RetentionDays > 0 && time.Since(a.purged) > 24*time.Hour && len(orgs) > 0
	if purge {
		a.purged = time.Now()
	}
	a.mu.Unlock()
	for _, org := range orgs {
		if err := a.engine(org).Tick(ctx); err != nil && ctx.Err() == nil {
			log.DefaultLogger.Warn("engine tick failed", "org", org, "error", err)
		}
		if purge {
			if err := a.store.Purge(ctx, org, time.Now().AddDate(0, 0, -a.settings.RetentionDays)); err != nil {
				log.DefaultLogger.Warn("history purge failed", "org", org, "error", err)
			}
		}
	}
}

// Dispose stops the engine and closes the database.
func (a *App) Dispose() {
	a.stop()
	a.done.Wait()
	_ = a.store.Close()
}

// CheckHealth also wakes the engine of the organization, so that work pending
// from before a restart is resumed.
func (a *App) CheckHealth(ctx context.Context, req *backend.CheckHealthRequest) (*backend.CheckHealthResult, error) {
	a.engine(req.PluginContext.OrgID) //nolint:staticcheck // OSS identifies organizations by ID
	msg := "ok"
	if a.settings.DryRun {
		msg = "ok (dry run: no calls are placed)"
	}
	return &backend.CheckHealthResult{Status: backend.HealthStatusOk, Message: msg}, nil
}
