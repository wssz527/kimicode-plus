package server

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
	"time"

	"enhancedkimi/internal/security"
	"enhancedkimi/internal/storage"
)

func TestRealLoopbackCoreLifecycle(t *testing.T) {
	db, err := storage.Open(filepath.Join(t.TempDir(), "integration.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	listener, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	guard := security.New(listener.Addr().String())
	// A real plugin root so the bundled plugin is released and the safe-mode
	// check runs against an install that actually exists.
	app, err := NewWithNative(db, guard, false, "", NativeOptions{DataDir: t.TempDir()})
	if err != nil {
		listener.Close()
		t.Fatal(err)
	}
	defer app.Close()
	ts := httptest.NewUnstartedServer(app.Handler)
	ts.Listener.Close()
	ts.Listener = listener
	ts.Start()
	defer ts.Close()
	request := func(method, path string, body any, token string) (int, []byte) {
		t.Helper()
		var reader io.Reader
		if body != nil {
			b, e := json.Marshal(body)
			if e != nil {
				t.Fatal(e)
			}
			reader = bytes.NewReader(b)
		}
		r, e := http.NewRequest(method, ts.URL+"/enhance/v1"+path, reader)
		if e != nil {
			t.Fatal(e)
		}
		r.Header.Set("Content-Type", "application/json")
		if token != "" {
			r.Header.Set("Authorization", "Bearer "+token)
		}
		res, e := ts.Client().Do(r)
		if e != nil {
			t.Fatal(e)
		}
		defer res.Body.Close()
		b, _ := io.ReadAll(res.Body)
		return res.StatusCode, b
	}
	code, _ := request("GET", "/health", nil, "")
	if code != 401 {
		t.Fatalf("unauthenticated health %d", code)
	}
	code, b := request("GET", "/health", nil, guard.PairingToken())
	if code != 200 {
		t.Fatal(string(b))
	}
	var health struct {
		Status  string   `json:"status"`
		Modules []Module `json:"modules"`
	}
	if err = json.Unmarshal(b, &health); err != nil {
		t.Fatal(err)
	}
	if health.Status != "OK" {
		t.Fatal(health.Status)
	}
	for _, m := range health.Modules {
		if m.State != "READY" {
			t.Fatalf("module not ready %+v", m)
		}
	}
	code, b = request("GET", "/settings", nil, guard.PairingToken())
	if code != 200 {
		t.Fatal(string(b))
	}
	var settings map[string]any
	json.Unmarshal(b, &settings)
	settings["safeMode"] = true
	code, b = request("PUT", "/settings", settings, guard.PairingToken())
	if code != 200 {
		t.Fatal(string(b))
	}
	if !app.Settings.Safe() {
		t.Fatal("safe mode not applied")
	}
	code, _ = request("PUT", "/settings", settings, guard.PairingToken())
	if code != 409 {
		t.Fatal("settings CAS not enforced")
	}
	code, b = request("POST", "/plugins/kimicode-plus.monitor/enable", nil, guard.PairingToken())
	if code != 409 || !bytes.Contains(b, []byte("SAFE_MODE")) {
		t.Fatalf("expected safe mode to block the bundled monitor, got %d %s", code, b)
	}
	_, b = request("GET", "/settings", nil, guard.PairingToken())
	json.Unmarshal(b, &settings)
	settings["safeMode"] = false
	code, b = request("PUT", "/settings", settings, guard.PairingToken())
	if code != 200 {
		t.Fatal(string(b))
	}
	root := installSyntheticPlugin(t, app)
	_, b = request("POST", "/plugins/preview", map[string]any{"root": root}, guard.PairingToken())
	var previewed struct {
		PackageDigest string `json:"packageDigest"`
	}
	if err := json.Unmarshal(b, &previewed); err != nil || previewed.PackageDigest == "" {
		t.Fatalf("preview synthetic plugin: %s", b)
	}
	code, b = request("POST", "/plugins/install", map[string]any{"root": root, "packageDigest": previewed.PackageDigest, "capabilities": []string{"storage"}}, guard.PairingToken())
	if code != 201 {
		t.Fatalf("install synthetic plugin: %d %s", code, b)
	}
	var installed struct {
		ID string `json:"id"`
	}
	json.Unmarshal(b, &installed)
	code, b = request("POST", "/plugins/"+installed.ID+"/enable", nil, guard.PairingToken())
	if code != 200 {
		t.Fatalf("enable synthetic plugin: %d %s", code, b)
	}
	code, b = request("POST", "/pair", map[string]any{"pairingToken": guard.PairingToken(), "permissions": []string{"models:read"}}, "")
	if code != 200 {
		t.Fatal(string(b))
	}
	var grant struct {
		Token string `json:"sessionToken"`
	}
	json.Unmarshal(b, &grant)
	// The retired standalone workbench routes answer 404 on every method; the
	// scoped-read surface below proves the pair permission still gates the core.
	code, _ = request("GET", "/gateways", nil, grant.Token)
	if code != 404 {
		t.Fatal("retired gateways route must answer 404")
	}
	code, _ = request("GET", "/chat/threads", nil, grant.Token)
	if code != 403 {
		t.Fatal("scope isolation failed")
	}
}

// installSyntheticPlugin stages a minimal local plugin inside the App's plugin
// data directory and returns its preview root for the install request.
func installSyntheticPlugin(t *testing.T, app *App) string {
	t.Helper()
	root := filepath.Join(app.pluginManager.DataDir(), "synthetic-src")
	if err := os.MkdirAll(root, 0o700); err != nil {
		t.Fatal(err)
	}
	manifest := `{"id":"synthetic.lifecycle","name":"Lifecycle","version":"1.0.0","apiVersion":1,"hostVersions":["1.*"],"entry":{"renderer":"renderer.js"},"capabilities":["storage"]}`
	for name, content := range map[string]string{
		"plugin.json": manifest,
		"renderer.js": "export function activate(){}\n",
		"LICENSE":     "MIT\n",
	} {
		if err := os.WriteFile(filepath.Join(root, name), []byte(content), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	return root
}
func TestModuleMigrationFailureIsIsolated(t *testing.T) {
	db, err := storage.Open(filepath.Join(t.TempDir(), "fault.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if err = storage.Migrate(db, "registry", []string{`SELECT 1;`}); err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec(`UPDATE schema_versions SET version=999 WHERE module='registry'`); err != nil {
		t.Fatal(err)
	}
	app, err := New(db, security.New("127.0.0.1:1"), false)
	if err != nil {
		t.Fatal(err)
	}
	defer app.Close()
	found := false
	for _, m := range app.modules {
		if m.ID == "registry" {
			found = m.State == "FAULTED"
		}
	}
	if !found {
		t.Fatal("newer registry DB was not isolated")
	}
	if _, err = app.Settings.Get(); err != nil {
		t.Fatal("core settings unavailable after registry fault")
	}
}

func TestRecovererKeepsCommittedResponse(t *testing.T) {
	for _, tc := range []struct {
		name   string
		write  func(http.ResponseWriter)
		status int
		body   string
	}{
		{"before headers", func(http.ResponseWriter) {}, http.StatusInternalServerError, "INTERNAL_ERROR"},
		{"after explicit headers", func(w http.ResponseWriter) { w.WriteHeader(http.StatusAccepted) }, http.StatusAccepted, ""},
		{"after body", func(w http.ResponseWriter) { _, _ = w.Write([]byte("partial")) }, http.StatusOK, "partial"},
		{"after flush", func(w http.ResponseWriter) { w.(http.Flusher).Flush() }, http.StatusOK, ""},
	} {
		t.Run(tc.name, func(t *testing.T) {
			handler := recoverer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
				tc.write(w)
				panic("test panic")
			}))
			w := httptest.NewRecorder()
			handler.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/", nil))
			if w.Code != tc.status {
				t.Fatalf("status %d, want %d", w.Code, tc.status)
			}
			if tc.status == http.StatusInternalServerError {
				if !bytes.Contains(w.Body.Bytes(), []byte(tc.body)) {
					t.Fatalf("body %q", w.Body)
				}
			} else if w.Body.String() != tc.body {
				t.Fatalf("committed body %q, want %q", w.Body, tc.body)
			}
		})
	}
}

func TestHealthEndpointDoesNotBlockOnSQLiteWriteLock(t *testing.T) {
	db, err := storage.Open(filepath.Join(t.TempDir(), "health-lock.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	guard := security.New("127.0.0.1:4321")
	app, err := NewWithNative(db, guard, false, "", NativeOptions{DataDir: t.TempDir()})
	if err != nil {
		t.Fatal(err)
	}
	defer app.Close()

	// Hold the single SQLite connection open inside a write transaction.
	tx, err := db.Begin()
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback()
	if _, err := tx.Exec(`CREATE TABLE IF NOT EXISTS health_lock_probe (id INTEGER PRIMARY KEY)`); err != nil {
		t.Fatal(err)
	}

	ctx, cancel := context.WithTimeout(context.Background(), 500*time.Millisecond)
	defer cancel()
	req := httptest.NewRequest(http.MethodGet, "http://127.0.0.1:4321/enhance/v1/health", nil).WithContext(ctx)
	req.Host = "127.0.0.1:4321"
	req.Header.Set("Authorization", "Bearer "+guard.PairingToken())
	rec := httptest.NewRecorder()
	done := make(chan struct{})
	go func() {
		app.Handler.ServeHTTP(rec, req)
		close(done)
	}()
	select {
	case <-done:
	case <-ctx.Done():
		t.Fatal("/enhance/v1/health blocked on SQLite connection lock")
	}
	if rec.Code != http.StatusOK {
		t.Fatalf("health status = %d, body=%s", rec.Code, rec.Body.String())
	}
	var payload map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &payload); err != nil {
		t.Fatal(err)
	}
	if payload["status"] != "OK" || payload["credentials"] == "" {
		t.Fatalf("unexpected health payload: %+v", payload)
	}
}
