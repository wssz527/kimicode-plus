package desktop

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"enhancedkimi/internal/storage"
)

// Regression test for Bug 2: reconcilePendingProbeUsage hardcodes reportsCache=false,
// causing a late-reconciled 100% cold probe (0 cache read, 0 cache creation) on a
// cache-reporting model to be treated as NOT_REPORTED (Coverage == nil) instead of 0.0 / coverage_low.
func TestReconcilePendingProbeUsageDetectsColdZeroCoverage(t *testing.T) {
	ctx := context.Background()
	now := time.Now().UTC().Truncate(time.Millisecond)
	model := "kimi-code/kimi-for-coding"
	home := t.TempDir()
	keepAliveFixture{home: home, mainAge: 26 * time.Minute, lastCacheRead: 1900}.write(t, model)

	h := newIdleTestHarness(model)
	service := startIdleKeepAliveService(t, h, home, now.Add(-26*time.Minute))

	nowStr := storage.SortableTime(now)
	if _, err := service.db.ExecContext(ctx, `INSERT INTO automation_intents(id,kind,host_id,session_id,model_id,context_revision,state,created_at,updated_at,result,guard_json) VALUES('probe-late-cold','idle_keepalive','native','s1',?,'r1','unknown',?,?,?,?)`,
		model, nowStr, nowStr,
		`{"leaseId":"lease-1","origin":"keepalive_probe","turnId":"turn-probe-cold","state":"unknown","note":"timeout","anomaly":true,"anomalyReason":"unconfirmed"}`,
		`{"leaseId":"lease-1","originKind":"keepalive_probe"}`); err != nil {
		t.Fatal(err)
	}

	wirePath := filepath.Join(home, "sessions", "wd_test", "session_s1", "agents", "main", "wire.jsonl")
	appendIdleTestStepUsage(t, wirePath, model, "turn-probe-cold", "uuid-probe-cold", 1, now.Add(time.Second), 150000, 12, 0, 0)

	store, err := service.cacheStore()
	if err != nil {
		t.Fatal(err)
	}
	if _, err := store.Scan(ctx, now.Add(2*time.Second), true); err != nil {
		t.Fatal(err)
	}
	service.reconcilePendingProbeUsage(ctx, now.Add(2*time.Second))

	var state, resultRaw string
	if err := service.db.QueryRowContext(ctx, `SELECT state,result FROM automation_intents WHERE id='probe-late-cold'`).Scan(&state, &resultRaw); err != nil {
		t.Fatal(err)
	}
	rec, ok := parseAutomationIntentReceipt(resultRaw)
	if !ok || rec.Usage == nil || rec.Usage.Coverage == nil {
		t.Fatalf("late reconciliation failed to compute 0%% coverage on cache-reporting model: state=%q rec=%+v", state, rec)
	}
	if *rec.Usage.Coverage != 0 {
		t.Fatalf("expected 0.0 coverage, got %v", *rec.Usage.Coverage)
	}
}

// Regression test for Bug 3: executeAccountSwitchWithOptions rollback only syncs B's
// refreshed disk token back to B's vault record when targetCredentialWritten == true,
// dropping B's newly rotated refresh token when skipInitialTargetWrite == true.
func TestSwitchRollbackPreservesRefreshedTokenWhenSkipInitialTargetWrite(t *testing.T) {
	ctx := context.Background()
	service, fake, vault := newAccountTestService(t)
	_ = saveAccountUnderOAuthKey(t, service, fake, "account-a", "tok-a-v1", "ref-a-v1", "主号A")
	accB := saveAccountUnderOAuthKey(t, service, fake, "account-b", "tok-b-v1", "ref-b-v1", "备号B")
	rowB := accountRowForTest(t, ctx, service, accB.UserID)

	fake.mu.Lock()
	fake.oauthKey = "account-a"
	fake.tokens["tok-b-disk-v1"] = AccountProfile{UserID: accB.UserID, Nickname: "备号B", Plan: "Free", Region: "cn"}
	fake.tokens["tok-b-refreshed-by-daemon"] = AccountProfile{UserID: accB.UserID, Nickname: "备号B", Plan: "Free", Region: "cn"}
	fake.rotateNext["tok-b-disk-v1"] = "tok-b-refreshed-by-daemon"
	fake.mu.Unlock()
	if err := fake.writeDiskTokenFor(rowB.OAuthKey, "tok-b-disk-v1", "ref-b-disk-v1", time.Now().Add(2*time.Hour).Unix()); err != nil {
		t.Fatal(err)
	}

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		p := strings.TrimPrefix(r.URL.Path, NativeAPI)
		if r.Method == http.MethodGet && p == "/sessions" {
			fake.mu.Lock()
			cfgKey := fake.oauthKey
			fake.mu.Unlock()
			if sanitizeOAuthKey(cfgKey) == sanitizeOAuthKey(rowB.OAuthKey) {
				w.WriteHeader(http.StatusInternalServerError)
				_, _ = w.Write([]byte(`{"error":"sessions failed after userinfo"}`))
				return
			}
		}
		fake.handle(w, r)
	}))
	defer srv.Close()
	service.kap.mu.Lock()
	service.kap.base = srv.URL
	service.kap.mu.Unlock()

	if _, err := service.Action(ctx, "accounts.switch", json.RawMessage(fmt.Sprintf(`{"id":%q}`, accB.ID))); err == nil {
		t.Fatal("expected switch to fail on /sessions and roll back")
	}

	updatedB := accountRowForTest(t, ctx, service, accB.UserID)
	rawSec, getErr := service.getAccountSecretBytes(ctx, vault.KimiAccountStore(), updatedB)
	if getErr != nil {
		t.Fatal(getErr)
	}
	var sec storedKimiAccountSecret
	if err := json.Unmarshal(rawSec, &sec); err != nil {
		t.Fatal(err)
	}
	fields, err := parseRawTokenFields(sec.RawCredential)
	if err != nil {
		t.Fatal(err)
	}
	if fields.AccessToken != "tok-b-refreshed-by-daemon" {
		t.Fatalf("rollback lost B's refreshed token in vault: got %q, want tok-b-refreshed-by-daemon", fields.AccessToken)
	}
}

