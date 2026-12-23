package core

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"net/url"
	"strings"
	"sync"
	"time"
)

const (
	staleClaim = 2 * time.Minute
	// Alerts without a start time are deduplicated for this long.
	dedupeWindow = time.Hour
	callTimeout  = 10 * time.Minute
	// Voice and call each get a bounded time, well under staleClaim.
	voiceTimeout = 20 * time.Second
	dialTimeout  = 30 * time.Second
	// Calls that fail without ringing are retried this many times.
	maxErrors = 5
	// Calls and status checks of different people run side by side.
	parallelCalls = 8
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
	Warn   func(msg string, err error)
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
	if o.Warn == nil {
		o.Warn = func(string, error) {}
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
	// Alerts of one team share an incident; the muted ones get their own.
	type route struct {
		team string
		call bool
	}
	groups, groupKeys := map[route][]Alert{}, map[route][]string{}
	var routes []route
	for _, a := range alerts {
		if a.Status == Resolved {
			if err := e.resolve(ctx, org, a); err != nil {
				return err
			}
			if a.StartsAt.IsZero() {
				_, list := cfg.Route(a)
				_, keys := targets(org, a, list)
				for _, key := range keys {
					if err := e.store.Forget(ctx, key); err != nil {
						return err
					}
				}
			}
			continue
		}
		call, list := cfg.Route(a)
		// Each team gets its own incident, with its own escalation.
		teams, keys := targets(org, a, list)
		for i, team := range teams {
			to := route{team, call}
			if _, ok := groups[to]; !ok {
				routes = append(routes, to)
			}
			groups[to] = append(groups[to], a)
			groupKeys[to] = append(groupKeys[to], keys[i])
		}
	}
	for _, to := range routes {
		in := Incident{ID: newID(), OrgID: org, Team: to.team, Alerts: groups[to], State: StatePending, CreatedAt: now, NextAt: now}
		in.log(now, "received")
		reason := "no team with members matches this alert"
		if t, ok := cfg.Team(to.team); ok && to.call {
			var source string
			in.Chain, source = cfg.Chain(t, now)
			switch source {
			case Uncovered:
				reason = "no on-call coverage is scheduled for this period"
			case FromSchedule:
				in.log(now, "using the on-call schedule")
			}
		}
		switch {
		case !to.call:
			in.State, in.Reason = StateMuted, "a rule says this alert does not call"
			in.log(now, in.Reason)
		case len(in.Chain) == 0:
			in.State, in.Reason = StateNoRoute, reason
			in.log(now, in.Reason)
		}
		var expire time.Time
		for _, a := range in.Alerts {
			if a.StartsAt.IsZero() {
				expire = now.Add(-dedupeWindow)
			}
		}
		if _, err := e.store.Open(ctx, in, groupKeys[to], now, expire); err != nil {
			return err
		}
	}
	return nil
}

func seenKey(org int64, a Alert) string { return fmt.Sprintf("%d|%s", org, a.Key()) }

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
	list, err := e.store.WithFingerprint(ctx, org, a.Fingerprint)
	if err != nil {
		return err
	}
	// A newer firing replaces older ones that never sent their own resolve.
	matches := func(x Alert) bool {
		return x.Source == a.Source && x.Team == a.Team && x.Fingerprint == a.Fingerprint && !x.StartsAt.After(a.StartsAt)
	}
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
				in.settleCall("alert resolved")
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
		in.settleCall("acknowledged")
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
	cfg, err := e.store.Config(ctx, e.o.Org)
	if err != nil {
		return err
	}
	// Someone on a call is not rung again: their other incidents wait.
	busy := map[string]bool{}
	for _, in := range list {
		if in.State == StateCalling && in.Person != "" {
			busy[in.Person] = true
		}
	}
	var (
		mu   sync.Mutex
		wg   sync.WaitGroup
		errs []error
	)
	slots := make(chan struct{}, parallelCalls)
	run := func(id string, fn func() error) {
		wg.Add(1)
		slots <- struct{}{}
		go func() {
			defer wg.Done()
			defer func() { <-slots }()
			defer func() {
				if r := recover(); r != nil {
					e.o.Warn("engine panic", fmt.Errorf("incident %s: %v", id, r))
				}
			}()
			if err := fn(); err != nil {
				mu.Lock()
				errs = append(errs, fmt.Errorf("incident %s: %w", id, err))
				mu.Unlock()
			}
		}()
	}
	now := e.o.Now()
	for _, in := range list {
		switch in.State {
		case StatePending:
			if in.NextAt.After(now) || len(in.Chain) == 0 {
				continue
			}
			person := in.Chain[in.Attempts%len(in.Chain)]
			if busy[person] {
				continue
			}
			if p, ok := cfg.Person(person); ok && p.Phone != "" {
				busy[person] = true
			}
			run(in.ID, func() error { return e.dial(ctx, in.ID) })
		case StateCalling:
			run(in.ID, func() error { return e.poll(ctx, in) })
		}
	}
	wg.Wait()
	return errors.Join(errs...)
}

