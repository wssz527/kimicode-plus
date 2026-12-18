package desktop

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"reflect"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/coder/websocket"
)

func TestSessionPhaseProjection(t *testing.T) {
	for _, tc := range []struct {
		name, fields, phase string
		busy, main          bool
	}{
		{"approval precedes running", `"activity":"turn","pending_interaction":"approval"`, "awaiting_approval", true, true},
		{"question precedes background", `"activity":"background","pending_interaction":"question"`, "awaiting_approval", true, false},
		{"running precedes background", `"activity":"background","main_turn_active":true`, "running", true, true},
		{"background precedes error", `"activity":"background","last_turn_reason":"failed"`, "background", true, false},
		{"last turn failed", `"activity":"idle","last_turn_outcome":"failed"`, "error", false, false},
		{"last turn interrupted maps to idle", `"activity":"idle","last_turn_outcome":"interrupted"`, "idle", false, false},
		{"user cancelled", `"activity":"idle","last_turn_reason":"cancelled"`, "idle", false, false},
		{"unknown activity preserves busy", `"activity":"unknown"`, "idle", true, false},
		{"idle", `"activity":"idle"`, "idle", false, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			session, err := mapNativeSession(json.RawMessage(`{"id":"s1",` + tc.fields + `}`))
			if err != nil || session.Phase != tc.phase || session.Busy != tc.busy || session.MainTurnActive != tc.main {
				t.Fatalf("session = %+v, err = %v", session, err)
			}
			view := sessionViewFromCache(cachedSession{session: session, approvals: []NativeApproval{}})
			body, err := json.Marshal(view)
			if err != nil {
				t.Fatal(err)
			}
			var wire struct {
				Phase   string
				Session struct{ Phase string }
			}
			if err = json.Unmarshal(body, &wire); err != nil || wire.Phase != tc.phase || wire.Session.Phase != tc.phase {
				t.Fatalf("wire payload = %s, err = %v", body, err)
			}
		})
	}
}

func TestTurnEndReconcilesForegroundAndDetachedTasks(t *testing.T) {
	for _, tc := range []struct {
		name, agentID string
		detached      bool
		wantPhase     string
		wantTasks     int
	}{
		{name: "foreground task missing end frame", detached: false, wantPhase: "idle"},
		{name: "detached task survives turn", detached: true, wantPhase: "background", wantTasks: 1},
		{name: "subagent foreground task missing end frame", agentID: "agent-1", detached: false, wantPhase: "idle"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			service, _ := newAutomationTestService(t, automationTestSessionHandler(t, nativeTestSession("s1", 0, nil), nil, nil, nil, nil))
			if err := service.WatchSessionAgents("s1", []string{"main", tc.agentID}); err != nil {
				t.Fatal(err)
			}
			service.applyFrame(NativeFrame{Type: "turn.started", SessionID: "s1", AgentID: tc.agentID, TurnID: "t1"})
			service.applyFrame(NativeFrame{Type: "task", SessionID: "s1", AgentID: tc.agentID, TaskID: "shell", Detached: boolPtr(tc.detached), NativeInteraction: NativeInteraction{Status: "running"}})
			service.applyFrame(NativeFrame{Type: "turn.ended", SessionID: "s1", AgentID: tc.agentID, TurnID: "t1", Turn: NativeTurn{Status: "completed", Outcome: "completed"}})
			snapshot, _ := service.automationSnapshot("s1")
			view := sessionViewFromCache(serviceCacheSnapshot(service, "s1"))
			if snapshot.session.Phase != tc.wantPhase || len(view.Tasks) != tc.wantTasks {
				t.Fatalf("phase = %q, tasks = %+v, want phase = %q, count = %d", snapshot.session.Phase, view.Tasks, tc.wantPhase, tc.wantTasks)
			}
		})
	}
}

