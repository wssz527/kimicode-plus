package desktop

import (
	"context"
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/coder/websocket"
)

type goalLiveWSServer struct {
	mu              sync.Mutex
	writeMu         sync.Mutex
	conn            *websocket.Conn
	conns           int
	closed          bool
	initialGoal     atomic.Bool
	rejectSubscribe atomic.Bool
}

func (w *goalLiveWSServer) serveWS(rw http.ResponseWriter, r *http.Request) {
	var subprotocols []string
	if proto := strings.TrimSpace(r.Header.Get("Sec-WebSocket-Protocol")); proto != "" {
		for _, part := range strings.Split(proto, ",") {
			if trimmed := strings.TrimSpace(part); trimmed != "" {
				subprotocols = append(subprotocols, trimmed)
			}
		}
	}
	conn, err := websocket.Accept(rw, r, &websocket.AcceptOptions{Subprotocols: subprotocols})
	if err != nil {
		return
	}
	w.mu.Lock()
	if w.closed {
		w.mu.Unlock()
		_ = conn.Close(websocket.StatusNormalClosure, "closed")
		return
	}
	w.conn = conn
	w.conns++
	w.mu.Unlock()

	defer func() {
		w.mu.Lock()
		if w.conn == conn {
			w.conn = nil
		}
		w.mu.Unlock()
		_ = conn.Close(websocket.StatusNormalClosure, "done")
	}()

	for {
		_, data, readErr := conn.Read(r.Context())
		if readErr != nil {
			return
		}
		var req struct {
			Type      string `json:"type"`
			RequestID string `json:"request_id"`
		}
		if json.Unmarshal(data, &req) != nil {
			continue
		}
		if req.Type == "subscribe" && w.rejectSubscribe.Load() {
			_ = w.writeJSON(conn, map[string]any{"type": "goal", "session_id": "s1", "agent_id": "main", "goal": nil})
			_ = w.writeJSON(conn, map[string]any{"type": "response", "request_id": req.RequestID, "code": 401})
			continue
		}
		if req.Type == "subscribe" || req.Type == "unsubscribe" {
			_ = w.writeJSON(conn, map[string]any{
				"type":       "response",
				"request_id": req.RequestID,
				"code":       0,
			})
			if req.Type == "subscribe" && w.initialGoal.Load() {
				// Desktop 1.8 serializes an absent goal as undefined. JSON.stringify
				// sends the complete main-agent event envelope without the goal key.
				_ = w.writeJSON(conn, map[string]any{
					"type": "goal", "session_id": "s1", "agent_id": "main",
					"event_created_at": time.Now().UTC().Format(time.RFC3339Nano),
				})
				_ = w.writeJSON(conn, map[string]any{"type": "todo", "session_id": "s1", "agent_id": "main", "items": []any{}})
				_ = w.writeJSON(conn, map[string]any{"type": "queue", "session_id": "s1", "agent_id": "main", "inputs": []any{}})
				// Conversation history is fetched asynchronously after the agent snapshot.
				_ = w.writeJSON(conn, map[string]any{"type": "turns", "session_id": "s1", "agent_id": "main",
					"turns": []NativeTurn{{TurnID: "turn-user-1", Status: "ended"}},
				})
			}
		}
	}
}

func (w *goalLiveWSServer) writeJSON(conn *websocket.Conn, payload any) error {
	data, err := json.Marshal(payload)
	if err != nil {
		return err
	}
	w.writeMu.Lock()
	defer w.writeMu.Unlock()
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	return conn.Write(ctx, websocket.MessageText, data)
}

func (w *goalLiveWSServer) send(t *testing.T, payload any) {
	t.Helper()
	w.mu.Lock()
	conn := w.conn
	w.mu.Unlock()
	if conn == nil {
		t.Fatal("expected active websocket connection")
	}
	if err := w.writeJSON(conn, payload); err != nil {
		t.Fatalf("write websocket frame: %v", err)
	}
}

func (w *goalLiveWSServer) disconnect() {
	w.mu.Lock()
	conn := w.conn
	w.conn = nil
	w.mu.Unlock()
	if conn != nil {
		_ = conn.Close(websocket.StatusNormalClosure, "drop")
	}
}

func (w *goalLiveWSServer) closeAll() {
	w.mu.Lock()
	w.closed = true
	conn := w.conn
	w.conn = nil
	w.mu.Unlock()
	if conn != nil {
		_ = conn.Close(websocket.StatusNormalClosure, "shutdown")
	}
}

type goalLiveFixture struct {
	harness    *idleTestHarness
	ws         *goalLiveWSServer
	service    *NativeService
	goalStatus atomic.Int32
	goalCalls  atomic.Int32
	onGoalGet  atomic.Value // func(int)
}

