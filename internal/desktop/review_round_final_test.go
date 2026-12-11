package desktop

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"enhancedkimi/internal/storage"
)

// TestReplyOutcomeUnknownAfterSend is the Medium finding regression: a POST
// that reached the official service but whose answer never came back before
// the pass deadline must answer 504 APPROVAL_OUTCOME_UNKNOWN — never the 409
// "submission refused" that would claim the server did not accept it.
func TestReplyOutcomeUnknownAfterSend(t *testing.T) {
	var posts atomic.Int32
	handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodPost && strings.Contains(r.URL.Path, "/interactions/") {
			posts.Add(1)
			// Hold the response open far past the approval deadline.
			select {
			case <-r.Context().Done():
			case <-time.After(5 * time.Second):
			}
			writeNativeTestEnvelope(w, map[string]any{})
			return
		}
		writeNativeTestEnvelope(w, map[string]any{})
	})
	server := httptest.NewServer(handler)
	t.Cleanup(server.Close)
	kap := NewKAPClient("")
	kap.base, kap.token = server.URL, "synthetic"
	db, err := storage.Open(filepath.Join(t.TempDir(), "approval-unknown.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	service, err := NewNativeService(db, kap, t.TempDir(), func() bool { return false })
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { service.Close() })

	payload, _ := json.Marshal(map[string]any{
		"id":            "s1",
		"interactionId": "inter-unknown",
		"value":         "approved",
		// A generous window: the pre-send check must pass, the POST must reach
		// the server, and only the 5s server hold must overrun the deadline.
		"expiresAt": time.Now().Add(400 * time.Millisecond).UTC().Format(time.RFC3339Nano),
	})
	_, err = service.Action(context.Background(), "session.reply", payload)
	var nativeErr *NativeError
	if !errors_As(err, &nativeErr) || nativeErr.Code != "APPROVAL_OUTCOME_UNKNOWN" || nativeErr.Status != http.StatusGatewayTimeout {
		t.Fatalf("expected 504 APPROVAL_OUTCOME_UNKNOWN after the POST reached the server, got %v", err)
	}
	if posts.Load() != 1 {
		t.Fatalf("expected exactly 1 POST, got %d", posts.Load())
	}
}

// errors_As avoids importing errors twice under different names in this file's
// helper set; it is errors.As verbatim.
func errors_As(err error, target any) bool {
	if err == nil {
		return false
	}
	if nativeErr, ok := target.(**NativeError); ok {
		var current error = err
		for current != nil {
			if ne, isNative := current.(*NativeError); isNative {
				*nativeErr = ne
				return true
			}
			unwrapper, canUnwrap := current.(interface{ Unwrap() error })
			if !canUnwrap {
				return false
			}
			current = unwrapper.Unwrap()
		}
		return false
	}
	return false
}

// TestReplyParentTimeoutIsNotApprovalExpired proves a caller-side timeout —
// no expiresAt at all — surfaces as the ordinary cancellation, not as an
// approval expiry the caller never set.
func TestReplyParentTimeoutIsNotApprovalExpired(t *testing.T) {
	handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodPost && strings.Contains(r.URL.Path, "/interactions/") {
			select {
			case <-r.Context().Done():
			case <-time.After(3 * time.Second):
			}
			writeNativeTestEnvelope(w, map[string]any{})
			return
		}
		writeNativeTestEnvelope(w, map[string]any{})
	})
	server := httptest.NewServer(handler)
	t.Cleanup(server.Close)
	kap := NewKAPClient("")
	kap.base, kap.token = server.URL, "synthetic"
	db, err := storage.Open(filepath.Join(t.TempDir(), "approval-parent.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	service, err := NewNativeService(db, kap, t.TempDir(), func() bool { return false })
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { service.Close() })

	ctx, cancel := context.WithTimeout(context.Background(), 300*time.Millisecond)
	defer cancel()
	payload, _ := json.Marshal(map[string]any{
		"id":            "s1",
		"interactionId": "inter-parent",
		"value":         "approved",
	})
	_, err = service.Action(ctx, "session.reply", payload)
	var nativeErr *NativeError
	if errors_As(err, &nativeErr) && nativeErr.Code == "APPROVAL_EXPIRED" {
		t.Fatalf("a parent timeout must not be reported as APPROVAL_EXPIRED: %v", err)
	}
	if err == nil {
		t.Fatal("the parent timeout must still fail the call")
	}
}

// TestSessionsSendPassthroughTurnIdentity is the agent-385 Medium 1 fix: the
// turn/prompt/request identifiers the official send answer carries must
// survive the hop instead of being dropped.
func TestSessionsSendPassthroughTurnIdentity(t *testing.T) {
	session := nativeTestSession("s1", 0, nil)
	handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodPost && strings.HasSuffix(r.URL.Path, "/prompts") {
			writeNativeTestEnvelope(w, map[string]any{
				"turn_id": "turn-abc", "promptId": "prompt-xyz", "request_id": "req-1", "id": "prompt-xyz",
			})
			return
		}
		if r.URL.Path == "/api/v1/sessions/s1" {
			writeNativeTestEnvelope(w, session)
			return
		}
		writeNativeTestEnvelope(w, map[string]any{})
	})
	server := httptest.NewServer(handler)
	t.Cleanup(server.Close)
	kap := NewKAPClient("")
	kap.base, kap.token = server.URL, "synthetic"
	db, err := storage.Open(filepath.Join(t.TempDir(), "send-identity.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	service, err := NewNativeService(db, kap, t.TempDir(), func() bool { return false })
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { service.Close() })

	payload, _ := json.Marshal(map[string]any{"id": "s1", "text": "hello"})
	raw, err := service.Action(context.Background(), "sessions.send", payload)
	if err != nil {
		t.Fatalf("sessions.send: %v", err)
	}
	res, _ := raw.(map[string]any)
	if res["sessionId"] != "s1" {
		t.Fatalf("sessionId missing: %#v", res)
	}
	if res["turnId"] != "turn-abc" || res["promptId"] != "prompt-xyz" || res["requestId"] != "req-1" {
		t.Fatalf("identities not passed through: %#v", res)
	}
}

// TestRecoveryResumedCarriesEventIdentity proves recovery.resumed payloads
// carry a unique eventId and an RFC3339Nano timestamp so independent events
// never collapse into one dedupe key.
func TestRecoveryResumedCarriesEventIdentity(t *testing.T) {
	eventID, at := newEventIdentity()
	if eventID == "" || !strings.HasPrefix(eventID, "evt-") {
		t.Fatalf("eventId missing or wrong shape: %q", eventID)
	}
	if _, err := time.Parse(time.RFC3339Nano, at); err != nil {
		t.Fatalf("at not RFC3339Nano: %q (%v)", at, err)
	}
	secondID, _ := newEventIdentity()
	if secondID == eventID {
		t.Fatalf("two publishes shared one eventId: %q", eventID)
	}
}

// TestRecoveryGetForceWaitsForRunningSweep proves a forced recovery.get that
// lands while a sweep is running waits for it and, because that sweep started
// before the request, still triggers exactly one follow-up sweep — the merge
// that keeps a mid-sweep 429 from being missed.
func TestRecoveryGetForceWaitsForRunningSweep(t *testing.T) {
	ctx := context.Background()
	var listReads atomic.Int32
	session := nativeTestSession("s1", 0, nil)
	session["last_turn_reason"] = "failed"
	turns := []NativeTurn{{TurnID: "turn-force-2", Error: &NativeTurnError{StatusCode: http.StatusTooManyRequests, Code: "rate_limited"}}}
	fallback := automationTestSessionHandler(t, session, turns, nil, nil, func(string, map[string]any) {})
	handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/api/v1/sessions" {
			listReads.Add(1)
		}
		fallback.ServeHTTP(w, r)
	})
	service, _ := newAutomationTestService(t, handler)

	// Hold a fake "sweep running" state with a startedAt before the request.
	stale := &recoveryDiscoveryState{startedAt: time.Now().Add(-time.Second), done: make(chan struct{})}
	service.mu.Lock()
	service.recoveryDiscovery = stale
	service.mu.Unlock()
	close(stale.done) // the running sweep is about to finish

	payload, _ := json.Marshal(map[string]any{"force": true})
	if _, err := service.Action(ctx, "recovery.get", payload); err != nil {
		t.Fatalf("forced recovery.get: %v", err)
	}
	// The stale sweep itself never read the list; the follow-up sweep must
	// have run and read it at least once.
	if listReads.Load() == 0 {
		t.Fatal("forced recovery.get did not run the follow-up sweep after joining a stale sweep")
	}
	service.mu.Lock()
	running := service.recoveryDiscovery
	service.mu.Unlock()
	if running != nil {
		t.Fatal("discovery state not released after the follow-up sweep")
	}
}

// TestSessionViewDropsStaleCachedInteractions is the agent-395 fix: a fresh
// read that reports no pending interaction must clear the cached interaction
// map instead of resurrecting an approval decided elsewhere.
func TestSessionViewDropsStaleCachedInteractions(t *testing.T) {
	session := nativeTestSession("s1", 0, nil)
	handler := automationTestSessionHandler(t, session, nil, nil, nil, nil)
	service, _ := newAutomationTestService(t, handler)
	ctx := context.Background()

	service.mu.Lock()
	service.cache["s1"] = cachedSession{
		session:      NativeSession{ID: "s1", PendingInteraction: "approval"},
		turns:        []NativeTurn{},
		interactions: map[string]NativeInteraction{"inter-1": {ID: "inter-1", Kind: "approval", Status: "pending"}},
		revision:     3,
		lastActivity: time.Now().Add(-time.Hour),
	}
	service.mu.Unlock()

	view, err := service.sessionView(ctx, "s1")
	if err != nil {
		t.Fatalf("sessionView: %v", err)
	}
	if len(view.Approvals) != 0 {
		t.Fatalf("stale approval resurrected: %#v", view.Approvals)
	}
	service.mu.Lock()
	_, hasCached := service.cache["s1"].interactions["inter-1"]
	service.mu.Unlock()
	if hasCached {
		t.Fatal("cached interaction map was not cleared on a no-pending read")
	}
}

// TestConfigSaveExpectedDefaultModelConflict is the agent-395 concurrency fix:
// a save carrying expectedDefaultModel that no longer matches the current
// default is refused with 409 CONFIG_CONFLICT instead of overwriting.
func TestConfigSaveExpectedDefaultModelConflict(t *testing.T) {
	current := `{"secondary_model":{"defaultModel":"model-b"}}`
	newService := func(t *testing.T, onPost func()) *NativeService {
		t.Helper()
		handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			switch {
			case r.Method == http.MethodGet && r.URL.Path == "/api/v1/config":
				writeNativeTestEnvelope(w, json.RawMessage(current))
			case r.Method == http.MethodPost && r.URL.Path == "/api/v1/config":
				if onPost != nil {
					onPost()
				}
				writeNativeTestEnvelope(w, map[string]any{})
			default:
				writeNativeTestEnvelope(w, map[string]any{})
			}
		})
		server := httptest.NewServer(handler)
		t.Cleanup(server.Close)
		kap := NewKAPClient("")
		kap.base, kap.token = server.URL, "synthetic"
		db, err := storage.Open(filepath.Join(t.TempDir(), "config-conflict.db"))
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { db.Close() })
		service, err := NewNativeService(db, kap, t.TempDir(), func() bool { return false })
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { service.Close() })
		return service
	}

	t.Run("conflict", func(t *testing.T) {
		var posts atomic.Int32
		service := newService(t, func() { posts.Add(1) })
		payload, _ := json.Marshal(map[string]any{
			"patch":                map[string]any{"secondary_model": map[string]any{"defaultModel": "model-b"}},
			"expectedDefaultModel": "model-a",
		})
		_, err := service.Action(context.Background(), "config.save", payload)
		var nativeErr *NativeError
		if !errors_As(err, &nativeErr) || nativeErr.Code != "CONFIG_CONFLICT" || nativeErr.Status != http.StatusConflict {
			t.Fatalf("expected 409 CONFIG_CONFLICT, got %v", err)
		}
		if posts.Load() != 0 {
			t.Fatalf("conflicting save still reached the POST: %d", posts.Load())
		}
	})

	t.Run("matching", func(t *testing.T) {
		var posts atomic.Int32
		service := newService(t, func() { posts.Add(1) })
		matching, _ := json.Marshal(map[string]any{
			"patch":                map[string]any{"secondary_model": map[string]any{"defaultModel": "model-b"}},
			"expectedDefaultModel": "model-b",
		})
		if _, err := service.Action(context.Background(), "config.save", matching); err != nil {
			t.Fatalf("matching expectedDefaultModel rejected: %v", err)
		}
		if posts.Load() != 1 {
			t.Fatalf("matching save must POST exactly once, got %d", posts.Load())
		}
	})

	t.Run("root_default_model_takes_precedence_over_secondary", func(t *testing.T) {
		var posts atomic.Int32
		saved := `{"default_model":"root-a","secondary_model":{"defaultModel":"sub-z"}}`
		handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			switch {
			case r.Method == http.MethodGet && r.URL.Path == "/api/v1/config":
				writeNativeTestEnvelope(w, json.RawMessage(saved))
			case r.Method == http.MethodPost && r.URL.Path == "/api/v1/config":
				posts.Add(1)
				writeNativeTestEnvelope(w, json.RawMessage(`{"default_model":"root-b"}`))
			default:
				writeNativeTestEnvelope(w, map[string]any{})
			}
		})
		server := httptest.NewServer(handler)
		t.Cleanup(server.Close)
		kap := NewKAPClient("")
		kap.base, kap.token = server.URL, "synthetic"
		db, err := storage.Open(filepath.Join(t.TempDir(), "config-root.db"))
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { db.Close() })
		service, err := NewNativeService(db, kap, t.TempDir(), func() bool { return false })
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { service.Close() })

		matchingRoot, _ := json.Marshal(map[string]any{
			"patch":                map[string]any{"default_model": "root-b"},
			"expectedDefaultModel": "root-a",
		})
		if _, err := service.Action(context.Background(), "config.save", matchingRoot); err != nil {
			t.Fatalf("root default_model match rejected despite secondary_model: %v", err)
		}
		if posts.Load() != 1 {
			t.Fatalf("expected 1 POST, got %d", posts.Load())
		}
	})
}