func TestLateTurnEndPreservesNewForegroundTask(t *testing.T) {
	for _, agentID := range []string{"main", "sub"} {
		t.Run(agentID, func(t *testing.T) {
			service, _ := newAutomationTestService(t, automationTestSessionHandler(t, nativeTestSession("s1", 0, nil), nil, nil, nil, nil))
			service.ensureSessionCache("s1")
			for _, frame := range []NativeFrame{
				{Type: "turn.started", TurnID: "old"},
				{Type: "turn.ended", TurnID: "old"},
				{Type: "turn.started", TurnID: "new"},
				{Type: "task", TaskID: "shell", Detached: boolPtr(false), NativeInteraction: NativeInteraction{Status: "running"}},
				{Type: "turn.ended", TurnID: "old"},
			} {
				frame.SessionID, frame.AgentID = "s1", agentID
				service.applyFrame(frame)
			}
			cache := serviceCacheSnapshot(service, "s1")
			if task := cache.tasks["shell"]; task.Status != "running" {
				t.Fatalf("old turn removed the current task: %+v", cache.tasks)
			}
			service.applyFrame(NativeFrame{Type: "turn.ended", SessionID: "s1", AgentID: agentID, TurnID: "new"})
			if cache := serviceCacheSnapshot(service, "s1"); len(cache.tasks) != 0 {
				t.Fatalf("current turn left foreground tasks: %+v", cache.tasks)
			}
		})
	}
}

func TestTaskFramesKeepKnownDetachedWhenAnUpdateOmitsIt(t *testing.T) {
	service, _ := newAutomationTestService(t, automationTestSessionHandler(t, nativeTestSession("s1", 0, nil), nil, nil, nil, nil))
	service.ensureSessionCache("s1")
	var cursor int64
	for _, raw := range []string{
		`{"type":"task","session_id":"s1","task_id":"shell","status":"running","detached":false}`,
		`{"type":"task","session_id":"s1","task_id":"shell","status":"running"}`,
		`{"type":"task.list","session_id":"s1","tasks":[{"task_id":"shell","status":"running"}]}`,
	} {
		var frame NativeFrame
		if err := json.Unmarshal([]byte(raw), &frame); err != nil {
			t.Fatal(err)
		}
		frame.Raw = json.RawMessage(raw)
		service.applyFrame(frame)
		cache := serviceCacheSnapshot(service, "s1")
		if task := cache.tasks["shell"]; task.Detached == nil || *task.Detached || activeTask(task) {
			t.Fatalf("frame %s lost foreground status: %+v", raw, task)
		}
		page := service.bus.Poll(context.Background(), cursor, []string{"activity"}, 0)
		cursor = page.Next
		if len(page.Events) != 1 {
			t.Fatalf("foreground activity for %s: %+v", raw, page.Events)
		}
		wire, err := json.Marshal(page.Events[0].Value)
		if err != nil || !strings.Contains(string(wire), `"detached":false`) {
			t.Fatalf("foreground activity for %s: %s, err = %v", raw, wire, err)
		}
	}
}

func TestTaskDetachedPresenceAndOrderingSurviveProtocolProjection(t *testing.T) {
	foregroundRaw := json.RawMessage(`{"type":"task","session_id":"s1","task_id":"foreground","kind":"shell","status":"running","detached":false,"description":"quick command","started_at":"2026-12-06T12:00:03Z"}`)
	var foregroundFrame NativeFrame
	if err := json.Unmarshal(foregroundRaw, &foregroundFrame); err != nil {
		t.Fatal(err)
	}
	foregroundFrame.Raw = foregroundRaw
	foreground := foregroundFrame.AsTask()
	if foreground.Detached == nil || *foreground.Detached || activeTask(foreground) {
		t.Fatalf("explicit foreground task = %+v", foreground)
	}
	legacy := NativeTask{TaskID: "legacy", Status: "running"}
	if legacy.Detached != nil || !activeTask(legacy) {
		t.Fatalf("legacy task lost its background semantics: %+v", legacy)
	}
	wire, err := json.Marshal(foreground)
	if err != nil || !strings.Contains(string(wire), `"detached":false`) {
		t.Fatalf("foreground wire = %s, err = %v", wire, err)
	}
	activity := activityForFrame(foregroundFrame)
	if detached, present := activity.Payload["detached"]; !present || detached != false {
		t.Fatalf("foreground activity = %+v", activity)
	}
	if _, present := activityForFrame(NativeFrame{Type: "task", SessionID: "s1", TaskID: "legacy", NativeInteraction: NativeInteraction{Status: "running"}}).Payload["detached"]; present {
		t.Fatal("legacy task must not acquire an explicit detached value")
	}
	tasks := sortedTasks(map[string]NativeTask{
		"z-new": {TaskID: "z-new", Status: "running", StartedAt: "2026-12-06T12:00:03Z"},
		"a-old": {TaskID: "a-old", Status: "running", StartedAt: "2026-12-06T12:00:01Z"},
		"ended": {TaskID: "ended", Status: "ended", StartedAt: "2026-12-06T11:00:00Z"},
	})
	if got := []string{tasks[0].TaskID, tasks[1].TaskID, tasks[2].TaskID}; !reflect.DeepEqual(got, []string{"a-old", "z-new", "ended"}) {
		t.Fatalf("task ordering = %v", got)
	}
}