func startGoalLiveFixture(t *testing.T, home string, lastActivity time.Time, enableWS bool, goalStatus int) *goalLiveFixture {
	t.Helper()
	h := newIdleTestHarness("kimi-code/kimi-for-coding")
	if h.session["metadata"] == nil {
		h.session["metadata"] = map[string]any{"cwd": home}
	}
	credDir := filepath.Join(home, "credentials")
	if err := os.MkdirAll(credDir, 0o700); err != nil {
		t.Fatal(err)
	}
	credBytes, _ := json.Marshal(map[string]any{
		"access_token":  "tok-goal-live-test",
		"refresh_token": "ref-goal-live-test",
		"expires_at":    time.Now().Add(2 * time.Hour).Unix(),
		"token_type":    "Bearer",
	})
	if err := os.WriteFile(filepath.Join(credDir, "kimi-code.json"), credBytes, 0o600); err != nil {
		t.Fatal(err)
	}
	h.wirePath = filepath.Join(home, "sessions", "wd_test", "session_s1", "agents", "main", "wire.jsonl")

	f := &goalLiveFixture{
		harness: h,
		ws:      &goalLiveWSServer{},
	}
	f.goalStatus.Store(int32(goalStatus))

	baseHandler := h.handler(t)
	wrapped := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/api/v1/ws" {
			if !enableWS {
				w.WriteHeader(http.StatusNotFound)
				return
			}
			f.ws.serveWS(w, r)
			return
		}
		if r.Method == http.MethodGet && r.URL.Path == "/api/v1/sessions/s1/goal" {
			call := int(f.goalCalls.Add(1))
			if hook, ok := f.onGoalGet.Load().(func(int)); ok {
				hook(call)
			}
			if status := int(f.goalStatus.Load()); status != http.StatusOK {
				w.WriteHeader(status)
				return
			}
		}
		baseHandler.ServeHTTP(w, r)
	})

	service, _ := newAutomationTestServiceWithHome(t, wrapped, home)
	t.Cleanup(f.ws.closeAll)
	service.quota.httpClient = &http.Client{
		Transport: roundTripFunc(func(req *http.Request) (*http.Response, error) {
			return jsonResponse(http.StatusOK, `{"usages":{"limit_5h":{"used_ratio":0.25},"limit_7d":{"used_ratio":0.30}},"wallet":{"monthlyChargeLimitEnabled":false}}`), nil
		}),
	}
	service.verifyPoll = 15 * time.Millisecond
	service.idleVerifyPoll = 15 * time.Millisecond
	service.verifyWindow = idleKeepAliveTestVerifyWindow

	raw, err := json.Marshal(h.session)
	if err != nil {
		t.Fatal(err)
	}
	mapped, err := mapNativeSession(raw)
	if err != nil {
		t.Fatal(err)
	}
	cs := cachedSession{
		session:      mapped,
		turns:        append([]NativeTurn(nil), h.turns...),
		goalKnown:    false,
		revision:     1,
		lastActivity: lastActivity,
	}
	reduceSessionState(&cs)
	service.mu.Lock()
	service.cache["s1"] = cs
	service.mu.Unlock()
	f.service = service
	return f
}

func waitForCondition(t *testing.T, timeout time.Duration, desc string, fn func() bool) {
	t.Helper()
	deadline := time.Now().Add(timeout)
	for time.Now().Before(deadline) {
		if fn() {
			return
		}
		time.Sleep(15 * time.Millisecond)
	}
	t.Fatalf("timed out waiting for %s", desc)
}

func waitForConnectionEpochAtLeast(t *testing.T, service *NativeService, want uint64) uint64 {
	t.Helper()
	var got uint64
	waitForCondition(t, 5*time.Second, "websocket connection epoch", func() bool {
		got = service.kap.connectionEpoch()
		return got >= want
	})
	return got
}

