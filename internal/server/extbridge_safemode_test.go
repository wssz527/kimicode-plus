package server

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"testing"

	"enhancedkimi/internal/extbridge"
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