func TestLegacyTaskSnapshotKeepsKnownForegroundStatus(t *testing.T) {
	service, _ := newAutomationTestService(t, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/api/v1/sessions/s1/tasks" {
			http.NotFound(w, r)
			return
		}
		writeNativeTestEnvelope(w, map[string]any{"items": []NativeTask{
			{TaskID: "shell", Status: "running"},
			{TaskID: "legacy", Status: "running"},
		}})
	}))
	service.ensureSessionCache("s1")
	service.applyFrame(NativeFrame{Type: "task", SessionID: "s1", TaskID: "shell", Detached: boolPtr(false), NativeInteraction: NativeInteraction{Status: "running"}})
	result, err := service.sessionTasks(context.Background(), "s1", "")
	if err != nil {
		t.Fatal(err)
	}
	tasks := result["tasks"].([]NativeTask)
	if len(tasks) != 2 || tasks[0].TaskID != "legacy" || tasks[0].Detached != nil ||
		tasks[1].TaskID != "shell" || tasks[1].Detached == nil || *tasks[1].Detached {
		t.Fatalf("legacy fallback lost task classification: %+v", tasks)
	}
}

func TestSessionTasksDoesNotTreatRemovedLegacyEndpointAsEmpty(t *testing.T) {
	var requests atomic.Int32
	service, _ := newAutomationTestService(t, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/api/v1/sessions/s1/tasks" {
			requests.Add(1)
			http.NotFound(w, r)
			return
		}
		writeNativeTestEnvelope(w, map[string]any{})
	}))
	service.ensureSessionCache("s1")
	items, err := service.sessionTasks(context.Background(), "s1", "")
	if err == nil || items != nil || requests.Load() != 1 {
		t.Fatalf("incomplete tasks must remain an error, items = %+v, err = %v, requests = %d", items, err, requests.Load())
	}
	var native *NativeError
	if !errors.As(err, &native) || native.Status != http.StatusNotFound {
		t.Fatalf("legacy endpoint error = %#v", err)
	}
}

func TestEndedSessionStaysIdleAfterColdRead(t *testing.T) {
	for _, tc := range []struct{ name, status, activity string }{
		{"settled HTTP", "ended", "idle"},
		{"lagging HTTP for the same turn", "running", "turn"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			session := nativeTestSession("s1", 0, nil)
			session["activity"] = tc.activity
			service, _ := newAutomationTestService(t, automationTestSessionHandler(t, session,
				[]NativeTurn{{TurnID: "t1", Status: tc.status}}, nil, nil, nil))
			ctx := context.Background()
			if err := service.WatchSession("s1"); err != nil {
				t.Fatal(err)
			}
			for _, frame := range []NativeFrame{
				{Type: "turn.started", Turn: NativeTurn{TurnID: "t1"}},
				{Type: "agent", NativeInteraction: NativeInteraction{Status: "running"}},
				{Type: "task", TaskID: "shell", Detached: boolPtr(true), NativeInteraction: NativeInteraction{Status: "running"}},
				{Type: "turn.ended", TurnID: "t1", Turn: NativeTurn{Outcome: "completed"}},
			} {
				frame.SessionID = "s1"
				service.applyFrame(frame)
			}
			snap, _ := service.automationSnapshot("s1")
			if snap.session.Phase != "background" || !snap.session.Busy || snap.session.MainTurnActive {
				t.Fatalf("after turn end with a background task: %+v", snap.session)
			}
			service.applyFrame(NativeFrame{Type: "task.list", SessionID: "s1"})
			service.applyFrame(NativeFrame{Type: "turns.failed", SessionID: "s1", Msg: "temporary failure"})
			before, _ := service.automationSnapshot("s1")
			view, err := service.sessionView(ctx, "s1")
			if err != nil || view.Phase != "idle" || view.Session.Busy || view.Session.Status != "idle" || view.TurnsError != "" || len(view.Turns) != 1 || view.Turns[0].Status == "running" {
				t.Fatalf("cold view = %+v, err = %v", view, err)
			}
			after, _ := service.automationSnapshot("s1")
			if before.lastActivity != after.lastActivity {
				t.Fatalf("session view advanced idle clock from %v to %v", before.lastActivity, after.lastActivity)
			}
		})
	}
}