func TestGoalLive404ExplicitNullAndCacheReload(t *testing.T) {
	ctx := context.Background()
	home := t.TempDir()
	now := time.Now().UTC().Truncate(time.Millisecond)
	keepAliveFixture{home: home, mainAge: 26 * time.Minute, background: false, lastCacheRead: 900}.write(t, "kimi-code/kimi-for-coding")

	f := startGoalLiveFixture(t, home, now.Add(-26*time.Minute), true, http.StatusNotFound)
	epoch1 := waitForConnectionEpochAtLeast(t, f.service, 1)

	if err := f.service.WatchSession("s1"); err != nil {
		t.Fatal(err)
	}
	if err := f.service.WatchSession("s2"); err != nil {
		t.Fatal(err)
	}
	if err := f.service.WatchSessionAgents("s1", []string{"sub-1"}); err != nil {
		t.Fatal(err)
	}

	settings := defaultAutomationSettings()
	settings.IdleKeepAlive.Enabled = true
	settings.IdleKeepAlive.DefaultCount = 2
	if err := f.service.storeAutomationSettings(ctx, settings); err != nil {
		t.Fatal(err)
	}
	if _, err := f.service.setSessionKeepAlive(ctx, map[string]any{"id": "s1", "mode": IdleModeCount, "targetCount": 2}); err != nil {
		t.Fatal(err)
	}

	// Non-goal frames on epoch 1 set liveEpoch, which must not satisfy goal confirmation.
	f.ws.send(t, map[string]any{"type": "agent", "session_id": "s1", "agent_id": "main", "status": "idle"})
	waitForCondition(t, 3*time.Second, "s1 liveEpoch on non-goal frame", func() bool {
		f.service.mu.Lock()
		defer f.service.mu.Unlock()
		return f.service.cache["s1"].liveEpoch == epoch1
	})

	// Subagent goal frame and another session's goal frame must not satisfy s1 main goal.
	f.ws.send(t, map[string]any{"type": "goal", "session_id": "s1", "agent_id": "sub-1", "goal": nil})
	f.ws.send(t, map[string]any{"type": "goal", "session_id": "s2", "agent_id": "main", "goal": nil})
	waitForCondition(t, 3*time.Second, "s2 goal frame applied", func() bool {
		snap, ok := f.service.automationSnapshot("s2")
		return ok && snap.goalKnown && snap.goalEpoch == epoch1
	})

	f.service.runIdleKeepAliveOnce(ctx, settings, "s1", now)
	f.harness.mu.Lock()
	promptsBeforeGoal := len(f.harness.prompts)
	f.harness.mu.Unlock()
	if promptsBeforeGoal != 0 {
		t.Fatalf("prompts before main goal frame = %d, want 0", promptsBeforeGoal)
	}
	viewBefore, err := f.service.sessionKeepAliveView(ctx, "s1", now)
	if err != nil || !strings.Contains(viewBefore.LastNote, "目标状态") {
		t.Fatalf("expected unknown goal defer note, got view=%+v err=%v", viewBefore, err)
	}

	// Explicit null main-agent goal frame on current valid epoch establishes known no-goal.
	f.ws.send(t, map[string]any{"type": "goal", "session_id": "s1", "agent_id": "main", "goal": nil})
	waitForCondition(t, 3*time.Second, "s1 explicit null goal frame", func() bool {
		snap, ok := f.service.automationSnapshot("s1")
		return ok && snap.goalKnown && snap.goalEpoch == epoch1 && len(snap.goal) == 0
	})

	// Only the complete Desktop 1.8 no-goal envelope is equivalent to null.
	for _, raw := range []string{
		`{"type":"goal","session_id":"s1","agent_id":"main"}`,
		`{"type":"goal","session_id":"s1","agent_id":"main","event_created_at":"invalid"}`,
		`{"type":"goal","session_id":"s1","event_created_at":"2026-12-26T09:00:00.000Z"}`,
		`{"type":"goal","session_id":"s1","agent_id":"main","event_created_at":"2026-12-26T09:00:00.000Z","state":"paused"}`,
	} {
		frame := decodeWSFrames([]byte(raw))[0]
		frame.epoch = epoch1
		f.service.applyFrame(frame)
		if _, _, ok := f.service.liveGoalForSession("s1"); ok {
			t.Fatalf("incomplete or unfamiliar goal event accepted: %s", raw)
		}
	}
	// A synthesized frame with neither an event envelope nor a payload is unknown.
	f.service.applyFrame(NativeFrame{Type: "goal", SessionID: "s1", AgentID: "main", epoch: epoch1})
	if _, _, ok := f.service.liveGoalForSession("s1"); ok {
		t.Fatal("missing goal must revoke previous evidence")
	}
	if loaded, err := f.service.readSession(ctx, "s1"); err != nil || loaded.goalKnown {
		t.Fatalf("missing goal accepted after 404: %v", err)
	}
	f.service.applyFrame(NativeFrame{Type: "goal", SessionID: "s1", AgentID: "main", epoch: epoch1, Goal: json.RawMessage("null")})

	// The user's queued input must take priority over an idle probe even if
	// the main agent is still reporting idle and the goal is empty.
	for _, inputs := range []string{`[{"prompt_id":"pending"}]`, `null`, `[]`} {
		frame := decodeWSFrames([]byte(`{"type":"queue","session_id":"s1","agent_id":"main","inputs":` + inputs + `}`))[0]
		frame.epoch = epoch1
		f.service.applyFrame(frame)
		if _, err := f.service.sessionView(ctx, "s1"); err != nil {
			t.Fatal(err)
		}
		if allow := f.service.liveGoalAllowsIdleKeepAlive("s1", epoch1); allow != (inputs == `[]`) {
			t.Fatalf("queue %s: idle allowed = %v", inputs, allow)
		}
	}

	// Cache reloads (sessionView, refreshAutomationSnapshot, syncAutomationSessions) must preserve live goal.
	if view, err := f.service.sessionView(ctx, "s1"); err != nil || len(view.Goal) != 0 {
		t.Fatalf("sessionView after explicit null goal: view.Goal=%s err=%v", string(view.Goal), err)
	}
	if snap, ok, err := f.service.refreshAutomationSnapshot(ctx, "s1", now); err != nil || !ok || !snap.goalKnown || snap.goalEpoch != epoch1 {
		t.Fatalf("refreshAutomationSnapshot lost live goal: snap=%+v ok=%v err=%v", snap, ok, err)
	}
	if err := f.service.syncAutomationSessions(ctx, now); err != nil {
		t.Fatal(err)
	}
	if snap, ok := f.service.automationSnapshot("s1"); !ok || !snap.goalKnown || snap.goalEpoch != epoch1 {
		t.Fatalf("syncAutomationSessions lost live goal: snap=%+v ok=%v", snap, ok)
	}

	// Once retry delay passes, keepalive runs and sends exactly once.
	f.service.runIdleKeepAliveOnce(ctx, settings, "s1", now.Add(idleKeepAliveRetryDelay+time.Second))
	waitUntilIdleDone(t, f.service, "s1")

	f.harness.mu.Lock()
	promptsAfterGoal := len(f.harness.prompts)
	f.harness.mu.Unlock()
	if promptsAfterGoal != 1 {
		t.Fatalf("prompts after main null goal frame = %d, want 1", promptsAfterGoal)
	}
}

