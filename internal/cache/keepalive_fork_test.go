package cache

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
)

func TestDiscoveryExcludesOnlyMarkedKeepAliveForks(t *testing.T) {
	home := t.TempDir()
	for _, test := range []struct{ id, parent, title, marker string }{
		{"session_parent", "", KeepAliveForkTitle("probe"), "probe"},
		{"session_normal", "session_parent", KeepAliveForkTitle("probe"), ""},
		{"session_renamed", "session_parent", "Work", "probe"},
		{"session_copy", "session_parent", KeepAliveForkTitle("probe"), "probe"},
	} {
		dir := filepath.Join(home, "sessions", "wd_test", test.id)
		if err := os.MkdirAll(dir, 0700); err != nil {
			t.Fatal(err)
		}
		raw, _ := json.Marshal(map[string]any{"id": test.id, "title": test.title, "forkedFrom": test.parent, "custom": map[string]any{"ekdKeepAliveProbe": test.marker}})
		if err := os.WriteFile(filepath.Join(dir, "state.json"), raw, 0600); err != nil {
			t.Fatal(err)
		}
	}
	got, partial, err := discover(home)
	if err != nil || partial || len(got) != 3 {
		t.Fatalf("discovery=%v partial=%v err=%v", got, partial, err)
	}
	for _, dir := range got {
		if dir.ID == "session_copy" {
			t.Fatal("copied history counted twice")
		}
	}
}