func TestSessionViewBackfillsSkeletonAfterFrame(t *testing.T) {
	for _, frame := range []NativeFrame{
		{Type: "agent", NativeInteraction: NativeInteraction{Status: "running"}},
		{Type: "turns", Turns: []NativeTurn{{TurnID: "t1", Status: "running"}}},
	} {
		t.Run(frame.Type, func(t *testing.T) {
			started, respond := make(chan struct{}), make(chan struct{})
			service, _ := newAutomationTestService(t, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				switch r.URL.Path {
				case "/api/v1/sessions/s1":
					close(started)
					select {
					case <-respond:
					case <-r.Context().Done():
						return
					}
					writeNativeTestEnvelope(w, map[string]any{"id": "s1", "title": "Title", "cwd": "/workspace", "model": "kimi/k2", "status": "idle"})
				default:
					writeNativeTestEnvelope(w, nil)
				}
			}))
			if err := service.WatchSession("s1"); err != nil {
				t.Fatal(err)
			}
			ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
			defer cancel()
			done := make(chan SessionView, 1)
			go func() {
				view, err := service.sessionView(ctx, "s1")
				if err != nil {
					t.Error(err)
				}
				done <- view
			}()
			select {
			case <-started:
			case <-ctx.Done():
				t.Fatal(ctx.Err())
			}
			frame.SessionID = "s1"
			service.applyFrame(frame)
			close(respond)
			view := <-done
			if view.Session.Title != "Title" || view.Session.CWD != "/workspace" || view.Session.Model != "kimi/k2" || view.Phase != "running" {
				t.Fatalf("cold view regressed live state or lost metadata: %+v", view)
			}
		})
	}
}

func TestUnwatchAndWatchSerializeCacheOwnership(t *testing.T) {
	for _, method := range []string{"session.unwatch", "sessions.unwatch", "releaseRef"} {
		t.Run(method, func(t *testing.T) {
			service, frames := watchService(t)
			waitSessionCondition(t, func() bool { return service.kap.connectionEpoch() != 0 })
			if method == "releaseRef" {
				if err := service.WatchSessionInternal("s1"); err != nil {
					t.Fatal(err)
				}
			} else if err := service.WatchSession("s1"); err != nil {
				t.Fatal(err)
			}
			service.applyFrame(NativeFrame{Type: "turn.started", SessionID: "s1", TurnID: "old"})
			service.kap.writeMu.Lock()
			locked := true
			defer func() {
				if locked {
					service.kap.writeMu.Unlock()
				}
			}()
			released := make(chan struct{})
			go func() {
				defer close(released)
				if method == "releaseRef" {
					service.watchOpMu.Lock()
					service.releaseRef("s1", true)
					service.watchOpMu.Unlock()
					return
				}
				if _, err := service.Action(context.Background(), method, json.RawMessage(`{"id":"s1"}`)); err != nil {
					t.Error(err)
				}
			}()
			waitSessionCondition(t, func() bool { return !service.kap.HasSessionAgentWatch("s1", "main") })
			if _, exists := service.automationSnapshot("s1"); exists {
				t.Error("last release kept the live cache while its unsubscribe was in flight")
			}
			watched := make(chan error, 1)
			go func() { watched <- service.WatchSession("s1") }()
			service.kap.writeMu.Unlock()
			locked = false
			<-released
			if err := <-watched; err != nil {
				t.Fatal(err)
			}
			service.applyFrame(NativeFrame{Type: "turn.started", SessionID: "s1", TurnID: "new", epoch: service.kap.connectionEpoch()})
			service.mu.Lock()
			cached, exists := service.cache["s1"]
			service.mu.Unlock()
			if !exists || len(cached.turns) != 1 || cached.turns[0].TurnID != "new" || !service.WatchActive("session", "s1", "main", "") {
				t.Fatalf("later subscriber lost its fresh stream: %+v, frames = %v", cached, frames.snapshot())
			}
		})
	}
}

func waitSessionCondition(t *testing.T, condition func() bool) {
	t.Helper()
	deadline := time.Now().Add(4 * time.Second)
	for !condition() {
		if time.Now().After(deadline) {
			t.Fatal("timed out waiting for session state")
		}
		time.Sleep(5 * time.Millisecond)
	}
}