func TestSessionViewSuppressesStaleTurnApprovalAndPreservesLiveFrame(t *testing.T) {
	readStarted := make(chan struct{})
	releaseRead := make(chan struct{})
	handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.Method == http.MethodGet && r.URL.Path == "/api/v1/sessions/s-stale":
			writeNativeTestEnvelope(w, map[string]any{"id": "s-stale", "title": "Stale", "pending_interaction": "none"})
		case r.Method == http.MethodGet && r.URL.Path == "/api/v1/sessions/s-stale/turns":
			writeNativeTestEnvelope(w, map[string]any{"items": []map[string]any{
				{
					"turn_id": "t1",
					"status":  "ended",
					"items": []map[string]any{
						{"type": "tool_call", "item_id": "tc1", "interaction_id": "ix-old", "name": "shell", "stage": "awaiting_approval", "status": "running", "input": `{"command":"ls"}`},
					},
				},
			}})
		case r.Method == http.MethodGet && r.URL.Path == "/api/v1/sessions/s-race":
			close(readStarted)
			<-releaseRead
			writeNativeTestEnvelope(w, map[string]any{"id": "s-race", "title": "Race", "pending_interaction": "none"})
		case r.Method == http.MethodGet && r.URL.Path == "/api/v1/sessions/s-race/turns":
			writeNativeTestEnvelope(w, map[string]any{"items": []any{}})
		default:
			writeNativeTestEnvelope(w, map[string]any{})
		}
	})
	server := httptest.NewServer(handler)
	t.Cleanup(server.Close)
	kap := NewKAPClient("")
	kap.base, kap.token = server.URL, "synthetic"
	db, err := storage.Open(filepath.Join(t.TempDir(), "view-race.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	service, err := NewNativeService(db, kap, t.TempDir(), func() bool { return false })
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { service.Close() })

	// 1. Authoritative pending_interaction=none suppresses stale awaiting_approval turn items.
	view, err := service.sessionView(context.Background(), "s-stale")
	if err != nil {
		t.Fatal(err)
	}
	if len(view.Approvals) != 0 {
		t.Fatalf("stale awaiting_approval turn item resurrected when pending_interaction=none: %#v", view.Approvals)
	}

	// 2. A live approval arriving while sessionView is in flight is not erased.
	service.watchMu.Lock()
	service.agentWatchRefs = map[string]map[string]int{"s-race": {"main": 1}}
	service.watchRefs = map[string]int{"s-race": 1}
	service.watchMu.Unlock()
	done := make(chan SessionView, 1)
	go func() {
		v, _ := service.sessionView(context.Background(), "s-race")
		done <- v
	}()
	<-readStarted
	service.mu.Lock()
	c := service.cache["s-race"]
	c.revision++
	c.session.PendingInteraction = "approval"
	liveInter := NativeInteraction{ID: "ix-live", Kind: "approval", Status: "pending"}
	liveInter.Request.ToolName = "shell"
	liveInter.Request.Action = "ls"
	c.interactions = map[string]NativeInteraction{"ix-live": liveInter}
	service.cache["s-race"] = c
	service.mu.Unlock()
	close(releaseRead)

	raced := <-done
	if len(raced.Approvals) != 1 || raced.Approvals[0].ID != "ix-live" {
		t.Fatalf("live approval arrived mid-read was wiped: %#v", raced.Approvals)
	}
}

func TestAgentPoolSetClearTimeoutAndMaxSteps(t *testing.T) {
	store := newAgentConfigStoreState(`{
		"default_model": "main/primary",
		"secondary_model": {
			"default_model": "prov/a",
			"models": {"prov/a": "Alpha"}
		},
		"subagent": {"timeout_ms": 1800000},
		"loop_control": {"max_steps_per_turn": 50}
	}`)
	store.kapSubagentDefault = true
	svc := newAgentPoolTestService(t, store)

	initialTOML := "default_model = \"main/primary\"\n\n[secondary_model]\ndefault_model = \"prov/a\"\n\n[secondary_model.models]\n\"prov/a\" = \"Alpha\"\n\n[subagent]\ntimeout_ms = 1800000\n\n[loop_control]\nmax_steps_per_turn = 50\n"
	if err := os.WriteFile(store.configPath, []byte(initialTOML), 0o600); err != nil {
		t.Fatal(err)
	}
	store.mu.Lock()
	store.lastTOML = []byte(initialTOML)
	store.mu.Unlock()

	snap := mustAction(t, svc, "agents.pool.get", `{}`)
	res := mustAction(t, svc, "agents.pool.set", fmt.Sprintf(`{
		"revision": %q,
		"clearPool": true,
		"entries": [],
		"clearTimeout": true,
		"clearMaxSteps": true
	}`, snap["revision"].(string)))

	if got, _ := res["timeoutMinutes"].(float64); got != 0 {
		t.Fatalf("timeoutMinutes after clearTimeout = %v, want 0", got)
	}
	if got, _ := res["maxStepsPerTurn"].(float64); got != 0 {
		t.Fatalf("maxStepsPerTurn after clearMaxSteps = %v, want 0", got)
	}
	rawDisk, err := os.ReadFile(store.configPath)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(rawDisk), "timeout_ms") || strings.Contains(string(rawDisk), "max_steps_per_turn") {
		t.Fatalf("config.toml still contains cleared timeout/maxSteps:\n%s", rawDisk)
	}
}

func TestAgentPoolClearMaxStepsAliasAndTimeoutMsPrecision(t *testing.T) {
	// 1. max_steps_per_run alias only -> clearMaxSteps must rewrite TOML and clear it.
	store := newAgentConfigStoreState(`{
		"default_model": "main/primary",
		"subagent": {"timeout_ms": 60000},
		"loop_control": {"max_steps_per_run": 35}
	}`)
	svc := newAgentPoolTestService(t, store)
	initialTOML := "default_model = \"main/primary\"\n\n[subagent]\ntimeout_ms = 60000\n\n[loop_control]\nmax_steps_per_run = 35\n"
	if err := os.WriteFile(store.configPath, []byte(initialTOML), 0o600); err != nil {
		t.Fatal(err)
	}
	store.mu.Lock()
	store.lastTOML = []byte(initialTOML)
	store.mu.Unlock()

	snap1 := mustAction(t, svc, "agents.pool.get", `{}`)
	if got, _ := snap1["maxStepsPerTurn"].(float64); got != 35 {
		t.Fatalf("max_steps_per_run alias not read: %v", snap1)
	}
	if got, _ := snap1["timeoutMs"].(float64); got != 60000 {
		t.Fatalf("timeoutMs = %v, want 60000", got)
	}
	resCleared := mustAction(t, svc, "agents.pool.set", fmt.Sprintf(`{
		"revision": %q,
		"clearMaxSteps": true
	}`, snap1["revision"].(string)))
	if got, _ := resCleared["maxStepsPerTurn"].(float64); got != 0 {
		t.Fatalf("maxStepsPerTurn after clearMaxSteps = %v, want 0", got)
	}
	rawDisk, err := os.ReadFile(store.configPath)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(rawDisk), "max_steps_per_run") {
		t.Fatalf("max_steps_per_run alias survived clearMaxSteps:\n%s", rawDisk)
	}

	// 2. Millisecond precision: 60000ms -> 90000ms changes revision and persists exact 90000ms.
	rev60 := resCleared["revision"].(string)
	res90 := mustAction(t, svc, "agents.pool.set", fmt.Sprintf(`{
		"revision": %q,
		"timeoutMs": 90000
	}`, rev60))
	if got, _ := res90["timeoutMs"].(float64); got != 90000 {
		t.Fatalf("timeoutMs after set = %v, want 90000", got)
	}
	rev90 := res90["revision"].(string)
	if rev90 == rev60 {
		t.Fatalf("revision did not change between 60000ms and 90000ms: %s", rev90)
	}
}

func TestSessionViewMergesLiveNoneAndFiltersUnbackedTurnApproval(t *testing.T) {
	readStarted := make(chan struct{})
	releaseRead := make(chan struct{})
	handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.Method == http.MethodGet && r.URL.Path == "/api/v1/sessions/s-end-race":
			close(readStarted)
			<-releaseRead
			writeNativeTestEnvelope(w, map[string]any{"id": "s-end-race", "title": "Race", "pending_interaction": "approval"})
		case r.Method == http.MethodGet && r.URL.Path == "/api/v1/sessions/s-end-race/agents/main/turns":
			writeNativeTestEnvelope(w, map[string]any{"turns": []map[string]any{
				{
					"turn_id": "t1",
					"items": []map[string]any{
						{"item_id": "c1", "type": "tool_call", "name": "shell", "interaction_id": "ix-old", "stage": "awaiting_approval"},
					},
				},
			}})
		default:
			writeNativeTestEnvelope(w, map[string]any{})
		}
	})
	server := httptest.NewServer(handler)
	t.Cleanup(server.Close)
	kap := NewKAPClient("")
	kap.base, kap.token = server.URL, "synthetic"
	db, err := storage.Open(filepath.Join(t.TempDir(), "view-end-race.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	service, err := NewNativeService(db, kap, t.TempDir(), func() bool { return false })
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { service.Close() })
	service.watchMu.Lock()
	service.agentWatchRefs = map[string]map[string]int{"s-end-race": {"main": 1}}
	service.watchRefs = map[string]int{"s-end-race": 1}
	service.watchMu.Unlock()

	type result struct {
		view SessionView
		err  error
	}
	done := make(chan result, 1)
	go func() {
		v, err := service.sessionView(context.Background(), "s-end-race")
		done <- result{view: v, err: err}
	}()
	<-readStarted
	// Live stream delivers an ended interaction -> PendingInteraction transitions to "none".
	service.mu.Lock()
	c := service.cache["s-end-race"]
	c.revision++
	c.interactionRevision++
	c.session.PendingInteraction = "none"
	c.interactions = map[string]NativeInteraction{"ix-old": {ID: "ix-old", Kind: "approval", Status: "ended"}}
	service.cache["s-end-race"] = c
	service.mu.Unlock()
	close(releaseRead)

	raced := <-done
	if raced.err != nil {
		t.Fatalf("sessionView failed: %v", raced.err)
	}
	if raced.view.Session.PendingInteraction != "none" || len(raced.view.Approvals) != 0 {
		t.Fatalf("ended live approval resurrected by older HTTP snapshot: pending=%q approvals=%#v", raced.view.Session.PendingInteraction, raced.view.Approvals)
	}

	// A new live approval is authoritative over the old tool item in the HTTP turn.
	liveNew := NativeInteraction{ID: "ix-new", Kind: "approval", Status: "pending"}
	liveNew.Request.ToolName = "shell"
	liveNew.Request.Action = "pwd"
	service.applyFrame(NativeFrame{Type: "interaction", SessionID: "s-end-race", NativeInteraction: liveNew})
	service.mu.Lock()
	c = service.cache["s-end-race"]
	service.mu.Unlock()

	view2 := sessionViewFromCache(c)
	if len(view2.Approvals) != 1 || view2.Approvals[0].ID != "ix-new" {
		t.Fatalf("stale unbacked ix-old leaked alongside live ix-new: %#v", view2.Approvals)
	}
}

