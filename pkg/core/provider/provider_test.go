package provider

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func server(t *testing.T, code int, body string, seen *http.Request, got *string) string {
	s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		b, _ := io.ReadAll(r.Body)
		if seen != nil {
			*seen = *r
		}
		if got != nil {
			*got = string(b)
		}
		w.WriteHeader(code)
		_, _ = io.WriteString(w, body)
	}))
	t.Cleanup(s.Close)
	return s.URL
}

func TestTwilioCallAndStatus(t *testing.T) {
	var req http.Request
	var body string
	tw := NewTwilio("AC1", "tok", "+1000")
	tw.BaseURL = server(t, 201, `{"sid":"CA9"}`, &req, &body)
	sid, err := tw.Call(context.Background(), "+5511", "<Response/>")
	if err != nil || sid != "CA9" {
		t.Fatal(sid, err)
	}
	u, p, _ := req.BasicAuth()
	if u != "AC1" || p != "tok" || req.URL.Path != "/2010-04-01/Accounts/AC1/Calls.json" {
		t.Fatal("bad request", req.URL.Path)
	}
	for _, s := range []string{"To=%2B5511", "From=%2B1000", "Twiml=", "MachineDetection=Enable"} {
		if !strings.Contains(body, s) {
			t.Error("missing", s)
		}
	}
	tw.BaseURL = server(t, 200, `{"status":"completed","answered_by":"human"}`, nil, nil)
	st, err := tw.Status(context.Background(), "CA9")
	if err != nil || st.State != "completed" || st.AnsweredBy != "human" {
		t.Fatal(st, err)
	}
}

func TestProviderErrorsHaveNoSecret(t *testing.T) {
	leaky := `{"message":"bad credentials SECRET-TOKEN","code":20003}`
	tw := NewTwilio("AC1", "SECRET-TOKEN", "+1")
	tw.BaseURL = server(t, 401, leaky, nil, nil)
	_, err := tw.Call(context.Background(), "+55", "<Response/>")
	g := &Google{APIKey: "SECRET-TOKEN", BaseURL: server(t, 403, leaky, nil, nil)}
	_, err2 := g.Synthesize(context.Background(), "pt-BR", "oi")
	for _, e := range []error{err, err2} {
		if e == nil || strings.Contains(e.Error(), "SECRET-TOKEN") {
			t.Fatal(e)
		}
	}
	if !strings.Contains(err.Error(), "401") {
		t.Fatal(err)
	}
}

func TestGoogleTTS(t *testing.T) {
	var req http.Request
	var body string
	g := &Google{APIKey: "k", BaseURL: server(t, 200, `{"audioContent":"aGVsbG8="}`, &req, &body)}
	audio, err := g.Synthesize(context.Background(), "en-US", "hi")
	if err != nil || string(audio) != "hello" {
		t.Fatal(string(audio), err)
	}
	if req.Header.Get("X-Goog-Api-Key") != "k" || req.URL.RawQuery != "" || !strings.Contains(body, `"languageCode":"en-US"`) {
		t.Fatal("key must travel in a header", body)
	}
}

func TestElevenLabs(t *testing.T) {
	var req http.Request
	e := &ElevenLabs{APIKey: "k", VoiceID: "v1", BaseURL: server(t, 200, "mp3", &req, nil)}
	audio, err := e.Synthesize(context.Background(), "pt-BR", "oi")
	if err != nil || string(audio) != "mp3" {
		t.Fatal(err)
	}
	if req.URL.Path != "/v1/text-to-speech/v1" || req.Header.Get("xi-api-key") != "k" {
		t.Fatal(req.URL.Path)
	}
}

func TestSyncAcks(t *testing.T) {
	a := &SyncAcks{AccountSID: "AC1", AuthToken: "t", ServiceSID: "IS1", BaseURL: server(t, 404, `{}`, nil, nil)}
	if ok, err := a.Acked(context.Background(), "x"); ok || err != nil {
		t.Fatal(ok, err)
	}
	var req http.Request
	a.BaseURL = server(t, 200, `{"data":{"digit":"1"}}`, &req, nil)
	if ok, err := a.Acked(context.Background(), "x"); !ok || err != nil {
		t.Fatal(ok, err)
	}
	if req.URL.Path != "/v1/Services/IS1/Documents/ack-x" {
		t.Fatal(req.URL.Path)
	}
}
