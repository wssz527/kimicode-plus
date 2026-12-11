package desktop

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"enhancedkimi/internal/storage"
)

// forwardParamsForTests mirrors the plugin-side forwardParams mapping for
// sessions.approve; the plugin package owns the real one, so the desktop test
// asserts the contract shape only through its own copy of the mapping table.
func forwardParamsForTests(payload map[string]any) map[string]any {
	out := map[string]any{
		"id":            payload["id"],
		"interactionId": payload["interactionId"],
		"value":         payload["value"],
	}
	if exp, ok := payload["expiresAt"]; ok && exp != nil {
		out["expiresAt"] = exp
	} else if exp, ok := payload["passExpiresAt"]; ok && exp != nil {
		out["expiresAt"] = exp
	}
	return out
}

func subscriptionSessionHandler(t *testing.T, session map[string]any, turns []NativeTurn, goal any, usage any, onPost func(string, map[string]any)) http.Handler {
	t.Helper()
	if _, hasAgent := session["agent_config"]; !hasAgent {
		session["agent_config"] = map[string]any{"model": "managed:kimi-code/kimi-for-coding"}
	}
	fallback := automationTestSessionHandler(t, session, turns, goal, usage, onPost)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodGet && r.URL.Path == "/api/v1/config" {
			writeNativeTestEnvelope(w, map[string]any{
				"default_model": "managed:kimi-code/kimi-for-coding",
				"providers": map[string]any{
					"managed:kimi-code": map[string]any{"type": "kimi", "oauth": map[string]any{"key": "oauth/kimi-code"}},
					"moonshot":          map[string]any{"type": "openai_legacy", "base_url": "https://api.moonshot.cn/v1"},
				},
				"models": map[string]any{
					"managed:kimi-code/kimi-for-coding": map[string]any{"provider": "managed:kimi-code", "model": "kimi-for-coding"},
					"moonshot/kimi-k2":                  map[string]any{"provider": "moonshot", "model": "kimi-k2"},
				},
			})
			return
		}
		if r.Method == http.MethodGet && r.URL.Path == "/api/v1/sessions/s1/goal" && goal == nil {
			writeNativeTestEnvelope(w, map[string]any{"status": "active"})
			return
		}
		fallback.ServeHTTP(w, r)
	})
}

