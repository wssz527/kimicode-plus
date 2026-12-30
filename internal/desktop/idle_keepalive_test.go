package desktop

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"reflect"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"enhancedkimi/internal/cache"
	"enhancedkimi/internal/quota"
	"enhancedkimi/internal/storage"
)

const (
	// Keep enough headroom for instrumented Windows CI while still exercising
	// the shortened test verification window instead of production's 5 minutes.
	idleKeepAliveTestVerifyWindow = 5 * time.Second
	// Test-only upper bound; sendIdleKeepAlive itself allows up to 10s for
	// preflight and delivery before completion publishes the final state.
	idleKeepAliveTestWaitTimeout = 30 * time.Second
)

func TestProviderClassificationAndFallback(t *testing.T) {
	config := newIdleTestHarness("kimi-code/kimi-for-coding").config
	for _, tc := range []struct {
		model, provider string
		interval        int
	}{
		{"kimi-code/kimi-for-coding", ProviderTypeSubscription, 25},
		{"moonshot/kimi-k2", ProviderTypeOpenPlatform, 4},
		{"custom/model", ProviderTypeOther, 4},
	} {
		policy := applyRetentionPolicy(resolveCachePolicyFromConfig(tc.model, config), nil)
		if policy.ProviderType != tc.provider || policy.IntervalMinutes != tc.interval || policy.Source != "fallback" {
			t.Errorf("model %s: unexpected policy %+v", tc.model, policy)
		}
	}
}

type idleTestHarness struct {
	forkHandler     http.Handler
	mu              sync.Mutex
	session         map[string]any
	turns           []NativeTurn
	goal            any
	usage           any
	config          map[string]any
	prompts         []map[string]any
	undos           []map[string]any
	compactions     int
	undoFail        bool
	appendExtraTurn bool
	emitToolCall    bool
	turnsReads      int
	promptTurnsBase int
	// onTurnsRead runs with h.mu held when the configured turn read after the
	// keepalive prompt is served. It stands in for a user action that lands while
	// the pre-undo Git scan runs.
	onTurnsRead      func()
	onTurnsReadIndex int
	mutateWorkspace  func() error
	nextTurnNum      int
	wirePath         string
	probeCacheRead   int
	probeCacheWrite  int
	// probeSteps replaces the default single probe step when non-empty, so a test
	// can model an official keepalive turn that produced several model steps.
	probeSteps      []idleProbeStep
	rejectPrompt    bool
	slowPrompt      bool
	acknowledge     chan struct{}
	userID          string
	workspaceID     string
	walletStatus    string // "disabled" (default) | "enabled" | "unknown" | "absent"
	codeUsageStatus int
	codeUsageBody   map[string]any
	codeUsageCalls  int
}

type idleProbeStep struct {
	uuid       string
	inputOther int64
	output     int64
	read       int64
	creation   int64
}

func newIdleTestHarness(model string) *idleTestHarness {
	limit := int64(200000)
	sess := nativeTestSession("s1", 150000, &limit)
	sess["agent_config"] = map[string]any{"model": model}
	delete(sess, "metadata")
	return &idleTestHarness{
		session: sess,
		turns: []NativeTurn{
			{
				TurnID: "turn-user-1",
				Items: []NativeItem{
					{ItemID: "msg-u1", Type: "user_message", Text: "hello"},
					{ItemID: "msg-a1", Type: "assistant_message", Text: "hi"},
				},
			},
		},
		goal: nil,
		usage: map[string]any{
			"kind": "ok",
			"quota": map[string]any{
				"usages": map[string]any{
					"limit5h": map[string]any{"usedRatio": 0.25},
					"weekly":  map[string]any{"usedRatio": 0.30},
				},
			},
		},
		config: map[string]any{
			"default_model": model,
			"providers": map[string]any{
				"managed:kimi-code": map[string]any{"type": "kimi", "baseUrl": defaultManagedBaseURL, "oauth": map[string]any{"storage": "file", "key": "oauth/kimi-code"}},
				"kimi-code":         map[string]any{"type": "kimi", "oauth": map[string]any{"key": "kimi-code"}},
				"moonshot":          map[string]any{"type": "openai_legacy", "base_url": "https://api.moonshot.cn/v1"},
				"custom":            map[string]any{"type": "openai_legacy", "base_url": "https://example.com/v1"},
			},
			"models": map[string]any{
				"kimi-code/kimi-for-coding": map[string]any{"provider": "kimi-code", "model": "kimi-for-coding"},
				"moonshot/kimi-k2":          map[string]any{"provider": "moonshot", "model": "kimi-k2"},
				"custom/model":              map[string]any{"provider": "custom", "model": "model"},
			},
		},
		nextTurnNum:    1,
		probeCacheRead: 1900,
		userID:         "uid-idle-1",
		walletStatus:   "disabled",
	}
}

func (h *idleTestHarness) handler(t *testing.T) http.Handler {
	t.Helper()
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h.mu.Lock()
		defer h.mu.Unlock()
		switch {
		case h.forkHandler != nil && ((r.URL.Path == "/api/v1/sessions/s1/agents/main/turns" && r.URL.Query().Get("page_size") == "2") || r.URL.Path == "/api/v1/sessions/s1:fork" || strings.HasPrefix(r.URL.Path, "/api/v1/sessions/session_probe") || r.URL.Path == "/api/v1/tools"):
			h.forkHandler.ServeHTTP(w, r)
		case r.Method == http.MethodGet && r.URL.Path == "/api/v1/config":
			writeNativeTestEnvelope(w, h.config)
		case r.Method == http.MethodGet && r.URL.Path == "/api/v1/sessions":
			writeNativeTestEnvelope(w, map[string]any{"items": []any{h.session}})
		case r.Method == http.MethodGet && r.URL.Path == "/api/v1/sessions/s1":
			writeNativeTestEnvelope(w, h.session)
		case r.Method == http.MethodGet && r.URL.Path == "/api/v1/sessions/s1/agents/main/turns":
			h.turnsReads++
			if h.onTurnsRead != nil && len(h.prompts) > 0 && h.turnsReads-h.promptTurnsBase == h.onTurnsReadIndex {
				h.onTurnsRead()
			}
			cp := append([]NativeTurn(nil), h.turns...)
			writeNativeTestEnvelope(w, map[string]any{"turns": cp})
		case r.Method == http.MethodGet && r.URL.Path == "/api/v1/sessions/s1/goal":
			writeNativeTestEnvelope(w, h.goal)
		case r.Method == http.MethodGet && r.URL.Path == "/api/v1/oauth/usage":
			writeNativeTestEnvelope(w, h.usage)
		case r.Method == http.MethodGet && r.URL.Path == "/api/v1/oauth/userinfo":
			writeNativeTestEnvelope(w, map[string]any{
				"user_id":      h.userID,
				"workspace_id": h.workspaceID,
				"nickname":     "IdleTestUser",
			})
		case r.Method == http.MethodPost && r.URL.Path == "/api/v1/sessions/s1/prompts":
			var body map[string]any
			_ = json.NewDecoder(r.Body).Decode(&body)
			h.prompts = append(h.prompts, body)
			if h.rejectPrompt {
				w.WriteHeader(http.StatusConflict)
				return
			}
			h.promptTurnsBase = h.turnsReads
			turnID := "turn-ka-" + string(rune('0'+h.nextTurnNum))
			userMsgID := "msg-ka-u-" + string(rune('0'+h.nextTurnNum))
			h.nextTurnNum++
			content := body["content"].([]any)
			message := content[0].(map[string]any)["text"].(string)
			items := []NativeItem{{ItemID: userMsgID, Type: "user_message", Text: message}}
			if h.emitToolCall {
				items = append(items, NativeItem{ItemID: "tool-1", Type: "tool_call", Name: "Bash"})
			}
			if !h.slowPrompt {
				items = append(items, NativeItem{ItemID: "msg-ka-a", Type: "assistant_message", Text: "1"})
			}
			h.turns = append(h.turns, NativeTurn{TurnID: turnID, Items: items})
			if h.wirePath != "" {
				if len(h.probeSteps) > 0 {
					for index, spec := range h.probeSteps {
						appendIdleTestStepUsage(t, h.wirePath, h.session["agent_config"].(map[string]any)["model"].(string), turnID, spec.uuid, index+1, time.Now().UTC(), spec.inputOther, spec.output, spec.read, spec.creation)
					}
				} else if h.probeCacheRead > 0 || h.probeCacheWrite > 0 {
					appendIdleTestStep(t, h.wirePath, h.session["agent_config"].(map[string]any)["model"].(string), turnID, time.Now().UTC(), h.probeCacheRead, h.probeCacheWrite)
				}
			}
			if h.acknowledge != nil {
				close(h.acknowledge)
			}
			if h.mutateWorkspace != nil {
				if err := h.mutateWorkspace(); err != nil {
					t.Error(err)
				}
			}
			if h.appendExtraTurn {
				h.turns = append(h.turns, NativeTurn{
					TurnID: "turn-user-new",
					Items: []NativeItem{
						{ItemID: "msg-u-new", Type: "user_message", Text: "用户新消息"},
						{ItemID: "msg-a-new", Type: "assistant_message", Text: "好的"},
					},
				})
			}
			writeNativeTestEnvelope(w, map[string]any{
				"prompt_id":       "prompt-" + turnID,
				"user_message_id": userMsgID,
				"status":          "accepted",
			})
		case r.Method == http.MethodPost && r.URL.Path == "/api/v1/sessions/s1:undo":
			var body map[string]any
			_ = json.NewDecoder(r.Body).Decode(&body)
			h.undos = append(h.undos, body)
			if h.undoFail {
				w.WriteHeader(http.StatusInternalServerError)
				_ = json.NewEncoder(w).Encode(map[string]any{"code": 50001, "msg": "undo rejected"})
				return
			}
			targetID, _ := body["turn_id"].(string)
			kept := []NativeTurn{}
			removed := []string{}
			for _, turn := range h.turns {
				if turn.TurnID == targetID {
					removed = append(removed, turn.TurnID)
					continue
				}
				kept = append(kept, turn)
			}
			h.turns = kept
			writeNativeTestEnvelope(w, map[string]any{"removed_turn_ids": removed})
		case r.Method == http.MethodPost && r.URL.Path == "/api/v1/sessions/s1:compact":
			h.compactions++
			writeNativeTestEnvelope(w, map[string]any{})
		default:
			writeNativeTestEnvelope(w, map[string]any{})
		}
	})
}

