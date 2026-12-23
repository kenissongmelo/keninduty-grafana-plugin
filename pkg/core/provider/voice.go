package provider

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/minio/minio-go/v7"
	"github.com/minio/minio-go/v7/pkg/credentials"
)

// VoiceProvider turns text into MP3 audio. New voices implement this.
type VoiceProvider interface {
	Synthesize(ctx context.Context, lang, text string) ([]byte, error)
}

// Google is Cloud Text-to-Speech authenticated by a service account or an API key.
type Google struct {
	Account *ServiceAccount
	APIKey  string
	Voice   string // optional, overrides the language default
	BaseURL string
}

// Synthesize returns MP3 audio.
func (g *Google) Synthesize(ctx context.Context, lang, text string) ([]byte, error) {
	voice := map[string]any{"languageCode": lang}
	if strings.HasPrefix(g.Voice, lang+"-") {
		voice["name"] = g.Voice
	}
	body, err := json.Marshal(map[string]any{"input": map[string]string{"text": text}, "voice": voice, "audioConfig": map[string]string{"audioEncoding": "MP3"}})
	if err != nil {
		return nil, err
	}
	header, secret := "X-Goog-Api-Key", g.APIKey
	if g.Account != nil {
		header = "Authorization"
		if secret, err = g.Account.bearer(); err != nil {
			return nil, err
		}
	}
	out, err := do(ctx, "google tts", http.MethodPost, or(g.BaseURL, "https://texttospeech.googleapis.com")+"/v1/text:synthesize", bytes.NewReader(body), func(r *http.Request) {
		r.Header.Set(header, secret)
		r.Header.Set("Content-Type", "application/json")
	})
	if err != nil {
		return nil, err
	}
	var res struct {
		AudioContent string `json:"audioContent"`
	}
	if err := json.Unmarshal(out, &res); err != nil || res.AudioContent == "" {
		return nil, errors.New("google tts: unexpected answer")
	}
	return base64.StdEncoding.DecodeString(res.AudioContent)
}

// ElevenLabs synthesizes with a chosen voice.
type ElevenLabs struct {
	APIKey, VoiceID, Model string
	BaseURL                string
}

// Synthesize returns MP3 audio. The multilingual model follows the text language.
func (e *ElevenLabs) Synthesize(ctx context.Context, _, text string) ([]byte, error) {
	body, err := json.Marshal(map[string]string{"text": text, "model_id": or(e.Model, "eleven_multilingual_v2")})
	if err != nil {
		return nil, err
	}
	u := or(e.BaseURL, "https://api.elevenlabs.io") + "/v1/text-to-speech/" + url.PathEscape(e.VoiceID)
	return do(ctx, "elevenlabs", http.MethodPost, u, bytes.NewReader(body), func(r *http.Request) {
		r.Header.Set("xi-api-key", e.APIKey)
		r.Header.Set("Content-Type", "application/json")
	})
}

// Bucket publishes audio in an S3 compatible bucket (AWS, GCS interop, MinIO)
// behind a short lived signed URL.
type Bucket struct {
	Endpoint, Region, Name, AccessKey, SecretKey string
	Insecure                                     bool
}

// Publish uploads audio and returns a URL Twilio can fetch for one hour.
// Objects should be expired by a lifecycle rule on the bucket.
func (b *Bucket) Publish(ctx context.Context, audio []byte) (string, error) {
	c, err := minio.New(b.Endpoint, &minio.Options{Creds: credentials.NewStaticV4(b.AccessKey, b.SecretKey, ""), Secure: !b.Insecure, Region: b.Region})
	if err != nil {
		return "", errors.New("bucket: invalid settings")
	}
	id := make([]byte, 16)
	_, _ = rand.Read(id) // never fails since Go 1.24
	name := "keninduty/" + hex.EncodeToString(id) + ".mp3"
	if _, err := c.PutObject(ctx, b.Name, name, bytes.NewReader(audio), int64(len(audio)), minio.PutObjectOptions{ContentType: "audio/mpeg"}); err != nil {
		return "", fmt.Errorf("bucket: upload failed: %s", minio.ToErrorResponse(err).Code)
	}
	u, err := c.PresignedGetObject(ctx, b.Name, name, time.Hour, nil)
	if err != nil {
		return "", errors.New("bucket: signing failed")
	}
	return u.String(), nil
}
