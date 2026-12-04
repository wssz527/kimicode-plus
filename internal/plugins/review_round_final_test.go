package plugins

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"
)

// TestSanitizeMCPServersItemsAliasProjected proves the `items` alias cannot
// bypass the whitelist: whatever list key the KAP answer uses, both `servers`
// and `items` resolve to the same projected copy and unknown fields are gone.
func TestSanitizeMCPServersItemsAliasProjected(t *testing.T) {
	payload := map[string]any{
		"items": []any{
			map[string]any{
				"name":   "alpha",
				"status": "ok",
				"env":    map[string]any{"API_KEY": "opaque_secret_value"},
				"secret": "opaque_secret_value",
			},
		},
	}
	cleaned := sanitizeMCPServersPayload(payload)
	out, ok := cleaned.(map[string]any)
	if !ok {
		t.Fatalf("unexpected sanitized type %T", cleaned)
	}
	servers, ok := out["servers"].([]any)
	if !ok || len(servers) != 1 {
		t.Fatalf("servers missing: %#v", out)
	}
	items, ok := out["items"].([]any)
	if !ok || len(items) != 1 {
		t.Fatalf("items missing: %#v", out)
	}
	first, _ := servers[0].(map[string]any)
	if _, leaked := first["secret"]; leaked {
		t.Fatalf("unknown key survived on servers: %#v", first)
	}
	env, _ := first["env"].(map[string]any)
	if env["API_KEY"] != mcpRedactedPlaceholder {
		t.Fatalf("env value not masked: %#v", env)
	}
	encoded := mustJSONText(out)
	if strings.Contains(encoded, "opaque_secret_value") {
		t.Fatalf("credential leaked through the items alias: %s", encoded)
	}
	// `servers` only (the historical shape) keeps working.
	onlyServers := sanitizeMCPServersPayload(map[string]any{
		"servers": []any{map[string]any{"name": "beta", "token": "tok"}},
	})
	if _, ok := onlyServers.(map[string]any)["servers"]; !ok {
		t.Fatalf("servers-only shape broken: %#v", onlyServers)
	}
}

// TestSanitizeMCPTestFixedDiagnostics proves mcp.test never forwards upstream
// free text: message/error become the fixed safe line keyed on ok/status/code.
func TestSanitizeMCPTestFixedDiagnostics(t *testing.T) {
	okAnswer := sanitizeMCPTestWhitelisted(map[string]any{
		"ok": true, "message": "connected token=secret_value", "error": "ignored_secret",
	})
	text := mustJSONText(okAnswer)
	if strings.Contains(text, "secret_value") || strings.Contains(text, "ignored_secret") {
		t.Fatalf("upstream text leaked: %s", text)
	}
	if !strings.Contains(text, "MCP 服务连接正常") {
		t.Fatalf("ok diagnostic missing: %s", text)
	}

	timeout := sanitizeMCPTestWhitelisted(map[string]any{
		"ok": false, "statusCode": float64(http.StatusRequestTimeout), "message": "upstream secret here",
	})
	if !strings.Contains(mustJSONText(timeout), "MCP 服务探测超时") {
		t.Fatalf("timeout diagnostic missing: %s", mustJSONText(timeout))
	}

	coded := sanitizeMCPTestWhitelisted(map[string]any{
		"ok": false, "errorCode": float64(19021), "message": "leak attempt",
	})
	text = mustJSONText(coded)
	if !strings.Contains(text, "MCP 服务探测失败（错误码 19021）") {
		t.Fatalf("coded diagnostic missing: %s", text)
	}
	if strings.Contains(text, "leak attempt") {
		t.Fatalf("free text survived: %s", text)
	}

	failed := sanitizeMCPTestWhitelisted(map[string]any{
		"ok": false, "status": "unreachable", "message": "host 1.2.3.4 token=abc",
	})
	text = mustJSONText(failed)
	if !strings.Contains(text, "MCP 服务探测失败") || strings.Contains(text, "token=abc") {
		t.Fatalf("failure diagnostic wrong: %s", text)
	}
}

// TestIsoBMFFStandardAACLayoutAccepted is the FFmpeg AAC regression: mdia with
// mdhd + hdlr(soun) + minf must validate instead of being refused because hdlr
// is not the last child.
// mp4TestBoxes concatenates boxes into a fresh buffer: reusing append over a
// slice another mp4TestBox returned would overwrite its tail in place and
// corrupt the box types.
func mp4TestBoxes(parts ...[]byte) []byte {
	var out []byte
	for _, part := range parts {
		out = append(out, part...)
	}
	return out
}

