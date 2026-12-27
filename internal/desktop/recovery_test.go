package desktop

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"enhancedkimi/internal/storage"
)

func setupRecoverySubSession(t *testing.T, model string, goal any, usage any, quotaErrTurns ...NativeTurn) (*NativeService, *atomic.Int32, *atomic.Int32) {
	t.Helper()
	var continues atomic.Int32
	var usageCalls atomic.Int32
	home := t.TempDir()
	credDir := filepath.Join(home, "credentials")
	if err := os.MkdirAll(credDir, 0o700); err != nil {
		t.Fatal(err)
	}
	credBytes, _ := json.Marshal(map[string]any{
		"access_token":  "tok-rec-1",
		"refresh_token": "ref-rec-1",
		"expires_at":    time.Now().Add(2 * time.Hour).Unix(),
		"token_type":    "Bearer",
	})
	if err := os.WriteFile(filepath.Join(credDir, "kimi-code.json"), credBytes, 0o600); err != nil {
		t.Fatal(err)
	}

	limit := int64(200000)
	sess := nativeTestSession("s1", 1000, &limit)
	sess["agent_config"] = map[string]any{"model": model}
	delete(sess, "metadata")
	cfg := map[string]any{
		"default_model": model,
		"providers": map[string]any{
			"managed:kimi-code": map[string]any{"type": "kimi", "oauth": map[string]any{"key": "kimi-code"}},
			"kimi-code":         map[string]any{"type": "kimi", "oauth": map[string]any{"key": "kimi-code"}},
			"moonshot":          map[string]any{"type": "openai_legacy", "base_url": "https://api.moonshot.cn/v1"},
		},
		"models": map[string]any{
			"managed:kimi-code/kimi-for-coding": map[string]any{"provider": "managed:kimi-code", "model": "kimi-for-coding"},
			"kimi-code/kimi-for-coding":         map[string]any{"provider": "kimi-code", "model": "kimi-for-coding"},
			"moonshot/kimi-k2":                  map[string]any{"provider": "moonshot", "model": "kimi-k2"},
		},
	}

	service, _ := newAutomationTestServiceWithHome(t, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.Method == http.MethodGet && r.URL.Path == "/api/v1/config":
			writeNativeTestEnvelope(w, cfg)
		case r.Method == http.MethodGet && r.URL.Path == "/api/v1/oauth/userinfo":
			writeNativeTestEnvelope(w, map[string]any{"user_id": "uid-rec-1", "nickname": "RecUser"})
		case r.Method == http.MethodGet && r.URL.Path == "/api/v1/oauth/usage":
			usageCalls.Add(1)
			writeNativeTestEnvelope(w, usage)
		case r.Method == http.MethodGet && r.URL.Path == "/api/v1/sessions":
			writeNativeTestEnvelope(w, map[string]any{"items": []any{sess}})
		case r.Method == http.MethodGet && r.URL.Path == "/api/v1/sessions/s1":
			writeNativeTestEnvelope(w, sess)
		case r.Method == http.MethodGet && r.URL.Path == "/api/v1/sessions/s1/agents/main/turns":
			writeNativeTestEnvelope(w, map[string]any{"turns": quotaErrTurns})
		case r.Method == http.MethodGet && r.URL.Path == "/api/v1/sessions/s1/goal":
			writeNativeTestEnvelope(w, goal)
		case r.Method == http.MethodPost && r.URL.Path == "/api/v1/sessions/s1:continue":
			continues.Add(1)
			writeNativeTestEnvelope(w, map[string]any{"continued": true})
		default:
			writeNativeTestEnvelope(w, map[string]any{})
		}
	}), home)
	service.cancel()
	service.wg.Wait()
	service.quota.httpClient = &http.Client{
		Transport: roundTripFunc(func(req *http.Request) (*http.Response, error) {
			return jsonResponse(http.StatusOK, `{"usages":{"limit_5h":{"used_ratio":0.1}},"wallet":{"monthlyChargeLimitEnabled":false}}`), nil
		}),
	}

	raw, _ := json.Marshal(sess)
	mapped, err := mapNativeSession(raw)
	if err != nil {
		t.Fatal(err)
	}
	goalRaw, _ := json.Marshal(goal)
	service.mu.Lock()
	service.cache["s1"] = cachedSession{
		session:      mapped,
		turns:        append([]NativeTurn(nil), quotaErrTurns...),
		goal:         goalRaw,
		goalKnown:    goal != nil,
		revision:     1,
		lastActivity: time.Now().UTC(),
	}
	service.mu.Unlock()
	return service, &continues, &usageCalls
}