func TestGoalLive404DisconnectReconnectAndStaleGeneration(t *testing.T) {
	ctx := context.Background()
	home := t.TempDir()
	now := time.Now().UTC().Truncate(time.Millisecond)
	keepAliveFixture{home: home, mainAge: 26 * time.Minute, background: false, lastCacheRead: 900}.write(t, "kimi-code/kimi-for-coding")

	f := startGoalLiveFixture(t, home, now.Add(-26*time.Minute), true, http.StatusNotFound)
	epoch1 := waitForConnectionEpochAtLeast(t, f.service, 1)

	if err := f.service.WatchSession("s1"); err != nil {
		t.Fatal(err)
	}
	f.ws.send(t, map[string]any{"type": "goal", "session_id": "s1", "agent_id": "main", "goal": nil})
	waitForCondition(t, 3*time.Second, "epoch1 live goal", func() bool {
		snap, ok := f.service.automationSnapshot("s1")
		return ok && snap.goalKnown && snap.goalEpoch == epoch1
	})

	// Drop connection: invalidateConnection must clear live goal state.
	f.ws.disconnect()
	waitForCondition(t, 3*time.Second, "goal invalidated after disconnect", func() bool {
		f.service.mu.Lock()
		defer f.service.mu.Unlock()
		cs := f.service.cache["s1"]
		return !cs.goalKnown && cs.goalEpoch == 0 && cs.liveEpoch == 0
	})

	// Wait for reconnect on a newer generation (epoch2).
	epoch2 := waitForConnectionEpochAtLeast(t, f.service, epoch1+1)

	// Restore session metadata via sync and send non-goal frame on epoch2.
	if err := f.service.syncAutomationSessions(ctx, now); err != nil {
		t.Fatal(err)
	}
	f.ws.send(t, map[string]any{"type": "agent", "session_id": "s1", "agent_id": "main", "status": "idle"})
	waitForCondition(t, 3*time.Second, "epoch2 liveEpoch from non-goal frame", func() bool {
		f.service.mu.Lock()
		defer f.service.mu.Unlock()
		return f.service.cache["s1"].liveEpoch == epoch2
	})

	settings := defaultAutomationSettings()
	settings.IdleKeepAlive.Enabled = true
	settings.IdleKeepAlive.DefaultCount = 2
	if err := f.service.storeAutomationSettings(ctx, settings); err != nil {
		t.Fatal(err)
	}
	if _, err := f.service.setSessionKeepAlive(ctx, map[string]any{"id": "s1", "mode": IdleModeCount, "targetCount": 2}); err != nil {
		t.Fatal(err)
	}

	// Without a goal frame on epoch2, keepalive must remain blocked.
	f.service.runIdleKeepAliveOnce(ctx, settings, "s1", now)
	f.harness.mu.Lock()
	if len(f.harness.prompts) != 0 {
		t.Fatalf("prompts on epoch2 without goal frame = %d, want 0", len(f.harness.prompts))
	}
	f.harness.mu.Unlock()

	// Even if a stale epoch1 goal entry lingers in cache while liveEpoch is epoch2, it must be rejected.
	f.service.mu.Lock()
	cs := f.service.cache["s1"]
	cs.goal = nil
	cs.goalKnown = true
	cs.goalEpoch = epoch1
	f.service.cache["s1"] = cs
	f.service.mu.Unlock()

	if snap, ok := f.service.automationSnapshot("s1"); !ok || snap.goalKnown {
		t.Fatalf("stale generation goal must not appear known in snapshot: snap=%+v ok=%v", snap, ok)
	}
	if loaded, err := f.service.readSession(ctx, "s1"); err != nil || loaded.goalKnown {
		t.Fatalf("stale generation goal must not satisfy 404 readSession: goalKnown=%v err=%v", loaded.goalKnown, err)
	}
	f.service.runIdleKeepAliveOnce(ctx, settings, "s1", now.Add(idleKeepAliveRetryDelay+time.Second))
	f.harness.mu.Lock()
	if len(f.harness.prompts) != 0 {
		t.Fatalf("prompts with stale epoch1 cache on epoch2 = %d, want 0", len(f.harness.prompts))
	}
	f.harness.mu.Unlock()

	// A stale epoch1 frame fed directly must not overwrite epoch2.
	f.service.applyFrame(NativeFrame{Type: "goal", SessionID: "s1", AgentID: "main", Goal: json.RawMessage("null"), epoch: epoch1})
	if snap, ok := f.service.automationSnapshot("s1"); !ok || snap.goalKnown {
		t.Fatalf("stale epoch1 frame must be ignored on epoch2: snap=%+v ok=%v", snap, ok)
	}

	// Once epoch2 delivers an authoritative main goal frame, keepalive proceeds once.
	f.ws.send(t, map[string]any{"type": "goal", "session_id": "s1", "agent_id": "main", "goal": nil})
	waitForCondition(t, 3*time.Second, "epoch2 live goal", func() bool {
		snap, ok := f.service.automationSnapshot("s1")
		return ok && snap.goalKnown && snap.goalEpoch == epoch2
	})
	f.service.runIdleKeepAliveOnce(ctx, settings, "s1", now.Add(2*idleKeepAliveRetryDelay+2*time.Second))
	waitUntilIdleDone(t, f.service, "s1")
	f.harness.mu.Lock()
	if len(f.harness.prompts) != 1 {
		t.Fatalf("prompts after epoch2 goal frame = %d, want 1", len(f.harness.prompts))
	}
	f.harness.mu.Unlock()
}

