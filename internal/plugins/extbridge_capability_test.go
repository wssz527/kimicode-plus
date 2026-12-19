package plugins

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"testing"

	"enhancedkimi/internal/storage"
)

func TestExtBridgeCapabilityPrivilegeAndValidation(t *testing.T) {
	if !RequiresPrivilege(CapExtBridgeManage) {
		t.Fatalf("%s must be a privileged v2 capability", CapExtBridgeManage)
	}
	if IsLegacyV0214Capabilities([]string{CapUISettings, CapExtBridgeManage}) {
		t.Fatalf("%s must not be in legacy v0.2.14 capability set", CapExtBridgeManage)
	}

	grants, err := ParseCapabilities([]string{CapUISettings, CapUISettingsSlot, CapExtBridgeManage})
	if err != nil {
		t.Fatalf("ParseCapabilities: %v", err)
	}
	for _, action := range []string{
		"extbridge.status",
		"extbridge.save",
		"extbridge.takeover",
		"extbridge.cert.install",
		"extbridge.cert.uninstall",
		"extbridge.sysproxy.apply",
		"extbridge.sysproxy.restore",
		"extbridge.test",
	} {
		if err := grants.Authorize(action); err != nil {
			t.Fatalf("expected %s to be authorized with %s: %v", action, CapExtBridgeManage, err)
		}
		if err := (Grants{}).Authorize(action); err == nil {
			t.Fatalf("expected %s to be denied without grant", action)
		}
	}
	if !EventScopeAllowed(grants, "extbridge") {
		t.Fatalf("expected extbridge event scope to be allowed with %s", CapExtBridgeManage)
	}
	if EventScopeAllowed(Grants{}, "extbridge") {
		t.Fatalf("expected extbridge event scope to be denied without grant")
	}

	// Payload validation rejects bad port / types and strips unknown keys.
	if _, err := validatePluginExtBridgePayload(json.RawMessage(`{"port":80}`)); err == nil {
		t.Fatalf("expected port 80 to be rejected")
	}
	if _, err := validatePluginExtBridgePayload(json.RawMessage(`{"enabled":"yes"}`)); err == nil {
		t.Fatalf("expected non-bool enabled to be rejected")
	}
	if _, err := validatePluginExtBridgePayload(json.RawMessage(`{"modelSyncMode":"invalid"}`)); err == nil {
		t.Fatalf("expected invalid modelSyncMode to be rejected")
	}
	if _, err := validatePluginExtBridgePayload(json.RawMessage(`{"selectedModelIds":[123]}`)); err == nil {
		t.Fatalf("expected non-string selectedModelIds item to be rejected")
	}
	sanitized, err := validatePluginExtBridgePayload(json.RawMessage(`{"enabled":true,"hideOfficialModels":true,"port":28767,"targetModelId":" m/a ","modelSyncMode":"selected","selectedModelIds":[" m/a ","m/b","m/a"],"smuggled":"x"}`))
	if err != nil {
		t.Fatalf("validatePluginExtBridgePayload: %v", err)
	}
	var out map[string]any
	if err := json.Unmarshal(sanitized, &out); err != nil {
		t.Fatalf("unmarshal sanitized: %v", err)
	}
	if _, leaked := out["smuggled"]; leaked {
		t.Fatalf("smuggled key leaked through validator: %+v", out)
	}
	if out["targetModelId"] != "m/a" || out["enabled"] != true || out["hideOfficialModels"] != true || out["modelSyncMode"] != "selected" {
		t.Fatalf("unexpected sanitized output: %+v", out)
	}
	sel, ok := out["selectedModelIds"].([]any)
	if !ok || len(sel) != 2 || sel[0] != "m/a" || sel[1] != "m/b" {
		t.Fatalf("unexpected sanitized selectedModelIds: %+v", out["selectedModelIds"])
	}
}

func TestManagerCapabilityQueriesAcrossLifecycleStates(t *testing.T) {
	root := t.TempDir()
	db, err := storage.Open(filepath.Join(root, "caps.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()

	safe := false
	mgr, err := New(db, func() bool { return safe }, WithDataDir(root))
	if err != nil {
		t.Fatal(err)
	}
	defer mgr.Close()

	writeLocal := func(id string, caps []string) string {
		dir := filepath.Join(root, "src-"+id)
		if err := os.MkdirAll(dir, 0o755); err != nil {
			t.Fatal(err)
		}
		manifest, _ := json.Marshal(map[string]any{
			"id":           id,
			"name":         id,
			"version":      "1.0.0",
			"apiVersion":   2,
			"hostVersions": []string{"1.*"},
			"entry":        map[string]string{"renderer": "renderer.js"},
			"capabilities": caps,
		})
		if err := os.WriteFile(filepath.Join(dir, "plugin.json"), manifest, 0o644); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(dir, "renderer.js"), []byte("export function activate() {}\n"), 0o644); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(dir, "LICENSE"), []byte("MIT\n"), 0o644); err != nil {
			t.Fatal(err)
		}
		return dir
	}

	ctx := context.Background()
	extDir := writeLocal("custom.ext-bridge", []string{CapUISettings, CapExtBridgeManage})
	preview, err := mgr.Preview(ctx, extDir)
	if err != nil {
		t.Fatalf("Preview: %v", err)
	}
	caps := []string{CapUISettings, CapExtBridgeManage}
	if _, err := mgr.Install(ctx, InstallRequest{
		Root:              extDir,
		PackageDigest:     preview.PackageDigest,
		Capabilities:      &caps,
		ConfirmPrivileged: true,
	}); err != nil {
		t.Fatalf("Install: %v", err)
	}

	if !mgr.PluginHasCapability("custom.ext-bridge", CapExtBridgeManage) {
		t.Fatalf("installed plugin must report %s", CapExtBridgeManage)
	}
	if mgr.HasEnabledCapability(CapExtBridgeManage) {
		t.Fatalf("disabled plugin must not satisfy HasEnabledCapability")
	}
	if _, err := mgr.Enable(ctx, "custom.ext-bridge"); err != nil {
		t.Fatalf("Enable: %v", err)
	}
	if !mgr.HasEnabledCapability(CapExtBridgeManage) {
		t.Fatalf("enabled plugin must satisfy HasEnabledCapability")
	}

	// Safe Mode blocks the plugin but preserves its capability in StateBlocked.
	safe = true
	mgr.EnforceSafeMode()
	if mgr.HasEnabledCapability(CapExtBridgeManage) {
		t.Fatalf("safe-mode blocked plugin must not be enabled")
	}
	if !mgr.HasCapabilityInStates(CapExtBridgeManage, StateEnabled, StateBlocked) {
		t.Fatalf("safe-mode blocked plugin must match StateBlocked capability query")
	}

	// Tampering with installed plugin files invalidates privileged capabilities.
	installedFile := filepath.Join(root, "plugins", "custom.ext-bridge", "renderer.js")
	if err := os.WriteFile(installedFile, []byte("export function activate() { /* tampered */ }\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	if mgr.PluginHasCapability("custom.ext-bridge", CapExtBridgeManage) {
		t.Fatalf("tampered plugin must lose privileged capability %s", CapExtBridgeManage)
	}
	if mgr.HasCapabilityInStates(CapExtBridgeManage, StateEnabled, StateBlocked) {
		t.Fatalf("tampered plugin must not satisfy HasCapabilityInStates")
	}
}