func TestDisconnectInvalidatesAcknowledgedWatches(t *testing.T) {
	type incoming struct {
		conn *websocket.Conn
		data map[string]any
	}
	frames := make(chan incoming, 8)
	service, _ := newAutomationTestService(t, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == NativeAPI+"/sessions" {
			writeNativeTestEnvelope(w, map[string]any{"items": []NativeSession{{ID: "s1", Status: "idle"}}})
			return
		}
		if r.URL.Path != NativeAPI+"/ws" {
			http.NotFound(w, r)
			return
		}
		conn, err := websocket.Accept(w, r, nil)
		if err != nil {
			return
		}
		defer conn.CloseNow()
		for {
			_, body, err := conn.Read(r.Context())
			if err != nil {
				return
			}
			var data map[string]any
			if err := json.Unmarshal(body, &data); err != nil {
				return
			}
			frames <- incoming{conn, data}
		}
	}))
	ctx, cancel := context.WithTimeout(context.Background(), 8*time.Second)
	defer cancel()
	next := func() incoming {
		t.Helper()
		select {
		case frame := <-frames:
			return frame
		case <-ctx.Done():
			t.Fatal("timed out waiting for official subscription")
			return incoming{}
		}
	}
	write := func(conn *websocket.Conn, payload map[string]any) {
		t.Helper()
		body, err := json.Marshal(payload)
		if err != nil {
			t.Fatal(err)
		}
		if err = conn.Write(ctx, websocket.MessageText, body); err != nil {
			t.Fatal(err)
		}
	}
	ack := func(frame incoming) {
		write(frame.conn, map[string]any{"type": "response", "request_id": frame.data["request_id"], "code": 0})
	}
	waitSessionCondition(t, func() bool { return service.kap.connectionEpoch() != 0 })
	oldEpoch := service.kap.connectionEpoch()
	for _, kind := range []string{"session", "task"} {
		watched := make(chan error, 1)
		go func() {
			if kind == "session" {
				watched <- service.WatchSession("s1")
			} else {
				_, err := service.WatchTask(ctx, "s1", "main", "t1", nil, nil)
				watched <- err
			}
		}()
		frame := next()
		if service.WatchActive(kind, "s1", "main", "t1") {
			t.Fatalf("%s watch reported active before ACK", kind)
		}
		ack(frame)
		if err := <-watched; err != nil || !service.WatchActive(kind, "s1", "main", "t1") {
			t.Fatalf("%s watch inactive after ACK, err = %v", kind, err)
		}
		if kind == "task" {
			write(frame.conn, map[string]any{"type": "agent", "session_id": "s1", "status": "running"})
			write(frame.conn, map[string]any{"type": "task.list", "session_id": "s1", "tasks": []NativeTask{{TaskID: "t1", Status: "running"}}})
			waitSessionCondition(t, func() bool {
				service.mu.Lock()
				defer service.mu.Unlock()
				cached := service.cache["s1"]
				return cached.session.Phase == "running" && cached.tasksKnown["main"] && cached.liveEpoch == oldEpoch
			})
			_ = frame.conn.CloseNow()
		}
	}
	waitSessionCondition(t, func() bool {
		service.mu.Lock()
		defer service.mu.Unlock()
		cached := service.cache["s1"]
		return cached.session.Phase == "idle" && cached.agent == nil && len(cached.tasks) == 0 && len(cached.tasksKnown) == 0
	})
	for _, kind := range []string{"session", "task"} {
		frame := next()
		if service.WatchActive(kind, "s1", "main", "t1") || service.WatchGen(kind, "s1", "main", "t1") == 0 {
			t.Fatalf("%s watch must be desired but inactive until replay ACK", kind)
		}
		ack(frame)
		waitSessionCondition(t, func() bool { return service.WatchActive(kind, "s1", "main", "t1") })
		if kind == "task" {
			write(frame.conn, map[string]any{"type": "agent", "session_id": "s1", "status": "running"})
		}
	}
	waitSessionCondition(t, func() bool {
		snap, _ := service.automationSnapshot("s1")
		return snap.session.Phase == "running"
	})
	listing, err := service.Action(ctx, "sessions.list", nil)
	if err != nil || listing.(map[string]any)["items"].([]NativeSession)[0].Phase != "running" {
		t.Fatalf("session list lost the acknowledged live phase: %v, err = %v", listing, err)
	}
	service.invalidateConnection(oldEpoch)
	if snap, _ := service.automationSnapshot("s1"); snap.session.Phase != "running" {
		t.Fatal("invalidation for an old connection cleared a newer frame")
	}
}