func TestIsoBMFFStandardAACLayoutAccepted(t *testing.T) {
	hdlr := make([]byte, 12)
	copy(hdlr[8:12], "soun")
	mdhd := mp4TestBox("mdhd", make([]byte, 28))
	minf := mp4TestBox("minf", mp4TestBox("smhd", make([]byte, 4)))
	mdia := mp4TestBox("mdia", mp4TestBoxes(mdhd, mp4TestBox("hdlr", hdlr), minf))
	trakBody := mp4TestBoxes(mp4TestBox("tkhd", make([]byte, 84)), mdia)
	moov := mp4TestBox("moov", mp4TestBoxes(mp4TestBox("mvhd", make([]byte, 96)), mp4TestBox("trak", trakBody)))
	file := mp4TestBoxes(mp4TestBox("ftyp", mp4TestFTYP("M4A ", "mp42")), moov)
	if !matchesDeclaredBlobSignature("audio/mp4", file) {
		t.Fatal("standard FFmpeg AAC layout rejected")
	}

	// The video handler must still reject the file wherever it sits.
	hdlrVide := make([]byte, 12)
	copy(hdlrVide[8:12], "vide")
	mdiaVide := mp4TestBox("mdia", mp4TestBoxes(mdhd, mp4TestBox("hdlr", hdlrVide), minf))
	trakVideBody := mp4TestBoxes(mp4TestBox("tkhd", make([]byte, 84)), mdiaVide)
	moovVide := mp4TestBox("moov", mp4TestBoxes(mp4TestBox("mvhd", make([]byte, 96)), mp4TestBox("trak", trakVideBody)))
	fileVide := mp4TestBoxes(mp4TestBox("ftyp", mp4TestFTYP("M4A ", "mp42")), moovVide)
	if matchesDeclaredBlobSignature("audio/mp4", fileVide) {
		t.Fatal("video track in mdia accepted")
	}

	// A file cut mid-box (the real truncation shape) is still invalid structure.
	truncated := append([]byte{}, file[:len(file)-5]...)
	if matchesDeclaredBlobSignature("audio/mp4", truncated) {
		t.Fatal("truncated tail accepted")
	}
}

// TestNotifierConcurrentDedupeNoFalseSuccess is the High finding regression:
// when the first send fails upstream, a concurrent caller waiting on the same
// dedupe key must never receive ok=true, and a later retry can succeed.
func TestNotifierConcurrentDedupeNoFalseSuccess(t *testing.T) {
	useShortNotifierBackoffs(t)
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

	var mu sync.Mutex
	attempts := 0
	var srv *httptest.Server
	srv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		attempts++
		n := attempts
		mu.Unlock()
		_ = r
		if n <= 1+len(notifierRetryBackoffs) {
			w.WriteHeader(http.StatusInternalServerError)
			_, _ = w.Write([]byte(`{"error":"boom secret_value"}`))
			return
		}
		writeJSONMap(w, map[string]any{"received": true})
	}))
	t.Cleanup(srv.Close)

	if code, resp := callPlugin(t, manager, token, "notify.channel.save", map[string]any{
		"channelId": "c1", "type": "custom", "url": srv.URL,
	}); code != http.StatusOK {
		t.Fatalf("save => %d %#v", code, resp)
	}

	send := func() (int, map[string]any) {
		code, resp := callPlugin(t, manager, token, "notify.channel.send", map[string]any{
			"channelId": "c1", "type": "custom", "event": "test", "dedupeKey": "evt-1",
		})
		value, _ := resp["value"].(map[string]any)
		return code, value
	}

	firstCode, firstBody := send()
	if firstCode != http.StatusOK || firstBody["ok"] == true {
		t.Fatalf("first send should fail with ok=false, got %d %#v", firstCode, firstBody)
	}
	// The failed send released the claim; a retry reaches the server again.
	secondCode, secondBody := send()
	if secondCode != http.StatusOK {
		t.Fatalf("retry send should succeed, got %d %#v", secondCode, secondBody)
	}
	if ok, _ := secondBody["ok"].(bool); !ok {
		t.Fatalf("retry send not ok: %#v", secondBody)
	}
	// A third call is deduped against the confirmed delivery.
	thirdCode, thirdBody := send()
	if thirdCode != http.StatusOK {
		t.Fatalf("deduped send wrong code %d", thirdCode)
	}
	if deduped, _ := thirdBody["deduped"].(bool); !deduped {
		t.Fatalf("third send not deduped: %#v", thirdBody)
	}
	// The 500 body text never reaches the plugin.
	if strings.Contains(mustJSONText(firstBody), "secret_value") {
		t.Fatalf("upstream error text leaked: %#v", firstBody)
	}
}

// TestNotifierValidateResponseFixedText proves provider answers never ride
// back to the plugin: only fixed categories and numeric codes.
func TestNotifierValidateResponseFixedText(t *testing.T) {
	cases := []struct {
		channel string
		status  int
		body    string
		want    string
		notWant string
	}{
		{"feishu", 200, `{"code":19021,"msg":"secret token=abc"}`, "飞书返回错误码 19021", "token=abc"},
		{"dingtalk", 200, `{"errcode":310000,"errmsg":"sign leak"}`, "钉钉返回错误码 310000", "sign leak"},
		{"telegram", 200, `{"ok":false,"error_code":400,"description":"chat not found token=xyz"}`, "Telegram 返回错误 400", "token=xyz"},
		{"bark", 200, `{"code":500,"message":"server error secret"}`, "Bark 返回错误", "secret"},
		{"custom", 502, `anything`, "HTTP 502", "anything"},
	}
	for _, tc := range cases {
		ok, summary := notifierValidateResponse(tc.channel, tc.status, []byte(tc.body))
		if ok {
			t.Fatalf("%s should fail: %s", tc.channel, summary)
		}
		if !strings.Contains(summary, tc.want) {
			t.Fatalf("%s summary %q missing %q", tc.channel, summary, tc.want)
		}
		if strings.Contains(summary, tc.notWant) {
			t.Fatalf("%s summary leaked upstream text %q", tc.channel, summary)
		}
	}
	if ok, summary := notifierValidateResponse("custom", 200, nil); !ok || summary != "已送达" {
		t.Fatalf("custom ok path wrong: %v %q", ok, summary)
	}
}

