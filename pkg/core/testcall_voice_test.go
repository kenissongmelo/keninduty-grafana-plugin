package core_test

import (
	"context"
	"strings"
	"testing"

	"github.com/kenissonmelo/keninduty/pkg/core"
)

func TestTestCallUsesTheConfiguredVoice(t *testing.T) {
	r := newRig(t)
	r.opts.Speak = func(context.Context, string, string) (string, error) { return "https://audio.example/x.mp3", nil }
	got, err := r.engine().TestCall(context.Background(), core.Person{Name: "Ana", Phone: "+5511999999999"})
	if err != nil || !strings.Contains(got, "configured voice") || !strings.Contains(r.calls.lastTwiML(), "https://audio.example/x.mp3") {
		t.Fatal(got, err, r.calls.lastTwiML())
	}
}

func (f *fakeCalls) lastTwiML() string {
	f.mu.Lock()
	defer f.mu.Unlock()
	if len(f.twiml) == 0 {
		return ""
	}
	return f.twiml[len(f.twiml)-1]
}

// Dry run silences alerts. Test call is asked for by hand, to check everything
// works before dry run is turned off, so it has to ring.
func TestTestCallRingsInDryRun(t *testing.T) {
	r := newRig(t)
	r.opts.DryRun = true
	got, err := r.engine().TestCall(context.Background(), core.Person{Name: "Ana", Phone: "+5511999999999"})
	if err != nil || !strings.HasPrefix(got, "calling Ana") || r.calls.lastTwiML() == "" {
		t.Fatal(got, err)
	}
}
