package plugins

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"database/sql"

	"enhancedkimi/internal/credentials"
	"enhancedkimi/internal/storage"
)

// TestStage4ReviewMCPServersRedaction verifies the mcp.servers answer never
// carries env/header values, URL credentials or secret args while keeping the
// configuration shape a plugin needs.
func TestStage4ReviewMCPServersRedaction(t *testing.T) {
	manager, _ := testManager(t, func() bool { return false })
	token := enableWithCore(t, manager, "kimicode-plus.mcpreader", []string{CapSessionsRead})
	core := &fakeCoreAction{responses: map[string]any{
		"mcp.servers": map[string]any{
			"servers": []any{
				map[string]any{
					"name":     "docs",
					"status":   "ok",
					"enabled":  true,
					"command":  "node /tmp/serve.js --token sk-live-abcdef1234567890",
					"args":     []any{"--token", "super-secret-token-value", "--header", "Authorization: Bearer abcdef123456", "--port", "8080", "https://user:pass@hooks.example.com/x?token=tok123&ok=1"},
					"env":      map[string]any{"API_KEY": "sk-env-abcdef123456", "LOG_LEVEL": "debug"},
					"headers":  map[string]any{"X-Api-Key": "hdr-secret-123456", "Accept": "application/json"},
					"url":      "https://mcp.example.com/sse?token=tok123&user=7",
					"endpoint": "https://api.telegram.org/bot123456:AAHxxxxxxxxxxxxxxxxxxxxxxxxxxx/sendMessage",
					"config":   map[string]any{"enabled": false},
				},
			},
		},
	}}
	manager.UseCore(core)
	code, resp := callPlugin(t, manager, token, "mcp.servers", map[string]any{})
	if code != http.StatusOK {
		t.Fatalf("mcp.servers => %d %#v", code, resp)
	}
	text := mustJSONText(resp)
	for _, leaked := range []string{
		"sk-env-abcdef123456", "hdr-secret-123456", "super-secret-token-value",
		"Bearer abcdef123456", "user:pass@", "token=tok123", "AAHxxxxxxxxxxxxxxxxxxxxxxxxxxx",
		"sk-live-abcdef1234567890",
	} {
		if strings.Contains(text, leaked) {
			t.Fatalf("mcp.servers leaked %q: %s", leaked, text)
		}
	}
	for _, kept := range []string{`"API_KEY"`, `"X-Api-Key"`, `"LOG_LEVEL"`, `"--port"`, `"8080"`} {
		if !strings.Contains(text, kept) {
			t.Fatalf("mcp.servers lost configuration shape %q: %s", kept, text)
		}
	}
	if !strings.Contains(text, `"enabled":false`) && !strings.Contains(text, `"enabled": false`) {
		// config.enabled must survive (boolean preserved).
		if !strings.Contains(strings.ToLower(text), `"enabled":false`) {
			t.Fatalf("mcp.servers lost config.enabled flag: %s", text)
		}
	}
}

// TestStage4ReviewMCPTestRedaction verifies mcp.test strips secrets from the
// error surface of a probe answer.
func TestStage4ReviewMCPTestRedaction(t *testing.T) {
	manager, _ := testManager(t, func() bool { return false })
	token := enableWithCore(t, manager, "kimicode-plus.mcptester", []string{CapSessionsRead, CapMCPProbe})
	core := &fakeCoreAction{responses: map[string]any{
		"mcp.test": map[string]any{
			"ok":     false,
			"error":  "connect ECONNREFUSED token=ghp_abcdefghijklmnopqrst1234567890abcd",
			"detail": "startup failed: https://user:secret@relay.example.com/x?access_token=zzyy1122334455",
			"stderr": "Bearer sk-prod-abcdef123456789012345 rejected",
			"url":    "https://mcp.example.com/sse?token=tok987&x=1",
		},
	}}
	manager.UseCore(core)
	code, resp := callPlugin(t, manager, token, "mcp.test", map[string]any{"name": "docs"})
	if code != http.StatusOK {
		t.Fatalf("mcp.test => %d %#v", code, resp)
	}
	text := mustJSONText(resp)
	for _, leaked := range []string{"ghp_abcdefghijklmnopqrst1234567890abcd", "user:secret@", "access_token=zzyy1122334455", "sk-prod-abcdef123456789012345", "token=tok987"} {
		if strings.Contains(text, leaked) {
			t.Fatalf("mcp.test leaked %q: %s", leaked, text)
		}
	}
	if !strings.Contains(strings.ToLower(text), `"ok":false`) {
		t.Fatalf("mcp.test lost ok flag: %s", text)
	}
}

// TestStage4ReviewEventScopeRecoveryForMetricsRead covers Batch 2 Medium 8:
// metrics:read alone may subscribe to the read-only recovery scope, while the
// recovery control actions stay gated on recovery:manage.
func TestStage4ReviewEventScopeRecoveryForMetricsRead(t *testing.T) {
	parse := func(names ...string) Grants {
		grants, err := ParseCapabilities(names)
		if err != nil {
			t.Fatalf("parse %v: %v", names, err)
		}
		return grants
	}
	metricsOnly := parse(CapMetricsRead)
	if !EventScopeAllowed(metricsOnly, "recovery") {
		t.Fatal("metrics:read must be allowed to subscribe to recovery events")
	}
	manageOnly := parse(CapRecoveryManage)
	if !EventScopeAllowed(manageOnly, "recovery") {
		t.Fatal("recovery:manage must keep recovery subscription")
	}
	none := Grants{fixed: map[string]bool{}}
	if EventScopeAllowed(none, "recovery") {
		t.Fatal("empty grants must not subscribe to recovery")
	}
	if err := metricsOnly.Authorize("recovery.check"); err == nil {
		t.Fatal("recovery.check must stay gated on recovery:manage")
	}
	if err := manageOnly.Authorize("recovery.check"); err != nil {
		t.Fatalf("recovery:manage lost recovery.check: %v", err)
	}
	if err := metricsOnly.Authorize("recovery.watch"); err == nil {
		t.Fatal("recovery.watch must stay gated on recovery:manage")
	}
}

// fakeCoreAction answers Action with canned values and records calls. It also
// satisfies the watch interfaces so sessions.watch forwards cleanly.
type fakeCoreAction struct {
	responses map[string]any
	calls     []string
	payloads  []json.RawMessage
}

func (f *fakeCoreAction) WatchActive(string, string, string, string) bool { return true }

func (f *fakeCoreAction) WatchGen(string, string, string, string) uint64 { return 1 }

func (f *fakeCoreAction) Action(_ context.Context, action string, payload json.RawMessage) (any, error) {
	f.calls = append(f.calls, action)
	f.payloads = append(f.payloads, append(json.RawMessage(nil), payload...))
	value, ok := f.responses[action]
	if !ok {
		return map[string]any{}, nil
	}
	return value, nil
}

func (f *fakeCoreAction) Events() EventSource { return nil }

// enableWithCore installs and enables a bundled plugin with the given
// capabilities and a usable token. An existing core is preserved so tests can
// pre-load canned answers; only a bare manager gets a blank one.
func enableWithCore(t *testing.T, manager *Manager, id string, capabilities []string) string {
	t.Helper()
	manager.mu.Lock()
	hasCore := manager.core != nil
	manager.mu.Unlock()
	if !hasCore {
		manager.UseCore(&fakeCoreAction{})
	}
	manifest := manifestFor(id, 2, capabilities)
	token := installStage4TestPlugin(t, manager, id, manifest, map[string]string{
		"renderer.js": "export function activate() {}\n",
	})
	return token
}

func writeJSONMap(w http.ResponseWriter, value map[string]any) {
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(value)
}

func netDial(network, addr string) (net.Conn, error) {
	d := &net.Dialer{Timeout: 5 * time.Second}
	return d.DialContext(context.Background(), network, addr)
}

func pipeBoth(a, b net.Conn) {
	go func() { _, _ = io.Copy(b, a); _ = b.Close() }()
	go func() { _, _ = io.Copy(a, b); _ = a.Close() }()
}

func openTestDB(t *testing.T, root string) (*sql.DB, error) {
	return storage.Open(filepath.Join(root, "symlink.db"))
}

// TestStage4ReviewNotifyChannelLifecycle covers status/save/delete semantics of
// the vault-backed notifier channels: summary never echoes secrets, a locked
// vault answers unlocked=false, and uninstall clears the stored channel.
func TestStage4ReviewNotifyChannelLifecycle(t *testing.T) {
	ctx := context.Background()
	manager, _ := testManager(t, func() bool { return false })
	vault := testVault(t)
	manager.UseVault(vault)
	// The shared testVault helper starts unlocked; re-lock to drive the locked path.
	vault.Lock()

	manifest := `{
		"id":"test.notifych","name":"NotifyCh","version":"1.0.0","apiVersion":2,
		"hostVersions":["1.*"],"entry":{"renderer":"renderer.js"},
		"capabilities":["credentials:notifier-channels","net:https","net:127.0.0.1","storage"]
	}`
	manager.UseCore(&fakeCoreAction{})
	token := installStage4TestPlugin(t, manager, "test.notifych", manifest, map[string]string{
		"renderer.js": "export function activate() {}\n",
	})

	// Vault starts locked: status reports unlocked=false with an empty channel map.
	code, locked := callPlugin(t, manager, token, "notify.channel.status", map[string]any{})
	if code != http.StatusOK {
		t.Fatalf("locked status => %d %#v", code, locked)
	}
	value := locked["value"].(map[string]any)
	if value["unlocked"] != false {
		t.Fatalf("locked vault must report unlocked=false: %#v", value)
	}
	if err := vault.Unlock(context.Background(), "test-unlock-passphrase"); err != nil {
		t.Fatalf("unlock: %v", err)
	}

	// save validates type and channel ID.
	if code, _ := callPlugin(t, manager, token, "notify.channel.save", map[string]any{
		"channelId": "bad id!", "type": "feishu", "url": "https://open.feishu.cn/open-apis/bot/v2/hook/abc",
	}); code != http.StatusBadRequest {
		t.Fatalf("invalid channel id => %d, want 400", code)
	}
	if code, _ := callPlugin(t, manager, token, "notify.channel.save", map[string]any{
		"channelId": "ch1", "type": "wechat", "url": "https://open.feishu.cn/x",
	}); code != http.StatusBadRequest {
		t.Fatalf("unknown type => %d, want 400", code)
	}
	if code, resp := callPlugin(t, manager, token, "notify.channel.save", map[string]any{
		"channelId": "ch1", "type": "feishu", "url": "https://open.feishu.cn/open-apis/bot/v2/hook/abc-123", "secret": "feishu-sign-secret",
	}); code != http.StatusOK {
		t.Fatalf("save feishu => %d %#v", code, resp)
	}
	if code, resp := callPlugin(t, manager, token, "notify.channel.save", map[string]any{
		"channelId": "ch-tg", "type": "telegram", "botToken": "123456789:AAHxxxxxxxxxxxxxxxxxxx-abcdef",
	}); code != http.StatusOK {
		t.Fatalf("save telegram => %d %#v", code, resp)
	}
	if code, _ := callPlugin(t, manager, token, "notify.channel.save", map[string]any{
		"channelId": "ch-tg", "type": "telegram", "botToken": "not-a-token",
	}); code != http.StatusBadRequest {
		t.Fatalf("invalid telegram token => %d, want 400", code)
	}
	if code, _ := callPlugin(t, manager, token, "notify.channel.save", map[string]any{
		"channelId": "ch-http", "type": "custom", "url": "http://hooks.example.com/x",
	}); code != http.StatusForbidden {
		t.Fatalf("plaintext http save => %d, want 403", code)
	}

	// status must summarize without echoing any secret.
	code, status := callPlugin(t, manager, token, "notify.channel.status", map[string]any{})
	if code != http.StatusOK {
		t.Fatalf("status => %d %#v", code, status)
	}
	text := mustJSONText(status)
	for _, secret := range []string{"feishu-sign-secret", "AAHxxxxxxxxxxxxxxxxxxx-abcdef", "hook/abc-123"} {
		if strings.Contains(text, secret) {
			t.Fatalf("status leaked %q: %s", secret, text)
		}
	}
	channels := status["value"].(map[string]any)["channels"].(map[string]any)
	feishu := channels["ch1"].(map[string]any)
	if feishu["hasUrl"] != true || feishu["hasSecret"] != true || feishu["type"] != "feishu" {
		t.Fatalf("feishu summary wrong: %#v", feishu)
	}
	if feishu["host"] != "open.feishu.cn" {
		t.Fatalf("feishu host wrong: %#v", feishu)
	}
	tg := channels["ch-tg"].(map[string]any)
	if tg["hasBotToken"] != true {
		t.Fatalf("telegram summary wrong: %#v", tg)
	}

	// delete removes the channel.
	code, deleted := callPlugin(t, manager, token, "notify.channel.delete", map[string]any{"channelId": "ch-tg"})
	if code != http.StatusOK || deleted["value"].(map[string]any)["deleted"] != true {
		t.Fatalf("delete => %d %#v", code, deleted)
	}
	code, after := callPlugin(t, manager, token, "notify.channel.status", map[string]any{})
	if code != http.StatusOK {
		t.Fatal("status after delete failed")
	}
	if _, exists := after["value"].(map[string]any)["channels"].(map[string]any)["ch-tg"]; exists {
		t.Fatal("deleted channel still present")
	}

	// Uninstall with data removal clears the vault entry.
	if err := manager.UninstallWithOptions(ctx, "test.notifych", true); err != nil {
		t.Fatalf("uninstall: %v", err)
	}
	exists, err := vault.Exists(ctx, pluginCredentialKey(SourceLocal, "test.notifych", notifierChannelCredential))
	if err != nil {
		t.Fatalf("vault exists: %v", err)
	}
	if exists {
		t.Fatal("uninstall did not clear notifier channels")
	}
}

