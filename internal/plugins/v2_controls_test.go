package plugins

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestBrowserNavigationControlsKeepCoreOwnership(t *testing.T) {
	manager, token := officialFixture(t, []string{CapBrowserView})
	if code, value := callPlugin(t, manager, token, "browser.open", map[string]any{
		"viewId": "main", "url": "https://example.com/start",
	}); code != http.StatusOK {
		t.Fatalf("browser.open => %d %#v", code, value)
	}
	for _, action := range []string{"browser.back", "browser.forward", "browser.reload", "browser.openExternal"} {
		code, value := callPlugin(t, manager, token, action, map[string]any{"viewId": "main"})
		if code != http.StatusOK || value["value"].(map[string]any)["pluginId"] != "test.official" {
			t.Fatalf("%s => %d %#v", action, code, value)
		}
	}
	if got := manager.Views("test.official")[0].URL; got != "https://example.com/start" {
		t.Fatalf("a navigation control invented a page URL: %q", got)
	}
	for _, action := range []string{"browser.back", "browser.forward", "browser.reload", "browser.openExternal"} {
		if code, _ := callPlugin(t, manager, token, action, map[string]any{"viewId": "missing"}); code != http.StatusNotFound {
			t.Fatalf("%s reached a view not owned by this plugin: %d", action, code)
		}
	}
}

type sessionOpenVerifierDouble struct {
	pluginCoreDouble
	verified []string
	err      error
}

func (s *sessionOpenVerifierDouble) VerifySessionForOpen(_ context.Context, id string) error {
	s.verified = append(s.verified, id)
	return s.err
}

func TestOpenSessionAuthorizesTheSessionBeforeNamingTheHostTarget(t *testing.T) {
	// 1) Core implementing narrow sessionOpenVerifier uses metadata check (0 sessions.view calls).
	verifierCore := &sessionOpenVerifierDouble{}
	vManager, vToken := officialManager(t, verifierCore, []string{CapSessionsRead})
	code, value := callPlugin(t, vManager, vToken, "sessions.open", map[string]any{"id": "session-v"})
	if code != http.StatusOK || value["value"].(map[string]any)["id"] != "session-v" {
		t.Fatalf("sessions.open (verifier) => %d %#v", code, value)
	}
	if len(verifierCore.verified) != 1 || verifierCore.verified[0] != "session-v" {
		t.Fatalf("verifier was not called with session-v: %#v", verifierCore.verified)
	}
	if len(verifierCore.calls) != 0 {
		t.Fatalf("verifier path must not fall back to sessions.view: %#v", verifierCore.calls)
	}
	// Verifier failure propagates and never falls back to sessions.view.
	verifierCore.err = apiError(http.StatusNotFound, "NATIVE_HTTP", "missing")
	if code, _ := callPlugin(t, vManager, vToken, "sessions.open", map[string]any{"id": "session-miss"}); code != http.StatusNotFound {
		t.Fatalf("verifier 404 => %d, want 404", code)
	}
	if len(verifierCore.calls) != 0 {
		t.Fatalf("verifier failure must not fall back to sessions.view: %#v", verifierCore.calls)
	}
	// P2-1: raw whitespace, control chars, .., and replacement char (lone surrogate decode) must be rejected with 400.
	beforeVerify := len(verifierCore.verified)
	for _, bad := range []string{"", " ", "\ns1\t", " s1", "s1 ", "s\t1", "s\n1", "a..b", "a/b", "a\\b", "a?b", "a#b", "s\uFFFDa", strings.Repeat("x", 161)} {
		if code, _ := callPlugin(t, vManager, vToken, "sessions.open", map[string]any{"id": bad}); code != http.StatusBadRequest {
			t.Fatalf("bad id %q => %d, want 400", bad, code)
		}
	}
	if len(verifierCore.verified) != beforeVerify || len(verifierCore.calls) != 0 {
		t.Fatalf("invalid IDs reached verifier or fallback: verified=%d calls=%d", len(verifierCore.verified)-beforeVerify, len(verifierCore.calls))
	}

	// 2) Core without narrow interface falls back to sessions.view.
	core := &pluginCoreDouble{}
	manager, token := officialManager(t, core, []string{CapSessionsRead})
	code, value = callPlugin(t, manager, token, "sessions.open", map[string]any{"id": "session-1"})
	if code != http.StatusOK || value["value"].(map[string]any)["id"] != "session-1" {
		t.Fatalf("sessions.open => %d %#v", code, value)
	}
	if last := core.last(); last.action != "sessions.view" || last.payload["id"] != "session-1" {
		t.Fatalf("the session was not checked before opening: %#v", last)
	}
	before := len(core.calls)
	if code, _ := callPlugin(t, manager, token, "sessions.open", map[string]any{}); code != http.StatusBadRequest {
		t.Fatalf("missing session id => %d", code)
	}
	if len(core.calls) != before {
		t.Fatal("an invalid session-open request reached the core")
	}
	// P2-4: denial assertions check both verifier and fallback counters remain 0.
	deniedVerifier := &sessionOpenVerifierDouble{}
	managerWithoutGrant, tokenWithoutGrant := officialManager(t, deniedVerifier, []string{CapSessionsHistory})
	if code, value := callPlugin(t, managerWithoutGrant, tokenWithoutGrant, "sessions.open", map[string]any{"id": "session-1"}); code != http.StatusForbidden || !strings.Contains(mustString(value), "PLUGIN_CAPABILITY_DENIED") {
		t.Fatalf("sessions.open without sessions:read => %d %#v", code, value)
	}
	if len(deniedVerifier.verified) != 0 || len(deniedVerifier.calls) != 0 {
		t.Fatalf("denied call reached core: verified=%d calls=%d", len(deniedVerifier.verified), len(deniedVerifier.calls))
	}
}