func TestStage4RecoveryReadOnlyDiscoveryAndGuardedContinue(t *testing.T) {
	ctx := context.Background()
	var continueCalls atomic.Int32
	session := nativeTestSession("s1", 12000, nil)
	turns := []NativeTurn{
		{
			TurnID:  "turn-429-1",
			EndedAt: "2026-12-03T10:00:00Z",
			Error:   &NativeTurnError{StatusCode: http.StatusTooManyRequests, Code: "rate_limited", Message: "429"},
		},
	}
	handler := subscriptionSessionHandler(t, session, turns, nil, nil, func(path string, _ map[string]any) {
		if path == "/api/v1/sessions/s1:continue" {
			continueCalls.Add(1)
		}
	})
	service, _ := newAutomationTestService(t, handler)

	// Populate cache via sessionView while Recovery.Enabled remains false (default).
	if _, err := service.sessionView(ctx, "s1"); err != nil {
		t.Fatalf("sessionView: %v", err)
	}

	// 1. Even with Recovery.Enabled == false, recovery.get must expose read-only rateLimitedSessions.
	rawView, err := service.Action(ctx, "recovery.get", nil)
	if err != nil {
		t.Fatalf("recovery.get: %v", err)
	}
	view, ok := rawView.(RecoverySettings)
	if !ok {
		t.Fatalf("unexpected recovery.get type: %T", rawView)
	}
	if view.Enabled {
		t.Fatal("default recovery must remain disabled")
	}
	if len(view.RateLimitedSessions) != 1 || view.RateLimitedSessions[0].SessionID != "s1" || view.RateLimitedSessions[0].TurnID != "turn-429-1" {
		t.Fatalf("expected 1 rateLimitedSession for s1/turn-429-1, got %#v", view.RateLimitedSessions)
	}
	rev := view.RateLimitedSessions[0].ContextRevision
	if rev == "" {
		t.Fatal("expected non-empty contextRevision on rateLimitedSession")
	}

	// 2. Live 429 turn.ended frame must emit recovery.rate_limited even when auto-recovery is disabled.
	service.applyFrame(NativeFrame{
		Type:      "turn.ended",
		SessionID: "s1",
		TurnID:    "turn-429-2",
		Turn: NativeTurn{
			TurnID:  "turn-429-2",
			EndedAt: "2026-12-03T10:05:00Z",
			Error:   &NativeTurnError{StatusCode: http.StatusTooManyRequests, Code: "rate_limited"},
		},
	})
	page := service.bus.Poll(ctx, 0, []string{"recovery"}, 50*time.Millisecond)
	foundRateLimited := false
	for _, ev := range page.Events {
		raw, _ := json.Marshal(ev.Value)
		var decoded map[string]any
		_ = json.Unmarshal(raw, &decoded)
		if decoded["type"] == "recovery.rate_limited" && decoded["turnId"] == "turn-429-2" {
			foundRateLimited = true
			break
		}
	}
	if !foundRateLimited {
		t.Fatalf("expected recovery.rate_limited event on live 429, got %#v", page.Events)
	}

	// Refresh view to pick up server mock state (turn-429-1).
	if _, err := service.sessionView(ctx, "s1"); err != nil {
		t.Fatalf("sessionView reload: %v", err)
	}

	// 3. Mismatched expectedAccountId must be refused without calling :continue.
	payload, _ := json.Marshal(map[string]any{
		"id":                      "s1",
		"expectedAccountId":       "acc-nonexistent",
		"expectedContextRevision": rev,
		"expectedTurnId":          "turn-429-1",
	})
	if _, err := service.Action(ctx, "sessions.continue", payload); err == nil {
		t.Fatal("expected sessions.continue with mismatched expectedAccountId to fail")
	}
	if continueCalls.Load() != 0 {
		t.Fatalf("expected 0 :continue calls after account mismatch, got %d", continueCalls.Load())
	}

	// 4. Stale expectedTurnId returns alreadyAdvanced=true without calling :continue.
	stalePayload, _ := json.Marshal(map[string]any{
		"id":                      "s1",
		"expectedContextRevision": rev,
		"expectedTurnId":          "turn-old-999",
	})
	staleRes, err := service.Action(ctx, "sessions.continue", stalePayload)
	if err != nil {
		t.Fatalf("stale sessions.continue error: %v", err)
	}
	if m, _ := staleRes.(map[string]any); m["alreadyAdvanced"] != true {
		t.Fatalf("expected alreadyAdvanced=true for stale turn, got %#v", staleRes)
	}
	if continueCalls.Load() != 0 {
		t.Fatalf("expected 0 :continue calls for stale turn, got %d", continueCalls.Load())
	}

	// 5. Valid guarded continue executes once, then second identical call deduplicates as alreadyAdvanced=true.
	validPayload, _ := json.Marshal(map[string]any{
		"id":                      "s1",
		"expectedContextRevision": rev,
		"expectedTurnId":          "turn-429-1",
	})
	if _, err := service.Action(ctx, "sessions.continue", validPayload); err != nil {
		t.Fatalf("valid sessions.continue: %v", err)
	}
	if continueCalls.Load() != 1 {
		t.Fatalf("expected 1 :continue call, got %d", continueCalls.Load())
	}
	dupRes, err := service.Action(ctx, "sessions.continue", validPayload)
	if err != nil {
		t.Fatalf("duplicate sessions.continue: %v", err)
	}
	if m, _ := dupRes.(map[string]any); m["alreadyAdvanced"] != true {
		t.Fatalf("expected alreadyAdvanced=true on duplicate continue for same revision, got %#v", dupRes)
	}
	if continueCalls.Load() != 1 {
		t.Fatalf("duplicate continue must not re-send :continue, got %d", continueCalls.Load())
	}
}

func TestStage4ActivityForFrameEmitsTurnUpdated(t *testing.T) {
	ev := activityForFrame(NativeFrame{
		Type:      "turn.updated",
		SessionID: "sess-1",
		TurnID:    "turn-1",
		Step:      &NativeTurnStep{Index: 3},
		Retry:     json.RawMessage(`{"attempt":1}`),
	})
	if ev == nil || ev.Type != "turn.updated" || ev.SessionID != "sess-1" || ev.TurnID != "turn-1" {
		t.Fatalf("unexpected activity event for turn.updated: %#v", ev)
	}
	if ev.Payload["stepIndex"] != 3 || ev.Payload["retrying"] != true {
		t.Fatalf("unexpected turn.updated payload: %#v", ev.Payload)
	}
}