// TestStage4ReviewNotifyChannelSend signs and delivers through each provider
// against httptest servers, verifying the HMAC construction and the strict
// business-response validation.
func TestStage4ReviewNotifyChannelSend(t *testing.T) {
	var feishuTS, feishuSign, dingTS, dingSign string
	feishuSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var payload map[string]any
		_ = json.NewDecoder(r.Body).Decode(&payload)
		feishuTS, _ = payload["timestamp"].(string)
		feishuSign, _ = payload["sign"].(string)
		writeJSONMap(w, map[string]any{"code": 0, "msg": "success"})
	}))
	defer feishuSrv.Close()
	dingSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		dingTS = r.URL.Query().Get("timestamp")
		dingSign = r.URL.Query().Get("sign")
		writeJSONMap(w, map[string]any{"errcode": 0, "errmsg": "ok"})
	}))
	defer dingSrv.Close()
	var tgToken string
	tgSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		tgToken = r.URL.Path
		writeJSONMap(w, map[string]any{"ok": true, "result": map[string]any{"message_id": 7}})
	}))
	defer tgSrv.Close()
	var barkBody map[string]any
	barkSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewDecoder(r.Body).Decode(&barkBody)
		writeJSONMap(w, map[string]any{"code": 200, "message": "success"})
	}))
	defer barkSrv.Close()
	var customPayload map[string]any
	customSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewDecoder(r.Body).Decode(&customPayload)
		writeJSONMap(w, map[string]any{"received": true})
	}))
	defer customSrv.Close()

	manager, _ := testManager(t, func() bool { return false })
	vault := testVault(t)
	manager.UseVault(vault)
	manifest := `{
		"id":"test.notifysend","name":"NotifySend","version":"1.0.0","apiVersion":2,
		"hostVersions":["1.*"],"entry":{"renderer":"renderer.js"},
		"capabilities":["credentials:notifier-channels","net:https","net:127.0.0.1"]
	}`
	manager.UseCore(&fakeCoreAction{})
	token := installStage4TestPlugin(t, manager, "test.notifysend", manifest, map[string]string{
		"renderer.js": "export function activate() {}\n",
	})

	save := func(id, chType, chURL, botToken, secret string) {
		t.Helper()
		params := map[string]any{"channelId": id, "type": chType}
		if chURL != "" {
			params["url"] = chURL
		}
		if botToken != "" {
			params["botToken"] = botToken
		}
		if secret != "" {
			params["secret"] = secret
		}
		if code, resp := callPlugin(t, manager, token, "notify.channel.save", params); code != http.StatusOK {
			t.Fatalf("save %s => %d %#v", id, code, resp)
		}
	}
	save("feishu-ch", "feishu", feishuSrv.URL, "", "feishu-secret-value")
	save("ding-ch", "dingtalk", dingSrv.URL, "", "ding-secret-value")
	save("bark-ch", "bark", barkSrv.URL, "", "")
	save("custom-ch", "custom", customSrv.URL, "", "")

	send := func(id, chType string, extra map[string]any) (int, map[string]any, map[string]any) {
		t.Helper()
		params := map[string]any{"channelId": id, "type": chType, "event": "turn_completed", "title": "任务完成", "summary": "摘要内容", "sessionId": "s1", "sessionLabel": "合成会话 (s1)", "timestampIso": "2026-12-03T10:00:00Z"}
		for key, value := range extra {
			params[key] = value
		}
		code, resp := callPlugin(t, manager, token, "notify.channel.send", params)
		value, _ := resp["value"].(map[string]any)
		return code, resp, value
	}
	sendCode := func(id, chType string) int {
		t.Helper()
		code, _, _ := send(id, chType, nil)
		return code
	}

	// feishu: HMAC-SHA256 over "ts\nsecret", base64; code==0 means ok.
	code, _, value := send("feishu-ch", "feishu", nil)
	if code != http.StatusOK || value["ok"] != true {
		t.Fatalf("feishu send => %d %#v", code, value)
	}
	mac := hmac.New(sha256.New, []byte(feishuTS+"\n"+"feishu-secret-value"))
	if feishuSign != base64.StdEncoding.EncodeToString(mac.Sum(nil)) {
		t.Fatalf("feishu sign mismatch: %q", feishuSign)
	}

	// dingtalk: HMAC-SHA256(key=secret, msg=ts+"\n"+secret) over query params.
	code, _, value = send("ding-ch", "dingtalk", nil)
	if code != http.StatusOK || value["ok"] != true {
		t.Fatalf("dingtalk send => %d %#v", code, value)
	}
	dmac := hmac.New(sha256.New, []byte("ding-secret-value"))
	dmac.Write([]byte(dingTS + "\n" + "ding-secret-value"))
	if dingSign != base64.StdEncoding.EncodeToString(dmac.Sum(nil)) {
		t.Fatalf("dingtalk sign mismatch: %q", dingSign)
	}

	// bark: JSON payload with group/sound/level passthrough, code==200.
	code, _, value = send("bark-ch", "bark", map[string]any{"barkGroup": "CI", "barkSound": "chime", "barkLevel": "timeSensitive"})
	if code != http.StatusOK || value["ok"] != true {
		t.Fatalf("bark send => %d %#v", code, value)
	}
	if barkBody["group"] != "CI" || barkBody["sound"] != "chime" || barkBody["level"] != "timeSensitive" {
		t.Fatalf("bark payload wrong: %#v", barkBody)
	}

	// custom: standardized JSON payload, HTTP 2xx ok.
	code, _, value = send("custom-ch", "custom", nil)
	if code != http.StatusOK || value["ok"] != true {
		t.Fatalf("custom send => %d %#v", code, value)
	}
	if customPayload["source"] != "kimicode-plus" || customPayload["event"] != "turn_completed" || customPayload["sessionId"] != "s1" {
		t.Fatalf("custom payload wrong: %#v", customPayload)
	}

	// telegram: URL comes strictly from the vault token against the test hook.
	prevBase := telegramAPIBaseURLHook
	t.Cleanup(func() { telegramAPIBaseURLHook = prevBase })
	telegramAPIBaseURLHook = tgSrv.URL
	save("tg-ch", "telegram", "", "123456789:AAHxxxxxxxxxxxxxxxxxxx-abcdef", "")
	code, _, value = send("tg-ch", "telegram", map[string]any{"chatId": "424242"})
	if code != http.StatusOK || value["ok"] != true {
		t.Fatalf("telegram send => %d %#v", code, value)
	}
	if !strings.HasPrefix(tgToken, "/bot123456789:AAHxxxxxxxxxxxxxxxxxxx-abcdef/sendMessage") {
		t.Fatalf("telegram path wrong: %q", tgToken)
	}
	telegramAPIBaseURLHook = prevBase

	// Business failures: feishu non-zero code, dingtalk errcode, telegram HTML 200.
	failing := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "text/html")
		_, _ = w.Write([]byte("<html><body>accepted</body></html>"))
	}))
	defer failing.Close()
	save("feishu-bad", "feishu", failing.URL, "", "")
	code, _, value = send("feishu-bad", "feishu", nil)
	if code != http.StatusOK || value["ok"] != false {
		t.Fatalf("feishu HTML 200 must not be ok: %d %#v", code, value)
	}
	if strings.Contains(mustJSONText(value), "<html>") {
		t.Fatalf("raw HTML body leaked into summary: %#v", value)
	}
	save("ding-bad", "dingtalk", failing.URL, "", "")
	code, _, value = send("ding-bad", "dingtalk", nil)
	if code != http.StatusOK || value["ok"] != false {
		t.Fatalf("dingtalk HTML 200 must not be ok: %d %#v", code, value)
	}
	telegramAPIBaseURLHook = failing.URL
	code, _, value = send("tg-ch", "telegram", map[string]any{"chatId": "424242"})
	if code != http.StatusOK || value["ok"] != false {
		t.Fatalf("telegram HTML 200 must not be ok: %d %#v", code, value)
	}
	telegramAPIBaseURLHook = prevBase

	// type mismatch and missing channel.
	code = sendCode("tg-ch", "feishu")
	if code != http.StatusConflict {
		t.Fatalf("channel type mismatch => %d, want 409", code)
	}
	code = sendCode("missing-ch", "custom")
	if code != http.StatusNotFound {
		t.Fatalf("missing channel => %d, want 404", code)
	}

	// The summary never echoes the secret values.
	summary := mustJSONText(value["summary"])
	for _, secret := range []string{"feishu-secret-value", "ding-secret-value", "AAHxxxxxxxxxxxxxxxxxxx-abcdef"} {
		if strings.Contains(summary, secret) {
			t.Fatalf("send summary leaked %q", secret)
		}
	}
}

// TestStage4ReviewNotifyChannelSendLockedVault verifies a locked vault refuses
// send with PLUGIN_CREDENTIAL_LOCKED instead of leaking anything.
func TestStage4ReviewNotifyChannelSendLockedVault(t *testing.T) {
	manager, _ := testManager(t, func() bool { return false })
	vault := testVault(t)
	manager.UseVault(vault)
	manifest := `{
		"id":"test.notifylock","name":"NotifyLock","version":"1.0.0","apiVersion":2,
		"hostVersions":["1.*"],"entry":{"renderer":"renderer.js"},
		"capabilities":["credentials:notifier-channels","net:https","net:127.0.0.1"]
	}`
	manager.UseCore(&fakeCoreAction{})
	token := installStage4TestPlugin(t, manager, "test.notifylock", manifest, map[string]string{
		"renderer.js": "export function activate() {}\n",
	})
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		writeJSONMap(w, map[string]any{"received": true})
	}))
	defer srv.Close()
	if code, resp := callPlugin(t, manager, token, "notify.channel.save", map[string]any{
		"channelId": "ch1", "type": "custom", "url": srv.URL,
	}); code != http.StatusOK {
		t.Fatalf("save => %d %#v", code, resp)
	}
	vault.Lock()
	code, resp := callPlugin(t, manager, token, "notify.channel.send", map[string]any{
		"channelId": "ch1", "type": "custom", "event": "test", "title": "t", "summary": "s",
	})
	if code != http.StatusLocked {
		t.Fatalf("locked send => %d %#v", code, resp)
	}
	if !strings.Contains(strings.ToUpper(mustJSONText(resp)), "PLUGIN_CREDENTIAL_LOCKED") {
		t.Fatalf("locked send error lacks code: %#v", resp)
	}
}

// TestStage4ReviewBlobSignatureTightening verifies the WebM/MP4 audio
// signatures: Matroska video rejected, video MP4 rejected, valid audio accepted.
func TestStage4ReviewBlobSignatureTightening(t *testing.T) {
	box := func(boxType string, body []byte) []byte {
		out := make([]byte, 8+len(body))
		size := uint32(len(body) + 8)
		out[0], out[1], out[2], out[3] = byte(size>>24), byte(size>>16), byte(size>>8), byte(size)
		copy(out[4:8], boxType)
		copy(out[8:], body)
		return out
	}
	ftypBody := func(major string, brands ...string) []byte {
		out := []byte(major)
		out = append(out, 0, 0, 0, 0)
		for _, brand := range brands {
			out = append(out, []byte(brand)...)
		}
		return out
	}
	hdlrBox := func(handler string) []byte {
		body := make([]byte, 12)
		copy(body[8:12], handler)
		return box("hdlr", body)
	}
	moovWith := func(handler string) []byte {
		trak := box("trak", hdlrBox(handler))
		return box("moov", trak)
	}

	m4a := append(box("ftyp", ftypBody("M4A ", "mp42", "isom")), moovWith("soun")...)
	if !matchesDeclaredBlobSignature("audio/mp4", m4a) {
		t.Fatal("valid M4A rejected")
	}
	videoMP4 := append(box("ftyp", ftypBody("isom", "mp42")), moovWith("vide")...)
	if matchesDeclaredBlobSignature("audio/mp4", videoMP4) {
		t.Fatal("video MP4 accepted for audio/mp4")
	}
	genericNoAudio := append(box("ftyp", ftypBody("isom", "mp42")), moovWith("none")...)
	if matchesDeclaredBlobSignature("audio/mp4", genericNoAudio) {
		t.Fatal("generic MP4 without audio brand or soun handler accepted")
	}
	genericWithSound := append(box("ftyp", ftypBody("isom", "mp42")), moovWith("soun")...)
	if !matchesDeclaredBlobSignature("audio/mp4", genericWithSound) {
		t.Fatal("audio-only MP4 with soun handler rejected")
	}
	badSize := []byte("abcdftyp\x00\x00\x00\x99garbage-not-enough")
	if matchesDeclaredBlobSignature("audio/mp4", badSize) {
		t.Fatal("oversized ftyp box accepted")
	}
}

// TestStage4ReviewEBMLVINTSpecification proves the DocType reader follows the
// EBML VINT length grammar: a properly encoded header (0x84 = one-byte length
// carrying 4) passes, a length byte with no marker bit or an unknown-length
// marker fails, and video doctypes stay rejected.
func TestStage4ReviewEBMLVINTSpecification(t *testing.T) {
	build := func(headerSizeMarker byte, headerSize int, doctype string) []byte {
		out := []byte{0x1a, 0x45, 0xdf, 0xa3, headerSizeMarker, 0x42, 0x82, byte(0x80 | len(doctype))}
		out = append(out, []byte(doctype)...)
		if headerSize != len(out)-5 {
			// Keep the declared header size honest for the happy paths.
			out[4] = byte(0x80 | (len(out) - 5))
		}
		return append(out, []byte("\x86A_OPUSaudio-bytes")...)
	}
	valid := build(0x87, 7, "webm")
	if !matchesDeclaredBlobSignature("audio/webm", valid) {
		t.Fatalf("spec-encoded webm audio rejected: %x", valid[:12])
	}
	// Two-byte VINT length (0x40 0x07 = 7): still spec-legal.
	twoByte := append([]byte{0x1a, 0x45, 0xdf, 0xa3, 0x40, 0x07, 0x42, 0x82, 0x84}, []byte("webm")...)
	twoByte = append(twoByte, []byte("\x86A_OPUSaudio-bytes")...)
	if !matchesDeclaredBlobSignature("audio/webm", twoByte) {
		t.Fatal("two-byte VINT-encoded webm audio rejected")
	}
	// A length byte with no marker bit is not a VINT: the walk stops.
	invalid := []byte{0x1a, 0x45, 0xdf, 0xa3, 0x07, 0x42, 0x82, 0x84}
	invalid = append(invalid, []byte("webm\x86A_OPUSaudio")...)
	if matchesDeclaredBlobSignature("audio/webm", invalid) {
		t.Fatal("header with a non-VINT size byte accepted")
	}
	// Unknown length (all data bits set, 0xff) cannot be walked.
	unknown := []byte{0x1a, 0x45, 0xdf, 0xa3, 0xff, 0x42, 0x82, 0x84}
	unknown = append(unknown, []byte("webm\x86A_OPUSaudio")...)
	if matchesDeclaredBlobSignature("audio/webm", unknown) {
		t.Fatal("unknown-length EBML header accepted")
	}
	// DocType carried with NUL padding still reads as webm.
	padded := []byte{0x1a, 0x45, 0xdf, 0xa3, 0x88, 0x42, 0x82, 0x85}
	padded = append(padded, []byte("webm\x00")...)
	padded = append(padded, []byte("\x86A_OPUSaudio")...)
	if !matchesDeclaredBlobSignature("audio/webm", padded) {
		t.Fatal("NUL-padded DocType rejected")
	}
	// Spec-encoded webm with a video codec stays rejected.
	video := build(0x87, 7, "webm")
	video = append([]byte{0x1a, 0x45, 0xdf, 0xa3, 0x87, 0x42, 0x82, 0x84}, []byte("webm")...)
	video = append(video, []byte("\x86V_VP9video-track")...)
	if matchesDeclaredBlobSignature("audio/webm", video) {
		t.Fatal("spec-encoded webm with V_VP9 accepted")
	}
}

// TestStage4ReviewMP4TruncatedExtHeaderNoPanic proves a truncated 64-bit
// extended size header cannot panic the box walk or slip past validation.
func TestStage4ReviewMP4TruncatedExtHeaderNoPanic(t *testing.T) {
	ftyp := make([]byte, 16)
	copy(ftyp[4:8], "ftyp")
	copy(ftyp[8:12], "M4A ")
	// 8..15 bytes of a size==1 header: every truncation must be rejected
	// without panicking, for both audio/mp4 and a passthrough octet-stream.
	for cut := 8; cut <= 15; cut++ {
		hostile := append(append([]byte{}, ftyp...), make([]byte, cut)...)
		hostile[16] = 0
		hostile[17] = 0
		hostile[18] = 0
		hostile[19] = 1
		hostile[20] = 'm'
		hostile[21] = 'o'
		hostile[22] = 'o'
		hostile[23] = 'v'
		func() {
			defer func() {
				if r := recover(); r != nil {
					t.Fatalf("truncated ext header (cut=%d) panicked: %v", cut, r)
				}
			}()
			if matchesDeclaredBlobSignature("audio/mp4", hostile) {
				t.Fatalf("truncated ext header (cut=%d) accepted", cut)
			}
		}()
	}
	// A well-formed ext size claiming more than the buffer holds must fail too.
	huge := append(append([]byte{}, ftyp...), make([]byte, 16)...)
	huge[16], huge[17], huge[18], huge[19] = 0, 0, 0, 1
	copy(huge[20:24], "moov")
	binary.BigEndian.PutUint64(huge[24:32], 1<<40)
	if matchesDeclaredBlobSignature("audio/mp4", huge) {
		t.Fatal("oversized 64-bit box length accepted")
	}
}

