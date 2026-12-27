package desktop

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"enhancedkimi/internal/storage"
)

func TestAutomationQuietScanAndEventWake(t *testing.T) {
	var listings atomic.Int32
	home := t.TempDir()
	service, _ := newAutomationTestServiceWithHome(t, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/api/v1/sessions" {
			listings.Add(1)
			writeNativeTestEnvelope(w, map[string]any{"items": []any{nativeTestSession("s1", 0, nil)}})
			return
		}
		writeNativeTestEnvelope(w, map[string]any{})
	}), home)
	service.cancel()
	service.wg.Wait()
	ctx := context.Background()
	settings := defaultAutomationSettings()
	settings.Compaction.Enabled = true
	if err := service.storeAutomationSettings(ctx, settings); err != nil {
		t.Fatal(err)
	}
	now := time.Now().UTC()
	schedule := automationScanSchedule{}
	tick := func(elapsed time.Duration, wantListings int32) {
		t.Helper()
		if err := service.automationScheduledTick(ctx, now.Add(elapsed), &schedule); err != nil {
			t.Fatal(err)
		}
		if got := listings.Load(); got != wantListings {
			t.Fatalf("%s: session scans = %d, want %d", elapsed, got, wantListings)
		}
	}
	tick(0, 1)
	for elapsed := 5 * time.Second; elapsed < 30*time.Second; elapsed += 5 * time.Second {
		tick(elapsed, 1)
	}
	tick(30*time.Second, 2)
	keepAliveFixture{home: home, lastCacheRead: 500}.write(t, "synthetic/test")
	store := service.initializedCacheStore()
	if _, found, err := store.LastMainStep(ctx, "s1"); err != nil || found {
		t.Fatalf("record appeared before the scheduler woke: found=%v err=%v", found, err)
	}
	service.applyFrame(NativeFrame{Type: "turns.removed", SessionID: "s1"})
	select {
	case <-service.automationWake:
		schedule.dirty = true
	default:
		t.Fatal("activity did not wake the scheduler")
	}
	tick(31*time.Second, 3)
	if step, found, err := store.LastMainStep(ctx, "s1"); err != nil || !found || step.StepUUID != "step-main" {
		t.Fatalf("event wake did not parse the new records immediately: step=%+v found=%v err=%v", step, found, err)
	}
	tick(32*time.Second, 3)
	tick(36*time.Second, 4)
	tick(41*time.Second, 4)
}

func TestAutomationQuietScanHonorsPolicyDeadlines(t *testing.T) {
	now := time.Now().UTC().Truncate(time.Second)
	limit := int64(1000)
	session := nativeTestSession("s1", 800, &limit)
	session["updated_at"] = now.Add(-4*time.Minute - 47*time.Second).Format(time.RFC3339)
	var compactions atomic.Int32
	service, _ := newAutomationTestService(t, automationTestSessionHandler(t, session, nil, nil, nil, func(path string, _ map[string]any) {
		if path == "/api/v1/sessions/s1:compact" {
			compactions.Add(1)
		}
	}))
	service.cancel()
	service.wg.Wait()
	ctx := context.Background()
	settings := defaultAutomationSettings()
	settings.Compaction.Enabled = true
	settings.Compaction.IdleMinutes = 5
	if err := service.storeAutomationSettings(ctx, settings); err != nil {
		t.Fatal(err)
	}
	schedule := automationScanSchedule{}
	for _, elapsed := range []time.Duration{0, 5 * time.Second, 10 * time.Second, 15 * time.Second} {
		if err := service.automationScheduledTick(ctx, now.Add(elapsed), &schedule); err != nil {
			t.Fatal(err)
		}
		if elapsed == 0 && !schedule.nextPolicy.Equal(now.Add(13*time.Second)) {
			t.Fatalf("expected the cached session's compaction deadline, got %v", schedule.nextPolicy)
		}
		if elapsed < 15*time.Second && (!schedule.lastScan.Equal(now) || compactions.Load() != 0) {
			t.Fatalf("compaction scanned or ran before its deadline at %s", elapsed)
		}
	}
	if !schedule.lastScan.Equal(now.Add(15*time.Second)) || compactions.Load() != 1 {
		t.Fatalf("deadline did not override quiet scan interval: scan=%v compactions=%d", schedule.lastScan, compactions.Load())
	}
}