func TestSessionViewAfterUnwatchShowsNewHTTPApproval(t *testing.T) {
	handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.Method == http.MethodGet && r.URL.Path == "/api/v1/sessions/s-unwatch":
			writeNativeTestEnvelope(w, map[string]any{"id": "s-unwatch", "title": "Unwatched", "pending_interaction": "approval"})
		case r.Method == http.MethodGet && r.URL.Path == "/api/v1/sessions/s-unwatch/agents/main/turns":
			writeNativeTestEnvelope(w, map[string]any{"turns": []map[string]any{
				{
					"turn_id": "t1",
					"items": []map[string]any{
						{"item_id": "c-old", "type": "tool_call", "name": "shell", "interaction_id": "ix-old", "stage": "awaiting_approval"},
						{"item_id": "c-new", "type": "tool_call", "name": "shell", "interaction_id": "ix-new", "stage": "awaiting_approval"},
					},
				},
			}})
		default:
			writeNativeTestEnvelope(w, map[string]any{})
		}
	})
	server := httptest.NewServer(handler)
	t.Cleanup(server.Close)
	kap := NewKAPClient("")
	kap.base, kap.token = server.URL, "synthetic"
	db, err := storage.Open(filepath.Join(t.TempDir(), "view-unwatch.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	service, err := NewNativeService(db, kap, t.TempDir(), func() bool { return false })
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { service.Close() })

	// Simulate an earlier watch that observed ix-old ending, then became unwatched.
	service.mu.Lock()
	service.cache["s-unwatch"] = cachedSession{
		session:                 NativeSession{ID: "s-unwatch", PendingInteraction: "none"},
		interactionRevision:     3,
		liveInteractionsCurrent: true,
		interactions:            map[string]NativeInteraction{"ix-old": {ID: "ix-old", Kind: "approval", Status: "ended"}},
	}
	service.mu.Unlock()

	// Session is no longer watched: HTTP snapshot must surface ix-new while still filtering known-ended ix-old.
	view, err := service.sessionView(context.Background(), "s-unwatch")
	if err != nil {
		t.Fatalf("sessionView failed: %v", err)
	}
	if len(view.Approvals) != 1 || view.Approvals[0].ID != "ix-new" {
		t.Fatalf("expected only new HTTP approval ix-new after unwatch, got %#v", view.Approvals)
	}
}

func TestSessionViewAfterMainUnwatchWithSubagentHeld(t *testing.T) {
	handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.Method == http.MethodGet && r.URL.Path == "/api/v1/sessions/s-sub-only":
			writeNativeTestEnvelope(w, map[string]any{"id": "s-sub-only", "title": "SubagentHeld", "pending_interaction": "approval"})
		case r.Method == http.MethodGet && r.URL.Path == "/api/v1/sessions/s-sub-only/agents/main/turns":
			writeNativeTestEnvelope(w, map[string]any{"turns": []map[string]any{
				{
					"turn_id": "t1",
					"items": []map[string]any{
						{"item_id": "c-old", "type": "tool_call", "name": "shell", "interaction_id": "ix-old", "stage": "awaiting_approval"},
						{"item_id": "c-new", "type": "tool_call", "name": "shell", "interaction_id": "ix-new", "stage": "awaiting_approval"},
					},
				},
			}})
		default:
			writeNativeTestEnvelope(w, map[string]any{})
		}
	})
	server := httptest.NewServer(handler)
	t.Cleanup(server.Close)
	kap := NewKAPClient("")
	kap.base, kap.token = server.URL, "synthetic"
	db, err := storage.Open(filepath.Join(t.TempDir(), "view-sub-only.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	service, err := NewNativeService(db, kap, t.TempDir(), func() bool { return false })
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { service.Close() })

	// Simulate both main and subagent watched, with live authoritative cache showing ix-old ended.
	service.watchMu.Lock()
	service.agentWatchRefs = map[string]map[string]int{
		"s-sub-only": {"main": 1, "sub-1": 1},
	}
	service.watchRefs = map[string]int{"s-sub-only": 2}
	service.watchMu.Unlock()
	service.mu.Lock()
	service.cache["s-sub-only"] = cachedSession{
		session:                 NativeSession{ID: "s-sub-only", PendingInteraction: "none"},
		interactionRevision:     4,
		liveInteractionsCurrent: true,
		interactions:            map[string]NativeInteraction{"ix-old": {ID: "ix-old", Kind: "approval", Status: "ended"}},
	}
	service.mu.Unlock()

	// Unwatch ONLY main while sub-1 remains subscribed (sessionHeld stays true, mainAgentHeld becomes false).
	service.UnwatchSessionAgents("s-sub-only", []string{"main"})
	if !service.sessionHeld("s-sub-only") {
		t.Fatalf("expected sessionHeld to remain true while sub-1 is watched")
	}
	if service.mainAgentHeld("s-sub-only") {
		t.Fatalf("expected mainAgentHeld to be false after unwatching main")
	}

	view, err := service.sessionView(context.Background(), "s-sub-only")
	if err != nil {
		t.Fatalf("sessionView failed: %v", err)
	}
	if len(view.Approvals) != 1 || view.Approvals[0].ID != "ix-new" {
		t.Fatalf("expected new HTTP approval ix-new when only subagent stays watched, got %#v", view.Approvals)
	}
}

func TestSessionViewMainUnwatchDuringHTTPReadShowsNewApproval(t *testing.T) {
	readStarted := make(chan struct{})
	releaseRead := make(chan struct{})
	handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.Method == http.MethodGet && r.URL.Path == "/api/v1/sessions/s-unwatch-race":
			close(readStarted)
			<-releaseRead
			writeNativeTestEnvelope(w, map[string]any{"id": "s-unwatch-race", "title": "RaceUnwatch", "pending_interaction": "approval"})
		case r.Method == http.MethodGet && r.URL.Path == "/api/v1/sessions/s-unwatch-race/agents/main/turns":
			writeNativeTestEnvelope(w, map[string]any{"turns": []map[string]any{
				{
					"turn_id": "t1",
					"items": []map[string]any{
						{"item_id": "c-old", "type": "tool_call", "name": "shell", "interaction_id": "ix-old", "stage": "awaiting_approval"},
						{"item_id": "c-new", "type": "tool_call", "name": "shell", "interaction_id": "ix-new", "stage": "awaiting_approval"},
					},
				},
			}})
		default:
			writeNativeTestEnvelope(w, map[string]any{})
		}
	})
	server := httptest.NewServer(handler)
	t.Cleanup(server.Close)
	kap := NewKAPClient("")
	kap.base, kap.token = server.URL, "synthetic"
	db, err := storage.Open(filepath.Join(t.TempDir(), "view-unwatch-race.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	service, err := NewNativeService(db, kap, t.TempDir(), func() bool { return false })
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { service.Close() })

	// Start with main watched.
	service.watchMu.Lock()
	service.agentWatchRefs = map[string]map[string]int{"s-unwatch-race": {"main": 1}}
	service.watchRefs = map[string]int{"s-unwatch-race": 1}
	service.watchMu.Unlock()

	type res struct {
		view SessionView
		err  error
	}
	done := make(chan res, 1)
	go func() {
		v, err := service.sessionView(context.Background(), "s-unwatch-race")
		done <- res{view: v, err: err}
	}()
	<-readStarted
	// While HTTP read is in flight: old approval ends -> pending="none", then main unwatch drops.
	service.mu.Lock()
	c := service.cache["s-unwatch-race"]
	c.revision++
	c.interactionRevision++
	c.liveInteractionsCurrent = true
	c.session.PendingInteraction = "none"
	c.interactions = map[string]NativeInteraction{"ix-old": {ID: "ix-old", Kind: "approval", Status: "ended"}}
	service.cache["s-unwatch-race"] = c
	service.mu.Unlock()
	service.UnwatchSessionAgents("s-unwatch-race", []string{"main"})
	close(releaseRead)

	got := <-done
	if got.err != nil {
		t.Fatalf("sessionView failed: %v", got.err)
	}
	if got.view.Session.PendingInteraction != "approval" || len(got.view.Approvals) != 1 || got.view.Approvals[0].ID != "ix-new" {
		t.Fatalf("expected HTTP ix-new to surface while ix-old stays filtered after mid-flight unwatch, got pending=%q approvals=%#v", got.view.Session.PendingInteraction, got.view.Approvals)
	}
}

func TestFailedRateLimitedDiscoveryDoesNotUpdateCoverageOrTTL(t *testing.T) {
	var calls int
	var mu sync.Mutex
	handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodGet && r.URL.Path == "/api/v1/sessions" {
			mu.Lock()
			calls++
			n := calls
			mu.Unlock()
			if n == 1 {
				http.Error(w, "upstream boom", http.StatusInternalServerError)
				return
			}
			writeNativeTestEnvelope(w, map[string]any{"items": []any{}})
			return
		}
		writeNativeTestEnvelope(w, map[string]any{})
	})
	server := httptest.NewServer(handler)
	t.Cleanup(server.Close)
	kap := NewKAPClient("")
	kap.base, kap.token = server.URL, "synthetic"
	db, err := storage.Open(filepath.Join(t.TempDir(), "rec-fail.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	service, err := NewNativeService(db, kap, t.TempDir(), func() bool { return false })
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { service.Close() })

	// First scan fails -> must NOT mark TTL or coverage!
	service.waitForRateLimitedDiscovery(context.Background(), true)
	service.mu.Lock()
	atAfterFail := service.recoveryDiscoveryAt
	startedAfterFail := service.recoveryDiscoveryLastStartedAt
	service.mu.Unlock()
	if !atAfterFail.IsZero() || !startedAfterFail.IsZero() {
		t.Fatalf("failed discovery updated TTL/coverage: at=%v lastStarted=%v", atAfterFail, startedAfterFail)
	}

	// Immediate second non-forced scan must NOT be throttled by a 30s TTL from the failed run.
	service.waitForRateLimitedDiscovery(context.Background(), false)
	mu.Lock()
	totalCalls := calls
	mu.Unlock()
	if totalCalls != 2 {
		t.Fatalf("expected second scan to execute immediately after failed scan, got %d calls", totalCalls)
	}
	service.mu.Lock()
	atAfterSuccess := service.recoveryDiscoveryAt
	startedAfterSuccess := service.recoveryDiscoveryLastStartedAt
	service.mu.Unlock()
	if atAfterSuccess.IsZero() || startedAfterSuccess.IsZero() {
		t.Fatalf("succeeded discovery did not update TTL/coverage: at=%v lastStarted=%v", atAfterSuccess, startedAfterSuccess)
	}
	// Third non-forced scan should now be throttled by the succeeded scan's TTL.
	service.waitForRateLimitedDiscovery(context.Background(), false)
	mu.Lock()
	afterThird := calls
	mu.Unlock()
	if afterThird != 2 {
		t.Fatalf("expected third non-forced scan to be throttled after success, got %d calls", afterThird)
	}
}

