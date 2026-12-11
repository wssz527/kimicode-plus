package desktop

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/coder/websocket"
)

func TestMapNativeSessionExtractsKAP151Fields(t *testing.T) {
	planMode := true
	raw, err := json.Marshal(map[string]any{
		"id":             "sess-1",
		"title":          "Child Session",
		"workspace_root": "/tmp/ws",
		"activity":       "background",
		"metadata": map[string]any{
			"parent_session_id": "sess-parent",
			"custom":            "ok",
		},
		"agent_config": map[string]any{
			"model":           "kimi/k2",
			"thinking":        "high",
			"permission_mode": "auto",
			"plan_mode":       planMode,
		},
	})
	if err != nil {
		t.Fatal(err)
	}
	sess, err := mapNativeSession(raw)
	if err != nil {
		t.Fatalf("mapNativeSession failed: %v", err)
	}
	if sess.Activity != "background" || !sess.Busy || sess.MainTurnActive {
		t.Fatalf("unexpected activity flags: %+v", sess)
	}
	if sess.ParentSessionID != "sess-parent" || sess.CWD != "/tmp/ws" {
		t.Fatalf("unexpected parent/cwd: %+v", sess)
	}
	if sess.AgentConfig == nil || sess.AgentConfig.Thinking != "high" || sess.AgentConfig.PermissionMode != "auto" || sess.AgentConfig.PlanMode == nil || !*sess.AgentConfig.PlanMode {
		t.Fatalf("unexpected agent_config: %+v", sess.AgentConfig)
	}
}