func TestSessionTasksRequiresCompleteAgentSnapshots(t *testing.T) {
	for _, tc := range []struct {
		name           string
		frames         []NativeFrame
		status         int
		want, requests int
	}{
		{name: "unknown reports upstream failure", status: http.StatusBadGateway, want: -1, requests: 1},
		{name: "known empty", frames: []NativeFrame{{Type: "task.list"}}},
		{name: "task delta is not complete", frames: []NativeFrame{{Type: "task", TaskID: "stale-task", NativeInteraction: NativeInteraction{Status: "running"}}}, want: 1, requests: 1},
		{name: "subagent list does not cover main", frames: []NativeFrame{{Type: "task.list", AgentID: "sub"}}, want: 0, requests: 1},
		{name: "main list does not cover watched subagent", frames: []NativeFrame{{Type: "task.list", AgentID: "main"}}, want: 1, requests: 1},
		{name: "both agents known empty", frames: []NativeFrame{{Type: "task.list"}, {Type: "task.list", AgentID: "sub"}}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			var calls atomic.Int32
			service, _ := newAutomationTestService(t, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if r.URL.Path != "/api/v1/sessions/s1/tasks" {
					http.NotFound(w, r)
					return
				}
				calls.Add(1)
				if tc.status != 0 {
					http.Error(w, "upstream unavailable", tc.status)
					return
				}
				writeNativeTestEnvelope(w, map[string]any{"items": []NativeTask{{TaskID: "http-task", AgentID: "sub", Status: "running"}, {TaskID: "done", Status: "ended"}}})
			}))
			if tc.name == "main list does not cover watched subagent" || tc.name == "both agents known empty" {
				if err := service.WatchSessionAgents("s1", []string{"main", "sub"}); err != nil {
					t.Fatal(err)
				}
			} else {
				service.ensureSessionCache("s1")
			}
			for _, frame := range tc.frames {
				frame.SessionID = "s1"
				service.applyFrame(frame)
			}
			items, err := service.sessionTasks(context.Background(), "s1", "running")
			if tc.want == -1 && err == nil || tc.want >= 0 && (err != nil || items["total"] != tc.want) || calls.Load() != int32(tc.requests) {
				t.Fatalf("tasks = %v, err = %v, HTTP requests = %d", items, err, calls.Load())
			}
		})
	}
}

func TestAutomationUsesReconciledApprovals(t *testing.T) {
	for _, tc := range []struct {
		status  string
		pending bool
	}{{"pending", true}, {"ended", false}, {"new turn after ended approval", false}} {
		t.Run(tc.status, func(t *testing.T) {
			item := NativeItem{Type: "tool_call", ItemID: "a1", InteractionID: "ix", Name: "shell", Stage: "awaiting_approval"}
			turns := []NativeTurn{{TurnID: "t1", Items: []NativeItem{item}}}
			session := nativeTestSession("s1", 0, nil)
			session["pending_interaction"] = "approval"
			service, _ := newAutomationTestService(t, automationTestSessionHandler(t, session, turns, nil, nil, nil))
			if _, err := service.sessionView(context.Background(), "s1"); err != nil {
				t.Fatal(err)
			}
			status := tc.status
			if status != "pending" {
				status = "ended"
			}
			service.applyFrame(NativeFrame{Type: "interaction", SessionID: "s1", TurnID: "t1", NativeInteraction: NativeInteraction{ID: "ix", Kind: "approval", Status: status}})
			snapshot, _ := service.automationSnapshot("s1")
			view := sessionViewFromCache(serviceCacheSnapshot(service, "s1"))
			schedulerPending := tc.pending
			if tc.status == "new turn after ended approval" {
				item.InteractionID = "new-ix"
				turns[0] = NativeTurn{TurnID: "t2", Items: []NativeItem{item}}
				schedulerPending = true
			}
			executor := SchedulerExecutor{service: service}
			scheduledTurns, err := executor.GetSessionTurns(context.Background(), "s1", 20)
			if pendingNativeInteraction(snapshot) != tc.pending || (len(view.Approvals) > 0) != tc.pending || (view.Phase == "awaiting_approval") != tc.pending || err != nil || len(scheduledTurns) != 1 || scheduledTurns[0].HasApproval != schedulerPending {
				t.Fatalf("snapshot = %+v, view = %+v, scheduler = %+v, err = %v", snapshot, view, scheduledTurns, err)
			}
		})
	}
}

