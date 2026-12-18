package plugins

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"sync"
	"testing"

	"enhancedkimi/internal/storage"
)

type extBridgeAuditStop struct {
	id     string
	reason StopReason
}

type extBridgeAuditHooks struct {
	mu     sync.Mutex
	starts []string
	stops  []extBridgeAuditStop
}

func (h *extBridgeAuditHooks) start(_ context.Context, id string) {
	h.mu.Lock()
	h.starts = append(h.starts, id)
	h.mu.Unlock()
}

func (h *extBridgeAuditHooks) stop(_ context.Context, id string, reason StopReason) error {
	h.mu.Lock()
	h.stops = append(h.stops, extBridgeAuditStop{id: id, reason: reason})
	h.mu.Unlock()
	return nil
}

func (h *extBridgeAuditHooks) reset() {
	h.mu.Lock()
	h.starts = nil
	h.stops = nil
	h.mu.Unlock()
}

func (h *extBridgeAuditHooks) snapshots() ([]string, []extBridgeAuditStop) {
	h.mu.Lock()
	defer h.mu.Unlock()
	return append([]string(nil), h.starts...), append([]extBridgeAuditStop(nil), h.stops...)
}

func extBridgeAuditLocalSource(t *testing.T, root, id string, capabilities []string) string {
	t.Helper()
	dir := filepath.Join(root, "source-"+id)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	manifest, err := json.Marshal(map[string]any{
		"id":           id,
		"name":         id,
		"version":      "1.0.0",
		"apiVersion":   2,
		"hostVersions": []string{"1.*"},
		"entry":        map[string]string{"renderer": "renderer.js"},
		"capabilities": capabilities,
	})
	if err != nil {
		t.Fatal(err)
	}
	files := map[string][]byte{
		"plugin.json": manifest,
		"renderer.js": []byte("export function activate() {}\n"),
		"LICENSE":     []byte("MIT\n"),
	}
	for name, data := range files {
		if err := os.WriteFile(filepath.Join(dir, name), data, 0o644); err != nil {
			t.Fatal(err)
		}
	}
	return dir
}

func extBridgeAuditInstallLocal(t *testing.T, manager *Manager, root, id string, capabilities []string) {
	t.Helper()
	source := extBridgeAuditLocalSource(t, root, id, capabilities)
	preview, err := manager.Preview(context.Background(), source)
	if err != nil {
		t.Fatalf("Preview(%s): %v", id, err)
	}
	grants := append([]string(nil), capabilities...)
	if _, err := manager.Install(context.Background(), InstallRequest{
		Root:              source,
		PackageDigest:     preview.PackageDigest,
		Capabilities:      &grants,
		ConfirmPrivileged: true,
	}); err != nil {
		t.Fatalf("Install(%s): %v", id, err)
	}
}

func extBridgeAuditBundle(id, version string, capabilities []string) map[string][]byte {
	manifest, _ := json.Marshal(map[string]any{
		"id":           id,
		"name":         id,
		"version":      version,
		"apiVersion":   2,
		"hostVersions": []string{"1.*"},
		"entry":        map[string]string{"renderer": "renderer.js"},
		"capabilities": capabilities,
	})
	return map[string][]byte{
		"plugin.json": manifest,
		"renderer.js": []byte("export function activate() { return \"" + version + "\"; }\n"),
		"LICENSE":     []byte("MIT\n"),
	}
}

