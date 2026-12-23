package provider

import (
	"context"
	"crypto"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"crypto/x509"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"encoding/pem"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
)

func fakeGoogle(t *testing.T) (*httptest.Server, *ServiceAccount, *rsa.PrivateKey, *[]string) {
	key, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatal(err)
	}
	var seen []string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		seen = append(seen, r.Method+" "+r.URL.Path+" "+r.Header.Get("Authorization")+" "+r.URL.Query().Get("name"))
		switch {
		case r.URL.Path == "/token":
			_, _ = w.Write([]byte(`{"access_token":"tok","token_type":"Bearer","expires_in":3600}`))
		case r.URL.Path == "/v1/text:synthesize":
			_, _ = w.Write([]byte(`{"audioContent":"` + base64.StdEncoding.EncodeToString([]byte("mp3")) + `"}`))
		case strings.HasPrefix(r.URL.Path, "/upload/storage/v1/b/audio/o") && string(body) == "mp3":
			_, _ = w.Write([]byte(`{}`))
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	t.Cleanup(srv.Close)
	der := x509.MarshalPKCS1PrivateKey(key)
	file, _ := json.Marshal(map[string]string{"type": "service_account", "client_email": "a@b.iam.gserviceaccount.com",
		"private_key": string(pem.EncodeToMemory(&pem.Block{Type: "RSA PRIVATE KEY", Bytes: der})), "token_uri": srv.URL + "/token"})
	account, err := NewServiceAccount(file)
	if err != nil {
		t.Fatal(err)
	}
	return srv, account, key, &seen
}

func TestGoogleSpeaksWithServiceAccount(t *testing.T) {
	srv, account, _, seen := fakeGoogle(t)
	audio, err := (&Google{Account: account, BaseURL: srv.URL}).Synthesize(context.Background(), "pt-BR", "oi")
	if err != nil || string(audio) != "mp3" || !strings.Contains(strings.Join(*seen, "\n"), "/v1/text:synthesize Bearer tok") {
		t.Fatal(string(audio), err, *seen)
	}
}

func TestCloudStorageUploadsAndSignsALink(t *testing.T) {
	srv, account, key, seen := fakeGoogle(t)
	link, err := (&CloudStorage{Account: account, Name: "audio", BaseURL: srv.URL}).Publish(context.Background(), []byte("mp3"))
	if err != nil || !strings.Contains(strings.Join(*seen, "\n"), "Bearer tok keninduty/") {
		t.Fatal(err, *seen)
	}
	u, _ := url.Parse(link)
	q := u.Query()
	signature, _ := hex.DecodeString(q.Get("X-Goog-Signature"))
	q.Del("X-Goog-Signature")
	canonical := "GET\n" + u.EscapedPath() + "\n" + q.Encode() + "\nhost:" + u.Host + "\n\nhost\nUNSIGNED-PAYLOAD"
	hash := sha256.Sum256([]byte(canonical))
	date := q.Get("X-Goog-Date")
	toSign := sha256.Sum256([]byte("GOOG4-RSA-SHA256\n" + date + "\n" + date[:8] + "/auto/storage/goog4_request\n" + hex.EncodeToString(hash[:])))
	if err := rsa.VerifyPKCS1v15(&key.PublicKey, crypto.SHA256, toSign[:], signature); err != nil || q.Get("X-Goog-Expires") != "3600" {
		t.Fatal(err, link)
	}
}

func TestBadServiceAccountIsRefusedWithoutEchoingIt(t *testing.T) {
	_, err := NewServiceAccount([]byte(`{"private_key":"SECRET"}`))
	if err == nil || strings.Contains(err.Error(), "SECRET") {
		t.Fatal(err)
	}
}

func TestGoogleVoiceOnlyAppliesToItsLanguage(t *testing.T) {
	var sent []string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		sent = append(sent, string(body))
		_, _ = w.Write([]byte(`{"audioContent":"bXAz"}`))
	}))
	defer srv.Close()
	g := &Google{APIKey: "k", Voice: "pt-BR-Chirp3-HD-Kore", BaseURL: srv.URL}
	for _, lang := range []string{"pt-BR", "en-US"} {
		if _, err := g.Synthesize(context.Background(), lang, "x"); err != nil {
			t.Fatal(err)
		}
	}
	if !strings.Contains(sent[0], "Chirp3") || strings.Contains(sent[1], "Chirp3") {
		t.Fatal(sent)
	}
}
