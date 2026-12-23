package core

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"net/url"
	"strings"
	"time"
)

const (
	staleClaim = 2 * time.Minute
	// Alerts without a start time are deduplicated for this long.
	dedupeWindow = time.Hour
	callTimeout  = 10 * time.Minute
)

// Options configures an Engine.
type Options struct {
	Org             int64
	DryRun          bool
	DailyLimit      int
	AllowedPrefixes []string
	DefaultLanguage string
	// Speak turns text into a playable URL. Nil or failing means Twilio speaks.
	Speak func(ctx context.Context, lang, text string) (string, error)
	// Render and TwiML build the spoken content (see package message).
	Render func(lang string, alerts []Alert) string
	TwiML  func(lang, text, audioURL, ackURL string) (string, error)
	AckURL string
	Acks   AckChecker
	Now    func() time.Time
}

// Engine turns alerts into incidents and incidents into calls.
type Engine struct {
	store Store
	calls CallProvider
	o     Options
}

// NewEngine builds an engine for one organization.
func NewEngine(store Store, calls CallProvider, o Options) *Engine {
	if o.Now == nil {
		o.Now = time.Now
	}
	return &Engine{store: store, calls: calls, o: o}
}

func newID() string {
	b := make([]byte, 12)
	_, _ = rand.Read(b) // never fails since Go 1.24
	return hex.EncodeToString(b)
}

// Handle records alerts: new firing ones open one incident per team, resolved
// ones close what they opened.
func (e *Engine) Handle(ctx context.Context, org int64, alerts []Alert) error {
	cfg, err := e.store.Config(ctx, org)
	if err != nil {
		return err
	}
	now := e.o.Now()
	byTeam := map[string][]Alert{}
	var teams []string
	for _, a := range alerts {
		key := fmt.Sprintf("%d|%s", org, a.Key())
		if a.Status == Resolved {
			if err := e.resolve(ctx, org, a); err != nil {
				return err
			}
			if a.StartsAt.IsZero() {
				if err := e.store.Forget(ctx, key); err != nil {
					return err
				}
			}
			continue
		}
		var expire time.Time
		if a.StartsAt.IsZero() {
			expire = now.Add(-dedupeWindow)
		}
		fresh, err := e.store.MarkSeen(ctx, key, now, expire)
		if err != nil {
			return err
		}
		if !fresh {
			continue
		}
		if _, ok := byTeam[a.Team]; !ok {
			teams = append(teams, a.Team)
		}
		byTeam[a.Team] = append(byTeam[a.Team], a)
	}
	for _, team := range teams {
		in := Incident{ID: newID(), OrgID: org, Team: team, Alerts: byTeam[team], State: StatePending, CreatedAt: now, NextAt: now}
		in.log(now, "received")
		if t, ok := cfg.Team(team); !ok || len(t.Members) == 0 {
			in.State, in.Reason = StateNoRoute, "no team with members matches this alert"
			in.log(now, in.Reason)
		}
		if err := e.store.Create(ctx, in); err != nil {
			for _, a := range in.Alerts {
				_ = e.store.Forget(ctx, fmt.Sprintf("%d|%s", org, a.Key()))
			}
			return err
		}
	}
	return nil
}

func (in *Incident) log(at time.Time, text string) {
	in.Events = append(in.Events, Event{At: at, Text: text})
}

// mutate applies fn to the latest version of an incident, retrying on conflict.
// fn returns false to leave it unchanged.
func (e *Engine) mutate(ctx context.Context, org int64, id string, fn func(*Incident) bool) (Incident, bool, error) {
	for i := 0; i < 20; i++ {
		in, err := e.store.Get(ctx, org, id)
		if err != nil {
			return in, false, err
		}
		if !fn(&in) {
			return in, false, nil
		}
		err = e.store.Update(ctx, in)
		if errors.Is(err, ErrConflict) {
			continue
		}
		in.Version++
		return in, err == nil, err
	}
	return Incident{}, false, ErrConflict
}