func serviceCacheSnapshot(s *NativeService, id string) cachedSession {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.cache[id]
}

func TestCompactionTerminalEventCanPrecedeHTTPAck(t *testing.T) {
	for _, tc := range []struct {
		terminal string
		failHTTP bool
	}{{"completed", false}, {"cancelled", false}, {"blocked", false}, {"completed", true}} {
		t.Run(fmt.Sprintf("%s HTTPError=%t", tc.terminal, tc.failHTTP), func(t *testing.T) {
			limit := int64(1000)
			session := nativeTestSession("s1", 800, &limit)
			fallback := automationTestSessionHandler(t, session, nil, nil, nil, nil)
			var service *NativeService
			posts := make(chan struct{}, 1)
			service, _ = newAutomationTestService(t, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if r.URL.Path != "/api/v1/sessions/s1:compact" {
					fallback.ServeHTTP(w, r)
					return
				}
				posts <- struct{}{}
				service.applyFrame(NativeFrame{Type: "compaction." + tc.terminal, SessionID: "s1"})
				if tc.failHTTP {
					http.Error(w, "connection reported an error", http.StatusBadGateway)
					return
				}
				writeNativeTestEnvelope(w, nil)
			}))
			service.cancel()
			service.wg.Wait()
			ctx := context.Background()
			if _, err := service.sessionView(ctx, "s1"); err != nil {
				t.Fatal(err)
			}
			settings := defaultAutomationSettings()
			settings.Compaction.Enabled = true
			if err := service.storeAutomationSettings(ctx, settings); err != nil {
				t.Fatal(err)
			}
			now := time.Date(2026, 11, 16, 1, 0, 0, 0, time.UTC)
			service.runCompaction(ctx, settings, "s1", now)
			var state string
			if err := service.db.QueryRow(`SELECT state FROM automation_intents WHERE kind='compaction' AND session_id='s1'`).Scan(&state); err != nil || state != tc.terminal || len(posts) != 1 {
				t.Fatalf("compaction = %q, HTTP requests = %d, err = %v", state, len(posts), err)
			}
			for _, event := range service.bus.Poll(ctx, 0, []string{"automation"}, 0).Events {
				if event.Value == nil {
					continue
				}
				if data, ok := event.Value.(map[string]any); ok && (data["state"] == "acknowledged" || data["state"] == "failed") {
					t.Fatalf("terminal result was followed by a misleading receipt: %+v", data)
				}
			}
		})
	}
}

func TestTurnEndActivityUsesOfficialReason(t *testing.T) {
	for _, tc := range []struct {
		name, agent, outcome, reason, status, want string
		err                                        *NativeTurnError
	}{
		{name: "manual cancel overrides generic interrupt", outcome: "interrupted", reason: "cancelled", want: "cancelled", err: &NativeTurnError{Code: "agent.abort"}},
		{name: "interruption", outcome: "interrupted", want: "interrupted"},
		{name: "failure from outcome", outcome: "failed", want: "failed"},
		{name: "legacy error", err: &NativeTurnError{Code: "provider.failure"}, want: "failed"},
		{name: "legacy status", status: "aborted", want: "cancelled"},
		{name: "completed", status: "ended", want: "completed"},
		{name: "subagent cancelled", agent: "sub", reason: "cancelled", want: "cancelled"},
		{name: "subagent interrupted", agent: "sub", outcome: "interrupted", want: "interrupted"},
		{name: "subagent failed", agent: "sub", outcome: "failed", want: "failed", err: &NativeTurnError{Code: "tool.fail"}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			frame := NativeFrame{Type: "turn.ended", SessionID: "s1", AgentID: tc.agent, Turn: NativeTurn{TurnID: "nested", Status: tc.status, Outcome: tc.outcome, EndReason: tc.reason, Error: tc.err}}
			event := activityForFrame(frame)
			wantType := "turn.ended"
			if tc.agent != "" {
				if tc.want == "failed" {
					wantType = "subagent.failed"
				} else {
					wantType = "subagent.completed"
				}
			}
			if event == nil || event.TurnID != "nested" || event.Type != wantType || event.Payload["state"] != tc.want {
				t.Fatalf("activity = %+v", event)
			}
			_, hasError := event.Payload["errorCode"]
			if hasError != (tc.want == "failed" && tc.err != nil) {
				t.Fatalf("unexpected error code in activity: %+v", event)
			}
		})
	}
}

