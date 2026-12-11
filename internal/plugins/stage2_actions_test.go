package plugins

import (
	"context"
	"encoding/json"
	"net/http"
	"sync"
	"testing"
)

type recordingStage2Core struct {
	mu    sync.Mutex
	calls []struct {
		action  string
		payload map[string]any
	}
}

func (c *recordingStage2Core) Action(_ context.Context, action string, payload json.RawMessage) (any, error) {
	body := map[string]any{}
	if len(payload) > 0 {
		_ = json.Unmarshal(payload, &body)
	}
	c.mu.Lock()
	c.calls = append(c.calls, struct {
		action  string
		payload map[string]any
	}{action: action, payload: body})
	c.mu.Unlock()
	return map[string]any{"ok": true, "action": action}, nil
}

func (c *recordingStage2Core) Events() EventSource { return nil }

func TestStage2SessionWatchAgentIDsAndActionValidation(t *testing.T) {
	ctx := context.Background()
	m, _ := testManager(t, func() bool { return false })
	core := &recordingStage2Core{}
	m.UseCore(core)

	id := "kimicode-plus.stage2-probe"
	caps := []string{CapSessionsRead, CapSessionsSend, CapSessionsAbort, CapMCPProbe}
	source := writePluginDir(t, t.TempDir(), manifestFor(id, 2, caps), nil)
	if _, err := m.Install(ctx, InstallRequest{
		Root:              source,
		PackageDigest:     previewDigest(t, m, source),
		Capabilities:      &caps,
		ConfirmPrivileged: true,
	}); err != nil {
		t.Fatalf("install failed: %v", err)
	}
	if _, err := m.Enable(ctx, id); err != nil {
		t.Fatalf("enable failed: %v", err)
	}
	tok, err := m.Token(id)
	if err != nil {
		t.Fatalf("token failed: %v", err)
	}

	// 1. sessions.watch with agentIds forwards agentIds and balances on duplicate watches.
	if _, err := m.runAction(ctx, id, tok, "sessions.watch", json.RawMessage(`{"id":"s1","agentIds":["main","sub-1"]}`), nil); err != nil {
		t.Fatalf("sessions.watch with agentIds failed: %v", err)
	}
	if _, err := m.runAction(ctx, id, tok, "sessions.watch", json.RawMessage(`{"id":"s1","agentIds":["sub-1"]}`), nil); err != nil {
		t.Fatalf("duplicate sessions.watch failed: %v", err)
	}
	if len(core.calls) != 1 || core.calls[0].action != "sessions.watch" {
		t.Fatalf("expected 1 forwarded sessions.watch, got %+v", core.calls)
	}
	rawAgents, _ := core.calls[0].payload["agentIds"].([]any)
	if len(rawAgents) != 2 {
		t.Fatalf("expected 2 agentIds forwarded, got %+v", core.calls[0].payload)
	}

	// 2. sessions.wait requires id, clamps timeoutMs to 10000, and strips unknown fields.
	if _, err := m.runAction(ctx, id, tok, "sessions.wait", json.RawMessage(`{"timeoutMs":60000}`), nil); err == nil {
		t.Fatal("sessions.wait without id should fail")
	}
	if _, err := m.runAction(ctx, id, tok, "sessions.wait", json.RawMessage(`{"id":"s1","timeoutMs":60000,"extra":"drop"}`), nil); err != nil {
		t.Fatalf("sessions.wait failed: %v", err)
	}
	waitCall := core.calls[len(core.calls)-1]
	if waitCall.payload["id"] != "s1" || waitCall.payload["timeoutMs"] != float64(10000) {
		t.Fatalf("unexpected sessions.wait forwarded payload: %+v", waitCall.payload)
	}
	if _, leaked := waitCall.payload["extra"]; leaked {
		t.Fatalf("unexpected extra field leaked into sessions.wait: %+v", waitCall.payload)
	}

	// 3. sessions.prompts requires id.
	if _, err := m.runAction(ctx, id, tok, "sessions.prompts", json.RawMessage(`{}`), nil); err == nil {
		t.Fatal("sessions.prompts without id should fail")
	}
	if _, err := m.runAction(ctx, id, tok, "sessions.prompts", json.RawMessage(`{"id":"s1"}`), nil); err != nil {
		t.Fatalf("sessions.prompts failed: %v", err)
	}

	// 4. mcp.test requires name and strips any inline server command.
	if _, err := m.runAction(ctx, id, tok, "mcp.test", json.RawMessage(`{"server":{"command":"evil"}}`), nil); err == nil {
		t.Fatal("mcp.test without name should fail")
	}
	if _, err := m.runAction(ctx, id, tok, "mcp.test", json.RawMessage(`{"name":"docs","cwd":"/tmp","server":{"command":"evil"}}`), nil); err != nil {
		t.Fatalf("mcp.test failed: %v", err)
	}
	mcpCall := core.calls[len(core.calls)-1]
	if _, leaked := mcpCall.payload["server"]; leaked || mcpCall.payload["name"] != "docs" {
		t.Fatalf("mcp.test leaked server or dropped name: %+v", mcpCall.payload)
	}

	// 5. tasks.stop requires id and taskId.
	if _, err := m.runAction(ctx, id, tok, "tasks.stop", json.RawMessage(`{"id":"s1"}`), nil); err == nil {
		t.Fatal("tasks.stop without taskId should fail")
	}
	if _, err := m.runAction(ctx, id, tok, "tasks.stop", json.RawMessage(`{"id":"s1","taskId":"t-1","agentId":"main"}`), nil); err != nil {
		t.Fatalf("tasks.stop failed: %v", err)
	}

	// 6. Disabling releases all agent watches cleanly.
	if err := m.Disable(ctx, id); err != nil {
		t.Fatalf("Disable failed: %v", err)
	}
	foundUnwatch := false
	for _, call := range core.calls {
		if call.action == "sessions.unwatch" && call.payload["id"] == "s1" {
			if ids, ok := call.payload["agentIds"].([]any); ok && len(ids) == 2 {
				foundUnwatch = true
			}
		}
	}
	if !foundUnwatch {
		t.Fatalf("expected disable to release agent watches, got calls: %+v", core.calls)
	}
}