func TestGoalLive404BudgetAndActiveGoalBlocking(t *testing.T) {
	ctx := context.Background()
	home := t.TempDir()
	now := time.Now().UTC().Truncate(time.Millisecond)
	keepAliveFixture{home: home, mainAge: 26 * time.Minute, background: false, lastCacheRead: 900}.write(t, "kimi-code/kimi-for-coding")

	f := startGoalLiveFixture(t, home, now.Add(-26*time.Minute), true, http.StatusNotFound)
	epoch1 := waitForConnectionEpochAtLeast(t, f.service, 1)
	if err := f.service.WatchSession("s1"); err != nil {
		t.Fatal(err)
	}
	settings := defaultAutomationSettings()
	settings.IdleKeepAlive.Enabled = true
	settings.IdleKeepAlive.DefaultCount = 2
	if err := f.service.storeAutomationSettings(ctx, settings); err != nil {
		t.Fatal(err)
	}

	cases := []struct {
		name               string
		goal               any
		wantAutoBlocked    bool
		wantKeepAliveBlock bool
	}{
		{
			name:               "active goal blocks idle keepalive",
			goal:               map[string]any{"status": "active"},
			wantAutoBlocked:    false,
			wantKeepAliveBlock: true,
		},
		{
			name:               "overBudget blocks automation and keepalive",
			goal:               map[string]any{"status": "active", "budget": map[string]any{"overBudget": true}},
			wantAutoBlocked:    true,
			wantKeepAliveBlock: true,
		},
		{
			name:               "snake_case remaining_tokens zero blocks automation and keepalive",
			goal:               map[string]any{"status": "active", "budget": map[string]any{"remaining_tokens": 0}},
			wantAutoBlocked:    true,
			wantKeepAliveBlock: true,
		},
		{
			name:               "goal object without status blocks automation and keepalive",
			goal:               map[string]any{},
			wantAutoBlocked:    true,
			wantKeepAliveBlock: true,
		},
		{
			name:               "paused goal blocks automation and keepalive",
			goal:               map[string]any{"status": "paused"},
			wantAutoBlocked:    true,
			wantKeepAliveBlock: true,
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			prevSnap, _ := f.service.automationSnapshot("s1")
			f.ws.send(t, map[string]any{"type": "goal", "session_id": "s1", "agent_id": "main", "goal": tc.goal})
			waitForCondition(t, 3*time.Second, tc.name+" goal frame", func() bool {
				snap, ok := f.service.automationSnapshot("s1")
				return ok && snap.revision > prevSnap.revision && snap.goalKnown && snap.goalEpoch == epoch1
			})

			// Cache reload must retain the live goal payload.
			view, err := f.service.sessionView(ctx, "s1")
			if err != nil || len(view.Goal) == 0 {
				t.Fatalf("sessionView did not preserve live goal: view.Goal=%s err=%v", string(view.Goal), err)
			}
			snap, ok := f.service.automationSnapshot("s1")
			if !ok || !snap.goalKnown {
				t.Fatalf("expected known live goal after reload, got %+v ok=%v", snap, ok)
			}
			if got := goalAutomationBlocked(snap); got != tc.wantAutoBlocked {
				t.Fatalf("goalAutomationBlocked = %v, want %v (goal=%s)", got, tc.wantAutoBlocked, string(snap.goal))
			}
			if got := idleKeepAliveBlocked(snap, f.service.automationLive(ctx, snap)); got != tc.wantKeepAliveBlock {
				t.Fatalf("idleKeepAliveBlocked = %v, want %v (goal=%s)", got, tc.wantKeepAliveBlock, string(snap.goal))
			}

			f.service.runIdleKeepAliveOnce(ctx, settings, "s1", now)
			f.harness.mu.Lock()
			prompts := len(f.harness.prompts)
			f.harness.mu.Unlock()
			if prompts != 0 {
				t.Fatalf("prompts during %s = %d, want 0", tc.name, prompts)
			}
		})
	}

	// Clearing goal to explicit null on the same epoch unblocks keepalive.
	prevSnap, _ := f.service.automationSnapshot("s1")
	f.ws.send(t, map[string]any{"type": "goal", "session_id": "s1", "agent_id": "main", "goal": nil})
	waitForCondition(t, 3*time.Second, "clear goal to null", func() bool {
		snap, ok := f.service.automationSnapshot("s1")
		return ok && snap.revision > prevSnap.revision && snap.goalKnown && len(snap.goal) == 0
	})
	f.service.runIdleKeepAliveOnce(ctx, settings, "s1", now)
	waitUntilIdleDone(t, f.service, "s1")
	f.harness.mu.Lock()
	if len(f.harness.prompts) != 1 {
		t.Fatalf("prompts after clearing goal to null = %d, want 1", len(f.harness.prompts))
	}
	f.harness.mu.Unlock()
}