func TestDiscoveryDetailFailureDoesNotUpdateTTLOrCoverage(t *testing.T) {
	var detailCalls int
	var mu sync.Mutex
	handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.Method == http.MethodGet && r.URL.Path == "/api/v1/sessions":
			writeNativeTestEnvelope(w, map[string]any{"items": []map[string]any{
				{"id": "s-cand", "title": "Candidate", "updated_at": "2026-12-04T05:00:00Z"},
			}})
		case r.Method == http.MethodGet && r.URL.Path == "/api/v1/sessions/s-cand":
			mu.Lock()
			detailCalls++
			n := detailCalls
			mu.Unlock()
			if n == 1 {
				http.Error(w, "detail transient error", http.StatusInternalServerError)
				return
			}
			writeNativeTestEnvelope(w, map[string]any{"id": "s-cand", "title": "Candidate", "updated_at": "2026-12-04T05:00:00Z"})
		case r.Method == http.MethodGet && r.URL.Path == "/api/v1/sessions/s-cand/agents/main/turns":
			writeNativeTestEnvelope(w, map[string]any{"turns": []any{}})
		default:
			writeNativeTestEnvelope(w, map[string]any{})
		}
	})
	server := httptest.NewServer(handler)
	t.Cleanup(server.Close)
	kap := NewKAPClient("")
	kap.base, kap.token = server.URL, "synthetic"
	db, err := storage.Open(filepath.Join(t.TempDir(), "rec-detail-fail.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	service, err := NewNativeService(db, kap, t.TempDir(), func() bool { return false })
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { service.Close() })

	// First scan succeeds on list but fails on candidate detail -> must NOT set TTL/coverage.
	service.waitForRateLimitedDiscovery(context.Background(), true)
	service.mu.Lock()
	atAfterPartial := service.recoveryDiscoveryAt
	startedAfterPartial := service.recoveryDiscoveryLastStartedAt
	service.mu.Unlock()
	if !atAfterPartial.IsZero() || !startedAfterPartial.IsZero() {
		t.Fatalf("partial detail failure updated TTL/coverage: at=%v lastStarted=%v", atAfterPartial, startedAfterPartial)
	}

	// Immediate second non-forced scan must execute and read the candidate detail.
	service.waitForRateLimitedDiscovery(context.Background(), false)
	mu.Lock()
	totalDetail := detailCalls
	mu.Unlock()
	if totalDetail != 2 {
		t.Fatalf("expected immediate retry after partial detail failure, got %d detail calls", totalDetail)
	}
}

func TestSessionViewUnwatchIntermediateNoneStillSuppressesEndedApproval(t *testing.T) {
	var callNum int
	var mu sync.Mutex
	handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		n := callNum
		mu.Unlock()
		switch {
		case r.Method == http.MethodGet && r.URL.Path == "/api/v1/sessions/s-unwatch-none":
			if n == 1 {
				writeNativeTestEnvelope(w, map[string]any{
					"id": "s-unwatch-none", "title": "Unwatch None", "pending_interaction": "none",
				})
				return
			}
			writeNativeTestEnvelope(w, map[string]any{
				"id": "s-unwatch-none", "title": "Unwatch None", "pending_interaction": "approval",
			})
		case r.Method == http.MethodGet && r.URL.Path == "/api/v1/sessions/s-unwatch-none/agents/main/turns":
			if n == 1 {
				writeNativeTestEnvelope(w, map[string]any{"turns": []map[string]any{
					{
						"turn_id": "t1", "ordinal": 1, "status": "completed",
						"items": []map[string]any{
							{
								"type": "tool_call", "item_id": "tc-old", "name": "shell",
								"interaction_id": "ix-old", "stage": "awaiting_approval", "status": "pending",
								"input": map[string]any{"command": "old"},
							},
						},
					},
				}})
				return
			}
			writeNativeTestEnvelope(w, map[string]any{"turns": []map[string]any{
				{
					"turn_id": "t1", "ordinal": 1, "status": "completed",
					"items": []map[string]any{
						{
							"type": "tool_call", "item_id": "tc-old", "name": "shell",
							"interaction_id": "ix-old", "stage": "awaiting_approval", "status": "pending",
							"input": map[string]any{"command": "old"},
						},
					},
				},
				{
					"turn_id": "t2", "ordinal": 2, "status": "running",
					"items": []map[string]any{
						{
							"type": "tool_call", "item_id": "tc-new", "name": "shell",
							"interaction_id": "ix-new", "stage": "awaiting_approval", "status": "pending",
							"input": map[string]any{"command": "new"},
						},
					},
				},
			}})
		default:
			writeNativeTestEnvelope(w, map[string]any{})
		}
	})
	service, _ := newAutomationTestService(t, handler)
	ctx := context.Background()

	// Seed a known ended interaction from a live stream, then simulate unwatch.
	service.mu.Lock()
	service.cache["s-unwatch-none"] = cachedSession{
		session:                 NativeSession{ID: "s-unwatch-none", PendingInteraction: "none"},
		interactions:            map[string]NativeInteraction{"ix-old": {ID: "ix-old", Kind: "approval", Status: "ended"}},
		liveInteractionsCurrent: true,
		revision:                2,
	}
	cache := service.cache["s-unwatch-none"]
	clearMainLiveState(&cache)
	reduceSessionState(&cache)
	service.cache["s-unwatch-none"] = cache
	service.mu.Unlock()

	// First HTTP snapshot after unwatch returns pending_interaction: "none".
	mu.Lock()
	callNum = 1
	mu.Unlock()
	view1, err := service.sessionView(ctx, "s-unwatch-none")
	if err != nil {
		t.Fatalf("first sessionView: %v", err)
	}
	if len(view1.Approvals) != 0 {
		t.Fatalf("expected 0 approvals on intermediate none snapshot, got %#v", view1.Approvals)
	}

	// Second HTTP snapshot reports a new approval while stale turn still lists ix-old awaiting_approval.
	mu.Lock()
	callNum = 2
	mu.Unlock()
	view2, err := service.sessionView(ctx, "s-unwatch-none")
	if err != nil {
		t.Fatalf("second sessionView: %v", err)
	}
	if len(view2.Approvals) != 1 || view2.Approvals[0].ID != "ix-new" {
		t.Fatalf("expected only ix-new after intermediate none snapshot, got %#v", view2.Approvals)
	}
}

// TestSessionViewConcurrentStaleHTTPSnapshotDoesNotOverwriteNewerNone verifies
// that an earlier unwatched HTTP sessionView stalled on /goal cannot overwrite
// a newer HTTP sessionView that already committed pending_interaction="none",
// nor return the stale approval to its caller.
func TestSessionViewConcurrentStaleHTTPSnapshotDoesNotOverwriteNewerNone(t *testing.T) {
	var mu sync.Mutex
	sessionCalls := 0
	goalCalls := 0
	aEnteredGoal := make(chan struct{})
	releaseAGoal := make(chan struct{})

	handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/api/v1/sessions/s-race-http":
			mu.Lock()
			sessionCalls++
			call := sessionCalls
			mu.Unlock()
			pending := "none"
			if call == 1 {
				pending = "approval"
			}
			writeNativeTestEnvelope(w, map[string]any{
				"id":                  "s-race-http",
				"title":               "Race HTTP",
				"status":              "idle",
				"pending_interaction": pending,
			})
		case "/api/v1/sessions/s-race-http/agents/main/turns":
			mu.Lock()
			call := sessionCalls
			mu.Unlock()
			if call == 1 {
				writeNativeTestEnvelope(w, map[string]any{"turns": []map[string]any{
					{
						"turn_id": "t1", "ordinal": 1, "status": "running",
						"items": []map[string]any{
							{
								"type": "tool_call", "item_id": "tc-stale", "name": "shell",
								"interaction_id": "ix-stale", "stage": "awaiting_approval", "status": "pending",
								"input": map[string]any{"command": "echo stale"},
							},
						},
					},
				}})
				return
			}
			writeNativeTestEnvelope(w, map[string]any{"turns": []map[string]any{
				{
					"turn_id": "t1", "ordinal": 1, "status": "completed",
					"items": []map[string]any{},
				},
			}})
		case "/api/v1/sessions/s-race-http/goal":
			mu.Lock()
			goalCalls++
			gCall := goalCalls
			mu.Unlock()
			if gCall == 1 {
				close(aEnteredGoal)
				<-releaseAGoal
			}
			writeNativeTestEnvelope(w, nil)
		default:
			writeNativeTestEnvelope(w, map[string]any{})
		}
	})
	service, _ := newAutomationTestService(t, handler)
	ctx := context.Background()

	type res struct {
		view SessionView
		err  error
	}
	chA := make(chan res, 1)
	go func() {
		v, err := service.sessionView(ctx, "s-race-http")
		chA <- res{view: v, err: err}
	}()

	select {
	case <-aEnteredGoal:
	case <-time.After(3 * time.Second):
		t.Fatal("timed out waiting for request A to reach /goal")
	}

	viewB, err := service.sessionView(ctx, "s-race-http")
	if err != nil {
		t.Fatalf("request B sessionView failed: %v", err)
	}
	if len(viewB.Approvals) != 0 {
		t.Fatalf("request B expected 0 approvals, got %#v", viewB.Approvals)
	}

	close(releaseAGoal)
	resA := <-chA
	if resA.err != nil {
		t.Fatalf("request A sessionView failed: %v", resA.err)
	}
	if len(resA.view.Approvals) != 0 {
		t.Fatalf("stale request A resurrected old approval: %#v", resA.view.Approvals)
	}

	service.mu.Lock()
	cached := service.cache["s-race-http"]
	service.mu.Unlock()
	if cached.session.PendingInteraction != "none" {
		t.Fatalf("cache pending_interaction overwritten by stale request A: %q", cached.session.PendingInteraction)
	}
	if len(sessionViewFromCache(cached).Approvals) != 0 {
		t.Fatalf("cached view resurrected stale approval: %#v", sessionViewFromCache(cached).Approvals)
	}
}

// TestSessionViewStaleSnapshotBlockedAfterInterleavedRecoveryScan verifies that
// even when a recovery cold scan refreshes the cache after request B commits
// pending_interaction="none", the sessionViewSeq ordering survives so stalled
// request A still cannot overwrite the cache or resurrect the old approval.
func TestSessionViewStaleSnapshotBlockedAfterInterleavedRecoveryScan(t *testing.T) {
	var mu sync.Mutex
	sessionCalls := 0
	goalCalls := 0
	aEnteredGoal := make(chan struct{})
	releaseAGoal := make(chan struct{})

	handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/api/v1/sessions":
			writeNativeTestEnvelope(w, map[string]any{"items": []map[string]any{
				{
					"id":                  "s-race-rec",
					"title":               "Race Recovery",
					"status":              "idle",
					"pending_interaction": "none",
					"updated_at":          "2026-12-04T10:02:00Z",
				},
			}})
		case "/api/v1/sessions/s-race-rec":
			mu.Lock()
			sessionCalls++
			call := sessionCalls
			mu.Unlock()
			if call == 1 {
				writeNativeTestEnvelope(w, map[string]any{
					"id":                  "s-race-rec",
					"title":               "Race Recovery",
					"status":              "idle",
					"pending_interaction": "approval",
					"updated_at":          "2026-12-04T10:00:00Z",
				})
				return
			}
			updatedAt := "2026-12-04T10:01:00Z"
			if call >= 3 {
				updatedAt = "2026-12-04T10:02:00Z"
			}
			writeNativeTestEnvelope(w, map[string]any{
				"id":                  "s-race-rec",
				"title":               "Race Recovery",
				"status":              "idle",
				"pending_interaction": "none",
				"updated_at":          updatedAt,
			})
		case "/api/v1/sessions/s-race-rec/agents/main/turns":
			mu.Lock()
			call := sessionCalls
			mu.Unlock()
			if call == 1 {
				writeNativeTestEnvelope(w, map[string]any{"turns": []map[string]any{
					{
						"turn_id": "t1", "ordinal": 1, "status": "running",
						"items": []map[string]any{
							{
								"type": "tool_call", "item_id": "tc-stale", "name": "shell",
								"interaction_id": "ix-stale", "stage": "awaiting_approval", "status": "pending",
								"input": map[string]any{"command": "echo stale"},
							},
						},
					},
				}})
				return
			}
			writeNativeTestEnvelope(w, map[string]any{"turns": []map[string]any{
				{"turn_id": "t1", "ordinal": 1, "status": "completed", "items": []map[string]any{}},
			}})
		case "/api/v1/sessions/s-race-rec/goal":
			mu.Lock()
			goalCalls++
			gCall := goalCalls
			mu.Unlock()
			if gCall == 1 {
				close(aEnteredGoal)
				<-releaseAGoal
			}
			writeNativeTestEnvelope(w, nil)
		default:
			writeNativeTestEnvelope(w, map[string]any{})
		}
	})
	service, _ := newAutomationTestService(t, handler)
	ctx := context.Background()

	type res struct {
		view SessionView
		err  error
	}
	chA := make(chan res, 1)
	go func() {
		v, err := service.sessionView(ctx, "s-race-rec")
		chA <- res{view: v, err: err}
	}()

	select {
	case <-aEnteredGoal:
	case <-time.After(3 * time.Second):
		t.Fatal("timed out waiting for request A to reach /goal")
	}

	// Request B commits pending_interaction="none" with UpdatedAt=10:01:00Z.
	viewB, err := service.sessionView(ctx, "s-race-rec")
	if err != nil {
		t.Fatalf("request B sessionView failed: %v", err)
	}
	if len(viewB.Approvals) != 0 {
		t.Fatalf("request B expected 0 approvals, got %#v", viewB.Approvals)
	}

	// Recovery cold scan sees UpdatedAt=10:02:00Z and refreshes s.cache["s-race-rec"].
	service.discoverRateLimitedSessions(ctx, true)

	// Now release request A — its stale approval MUST NOT overwrite cache or return to caller.
	close(releaseAGoal)
	resA := <-chA
	if resA.err != nil {
		t.Fatalf("request A sessionView failed: %v", resA.err)
	}
	if len(resA.view.Approvals) != 0 {
		t.Fatalf("stale request A resurrected old approval after recovery scan: %#v", resA.view.Approvals)
	}
	service.mu.Lock()
	cached := service.cache["s-race-rec"]
	service.mu.Unlock()
	if cached.session.PendingInteraction != "none" || len(sessionViewFromCache(cached).Approvals) != 0 {
		t.Fatalf("cache regressed after recovery scan + stale A: pending=%q approvals=%#v", cached.session.PendingInteraction, sessionViewFromCache(cached).Approvals)
	}
}

