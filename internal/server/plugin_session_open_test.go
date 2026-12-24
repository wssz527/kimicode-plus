package server

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"testing"

	"enhancedkimi/internal/desktop"
	"enhancedkimi/internal/plugins"
	"enhancedkimi/internal/security"
	"enhancedkimi/internal/storage"
)

func installRuntimePlugin(t *testing.T, manager *plugins.Manager, id string, caps []string) string {
	t.Helper()
	dir := filepath.Join(t.TempDir(), id)
	if err := os.MkdirAll(dir, 0o700); err != nil {
		t.Fatal(err)
	}
	manifest, _ := json.Marshal(map[string]any{
		"id":           id,
		"name":         id,
		"version":      "1.0.0",
		"apiVersion":   2,
		"hostVersions": []string{"1.*"},
		"entry":        map[string]any{"renderer": "renderer.js"},
		"capabilities": caps,
	})
	for name, content := range map[string][]byte{
		"plugin.json": manifest,
		"renderer.js": []byte("export function activate(){}\n"),
		"LICENSE":     []byte("MIT\n"),
	} {
		if err := os.WriteFile(filepath.Join(dir, name), content, 0o600); err != nil {
			t.Fatal(err)
		}
	}
	preview, err := manager.Preview(context.Background(), dir)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := manager.Install(context.Background(), plugins.InstallRequest{
		Root: dir, PackageDigest: preview.PackageDigest, Capabilities: &caps, ConfirmPrivileged: true,
	}); err != nil {
		t.Fatal(err)
	}
	enabled, err := manager.Enable(context.Background(), id)
	if err != nil {
		t.Fatal(err)
	}
	return enabled.Token
}