func TestContinueSessionUnguardedCallEnforcesGoalAndAttribution(t *testing.T) {
	ctx := context.Background()
	turn429 := NativeTurn{
		TurnID: "turn-429-1",
		Items: []NativeItem{
			{ItemID: "msg-u-1", Type: "user_message", Text: "work"},
		},
		Error: &NativeTurnError{StatusCode: http.StatusTooManyRequests, Message: "rate limited"},
	}

	t.Run("blocks empty expected* when goal is over budget", func(t *testing.T) {
		service, continues, _ := setupRecoverySubSession(t, "kimi-code/kimi-for-coding", map[string]any{
			"status": "stopped",
			"budget": map[string]any{"overBudget": true},
		}, nil, turn429)
		_, err := service.Action(ctx, "sessions.continue", json.RawMessage(`{"id":"s1"}`))
		if err == nil || !strings.Contains(err.Error(), "Goal") {
			t.Fatalf("expected goal block error, got %v", err)
		}
		if continues.Load() != 0 {
			t.Fatalf("continues = %d, want 0 when goal blocked", continues.Load())
		}
	})

	t.Run("blocks empty expected* on open_platform 429", func(t *testing.T) {
		service, continues, _ := setupRecoverySubSession(t, "moonshot/kimi-k2", map[string]any{
			"status": "active",
		}, nil, turn429)
		_, err := service.Action(ctx, "sessions.continue", json.RawMessage(`{"id":"s1"}`))
		if err == nil || !strings.Contains(err.Error(), "订阅") {
			t.Fatalf("expected non-subscription block error, got %v", err)
		}
		if continues.Load() != 0 {
			t.Fatalf("continues = %d, want 0 for external provider 429", continues.Load())
		}
	})

	t.Run("blocks empty expected* on keepalive_probe 429", func(t *testing.T) {
		service, continues, _ := setupRecoverySubSession(t, "kimi-code/kimi-for-coding", map[string]any{
			"status": "active",
		}, nil, turn429)
		now := storage.SortableTime(time.Now().UTC())
		receipt := mergeAutomationReceipt("", automationIntentReceipt{
			Origin:        "keepalive_probe",
			TurnID:        "turn-429-1",
			UserMessageID: "msg-u-1",
			State:         "probe_429",
		})
		if _, err := service.db.ExecContext(ctx, `INSERT INTO automation_intents(id,kind,host_id,session_id,model_id,context_revision,state,created_at,updated_at,result) VALUES('ka-1','idle_keepalive','native','s1','','r1','probe_429',?,?,?)`, now, now, receipt); err != nil {
			t.Fatal(err)
		}
		_, err := service.Action(ctx, "sessions.continue", json.RawMessage(`{"id":"s1"}`))
		if err == nil || !strings.Contains(err.Error(), "保活探针") {
			t.Fatalf("expected keepalive_probe block error, got %v", err)
		}
		if continues.Load() != 0 {
			t.Fatalf("continues = %d, want 0 for keepalive probe 429", continues.Load())
		}
	})

	t.Run("allows subscription 429 with active goal", func(t *testing.T) {
		service, continues, _ := setupRecoverySubSession(t, "kimi-code/kimi-for-coding", map[string]any{
			"status": "active",
		}, nil, turn429)
		if _, err := service.Action(ctx, "sessions.continue", json.RawMessage(`{"id":"s1"}`)); err != nil {
			t.Fatalf("expected subscription continue to succeed, got %v", err)
		}
		if continues.Load() != 1 {
			t.Fatalf("continues = %d, want 1", continues.Load())
		}
	})
}