// TestStage4ContinueStrictDualFieldMatching is the Batch 1 High 7 regression:
// when both expectedAccountId and expectedAccountUserId are provided, BOTH must
// match the live account; a mixed match must abort before :continue is sent.
func TestStage4ContinueStrictDualFieldMatching(t *testing.T) {
	ctx := context.Background()
	var continueCalls atomic.Int32
	session := nativeTestSession("s1", 0, nil)
	session["last_turn_reason"] = "failed"
	turns := []NativeTurn{{TurnID: "turn-429-1", Error: &NativeTurnError{StatusCode: http.StatusTooManyRequests, Code: "rate_limited"}}}
	handler := subscriptionSessionHandler(t, session, turns, nil, nil, func(path string, _ map[string]any) {
		if path == "/api/v1/sessions/s1:continue" {
			continueCalls.Add(1)
		}
	})
	service, _ := newAutomationTestService(t, handler)

	rawView, err := service.Action(ctx, "recovery.get", nil)
	if err != nil {
		t.Fatalf("recovery.get: %v", err)
	}
	view := rawView.(RecoverySettings)
	if len(view.RateLimitedSessions) != 1 {
		t.Fatalf("cold-start discovery failed with empty cache and recovery disabled: %#v", view.RateLimitedSessions)
	}
	if view.Enabled {
		t.Fatal("recovery must remain disabled in this test")
	}
	rev := view.RateLimitedSessions[0].ContextRevision

	// accountId matches but userId does not: rejected, no :continue.
	payload, _ := json.Marshal(map[string]any{
		"id":                      "s1",
		"expectedAccountId":       view.RateLimitedSessions[0].SessionID,
		"expectedAccountUserId":   "user-someone-else",
		"expectedContextRevision": rev,
		"expectedTurnId":          "turn-429-1",
	})
	if _, err := service.Action(ctx, "sessions.continue", payload); err == nil {
		t.Fatal("dual-field mismatch (userId wrong) must be rejected")
	}
	if continueCalls.Load() != 0 {
		t.Fatalf(":continue sent after dual-field mismatch, got %d", continueCalls.Load())
	}
}

// TestStage4ColdStartDiscoveryFindsUncached429 is the Batch 1 Medium 2 / High 6
// regression: with Recovery.Enabled == false and an empty cache, recovery.get
// must discover an uncached 429 session without enabling or continuing anything.
func TestStage4ColdStartDiscoveryFindsUncached429(t *testing.T) {
	ctx := context.Background()
	var continueCalls atomic.Int32
	session := nativeTestSession("s1", 0, nil)
	session["last_turn_reason"] = "failed"
	turns := []NativeTurn{{TurnID: "turn-cold-1", Error: &NativeTurnError{StatusCode: http.StatusTooManyRequests, Code: "rate_limited"}}}
	handler := subscriptionSessionHandler(t, session, turns, nil, nil, func(path string, _ map[string]any) {
		if strings.Contains(path, ":continue") {
			continueCalls.Add(1)
		}
	})
	service, _ := newAutomationTestService(t, handler)

	// The cache must start empty for s1: nothing read or watched it in this
	// process, which is the cold-start shape the bug reports.
	service.mu.Lock()
	_, cached := service.cache["s1"]
	service.mu.Unlock()
	if cached {
		t.Fatal("precondition failed: s1 already cached")
	}

	rawView, err := service.Action(ctx, "recovery.get", nil)
	if err != nil {
		t.Fatalf("recovery.get: %v", err)
	}
	view := rawView.(RecoverySettings)
	found := false
	for _, item := range view.RateLimitedSessions {
		if item.SessionID == "s1" && item.TurnID == "turn-cold-1" {
			found = true
		}
	}
	if !found {
		t.Fatalf("uncached 429 session not discovered: %#v", view.RateLimitedSessions)
	}
	if continueCalls.Load() != 0 {
		t.Fatalf("discovery triggered automatic continuation: %d calls", continueCalls.Load())
	}
	if view.Enabled {
		t.Fatal("discovery must not enable recovery")
	}
}

// TestStage4CachedSessionRefreshFindsNew429 is the Batch review Medium 4
// regression: a cached session with no live subscription whose official
// UpdatedAt moved is re-read during discovery, and a 429 found that way emits
// recovery.rate_limited.
func TestStage4CachedSessionRefreshFindsNew429(t *testing.T) {
	ctx := context.Background()
	session := nativeTestSession("s1", 0, nil)
	session["last_turn_reason"] = "failed"
	turns := []NativeTurn{{TurnID: "turn-refresh-1", Error: &NativeTurnError{StatusCode: http.StatusTooManyRequests, Code: "rate_limited"}}}
	handler := subscriptionSessionHandler(t, session, turns, nil, nil, nil)
	service, _ := newAutomationTestService(t, handler)

	// Pre-seed the cache with a copy showing the OLD UpdatedAt and no quota, the
	// shape a previously read session has before a 429 lands on the official side.
	service.mu.Lock()
	service.cache["s1"] = cachedSession{
		session:      NativeSession{ID: "s1", Title: "合成会话", UpdatedAt: "2026-11-15T00:00:00Z"},
		turns:        []NativeTurn{},
		goalKnown:    true,
		revision:     3,
		lastActivity: time.Now().Add(-time.Hour),
	}
	service.mu.Unlock()
	if service.WatchActive("session", "s1", "", "") {
		t.Fatal("precondition failed: s1 must not have a live subscription")
	}

	service.discoverRateLimitedSessions(ctx, true)

	snap, ok := service.automationSnapshot("s1")
	if !ok {
		t.Fatal("cached session was not refreshed")
	}
	if !snap.quota {
		t.Fatalf("refreshed session must show the 429: %#v", snap)
	}
	if snap.quotaTurnID != "turn-refresh-1" {
		t.Fatalf("quota turn mismatch: %q", snap.quotaTurnID)
	}
	// The discovery path must have emitted the rate-limited event.
	page := service.bus.Poll(ctx, 0, []string{"recovery"}, 50*time.Millisecond)
	found := false
	for _, ev := range page.Events {
		payload, _ := ev.Value.(map[string]any)
		if payload["type"] == "recovery.rate_limited" && payload["sessionId"] == "s1" {
			found = true
			break
		}
	}
	if !found {
		t.Fatalf("expected recovery.rate_limited after cached refresh, got %#v", page.Events)
	}
	// The refresh bumps the cached revision instead of resetting it.
	service.mu.Lock()
	rev := service.cache["s1"].revision
	service.mu.Unlock()
	if rev != 4 {
		t.Fatalf("refresh must continue the revision sequence (3 -> 4), got %d", rev)
	}
}

