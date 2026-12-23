package core

import (
	"slices"
	"strings"
)

// TeamNames splits a list such as "infra, db". Team names cannot hold a comma.
func TeamNames(list string) []string {
	var out []string
	for _, name := range strings.Split(list, ",") {
		if name = strings.TrimSpace(name); name != "" && !slices.Contains(out, name) {
			out = append(out, name)
		}
	}
	return out
}

// targets is one entry per team to call, each with the key that deduplicates the
// alert for it. A single team keeps the alert's own key.
func targets(org int64, a Alert, list string) (teams, keys []string) {
	teams = TeamNames(list)
	if len(teams) < 2 {
		return []string{strings.TrimSpace(list)}, []string{seenKey(org, a)}
	}
	for _, t := range teams {
		keys = append(keys, seenKey(org, a)+"|>"+t)
	}
	return teams, keys
}

// Rule decides whether an alert places calls and which team gets them. An empty
// Alert or Severity matches any. An empty Team keeps the alert's "team" label.
type Rule struct {
	Alert    string `json:"alert"`
	Severity string `json:"severity"`
	Team     string `json:"team"`
	Call     bool   `json:"call"`
}

// Route applies the most specific rule: alert name, then severity, then the
// rule that matches everything. Without one, the alert calls its own team.
func (c Config) Route(a Alert) (bool, string) {
	best, score := Rule{Call: true}, -1
	for _, r := range c.Rules {
		if r.Alert != "" && r.Alert != a.Name || r.Severity != "" && r.Severity != a.Severity {
			continue
		}
		s := 0
		if r.Alert != "" {
			s += 2
		}
		if r.Severity != "" {
			s++
		}
		if s > score {
			best, score = r, s
		}
	}
	if best.Team != "" {
		return best.Call, best.Team
	}
	return best.Call, a.Team
}