func TestInterruptedSessionColdReadAndRecoveryLastActivity(t *testing.T) {
	session, err := mapNativeSession(json.RawMessage(`{"id":"s-stop","activity":"idle","last_turn_outcome":"interrupted"}`))
	if err != nil {
		t.Fatal(err)
	}
	if session.LastTurnReason != "cancelled" || session.Phase != "idle" {
		t.Fatalf("interrupted cold session = %+v, want LastTurnReason=cancelled Phase=idle", session)
	}
	cache := cachedSession{
		session: session,
		turns:   []NativeTurn{{TurnID: "t1", Status: "ended", Outcome: "interrupted"}},
	}
	reduceSessionState(&cache)
	if cache.session.Phase != "idle" {
		t.Fatalf("interrupted turn cache phase = %q, want idle", cache.session.Phase)
	}

	noTS := nativeTestSession("s-no-ts", 0, nil)
	delete(noTS, "updated_at")
	noTS["activity"] = "idle"
	noTS["last_turn_outcome"] = "interrupted"
	service, _ := newAutomationTestService(t, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/api/v1/sessions":
			writeNativeTestEnvelope(w, map[string]any{"items": []any{noTS}})
		case "/api/v1/sessions/s-no-ts":
			writeNativeTestEnvelope(w, noTS)
		case "/api/v1/sessions/s-no-ts/agents/main/turns":
			writeNativeTestEnvelope(w, map[string]any{"items": []NativeTurn{{TurnID: "t1", Status: "ended", Outcome: "interrupted"}}})
		default:
			writeNativeTestEnvelope(w, map[string]any{"items": []any{}})
		}
	}))
	service.discoverRateLimitedSessions(context.Background(), true)
	service.mu.Lock()
	cached, ok := service.cache["s-no-ts"]
	service.mu.Unlock()
	if !ok {
		t.Fatal("expected s-no-ts to be cached by recovery cold read")
	}
	if cached.lastActivity.IsZero() {
		t.Fatal("expected recovery cold read without updated_at to initialize non-zero lastActivity")
	}
	if cached.session.Phase != "idle" {
		t.Fatalf("cached interrupted session phase = %q, want idle", cached.session.Phase)
	}
}

func TestUnheldSessionCacheRetention(t *testing.T) {
	for _, mode := range []string{"TTL", "LRU", "list removal"} {
		t.Run(mode, func(t *testing.T) {
			now := time.Now().UTC()
			s := &NativeService{cache: map[string]cachedSession{}, sessionViewSeq: map[string]uint64{},
				watchRefs: map[string]int{"held": 1}, sessionReads: map[string]int{"reading": 1}}
			for _, id := range []string{"held", "reading", "old", "recent"} {
				s.cache[id] = cachedSession{session: NativeSession{ID: id}, lastAccess: now.Add(-time.Minute)}
				s.sessionViewSeq[id] = 1
			}
			var listed map[string]bool
			switch mode {
			case "TTL":
				s.cache["old"] = cachedSession{lastAccess: now.Add(-unheldSessionTTL)}
			case "LRU":
				s.cache["old"] = cachedSession{lastAccess: now.Add(-2 * time.Minute)}
				for i := 0; i < unheldSessionLimit-1; i++ {
					s.cache[fmt.Sprintf("entry-%d", i)] = cachedSession{lastAccess: now}
				}
			case "list removal":
				listed = map[string]bool{"recent": true}
			}
			s.watchMu.Lock()
			s.mu.Lock()
			s.pruneSessionCacheLocked(now, listed)
			s.mu.Unlock()
			s.watchMu.Unlock()
			if _, ok := s.cache["old"]; ok || s.sessionViewSeq["old"] != 0 {
				t.Fatal("evicted entry or its read sequence survived")
			}
			for _, id := range []string{"held", "reading", "recent"} {
				if _, ok := s.cache[id]; !ok {
					t.Fatalf("eligible cache %q was removed", id)
				}
			}
		})
	}
}
