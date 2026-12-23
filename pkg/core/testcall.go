package core

import (
	"context"
	"errors"
	"fmt"
	"time"
)

// TestCall places one call to a person, with the same guards as alert calls.
func (e *Engine) TestCall(ctx context.Context, p Person) (string, error) {
	if !e.allowed(p.Phone) {
		return "", errors.New("phone prefix not allowed")
	}
	lang := p.Language
	if lang == "" {
		lang = e.o.DefaultLanguage
	}
	now := e.o.Now()
	text := e.o.Render(lang, []Alert{{Team: "KeninDuty", Name: "test", Severity: "info"}})
	if e.o.DryRun {
		return fmt.Sprintf("dry run: would call %s (%s)", p.Name, Mask(p.Phone)), nil
	}
	n, err := e.store.Count(ctx, fmt.Sprintf("calls|%d|%s", e.o.Org, now.UTC().Format(time.DateOnly)))
	if err != nil {
		return "", err
	}
	if n > e.o.DailyLimit {
		return "", errors.New("daily call limit reached")
	}
	twiml, err := e.o.TwiML(lang, text, "", "")
	if err != nil {
		return "", err
	}
	if _, err := e.calls.Call(ctx, p.Phone, twiml); err != nil {
		return "", err
	}
	return "calling " + p.Name, nil
}
