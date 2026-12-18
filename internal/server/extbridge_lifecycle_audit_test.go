package server

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"

	"enhancedkimi/internal/extbridge"
	"enhancedkimi/internal/plugins"
	"enhancedkimi/internal/security"
	"enhancedkimi/internal/storage"
)

type extBridgeAuditProxy struct {
	mu  sync.Mutex
	pac string
}

func (p *extBridgeAuditProxy) inspect(context.Context, int) extbridge.SystemProxyStatus {
	p.mu.Lock()
	defer p.mu.Unlock()
	return extbridge.SystemProxyStatus{Supported: true, ConfiguredURL: p.pac}
}

func (p *extBridgeAuditProxy) apply(_ context.Context, _ string, pacURL string) error {
	p.mu.Lock()
	p.pac = pacURL
	p.mu.Unlock()
	return nil
}

func (p *extBridgeAuditProxy) restore(context.Context, string, int) error {
	p.mu.Lock()
	p.pac = ""
	p.mu.Unlock()
	return nil
}

func (p *extBridgeAuditProxy) current() string {
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.pac
}

type extBridgeAuditHarness struct {
	t     *testing.T
	app   *App
	guard *security.Guard
	root  string
	mgr   *extbridge.Manager
	proxy *extBridgeAuditProxy
}

func newExtBridgeAuditHarness(t *testing.T) *extBridgeAuditHarness {
	t.Helper()
	root := t.TempDir()
	db, err := storage.Open(filepath.Join(root, "audit.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = db.Close() })

	guard := security.New("127.0.0.1:1")
	app, err := NewWithNative(db, guard, false, "", NativeOptions{
		Home:    filepath.Join(root, "kimi-home"),
		DataDir: root,
	})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = app.Close() })

	proxy := &extBridgeAuditProxy{}
	silent := true
	mgr := extbridge.NewManager(extbridge.Options{
		StateDir:        filepath.Join(root, "extbridge-audit"),
		SharedLeasePath: filepath.Join(root, "lease.json"),
		SilentSysProxy:  &silent,
		VerifyTrust:     func(context.Context, string, []byte, string) (bool, error) { return true, nil },
		InspectSysProxy: proxy.inspect,
		ApplySysProxy:   proxy.apply,
		RestoreSysProxy: proxy.restore,
	})
	app.native.UseExtBridge(mgr)
	return &extBridgeAuditHarness{t: t, app: app, guard: guard, root: root, mgr: mgr, proxy: proxy}
}

func (h *extBridgeAuditHarness) install(id string, capabilities []string) {
	h.t.Helper()
	source := filepath.Join(h.root, "pkg-"+id)
	if err := os.MkdirAll(source, 0o755); err != nil {
		h.t.Fatal(err)
	}
	manifest, _ := json.Marshal(map[string]any{
		"id":           id,
		"name":         id,
		"version":      "1.0.0",
		"apiVersion":   2,
		"hostVersions": []string{"1.*"},
		"entry":        map[string]string{"renderer": "renderer.js"},
		"capabilities": capabilities,
	})
	for name, data := range map[string][]byte{
		"plugin.json": manifest,
		"renderer.js": []byte("export function activate() {}\n"),
		"LICENSE":     []byte("MIT\n"),
	} {
		if err := os.WriteFile(filepath.Join(source, name), data, 0o644); err != nil {
			h.t.Fatal(err)
		}
	}
	preview, err := h.app.pluginManager.Preview(context.Background(), source)
	if err != nil {
		h.t.Fatalf("Preview(%s): %v", id, err)
	}
	grants := append([]string(nil), capabilities...)
	if _, err := h.app.pluginManager.Install(context.Background(), plugins.InstallRequest{
		Root:              source,
		PackageDigest:     preview.PackageDigest,
		Capabilities:      &grants,
		ConfirmPrivileged: true,
	}); err != nil {
		h.t.Fatalf("Install(%s): %v", id, err)
	}
}

func (h *extBridgeAuditHarness) enable(id string) string {
	h.t.Helper()
	plugin, err := h.app.pluginManager.Enable(context.Background(), id)
	if err != nil {
		h.t.Fatalf("Enable(%s): %v", id, err)
	}
	if plugin.Token == "" {
		h.t.Fatalf("Enable(%s) returned no token", id)
	}
	return plugin.Token
}

func (h *extBridgeAuditHarness) takeover(port int) {
	h.t.Helper()
	payload := json.RawMessage(fmt.Sprintf(`{"enabled":true,"port":%d,"autoSystemProxy":true}`, port))
	if _, err := h.app.native.Action(context.Background(), "extbridge.takeover", payload); err != nil {
		h.t.Fatalf("takeover: %v", err)
	}
	if h.mgr.ListenPort() != port || !extbridge.IsOurPACURL(h.proxy.current(), port) {
		h.t.Fatalf("bridge did not start: port=%d pac=%q", h.mgr.ListenPort(), h.proxy.current())
	}
}

func (h *extBridgeAuditHarness) persistedEnabled() bool {
	h.t.Helper()
	value, _ := h.app.native.ExtBridgeState(context.Background())["enabled"].(bool)
	return value
}

func (h *extBridgeAuditHarness) fatalReport(id, token string) {
	h.t.Helper()
	body := fmt.Sprintf(`{"token":%q,"params":{"message":"activation failed","code":"PLUGIN_CRASH","fatal":true}}`, token)
	req := httptest.NewRequest(http.MethodPost, "http://127.0.0.1:1/enhance/v1/plugin-runtime/report.error", strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+h.guard.PairingToken())
	rec := httptest.NewRecorder()
	h.app.Handler.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		h.t.Fatalf("fatal report: %d %s", rec.Code, rec.Body.String())
	}
}