// TestScrubChannelSecretLiteralsShortSecret proves the 4-byte floor is gone:
// even a 2-byte signing secret is scrubbed wherever it appears.
func TestScrubChannelSecretLiteralsShortSecret(t *testing.T) {
	stored := storedChannelSecret{Type: "feishu", Secret: "ab"}
	scrubbed := scrubChannelSecretLiterals("echo ab echo", stored, "")
	if strings.Contains(scrubbed, "ab") {
		t.Fatalf("short secret survived: %q", scrubbed)
	}
}

// TestSessionsApprovePassGuard proves the host-level pass guard: valid pass
// passes and is stripped, a revoked pass is 409, and a symlink escape is 403.
func TestSessionsApprovePassGuard(t *testing.T) {
	manager, _ := testManager(t, func() bool { return false })
	token := enableWithCore(t, manager, "kimicode-plus.relay", []string{CapSessionsApprove})
	core := &fakeCoreAction{responses: map[string]any{"session.reply": map[string]any{"ok": true}}}
	manager.UseCore(core)
	ctx := context.Background()

	root := t.TempDir()
	outside := t.TempDir()
	activeGuard, _ := json.Marshal(map[string]any{
		"passId": "pass-1", "status": "active", "revoked": false, "expiresAt": "2099-01-01T00:00:00Z", "allowedRoot": root,
	})
	activeGuardNoRoot, _ := json.Marshal(map[string]any{
		"passId": "pass-noroot", "status": "active", "revoked": false, "expiresAt": "2099-01-01T00:00:00Z",
	})
	revokedGuard, _ := json.Marshal(map[string]any{
		"passId": "pass-2", "status": "revoked", "revoked": true, "allowedRoot": root,
	})
	// The test plugin installs as LOCAL, so its storage scope is local/<id>;
	// seed the rows the way the plugin's own storage.set would.
	scope := pluginStorageScope(SourceLocal, "kimicode-plus.relay")
	for key, value := range map[string][]byte{
		"pass.guardState":   activeGuard,
		"pass.noRootState":  activeGuardNoRoot,
		"pass.revokedState": revokedGuard,
	} {
		if err := storageSet(ctx, manager.db, scope, key, value, manager.now()); err != nil {
			t.Fatal(err)
		}
	}

	// 1. A valid pass: the call reaches the core and passGuard is stripped.
	core.calls = nil
	code, _ := callPlugin(t, manager, token, "sessions.approve", map[string]any{
		"id": "s1", "interactionId": "i1", "value": map[string]any{"decision": "approved"},
		"passGuard": map[string]any{"passId": "pass-1", "storageKey": "pass.guardState"},
	})
	if code != http.StatusOK {
		t.Fatalf("valid pass rejected: %d", code)
	}
	found := false
	for _, call := range core.calls {
		if call == "session.reply" {
			found = true
		}
	}
	if !found {
		t.Fatal("approval never reached the core")
	}

	// 1b. Host-bound allowedRoot cannot be bypassed by missing stored root, empty
	//     request root, or mismatched request root.
	code, body := callPlugin(t, manager, token, "sessions.approve", map[string]any{
		"id": "s1", "interactionId": "i1", "value": map[string]any{"decision": "approved"},
		"passGuard": map[string]any{"passId": "pass-noroot", "storageKey": "pass.noRootState"},
	})
	if code != http.StatusForbidden {
		t.Fatalf("missing host-bound allowedRoot not refused: %d %#v", code, body)
	}
	code, body = callPlugin(t, manager, token, "sessions.approve", map[string]any{
		"id": "s1", "interactionId": "i1", "value": map[string]any{"decision": "approved"},
		"passGuard": map[string]any{
			"passId": "pass-1", "storageKey": "pass.guardState",
			"allowedRoot": outside,
			"paths":       []string{filepath.Join(outside, "x.txt")},
		},
	})
	if code != http.StatusForbidden {
		t.Fatalf("mismatched request allowedRoot not refused: %d %#v", code, body)
	}
	code, body = callPlugin(t, manager, token, "sessions.approve", map[string]any{
		"id": "s1", "interactionId": "i1", "value": map[string]any{"decision": "approved"},
		"passGuard": map[string]any{
			"passId": "pass-1", "storageKey": "pass.guardState",
			"paths": []string{filepath.Join(outside, "escaped.txt")},
		},
	})
	if code != http.StatusForbidden {
		t.Fatalf("escape with empty request allowedRoot not refused by host-bound root: %d %#v", code, body)
	}

	// 2. A pass revoked in another window: 409 before any core call.
	core.calls = nil
	code, body = callPlugin(t, manager, token, "sessions.approve", map[string]any{
		"id": "s1", "interactionId": "i1", "value": map[string]any{"decision": "approved"},
		"passGuard": map[string]any{"passId": "pass-2", "storageKey": "pass.revokedState"},
	})
	if code != http.StatusConflict {
		t.Fatalf("revoked pass not refused: %d %#v", code, body)
	}
	if len(core.calls) != 0 {
		t.Fatalf("revoked pass reached the core: %v", core.calls)
	}

	// 3. Symlink escape: allowedRoot is a real dir, `paths` points outside it
	//    through a symlinked child, including targets with leading/trailing spaces.
	link := filepath.Join(root, "link")
	if err := os.Symlink(outside, link); err != nil {
		t.Skip("symlinks unavailable")
	}
	spacedOutside := filepath.Join(outside, " spaced-dir ")
	if err := os.MkdirAll(spacedOutside, 0o700); err == nil {
		spacedLink := filepath.Join(root, "spaced-link")
		if err := os.Symlink(spacedOutside, spacedLink); err == nil {
			code, body = callPlugin(t, manager, token, "sessions.approve", map[string]any{
				"id": "s1", "interactionId": "i1", "value": map[string]any{"decision": "approved"},
				"passGuard": map[string]any{
					"passId": "pass-1", "storageKey": "pass.guardState",
					"paths": []string{"spaced-link/secret.txt"},
				},
			})
			if code != http.StatusForbidden {
				t.Fatalf("spaced symlink target escape not refused: %d %#v", code, body)
			}
		}
	}
	code, body = callPlugin(t, manager, token, "sessions.approve", map[string]any{
		"id": "s1", "interactionId": "i1", "value": map[string]any{"decision": "approved"},
		"passGuard": map[string]any{
			"passId": "pass-1", "storageKey": "pass.guardState",
			"allowedRoot": root,
			"paths":       []string{"link/escaped.txt"},
		},
	})
	if code != http.StatusForbidden {
		t.Fatalf("symlink escape not refused: %d %#v", code, body)
	}
	if len(core.calls) != 0 {
		t.Fatalf("escaped pass reached the core: %v", core.calls)
	}

	// 4. Dangling symlink escape and home-prefix (~) paths are also refused.
	dangling := filepath.Join(root, "dangling")
	if err := os.Symlink(filepath.Join(outside, "does-not-exist", "target.txt"), dangling); err == nil {
		code, body = callPlugin(t, manager, token, "sessions.approve", map[string]any{
			"id": "s1", "interactionId": "i1", "value": map[string]any{"decision": "approved"},
			"passGuard": map[string]any{
				"passId": "pass-1", "storageKey": "pass.guardState",
				"allowedRoot": root,
				"paths":       []string{"dangling"},
			},
		})
		if code != http.StatusForbidden {
			t.Fatalf("dangling symlink escape not refused: %d %#v", code, body)
		}
	}
	code, body = callPlugin(t, manager, token, "sessions.approve", map[string]any{
		"id": "s1", "interactionId": "i1", "value": map[string]any{"decision": "approved"},
		"passGuard": map[string]any{
			"passId": "pass-1", "storageKey": "pass.guardState",
			"allowedRoot": root,
			"paths":       []string{"~/.ssh/id_rsa"},
		},
	})
	if code != http.StatusForbidden {
		t.Fatalf("tilde path escape not refused: %d %#v", code, body)
	}

	// 5. Subdirectory workingDir symlink escape, lexical ".." after symlink, and
	//    truncated candidate list are all refused.
	sub := filepath.Join(root, "sub")
	if err := os.MkdirAll(sub, 0o755); err != nil {
		t.Fatal(err)
	}
	subLink := filepath.Join(sub, "escape")
	if err := os.Symlink(outside, subLink); err == nil {
		// Relative path inside workingDir (`sub`) traverses `sub/escape/secret.txt`.
		code, body = callPlugin(t, manager, token, "sessions.approve", map[string]any{
			"id": "s1", "interactionId": "i1", "value": map[string]any{"decision": "approved"},
			"passGuard": map[string]any{
				"passId": "pass-1", "storageKey": "pass.guardState",
				"allowedRoot": root,
				"workingDir":  sub,
				"paths":       []string{"escape/secret.txt"},
			},
		})
		if code != http.StatusForbidden {
			t.Fatalf("workingDir symlink escape not refused: %d %#v", code, body)
		}
		// Lexical Clean would collapse `sub/escape/..` to `sub` and miss the symlink!
		code, body = callPlugin(t, manager, token, "sessions.approve", map[string]any{
			"id": "s1", "interactionId": "i1", "value": map[string]any{"decision": "approved"},
			"passGuard": map[string]any{
				"passId": "pass-1", "storageKey": "pass.guardState",
				"allowedRoot": root,
				"paths":       []string{"sub/escape/../outside.txt"},
			},
		})
		if code != http.StatusForbidden {
			t.Fatalf("symlink-then-dotdot escape not refused: %d %#v", code, body)
		}
	}
	code, body = callPlugin(t, manager, token, "sessions.approve", map[string]any{
		"id": "s1", "interactionId": "i1", "value": map[string]any{"decision": "approved"},
		"passGuard": map[string]any{
			"passId": "pass-1", "storageKey": "pass.guardState",
			"allowedRoot": root,
			"paths":       []string{"planned-output.txt"},
			"truncated":   true,
		},
	})
	if code != http.StatusForbidden {
		t.Fatalf("truncated passGuard path list not refused: %d %#v", code, body)
	}

	// 6. A path inside the root passes the boundary check.
	code, _ = callPlugin(t, manager, token, "sessions.approve", map[string]any{
		"id": "s1", "interactionId": "i1", "value": map[string]any{"decision": "approved"},
		"passGuard": map[string]any{
			"passId": "pass-1", "storageKey": "pass.guardState",
			"allowedRoot": root,
			"workingDir":  sub,
			"paths":       []string{"planned-output.txt"},
		},
	})
	if code != http.StatusOK {
		t.Fatalf("in-root path refused: %d", code)
	}
}