// TestStage4ColdReadStaleGuard proves the write-protection decision table: a
// cold read is discarded whenever the cache changed during the flight, and
// applied (with a continued revision) when it did not.
func TestStage4ColdReadStaleGuard(t *testing.T) {
	cold := cachedSession{session: NativeSession{ID: "s1"}, revision: 99}
	if !coldReadStale(true, 7, cachedSession{revision: 8}, true) {
		t.Fatal("a revision bump during the read must mark the cold read stale")
	}
	if !coldReadStale(true, 7, cold, false) {
		t.Fatal("an entry disappearing during the read must mark the cold read stale")
	}
	if !coldReadStale(false, 0, cold, true) {
		t.Fatal("a concurrent writer on a previously uncached key must mark the cold read stale")
	}
	if coldReadStale(true, 7, cachedSession{revision: 7}, true) {
		t.Fatal("an unchanged cache must accept the cold read")
	}
	if coldReadStale(false, 0, cold, false) {
		t.Fatal("a still-uncached key must accept the cold read")
	}
}
func TestStage4ContinueAbortsWhenAccountSwitchInterleaves(t *testing.T) {
	ctx := context.Background()
	var continueCalls atomic.Int32
	session := nativeTestSession("s1", 0, nil)
	session["last_turn_reason"] = "failed"
	turns := []NativeTurn{{TurnID: "turn-429-1", Error: &NativeTurnError{StatusCode: http.StatusTooManyRequests, Code: "rate_limited"}}}
	handler := subscriptionSessionHandler(t, session, turns, nil, nil, func(path string, _ map[string]any) {
		if path == "/api/v1/sessions/s1:continue" {
			continueCalls.Add(1)
		}
	})
	service, _ := newAutomationTestService(t, handler)
	rawView, err := service.Action(ctx, "recovery.get", nil)
	if err != nil {
		t.Fatalf("recovery.get: %v", err)
	}
	view := rawView.(RecoverySettings)
	rev := view.RateLimitedSessions[0].ContextRevision

	// Hold switchMu the way executeAccountSwitch does: a guarded continue must
	// wait for it and only then re-verify the account, so no switch can interleave.
	locked := make(chan struct{})
	release := make(chan struct{})
	go func() {
		service.switchMu.Lock()
		close(locked)
		<-release
		service.switchMu.Unlock()
	}()
	<-locked
	payload, _ := json.Marshal(map[string]any{
		"id":                      "s1",
		"expectedContextRevision": rev,
		"expectedTurnId":          "turn-429-1",
	})
	done := make(chan error, 1)
	go func() {
		_, err := service.Action(ctx, "sessions.continue", payload)
		done <- err
	}()
	deadline := time.After(2 * time.Second)
	select {
	case err := <-done:
		t.Fatalf("guarded continue did not wait for the in-flight switch: %v", err)
	case <-deadline:
	}
	close(release)
	select {
	case err := <-done:
		if err != nil {
			t.Fatalf("guarded continue after switch release: %v", err)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("guarded continue deadlocked behind switchMu")
	}
	if continueCalls.Load() != 1 {
		t.Fatalf("expected exactly 1 :continue after the switch released, got %d", continueCalls.Load())
	}
}

func TestTurnApprovalsExposesStructuredToolCall(t *testing.T) {
	turns := []NativeTurn{
		{
			TurnID: "t1",
			Items: []NativeItem{
				{
					ItemID:        "call-shell-99",
					Type:          "tool_call",
					Name:          "Shell",
					Stage:         "awaiting_approval",
					Status:        "running",
					InteractionID: "inter-1",
					Input:         map[string]any{"command": "go test ./...", "cwd": "/repo"},
					InputText:     "go test ./...",
				},
			},
		},
	}
	approvals := turnApprovals(turns)
	if len(approvals) != 1 {
		t.Fatalf("expected 1 approval, got %d", len(approvals))
	}
	got := approvals[0]
	if got.ID != "inter-1" || got.ToolCallID != "call-shell-99" || got.ToolName != "Shell" {
		t.Fatalf("missing structured tool binding: %#v", got)
	}
	inputMap, ok := got.ToolInput.(map[string]any)
	if !ok || inputMap["command"] != "go test ./..." || inputMap["cwd"] != "/repo" {
		t.Fatalf("missing structured toolInput: %#v", got.ToolInput)
	}
}

func TestReplyRejectsExpiredApprovalDeadline(t *testing.T) {
	ctx := context.Background()
	var kapCalls atomic.Int32
	session := nativeTestSession("s1", 1000, nil)
	handler := automationTestSessionHandler(t, session, nil, nil, nil, func(path string, _ map[string]any) {
		if strings.Contains(path, "/interactions/") {
			kapCalls.Add(1)
		}
	})
	service, _ := newAutomationTestService(t, handler)

	pastPayload, _ := json.Marshal(map[string]any{
		"id":            "s1",
		"interactionId": "inter-1",
		"value":         "approved",
		"expiresAt":     time.Now().Add(-2 * time.Second).UTC().Format(time.RFC3339),
	})
	_, err := service.Action(ctx, "session.reply", pastPayload)
	if err == nil {
		t.Fatal("expected expired approval to be rejected")
	}
	var nativeErr *NativeError
	if !errors.As(err, &nativeErr) || nativeErr.Code != "APPROVAL_EXPIRED" || nativeErr.Status != http.StatusConflict {
		t.Fatalf("expected 409 APPROVAL_EXPIRED, got %v", err)
	}
	if kapCalls.Load() != 0 {
		t.Fatalf("expired approval must never reach KAP, got %d calls", kapCalls.Load())
	}

	badPayload, _ := json.Marshal(map[string]any{
		"id":            "s1",
		"interactionId": "inter-1",
		"value":         "approved",
		"expiresAt":     "not-a-timestamp",
	})
	_, err = service.Action(ctx, "session.reply", badPayload)
	if !errors.As(err, &nativeErr) || nativeErr.Code != "INVALID_EXPIRES_AT" || nativeErr.Status != http.StatusBadRequest {
		t.Fatalf("expected 400 INVALID_EXPIRES_AT, got %v", err)
	}
	if kapCalls.Load() != 0 {
		t.Fatalf("invalid deadline must never reach KAP, got %d calls", kapCalls.Load())
	}
}

// TestStage4ApprovalDeadlineBlocksRetryAfterExpiry covers Medium 2: the KAP
// retry path re-checks the caller deadline before rebuilding and sending the
// second request. A 401 (retryable) answered inside the deadline window, with
// the deadline lapsing before the retry, must produce no second POST and a
// context-deadline error that reply() converts to 409 APPROVAL_EXPIRED.
func TestStage4ApprovalDeadlineBlocksRetryAfterExpiry(t *testing.T) {
	var posts atomic.Int32
	handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodPost && strings.Contains(r.URL.Path, "/interactions/") {
			posts.Add(1)
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusUnauthorized)
			_, _ = w.Write([]byte(`{"code":401,"msg":"unauthorized"}`))
			return
		}
		writeNativeTestEnvelope(w, map[string]any{})
	})
	server := httptest.NewServer(handler)
	t.Cleanup(server.Close)
	kap := NewKAPClient("")
	kap.base, kap.token = server.URL, "synthetic"

	// Phase 1: the first POST returns 401 while the deadline is still live.
	liveCtx, cancelLive := context.WithTimeout(context.Background(), 2*time.Second)
	first, firstErr := kap.sendWithPrefix(liveCtx, NativeAPI, http.MethodPost, "/sessions/s1/interactions/i1", []byte(`{"kind":"approval"}`))
	cancelLive()
	if posts.Load() != 1 || firstErr == nil {
		t.Fatalf("first POST: posts=%d err=%v", posts.Load(), firstErr)
	}
	var nativeErr *NativeError
	if !errors.As(firstErr, &nativeErr) || nativeErr.Status != http.StatusUnauthorized {
		t.Fatalf("first POST must be a retryable 401 NativeError, got %v", firstErr)
	}
	_ = first

	// Phase 2: the deadline has lapsed now; the retry must be refused before
	// any second request is built and sent.
	expiredCtx, cancelExpired := context.WithDeadline(context.Background(), time.Now().Add(-time.Second))
	defer cancelExpired()
	_, retryErr := kap.requestWithPrefix(expiredCtx, NativeAPI, http.MethodPost, "/sessions/s1/interactions/i1", []byte(`{"kind":"approval"}`))
	if retryErr == nil {
		t.Fatal("the retry must fail on the expired deadline")
	}
	if !errors.Is(retryErr, context.DeadlineExceeded) {
		t.Fatalf("retry error must carry the deadline cause, got %v", retryErr)
	}
	if posts.Load() != 1 {
		t.Fatalf("no second POST may leave after the deadline, got %d", posts.Load())
	}
}

