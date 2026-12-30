package desktop

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"testing"
	"time"

	"enhancedkimi/internal/cache"
)

func TestFlashModelSwitchBacksOff(t *testing.T) {
	home := t.TempDir()
	now := time.Now().UTC().Truncate(time.Millisecond)
	keepAliveFixture{home: home, mainAge: 26 * time.Minute, lastCacheRead: 900}.write(t, "kimi-code/kimi-for-coding")
	h := newIdleTestHarness(flashKeepAliveModel)
	h.config["models"].(map[string]any)[flashKeepAliveModel] = map[string]any{"model": "k3.2-flash", "provider": defaultManagedProviderID}
	svc := startIdleKeepAliveService(t, h, home, now.Add(-26*time.Minute))
	ctx := context.Background()
	settings := defaultAutomationSettings()
	settings.IdleKeepAlive.Enabled = true
	settings.IdleKeepAlive.DefaultCount = 2
	if err := svc.storeAutomationSettings(ctx, settings); err != nil {
		t.Fatal(err)
	}
	next := svc.runIdleKeepAliveOnce(ctx, settings, "s1", now)
	if next.Before(now.Add(idleKeepAliveRetryDelay)) {
		t.Fatalf("missing backoff: %s", next.Sub(now))
	}
	before := h.codeUsageCalls
	svc.runIdleKeepAliveOnce(ctx, settings, "s1", now.Add(5*time.Second))
	if len(h.prompts) > 0 || h.codeUsageCalls != before {
		t.Fatal("sent prompt or repeated quota check")
	}
}

