// Package message builds what is spoken on a call.
package message

import (
	"bytes"
	"encoding/xml"
	"fmt"
	"strings"

	"github.com/kenissonmelo/keninduty/pkg/core"
)

const (
	maxSpoken = 600
	// Twilio accepts 4000 characters of TwiML and the text is spoken twice.
	maxEscaped = 1500
)

func truncate(s string) string {
	r := []rune(s)
	if len(r) > maxSpoken {
		return string(r[:maxSpoken])
	}
	return s
}

func fitTwiML(s string) string {
	r := []rune(truncate(s))
	for {
		var b bytes.Buffer
		if xml.EscapeText(&b, []byte(string(r))) != nil || b.Len() <= maxEscaped {
			return string(r)
		}
		r = r[:len(r)*9/10]
	}
}

type language struct {
	first, firstNoSev, more, press string
	voice                          string
	severities                     map[string]string
}

var languages = map[string]language{
	"pt-BR": {"Alerta %[1]s do time %[2]s: %[3]s", "Alerta do time %[2]s: %[3]s", "Mais %d alertas", "Tecle 1 para confirmar.", "Google.pt-BR-Neural2-A",
		map[string]string{"critical": "crítico", "warning": "de atenção", "info": "informativo"}},
	"en-US": {"%[1]s alert for team %[2]s: %[3]s", "alert for team %[2]s: %[3]s", "Plus %d more alerts", "Press 1 to acknowledge.", "Google.en-US-Neural2-F",
		map[string]string{}},
	"es-ES": {"Alerta %[1]s del equipo %[2]s: %[3]s", "Alerta del equipo %[2]s: %[3]s", "Y %d alertas más", "Pulse 1 para confirmar.", "Google.es-ES-Neural2-A",
		map[string]string{"critical": "crítico", "warning": "de advertencia", "info": "informativo"}},
}

// Default is used when a language is not supported.
const Default = "pt-BR"

// Supported reports whether lang can be spoken.
func Supported(lang string) bool { _, ok := languages[lang]; return ok }

func pick(lang string) (string, language) {
	if l, ok := languages[lang]; ok {
		return lang, l
	}
	return Default, languages[Default]
}

// Render builds the short spoken sentence for a group of alerts of one team.
func Render(lang string, alerts []core.Alert) string {
	if len(alerts) == 0 {
		return ""
	}
	_, l := pick(lang)
	a := alerts[0]
	format := l.first
	sev := a.Severity
	if t, ok := l.severities[strings.ToLower(sev)]; ok {
		sev = t
	}
	if sev == "" {
		format = l.firstNoSev
	}
	out := fmt.Sprintf(format, sev, a.Team, a.Name)
	if a.Summary != "" {
		out += ". " + a.Summary
	}
	if n := len(alerts) - 1; n > 0 {
		out += ". " + fmt.Sprintf(l.more, n) + "."
	}
	return truncate(out)
}

// Call describes the content of one phone call.
type Call struct {
	Lang, Text string
	// AudioURL, when set, is played instead of having Twilio speak Text.
	AudioURL string
	// AckURL, when set, asks the person to press 1.
	AckURL string
}

// TwiML renders the inline document sent to Twilio.
func TwiML(c Call) (string, error) {
	lang, l := pick(c.Lang)
	text := fitTwiML(c.Text)
	var body bytes.Buffer
	say := func(s string) error {
		fmt.Fprintf(&body, `<Say language="%s" voice="%s">`, lang, l.voice)
		if err := xml.EscapeText(&body, []byte(s)); err != nil {
			return err
		}
		body.WriteString("</Say>")
		return nil
	}
	if c.AckURL != "" {
		body.WriteString(`<Gather numDigits="1" timeout="8" method="POST" action="`)
		if err := xml.EscapeText(&body, []byte(c.AckURL)); err != nil {
			return "", err
		}
		body.WriteString(`">`)
	}
	for i := 0; i < 2; i++ {
		if c.AudioURL != "" {
			body.WriteString("<Play>")
			if err := xml.EscapeText(&body, []byte(c.AudioURL)); err != nil {
				return "", err
			}
			body.WriteString("</Play>")
		} else if err := say(text); err != nil {
			return "", err
		}
		body.WriteString(`<Pause length="1"/>`)
	}
	if c.AckURL != "" {
		if err := say(l.press); err != nil {
			return "", err
		}
		body.WriteString("</Gather>")
	}
	return `<?xml version="1.0" encoding="UTF-8"?><Response>` + body.String() + `</Response>`, nil
}