func TestSwitchRollbackPreservesRefreshedTokenOnSharedCanonicalKey(t *testing.T) {
	ctx := context.Background()
	service, fake, vault := newAccountTestService(t)
	_, accB := saveTwoTestAccounts(t, service, fake)

	fake.mu.Lock()
	fake.tokens["tok-b-refreshed-shared"] = AccountProfile{UserID: accB.UserID, Nickname: "账号B", Plan: "Free", Region: "cn"}
	fake.rotateNext["tok-acc-b-secret-1"] = "tok-b-refreshed-shared"
	fake.mu.Unlock()

	var sessionsCalls atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		p := strings.TrimPrefix(r.URL.Path, NativeAPI)
		if r.Method == http.MethodGet && p == "/sessions" {
			// Step 1 pre-check calls /sessions once; fail Step 5 verification after /oauth/userinfo rotated B.
			if sessionsCalls.Add(1) >= 2 {
				w.WriteHeader(http.StatusInternalServerError)
				_, _ = w.Write([]byte(`{"error":"sessions failed after shared-key rotation"}`))
				return
			}
		}
		fake.handle(w, r)
	}))
	defer srv.Close()
	service.kap.mu.Lock()
	service.kap.base = srv.URL
	service.kap.mu.Unlock()

	if _, err := service.Action(ctx, "accounts.switch", json.RawMessage(fmt.Sprintf(`{"id":%q}`, accB.ID))); err == nil {
		t.Fatal("expected switch to fail on /sessions and roll back")
	}

	// B's rotated token must be persisted in B's vault.
	updatedB := accountRowForTest(t, ctx, service, accB.UserID)
	rawSec, getErr := service.getAccountSecretBytes(ctx, vault.KimiAccountStore(), updatedB)
	if getErr != nil {
		t.Fatal(getErr)
	}
	var sec storedKimiAccountSecret
	if err := json.Unmarshal(rawSec, &sec); err != nil {
		t.Fatal(err)
	}
	fields, err := parseRawTokenFields(sec.RawCredential)
	if err != nil {
		t.Fatal(err)
	}
	if fields.AccessToken != "tok-b-refreshed-shared" {
		t.Fatalf("shared-key rollback lost B's refreshed token in vault: got %q, want tok-b-refreshed-shared", fields.AccessToken)
	}
	// Shared kimi-code.json on disk must be restored to A's token.
	if got := fake.readDiskTokenFor(t, defaultManagedOAuthKey).AccessToken; got != "tok-acc-a-secret-1" {
		t.Fatalf("shared-key rollback did not restore A's disk token: got %q, want tok-acc-a-secret-1", got)
	}
}

// Regression test for Bug 4: NativeService.reply treats expectedSourceWorkspaceId="" as
// omitted via firstNonEmpty + `!= ""`, failing to reject approvals when workspace drifts
// from personal ("") to an enterprise workspace.
func TestReplyEnforcesExplicitEmptyWorkspaceID(t *testing.T) {
	ctx := context.Background()
	var replyCalls atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/api/v1/config":
			writeNativeTestEnvelope(w, map[string]any{
				"providers": map[string]any{
					"managed:kimi-code": map[string]any{"type": "kimi", "oauth": map[string]any{"key": "oauth/kimi-code"}},
				},
			})
		case "/api/v1/oauth/userinfo":
			writeNativeTestEnvelope(w, map[string]any{"user_id": "uid-1", "workspace_id": "ws-enterprise"})
		case "/api/v1/sessions/s1":
			writeNativeTestEnvelope(w, map[string]any{"id": "s1", "pending_interaction": "approval"})
		case "/api/v1/sessions/s1/agents/main/turns":
			writeNativeTestEnvelope(w, map[string]any{"turns": []NativeTurn{{
				TurnID: "t1",
				Items:  []NativeItem{{ItemID: "tc1", Type: "tool_call", InteractionID: "int-1", Stage: "awaiting_approval"}},
			}}})
		case "/api/v1/sessions/s1/goal":
			writeNativeTestEnvelope(w, map[string]any{"status": "active"})
		case "/api/v1/sessions/s1/interactions/int-1":
			replyCalls.Add(1)
			writeNativeTestEnvelope(w, map[string]any{"ok": true})
		default:
			writeNativeTestEnvelope(w, map[string]any{})
		}
	}))
	defer srv.Close()
	service, _ := newAutomationTestService(t, srv.Config.Handler)

	_, err := service.Action(ctx, "session.reply", json.RawMessage(`{
		"id":"s1",
		"interactionId":"int-1",
		"value":"approved",
		"expectedSourceUserId":"uid-1",
		"expectedSourceWorkspaceId":""
	}`))
	if err == nil {
		t.Fatalf("expected CONFIRMATION_STALE when expectedSourceWorkspaceId=\"\" drifted to ws-enterprise (replyCalls=%d)", replyCalls.Load())
	}
}