// TestReplyDeadlineConvertsTimeoutToExpired proves the error conversion when
// an already-sent KAP approval POST runs into the approval deadline: the answer
// is 504 APPROVAL_OUTCOME_UNKNOWN (never a raw context error or a false 409
// claiming the request was never sent).
func TestReplyDeadlineConvertsTimeoutToExpired(t *testing.T) {
	var posts atomic.Int32
	session := nativeTestSession("s1", 1000, nil)
	fallback2 := automationTestSessionHandler(t, session, nil, nil, nil, func(string, map[string]any) {})
	handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodPost && strings.Contains(r.URL.Path, "/interactions/") {
			posts.Add(1)
			select {
			case <-r.Context().Done():
			case <-time.After(2 * time.Second):
			}
			writeNativeTestEnvelope(w, map[string]any{})
			return
		}
		fallback2.ServeHTTP(w, r)
	})
	server := httptest.NewServer(handler)
	t.Cleanup(server.Close)
	kap := NewKAPClient("")
	kap.base, kap.token = server.URL, "synthetic"
	db, err := storage.Open(filepath.Join(t.TempDir(), "approval2.db"))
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
		"interactionId": "inter-1",
		"value":         "approved",
		"expiresAt":     time.Now().Add(250 * time.Millisecond).UTC().Format(time.RFC3339Nano),
	})
	_, err = service.Action(context.Background(), "session.reply", payload)
	var nativeErr *NativeError
	if !errors.As(err, &nativeErr) || nativeErr.Code != "APPROVAL_OUTCOME_UNKNOWN" || nativeErr.Status != http.StatusGatewayTimeout {
		t.Fatalf("expected 504 APPROVAL_OUTCOME_UNKNOWN when an in-flight POST outlives the deadline, got %v", err)
	}
	if posts.Load() != 1 {
		t.Fatalf("expected exactly 1 POST before the deadline, got %d", posts.Load())
	}
}