func TestGoalLivePreSendRecheckCancelsAndDoesNotDuplicate(t *testing.T) {
	t.Run("cancels when blocking goal arrives before send", func(t *testing.T) {
		ctx := context.Background()
		home := t.TempDir()
		now := time.Now().UTC().Truncate(time.Millisecond)
		keepAliveFixture{home: home, mainAge: 26 * time.Minute, background: false, lastCacheRead: 900}.write(t, "kimi-code/kimi-for-coding")

		f := startGoalLiveFixture(t, home, now.Add(-26*time.Minute), true, http.StatusNotFound)
		epoch1 := waitForConnectionEpochAtLeast(t, f.service, 1)
		if err := f.service.WatchSession("s1"); err != nil {
			t.Fatal(err)
		}
		f.ws.send(t, map[string]any{"type": "goal", "session_id": "s1", "agent_id": "main", "goal": nil})
		waitForCondition(t, 3*time.Second, "initial null goal", func() bool {
			snap, ok := f.service.automationSnapshot("s1")
			return ok && snap.goalKnown && snap.goalEpoch == epoch1
		})

		settings := defaultAutomationSettings()
		settings.IdleKeepAlive.Enabled = true
		settings.IdleKeepAlive.DefaultCount = 2
		if err := f.service.storeAutomationSettings(ctx, settings); err != nil {
			t.Fatal(err)
		}
		if _, err := f.service.setSessionKeepAlive(ctx, map[string]any{"id": "s1", "mode": IdleModeCount, "targetCount": 2}); err != nil {
			t.Fatal(err)
		}

		// Call #1 is runIdleKeepAliveOnce prepare; call #2 is sendIdleKeepAlive pre-send recheck.
		f.onGoalGet.Store(func(call int) {
			if call != 2 {
				return
			}
			f.ws.send(t, map[string]any{
				"type":       "goal",
				"session_id": "s1",
				"agent_id":   "main",
				"goal":       map[string]any{"status": "active", "budget": map[string]any{"overBudget": true}},
			})
			waitForCondition(t, 3*time.Second, "pre-send overBudget goal frame", func() bool {
				snap, ok := f.service.automationSnapshot("s1")
				return ok && snap.goalKnown && goalBlocksAutomation(snap.goal)
			})
		})

		f.service.runIdleKeepAliveOnce(ctx, settings, "s1", now)
		waitUntilIdleDone(t, f.service, "s1")

		f.harness.mu.Lock()
		prompts := len(f.harness.prompts)
		f.harness.mu.Unlock()
		rec, err := f.service.loadSessionKeepAlive(ctx, "s1")
		if err != nil || prompts != 0 || rec.UsedCount != 0 || rec.SpentTokens != 0 {
			t.Fatalf("expected clean cancel on pre-send goal update: prompts=%d used=%d spent=%d err=%v", prompts, rec.UsedCount, rec.SpentTokens, err)
		}
	})

	t.Run("cancels when websocket disconnects before send", func(t *testing.T) {
		ctx := context.Background()
		home := t.TempDir()
		now := time.Now().UTC().Truncate(time.Millisecond)
		keepAliveFixture{home: home, mainAge: 26 * time.Minute, background: false, lastCacheRead: 900}.write(t, "kimi-code/kimi-for-coding")

		f := startGoalLiveFixture(t, home, now.Add(-26*time.Minute), true, http.StatusNotFound)
		epoch1 := waitForConnectionEpochAtLeast(t, f.service, 1)
		if err := f.service.WatchSession("s1"); err != nil {
			t.Fatal(err)
		}
		f.ws.send(t, map[string]any{"type": "goal", "session_id": "s1", "agent_id": "main", "goal": nil})
		waitForCondition(t, 3*time.Second, "initial null goal", func() bool {
			snap, ok := f.service.automationSnapshot("s1")
			return ok && snap.goalKnown && snap.goalEpoch == epoch1
		})

		settings := defaultAutomationSettings()
		settings.IdleKeepAlive.Enabled = true
		settings.IdleKeepAlive.DefaultCount = 2
		if err := f.service.storeAutomationSettings(ctx, settings); err != nil {
			t.Fatal(err)
		}
		if _, err := f.service.setSessionKeepAlive(ctx, map[string]any{"id": "s1", "mode": IdleModeCount, "targetCount": 2}); err != nil {
			t.Fatal(err)
		}

		f.onGoalGet.Store(func(call int) {
			if call != 2 {
				return
			}
			f.ws.disconnect()
			waitForCondition(t, 3*time.Second, "pre-send disconnect", func() bool {
				return f.service.kap.connectionEpoch() == 0
			})
		})

		f.service.runIdleKeepAliveOnce(ctx, settings, "s1", now)
		waitUntilIdleDone(t, f.service, "s1")

		f.harness.mu.Lock()
		prompts := len(f.harness.prompts)
		f.harness.mu.Unlock()
		rec, err := f.service.loadSessionKeepAlive(ctx, "s1")
		if err != nil || prompts != 0 || rec.UsedCount != 0 || rec.SpentTokens != 0 {
			t.Fatalf("expected clean cancel on pre-send disconnect: prompts=%d used=%d spent=%d err=%v", prompts, rec.UsedCount, rec.SpentTokens, err)
		}
	})

	t.Run("does not duplicate send across concurrent ticks", func(t *testing.T) {
		ctx := context.Background()
		home := t.TempDir()
		now := time.Now().UTC().Truncate(time.Millisecond)
		keepAliveFixture{home: home, mainAge: 26 * time.Minute, background: false, lastCacheRead: 900}.write(t, "kimi-code/kimi-for-coding")

		f := startGoalLiveFixture(t, home, now.Add(-26*time.Minute), true, http.StatusNotFound)
		epoch1 := waitForConnectionEpochAtLeast(t, f.service, 1)
		if err := f.service.WatchSession("s1"); err != nil {
			t.Fatal(err)
		}
		f.ws.send(t, map[string]any{"type": "goal", "session_id": "s1", "agent_id": "main", "goal": nil})
		waitForCondition(t, 3*time.Second, "initial null goal", func() bool {
			snap, ok := f.service.automationSnapshot("s1")
			return ok && snap.goalKnown && snap.goalEpoch == epoch1
		})

		settings := defaultAutomationSettings()
		settings.IdleKeepAlive.Enabled = true
		settings.IdleKeepAlive.DefaultCount = 2
		if err := f.service.storeAutomationSettings(ctx, settings); err != nil {
			t.Fatal(err)
		}
		if _, err := f.service.setSessionKeepAlive(ctx, map[string]any{"id": "s1", "mode": IdleModeCount, "targetCount": 2}); err != nil {
			t.Fatal(err)
		}

		f.service.runIdleKeepAliveOnce(ctx, settings, "s1", now)
		f.service.runIdleKeepAliveOnce(ctx, settings, "s1", now)
		waitUntilIdleDone(t, f.service, "s1")

		f.harness.mu.Lock()
		prompts := len(f.harness.prompts)
		f.harness.mu.Unlock()
		if prompts != 1 {
			t.Fatalf("prompts across duplicate ticks = %d, want 1", prompts)
		}
	})
}

