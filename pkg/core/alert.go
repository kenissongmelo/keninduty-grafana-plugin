// Package core holds the alerting engine. It does not import the Grafana SDK.
package core

import "time"

const (
	Firing   = "firing"
	Resolved = "resolved"
)

// Alert is a normalized alert, whatever its source.
type Alert struct {
	Fingerprint string    `json:"fingerprint"`
	Status      string    `json:"status"`
	Team        string    `json:"team"`
	Name        string    `json:"name"`
	Severity    string    `json:"severity"`
	Summary     string    `json:"summary"`
	Source      string    `json:"source"`
	StartsAt    time.Time `json:"startsAt"`
}

// Key identifies one firing of one alert.
func (a Alert) Key() string {
	return a.Source + "|" + a.Team + "|" + a.Fingerprint + "|" + a.StartsAt.UTC().Format(time.RFC3339)
}