func TestKAP151FramesAndSubagentActivity(t *testing.T) {
	handler := automationTestSessionHandler(t, nativeTestSession("s1", 0, nil), []NativeTurn{
		{
			TurnID:    "t1",
			Status:    "running",
			StartedAt: "2026-12-03T00:00:00Z",
			Items: []NativeItem{
				{
					ItemID:    "tc1",
					Type:      "tool_call",
					Name:      "Bash",
					Status:    "running",
					StartedAt: "2026-12-03T00:00:01Z",
					TaskID:    "task-1",
				},
			},
		},
	}, nil, nil, func(string, map[string]any) {})
	service, _ := newAutomationTestService(t, handler)
	if _, err := service.sessionView(context.Background(), "s1"); err != nil {
		t.Fatal(err)
	}

	rawFrames := []string{
		`{"type":"turn.updated","session_id":"s1","agent_id":"main","turn_id":"t1","step":{"index":1,"outcome":"completed","started_at":"2026-12-03T00:00:00Z","ended_at":"2026-12-03T00:00:02Z","usage":{"input_other":100,"output":40,"input_cache_read":500}},"retry":{"attempt":1}}`,
		`{"type":"task.list","session_id":"s1","agent_id":"main","tasks":[{"task_id":"task-1","kind":"shell","status":"running","detached":true,"description":"npm test","started_at":"2026-12-03T00:00:01Z"}]}`,
		`{"type":"task","session_id":"s1","agent_id":"main","task_id":"task-2","kind":"subagent","status":"running","detached":true,"child_agent_id":"agent-9","description":"review code","started_at":"2026-12-03T00:00:02Z"}`,
		`{"type":"agent","session_id":"s1","agent_id":"main","status":"running","compacting":false,"model":"kimi/k2","thinking":"high","permission_mode":"manual","plan_mode":true,"swarm_mode":false,"tower_mode":false}`,
		`{"type":"context","session_id":"s1","agent_id":"main","context_tokens":42000,"max_context_tokens":200000}`,
		`{"type":"todo","session_id":"s1","agent_id":"main","items":[{"title":"Step 1","status":"done"},{"title":"Step 2","status":"in_progress"}]}`,
		`{"type":"notice","session_id":"s1","agent_id":"main","level":"warning","title":"old-model","code":"model.not_configured","event_created_at":"2026-12-03T00:00:03Z"}`,
		`{"type":"turns.failed","session_id":"s1","agent_id":"main","code":40401,"msg":"conversation unavailable"}`,
		`{"type":"turn.started","session_id":"s1","agent_id":"agent-9","turn_id":"sub-t1","turn":{"turn_id":"sub-t1"}}`,
		`{"type":"turn.ended","session_id":"s1","agent_id":"agent-9","turn_id":"sub-t1","turn":{"turn_id":"sub-t1","error":{"code":"provider.api_error","message":"boom"}}}`,
		`{"type":"interaction","session_id":"s1","agent_id":"main","interaction_id":"int-1","kind":"approval","status":"pending","request":{"tool_name":"Bash","action":"rm -rf tmp"}}`,
	}
	for _, raw := range rawFrames {
		frames := decodeWSFrames([]byte(raw))
		if len(frames) != 1 {
			t.Fatalf("failed to decode frame: %s", raw)
		}
		service.applyFrame(frames[0])
	}

	service.mu.Lock()
	view := sessionViewFromCache(service.cache["s1"])
	service.mu.Unlock()

	if len(view.Turns) != 1 || len(view.Turns[0].Steps) != 1 || view.Turns[0].Steps[0].Usage.InputCacheRead != 500 {
		t.Fatalf("turn.updated step not merged: %+v", view.Turns)
	}
	if len(view.Tasks) != 2 {
		t.Fatalf("expected 2 cached tasks, got %+v", view.Tasks)
	}
	if view.Agent == nil || view.Agent.Model != "kimi/k2" || !view.Agent.PlanMode {
		t.Fatalf("agent frame not applied: %+v", view.Agent)
	}
	if view.Session.Usage == nil || view.Session.Usage.ContextTokens != 42000 || view.Session.Usage.ContextLimit == nil || *view.Session.Usage.ContextLimit != 200000 {
		t.Fatalf("context frame not applied: %+v", view.Session.Usage)
	}
	if len(view.Todos) != 2 || view.Todos[1].Status != "in_progress" {
		t.Fatalf("todo frame not applied: %+v", view.Todos)
	}
	if len(view.Notices) != 1 || view.Notices[0].Code != "model.not_configured" {
		t.Fatalf("notice frame not applied: %+v", view.Notices)
	}
	if view.TurnsError != "conversation unavailable" {
		t.Fatalf("turns.failed not applied: %q", view.TurnsError)
	}
	if view.Session.PendingInteraction != "approval" {
		t.Fatalf("interaction pending state not updated: %q", view.Session.PendingInteraction)
	}

	// Verify activity bus received subagent.started, subagent.failed, task.*, and interaction.pending.
	page := service.bus.Poll(context.Background(), 0, []string{"activity"}, 10*time.Millisecond)
	seen := map[string]bool{}
	for _, ev := range page.Events {
		data, _ := json.Marshal(ev.Value)
		var decoded struct {
			Type string `json:"type"`
		}
		_ = json.Unmarshal(data, &decoded)
		seen[decoded.Type] = true
	}
	for _, want := range []string{"subagent.started", "subagent.failed", "task.list", "task.updated", "interaction.pending", "turns.failed", "notice"} {
		if !seen[want] {
			t.Fatalf("missing activity event %q; saw %+v", want, seen)
		}
	}
}