func TestGoalLegacyEndpointAndNon404Errors(t *testing.T) {
	t.Run("legacy 200 null works without websocket", func(t *testing.T) {
		ctx := context.Background()
		home := t.TempDir()
		now := time.Now().UTC().Truncate(time.Millisecond)
		keepAliveFixture{home: home, mainAge: 26 * time.Minute, background: false, lastCacheRead: 900}.write(t, "kimi-code/kimi-for-coding")

		f := startGoalLiveFixture(t, home, now.Add(-26*time.Minute), false, http.StatusOK)
		settings := defaultAutomationSettings()
		settings.IdleKeepAlive.Enabled = true
		settings.IdleKeepAlive.DefaultCount = 2
		if err := f.service.storeAutomationSettings(ctx, settings); err != nil {
			t.Fatal(err)
		}

		f.service.runIdleKeepAliveOnce(ctx, settings, "s1", now)
		waitUntilIdleDone(t, f.service, "s1")

		f.harness.mu.Lock()
		prompts := len(f.harness.prompts)
		f.harness.mu.Unlock()
		if prompts != 1 {
			t.Fatalf("legacy 200 prompts = %d, want 1", prompts)
		}
	})

	t.Run("non-404 error fails closed even with live goal frame", func(t *testing.T) {
		ctx := context.Background()
		home := t.TempDir()
		now := time.Now().UTC().Truncate(time.Millisecond)
		keepAliveFixture{home: home, mainAge: 26 * time.Minute, background: false, lastCacheRead: 900}.write(t, "kimi-code/kimi-for-coding")

		f := startGoalLiveFixture(t, home, now.Add(-26*time.Minute), true, http.StatusInternalServerError)
		epoch1 := waitForConnectionEpochAtLeast(t, f.service, 1)
		if err := f.service.WatchSession("s1"); err != nil {
			t.Fatal(err)
		}
		f.ws.send(t, map[string]any{"type": "goal", "session_id": "s1", "agent_id": "main", "goal": nil})
		waitForCondition(t, 3*time.Second, "epoch1 live goal before 500 check", func() bool {
			snap, ok := f.service.automationSnapshot("s1")
			return ok && snap.goalKnown && snap.goalEpoch == epoch1
		})

		if loaded, err := f.service.readSession(ctx, "s1"); err != nil || loaded.goalKnown {
			t.Fatalf("500 on /goal must fail closed: goalKnown=%v err=%v", loaded.goalKnown, err)
		}

		settings := defaultAutomationSettings()
		settings.IdleKeepAlive.Enabled = true
		settings.IdleKeepAlive.DefaultCount = 2
		if err := f.service.storeAutomationSettings(ctx, settings); err != nil {
			t.Fatal(err)
		}
		if _, err := f.service.setSessionKeepAlive(ctx, map[string]any{"id": "s1", "mode": IdleModeCount, "targetCount": 2}); err != nil {
			t.Fatal(err)
		}

		f.service.runIdleKeepAliveOnce(ctx, settings, "s1", now)
		f.harness.mu.Lock()
		prompts := len(f.harness.prompts)
		f.harness.mu.Unlock()
		if prompts != 0 {
			t.Fatalf("prompts on 500 /goal = %d, want 0", prompts)
		}

		// sessionView reload on 500 must not keep cached goal as known.
		if _, err := f.service.sessionView(ctx, "s1"); err != nil {
			t.Fatal(err)
		}
		if snap, ok := f.service.automationSnapshot("s1"); !ok || snap.goalKnown {
			t.Fatalf("sessionView after 500 must clear goalKnown: snap=%+v ok=%v", snap, ok)
		}
		f.goalStatus.Store(http.StatusNotFound)
		if loaded, err := f.service.readSession(ctx, "s1"); err != nil || !loaded.goalKnown || loaded.goalEpoch != epoch1 {
			t.Fatalf("404 after transient failure lost the still active stream: known=%v epoch=%d err=%v", loaded.goalKnown, loaded.goalEpoch, err)
		}
	})

	t.Run("legacy HTTP cached goal does not satisfy 404", func(t *testing.T) {
		ctx := context.Background()
		home := t.TempDir()
		now := time.Now().UTC().Truncate(time.Millisecond)
		keepAliveFixture{home: home, mainAge: 26 * time.Minute, background: false, lastCacheRead: 900}.write(t, "kimi-code/kimi-for-coding")

		f := startGoalLiveFixture(t, home, now.Add(-26*time.Minute), true, http.StatusOK)
		epoch1 := waitForConnectionEpochAtLeast(t, f.service, 1)
		if err := f.service.WatchSession("s1"); err != nil {
			t.Fatal(err)
		}
		// Load HTTP 200 goal (goalEpoch == 0) and then receive a non-goal frame setting liveEpoch == epoch1.
		if _, err := f.service.sessionView(ctx, "s1"); err != nil {
			t.Fatal(err)
		}
		f.ws.send(t, map[string]any{"type": "agent", "session_id": "s1", "agent_id": "main", "status": "idle"})
		waitForCondition(t, 3*time.Second, "epoch1 liveEpoch with legacy cached goal", func() bool {
			f.service.mu.Lock()
			defer f.service.mu.Unlock()
			cs := f.service.cache["s1"]
			return cs.liveEpoch == epoch1 && cs.goalKnown && cs.goalEpoch == 0
		})

		// Switch /goal to 404: legacy cached goal (goalEpoch==0) + non-goal liveEpoch must NOT count as live evidence.
		f.goalStatus.Store(http.StatusNotFound)
		if loaded, err := f.service.readSession(ctx, "s1"); err != nil || loaded.goalKnown {
			t.Fatalf("legacy cached goal must not satisfy 404: goalKnown=%v err=%v", loaded.goalKnown, err)
		}
		if _, err := f.service.sessionView(ctx, "s1"); err != nil {
			t.Fatal(err)
		}
		if snap, ok := f.service.automationSnapshot("s1"); !ok || snap.goalKnown {
			t.Fatalf("sessionView on 404 without live goal must clear legacy cached goalKnown: snap=%+v ok=%v", snap, ok)
		}
	})
}

