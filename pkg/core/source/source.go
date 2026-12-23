// Package source turns webhook payloads into core alerts.
package source

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"time"

	"github.com/kenissonmelo/keninduty/pkg/core"
)

// MaxBody is the largest accepted payload.
const MaxBody = 1 << 20

const maxSkew = 5 * time.Minute

// Source parses one payload format. New formats implement this.
type Source interface {
	Parse(body []byte) ([]core.Alert, error)
}

// Grafana parses the unified alerting webhook payload.
type Grafana struct{}

func (Grafana) Parse(body []byte) ([]core.Alert, error) {
	if len(body) > MaxBody {
		return nil, errors.New("payload too large")
	}
	var p struct {
		Alerts []struct {
			Status      string            `json:"status"`
			Labels      map[string]string `json:"labels"`
			Annotations map[string]string `json:"annotations"`
			StartsAt    time.Time         `json:"startsAt"`
			Fingerprint string            `json:"fingerprint"`
		} `json:"alerts"`
	}
	if err := json.Unmarshal(body, &p); err != nil {
		return nil, fmt.Errorf("invalid json: %w", err)
	}
	if len(p.Alerts) == 0 {
		return nil, errors.New("no alerts in payload")
	}
	out := make([]core.Alert, 0, len(p.Alerts))
	for _, a := range p.Alerts {
		out = append(out, core.Alert{
			Fingerprint: a.Fingerprint, Status: status(a.Status), Team: a.Labels["team"],
			Name: a.Labels["alertname"], Severity: a.Labels["severity"],
			Summary: a.Annotations["summary"], Source: "grafana", StartsAt: a.StartsAt,
		})
	}
	return out, nil
}

// Generic parses any JSON object, mapping alert fields to dot separated paths.
type Generic struct {
	Name   string
	Fields map[string]string
}

func (g Generic) Parse(body []byte) ([]core.Alert, error) {
	if len(body) > MaxBody {
		return nil, errors.New("payload too large")
	}
	var doc map[string]any
	if err := json.Unmarshal(body, &doc); err != nil {
		return nil, fmt.Errorf("invalid json: %w", err)
	}
	get := func(field string) string {
		path := g.Fields[field]
		if path == "" {
			path = field
		}
		var cur any = doc
		for _, part := range strings.Split(path, ".") {
			m, ok := cur.(map[string]any)
			if !ok {
				return ""
			}
			cur = m[part]
		}
		switch v := cur.(type) {
		case string:
			return v
		case float64:
			return strconv.FormatFloat(v, 'f', -1, 64)
		}
		return ""
	}
	a := core.Alert{
		Status: status(get("status")), Team: get("team"), Name: get("name"), Severity: get("severity"),
		Summary: get("summary"), Fingerprint: get("fingerprint"), Source: g.Name,
	}
	if a.Name == "" {
		return nil, errors.New("payload has no alert name")
	}
	if a.Fingerprint == "" {
		sum := sha256.Sum256([]byte(a.Team + "\x00" + a.Name))
		a.Fingerprint = hex.EncodeToString(sum[:8])
	}
	return []core.Alert{a}, nil
}

func status(s string) string {
	switch strings.ToLower(s) {
	case "resolved", "ok", "recovery", "recovered", "closed":
		return core.Resolved
	}
	return core.Firing
}

// Sign computes the signature Grafana sends for a webhook body.
func Sign(secret string, body []byte, timestamp string) string {
	m := hmac.New(sha256.New, []byte(secret))
	if timestamp != "" {
		m.Write([]byte(timestamp + ":"))
	}
	m.Write(body)
	return hex.EncodeToString(m.Sum(nil))
}

// VerifyHMAC checks a signature and, when a timestamp was signed, its age.
func VerifyHMAC(secret string, body []byte, signature, timestamp string) bool {
	if timestamp != "" {
		ts, err := strconv.ParseInt(timestamp, 10, 64)
		if err != nil || time.Since(time.Unix(ts, 0)).Abs() > maxSkew {
			return false
		}
	}
	return hmac.Equal([]byte(Sign(secret, body, timestamp)), []byte(signature))
}