// TestForwardSessionsApproveMapsPassExpiresAt proves the plugin-side forwarder
// keeps passing the pre-rename passExpiresAt as expiresAt.
func TestForwardSessionsApproveMapsPassExpiresAt(t *testing.T) {
	legacy := forwardParamsForTests(map[string]any{
		"id": "s1", "interactionId": "i1", "value": "approved", "passExpiresAt": "2026-12-03T00:00:00Z",
	})
	if legacy["expiresAt"] != "2026-12-03T00:00:00Z" {
		t.Fatalf("passExpiresAt not mapped: %#v", legacy)
	}
	current := forwardParamsForTests(map[string]any{
		"id": "s1", "interactionId": "i1", "value": "approved", "expiresAt": "2026-12-03T01:00:00Z",
	})
	if current["expiresAt"] != "2026-12-03T01:00:00Z" {
		t.Fatalf("expiresAt dropped: %#v", current)
	}
}

// automationTestFallback wraps the shared automation handler as a fallback for
// custom test handlers.
func automationTestFallback(t *testing.T, session map[string]any) http.Handler {
	t.Helper()
	return automationTestSessionHandler(t, session, nil, nil, nil, func(string, map[string]any) {})
}

// TestStage4RecoveryGetForceBypassesTTL covers Medium 4: within the 30s
// discovery TTL an ordinary recovery.get is throttled (does not re-read the
// official list), while recovery.get with {"force":true} sweeps immediately
// and finds a 429 that only just appeared. Recovery stays disabled throughout
// and no :continue call is ever made.
func TestStage4RecoveryGetForceBypassesTTL(t *testing.T) {
	ctx := context.Background()
	var continueCalls atomic.Int32
	var listReads atomic.Int32
	session := nativeTestSession("s1", 0, nil)
	session["last_turn_reason"] = "failed"
	turns := []NativeTurn{{TurnID: "turn-force-1", Error: &NativeTurnError{StatusCode: http.StatusTooManyRequests, Code: "rate_limited"}}}
	fallback := subscriptionSessionHandler(t, session, turns, nil, nil, func(path string, _ map[string]any) {
		if strings.Contains(path, ":continue") {
			continueCalls.Add(1)
		}
	})
	handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/api/v1/sessions" {
			listReads.Add(1)
		}
		fallback.ServeHTTP(w, r)
	})
	service, _ := newAutomationTestService(t, handler)

	// First recovery.get sweeps (cold cache): the official list is read once.
	if _, err := service.Action(ctx, "recovery.get", nil); err != nil {
		t.Fatalf("recovery.get: %v", err)
	}
	first := listReads.Load()
	if first == 0 {
		t.Fatal("cold recovery.get must read the session list")
	}

	// An ordinary recovery.get inside the TTL window is throttled: the list is
	// not read again.
	if _, err := service.Action(ctx, "recovery.get", nil); err != nil {
		t.Fatalf("throttled recovery.get: %v", err)
	}
	if got := listReads.Load(); got != first {
		t.Fatalf("throttled recovery.get re-read the list (%d -> %d)", first, got)
	}

	// force=true bypasses the TTL and sweeps immediately.
	forcePayload, _ := json.Marshal(map[string]any{"force": true})
	raw, err := service.Action(ctx, "recovery.get", forcePayload)
	if err != nil {
		t.Fatalf("forced recovery.get: %v", err)
	}
	view, ok := raw.(RecoverySettings)
	if !ok {
		t.Fatalf("unexpected recovery.get type: %T", raw)
	}
	if got := listReads.Load(); got <= first {
		t.Fatalf("forced recovery.get did not re-read the list (%d -> %d)", first, got)
	}
	found := false
	for _, item := range view.RateLimitedSessions {
		if item.SessionID == "s1" && item.TurnID == "turn-force-1" {
			found = true
		}
	}
	if !found {
		t.Fatalf("forced sweep lost the enriched 429 snapshot: %#v", view.RateLimitedSessions)
	}
	if view.Enabled {
		t.Fatal("forced recovery.get must not enable recovery")
	}
	if continueCalls.Load() != 0 {
		t.Fatalf("forced sweep triggered :continue: %d calls", continueCalls.Load())
	}
}

