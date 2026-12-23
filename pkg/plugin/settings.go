package plugin

import (
	"encoding/json"
	"fmt"
	"strings"

	"github.com/grafana/grafana-plugin-sdk-go/backend"

	"github.com/kenissonmelo/keninduty/pkg/core/message"
)

// Secret hides its value everywhere except Reveal.
type Secret string

const hidden = "***"

func (Secret) String() string               { return hidden }
func (Secret) GoString() string             { return hidden }
func (Secret) MarshalJSON() ([]byte, error) { return []byte(`"` + hidden + `"`), nil }

// Reveal returns the value.
func (s Secret) Reveal() string { return string(s) }

// SourceConfig maps the fields of an external webhook.
type SourceConfig struct {
	Name   string            `json:"name"`
	Fields map[string]string `json:"fields"`
}

// Settings is the app configuration managed by Grafana admins.
type Settings struct {
	TwilioAccountSID string         `json:"twilioAccountSid"`
	TwilioFrom       string         `json:"twilioFrom"`
	DefaultLanguage  string         `json:"defaultLanguage"`
	AllowedPrefixes  []string       `json:"allowedPrefixes"`
	DailyCallLimit   int            `json:"dailyCallLimit"`
	DryRun           bool           `json:"dryRun"`
	VoiceProvider    string         `json:"voiceProvider"`
	GoogleVoice      string         `json:"googleVoice"`
	ElevenVoiceID    string         `json:"elevenVoiceId"`
	BucketEndpoint   string         `json:"bucketEndpoint"`
	BucketRegion     string         `json:"bucketRegion"`
	BucketName       string         `json:"bucketName"`
	BucketInsecure   bool           `json:"bucketInsecure"`
	AckURL           string         `json:"ackUrl"`
	SyncServiceSID   string         `json:"syncServiceSid"`
	RetentionDays    int            `json:"retentionDays"`
	Sources          []SourceConfig `json:"sources"`

	TwilioAuthToken      Secret `json:"-"`
	GoogleAPIKey         Secret `json:"-"`
	GoogleServiceAccount Secret `json:"-"`
	ElevenAPIKey         Secret `json:"-"`
	BucketAccessKey      Secret `json:"-"`
	BucketSecretKey      Secret `json:"-"`
	GrafanaHMACSecret    Secret `json:"-"`
	PostgresDSN          Secret `json:"-"`
}

func choose(v, fallback string, options ...string) string {
	for _, o := range options {
		if strings.EqualFold(strings.TrimSpace(v), o) {
			return o
		}
	}
	return fallback
}

// LoadSettings reads the app settings, filling safe defaults: calls stay in
// dry run until an admin turns it off.
func LoadSettings(app backend.AppInstanceSettings) (Settings, error) {
	s := Settings{DefaultLanguage: message.Default, DailyCallLimit: 50, DryRun: true, VoiceProvider: "twilio", RetentionDays: 90}
	if len(app.JSONData) > 0 && string(app.JSONData) != "null" {
		if err := json.Unmarshal(app.JSONData, &s); err != nil {
			return s, fmt.Errorf("invalid plugin settings: %w", err)
		}
	}
	// A typo must not take the plugin, and with it every alert, down.
	s.DefaultLanguage = choose(s.DefaultLanguage, message.Default, "pt-BR", "en-US", "es-ES")
	s.VoiceProvider = choose(s.VoiceProvider, "twilio", "twilio", "google", "elevenlabs")
	get := func(k string) Secret { return Secret(app.DecryptedSecureJSONData[k]) }
	s.TwilioAuthToken = get("twilioAuthToken")
	s.GoogleAPIKey = get("googleApiKey")
	s.GoogleServiceAccount = get("googleServiceAccount")
	s.ElevenAPIKey = get("elevenApiKey")
	s.BucketAccessKey = get("bucketAccessKey")
	s.BucketSecretKey = get("bucketSecretKey")
	s.GrafanaHMACSecret = get("grafanaHmacSecret")
	s.PostgresDSN = get("postgresDsn")
	return s, nil
}