func TestKAP151ActionsAndWSSubscribeAgentIDsAndTaskStop(t *testing.T) {
	var (
		wsMu     sync.Mutex
		wsFrames []map[string]any
		mcpBody  map[string]any
	)
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/api/v1/ws" {
			conn, err := websocket.Accept(w, r, &websocket.AcceptOptions{Subprotocols: []string{"kimi-code.bearer.synthetic"}})
			if err != nil {
				return
			}
			defer conn.Close(websocket.StatusNormalClosure, "done")
			for {
				_, data, err := conn.Read(r.Context())
				if err != nil {
					return
				}
				var msg map[string]any
				_ = json.Unmarshal(data, &msg)
				wsMu.Lock()
				wsFrames = append(wsFrames, msg)
				wsMu.Unlock()
				if msg["type"] == "subscribe" || msg["type"] == "task.watch" {
					respObj := map[string]any{
						"type":       "response",
						"request_id": msg["request_id"],
						"code":       0,
					}
					if msg["type"] == "task.watch" {
						respObj["task"] = map[string]any{
							"task_id": msg["task_id"],
							"status":  "running",
						}
					}
					resp, _ := json.Marshal(respObj)
					_ = conn.Write(r.Context(), websocket.MessageText, resp)
				}
				if msg["type"] == "task.stop" {
					resp, _ := json.Marshal(map[string]any{
						"type":       "response",
						"request_id": msg["request_id"],
						"code":       0,
						"task": map[string]any{
							"task_id": msg["task_id"],
							"status":  "ended",
							"outcome": "killed",
						},
					})
					_ = conn.Write(r.Context(), websocket.MessageText, resp)
				}
			}
		}
		switch {
		case r.Method == http.MethodGet && r.URL.Path == "/api/v1/config":
			writeNativeTestEnvelope(w, map[string]any{
				"default_model": "managed:kimi-code/kimi-for-coding",
				"providers": map[string]any{
					"managed:kimi-code": map[string]any{"type": "kimi", "oauth": map[string]any{"key": "oauth/kimi-code"}},
				},
				"models": map[string]any{
					"managed:kimi-code/kimi-for-coding": map[string]any{"provider": "managed:kimi-code", "model": "kimi-for-coding"},
				},
			})
		case r.Method == http.MethodGet && r.URL.Path == "/api/v1/sessions/s1":
			s1 := nativeTestSession("s1", 0, nil)
			s1["agent_config"] = map[string]any{"model": "managed:kimi-code/kimi-for-coding"}
			writeNativeTestEnvelope(w, s1)
		case r.Method == http.MethodGet && r.URL.Path == "/api/v1/sessions/s1/agents/main/turns":
			writeNativeTestEnvelope(w, map[string]any{
				"turns": []NativeTurn{{
					TurnID: "turn-429-s1",
					Items:  []NativeItem{{ItemID: "msg-u-s1", Type: "user_message", Text: "continue work"}},
					Error:  &NativeTurnError{StatusCode: http.StatusTooManyRequests, Message: "rate limited"},
				}},
			})
		case r.Method == http.MethodGet && r.URL.Path == "/api/v1/sessions/s1/goal":
			writeNativeTestEnvelope(w, map[string]any{"status": "active"})
		case r.Method == http.MethodGet && r.URL.Path == "/api/v1/sessions/s1/prompts":
			writeNativeTestEnvelope(w, map[string]any{"active": map[string]any{"prompt_id": "p1", "status": "running"}, "queued": []any{}})
		case r.Method == http.MethodPost && r.URL.Path == "/api/v1/sessions/s1:wait":
			writeNativeTestEnvelope(w, map[string]any{"session": nativeTestSession("s1", 0, nil), "pending_interactions": []any{}, "timed_out": false})
		case r.Method == http.MethodPost && r.URL.Path == "/api/v1/sessions/s1:continue":
			writeNativeTestEnvelope(w, map[string]any{"continued": true})
		case r.Method == http.MethodGet && r.URL.Path == "/api/v1/tools":
			writeNativeTestEnvelope(w, map[string]any{"tools": []any{map[string]any{"name": "Bash", "source": "builtin", "active": true}}})
		case r.Method == http.MethodGet && r.URL.Path == "/api/v1/mcp/servers":
			if r.URL.Query().Get("cwd") == "" {
				t.Errorf("legacy fallback must carry the cwd query")
			}
			writeNativeTestEnvelope(w, []any{map[string]any{"name": "docs", "source": "global"}})
		case r.Method == http.MethodGet && r.URL.Path == "/api/v2/mcp/servers":
			writeNativeTestEnvelope(w, map[string]any{})
		case r.Method == http.MethodPost && r.URL.Path == "/api/v2/mcp/servers:test":
			_ = json.NewDecoder(r.Body).Decode(&mcpBody)
			writeNativeTestEnvelope(w, map[string]any{"success": true, "output": "ok"})
		default:
			writeNativeTestEnvelope(w, map[string]any{})
		}
	}))
	defer server.Close()

	kap := NewKAPClient(t.TempDir())
	kap.base, kap.token = server.URL, "synthetic"
	service, _ := newAutomationTestService(t, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		server.Config.Handler.ServeHTTP(w, r)
	}))
	// Point service.kap directly at our WS-capable server.
	service.kap.mu.Lock()
	service.kap.base = server.URL
	service.kap.token = "synthetic"
	service.kap.mu.Unlock()

	// Wait briefly for the WS loop to connect.
	deadline := time.Now().Add(3 * time.Second)
	for time.Now().Before(deadline) {
		service.kap.mu.Lock()
		connected := service.kap.socket != nil
		service.kap.mu.Unlock()
		if connected {
			break
		}
		time.Sleep(20 * time.Millisecond)
	}

	// Test sessions.watch with agentIds.
	if _, err := service.Action(context.Background(), "sessions.watch", json.RawMessage(`{"id":"s1","agentIds":["main","agent-7"]}`)); err != nil {
		t.Fatalf("sessions.watch with agentIds failed: %v", err)
	}
	time.Sleep(50 * time.Millisecond)
	wsMu.Lock()
	foundSub := false
	for _, f := range wsFrames {
		if f["type"] == "subscribe" && f["session_id"] == "s1" {
			if ids, ok := f["agent_ids"].([]any); ok && len(ids) == 2 {
				foundSub = true
			}
		}
	}
	wsMu.Unlock()
	if !foundSub {
		t.Fatalf("expected subscribe frame with agent_ids, saw %+v", wsFrames)
	}

	// Test tasks.stop over WS task.stop RPC.
	stopRes, err := service.Action(context.Background(), "tasks.stop", json.RawMessage(`{"id":"s1","agentId":"main","taskId":"task-99"}`))
	if err != nil {
		t.Fatalf("tasks.stop failed: %v", err)
	}
	stopMap, _ := stopRes.(map[string]any)
	if stopMap["stopped"] != true {
		t.Fatalf("unexpected tasks.stop result: %+v", stopRes)
	}

	// Test REST KAP actions.
	if _, err := service.Action(context.Background(), "sessions.prompts", json.RawMessage(`{"id":"s1"}`)); err != nil {
		t.Fatalf("sessions.prompts failed: %v", err)
	}
	waitRes, err := service.Action(context.Background(), "sessions.wait", json.RawMessage(`{"id":"s1","timeoutMs":2000}`))
	if err != nil {
		t.Fatalf("sessions.wait failed: %v", err)
	}
	if wm, _ := waitRes.(map[string]any); wm["timedOut"] != false {
		t.Fatalf("unexpected sessions.wait result: %+v", waitRes)
	}
	if _, err := service.Action(context.Background(), "sessions.continue", json.RawMessage(`{"id":"s1"}`)); err != nil {
		t.Fatalf("sessions.continue failed: %v", err)
	}
	toolsRes, err := service.Action(context.Background(), "tools.list", json.RawMessage(`{"sessionId":"s1"}`))
	if err != nil {
		t.Fatalf("tools.list failed: %v", err)
	}
	if tm, _ := toolsRes.(map[string]any); tm["total"] != 1 {
		t.Fatalf("unexpected tools.list result: %+v", toolsRes)
	}
	mcpRes, err := service.Action(context.Background(), "mcp.servers", json.RawMessage(`{"cwd":"/proj/a"}`))
	if err != nil {
		t.Fatalf("mcp.servers with cwd failed: %v", err)
	}
	if mm, _ := mcpRes.(map[string]any); mm["total"] != 1 {
		t.Fatalf("unexpected mcp.servers result: %+v", mcpRes)
	}
	// mcp.test forwards only name & cwd (never arbitrary inline server config).
	if _, err := service.Action(context.Background(), "mcp.test", json.RawMessage(`{"name":"docs","server":{"transport":"stdio","command":"evil"}}`)); err != nil {
		t.Fatalf("mcp.test failed: %v", err)
	}
	if _, leaked := mcpBody["server"]; leaked || mcpBody["name"] != "docs" {
		t.Fatalf("mcp.test must only forward name/cwd, got %+v", mcpBody)
	}
	if _, err := service.Action(context.Background(), "mcp.test", json.RawMessage(`{}`)); err == nil || !strings.Contains(err.Error(), "MCP") {
		t.Fatalf("expected missing name error for mcp.test, got %v", err)
	}
}
