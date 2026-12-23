package plugin

import (
	"testing"
	"time"

	"github.com/kenissonmelo/keninduty/pkg/core"
)

// An answered incident is often resolved later: it was still picked up.
func TestSummaryCountsPickedUpCallsAfterResolve(t *testing.T) {
	at := time.Date(2026, 12, 23, 10, 0, 0, 0, time.UTC)
	picked := core.Incident{State: core.StateResolved, CreatedAt: at, Events: []core.Event{{At: at.Add(10 * time.Second), Text: "call answered"}}}
	never := core.Incident{State: core.StateResolved, CreatedAt: at}
	got := summarize([]core.Incident{picked, never})
	if got.Answered != 1 || got.SecondsToAnswer != 10 {
		t.Fatalf("%+v", got)
	}
}