func newSessionOpenServerFixture(t *testing.T, handler http.HandlerFunc) (*plugins.Manager, *desktop.NativeService, func() []string) {
	t.Helper()
	var mu sync.Mutex
	var paths []string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		isWSHandshake := r.Method == http.MethodGet && r.URL.Path == "/api/v1/ws" && strings.EqualFold(r.Header.Get("Upgrade"), "websocket")
		if !isWSHandshake {
			mu.Lock()
			paths = append(paths, r.Method+" "+r.URL.RequestURI())
			mu.Unlock()
		}
		handler(w, r)
	}))
	t.Cleanup(srv.Close)

	root := t.TempDir()
	db, err := storage.Open(filepath.Join(root, "core.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })

	home := t.TempDir()
	writeInstanceRecord(t, home, srv.URL)
	kap := desktop.NewKAPClient(home)
	service, err := desktop.NewNativeService(db, kap, root, func() bool { return false })
	if err != nil {
		t.Fatal(err)
	}
	// P2-4: close service before db and mock KAP server (LIFO cleanup order).
	t.Cleanup(service.Close)
	manager, err := plugins.New(db, func() bool { return false }, plugins.WithDataDir(root), plugins.WithHostVersion("1.8.0"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { manager.Close() })
	// Pass pluginCore BY VALUE (matching server.go:386) to prove value receiver
	// satisfies the narrow sessionOpenVerifier interface.
	manager.UseCore(pluginCore{service: service})
	return manager, service, func() []string {
		mu.Lock()
		defer mu.Unlock()
		return append([]string(nil), paths...)
	}
}

func TestPluginCoreVerifySessionForOpenValueReceiverAndGates(t *testing.T) {
	manager, _, paths := newSessionOpenServerFixture(t, func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		switch r.URL.Path {
		case "/api/v1/sessions/s1":
			_ = json.NewEncoder(w).Encode(map[string]any{"code": 0, "data": map[string]any{"id": "s1", "title": "One"}})
		case "/api/v1/sessions/missing":
			w.WriteHeader(http.StatusNotFound)
			_ = json.NewEncoder(w).Encode(map[string]any{"code": 404, "msg": "not found"})
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	})

	tokAllowed := installRuntimePlugin(t, manager, "test.openok", []string{"sessions:read"})
	tokDenied := installRuntimePlugin(t, manager, "test.opendeny", []string{"sessions:history"})

	// Authorized call uses ONLY single metadata GET /api/v1/sessions/s1.
	code, body := callRuntime(t, manager, "sessions.open", tokAllowed, map[string]any{"id": "s1"})
	if code != http.StatusOK || !strings.Contains(string(body), `"id":"s1"`) {
		t.Fatalf("sessions.open authorized => %d %s", code, body)
	}
	got := paths()
	if len(got) != 1 || got[0] != "GET /api/v1/sessions/s1" {
		t.Fatalf("expected exactly 1 metadata GET, got %#v", got)
	}

	// Missing capability -> 403, 0 new upstream calls.
	code, body = callRuntime(t, manager, "sessions.open", tokDenied, map[string]any{"id": "s1"})
	if code != http.StatusForbidden {
		t.Fatalf("missing sessions:read => %d %s", code, body)
	}
	// Invalid token -> 401 identity error, 0 new upstream calls.
	code, body = callRuntime(t, manager, "sessions.open", "bogus-token", map[string]any{"id": "s1"})
	if code != http.StatusUnauthorized || !strings.Contains(string(body), "PLUGIN_IDENTITY") {
		t.Fatalf("invalid token => %d %s, want 401 PLUGIN_IDENTITY*", code, body)
	}
	// Invalid ID -> 400, 0 new upstream calls.
	code, body = callRuntime(t, manager, "sessions.open", tokAllowed, map[string]any{"id": "../bad"})
	if code != http.StatusBadRequest {
		t.Fatalf("invalid id => %d %s", code, body)
	}
	if after := paths(); len(after) != 1 {
		t.Fatalf("rejected requests must not hit KAP: %#v", after)
	}

	for _, raw := range []string{`{"id":"s\ud800a"}`, `{"id":"\ns1\t"}`, `{"id":"a..b"}`} {
		code, _ := callRuntime(t, manager, "sessions.open", tokAllowed, json.RawMessage(raw))
		if code != http.StatusBadRequest || len(paths()) != 1 {
			t.Fatalf("invalid raw ID reached upstream or returned %d", code)
		}
	}

	// Upstream 404 propagates as 404 *plugins.Error.
	code, body = callRuntime(t, manager, "sessions.open", tokAllowed, map[string]any{"id": "missing"})
	if code != http.StatusNotFound {
		t.Fatalf("missing session => %d %s, want 404", code, body)
	}

	// Nil service returns 503 PLUGIN_CORE_UNAVAILABLE.
	err := (pluginCore{}).VerifySessionForOpen(context.Background(), "s1")
	var pluginErr *plugins.Error
	if !errors.As(err, &pluginErr) || pluginErr.Status != http.StatusServiceUnavailable || pluginErr.Code != "PLUGIN_CORE_UNAVAILABLE" {
		t.Fatalf("nil service VerifySessionForOpen => %T %v", err, err)
	}
}

func TestPluginCoreVerifySessionForOpenSanitizesUpstreamError(t *testing.T) {
	const marker = "SYNTHETIC_PLUGIN_CORE_LEAK_7Z"
	m, service, paths := newSessionOpenServerFixture(t, func(w http.ResponseWriter, r *http.Request) {
		status, err := strconv.Atoi(strings.TrimPrefix(r.URL.Path, "/api/v1/sessions/s"))
		if err != nil {
			w.WriteHeader(http.StatusNotFound)
			return
		}
		w.WriteHeader(status)
		_ = json.NewEncoder(w).Encode(map[string]any{"code": 1001, "msg": "internal/" + marker})
	})
	identity := installRuntimePlugin(t, m, "test.openerrors", []string{"sessions:read"})
	for i, tc := range []struct {
		upstream, want int
		code           string
	}{
		{403, 403, "SESSION_OPEN_FORBIDDEN"}, {404, 404, "SESSION_NOT_FOUND"},
		{500, 500, "NATIVE_UNAVAILABLE"}, {200, 409, "NATIVE_ERROR"},
		{401, 401, "NATIVE_UNAUTHORIZED"}, {504, 504, "NATIVE_TIMEOUT"},
	} {
		id := "s" + strconv.Itoa(tc.upstream)
		status, body := callRuntime(t, m, "sessions.open", identity, map[string]any{"id": id})
		if status != tc.want || !strings.Contains(string(body), tc.code) || strings.Contains(string(body), marker) {
			t.Fatalf("upstream %d returned %d %s", tc.upstream, status, body)
		}
		if got := paths(); len(got) != i+1 || got[i] != "GET /api/v1/sessions/"+id {
			t.Fatalf("unexpected requests %v", got)
		}
	}
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	err := (pluginCore{service: service}).VerifySessionForOpen(ctx, "s1")
	var pluginErr *plugins.Error
	if !errors.As(err, &pluginErr) || pluginErr.Status != 499 || pluginErr.Code != "SESSION_OPEN_CANCELLED" || len(paths()) != 6 {
		t.Fatalf("cancelled preflight returned %v, requests %v", err, paths())
	}
	for _, err := range []error{errors.New(marker), &desktop.NativeError{Code: marker, Message: marker}} {
		got := sanitizePluginSessionOpenError(err)
		if got.Status != http.StatusBadGateway || strings.Contains(got.Message+got.Code, marker) {
			t.Fatalf("unexpected fallback %#v", got)
		}
	}
}

func TestSessionsOpenNotExposedAsPublicRoute(t *testing.T) {
	root := t.TempDir()
	db, err := storage.Open(filepath.Join(root, "core.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	guard := security.New("127.0.0.1:1")
	app, err := New(db, guard, false)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = app.Close() })
	for _, path := range []string{"/sessions.open", "/api/sessions.open", "/api/v1/sessions.open", "/enhance/v1/sessions.open"} {
		rec := httptest.NewRecorder()
		req := httptest.NewRequest(http.MethodPost, "http://127.0.0.1:1"+path, strings.NewReader(`{"id":"s1"}`))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Authorization", "Bearer "+guard.PairingToken())
		app.Handler.ServeHTTP(rec, req)
		if rec.Code != http.StatusNotFound && rec.Code != http.StatusMethodNotAllowed {
			t.Fatalf("unexpected public route %s => %d", path, rec.Code)
		}
	}
}
