package plugin

import (
	"context"
	"strings"
	"testing"

	"github.com/grafana/grafana-plugin-sdk-go/backend"
)

func TestWithoutADatabaseThePluginSaysWhatToDo(t *testing.T) {
	inst, err := NewApp(context.Background(), backend.AppInstanceSettings{JSONData: []byte(`{}`)})
	if err != nil {
		t.Fatal("the plugin must load, so that it can be configured: ", err)
	}
	a := inst.(*App)
	t.Cleanup(a.Dispose)
	health, err := a.CheckHealth(context.Background(), &backend.CheckHealthRequest{})
	if err != nil || health.Status != backend.HealthStatusError || !strings.Contains(health.Message, "PostgreSQL") {
		t.Fatal(health, err)
	}
	for _, path := range []string{"/config", "/incidents", "/status"} {
		if w := call(a, viewer, 1, "GET", path, ""); w.Code != 503 || !strings.Contains(w.Body.String(), "PostgreSQL") {
			t.Fatal(path, w.Code, w.Body.String())
		}
	}
}