func TestRecoveryColdReadsDiscardStaleRuntimeAndBlockStaleTick(t *testing.T) {
	ctx := context.Background()
	tickGate := make(chan struct{})
	tickReadStarted := make(chan struct{})
	var tickOnce sync.Once
	var tickGateActive atomic.Bool

	handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/api/v1/sessions":
			writeNativeTestEnvelope(w, map[string]any{
				"items": []map[string]any{
					{"id": "s-live-fields", "title": "Live", "updated_at": "2026-12-04T10:05:00Z", "status": "idle", "pending_interaction": "none"},
				},
			})
		case "/api/v1/sessions/s-live-fields":
			writeNativeTestEnvelope(w, map[string]any{
				"id": "s-live-fields", "title": "Live", "updated_at": "2026-12-04T10:05:00Z", "status": "idle", "pending_interaction": "none",
			})
		case "/api/v1/sessions/s-live-fields/agents/main/turns":
			writeNativeTestEnvelope(w, map[string]any{"turns": []any{}})
		case "/api/v1/sessions/s-live-fields/goal":
			writeNativeTestEnvelope(w, nil)
		case "/api/v1/sessions/s-tick-race":
			writeNativeTestEnvelope(w, map[string]any{
				"id": "s-tick-race", "title": "StaleTick", "updated_at": "2026-12-04T10:00:00Z", "status": "idle", "pending_interaction": "none",
			})
		case "/api/v1/sessions/s-tick-race/agents/main/turns":
			writeNativeTestEnvelope(w, map[string]any{
				"turns": []map[string]any{
					{"turn_id": "t1", "status": "failed", "error": map[string]any{"status_code": 429, "message": "rate limited"}},
				},
			})
		case "/api/v1/sessions/s-tick-race/goal":
			if tickGateActive.Load() {
				tickOnce.Do(func() { close(tickReadStarted) })
				<-tickGate
			}
			writeNativeTestEnvelope(w, nil)
		default:
			writeNativeTestEnvelope(w, map[string]any{})
		}
	})

	service, _ := newAutomationTestService(t, handler)
	// 1. Pre-populate s-live-fields with live-derived tasks/todos/notices/agent/turnsError.
	service.mu.Lock()
	service.cache["s-live-fields"] = cachedSession{
		session:             NativeSession{ID: "s-live-fields", Title: "Live", UpdatedAt: "2026-12-04T10:00:00Z", PendingInteraction: "none"},
		revision:            3,
		interactionRevision: 7,
		tasks:               map[string]NativeTask{"bg-1": {TaskID: "bg-1", Kind: "bash", Status: "running"}},
		todos:               []NativeTodoItem{{Title: "ship", Status: "in_progress"}},
		notices:             []NativeNotice{{Level: "info", Title: "hello"}},
		agent:               &NativeAgentState{AgentID: "main", Status: "running"},
		turnsError:          "prev-warn",
	}
	service.mu.Unlock()

	service.discoverRateLimitedSessions(ctx, true)

	service.mu.Lock()
	afterDisc := service.cache["s-live-fields"]
	service.mu.Unlock()
	if afterDisc.interactionRevision != 7 || len(afterDisc.tasks) != 0 || len(afterDisc.todos) != 1 || len(afterDisc.notices) != 1 || afterDisc.agent != nil || afterDisc.turnsError != "" || afterDisc.session.Phase != "idle" {
		t.Fatalf("discoverRateLimitedSessions did not reconcile runtime fields: intRev=%d tasks=%d todos=%d notices=%d agent=%+v turnsError=%q",
			afterDisc.interactionRevision, len(afterDisc.tasks), len(afterDisc.todos), len(afterDisc.notices), afterDisc.agent, afterDisc.turnsError)
	}

	// 2. refreshAutomationSnapshot must produce the same idle state and keep interactionRevision.
	if _, ok, err := service.refreshAutomationSnapshot(ctx, "s-live-fields", time.Now().UTC()); err != nil || !ok {
		t.Fatalf("refreshAutomationSnapshot failed: ok=%v err=%v", ok, err)
	}
	service.mu.Lock()
	afterRefresh := service.cache["s-live-fields"]
	service.mu.Unlock()
	if afterRefresh.interactionRevision != 7 || len(afterRefresh.tasks) != 0 || len(afterRefresh.todos) != 1 || len(afterRefresh.notices) != 1 || afterRefresh.agent != nil || afterRefresh.turnsError != "" || afterRefresh.session.Phase != "idle" {
		t.Fatalf("refreshAutomationSnapshot did not reconcile runtime fields: intRev=%d tasks=%d todos=%d notices=%d agent=%+v turnsError=%q",
			afterRefresh.interactionRevision, len(afterRefresh.tasks), len(afterRefresh.todos), len(afterRefresh.notices), afterRefresh.agent, afterRefresh.turnsError)
	}

	// 3. recoveryTick cold read must be blocked purely by sessionViewSeq even when s.cache[id] stays absent.
	settings := defaultAutomationSettings()
	settings.Recovery.Enabled = true
	settings.Recovery.Entries = []RecoveryEntry{{
		Kind:   "session",
		ID:     "s-tick-race",
		Status: "WAITING",
		NextAt: time.Now().UTC().Add(-time.Second).Format(time.RFC3339),
	}}
	if err := service.storeAutomationSettings(ctx, settings); err != nil {
		t.Fatalf("storeAutomationSettings: %v", err)
	}

	tickGateActive.Store(true)
	tickDone := make(chan error, 1)
	go func() {
		tickDone <- service.recoveryTick(ctx, settings, time.Now().UTC())
	}()

	select {
	case <-tickReadStarted:
	case <-time.After(3 * time.Second):
		t.Fatal("timed out waiting for recoveryTick cold read")
	}

	// Advance sessionViewSeq WITHOUT populating s.cache["s-tick-race"] to prove the seq gate itself blocks writeback.
	service.mu.Lock()
	service.nextSessionViewSeq++
	if service.sessionViewSeq == nil {
		service.sessionViewSeq = map[string]uint64{}
	}
	service.sessionViewSeq["s-tick-race"] = service.nextSessionViewSeq
	service.mu.Unlock()

	close(tickGate)
	if err := <-tickDone; err != nil {
		t.Fatalf("recoveryTick returned error: %v", err)
	}

	service.mu.Lock()
	_, populatedByStaleSeq := service.cache["s-tick-race"]
	service.mu.Unlock()
	if populatedByStaleSeq {
		t.Fatal("stale recoveryTick populated cache despite newer sessionViewSeq")
	}
}

func TestSessionViewDoesNotOverwriteConcurrentLiveTurnUpdate(t *testing.T) {
	ctx := context.Background()
	goalEntered := make(chan struct{})
	releaseGoal := make(chan struct{})
	var once sync.Once

	handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/api/v1/sessions/s-live-turn":
			writeNativeTestEnvelope(w, map[string]any{
				"id": "s-live-turn", "title": "TurnRace", "status": "idle", "busy": false, "main_turn_active": false, "pending_interaction": "none",
			})
		case "/api/v1/sessions/s-live-turn/agents/main/turns":
			writeNativeTestEnvelope(w, map[string]any{
				"turns": []map[string]any{
					{"turn_id": "t1", "ordinal": 1, "status": "completed", "items": []any{}},
				},
			})
		case "/api/v1/sessions/s-live-turn/goal":
			once.Do(func() { close(goalEntered) })
			<-releaseGoal
			writeNativeTestEnvelope(w, map[string]any{"status": "active"})
		default:
			writeNativeTestEnvelope(w, map[string]any{})
		}
	})

	service, _ := newAutomationTestService(t, handler)
	// Seed cache and mark session as actively watched (main agent held).
	service.mu.Lock()
	service.cache["s-live-turn"] = cachedSession{
		session:  NativeSession{ID: "s-live-turn", Title: "TurnRace", Status: "idle", Busy: false, PendingInteraction: "none"},
		turns:    []NativeTurn{{TurnID: "t1", Status: "completed"}},
		revision: 2,
	}
	service.mu.Unlock()
	service.watchMu.Lock()
	if service.internalWatches == nil {
		service.internalWatches = map[string]bool{}
	}
	service.internalWatches["s-live-turn"] = true
	service.watchMu.Unlock()

	type res struct {
		view SessionView
		err  error
	}
	ch := make(chan res, 1)
	go func() {
		v, err := service.sessionView(ctx, "s-live-turn")
		ch <- res{view: v, err: err}
	}()

	select {
	case <-goalEntered:
	case <-time.After(3 * time.Second):
		t.Fatal("timed out waiting for sessionView to reach /goal")
	}

	// While sessionView is blocked on /goal, live turn.started arrives (no interaction change).
	service.mu.Lock()
	cur := service.cache["s-live-turn"]
	cur.revision++
	cur.session.Status = "running"
	cur.session.Busy = true
	cur.session.MainTurnActive = true
	cur.turns = append(cur.turns, NativeTurn{TurnID: "t2", Status: "running"})
	service.cache["s-live-turn"] = cur
	service.mu.Unlock()

	close(releaseGoal)
	got := <-ch
	if got.err != nil {
		t.Fatalf("sessionView failed: %v", got.err)
	}
	if !got.view.Session.Busy || !got.view.Session.MainTurnActive || len(got.view.Turns) != 2 {
		t.Fatalf("stale HTTP sessionView regressed live turn state: busy=%v mainActive=%v turns=%d",
			got.view.Session.Busy, got.view.Session.MainTurnActive, len(got.view.Turns))
	}
	if len(got.view.Goal) == 0 {
		t.Fatal("expected goal to be backfilled while keeping live turn state")
	}
	service.mu.Lock()
	cached := service.cache["s-live-turn"]
	service.mu.Unlock()
	if !cached.session.Busy || len(cached.turns) != 2 || !cached.goalKnown {
		t.Fatalf("cache regressed after concurrent live turn + sessionView: busy=%v turns=%d goalKnown=%v",
			cached.session.Busy, len(cached.turns), cached.goalKnown)
	}
}