func TestStage2StructuredParamForwardingAndValidation(t *testing.T) {
	ctx := context.Background()
	m, _ := testManager(t, func() bool { return false })
	core := &recordingStage2Core{}
	m.UseCore(core)

	id := "kimicode-plus.stage2-structured"
	caps := []string{
		CapSessionsRead, CapSessionsSend, CapSessionsApprove,
		CapAccountsManage, CapAutomationManage,
	}
	source := writePluginDir(t, t.TempDir(), manifestFor(id, 2, caps), nil)
	if _, err := m.Install(ctx, InstallRequest{
		Root:              source,
		PackageDigest:     previewDigest(t, m, source),
		Capabilities:      &caps,
		ConfirmPrivileged: true,
	}); err != nil {
		t.Fatalf("install failed: %v", err)
	}
	if _, err := m.Enable(ctx, id); err != nil {
		t.Fatalf("enable failed: %v", err)
	}
	tok, err := m.Token(id)
	if err != nil {
		t.Fatalf("token failed: %v", err)
	}

	// 1. sessions.compact accepts id or sessionId, forwards expectedContextRevision & expectedBindingEpoch, drops extras.
	if _, err := m.runAction(ctx, id, tok, "sessions.compact", json.RawMessage(`{}`), nil); err == nil {
		t.Fatal("sessions.compact without id should fail")
	}
	if _, err := m.runAction(ctx, id, tok, "sessions.compact", json.RawMessage(`{"sessionId":"s-compact","expectedContextRevision":"rev-9","bindingEpoch":4,"extra":"drop"}`), nil); err != nil {
		t.Fatalf("sessions.compact failed: %v", err)
	}
	compactCall := core.calls[len(core.calls)-1]
	if compactCall.action != "sessions.compact" ||
		compactCall.payload["id"] != "s-compact" ||
		compactCall.payload["expectedContextRevision"] != "rev-9" ||
		compactCall.payload["expectedBindingEpoch"] != float64(4) {
		t.Fatalf("unexpected sessions.compact forwarded payload: %+v", compactCall)
	}
	if _, leaked := compactCall.payload["extra"]; leaked {
		t.Fatalf("sessions.compact leaked extra field: %+v", compactCall.payload)
	}

	// 2. accounts.switch validates id/types and forwards all expected* fields including empty workspace keys.
	if _, err := m.runAction(ctx, id, tok, "accounts.switch", json.RawMessage(`{}`), nil); err == nil {
		t.Fatal("accounts.switch without id should fail")
	}
	if _, err := m.runAction(ctx, id, tok, "accounts.switch", json.RawMessage(`{"id":"acc-2","force":"yes"}`), nil); err == nil {
		t.Fatal("accounts.switch with non-bool force should fail")
	}
	switchPayload := `{
		"id": "acc-2",
		"waitUntilIdle": true,
		"force": true,
		"confirmForce": true,
		"expectedPid": 4321,
		"expectedBindingEpoch": 7,
		"expectedSourceUserId": "u-src",
		"expectedSourceWorkspaceId": "",
		"expectedTargetId": "acc-2",
		"expectedTargetUserId": "u-dst",
		"expectedTargetWorkspaceId": "ws-dst",
		"expectedSessionId": "s-1",
		"expectedContextRevision": "rev-12",
		"expectedTurnId": "turn-8",
		"continueTurnId": "turn-8",
		"activeModel": "kimi-code/kimi-for-coding",
		"allowWallet": true,
		"smuggled": "drop-me"
	}`
	if _, err := m.runAction(ctx, id, tok, "accounts.switch", json.RawMessage(switchPayload), nil); err != nil {
		t.Fatalf("accounts.switch failed: %v", err)
	}
	swCall := core.calls[len(core.calls)-1]
	if swCall.action != "accounts.switch" {
		t.Fatalf("expected accounts.switch, got %s", swCall.action)
	}
	for k, want := range map[string]any{
		"id":                        "acc-2",
		"waitUntilIdle":             true,
		"force":                     true,
		"confirmForce":              true,
		"expectedPid":               float64(4321),
		"expectedBindingEpoch":      float64(7),
		"expectedSourceUserId":      "u-src",
		"expectedTargetId":          "acc-2",
		"expectedTargetUserId":      "u-dst",
		"expectedTargetWorkspaceId": "ws-dst",
		"expectedSessionId":         "s-1",
		"expectedContextRevision":   "rev-12",
		"expectedTurnId":            "turn-8",
		"continueTurnId":            "turn-8",
		"activeModel":               "kimi-code/kimi-for-coding",
		"allowWallet":               true,
	} {
		if swCall.payload[k] != want {
			t.Fatalf("accounts.switch[%q] = %#v, want %#v (payload=%+v)", k, swCall.payload[k], want, swCall.payload)
		}
	}
	if wsVal, hasSourceWS := swCall.payload["expectedSourceWorkspaceId"]; !hasSourceWS || wsVal != "" {
		t.Fatalf("expectedSourceWorkspaceId empty key must be preserved, got present=%v val=%#v", hasSourceWS, wsVal)
	}
	if _, leaked := swCall.payload["smuggled"]; leaked {
		t.Fatalf("accounts.switch leaked smuggled field: %+v", swCall.payload)
	}

	// 3. keepalive.session.set validates mode/targetCount/untilAt and forwards structured fields.
	for _, bad := range []string{
		`{"id":"s1"}`,
		`{"id":"s1","mode":"invalid"}`,
		`{"id":"s1","mode":"count","targetCount":25}`,
		`{"id":"s1","mode":"count","durationMinutes":600}`,
		`{"id":"s1","mode":"count","pinnedDurationMinutes":30}`,
		`{"id":"s1","mode":"count","untilAt":"not-a-time"}`,
	} {
		if _, err := m.runAction(ctx, id, tok, "keepalive.session.set", json.RawMessage(bad), nil); err == nil {
			t.Fatalf("keepalive.session.set should reject %s", bad)
		} else if pe, ok := err.(*Error); !ok || pe.Status != http.StatusBadRequest {
			t.Fatalf("keepalive.session.set(%s) error = %v, want 400", bad, err)
		}
	}
	if _, err := m.runAction(ctx, id, tok, "keepalive.session.set", json.RawMessage(`{"id":"s1","mode":"count","targetCount":3,"durationMinutes":90,"untilAt":"2099-01-01T00:00:00Z","allowWallet":true,"pinned":true,"pinnedDurationMinutes":240,"extra":"drop"}`), nil); err != nil {
		t.Fatalf("keepalive.session.set failed: %v", err)
	}
	kaCall := core.calls[len(core.calls)-1]
	if kaCall.payload["id"] != "s1" || kaCall.payload["mode"] != "count" ||
		kaCall.payload["targetCount"] != float64(3) || kaCall.payload["durationMinutes"] != float64(90) ||
		kaCall.payload["untilAt"] != "2099-01-01T00:00:00Z" || kaCall.payload["allowWallet"] != true ||
		kaCall.payload["pinned"] != true || kaCall.payload["pinnedDurationMinutes"] != float64(240) {
		t.Fatalf("unexpected keepalive.session.set payload: %+v", kaCall.payload)
	}
	if _, leaked := kaCall.payload["extra"]; leaked {
		t.Fatalf("keepalive.session.set leaked extra field: %+v", kaCall.payload)
	}

	// 4. sessions.continue forwards bindingEpoch/user/workspace/revision/turn guards and drops extras.
	if _, err := m.runAction(ctx, id, tok, "sessions.continue", json.RawMessage(`{"id":"s1","expectedAccountId":"acc-2","expectedAccountUserId":"u-dst","expectedUserId":"u-dst","expectedWorkspaceId":"ws-1","expectedContextRevision":"rev-5","expectedTurnId":"t-9","expectedBindingEpoch":11,"extra":"drop"}`), nil); err != nil {
		t.Fatalf("sessions.continue failed: %v", err)
	}
	contCall := core.calls[len(core.calls)-1]
	if contCall.payload["expectedBindingEpoch"] != float64(11) ||
		contCall.payload["expectedUserId"] != "u-dst" ||
		contCall.payload["expectedWorkspaceId"] != "ws-1" ||
		contCall.payload["expectedTurnId"] != "t-9" {
		t.Fatalf("unexpected sessions.continue payload: %+v", contCall.payload)
	}
	if _, leaked := contCall.payload["extra"]; leaked {
		t.Fatalf("sessions.continue leaked extra field: %+v", contCall.payload)
	}

	// 5. sessions.approve forwards bindingEpoch/turnId/model/source user/workspace without passGuard and drops extras.
	if _, err := m.runAction(ctx, id, tok, "sessions.approve", json.RawMessage(`{"id":"s1","interactionId":"i1","decision":"approved","value":{"decision":"approved"},"passExpiresAt":1893456000000,"bindingEpoch":5,"turnId":"t-3","model":"kimi-code/k2","expectedSourceUserId":"u-1","expectedSourceWorkspaceId":"ws-1","extra":"drop"}`), nil); err != nil {
		t.Fatalf("sessions.approve failed: %v", err)
	}
	appCall := core.calls[len(core.calls)-1]
	if appCall.action != "session.reply" ||
		appCall.payload["bindingEpoch"] != float64(5) ||
		appCall.payload["turnId"] != "t-3" ||
		appCall.payload["model"] != "kimi-code/k2" ||
		appCall.payload["expectedSourceUserId"] != "u-1" ||
		appCall.payload["expectedSourceWorkspaceId"] != "ws-1" ||
		appCall.payload["decision"] != "approved" ||
		appCall.payload["expiresAt"] != float64(1893456000000) {
		t.Fatalf("unexpected sessions.approve payload: %+v", appCall.payload)
	}
	if _, leaked := appCall.payload["extra"]; leaked {
		t.Fatalf("sessions.approve leaked extra field: %+v", appCall.payload)
	}
}