func TestOfficialFlashKeepAliveFork(t *testing.T) {
	for _, scenario := range []string{"success", "ack_lost", "next_interval", "default_base", "snake_base", "wrong_endpoint", "wrong_parent", "delayed", "completed", "turn_429", "rejected", "nested_tool", "active_timeout", "restored_timeout", "restart", "restart_pending", "restored_before_send", "provider_switched", "fork_lost", "wrong_id", "wrong_binding", "archive_failed", "changed_parent", "restored", "different_prompt", "different_provider", "tool", "miss", "no_receipt", "limited"} {
		t.Run(scenario, func(t *testing.T) {
			home := t.TempDir()
			now := time.Now().UTC().Truncate(time.Millisecond)
			keepAliveFixture{home: home, mainAge: 26 * time.Minute, lastCacheRead: 900}.write(t, flashKeepAliveModel)
			h := newIdleTestHarness(flashKeepAliveModel)
			h.config["models"].(map[string]any)[flashKeepAliveModel] = map[string]any{"model": "k3.2-flash", "provider": defaultManagedProviderID}
			h.session["cwd"] = home
			child := map[string]any{"id": "session_probe", "cwd": home, "activity": "idle", "pending_interaction": "none"}
			provider := h.config["providers"].(map[string]any)[defaultManagedProviderID].(map[string]any)
			switch scenario {
			case "default_base":
				delete(provider, "baseUrl")
			case "snake_base":
				delete(provider, "baseUrl")
				provider["base_url"] = " " + defaultManagedBaseURL + "/ "
			case "wrong_endpoint":
				provider["baseUrl"] = "https://example.com/v1"
			}
			calls, posts, deletes, idleChecks, polls, aborts := 0, 0, 0, 0, 0, 0
			restarted := false
			var pid string
			var svc *NativeService
			h.forkHandler = http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				var body map[string]any
				if r.Method == http.MethodPost {
					if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
						t.Error(err)
					}
				}
				switch r.URL.Path {
				case "/api/v1/sessions/s1:fork":
					calls++
					pid = ""
					if scenario == "fork_lost" {
						http.Error(w, "lost", http.StatusGatewayTimeout)
						return
					}
					child["metadata"], child["title"] = body["metadata"], body["title"]
					if scenario == "wrong_id" {
						child["id"] = "s1"
					}
					if scenario == "wrong_binding" {
						child["metadata"] = map[string]any{"ekdKeepAliveProbe": "other"}
					}
					if svc.inFlightKeepAliveProbeOrigin("s1", "user-next") != nil || svc.matchInFlightKeepAliveProbe("s1", "user-next") != nil {
						t.Error("parent message marked as probe")
					}
					writeNativeTestEnvelope(w, child)
				case "/api/v1/sessions/session_probe:archive":
					child["archived"] = scenario != "archive_failed"
					writeNativeTestEnvelope(w, child)
				case "/api/v1/sessions/session_probe":
					idleChecks++
					if (posts > 0 && scenario == "restored") || (scenario == "restored_before_send" && idleChecks > 1) {
						child["archived"] = false
					}
					writeNativeTestEnvelope(w, child)
				case "/api/v1/tools":
					if r.URL.Query().Get("session_id") != "session_probe" {
						t.Error("missing session scope")
					}
					if scenario == "provider_switched" {
						h.config["models"] = map[string]any{flashKeepAliveModel: map[string]any{"provider": "custom", "model": "k3.2-flash"}}
					}
					if scenario == "changed_parent" {
						h.session["updated_at"] = "2026-12-30T01:00:00Z"
					}
					writeNativeTestEnvelope(w, map[string]any{"tools": []any{map[string]string{"name": "Bash"}, map[string]string{"name": "Read"}}})
				case "/api/v1/sessions/session_probe/prompts":
					posts++
					pid, _ = body["prompt_id"].(string)
					if pid == "" || body["model"] != flashKeepAliveModel || child["archived"] != true || body["permission_mode"] != "manual" || len(body["disabled_tools"].([]any)) != 2 {
						t.Errorf("unsafe submit %+v", body)
					}
					if scenario == "ack_lost" || scenario == "no_receipt" {
						http.Error(w, "timeout", 408)
						return
					}
					if scenario == "rejected" {
						http.Error(w, "rejected", http.StatusUnprocessableEntity)
						return
					}
					if scenario == "limited" {
						http.Error(w, "rate limit", 429)
						return
					}
					writeNativeTestEnvelope(w, map[string]any{"prompt_id": pid})
				case "/api/v1/sessions/session_probe/prompts/" + pid + ":abort":
					aborts++
					writeNativeTestEnvelope(w, map[string]any{})
				case "/api/v1/sessions/session_probe/agents/main/turns", "/api/v1/sessions/s1/agents/main/turns":
					reply := map[string]any{"type": "assistant_message", "debug": map[string]any{"provider": defaultManagedProviderID, "model": "k3.2-flash", "request_id": "served"}, "text": "1"}
					items := []any{map[string]any{"turn_id": "turn-user-1", "status": "ended", "outcome": "completed", "items": []any{reply}, "steps": []any{map[string]any{"usage": map[string]int{"input_cache_read": 900}}}}}
					if scenario == "wrong_parent" {
						reply["debug"].(map[string]any)["provider"] = "custom"
					}
					if pid != "" && strings.Contains(r.URL.Path, "session_probe") && scenario != "no_receipt" {
						polls++
						asked := pid
						if scenario == "different_prompt" {
							asked = "user-message"
						}
						if scenario == "different_provider" {
							reply["debug"].(map[string]any)["provider"] = "custom"
						}
						messages := []any{map[string]any{"type": "user_message", "prompt_ids": []string{asked}, "text": forkProbeText}}
						if scenario == "tool" {
							messages = append(messages, map[string]any{"type": "tool_call"})
						}
						read := 31000
						if scenario == "miss" || scenario == "restart_pending" {
							read = 0
						}
						turn := map[string]any{"turn_id": "probe-turn", "status": "ended", "outcome": "completed", "items": append(messages, reply), "steps": []any{map[string]any{"index": 1, "usage": map[string]any{"input_other": 200, "input_cache_read": read, "output": 40}}}}
						switch scenario {
						case "completed":
							turn["status"], turn["outcome"] = "completed", ""
						case "delayed":
							if polls == 1 {
								turn = map[string]any{"turn_id": "probe-turn", "status": "running"}
							}
						case "turn_429":
							turn["status"], turn["outcome"], turn["error"] = "failed", "", map[string]any{"status_code": 429}
						case "nested_tool":
							reply["tool_calls"] = []any{map[string]string{"name": "Read"}}
						case "active_timeout", "restored_timeout", "restart", "restart_pending":
							if !restarted {
								turn = map[string]any{"turn_id": "probe-turn", "status": "running", "items": messages}
								child["activity"] = "running"
								child["archived"] = scenario != "restored_timeout"
							}
						}
						items = append(items, turn)
					}
					writeNativeTestEnvelope(w, map[string]any{"turns": items})
				case "/api/v1/sessions/session_probe:delete":
					deletes++
					writeNativeTestEnvelope(w, map[string]any{})
				default:
					t.Errorf("unexpected path %s", r.URL.Path)
					http.NotFound(w, r)
				}
			})
			svc = startIdleKeepAliveService(t, h, home, now.Add(-26*time.Minute))
			svc.verifyWindow = 350 * time.Millisecond
			svc.idleVerifyPoll = 10 * time.Millisecond
			ctx := context.Background()
			settings := defaultAutomationSettings()
			settings.IdleKeepAlive.Enabled = true
			settings.IdleKeepAlive.DefaultCount = 2
			if err := svc.storeAutomationSettings(ctx, settings); err != nil {
				t.Fatal(err)
			}
			svc.runIdleKeepAliveOnce(ctx, settings, "s1", now)
			waitUntilIdleDone(t, svc, "s1")
			svc.runIdleKeepAliveOnce(ctx, settings, "s1", now.Add(time.Second))
			waitUntilIdleDone(t, svc, "s1")
			wantCalls := 1
			if scenario == "wrong_parent" || scenario == "wrong_endpoint" {
				wantCalls = 0
			}
			if scenario == "next_interval" {
				wantCalls = 2
				for _, elapsed := range []time.Duration{26 * time.Minute, 52 * time.Minute} {
					svc.runIdleKeepAliveOnce(ctx, settings, "s1", now.Add(elapsed))
					waitUntilIdleDone(t, svc, "s1")
				}
			}
			var result, state, intentID string
			if err := svc.db.QueryRow(`SELECT result,state,id FROM automation_intents WHERE kind='idle_keepalive' AND session_id='s1' ORDER BY rowid DESC LIMIT 1`).Scan(&result, &state, &intentID); err != nil {
				t.Fatal(err)
			}
			rec, _ := parseAutomationIntentReceipt(result)
			if rec.ProbeSessionID != "" {
				receipts, err := svc.cacheReceipts(ctx, 1)
				if err != nil || len(receipts) != 1 || !receipts[0].ForkProbe || svc.isKeepAliveProbeTurn(ctx, "s1", "user-turn", "", idleKeepAlivePrompt+" #"+intentID) {
					t.Fatalf("fork misattributed to parent: %+v %v", receipts, err)
				}
			}
			if scenario == "no_receipt" {
				var raw string
				var guard automationIntentGuard
				if err := svc.db.QueryRow(`SELECT guard_json FROM automation_intents WHERE id=?`, intentID).Scan(&raw); err != nil || json.Unmarshal([]byte(raw), &guard) != nil || guard.ForkAnchorTurnID == "" {
					t.Fatalf("fork guard %v", err)
				}
				step := cache.Step{TurnID: guard.ForkAnchorTurnID, At: now.Add(time.Minute)}
				if !svc.hasUnresolvedAutomationIntent(ctx, "s1", "", IdleModeDefault, step) {
					t.Fatal("original turn unblocked")
				}
				step.TurnID = "next-real-turn"
				if svc.hasUnresolvedAutomationIntent(ctx, "s1", "", IdleModeDefault, step) || svc.hasUnresolvedAutomationIntent(ctx, "s1", "new-lease", IdleModeCount, step) {
					t.Fatal("new cycle blocked")
				}
				svc.noteUserMessage(ctx, "s1", now.Add(time.Second))
				record, err := svc.loadSessionKeepAlive(ctx, "s1")
				svc.observeRealStep(ctx, &record, step)
				if err != nil || record.StoppedReason != "" || record.Mode != IdleModeDefault {
					t.Fatalf("stuck after new message %s %s %v", record.Mode, record.StoppedReason, err)
				}
			}
			if scenario == "restart" || scenario == "restart_pending" {
				h.mu.Lock()
				restarted, child["activity"] = true, "idle"
				h.mu.Unlock()
				record, err := svc.loadSessionKeepAlive(ctx, "s1")
				if err != nil {
					t.Fatal(err)
				}
				record.LeaseID, record.StoppedReason, record.LastResult = rec.LeaseID, "", keepAliveSent
				if err := svc.saveSessionKeepAlive(ctx, record, now); err != nil {
					t.Fatal(err)
				}
				preCrash := "sent"
				if scenario == "restart_pending" {
					preCrash = "pending"
				}
				if _, err := svc.db.Exec(`UPDATE automation_intents SET state=? WHERE id=?`, preCrash, intentID); err != nil {
					t.Fatal(err)
				}
				if err := recoverAutomationIntentsOnStartup(ctx, svc.db, now); err != nil {
					t.Fatal(err)
				}
				svc.reconcilePendingProbeUsage(ctx, now)
				svc.reconcilePendingProbeUsage(ctx, now.Add(time.Second))
				if err := svc.db.QueryRow(`SELECT result,state FROM automation_intents WHERE id=?`, intentID).Scan(&result, &state); err != nil {
					t.Fatal(err)
				}
				rec, _ = parseAutomationIntentReceipt(result)
				if rec.Usage == nil || !rec.Usage.LateReconciled || (scenario == "restart" && state != keepAliveHit) || (scenario == "restart_pending" && (state != keepAliveMiss || rec.AnomalyReason != "coverage_low")) {
					t.Fatalf("restart %s", result)
				}
				svc.runIdleKeepAliveOnce(ctx, settings, "s1", now.Add(time.Minute))
				waitUntilIdleDone(t, svc, "s1")
			}
			h.mu.Lock()
			defer h.mu.Unlock()
			if (aborts > 0) != (scenario == "active_timeout" || scenario == "restart" || scenario == "restart_pending") || aborts > 1 {
				t.Fatalf("aborts=%d", aborts)
			}
			if scenario == "rejected" && (state != "failed" || polls != 0) {
				t.Fatalf("polled after rejection %s", result)
			}
			if scenario == "archive_failed" && (rec.ProbeSessionID == "" || !strings.Contains(rec.Note, "归档")) {
				t.Fatal(result)
			}
			if (scenario == "turn_429" || scenario == "limited") && rec.AnomalyReason != "probe_429" {
				t.Fatal(result)
			}
			if scenario == "nested_tool" && rec.AnomalyReason != "tool_call" {
				t.Fatal(result)
			}
			if calls != wantCalls || len(h.prompts) != 0 || len(h.turns) != 1 || rec.TurnID != "" || rec.UserMessageID != "" {
				t.Fatalf("fork=%d direct=%d parent turns=%d result=%s", calls, len(h.prompts), len(h.turns), result)
			}
			expected := wantCalls
			switch scenario {
			case "fork_lost", "wrong_id", "wrong_binding", "archive_failed", "changed_parent", "provider_switched", "restored_before_send":
				expected = 0
			}
			if posts != expected {
				t.Fatalf("posts=%d expected %d %s", posts, expected, result)
			}
			switch scenario {
			case "restart_pending":
				if deletes != 0 {
					t.Fatal("deleted on restart")
				}
			case "success", "ack_lost", "restored", "next_interval", "completed", "delayed", "default_base", "snake_base", "restart":
				wantDelete := wantCalls
				if scenario == "restored" || restarted {
					wantDelete = 0
				}
				if state != keepAliveHit || rec.ProbeSessionID != "session_probe" || rec.Usage == nil || rec.Usage.InputCacheRead != 31000 || !strings.Contains(rec.Note, "副本") || deletes != wantDelete {
					t.Fatalf("deletes=%d %s", deletes, result)
				}
			case "miss":
				if state != keepAliveMiss || rec.AnomalyReason != "coverage_low" {
					t.Fatal(result)
				}
			default:
				if deletes != 0 || state == keepAliveHit {
					t.Fatalf("deletes=%d %s", deletes, result)
				}
			}
		})
	}
}
