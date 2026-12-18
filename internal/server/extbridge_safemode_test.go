package server

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"

	"enhancedkimi/internal/extbridge"
	"enhancedkimi/internal/plugins"
	"enhancedkimi/internal/security"
	"enhancedkimi/internal/storage"
	bundled "enhancedkimi/plugins"
)

func TestSettingsToggleSafeModePausesAndResumesExtBridge(t *testing.T) {
	root := t.TempDir()
	db, err := storage.Open(filepath.Join(root, "safemode.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()

	guard := security.New("127.0.0.1:1")
	app, err := NewWithNative(db, guard, false, "", NativeOptions{
		Home:    filepath.Join(root, "kimi-home"),
		DataDir: root,
	})
	if err != nil {
		t.Fatal(err)
	}
	defer app.Close()

	disk, err := bundled.LoadDiskPlugins("../../plugins")
	if err != nil {
		t.Fatal(err)
	}
	if err := app.pluginManager.ReleaseBundled(context.Background(), map[string]map[string][]byte{
		"kimicode-plus.browser-ext": disk["kimicode-plus.browser-ext"],
	}); err != nil {
		t.Fatal(err)
	}
	if _, err := app.pluginManager.Enable(context.Background(), "kimicode-plus.browser-ext"); err != nil {
		t.Fatal(err)
	}

	silent := true
	livePAC := ""
	mgr := extbridge.NewManager(extbridge.Options{
		StateDir:        filepath.Join(root, "extbridge-test"),
		SharedLeasePath: filepath.Join(root, "lease.json"),
		SilentSysProxy:  &silent,
		VerifyTrust:     func(context.Context, string, []byte, string) (bool, error) { return true, nil },
		InspectSysProxy: func(context.Context, int) extbridge.SystemProxyStatus {
			return extbridge.SystemProxyStatus{Supported: true, ConfiguredURL: livePAC}
		},
		ApplySysProxy: func(_ context.Context, _ string, pacURL string) error {
			livePAC = pacURL
			return nil
		},
		RestoreSysProxy: func(context.Context, string, int) error {
			livePAC = ""
			return nil
		},
	})
	app.native.UseExtBridge(mgr)

	if _, err := app.native.Action(context.Background(), "extbridge.takeover", json.RawMessage(`{"enabled":true,"port":28873,"autoSystemProxy":true}`)); err != nil {
		t.Fatalf("takeover: %v", err)
	}
	if mgr.ListenPort() != 28873 || !extbridge.IsOurPACURL(livePAC, 28873) {
		t.Fatalf("expected extbridge running before safe mode: port=%d pac=%q", mgr.ListenPort(), livePAC)
	}

	putSafe := func(safe bool) {
		t.Helper()
		settings, err := app.Settings.Get()
		if err != nil {
			t.Fatal(err)
		}
		settings.SafeMode = safe
		b, _ := json.Marshal(settings)
		req := httptest.NewRequest(http.MethodPut, "http://127.0.0.1:1/enhance/v1/settings", bytes.NewReader(b))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Authorization", "Bearer "+guard.PairingToken())
		rec := httptest.NewRecorder()
		app.Handler.ServeHTTP(rec, req)
		if rec.Code != http.StatusOK {
			t.Fatalf("PUT settings safe=%v: %d %s", safe, rec.Code, rec.Body.String())
		}
	}

	putSafe(true)
	if mgr.ListenPort() != 0 || livePAC != "" {
		t.Fatalf("expected safe mode ON to pause extbridge: port=%d pac=%q", mgr.ListenPort(), livePAC)
	}

	putSafe(false)
	if mgr.ListenPort() != 28873 || !extbridge.IsOurPACURL(livePAC, 28873) {
		t.Fatalf("expected safe mode OFF to resume extbridge: port=%d pac=%q", mgr.ListenPort(), livePAC)
	}
}

func TestExtBridgeLifecycleDrivenByCapabilityNotPluginID(t *testing.T) {
	root := t.TempDir()
	db, err := storage.Open(filepath.Join(root, "cap-lifecycle.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()

	guard := security.New("127.0.0.1:1")
	app, err := NewWithNative(db, guard, false, "", NativeOptions{
		Home:    filepath.Join(root, "kimi-home"),
		DataDir: root,
	})
	if err != nil {
		t.Fatal(err)
	}
	defer app.Close()

	installLocal := func(id string, caps []string) {
		t.Helper()
		dir := filepath.Join(root, "pkg-"+id)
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
		ctx := context.Background()
		preview, err := app.pluginManager.Preview(ctx, dir)
		if err != nil {
			t.Fatalf("Preview(%s): %v", id, err)
		}
		granted := append([]string(nil), caps...)
		if _, err := app.pluginManager.Install(ctx, plugins.InstallRequest{
			Root:              dir,
			PackageDigest:     preview.PackageDigest,
			Capabilities:      &granted,
			ConfirmPrivileged: true,
		}); err != nil {
			t.Fatalf("Install(%s): %v", id, err)
		}
		if _, err := app.pluginManager.Enable(ctx, id); err != nil {
			t.Fatalf("Enable(%s): %v", id, err)
		}
	}

	installLocal("local.custom-ext-owner", []string{plugins.CapUISettings, plugins.CapExtBridgeManage})
	installLocal("local.unrelated-plugin", []string{plugins.CapUISettings})

	silent := true
	livePAC := ""
	mgr := extbridge.NewManager(extbridge.Options{
		StateDir:        filepath.Join(root, "extbridge-cap"),
		SharedLeasePath: filepath.Join(root, "lease.json"),
		SilentSysProxy:  &silent,
		VerifyTrust:     func(context.Context, string, []byte, string) (bool, error) { return true, nil },
		InspectSysProxy: func(context.Context, int) extbridge.SystemProxyStatus {
			return extbridge.SystemProxyStatus{Supported: true, ConfiguredURL: livePAC}
		},
		ApplySysProxy: func(_ context.Context, _ string, pacURL string) error {
			livePAC = pacURL
			return nil
		},
		RestoreSysProxy: func(context.Context, string, int) error {
			livePAC = ""
			return nil
		},
	})
	app.native.UseExtBridge(mgr)

	if _, err := app.native.Action(context.Background(), "extbridge.takeover", json.RawMessage(`{"enabled":true,"port":28874,"autoSystemProxy":true}`)); err != nil {
		t.Fatalf("takeover: %v", err)
	}

	// Disabling an unrelated plugin must not stop extbridge.
	if err := app.pluginManager.Disable(context.Background(), "local.unrelated-plugin"); err != nil {
		t.Fatalf("disable unrelated: %v", err)
	}
	if mgr.ListenPort() != 28874 || !extbridge.IsOurPACURL(livePAC, 28874) {
		t.Fatalf("unrelated plugin disable stopped extbridge: port=%d pac=%q", mgr.ListenPort(), livePAC)
	}

	// Disabling the non-hardcoded plugin that owns extbridge:manage must stop extbridge.
	if err := app.pluginManager.Disable(context.Background(), "local.custom-ext-owner"); err != nil {
		t.Fatalf("disable custom ext owner: %v", err)
	}
	if mgr.ListenPort() != 0 || livePAC != "" {
		t.Fatalf("expected disabling extbridge:manage owner to stop extbridge: port=%d pac=%q", mgr.ListenPort(), livePAC)
	}
}
