package plugins

import (
	"context"
	"encoding/json"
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