func TestSessionForOpenGatesBeforeVerifier(t *testing.T) {
	core := &sessionOpenVerifierDouble{}
	m, first := officialManager(t, core, []string{CapSessionsRead})
	second := enableWithCore(t, m, "test.second", []string{CapSessionsRead})
	for id, foreign := range map[string]string{"test.official": second, "test.second": first} {
		req := httptest.NewRequest(http.MethodPost, "/", strings.NewReader(`{"id":"s1"}`))
		_, err := m.Call(t.Context(), id, "sessions.open", foreign, req)
		var rejection *Error
		if !errors.As(err, &rejection) || rejection.Status != http.StatusUnauthorized {
			t.Fatalf("foreign credential for %s should be rejected", id)
		}
	}
	params := map[string]any{"id": "s1"}
	safe := m.safe
	m.safe = func() bool { return true }
	if code, _ := callPlugin(t, m, first, "sessions.open", params); code != http.StatusConflict {
		t.Fatalf("safe mode returned %d", code)
	}
	m.safe = safe
	if err := m.Disable(t.Context(), "test.official"); err != nil {
		t.Fatal(err)
	}
	if code, _ := callPlugin(t, m, first, "sessions.open", params); code != http.StatusUnauthorized {
		t.Fatalf("disabled plugin returned %d", code)
	}
	if len(core.verified) != 0 || len(core.calls) != 0 {
		t.Fatalf("rejections reached verifier %v or core %v", core.verified, core.calls)
	}
	core.err = errors.New("untrusted-detail")
	code, body := callPlugin(t, m, second, "sessions.open", params)
	if code != http.StatusUnprocessableEntity || strings.Contains(mustString(body), "untrusted-detail") || len(core.verified) != 1 || len(core.calls) != 0 {
		t.Fatalf("unexpected generic error handling, status %d", code)
	}
}

func TestPluginWindowUsesOnlyTheAuthorizedIdentity(t *testing.T) {
	manager, token := officialFixture(t, []string{CapUIRightPanel})
	code, value := callPlugin(t, manager, token, "ui.popout", map[string]any{"pluginId": "test.other"})
	if code != http.StatusOK || value["value"].(map[string]any)["pluginId"] != "test.official" {
		t.Fatalf("ui.popout trusted a caller-supplied identity: %d %#v", code, value)
	}
	managerWithoutGrant, tokenWithoutGrant := officialFixture(t, []string{CapBrowserView})
	if code, _ := callPlugin(t, managerWithoutGrant, tokenWithoutGrant, "ui.popout", nil); code != http.StatusForbidden {
		t.Fatalf("ui.popout without ui:right-panel => %d", code)
	}
}

func TestBrowserViewsIsolateByWindowInstanceID(t *testing.T) {
	manager, token := officialFixture(t, []string{CapBrowserView})
	if code, _ := callPlugin(t, manager, token, "browser.open", map[string]any{
		"viewId": "web", "instanceId": "", "url": "https://example.com/",
	}); code != http.StatusBadRequest {
		t.Fatalf("missing instanceId should fail with 400, got %d", code)
	}
	if code, _ := callPlugin(t, manager, token, "browser.open", map[string]any{
		"viewId": "web", "instanceId": "host-win", "url": "https://example.com/host",
	}); code != http.StatusOK {
		t.Fatalf("host open failed: %d", code)
	}
	if code, _ := callPlugin(t, manager, token, "browser.open", map[string]any{
		"viewId": "web", "instanceId": "popup-win", "url": "https://example.com/popup",
	}); code != http.StatusOK {
		t.Fatalf("popup open failed: %d", code)
	}
	if views := manager.Views("test.official"); len(views) != 2 {
		t.Fatalf("expected 2 isolated views, got %#v", views)
	}
	if code, _ := callPlugin(t, manager, token, "browser.close", map[string]any{
		"viewId": "web", "instanceId": "popup-win",
	}); code != http.StatusOK {
		t.Fatalf("popup close failed: %d", code)
	}
	views := manager.Views("test.official")
	if len(views) != 1 || views[0].InstanceID != "host-win" {
		t.Fatalf("closing popup view affected host view: %#v", views)
	}
}

func TestSessionDiffRequiresSessionsReadAndValidID(t *testing.T) {
	core := &pluginCoreDouble{}
	manager, token := officialManager(t, core, []string{CapSessionsRead})
	code, value := callPlugin(t, manager, token, "sessions.diff", map[string]any{"id": "session-1", "extra": "drop-me"})
	if code != http.StatusOK {
		t.Fatalf("sessions.diff => %d %#v", code, value)
	}
	if last := core.last(); last.action != "sessions.diff" || last.payload["id"] != "session-1" || last.payload["extra"] != nil {
		t.Fatalf("unexpected forwarded payload: %#v", last)
	}
	if code, _ := callPlugin(t, manager, token, "sessions.diff", map[string]any{}); code != http.StatusBadRequest {
		t.Fatalf("missing session id => %d", code)
	}
	managerWithoutGrant, tokenWithoutGrant := officialFixture(t, []string{CapSessionsHistory})
	if code, value := callPlugin(t, managerWithoutGrant, tokenWithoutGrant, "sessions.diff", map[string]any{"id": "session-1"}); code != http.StatusForbidden || !strings.Contains(mustString(value), "PLUGIN_CAPABILITY_DENIED") {
		t.Fatalf("sessions.diff without sessions:read => %d %#v", code, value)
	}
}