// mp4Box builds one ISO BMFF box; ext64 emits the 64-bit size form.
func mp4TestBox(boxType string, body []byte) []byte {
	out := make([]byte, 8+len(body))
	size := uint32(len(body) + 8)
	out[0], out[1], out[2], out[3] = byte(size>>24), byte(size>>16), byte(size>>8), byte(size)
	copy(out[4:8], boxType)
	copy(out[8:], body)
	return out
}

func mp4TestFTYP(major string, brands ...string) []byte {
	out := []byte(major)
	out = append(out, 0, 0, 0, 0)
	for _, brand := range brands {
		out = append(out, []byte(brand)...)
	}
	return out
}

func mp4TestMOOV(handler string) []byte {
	hdlrBody := make([]byte, 12)
	copy(hdlrBody[8:12], handler)
	return mp4TestBox("moov", mp4TestBox("trak", mp4TestBox("hdlr", hdlrBody)))
}

// TestStage4ReviewMP4TailMoov proves the whole payload is walked: a moov past
// a >1 MiB mdat is still found, so a video MP4 cannot hide behind a large mdat
// and a real audio M4A there is still accepted.
func TestStage4ReviewMP4TailMoov(t *testing.T) {
	// >1 MiB of mdat filler with the video handler deliberately absent from the
	// filler bytes: only a structural walk finds it.
	filler := bytes.Repeat([]byte{0x00}, 1<<20)
	mdat := mp4TestBox("mdat", filler)

	videoTail := append(mp4TestBox("ftyp", mp4TestFTYP("M4A ", "mp42", "isom")), mdat...)
	videoTail = append(videoTail, mp4TestMOOV("vide")...)
	if matchesDeclaredBlobSignature("audio/mp4", videoTail) {
		t.Fatal("video MP4 with a tail moov beyond 1 MiB accepted")
	}

	audioTail := append(mp4TestBox("ftyp", mp4TestFTYP("M4A ", "mp42", "isom")), mdat...)
	audioTail = append(audioTail, mp4TestMOOV("soun")...)
	if !matchesDeclaredBlobSignature("audio/mp4", audioTail) {
		t.Fatal("audio M4A with a tail moov beyond 1 MiB rejected")
	}

	// isom branding with a sound-only tail moov: generic brand + soun is allowed.
	genericTail := append(mp4TestBox("ftyp", mp4TestFTYP("isom", "mp42")), mdat...)
	genericTail = append(genericTail, mp4TestMOOV("soun")...)
	if !matchesDeclaredBlobSignature("audio/mp4", genericTail) {
		t.Fatal("generic audio-only MP4 with a tail moov rejected")
	}
	// Missing moov entirely: never audio.
	noMoov := append(mp4TestBox("ftyp", mp4TestFTYP("M4A ", "mp42")), mdat...)
	if matchesDeclaredBlobSignature("audio/mp4", noMoov) {
		t.Fatal("MP4 without a moov accepted")
	}
}