func TestAutomationScheduledTickDoesNotHoldAutomationMuAcrossNetworkPrepare(t *testing.T) {
	inSessions := make(chan struct{})
	releaseSessions := make(chan struct{})
	var signalled atomic.Bool
	home := t.TempDir()
	service, _ := newAutomationTestServiceWithHome(t, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/api/v1/sessions" {
			if signalled.CompareAndSwap(false, true) {
				close(inSessions)
				<-releaseSessions
			}
			writeNativeTestEnvelope(w, map[string]any{"items": []any{}})
			return
		}
		writeNativeTestEnvelope(w, map[string]any{})
	}), home)
	service.cancel()
	service.wg.Wait()

	ctx := context.Background()
	settings := defaultAutomationSettings()
	settings.Compaction.Enabled = true
	if err := service.storeAutomationSettings(ctx, settings); err != nil {
		t.Fatal(err)
	}

	tickDone := make(chan error, 1)
	go func() {
		schedule := automationScanSchedule{}
		tickDone <- service.automationScheduledTick(ctx, time.Now().UTC(), &schedule)
	}()

	select {
	case <-inSessions:
	case <-time.After(3 * time.Second):
		close(releaseSessions)
		t.Fatal("automationScheduledTick never reached /api/v1/sessions")
	}

	saveDone := make(chan error, 1)
	go func() {
		_, err := service.saveAutomationSettings(ctx, []byte(`{"compaction":{"enabled":true,"idleMinutes":15,"contextThreshold":70}}`))
		saveDone <- err
	}()

	select {
	case err := <-saveDone:
		if err != nil {
			close(releaseSessions)
			t.Fatalf("saveAutomationSettings while network prepare in-flight failed: %v", err)
		}
	case <-time.After(1 * time.Second):
		close(releaseSessions)
		t.Fatal("saveAutomationSettings deadlocked behind automationMu during Prepare network I/O")
	}

	close(releaseSessions)
	if err := <-tickDone; err != nil {
		t.Fatalf("automationScheduledTick error: %v", err)
	}
}

func TestAutomationScheduledTickScansForManualKeepAliveLeaseWithGlobalOff(t *testing.T) {
	var listings atomic.Int32
	home := t.TempDir()
	service, _ := newAutomationTestServiceWithHome(t, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/api/v1/sessions" {
			listings.Add(1)
			writeNativeTestEnvelope(w, map[string]any{"items": []any{nativeTestSession("s1", 0, nil)}})
			return
		}
		writeNativeTestEnvelope(w, map[string]any{})
	}), home)
	service.cancel()
	service.wg.Wait()

	ctx := context.Background()
	now := time.Now().UTC()
	until := now.Add(2 * time.Hour).Format(time.RFC3339Nano)
	if _, err := service.db.ExecContext(ctx, `INSERT INTO session_keepalive_state(session_id,mode,target_count,until_at,lease_id) VALUES('s1','count',2,?,'lease-manual-1')`, until); err != nil {
		t.Fatal(err)
	}

	schedule := automationScanSchedule{}
	if err := service.automationScheduledTick(ctx, now, &schedule); err != nil {
		t.Fatalf("automationScheduledTick: %v", err)
	}
	if listings.Load() < 1 {
		t.Fatalf("expected scan for active manual lease even with global keepalive disabled, listings=%d", listings.Load())
	}
}

