package core

import "time"

// Person can be called.
type Person struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	Phone    string `json:"phone"`
	Language string `json:"language"`
}

// MaxRotationHours is one year.
const MaxRotationHours = 24 * 366

// Team receives the alerts whose "team" label matches Name. Members are on
// call in rotation; unanswered calls escalate to the next one.
type Team struct {
	Name          string    `json:"name"`
	Members       []string  `json:"members"`
	RotationHours int       `json:"rotationHours"`
	RotationStart time.Time `json:"rotationStart"`
	MaxAttempts   int       `json:"maxAttempts"`
	RetrySeconds  int       `json:"retrySeconds"`
}

// OnCall returns the person ID on call at now, offset positions down the chain.
func (t Team) OnCall(now time.Time, offset int) string {
	n := len(t.Members)
	if n == 0 {
		return ""
	}
	shift := 0
	if t.RotationHours > 0 && t.RotationHours <= MaxRotationHours {
		period := time.Duration(t.RotationHours) * time.Hour
		d := now.Sub(t.RotationStart)
		shift = int(d / period)
		if d%period < 0 {
			shift--
		}
	}
	return t.Members[((shift+offset)%n+n)%n]
}

func (t Team) attempts(chain int) int {
	if t.MaxAttempts > 0 {
		return t.MaxAttempts
	}
	return chain
}

func (t Team) retry() time.Duration {
	if t.RetrySeconds > 0 {
		return time.Duration(t.RetrySeconds) * time.Second
	}
	return 30 * time.Second
}

// Config is what one organization configures in the panel.
type Config struct {
	Version int64    `json:"version"`
	People  []Person `json:"people"`
	Teams   []Team   `json:"teams"`
	Shifts  []Shift  `json:"shifts"`
	Rules   []Rule   `json:"rules"`
}

// Team finds a team by name.
func (c Config) Team(name string) (Team, bool) {
	for _, t := range c.Teams {
		if t.Name == name {
			return t, true
		}
	}
	return Team{}, false
}

// Person finds a person by ID.
func (c Config) Person(id string) (Person, bool) {
	for _, p := range c.People {
		if p.ID == id {
			return p, true
		}
	}
	return Person{}, false
}
