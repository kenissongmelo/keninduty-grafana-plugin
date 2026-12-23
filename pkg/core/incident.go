package core

import (
	"context"
	"errors"
	"time"
)

// Incident states.
const (
	StatePending   = "pending"
	StateCalling   = "calling"
	StateDelivered = "delivered"
	StateFailed    = "failed"
	StateNoRoute   = "no_route"
	StateResolved  = "resolved"
	StateAcked     = "acked"
	StateMuted     = "muted"
)

// Event is one line of an incident timeline.
type Event struct {
	At   time.Time `json:"at"`
	Text string    `json:"text"`
}

// Results of a call that are not an error text.
const (
	CallRinging   = "ringing"
	CallAnswered  = "answered"
	CallSimulated = "simulated"
)

// Call is one time somebody was called. It holds no phone number.
type Call struct {
	At     time.Time `json:"at"`
	Person string    `json:"person"`
	Result string    `json:"result"`
}

// settleCall records how the call in progress ended.
func (i *Incident) settleCall(result string) {
	if n := len(i.Calls); n > 0 && i.Calls[n-1].Result == CallRinging {
		i.Calls[n-1].Result = result
	}
}

// Incident is a group of alerts of one team that leads to calls.
type Incident struct {
	ID       string  `json:"id"`
	OrgID    int64   `json:"orgId"`
	Team     string  `json:"team"`
	Alerts   []Alert `json:"alerts"`
	State    string  `json:"state"`
	Reason   string  `json:"reason,omitempty"`
	CallSID  string  `json:"callSid,omitempty"`
	Attempts int     `json:"attempts"`
	// Errors counts calls that failed before any phone could ring.
	Errors int `json:"errors"`
	// Person is who is being, or was last, called.
	Person string `json:"person,omitempty"`
	// Chain is the escalation order, fixed when the incident opens.
	Chain     []string  `json:"chain"`
	CreatedAt time.Time `json:"createdAt"`
	NextAt    time.Time `json:"nextAt"`
	ClaimedAt time.Time `json:"claimedAt"`
	Events    []Event   `json:"events"`
	Calls     []Call    `json:"calls,omitempty"`
	Version   int64     `json:"version"`
}

// Active reports whether the engine still has work to do.
func (i Incident) Active() bool { return i.State == StatePending || i.State == StateCalling }

// ErrConflict means the data changed since it was read.
var ErrConflict = errors.New("changed concurrently")

// Store persists engine state. Every method is scoped by organization.
type Store interface {
	Config(ctx context.Context, org int64) (Config, error)
	// PutConfig saves c if its Version is still current, else returns ErrConflict.
	PutConfig(ctx context.Context, org int64, c Config) error
	// Open atomically records keys[i] for in.Alerts[i] and creates the incident
	// with the alerts that are new, or older than expireBefore.
	Open(ctx context.Context, in Incident, keys []string, now, expireBefore time.Time) (bool, error)
	Forget(ctx context.Context, key string) error
	// Update saves in if its Version is still current.
	Update(ctx context.Context, in Incident) error
	Get(ctx context.Context, org int64, id string) (Incident, error)
	List(ctx context.Context, org int64, limit int) ([]Incident, error)
	// Between returns the incidents created in [from, to), newest first.
	Between(ctx context.Context, org int64, from, to time.Time) ([]Incident, error)
	// WithFingerprint returns every incident that mentions an alert fingerprint.
	WithFingerprint(ctx context.Context, org int64, fingerprint string) ([]Incident, error)
	Active(ctx context.Context, org int64) ([]Incident, error)
	// Count increments a counter and returns the new value.
	Count(ctx context.Context, key string) (int, error)
}

// CallStatus is the provider view of a call.
type CallStatus struct{ State, AnsweredBy string }

// CallProvider places phone calls.
type CallProvider interface {
	Call(ctx context.Context, to, twiml string) (sid string, err error)
	Status(ctx context.Context, sid string) (CallStatus, error)
}

// AckChecker reports whether the person pressed 1 for an incident.
type AckChecker interface {
	Acked(ctx context.Context, incidentID string) (bool, error)
}