func TestGoalLive404BackgroundLeaseReleasesWatch(t *testing.T) {
	for _, manual := range []bool{false, true} {
		label := "auto"
		if manual {
			label = "count"
		}
		t.Run(label, func(t *testing.T) {
			home := t.TempDir()
			now := time.Now().UTC().Truncate(time.Millisecond)
			keepAliveFixture{home: home, mainAge: 26 * time.Minute, lastCacheRead: 900}.write(t, "kimi-code/kimi-for-coding")
			f := startGoalLiveFixture(t, home, now.Add(-26*time.Minute), true, http.StatusNotFound)
			waitForConnectionEpochAtLeast(t, f.service, 1)
			f.ws.initialGoal.Store(true)
			settings := defaultAutomationSettings()
			settings.IdleKeepAlive.Enabled = true
			settings.IdleKeepAlive.DefaultCount = 2
			if err := f.service.storeAutomationSettings(t.Context(), settings); err != nil {
				t.Fatal(err)
			}
			if manual {
				if _, err := f.service.setSessionKeepAlive(t.Context(), map[string]any{"id": "s1", "mode": IdleModeCount, "targetCount": 2}); err != nil {
					t.Fatal(err)
				}
			}
			if f.service.mainAgentHeld("s1") {
				t.Fatal("unexpected UI watch")
			}
			if manual {
				f.service.runIdleKeepAliveOnce(t.Context(), settings, "s1", now)
			} else {
				f.service.wakeAutomation()
			}
			waitForCondition(t, 4*time.Second, "one background prompt", func() bool {
				f.harness.mu.Lock()
				defer f.harness.mu.Unlock()
				return len(f.harness.prompts) > 0
			})
			waitUntilIdleDone(t, f.service, "s1")
			waitForCondition(t, 2*time.Second, "temporary subscription released", func() bool {
				return !f.service.mainAgentHeld("s1") && !f.service.kap.HasSessionAgentWatch("s1", "main")
			})
			if snap, ok := f.service.automationSnapshot("s1"); !ok || snap.goalKnown {
				t.Fatalf("bad cold cache after release: exists=%v known=%v", ok, snap.goalKnown)
			}
			f.harness.mu.Lock()
			defer f.harness.mu.Unlock()
			if n := len(f.harness.prompts); n != 1 {
				t.Fatalf("prompts = %d, want 1", n)
			}
		})
	}
}

func TestGoalLiveFailedSubscribeCannotAuthorizeRetry(t *testing.T) {
	f := startGoalLiveFixture(t, t.TempDir(), time.Now(), true, http.StatusNotFound)
	waitForConnectionEpochAtLeast(t, f.service, 1)
	f.ws.rejectSubscribe.Store(true)
	if err := f.service.WatchSessionInternal("s1"); err == nil {
		t.Fatal("subscribe accepted")
	}
	f.ws.rejectSubscribe.Store(false)
	if err := f.service.WatchSessionInternal("s1"); err != nil {
		t.Fatal(err)
	}
	if loaded, err := f.service.readSession(t.Context(), "s1"); err != nil || loaded.goalKnown {
		t.Fatalf("reused goal from failed subscription: known=%v err=%v", loaded.goalKnown, err)
	}
}