func TestSanitizeMCPTestMixedCaseAndObjectBypass(t *testing.T) {
	raw := map[string]any{
		"OK":         false,
		"Status":     map[string]any{"secret": "leaked-object-secret"},
		"Message":    "upstream secret=top-secret-msg",
		"ERROR":      "upstream secret=top-secret-err",
		"ErrorCode":  "free text with secret=nope",
		"StatusCode": float64(503),
	}
	cleaned, ok := sanitizeMCPTestWhitelisted(raw).(map[string]any)
	if !ok {
		t.Fatalf("unexpected cleaned type")
	}
	encoded := mustJSONText(cleaned)
	for _, secret := range []string{"leaked-object-secret", "top-secret-msg", "top-secret-err", "secret=nope"} {
		if strings.Contains(encoded, secret) {
			t.Fatalf("mcp.test leaked %q in %s", secret, encoded)
		}
	}
	if _, exists := cleaned["Message"]; exists {
		t.Fatalf("mixed-case Message survived: %#v", cleaned)
	}
	if _, exists := cleaned["ERROR"]; exists {
		t.Fatalf("mixed-case ERROR survived: %#v", cleaned)
	}
	if cleaned["message"] != "MCP 服务探测超时" || cleaned["error"] != "MCP 服务探测超时" {
		t.Fatalf("unexpected fixed diagnostic: %#v", cleaned)
	}
}

