package provider

import (
	"bytes"
	"context"
	"crypto"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"crypto/x509"
	"encoding/hex"
	"encoding/json"
	"encoding/pem"
	"errors"
	"net/http"
	"net/url"
	"time"

	"golang.org/x/oauth2"
	"golang.org/x/oauth2/jwt"
)

// ServiceAccount authenticates with the JSON key file of a Google account.
type ServiceAccount struct {
	email  string
	key    *rsa.PrivateKey
	tokens oauth2.TokenSource
}

// NewServiceAccount reads a key file. Errors never repeat its content.
func NewServiceAccount(file []byte) (*ServiceAccount, error) {
	bad := errors.New("google service account: paste the whole JSON key file")
	var f struct {
		Email    string `json:"client_email"`
		Key      string `json:"private_key"`
		TokenURI string `json:"token_uri"`
	}
	if json.Unmarshal(file, &f) != nil || f.Email == "" || f.TokenURI == "" {
		return nil, bad
	}
	block, _ := pem.Decode([]byte(f.Key))
	if block == nil {
		return nil, bad
	}
	key, err := x509.ParsePKCS1PrivateKey(block.Bytes)
	if err != nil {
		parsed, err := x509.ParsePKCS8PrivateKey(block.Bytes)
		if err != nil {
			return nil, bad
		}
		var ok bool
		if key, ok = parsed.(*rsa.PrivateKey); !ok {
			return nil, bad
		}
	}
	config := &jwt.Config{Email: f.Email, PrivateKey: []byte(f.Key), TokenURL: f.TokenURI,
		Scopes: []string{"https://www.googleapis.com/auth/cloud-platform"}}
	ctx := context.WithValue(context.Background(), oauth2.HTTPClient, client)
	return &ServiceAccount{email: f.Email, key: key, tokens: config.TokenSource(ctx)}, nil
}

func (s *ServiceAccount) bearer() (string, error) {
	t, err := s.tokens.Token()
	if err != nil {
		return "", errors.New("google service account: sign in refused")
	}
	return "Bearer " + t.AccessToken, nil
}

// CloudStorage publishes audio in a Google Cloud Storage bucket behind a short
// lived signed URL, using the same service account.
type CloudStorage struct {
	Account *ServiceAccount
	Name    string
	BaseURL string
}

// Publish uploads audio and returns a URL Twilio can fetch for one hour.
func (c *CloudStorage) Publish(ctx context.Context, audio []byte) (string, error) {
	auth, err := c.Account.bearer()
	if err != nil {
		return "", err
	}
	id := make([]byte, 16)
	_, _ = rand.Read(id) // never fails since Go 1.24
	object := "keninduty/" + hex.EncodeToString(id) + ".mp3"
	base := or(c.BaseURL, "https://storage.googleapis.com")
	upload := base + "/upload/storage/v1/b/" + url.PathEscape(c.Name) + "/o?uploadType=media&name=" + url.QueryEscape(object)
	if _, err := do(ctx, "google storage", http.MethodPost, upload, bytes.NewReader(audio), func(r *http.Request) {
		r.Header.Set("Authorization", auth)
		r.Header.Set("Content-Type", "audio/mpeg")
	}); err != nil {
		return "", err
	}
	return c.sign(base, "/"+url.PathEscape(c.Name)+"/"+object, time.Now().UTC())
}

// sign makes a V4 signed URL.
func (c *CloudStorage) sign(base, path string, at time.Time) (string, error) {
	host, err := url.Parse(base)
	if err != nil {
		return "", errors.New("google storage: invalid address")
	}
	date := at.Format("20060102T150405Z")
	scope := date[:8] + "/auto/storage/goog4_request"
	query := url.Values{
		"X-Goog-Algorithm":     {"GOOG4-RSA-SHA256"},
		"X-Goog-Credential":    {c.Account.email + "/" + scope},
		"X-Goog-Date":          {date},
		"X-Goog-Expires":       {"3600"},
		"X-Goog-SignedHeaders": {"host"},
	}.Encode()
	canonical := sha256.Sum256([]byte("GET\n" + path + "\n" + query + "\nhost:" + host.Host + "\n\nhost\nUNSIGNED-PAYLOAD"))
	digest := sha256.Sum256([]byte("GOOG4-RSA-SHA256\n" + date + "\n" + scope + "\n" + hex.EncodeToString(canonical[:])))
	signature, err := rsa.SignPKCS1v15(rand.Reader, c.Account.key, crypto.SHA256, digest[:])
	if err != nil {
		return "", errors.New("google storage: signing failed")
	}
	return base + path + "?" + query + "&X-Goog-Signature=" + hex.EncodeToString(signature), nil
}