func TestSessionViewDoesNotBackfillTurnsClearedByTurnsRemoved(t *testing.T) {
	ctx := context.Background()
	goalEntered := make(chan struct{})
	releaseGoal := make(chan struct{})
	var once sync.Once

	handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/api/v1/sessions/s-turns-removed":
			writeNativeTestEnvelope(w, map[string]any{
				"id": "s-turns-removed", "title": "UndoRace", "status": "idle", "busy": false, "main_turn_active": false, "pending_interaction": "none",
			})
		case "/api/v1/sessions/s-turns-removed/agents/main/turns":
			writeNativeTestEnvelope(w, map[string]any{
				"turns": []map[string]any{
					{"turn_id": "t1", "ordinal": 1, "status": "completed", "items": []any{}},
				},
			})
		case "/api/v1/sessions/s-turns-removed/goal":
			once.Do(func() { close(goalEntered) })
			<-releaseGoal
			writeNativeTestEnvelope(w, map[string]any{"status": "active"})
		default:
			writeNativeTestEnvelope(w, map[string]any{})
		}
	})

	service, _ := newAutomationTestService(t, handler)
	service.mu.Lock()
	service.cache["s-turns-removed"] = cachedSession{
		session:    NativeSession{ID: "s-turns-removed", Title: "UndoRace", Status: "idle", PendingInteraction: "none"},
		turns:      []NativeTurn{{TurnID: "t1", Status: "completed"}},
		turnsKnown: true,
		revision:   2,
	}
	service.mu.Unlock()
	service.watchMu.Lock()
	if service.internalWatches == nil {
		service.internalWatches = map[string]bool{}
	}
	service.internalWatches["s-turns-removed"] = true
	service.watchMu.Unlock()

	type res struct {
		view SessionView
		err  error
	}
	ch := make(chan res, 1)
	go func() {
		v, err := service.sessionView(ctx, "s-turns-removed")
		ch <- res{view: v, err: err}
	}()

	select {
	case <-goalEntered:
	case <-time.After(3 * time.Second):
		t.Fatal("timed out waiting for sessionView to reach /goal")
	}

	// While sessionView is blocked on /goal with stale HTTP turns=[t1], live turns.removed clears the last turn.
	service.applyFrame(NativeFrame{
		Type:      "turns.removed",
		SessionID: "s-turns-removed",
		TurnIDs:   []string{"t1"},
	})

	close(releaseGoal)
	got := <-ch
	if got.err != nil {
		t.Fatalf("sessionView failed: %v", got.err)
	}
	if len(got.view.Turns) != 0 {
		t.Fatalf("stale HTTP sessionView resurrected turns cleared by turns.removed: turns=%+v", got.view.Turns)
	}
	if len(got.view.Goal) == 0 {
		t.Fatal("expected goal to still be backfilled after turns.removed")
	}
	service.mu.Lock()
	cached := service.cache["s-turns-removed"]
	service.mu.Unlock()
	if len(cached.turns) != 0 || !cached.turnsKnown || !cached.goalKnown {
		t.Fatalf("cache regressed after turns.removed + sessionView: turns=%d turnsKnown=%v goalKnown=%v",
			len(cached.turns), cached.turnsKnown, cached.goalKnown)
	}
}

func TestSessionViewDoesNotResurrectRemovedTurnsAfterMidFlightUnwatch(t *testing.T) {
	ctx := context.Background()
	goalEntered := make(chan struct{})
	releaseGoal := make(chan struct{})
	var once sync.Once

	handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/api/v1/sessions/s-unwatch-undo":
			writeNativeTestEnvelope(w, map[string]any{
				"id": "s-unwatch-undo", "title": "UnwatchUndo", "status": "idle", "busy": false, "main_turn_active": false, "pending_interaction": "none",
			})
		case "/api/v1/sessions/s-unwatch-undo/agents/main/turns":
			writeNativeTestEnvelope(w, map[string]any{
				"turns": []map[string]any{
					{"turn_id": "t1", "ordinal": 1, "status": "completed", "items": []any{}},
				},
			})
		case "/api/v1/sessions/s-unwatch-undo/goal":
			once.Do(func() { close(goalEntered) })
			<-releaseGoal
			writeNativeTestEnvelope(w, map[string]any{"status": "active"})
		default:
			writeNativeTestEnvelope(w, map[string]any{})
		}
	})

	service, _ := newAutomationTestService(t, handler)
	service.mu.Lock()
	service.cache["s-unwatch-undo"] = cachedSession{
		session:    NativeSession{ID: "s-unwatch-undo", Title: "UnwatchUndo", Status: "idle", PendingInteraction: "none"},
		turns:      []NativeTurn{{TurnID: "t1", Status: "completed"}},
		turnsKnown: true,
		revision:   2,
	}
	service.mu.Unlock()
	service.watchMu.Lock()
	service.agentWatchRefs = map[string]map[string]int{"s-unwatch-undo": {"main": 1}}
	service.watchRefs = map[string]int{"s-unwatch-undo": 1}
	service.watchMu.Unlock()

	type res struct {
		view SessionView
		err  error
	}
	ch := make(chan res, 1)
	go func() {
		v, err := service.sessionView(ctx, "s-unwatch-undo")
		ch <- res{view: v, err: err}
	}()

	select {
	case <-goalEntered:
	case <-time.After(3 * time.Second):
		t.Fatal("timed out waiting for sessionView to reach /goal")
	}

	// Live turns.removed clears the last turn, THEN sessions.unwatch releases the last main subscription!
	service.applyFrame(NativeFrame{
		Type:      "turns.removed",
		SessionID: "s-unwatch-undo",
		TurnIDs:   []string{"t1"},
	})
	service.UnwatchSessionAgents("s-unwatch-undo", []string{"main"})
	if service.mainAgentHeld("s-unwatch-undo") {
		t.Fatal("expected mainAgentHeld to be false after unwatch")
	}

	close(releaseGoal)
	got := <-ch
	if got.err != nil {
		t.Fatalf("sessionView failed: %v", got.err)
	}
	if len(got.view.Turns) != 0 {
		t.Fatalf("stale HTTP sessionView resurrected removed turn after mid-flight unwatch: turns=%+v", got.view.Turns)
	}
	service.mu.Lock()
	cached := service.cache["s-unwatch-undo"]
	service.mu.Unlock()
	if len(cached.turns) != 0 || !cached.goalKnown {
		t.Fatalf("cache resurrected removed turn after mid-flight unwatch: turns=%d goalKnown=%v", len(cached.turns), cached.goalKnown)
	}
}

func TestSessionViewDoesNotResurrectRemovedTurnsAfterHostSingularSessionUnwatch(t *testing.T) {
	ctx := context.Background()
	goalEntered := make(chan struct{})
	releaseGoal := make(chan struct{})
	var once sync.Once

	handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/api/v1/sessions/s-host-unwatch-undo":
			writeNativeTestEnvelope(w, map[string]any{
				"id": "s-host-unwatch-undo", "title": "HostSwitchUndo", "status": "idle", "busy": false, "main_turn_active": false, "pending_interaction": "none",
			})
		case "/api/v1/sessions/s-host-unwatch-undo/agents/main/turns":
			writeNativeTestEnvelope(w, map[string]any{
				"turns": []map[string]any{
					{"turn_id": "t1", "ordinal": 1, "status": "completed", "items": []any{}},
				},
			})
		case "/api/v1/sessions/s-host-unwatch-undo/goal":
			once.Do(func() { close(goalEntered) })
			<-releaseGoal
			writeNativeTestEnvelope(w, map[string]any{"status": "active"})
		default:
			writeNativeTestEnvelope(w, map[string]any{})
		}
	})

	service, _ := newAutomationTestService(t, handler)
	service.mu.Lock()
	service.cache["s-host-unwatch-undo"] = cachedSession{
		session:    NativeSession{ID: "s-host-unwatch-undo", Title: "HostSwitchUndo", Status: "idle", PendingInteraction: "none"},
		turns:      []NativeTurn{{TurnID: "t1", Status: "completed"}},
		turnsKnown: true,
		revision:   2,
	}
	service.mu.Unlock()
	service.watchMu.Lock()
	service.agentWatchRefs = map[string]map[string]int{"s-host-unwatch-undo": {"main": 1}}
	service.watchRefs = map[string]int{"s-host-unwatch-undo": 1}
	service.watchMu.Unlock()

	type res struct {
		view SessionView
		err  error
	}
	ch := make(chan res, 1)
	go func() {
		v, err := service.sessionView(ctx, "s-host-unwatch-undo")
		ch <- res{view: v, err: err}
	}()

	select {
	case <-goalEntered:
	case <-time.After(3 * time.Second):
		t.Fatal("timed out waiting for sessionView to reach /goal")
	}

	// Live turns.removed clears t1, THEN host switches session via singular session.unwatch (which deletes s.cache[id]!).
	service.applyFrame(NativeFrame{
		Type:      "turns.removed",
		SessionID: "s-host-unwatch-undo",
		TurnIDs:   []string{"t1"},
	})
	if _, err := service.Action(ctx, "session.unwatch", json.RawMessage(`{"id":"s-host-unwatch-undo"}`)); err != nil {
		t.Fatalf("session.unwatch failed: %v", err)
	}
	service.mu.Lock()
	_, cacheStillPresent := service.cache["s-host-unwatch-undo"]
	service.mu.Unlock()
	if cacheStillPresent {
		t.Fatal("expected singular session.unwatch to delete cache entry when last ref released")
	}

	close(releaseGoal)
	got := <-ch
	if got.err != nil {
		t.Fatalf("sessionView failed: %v", got.err)
	}
	if len(got.view.Turns) != 0 {
		t.Fatalf("stale HTTP sessionView resurrected removed turn after singular session.unwatch: turns=%+v", got.view.Turns)
	}
	service.mu.Lock()
	cached := service.cache["s-host-unwatch-undo"]
	service.mu.Unlock()
	if len(cached.turns) != 0 || !cached.goalKnown {
		t.Fatalf("cache resurrected removed turn after singular session.unwatch: turns=%d goalKnown=%v", len(cached.turns), cached.goalKnown)
	}
}

func TestSessionViewDoesNotResurrectTurnRemovedAfterHostUnwatchDeletedCache(t *testing.T) {
	ctx := context.Background()
	goalEntered := make(chan struct{})
	releaseGoal := make(chan struct{})
	var once sync.Once

	handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/api/v1/sessions/s-unwatch-before-remove":
			writeNativeTestEnvelope(w, map[string]any{
				"id": "s-unwatch-before-remove", "title": "UnwatchThenRemove", "status": "idle", "busy": false, "main_turn_active": false, "pending_interaction": "none",
			})
		case "/api/v1/sessions/s-unwatch-before-remove/agents/main/turns":
			writeNativeTestEnvelope(w, map[string]any{
				"turns": []map[string]any{
					{"turn_id": "t1", "ordinal": 1, "status": "completed", "items": []any{}},
				},
			})
		case "/api/v1/sessions/s-unwatch-before-remove/goal":
			once.Do(func() { close(goalEntered) })
			<-releaseGoal
			writeNativeTestEnvelope(w, map[string]any{"status": "active"})
		default:
			writeNativeTestEnvelope(w, map[string]any{})
		}
	})

	service, _ := newAutomationTestService(t, handler)
	service.mu.Lock()
	service.cache["s-unwatch-before-remove"] = cachedSession{
		session:    NativeSession{ID: "s-unwatch-before-remove", Title: "UnwatchThenRemove", Status: "idle", PendingInteraction: "none"},
		turns:      []NativeTurn{{TurnID: "t1", Status: "completed"}},
		turnsKnown: true,
		revision:   2,
	}
	service.mu.Unlock()
	service.watchMu.Lock()
	service.agentWatchRefs = map[string]map[string]int{"s-unwatch-before-remove": {"main": 1}}
	service.watchRefs = map[string]int{"s-unwatch-before-remove": 1}
	service.watchMu.Unlock()

	type res struct {
		view SessionView
		err  error
	}
	ch := make(chan res, 1)
	go func() {
		v, err := service.sessionView(ctx, "s-unwatch-before-remove")
		ch <- res{view: v, err: err}
	}()

	select {
	case <-goalEntered:
	case <-time.After(3 * time.Second):
		t.Fatal("timed out waiting for sessionView to reach /goal")
	}

	// Host switches session FIRST via singular session.unwatch (deleting s.cache[id]),
	// THEN the already-in-flight turns.removed frame arrives on the WebSocket event loop!
	if _, err := service.Action(ctx, "session.unwatch", json.RawMessage(`{"id":"s-unwatch-before-remove"}`)); err != nil {
		t.Fatalf("session.unwatch failed: %v", err)
	}
	service.mu.Lock()
	_, cachePresent := service.cache["s-unwatch-before-remove"]
	service.mu.Unlock()
	if cachePresent {
		t.Fatal("expected session.unwatch to delete cache entry before late turns.removed")
	}
	service.applyFrame(NativeFrame{
		Type:      "turns.removed",
		SessionID: "s-unwatch-before-remove",
		TurnIDs:   []string{"t1"},
	})

	close(releaseGoal)
	got := <-ch
	if got.err != nil {
		t.Fatalf("sessionView failed: %v", got.err)
	}
	if len(got.view.Turns) != 0 {
		t.Fatalf("stale HTTP sessionView resurrected turn whose turns.removed arrived after session.unwatch: turns=%+v", got.view.Turns)
	}
	service.mu.Lock()
	cached := service.cache["s-unwatch-before-remove"]
	service.mu.Unlock()
	if len(cached.turns) != 0 || !cached.goalKnown {
		t.Fatalf("cache resurrected removed turn when turns.removed arrived after unwatch: turns=%d goalKnown=%v", len(cached.turns), cached.goalKnown)
	}
}