func TestNotifierConcurrentInterleavedWaitAndRetry(t *testing.T) {
	useShortNotifierBackoffs(t)
	manager, _ := testManager(t, func() bool { return false })
	manager.UseVault(testVault(t))
	manager.UseCore(&fakeCoreAction{})
	manifest := `{
		"id":"test.notifyrace","name":"NotifyRace","version":"1.0.0","apiVersion":2,
		"hostVersions":["1.*"],"entry":{"renderer":"renderer.js"},
		"capabilities":["credentials:notifier-channels","net:https","net:127.0.0.1"]
	}`
	token := installStage4TestPlugin(t, manager, "test.notifyrace", manifest, map[string]string{
		"renderer.js": "export function activate() {}\n",
	})

	firstEntered := make(chan struct{})
	releaseFirst := make(chan struct{})
	var mu sync.Mutex
	attempts := 0
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		attempts++
		n := attempts
		mu.Unlock()
		if n == 1 {
			close(firstEntered)
			<-releaseFirst
		}
		if n <= 1+len(notifierRetryBackoffs) {
			w.WriteHeader(http.StatusInternalServerError)
			_, _ = w.Write([]byte(`{"error":"transient"}`))
			return
		}
		writeJSONMap(w, map[string]any{"received": true})
	}))
	t.Cleanup(srv.Close)

	if code, resp := callPlugin(t, manager, token, "notify.channel.save", map[string]any{
		"channelId": "c1", "type": "custom", "url": srv.URL,
	}); code != http.StatusOK {
		t.Fatalf("save => %d %#v", code, resp)
	}

	send := func() (int, map[string]any) {
		code, resp := callPlugin(t, manager, token, "notify.channel.send", map[string]any{
			"channelId": "c1", "type": "custom", "event": "test", "dedupeKey": "evt-race",
		})
		value, _ := resp["value"].(map[string]any)
		return code, value
	}

	type res struct {
		code int
		body map[string]any
	}
	ch1 := make(chan res, 1)
	ch2 := make(chan res, 1)
	go func() {
		c, b := send()
		ch1 <- res{c, b}
	}()
	<-firstEntered
	go func() {
		c, b := send()
		ch2 <- res{c, b}
	}()
	// Wait briefly so the second caller joins the active in-flight waiter
	// before the first send fails.
	time.Sleep(40 * time.Millisecond)
	close(releaseFirst)
	r1 := <-ch1
	r2 := <-ch2
	if r1.code != http.StatusOK || r1.body["ok"] == true {
		t.Fatalf("first send should fail: %d %#v", r1.code, r1.body)
	}
	if r2.code != http.StatusOK || r2.body["ok"] == true || r2.body["inFlight"] != true || r2.body["retryable"] != true {
		t.Fatalf("concurrent waiter must report ok=false, inFlight=true, retryable=true after first failed: %d %#v", r2.code, r2.body)
	}
	// Immediate retry after both finish must claim cleanly and succeed.
	c3, b3 := send()
	if c3 != http.StatusOK || b3["ok"] != true {
		t.Fatalf("retry after failed concurrent send did not succeed: %d %#v", c3, b3)
	}
}