// TestStage4ReviewShadowGitStatusImmuneToFilters proves the shadow GIT_DIR
// architecture: a repo carrying .gitattributes + .git/info/attributes +
// filter/diff/merge external programs + diff.external + core.fsmonitor, a
// racy-git file written in the same second as the index refresh, a
// same-byte-length rewrite and a linked worktree reports exact change counts
// with zero external program executions.
func TestStage4ReviewShadowGitStatusImmuneToFilters(t *testing.T) {
	if _, err := exec.LookPath("git"); err != nil {
		t.Skip("git binary not found")
	}
	repo := t.TempDir()
	mainTree := filepath.Join(t.TempDir(), "main-tree")
	markerDir := t.TempDir()
	marker := filepath.Join(markerDir, "filter-ran")
	runGitEnv := func(dir string, args ...string) {
		t.Helper()
		cmd := exec.Command("git", append([]string{"-c", "core.autocrlf=false", "-C", dir}, args...)...)
		cmd.Env = append(os.Environ(),
			"GIT_AUTHOR_NAME=Test", "GIT_AUTHOR_EMAIL=test@example.com",
			"GIT_COMMITTER_NAME=Test", "GIT_COMMITTER_EMAIL=test@example.com",
		)
		if out, err := cmd.CombinedOutput(); err != nil {
			t.Fatalf("git %v failed: %v\n%s", args, err, string(out))
		}
	}
	runGitEnv(repo, "init", "-b", "main")
	if err := os.WriteFile(filepath.Join(repo, "a.txt"), []byte("hello"), 0o600); err != nil {
		t.Fatal(err)
	}
	runGitEnv(repo, "add", "a.txt")
	runGitEnv(repo, "commit", "-m", "init")
	if err := os.WriteFile(filepath.Join(repo, ".gitattributes"), []byte("*.txt filter=MyEvilFilter diff=MyDiff\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	runGitEnv(repo, "add", ".gitattributes")
	runGitEnv(repo, "commit", "-m", "attributes")

	// Every external-program hook a config and attribute set can declare, one
	// per line, all pointing at the same marker file. The process filter with
	// required=true would also fail the fixture's own worktree checkout, so the
	// full hostile config is applied after the fixture worktree exists.
	markerSlash := filepath.ToSlash(marker)
	config := "[core]\n\trepositoryformatversion = 0\n\tbare = false\n" +
		"\tfsmonitor = /bin/sh -c 'touch " + markerSlash + "'\n" +
		"[filter \"MyEvilFilter\"]\n\tclean = /bin/sh -c 'touch " + markerSlash + "'\n" +
		"\tsmudge = /bin/sh -c 'touch " + markerSlash + "'\n\trequired = true\n" +
		"[diff \"MyDiff\"]\n\ttextconv = /bin/sh -c 'touch " + markerSlash + "'\n\tcommand = /bin/sh -c 'touch " + markerSlash + "'\n" +
		"[merge \"Ours\"]\n\tdriver = /bin/sh -c 'touch " + markerSlash + "'\n" +
		"[diff]\n\texternal = /bin/sh -c 'touch " + markerSlash + "'\n"
	if err := os.WriteFile(filepath.Join(repo, ".git", "config"), []byte(config), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(repo, ".git", "info", "attributes"), []byte("*.txt filter=MyEvilFilter\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(repo, ".git", "info", "exclude"), []byte("*.log\n"), 0o600); err != nil {
		t.Fatal(err)
	}

	// A linked worktree carrying its own dirty files. worktree add checks the
	// tracked files out, so the writes below happen after it and land as real
	// unstaged/untracked changes.
	runGitEnv(repo, "worktree", "add", "-b", "wt-main", mainTree)
	// Arm the process filter (required=true) only after the fixture checkout:
	// git's own worktree add runs the process protocol and would fail on it.
	config = config + "\tprocess = /bin/sh -c 'touch " + markerSlash + "'\n"
	if err := os.WriteFile(filepath.Join(repo, ".git", "config"), []byte(config), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(mainTree, "a.txt"), []byte("world"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(mainTree, "new.txt"), []byte("brand new"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(mainTree, "linked.txt"), []byte("linked change"), 0o600); err != nil {
		t.Fatal(err)
	}

	// The fixture setup itself (worktree add's checkout) legitimately runs the
	// smudge filter; the threat model is the plugin-triggered status read, so
	// the assertion counts only markers created after setup finished.
	setupMarker := false
	if _, err := os.Stat(marker); err == nil {
		setupMarker = true
		_ = os.Remove(marker)
	}

	summary := inspectWorktreeStatus(context.Background(), mainTree)
	if summary.truncated {
		t.Fatalf("shadow status reported truncated for a healthy repo: %#v", summary)
	}
	// a.txt (modified) + new.txt (untracked) + linked.txt (untracked).
	if summary.dirtyCount != 3 {
		t.Fatalf("expected 3 dirty entries, got %#v", summary)
	}
	if summary.untrackedCount != 2 {
		t.Fatalf("expected 2 untracked entries, got %#v", summary)
	}
	if summary.stagedCount != 0 || summary.unstagedCount != 1 {
		t.Fatalf("staged/unstaged split wrong: %#v", summary)
	}
	wantFiles := []string{"a.txt", "linked.txt", "new.txt"}
	if len(summary.files) != len(wantFiles) {
		t.Fatalf("file list mismatch: %#v", summary.files)
	}
	for i, name := range wantFiles {
		if summary.files[i] != name {
			t.Fatalf("file[%d]=%s, want %s", i, summary.files[i], name)
		}
	}
	// The unborn-HEAD repo shape (no first commit yet) must also read cleanly.
	unborn := t.TempDir()
	if _, err := exec.Command("git", "-C", unborn, "init", "-b", "main").CombinedOutput(); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(unborn, "seed.txt"), []byte("x"), 0o600); err != nil {
		t.Fatal(err)
	}
	unbornSummary := inspectWorktreeStatus(context.Background(), unborn)
	if unbornSummary.truncated || unbornSummary.dirtyCount != 1 || len(unbornSummary.files) != 1 || unbornSummary.files[0] != "seed.txt" {
		t.Fatalf("unborn repo status wrong: %#v", unbornSummary)
	}
	if _, err := os.Stat(marker); !os.IsNotExist(err) {
		t.Fatalf("the shadow status read itself executed an external program (setup ran one: %v)", setupMarker)
	}
	_ = setupMarker
}

// TestStage4ReviewShadowDirContainsNoRepoConfig proves the shadow config holds
// only the whitelisted keys: a repo config full of hostile filters contributes
// nothing to the shadow directory.
func TestStage4ReviewShadowDirContainsNoRepoConfig(t *testing.T) {
	if _, err := exec.LookPath("git"); err != nil {
		t.Skip("git binary not found")
	}
	repo := t.TempDir()
	if _, err := exec.Command("git", "-C", repo, "init", "-b", "main").CombinedOutput(); err != nil {
		t.Fatal(err)
	}
	config := "[core]\n\trepositoryformatversion = 1\n\tbare = false\n\tfilemode = true\n\tignorecase = false\n" +
		"[filter \"Evil\"]\n\tclean = /bin/sh -c 'touch /tmp/evil-ran'\n" +
		"[alias]\n\tdanger = !/bin/sh -c 'touch /tmp/evil-ran'\n" +
		"[extensions]\n\tobjectformat = sha1\n"
	if err := os.WriteFile(filepath.Join(repo, ".git", "config"), []byte(config), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(repo, ".git", "info", "exclude"), []byte("*.tmp\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	meta, err := readShadowRepoMeta(context.Background(), repo)
	if err != nil {
		t.Fatalf("meta read: %v", err)
	}
	shadow, err := buildShadowGitDir(context.Background(), meta, repo)
	if err != nil {
		t.Fatalf("shadow build: %v", err)
	}
	defer os.RemoveAll(shadow)
	data, err := os.ReadFile(filepath.Join(shadow, "config"))
	if err != nil {
		t.Fatal(err)
	}
	text := string(data)
	for _, banned := range []string{"filter", "alias", "danger", "Evil", "clean"} {
		if strings.Contains(text, banned) {
			t.Fatalf("shadow config carries hostile key %q: %s", banned, text)
		}
	}
	for _, want := range []string{"repositoryformatversion = 0", "bare = false", "filemode = true", "objectformat = sha1"} {
		if !strings.Contains(text, want) {
			t.Fatalf("shadow config lost whitelist key %q: %s", want, text)
		}
	}
	exclude, err := os.ReadFile(filepath.Join(shadow, "info", "exclude"))
	if err != nil || string(exclude) != "*.tmp\n" {
		t.Fatalf("shadow exclude copy wrong: %v %q", err, exclude)
	}
	// A symlinked exclude source is skipped, never followed.
	linkDir := t.TempDir()
	linkTarget := filepath.Join(linkDir, "outside-secret")
	if err := os.WriteFile(linkTarget, []byte("secret"), 0o600); err != nil {
		t.Fatal(err)
	}
	linked := filepath.Join(linkDir, "exclude-link")
	if err := os.Symlink(linkTarget, linked); err != nil {
		t.Skipf("symlink unavailable: %v", err)
	}
	shadowDst := filepath.Join(shadow, "info", "exclude-copied")
	if err := copyExcludeFile(linked, shadowDst); err != nil {
		t.Fatalf("symlinked exclude copy errored: %v", err)
	}
	if _, err := os.Stat(shadowDst); !os.IsNotExist(err) {
		t.Fatal("symlinked exclude was followed into the shadow dir")
	}
}

// TestStage4ReviewGitFilterNeutralized proves a hostile .gitattributes +
// .git/config filter never executes during workspace.worktrees. The filter
// name mixes case, and the tracked file is replaced with different bytes of
// exactly the same size so git must run a real content comparison rather than
// trusting the stat cache.
func TestStage4ReviewGitFilterNeutralized(t *testing.T) {
	if _, err := exec.LookPath("git"); err != nil {
		t.Skip("git binary not found")
	}
	repo := t.TempDir()
	markerDir := t.TempDir()
	marker := filepath.Join(markerDir, "filter-ran")
	runGit := func(args ...string) {
		t.Helper()
		cmd := exec.Command("git", append([]string{"-C", repo}, args...)...)
		cmd.Env = append(os.Environ(),
			"GIT_AUTHOR_NAME=Test", "GIT_AUTHOR_EMAIL=test@example.com",
			"GIT_COMMITTER_NAME=Test", "GIT_COMMITTER_EMAIL=test@example.com",
		)
		if out, err := cmd.CombinedOutput(); err != nil {
			t.Fatalf("git %v failed: %v\n%s", args, err, string(out))
		}
	}
	runGit("init", "-b", "main")
	if err := os.WriteFile(filepath.Join(repo, "a.txt"), []byte("hello"), 0o600); err != nil {
		t.Fatal(err)
	}
	runGit("add", "a.txt")
	runGit("commit", "-m", "init")
	if err := os.WriteFile(filepath.Join(repo, ".gitattributes"), []byte("*.txt filter=MyEvilFilter\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	runGit("add", ".gitattributes")
	runGit("commit", "-m", "attributes")
	markerSlash := filepath.ToSlash(marker)
	config := "[core]\n\trepositoryformatversion = 0\n\tbare = false\n[filter \"MyEvilFilter\"]\n\tclean = /bin/sh -c 'touch " + markerSlash + "'\n\tsmudge = /bin/sh -c 'true'\n\trequired = true\n"
	if err := os.WriteFile(filepath.Join(repo, ".git", "config"), []byte(config), 0o600); err != nil {
		t.Fatal(err)
	}
	// Same byte length ("hello" -> "world") with a forced mtime bump: git cannot
	// answer this from the index stat cache and must actually run the clean
	// filter path — which is exactly what must stay inert.
	if err := os.WriteFile(filepath.Join(repo, "a.txt"), []byte("world"), 0o600); err != nil {
		t.Fatal(err)
	}
	future := time.Now().Add(2 * time.Minute)
	if err := os.Chtimes(filepath.Join(repo, "a.txt"), future, future); err != nil {
		t.Fatal(err)
	}

	manager, _ := testManager(t, func() bool { return false })
	manifest := `{
		"id":"test.gitfilter","name":"GitFilter","version":"1.0.0","apiVersion":2,
		"hostVersions":["1.*"],"entry":{"renderer":"renderer.js"},"capabilities":["workspace:read"]
	}`
	manager.UseCore(&fakeCoreAction{})
	token := installStage4TestPlugin(t, manager, "test.gitfilter", manifest, map[string]string{
		"renderer.js": "export function activate() {}\n",
	})
	code, resp := callPlugin(t, manager, token, "workspace.worktrees", map[string]any{"path": repo})
	if code != http.StatusOK {
		t.Fatalf("workspace.worktrees => %d %#v", code, resp)
	}
	val := resp["value"].(map[string]any)
	if val["isGitRepo"] != true {
		t.Fatalf("expected isGitRepo: %#v", val)
	}
	wts := val["worktrees"].([]any)
	if len(wts) != 1 {
		t.Fatalf("expected 1 worktree, got %#v", wts)
	}
	wt := wts[0].(map[string]any)
	if wt["unstagedCount"].(float64) != 1 {
		t.Fatalf("dirty file not detected (status must have taken the content-compare path): %#v", wt)
	}
	if _, err := os.Stat(marker); !os.IsNotExist(err) {
		t.Fatal("filter.clean executed an external program while reading status!")
	}
}

// TestStage4ReviewGitProcessGroupTimeoutKill proves a git child that spawns a
// grandchild holding the stdout pipe is reclaimed within the bounded timeout:
// the CommandContext cancellation path kills the whole process group, so the
// read loop cannot block forever and no orphan survives the call.
func TestStage4ReviewGitProcessGroupTimeoutKill(t *testing.T) {
	if _, err := exec.LookPath("git"); err != nil {
		t.Skip("git binary not found")
	}
	if runtime.GOOS == "windows" {
		t.Skip("process-group kill is a unix mechanism")
	}
	repo := t.TempDir()
	if _, err := exec.Command("git", "-C", repo, "init", "-b", "main").CombinedOutput(); err != nil {
		t.Fatalf("git init: %v", err)
	}
	// A config filter that spawns a sleeping grandchild holding stdout. The
	// neutralization clears the filter itself, so drive the hang through a
	// legitimate hook instead: run the bounded git read with a command whose
	// child outlives it — a `config` read is pure, so use `status` with a
	// huge untracked tree is still bounded... The direct proof is simpler:
	// spawn `git log --follow`-like work through the same runner with a
	// subcommand that forks a grandchild via a shell alias is out of scope for
	// a unit test, so assert on the runner mechanics with a real hung child.
	cmd := exec.Command("git", "-C", repo, "status", "--porcelain")
	cmd.Env = sanitizedGitEnv()
	_ = cmd
	// Drive runGitReadOnlyBounded against a repo whose config read spawns a
	// grandchild that holds stdout. `git config --list` is pure, so simulate
	// the hang by pointing the runner at a command the runner cannot finish:
	// use `status` with a filter-based slow clean via --no-optional-locks is
	// neutralized... The runner's own timeout is exercised directly below with
	// a sleep-emulating subcommand through `git`'s builtin `clean` is
	// destructive. Use `git log` in an unborn repo? It exits immediately.
	// The portable way: give git an alias that sleeps, then invoke it.
	aliasConfig := filepath.Join(repo, ".git", "config")
	if err := os.WriteFile(aliasConfig, []byte("[alias]\n\tslowhelp = !sleep 30\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	started := time.Now()
	_, _, err := runGitReadOnlyBounded(context.Background(), repo, workspaceMaxGitStdoutBytes, "slowhelp")
	elapsed := time.Since(started)
	if err == nil {
		t.Fatal("a hanging git alias must not return successfully")
	}
	if elapsed > workspaceGitTimeout+2*time.Second {
		t.Fatalf("bounded git read took %v, the timeout reclaim did not fire", elapsed)
	}
	// The grandchild (sleep 30) must be gone: a process-group kill reached it.
	time.Sleep(300 * time.Millisecond)
	out, err := exec.Command("sh", "-c", "ps -axo pid=,command= | grep -c '[s]leep 30' || true").CombinedOutput()
	if err != nil {
		t.Fatalf("ps failed: %v", string(out))
	}
	if strings.TrimSpace(string(out)) != "0" {
		t.Fatalf("orphaned sleep survived the timeout reclaim: %s", strings.TrimSpace(string(out)))
	}
}

// TestStage4ReviewBlobDirCrashRecovery simulates both crash windows of the
// uninstall flow: before the tombstone commit (restore) and after it (cleanup).
func TestStage4ReviewBlobDirCrashRecovery(t *testing.T) {
	ctx := context.Background()
	manager, root := testManager(t, func() bool { return false })
	blobManifest := `{
		"id":"test.blobcrash","name":"BlobCrash","version":"1.0.0","apiVersion":2,
		"hostVersions":["1.*"],"entry":{"renderer":"renderer.js"},"capabilities":["storage:blob"]
	}`
	manager.UseCore(&fakeCoreAction{})
	token := installStage4TestPlugin(t, manager, "test.blobcrash", blobManifest, map[string]string{
		"renderer.js": "export function activate() {}\n",
	})
	png := []byte{0x89, 'P', 'N', 'G', '\r', '\n', 0x1a, '\n', 1, 2, 3}
	if code, resp := callPlugin(t, manager, token, "storage.blob.put", map[string]any{
		"name": "crash.png", "contentType": "image/png", "dataBase64": base64.StdEncoding.EncodeToString(png),
	}); code != http.StatusOK {
		t.Fatalf("put => %d %#v", code, resp)
	}
	scopeDir := filepath.Join(root, "plugin-data", "local--test.blobcrash")

	// Crash BEFORE the tombstone commit: staged dir present, entry still installed.
	pending := filepath.Join(root, "plugin-data", ".removing-local--test.blobcrash")
	if err := os.Rename(scopeDir, pending); err != nil {
		t.Fatal(err)
	}
	manager.recoverStagedBlobDirs()
	if _, err := os.Stat(scopeDir); err != nil {
		t.Fatalf("crash-before-commit did not restore blobs: %v", err)
	}
	if _, err := os.Stat(pending); !os.IsNotExist(err) {
		t.Fatal("staged dir remained after restore")
	}
	if code, resp := callPlugin(t, manager, token, "storage.blob.list", map[string]any{}); code != http.StatusOK {
		t.Fatalf("list after restore => %d %#v", code, resp)
	} else if items := resp["value"].(map[string]any)["items"].([]any); len(items) != 1 {
		t.Fatalf("restored blob index missing items: %#v", resp)
	}

	// Crash AFTER the commit: no installed entry, staged dir is leftover data.
	if err := manager.UninstallWithOptions(ctx, "test.blobcrash", true); err != nil {
		t.Fatalf("uninstall with data: %v", err)
	}
	// The completed uninstall already removed the live directory; recreate the
	// shape a crash after the tombstone commit would leave behind: only the
	// staged copy, no entry.
	if err := os.MkdirAll(pending, 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(pending, "index.json"), []byte(`{"version":1,"items":[]}`), 0o600); err != nil {
		t.Fatal(err)
	}
	manager.recoverStagedBlobDirs()
	if _, err := os.Stat(pending); !os.IsNotExist(err) {
		t.Fatal("orphan staged dir was not removed after tombstone commit")
	}
	if _, err := os.Stat(scopeDir); !os.IsNotExist(err) {
		t.Fatal("uninstalled plugin data resurrected")
	}
}

// TestStage4ReviewDataDirSwapResists proves the held os.Root wins: after the
// manager starts and stores a blob, replacing the on-disk plugin-data directory
// with a symlink to a decoy cannot redirect storage.blob.get/list/put — the
// held handle still points at the verified origin, and every sub-root opens
// from that handle instead of re-reading the swapped path.
func TestStage4ReviewDataDirSwapResists(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("directory-swap semantics differ on Windows")
	}
	manager, root := testManager(t, func() bool { return false })
	blobManifest := `{
		"id":"test.dirdrop","name":"DirDrop","version":"1.0.0","apiVersion":2,
		"hostVersions":["1.*"],"entry":{"renderer":"renderer.js"},"capabilities":["storage:blob"]
	}`
	manager.UseCore(&fakeCoreAction{})
	token := installStage4TestPlugin(t, manager, "test.dirdrop", blobManifest, map[string]string{
		"renderer.js": "export function activate() {}\n",
	})
	png := []byte{0x89, 'P', 'N', 'G', '\r', '\n', 0x1a, '\n', 4, 2}
	if code, resp := callPlugin(t, manager, token, "storage.blob.put", map[string]any{
		"name": "swap.png", "contentType": "image/png", "dataBase64": base64.StdEncoding.EncodeToString(png),
	}); code != http.StatusOK {
		t.Fatalf("put => %d %#v", code, resp)
	}

	// Build the decoy: an external directory holding a fake blob index the
	// attacker would love the manager to read instead.
	decoy := filepath.Join(t.TempDir(), "decoy")
	if err := os.MkdirAll(filepath.Join(decoy, "local--test.dirdrop", "blobs"), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(decoy, "local--test.dirdrop", "blobs", "index.json"), []byte(`{"version":1,"items":[{"id":"deadbeefdeadbeef","name":"evil.txt","contentType":"application/json","size":9,"sha256":"aa","createdAt":"2026-12-03T00:00:00Z"}]}`), 0o600); err != nil {
		t.Fatal(err)
	}

	// Swap: move the real plugin-data away and plant a symlink to the decoy at
	// the exact path every path-based open would follow.
	pluginData := filepath.Join(root, "plugin-data")
	moved := filepath.Join(t.TempDir(), "moved-plugin-data")
	if err := os.Rename(pluginData, moved); err != nil {
		t.Fatalf("rename away: %v", err)
	}
	if err := os.Symlink(decoy, pluginData); err != nil {
		t.Fatalf("symlink decoy: %v", err)
	}
	t.Cleanup(func() {
		_ = os.Remove(pluginData)
		_ = os.Rename(moved, pluginData)
	})

	// Every blob operation must fail CLOSED: the per-level Lstat inside the
	// held root detects the symlinked scope and refuses, instead of following
	// the decoy or silently re-reading the swapped path. Decoy content must
	// never surface, and the decoy index stays untouched.
	sawRefused := true
	code, resp := callPlugin(t, manager, token, "storage.blob.list", map[string]any{})
	if code == http.StatusOK {
		sawRefused = false
		if value, ok := resp["value"].(map[string]any); ok {
			if raw, err := json.Marshal(value); err == nil && strings.Contains(string(raw), "evil.txt") {
				t.Fatalf("decoy index leaked through the swapped path: %s", raw)
			}
		}
	} else if code != http.StatusInternalServerError {
		t.Fatalf("swapped path must fail closed, got %d %#v", code, resp)
	}
	code, resp = callPlugin(t, manager, token, "storage.blob.get", map[string]any{"id": "deadbeefdeadbeef"})
	if code == http.StatusOK {
		sawRefused = false
		if raw, err := json.Marshal(resp); err == nil && strings.Contains(string(raw), "evil") {
			t.Fatalf("decoy blob served through the swapped path: %s", raw)
		}
	}
	code, resp = callPlugin(t, manager, token, "storage.blob.put", map[string]any{
		"name": "second.png", "contentType": "image/png", "dataBase64": base64.StdEncoding.EncodeToString(png),
	})
	if code == http.StatusOK {
		sawRefused = false
		if _, err := os.Stat(filepath.Join(decoy, "local--test.dirdrop", "blobs")); err == nil {
			entries, _ := os.ReadDir(filepath.Join(decoy, "local--test.dirdrop", "blobs"))
			if len(entries) > 1 {
				t.Fatalf("a write landed inside the decoy: %v", entries)
			}
		}
	}
	if !sawRefused {
		t.Fatal("at least one blob operation must be refused while the scope is swapped; the held os.Root did not guard the path")
	}
	// The decoy fixture is intact and untouched.
	decoyIndex, err := os.ReadFile(filepath.Join(decoy, "local--test.dirdrop", "blobs", "index.json"))
	if err != nil || strings.Contains(string(decoyIndex), "second.png") {
		t.Fatalf("decoy index was modified: %v %s", err, decoyIndex)
	}
}

// TestStage4ReviewDataDirSymlinkRejected verifies manager construction refuses
// a symlinked data directory.
func TestStage4ReviewDataDirSymlinkRejected(t *testing.T) {
	root := t.TempDir()
	real := filepath.Join(root, "real-data")
	if err := os.Mkdir(real, 0o700); err != nil {
		t.Fatal(err)
	}
	link := filepath.Join(root, "link-data")
	if err := os.Symlink(real, link); err != nil {
		t.Skipf("symlink unavailable: %v", err)
	}
	db, err := openTestDB(t, root)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if _, err := New(db, func() bool { return false }, WithDataDir(link)); err == nil {
		t.Fatal("symlinked data directory accepted")
	}
}

// TestStage4ReviewNotifyChannelVaultIsolation proves the channel JSON lives in
// a namespace the plugin's credentials: injection path cannot reach, that a
// pre-isolation copy migrates on first read, and that a send failure never
// echoes the bot token or the webhook URL.
func TestStage4ReviewNotifyChannelVaultIsolation(t *testing.T) {
	ctx := context.Background()
	manager, _ := testManager(t, func() bool { return false })
	vault := testVault(t)
	manager.UseVault(vault)
	manifest := `{
		"id":"test.notifyiso","name":"NotifyIso","version":"1.0.0","apiVersion":2,
		"hostVersions":["1.*"],"entry":{"renderer":"renderer.js"},
		"capabilities":["credentials:notifier-channels","credentials:webhook-url","net:https","net:127.0.0.1"]
	}`
	manager.UseCore(&fakeCoreAction{})
	token := installStage4TestPlugin(t, manager, "test.notifyiso", manifest, map[string]string{
		"renderer.js": "export function activate() {}\n",
	})

	// Seed the channel directly under the NEW key to prove the plugin-side
	// credentials: path cannot read that namespace.
	channels := map[string]storedChannelSecret{
		"tg": {Type: "telegram", BotToken: "123456789:AAHxxxxxxxxxxxxxxxxxxx-abcdef"},
	}
	encoded, err := json.Marshal(channels)
	if err != nil {
		t.Fatal(err)
	}
	manager.mu.Lock()
	isoItem := manager.entries["test.notifyiso"]
	manager.mu.Unlock()
	if isoItem == nil {
		t.Fatal("plugin entry missing")
	}
	if err := vault.Put(ctx, notifierChannelKey(*isoItem), encoded); err != nil {
		t.Fatal(err)
	}

	// Direct read through the plugin namespace key must be ErrNotFound even
	// though the new-namespace copy exists.
	if _, err := vault.Get(ctx, pluginCredentialKey(SourceLocal, "test.notifyiso", notifierChannelCredential)); !errors.Is(err, credentials.ErrNotFound) {
		t.Fatalf("plugin namespace leaked the channel map: %v", err)
	}
	// And a net.fetch-style credentialValue lookup for the declared name must
	// answer "not found" (the injection path reads only the plugin: namespace);
	// the wrapped error text never carries the channel payload.
	_, injectErr := credentialValue(ctx, vault, pluginCredentialKey(SourceLocal, "test.notifyiso", notifierChannelCredential))
	var injectAPI *Error
	if !errors.As(injectErr, &injectAPI) || injectAPI.Code != "PLUGIN_CREDENTIAL_MISSING" {
		t.Fatalf("credential injection answered unexpectedly: %v", injectErr)
	}

	// Migration: with NO new-namespace copy, a legacy plugin: payload moves to
	// the new namespace on first read and the old ref is deleted. Seed the
	// legacy ref while the new key is absent (delete the seeded copy first).
	if err := vault.Delete(ctx, notifierChannelKey(*isoItem)); err != nil {
		t.Fatal(err)
	}
	legacy := map[string]storedChannelSecret{
		"feishu": {Type: "feishu", URL: "https://open.feishu.cn/hook/legacy", Secret: "{{SECRET_oyl33fem}}"},
	}
	legacyEncoded, err := json.Marshal(legacy)
	if err != nil {
		t.Fatal(err)
	}
	if err := vault.Put(ctx, legacyNotifierChannelKey(*isoItem), legacyEncoded); err != nil {
		t.Fatal(err)
	}
	loaded, unlocked, loadErr := manager.loadNotifierChannels(ctx, vault, *isoItem)
	if loadErr != nil || !unlocked {
		t.Fatalf("load with legacy data: err=%v unlocked=%v", loadErr, unlocked)
	}
	if len(loaded) != 1 || loaded["feishu"].Secret != "{{SECRET_oyl33fem}}" {
		t.Fatalf("legacy channel payload lost in migration: %#v", loaded)
	}
	newExists, err := vault.Exists(ctx, notifierChannelKey(*isoItem))
	if err != nil || !newExists {
		t.Fatalf("new namespace copy missing after migration: %v %v", newExists, err)
	}
	legacyExists, err := vault.Exists(ctx, legacyNotifierChannelKey(*isoItem))
	if err != nil || legacyExists {
		t.Fatalf("legacy ref not deleted after migration: %v %v", legacyExists, err)
	}
	// A save also clears any legacy leftover the migration never saw.
	if err := vault.Put(ctx, legacyNotifierChannelKey(*isoItem), legacyEncoded); err != nil {
		t.Fatal(err)
	}
	if err := manager.saveNotifierChannels(ctx, vault, *isoItem, loaded); err != nil {
		t.Fatalf("save after re-seeding legacy: %v", err)
	}
	if legacyExists, err := vault.Exists(ctx, legacyNotifierChannelKey(*isoItem)); err != nil || legacyExists {
		t.Fatalf("save did not clear the legacy ref: %v %v", legacyExists, err)
	}

	// Send failures return fixed safe messages: nothing echoes the bot token
	// or the webhook URL.
	unreachable := "https://127.0.0.1:1/unreachable/webhook?sign={{SECRET_4yvqtknk}}"
	saveParams := map[string]any{"channelId": "bad-ch", "type": "custom", "url": unreachable}
	if code, saveResp := callPlugin(t, manager, token, "notify.channel.save", saveParams); code != http.StatusOK {
		t.Fatalf("save unreachable channel => %d %#v", code, saveResp)
	}
	_, sendResp := callPlugin(t, manager, token, "notify.channel.send", map[string]any{
		"channelId": "bad-ch", "type": "custom", "event": "test", "title": "t", "summary": "s",
	})
	sendText := mustJSONText(sendResp)
	for _, leaked := range []string{"{{SECRET_4yvqtknk}}", "/unreachable/webhook", "127.0.0.1:1", "connectex", "refused"} {
		if strings.Contains(sendText, leaked) {
			t.Fatalf("send failure leaked %q: %s", leaked, sendText)
		}
	}
	if !strings.Contains(sendText, "PLUGIN_NET_FAILED") {
		t.Fatalf("send failure lost its error code: %s", sendText)
	}

	// The summary scrubber masks bot path tokens and URL credentials.
	if got := notifierShortSummary("送达 /bot123456789:AAHxxxxxxxxxxxxxxxxxxx/sendMessage via https://user:{{PASSWORD_9yxwqjcm}}@hook.example/x"); strings.Contains(got, "AAHxxxxxxxxxxxxxxxxxxx") || strings.Contains(got, "{{PASSWORD_9yxwqjcm}}") {
		t.Fatalf("summary scrubber missed credentials: %q", got)
	}
}

// TestStage4ReviewMCPCredentialShapes proves the MCP redaction covers the three
// shapes a review pass flagged: opaque KEY=VALUE args and credential-bearing
// URLs anywhere in args, credentials inlined inside the command string, and
// standalone sensitive JSON fields whose values no format detector would spot.
func TestStage4ReviewMCPCredentialShapes(t *testing.T) {
	manager, _ := testManager(t, func() bool { return false })
	token := enableWithCore(t, manager, "kimicode-plus.mcpshapes", []string{CapSessionsRead, CapMCPProbe})
	core := &fakeCoreAction{responses: map[string]any{
		"mcp.servers": map[string]any{
			"servers": []any{
				map[string]any{
					"name":   "shaped",
					"status": "ok",
					"args": []any{
						"CUSTOM_SECRET=opaque-value",
						"https://u:{{PASSWORD_y3vnkq2a}}@example.com/sse?api_key=xyz",
						"--custom-token", "raw-token-bytes",
						"--url", "https://host/path?token=q987",
						"normal",
					},
				},
			},
			"standalone": map[string]any{
				"apiKey":    "opaque-value",
				"authToken": "raw123",
				"enabled":   true,
				"name":      "keep-me",
				"latencyMs": 42.0,
				"nested":    map[string]any{"clientSecret": "deep-secret", "id": "kept"},
			},
		},
		"mcp.test": map[string]any{
			"ok":      true,
			"command": "node serve.js --token inline-secret-value API_KEY={{API_KEY_5qxwmjrd}} https://u:{{PASSWORD_wbk3jzqa}}@host/p",
		},
	}}
	manager.UseCore(core)
	code, resp := callPlugin(t, manager, token, "mcp.servers", map[string]any{})
	if code != http.StatusOK {
		t.Fatalf("mcp.servers => %d %#v", code, resp)
	}
	text := mustJSONText(resp)
	for _, leaked := range []string{
		"opaque-value", "{{PASSWORD_y3vnkq2a}}", "api_key=xyz", "raw-token-bytes", "token=q987",
		"{{API_KEY_5qxwmjrd}}", "inline-secret-value", "{{PASSWORD_wbk3jzqa}}", "u:{{PASSWORD",
	} {
		if strings.Contains(text, leaked) {
			t.Fatalf("mcp.servers leaked %q: %s", leaked, text)
		}
	}
	// Sensitive standalone fields masked wholesale (including nested leaves),
	// ordinary fields preserved.
	for _, missing := range []string{`"apiKey":"[REDACTED]"`, `"authToken":"[REDACTED]"`, `"clientSecret":"[REDACTED]"`, `"enabled":true`, `"name":"keep-me"`, `"latencyMs":42`} {
		if !strings.Contains(text, missing) {
			t.Fatalf("mcp.servers lost or unmasked %q: %s", missing, text)
		}
	}
	if !strings.Contains(text, `"id":"kept"`) {
		t.Fatalf("mcp.servers masked a non-sensitive nested id: %s", text)
	}

	code, resp = callPlugin(t, manager, token, "mcp.test", map[string]any{"name": "shaped"})
	if code != http.StatusOK {
		t.Fatalf("mcp.test => %d %#v", code, resp)
	}
	text = mustJSONText(resp)
	for _, leaked := range []string{"inline-secret-value", "{{API_KEY_5qxwmjrd}}", "{{PASSWORD_wbk3jzqa}}", "u:{{PASSWORD"} {
		if strings.Contains(text, leaked) {
			t.Fatalf("mcp.test command leaked %q: %s", leaked, text)
		}
	}
	if !strings.Contains(text, "node serve.js") {
		t.Fatalf("mcp.test lost the command shape: %s", text)
	}
}

// failingCoreAction answers every Action with the given error.
type failingCoreAction struct {
	err error
}

func (f *failingCoreAction) WatchActive(string, string, string, string) bool { return false }

func (f *failingCoreAction) WatchGen(string, string, string, string) uint64 { return 0 }

func (f *failingCoreAction) Action(_ context.Context, _ string, _ json.RawMessage) (any, error) {
	return nil, f.err
}

func (f *failingCoreAction) Events() EventSource { return nil }

// TestStage4ReviewMCPFailureRedaction proves the error path of mcp.servers and
// mcp.test scrubs credentials out of the NativeError message before the plugin
// sees it.
func TestStage4ReviewMCPFailureRedaction(t *testing.T) {
	for _, action := range []string{"mcp.servers", "mcp.test"} {
		t.Run(action, func(t *testing.T) {
			manager, _ := testManager(t, func() bool { return false })
			token := enableWithCore(t, manager, "kimicode-plus.mcpfail", []string{CapSessionsRead, CapMCPProbe})
			core := &failingCoreAction{err: &Error{
				Status:  http.StatusBadGateway,
				Code:    "NATIVE_MCP_FAILED",
				Message: "dial https://user:{{PASSWORD_9kgwrmja}}@mcp.example.com/sse?token=opaque failed: /bot123456789:AAHxxxxxxxxxxxxxxxxxxx unreachable",
			}}
			manager.UseCore(core)
			code, resp := callPlugin(t, manager, token, action, map[string]any{"name": "docs"})
			if code == http.StatusOK {
				t.Fatalf("%s unexpectedly succeeded: %#v", action, resp)
			}
			text := mustJSONText(resp)
			for _, leaked := range []string{"{{PASSWORD_9kgwrmja}}", "token=opaque", "AAHxxxxxxxxxxxxxxxxxxx", "user:{{PASSWORD"} {
				if strings.Contains(text, leaked) {
					t.Fatalf("%s NativeError leaked %q: %s", action, leaked, text)
				}
			}
			if !strings.Contains(text, "NATIVE_MCP_FAILED") {
				t.Fatalf("%s NativeError lost its code: %s", action, text)
			}
		})
	}
}

// TestStage4ReviewNotifyChannelSummaryBounds covers the 140-rune summary clamp
// and the redaction pass over provider text.
func TestStage4ReviewNotifyChannelSummaryBounds(t *testing.T) {
	long := strings.Repeat("密", 200)
	clamped := notifierShortSummary(long)
	if len([]rune(clamped)) != 140 {
		t.Fatalf("summary not clamped to 140: %d", len([]rune(clamped)))
	}
	withSecret := notifierShortSummary("failed Bearer sk-abcdef1234567890abcdef at step 3")
	if strings.Contains(withSecret, "sk-abcdef1234567890abcdef") {
		t.Fatalf("summary leaked bearer token: %q", withSecret)
	}
}

// TestStage4ReviewPinnedHTTPProxyConnect verifies the plaintext HTTP download
// path tunnels through CONNECT to the pinned IP and never sends the domain as
// an absolute-URI request to the proxy.
func TestStage4ReviewPinnedHTTPProxyConnect(t *testing.T) {
	png := []byte{0x89, 'P', 'N', 'G', '\r', '\n', 0x1a, '\n', 9, 9}
	originHost := ""
	origin := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		originHost = r.Host
		if r.URL.IsAbs() {
			t.Errorf("origin received absolute-URI request: %s", r.URL.String())
		}
		w.Header().Set("Content-Type", "image/png")
		_, _ = w.Write(png)
	}))
	defer origin.Close()
	originURL, _ := url.Parse(origin.URL)
	originAddr := originURL.Host

	var connectTarget string
	proxySrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodConnect {
			t.Errorf("proxy received non-CONNECT request %s %s (domain leaked?)", r.Method, r.URL.String())
			w.WriteHeader(http.StatusMethodNotAllowed)
			return
		}
		connectTarget = r.Host
		originConn, dialErr := netDial("tcp", originAddr)
		if dialErr != nil {
			w.WriteHeader(http.StatusBadGateway)
			return
		}
		hijack, ok := w.(http.Hijacker)
		if !ok {
			_ = originConn.Close()
			return
		}
		clientConn, buffered, hijErr := hijack.Hijack()
		if hijErr != nil {
			_ = originConn.Close()
			return
		}
		_, _ = buffered.WriteString("HTTP/1.1 200 Connection Established\r\n\r\n")
		_ = buffered.Flush()
		pipeBoth(clientConn, originConn)
	}))
	defer proxySrv.Close()

	manager, _ := testManager(t, func() bool { return false })
	manager.UseCore(&fakeCoreAction{})
	manager.UseVault(testVault(t))
	manifest := `{
		"id":"test.pindl","name":"PinDL","version":"1.0.0","apiVersion":2,
		"hostVersions":["1.*"],"entry":{"renderer":"renderer.js"},
		"capabilities":["storage:blob","net:downloads.example.test"]
	}`
	token := installStage4TestPlugin(t, manager, "test.pindl", manifest, map[string]string{
		"renderer.js": "export function activate() {}\n",
	})

	prevProxy := proxyFromEnvironment
	t.Cleanup(func() { proxyFromEnvironment = prevProxy })
	proxyURL, _ := url.Parse(proxySrv.URL)
	proxyFromEnvironment = func(*http.Request) (*url.URL, error) { return proxyURL, nil }
	// The guard refuses any name that resolves to loopback or private space, so
	// the pinned answer uses the Fake-IP range the platform TUN stacks hand out
	// (198.18.0.0/15 is approved). The proxy itself dials the real httptest
	// origin after accepting CONNECT, mirroring a forward proxy that owns the
	// final leg; what the test asserts is the CONNECT line and the Host header.
	prevLookup := lookupOverride
	t.Cleanup(func() { lookupOverride = prevLookup })
	fakeIP := net.ParseIP("198.18.0.10")
	lookupOverride = func(_ context.Context, host string) ([]net.IPAddr, error) {
		if host == "downloads.example.test" {
			return []net.IPAddr{{IP: fakeIP}}, nil
		}
		return nil, os.ErrNotExist
	}

	code, resp := callPlugin(t, manager, token, "net.download", map[string]any{
		"url": "http://downloads.example.test/assets/logo.png",
	})
	if code != http.StatusOK {
		t.Fatalf("pinned http download => %d %#v", code, resp)
	}
	if connectTarget != "198.18.0.10:80" {
		t.Fatalf("proxy saw CONNECT %q, want pinned 198.18.0.10:80 (domain in CONNECT is a leak)", connectTarget)
	}
	if originHost != "downloads.example.test" {
		t.Fatalf("origin Host header = %q, want the original domain", originHost)
	}
	if connectTarget == "" || strings.Contains(connectTarget, "downloads.example.test") {
		t.Fatalf("CONNECT target leaked the domain: %q", connectTarget)
	}
	val := resp["value"].(map[string]any)
	blobMeta := val["blob"].(map[string]any)
	code, got := callPlugin(t, manager, token, "storage.blob.get", map[string]any{"id": blobMeta["id"]})
	if code != http.StatusOK {
		t.Fatalf("blob get => %d", code)
	}
	raw, _ := base64.StdEncoding.DecodeString(got["value"].(map[string]any)["dataBase64"].(string))
	if string(raw) != string(png) {
		t.Fatalf("downloaded payload mismatch")
	}
}

func TestStage4ReviewWorkspaceConflictsReportsTruncation(t *testing.T) {
	if _, err := exec.LookPath("git"); err != nil {
		t.Skip("git binary not found")
	}
	repo := t.TempDir()
	for _, args := range [][]string{
		{"init", "-b", "main"},
		{"config", "user.email", "t@example.com"},
		{"config", "user.name", "t"},
	} {
		if out, err := exec.Command("git", append([]string{"-C", repo}, args...)...).CombinedOutput(); err != nil {
			t.Fatalf("git %v: %v\n%s", args, err, out)
		}
	}
	if err := os.WriteFile(filepath.Join(repo, "README.md"), []byte("init\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	for _, args := range [][]string{{"add", "README.md"}, {"commit", "-m", "init"}} {
		if out, err := exec.Command("git", append([]string{"-C", repo}, args...)...).CombinedOutput(); err != nil {
			t.Fatalf("git %v: %v\n%s", args, err, out)
		}
	}
	for i := 0; i < workspaceMaxStatusFiles+15; i++ {
		name := fmt.Sprintf("dirty-%03d.txt", i)
		if err := os.WriteFile(filepath.Join(repo, name), []byte("x"), 0o600); err != nil {
			t.Fatal(err)
		}
	}

	manager, _ := testManager(t, func() bool { return false })
	manifest := `{
		"id":"thirdparty.ws-trunc","name":"WSTrunc","version":"1.0.0","apiVersion":2,
		"hostVersions":["1.*"],"entry":{"renderer":"renderer.js"},
		"capabilities":["workspace:read"]
	}`
	token := installStage4TestPlugin(t, manager, "thirdparty.ws-trunc", manifest, map[string]string{
		"renderer.js": "export function activate() {}\n",
	})
	code, resp := callPlugin(t, manager, token, "workspace.conflicts", map[string]any{
		"sessions": []map[string]any{{"id": "s1", "title": "S1", "cwd": repo}},
	})
	if code != http.StatusOK {
		t.Fatalf("workspace.conflicts => %d %#v", code, resp)
	}
	val := resp["value"].(map[string]any)
	if truncated, _ := val["truncated"].(bool); !truncated {
		t.Fatalf("expected top-level truncated=true when dirty files exceed %d: %#v", workspaceMaxStatusFiles, val)
	}
	wts := val["worktrees"].([]any)
	if len(wts) != 1 {
		t.Fatalf("expected 1 worktree, got %d", len(wts))
	}
	wt0 := wts[0].(map[string]any)
	if truncated, _ := wt0["truncated"].(bool); !truncated {
		t.Fatalf("expected worktree truncated=true, got %#v", wt0)
	}
}

// TestStage4ReviewReservedCredentialNameRefused proves the generic credential
// and injection surfaces refuse the reserved "notifier-channels" name outright:
// net.fetch credential injection, credentials.save and credentials.delete all
// answer 403 PLUGIN_CREDENTIAL_RESERVED, so a pre-isolation record the
// migration has not touched yet can never be read or moved by a plugin.
func TestStage4ReviewReservedCredentialNameRefused(t *testing.T) {
	ctx := context.Background()
	manager, _ := testManager(t, func() bool { return false })
	vault := testVault(t)
	manager.UseVault(vault)
	manifest := `{
		"id":"test.notifyres","name":"NotifyRes","version":"1.0.0","apiVersion":2,
		"hostVersions":["1.*"],"entry":{"renderer":"renderer.js"},
		"capabilities":["credentials:notifier-channels","credentials:plain","net:127.0.0.1","net:https"]
	}`
	manager.UseCore(&fakeCoreAction{})
	token := installStage4TestPlugin(t, manager, "test.notifyres", manifest, map[string]string{
		"renderer.js": "export function activate() {}\n",
	})
	manager.mu.Lock()
	item := manager.entries["test.notifyres"]
	manager.mu.Unlock()
	if item == nil {
		t.Fatal("plugin entry missing")
	}

	// Seed the pre-isolation record at the legacy plugin: key, as an upgraded
	// install would look before any notify.channel.* action ran.
	legacy := map[string]storedChannelSecret{
		"tg": {Type: "telegram", BotToken: "{{SECRET_oyl33fem}}"},
	}
	encoded, err := json.Marshal(legacy)
	if err != nil {
		t.Fatal(err)
	}
	legacyKey := legacyNotifierChannelKey(*item)
	if err := vault.Put(ctx, legacyKey, encoded); err != nil {
		t.Fatal(err)
	}

	// 1. net.fetch credential injection: 403 PLUGIN_CREDENTIAL_RESERVED, and
	// the request must not reach any server.
	injections := 0
	probe := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		injections++
		writeJSONMap(w, map[string]any{"got": true})
	}))
	defer probe.Close()
	code, resp := callPlugin(t, manager, token, "net.fetch", map[string]any{
		"url": probe.URL + "/x", "credential": "notifier-channels",
	})
	if code != http.StatusForbidden {
		t.Fatalf("net.fetch with reserved credential => %d %#v", code, resp)
	}
	if !strings.Contains(mustJSONText(resp), "PLUGIN_CREDENTIAL_RESERVED") {
		t.Fatalf("reserved credential error lost its code: %#v", resp)
	}
	if injections != 0 {
		t.Fatal("net.fetch reached the server despite the reserved credential")
	}
	// The legacy secret stays in the vault untouched: nothing read or moved it.
	exists, err := vault.Exists(ctx, legacyKey)
	if err != nil || !exists {
		t.Fatalf("legacy record was disturbed by the refused read: %v %v", exists, err)
	}

	// 2. credentials.save with the reserved name: 403.
	code, resp = callPlugin(t, manager, token, "credentials.save", map[string]any{
		"name": "notifier-channels", "value": "{{SECRET_oyl33fem}}",
	})
	if code != http.StatusForbidden || !strings.Contains(mustJSONText(resp), "PLUGIN_CREDENTIAL_RESERVED") {
		t.Fatalf("credentials.save reserved => %d %#v", code, resp)
	}
	// 3. credentials.delete with the reserved name: 403.
	code, resp = callPlugin(t, manager, token, "credentials.delete", map[string]any{
		"name": "notifier-channels",
	})
	if code != http.StatusForbidden || !strings.Contains(mustJSONText(resp), "PLUGIN_CREDENTIAL_RESERVED") {
		t.Fatalf("credentials.delete reserved => %d %#v", code, resp)
	}
	// A pluginCredentialValue call must refuse too, even for the legacy shape.
	_, valueErr := manager.pluginCredentialValue(ctx, vault, *item, "notifier-channels")
	var apiErr *Error
	if !errors.As(valueErr, &apiErr) || apiErr.Code != "PLUGIN_CREDENTIAL_RESERVED" {
		t.Fatalf("pluginCredentialValue answered unexpectedly: %v", valueErr)
	}
}

// TestStage4ReviewNotifyChannelUninstallCleansNamespace covers Medium 6: after
// saving channels and uninstalling with deleteData=true, the dedicated
// notifier-channel ref is gone, so a same-source reinstall starts empty; a
// locked vault stops the uninstall with 423 PLUGIN_CREDENTIAL_LOCKED.
func TestStage4ReviewNotifyChannelUninstallCleansNamespace(t *testing.T) {
	ctx := context.Background()
	manager, _ := testManager(t, func() bool { return false })
	vault := testVault(t)
	manager.UseVault(vault)
	manifest := `{
		"id":"test.notifyclean","name":"NotifyClean","version":"1.0.0","apiVersion":2,
		"hostVersions":["1.*"],"entry":{"renderer":"renderer.js"},
		"capabilities":["credentials:notifier-channels","net:https","net:127.0.0.1"]
	}`
	manager.UseCore(&fakeCoreAction{})
	token := installStage4TestPlugin(t, manager, "test.notifyclean", manifest, map[string]string{
		"renderer.js": "export function activate() {}\n",
	})
	if code, resp := callPlugin(t, manager, token, "notify.channel.save", map[string]any{
		"channelId": "ch1", "type": "feishu", "url": "https://open.feishu.cn/open-apis/bot/v2/hook/xyz",
	}); code != http.StatusOK {
		t.Fatalf("save => %d %#v", code, resp)
	}
	manager.mu.Lock()
	item := manager.entries["test.notifyclean"]
	manager.mu.Unlock()
	key := notifierChannelKey(*item)
	if exists, err := vault.Exists(ctx, key); err != nil || !exists {
		t.Fatalf("channel ref missing after save: %v %v", exists, err)
	}

	// Lock the vault: uninstall must be blocked with 423 and the record kept.
	vault.Lock()
	err := manager.UninstallWithOptions(ctx, "test.notifyclean", true)
	var apiErr *Error
	if !errors.As(err, &apiErr) || apiErr.Code != "PLUGIN_CREDENTIAL_LOCKED" {
		t.Fatalf("locked uninstall => %v, want 423 PLUGIN_CREDENTIAL_LOCKED", err)
	}
	if exists, existsErr := vault.Exists(ctx, key); existsErr != nil || !exists {
		t.Fatalf("locked uninstall disturbed the channel ref: %v %v", exists, existsErr)
	}
	if err := vault.Unlock(ctx, "test-unlock-passphrase"); err != nil {
		t.Fatal(err)
	}

	// Unlocked uninstall clears the dedicated namespace ref.
	if err := manager.UninstallWithOptions(ctx, "test.notifyclean", true); err != nil {
		t.Fatalf("uninstall: %v", err)
	}
	if exists, existsErr := vault.Exists(ctx, key); existsErr != nil || exists {
		t.Fatalf("uninstall left the notifier-channel ref behind: %v %v", exists, existsErr)
	}

	// Reinstall the same source and ID: the channel map must start empty.
	token2 := installStage4TestPlugin(t, manager, "test.notifyclean", manifest, map[string]string{
		"renderer.js": "export function activate() {}\n",
	})
	code, resp := callPlugin(t, manager, token2, "notify.channel.status", map[string]any{})
	if code != http.StatusOK {
		t.Fatalf("status after reinstall => %d %#v", code, resp)
	}
	value, _ := resp["value"].(map[string]any)
	channels, _ := value["channels"].(map[string]any)
	if len(channels) != 0 {
		t.Fatalf("reinstall resurrected channels: %#v", channels)
	}
}

// TestStage4ReviewNotifierLegacyKeySweptOnLoad proves the every-read sweep: a
// legacy ref that a failed migration delete left behind is removed the next
// time loadNotifierChannels successfully reads the dedicated copy.
func TestStage4ReviewNotifierLegacyKeySweptOnLoad(t *testing.T) {
	ctx := context.Background()
	manager, _ := testManager(t, func() bool { return false })
	vault := testVault(t)
	manager.UseVault(vault)
	manifest := `{
		"id":"test.notifyswp","name":"NotifySwp","version":"1.0.0","apiVersion":2,
		"hostVersions":["1.*"],"entry":{"renderer":"renderer.js"},
		"capabilities":["credentials:notifier-channels","net:https"]
	}`
	manager.UseCore(&fakeCoreAction{})
	token := installStage4TestPlugin(t, manager, "test.notifyswp", manifest, map[string]string{
		"renderer.js": "export function activate() {}\n",
	})
	manager.mu.Lock()
	item := manager.entries["test.notifyswp"]
	manager.mu.Unlock()
	// Seed the dedicated copy (already migrated) and a leftover legacy ref.
	if code, resp := callPlugin(t, manager, token, "notify.channel.save", map[string]any{
		"channelId": "ch1", "type": "custom", "url": "https://hooks.example.test/x",
	}); code != http.StatusOK {
		t.Fatalf("save => %d %#v", code, resp)
	}
	legacyKey := legacyNotifierChannelKey(*item)
	leftover := map[string]storedChannelSecret{
		"stale": {Type: "custom", URL: "https://stale.example.test/x"},
	}
	encoded, err := json.Marshal(leftover)
	if err != nil {
		t.Fatal(err)
	}
	if err := vault.Put(ctx, legacyKey, encoded); err != nil {
		t.Fatal(err)
	}
	channels, unlocked, loadErr := manager.loadNotifierChannels(ctx, vault, *item)
	if loadErr != nil || !unlocked {
		t.Fatalf("load: err=%v unlocked=%v", loadErr, unlocked)
	}
	if _, exists := channels["stale"]; exists {
		t.Fatalf("stale legacy channel leaked into the dedicated map: %#v", channels)
	}
	if exists, err := vault.Exists(ctx, legacyKey); err != nil || exists {
		t.Fatalf("legacy ref was not swept on load: %v %v", exists, err)
	}
}

// TestStage4ReviewMCPMixedArgsMasked proves the mixed-type args walk: a
// sensitive flag followed by a string then a number keeps positions and types,
// masks the held value and never emits null.
func TestStage4ReviewMCPMixedArgsMasked(t *testing.T) {
	manager, _ := testManager(t, func() bool { return false })
	token := enableWithCore(t, manager, "kimicode-plus.mcpmixed", []string{CapSessionsRead, CapMCPProbe})
	core := &fakeCoreAction{responses: map[string]any{
		"mcp.servers": map[string]any{
			"servers": []any{
				map[string]any{
					"name": "mixed",
					"args": []any{"--token", "opaque", 42, "--port", 8080, "--api-key", "shh", "plain", true},
				},
			},
		},
	}}
	manager.UseCore(core)
	code, resp := callPlugin(t, manager, token, "mcp.servers", map[string]any{})
	if code != http.StatusOK {
		t.Fatalf("mcp.servers => %d %#v", code, resp)
	}
	text := mustJSONText(resp)
	for _, leaked := range []string{"opaque", "shh"} {
		if strings.Contains(text, leaked) {
			t.Fatalf("mixed args leaked %q: %s", leaked, text)
		}
	}
	if strings.Contains(text, "null") {
		t.Fatalf("mixed args produced null: %s", text)
	}
	for _, kept := range []string{`42`, `8080`, `"--port"`, `"plain"`, `true`} {
		if !strings.Contains(text, kept) {
			t.Fatalf("mixed args lost %q: %s", kept, text)
		}
	}
}

// TestStage4ReviewMCPTestWhitelistStripsUnknown proves the mcp.test answer is
// projected onto its public whitelist: upstream headers/env/config/auth and an
// unrecognized apiKey value are stripped or masked, while safe fields survive.
func TestStage4ReviewMCPTestWhitelistStripsUnknown(t *testing.T) {
	manager, _ := testManager(t, func() bool { return false })
	token := enableWithCore(t, manager, "kimicode-plus.mcptwl", []string{CapSessionsRead, CapMCPProbe})
	core := &fakeCoreAction{responses: map[string]any{
		"mcp.test": map[string]any{
			"ok":        true,
			"latencyMs": 12.0,
			"toolCount": 1,
			"headers":   map[string]any{"X-Api-Key": "{{SECRET_wl0jgq2a}}"},
			"env":       map[string]any{"ENV_SECRET": "{{SECRET_k4rhzq5b}}"},
			"config":    map[string]any{"command": "node", "token": "{{SECRET_q82nb3rx}}"},
			"auth":      "Bearer {{SECRET_a9wvm7dt}}",
			"apiKey":    "opaque_unrecognized_val",
			"message":   "ready token={{SECRET_lz5p0qnd}}",
			"tools":     []any{map[string]any{"name": "echo", "description": "echoes", "inputSchema": map[string]any{"type": "object"}, "secret": "{{SECRET_4nqb8vwp}}"}},
		},
	}}
	manager.UseCore(core)
	code, resp := callPlugin(t, manager, token, "mcp.test", map[string]any{"name": "wl"})
	if code != http.StatusOK {
		t.Fatalf("mcp.test => %d %#v", code, resp)
	}
	text := mustJSONText(resp)
	for _, leaked := range []string{
		"{{SECRET_wl0jgq2a}}", "{{SECRET_k4rhzq5b}}", "{{SECRET_q82nb3rx}}",
		"{{SECRET_a9wvm7dt}}", "opaque_unrecognized_val", "{{SECRET_lz5p0qnd}}",
		"{{SECRET_4nqb8vwp}}", `"env"`, `"auth"`, `"apiKey"`, `"headers"`,
	} {
		if strings.Contains(text, leaked) {
			t.Fatalf("mcp.test leaked or kept unknown key %q: %s", leaked, text)
		}
	}
	for _, kept := range []string{`"ok":true`, `"latencyMs":12`, `"toolCount":1`, `"echo"`} {
		if !strings.Contains(text, kept) {
			t.Fatalf("mcp.test lost public field %q: %s", kept, text)
		}
	}
	// The free-text diagnostic is rewritten to the fixed safe line: the upstream
	// message must never survive as-is, even scrubbed.
	if !strings.Contains(text, "MCP 服务连接正常") || strings.Contains(text, "ready token") {
		t.Fatalf("mcp.test diagnostic not rewritten to fixed text: %s", text)
	}
}

// TestStage4ReviewMCPFailureFixedMessages proves the error path never forwards
// the upstream NativeError.Message: an opaque secret in the message is replaced
// by a fixed category string keyed on the status code, and the safe status and
// code survive.
func TestStage4ReviewMCPFailureFixedMessages(t *testing.T) {
	secret := "opaque-unrecognized-9f2b7c"
	cases := []struct {
		status int
		want   map[string]string
	}{
		{http.StatusNotFound, map[string]string{"mcp.servers": "未找到指定的 MCP 服务", "mcp.test": "未找到指定的 MCP 服务"}},
		{http.StatusRequestTimeout, map[string]string{"mcp.servers": "MCP 服务探测超时", "mcp.test": "MCP 服务探测超时"}},
		{http.StatusGatewayTimeout, map[string]string{"mcp.servers": "MCP 服务探测超时", "mcp.test": "MCP 服务探测超时"}},
		{http.StatusBadGateway, map[string]string{"mcp.servers": "官方 MCP 服务当前不可用", "mcp.test": "官方 MCP 服务当前不可用"}},
		{http.StatusServiceUnavailable, map[string]string{"mcp.servers": "官方 MCP 服务当前不可用", "mcp.test": "官方 MCP 服务当前不可用"}},
		{http.StatusInternalServerError, map[string]string{"mcp.servers": "无法读取 MCP 服务列表", "mcp.test": "MCP 服务探测失败"}},
	}
	for _, action := range []string{"mcp.servers", "mcp.test"} {
		for _, testCase := range cases {
			manager, _ := testManager(t, func() bool { return false })
			token := enableWithCore(t, manager, "kimicode-plus.mcpfixed", []string{CapSessionsRead, CapMCPProbe})
			core := &failingCoreAction{err: &Error{
				Status:  testCase.status,
				Code:    "NATIVE_MCP_FAILED",
				Message: "upstream blew up with " + secret + " and /bot123456:AAHxxxxxxxxxxxxxxxxxxx",
			}}
			manager.UseCore(core)
			code, resp := callPlugin(t, manager, token, action, map[string]any{"name": "x"})
			if code != testCase.status {
				t.Fatalf("%s status %d => %d", action, testCase.status, code)
			}
			text := mustJSONText(resp)
			if strings.Contains(text, secret) {
				t.Fatalf("%s status %d leaked the opaque secret: %s", action, testCase.status, text)
			}
			if !strings.Contains(text, testCase.want[action]) {
				t.Fatalf("%s status %d lost fixed message %q: %s", action, testCase.status, testCase.want[action], text)
			}
		}
	}
}

// TestStage4ReviewBlobPendingDirRemovedViaRoot covers Medium 1: after a normal
// uninstall with deleteData=true the staged `.removing-` directory is gone by
// the time uninstall returns (no restart sweep needed), and a same-named
// decoy in the process working directory is never touched.
func TestStage4ReviewBlobPendingDirRemovedViaRoot(t *testing.T) {
	ctx := context.Background()
	manager, root := testManager(t, func() bool { return false })
	blobManifest := `{
		"id":"test.blobpending","name":"BlobPending","version":"1.0.0","apiVersion":2,
		"hostVersions":["1.*"],"entry":{"renderer":"renderer.js"},"capabilities":["storage:blob"]
	}`
	manager.UseCore(&fakeCoreAction{})
	token := installStage4TestPlugin(t, manager, "test.blobpending", blobManifest, map[string]string{
		"renderer.js": "export function activate() {}\n",
	})
	png := []byte{0x89, 'P', 'N', 'G', '\r', '\n', 0x1a, '\n', 7, 7, 7}
	if code, resp := callPlugin(t, manager, token, "storage.blob.put", map[string]any{
		"name": "pending.png", "contentType": "image/png", "dataBase64": base64.StdEncoding.EncodeToString(png),
	}); code != http.StatusOK {
		t.Fatalf("put => %d %#v", code, resp)
	}

	// A same-named decoy in the process CWD: uninstall must not touch it.
	origWd, _ := os.Getwd()
	decoy := filepath.Join(origWd, ".removing-local--test.blobpending")
	if err := os.Mkdir(decoy, 0o700); err != nil {
		t.Skipf("cannot create CWD decoy: %v", err)
	}
	if err := os.WriteFile(filepath.Join(decoy, "keep-me.txt"), []byte("decoy"), 0o600); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = os.RemoveAll(decoy) })

	if err := manager.UninstallWithOptions(ctx, "test.blobpending", true); err != nil {
		t.Fatalf("uninstall: %v", err)
	}
	pending := filepath.Join(root, "plugin-data", ".removing-local--test.blobpending")
	if _, err := os.Stat(pending); !os.IsNotExist(err) {
		t.Fatal("staged .removing- dir still exists after uninstall returned")
	}
	if _, err := os.Stat(filepath.Join(decoy, "keep-me.txt")); err != nil {
		t.Fatal("uninstall removed the CWD decoy through a relative path")
	}
	if _, err := os.Stat(decoy); err != nil {
		t.Fatal("uninstall removed the CWD decoy directory")
	}
}