func TestRecoveryColdReadDoesNotBypassRemovedTurnsForSessionView(t *testing.T) {
	ctx := context.Background()
	svGoalEntered := make(chan struct{})
	releaseSVGoal := make(chan struct{})
	recGoalEntered := make(chan struct{})
	releaseRecGoal := make(chan struct{})
	var goalCalls atomic.Int32

	handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/api/v1/sessions":
			writeNativeTestEnvelope(w, map[string]any{
				"items": []map[string]any{
					{"id": "s-rec-removed", "title": "RecRemoved", "updated_at": "2026-12-04T10:05:00Z", "status": "idle", "pending_interaction": "none"},
				},
			})
		case "/api/v1/sessions/s-rec-removed":
			writeNativeTestEnvelope(w, map[string]any{
				"id": "s-rec-removed", "title": "RecRemoved", "updated_at": "2026-12-04T10:05:00Z", "status": "idle", "pending_interaction": "none",
			})
		case "/api/v1/sessions/s-rec-removed/agents/main/turns":
			writeNativeTestEnvelope(w, map[string]any{
				"turns": []map[string]any{
					{"turn_id": "t1", "status": "failed", "error": map[string]any{"status_code": 429, "message": "rate limited"}},
				},
			})
		case "/api/v1/sessions/s-rec-removed/goal":
			call := goalCalls.Add(1)
			if call == 1 {
				close(svGoalEntered)
				<-releaseSVGoal
			} else if call == 2 {
				close(recGoalEntered)
				<-releaseRecGoal
			}
			writeNativeTestEnvelope(w, nil)
		default:
			writeNativeTestEnvelope(w, map[string]any{})
		}
	})

	service, _ := newAutomationTestService(t, handler)
	// Seed and unwatch via host singular session.unwatch so cache is empty before both reads start.
	service.mu.Lock()
	service.cache["s-rec-removed"] = cachedSession{
		session:    NativeSession{ID: "s-rec-removed", Title: "RecRemoved", Status: "idle", PendingInteraction: "none"},
		turns:      []NativeTurn{{TurnID: "t1", Status: "failed"}},
		turnsKnown: true,
		revision:   1,
	}
	service.mu.Unlock()
	service.watchMu.Lock()
	service.agentWatchRefs = map[string]map[string]int{"s-rec-removed": {"main": 1}}
	service.watchRefs = map[string]int{"s-rec-removed": 1}
	service.watchMu.Unlock()
	if _, err := service.Action(ctx, "session.unwatch", json.RawMessage(`{"id":"s-rec-removed"}`)); err != nil {
		t.Fatalf("session.unwatch failed: %v", err)
	}

	// 1. Earlier sessionView starts (mySeq=1) and reads stale turns=[t1], pauses at /goal.
	type svRes struct {
		view SessionView
		err  error
	}
	svCh := make(chan svRes, 1)
	go func() {
		v, err := service.sessionView(ctx, "s-rec-removed")
		svCh <- svRes{view: v, err: err}
	}()
	select {
	case <-svGoalEntered:
	case <-time.After(3 * time.Second):
		t.Fatal("timed out waiting for sessionView /goal")
	}

	// 2. Recovery cold scan starts (mySeq=2) while cache is still absent, reads stale turns=[t1], pauses at /goal.
	recDone := make(chan struct{})
	go func() {
		service.discoverRateLimitedSessions(ctx, true)
		close(recDone)
	}()
	select {
	case <-recGoalEntered:
	case <-time.After(3 * time.Second):
		t.Fatal("timed out waiting for discoverRateLimitedSessions /goal")
	}

	// 3. Live turns.removed arrives while cache is still absent, recording t1 in removedTurns.
	service.applyFrame(NativeFrame{
		Type:      "turns.removed",
		SessionID: "s-rec-removed",
		TurnIDs:   []string{"t1"},
	})

	// 4. Recovery cold scan finishes first, committing cache and newer sessionViewSeq (mySeq=2).
	close(releaseRecGoal)
	select {
	case <-recDone:
	case <-time.After(3 * time.Second):
		t.Fatal("timed out waiting for discoverRateLimitedSessions")
	}

	// 5. Earlier sessionView resumes, sees newer sessionViewSeq, and returns cached view.
	close(releaseSVGoal)
	got := <-svCh
	if got.err != nil {
		t.Fatalf("sessionView failed: %v", got.err)
	}
	if len(got.view.Turns) != 0 {
		t.Fatalf("sessionView returned removed turn written by recovery cold scan: turns=%+v", got.view.Turns)
	}
	service.mu.Lock()
	cached := service.cache["s-rec-removed"]
	service.mu.Unlock()
	if len(cached.turns) != 0 {
		t.Fatalf("recovery cold scan cached removed turn: turns=%+v", cached.turns)
	}

	// 6. refreshAutomationSnapshot must also filter removedTurns when cache exists.
	snap, ok, err := service.refreshAutomationSnapshot(ctx, "s-rec-removed", time.Now().UTC())
	if err != nil || !ok {
		t.Fatalf("refreshAutomationSnapshot failed: ok=%v err=%v", ok, err)
	}
	if snap.quota {
		t.Fatalf("refreshAutomationSnapshot resurrected removed 429 turn as quota-blocked")
	}
	service.mu.Lock()
	if len(service.cache["s-rec-removed"].turns) != 0 {
		service.mu.Unlock()
		t.Fatalf("refreshAutomationSnapshot cached removed turn")
	}
	delete(service.cache, "s-rec-removed")
	service.mu.Unlock()

	// 7. recoveryTick cold read must also filter removedTurns when cache is absent.
	settings := defaultAutomationSettings()
	settings.Recovery.Enabled = true
	settings.Recovery.Entries = []RecoveryEntry{{
		Kind:   "session",
		ID:     "s-rec-removed",
		Status: "WAITING",
		NextAt: time.Now().UTC().Add(-time.Second).Format(time.RFC3339),
	}}
	if err := service.storeAutomationSettings(ctx, settings); err != nil {
		t.Fatalf("storeAutomationSettings: %v", err)
	}
	if err := service.recoveryTick(ctx, settings, time.Now().UTC()); err != nil {
		t.Fatalf("recoveryTick failed: %v", err)
	}
	service.mu.Lock()
	afterTick := service.cache["s-rec-removed"]
	service.mu.Unlock()
	if len(afterTick.turns) != 0 {
		t.Fatalf("recoveryTick cold read resurrected removed turn: turns=%+v", afterTick.turns)
	}
}