func (e *Engine) resolve(ctx context.Context, org int64, a Alert) error {
	list, err := e.store.List(ctx, org, 500)
	if err != nil {
		return err
	}
	matches := func(x Alert) bool { return x.Key() == a.Key() }
	for _, found := range list {
		if found.State == StateResolved {
			continue
		}
		_, _, err := e.mutate(ctx, org, found.ID, func(in *Incident) bool {
			changed, open := false, 0
			for i := range in.Alerts {
				if in.Alerts[i].Status != Resolved && matches(in.Alerts[i]) {
					in.Alerts[i].Status, changed = Resolved, true
				}
				if in.Alerts[i].Status != Resolved {
					open++
				}
			}
			if changed && open == 0 {
				in.State = StateResolved
				in.log(e.o.Now(), "resolved")
			}
			return changed
		})
		if err != nil {
			return err
		}
	}
	return nil
}

// Ack stops the calls of an incident.
func (e *Engine) Ack(ctx context.Context, org int64, id, by string) error {
	_, _, err := e.mutate(ctx, org, id, func(in *Incident) bool {
		if in.State == StateResolved || in.State == StateAcked {
			return false
		}
		in.State, in.Reason = StateAcked, ""
		in.log(e.o.Now(), "acknowledged by "+by)
		return true
	})
	return err
}

// Tick advances every active incident of the organization.
func (e *Engine) Tick(ctx context.Context) error {
	list, err := e.store.Active(ctx, e.o.Org)
	if err != nil {
		return err
	}
	var errs []error
	for _, in := range list {
		switch in.State {
		case StatePending:
			err = e.dial(ctx, in.ID)
		case StateCalling:
			err = e.poll(ctx, in)
		}
		if err != nil {
			errs = append(errs, fmt.Errorf("incident %s: %w", in.ID, err))
		}
	}
	return errors.Join(errs...)
}

// failAttempt schedules the next call or gives up.
func (e *Engine) failAttempt(in *Incident, team Team, reason string) {
	now := e.o.Now()
	in.Reason, in.CallSID = reason, ""
	in.log(now, reason)
	if in.Attempts < team.attempts() {
		in.State, in.NextAt = StatePending, now.Add(team.retry())
		return
	}
	in.State = StateFailed
	in.log(now, "no more attempts")
}

func (e *Engine) allowed(phone string) bool {
	if len(e.o.AllowedPrefixes) == 0 {
		return true
	}
	for _, p := range e.o.AllowedPrefixes {
		if p != "" && strings.HasPrefix(phone, p) {
			return true
		}
	}
	return false
}

// Mask hides all but the last four digits of a phone number.
func Mask(phone string) string {
	if len(phone) <= 4 {
		return "***"
	}
	return "***" + phone[len(phone)-4:]
}