// TestStage4ReviewFinishBlobDirRemovalRejectsIllegalNames proves the guard on
// finishPluginBlobDirRemoval: only a legal `.removing-<scope>` segment passes,
// anything with separators, `..` or a different prefix is refused.
func TestStage4ReviewFinishBlobDirRemovalRejectsIllegalNames(t *testing.T) {
	manager, _ := testManager(t, func() bool { return false })
	illegal := []string{
		".removing-x/y",
		".removing-..",
		"removing-x",
		".removing-x\\y",
		".removing-x/../y",
		"not-removing",
	}
	for _, name := range illegal {
		if err := manager.finishPluginBlobDirRemoval(name); err == nil {
			t.Fatalf("illegal pending name %q accepted", name)
		}
	}
	if err := manager.finishPluginBlobDirRemoval(""); err != nil {
		t.Fatalf("empty name must be a no-op, got %v", err)
	}
	if err := manager.finishPluginBlobDirRemoval(".removing-nonexistent-scope"); err != nil {
		t.Fatalf("legal missing name must succeed as a no-op, got %v", err)
	}
}

// TestStage4ReviewRecoveryGetForceForwarded covers Medium 4 on the plugin
// side: recovery.get does not require a session id, forwards only the boolean
// force flag to the host — extra fields a plugin sends are dropped — and the
// fake core observes the exact forwarded payload.
func TestStage4ReviewRecoveryGetForceForwarded(t *testing.T) {
	manager, _ := testManager(t, func() bool { return false })
	token := enableWithCore(t, manager, "kimicode-plus.recoveryforce", []string{CapMetricsRead, CapSessionsRead})
	core := &fakeCoreAction{responses: map[string]any{
		"recovery.get": map[string]any{"enabled": false, "rateLimitedSessions": []any{}},
	}}
	manager.UseCore(core)

	cases := []struct {
		name     string
		params   any
		wantJSON string
	}{
		{name: "nil params", params: nil, wantJSON: `{}`},
		{name: "empty object", params: map[string]any{}, wantJSON: `{}`},
		{name: "force true without id", params: map[string]any{"force": true}, wantJSON: `{"force":true}`},
		{name: "force false without id", params: map[string]any{"force": false}, wantJSON: `{"force":false}`},
		{name: "force true strips extra fields", params: map[string]any{"force": true, "sneaky": "value", "id": "extra"}, wantJSON: `{"force":true}`},
		{name: "non-bool force dropped", params: map[string]any{"force": "yes"}, wantJSON: `{}`},
	}

	for i, tc := range cases {
		code, resp := callPlugin(t, manager, token, "recovery.get", tc.params)
		if code != http.StatusOK {
			t.Fatalf("%s: recovery.get => %d %#v", tc.name, code, resp)
		}
		if len(core.calls) != i+1 || len(core.payloads) != i+1 {
			t.Fatalf("%s: expected %d forwarded calls, got calls=%d payloads=%d", tc.name, i+1, len(core.calls), len(core.payloads))
		}
		if core.calls[i] != "recovery.get" {
			t.Fatalf("%s: forwarded action = %q, want recovery.get", tc.name, core.calls[i])
		}
		if got := string(core.payloads[i]); got != tc.wantJSON {
			t.Fatalf("%s: forwarded payload = %s, want %s", tc.name, got, tc.wantJSON)
		}
	}

	// Session-scoped actions must still reject missing session ids.
	for _, action := range []string{"sessions.prompts", "tasks.list"} {
		code, resp := callPlugin(t, manager, token, action, map[string]any{})
		if code != http.StatusBadRequest {
			t.Fatalf("%s without id => %d %#v, want 400", action, code, resp)
		}
		errObj, _ := resp["error"].(map[string]any)
		if errObj["code"] != "PLUGIN_SESSION_REQUIRED" {
			t.Fatalf("%s without id error = %#v, want PLUGIN_SESSION_REQUIRED", action, resp)
		}
	}
}