func TestRecoveryTickBlocksExternal429AndExpiredReset(t *testing.T) {
	ctx := context.Background()
	now := time.Now().UTC()
	turn429 := NativeTurn{
		TurnID: "turn-429-ext",
		Items:  []NativeItem{{ItemID: "msg-u", Type: "user_message", Text: "hi"}},
		Error:  &NativeTurnError{StatusCode: http.StatusTooManyRequests, Message: "429"},
	}

	t.Run("external 429 does not trigger Kimi /oauth/usage or continue", func(t *testing.T) {
		service, continues, usageCalls := setupRecoverySubSession(t, "moonshot/kimi-k2", map[string]any{"status": "active"}, map[string]any{
			"kind":  "ok",
			"quota": map[string]any{"usages": map[string]any{"limit5h": map[string]any{"usedRatio": 0.1}}},
		}, turn429)
		settings := defaultAutomationSettings()
		settings.Recovery.Enabled = true
		_ = service.storeAutomationSettings(ctx, settings)

		if err := service.recoveryTick(ctx, settings, now); err != nil {
			t.Fatalf("recoveryTick: %v", err)
		}
		if usageCalls.Load() != 0 || continues.Load() != 0 {
			t.Fatalf("external 429 unexpectedly touched Kimi recovery: usageCalls=%d continues=%d", usageCalls.Load(), continues.Load())
		}
		view, err := service.recoveryView(ctx, false)
		if err != nil {
			t.Fatal(err)
		}
		if len(view.RateLimitedSessions) != 0 {
			t.Fatalf("external 429 entered subscription rateLimitedSessions: %+v", view.RateLimitedSessions)
		}
	})

	t.Run("expired resetAt fails closed in managedQuotaAvailability", func(t *testing.T) {
		expired := now.Add(-1 * time.Minute).Format(time.RFC3339)
		ratio := 1.0
		avail, _, known := managedQuotaAvailability(managedUsage{
			Kind: "ok",
			Quota: &struct {
				Usages map[string]managedUsageWindow `json:"usages"`
			}{
				Usages: map[string]managedUsageWindow{
					"limit5h": {UsedRatio: &ratio, ResetAt: expired},
				},
			},
		}, now)
		if avail || known {
			t.Fatalf("expired resetAt must fail closed: avail=%v known=%v", avail, known)
		}
	})
}

func TestRecoveryTickMonthlyBottleneck(t *testing.T) {
	ctx := context.Background()
	now := time.Now().UTC().Truncate(time.Second)
	short, month := now.Add(time.Hour).Format(time.RFC3339), now.Add(24*time.Hour).Format(time.RFC3339)
	usage := map[string]any{"kind": "ok", "quota": map[string]any{"usages": map[string]any{
		"limit5h":          map[string]any{"usedRatio": 1, "resetAt": short},
		"monthTotal":       map[string]any{"usedRatio": 0.2, "resetAt": month},
		"limit_month_code": map[string]any{"used_ratio": 1, "reset_time": month},
	}}}
	turn := NativeTurn{TurnID: "business", Error: &NativeTurnError{StatusCode: 429, Message: "quota"}}
	service, continues, calls := setupRecoverySubSession(t, "kimi-code/kimi-for-coding", map[string]any{"status": "active"}, usage, turn)
	settings := defaultAutomationSettings()
	settings.Recovery.Enabled = true
	settings.Recovery.Entries = []RecoveryEntry{{ID: "session:s1", Kind: "session", Status: "WAITING"}}
	if err := service.storeAutomationSettings(ctx, settings); err != nil {
		t.Fatal(err)
	}
	revision := contextRevision(snapshotFromCache(service.cache["s1"]))
	if err := saveRecoveryIntent(ctx, service, "session", "s1", "", revision, "waiting", "waiting", now); err != nil {
		t.Fatal(err)
	}
	if err := service.recoveryTick(ctx, settings, now); err != nil {
		t.Fatal(err)
	}
	updated, err := service.automationSettings(ctx)
	if err != nil {
		t.Fatal(err)
	}
	entry := recoveryEntry(updated.Recovery.Entries, "session", "s1")
	if entry == nil || entry.Status != "WAITING" || entry.NextAt != month || calls.Load() == 0 || continues.Load() != 0 {
		t.Fatalf("want last blocking reset %s and no continue, got %+v, calls=%d continues=%d", month, entry, calls.Load(), continues.Load())
	}
}