func TestIdleKeepAliveHTTPUndoPreventsStaleSnapshotResurrection(t *testing.T) {
	ctx := context.Background()
	repoDir := t.TempDir()

	svGoalEntered := make(chan struct{})
	releaseSVGoal := make(chan struct{})
	refGoalEntered := make(chan struct{})
	releaseRefGoal := make(chan struct{})
	var closeSVOnce, closeRefOnce sync.Once
	releaseSV := func() { closeSVOnce.Do(func() { close(releaseSVGoal) }) }
	releaseRef := func() { closeRefOnce.Do(func() { close(releaseRefGoal) }) }
	defer releaseSV()
	defer releaseRef()
	var goalGateActive atomic.Bool
	var gatedGoalCalls atomic.Int32
	var undoDone atomic.Bool

	handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.Method == http.MethodGet && r.URL.Path == "/api/v1/sessions/s-ka-undo":
			writeNativeTestEnvelope(w, map[string]any{
				"id":                  "s-ka-undo",
				"title":               "KeepAliveUndo",
				"updated_at":          "2026-12-04T10:00:00Z",
				"status":              "idle",
				"pending_interaction": "none",
				"cwd":                 repoDir,
				"metadata":            map[string]any{"cwd": repoDir},
			})
		case r.Method == http.MethodGet && r.URL.Path == "/api/v1/sessions/s-ka-undo/agents/main/turns":
			turns := []NativeTurn{
				{
					TurnID: "t-user",
					Status: "completed",
					Items: []NativeItem{
						{ItemID: "m-u1", Type: "user_message", Text: "hello"},
						{ItemID: "m-a1", Type: "assistant_message", Text: "hi"},
					},
				},
			}
			if !undoDone.Load() {
				turns = append(turns, NativeTurn{
					TurnID: "t-ka",
					Status: "completed",
					Items: []NativeItem{
						{ItemID: "m-ka-u", Type: "user_message", Text: idleKeepAlivePrompt},
						{ItemID: "m-ka-a", Type: "assistant_message", Text: "1"},
					},
				})
			}
			writeNativeTestEnvelope(w, map[string]any{"turns": turns})
		case r.Method == http.MethodGet && r.URL.Path == "/api/v1/sessions/s-ka-undo/goal":
			if goalGateActive.Load() {
				n := gatedGoalCalls.Add(1)
				if n == 1 {
					close(svGoalEntered)
					<-releaseSVGoal
				} else if n == 2 {
					close(refGoalEntered)
					<-releaseRefGoal
				}
			}
			writeNativeTestEnvelope(w, nil)
		case r.Method == http.MethodPost && r.URL.Path == "/api/v1/sessions/s-ka-undo:undo":
			undoDone.Store(true)
			writeNativeTestEnvelope(w, map[string]any{"removed_turn_ids": []string{"t-ka"}})
		default:
			writeNativeTestEnvelope(w, map[string]any{})
		}
	})

	service, _ := newAutomationTestService(t, handler)
	service.idleVerifyPoll = 5 * time.Millisecond
	service.verifyWindow = 3 * time.Second
	service.mu.Lock()
	service.cache["s-ka-undo"] = cachedSession{
		session: NativeSession{
			ID:                 "s-ka-undo",
			Title:              "KeepAliveUndo",
			UpdatedAt:          "2026-12-04T10:00:00Z",
			CWD:                repoDir,
			Status:             "idle",
			PendingInteraction: "none",
		},
		turns: []NativeTurn{
			{TurnID: "t-user", Status: "completed"},
			{TurnID: "t-ka", Status: "completed"},
		},
		turnsKnown: true,
		goalKnown:  true,
		revision:   2,
	}
	service.mu.Unlock()
	service.watchMu.Lock()
	service.agentWatchRefs = map[string]map[string]int{"s-ka-undo": {"main": 1}}
	service.watchRefs = map[string]int{"s-ka-undo": 1}
	service.watchMu.Unlock()

	// 1. Start concurrent sessionView and refreshAutomationSnapshot; both read /turns containing t-ka and pause at /goal.
	goalGateActive.Store(true)
	type svRes struct {
		view SessionView
		err  error
	}
	svCh := make(chan svRes, 1)
	go func() {
		v, err := service.sessionView(ctx, "s-ka-undo")
		svCh <- svRes{view: v, err: err}
	}()
	select {
	case <-svGoalEntered:
	case <-time.After(3 * time.Second):
		t.Fatal("timed out waiting for sessionView /goal")
	}

	type refRes struct {
		snap automationSnapshot
		ok   bool
		err  error
	}
	refCh := make(chan refRes, 1)
	go func() {
		snap, ok, err := service.refreshAutomationSnapshot(ctx, "s-ka-undo", time.Now().UTC())
		refCh <- refRes{snap: snap, ok: ok, err: err}
	}()
	select {
	case <-refGoalEntered:
	case <-time.After(3 * time.Second):
		t.Fatal("timed out waiting for refreshAutomationSnapshot /goal")
	}

	// Disable goal gating so completeIdleKeepAlive runs HTTP reads + :undo unimpeded while both readers remain paused.
	goalGateActive.Store(false)

	// 2. Run append-only idle keepalive completion: it MUST NEVER invoke HTTP :undo.
	// Then simulate an explicit user :undo (turns.removed) before releasing readers.
	service.completeIdleKeepAlive(idleKeepAliveJob{
		sessionID:     "s-ka-undo",
		preLastTurnID: "t-user",
		cwd:           repoDir,
		userMessageID: "m-ka-u",
		message:       idleKeepAlivePrompt,
	})
	if undoDone.Load() {
		t.Fatal("completeIdleKeepAlive must never invoke HTTP :undo")
	}
	undoDone.Store(true)
	service.applyFrame(NativeFrame{
		Type:      "turns.removed",
		SessionID: "s-ka-undo",
		TurnIDs:   []string{"t-ka"},
	})

	// 3. Release both in-flight readers; neither may resurrect t-ka in returned views or cache.
	releaseRef()
	refGot := <-refCh
	if refGot.err != nil {
		t.Fatalf("refreshAutomationSnapshot error: %v", refGot.err)
	}
	if refGot.ok {
		t.Fatalf("expected stale refreshAutomationSnapshot to be rejected after HTTP keepalive undo")
	}

	releaseSV()
	svGot := <-svCh
	if svGot.err != nil {
		t.Fatalf("sessionView error: %v", svGot.err)
	}
	for _, turn := range svGot.view.Turns {
		if turn.TurnID == "t-ka" {
			t.Fatalf("in-flight sessionView resurrected HTTP-undone keepalive turn: %+v", svGot.view.Turns)
		}
	}
	service.mu.Lock()
	cached := service.cache["s-ka-undo"]
	service.mu.Unlock()
	for _, turn := range cached.turns {
		if turn.TurnID == "t-ka" {
			t.Fatalf("cache resurrected HTTP-undone keepalive turn: %+v", cached.turns)
		}
	}
	if len(cached.turns) != 1 || cached.turns[0].TurnID != "t-user" {
		t.Fatalf("unexpected cached turns after HTTP keepalive undo: %+v", cached.turns)
	}

	// 4. A late WebSocket initial `turns` snapshot or `turn.ended` frame generated
	// before HTTP :undo must neither resurrect t-ka in cache nor publish it on the bus.
	beforeSeq := service.bus.Poll(ctx, 0, []string{"session:s-ka-undo"}, 0).Next

	service.applyFrame(NativeFrame{
		Type:      "turns",
		SessionID: "s-ka-undo",
		Turns: []NativeTurn{
			{TurnID: "t-user", Status: "completed"},
			{TurnID: "t-ka", Status: "completed"},
		},
	})
	page := service.bus.Poll(ctx, beforeSeq, []string{"session:s-ka-undo"}, 0)
	if len(page.Events) == 0 {
		t.Fatal("expected session view publish after WS turns snapshot")
	}
	for _, evt := range page.Events {
		if view, ok := evt.Value.(SessionView); ok {
			for _, turn := range view.Turns {
				if turn.TurnID == "t-ka" {
					t.Fatalf("late WS turns snapshot published HTTP-undone turn: %+v", view.Turns)
				}
			}
		}
	}

	afterTurnsSeq := page.Next
	beforeActivitySeq := service.bus.Poll(ctx, 0, []string{"activity"}, 0).Next
	service.applyFrame(NativeFrame{
		Type:      "turn.started",
		SessionID: "s-ka-undo",
		Turn:      NativeTurn{TurnID: "t-ka", Status: "running"},
	})
	service.applyFrame(NativeFrame{
		Type:      "turn.ended",
		SessionID: "s-ka-undo",
		Turn:      NativeTurn{TurnID: "t-ka", Status: "completed"},
	})
	afterEndedPage := service.bus.Poll(ctx, afterTurnsSeq, []string{"session:s-ka-undo"}, 0)
	if len(afterEndedPage.Events) != 0 {
		t.Fatalf("late WS turn.started/turn.ended for HTTP-undone turn should not publish view: %+v", afterEndedPage.Events)
	}
	afterActivityPage := service.bus.Poll(ctx, beforeActivitySeq, []string{"activity"}, 0)
	if len(afterActivityPage.Events) != 0 {
		t.Fatalf("late WS turn.started/turn.ended for HTTP-undone turn should not publish activity: %+v", afterActivityPage.Events)
	}
	service.mu.Lock()
	afterLateFrames := service.cache["s-ka-undo"]
	service.mu.Unlock()
	if len(afterLateFrames.turns) != 1 || afterLateFrames.turns[0].TurnID != "t-user" {
		t.Fatalf("late WS turns/turn.ended frames resurrected HTTP-undone turn: %+v", afterLateFrames.turns)
	}
}

func TestIdleKeepAliveHTTPUndoAndWSTurnsPublishNeverReorder(t *testing.T) {
	ctx := context.Background()
	repoDir := t.TempDir()

	var undoDone atomic.Bool
	handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.Method == http.MethodGet && r.URL.Path == "/api/v1/sessions/s-ka-order":
			writeNativeTestEnvelope(w, map[string]any{
				"id":                  "s-ka-order",
				"title":               "KeepAliveOrder",
				"updated_at":          "2026-12-04T10:00:00Z",
				"status":              "idle",
				"pending_interaction": "none",
				"cwd":                 repoDir,
				"metadata":            map[string]any{"cwd": repoDir},
			})
		case r.Method == http.MethodGet && r.URL.Path == "/api/v1/sessions/s-ka-order/agents/main/turns":
			turns := []NativeTurn{
				{
					TurnID: "t-user",
					Status: "completed",
					Items: []NativeItem{
						{ItemID: "m-u1", Type: "user_message", Text: "hello"},
						{ItemID: "m-a1", Type: "assistant_message", Text: "hi"},
					},
				},
			}
			if !undoDone.Load() {
				turns = append(turns, NativeTurn{
					TurnID: "t-ka",
					Status: "completed",
					Items: []NativeItem{
						{ItemID: "m-ka-u", Type: "user_message", Text: idleKeepAlivePrompt},
						{ItemID: "m-ka-a", Type: "assistant_message", Text: "1"},
					},
				})
			}
			writeNativeTestEnvelope(w, map[string]any{"turns": turns})
		case r.Method == http.MethodGet && r.URL.Path == "/api/v1/sessions/s-ka-order/goal":
			writeNativeTestEnvelope(w, nil)
		case r.Method == http.MethodPost && r.URL.Path == "/api/v1/sessions/s-ka-order:undo":
			undoDone.Store(true)
			writeNativeTestEnvelope(w, map[string]any{"removed_turn_ids": []string{"t-ka"}})
		default:
			writeNativeTestEnvelope(w, map[string]any{})
		}
	})

	service, _ := newAutomationTestService(t, handler)
	service.idleVerifyPoll = 2 * time.Millisecond
	service.verifyWindow = 3 * time.Second
	service.mu.Lock()
	service.cache["s-ka-order"] = cachedSession{
		session: NativeSession{
			ID:                 "s-ka-order",
			Title:              "KeepAliveOrder",
			UpdatedAt:          "2026-12-04T10:00:00Z",
			CWD:                repoDir,
			Status:             "idle",
			PendingInteraction: "none",
		},
		turns: []NativeTurn{
			{TurnID: "t-user", Status: "completed"},
			{TurnID: "t-ka", Status: "completed"},
		},
		turnsKnown: true,
		goalKnown:  true,
		revision:   1,
	}
	service.mu.Unlock()

	startSeq := service.bus.Poll(ctx, 0, []string{"session:s-ka-order", "activity"}, 0).Next
	stopBurst := make(chan struct{})
	stopReader := make(chan struct{})
	var allEvents []Event
	var readerReset bool
	var readerWG sync.WaitGroup
	readerWG.Add(1)
	go func() {
		defer readerWG.Done()
		cursor := startSeq
		for {
			page := service.bus.Poll(ctx, cursor, []string{"session:s-ka-order", "activity"}, 5*time.Millisecond)
			if page.Reset {
				readerReset = true
			}
			if len(page.Events) > 0 {
				allEvents = append(allEvents, page.Events...)
				cursor = page.Next
			}
			select {
			case <-stopReader:
				// Final non-blocking drain
				tail := service.bus.Poll(ctx, cursor, []string{"session:s-ka-order", "activity"}, 0)
				if tail.Reset {
					readerReset = true
				}
				allEvents = append(allEvents, tail.Events...)
				return
			default:
			}
		}
	}()

	var wg sync.WaitGroup
	wg.Add(2)
	go func() {
		defer wg.Done()
		for {
			select {
			case <-stopBurst:
				return
			default:
			}
			service.applyFrame(NativeFrame{
				Type:      "turns",
				SessionID: "s-ka-order",
				Turns: []NativeTurn{
					{TurnID: "t-user", Status: "completed"},
					{TurnID: "t-ka", Status: "completed"},
				},
			})
			time.Sleep(100 * time.Microsecond)
		}
	}()
	go func() {
		defer wg.Done()
		for {
			select {
			case <-stopBurst:
				return
			default:
			}
			service.applyFrame(NativeFrame{
				Type:      "turn.ended",
				SessionID: "s-ka-order",
				TurnID:    "t-ka",
				Turn:      NativeTurn{TurnID: "t-ka", Status: "completed"},
			})
			time.Sleep(100 * time.Microsecond)
		}
	}()

	service.completeIdleKeepAlive(idleKeepAliveJob{
		sessionID:     "s-ka-order",
		preLastTurnID: "t-user",
		cwd:           repoDir,
		userMessageID: "m-ka-u",
		message:       idleKeepAlivePrompt,
	})
	if undoDone.Load() {
		t.Fatal("completeIdleKeepAlive must never invoke HTTP :undo")
	}
	undoDone.Store(true)
	service.applyFrame(NativeFrame{
		Type:      "turns.removed",
		SessionID: "s-ka-order",
		TurnIDs:   []string{"t-ka"},
	})
	// Let WS snapshot + turn.ended bursts keep firing briefly after turns.removed completes.
	time.Sleep(15 * time.Millisecond)
	close(stopBurst)
	wg.Wait()
	close(stopReader)
	readerWG.Wait()
	if readerReset {
		t.Fatal("event bus ring buffer overflowed (page.Reset=true); boundary evidence may have been lost")
	}
	if len(allEvents) == 0 {
		t.Fatal("expected published session views on bus")
	}
	sawRemoved := false
	removedSeq := int64(0)
	for _, evt := range allEvents {
		switch evt.Scope {
		case "session:s-ka-order":
			view, ok := evt.Value.(SessionView)
			if !ok {
				continue
			}
			hasKA := false
			for _, turn := range view.Turns {
				if turn.TurnID == "t-ka" {
					hasKA = true
				}
			}
			if !hasKA {
				if !sawRemoved {
					sawRemoved = true
					removedSeq = evt.Sequence
				}
			} else if sawRemoved {
				t.Fatalf("stale WS turns snapshot re-introduced removed turn t-ka AFTER post-undo SessionView was published (undoSeq=%d seq=%d)", removedSeq, evt.Sequence)
			}
		case "activity":
			if !sawRemoved {
				continue
			}
			if act, ok := evt.Value.(*activityEvent); ok && act != nil && act.SessionID == "s-ka-order" && act.TurnID == "t-ka" {
				t.Fatalf("stale activity event (%s) for removed turn t-ka published AFTER post-undo SessionView (undoSeq=%d seq=%d)", act.Type, removedSeq, evt.Sequence)
			}
		}
	}
	if !sawRemoved {
		t.Fatal("expected at least one post-undo SessionView without t-ka on bus")
	}
}