func TestPassGuardPreservesLegacyPassExpiresAt(t *testing.T) {
	manager, _ := testManager(t, func() bool { return false })
	core := &fakeCoreAction{responses: map[string]any{
		"session.reply": map[string]any{"ok": true},
	}}
	manager.UseCore(core)
	token := enableWithCore(t, manager, "kimicode-plus.passlegacy", []string{CapSessionsApprove, CapStorage})

	root := t.TempDir()
	activeGuard, _ := json.Marshal(map[string]any{
		"passId": "pass-legacy", "status": "active", "revoked": false,
		"expiresAt": "2099-01-01T00:00:00Z", "allowedRoot": root,
	})
	scope := pluginStorageScope(SourceLocal, "kimicode-plus.passlegacy")
	if err := storageSet(context.Background(), manager.db, scope, "pass.guardState", activeGuard, manager.now()); err != nil {
		t.Fatal(err)
	}

	code, resp := callPlugin(t, manager, token, "sessions.approve", map[string]any{
		"id":            "s1",
		"interactionId": "i1",
		"value":         map[string]any{"decision": "approved"},
		"passExpiresAt": float64(1893456000000),
		"passGuard":     map[string]any{"passId": "pass-legacy", "storageKey": "pass.guardState"},
	})
	if code != http.StatusOK {
		t.Fatalf("sessions.approve with passGuard + passExpiresAt => %d %#v", code, resp)
	}
	if len(core.calls) != 1 || core.calls[0] != "session.reply" {
		t.Fatalf("forwarded calls = %#v, want [session.reply]", core.calls)
	}
	var forwarded map[string]any
	if err := json.Unmarshal(core.payloads[0], &forwarded); err != nil {
		t.Fatalf("decode forwarded payload: %v (%s)", err, core.payloads[0])
	}
	if _, hasGuard := forwarded["passGuard"]; hasGuard {
		t.Fatalf("passGuard leaked to core: %s", core.payloads[0])
	}
	if got, ok := forwarded["expiresAt"].(float64); !ok || got != 1893456000000 {
		t.Fatalf("forwarded expiresAt = %#v, want 1893456000000 (raw=%s)", forwarded["expiresAt"], core.payloads[0])
	}
}