func TestManagedQuotaAliasEvidence(t *testing.T) {
	now := time.Date(2026, 12, 1, 0, 0, 0, 0, time.UTC)
	for _, tc := range []struct {
		name, windows    string
		available, known bool
	}{
		{"conflicting resets", `"monthCode":{"usedRatio":0.3,"resetAt":"2027-01-01T00:00:00Z"},"limit_month_code":{"used_ratio":0.4,"reset_time":"2027-01-02T00:00:00Z"}`, false, false},
		{"same instant", `"monthCode":{"usedRatio":0.3,"resetAt":"2027-01-01T00:00:00Z"},"limit_month_code":{"used_ratio":0.4,"reset_time":"2027-01-01T08:00:00+08:00"}`, true, true},
		{"conflicting ratio fields", `"monthCode":{"usedRatio":0.1,"used_ratio":1}`, false, true},
		{"conflicting reset fields", `"monthCode":{"usedRatio":0.1,"resetAt":"2027-01-01T00:00:00Z","reset_time":"2027-01-02T00:00:00Z"}`, false, false},
		{"total exhausted", `"monthTotal":{"usedRatio":1},"monthCode":{"usedRatio":0.4}`, false, true},
		{"subset exhausted", `"monthTotal":{"usedRatio":0.4},"monthCode":{"usedRatio":1}`, false, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			usage, err := parseManagedUsage(json.RawMessage(`{"kind":"ok","quota":{"usages":{"limit5h":{"usedRatio":0.1},` + tc.windows + `}}}`))
			if err != nil {
				t.Fatal(err)
			}
			available, _, known := managedQuotaAvailability(usage, now)
			rem, remKnown := managedQuotaRemainingPercent(usage, now)
			if available != tc.available || known != tc.known || remKnown != known || (rem > 0) != available {
				t.Fatalf("recovery=(%t, known=%t), remaining=(%v, known=%t)", available, known, rem, remKnown)
			}
		})
	}
}

func TestCompactionPersistenceAndUncertainErrorClassification(t *testing.T) {
	ctx := context.Background()
	now := time.Now().UTC().Truncate(time.Second)

	for _, tc := range []struct {
		name       string
		statusCode int
		wantState  string
	}{
		{name: "client 400 is certain failed", statusCode: http.StatusBadRequest, wantState: "failed"},
		{name: "server 500 is uncertain unknown", statusCode: http.StatusInternalServerError, wantState: "unknown"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			limit := int64(1000)
			sess := nativeTestSession("s1", 900, &limit)
			sess["updated_at"] = now.Add(-10 * time.Minute).Format(time.RFC3339)
			service, _ := newAutomationTestService(t, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				switch r.URL.Path {
				case "/api/v1/sessions/s1":
					writeNativeTestEnvelope(w, sess)
				case "/api/v1/sessions/s1/goal":
					writeNativeTestEnvelope(w, nil)
				case "/api/v1/sessions/s1:compact":
					w.WriteHeader(tc.statusCode)
					_ = json.NewEncoder(w).Encode(map[string]any{"code": tc.statusCode, "msg": "compact err"})
				default:
					writeNativeTestEnvelope(w, map[string]any{})
				}
			}))
			service.cancel()
			service.wg.Wait()
			settings := defaultAutomationSettings()
			settings.Compaction.Enabled = true
			settings.Compaction.IdleMinutes = 5
			settings.Compaction.ContextThreshold = 50
			_ = service.storeAutomationSettings(ctx, settings)
			raw, _ := json.Marshal(sess)
			mapped, _ := mapNativeSession(raw)
			service.mu.Lock()
			service.cache["s1"] = cachedSession{session: mapped, revision: 1, lastActivity: now.Add(-10 * time.Minute)}
			service.mu.Unlock()

			service.runCompaction(ctx, settings, "s1", now)

			var state string
			if err := service.db.QueryRowContext(ctx, `SELECT state FROM automation_intents WHERE kind='compaction' AND session_id='s1'`).Scan(&state); err != nil {
				t.Fatal(err)
			}
			if state != tc.wantState {
				t.Fatalf("compaction state = %q, want %q", state, tc.wantState)
			}
		})
	}

	t.Run("expireCompactions reconciles both pending and acknowledged", func(t *testing.T) {
		service, _ := newAutomationTestService(t, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			writeNativeTestEnvelope(w, map[string]any{})
		}))
		service.cancel()
		service.wg.Wait()
		stale := storage.SortableTime(now.Add(-5 * time.Minute))
		if _, err := service.db.ExecContext(ctx, `INSERT INTO automation_intents(id,kind,host_id,session_id,model_id,context_revision,state,created_at,updated_at,result) VALUES
			('c-pend','compaction','native','s1','','r1','pending',?,?,?),
			('c-ack','compaction','native','s2','','r2','acknowledged',?,?,?)`,
			stale, stale, `{"origin":"compaction","state":"pending"}`,
			stale, stale, `{"origin":"compaction","state":"acknowledged"}`); err != nil {
			t.Fatal(err)
		}
		if err := service.expireCompactions(ctx, now); err != nil {
			t.Fatal(err)
		}
		for _, id := range []string{"c-pend", "c-ack"} {
			var state, result string
			if err := service.db.QueryRowContext(ctx, `SELECT state,result FROM automation_intents WHERE id=?`, id).Scan(&state, &result); err != nil {
				t.Fatal(err)
			}
			if state != "unknown" {
				t.Fatalf("intent %s state = %q, want unknown", id, state)
			}
			parsed, ok := parseAutomationIntentReceipt(result)
			if !ok || parsed.Origin != "compaction" {
				t.Fatalf("intent %s lost structured receipt JSON: %q", id, result)
			}
		}
	})

	t.Run("isUncertainRecoveryError classification", func(t *testing.T) {
		for _, status := range []int{0, http.StatusRequestTimeout, http.StatusInternalServerError, http.StatusBadGateway, http.StatusServiceUnavailable} {
			if !isUncertainRecoveryError(&NativeError{Status: status, Message: "err"}) {
				t.Fatalf("status %d must be uncertain", status)
			}
		}
		for _, status := range []int{http.StatusBadRequest, http.StatusUnauthorized, http.StatusForbidden, http.StatusNotFound, http.StatusConflict, http.StatusUnprocessableEntity, http.StatusTooManyRequests} {
			if isUncertainRecoveryError(&NativeError{Status: status, Message: "err"}) {
				t.Fatalf("status %d must be certain rejection", status)
			}
		}
	})
}

