package plugin

import (
	"strings"
	"testing"
)

const teamAndShift = `{"version":0,"people":[{"id":"a","name":"Ana","phone":"+5511999999999"},{"id":"b","name":"Bruno","phone":"+5511988888888"}],
"teams":[{"name":"infra","members":["a"]}],
"shifts":[{"id":"s1","kind":"oncall","team":"infra","personId":"b","order":1,"start":"2020-01-01T00:00:00Z","end":"2021-12-31T00:00:00Z"}]}`

func TestScheduleIsSavedUsedAndKept(t *testing.T) {
	a := testApp(t, `{}`, nil)
	if w := call(a, editor, 1, "PUT", "/config", teamAndShift); w.Code != 200 {
		t.Fatal(w.Code, w.Body.String())
	}
	if body := call(a, viewer, 1, "GET", "/schedule?team=infra&from=2021-01-01&days=2&tz=UTC", "").Body.String(); !strings.Contains(body, "Bruno") || !strings.Contains(body, `"day":"2021-01-02"`) {
		t.Fatal(body)
	}
	// A save that does not mention shifts keeps them; removing a person drops theirs.
	keep := `{"version":1,"people":[{"id":"a","name":"Ana","phone":"***9999"},{"id":"b","name":"Bruno","phone":"***8888"}],"teams":[{"name":"infra","members":["a"]}]}`
	if body := call(a, editor, 1, "PUT", "/config", keep).Body.String(); !strings.Contains(body, `"s1"`) {
		t.Fatal(body)
	}
	drop := `{"version":2,"people":[{"id":"a","name":"Ana","phone":"***9999"}],"teams":[{"name":"infra","members":["a"]}]}`
	if w := call(a, editor, 1, "PUT", "/config", drop); w.Code != 200 || strings.Contains(w.Body.String(), `"s1"`) {
		t.Fatal(w.Code, w.Body.String())
	}
}

func TestScheduleIsValidated(t *testing.T) {
	a := testApp(t, `{}`, nil)
	for name, bad := range map[string][2]string{
		"unknown kind":   {`"kind":"oncall"`, `"kind":"holiday"`},
		"unknown team":   {`"team":"infra","personId"`, `"team":"nope","personId"`},
		"unknown person": {`"personId":"b"`, `"personId":"zz"`},
		"ends first":     {`"end":"2021-12-31T00:00:00Z"`, `"end":"2019-01-01T00:00:00Z"`},
	} {
		if w := call(a, editor, 1, "PUT", "/config", strings.Replace(teamAndShift, bad[0], bad[1], 1)); w.Code != 400 {
			t.Errorf("%s: %d %s", name, w.Code, w.Body.String())
		}
	}
}