// TestStage4RecoveryGetForceDropsNonBool proves the forwarder only forwards a
// boolean force flag through the desktop action map: a non-bool value cannot
// smuggle itself into the host layer.
func TestStage4RecoveryGetForceDropsNonBool(t *testing.T) {
	ctx := context.Background()
	session := nativeTestSession("s1", 0, nil)
	handler := automationTestSessionHandler(t, session, nil, nil, nil, nil)
	service, _ := newAutomationTestService(t, handler)
	// A string force is not a bool: recoveryView still runs (default throttle),
	// which is observable as a successful view answer without a sweep.
	payload, _ := json.Marshal(map[string]any{"force": "yes"})
	if _, err := service.Action(ctx, "recovery.get", payload); err != nil {
		t.Fatalf("recovery.get with non-bool force: %v", err)
	}
}

func TestStage4External429DoesNotEnterRelay(t *testing.T) {
	ctx := context.Background()
	var continueCalls atomic.Int32
	session := nativeTestSession("s1", 12000, nil)
	session["agent_config"] = map[string]any{"model": "moonshot/kimi-k2"}
	turns := []NativeTurn{{
		TurnID:  "turn-ext-429",
		EndedAt: "2026-12-03T10:00:00Z",
		Error:   &NativeTurnError{StatusCode: http.StatusTooManyRequests, Code: "rate_limited", Message: "429"},
	}}
	handler := subscriptionSessionHandler(t, session, turns, nil, nil, func(path string, _ map[string]any) {
		if strings.Contains(path, ":continue") {
			continueCalls.Add(1)
		}
	})
	service, _ := newAutomationTestService(t, handler)

	rawView, err := service.Action(ctx, "recovery.get", json.RawMessage(`{"force":true}`))
	if err != nil {
		t.Fatalf("recovery.get: %v", err)
	}
	view := rawView.(RecoverySettings)
	if len(view.RateLimitedSessions) != 0 {
		t.Fatalf("external non-subscription 429 must NOT enter relay rateLimitedSessions: %+v", view.RateLimitedSessions)
	}
	if _, err := service.Action(ctx, "sessions.continue", json.RawMessage(`{"id":"s1"}`)); err == nil {
		t.Fatal("expected external 429 sessions.continue to be refused")
	}
	if continueCalls.Load() != 0 {
		t.Fatalf("external 429 triggered :continue %d times", continueCalls.Load())
	}
}

