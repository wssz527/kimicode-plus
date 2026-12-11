package plugins

import (
	"context"
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"sync"
	"testing"

	"enhancedkimi/internal/storage"
)

// recordingCore captures the native actions a plugin dispatches, so the tests can
// verify both the authorization outcome and the payload the core received.
type recordingCore struct {
	mu      sync.Mutex
	actions []string
	bodies  []json.RawMessage
}

func (c *recordingCore) Action(ctx context.Context, action string, payload json.RawMessage) (any, error) {
	c.mu.Lock()
	c.actions = append(c.actions, action)
	c.bodies = append(c.bodies, append(json.RawMessage(nil), payload...))
	c.mu.Unlock()
	return map[string]any{"ok": true, "action": action}, nil
}

func (c *recordingCore) Events() EventSource { return nil }

func (c *recordingCore) recorded(action string) (json.RawMessage, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	for index, name := range c.actions {
		if name == action {
			return c.bodies[index], true
		}
	}
	return nil, false
}

type stage3Fixture struct {
	manager *Manager
	core    *recordingCore
}

func newStage3Fixture(t *testing.T, manifest string, caps []string) stage3Fixture {
	t.Helper()
	ctx := context.Background()
	root := t.TempDir()
	db, err := storage.Open(filepath.Join(root, "plugins.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	core := &recordingCore{}
	manager, err := New(db, func() bool { return false }, WithDataDir(root), WithHostVersion("1.5.1"), WithCore(core))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { manager.Close() })

	src := t.TempDir()
	files := map[string]string{
		"plugin.json": manifest,
		"renderer.js": "export function activate() {}\n",
		"LICENSE":     "MIT\n",
	}
	for name, content := range files {
		if err := os.WriteFile(filepath.Join(src, name), []byte(content), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := manager.Install(ctx, InstallRequest{
		Root:              src,
		PackageDigest:     previewDigest(t, manager, src),
		Capabilities:      &caps,
		ConfirmPrivileged: true,
	}); err != nil {
		t.Fatalf("install failed: %v", err)
	}
	if _, err := manager.Enable(ctx, "test.stage3"); err != nil {
		t.Fatalf("enable failed: %v", err)
	}
	return stage3Fixture{manager: manager, core: core}
}

func (f stage3Fixture) token(t *testing.T) string {
	t.Helper()
	token, err := f.manager.Token("test.stage3")
	if err != nil {
		t.Fatal(err)
	}
	return token
}

func (f stage3Fixture) run(t *testing.T, action, payload string) (any, error) {
	t.Helper()
	return f.manager.runAction(context.Background(), "test.stage3", f.token(t), action, json.RawMessage(payload), nil)
}

const stage3Manifest = `{
  "id": "test.stage3",
  "name": "Stage3 Probe",
  "version": "1.0.0",
  "apiVersion": 2,
  "hostVersions": ["1.*"],
  "entry": {"renderer": "renderer.js"},
  "capabilities": ["config:read", "config:agent:write", "accounts:manage", "metrics:read", "automation:manage", "models:read", "models:write", "ui:provider-form"]
}`

func stage3AllCaps() []string {
	return []string{
		"config:read", "config:agent:write", "accounts:manage", "metrics:read",
		"automation:manage", "models:read", "models:write", "ui:provider-form",
	}
}

func TestStage3AuthorizedActionsReachCore(t *testing.T) {
	fixture := newStage3Fixture(t, stage3Manifest, stage3AllCaps())
	authorized := []struct{ action, payload string }{
		{"agents.pool.get", `{}`},
		{"agents.pool.set", `{"revision":"r"}`},
		{"agents.rules.get", `{}`},
		{"agents.rules.set", `{"revision":"r"}`},
		{"accounts.saveCurrent", `{}`},
		{"accounts.beginAdd", `{}`},
		{"accounts.completeAdd", `{}`},
		{"accounts.rename", `{"id":"a"}`},
		{"accounts.delete", `{"id":"a","confirm":true}`},
		{"automation.get", `{}`},
		{"automation.set", `{"idleKeepAlive":{"enabled":true}}`},
		{"keepalive.session.get", `{"id":"s1"}`},
		{"keepalive.session.set", `{"id":"s1","mode":"count","targetCount":2}`},
		{"sessions.compact", `{"id":"s1"}`},
		{"providers.modelSuggestion", `{"providerId":"p","model":"p/m"}`},
		{"providers.updateModel", `{"providerId":"p"}`},
		{"providers.updateModels", `{"providerId":"p","models":[{"model":"p/m"}]}`},
	}
	for _, item := range authorized {
		value, err := fixture.run(t, item.action, item.payload)
		if err != nil {
			t.Fatalf("%s should pass authorization, got %v", item.action, err)
		}
		result, ok := value.(map[string]any)
		if !ok || result["ok"] != true || result["action"] != item.action {
			t.Fatalf("%s reached the wrong core handler: %#v", item.action, value)
		}
	}
	if _, ok := fixture.core.recorded("accounts.delete"); !ok {
		t.Fatal("accounts.delete with confirm:true must reach the core")
	}
}

func TestStage3UnauthorizedActionsDenied(t *testing.T) {
	denied := []struct{ action, payload string }{
		{"agents.pool.set", `{"revision":"r"}`},
		{"agents.rules.set", `{"revision":"r"}`},
		{"accounts.saveCurrent", `{}`},
		{"accounts.beginAdd", `{}`},
		{"accounts.completeAdd", `{}`},
		{"accounts.rename", `{"id":"a"}`},
		{"accounts.delete", `{"id":"a","confirm":true}`},
		{"automation.set", `{}`},
		{"keepalive.session.set", `{"id":"s1","mode":"count","targetCount":2}`},
		{"sessions.compact", `{"id":"s1"}`},
		{"providers.updateModel", `{"providerId":"p"}`},
		{"providers.updateModels", `{"providerId":"p","models":[{"model":"p/m"}]}`},
		{"accounts.resetVault", `{}`},
	}
	for _, item := range denied {
		fixture := newStage3Fixture(t, stage3Manifest, []string{"metrics:read", "config:read", "models:read"})
		_, err := fixture.run(t, item.action, item.payload)
		if err == nil {
			t.Fatalf("%s must be denied without its capability", item.action)
		}
		api, ok := err.(*Error)
		if !ok || api.Status != http.StatusForbidden || api.Code != "PLUGIN_CAPABILITY_DENIED" {
			t.Fatalf("%s denial = %v, want 403 PLUGIN_CAPABILITY_DENIED", item.action, err)
		}
	}
}

func TestStage3ReadActionsStillNeedTheirCapability(t *testing.T) {
	// The storage-only grant reads a manifest that declares storage, so the
	// fixture grants exactly what that manifest declares and nothing else.
	storageManifest := `{
		"id": "test.stage3",
		"name": "Stage3 Probe",
		"version": "1.0.0",
		"apiVersion": 2,
		"hostVersions": ["1.*"],
		"entry": {"renderer": "renderer.js"},
		"capabilities": ["storage"]
	}`
	for _, action := range []string{"agents.pool.get", "agents.rules.get", "automation.get", "keepalive.session.get", "providers.modelSuggestion"} {
		fixture := newStage3Fixture(t, storageManifest, []string{"storage"})
		_, err := fixture.run(t, action, `{}`)
		if err == nil {
			t.Fatalf("%s must be denied without metrics/config capability", action)
		}
	}
}

func TestStage3AccountsResetVaultNeverReachable(t *testing.T) {
	fixture := newStage3Fixture(t, stage3Manifest, stage3AllCaps())
	_, err := fixture.run(t, "accounts.resetVault", `{}`)
	if err == nil {
		t.Fatal("accounts.resetVault must never be authorized, even with accounts:manage")
	}
	api, ok := err.(*Error)
	if !ok || api.Code != "PLUGIN_CAPABILITY_DENIED" {
		t.Fatalf("resetVault denial = %v, want PLUGIN_CAPABILITY_DENIED", err)
	}
}

func TestStage3AccountsDeleteRequiresConfirmFlag(t *testing.T) {
	fixture := newStage3Fixture(t, stage3Manifest, stage3AllCaps())
	for name, payload := range map[string]string{
		"missing confirm":   `{"id":"a"}`,
		"confirm false":     `{"id":"a","confirm":false}`,
		"confirm as string": `{"id":"a","confirm":"true"}`,
	} {
		_, err := fixture.run(t, "accounts.delete", payload)
		if err == nil {
			t.Fatalf("%s: accounts.delete must refuse without confirm:true", name)
		}
		api, ok := err.(*Error)
		if !ok || api.Status != http.StatusBadRequest || api.Code != "PLUGIN_CONFIRM_REQUIRED" {
			t.Fatalf("%s: error = %v, want 400 PLUGIN_CONFIRM_REQUIRED", name, err)
		}
	}
	if _, reached := fixture.core.recorded("accounts.delete"); reached {
		t.Fatal("accounts.delete must not reach the core without confirm:true")
	}

	if _, err := fixture.run(t, "accounts.delete", `{"id":"a","confirm":true}`); err != nil {
		t.Fatalf("confirm:true should pass through: %v", err)
	}
	if _, reached := fixture.core.recorded("accounts.delete"); !reached {
		t.Fatal("accounts.delete with confirm:true should reach the core")
	}
}

func TestStage3KeepaliveEventScopeIsolated(t *testing.T) {
	withManage := newStage3Fixture(t, stage3Manifest, stage3AllCaps())
	if grants, err := ParseCapabilities(stage3AllCaps()); err != nil || !EventScopeAllowed(grants, "keepalive") {
		t.Fatalf("automation:manage must unlock the keepalive scope: %v", err)
	}
	_ = withManage

	readOnly := []string{"metrics:read", "config:read", "models:read", "sessions:read"}
	grants, err := ParseCapabilities(readOnly)
	if err != nil {
		t.Fatal(err)
	}
	if EventScopeAllowed(grants, "keepalive") {
		t.Fatal("metrics:read must not unlock the keepalive scope")
	}
	if !EventScopeAllowed(grants, "automation") {
		t.Fatal("metrics:read should still unlock the automation counter scope")
	}
}

func TestStage3ProviderFormSlotKnownAndLegacySplit(t *testing.T) {
	manifest := `{
		"id": "test.stage3",
		"name": "Stage3 Probe",
		"version": "1.0.0",
		"apiVersion": 2,
		"hostVersions": ["1.*"],
		"entry": {"renderer": "renderer.js"},
		"capabilities": ["ui:provider-form"]
	}`
	if _, err := ParseManifest([]byte(manifest)); err != nil {
		t.Fatalf("ui:provider-form must be a known v2 capability: %v", err)
	}
	if !RequiresPrivilege(CapUIProviderForm) {
		t.Fatal("ui:provider-form must be a privileged capability")
	}

	fixture := newStage3Fixture(t, manifest, []string{"ui:provider-form"})
	_, err := fixture.run(t, "agents.pool.get", `{}`)
	if err == nil {
		t.Fatal("ui:provider-form alone must not unlock config reads")
	}
}

func TestStage3NewCapabilitiesNeverLegacyV0214(t *testing.T) {
	newCaps := []string{
		CapUIProviderForm, CapAutomationManage, CapConfigAgentWrite, CapModelsWrite,
		CapAccountsManage,
	}
	if IsLegacyV0214Capabilities(newCaps) {
		t.Fatal("post-v0.2.14 capabilities must not classify as legacy v0.2.14")
	}
	// A mixed list splits the whole entry into extendedPlugins, which is what
	// keeps an old client from receiving a name it cannot parse.
	if !IsLegacyV0214Capabilities([]string{CapConfigRead, CapStorage, "net:example.com", "credentials:token"}) {
		t.Fatal("a genuinely legacy list must still classify as legacy")
	}
	if IsLegacyV0214Capabilities([]string{CapConfigRead, CapModelsWrite}) {
		t.Fatal("one new capability must flip the whole list to extended")
	}
}

func TestStage3AccountsDeletePayloadForwarded(t *testing.T) {
	fixture := newStage3Fixture(t, stage3Manifest, stage3AllCaps())
	if _, err := fixture.run(t, "accounts.delete", `{"id":"acct-1","confirm":true}`); err != nil {
		t.Fatalf("delete rejected: %v", err)
	}
	body, ok := fixture.core.recorded("accounts.delete")
	if !ok {
		t.Fatal("payload must reach the core")
	}
	var sent map[string]any
	if json.Unmarshal(body, &sent) != nil || sent["id"] != "acct-1" || sent["confirm"] != true {
		t.Fatalf("core payload = %s, want id/confirm preserved", body)
	}
}

func TestPluginAutomationSetRejectsDisallowedSectionsAndRecoveryEntries(t *testing.T) {
	fixture := newStage3Fixture(t, stage3Manifest, stage3AllCaps())
	rejected := []string{
		`{}`,
		`{"idleKeepAlive":{}}`,
		`{"recovery":{}}`,
		`{"compaction":{}}`,
		`{"idleKeepAlive":{"enabled":true,"unknownField":1}}`,
		`{"idleKeepAlive":{"minutes":10}}`,
		`{"compaction":{"enabled":true,"unknownField":1}}`,
		`{"compaction":{"idleMinutes":2}}`,
		`{"keepAlive":{"enabled":true}}`,
		`{"recovery":{"enabled":true,"entries":[]}}`,
		`{"recovery":{"enabled":true,"unknownField":1}}`,
		`{"unknownSection":{}}`,
	}
	for _, payload := range rejected {
		if _, err := fixture.run(t, "automation.set", payload); err == nil {
			t.Fatalf("automation.set must reject %s", payload)
		} else if pe, ok := err.(*Error); !ok || pe.Status != http.StatusBadRequest || pe.Code != "PLUGIN_PARAMS_INVALID" {
			t.Fatalf("automation.set(%s) error = %v, want 400 PLUGIN_PARAMS_INVALID", payload, err)
		}
	}
	if _, reached := fixture.core.recorded("automation.set"); reached {
		t.Fatal("rejected automation.set payloads must never reach the core")
	}
	if _, err := fixture.run(t, "automation.set", `{"idleKeepAlive":{"enabled":true,"pinnedOnly":true},"compaction":{"enabled":true,"warmOnly":true,"pinnedOnly":true,"idleMinutes":25,"contextThreshold":60},"recovery":{"enabled":true,"intervalSeconds":60}}`); err != nil {
		t.Fatalf("valid partial automation.set rejected: %v", err)
	}
	if _, reached := fixture.core.recorded("automation.set"); !reached {
		t.Fatal("valid automation.set payload must reach the core")
	}
}

func TestStage3SessionsCompactRequiresAutomationManage(t *testing.T) {
	denied := newStage3Fixture(t, stage3Manifest, []string{"metrics:read", "config:read", "models:read"})
	if _, err := denied.run(t, "sessions.compact", `{"id":"s1"}`); err == nil {
		t.Fatal("sessions.compact must be denied without automation:manage")
	} else if api, ok := err.(*Error); !ok || api.Status != http.StatusForbidden || api.Code != "PLUGIN_CAPABILITY_DENIED" {
		t.Fatalf("sessions.compact denial = %v, want 403 PLUGIN_CAPABILITY_DENIED", err)
	}

	allowed := newStage3Fixture(t, stage3Manifest, stage3AllCaps())
	if _, err := allowed.run(t, "sessions.compact", `{"id":"s1","expectedContextRevision":"rev-1","expectedBindingEpoch":2}`); err != nil {
		t.Fatalf("sessions.compact with automation:manage failed: %v", err)
	}
	body, ok := allowed.core.recorded("sessions.compact")
	if !ok {
		t.Fatal("sessions.compact did not reach the core")
	}
	var got map[string]any
	if err := json.Unmarshal(body, &got); err != nil || got["id"] != "s1" || got["expectedContextRevision"] != "rev-1" || got["expectedBindingEpoch"] != float64(2) {
		t.Fatalf("sessions.compact forwarded unexpected payload: %s (%v)", body, err)
	}
}
