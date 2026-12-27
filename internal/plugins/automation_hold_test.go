package plugins

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"
)

func TestAutomationHoldGrantIsNarrow(t *testing.T) {
	const cap = "automation:hold"
	const change = `{"id":"s1","held":true,"expectedRevision":"r1"}`
	manifest := strings.Replace(stage3Manifest, `"automation:manage"`, `"automation:manage","automation:hold"`, 1)
	if !RequiresPrivilege(cap) || IsLegacyV0214Capabilities([]string{cap}) {
		t.Fatal("hold must use the verified v2 privilege path")
	}
	denied := newStage3Fixture(t, manifest, stage3AllCaps())
	allowed := newStage3Fixture(t, manifest, []string{cap})
	for _, op := range []struct{ name, input string }{{"automation.holds", `{}`}, {"automation.hold.set", change}} {
		if _, err := denied.run(t, op.name, op.input); err == nil {
			t.Fatalf("%s granted without dedicated capability", op.name)
		} else if api, ok := err.(*Error); !ok || api.Status != http.StatusForbidden {
			t.Fatalf("unexpected denial: %v", err)
		}
		if _, ok := denied.core.recorded(op.name); ok {
			t.Fatalf("%s reached core", op.name)
		}
		if _, err := allowed.run(t, op.name, op.input); err != nil {
			t.Fatalf("%s: %v", op.name, err)
		}
	}
	raw, ok := allowed.core.recorded("automation.hold.set")
	var got map[string]any
	if !ok || json.Unmarshal(raw, &got) != nil || got["id"] != "s1" || got["held"] != true || got["expectedRevision"] != "r1" {
		t.Fatalf("bad hold forwarding: %s", raw)
	}
	for _, name := range []string{"automation.set", "sessions.compact", "sessions.send", "keepalive.session.set", "recovery.watch"} {
		if _, err := allowed.run(t, name, `{"id":"s1"}`); err == nil {
			t.Errorf("hold unexpectedly permits %s", name)
		}
	}
}

func TestScheduleSummaryCannotReadOrManageRuns(t *testing.T) {
	const capability = "schedule:summary"
	manifest := strings.Replace(stage3Manifest, `"automation:manage"`, `"automation:manage","schedule:summary"`, 1)
	if !RequiresPrivilege(capability) || IsLegacyV0214Capabilities([]string{capability}) {
		t.Fatal("summary requires its own v2 grant")
	}
	denied := newStage3Fixture(t, manifest, stage3AllCaps())
	if _, err := denied.run(t, "schedule.summary", `{}`); err == nil {
		t.Fatal("unexpected grant")
	}
	allowed := newStage3Fixture(t, manifest, []string{capability})
	if _, err := allowed.run(t, "schedule.summary", `{"pluginOwner":"other.plugin"}`); err != nil {
		t.Fatal(err)
	}
	raw, ok := allowed.core.recorded("schedule.summary")
	if !ok || strings.Contains(string(raw), "other.plugin") {
		t.Fatalf("bad forwarding: %s", raw)
	}
	for _, action := range []string{"schedule.list", "schedule.runs", "schedule.markRead", "schedule.save", "schedule.runNow", "schedule.delete"} {
		if _, err := allowed.run(t, action, `{}`); err == nil {
			t.Errorf("summary granted %s", action)
		}
	}
}