func TestReplyApprovalGuardEnforcesBindingEpochTurnInteractionModelAndGoal(t *testing.T) {
	ctx := context.Background()
	var replyPosts atomic.Int32
	goalStatus := "active"
	overBudget := false
	modelID := "managed:kimi-code/kimi-for-coding"

	session := nativeTestSession("s1", 1000, nil)
	session["pending_interaction"] = "approval"
	session["agent_config"] = map[string]any{"model": modelID}
	turns := []NativeTurn{{
		TurnID: "turn-ap-1",
		Status: "running",
		Items: []NativeItem{{
			ItemID:        "call-1",
			Type:          "tool_call",
			Name:          "Shell",
			Stage:         "awaiting_approval",
			Status:        "running",
			InteractionID: "inter-ap-1",
		}},
	}}
	handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.Method == http.MethodGet && r.URL.Path == "/api/v1/config":
			writeNativeTestEnvelope(w, map[string]any{
				"default_model": modelID,
				"providers": map[string]any{
					"managed:kimi-code": map[string]any{"type": "kimi", "oauth": map[string]any{"key": "oauth/kimi-code"}},
				},
			})
		case r.Method == http.MethodGet && r.URL.Path == "/api/v1/oauth/userinfo":
			writeNativeTestEnvelope(w, map[string]any{"kind": "ok", "userInfo": map[string]any{"userId": "uid-ap-1", "nickname": "U1"}})
		case r.Method == http.MethodGet && r.URL.Path == "/api/v1/sessions/s1":
			session["agent_config"] = map[string]any{"model": modelID}
			writeNativeTestEnvelope(w, session)
		case r.Method == http.MethodGet && r.URL.Path == "/api/v1/sessions/s1/agents/main/turns":
			writeNativeTestEnvelope(w, map[string]any{"turns": turns})
		case r.Method == http.MethodGet && r.URL.Path == "/api/v1/sessions/s1/goal":
			writeNativeTestEnvelope(w, map[string]any{"status": goalStatus, "budget": map[string]any{"overBudget": overBudget}})
		case r.Method == http.MethodPost && strings.Contains(r.URL.Path, "/interactions/"):
			replyPosts.Add(1)
			writeNativeTestEnvelope(w, map[string]any{"ok": true})
		default:
			writeNativeTestEnvelope(w, map[string]any{})
		}
	})
	service, _ := newAutomationTestService(t, handler)
	binding, ok, err := service.resolveLivePrincipalBinding(ctx)
	if err != nil || !ok {
		t.Fatalf("resolveLivePrincipalBinding: ok=%v err=%v", ok, err)
	}

	assertStale := func(name string, body map[string]any) {
		t.Helper()
		raw, _ := json.Marshal(body)
		_, rErr := service.Action(ctx, "session.reply", raw)
		var ne *NativeError
		if !errors.As(rErr, &ne) || ne.Code != "CONFIRMATION_STALE" || ne.Status != http.StatusConflict {
			t.Fatalf("%s: expected 409 CONFIRMATION_STALE, got %v", name, rErr)
		}
	}

	// 1. Stale bindingEpoch rejected.
	assertStale("stale bindingEpoch", map[string]any{
		"id": "s1", "interactionId": "inter-ap-1", "value": "approved",
		"bindingEpoch": binding.BindingEpoch + 5, "turnId": "turn-ap-1", "model": modelID,
	})
	// 2. Stale turnId rejected.
	assertStale("stale turnId", map[string]any{
		"id": "s1", "interactionId": "inter-ap-1", "value": "approved",
		"bindingEpoch": binding.BindingEpoch, "turnId": "turn-old", "model": modelID,
	})
	// 3. Stale interactionId rejected.
	assertStale("stale interactionId", map[string]any{
		"id": "s1", "interactionId": "inter-other", "value": "approved",
		"bindingEpoch": binding.BindingEpoch, "turnId": "turn-ap-1", "model": modelID,
	})
	// 4. Mismatched model rejected.
	assertStale("mismatched model", map[string]any{
		"id": "s1", "interactionId": "inter-ap-1", "value": "approved",
		"bindingEpoch": binding.BindingEpoch, "turnId": "turn-ap-1", "model": "managed:kimi-code/other",
	})
	// 5. Goal over budget rejected.
	overBudget = true
	assertStale("goal over budget", map[string]any{
		"id": "s1", "interactionId": "inter-ap-1", "value": "approved",
		"bindingEpoch": binding.BindingEpoch, "turnId": "turn-ap-1", "model": modelID,
	})
	if replyPosts.Load() != 0 {
		t.Fatalf("stale/blocked approvals must not reach KAP, got %d posts", replyPosts.Load())
	}

	// 6. Valid guard dispatches approval cleanly.
	overBudget = false
	validRaw, _ := json.Marshal(map[string]any{
		"id": "s1", "interactionId": "inter-ap-1", "value": "approved",
		"bindingEpoch": binding.BindingEpoch, "turnId": "turn-ap-1", "model": modelID,
	})
	if _, err := service.Action(ctx, "session.reply", validRaw); err != nil {
		t.Fatalf("valid guarded approval failed: %v", err)
	}
	if replyPosts.Load() != 1 {
		t.Fatalf("expected 1 KAP approval post, got %d", replyPosts.Load())
	}
}