func (e *Engine) dial(ctx context.Context, id string) error {
	org := e.o.Org
	cfg, err := e.store.Config(ctx, org)
	if err != nil {
		return err
	}
	now := e.o.Now()
	in, claimed, err := e.mutate(ctx, org, id, func(in *Incident) bool {
		if in.State != StatePending || in.NextAt.After(now) {
			return false
		}
		in.State, in.CallSID, in.ClaimedAt = StateCalling, "", now
		in.Attempts++
		return true
	})
	if err != nil || !claimed {
		return err
	}
	finish := func(fn func(*Incident)) error {
		_, _, err := e.mutate(ctx, org, id, func(x *Incident) bool {
			if x.State != StateCalling { // acked or resolved meanwhile
				return false
			}
			fn(x)
			return true
		})
		return err
	}
	stop := func(state, reason string) error {
		return finish(func(x *Incident) {
			x.State, x.Reason = state, reason
			x.log(e.o.Now(), reason)
		})
	}

	team, _ := cfg.Team(in.Team)
	person, ok := cfg.Person(team.OnCall(now, in.Attempts-1))
	if !ok || person.Phone == "" {
		return finish(func(x *Incident) { e.failAttempt(x, team, "on-call person has no phone") })
	}
	if !e.allowed(person.Phone) {
		return stop(StateFailed, "phone prefix not allowed: "+Mask(person.Phone))
	}
	lang := person.Language
	if lang == "" {
		lang = e.o.DefaultLanguage
	}
	var open []Alert
	for _, a := range in.Alerts {
		if a.Status != Resolved {
			open = append(open, a)
		}
	}
	text := e.o.Render(lang, open)
	if e.o.DryRun {
		return stop(StateDelivered, fmt.Sprintf("dry run: would call %s (%s)", person.Name, Mask(person.Phone)))
	}
	n, err := e.store.Count(ctx, fmt.Sprintf("calls|%d|%s", org, now.UTC().Format(time.DateOnly)))
	if err != nil {
		return err
	}
	if n > e.o.DailyLimit {
		return stop(StateFailed, "daily call limit reached")
	}
	audio := ""
	if e.o.Speak != nil {
		if audio, err = e.o.Speak(ctx, lang, text); err != nil {
			audio = ""
		}
	}
	ackURL := ""
	if e.o.AckURL != "" && e.o.Acks != nil {
		sep := "?"
		if strings.Contains(e.o.AckURL, "?") {
			sep = "&"
		}
		ackURL = e.o.AckURL + sep + "incident=" + url.QueryEscape(id)
	}
	twiml, err := e.o.TwiML(lang, text, audio, ackURL)
	if err != nil {
		return err
	}
	sid, err := e.calls.Call(ctx, person.Phone, twiml)
	if err != nil {
		return finish(func(x *Incident) { e.failAttempt(x, team, err.Error()) })
	}
	return finish(func(x *Incident) {
		x.CallSID = sid
		x.log(e.o.Now(), fmt.Sprintf("calling %s (%s)", person.Name, Mask(person.Phone)))
	})
}

func (e *Engine) poll(ctx context.Context, in Incident) error {
	org := e.o.Org
	cfg, err := e.store.Config(ctx, org)
	if err != nil {
		return err
	}
	team, _ := cfg.Team(in.Team)
	now := e.o.Now()
	settle := func(fn func(*Incident)) error {
		_, _, err := e.mutate(ctx, org, in.ID, func(x *Incident) bool {
			if x.State != StateCalling || x.CallSID != in.CallSID {
				return false
			}
			fn(x)
			return true
		})
		return err
	}
	if in.CallSID == "" {
		if now.Sub(in.ClaimedAt) < staleClaim {
			return nil
		}
		return settle(func(x *Incident) { e.failAttempt(x, team, "call was interrupted") })
	}
	if e.o.Acks != nil && e.o.AckURL != "" {
		ok, err := e.o.Acks.Acked(ctx, in.ID)
		if err != nil {
			return err
		}
		if ok {
			return e.Ack(ctx, org, in.ID, "phone keypad")
		}
	}
	st, err := e.calls.Status(ctx, in.CallSID)
	if err != nil {
		if now.Sub(in.ClaimedAt) > callTimeout {
			return settle(func(x *Incident) { e.failAttempt(x, team, "call status unavailable") })
		}
		return err
	}
	switch st.State {
	case "completed":
		return settle(func(x *Incident) {
			switch {
			case strings.HasPrefix(st.AnsweredBy, "machine") || st.AnsweredBy == "fax":
				e.failAttempt(x, team, "answered by a machine")
			case e.o.Acks != nil && e.o.AckURL != "":
				e.failAttempt(x, team, "answered without confirmation")
			default:
				x.State, x.Reason = StateDelivered, ""
				x.log(e.o.Now(), "call answered")
			}
		})
	case "busy", "no-answer", "failed", "canceled":
		return settle(func(x *Incident) { e.failAttempt(x, team, "call "+st.State) })
	}
	return nil
}