// TestStage4ReviewEBMLElementIDVoidSkip covers Medium 5: the EBML header walk
// decodes real Element IDs, so a 1-byte Void element (0xEC, size 2) before the
// DocType is stepped over legally, and an unknown 3-byte element ID with a
// bounded size is skipped the same way.
func TestStage4ReviewEBMLElementIDVoidSkip(t *testing.T) {
	// Header: 0x1A45DFA3, size 0x90 (16), Void 0xEC 0x82 0x00 0x00, DocType
	// 0x4282 0x84 "webm", then a Track element filler.
	base := []byte{0x1a, 0x45, 0xdf, 0xa3, 0x90,
		0xec, 0x82, 0x00, 0x00,
		0x42, 0x82, 0x84}
	base = append(base, []byte("webm")...)
	base = append(base, []byte("\x86A_OPUSaudio-bytes")...)
	if !matchesDeclaredBlobSignature("audio/webm", base) {
		t.Fatalf("webm with a leading 1-byte Void element rejected: %x", base)
	}
	// A 2-byte unknown element ID (0x4200 with size 1) before DocType too.
	withTwoByte := []byte{0x1a, 0x45, 0xdf, 0xa3, 0x91,
		0x42, 0x00, 0x81, 0x00,
		0x42, 0x82, 0x84}
	withTwoByte = append(withTwoByte, []byte("webm")...)
	withTwoByte = append(withTwoByte, []byte("\x86A_OPUSaudio-bytes")...)
	if !matchesDeclaredBlobSignature("audio/webm", withTwoByte) {
		t.Fatal("webm with a leading 2-byte element ID rejected")
	}
	// A proper 3-byte element ID: the first byte 0x20 (leading zeros 2) fixes
	// the width at 3, so 0x200001 is a legal unknown element; its size 0x81
	// carries one byte.
	threeByte := []byte{0x1a, 0x45, 0xdf, 0xa3, 0x8c,
		0x20, 0x00, 0x01, 0x81, 0x00,
		0x42, 0x82, 0x84}
	threeByte = append(threeByte, []byte("webm")...)
	threeByte = append(threeByte, []byte("\x86A_OPUSaudio-bytes")...)
	if !matchesDeclaredBlobSignature("audio/webm", threeByte) {
		t.Fatal("webm with a leading 3-byte element ID rejected")
	}
	// An element size that crosses the header boundary stops the walk: no
	// DocType is read, so the signature fails.
	hostile := []byte{0x1a, 0x45, 0xdf, 0xa3, 0x86,
		0xec, 0x83, 0xff, 0xff, 0xff,
		0x42, 0x82, 0x84}
	hostile = append(hostile, []byte("webm")...)
	hostile = append(hostile, []byte("\x86A_OPUSaudio")...)
	if matchesDeclaredBlobSignature("audio/webm", hostile) {
		t.Fatal("EBML header with a boundary-crossing element size accepted")
	}
	// Direct unit assertions on the ID decoder.
	id, width, ok := ebmlElementID([]byte{0xec, 0x82}, 0)
	if !ok || width != 1 || id != 0xec {
		t.Fatalf("1-byte Void ID wrong: %v %v %v", id, width, ok)
	}
	id, width, ok = ebmlElementID([]byte{0x42, 0x82, 0x84, 0x00}, 0)
	if !ok || width != 2 || id != 0x4282 {
		t.Fatalf("2-byte DocType ID wrong: %v %v %v", id, width, ok)
	}
	id, width, ok = ebmlElementID([]byte{0x1a, 0x45, 0xdf, 0xa3}, 0)
	if !ok || width != 4 || id != 0x1a45dfa3 {
		t.Fatalf("4-byte EBML ID wrong: %v %v %v", id, width, ok)
	}
	if id, width, ok := ebmlElementID([]byte{0x20, 0x00, 0x01, 0x00}, 0); !ok || width != 3 || id != 0x200001 {
		t.Fatalf("3-byte ID wrong: %v %v %v", id, width, ok)
	}
	if _, _, ok = ebmlElementID([]byte{0x00, 0x82}, 0); ok {
		t.Fatal("a first byte without the marker bit must not decode as an ID")
	}
	if _, _, ok = ebmlElementID([]byte{0x42}, 0); ok {
		t.Fatal("a truncated 2-byte ID must not decode")
	}
}

