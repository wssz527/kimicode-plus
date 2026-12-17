package plugins

import (
	"encoding/json"
	"testing"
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
	sanitized, err := validatePluginExtBridgePayload(json.RawMessage(`{"enabled":true,"port":28767,"targetModelId":" m/a ","smuggled":"x"}`))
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
	if out["targetModelId"] != "m/a" || out["enabled"] != true {
		t.Fatalf("unexpected sanitized output: %+v", out)
	}
}