func TestExtBridgeLifecycleStopUsesGrantedOwnershipAfterTamper(t *testing.T) {
	root := t.TempDir()
	db, err := storage.Open(filepath.Join(root, "plugins.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = db.Close() })

	manager, err := New(db, func() bool { return false }, WithDataDir(root))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = manager.Close() })

	const id = "audit.ext-tamper"
	hooks := &extBridgeAuditHooks{}
	manager.UseOnPluginStart(hooks.start)
	manager.UseOnPluginStop(hooks.stop)
	extBridgeAuditInstallLocal(t, manager, root, id, []string{CapUISettings, CapExtBridgeManage})

	enabled, err := manager.Enable(context.Background(), id)
	if err != nil {
		t.Fatal(err)
	}
	starts, _ := hooks.snapshots()
	if len(starts) != 1 || starts[0] != id {
		t.Fatalf("enable start hook = %v, want [%s]", starts, id)
	}

	installedFile := filepath.Join(root, "plugins", id, "renderer.js")
	if err := os.WriteFile(installedFile, []byte("export function activate() { tampered(); }\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	if manager.PluginHasCapability(id, CapExtBridgeManage) {
		t.Fatalf("tampered plugin must not retain effective capability")
	}
	if manager.HasEnabledCapability(CapExtBridgeManage) {
		t.Fatalf("tampered plugin must not keep the capability live")
	}
	if !manager.PluginGrantedCapability(id, CapExtBridgeManage) {
		t.Fatalf("teardown ownership must survive a failed integrity check")
	}

	manager.UseStopPluginWork(func(context.Context, string) error {
		return errors.New("synthetic background stop failure")
	})
	if _, err := manager.reportError(context.Background(), id, enabled.Token, nil, json.RawMessage(
		`{"message":"activation failed","code":"PLUGIN_CRASH","fatal":true}`,
	)); err != nil {
		t.Fatalf("reportError: %v", err)
	}
	_, stops := hooks.snapshots()
	if len(stops) != 1 || stops[0].id != id || stops[0].reason != StopReasonFailure {
		t.Fatalf("failure stop hook = %#v, want one failure stop for %s", stops, id)
	}
	if got := manager.Get2(id); got.State != StateFaulted || got.Enabled {
		t.Fatalf("plugin after fatal report = %+v", got)
	}
}

func TestSafeModeResumeCapabilityExcludesOtherBlockedPlugins(t *testing.T) {
	root := t.TempDir()
	db, err := storage.Open(filepath.Join(root, "plugins.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = db.Close() })

	safe := false
	manager, err := New(db, func() bool { return safe }, WithDataDir(root))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = manager.Close() })

	const running = "audit.ext-running"
	const gated = "audit.ext-gated"
	extBridgeAuditInstallLocal(t, manager, root, running, []string{CapUISettings, CapExtBridgeManage})
	extBridgeAuditInstallLocal(t, manager, root, gated, []string{CapUISettings, CapExtBridgeManage})
	if _, err := manager.Enable(context.Background(), running); err != nil {
		t.Fatal(err)
	}

	safe = true
	manager.EnforceSafeMode()
	safe = false
	if !manager.HasCapabilityAfterSafeMode(CapExtBridgeManage) {
		t.Fatalf("plugin stopped by Safe Mode must remain eligible for bridge resume")
	}
	if err := manager.Disable(context.Background(), running); err != nil {
		t.Fatal(err)
	}
	if manager.HasCapabilityAfterSafeMode(CapExtBridgeManage) {
		t.Fatalf("explicitly disabled plugin must not authorize Safe Mode resume")
	}

	manager.UseEnableGate(extBridgeAuditGate{rejectID: gated})
	if _, err := manager.Enable(context.Background(), gated); err == nil {
		t.Fatalf("expected enable gate to block %s", gated)
	}
	if manager.Get2(gated).State != StateBlocked {
		t.Fatalf("gated plugin state = %s, want %s", manager.Get2(gated).State, StateBlocked)
	}
	if !manager.HasCapabilityInStates(CapExtBridgeManage, StateEnabled, StateBlocked) {
		t.Fatalf("generic blocked-state query should still see the gated capability owner")
	}
	if manager.HasCapabilityAfterSafeMode(CapExtBridgeManage) {
		t.Fatalf("a plugin blocked by an enable gate must not authorize Safe Mode resume")
	}
}

type extBridgeAuditGate struct {
	rejectID string
}

func (g extBridgeAuditGate) CheckEnable(_ context.Context, id string) (string, string) {
	if id == g.rejectID {
		return "PLUGIN_GATED", "blocked by test gate"
	}
	return "", ""
}

func TestExtBridgeUpdateLifecyclePreservesGrantAndRunsStartHook(t *testing.T) {
	root := t.TempDir()
	db, err := storage.Open(filepath.Join(root, "plugins.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = db.Close() })

	const id = "audit.ext-update"
	capabilities := []string{CapUISettings, CapExtBridgeManage}
	first := extBridgeAuditBundle(id, "1.0.0", capabilities)
	second := extBridgeAuditBundle(id, "1.1.0", capabilities)
	sets := OfficialDigestSets(func() (map[string]map[string][]string, error) {
		return map[string]map[string][]string{
			id: {
				"1.0.0": {ContentDigest(first)},
				"1.1.0": {ContentDigest(second)},
			},
		}, nil
	})
	safe := false
	manager, err := New(db, func() bool { return safe }, WithDataDir(root), WithOfficialSets(sets))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = manager.Close() })

	hooks := &extBridgeAuditHooks{}
	manager.UseOnPluginStart(hooks.start)
	manager.UseOnPluginStop(hooks.stop)
	if err := manager.ReleaseBundled(context.Background(), map[string]map[string][]byte{id: first}); err != nil {
		t.Fatal(err)
	}
	if _, err := manager.Enable(context.Background(), id); err != nil {
		t.Fatal(err)
	}
	if err := manager.Disable(context.Background(), id); err != nil {
		t.Fatal(err)
	}
	_, stops := hooks.snapshots()
	if len(stops) != 1 || stops[0].reason != StopReasonDisable {
		t.Fatalf("explicit disable reasons = %#v, want disable", stops)
	}
	if _, err := manager.Enable(context.Background(), id); err != nil {
		t.Fatal(err)
	}

	hooks.reset()
	if err := manager.ReleaseBundled(context.Background(), map[string]map[string][]byte{id: second}); err != nil {
		t.Fatal(err)
	}
	starts, stops := hooks.snapshots()
	if len(stops) != 1 || stops[0].reason != StopReasonUpdate {
		t.Fatalf("bundled upgrade stop reasons = %#v, want update", stops)
	}
	if len(starts) != 1 || starts[0] != id {
		t.Fatalf("bundled upgrade start hooks = %v, want [%s]", starts, id)
	}
	if got := manager.Get2(id); got.Version != "1.1.0" || !got.Enabled {
		t.Fatalf("plugin after bundled upgrade = %+v", got)
	}
	if !manager.HasEnabledCapability(CapExtBridgeManage) {
		t.Fatalf("upgraded official plugin lost its effective extbridge capability")
	}

	hooks.reset()
	if err := manager.disableInternal(context.Background(), id, false); err != nil {
		t.Fatal(err)
	}
	_, stops = hooks.snapshots()
	if len(stops) != 1 || stops[0].reason != StopReasonUpdate {
		t.Fatalf("official update stop reasons = %#v, want update", stops)
	}
	if _, err := manager.Enable(context.Background(), id); err != nil {
		t.Fatal(err)
	}

	hooks.reset()
	safe = true
	manager.EnforceSafeMode()
	safe = false
	_, stops = hooks.snapshots()
	if len(stops) != 1 || stops[0].reason != StopReasonSafeMode {
		t.Fatalf("Safe Mode stop reasons = %#v, want safe mode", stops)
	}
	if !manager.HasCapabilityAfterSafeMode(CapExtBridgeManage) {
		t.Fatalf("Safe Mode blocked plugin must remain resumable")
	}
	if _, err := manager.Enable(context.Background(), id); err != nil {
		t.Fatal(err)
	}

	hooks.reset()
	if err := manager.Close(); err != nil {
		t.Fatal(err)
	}
	_, stops = hooks.snapshots()
	if len(stops) != 1 || stops[0].reason != StopReasonShutdown {
		t.Fatalf("shutdown stop reasons = %#v, want shutdown", stops)
	}
	records, err := loadRecords(context.Background(), db)
	if err != nil {
		t.Fatal(err)
	}
	if len(records) != 1 || !records[0].desired || records[0].state != StateDisabled {
		t.Fatalf("shutdown record = %+v, want disabled state with desired=true", records)
	}
}