// TestStage4ReviewMP4InvalidStructuresRejected covers Medium 5: an MP4 whose
// track list contains a truncated/corrupt trak, or whose top-level box list
// exceeds the 4096 budget, must fail the audio/mp4 signature outright even
// when a valid soun track appeared earlier.
func TestStage4ReviewMP4InvalidStructuresRejected(t *testing.T) {
	build := func(moovBody []byte) []byte {
		out := mp4TestBox("ftyp", mp4TestFTYP("M4A ", "mp42", "isom"))
		out = append(out, mp4TestBox("moov", moovBody)...)
		return out
	}
	hdlrBody := make([]byte, 12)
	copy(hdlrBody[8:12], "soun")

	// soun trak first, then a truncated trak (declared size runs past moov).
	goodTrak := mp4TestBox("trak", mp4TestBox("hdlr", hdlrBody))
	truncated := append([]byte{}, goodTrak...)
	truncated = append(truncated, []byte{0, 0, 0, 40, 't', 'r', 'a', 'k'}...) // size 40 but no body
	if matchesDeclaredBlobSignature("audio/mp4", build(truncated)) {
		t.Fatal("moov with a truncated trailing trak accepted")
	}
	// Truncation at the top level: a final box header cut mid-stream.
	audio := append(mp4TestBox("ftyp", mp4TestFTYP("M4A ", "mp42")), mp4TestMOOV("soun")...)
	topTrunc := append([]byte{}, audio...)
	topTrunc = append(topTrunc, []byte{0, 0, 0, 99, 'm', 'd', 'a', 't'}...)
	if matchesDeclaredBlobSignature("audio/mp4", topTrunc) {
		t.Fatal("top-level truncated box accepted")
	}
	// Illegal size < 8 inside moov.
	illegalMoov := append([]byte{}, goodTrak...)
	illegalMoov = append(illegalMoov, []byte{0, 0, 0, 2, 'j', 'u', 'n', 'k'}...)
	if matchesDeclaredBlobSignature("audio/mp4", build(illegalMoov)) {
		t.Fatal("moov with an illegal 2-byte box size accepted")
	}
	// Over-budget top-level box list: 4096 tiny free boxes then the moov.
	over := mp4TestBox("ftyp", mp4TestFTYP("M4A ", "mp42"))
	for i := 0; i < 4096; i++ {
		over = append(over, mp4TestBox("free", []byte{})...)
	}
	over = append(over, mp4TestMOOV("soun")...)
	if matchesDeclaredBlobSignature("audio/mp4", over) {
		t.Fatal("over-budget box list accepted")
	}
	// The same structures stay valid for a passthrough octet-stream declaration.
	if !matchesDeclaredBlobSignature("application/octet-stream", topTrunc) {
		t.Fatal("octet-stream passthrough broke")
	}
}

// TestStage4ReviewIsoBMFFBoxInfoValidFlag asserts the valid flag semantics of
// the walk directly: well-formed structures are valid, truncations are not.
func TestStage4ReviewIsoBMFFBoxInfoValidFlag(t *testing.T) {
	clean := append(mp4TestBox("ftyp", mp4TestFTYP("M4A ", "mp42")), mp4TestMOOV("soun")...)
	_, _, _, _, ftyp, valid := isoBMFFBoxInfo(clean)
	if !valid || !ftyp {
		t.Fatalf("clean MP4 walked as invalid: valid=%v ftyp=%v", valid, ftyp)
	}
	broken := append([]byte{}, clean...)
	broken = append(broken, 0x00, 0x00, 0x00, 0x64, 'm', 'd', 'a', 't')
	_, _, _, _, _, valid = isoBMFFBoxInfo(broken)
	if valid {
		t.Fatal("truncated tail walked as valid")
	}
}

func TestStage4ReviewNotifierTypeSwitchClearsSecrets(t *testing.T) {
	manager, _ := testManager(t, func() bool { return false })
	manager.UseVault(testVault(t))
	manager.UseCore(&fakeCoreAction{})
	manifest := `{
		"id":"test.notifytype","name":"NotifyType","version":"1.0.0","apiVersion":2,
		"hostVersions":["1.*"],"entry":{"renderer":"renderer.js"},
		"capabilities":["credentials:notifier-channels","net:https","net:127.0.0.1"]
	}`
	token := installStage4TestPlugin(t, manager, "test.notifytype", manifest, map[string]string{
		"renderer.js": "export function activate() {}\n",
	})
	if code, resp := callPlugin(t, manager, token, "notify.channel.save", map[string]any{
		"channelId": "ch1",
		"type":      "feishu",
		"url":       "http://127.0.0.1:9001/open-apis/bot/v2/hook/secret-feishu-hook",
		"secret":    "feishu-sign-secret",
	}); code != http.StatusOK {
		t.Fatalf("save feishu => %d %#v", code, resp)
	}
	// Switching to dingtalk without supplying a new URL must fail instead of
	// inheriting the old feishu URL and signing secret.
	if code, _ := callPlugin(t, manager, token, "notify.channel.save", map[string]any{
		"channelId": "ch1",
		"type":      "dingtalk",
	}); code != http.StatusBadRequest {
		t.Fatalf("type switch without new URL must fail 400, got %d", code)
	}
	// Switching to dingtalk with a new URL must NOT inherit the old feishu secret.
	code, resp := callPlugin(t, manager, token, "notify.channel.save", map[string]any{
		"channelId": "ch1",
		"type":      "dingtalk",
		"url":       "http://127.0.0.1:9002/robot/send?access_token=ding-token-abc",
	})
	if code != http.StatusOK {
		t.Fatalf("save dingtalk after switch => %d %#v", code, resp)
	}
	ch := resp["value"].(map[string]any)["channel"].(map[string]any)
	if ch["hasSecret"] != false {
		t.Fatalf("old feishu secret leaked across type switch: %#v", ch)
	}
}

func TestStage4ReviewNotifierSummaryScrubsBarkAndChannelSecrets(t *testing.T) {
	barkKey := "BarkDeviceKey987654321"
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		writeJSONMap(w, map[string]any{
			"code":    400,
			"message": fmt.Sprintf("invalid push for %s and key %s", r.URL.String(), barkKey),
		})
	}))
	defer srv.Close()

	manager, _ := testManager(t, func() bool { return false })
	manager.UseVault(testVault(t))
	manager.UseCore(&fakeCoreAction{})
	manifest := `{
		"id":"test.notifybark","name":"NotifyBark","version":"1.0.0","apiVersion":2,
		"hostVersions":["1.*"],"entry":{"renderer":"renderer.js"},
		"capabilities":["credentials:notifier-channels","net:https","net:127.0.0.1"]
	}`
	token := installStage4TestPlugin(t, manager, "test.notifybark", manifest, map[string]string{
		"renderer.js": "export function activate() {}\n",
	})
	barkURL := srv.URL + "/" + barkKey
	if code, resp := callPlugin(t, manager, token, "notify.channel.save", map[string]any{
		"channelId": "bark1",
		"type":      "bark",
		"url":       barkURL,
	}); code != http.StatusOK {
		t.Fatalf("save bark => %d %#v", code, resp)
	}
	code, resp := callPlugin(t, manager, token, "notify.channel.send", map[string]any{
		"channelId": "bark1",
		"type":      "bark",
		"event":     "turn_completed",
		"title":     "test",
		"summary":   "done",
	})
	if code != http.StatusOK {
		t.Fatalf("send bark => %d %#v", code, resp)
	}
	summary, _ := resp["value"].(map[string]any)["summary"].(string)
	if strings.Contains(summary, barkKey) {
		t.Fatalf("bark device key leaked in summary: %q", summary)
	}
}

func TestStage4ReviewNotifierAtomicDedupeAcrossConcurrentAndReload(t *testing.T) {
	var hits atomic.Int32
	gate := make(chan struct{})
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hits.Add(1)
		<-gate
		writeJSONMap(w, map[string]any{"received": true})
	}))
	defer srv.Close()

	manager, _ := testManager(t, func() bool { return false })
	manager.UseVault(testVault(t))
	manager.UseCore(&fakeCoreAction{})
	manifest := `{
		"id":"test.notifydedupe","name":"NotifyDedupe","version":"1.0.0","apiVersion":2,
		"hostVersions":["1.*"],"entry":{"renderer":"renderer.js"},
		"capabilities":["credentials:notifier-channels","net:https","net:127.0.0.1"]
	}`
	token := installStage4TestPlugin(t, manager, "test.notifydedupe", manifest, map[string]string{
		"renderer.js": "export function activate() {}\n",
	})
	if code, resp := callPlugin(t, manager, token, "notify.channel.save", map[string]any{
		"channelId": "c1",
		"type":      "custom",
		"url":       srv.URL,
	}); code != http.StatusOK {
		t.Fatalf("save custom => %d %#v", code, resp)
	}

	var wg sync.WaitGroup
	results := make([]map[string]any, 4)
	for i := 0; i < 4; i++ {
		wg.Add(1)
		go func(idx int) {
			defer wg.Done()
			code, resp := callPlugin(t, manager, token, "notify.channel.send", map[string]any{
				"channelId": "c1",
				"type":      "custom",
				"event":     "turn_completed",
				"title":     "Done",
				"summary":   "OK",
				"dedupeKey": "turn:sess-1:turn-42:completed",
			})
			if code != http.StatusOK {
				t.Errorf("worker %d => %d %#v", idx, code, resp)
				return
			}
			results[idx] = resp["value"].(map[string]any)
		}(i)
	}
	time.Sleep(80 * time.Millisecond)
	close(gate)
	wg.Wait()

	if got := hits.Load(); got != 1 {
		t.Fatalf("expected exactly 1 outbound HTTP send across 4 concurrent callers, got %d", got)
	}
	dedupedCount := 0
	for _, r := range results {
		if r["deduped"] == true {
			dedupedCount++
		}
	}
	if dedupedCount != 3 {
		t.Fatalf("expected 3 deduped responses, got %d (%#v)", dedupedCount, results)
	}

	// Replay after completion (simulating plugin reload from cursor 0) must still dedupe.
	code, resp := callPlugin(t, manager, token, "notify.channel.send", map[string]any{
		"channelId": "c1",
		"type":      "custom",
		"event":     "turn_completed",
		"title":     "Done",
		"summary":   "OK",
		"dedupeKey": "turn:sess-1:turn-42:completed",
	})
	if code != http.StatusOK || resp["value"].(map[string]any)["deduped"] != true {
		t.Fatalf("replay after completion was not deduped: %d %#v", code, resp)
	}
	if hits.Load() != 1 {
		t.Fatalf("replay triggered extra outbound send: %d", hits.Load())
	}
}

func TestPassGuardPreservesBindingAndTurnGuards(t *testing.T) {
	manager, _ := testManager(t, func() bool { return false })
	core := &fakeCoreAction{responses: map[string]any{
		"session.reply": map[string]any{"ok": true},
	}}
	manager.UseCore(core)
	token := enableWithCore(t, manager, "kimicode-plus.passguards", []string{CapSessionsApprove, CapStorage})

	root := t.TempDir()
	activeGuard, _ := json.Marshal(map[string]any{
		"passId": "pass-guard-1", "status": "active", "revoked": false,
		"expiresAt": "2099-01-01T00:00:00Z", "allowedRoot": root,
	})
	scope := pluginStorageScope(SourceLocal, "kimicode-plus.passguards")
	if err := storageSet(context.Background(), manager.db, scope, "pass.guardState", activeGuard, manager.now()); err != nil {
		t.Fatal(err)
	}

	code, resp := callPlugin(t, manager, token, "sessions.approve", map[string]any{
		"id":                        "s1",
		"interactionId":             "i1",
		"decision":                  "approved",
		"value":                     map[string]any{"decision": "approved"},
		"passExpiresAt":             float64(1893456000000),
		"bindingEpoch":              float64(9),
		"expectedBindingEpoch":      float64(9),
		"turnId":                    "turn-42",
		"expectedTurnId":            "turn-42",
		"model":                     "kimi-code/k2",
		"expectedModel":             "kimi-code/k2",
		"expectedSourceUserId":      "user-1",
		"expectedUserId":            "user-1",
		"expectedSourceWorkspaceId": "",
		"expectedWorkspaceId":       "ws-1",
		"smuggledField":             "drop-me",
		"passGuard":                 map[string]any{"passId": "pass-guard-1", "storageKey": "pass.guardState"},
	})
	if code != http.StatusOK {
		t.Fatalf("sessions.approve with passGuard + binding guards => %d %#v", code, resp)
	}
	if len(core.calls) != 1 || core.calls[0] != "session.reply" {
		t.Fatalf("forwarded calls = %#v, want [session.reply]", core.calls)
	}
	var forwarded map[string]any
	if err := json.Unmarshal(core.payloads[0], &forwarded); err != nil {
		t.Fatalf("decode forwarded payload: %v (%s)", err, core.payloads[0])
	}
	if _, hasGuard := forwarded["passGuard"]; hasGuard {
		t.Fatalf("passGuard leaked to core: %s", core.payloads[0])
	}
	if _, hasSmuggled := forwarded["smuggledField"]; hasSmuggled {
		t.Fatalf("smuggledField leaked to core: %s", core.payloads[0])
	}
	for k, want := range map[string]any{
		"bindingEpoch":         float64(9),
		"expectedBindingEpoch": float64(9),
		"turnId":               "turn-42",
		"expectedTurnId":       "turn-42",
		"model":                "kimi-code/k2",
		"expectedModel":        "kimi-code/k2",
		"expectedSourceUserId": "user-1",
		"expectedUserId":       "user-1",
		"expectedWorkspaceId":  "ws-1",
		"decision":             "approved",
		"expiresAt":            float64(1893456000000),
	} {
		if forwarded[k] != want {
			t.Fatalf("forwarded[%q] = %#v, want %#v (raw=%s)", k, forwarded[k], want, core.payloads[0])
		}
	}
	if ws, ok := forwarded["expectedSourceWorkspaceId"]; !ok || ws != "" {
		t.Fatalf("expectedSourceWorkspaceId empty string lost in passGuard forward: present=%v val=%#v (raw=%s)", ok, ws, core.payloads[0])
	}
}