func TestStartupAutomationIntentRecoveryPreservesReceiptMetadata(t *testing.T) {
	ctx := context.Background()
	dataDir := t.TempDir()
	dbPath := filepath.Join(dataDir, "native.db")
	home := t.TempDir()
	db, err := storage.Open(dbPath)
	if err != nil {
		t.Fatal(err)
	}
	svc1, err := NewNativeService(db, NewKAPClient(home), t.TempDir(), func() bool { return false })
	if err != nil {
		t.Fatal(err)
	}
	orig := mergeAutomationReceipt("", automationIntentReceipt{
		LeaseID:       "lease-99",
		Origin:        "keepalive_probe",
		UserMessageID: "msg-ka-99",
		TurnID:        "turn-ka-99",
		State:         "sent",
		Note:          "保活请求已发送",
	})
	nowStr := storage.SortableTime(time.Now().UTC())
	if _, err := db.ExecContext(ctx, `INSERT INTO automation_intents(id,kind,host_id,session_id,model_id,context_revision,state,created_at,updated_at,result) VALUES('intent-ka-99','idle_keepalive','native','s1','','r1','sent',?,?,?)`, nowStr, nowStr, orig); err != nil {
		t.Fatal(err)
	}
	svc1.cancel()
	svc1.wg.Wait()
	_ = db.Close()

	db2, err := storage.Open(dbPath)
	if err != nil {
		t.Fatal(err)
	}
	defer db2.Close()
	svc2, err := NewNativeService(db2, NewKAPClient(home), t.TempDir(), func() bool { return false })
	if err != nil {
		t.Fatal(err)
	}
	defer func() {
		svc2.cancel()
		svc2.wg.Wait()
	}()

	var state, result string
	if err := db2.QueryRowContext(ctx, `SELECT state,result FROM automation_intents WHERE id='intent-ka-99'`).Scan(&state, &result); err != nil {
		t.Fatal(err)
	}
	if state != "unknown" {
		t.Fatalf("startup state = %q, want unknown", state)
	}
	rec, ok := parseAutomationIntentReceipt(result)
	if !ok || rec.LeaseID != "lease-99" || rec.Origin != "keepalive_probe" || rec.UserMessageID != "msg-ka-99" || rec.TurnID != "turn-ka-99" || !rec.Anomaly {
		t.Fatalf("startup recovery corrupted structured receipt metadata: ok=%v rec=%+v raw=%s", ok, rec, result)
	}
}

func TestAccountSwitchAndAutomationBarrierConcurrencyNoDeadlock(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 8*time.Second)
	defer cancel()

	service, fake, _ := newAccountTestService(t)
	accA, accB := saveTwoTestAccounts(t, service, fake)
	targets := []string{accB.ID, accA.ID}

	settings := defaultAutomationSettings()
	settings.Compaction.Enabled = true
	settings.Compaction.IdleMinutes = 5
	settings.Compaction.ContextThreshold = 10
	settings.Recovery.Enabled = true
	if err := service.storeAutomationSettings(ctx, settings); err != nil {
		t.Fatal(err)
	}

	var wg sync.WaitGroup
	wg.Add(3)
	go func() {
		defer wg.Done()
		schedule := automationScanSchedule{}
		for i := range 10 {
			_ = service.automationScheduledTick(ctx, time.Now().UTC().Add(time.Duration(i)*time.Second), &schedule)
		}
	}()
	go func() {
		defer wg.Done()
		for range 10 {
			_, _ = service.recoveryCheck(ctx)
		}
	}()
	go func() {
		defer wg.Done()
		for i := range 6 {
			_, _ = service.Action(ctx, "accounts.switch", json.RawMessage(`{"id":"`+targets[i%2]+`","expectedPid":4242}`))
		}
	}()

	done := make(chan struct{})
	go func() {
		wg.Wait()
		close(done)
	}()
	select {
	case <-done:
	case <-ctx.Done():
		t.Fatal("deadlock or timeout under concurrent switch and automation barrier")
	}
}

