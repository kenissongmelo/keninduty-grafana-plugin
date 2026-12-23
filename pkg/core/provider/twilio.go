package provider

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"strings"

	"github.com/kenissonmelo/keninduty/pkg/core"
)

// Twilio places calls through the REST API with inline TwiML, so Twilio never
// needs to reach Grafana.
type Twilio struct {
	AccountSID, AuthToken, From string
	BaseURL                     string
}

var _ core.CallProvider = (*Twilio)(nil)

// NewTwilio builds a call provider.
func NewTwilio(sid, token, from string) *Twilio {
	return &Twilio{AccountSID: sid, AuthToken: token, From: from}
}

func (t *Twilio) api(path string) string {
	return or(t.BaseURL, "https://api.twilio.com") + "/2010-04-01/Accounts/" + url.PathEscape(t.AccountSID) + path
}

func (t *Twilio) auth(r *http.Request) {
	r.SetBasicAuth(t.AccountSID, t.AuthToken)
	if r.Method == http.MethodPost {
		r.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	}
}

// Call starts a call and returns its SID.
func (t *Twilio) Call(ctx context.Context, to, twiml string) (string, error) {
	if t.AccountSID == "" || t.AuthToken == "" || t.From == "" {
		return "", errors.New("twilio is not configured")
	}
	form := url.Values{"To": {to}, "From": {t.From}, "Twiml": {twiml}, "MachineDetection": {"Enable"}}
	out, err := do(ctx, "twilio", http.MethodPost, t.api("/Calls.json"), strings.NewReader(form.Encode()), t.auth)
	if err != nil {
		return "", err
	}
	var res struct {
		SID string `json:"sid"`
	}
	if err := json.Unmarshal(out, &res); err != nil || res.SID == "" {
		return "", errors.New("twilio: unexpected answer")
	}
	return res.SID, nil
}

// Status reads the current state of a call.
func (t *Twilio) Status(ctx context.Context, sid string) (core.CallStatus, error) {
	out, err := do(ctx, "twilio", http.MethodGet, t.api("/Calls/"+url.PathEscape(sid)+".json"), nil, t.auth)
	if err != nil {
		return core.CallStatus{}, err
	}
	var res struct {
		Status     string `json:"status"`
		AnsweredBy string `json:"answered_by"`
	}
	if err := json.Unmarshal(out, &res); err != nil {
		return core.CallStatus{}, errors.New("twilio: unexpected answer")
	}
	return core.CallStatus{State: res.Status, AnsweredBy: res.AnsweredBy}, nil
}

// SyncAcks reads the key presses recorded by the Twilio Function.
type SyncAcks struct {
	AccountSID, AuthToken, ServiceSID string
	BaseURL                           string
}

var _ core.AckChecker = (*SyncAcks)(nil)

// Acked reports whether 1 was pressed for the incident.
func (s *SyncAcks) Acked(ctx context.Context, id string) (bool, error) {
	u := or(s.BaseURL, "https://sync.twilio.com") + "/v1/Services/" + url.PathEscape(s.ServiceSID) + "/Documents/ack-" + url.PathEscape(id)
	out, err := do(ctx, "twilio sync", http.MethodGet, u, nil, func(r *http.Request) { r.SetBasicAuth(s.AccountSID, s.AuthToken) })
	var status *StatusError
	if errors.As(err, &status) && status.Code == http.StatusNotFound {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	var doc struct {
		Data struct {
			Digit string `json:"digit"`
		} `json:"data"`
	}
	if err := json.Unmarshal(out, &doc); err != nil {
		return false, errors.New("twilio sync: unexpected answer")
	}
	return doc.Data.Digit == "1", nil
}