func TestWorkspaceTruncatedOnProbeFailures(t *testing.T) {
	manager, _ := testManager(t, func() bool { return false })
	ctx := context.Background()

	// 1. Plain non-git dir: isGitRepo=false, truncated=false.
	plainDir := t.TempDir()
	resPlain, err := manager.workspaceWorktrees(ctx, mustRawJSON(map[string]any{"path": plainDir}))
	if err != nil {
		t.Fatalf("plain workspaceWorktrees failed: %v", err)
	}
	plainMap := resPlain.(map[string]any)
	if plainMap["isGitRepo"] != false || plainMap["truncated"] != false {
		t.Fatalf("plain non-git dir should report isGitRepo=false, truncated=false, got %#v", plainMap)
	}

	// 2. Corrupted .git file causes non-"not a git repository" rev-parse failure -> truncated=true.
	brokenDir := t.TempDir()
	if err := os.WriteFile(filepath.Join(brokenDir, ".git"), []byte("invalid-gitfile-content\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	resBroken, err := manager.workspaceWorktrees(ctx, mustRawJSON(map[string]any{"path": brokenDir}))
	if err != nil {
		t.Fatalf("broken workspaceWorktrees failed: %v", err)
	}
	brokenMap := resBroken.(map[string]any)
	if brokenMap["isGitRepo"] != false || brokenMap["truncated"] != true {
		t.Fatalf("broken .git dir must report isGitRepo=false, truncated=true, got %#v", brokenMap)
	}

	// 3. workspaceConflicts must report truncated=true on relative path, missing dir, or broken .git dir.
	for name, sessions := range map[string][]map[string]any{
		"relative_cwd": {
			{"id": "s1", "title": "rel", "cwd": "relative/path"},
		},
		"missing_cwd": {
			{"id": "s2", "title": "miss", "cwd": filepath.Join(plainDir, "does-not-exist")},
		},
		"broken_git_cwd": {
			{"id": "s3", "title": "broken", "cwd": brokenDir},
		},
	} {
		t.Run(name, func(t *testing.T) {
			res, err := manager.workspaceConflicts(ctx, mustRawJSON(map[string]any{"sessions": sessions}))
			if err != nil {
				t.Fatalf("workspaceConflicts(%s) failed: %v", name, err)
			}
			m := res.(map[string]any)
			if m["truncated"] != true {
				t.Fatalf("workspaceConflicts(%s) must report truncated=true, got %#v", name, m)
			}
		})
	}
}

func mustRawJSON(v any) json.RawMessage {
	raw, _ := json.Marshal(v)
	return raw
}

func TestSanitizeMCPTestDropsUnknownErrorCodeAndNonObjectTools(t *testing.T) {
	raw := map[string]any{
		"ok":        false,
		"errorCode": "opaque_secret_value_999",
		"tools": []any{
			"raw_secret_tool_string",
			map[string]any{"name": "ping", "description": "ok"},
		},
	}
	cleaned, ok := sanitizeMCPTestWhitelisted(raw).(map[string]any)
	if !ok {
		t.Fatalf("unexpected cleaned type")
	}
	encoded := mustJSONText(cleaned)
	for _, secret := range []string{"opaque_secret_value_999", "raw_secret_tool_string"} {
		if strings.Contains(encoded, secret) {
			t.Fatalf("mcp.test leaked %q in %s", secret, encoded)
		}
	}
	if _, exists := cleaned["errorCode"]; exists {
		t.Fatalf("unknown errorCode should be dropped, got %#v", cleaned["errorCode"])
	}
	tools, _ := cleaned["tools"].([]any)
	if len(tools) != 1 {
		t.Fatalf("expected 1 valid object tool after dropping non-object entry, got %#v", tools)
	}
	// Known allowlisted errorCode survives.
	known := sanitizeMCPTestWhitelisted(map[string]any{"ok": false, "errorCode": "timeout"}).(map[string]any)
	if known["errorCode"] != "TIMEOUT" {
		t.Fatalf("allowlisted errorCode lost: %#v", known)
	}
}

func TestStorageLeaseAtomicClaimRenewRelease(t *testing.T) {
	manager, _ := testManager(t, func() bool { return false })
	token := enableWithCore(t, manager, "kimicode-plus.leasetest", []string{CapStorage})

	const workers = 8
	var wg sync.WaitGroup
	winners := make(chan string, workers)
	start := make(chan struct{})
	for i := 0; i < workers; i++ {
		owner := "win-" + string(rune('a'+i))
		wg.Add(1)
		go func(id string) {
			defer wg.Done()
			<-start
			code, resp := callPlugin(t, manager, token, "storage.lease", map[string]any{
				"op": "claim", "key": "notifier.lease", "owner": id, "ttlMs": 15000,
			})
			if code != http.StatusOK {
				t.Errorf("claim(%s) => %d %#v", id, code, resp)
				return
			}
			val, _ := resp["value"].(map[string]any)
			acquiredRaw, hasAcquired := val["acquired"]
			if !hasAcquired {
				t.Errorf("claim(%s) omitted acquired boolean: %#v", id, resp)
				return
			}
			acquired, ok := acquiredRaw.(bool)
			if !ok {
				t.Errorf("claim(%s) acquired is not bool: %#v", id, resp)
				return
			}
			if acquired {
				winners <- id
			}
		}(owner)
	}
	close(start)
	wg.Wait()
	close(winners)
	var won []string
	for id := range winners {
		won = append(won, id)
	}
	if len(won) != 1 {
		t.Fatalf("expected exactly 1 atomic lease winner among %d concurrent callers, got %v", workers, won)
	}
	holder := won[0]
	other := "win-other"

	// Non-owner cannot renew or release, and failed responses must include explicit false booleans.
	_, renewOther := callPlugin(t, manager, token, "storage.lease", map[string]any{
		"op": "renew", "key": "notifier.lease", "owner": other, "ttlMs": 15000,
	})
	if v, _ := renewOther["value"].(map[string]any); v == nil {
		t.Fatalf("missing renew value: %#v", renewOther)
	} else if raw, ok := v["renewed"]; !ok || raw != false {
		t.Fatalf("non-owner renew must return explicit renewed=false, got %#v", renewOther)
	}
	_, relOther := callPlugin(t, manager, token, "storage.lease", map[string]any{
		"op": "release", "key": "notifier.lease", "owner": other,
	})
	if v, _ := relOther["value"].(map[string]any); v == nil {
		t.Fatalf("missing release value: %#v", relOther)
	} else if raw, ok := v["released"]; !ok || raw != false {
		t.Fatalf("non-owner release must return explicit released=false, got %#v", relOther)
	}
	// Holder renews and releases cleanly; then other can claim.
	_, renewHolder := callPlugin(t, manager, token, "storage.lease", map[string]any{
		"op": "renew", "key": "notifier.lease", "owner": holder, "ttlMs": 15000,
	})
	if v, _ := renewHolder["value"].(map[string]any); v["renewed"] != true {
		t.Fatalf("holder failed to renew: %#v", renewHolder)
	}
	_, relHolder := callPlugin(t, manager, token, "storage.lease", map[string]any{
		"op": "release", "key": "notifier.lease", "owner": holder,
	})
	if v, _ := relHolder["value"].(map[string]any); v["released"] != true {
		t.Fatalf("holder failed to release: %#v", relHolder)
	}
	_, claimOther := callPlugin(t, manager, token, "storage.lease", map[string]any{
		"op": "claim", "key": "notifier.lease", "owner": other, "ttlMs": 15000,
	})
	if v, _ := claimOther["value"].(map[string]any); v["acquired"] != true {
		t.Fatalf("other could not claim after release: %#v", claimOther)
	}
}

func TestStorageCompareAndSetAtomic(t *testing.T) {
	manager, _ := testManager(t, func() bool { return false })
	token := enableWithCore(t, manager, "kimicode-plus.castest", []string{CapStorage})

	// 1. Seed a legacy active guard without allowedRoot.
	legacy := map[string]any{"passId": "s1:100", "status": "active", "revoked": false}
	code, resp := callPlugin(t, manager, token, "storage.cas", map[string]any{
		"key": "pass.guard.s1", "expectedExists": false, "value": legacy,
	})
	if code != http.StatusOK {
		t.Fatalf("initial cas => %d %#v", code, resp)
	}
	if v, _ := resp["value"].(map[string]any); v["swapped"] != true || v["found"] != true {
		t.Fatalf("expected initial cas swapped=true, got %#v", resp)
	}

	// 2. Another window revokes the guard; migration CAS expecting legacy active must fail with swapped=false.
	revoked := map[string]any{"passId": "s1:100", "status": "revoked", "revoked": true}
	code, _ = callPlugin(t, manager, token, "storage.set", map[string]any{
		"key": "pass.guard.s1", "value": revoked,
	})
	if code != http.StatusOK {
		t.Fatalf("set revoked => %d", code)
	}
	upgraded := map[string]any{"passId": "s1:100", "status": "active", "revoked": false, "allowedRoot": "/work/proj"}
	code, migResp := callPlugin(t, manager, token, "storage.cas", map[string]any{
		"key": "pass.guard.s1", "expectedExists": true, "expected": legacy, "value": upgraded,
	})
	if code != http.StatusOK {
		t.Fatalf("migration cas => %d %#v", code, migResp)
	}
	if v, _ := migResp["value"].(map[string]any); v == nil || v["swapped"] != false || v["found"] != true {
		t.Fatalf("migration must fail with explicit swapped=false after revoke, got %#v", migResp)
	}

	// 3. Verify stored guard is still revoked (never overwritten back to active).
	_, gotResp := callPlugin(t, manager, token, "storage.get", map[string]any{"key": "pass.guard.s1"})
	gotVal, _ := gotResp["value"].(map[string]any)
	if raw, _ := gotVal["value"].(string); !strings.Contains(raw, `"revoked":true`) {
		t.Fatalf("stored guard lost revoked status: %#v", gotResp)
	}
}

func TestSessionsApprovePassGuardRejectsOver512UTF8Bytes(t *testing.T) {
	manager, _ := testManager(t, func() bool { return false })
	token := enableWithCore(t, manager, "kimicode-plus.passutf8", []string{CapSessionsApprove, CapStorage})
	core := &fakeCoreAction{responses: map[string]any{"session.reply": map[string]any{"ok": true}}}
	manager.UseCore(core)
	root := t.TempDir()
	ctx := context.Background()
	scope := pluginStorageScope(SourceLocal, "kimicode-plus.passutf8")
	activeGuard, _ := json.Marshal(map[string]any{
		"passId":      "pass-utf8",
		"status":      "active",
		"revoked":     false,
		"allowedRoot": root,
		"expiresAt":   time.Now().Add(time.Hour).UTC().Format(time.RFC3339),
	})
	if err := storageSet(ctx, manager.db, scope, "pass.guard.s1", activeGuard, manager.now()); err != nil {
		t.Fatal(err)
	}
	// 171 * 3 bytes = 513 UTF-8 bytes (< 512 UTF-16 code units), with truncated=false.
	over512UTF8 := strings.Repeat("中", 171)
	if len(over512UTF8) <= 512 {
		t.Fatalf("expected >512 UTF-8 bytes, got %d", len(over512UTF8))
	}
	core.calls = nil
	code, body := callPlugin(t, manager, token, "sessions.approve", map[string]any{
		"id": "s1", "interactionId": "i1", "value": map[string]any{"decision": "approved"},
		"passGuard": map[string]any{
			"passId":      "pass-utf8",
			"storageKey":  "pass.guard.s1",
			"allowedRoot": root,
			"paths":       []string{over512UTF8},
			"truncated":   false,
		},
	})
	if code != http.StatusForbidden {
		t.Fatalf("expected 403 for >512 UTF-8 byte path even with truncated=false, got %d %#v", code, body)
	}
	if len(core.calls) != 0 {
		t.Fatalf("overlong UTF-8 path reached core: %v", core.calls)
	}
	code, body = callPlugin(t, manager, token, "sessions.approve", map[string]any{
		"id": "s1", "interactionId": "i1", "value": map[string]any{"decision": "approved"},
		"passGuard": map[string]any{
			"passId":      "pass-utf8",
			"storageKey":  "pass.guard.s1",
			"allowedRoot": root,
			"workingDir":  over512UTF8,
			"truncated":   false,
		},
	})
	if code != http.StatusForbidden {
		t.Fatalf("expected 403 for >512 UTF-8 byte workingDir, got %d %#v", code, body)
	}
}

func TestStorageLeaseReleasedOnDisableAndSafeMode(t *testing.T) {
	safe := false
	manager, _ := testManager(t, func() bool { return safe })
	pluginID := "kimicode-plus.leaserelease"
	token1 := enableWithCore(t, manager, pluginID, []string{CapStorage})

	// 1. Claim long-lived lease, then disable plugin: core must release the lease immediately.
	code, claim1 := callPlugin(t, manager, token1, "storage.lease", map[string]any{
		"op": "claim", "key": "notifier.lease", "owner": "win-1", "ttlMs": 60000,
	})
	if code != http.StatusOK {
		t.Fatalf("claim1 => %d %#v", code, claim1)
	}
	if v, _ := claim1["value"].(map[string]any); v["acquired"] != true {
		t.Fatalf("claim1 not acquired: %#v", claim1)
	}
	if err := manager.Disable(context.Background(), pluginID); err != nil {
		t.Fatalf("Disable failed: %v", err)
	}
	// Old token cannot claim/renew after disable.
	code, _ = callPlugin(t, manager, token1, "storage.lease", map[string]any{
		"op": "renew", "key": "notifier.lease", "owner": "win-1", "ttlMs": 60000,
	})
	if code != http.StatusUnauthorized && code != http.StatusConflict {
		t.Fatalf("revoked token renew should fail, got %d", code)
	}
	// Immediate re-enable lets a new owner claim immediately without waiting for TTL.
	enabled, err := manager.Enable(context.Background(), pluginID)
	if err != nil {
		t.Fatalf("re-Enable failed: %v", err)
	}
	code, claim2 := callPlugin(t, manager, enabled.Token, "storage.lease", map[string]any{
		"op": "claim", "key": "notifier.lease", "owner": "win-2", "ttlMs": 60000,
	})
	if code != http.StatusOK {
		t.Fatalf("claim2 => %d %#v", code, claim2)
	}
	if v, _ := claim2["value"].(map[string]any); v["acquired"] != true {
		t.Fatalf("new instance after Disable could not claim lease immediately: %#v", claim2)
	}

	// 2. EnforceSafeMode also releases held leases so recovery after leaving safe mode does not stall.
	safe = true
	manager.EnforceSafeMode()
	safe = false
	enabled2, err := manager.Enable(context.Background(), pluginID)
	if err != nil {
		t.Fatalf("Enable after safe mode failed: %v", err)
	}
	code, claim3 := callPlugin(t, manager, enabled2.Token, "storage.lease", map[string]any{
		"op": "claim", "key": "notifier.lease", "owner": "win-3", "ttlMs": 60000,
	})
	if code != http.StatusOK {
		t.Fatalf("claim3 => %d %#v", code, claim3)
	}
	if v, _ := claim3["value"].(map[string]any); v["acquired"] != true {
		t.Fatalf("new instance after safe mode could not claim lease immediately: %#v", claim3)
	}
}