func TestSnapshotWithAttributionIsolatesProbe429AndClassifiesProviders(t *testing.T) {
	ctx := context.Background()
	service, _ := newAutomationTestService(t, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		writeNativeTestEnvelope(w, map[string]any{})
	}))
	service.cancel()
	service.wg.Wait()

	cfg := map[string]any{
		"default_model": "managed:kimi-code/k2.8",
		"providers": map[string]any{
			"managed:kimi-code": map[string]any{"type": "kimi", "oauth": map[string]any{"key": "oauth/kimi-code"}},
			"moonshot":          map[string]any{"type": "openai_legacy", "base_url": "https://api.moonshot.cn/v1"},
		},
		"models": map[string]any{
			"managed:kimi-code/k2.8": map[string]any{"provider": "managed:kimi-code", "model": "k2.8"},
			"moonshot/kimi-k2":       map[string]any{"provider": "moonshot", "model": "kimi-k2"},
		},
	}
	service.idleMu.Lock()
	service.idleConfigCache = cfg
	service.idleConfigAt = time.Now().UTC()
	service.idleMu.Unlock()

	nowStr := time.Now().UTC().Format(time.RFC3339Nano)
	receipt := mergeAutomationReceipt("", automationIntentReceipt{
		Origin:        "keepalive_probe",
		TurnID:        "turn-ka-429",
		UserMessageID: "msg-ka-429",
		State:         "failed",
	})
	if _, err := service.db.ExecContext(ctx, `INSERT INTO automation_intents(id,kind,host_id,session_id,model_id,context_revision,state,created_at,updated_at,result) VALUES('ka-probe-1','idle_keepalive','native','s-probe','','r1','failed',?,?,?)`, nowStr, nowStr, receipt); err != nil {
		t.Fatal(err)
	}

	service.mu.Lock()
	service.cache["s-probe"] = cachedSession{
		session: NativeSession{ID: "s-probe", Model: "managed:kimi-code/k2.8"},
		turns: []NativeTurn{{
			TurnID: "turn-ka-429",
			Items:  []NativeItem{{ItemID: "msg-ka-429", Type: "user_message", Text: "[保活]"}},
			Error:  &NativeTurnError{StatusCode: http.StatusTooManyRequests, Message: "429"},
		}},
		goalKnown: true,
	}
	service.cache["s-sub"] = cachedSession{
		session: NativeSession{ID: "s-sub", Model: "managed:kimi-code/k2.8"},
		turns: []NativeTurn{{
			TurnID: "turn-sub-429",
			Items:  []NativeItem{{ItemID: "msg-sub-1", Type: "user_message", Text: "real work"}},
			Error:  &NativeTurnError{StatusCode: http.StatusTooManyRequests, Message: "429"},
		}},
		goalKnown: true,
	}
	service.cache["s-ext"] = cachedSession{
		session: NativeSession{ID: "s-ext", Model: "moonshot/kimi-k2"},
		turns: []NativeTurn{{
			TurnID: "turn-ext-429",
			Items:  []NativeItem{{ItemID: "msg-ext-1", Type: "user_message", Text: "external work"}},
			Error:  &NativeTurnError{StatusCode: http.StatusTooManyRequests, Message: "429"},
		}},
		goalKnown: true,
	}
	service.mu.Unlock()

	probeSnap, ok := service.automationSnapshot("s-probe")
	if !ok || probeSnap.quota || !probeSnap.probe429 || probeSnap.rateLimitAttribution == nil || probeSnap.rateLimitAttribution.FailureClass != "keepalive_probe" {
		t.Fatalf("probe 429 must be isolated with quota=false probe429=true, got %+v", probeSnap)
	}
	subSnap, ok := service.automationSnapshot("s-sub")
	if !ok || !subSnap.quota || subSnap.rateLimitAttribution == nil || subSnap.rateLimitAttribution.ProviderType != ProviderTypeSubscription || subSnap.rateLimitAttribution.FailureClass != "subscription_rate_limit" {
		t.Fatalf("subscription 429 attribution mismatch: %+v", subSnap)
	}
	extSnap, ok := service.automationSnapshot("s-ext")
	if !ok || !extSnap.quota || extSnap.rateLimitAttribution == nil || extSnap.rateLimitAttribution.ProviderType != ProviderTypeOpenPlatform || extSnap.rateLimitAttribution.FailureClass != "external_rate_limit" {
		t.Fatalf("external 429 attribution mismatch: %+v", extSnap)
	}
}

