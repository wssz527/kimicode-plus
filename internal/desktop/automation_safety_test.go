package desktop

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"sync/atomic"
	"testing"
	"time"
)

func TestRecoveryWatchCannotForgetUnconfirmedDelivery(t *testing.T) {
	for _, initial := range []string{"pending", "unknown"} {
		for _, remove := range []bool{false, true} {
			name := initial + "/rewatch"
			if remove {
				name = initial + "/unwatch_then_watch"
			}
			t.Run(name, func(t *testing.T) {
				ctx := context.Background()
				session := nativeTestSession("s1", 0, nil)
				session["last_turn_reason"] = "failed"
				turns := []NativeTurn{{TurnID: "t1", Error: &NativeTurnError{StatusCode: 429}}}
				var sends atomic.Int32
				svc, db := newAutomationTestService(t, automationTestSessionHandler(t, session, turns, nil, nil, func(string, map[string]any) { sends.Add(1) }))
				svc.cancel()
				svc.wg.Wait()
				input := map[string]any{"id": "s1", "kind": "session"}
				if _, err := svc.watchRecovery(ctx, input); err != nil {
					t.Fatal(err)
				}
				snapshot, ok := svc.automationSnapshot("s1")
				if !ok {
					t.Fatal("missing session")
				}
				rev := contextRevision(snapshot)
				if err := saveRecoveryIntent(ctx, svc, "session", "s1", "", rev, initial, "no receipt", time.Now()); err != nil {
					t.Fatal(err)
				}
				if remove {
					_, _ = svc.unwatchRecovery(ctx, input)
				}
				_, _ = svc.watchRecovery(ctx, input)
				var got, revision string
				if err := db.QueryRow(`SELECT state,context_revision FROM automation_intents WHERE id=?`, recoveryIntentID("session", "s1")).Scan(&got, &revision); err != nil {
					t.Fatal(err)
				}
				if (got != "unknown" && got != "pending") || revision != rev || sends.Load() != 0 {
					t.Fatalf("unresolved %s became %s on same revision: %v, sends=%d", initial, got, revision == rev, sends.Load())
				}
			})
		}
	}
}

func TestFutureQuotaEvidenceCannotAuthorizeAutomation(t *testing.T) {
	now := time.Now().UTC().Truncate(time.Second)
	future := now.Add(time.Hour).Format(time.RFC3339)
	reset := now.Add(2 * time.Hour).Format(time.RFC3339)
	for _, source := range []string{"control", "account", "window", "wallet"} {
		t.Run(source, func(t *testing.T) {
			q := makeStep3QuotaSummary("user", now, 80, &reset, nil, nil, "disabled")
			switch source {
			case "account":
				q.CheckedAt = future
			case "wallet":
				q.Wallet.ObservedAt = future
			case "window":
				win := q.Windows["limit_5h"]
				win.ObservedAt = future
				q.Windows["limit_5h"] = win
			}
			acc := AccountSummary{ID: "a", UserID: "user", CredentialSaved: true, Status: accountStatusReady, Quota: &q}
			svc := &NativeService{}
			v := svc.selectRelayAccount(context.Background(), []AccountSummary{acc}, nil, relaySelectionRequest{Now: now})
			_, allow, _, reason := evaluateSubscriptionQuotaAdmission(q, false, 10, now)
			refresh := svc.quotaNeedRefresh(&q, now)
			valid := source == "control"
			if allow != valid || (v.Selected != nil) != valid || refresh == valid {
				t.Fatalf("%s: automatic=%v relay=%v refresh=%v reason=%s", source, allow, v.Selected != nil, refresh, reason)
			}
		})
	}
}