func TestContinueSessionPhysicalTailAndBindingEpochGuards(t *testing.T) {
	ctx := context.Background()
	turnNormal := NativeTurn{
		TurnID: "turn-ok-2",
		Items:  []NativeItem{{ItemID: "msg-ok-2", Type: "user_message", Text: "done"}},
	}
	turn429 := NativeTurn{
		TurnID: "turn-429-tail",
		Items:  []NativeItem{{ItemID: "msg-429-tail", Type: "user_message", Text: "work"}},
		Error:  &NativeTurnError{StatusCode: http.StatusTooManyRequests, Message: "rate limited"},
	}

	t.Run("refuses continue when physical tail is not failed business 429", func(t *testing.T) {
		service, continues, _ := setupRecoverySubSession(t, "kimi-code/kimi-for-coding", map[string]any{"status": "active"}, nil, turn429, turnNormal)
		res, err := service.Action(ctx, "sessions.continue", json.RawMessage(`{"id":"s1"}`))
		if err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		m, _ := res.(map[string]any)
		if m["continued"] != false || m["reason"] != "tail_not_business_429" {
			t.Fatalf("expected continued=false tail_not_business_429, got %+v", res)
		}
		if continues.Load() != 0 {
			t.Fatalf("continues = %d, want 0", continues.Load())
		}
	})

	t.Run("rejects stale expectedBindingEpoch with CONFIRMATION_STALE", func(t *testing.T) {
		service, continues, _ := setupRecoverySubSession(t, "kimi-code/kimi-for-coding", map[string]any{"status": "active"}, nil, turn429)
		binding, _, err := service.resolveLivePrincipalBinding(ctx)
		if err != nil {
			t.Fatal(err)
		}
		payload, _ := json.Marshal(map[string]any{
			"id":                   "s1",
			"expectedBindingEpoch": binding.BindingEpoch + 3,
			"expectedTurnId":       "turn-429-tail",
		})
		_, cErr := service.Action(ctx, "sessions.continue", payload)
		var ne *NativeError
		if !errors.As(cErr, &ne) || ne.Code != "CONFIRMATION_STALE" || ne.Status != http.StatusConflict {
			t.Fatalf("expected 409 CONFIRMATION_STALE, got %v", cErr)
		}
		if continues.Load() != 0 {
			t.Fatalf("continues = %d, want 0", continues.Load())
		}
	})

	t.Run("recoveryTick refreshes quota at due time before continuing", func(t *testing.T) {
		now := time.Now().UTC()
		service, continues, usageCalls := setupRecoverySubSession(t, "kimi-code/kimi-for-coding", map[string]any{"status": "active"}, map[string]any{
			"kind":  "ok",
			"quota": map[string]any{"usages": map[string]any{"limit5h": map[string]any{"usedRatio": 0.2, "resetAt": now.Add(time.Hour).Format(time.RFC3339)}}},
		}, turn429)
		settings := defaultAutomationSettings()
		settings.Recovery.Enabled = true
		settings.Recovery.Entries = []RecoveryEntry{{
			ID:     "session:s1",
			Kind:   "session",
			Title:  "s1",
			Status: "WAITING",
			NextAt: now.Add(-1 * time.Second).Format(time.RFC3339),
		}}
		_ = service.storeAutomationSettings(ctx, settings)
		_ = saveRecoveryIntent(ctx, service, "session", "s1", "", contextRevision(snapshotFromCache(service.cache["s1"])), "waiting", "waiting", now.Add(-time.Minute))

		if err := service.recoveryTick(ctx, settings, now); err != nil {
			t.Fatalf("recoveryTick: %v", err)
		}
		if usageCalls.Load() == 0 || continues.Load() != 1 {
			t.Fatalf("expected live usage refresh and 1 continue, got usageCalls=%d continues=%d", usageCalls.Load(), continues.Load())
		}
	})
}