func (h *extBridgeAuditHarness) putSafe(safe bool) {
	h.t.Helper()
	settings, err := h.app.Settings.Get()
	if err != nil {
		h.t.Fatal(err)
	}
	settings.SafeMode = safe
	body, _ := json.Marshal(settings)
	req := httptest.NewRequest(http.MethodPut, "http://127.0.0.1:1/enhance/v1/settings", bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+h.guard.PairingToken())
	rec := httptest.NewRecorder()
	h.app.Handler.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		h.t.Fatalf("PUT settings safe=%v: %d %s", safe, rec.Code, rec.Body.String())
	}
}

func TestExtBridgeStopsWhenLastTamperedOwnerFails(t *testing.T) {
	h := newExtBridgeAuditHarness(t)
	h.install("audit.ext-first", []string{plugins.CapUISettings, plugins.CapExtBridgeManage})
	h.install("audit.ext-last", []string{plugins.CapUISettings, plugins.CapExtBridgeManage})
	h.enable("audit.ext-first")
	token := h.enable("audit.ext-last")
	h.takeover(28883)

	if err := h.app.pluginManager.Disable(context.Background(), "audit.ext-first"); err != nil {
		t.Fatal(err)
	}
	if h.mgr.ListenPort() != 28883 {
		t.Fatalf("disabling one of two capability owners stopped the bridge")
	}

	installedFile := filepath.Join(h.root, "plugins", "audit.ext-last", "renderer.js")
	if err := os.WriteFile(installedFile, []byte("export function activate() { tampered(); }\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	if h.app.pluginManager.PluginHasCapability("audit.ext-last", plugins.CapExtBridgeManage) {
		t.Fatalf("tampered plugin still exposes an effective capability")
	}
	if !h.app.pluginManager.PluginGrantedCapability("audit.ext-last", plugins.CapExtBridgeManage) {
		t.Fatalf("tampered plugin lost its stored grant used for teardown")
	}

	h.fatalReport("audit.ext-last", token)
	if h.mgr.ListenPort() != 0 || h.proxy.current() != "" {
		t.Fatalf("faulted last owner left bridge running: port=%d pac=%q", h.mgr.ListenPort(), h.proxy.current())
	}
	if h.persistedEnabled() {
		t.Fatalf("failure stop did not clear the persisted enabled preference")
	}
}

func TestExtBridgeResumesOnStartAndStopsForTamperedLastUninstall(t *testing.T) {
	h := newExtBridgeAuditHarness(t)
	const id = "audit.ext-install"
	h.install(id, []string{plugins.CapUISettings, plugins.CapExtBridgeManage})
	h.takeover(28884)

	h.app.native.ExtBridgePauseForSafeMode(context.Background())
	if h.mgr.ListenPort() != 0 || !h.persistedEnabled() {
		t.Fatalf("temporary pause should stop live relay but preserve preference: port=%d enabled=%v", h.mgr.ListenPort(), h.persistedEnabled())
	}
	h.enable(id)
	if h.mgr.ListenPort() != 28884 || !extbridge.IsOurPACURL(h.proxy.current(), 28884) {
		t.Fatalf("enabling the capability owner did not resume bridge: port=%d pac=%q", h.mgr.ListenPort(), h.proxy.current())
	}

	installedFile := filepath.Join(h.root, "plugins", id, "renderer.js")
	if err := os.WriteFile(installedFile, []byte("export function activate() { tampered(); }\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := h.app.pluginManager.UninstallWithOptions(context.Background(), id, false); err != nil {
		t.Fatal(err)
	}
	if h.mgr.ListenPort() != 0 || h.proxy.current() != "" {
		t.Fatalf("uninstalling tampered last owner left bridge running: port=%d pac=%q", h.mgr.ListenPort(), h.proxy.current())
	}
	if h.persistedEnabled() {
		t.Fatalf("uninstall did not clear the persisted enabled preference")
	}
}

type extBridgeAuditRejectGate struct {
	id string
}

func (g extBridgeAuditRejectGate) CheckEnable(_ context.Context, id string) (string, string) {
	if id == g.id {
		return "PLUGIN_GATED", "blocked by test gate"
	}
	return "", ""
}

func TestSafeModeDoesNotResumeForGateBlockedExtBridgeOwner(t *testing.T) {
	h := newExtBridgeAuditHarness(t)
	const id = "audit.ext-gated"
	h.install(id, []string{plugins.CapUISettings, plugins.CapExtBridgeManage})
	h.app.pluginManager.UseEnableGate(extBridgeAuditRejectGate{id: id})
	if _, err := h.app.pluginManager.Enable(context.Background(), id); err == nil {
		t.Fatalf("expected enable gate to block %s", id)
	}
	if got := h.app.pluginManager.Get2(id); got.State != plugins.StateBlocked {
		t.Fatalf("gated plugin state = %s, want %s", got.State, plugins.StateBlocked)
	}

	h.takeover(28885)
	h.putSafe(true)
	h.putSafe(false)
	if h.mgr.ListenPort() != 0 || h.proxy.current() != "" {
		t.Fatalf("Safe Mode exit resumed bridge for an unrelated BLOCKED plugin: port=%d pac=%q", h.mgr.ListenPort(), h.proxy.current())
	}
}