// failAttempt schedules the next call or gives up.
func (e *Engine) failAttempt(in *Incident, team Team, reason string) {
	now := e.o.Now()
	in.Reason, in.CallSID = reason, ""
	in.log(now, reason)
	in.settleCall(reason)
	if in.Attempts < team.attempts(len(in.Chain)) {
		in.State, in.NextAt = StatePending, now.Add(team.retry())
		return
	}
	in.State = StateFailed
	in.log(now, "no more attempts")
}

// failDial handles a call that never rang: the same person is tried again.
func (e *Engine) failDial(in *Incident, team Team, reason string) {
	now := e.o.Now()
	in.Errors++
	in.Attempts--
	in.Reason, in.CallSID = reason, ""
	in.log(now, reason)
	in.settleCall(reason)
	if in.Errors < maxErrors {
		in.State, in.NextAt = StatePending, now.Add(team.retry()*time.Duration(in.Errors))
		return
	}
	in.State = StateFailed
	in.log(now, "giving up after repeated errors")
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
		if len(in.Chain) > 0 {
			in.Person = in.Chain[in.Attempts%len(in.Chain)]
		}
		in.Attempts++
		return true
	})
	if err != nil || !claimed {
		return err
	}
	// Once claimed, the outcome is saved even if the plugin is shutting down.
	ctx = context.WithoutCancel(ctx)
	finish := func(fn func(*Incident)) error {
		_, _, err := e.mutate(ctx, org, id, func(x *Incident) bool {
			// acked, resolved or claimed again meanwhile
			if x.State != StateCalling || !x.ClaimedAt.Equal(now) {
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
	if len(in.Chain) == 0 {
		return stop(StateNoRoute, "no one to call")
	}
	person, ok := cfg.Person(in.Chain[(in.Attempts-1)%len(in.Chain)])
	if !ok || person.Phone == "" {
		return finish(func(x *Incident) { e.failAttempt(x, team, "on-call person has no phone") })
	}
	if !e.allowed(person.Phone) {
		return finish(func(x *Incident) { e.failAttempt(x, team, "phone prefix not allowed: "+Mask(person.Phone)) })
	}
	lang := person.Language
	if lang == "" {
		lang = e.o.DefaultLanguage
	}
	var open []Alert
	for _, a := range in.Alerts {
		if a.Status != Resolved {
			// The call names the team being called, not the whole list.
			if in.Team != "" && strings.Contains(a.Team, ",") {
				a.Team = in.Team
			}
			open = append(open, a)
		}
	}
	text := e.o.Render(lang, open)
	if e.o.DryRun {
		return finish(func(x *Incident) {
			x.State, x.Reason = StateDelivered, fmt.Sprintf("dry run: would call %s (%s)", person.Name, Mask(person.Phone))
			x.log(e.o.Now(), x.Reason)
			x.Calls = append(x.Calls, Call{At: now, Person: person.Name, Result: CallSimulated})
		})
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
		voiceCtx, cancel := context.WithTimeout(ctx, voiceTimeout)
		if audio, err = e.o.Speak(voiceCtx, lang, text); err != nil {
			audio = ""
		}
		cancel()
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
	current, err := e.store.Get(ctx, org, id)
	if err != nil || current.State != StateCalling || !current.ClaimedAt.Equal(now) {
		return err
	}
	dialCtx, cancel := context.WithTimeout(ctx, dialTimeout)
	defer cancel()
	sid, err := e.calls.Call(dialCtx, person.Phone, twiml)
	if err != nil {
		return finish(func(x *Incident) {
			x.Calls = append(x.Calls, Call{At: now, Person: person.Name, Result: CallRinging})
			e.failDial(x, team, err.Error())
		})
	}
	return finish(func(x *Incident) {
		x.CallSID = sid
		x.Calls = append(x.Calls, Call{At: now, Person: person.Name, Result: CallRinging})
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
		return settle(func(x *Incident) { e.failDial(x, team, "call was interrupted") })
	}
	if e.o.Acks != nil && e.o.AckURL != "" {
		// An outage here must not block escalation: go on to the call status.
		ok, err := e.o.Acks.Acked(ctx, in.ID)
		if err != nil {
			e.o.Warn("cannot read key presses", err)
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
				x.settleCall(CallAnswered)
			}
		})
	case "busy", "no-answer", "failed", "canceled":
		return settle(func(x *Incident) { e.failAttempt(x, team, "call "+st.State) })
	}
	return nil
}
