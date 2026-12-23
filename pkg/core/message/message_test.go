package message

import (
	"encoding/xml"
	"strings"
	"testing"

	"github.com/kenissonmelo/keninduty/pkg/core"
)

var alert = core.Alert{Team: "infra", Name: "HighCPU", Severity: "critical", Summary: "CPU at 99%"}

func TestRender(t *testing.T) {
	want := map[string]string{
		"pt-BR": "Alerta crítico do time infra: HighCPU. CPU at 99%",
		"en-US": "critical alert for team infra: HighCPU. CPU at 99%",
		"es-ES": "Alerta crítico del equipo infra: HighCPU. CPU at 99%",
		"xx":    "Alerta crítico do time infra: HighCPU. CPU at 99%",
	}
	for lang, w := range want {
		if got := Render(lang, []core.Alert{alert}); got != w {
			t.Errorf("%s: %q", lang, got)
		}
	}
	noSev := alert
	noSev.Severity = ""
	if got := Render("en-US", []core.Alert{noSev, alert}); got != "alert for team infra: HighCPU. CPU at 99%. Plus 1 more alerts." {
		t.Errorf("%q", got)
	}
}

func TestTwiMLEscapesAndTruncates(t *testing.T) {
	out, err := TwiML(Call{Lang: "en-US", Text: "<Hangup/> & x " + strings.Repeat("é", 2000)})
	if err != nil {
		t.Fatal(err)
	}
	var doc struct {
		Say []string `xml:"Say"`
	}
	if err := xml.Unmarshal([]byte(out), &doc); err != nil {
		t.Fatal(err)
	}
	if len(doc.Say) != 2 || len([]rune(doc.Say[0])) != 600 || !strings.HasPrefix(doc.Say[0], "<Hangup/> & x") {
		t.Fatalf("say = %d", len(doc.Say))
	}
	if strings.Contains(out, "<Hangup/> &") {
		t.Fatal("not escaped")
	}
}

func TestTwiMLAudioAndGather(t *testing.T) {
	out, err := TwiML(Call{Lang: "pt-BR", Text: "oi", AudioURL: "https://b/a.mp3?x=1&y=2", AckURL: "https://f.twil.io/ack?id=1"})
	if err != nil {
		t.Fatal(err)
	}
	for _, s := range []string{"<Gather", `numDigits="1"`, "<Play>https://b/a.mp3?x=1&amp;y=2</Play>", "Tecle 1"} {
		if !strings.Contains(out, s) {
			t.Errorf("missing %s in %s", s, out)
		}
	}
}

func TestSpokenTextIsBoundedForEveryProvider(t *testing.T) {
	a := alert
	a.Summary = strings.Repeat("x", 9000)
	if n := len([]rune(Render("en-US", []core.Alert{a}))); n > 600 {
		t.Fatal(n)
	}
}

func TestTwiMLStaysUnderTwilioLimit(t *testing.T) {
	out, err := TwiML(Call{Lang: "pt-BR", Text: strings.Repeat("<&", 600), AckURL: "https://x.twil.io/ack?incident=abc"})
	if err != nil || len(out) > 4000 {
		t.Fatal(len(out), err)
	}
}