func holdForTest(t *testing.T, svc *NativeService, id string) func() {
	t.Helper()
	ctx := context.Background()
	call := func(action string, input map[string]any) string {
		t.Helper()
		payload, _ := json.Marshal(input)
		v, err := svc.Action(ctx, action, payload)
		if err != nil {
			t.Fatal(err)
		}
		b, _ := json.Marshal(v)
		var got struct {
			Revision string `json:"revision"`
			Items    []struct {
				ID    string    `json:"id"`
				Until time.Time `json:"until"`
			} `json:"items"`
		}
		if json.Unmarshal(b, &got) != nil || got.Revision == "" || got.Items == nil {
			t.Fatalf("invalid hold response: %s", b)
		}
		if held, ok := input["held"].(bool); ok {
			found := false
			for _, i := range got.Items {
				if i.ID == id {
					found = true
					if d := time.Until(i.Until); d < 59*time.Minute || d > time.Hour+time.Second {
						t.Fatalf("unexpected duration: %s", d)
					}
				}
			}
			if held != found {
				t.Fatalf("hold not applied: %s", b)
			}
		}
		return got.Revision
	}
	old := call("automation.holds", nil)
	current := call("automation.hold.set", map[string]any{"id": id, "held": true, "expectedRevision": old})
	if current == old || call("automation.holds", nil) != current {
		t.Fatal("unstable or unchanged hold revision")
	}
	stale, _ := json.Marshal(map[string]any{"id": id, "held": false, "expectedRevision": old})
	_, err := svc.Action(ctx, "automation.hold.set", stale)
	var ne *NativeError
	if !errors.As(err, &ne) || ne.Status != http.StatusConflict {
		t.Fatalf("stale release not rejected: %v", err)
	}
	return func() {
		call("automation.hold.set", map[string]any{"id": id, "held": false, "expectedRevision": current})
	}
}

func TestSessionHoldIsolatesScheduledDelivery(t *testing.T) {
	var sends atomic.Int32
	svc, _ := newAutomationTestService(t, automationTestSessionHandler(t, nativeTestSession("s1", 0, nil), nil, nil, nil, func(string, map[string]any) { sends.Add(1) }))
	release := holdForTest(t, svc, "s1")
	executor := &SchedulerExecutor{service: svc}
	send := func(id string) error {
		_, err := executor.SendPrompt(context.Background(), id, "test", "", "", "manual")
		return err
	}
	if err := send("s1"); err == nil || sends.Load() != 0 {
		t.Fatalf("scheduled prompt escaped: %v (%d)", err, sends.Load())
	}
	if err := send("s2"); err != nil || sends.Load() != 1 {
		t.Fatalf("unrelated session blocked: %v (%d)", err, sends.Load())
	}
	release()
	if err := send("s1"); err != nil || sends.Load() != 2 {
		t.Fatalf("resume failed: %v (%d)", err, sends.Load())
	}
}

func TestSessionHoldPreventsIdleProbe(t *testing.T) {
	home := t.TempDir()
	now := time.Now().UTC().Truncate(time.Millisecond)
	keepAliveFixture{home: home, mainAge: 26 * time.Minute, lastCacheRead: 900}.write(t, "kimi-code/kimi-for-coding")
	h := newIdleTestHarness("kimi-code/kimi-for-coding")
	svc := startIdleKeepAliveService(t, h, home, now.Add(-26*time.Minute))
	// Drive ticks explicitly, without a concurrent wake on hold/release.
	svc.cancel()
	svc.wg.Wait()
	svc.ctx, svc.cancel = context.WithCancel(context.Background())
	settings := defaultAutomationSettings()
	settings.IdleKeepAlive.Enabled = true
	if err := svc.storeAutomationSettings(context.Background(), settings); err != nil {
		t.Fatal(err)
	}
	release := holdForTest(t, svc, "s1")
	probe := func(want int) {
		t.Helper()
		svc.runIdleKeepAliveOnce(context.Background(), settings, "s1", now)
		waitUntilIdleDone(t, svc, "s1")
		h.mu.Lock()
		defer h.mu.Unlock()
		if len(h.prompts) != want {
			t.Fatalf("prompts=%d want=%d", len(h.prompts), want)
		}
	}
	probe(0)
	release()
	probe(1)
}

func TestSessionHoldPersistsAndMalformedDataBlocksSend(t *testing.T) {
	svc, db := newAutomationTestService(t, http.NotFoundHandler())
	svc.cancel()
	svc.wg.Wait()
	release := holdForTest(t, svc, "s1")
	reopened := &NativeService{db: db, kap: svc.kap, attach: svc.attachConfig()}
	ctx := context.Background()
	if !reopened.sessionAutomationHeld(ctx, "s1") {
		t.Fatal("hold lost on restart")
	}
	release()
	if reopened.sessionAutomationHeld(ctx, "s1") {
		t.Fatal("release not persisted")
	}
	key := sessionHoldsStateKey(svc.configScopeID())
	for _, bad := range []string{`{}`, `{"revision":1}`, `{"revision":1,"holds":null}`, `{"holds":{}}`} {
		if _, err := db.Exec(`UPDATE native_state SET data=? WHERE key=?`, bad, key); err != nil {
			t.Fatal(err)
		}
		if _, err := svc.beginSessionAutomation(ctx, "s1"); err == nil {
			t.Fatal("malformed stored hold allowed send")
		}
	}
}