func startIdleKeepAliveService(t *testing.T, h *idleTestHarness, home string, lastActivity time.Time) *NativeService {
	t.Helper()
	if h.session["metadata"] == nil {
		h.session["metadata"] = map[string]any{"cwd": home}
	}
	credDir := filepath.Join(home, "credentials")
	if err := os.MkdirAll(credDir, 0o700); err != nil {
		t.Fatal(err)
	}
	credBytes, _ := json.Marshal(map[string]any{
		"access_token":  "tok-idle-test",
		"refresh_token": "ref-idle-test",
		"expires_at":    time.Now().Add(2 * time.Hour).Unix(),
		"token_type":    "Bearer",
	})
	if err := os.WriteFile(filepath.Join(credDir, "kimi-code.json"), credBytes, 0o600); err != nil {
		t.Fatal(err)
	}
	h.wirePath = filepath.Join(home, "sessions", "wd_test", "session_s1", "agents", "main", "wire.jsonl")
	service, _ := newAutomationTestServiceWithHome(t, h.handler(t), home)
	service.quota.httpClient = &http.Client{
		Transport: roundTripFunc(func(req *http.Request) (*http.Response, error) {
			h.mu.Lock()
			defer h.mu.Unlock()
			h.codeUsageCalls++
			if h.codeUsageStatus != 0 {
				return jsonResponse(h.codeUsageStatus, `{"error":"injected"}`), nil
			}
			if h.codeUsageBody != nil {
				raw, _ := json.Marshal(h.codeUsageBody)
				return jsonResponse(http.StatusOK, string(raw)), nil
			}
			usages := map[string]any{}
			if usageMap, ok := h.usage.(map[string]any); ok {
				if kind, _ := usageMap["kind"].(string); kind != "" && kind != "ok" {
					return jsonResponse(http.StatusServiceUnavailable, `{"error":"usage unavailable"}`), nil
				}
				if quotaMap, ok := usageMap["quota"].(map[string]any); ok {
					if rawUsages, ok := quotaMap["usages"].(map[string]any); ok {
						for k, v := range rawUsages {
							normKey := k
							if k == "limit5h" {
								normKey = "limit_5h"
							} else if k == "weekly" || k == "limit7d" {
								normKey = "limit_7d"
							}
							if wm, ok := v.(map[string]any); ok {
								entry := map[string]any{}
								if r, exists := wm["usedRatio"]; exists {
									entry["used_ratio"] = r
								}
								if r, exists := wm["resetAt"]; exists {
									entry["reset_time"] = r
								}
								usages[normKey] = entry
							}
						}
					}
				}
			}
			doc := map[string]any{"usages": usages}
			switch h.walletStatus {
			case "", "disabled":
				doc["wallet"] = map[string]any{"monthlyChargeLimitEnabled": false}
			case "enabled":
				doc["wallet"] = map[string]any{"monthlyChargeLimitEnabled": true}
			case "unknown":
				doc["wallet"] = map[string]any{"balance": map[string]any{"type": "BOOSTER", "amount": 500000000}}
			case "absent":
				// omit wallet
			}
			raw, _ := json.Marshal(doc)
			return jsonResponse(http.StatusOK, string(raw)), nil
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
		goalKnown:    true,
		revision:     1,
		lastActivity: lastActivity,
	}
	reduceSessionState(&cs)
	service.mu.Lock()
	service.cache["s1"] = cs
	service.mu.Unlock()
	return service
}

func appendIdleTestStep(t *testing.T, path, model, turn string, at time.Time, read, creation int) {
	t.Helper()
	appendIdleTestStepUsage(t, path, model, turn, "step-"+turn, 1, at, 1000, 1, int64(read), int64(creation))
}

func appendIdleTestStepUsage(t *testing.T, path, model, turn, uuid string, index int, at time.Time, inputOther, output, read, creation int64) {
	t.Helper()
	file, err := os.OpenFile(path, os.O_APPEND|os.O_WRONLY, 0o600)
	if err != nil {
		t.Fatal(err)
	}
	defer file.Close()
	usage := fmt.Sprintf(`{"inputOther":%d,"output":%d,"inputCacheRead":%d,"inputCacheCreation":%d}`, inputOther, output, read, creation)
	if _, err = fmt.Fprintf(file, `{"type":"usage.record","agentId":"main","model":%q,"usage":%s,"usageScope":"turn","time":%d}`+"\n"+
		`{"type":"context.append_loop_event","agentId":"main","event":{"type":"step.end","uuid":%q,"turnId":%q,"step":%d,"finishReason":"end_turn","usage":%s},"time":%d}`+"\n",
		model, usage, at.UnixMilli(), uuid, turn, index, usage, at.UnixMilli()); err != nil {
		t.Fatal(err)
	}
}

func waitUntilIdleDone(t *testing.T, service *NativeService, id string) {
	t.Helper()
	deadline := time.Now().Add(idleKeepAliveTestWaitTimeout)
	for time.Now().Before(deadline) {
		if !service.isIdleKeepAliveInFlight(id) {
			return
		}
		time.Sleep(15 * time.Millisecond)
	}
	t.Fatalf("idle keepalive for %s stayed in flight past deadline", id)
}

func TestIdleKeepAliveCountLimitUndoAndUserReset(t *testing.T) {
	home := t.TempDir()
	now := time.Now().UTC().Truncate(time.Millisecond)
	keepAliveFixture{home: home, mainAge: 26 * time.Minute, background: false, lastCacheRead: 900}.write(t, "kimi-code/kimi-for-coding")

	h := newIdleTestHarness("kimi-code/kimi-for-coding")
	service := startIdleKeepAliveService(t, h, home, now.Add(-26*time.Minute))

	settings := defaultAutomationSettings()
	settings.IdleKeepAlive.Enabled = true
	settings.IdleKeepAlive.DefaultCount = 2
	if err := service.storeAutomationSettings(context.Background(), settings); err != nil {
		t.Fatal(err)
	}

	// Keepalive #1 at +26m (within 30m TTL, >= 25m interval).
	service.runIdleKeepAliveOnce(context.Background(), settings, "s1", now)
	waitUntilIdleDone(t, service, "s1")

	h.mu.Lock()
	if len(h.prompts) != 1 || len(h.undos) != 0 {
		t.Fatalf("after KA #1: prompts=%d undos=%d, want 1/0", len(h.prompts), len(h.undos))
	}
	if _, hasModel := h.prompts[0]["model"]; hasModel {
		t.Fatalf("keepalive must not override model parameter: %+v", h.prompts[0])
	}
	if _, hasThinking := h.prompts[0]["thinking"]; hasThinking {
		t.Fatalf("keepalive must not override thinking parameter: %+v", h.prompts[0])
	}
	if len(h.turns) != 2 || h.turns[0].TurnID != "turn-user-1" || h.turns[1].TurnID != "turn-ka-1" {
		t.Fatalf("turns without undo = %+v, want [turn-user-1 turn-ka-1]", h.turns)
	}
	h.mu.Unlock()

	// Keepalive #2 at +26m after KA #1.
	t2 := now.Add(26 * time.Minute)
	service.runIdleKeepAliveOnce(context.Background(), settings, "s1", t2)
	waitUntilIdleDone(t, service, "s1")

	h.mu.Lock()
	if len(h.prompts) != 2 || len(h.undos) != 0 {
		t.Fatalf("after KA #2: prompts=%d undos=%d, want 2/0", len(h.prompts), len(h.undos))
	}
	h.mu.Unlock()

	// Attempt #3 after count exhausted: must NOT send.
	t3 := t2.Add(26 * time.Minute)
	service.runIdleKeepAliveOnce(context.Background(), settings, "s1", t3)
	h.mu.Lock()
	if len(h.prompts) != 2 {
		t.Fatalf("prompts after count exhaustion = %d, want 2", len(h.prompts))
	}
	h.mu.Unlock()

	view, err := service.sessionKeepAliveView(context.Background(), "s1", t3)
	if err != nil {
		t.Fatal(err)
	}
	if view.StoppedReason != "count_exhausted" || view.UsedCount != 2 {
		t.Fatalf("exhausted view = %+v, want count_exhausted / used=2", view)
	}

	// User sends a new message -> count and timer reset.
	userAt := t3.Add(2 * time.Minute)
	service.noteUserMessage(context.Background(), "s1", userAt)
	afterReset, err := service.sessionKeepAliveView(context.Background(), "s1", userAt)
	if err != nil {
		t.Fatal(err)
	}
	if afterReset.UsedCount != 0 || afterReset.StoppedReason != "" {
		t.Fatalf("after user reset = %+v, want used=0 and empty stop reason", afterReset)
	}

	// User activity alone cannot warm the prefix. Add the real model step.
	h.mu.Lock()
	h.turns = append(h.turns, NativeTurn{TurnID: "turn-user-2", Items: []NativeItem{{Type: "user_message", Text: "new request"}, {Type: "assistant_message", Text: "hello"}}})
	h.mu.Unlock()
	appendIdleTestStep(t, h.wirePath, "kimi-code/kimi-for-coding", "turn-user-2", userAt.Add(time.Second), 1900, 0)
	// 26m after the real request, keepalive fires again.
	t4 := userAt.Add(26 * time.Minute)
	service.runIdleKeepAliveOnce(context.Background(), settings, "s1", t4)
	waitUntilIdleDone(t, service, "s1")
	h.mu.Lock()
	if len(h.prompts) != 3 {
		t.Fatalf("prompts after reset = %d, want 3", len(h.prompts))
	}
	h.mu.Unlock()
}

func TestIdleKeepAliveBlocksCompactionUntilFinished(t *testing.T) {
	home := t.TempDir()
	now := time.Now().UTC().Truncate(time.Millisecond)
	keepAliveFixture{home: home, mainAge: 26 * time.Minute, background: false}.write(t, "kimi-code/kimi-for-coding")

	h := newIdleTestHarness("kimi-code/kimi-for-coding")
	service := startIdleKeepAliveService(t, h, home, now.Add(-30*time.Minute))

	settings := defaultAutomationSettings()
	settings.IdleKeepAlive.Enabled = true
	settings.IdleKeepAlive.DefaultCount = 1
	settings.Compaction.Enabled = true
	settings.Compaction.IdleMinutes = 25
	settings.Compaction.ContextThreshold = 50
	if err := service.storeAutomationSettings(context.Background(), settings); err != nil {
		t.Fatal(err)
	}

	if _, err := service.cacheScan(context.Background(), now, false); err != nil {
		t.Fatal(err)
	}
	// While keepalive still has budget (0/1), compaction MUST NOT run.
	service.runCompaction(context.Background(), settings, "s1", now)
	h.mu.Lock()
	if h.compactions != 0 {
		t.Fatalf("compactions during active keepalive = %d, want 0", h.compactions)
	}
	h.mu.Unlock()

	// Fire the single keepalive.
	service.runIdleKeepAliveOnce(context.Background(), settings, "s1", now)
	waitUntilIdleDone(t, service, "s1")

	// Right after keepalive (10m later, still inside 25m refreshed cache window), compaction still holds off.
	service.runCompaction(context.Background(), settings, "s1", now.Add(10*time.Minute))
	h.mu.Lock()
	if h.compactions != 0 {
		t.Fatalf("compactions inside refreshed window = %d, want 0", h.compactions)
	}
	h.mu.Unlock()

	// After the keepalive's refreshed interval finishes (+26m), compaction takes over!
	service.runCompaction(context.Background(), settings, "s1", now.Add(26*time.Minute))
	h.mu.Lock()
	if h.compactions != 1 {
		t.Fatalf("compactions after keepalive ended = %d, want 1", h.compactions)
	}
	h.mu.Unlock()
}

func TestIdleKeepAliveGuardrails(t *testing.T) {
	t.Run("paused during account switch", func(t *testing.T) {
		home := t.TempDir()
		now := time.Now().UTC().Truncate(time.Millisecond)
		keepAliveFixture{home: home, mainAge: 26 * time.Minute}.write(t, "kimi-code/kimi-for-coding")
		h := newIdleTestHarness("kimi-code/kimi-for-coding")
		service := startIdleKeepAliveService(t, h, home, now.Add(-26*time.Minute))
		settings := defaultAutomationSettings()
		settings.IdleKeepAlive.Enabled = true
		_ = service.storeAutomationSettings(context.Background(), settings)

		resume := service.pauseForAccountSwitch()
		service.runIdleKeepAliveOnce(context.Background(), settings, "s1", now)
		h.mu.Lock()
		if len(h.prompts) != 0 {
			t.Fatalf("prompts while account switch paused = %d, want 0", len(h.prompts))
		}
		h.mu.Unlock()
		resume()

		service.runIdleKeepAliveOnce(context.Background(), settings, "s1", now)
		waitUntilIdleDone(t, service, "s1")
		h.mu.Lock()
		if len(h.prompts) != 1 {
			t.Fatalf("prompts after switch resume = %d, want 1", len(h.prompts))
		}
		h.mu.Unlock()
	})

	t.Run("stops on low quota and emits toast alert", func(t *testing.T) {
		home := t.TempDir()
		now := time.Now().UTC().Truncate(time.Millisecond)
		keepAliveFixture{home: home, mainAge: 26 * time.Minute}.write(t, "kimi-code/kimi-for-coding")
		h := newIdleTestHarness("kimi-code/kimi-for-coding")
		h.usage = map[string]any{
			"kind": "ok",
			"quota": map[string]any{
				"usages": map[string]any{
					"limit5h": map[string]any{"usedRatio": 0.95},
				},
			},
		}
		service := startIdleKeepAliveService(t, h, home, now.Add(-26*time.Minute))
		settings := defaultAutomationSettings()
		settings.IdleKeepAlive.Enabled = true
		settings.IdleKeepAlive.MinQuotaPercent = 10
		_ = service.storeAutomationSettings(context.Background(), settings)

		service.runIdleKeepAliveOnce(context.Background(), settings, "s1", now)
		h.mu.Lock()
		if len(h.prompts) != 0 {
			t.Fatalf("prompts on low quota = %d, want 0", len(h.prompts))
		}
		h.mu.Unlock()
		view, _ := service.sessionKeepAliveView(context.Background(), "s1", now)
		if view.StoppedReason != "quota_low" || !strings.Contains(view.StoppedDetail, "剩余额度") {
			t.Fatalf("low quota view = %+v", view)
		}
		batch := service.bus.Poll(context.Background(), 0, []string{"keepalive"}, 10*time.Millisecond)
		foundAlert := false
		for _, event := range batch.Events {
			if payload, ok := event.Value.(map[string]any); ok && payload["type"] == "keepalive.alert" {
				foundAlert = true
			}
		}
		if !foundAlert {
			t.Fatalf("expected keepalive.alert toast event on low quota stop, got %+v", batch.Events)
		}
	})

	t.Run("blocks on active goal, pending approval, archived, and shutdown past TTL", func(t *testing.T) {
		cases := []struct {
			name    string
			mainAge time.Duration
			mutate  func(h *idleTestHarness)
		}{
			{"active goal", 26 * time.Minute, func(h *idleTestHarness) { h.goal = map[string]any{"status": "active"} }},
			{"pending approval", 26 * time.Minute, func(h *idleTestHarness) { h.session["pending_interaction"] = "approval" }},
			{"archived session", 26 * time.Minute, func(h *idleTestHarness) { h.session["archived"] = true }},
			{"shutdown past TTL no catchup", 45 * time.Minute, func(h *idleTestHarness) {}},
		}
		for _, tc := range cases {
			t.Run(tc.name, func(t *testing.T) {
				home := t.TempDir()
				now := time.Now().UTC().Truncate(time.Millisecond)
				keepAliveFixture{home: home, mainAge: tc.mainAge}.write(t, "kimi-code/kimi-for-coding")
				h := newIdleTestHarness("kimi-code/kimi-for-coding")
				tc.mutate(h)
				service := startIdleKeepAliveService(t, h, home, now.Add(-tc.mainAge))
				settings := defaultAutomationSettings()
				settings.IdleKeepAlive.Enabled = true
				_ = service.storeAutomationSettings(context.Background(), settings)

				service.runIdleKeepAliveOnce(context.Background(), settings, "s1", now)
				h.mu.Lock()
				if len(h.prompts) != 0 {
					t.Fatalf("%s: prompts = %d, want 0", tc.name, len(h.prompts))
				}
				h.mu.Unlock()
			})
		}
	})
}

func newIdleTestGitRepository(t *testing.T) string {
	t.Helper()
	if _, err := exec.LookPath("git"); err != nil {
		t.Skip("git unavailable")
	}
	repo := t.TempDir()
	runIdleTestGit(t, repo, "init")
	return repo
}

func runIdleTestGit(t *testing.T, cwd string, args ...string) []byte {
	t.Helper()
	out, err := exec.Command("git", append([]string{"-C", cwd}, args...)...).CombinedOutput()
	if err != nil {
		t.Fatalf("git %v: %v: %s", args, err, out)
	}
	return out
}

func writeIdleTestFile(t *testing.T, path, text string) {
	t.Helper()
	if err := os.WriteFile(path, []byte(text), 0o600); err != nil {
		t.Fatal(err)
	}
}

func TestIdleKeepAliveUndoSafetyChecks(t *testing.T) {
	t.Run("skips undo when newer turn arrived", func(t *testing.T) {
		home := t.TempDir()
		now := time.Now().UTC().Truncate(time.Millisecond)
		keepAliveFixture{home: home, mainAge: 26 * time.Minute}.write(t, "kimi-code/kimi-for-coding")
		h := newIdleTestHarness("kimi-code/kimi-for-coding")
		h.appendExtraTurn = true
		service := startIdleKeepAliveService(t, h, home, now.Add(-26*time.Minute))
		settings := defaultAutomationSettings()
		settings.IdleKeepAlive.Enabled = true
		_ = service.storeAutomationSettings(context.Background(), settings)

		service.runIdleKeepAliveOnce(context.Background(), settings, "s1", now)
		waitUntilIdleDone(t, service, "s1")

		h.mu.Lock()
		if len(h.undos) != 0 {
			t.Fatalf("undos = %d, want 0 when a newer turn appeared", len(h.undos))
		}
		h.mu.Unlock()
	})

	t.Run("skips undo and stops on tool call", func(t *testing.T) {
		home := t.TempDir()
		now := time.Now().UTC().Truncate(time.Millisecond)
		keepAliveFixture{home: home, mainAge: 26 * time.Minute}.write(t, "kimi-code/kimi-for-coding")
		h := newIdleTestHarness("kimi-code/kimi-for-coding")
		h.emitToolCall = true
		service := startIdleKeepAliveService(t, h, home, now.Add(-26*time.Minute))
		settings := defaultAutomationSettings()
		settings.IdleKeepAlive.Enabled = true
		_ = service.storeAutomationSettings(context.Background(), settings)

		service.runIdleKeepAliveOnce(context.Background(), settings, "s1", now)
		waitUntilIdleDone(t, service, "s1")

		h.mu.Lock()
		if len(h.undos) != 0 {
			t.Fatalf("undos = %d, want 0 when tool_call occurred", len(h.undos))
		}
		h.mu.Unlock()
		view, _ := service.sessionKeepAliveView(context.Background(), "s1", now)
		if view.StoppedReason != "tool_call" {
			t.Fatalf("StoppedReason = %q, want tool_call", view.StoppedReason)
		}
	})

	t.Run("does not run git scan in keepalive even with oversized files", func(t *testing.T) {
		repo := newIdleTestGitRepository(t)
		file := filepath.Join(repo, "a.txt")
		writeIdleTestFile(t, file, "initial\n")
		runIdleTestGit(t, repo, "add", "a.txt")
		runIdleTestGit(t, repo, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-m", "init")
		writeIdleTestFile(t, file, "modified\n")
		if err := os.Truncate(file, (8<<20)+1); err != nil {
			t.Fatal(err)
		}
		porcelainBefore := runIdleTestGit(t, repo, "status", "--porcelain=v1", "-z")

		home := t.TempDir()
		now := time.Now().UTC().Truncate(time.Millisecond)
		keepAliveFixture{home: home, mainAge: 26 * time.Minute, lastCacheRead: 900}.write(t, "kimi-code/kimi-for-coding")
		h := newIdleTestHarness("kimi-code/kimi-for-coding")
		h.session["metadata"] = map[string]any{"cwd": repo}
		service := startIdleKeepAliveService(t, h, home, now.Add(-26*time.Minute))
		settings := defaultAutomationSettings()
		settings.IdleKeepAlive.Enabled = true
		if err := service.storeAutomationSettings(context.Background(), settings); err != nil {
			t.Fatal(err)
		}

		service.runIdleKeepAliveOnce(context.Background(), settings, "s1", now)
		waitUntilIdleDone(t, service, "s1")

		if after := runIdleTestGit(t, repo, "status", "--porcelain=v1", "-z"); len(after) == 0 || !bytes.Equal(after, porcelainBefore) {
			t.Fatalf("expected identical dirty porcelain before and after, got %q and %q", porcelainBefore, after)
		}
		h.mu.Lock()
		prompts, undos := len(h.prompts), len(h.undos)
		h.mu.Unlock()
		if prompts != 1 || undos != 0 {
			t.Fatalf("prompts = %d, undos = %d, want 1 and 0 without git scan blocking", prompts, undos)
		}
		view, err := service.sessionKeepAliveView(context.Background(), "s1", now)
		if err != nil || view.StoppedReason != "" || view.LastResult != keepAliveHit {
			t.Fatalf("keepalive view = %+v, err = %v", view, err)
		}
	})
}

func TestIdleKeepAliveRechecksActivityAfterGitScan(t *testing.T) {
	// Keepalive no longer runs git scans or :undo; a new user turn that lands
	// during verification settles recorded evidence and preserves conversation.
	home := t.TempDir()
	now := time.Now().UTC().Truncate(time.Millisecond)
	keepAliveFixture{home: home, mainAge: 26 * time.Minute}.write(t, "kimi-code/kimi-for-coding")
	h := newIdleTestHarness("kimi-code/kimi-for-coding")
	h.onTurnsReadIndex = 1
	h.onTurnsRead = func() {
		h.turns = append(h.turns, NativeTurn{
			TurnID: "turn-user-late",
			Items: []NativeItem{
				{ItemID: "msg-late-u", Type: "user_message", Text: "用户插话"},
				{ItemID: "msg-late-a", Type: "assistant_message", Text: "收到"},
			},
		})
	}
	service := startIdleKeepAliveService(t, h, home, now.Add(-26*time.Minute))
	settings := defaultAutomationSettings()
	settings.IdleKeepAlive.Enabled = true
	if err := service.storeAutomationSettings(context.Background(), settings); err != nil {
		t.Fatal(err)
	}

	service.runIdleKeepAliveOnce(context.Background(), settings, "s1", now)
	waitUntilIdleDone(t, service, "s1")

	h.mu.Lock()
	prompts, undos := len(h.prompts), len(h.undos)
	h.mu.Unlock()
	if prompts != 1 || undos != 0 {
		t.Fatalf("prompts = %d, undos = %d, want 1 and 0", prompts, undos)
	}
	view, err := service.sessionKeepAliveView(context.Background(), "s1", now)
	if err != nil {
		t.Fatal(err)
	}
	if view.StoppedReason != "" || !strings.Contains(view.LastNote, "保活后已有新回合") {
		t.Fatalf("keepalive view = %+v, want note mentioning newer turn", view)
	}
}

func TestKeepAliveGlobalSwitchAndColdActivation(t *testing.T) {
	ctx := context.Background()
	home := t.TempDir()
	now := time.Now().UTC()
	model := "kimi-code/kimi-for-coding"
	keepAliveFixture{home: home, mainAge: 2 * time.Hour}.write(t, model)
	h := newIdleTestHarness(model)
	s := startIdleKeepAliveService(t, h, home, now.Add(-2*time.Hour))

	// Legacy mode='count' rows with empty lease_id must NOT auto-activate on upgrade.
	if _, err := s.db.Exec(`INSERT INTO session_keepalive_state(session_id,mode,target_count,lease_id) VALUES('s1','count',3,'')`); err != nil {
		t.Fatal(err)
	}
	view, err := s.sessionKeepAliveView(ctx, "s1", now)
	if err != nil || view.EffectiveEnabled || view.State != KeepAliveStateDisabled {
		t.Fatalf("legacy mode=count with empty lease_id must stay disabled: %+v, %v", view, err)
	}
	if err = s.automationTick(ctx, now); err != nil || s.initializedCacheStore() != nil {
		t.Fatalf("legacy unleased count override initialized a cache scan, err=%v", err)
	}

	// Explicit manual lease via setSessionKeepAlive works even when global IdleKeepAlive.Enabled is false.
	view, err = s.setSessionKeepAlive(ctx, map[string]any{"id": "s1", "mode": IdleModeCount, "targetCount": float64(3)})
	if err != nil || !view.EffectiveEnabled || view.LeaseID == "" {
		t.Fatalf("manual count lease under global off: %+v, %v", view, err)
	}
	if _, err = s.setSessionKeepAlive(ctx, map[string]any{"id": "s1", "mode": IdleModeDefault}); err != nil {
		t.Fatal(err)
	}

	settings := defaultAutomationSettings()
	settings.IdleKeepAlive.Enabled = true
	if err = s.storeAutomationSettings(ctx, settings); err != nil {
		t.Fatal(err)
	}
	s.runIdleKeepAliveOnce(ctx, settings, "s1", now)
	view, err = s.sessionKeepAliveView(ctx, "s1", now)
	if err != nil || view.StoppedReason != "" || view.UsedCount != 0 || !strings.Contains(view.StoppedDetail, "真实请求") {
		t.Fatalf("cold historical session = %+v, %v", view, err)
	}
	appendIdleTestStep(t, h.wirePath, model, "turn-user-2", now.Add(time.Minute), 1900, 0)
	h.mu.Lock()
	h.turns = append(h.turns, NativeTurn{TurnID: "turn-user-2", Items: []NativeItem{{Type: "user_message", Text: "next"}}})
	h.mu.Unlock()
	s.runIdleKeepAliveOnce(ctx, settings, "s1", now.Add(27*time.Minute))
	waitUntilIdleDone(t, s, "s1")
	view, err = s.sessionKeepAliveView(ctx, "s1", now.Add(27*time.Minute))
	if err != nil || view.LastResult != keepAliveHit || view.UsedCount != 1 {
		t.Fatalf("keepalive after real request = %+v, %v", view, err)
	}
}

func TestKeepAliveReadDoesNotWriteAndLegacyModeStops(t *testing.T) {
	ctx := context.Background()
	now := time.Now().UTC()
	home := t.TempDir()
	model := "kimi-code/kimi-for-coding"
	keepAliveFixture{home: home, mainAge: 26 * time.Minute}.write(t, model)
	s := startIdleKeepAliveService(t, newIdleTestHarness(model), home, now.Add(-26*time.Minute))
	if _, err := s.db.Exec(`INSERT INTO session_keepalive_state(session_id,mode,until_at) VALUES('s1','until','2030-01-01T00:00:00Z')`); err != nil {
		t.Fatal(err)
	}
	view, err := s.sessionKeepAliveView(ctx, "s1", now)
	if err != nil || view.State != KeepAliveStateStopped || view.Mode != IdleModeOff || view.StoppedReason != "legacy_until_removed" {
		t.Fatalf("legacy view = %+v, %v", view, err)
	}
	var mode string
	if err := s.db.QueryRow(`SELECT mode FROM session_keepalive_state WHERE session_id='s1'`).Scan(&mode); err != nil || mode != "until" {
		t.Fatalf("get mutated legacy data: mode=%q err=%v", mode, err)
	}
	var tables int
	if err := s.db.QueryRow(`SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name='cache_steps'`).Scan(&tables); err != nil || tables != 0 {
		t.Fatalf("get initialized cache tables: count=%d err=%v", tables, err)
	}
}

func TestKeepAliveBudgetAndMissFuseAcrossProviders(t *testing.T) {
	ctx := context.Background()
	for _, tc := range []struct {
		model    string
		interval time.Duration
	}{
		{"kimi-code/kimi-for-coding", 25 * time.Minute},
		{"moonshot/kimi-k2", 4 * time.Minute},
		{"custom/model", 4 * time.Minute},
	} {
		t.Run(tc.model, func(t *testing.T) {
			home := t.TempDir()
			now := time.Now().UTC()
			age := tc.interval + 15*time.Second
			keepAliveFixture{home: home, mainAge: age, lastCacheRead: 1900}.write(t, tc.model)
			h := newIdleTestHarness(tc.model)
			h.probeCacheRead, h.probeCacheWrite = 0, 1000
			s := startIdleKeepAliveService(t, h, home, now.Add(-age))
			settings := defaultAutomationSettings()
			settings.IdleKeepAlive.Enabled = true
			settings.IdleKeepAlive.DefaultCount = 4
			if err := s.storeAutomationSettings(ctx, settings); err != nil {
				t.Fatal(err)
			}
			for i := range 2 {
				tick := now.Add(time.Duration(i) * age)
				s.runIdleKeepAliveOnce(ctx, settings, "s1", tick)
				waitUntilIdleDone(t, s, "s1")
			}
			view, err := s.sessionKeepAliveView(ctx, "s1", now.Add(age))
			if err != nil || view.StoppedReason != "coverage_low" || view.LastResult != keepAliveMiss || view.UsedCount != 1 || view.SpentTokens <= 0 || !view.Anomaly {
				t.Fatalf("first low coverage must stop immediately = %+v, %v", view, err)
			}
			// Model capacity margin check replaces the old 400K wall: 850K on 1M passes, near-limit stops.
			limit1M := int64(1_000_000)
			if ok, _, _, reason := checkKeepAliveCapacityMargin(NativeSession{Usage: &NativeUsage{ContextTokens: 850_000, ContextLimit: &limit1M}}, cache.Step{}, nil, tc.model, keepAliveLeaseBinding{}); !ok {
				t.Fatalf("850K on 1M must pass capacity margin: %s", reason)
			}
			if ok, _, _, _ := checkKeepAliveCapacityMargin(NativeSession{Usage: &NativeUsage{ContextTokens: 999_000, ContextLimit: &limit1M}}, cache.Step{}, nil, tc.model, keepAliveLeaseBinding{}); ok {
				t.Fatal("near-limit context must fail capacity margin check")
			}
		})
	}
}

func TestKeepAliveSlowTurnAndTransientRejection(t *testing.T) {
	ctx := context.Background()
	home := t.TempDir()
	now := time.Now().UTC()
	model := "kimi-code/kimi-for-coding"
	keepAliveFixture{home: home, mainAge: 26 * time.Minute}.write(t, model)
	h := newIdleTestHarness(model)
	h.rejectPrompt = true
	s := startIdleKeepAliveService(t, h, home, now.Add(-26*time.Minute))
	settings := defaultAutomationSettings()
	settings.IdleKeepAlive.Enabled = true
	if err := s.storeAutomationSettings(ctx, settings); err != nil {
		t.Fatal(err)
	}
	s.runIdleKeepAliveOnce(ctx, settings, "s1", now)
	waitUntilIdleDone(t, s, "s1")
	s.runIdleKeepAliveOnce(ctx, settings, "s1", now.Add(time.Second))
	h.mu.Lock()
	if len(h.prompts) != 1 {
		t.Fatalf("retry fired during backoff: %d prompts", len(h.prompts))
	}
	h.rejectPrompt, h.slowPrompt, h.acknowledge = false, true, make(chan struct{})
	ack := h.acknowledge
	h.mu.Unlock()
	s.runIdleKeepAliveOnce(ctx, settings, "s1", now.Add(time.Minute))
	select {
	case <-ack:
	case <-time.After(3 * time.Second):
		t.Fatal("retry never reached official API")
	}
	time.Sleep(50 * time.Millisecond)
	s.runIdleKeepAliveOnce(ctx, settings, "s1", now.Add(2*time.Minute))
	h.mu.Lock()
	if len(h.prompts) != 2 || len(h.undos) != 0 {
		t.Fatalf("pending reply produced duplicate send or premature undo: prompts=%d undos=%d", len(h.prompts), len(h.undos))
	}
	tail := &h.turns[len(h.turns)-1]
	tail.Items = append(tail.Items, NativeItem{Type: "assistant_message", Text: "1"})
	h.mu.Unlock()
	waitUntilIdleDone(t, s, "s1")
	view, err := s.sessionKeepAliveView(ctx, "s1", now.Add(time.Minute))
	if err != nil || view.LastResult != keepAliveHit || view.UsedCount != 1 || view.StoppedReason != "" {
		t.Fatalf("retry following transient rejection = %+v, %v", view, err)
	}
}

func TestKeepAliveTurnMustOnlyContainMatchingUserMessage(t *testing.T) {
	job := idleKeepAliveJob{preLastTurnID: "previous", message: idleKeepAlivePrompt + " #nonce", userMessageID: "expected"}
	for _, items := range [][]NativeItem{
		{{Type: "user_message", ItemID: "unexpected", Text: job.message}},
		{{Type: "assistant_message", ItemID: "expected", Text: job.message}},
		{{Type: "user_message", ItemID: "expected", Text: job.message}, {Type: "user_message", Text: "real question"}},
	} {
		if isIdleKeepAliveTurn(NativeTurn{TurnID: "candidate", Items: items}, job) {
			t.Errorf("accepted misattributed turn with items %+v", items)
		}
	}
}

// The probe turn's usage in these tests: the earliest step reads the cache, the
// second step is an expensive uncached step that the old first-step-only
// settlement would have ignored. estimate = max(1900, 150000) + 256 = 150256.
func keepAliveProbeSteps() []idleProbeStep {
	return []idleProbeStep{
		{uuid: "ka-step-a", inputOther: 1000, output: 1, read: 1900},
		{uuid: "ka-step-b", inputOther: 300000, output: 50, creation: 2000},
	}
}

const keepAliveProbeStepsTotal int64 = (1000 + 1900 + 0 + 1) + (300000 + 0 + 2000 + 50)

func TestIdleKeepAliveSettlesWholeTurnUsage(t *testing.T) {
	ctx := context.Background()
	home := t.TempDir()
	now := time.Now().UTC().Truncate(time.Millisecond)
	model := "kimi-code/kimi-for-coding"
	keepAliveFixture{home: home, mainAge: 26 * time.Minute, lastCacheRead: 1900}.write(t, model)
	h := newIdleTestHarness(model)
	h.session["usage"] = map[string]any{"context_tokens": int64(150000), "context_limit": int64(1_000_000)}
	h.probeSteps = keepAliveProbeSteps()
	service := startIdleKeepAliveService(t, h, home, now.Add(-26*time.Minute))
	settings := defaultAutomationSettings()
	settings.IdleKeepAlive.Enabled = true
	settings.IdleKeepAlive.DefaultCount = 2
	if err := service.storeAutomationSettings(ctx, settings); err != nil {
		t.Fatal(err)
	}

	service.runIdleKeepAliveOnce(ctx, settings, "s1", now)
	waitUntilIdleDone(t, service, "s1")

	h.mu.Lock()
	prompts, undos := len(h.prompts), len(h.undos)
	h.mu.Unlock()
	if prompts != 1 || undos != 0 {
		t.Fatalf("prompts=%d undos=%d, want 1/0", prompts, undos)
	}
	view, err := service.sessionKeepAliveView(ctx, "s1", now)
	if err != nil {
		t.Fatal(err)
	}
	if view.SpentTokens != keepAliveProbeStepsTotal {
		t.Fatalf("SpentTokens = %d, want the whole-turn settlement %d", view.SpentTokens, keepAliveProbeStepsTotal)
	}
	if view.LastResult != keepAliveHit {
		t.Fatalf("LastResult = %q, want hit from the earliest step", view.LastResult)
	}
	// Removal of the 400K wall allows probe #2 even when SpentTokens > 300K + 150K > 400K,
	// as long as model capacity margin is sufficient.
	service.runIdleKeepAliveOnce(ctx, settings, "s1", now.Add(26*time.Minute))
	waitUntilIdleDone(t, service, "s1")
	h.mu.Lock()
	prompts = len(h.prompts)
	h.mu.Unlock()
	if prompts != 2 {
		t.Fatalf("prompts after >400K spent = %d, want 2 (no 400K wall)", prompts)
	}
}

func TestIdleKeepAliveToolCallTurnStillSettlesUsage(t *testing.T) {
	ctx := context.Background()
	home := t.TempDir()
	now := time.Now().UTC().Truncate(time.Millisecond)
	model := "kimi-code/kimi-for-coding"
	keepAliveFixture{home: home, mainAge: 26 * time.Minute, lastCacheRead: 900}.write(t, model)
	h := newIdleTestHarness(model)
	h.emitToolCall = true
	h.probeSteps = keepAliveProbeSteps()
	service := startIdleKeepAliveService(t, h, home, now.Add(-26*time.Minute))
	settings := defaultAutomationSettings()
	settings.IdleKeepAlive.Enabled = true
	if err := service.storeAutomationSettings(ctx, settings); err != nil {
		t.Fatal(err)
	}

	service.runIdleKeepAliveOnce(ctx, settings, "s1", now)
	waitUntilIdleDone(t, service, "s1")

	h.mu.Lock()
	prompts, undos := len(h.prompts), len(h.undos)
	h.mu.Unlock()
	if prompts != 1 || undos != 0 {
		t.Fatalf("prompts=%d undos=%d, want 1/0", prompts, undos)
	}
	view, err := service.sessionKeepAliveView(ctx, "s1", now)
	if err != nil {
		t.Fatal(err)
	}
	if view.StoppedReason != "tool_call" {
		t.Fatalf("StoppedReason = %q, want tool_call", view.StoppedReason)
	}
	if view.SpentTokens != keepAliveProbeStepsTotal {
		t.Fatalf("SpentTokens = %d, want the settled spend %d on the tool-call terminal path", view.SpentTokens, keepAliveProbeStepsTotal)
	}
	if view.LastResult != keepAliveHit {
		t.Fatalf("LastResult = %q, want hit from the earliest step", view.LastResult)
	}
}

func TestIdleKeepAliveKeepsEstimateFloorWithoutUsageEvidence(t *testing.T) {
	ctx := context.Background()
	home := t.TempDir()
	now := time.Now().UTC().Truncate(time.Millisecond)
	model := "kimi-code/kimi-for-coding"
	keepAliveFixture{home: home, mainAge: 26 * time.Minute, lastCacheRead: 900}.write(t, model)
	h := newIdleTestHarness(model)
	h.probeCacheRead, h.probeCacheWrite = 0, 0 // the probe turn never produces a usable usage record
	service := startIdleKeepAliveService(t, h, home, now.Add(-26*time.Minute))
	settings := defaultAutomationSettings()
	settings.IdleKeepAlive.Enabled = true
	if err := service.storeAutomationSettings(ctx, settings); err != nil {
		t.Fatal(err)
	}

	service.runIdleKeepAliveOnce(ctx, settings, "s1", now)
	waitUntilIdleDone(t, service, "s1")

	h.mu.Lock()
	prompts, undos := len(h.prompts), len(h.undos)
	h.mu.Unlock()
	if prompts != 1 || undos != 0 {
		t.Fatalf("prompts=%d undos=%d, want 1/0", prompts, undos)
	}
	view, err := service.sessionKeepAliveView(ctx, "s1", now)
	if err != nil {
		t.Fatal(err)
	}
	snapshot, ok := service.automationSnapshot("s1")
	if !ok {
		t.Fatal("session snapshot missing")
	}
	prior, _, err := service.initializedCacheStore().LastMainStep(ctx, "s1")
	if err != nil {
		t.Fatal(err)
	}
	estimate := keepAliveTokenEstimate(snapshot.session, prior)
	if estimate <= 0 {
		t.Fatalf("estimate = %d, want positive", estimate)
	}
	if view.SpentTokens != estimate {
		t.Fatalf("SpentTokens = %d, want the pre-send estimate %d as the floor", view.SpentTokens, estimate)
	}
	if view.LastResult != keepAliveUnknown || view.StoppedReason != "unconfirmed" || !view.Anomaly {
		t.Fatalf("view = %+v, want unknown + unconfirmed + anomaly without usage evidence", view)
	}
}

func TestIdleKeepAliveSettlesAfterBusyTurnCompletes(t *testing.T) {
	ctx := context.Background()
	home := t.TempDir()
	now := time.Now().UTC().Truncate(time.Millisecond)
	model := "kimi-code/kimi-for-coding"
	keepAliveFixture{home: home, mainAge: 26 * time.Minute, lastCacheRead: 900}.write(t, model)
	h := newIdleTestHarness(model)
	h.slowPrompt = true
	h.probeSteps = keepAliveProbeSteps()
	h.acknowledge = make(chan struct{})
	service := startIdleKeepAliveService(t, h, home, now.Add(-26*time.Minute))
	settings := defaultAutomationSettings()
	settings.IdleKeepAlive.Enabled = true
	if err := service.storeAutomationSettings(ctx, settings); err != nil {
		t.Fatal(err)
	}

	service.runIdleKeepAliveOnce(ctx, settings, "s1", now)
	select {
	case <-h.acknowledge:
	case <-time.After(3 * time.Second):
		t.Fatal("prompt never reached the official API")
	}
	// While the keepalive turn is busy the keeper must neither settle nor undo.
	time.Sleep(60 * time.Millisecond)
	if !service.isIdleKeepAliveInFlight("s1") {
		t.Fatal("keeper gave up on the busy turn early")
	}
	h.mu.Lock()
	prompts, undos := len(h.prompts), len(h.undos)
	h.mu.Unlock()
	if prompts != 1 || undos != 0 {
		t.Fatalf("while busy: prompts=%d undos=%d, want 1/0", prompts, undos)
	}
	h.mu.Lock()
	tail := &h.turns[len(h.turns)-1]
	tail.Items = append(tail.Items, NativeItem{ItemID: "msg-ka-a", Type: "assistant_message", Text: "1"})
	h.mu.Unlock()
	waitUntilIdleDone(t, service, "s1")

	h.mu.Lock()
	prompts, undos = len(h.prompts), len(h.undos)
	h.mu.Unlock()
	if prompts != 1 || undos != 0 {
		t.Fatalf("after completion: prompts=%d undos=%d, want 1/0", prompts, undos)
	}
	view, err := service.sessionKeepAliveView(ctx, "s1", now)
	if err != nil {
		t.Fatal(err)
	}
	if view.LastResult != keepAliveHit || view.SpentTokens != keepAliveProbeStepsTotal {
		t.Fatalf("settlement after busy turn: result=%q spent=%d, want hit and %d", view.LastResult, view.SpentTokens, keepAliveProbeStepsTotal)
	}
}

func TestIdleKeepAliveTimeoutSettlesRecordedEvidence(t *testing.T) {
	ctx := context.Background()
	home := t.TempDir()
	now := time.Now().UTC().Truncate(time.Millisecond)
	model := "kimi-code/kimi-for-coding"
	keepAliveFixture{home: home, mainAge: 26 * time.Minute, lastCacheRead: 900}.write(t, model)
	h := newIdleTestHarness(model)
	h.slowPrompt = true // the turn never settles inside the verification window
	h.probeSteps = keepAliveProbeSteps()
	service := startIdleKeepAliveService(t, h, home, now.Add(-26*time.Minute))
	settings := defaultAutomationSettings()
	settings.IdleKeepAlive.Enabled = true
	if err := service.storeAutomationSettings(ctx, settings); err != nil {
		t.Fatal(err)
	}

	service.runIdleKeepAliveOnce(ctx, settings, "s1", now)
	waitUntilIdleDone(t, service, "s1")

	h.mu.Lock()
	prompts, undos := len(h.prompts), len(h.undos)
	keptTurn := false
	for _, turn := range h.turns {
		keptTurn = keptTurn || turn.TurnID == "turn-ka-1"
	}
	h.mu.Unlock()
	if prompts != 1 || undos != 0 {
		t.Fatalf("timeout: prompts=%d undos=%d, want 1/0", prompts, undos)
	}
	if !keptTurn {
		t.Fatal("the unconfirmed keepalive turn must stay in the session")
	}
	view, err := service.sessionKeepAliveView(ctx, "s1", now)
	if err != nil {
		t.Fatal(err)
	}
	if view.StoppedReason != "unconfirmed" {
		t.Fatalf("StoppedReason = %q, want unconfirmed", view.StoppedReason)
	}
	if view.LastResult != keepAliveHit {
		t.Fatalf("LastResult = %q, want the recorded hit evidence", view.LastResult)
	}
	if !strings.Contains(view.LastNote, "保活请求读取了缓存") || !strings.Contains(view.LastNote, "保活回合未在核对窗口内完成") {
		t.Fatalf("LastNote = %q, want the evidence plus the timeout explanation", view.LastNote)
	}
	if view.SpentTokens != keepAliveProbeStepsTotal {
		t.Fatalf("SpentTokens = %d, want the settled spend %d", view.SpentTokens, keepAliveProbeStepsTotal)
	}
}

func TestIdleKeepAliveMissVerdictComesFromEarliestStep(t *testing.T) {
	ctx := context.Background()
	home := t.TempDir()
	now := time.Now().UTC().Truncate(time.Millisecond)
	model := "kimi-code/kimi-for-coding"
	keepAliveFixture{home: home, mainAge: 26 * time.Minute, lastCacheRead: 900}.write(t, model)
	h := newIdleTestHarness(model)
	h.probeSteps = []idleProbeStep{
		{uuid: "ka-step-a", inputOther: 1000, creation: 2000},
		{uuid: "ka-step-b", read: 900},
	}
	service := startIdleKeepAliveService(t, h, home, now.Add(-26*time.Minute))
	settings := defaultAutomationSettings()
	settings.IdleKeepAlive.Enabled = true
	if err := service.storeAutomationSettings(ctx, settings); err != nil {
		t.Fatal(err)
	}

	service.runIdleKeepAliveOnce(ctx, settings, "s1", now)
	waitUntilIdleDone(t, service, "s1")

	h.mu.Lock()
	prompts, undos := len(h.prompts), len(h.undos)
	h.mu.Unlock()
	if prompts != 1 || undos != 0 {
		t.Fatalf("prompts=%d undos=%d, want 1/0", prompts, undos)
	}
	view, err := service.sessionKeepAliveView(ctx, "s1", now)
	if err != nil {
		t.Fatal(err)
	}
	if view.LastResult != keepAliveMiss || view.StoppedReason != "coverage_low" || !strings.Contains(view.LastNote, "保活请求未读取缓存") {
		t.Fatalf("result=%q stop=%q note=%q, want miss + coverage_low: the later step's cache read must not override the earliest one", view.LastResult, view.StoppedReason, view.LastNote)
	}
}

func TestKeepAliveSettlementExcludesPriorStep(t *testing.T) {
	ctx := context.Background()
	home := t.TempDir()
	now := time.Now().UTC().Truncate(time.Millisecond)
	model := "kimi-code/kimi-for-coding"
	keepAliveFixture{home: home, mainAge: 26 * time.Minute, lastCacheRead: 900}.write(t, model)
	service := startIdleKeepAliveService(t, newIdleTestHarness(model), home, now.Add(-26*time.Minute))
	store, err := service.cacheStore()
	if err != nil {
		t.Fatal(err)
	}
	if _, err = store.Scan(ctx, now, true); err != nil {
		t.Fatal(err)
	}
	prior, ok, err := store.LastMainStep(ctx, "s1")
	if err != nil || !ok {
		t.Fatalf("prior main step missing: found=%v err=%v", ok, err)
	}
	stepAt := func(offset time.Duration) string {
		return now.Add(offset).UTC().Format("2006-01-02T15:04:05.000000000Z")
	}
	// A persisted row that carries the prior step's UUID under the keepalive
	// turn's id must neither judge the verdict nor be billed twice; replacing
	// the prior row models the official client re-attributing that step.
	insert := `INSERT OR REPLACE INTO cache_steps(session_id,agent,step_uuid,model,time,turn_id,step_index,finish_reason,input_other,input_cache_read,input_cache_creation,output,first_token_ms,decode_ms) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
	if _, err = service.db.Exec(insert, "s1", "main", prior.StepUUID, model, stepAt(0), "turn-ka-1", 1, "end_turn", 250000, 0, 0, 30, -1, -1); err != nil {
		t.Fatal(err)
	}
	if _, err = service.db.Exec(insert, "s1", "main", "ka-step-a", model, stepAt(time.Second), "turn-ka-1", 2, "end_turn", 1000, 1900, 0, 1, -1, -1); err != nil {
		t.Fatal(err)
	}
	found, err := store.MainStepsForTurn(ctx, "s1", "turn-ka-1")
	if err != nil || len(found) != 2 {
		t.Fatalf("precondition: turn steps = %d, err = %v, want 2", len(found), err)
	}
	job := idleKeepAliveJob{sessionID: "s1", priorStep: prior}
	state, note := service.settleKeepAliveTurnUsage(ctx, &job, "turn-ka-1")
	if state != keepAliveHit || !strings.Contains(note, "保活请求读取了缓存") {
		t.Fatalf("settlement = %q %q, want the earliest attributable step's hit, not the decoy's miss", state, note)
	}
	if job.actualTokens != 2901 {
		t.Fatalf("actualTokens = %d, want only the attributable step's 2901", job.actualTokens)
	}
}

func TestKeepAliveSettlementCoversStepsPersistedAtVerification(t *testing.T) {
	ctx := context.Background()
	home := t.TempDir()
	now := time.Now().UTC().Truncate(time.Millisecond)
	model := "kimi-code/kimi-for-coding"
	keepAliveFixture{home: home, mainAge: 26 * time.Minute, lastCacheRead: 900}.write(t, model)
	h := newIdleTestHarness(model)
	service := startIdleKeepAliveService(t, h, home, now.Add(-26*time.Minute))
	store, err := service.cacheStore()
	if err != nil {
		t.Fatal(err)
	}
	if _, err = store.Scan(ctx, now, true); err != nil {
		t.Fatal(err)
	}
	prior, ok, err := store.LastMainStep(ctx, "s1")
	if err != nil || !ok {
		t.Fatalf("prior main step missing: found=%v err=%v", ok, err)
	}
	appendIdleTestStepUsage(t, h.wirePath, model, "turn-ka-1", "ka-step-a", 1, now, 1000, 1, 1900, 0)
	job := idleKeepAliveJob{sessionID: "s1", priorStep: prior}
	if state, note := service.settleKeepAliveTurnUsage(ctx, &job, "turn-ka-1"); state != keepAliveHit || !strings.Contains(note, "保活请求读取了缓存") || job.actualTokens != 2901 {
		t.Fatalf("first settlement = %q %q %d, want hit with 2901", state, note, job.actualTokens)
	}
	// A step whose usage lands after that snapshot is not back-billed into it.
	appendIdleTestStepUsage(t, h.wirePath, model, "turn-ka-1", "ka-step-b", 2, now.Add(time.Second), 300000, 50, 0, 2000)
	if job.actualTokens != 2901 {
		t.Fatalf("late step was back-billed: actualTokens = %d", job.actualTokens)
	}
	// The next settlement covers whatever is persisted at its own verification time.
	late := idleKeepAliveJob{sessionID: "s1", priorStep: prior}
	if state, _ := service.settleKeepAliveTurnUsage(ctx, &late, "turn-ka-1"); state != keepAliveHit || late.actualTokens != 304951 {
		t.Fatalf("second settlement = %q %d, want hit with 304951", state, late.actualTokens)
	}
}

func TestIdleKeepAliveQuotaAndWalletFailClosed(t *testing.T) {
	ctx := context.Background()
	now := time.Now().UTC().Truncate(time.Millisecond)

	t.Run("denies when wallet enabled without allowWallet or unknown wallet", func(t *testing.T) {
		for _, walletStatus := range []string{"enabled", "unknown"} {
			home := t.TempDir()
			keepAliveFixture{home: home, mainAge: 26 * time.Minute, lastCacheRead: 900}.write(t, "kimi-code/kimi-for-coding")
			h := newIdleTestHarness("kimi-code/kimi-for-coding")
			h.walletStatus = walletStatus
			service := startIdleKeepAliveService(t, h, home, now.Add(-26*time.Minute))
			settings := defaultAutomationSettings()
			settings.IdleKeepAlive.Enabled = true
			_ = service.storeAutomationSettings(ctx, settings)

			service.runIdleKeepAliveOnce(ctx, settings, "s1", now)
			h.mu.Lock()
			prompts := len(h.prompts)
			h.mu.Unlock()
			if prompts != 0 {
				t.Fatalf("wallet=%s unexpectedly allowed keepalive probe (%d prompts)", walletStatus, prompts)
			}
			view, err := service.sessionKeepAliveView(ctx, "s1", now)
			if err != nil || view.StoppedReason != "wallet_unauthorized" {
				t.Fatalf("wallet=%s view = %+v, err = %v", walletStatus, view, err)
			}
		}
	})

	t.Run("expired resetAt forces live refresh and never synthesizes 100%", func(t *testing.T) {
		expired := now.Add(-5 * time.Minute).Format(time.RFC3339)
		ratio := 1.0
		rem, known := managedQuotaRemainingPercent(managedUsage{
			Kind: "ok",
			Quota: &struct {
				Usages map[string]managedUsageWindow `json:"usages"`
			}{
				Usages: map[string]managedUsageWindow{
					"limit5h": {UsedRatio: &ratio, ResetAt: expired},
				},
			},
		}, now)
		if known || rem != 0 {
			t.Fatalf("expired resetAt must fail closed locally: rem=%v known=%v", rem, known)
		}
	})

	t.Run("distinguishes 7d not_applicable vs unknown", func(t *testing.T) {
		home := t.TempDir()
		keepAliveFixture{home: home, mainAge: 26 * time.Minute, lastCacheRead: 900}.write(t, "kimi-code/kimi-for-coding")
		h := newIdleTestHarness("kimi-code/kimi-for-coding")
		h.usage = map[string]any{
			"kind": "ok",
			"quota": map[string]any{
				"usages": map[string]any{
					"limit5h": map[string]any{"usedRatio": 0.25},
				},
			},
		}
		service := startIdleKeepAliveService(t, h, home, now.Add(-26*time.Minute))
		binding, ok, err := service.resolveLivePrincipalBinding(ctx)
		if err != nil || !ok {
			t.Fatalf("resolveLivePrincipalBinding: ok=%v err=%v", ok, err)
		}
		summary, ok := service.readCombinedSubscriptionQuota(ctx, binding, now, true)
		if !ok || summary.SevenDayApplicability != QuotaWindowNotApplicable {
			t.Fatalf("expected 7d not_applicable when 5h known without 7d, got ok=%v summary=%+v", ok, summary)
		}
	})
}

func TestStep2ManualLeaseLifecycleAndAdmission(t *testing.T) {
	ctx := context.Background()
	now := time.Now().UTC().Truncate(time.Millisecond)

	t.Run("manual lease activates and dispatches with global off; same-turn step does not extend or end lease; user message ends lease", func(t *testing.T) {
		home := t.TempDir()
		keepAliveFixture{home: home, mainAge: 26 * time.Minute, lastCacheRead: 1900}.write(t, "kimi-code/kimi-for-coding")
		h := newIdleTestHarness("kimi-code/kimi-for-coding")
		service := startIdleKeepAliveService(t, h, home, now.Add(-26*time.Minute))

		// Global IdleKeepAlive.Enabled is false by default.
		settings, err := service.automationSettings(ctx)
		if err != nil || settings.IdleKeepAlive.Enabled {
			t.Fatalf("expected global keepalive off, got %+v err=%v", settings.IdleKeepAlive, err)
		}

		// Enable manual lease with durationMinutes=60, targetCount=3.
		res, err := service.Action(ctx, "keepalive.session.set", json.RawMessage(`{"id":"s1","mode":"count","targetCount":3,"durationMinutes":60}`))
		if err != nil {
			t.Fatalf("keepalive.session.set failed: %v", err)
		}
		view := res.(SessionKeepAliveView)
		if view.LeaseID == "" || view.LeaseSource != "manual" || !view.EffectiveEnabled || view.UntilAt == "" || view.BindingEpoch == 0 {
			t.Fatalf("unexpected manual lease view: %+v", view)
		}
		if !service.hasActiveManualKeepAliveLease(ctx) {
			t.Fatal("expected hasActiveManualKeepAliveLease=true")
		}
		if _, err := service.cacheScan(ctx, now, false); err != nil {
			t.Fatalf("cacheScan: %v", err)
		}
		if !service.isIdleKeepAliveProtecting(ctx, settings, "s1", now) {
			t.Fatal("expected isIdleKeepAliveProtecting=true for manual lease when global is off")
		}

		// Same-turn subsequent step updates observation anchor without extending untilAt or ending lease.
		origUntil := view.UntilAt
		appendIdleTestStepUsage(t, h.wirePath, "kimi-code/kimi-for-coding", "turn-user-1", "step-user-1b", 2, now.Add(-25*time.Minute-30*time.Second), 1000, 5, 1900, 0)
		if err := service.automationTick(ctx, now); err != nil {
			t.Fatalf("automationTick: %v", err)
		}
		waitUntilIdleDone(t, service, "s1")

		h.mu.Lock()
		promptCount := len(h.prompts)
		h.mu.Unlock()
		if promptCount != 1 {
			t.Fatalf("expected manual lease to dispatch 1 probe under global off via automationTick, got %d", promptCount)
		}
		afterProbe, err := service.sessionKeepAliveView(ctx, "s1", now)
		if err != nil {
			t.Fatal(err)
		}
		if afterProbe.UntilAt != origUntil || afterProbe.UsedCount != 1 || afterProbe.LeaseID != view.LeaseID {
			t.Fatalf("same-turn step / probe mutated lease invariants: before=%+v after=%+v", view, afterProbe)
		}

		// User-typed identical "[保活]仅回复1" via sessions.send ends the active manual lease and has Origin == nil.
		if _, err := service.Action(ctx, "sessions.send", json.RawMessage(`{"id":"s1","text":"[保活]仅回复1"}`)); err != nil {
			t.Fatalf("sessions.send failed: %v", err)
		}
		afterUser, err := service.sessionKeepAliveView(ctx, "s1", now.Add(time.Minute))
		if err != nil {
			t.Fatal(err)
		}
		if afterUser.LeaseID != "" || afterUser.StoppedReason != "user_message" || afterUser.UsedCount != 1 || afterUser.UntilAt != origUntil {
			t.Fatalf("expected user message to end lease cleanly without resetting usedCount/untilAt: %+v", afterUser)
		}
		if service.hasActiveManualKeepAliveLease(ctx) {
			t.Fatal("expected hasActiveManualKeepAliveLease=false after user_message")
		}

		// Verify Origin on sessionView & sessionHistory: probe has Origin != nil, user-typed "[保活]仅回复1" has Origin == nil!
		sv, err := service.sessionView(ctx, "s1")
		if err != nil {
			t.Fatal(err)
		}
		if len(sv.Turns) < 3 {
			t.Fatalf("expected >= 3 turns (initial, probe, user-typed), got %d", len(sv.Turns))
		}
		if sv.Turns[1].Origin == nil || sv.Turns[1].Origin.Kind != "keepalive_probe" || sv.Turns[1].Origin.Anomalous {
			t.Fatalf("expected normal keepalive_probe origin on turn[1], got %+v", sv.Turns[1].Origin)
		}
		if sv.Turns[2].Origin != nil {
			t.Fatalf("user-typed identical probe text MUST have Origin == nil, got %+v", sv.Turns[2].Origin)
		}
		histRaw, err := service.sessionHistory(ctx, map[string]any{"id": "s1"})
		if err != nil {
			t.Fatal(err)
		}
		histMsgs := histRaw.(map[string]any)["messages"].([]NativeMessage)
		var sawProbeOrigin, sawUserNil bool
		for _, m := range histMsgs {
			if m.TurnID == "turn-ka-1" && m.Origin != nil && m.Origin.Kind == "keepalive_probe" {
				sawProbeOrigin = true
			}
			if m.TurnID == "turn-ka-2" && m.Origin == nil {
				sawUserNil = true
			}
		}
		if !sawProbeOrigin || !sawUserNil {
			t.Fatalf("sessionHistory origin mismatch: sawProbeOrigin=%v sawUserNil=%v", sawProbeOrigin, sawUserNil)
		}
	})

	t.Run("activation admission fails closed on wallet_unauthorized and quota_low without minting lease_id", func(t *testing.T) {
		home := t.TempDir()
		keepAliveFixture{home: home, mainAge: 26 * time.Minute, lastCacheRead: 1900}.write(t, "kimi-code/kimi-for-coding")
		h := newIdleTestHarness("kimi-code/kimi-for-coding")
		h.walletStatus = "enabled"
		service := startIdleKeepAliveService(t, h, home, now.Add(-26*time.Minute))

		res, err := service.Action(ctx, "keepalive.session.set", json.RawMessage(`{"id":"s1","mode":"count","targetCount":2}`))
		if err != nil {
			t.Fatalf("setSessionKeepAlive returned error: %v", err)
		}
		view := res.(SessionKeepAliveView)
		if view.LeaseID != "" || view.StoppedReason != "wallet_unauthorized" || view.EffectiveEnabled {
			t.Fatalf("expected wallet_unauthorized denial with empty leaseId, got %+v", view)
		}
		if service.hasActiveManualKeepAliveLease(ctx) {
			t.Fatal("denied activation must not leave active manual lease")
		}

		// With allowWallet=true, activation succeeds.
		res2, err := service.Action(ctx, "keepalive.session.set", json.RawMessage(`{"id":"s1","mode":"count","targetCount":2,"allowWallet":true}`))
		if err != nil {
			t.Fatalf("setSessionKeepAlive allowWallet failed: %v", err)
		}
		view2 := res2.(SessionKeepAliveView)
		if view2.LeaseID == "" || view2.StoppedReason != "" || !view2.EffectiveEnabled {
			t.Fatalf("expected authorized lease, got %+v", view2)
		}

		// Low quota fails closed at activation time.
		h.mu.Lock()
		h.usage = map[string]any{"kind": "ok", "quota": map[string]any{"usages": map[string]any{"limit5h": map[string]any{"usedRatio": 0.98}}}}
		h.mu.Unlock()
		res3, err := service.Action(ctx, "keepalive.session.set", json.RawMessage(`{"id":"s1","mode":"count","targetCount":2,"allowWallet":true}`))
		if err != nil {
			t.Fatalf("setSessionKeepAlive low quota error: %v", err)
		}
		view3 := res3.(SessionKeepAliveView)
		if view3.LeaseID != "" || view3.StoppedReason != "quota_low" || view3.EffectiveEnabled {
			t.Fatalf("expected quota_low denial with empty leaseId, got %+v", view3)
		}
	})

	t.Run("resetCycle never extends until_at, restores used_count, clears circuit breakers, or auto-renews lease", func(t *testing.T) {
		for _, breaker := range []string{"coverage_low", "tool_call", "output_exceeded", "unconfirmed", "probe_429", "quota_low"} {
			rec := sessionKeepAliveRecord{
				SessionID:     "s1",
				Mode:          IdleModeCount,
				TargetCount:   3,
				UntilAt:       "2026-12-10T16:00:00Z",
				UsedCount:     2,
				StoppedReason: breaker,
				StoppedDetail: "stopped",
			}
			rec.resetCycle(now)
			if rec.LeaseID != "" || rec.UntilAt != "2026-12-10T16:00:00Z" || rec.UsedCount != 2 || rec.StoppedReason != breaker {
				t.Fatalf("breaker %s mutated by resetCycle: %+v", breaker, rec)
			}

			defRec := sessionKeepAliveRecord{
				SessionID:     "s1",
				Mode:          IdleModeDefault,
				TargetCount:   2,
				UsedCount:     1,
				StoppedReason: breaker,
				StoppedDetail: "stopped",
			}
			defRec.resetCycle(now)
			if defRec.StoppedReason != breaker || defRec.UsedCount != 1 || defRec.LeaseID != "" {
				t.Fatalf("default breaker %s mutated by resetCycle: %+v", breaker, defRec)
			}
		}
	})
}

func TestStep2CircuitBreakersCapacityAndProbe429Isolation(t *testing.T) {
	ctx := context.Background()
	runProbe := func(t *testing.T, service *NativeService, count float64) SessionKeepAliveView {
		t.Helper()
		if _, err := service.setSessionKeepAlive(ctx, map[string]any{"id": "s1", "mode": IdleModeCount, "targetCount": count}); err != nil {
			t.Fatal(err)
		}
		settings, err := service.automationSettings(ctx)
		if err != nil {
			t.Fatal(err)
		}
		// A suite-wide timestamp can predate this lease by more than the
		// clock rollback tolerance on slow CI hosts.
		service.runIdleKeepAliveOnce(ctx, settings, "s1", time.Now().UTC())
		waitUntilIdleDone(t, service, "s1")
		view, err := service.sessionKeepAliveView(ctx, "s1", time.Now().UTC())
		if err != nil {
			t.Fatal(err)
		}
		return view
	}

	t.Run("151K to 1M contexts within capacity margin succeed; near-limit and unknown limit stop", func(t *testing.T) {
		for _, tc := range []struct {
			name      string
			ctxTokens int64
			ctxLimit  *int64
			wantSent  int
			wantStop  string
		}{
			{"151K on 200K", 151_000, newInt64(200_000), 1, ""},
			{"850K on 1M", 850_000, newInt64(1_000_000), 1, ""},
			{"999K on 1M insufficient margin", 999_000, newInt64(1_000_000), 0, "context_limit"},
			{"unknown context limit", 160_000, nil, 0, "context_limit"},
		} {
			t.Run(tc.name, func(t *testing.T) {
				home := t.TempDir()
				keepAliveFixture{home: home, mainAge: 26 * time.Minute, lastCacheRead: 1900}.write(t, "kimi-code/kimi-for-coding")
				h := newIdleTestHarness("kimi-code/kimi-for-coding")
				usageObj := map[string]any{"context_tokens": tc.ctxTokens}
				if tc.ctxLimit != nil {
					usageObj["context_limit"] = *tc.ctxLimit
				}
				h.session["usage"] = usageObj
				service := startIdleKeepAliveService(t, h, home, time.Now().Add(-26*time.Minute))
				view := runProbe(t, service, 2)

				h.mu.Lock()
				gotSent := len(h.prompts)
				h.mu.Unlock()
				if gotSent != tc.wantSent {
					t.Fatalf("%s: prompts = %d, want %d", tc.name, gotSent, tc.wantSent)
				}
				if view.StoppedReason != tc.wantStop {
					t.Fatalf("%s: StoppedReason = %q, want %q", tc.name, view.StoppedReason, tc.wantStop)
				}
				if tc.ctxTokens >= 300_000 && (!view.SuggestManualCompaction || view.CompactionHintThreshold != 300_000) {
					t.Fatalf("%s: expected SuggestManualCompaction=true at >=300K, got %+v", tc.name, view)
				}
			})
		}
	})

	t.Run("coverage < 0.50 stops on first probe and marks origin anomalous", func(t *testing.T) {
		home := t.TempDir()
		keepAliveFixture{home: home, mainAge: 26 * time.Minute, lastCacheRead: 1900}.write(t, "kimi-code/kimi-for-coding")
		h := newIdleTestHarness("kimi-code/kimi-for-coding")
		h.probeSteps = []idleProbeStep{{uuid: "ka-low-cov", inputOther: 600, output: 1, read: 400}} // 40% < 50%
		service := startIdleKeepAliveService(t, h, home, time.Now().Add(-26*time.Minute))
		view := runProbe(t, service, 3)

		if view.LeaseID != "" || view.StoppedReason != "coverage_low" || !view.Anomaly || view.LastCoverage == nil || *view.LastCoverage >= 0.50 {
			t.Fatalf("expected immediate permanent stop on <50%% coverage, got %+v", view)
		}
		sv, _ := service.sessionView(ctx, "s1")
		if len(sv.Turns) < 2 || sv.Turns[1].Origin == nil || !sv.Turns[1].Origin.Anomalous || sv.Turns[1].Origin.AnomalyReason != "coverage_low" {
			t.Fatalf("expected anomalous coverage_low origin on turn, got %+v", sv.Turns)
		}
	})

	t.Run("output > 512 stops lease without blocking normal user turns", func(t *testing.T) {
		home := t.TempDir()
		keepAliveFixture{home: home, mainAge: 26 * time.Minute, lastCacheRead: 1900}.write(t, "kimi-code/kimi-for-coding")
		h := newIdleTestHarness("kimi-code/kimi-for-coding")
		h.probeSteps = []idleProbeStep{{uuid: "ka-over-out", inputOther: 100, output: 513, read: 1900}}
		service := startIdleKeepAliveService(t, h, home, time.Now().Add(-26*time.Minute))
		view := runProbe(t, service, 3)

		if view.LeaseID != "" || view.StoppedReason != "output_exceeded" || !view.Anomaly || !strings.Contains(view.StoppedDetail, "本次探针输出超出保活预算") {
			t.Fatalf("expected output_exceeded stop, got %+v", view)
		}
		if view.LastOutputTokens == nil || *view.LastOutputTokens != 513 {
			t.Fatalf("expected LastOutputTokens=513, got %v", view.LastOutputTokens)
		}
		// User's next normal turn MUST NOT be blocked.
		if _, err := service.Action(ctx, "sessions.send", json.RawMessage(`{"id":"s1","text":"继续正常对话"}`)); err != nil {
			t.Fatalf("normal user turn unexpectedly blocked after probe output_exceeded: %v", err)
		}
	})

	t.Run("probe 429 isolates from recovery/rateLimitedSessions/ContinueSession", func(t *testing.T) {
		home := t.TempDir()
		keepAliveFixture{home: home, mainAge: 26 * time.Minute, lastCacheRead: 1900}.write(t, "kimi-code/kimi-for-coding")
		h := newIdleTestHarness("kimi-code/kimi-for-coding")
		var continues int
		base := h.handler(t)
		handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.Method == http.MethodPost && r.URL.Path == "/api/v1/sessions/s1/prompts" {
				h.mu.Lock()
				h.prompts = append(h.prompts, map[string]any{"probe429": true})
				h.turns = append(h.turns, NativeTurn{
					TurnID: "turn-ka-429",
					Status: "failed",
					Error:  &NativeTurnError{StatusCode: http.StatusTooManyRequests, Message: "429"},
					Items:  []NativeItem{{ItemID: "msg-ka-429", Type: "user_message", Text: idleKeepAlivePrompt}},
				})
				h.mu.Unlock()
				w.WriteHeader(http.StatusTooManyRequests)
				_, _ = w.Write([]byte(`{"code":42901,"msg":"rate limited"}`))
				return
			}
			if r.Method == http.MethodPost && r.URL.Path == "/api/v1/sessions/s1:continue" {
				continues++
			}
			base.ServeHTTP(w, r)
		})
		credDir := filepath.Join(home, "credentials")
		_ = os.MkdirAll(credDir, 0o700)
		_ = os.WriteFile(filepath.Join(credDir, "kimi-code.json"), []byte(`{"access_token":"tok","refresh_token":"ref","expires_at":9999999999}`), 0o600)
		service, _ := newAutomationTestServiceWithHome(t, handler, home)
		service.quota.httpClient = &http.Client{Transport: roundTripFunc(func(req *http.Request) (*http.Response, error) {
			return jsonResponse(http.StatusOK, `{"usages":{"limit_5h":{"used_ratio":0.2}},"wallet":{"monthlyChargeLimitEnabled":false}}`), nil
		})}
		rawSess, _ := json.Marshal(h.session)
		mappedSess, _ := mapNativeSession(rawSess)
		service.mu.Lock()
		service.cache["s1"] = cachedSession{session: mappedSess, turns: append([]NativeTurn(nil), h.turns...), goalKnown: true, revision: 1, lastActivity: time.Now().Add(-26 * time.Minute)}
		service.mu.Unlock()

		view := runProbe(t, service, 2)

		if view.LeaseID != "" || view.StoppedReason != "probe_429" || view.UsedCount != 1 {
			t.Fatalf("expected probe_429 lease termination without releasing usedCount, got %+v", view)
		}
		// Bind turn_id to the probe intent and simulate turn.ended 429 frame on the probe turn;
		// must NOT publish recovery.rate_limited or enter rateLimitedSessions / ContinueSession.
		_, _ = service.db.Exec(`UPDATE automation_intents SET result=json_set(result,'$.turnId','turn-ka-429') WHERE kind='idle_keepalive' AND session_id='s1'`)
		beforeSeq := service.bus.Poll(ctx, 0, []string{"recovery"}, 0).Next
		service.applyFrame(NativeFrame{
			Type:      "turn.ended",
			SessionID: "s1",
			TurnID:    "turn-ka-429",
			Turn: NativeTurn{
				TurnID: "turn-ka-429",
				Error:  &NativeTurnError{StatusCode: http.StatusTooManyRequests, Message: "429"},
			},
		})

		if len(service.rateLimitedSessions()) != 0 {
			t.Fatalf("probe 429 must not appear in rateLimitedSessions: %+v", service.rateLimitedSessions())
		}
		recBatch := service.bus.Poll(ctx, beforeSeq, []string{"recovery"}, 10*time.Millisecond)
		for _, ev := range recBatch.Events {
			if m, ok := ev.Value.(map[string]any); ok && m["type"] == "recovery.rate_limited" {
				t.Fatalf("probe 429 must not emit recovery.rate_limited: %+v", m)
			}
		}
		if _, err := service.Action(ctx, "sessions.continue", json.RawMessage(`{"id":"s1"}`)); err == nil || continues != 0 {
			t.Fatalf("probe 429 must block sessions.continue, continues=%d err=%v", continues, err)
		}
	})
}

func TestStep2FaultInjectionReconciliationSleepAndManualCompact(t *testing.T) {
	ctx := context.Background()

	t.Run("late usage reconciles read-only to old intent without mutating newer lease_id", func(t *testing.T) {
		now := time.Now().UTC().Truncate(time.Millisecond)
		home := t.TempDir()
		keepAliveFixture{home: home, mainAge: 26 * time.Minute, lastCacheRead: 1900}.write(t, "kimi-code/kimi-for-coding")
		h := newIdleTestHarness("kimi-code/kimi-for-coding")
		h.probeCacheRead, h.probeCacheWrite = 0, 0 // initially missing usage -> unconfirmed
		service := startIdleKeepAliveService(t, h, home, now.Add(-26*time.Minute))

		v1Raw, err := service.setSessionKeepAlive(ctx, map[string]any{"id": "s1", "mode": IdleModeCount, "targetCount": float64(2)})
		if err != nil {
			t.Fatal(err)
		}
		lease1 := v1Raw.LeaseID
		settings, _ := service.automationSettings(ctx)
		service.runIdleKeepAliveOnce(ctx, settings, "s1", now)
		waitUntilIdleDone(t, service, "s1")

		afterUnconfirmed, _ := service.sessionKeepAliveView(ctx, "s1", now)
		if afterUnconfirmed.LeaseID != "" || afterUnconfirmed.StoppedReason != "unconfirmed" || !afterUnconfirmed.Anomaly {
			t.Fatalf("expected unconfirmed stop, got %+v", afterUnconfirmed)
		}

		// User re-enables a brand-new lease_2.
		v2Raw, err := service.setSessionKeepAlive(ctx, map[string]any{"id": "s1", "mode": IdleModeCount, "targetCount": float64(3)})
		if err != nil {
			t.Fatal(err)
		}
		lease2 := v2Raw.LeaseID
		if lease2 == "" || lease2 == lease1 {
			t.Fatalf("expected new distinct lease2, got %q vs %q", lease2, lease1)
		}

		// Stale job with old lease1 finishing late MUST NOT mutate lease2.
		staleJob := idleKeepAliveJob{
			intentID: "stale-intent", leaseID: lease1, sessionID: "s1",
			message: "stale", before: sessionKeepAliveRecord{SessionID: "s1", LeaseID: lease1, UsedCount: 0},
		}
		service.finishIdleKeepAlive(staleJob, "turn-ka-1", keepAliveUnknown, "stale", "probe_429", false, false)
		afterStale, _ := service.sessionKeepAliveView(ctx, "s1", now)
		if afterStale.LeaseID != lease2 || afterStale.StoppedReason != "" || afterStale.UsedCount != 0 {
			t.Fatalf("stale job mutated newer lease2: %+v", afterStale)
		}

		// Now late wire.jsonl usage arrives for turn-ka-1 and cacheScan reconciles it read-only.
		appendIdleTestStepUsage(t, h.wirePath, "kimi-code/kimi-for-coding", "turn-ka-1", "ka-late-step", 1, now.Add(time.Second), 100, 10, 1900, 0)
		if _, err := service.cacheScan(ctx, now.Add(2*time.Second), true); err != nil {
			t.Fatal(err)
		}
		var resultRaw string
		if err := service.db.QueryRow(`SELECT result FROM automation_intents WHERE kind='idle_keepalive' AND session_id='s1' ORDER BY created_at ASC LIMIT 1`).Scan(&resultRaw); err != nil {
			t.Fatal(err)
		}
		receipt, ok := parseAutomationIntentReceipt(resultRaw)
		if !ok || receipt.Usage == nil || !receipt.Usage.LateReconciled || receipt.Usage.Coverage == nil || *receipt.Usage.Coverage < 0.90 {
			t.Fatalf("expected late reconciled usage on original intent, got %s (%+v)", resultRaw, receipt)
		}
		afterReconcile, _ := service.sessionKeepAliveView(ctx, "s1", now)
		if afterReconcile.LeaseID != lease2 || afterReconcile.UsedCount != 0 || afterReconcile.StoppedReason != "" {
			t.Fatalf("late reconciliation mutated newer lease2: %+v", afterReconcile)
		}
	})

	t.Run("crash restart preserves unknown without re-send or releasing used_count; uncertain send preserves used_count", func(t *testing.T) {
		now := time.Now().UTC().Truncate(time.Millisecond)
		home := t.TempDir()
		keepAliveFixture{home: home, mainAge: 26 * time.Minute, lastCacheRead: 1900}.write(t, "kimi-code/kimi-for-coding")
		h := newIdleTestHarness("kimi-code/kimi-for-coding")
		base := h.handler(t)
		handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.Method == http.MethodPost && r.URL.Path == "/api/v1/sessions/s1/prompts" {
				h.mu.Lock()
				h.prompts = append(h.prompts, map[string]any{"err500": true})
				h.mu.Unlock()
				w.WriteHeader(http.StatusInternalServerError)
				_, _ = w.Write([]byte(`{"code":50000,"msg":"gateway timeout"}`))
				return
			}
			base.ServeHTTP(w, r)
		})
		credDir := filepath.Join(home, "credentials")
		_ = os.MkdirAll(credDir, 0o700)
		_ = os.WriteFile(filepath.Join(credDir, "kimi-code.json"), []byte(`{"access_token":"tok","refresh_token":"ref","expires_at":9999999999}`), 0o600)
		server := httptest.NewServer(handler)
		defer server.Close()
		db, err := storage.Open(filepath.Join(t.TempDir(), "crash.db"))
		if err != nil {
			t.Fatal(err)
		}
		defer db.Close()
		kap := NewKAPClient(home)
		kap.base, kap.token = server.URL, "synthetic"
		s1, err := NewNativeService(db, kap, t.TempDir(), func() bool { return false })
		if err != nil {
			t.Fatal(err)
		}
		s1.verifyWindow = 100 * time.Millisecond
		s1.idleVerifyPoll = 10 * time.Millisecond
		s1.quota.httpClient = &http.Client{Transport: roundTripFunc(func(req *http.Request) (*http.Response, error) {
			return jsonResponse(http.StatusOK, `{"usages":{"limit_5h":{"used_ratio":0.2}},"wallet":{"monthlyChargeLimitEnabled":false}}`), nil
		})}
		rawSess, _ := json.Marshal(h.session)
		mappedSess, _ := mapNativeSession(rawSess)
		s1.mu.Lock()
		s1.cache["s1"] = cachedSession{session: mappedSess, turns: append([]NativeTurn(nil), h.turns...), goalKnown: true, revision: 1, lastActivity: now.Add(-26 * time.Minute)}
		s1.mu.Unlock()

		if _, err := s1.setSessionKeepAlive(ctx, map[string]any{"id": "s1", "mode": IdleModeCount, "targetCount": float64(2)}); err != nil {
			t.Fatal(err)
		}
		settings, _ := s1.automationSettings(ctx)
		s1.runIdleKeepAliveOnce(ctx, settings, "s1", now)
		waitUntilIdleDone(t, s1, "s1")

		vBeforeCrash, _ := s1.sessionKeepAliveView(ctx, "s1", now)
		if vBeforeCrash.UsedCount != 1 || vBeforeCrash.StoppedReason != "unconfirmed" || vBeforeCrash.LeaseID != "" {
			t.Fatalf("uncertain 500 send must preserve used_count=1 and stop unconfirmed: %+v", vBeforeCrash)
		}
		// Simulate pending row left on crash before restart.
		_, _ = db.Exec(`INSERT INTO automation_intents(id,kind,host_id,session_id,model_id,context_revision,state,created_at,updated_at,result) VALUES('crash-pend','idle_keepalive','native','s1','','r1','pending',?,?,?)`,
			storage.SortableTime(now), storage.SortableTime(now), `{"leaseId":"l-crash","origin":"keepalive_probe","state":"pending"}`)
		s1.Close()

		s2, err := NewNativeService(db, kap, t.TempDir(), func() bool { return false })
		if err != nil {
			t.Fatal(err)
		}
		defer s2.Close()
		var crashedState string
		if err := db.QueryRow(`SELECT state FROM automation_intents WHERE id='crash-pend'`).Scan(&crashedState); err != nil || crashedState != "unknown" {
			t.Fatalf("expected crash-pend to transition to unknown on restart, got %q err=%v", crashedState, err)
		}
		s2.mu.Lock()
		s2.cache["s1"] = cachedSession{session: mappedSess, turns: append([]NativeTurn(nil), h.turns...), goalKnown: true, revision: 1, lastActivity: now.Add(-26 * time.Minute)}
		s2.mu.Unlock()
		s2.runIdleKeepAliveOnce(ctx, settings, "s1", now.Add(time.Minute))
		h.mu.Lock()
		promptsAfterRestart := len(h.prompts)
		h.mu.Unlock()
		if promptsAfterRestart != 1 {
			t.Fatalf("expected no re-send after restart, got %d prompts", promptsAfterRestart)
		}
	})

	t.Run("sleep/clock-jump expires lease quietly without cold probe; manual sessions.compact invalidates lease and anchor", func(t *testing.T) {
		now := time.Now().UTC().Truncate(time.Millisecond)
		home := t.TempDir()
		keepAliveFixture{home: home, mainAge: 10 * time.Minute, lastCacheRead: 1900}.write(t, "kimi-code/kimi-for-coding")
		h := newIdleTestHarness("kimi-code/kimi-for-coding")
		service := startIdleKeepAliveService(t, h, home, now.Add(-10*time.Minute))

		view, err := service.setSessionKeepAlive(ctx, map[string]any{"id": "s1", "mode": IdleModeCount, "targetCount": float64(2), "durationMinutes": float64(180)})
		if err != nil || view.LeaseID == "" {
			t.Fatalf("setSessionKeepAlive: %+v err=%v", view, err)
		}
		// Run once at now so lastRequestAt is observed (now - 10m).
		settings, _ := service.automationSettings(ctx)
		service.runIdleKeepAliveOnce(ctx, settings, "s1", now)

		// Jump forward past 30m window (sleep/wake at now + 35m -> elapsed 45m >= 30m).
		service.runIdleKeepAliveOnce(ctx, settings, "s1", now.Add(35*time.Minute))
		h.mu.Lock()
		coldPrompts := len(h.prompts)
		h.mu.Unlock()
		if coldPrompts != 0 {
			t.Fatalf("sleep/wake past window must not send cold probe, got %d prompts", coldPrompts)
		}
		expiredView, _ := service.sessionKeepAliveView(ctx, "s1", now.Add(35*time.Minute))
		if expiredView.LeaseID != "" || expiredView.StoppedReason != "expired" {
			t.Fatalf("expected sleep/wake quiet expiry, got %+v", expiredView)
		}

		// Re-enable lease and trigger sessions.compact -> must invalidate lease & warm anchor.
		freshTime := now.Add(40 * time.Minute)
		appendIdleTestStepUsage(t, h.wirePath, "kimi-code/kimi-for-coding", "turn-user-1", "step-fresh", 3, freshTime.Add(-2*time.Minute), 100, 5, 1900, 0)
		v2, err := service.setSessionKeepAlive(ctx, map[string]any{"id": "s1", "mode": IdleModeCount, "targetCount": float64(2)})
		if err != nil || v2.LeaseID == "" {
			t.Fatalf("re-enable failed: %+v err=%v", v2, err)
		}
		compactRes, err := service.Action(ctx, "sessions.compact", json.RawMessage(`{"id":"s1"}`))
		if err != nil {
			t.Fatalf("sessions.compact failed: %v", err)
		}
		compactMap := compactRes.(map[string]any)
		if compactMap["compacted"] != true || compactMap["state"] != "acknowledged" {
			t.Fatalf("unexpected compact result: %+v", compactMap)
		}
		afterCompact, _ := service.sessionKeepAliveView(ctx, "s1", freshTime)
		if afterCompact.LeaseID != "" || afterCompact.StoppedReason != "compacted" {
			t.Fatalf("expected manual compact to invalidate active lease, got %+v", afterCompact)
		}
		rec, _ := service.loadSessionKeepAlive(ctx, "s1")
		if rec.LastRequestAt != "" || rec.AnchorAt != "" || rec.AnchorSource != "" {
			t.Fatalf("expected manual compact to clear warm anchor, got %+v", rec)
		}
	})

	t.Run("anchor priority and pruneAutomationIntents protection", func(t *testing.T) {
		now := time.Now().UTC().Truncate(time.Millisecond)
		home := t.TempDir()
		keepAliveFixture{home: home, mainAge: 10 * time.Minute, lastCacheRead: 1900}.write(t, "kimi-code/kimi-for-coding")
		h := newIdleTestHarness("kimi-code/kimi-for-coding")
		service := startIdleKeepAliveService(t, h, home, now.Add(-10*time.Minute))

		// derived_step_end subtracts FirstTokenMS + DecodeMS from step.At.
		stepAt := now.Add(-5 * time.Minute)
		derived := derivedStepEndTime(cache.Step{At: stepAt, FirstTokenMS: 500, DecodeMS: 1500})
		if !derived.Equal(stepAt.Add(-2 * time.Second)) {
			t.Fatalf("derivedStepEndTime = %v, want %v", derived, stepAt.Add(-2*time.Second))
		}
		// official_request_start takes priority when NativeTurnStep.StartedAt is present.
		reqStart := stepAt.Add(-3 * time.Second)
		service.mu.Lock()
		c := service.cache["s1"]
		c.turns = append(c.turns, NativeTurn{
			TurnID: "turn-official-start",
			Steps:  []NativeTurnStep{{Index: 1, StartedAt: reqStart.Format(time.RFC3339Nano)}},
		})
		service.cache["s1"] = c
		service.mu.Unlock()
		resolvedAt, resolvedSource := service.resolveStepAnchor("s1", cache.Step{TurnID: "turn-official-start", StepIndex: 1, At: stepAt, FirstTokenMS: 500, DecodeMS: 1500})
		if !resolvedAt.Equal(reqStart) || resolvedSource != "official_request_start" {
			t.Fatalf("resolveStepAnchor = (%v, %q), want (%v, official_request_start)", resolvedAt, resolvedSource, reqStart)
		}

		// pruneAutomationIntents never deletes pending, unknown, anomalous, or active-turn intents.
		old := now.Add(-40 * 24 * time.Hour)
		oldStr := storage.SortableTime(old)
		service.mu.Lock()
		c = service.cache["s1"]
		c.turns = append(c.turns, NativeTurn{TurnID: "turn-active-tail"})
		service.cache["s1"] = c
		service.mu.Unlock()
		for _, row := range []struct {
			id, state, res string
		}{
			{"old-pend", "pending", `{"origin":"keepalive_probe"}`},
			{"old-unk", "unknown", `{"origin":"keepalive_probe"}`},
			{"old-anom", "miss", `{"origin":"keepalive_probe","anomaly":true,"anomalyReason":"coverage_low"}`},
			{"old-tail", "hit", `{"origin":"keepalive_probe","turnId":"turn-active-tail"}`},
			{"old-gone", "hit", `{"origin":"keepalive_probe","turnId":"turn-very-old"}`},
		} {
			if _, err := service.db.Exec(`INSERT INTO automation_intents(id,kind,host_id,session_id,model_id,context_revision,state,created_at,updated_at,result) VALUES(?,'idle_keepalive','native','s1','','r1',?,?,?,?)`,
				row.id, row.state, oldStr, oldStr, row.res); err != nil {
				t.Fatal(err)
			}
		}
		if err := service.pruneAutomationIntents(ctx, now); err != nil {
			t.Fatal(err)
		}
		for id, wantRetain := range map[string]bool{
			"old-pend": true,
			"old-unk":  true,
			"old-anom": true,
			"old-tail": true,
			"old-gone": false,
		} {
			var exists bool
			if err := service.db.QueryRow(`SELECT EXISTS(SELECT 1 FROM automation_intents WHERE id=?)`, id).Scan(&exists); err != nil || exists != wantRetain {
				t.Fatalf("pruneAutomationIntents %s exists=%v, want %v (err=%v)", id, exists, wantRetain, err)
			}
		}
	})
}

func newInt64(v int64) *int64 { return &v }

func TestStep4BoundedAutoKeepAlive(t *testing.T) {
	ctx := context.Background()
	now := time.Now().UTC().Truncate(time.Millisecond)
	model := "kimi-code/kimi-for-coding"

	t.Run("settings defaults stay off and validation rejects out-of-bounds auto policy", func(t *testing.T) {
		def := defaultAutomationSettings()
		if def.IdleKeepAlive.Enabled || def.IdleKeepAlive.AutoAllowWallet {
			t.Fatalf("expected IdleKeepAlive.Enabled=false and AutoAllowWallet=false by default, got %+v", def.IdleKeepAlive)
		}
		if def.IdleKeepAlive.AutoMinContextTokens != 80_000 || def.IdleKeepAlive.AutoMaxCount != 2 ||
			def.IdleKeepAlive.AutoMaxDurationMinutes != 60 || def.IdleKeepAlive.AutoMaxSessions != 1 {
			t.Fatalf("unexpected Step 4 defaults: %+v", def.IdleKeepAlive)
		}
		for _, mutate := range []func(*AutomationSettings){
			func(s *AutomationSettings) { s.IdleKeepAlive.AutoAllowWallet = true },
			func(s *AutomationSettings) { s.IdleKeepAlive.AutoMinContextTokens = 40_000 },
			func(s *AutomationSettings) { s.IdleKeepAlive.AutoMaxCount = 3 },
			func(s *AutomationSettings) { s.IdleKeepAlive.AutoMaxDurationMinutes = 61 },
			func(s *AutomationSettings) { s.IdleKeepAlive.AutoMaxSessions = 3 },
		} {
			cand := defaultAutomationSettings()
			mutate(&cand)
			if err := validateAutomationSettings(cand); err == nil {
				t.Fatalf("expected validateAutomationSettings to reject %+v", cand.IdleKeepAlive)
			}
		}
	})

	t.Run("default off creates zero auto-leases; opt-in creates Top-1 bounded lease only for >=80K and respects mode=off", func(t *testing.T) {
		home := t.TempDir()
		mainAt := now.Add(-26 * time.Minute)
		writeWire := func(sid string) {
			sessDir := filepath.Join(home, "sessions", "wd_test", "session_"+sid, "agents", "main")
			if err := os.MkdirAll(sessDir, 0o700); err != nil {
				t.Fatal(err)
			}
			wirePath := filepath.Join(sessDir, "wire.jsonl")
			if err := os.WriteFile(wirePath, nil, 0o600); err != nil {
				t.Fatal(err)
			}
			appendIdleTestStep(t, wirePath, model, "turn-"+sid, mainAt, 1900, 0)
			state := fmt.Sprintf(`{"id":%q,"cwd":%q,"createdAt":%d,"updatedAt":%d,"agents":{"main":{"type":"main"}}}`, sid, home, now.Add(-time.Hour).UnixMilli(), now.UnixMilli())
			if err := os.WriteFile(filepath.Join(home, "sessions", "wd_test", "session_"+sid, "state.json"), []byte(state), 0o600); err != nil {
				t.Fatal(err)
			}
		}
		for _, sid := range []string{"s-small", "s-heavy1", "s-heavy2", "s-off"} {
			writeWire(sid)
		}

		credDir := filepath.Join(home, "credentials")
		_ = os.MkdirAll(credDir, 0o700)
		_ = os.WriteFile(filepath.Join(credDir, "kimi-code.json"), []byte(`{"access_token":"tok","refresh_token":"ref","expires_at":9999999999}`), 0o600)

		limit := int64(200_000)
		sessionsMap := map[string]map[string]any{
			"s-small":  nativeTestSession("s-small", 30_000, &limit),
			"s-heavy1": nativeTestSession("s-heavy1", 120_000, &limit),
			"s-heavy2": nativeTestSession("s-heavy2", 180_000, &limit),
			"s-off":    nativeTestSession("s-off", 190_000, &limit),
		}
		turnsMap := map[string][]NativeTurn{}
		for sid, sess := range sessionsMap {
			sess["agent_config"] = map[string]any{"model": model}
			sess["metadata"] = map[string]any{"cwd": home}
			turnsMap[sid] = []NativeTurn{{
				TurnID: "turn-" + sid,
				Items: []NativeItem{
					{ItemID: "msg-u-" + sid, Type: "user_message", Text: "hello"},
					{ItemID: "msg-a-" + sid, Type: "assistant_message", Text: "hi"},
				},
			}}
		}

		var mu sync.Mutex
		promptsBySession := map[string]int{}
		nextTurn := 1
		config := newIdleTestHarness(model).config
		handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			mu.Lock()
			defer mu.Unlock()
			switch {
			case r.Method == http.MethodGet && r.URL.Path == "/api/v1/config":
				writeNativeTestEnvelope(w, config)
			case r.Method == http.MethodGet && r.URL.Path == "/api/v1/sessions":
				items := []any{}
				for _, sid := range []string{"s-small", "s-heavy1", "s-heavy2", "s-off"} {
					items = append(items, sessionsMap[sid])
				}
				writeNativeTestEnvelope(w, map[string]any{"items": items})
			case r.Method == http.MethodGet && r.URL.Path == "/api/v1/oauth/userinfo":
				writeNativeTestEnvelope(w, map[string]any{"user_id": "uid-step4", "nickname": "Step4User"})
			case r.Method == http.MethodGet && r.URL.Path == "/api/v1/oauth/usage":
				writeNativeTestEnvelope(w, map[string]any{"kind": "ok", "quota": map[string]any{"usages": map[string]any{"limit5h": map[string]any{"usedRatio": 0.2}}}})
			case strings.HasPrefix(r.URL.Path, "/api/v1/sessions/"):
				rest := strings.TrimPrefix(r.URL.Path, "/api/v1/sessions/")
				parts := strings.Split(rest, "/")
				sid := parts[0]
				if r.Method == http.MethodPost && len(parts) == 2 && parts[1] == "prompts" {
					var body map[string]any
					_ = json.NewDecoder(r.Body).Decode(&body)
					promptsBySession[sid]++
					turnID := fmt.Sprintf("turn-ka-%s-%d", sid, nextTurn)
					userMsgID := fmt.Sprintf("msg-ka-%s-%d", sid, nextTurn)
					nextTurn++
					msgText := body["content"].([]any)[0].(map[string]any)["text"].(string)
					turnsMap[sid] = append(turnsMap[sid], NativeTurn{
						TurnID: turnID,
						Items: []NativeItem{
							{ItemID: userMsgID, Type: "user_message", Text: msgText},
							{ItemID: "msg-ka-a-" + sid, Type: "assistant_message", Text: "1"},
						},
					})
					wirePath := filepath.Join(home, "sessions", "wd_test", "session_"+sid, "agents", "main", "wire.jsonl")
					appendIdleTestStep(t, wirePath, model, turnID, time.Now().UTC(), 1900, 0)
					writeNativeTestEnvelope(w, map[string]any{"prompt_id": "p-" + turnID, "user_message_id": userMsgID, "status": "accepted"})
					return
				}
				if len(parts) == 1 {
					writeNativeTestEnvelope(w, sessionsMap[sid])
					return
				}
				if len(parts) == 2 && parts[1] == "goal" {
					writeNativeTestEnvelope(w, nil)
					return
				}
				if len(parts) == 4 && parts[1] == "agents" && parts[3] == "turns" {
					writeNativeTestEnvelope(w, map[string]any{"turns": append([]NativeTurn(nil), turnsMap[sid]...)})
					return
				}
				writeNativeTestEnvelope(w, map[string]any{})
			default:
				writeNativeTestEnvelope(w, map[string]any{})
			}
		})

		service, _ := newAutomationTestServiceWithHome(t, handler, home)
		service.verifyWindow = 2 * time.Second
		service.idleVerifyPoll = 10 * time.Millisecond
		service.quota.httpClient = &http.Client{Transport: roundTripFunc(func(req *http.Request) (*http.Response, error) {
			return jsonResponse(http.StatusOK, `{"usages":{"limit_5h":{"used_ratio":0.2}},"wallet":{"monthlyChargeLimitEnabled":false}}`), nil
		})}

		// Mark s-off explicitly off.
		if _, err := service.setSessionKeepAlive(ctx, map[string]any{"id": "s-off", "mode": IdleModeOff}); err != nil {
			t.Fatal(err)
		}

		// 1. Default off: automationScheduledTick creates ZERO auto-leases and zero prompts.
		var sched automationScanSchedule
		if err := service.automationScheduledTick(ctx, now, &sched); err != nil {
			t.Fatal(err)
		}
		for _, sid := range []string{"s-small", "s-heavy1", "s-heavy2", "s-off"} {
			v, _ := service.sessionKeepAliveView(ctx, sid, now)
			if v.LeaseID != "" {
				t.Fatalf("default off created unexpected lease on %s: %+v", sid, v)
			}
		}

		// 2. Enable bounded auto-keepalive (DefaultCount=5 must still cap at AutoMaxCount=2, AutoMaxSessions=1 Top-1).
		settings := defaultAutomationSettings()
		settings.IdleKeepAlive.Enabled = true
		settings.IdleKeepAlive.DefaultCount = 5
		settings.IdleKeepAlive.AutoMaxCount = 2
		settings.IdleKeepAlive.AutoMaxDurationMinutes = 60
		settings.IdleKeepAlive.AutoMaxSessions = 1
		if err := service.storeAutomationSettings(ctx, settings); err != nil {
			t.Fatal(err)
		}
		sched = automationScanSchedule{}
		if err := service.automationScheduledTick(ctx, now, &sched); err != nil {
			t.Fatal(err)
		}
		waitUntilIdleDone(t, service, "s-heavy2")

		// s-heavy2 (180K) is Top-1 eligible (s-off at 190K is mode=off and stays off).
		vHeavy2, _ := service.sessionKeepAliveView(ctx, "s-heavy2", now)
		if vHeavy2.LeaseID == "" || vHeavy2.LeaseSource != "auto_bounded" || vHeavy2.EffectiveLimit != 2 || vHeavy2.UsedCount != 1 {
			t.Fatalf("expected bounded auto lease on Top-1 s-heavy2, got %+v", vHeavy2)
		}
		untilAt := parseSortableOrRFC3339(vHeavy2.UntilAt)
		if untilAt.IsZero() || untilAt.After(now.Add(61*time.Minute)) {
			t.Fatalf("auto_bounded untilAt %q exceeds 60m cap", vHeavy2.UntilAt)
		}
		recHeavy2, _ := service.loadSessionKeepAlive(ctx, "s-heavy2")
		if b, ok := parseKeepAliveLeaseBinding(recHeavy2.BindingJSON); !ok || b.AllowWallet {
			t.Fatalf("auto_bounded lease must enforce AllowWallet=false: %+v", b)
		}
		for _, sid := range []string{"s-small", "s-heavy1", "s-off"} {
			v, _ := service.sessionKeepAliveView(ctx, sid, now)
			if v.LeaseID != "" {
				t.Fatalf("expected no auto-lease on %s under Top-1 cap, got %+v", sid, v)
			}
		}
		// Focus/active-session switch onto s-off must NEVER override mode=off.
		service.touchSession("s-off")
		vOff, _ := service.sessionKeepAliveView(ctx, "s-off", now)
		if vOff.Mode != IdleModeOff || vOff.LeaseID != "" {
			t.Fatalf("focus/touchSession must not override mode=off: %+v", vOff)
		}

		// 3. Raise AutoMaxSessions=2 -> s-heavy1 (120K) can now get a lease, while s-small (30K < 80K) and s-off stay unleased.
		settings.IdleKeepAlive.AutoMaxSessions = 2
		if err := service.storeAutomationSettings(ctx, settings); err != nil {
			t.Fatal(err)
		}
		sched = automationScanSchedule{}
		if err := service.automationScheduledTick(ctx, now.Add(2*time.Minute), &sched); err != nil {
			t.Fatal(err)
		}
		waitUntilIdleDone(t, service, "s-heavy1")
		vHeavy1, _ := service.sessionKeepAliveView(ctx, "s-heavy1", now.Add(2*time.Minute))
		if vHeavy1.LeaseID == "" || vHeavy1.LeaseSource != "auto_bounded" {
			t.Fatalf("expected s-heavy1 auto_bounded lease under AutoMaxSessions=2, got %+v", vHeavy1)
		}
		vSmall, _ := service.sessionKeepAliveView(ctx, "s-small", now.Add(2*time.Minute))
		if vSmall.LeaseID != "" {
			t.Fatalf("small session (<80K) must never receive auto-lease: %+v", vSmall)
		}
		mu.Lock()
		if promptsBySession["s-small"] != 0 || promptsBySession["s-off"] != 0 {
			t.Fatalf("unexpected prompts sent to small/off sessions: %+v", promptsBySession)
		}
		mu.Unlock()
	})

	t.Run("probe never extends lease; abnormal stops never auto-reauthorize until genuinely new real user turn", func(t *testing.T) {
		for _, tc := range []struct {
			name   string
			setup  func(h *idleTestHarness, service *NativeService, now time.Time)
			want   string
			noSend bool
		}{
			{
				name: "coverage_low",
				setup: func(h *idleTestHarness, service *NativeService, now time.Time) {
					h.probeCacheRead, h.probeCacheWrite = 0, 1000
				},
				want: "coverage_low",
			},
			{
				name: "tool_call",
				setup: func(h *idleTestHarness, service *NativeService, now time.Time) {
					h.emitToolCall = true
				},
				want: "tool_call",
			},
			{
				name: "output_exceeded",
				setup: func(h *idleTestHarness, service *NativeService, now time.Time) {
					h.probeSteps = []idleProbeStep{{uuid: "ka-big-out", inputOther: 100, output: 600, read: 1900}}
				},
				want: "output_exceeded",
			},
			{
				name: "user_message interrupts active auto_bounded lease",
				setup: func(h *idleTestHarness, service *NativeService, now time.Time) {
					service.noteUserMessage(ctx, "s1", now.Add(time.Minute))
				},
				want: "user_message",
			},
		} {
			t.Run(tc.name, func(t *testing.T) {
				home := t.TempDir()
				keepAliveFixture{home: home, mainAge: 26 * time.Minute, lastCacheRead: 1900}.write(t, model)
				h := newIdleTestHarness(model)
				service := startIdleKeepAliveService(t, h, home, now.Add(-26*time.Minute))
				settings := defaultAutomationSettings()
				settings.IdleKeepAlive.Enabled = true
				if err := service.storeAutomationSettings(ctx, settings); err != nil {
					t.Fatal(err)
				}
				if tc.want == "user_message" {
					// First tick creates active auto_bounded lease and sends probe #1.
					var sched automationScanSchedule
					if err := service.automationScheduledTick(ctx, now, &sched); err != nil {
						t.Fatal(err)
					}
					waitUntilIdleDone(t, service, "s1")
					tc.setup(h, service, now)
				} else {
					tc.setup(h, service, now)
					var sched automationScanSchedule
					if err := service.automationScheduledTick(ctx, now, &sched); err != nil {
						t.Fatal(err)
					}
					waitUntilIdleDone(t, service, "s1")
				}

				vStopped, _ := service.sessionKeepAliveView(ctx, "s1", now.Add(2*time.Minute))
				if vStopped.LeaseID != "" || vStopped.StoppedReason != tc.want {
					t.Fatalf("%s: expected StoppedReason=%q with empty LeaseID, got %+v", tc.name, tc.want, vStopped)
				}
				h.mu.Lock()
				promptsAtStop := len(h.prompts)
				h.mu.Unlock()

				// Subsequent ticks (and even another step in the SAME turn) MUST NOT reauthorize!
				appendIdleTestStepUsage(t, h.wirePath, model, "turn-user-1", "same-turn-late", 2, now.Add(2*time.Minute), 100, 1, 1900, 0)
				var sched2 automationScanSchedule
				if err := service.automationScheduledTick(ctx, now.Add(28*time.Minute), &sched2); err != nil {
					t.Fatal(err)
				}
				waitUntilIdleDone(t, service, "s1")
				h.mu.Lock()
				promptsAfterRetry := len(h.prompts)
				h.mu.Unlock()
				if promptsAfterRetry != promptsAtStop {
					t.Fatalf("%s: abnormal stop reauthorized probes (%d -> %d)", tc.name, promptsAtStop, promptsAfterRetry)
				}

				// Genuinely new real user turn (noteUserMessage + new turn step) starts a fresh idle cycle.
				h.mu.Lock()
				h.emitToolCall = false
				h.probeSteps = nil
				h.probeCacheRead, h.probeCacheWrite = 1900, 0
				userTurnAt := now.Add(30 * time.Minute)
				h.turns = append(h.turns, NativeTurn{
					TurnID: "turn-user-fresh",
					Items: []NativeItem{
						{ItemID: "msg-u-fresh", Type: "user_message", Text: "继续下一题"},
						{ItemID: "msg-a-fresh", Type: "assistant_message", Text: "好的"},
					},
				})
				h.mu.Unlock()
				if tc.want != "user_message" {
					service.noteUserMessage(ctx, "s1", userTurnAt)
				}
				appendIdleTestStep(t, h.wirePath, model, "turn-user-fresh", userTurnAt.Add(time.Second), 1900, 0)

				var sched3 automationScanSchedule
				if err := service.automationScheduledTick(ctx, userTurnAt.Add(26*time.Minute), &sched3); err != nil {
					t.Fatal(err)
				}
				waitUntilIdleDone(t, service, "s1")
				h.mu.Lock()
				promptsAfterNewTurn := len(h.prompts)
				h.mu.Unlock()
				if promptsAfterNewTurn != promptsAtStop+1 {
					t.Fatalf("%s: expected fresh auto-lease after genuinely new real user turn (%d -> %d)", tc.name, promptsAtStop, promptsAfterNewTurn)
				}
				vNew, _ := service.sessionKeepAliveView(ctx, "s1", userTurnAt.Add(26*time.Minute))
				if vNew.LeaseID == "" || vNew.LeaseSource != "auto_bounded" {
					t.Fatalf("%s: expected fresh auto_bounded lease on new turn, got %+v", tc.name, vNew)
				}
			})
		}
	})
}

func TestStep4DeterministicFaultInjectionMatrix(t *testing.T) {
	ctx := context.Background()
	now := time.Now().UTC().Truncate(time.Millisecond)
	model := "kimi-code/kimi-for-coding"

	t.Run("intent-persist, post-send/pre-ACK, post-ACK/pre-persist, pre-usage-persist crashes and stale ACK", func(t *testing.T) {
		home := t.TempDir()
		keepAliveFixture{home: home, mainAge: 26 * time.Minute, lastCacheRead: 1900}.write(t, model)
		h := newIdleTestHarness(model)
		h.wirePath = filepath.Join(home, "sessions", "wd_test", "session_s1", "agents", "main", "wire.jsonl")
		credDir := filepath.Join(home, "credentials")
		_ = os.MkdirAll(credDir, 0o700)
		_ = os.WriteFile(filepath.Join(credDir, "kimi-code.json"), []byte(`{"access_token":"tok","refresh_token":"ref","expires_at":9999999999}`), 0o600)

		server := httptest.NewServer(h.handler(t))
		defer server.Close()
		db, err := storage.Open(filepath.Join(t.TempDir(), "fault.db"))
		if err != nil {
			t.Fatal(err)
		}
		defer db.Close()

		newSvc := func() *NativeService {
			kap := NewKAPClient(home)
			kap.base, kap.token = server.URL, "synthetic"
			svc, svcErr := NewNativeService(db, kap, t.TempDir(), func() bool { return false })
			if svcErr != nil {
				t.Fatal(svcErr)
			}
			svc.verifyWindow = 2 * time.Second
			svc.idleVerifyPoll = 10 * time.Millisecond
			svc.quota.httpClient = &http.Client{Transport: roundTripFunc(func(req *http.Request) (*http.Response, error) {
				return jsonResponse(http.StatusOK, `{"usages":{"limit_5h":{"used_ratio":0.2}},"wallet":{"monthlyChargeLimitEnabled":false}}`), nil
			})}
			rawSess, _ := json.Marshal(h.session)
			mappedSess, _ := mapNativeSession(rawSess)
			svc.mu.Lock()
			svc.cache["s1"] = cachedSession{session: mappedSess, turns: append([]NativeTurn(nil), h.turns...), goalKnown: true, revision: 1, lastActivity: now.Add(-26 * time.Minute)}
			svc.mu.Unlock()
			return svc
		}

		// Stage 1 + 2: Active lease crashes post-send/pre-ACK (turn already exists on server with #intentID, receipt still pending with no user_message_id/turn_id).
		s1 := newSvc()
		v1, err := s1.setSessionKeepAlive(ctx, map[string]any{"id": "s1", "mode": IdleModeCount, "targetCount": float64(2)})
		if err != nil || v1.LeaseID == "" {
			t.Fatalf("setSessionKeepAlive: %+v err=%v", v1, err)
		}
		intentID2 := "intent-post-send"
		_, _ = db.Exec(`UPDATE session_keepalive_state SET used_count=1, last_keepalive_at=?, last_prompt=? WHERE session_id='s1'`,
			storage.SortableTime(now), idleKeepAlivePrompt+" #"+intentID2)
		guardJSON, _ := json.Marshal(automationIntentGuard{LeaseID: v1.LeaseID, ExpectedTurnID: "turn-user-1", OriginKind: "keepalive_probe"})
		_, _ = db.Exec(`INSERT INTO automation_intents(id,kind,host_id,session_id,model_id,context_revision,state,created_at,updated_at,result,guard_json) VALUES(?,'idle_keepalive','native','s1','','r1','pending',?,?,?,?)`,
			intentID2, storage.SortableTime(now), storage.SortableTime(now),
			fmt.Sprintf(`{"leaseId":%q,"origin":"keepalive_probe","state":"pending"}`, v1.LeaseID), string(guardJSON))
		h.mu.Lock()
		h.turns = append(h.turns, NativeTurn{
			TurnID: "turn-ka-post-send",
			Items: []NativeItem{
				{ItemID: "msg-ka-ps-u", Type: "user_message", Text: idleKeepAlivePrompt + " #" + intentID2},
				{ItemID: "msg-ka-ps-a", Type: "assistant_message", Text: "1"},
			},
		})
		h.mu.Unlock()
		s1.Close()

		// Restart: Stage 2 intent transitions to unknown, used_count=1 preserved, Pass 2 attributes turn-ka-post-send as anomalous keepalive_probe, and no duplicate probe is sent.
		s2 := newSvc()
		var st2 string
		if err := db.QueryRow(`SELECT state FROM automation_intents WHERE id=?`, intentID2).Scan(&st2); err != nil || st2 != "unknown" {
			t.Fatalf("Stage 2 restart state = %q, want unknown (err=%v)", st2, err)
		}
		settings, _ := s2.automationSettings(ctx)
		s2.runIdleKeepAliveOnce(ctx, settings, "s1", now.Add(26*time.Minute))
		h.mu.Lock()
		promptsAfterCrash := len(h.prompts)
		h.mu.Unlock()
		if promptsAfterCrash != 0 {
			t.Fatalf("Stage 2 must not re-send after crash, got %d prompts", promptsAfterCrash)
		}
		sv2, err := s2.sessionView(ctx, "s1")
		if err != nil {
			t.Fatal(err)
		}
		if len(sv2.Turns) < 2 || sv2.Turns[1].Origin == nil || sv2.Turns[1].Origin.Kind != "keepalive_probe" || !sv2.Turns[1].Origin.Anomalous {
			t.Fatalf("Stage 2 Pass-2 origin attribution failed: %+v", sv2.Turns)
		}
		view2, _ := s2.sessionKeepAliveView(ctx, "s1", now)
		if view2.UsedCount != 1 {
			t.Fatalf("Stage 2 must preserve used_count=1, got %d", view2.UsedCount)
		}

		// Stage 3 + 4: Post-ACK / pre-persist crash (sent with user_message_id, no turn_id, no usage) + late wire.jsonl arrival reconciles read-only!
		intentID3 := "intent-post-ack"
		_, _ = db.Exec(`INSERT INTO automation_intents(id,kind,host_id,session_id,model_id,context_revision,state,created_at,updated_at,result,guard_json) VALUES(?,'idle_keepalive','native','s1','','r1','sent',?,?,?,?)`,
			intentID3, storage.SortableTime(now.Add(time.Second)), storage.SortableTime(now.Add(time.Second)),
			fmt.Sprintf(`{"leaseId":%q,"origin":"keepalive_probe","userMessageId":"msg-ka-ps-u","state":"sent"}`, v1.LeaseID), string(guardJSON))
		s2.Close()

		s3 := newSvc()
		defer s3.Close()
		var st3, res3 string
		if err := db.QueryRow(`SELECT state,result FROM automation_intents WHERE id=?`, intentID3).Scan(&st3, &res3); err != nil || st3 != "unknown" {
			t.Fatalf("Stage 3 restart state = %q, want unknown (err=%v)", st3, err)
		}
		r3, ok := parseAutomationIntentReceipt(res3)
		if !ok || r3.UserMessageID != "msg-ka-ps-u" || r3.LeaseID != v1.LeaseID {
			t.Fatalf("Stage 3 restart lost userMessageId/leaseId: %s", res3)
		}

		// Create a brand new lease2, then deliver late wire.jsonl for turn-ka-post-send -> reconciles Stage 3/4 read-only without mutating lease2!
		vNew, err := s3.setSessionKeepAlive(ctx, map[string]any{"id": "s1", "mode": IdleModeCount, "targetCount": float64(3)})
		if err != nil || vNew.LeaseID == "" || vNew.LeaseID == v1.LeaseID {
			t.Fatalf("expected distinct lease2: %+v err=%v", vNew, err)
		}
		appendIdleTestStepUsage(t, h.wirePath, model, "turn-ka-post-send", "late-step-crash", 1, now.Add(2*time.Minute), 100, 12, 1900, 0)
		if _, err := s3.cacheScan(ctx, now.Add(3*time.Minute), true); err != nil {
			t.Fatal(err)
		}
		var resAfterLate string
		if err := db.QueryRow(`SELECT result FROM automation_intents WHERE id=?`, intentID3).Scan(&resAfterLate); err != nil {
			t.Fatal(err)
		}
		rLate, ok := parseAutomationIntentReceipt(resAfterLate)
		if !ok || rLate.Usage == nil || !rLate.Usage.LateReconciled || rLate.Usage.Coverage == nil || *rLate.Usage.Coverage < 0.90 {
			t.Fatalf("Stage 4 late reconciliation missing: %s", resAfterLate)
		}

		// Stage 5: Stale ACK / completion for old v1.LeaseID must not mutate vNew.LeaseID.
		staleJob := idleKeepAliveJob{
			intentID: intentID2, leaseID: v1.LeaseID, sessionID: "s1",
			message: "stale", before: sessionKeepAliveRecord{SessionID: "s1", LeaseID: v1.LeaseID, UsedCount: 1},
		}
		s3.finishIdleKeepAlive(staleJob, "turn-ka-post-send", keepAliveUnknown, "stale", "probe_429", false, false)
		afterStale, _ := s3.sessionKeepAliveView(ctx, "s1", now.Add(3*time.Minute))
		if afterStale.LeaseID != vNew.LeaseID || afterStale.UsedCount != 0 || afterStale.StoppedReason != "" {
			t.Fatalf("Stage 5 stale ACK mutated newer lease2: %+v", afterStale)
		}
	})
}

func TestIdleKeepAliveHTTP408UncertainDelivery(t *testing.T) {
	ctx := context.Background()
	now := time.Now().UTC().Truncate(time.Millisecond)
	model := "kimi-code/kimi-for-coding"
	home := t.TempDir()
	keepAliveFixture{home: home, mainAge: 26 * time.Minute, lastCacheRead: 1900}.write(t, model)

	h := newIdleTestHarness(model)
	base := h.handler(t)
	handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodPost && r.URL.Path == "/api/v1/sessions/s1/prompts" {
			h.mu.Lock()
			h.prompts = append(h.prompts, map[string]any{"err408": true})
			h.mu.Unlock()
			w.WriteHeader(http.StatusRequestTimeout)
			_, _ = w.Write([]byte(`{"code":40800,"msg":"request timeout"}`))
			return
		}
		base.ServeHTTP(w, r)
	})
	credDir := filepath.Join(home, "credentials")
	_ = os.MkdirAll(credDir, 0o700)
	_ = os.WriteFile(filepath.Join(credDir, "kimi-code.json"), []byte(`{"access_token":"tok","refresh_token":"ref","expires_at":9999999999}`), 0o600)
	service, _ := newAutomationTestServiceWithHome(t, handler, home)
	service.verifyWindow = 80 * time.Millisecond
	service.idleVerifyPoll = 10 * time.Millisecond
	service.quota.httpClient = &http.Client{Transport: roundTripFunc(func(req *http.Request) (*http.Response, error) {
		return jsonResponse(http.StatusOK, `{"usages":{"limit_5h":{"used_ratio":0.2}},"wallet":{"monthlyChargeLimitEnabled":false}}`), nil
	})}
	rawSess, _ := json.Marshal(h.session)
	mappedSess, _ := mapNativeSession(rawSess)
	cs := cachedSession{session: mappedSess, turns: append([]NativeTurn(nil), h.turns...), goalKnown: true, revision: 1, lastActivity: now.Add(-26 * time.Minute)}
	reduceSessionState(&cs)
	service.mu.Lock()
	service.cache["s1"] = cs
	service.mu.Unlock()

	if _, err := service.setSessionKeepAlive(ctx, map[string]any{"id": "s1", "mode": IdleModeCount, "targetCount": float64(3)}); err != nil {
		t.Fatal(err)
	}
	settings, _ := service.automationSettings(ctx)
	service.runIdleKeepAliveOnce(ctx, settings, "s1", now)
	waitUntilIdleDone(t, service, "s1")

	rec, err := service.loadSessionKeepAlive(ctx, "s1")
	if err != nil {
		t.Fatal(err)
	}
	if rec.UsedCount != 1 {
		t.Fatalf("HTTP 408 must NOT release used_count, got %d", rec.UsedCount)
	}
	if rec.StoppedReason != "unconfirmed" || rec.LeaseID != "" {
		t.Fatalf("HTTP 408 must stop lease as unconfirmed, got reason=%q lease=%q", rec.StoppedReason, rec.LeaseID)
	}
	if rec.RetryAt != "" {
		t.Fatalf("HTTP 408 must NOT schedule retry, got retry_at=%q", rec.RetryAt)
	}
	var intentState string
	if err := service.db.QueryRowContext(ctx, `SELECT state FROM automation_intents WHERE kind='idle_keepalive' AND session_id='s1' ORDER BY created_at DESC LIMIT 1`).Scan(&intentState); err != nil || intentState != keepAliveUnknown {
		t.Fatalf("HTTP 408 intent state = %q (err=%v), want %q", intentState, err, keepAliveUnknown)
	}
}

// Exercise both wire formats and the real quota cache entirely in memory.
func monthlyQuotaService(usages, codeReply string) *NativeService {
	return monthlyQuotaServiceWithWallet(usages, codeReply, `{"monthlyChargeLimitEnabled":false}`)
}

func monthlyQuotaServiceWithWallet(usages, codeReply, oauthWallet string) *NativeService {
	client := &http.Client{Transport: roundTripFunc(func(req *http.Request) (*http.Response, error) {
		switch req.URL.Path {
		case NativeAPI + "/oauth/usage":
			return jsonResponse(200, `{"kind":"ok","quota":{"usages":{`+usages+`},"wallet":`+oauthWallet+`}}`), nil
		case NativeAPI + "/providers":
			return jsonResponse(200, `{"items":[]}`), nil
		case "/coding/v1/usages":
			return jsonResponse(200, codeReply), nil
		default:
			return nil, fmt.Errorf("unexpected path %q", req.URL.Path)
		}
	})}
	s := &NativeService{kap: &KAPClient{base: "http://127.0.0.1", token: "test", client: client}}
	if codeReply != "" {
		reader := quota.NewCodeUsage(quota.CodeUsageOptions{
			HTTPClient: client,
			CredentialResolver: func(context.Context) (quota.CodeCredentialResolution, bool) {
				return quota.CodeCredentialResolution{Secret: "test"}, true
			},
		})
		s.quota = &quotaService{service: s, manager: quota.New(quota.Options{KimiCode: reader})}
	}
	return s
}

func TestReadCombinedSubscriptionQuotaMonthlyWindows(t *testing.T) {
	ctx := context.Background()
	now := time.Now().UTC()
	reset := now.Add(24 * time.Hour).Format(time.RFC3339)
	camel := `"limit5h":{"usedRatio":0.25},"monthTotal":{"usedRatio":0.75,"resetAt":"` + reset + `"},"monthCode":{"usedRatio":0.5}`
	snake := `"limit_5h":{"used_ratio":0.25},"limit_month_total":{"used_ratio":0.75,"reset_time":"` + reset + `"},"limit_month_code":{"used_ratio":0.5}`
	const codeReply = `{"usages":{"limit_5h":{"used_ratio":0.1},"limit_month_total":{"used_ratio":0.25},"limit_month_code":{"used_ratio":0.1}}}`
	for _, tc := range []struct {
		name, usages, code string
		cached             bool
	}{
		{"camelCase", camel, "", false},
		{"camelCase resetTime", strings.Replace(camel, "resetAt", "resetTime", 1), "", false},
		{"snake_case", snake, "", false},
		{"equivalent aliases", camel + "," + snake, "", false},
		{"live Code and OAuth", camel, codeReply, false},
		{"cached Code and OAuth", snake, codeReply, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			s := monthlyQuotaService(tc.usages, tc.code)
			if tc.cached {
				if _, err := s.quota.balances(ctx, true); err != nil {
					t.Fatal(err)
				}
			}
			q, ok := s.readCombinedSubscriptionQuota(ctx, PrincipalBinding{}, now, !tc.cached)
			if !ok || q.SevenDayApplicability != QuotaWindowNotApplicable || len(q.Windows) != 3 ||
				q.Limit5hUsed == nil || *q.Limit5hUsed != 25 || q.Windows["limit_5h"].Status != QuotaWindowKnown {
				t.Fatalf("expected just the three reported windows, got %+v", q)
			}
			for key, field := range map[string]*AccountQuotaWindow{"limit_month_total": q.LimitMonthTotal, "limit_month_code": q.LimitMonthCode} {
				win := q.Windows[key]
				if field == nil || !reflect.DeepEqual(*field, win) || win.Key != key || win.Status != QuotaWindowKnown || win.UsedPercent == nil {
					t.Fatalf("inconsistent %s: field=%+v window=%+v", key, field, win)
				}
			}
			if *q.LimitMonthTotal.UsedPercent != 75 || *q.LimitMonthCode.UsedPercent != 50 ||
				q.LimitMonthTotal.ResetAt == nil || *q.LimitMonthTotal.ResetAt != reset {
				t.Fatalf("live monthly readings lost: %+v", q.Windows)
			}
			if rem, admitted, _, reason := evaluateSubscriptionQuotaAdmission(q, false, 10, now); !admitted || rem != 25 {
				t.Fatalf("expected a 25%% bottleneck, got %v, admitted=%v, reason=%s", rem, admitted, reason)
			}
		})
	}
}

func TestReadCombinedSubscriptionQuotaWindowEvidence(t *testing.T) {
	const base = `"limit5h":{"usedRatio":0.25},"monthTotal":{"usedRatio":0.5}`
	const code = `{"usages":{"limit_5h":{"used_ratio":0.25},"limit_month_total":{"used_ratio":0.5}}}`
	for _, tc := range []struct {
		name, usages, code string
		weekly             QuotaWindowStatus
		admitted           bool
	}{
		{"only 5h", `"limit5h":{"usedRatio":0.25}`, "", QuotaWindowNotApplicable, true},
		{"known legacy week", base + `,"weekly":{"usedRatio":0.25}`, "", QuotaWindowKnown, true},
		{"exhausted week", base + `,"limit7d":{"usedRatio":1}`, code, QuotaWindowKnown, false},
		{"missing week ratio", base + `,"limit7d":{}`, "", QuotaWindowUnknown, false},
		{"missing week ratio with Code", base + `,"limit_7d":{}`, code, QuotaWindowUnknown, false},
		{"unreadable Code week", base, `{"usages":{"limit_5h":{"used_ratio":0.5},"limit_7d":{}}}`, QuotaWindowUnknown, false},
		{"Code only reports an unreadable week and wallet", base, `{"usages":{"limit_7d":{}},"wallet":{"monthlyChargeLimitEnabled":false}}`, QuotaWindowUnknown, false},
		{"unknown monthly subset", base + `,"monthCode":{}`, code, QuotaWindowNotApplicable, false},
		{"invalid monthly subset", base + `,"monthCode":{"usedRatio":-0.1}`, "", QuotaWindowNotApplicable, false},
		{"exhausted monthly alias", base + `,"limit_month_total":{"usedRatio":1}`, "", QuotaWindowNotApplicable, false},
		{"exhausted Code month", base, `{"usages":{"limit_5h":{"used_ratio":0.25},"limit_month_total":{"used_ratio":1}}}`, QuotaWindowNotApplicable, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			now := time.Now().UTC()
			s := monthlyQuotaService(tc.usages, tc.code)
			q, ok := s.readCombinedSubscriptionQuota(context.Background(), PrincipalBinding{}, now, true)
			_, admitted, _, reason := evaluateSubscriptionQuotaAdmission(q, false, 1, now)
			if !ok || q.SevenDayApplicability != tc.weekly || admitted != tc.admitted {
				t.Fatalf("admitted=%v reason=%s summary=%+v", admitted, reason, q)
			}
			if tc.weekly == QuotaWindowKnown && q.Limit7dUsed == nil {
				t.Fatal("lost the known weekly window")
			}
		})
	}
}

func TestIdleQuotaMonthlyAdmission(t *testing.T) {
	const base = `"limit5h":{"usedRatio":0.25},"monthTotal":{"usedRatio":0.3},`
	const healthy = `{"usages":{"limit_5h":{"used_ratio":0.2},"limit_month_code":{"used_ratio":0.25}}}`
	for _, tc := range []struct {
		name, extra, code string
		threshold         int
		block             bool
	}{
		{"at threshold", `"monthCode":{"usedRatio":0.9}`, "", 10, false},
		{"below threshold", `"monthCode":{"usedRatio":0.901}`, "", 10, true},
		{"zero reserve still needs quota", `"monthCode":{"usedRatio":1}`, "", 0, true},
		{"healthy without week", `"monthCode":{"usedRatio":0.5}`, "", 10, false},
		{"same reset different offsets", `"monthCode":{"usedRatio":0.1,"resetAt":"2027-01-01T00:00:00Z"},"limit_month_code":{"used_ratio":0.2,"reset_time":"2027-01-01T08:00:00+08:00"}`, "", 10, false},
		{"live Code cannot mask conflicting OAuth", `"monthCode":{"usedRatio":1,"resetAt":"2027-01-01T00:00:00Z"},"limit_month_code":{"used_ratio":0.2,"reset_time":"2027-01-02T00:00:00Z"}`, healthy, 10, true},
		{"live Code cannot mask unreadable OAuth", `"monthCode":{}`, healthy, 10, true},
		{"live Code cannot mask expired OAuth", `"monthCode":{"usedRatio":0.1,"resetAt":"2026-11-30T00:00:00Z"}`, healthy, 10, true},
		{"unknown Code label", `"monthCode":{}`, "", 10, true},
		{"live OAuth cannot mask expired Code", `"monthCode":{"usedRatio":0.3}`, `{"usages":{"limit_month_code":{"used_ratio":0.1,"reset_time":"2026-11-30T00:00:00Z"}}}`, 10, true},
		{"live OAuth cannot mask unreadable Code", `"monthCode":{"usedRatio":0.1}`, `{"usages":{"limit_5h":{"used_ratio":0.2},"limit_month_code":{}}}`, 10, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			s := monthlyQuotaService(base+tc.extra, tc.code)
			settings := defaultAutomationSettings()
			settings.IdleKeepAlive.MinQuotaPercent = tc.threshold
			now := time.Date(2026, 12, 1, 0, 0, 0, 0, time.UTC)
			blocked, rem, detail := s.checkIdleQuotaGuardWithOptions(context.Background(), settings, ResolvedCachePolicy{ProviderType: ProviderTypeSubscription}, PrincipalBinding{}, false, true, now)
			if blocked != tc.block || strings.Contains(detail, "limit_month_code") {
				t.Fatalf("blocked=%t remaining=%v detail=%q", blocked, rem, detail)
			}
		})
	}
}

func TestReadCombinedSubscriptionQuotaLiveWallet(t *testing.T) {
	const oauth = `"limit5h":{"usedRatio":0.25},"monthTotal":{"usedRatio":0.4}`
	const enabled = `{"monthlyChargeLimitEnabled":true}`
	const disabled = `{"monthlyChargeLimitEnabled":false}`
	const unknown = `{"balance":{"type":"BOOSTER","amount":500000000}}`
	for _, tc := range []struct{ name, oauthWallet, codeWallet, want string }{
		{"OAuth enabled", enabled, disabled, "enabled"},
		{"OAuth only", enabled, "null", "enabled"},
		{"Code enabled", disabled, enabled, "enabled"},
		{"OAuth unknown", unknown, disabled, "unknown"},
		{"Code unknown", disabled, unknown, "unknown"},
		{"both disabled", disabled, disabled, "disabled"},
	} {
		for _, windows := range []string{`{"limit_5h":{"used_ratio":0.25}}`, `{}`} {
			t.Run(tc.name+"/"+windows, func(t *testing.T) {
				now := time.Now().UTC()
				s := monthlyQuotaServiceWithWallet(oauth, `{"usages":`+windows+`,"wallet":`+tc.codeWallet+`}`, tc.oauthWallet)
				q, ok := s.readCombinedSubscriptionQuota(context.Background(), PrincipalBinding{}, now, true)
				_, admitted, _, reason := evaluateSubscriptionQuotaAdmission(q, false, 1, now)
				_, authorized, _, _ := evaluateSubscriptionQuotaAdmission(q, true, 1, now)
				if !ok || q.Wallet == nil || q.Wallet.Status != tc.want || admitted != (tc.want == "disabled") || authorized != (tc.want != "unknown") {
					t.Fatalf("wallet=%+v admitted=%t authorized=%t reason=%s", q.Wallet, admitted, authorized, reason)
				}
			})
		}
	}
}

func TestReadCombinedSubscriptionQuotaOAuthWalletOnly(t *testing.T) {
	now := time.Now().UTC()
	s := monthlyQuotaServiceWithWallet("", `{"usages":{"limit_5h":{"used_ratio":0.2}}}`, `{"monthlyChargeLimitEnabled":true}`)
	q, ok := s.readCombinedSubscriptionQuota(context.Background(), PrincipalBinding{}, now, true)
	_, admitted, _, reason := evaluateSubscriptionQuotaAdmission(q, false, 1, now)
	if !ok || admitted || reason != "wallet_unauthorized" {
		t.Fatalf("wallet-only OAuth response lost: wallet=%+v admitted=%t reason=%s", q.Wallet, admitted, reason)
	}
}

func TestReadCombinedSubscriptionQuotaFailedRefresh(t *testing.T) {
	ctx := context.Background()
	s := monthlyQuotaService(`"limit5h":{"usedRatio":0.1}`, `{"usages":{"limit_5h":{"used_ratio":0.2}}}`)
	if _, err := s.quota.balances(ctx, true); err != nil {
		t.Fatal(err)
	}
	s.kap.client.Transport = roundTripFunc(func(*http.Request) (*http.Response, error) {
		return jsonResponse(503, `{"error":"unavailable"}`), nil
	})
	if q, ok := s.readCombinedSubscriptionQuota(ctx, PrincipalBinding{}, time.Now().UTC(), true); ok {
		t.Fatalf("failed /oauth/usage and /providers presented cached data as live: %+v", q)
	}
}

func TestReadCombinedSubscriptionQuotaCachedMonthlyUnknown(t *testing.T) {
	ctx := context.Background()
	s := monthlyQuotaService(`"limit5h":{"usedRatio":0.2},"monthTotal":{}`, `{"usages":{"limit_5h":{"used_ratio":0.2},"limit_month_total":{"used_ratio":0.5}}}`)
	if _, err := s.quota.balances(ctx, true); err != nil {
		t.Fatal(err)
	}
	q, ok := s.readCombinedSubscriptionQuota(ctx, PrincipalBinding{}, time.Now().UTC(), false)
	if !ok || q.Windows["limit_month_total"].Status != QuotaWindowUnknown || q.LimitMonthTotal != nil {
		t.Fatalf("a live unknown month must invalidate the cached reading: %+v", q)
	}
}

func TestManagedQuotaMonthlyReset(t *testing.T) {
	now := time.Now().UTC().Truncate(time.Second)
	reset := now.Add(24 * time.Hour)
	usage, err := parseManagedUsage(json.RawMessage(`{"kind":"ok","quota":{"usages":{"limit_5h":{"used_ratio":0.25},"limit_month_total":{"used_ratio":1,"reset_time":"` + reset.Format(time.RFC3339) + `"}}}}`))
	if err != nil {
		t.Fatal(err)
	}
	if available, next, known := managedQuotaAvailability(usage, now); !known || available || !next.Equal(reset) {
		t.Fatalf("expected monthly reset, got available=%v known=%v next=%v", available, known, next)
	}
	if rem, known := managedQuotaRemainingPercent(usage, now); !known || rem != 0 {
		t.Fatalf("expected exhausted month, got rem=%v known=%v", rem, known)
	}
	if _, _, known := managedQuotaAvailability(usage, reset); known {
		t.Fatal("a passed reset must require refresh")
	}
}

func TestReadCombinedSubscriptionQuotaLiveOAuthNotMaskedByCache(t *testing.T) {
	ctx := context.Background()
	now := time.Now().UTC().Truncate(time.Millisecond)
	model := "kimi-code/kimi-for-coding"

	t.Run("live /oauth/usage 401 fails closed despite warm cached CodeUsageState", func(t *testing.T) {
		home := t.TempDir()
		keepAliveFixture{home: home, mainAge: 10 * time.Minute, lastCacheRead: 1900}.write(t, model)
		h := newIdleTestHarness(model)
		h.codeUsageBody = map[string]any{
			"usages": map[string]any{
				"limit_5h": map[string]any{"used_ratio": 0.1, "reset_time": now.Add(2 * time.Hour).Format(time.RFC3339)},
			},
			"wallet": map[string]any{"monthlyChargeLimitEnabled": false},
		}
		var oauthStatus atomic.Int32
		oauthStatus.Store(http.StatusOK)
		base := h.handler(t)
		handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.URL.Path == "/api/v1/oauth/usage" && oauthStatus.Load() != http.StatusOK {
				w.WriteHeader(int(oauthStatus.Load()))
				_, _ = w.Write([]byte(`{"code":40100,"msg":"unauthorized"}`))
				return
			}
			base.ServeHTTP(w, r)
		})
		credDir := filepath.Join(home, "credentials")
		_ = os.MkdirAll(credDir, 0o700)
		_ = os.WriteFile(filepath.Join(credDir, "kimi-code.json"), []byte(`{"access_token":"tok","refresh_token":"ref","expires_at":9999999999}`), 0o600)
		service, _ := newAutomationTestServiceWithHome(t, handler, home)
		service.quota.httpClient = &http.Client{Transport: roundTripFunc(func(req *http.Request) (*http.Response, error) {
			raw, _ := json.Marshal(h.codeUsageBody)
			return jsonResponse(http.StatusOK, string(raw)), nil
		})}

		binding, ok, err := service.resolveLivePrincipalBinding(ctx)
		if err != nil || !ok {
			t.Fatalf("resolveLivePrincipalBinding: ok=%v err=%v", ok, err)
		}
		// Warm CodeUsageState cache.
		if _, ok := service.readCombinedSubscriptionQuota(ctx, binding, now, true); !ok {
			t.Fatal("initial quota read failed")
		}

		// Now live /oauth/usage returns 401; forceRefresh=false MUST fail closed as auth_rejected.
		oauthStatus.Store(http.StatusUnauthorized)
		summary, ok := service.readCombinedSubscriptionQuota(ctx, binding, now.Add(time.Second), false)
		if ok || summary.Status != "auth_rejected" {
			t.Fatalf("expected auth_rejected fail-closed on live 401, got ok=%v summary=%+v", ok, summary)
		}
	})

	t.Run("live /oauth/usage exhaustion (usedRatio=1.0) overrides warm cached CodeUsageState", func(t *testing.T) {
		home := t.TempDir()
		keepAliveFixture{home: home, mainAge: 10 * time.Minute, lastCacheRead: 1900}.write(t, model)
		h := newIdleTestHarness(model)
		resetAt := now.Add(2 * time.Hour).Format(time.RFC3339)
		h.usage = map[string]any{
			"kind": "ok",
			"quota": map[string]any{
				"usages": map[string]any{
					"limit5h": map[string]any{"usedRatio": 0.1, "resetAt": resetAt},
				},
			},
		}
		h.codeUsageBody = map[string]any{
			"usages": map[string]any{
				"limit_5h": map[string]any{"used_ratio": 0.1, "reset_time": resetAt},
			},
			"wallet": map[string]any{"monthlyChargeLimitEnabled": false},
		}
		service := startIdleKeepAliveService(t, h, home, now.Add(-10*time.Minute))
		binding, ok, err := service.resolveLivePrincipalBinding(ctx)
		if err != nil || !ok {
			t.Fatalf("resolveLivePrincipalBinding: ok=%v err=%v", ok, err)
		}
		// Warm CodeUsageState cache.
		if _, ok := service.readCombinedSubscriptionQuota(ctx, binding, now, true); !ok {
			t.Fatal("initial quota read failed")
		}

		// Live /oauth/usage now reports 100% used (1.0) while CodeUsage cache still holds 0.1.
		h.mu.Lock()
		h.usage = map[string]any{
			"kind": "ok",
			"quota": map[string]any{
				"usages": map[string]any{
					"limit5h": map[string]any{"usedRatio": 1.0, "resetAt": resetAt},
				},
			},
		}
		h.mu.Unlock()

		summary, ok := service.readCombinedSubscriptionQuota(ctx, binding, now.Add(time.Second), false)
		if !ok {
			t.Fatalf("expected ok summary with updated live window, got %+v", summary)
		}
		rem, admitted, _, reason := evaluateSubscriptionQuotaAdmission(summary, false, 10, now.Add(time.Second))
		if admitted || rem != 0 {
			t.Fatalf("expected live /oauth/usage exhaustion to deny admission, got admitted=%v rem=%v reason=%q summary=%+v", admitted, rem, reason, summary)
		}
	})
}

func TestIdleKeepAliveLegacyPolicyDefaultsAndAutomaticLeaseGates(t *testing.T) {
	h := newIdleTestHarness("kimi-code/kimi-for-coding")
	service, db := newAutomationTestService(t, h.handler(t))
	service.cancel()
	service.wg.Wait()
	ctx := context.Background()
	if _, err := db.ExecContext(ctx, `INSERT OR REPLACE INTO native_state(key,data) VALUES('automation',?)`, `{"idleKeepAlive":{"enabled":true},"compaction":{"enabled":true}}`); err != nil {
		t.Fatal(err)
	}
	settings, err := service.automationSettings(ctx)
	if err != nil || !settings.IdleKeepAlive.PinnedOnly || !settings.Compaction.PinnedOnly || !settings.Compaction.WarmOnly {
		t.Fatalf("legacy policy must pick up new protection: %+v, %v", settings, err)
	}
	view, err := service.sessionKeepAliveView(ctx, "s1", time.Now().UTC())
	if err != nil || view.EffectiveEnabled || view.LeaseID != "" {
		t.Fatalf("unmarked default session is not enabled: %+v, %v", view, err)
	}
	for _, source := range []string{"auto_bounded", "pinned_auto", "manual"} {
		record := sessionKeepAliveRecord{SessionID: "s1", Mode: IdleModeCount, TargetCount: 3, LeaseID: "existing", BindingJSON: fmt.Sprintf(`{"leaseSource":%q,"pinned":%t}`, source, source == "pinned_auto")}
		if err := service.saveSessionKeepAlive(ctx, record, time.Now().UTC()); err != nil {
			t.Fatal(err)
		}
		if enabled, _ := effectiveIdleConfig(settings, record); enabled != (source != "auto_bounded") {
			t.Fatalf("unexpected enabled state for %s with pinned-only policy: %v", source, enabled)
		}
		off := settings
		off.IdleKeepAlive.Enabled = false
		if enabled, _ := effectiveIdleConfig(off, record); enabled != (source == "manual") {
			t.Fatalf("unexpected enabled state for %s with global policy off: %v", source, enabled)
		}
		if manual := service.hasActiveManualKeepAliveLease(ctx); manual != (source == "manual") {
			t.Fatalf("misclassified %s lease as manual: %v", source, manual)
		}
	}
	if _, err := service.saveAutomationSettings(ctx, json.RawMessage(`{"idleKeepAlive":{"pinnedOnly":false},"compaction":{"pinnedOnly":false,"warmOnly":false}}`)); err != nil {
		t.Fatal(err)
	}
	settings, err = service.automationSettings(ctx)
	if err != nil || settings.IdleKeepAlive.PinnedOnly || settings.Compaction.PinnedOnly || settings.Compaction.WarmOnly {
		t.Fatalf("explicit false must survive a persisted round trip: %+v, %v", settings, err)
	}
}

func TestIdleKeepAlivePinPatchAndLegacyWriteRace(t *testing.T) {
	h := newIdleTestHarness("kimi-code/kimi-for-coding")
	admitting, release := make(chan struct{}), make(chan struct{})
	var once sync.Once
	unblock := func() { once.Do(func() { close(release) }) }
	handler := h.handler(t)
	var block atomic.Bool
	service, _ := newAutomationTestService(t, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/api/v1/oauth/userinfo" && block.CompareAndSwap(true, false) {
			close(admitting)
			<-release
		}
		handler.ServeHTTP(w, r)
	}))
	defer unblock()
	service.cancel()
	service.wg.Wait()
	ctx := context.Background()
	block.Store(true)
	result := make(chan error, 1)
	go func() {
		_, err := service.setSessionKeepAlive(ctx, map[string]any{"id": "s1", "mode": "count", "durationMinutes": 120})
		result <- err
	}()
	select {
	case <-admitting:
	case <-time.After(3 * time.Second):
		t.Fatal("legacy write did not reach admission")
	}
	if _, err := service.setSessionKeepAlive(ctx, map[string]any{"id": "s1", "mode": "pin", "pinned": true, "pinnedDurationMinutes": 240}); err != nil {
		t.Fatal(err)
	}
	unblock()
	if err := <-result; err != nil {
		t.Fatal(err)
	}
	before, err := service.loadSessionKeepAlive(ctx, "s1")
	binding, _ := parseKeepAliveLeaseBinding(before.BindingJSON)
	if err != nil || !binding.Pinned || binding.PinnedDurationMinutes != 240 {
		t.Fatalf("slow legacy request erased the new pin: %+v, %v", before, err)
	}
	// Seed the admitted manual lease independently of the wallet's fail-closed state.
	before.LeaseID, before.UntilAt = "manual-lease", storage.SortableTime(time.Now().Add(time.Hour))
	before.StoppedReason, before.StoppedDetail = "", ""
	binding.LeaseSource = "manual"
	encoded, err := json.Marshal(binding)
	if err != nil {
		t.Fatal(err)
	}
	before.BindingJSON = string(encoded)
	if err := service.saveSessionKeepAlive(ctx, before, time.Now().UTC()); err != nil {
		t.Fatal(err)
	}
	view, err := service.setSessionKeepAlive(ctx, map[string]any{"id": "s1", "mode": "pin", "pinned": false})
	if err != nil || view.Pinned || view.LeaseID != before.LeaseID || view.UntilAt != before.UntilAt {
		t.Fatalf("unpinning must preserve the manual lease: %+v, %v", view, err)
	}
	if _, err := service.setSessionKeepAlive(ctx, map[string]any{"id": "s1", "mode": "pin", "pinned": true}); err != nil {
		t.Fatal(err)
	}
	h.mu.Lock()
	h.usage = map[string]any{"kind": "ok", "quota": map[string]any{"usages": map[string]any{"limit5h": map[string]any{"usedRatio": 1}}}}
	h.mu.Unlock()
	view, err = service.setSessionKeepAlive(ctx, map[string]any{"id": "s1", "mode": "count", "durationMinutes": 120, "pinned": false})
	if err != nil || view.Pinned || view.LeaseID != "" || (view.StoppedReason != "quota_low" && view.StoppedReason != "wallet_unauthorized") {
		t.Fatalf("rejected admission must still save explicit unpin: %+v, %v", view, err)
	}
}

func TestIdleKeepAliveAbsoluteDeadlineLimit(t *testing.T) {
	h := newIdleTestHarness("custom/model")
	service, _ := newAutomationTestService(t, h.handler(t))
	service.cancel()
	service.wg.Wait()
	ctx := context.Background()
	now := time.Now().UTC()
	for _, tc := range []struct {
		deadline time.Time
		minutes  int
		ok       bool
	}{
		{now.Add(8 * time.Hour), 120, true},
		{now.Add(8*time.Hour + time.Minute), 120, false},
		{now.Add(2 * time.Hour), 481, false},
	} {
		until := tc.deadline.Format(time.RFC3339Nano)
		view, err := service.setSessionKeepAlive(ctx, map[string]any{"id": "s1", "mode": "count", "targetCount": 10, "durationMinutes": tc.minutes, "untilAt": until})
		if (err == nil) != tc.ok || (tc.ok && !parseSortableOrRFC3339(view.UntilAt).Equal(tc.deadline)) {
			t.Fatalf("deadline=%s minutes=%d: view=%+v err=%v", until, tc.minutes, view, err)
		}
	}
}

func TestReservedKeepAliveExpiresBeforeSubmission(t *testing.T) {
	home := t.TempDir()
	now := time.Now().UTC()
	keepAliveFixture{home: home, mainAge: 26 * time.Minute}.write(t, "custom/model")
	h := newIdleTestHarness("custom/model")
	service := startIdleKeepAliveService(t, h, home, now.Add(-26*time.Minute))
	before := sessionKeepAliveRecord{SessionID: "s1", Mode: IdleModeCount, TargetCount: 2, LeaseID: "manual", UntilAt: storage.SortableTime(now.Add(-time.Second))}
	reserved := before
	reserved.LastPrompt = idleKeepAlivePrompt + " #reserved"
	reserved.UsedCount = 1
	reserved.SpentTokens = 500
	ctx := context.Background()
	if err := service.saveSessionKeepAlive(ctx, reserved, now); err != nil {
		t.Fatal(err)
	}
	service.sendIdleKeepAlive(idleKeepAliveJob{intentID: "reserved", leaseID: before.LeaseID, sessionID: "s1", preLastTurnID: "turn-user-1", message: reserved.LastPrompt, cwd: home, before: before, sentAt: now.Add(-2 * time.Second)}, nil, nil)
	h.mu.Lock()
	prompts := len(h.prompts)
	h.mu.Unlock()
	after, err := service.loadSessionKeepAlive(ctx, "s1")
	if err != nil || prompts != 0 || after.UsedCount != 0 || after.SpentTokens != 0 || after.StoppedReason != "until_expired" || after.LeaseID != "" {
		t.Fatalf("expired reservation: prompts=%d count=%d spent=%d stop=%q lease=%q err=%v", prompts, after.UsedCount, after.SpentTokens, after.StoppedReason, after.LeaseID, err)
	}
}