func TestKeepAliveDurationDerivationPinnedListAndRecoveryPriority(t *testing.T) {
	if got := keepAliveCountForDuration(60); got != 3 {
		t.Fatalf("keepAliveCountForDuration(60) = %d, want 3", got)
	}
	if got := keepAliveCountForDuration(120); got != 5 {
		t.Fatalf("keepAliveCountForDuration(120) = %d, want 5", got)
	}
	if got := keepAliveCountForDuration(480); got != 20 {
		t.Fatalf("keepAliveCountForDuration(480) = %d, want 20", got)
	}

	now := time.Now().UTC()
	limit := int64(1000)
	home := t.TempDir()
	const subscription = "kimi-code/kimi-for-coding"
	const other = "synthetic/test"
	models := map[string]string{"s1": subscription, "s-cold": subscription, "s-other": other, "s-unverified": subscription}
	ages := map[string]time.Duration{"s1": 26 * time.Minute, "s-cold": 35 * time.Minute, "s-other": 26 * time.Minute, "s-unverified": 26 * time.Minute}
	var sessions []any
	sessionsByID := map[string]map[string]any{}
	for id, model := range models {
		session := nativeTestSession(id, 800, &limit)
		session["agent_config"] = map[string]any{"model": model}
		session["updated_at"] = now.Add(-26 * time.Minute).Format(time.RFC3339Nano)
		sessions = append(sessions, session)
		sessionsByID[id] = session
		if id != "s-unverified" {
			keepAliveFixture{home: home, mainAge: ages[id], lastCacheRead: 500}.writeSession(t, id, model)
		}
	}

	var compactions []string
	service, db := newAutomationTestServiceWithHome(t, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.URL.Path == "/api/v1/sessions":
			writeNativeTestEnvelope(w, map[string]any{"items": sessions})
		case r.URL.Path == "/api/v1/config":
			writeNativeTestEnvelope(w, map[string]any{"providers": map[string]any{defaultManagedProviderID: map[string]any{}}})
		case r.URL.Path == "/api/v1/oauth/userinfo":
			writeNativeTestEnvelope(w, map[string]any{"userId": "subscriber"})
		case strings.HasSuffix(r.URL.Path, "/turns"):
			writeNativeTestEnvelope(w, map[string]any{"turns": []NativeTurn{{TurnID: "turn-user-1", Status: "completed"}}})
		case strings.HasSuffix(r.URL.Path, "/goal"):
			writeNativeTestEnvelope(w, nil)
		case strings.HasSuffix(r.URL.Path, ":compact"):
			compactions = append(compactions, strings.TrimSuffix(strings.TrimPrefix(r.URL.Path, "/api/v1/sessions/"), ":compact"))
			writeNativeTestEnvelope(w, map[string]any{"ok": true})
		case sessionsByID[strings.TrimPrefix(r.URL.Path, "/api/v1/sessions/")] != nil:
			writeNativeTestEnvelope(w, sessionsByID[strings.TrimPrefix(r.URL.Path, "/api/v1/sessions/")])
		default:
			writeNativeTestEnvelope(w, map[string]any{"items": []any{}})
		}
	}), home)
	service.cancel()
	service.wg.Wait()
	ctx := context.Background()
	binding, ok, err := service.resolveLivePrincipalBinding(ctx)
	if err != nil || !ok {
		t.Fatalf("test account not verified: %+v, %v, %v", binding, ok, err)
	}
	setBindingTime := func(at time.Time) {
		t.Helper()
		state := persistedBindingScopeState{BindingEpoch: binding.BindingEpoch, Principal: binding, UpdatedAt: storage.SortableTime(at)}
		data, err := json.Marshal(state)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := db.ExecContext(ctx, `UPDATE native_state SET data=? WHERE key=?`, string(data), bindingScopeStateKey(binding.ConfigScopeID)); err != nil {
			t.Fatal(err)
		}
	}
	setBindingTime(now.Add(-time.Hour))

	// Duration-derived count + pinning works without explicit targetCount.
	view, err := service.setSessionKeepAlive(ctx, map[string]any{
		"id":                    "s1",
		"mode":                  "count",
		"durationMinutes":       240,
		"pinned":                true,
		"pinnedDurationMinutes": 240,
	})
	if err != nil {
		t.Fatalf("setSessionKeepAlive(durationMinutes=240) failed: %v", err)
	}
	if view.TargetCount != 10 || !view.Pinned || view.PinnedDurationMinutes != 240 {
		t.Fatalf("unexpected pinned view: %+v", view)
	}
	// Pin s-cold (mode=default) and verify keepalive.list returns both pinned sessions.
	if _, err := service.setSessionKeepAlive(ctx, map[string]any{
		"id":                    "s-cold",
		"mode":                  "default",
		"pinned":                true,
		"pinnedDurationMinutes": 120,
	}); err != nil {
		t.Fatalf("pin s-cold failed: %v", err)
	}
	listed, err := service.listSessionKeepAlives(ctx, now)
	if err != nil {
		t.Fatalf("listSessionKeepAlives failed: %v", err)
	}
	items, _ := listed["items"].([]KeepAliveListItem)
	if len(items) != 2 {
		t.Fatalf("keepalive.list items = %d, want 2 (%+v)", len(items), items)
	}

	// Stop active lease on s1 while preserving pin so warm-only compaction can run on s1 (26m)
	// while skipping s-cold (35m, already cold).
	if _, err := service.setSessionKeepAlive(ctx, map[string]any{
		"id":   "s1",
		"mode": "default",
	}); err != nil {
		t.Fatalf("clear lease while preserving pin failed: %v", err)
	}
	vAfter, _ := service.sessionKeepAliveView(ctx, "s1", now)
	if !vAfter.Pinned || vAfter.PinnedDurationMinutes != 240 {
		t.Fatalf("pin must survive mode=default without explicit pinned=false: %+v", vAfter)
	}

	settings := defaultAutomationSettings()
	settings.Compaction = CompactionSettings{
		Enabled:          true,
		IdleMinutes:      25,
		ContextThreshold: 60,
		WarmOnly:         true,
		PinnedOnly:       true,
	}
	for _, id := range []string{"s-other", "s-unverified"} {
		if _, err := service.setSessionKeepAlive(ctx, map[string]any{"id": id, "mode": "pin", "pinned": true}); err != nil {
			t.Fatal(err)
		}
	}
	// A recovery wait owns the warm session.
	settings.Recovery.Entries = []RecoveryEntry{{ID: "session:s1", Status: "WAITING"}}
	if err := service.storeAutomationSettings(ctx, settings); err != nil {
		t.Fatal(err)
	}
	schedule := automationScanSchedule{}
	if err := service.automationScheduledTick(ctx, now, &schedule); err != nil {
		t.Fatal(err)
	}
	if len(compactions) != 0 {
		t.Fatalf("recovery-owned s1 and cold s-cold must not compact, got %v", compactions)
	}

	// A healthy watch remains compatible with compaction, but a request from before the current account binding cannot warm it.
	settings.Recovery.Entries = []RecoveryEntry{{ID: "session:s1", Status: "WATCHING"}}
	if err := service.storeAutomationSettings(ctx, settings); err != nil {
		t.Fatal(err)
	}
	setBindingTime(now.Add(-24 * time.Minute))
	schedule = automationScanSchedule{}
	if err := service.automationScheduledTick(ctx, now, &schedule); err != nil {
		t.Fatal(err)
	}
	if len(compactions) != 0 {
		t.Fatalf("pre-binding requests must not warm the current account: %v", compactions)
	}
	setBindingTime(now.Add(-time.Hour))
	schedule = automationScanSchedule{}
	if err := service.automationScheduledTick(ctx, now.Add(-9*time.Minute), &schedule); err != nil {
		t.Fatal(err)
	}
	if len(compactions) != 0 {
		t.Fatalf("a stale scheduling tick must not dispatch a cold compaction: %v", compactions)
	}
	schedule = automationScanSchedule{}
	if err := service.automationScheduledTick(ctx, now, &schedule); err != nil {
		t.Fatal(err)
	}
	if len(compactions) != 1 || compactions[0] != "s1" {
		t.Fatalf("expected only warm pinned s1 to compact, got %v", compactions)
	}
}
