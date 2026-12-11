package quota_test

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"enhancedkimi/internal/quota"
)

// codeUsageReply is Kimi Work+'s fixture for the Kimi Code subscription endpoint.
const codeUsageReply = `{
  "usages": {
    "limit_5h": {"used_ratio": 0.42, "reset_time": "2026-11-16T19:01:15.24Z"},
    "limit_7d": {"used_ratio": "0.2", "reset_time": "2026-11-23T05:01:15.24Z"},
    "limit_month_total": {"used_ratio": 0.31},
    "limit_month_code": {"used_ratio": 0.05}
  },
  "boosterWallet": {
    "balance": {"type": "BOOSTER", "amount": 500000000, "amountLeft": 350000000},
    "monthlyChargeLimitEnabled": true,
    "monthlyChargeLimit": {"priceInCents": 5000, "currency": "usd"},
    "monthlyUsed": {"priceInCents": 1200, "currency": "usd"}
  }
}`

func TestKimiCodeReplyIsReadAsDocumentedWindowsAndAWallet(t *testing.T) {
	payload, code := quota.ParseCodeUsageReply(decode(t, codeUsageReply))
	if code != "" {
		t.Fatalf("code %q", code)
	}
	if len(payload.Windows) != 4 {
		t.Fatalf("windows %+v", payload.Windows)
	}
	byKey := map[string]quota.CodeUsageWindow{}
	for _, window := range payload.Windows {
		byKey[window.Key] = window
	}
	if byKey["limit_5h"].UsedRatio != 0.42 || byKey["limit_5h"].UsedPercent != 42 ||
		byKey["limit_5h"].RemainingPercent != 58 {
		t.Fatalf("limit_5h %+v", byKey["limit_5h"])
	}
	if byKey["limit_7d"].UsedRatio != 0.2 || byKey["limit_7d"].RemainingPercent != 80 {
		t.Fatalf("limit_7d %+v", byKey["limit_7d"])
	}
	if byKey["limit_5h"].ResetAt == nil || *byKey["limit_5h"].ResetAt != "2026-11-16T19:01:15.240Z" {
		t.Fatalf("reset %v", byKey["limit_5h"].ResetAt)
	}
	if _, present := byKey["limit_month_code"]; !present {
		t.Fatal("the month code window was dropped")
	}
	wallet := payload.Wallet
	if wallet == nil {
		t.Fatal("no wallet")
	}
	// The wallet's figures are in millionths of a cent: 500000000 → 500 cents.
	if wallet.TotalCents == nil || *wallet.TotalCents != 500 {
		t.Fatalf("total %v", wallet.TotalCents)
	}
	if wallet.BalanceCents == nil || *wallet.BalanceCents != 350 {
		t.Fatalf("balance %v", wallet.BalanceCents)
	}
	if wallet.Currency == nil || *wallet.Currency != "USD" {
		t.Fatalf("currency %v", wallet.Currency)
	}
	if wallet.MonthlyUsedCents == nil || *wallet.MonthlyUsedCents != 1200 {
		t.Fatalf("monthly used %v", wallet.MonthlyUsedCents)
	}
	if wallet.MonthlyLimitEnabled == nil || !*wallet.MonthlyLimitEnabled {
		t.Fatalf("monthly limit flag %v", wallet.MonthlyLimitEnabled)
	}
}

func TestKimiCodeReplyAcceptsTheCamelCaseAliases(t *testing.T) {
	payload, code := quota.ParseCodeUsageReply(decode(t,
		`{"usages":{"limit5h":{"usedRatio":0.5},"limit7d":{"usedRatio":0.1,"resetAt":"2026-11-23T05:00:00Z"}}}`))
	if code != "" || len(payload.Windows) != 2 {
		t.Fatalf("payload %+v code %q", payload, code)
	}
	if payload.Windows[0].UsedPercent != 50 {
		t.Fatalf("window %+v", payload.Windows[0])
	}
}

func TestAnUnreadableKimiCodeReplyIsAFailureAndNeverZero(t *testing.T) {
	for _, body := range []string{
		`{}`,
		`{"usages":{}}`,
		`{"usages":{"limit_5h":{}}}`,
		`{"usages":{"limit_5h":{"used_ratio":"not a number"}}}`,
		`{"usages":{"limit_5h":{"used_ratio":1.4}}}`,
		`[]`,
		`null`,
		`"text"`,
	} {
		payload, code := quota.ParseCodeUsageReply(decode(t, body))
		if code == "" {
			t.Fatalf("%s: an unreadable reply became %+v", body, payload)
		}
		if len(payload.Windows) != 0 {
			t.Fatalf("%s: a failed parse carried windows", body)
		}
	}
}

func writeSignIn(t *testing.T, home, token string) {
	t.Helper()
	dir := filepath.Join(home, ".kimi-code", "credentials")
	if err := os.MkdirAll(dir, 0o700); err != nil {
		t.Fatal(err)
	}
	body, _ := json.Marshal(map[string]any{"access_token": token, "refresh_token": token + "-r", "expires_at": 1794973223})
	if err := os.WriteFile(filepath.Join(dir, "kimi-code.json"), body, 0o600); err != nil {
		t.Fatal(err)
	}
}

func TestTheLocalSignInIsReadFromThisMachineAndNeverEchoed(t *testing.T) {
	const token = "{{SECRET_gv3wnqxe}}"
	home := t.TempDir()
	writeSignIn(t, home, token)
	recorder := &recorder{reply: func(call) (int, string) { return 200, codeUsageReply }}
	reader := quota.NewCodeUsage(quota.CodeUsageOptions{HomeDir: home, HTTPClient: recorder.client(),
		Now: func() int64 { return 1794196800000 }})
	state := reader.Refresh(context.Background())
	if state.Status != "ok" {
		t.Fatalf("state %+v", state)
	}
	if len(recorder.calls) != 1 || recorder.calls[0].URL != quota.CodeUsageEndpoint {
		t.Fatalf("calls %+v", recorder.calls)
	}
	if recorder.calls[0].Headers.Get("Authorization") != "Bearer "+token {
		t.Fatalf("the local sign-in was not used as a bearer")
	}
	if len(state.Windows) != 4 || state.Wallet == nil {
		t.Fatalf("windows %+v", state.Windows)
	}
	encoded, err := json.Marshal(state)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(encoded), token) {
		t.Fatal("the local token reached the panel payload")
	}
	if state.AccountMasked == nil || !strings.HasPrefix(*state.AccountMasked, "acct-") {
		t.Fatalf("account masked %v", state.AccountMasked)
	}
}

func TestAnExpiredLocalSignInIsAFailureWithItsOwnReason(t *testing.T) {
	home := t.TempDir()
	writeSignIn(t, home, "stale-token")
	recorder := &recorder{reply: func(call) (int, string) { return 401, `{"error":"expired"}` }}
	reader := quota.NewCodeUsage(quota.CodeUsageOptions{HomeDir: home, HTTPClient: recorder.client(),
		Now: func() int64 { return 1794196800000 }})
	state := reader.Refresh(context.Background())
	if state.Status != "error" {
		t.Fatalf("state %+v", state)
	}
	if state.ErrorReason == nil || *state.ErrorReason != "local_signin_expired" {
		t.Fatalf("reason %v", state.ErrorReason)
	}
	if len(state.Windows) != 0 || state.Wallet != nil {
		t.Fatalf("a refusal carried figures: %+v", state)
	}
	if state.ObservedAt != nil {
		t.Fatalf("a failed read claimed an observation time")
	}
}

func TestAFailedKimiCodeReadKeepsTheSameAccountsWindows(t *testing.T) {
	home := t.TempDir()
	writeSignIn(t, home, "live-token")
	refuse := false
	recorder := &recorder{reply: func(call) (int, string) {
		if refuse {
			return 500, `{"error":"down"}`
		}
		return 200, codeUsageReply
	}}
	clock := int64(1794196800000)
	reader := quota.NewCodeUsage(quota.CodeUsageOptions{HomeDir: home, HTTPClient: recorder.client(),
		Now: func() int64 { return clock }})
	reader.Refresh(context.Background())
	clock += 30_000
	refuse = true
	state := reader.Refresh(context.Background())
	if state.Status != "stale" || !state.Stale {
		t.Fatalf("state %+v", state)
	}
	if len(state.Windows) != 4 {
		t.Fatalf("windows lost: %+v", state.Windows)
	}
	if state.ObservedAt == nil || state.LastAttemptAt == nil || *state.ObservedAt == *state.LastAttemptAt {
		t.Fatalf("observed %v attempt %v", state.ObservedAt, state.LastAttemptAt)
	}
}

func TestNoLocalSignInMeansNoRequest(t *testing.T) {
	recorder := &recorder{reply: func(call) (int, string) { return 200, codeUsageReply }}
	reader := quota.NewCodeUsage(quota.CodeUsageOptions{HomeDir: t.TempDir(), HTTPClient: recorder.client()})
	state := reader.Refresh(context.Background())
	if len(recorder.calls) != 0 {
		t.Fatalf("a request was sent without a sign-in")
	}
	if state.Status != "not_configured" {
		t.Fatalf("state %+v", state)
	}
}

func TestKimiCodeStateMakesNoRequest(t *testing.T) {
	home := t.TempDir()
	writeSignIn(t, home, "token")
	recorder := &recorder{reply: func(call) (int, string) { return 200, codeUsageReply }}
	reader := quota.NewCodeUsage(quota.CodeUsageOptions{HomeDir: home, HTTPClient: recorder.client()})
	state := reader.State()
	if len(recorder.calls) != 0 {
		t.Fatalf("State made a request")
	}
	if state.Status != "not_read" {
		t.Fatalf("state %+v", state)
	}
	for _, source := range state.Sources {
		if source.ID == quota.CodeSourceLocal && source.Availability != quota.CodeAvailable {
			t.Fatalf("local source %+v", source)
		}
	}
}

func TestKimiHomeReadsCredentialsDirectlyWithoutDoubleDotKimiCode(t *testing.T) {
	const token = "{{SECRET_7kqz9mna}}"
	kimiHome := t.TempDir()
	credDir := filepath.Join(kimiHome, "credentials")
	if err := os.MkdirAll(credDir, 0o700); err != nil {
		t.Fatal(err)
	}
	body, _ := json.Marshal(map[string]any{"access_token": token, "expires_at": 1794973223})
	if err := os.WriteFile(filepath.Join(credDir, "kimi-code.json"), body, 0o600); err != nil {
		t.Fatal(err)
	}

	recorder := &recorder{reply: func(call) (int, string) { return 200, codeUsageReply }}
	reader := quota.NewCodeUsage(quota.CodeUsageOptions{
		KimiHome:   kimiHome,
		HTTPClient: recorder.client(),
		Now:        func() int64 { return 1794196800000 },
	})
	state := reader.Refresh(context.Background())
	if state.Status != "ok" {
		t.Fatalf("expected ok from KimiHome, got %+v", state)
	}
	if len(recorder.calls) != 1 || recorder.calls[0].Headers.Get("Authorization") != "Bearer "+token {
		t.Fatalf("expected Bearer token from KimiHome, calls=%+v", recorder.calls)
	}
}

func TestEmptyHomeNeverFallsBackToUserHomeDir(t *testing.T) {
	realHome := t.TempDir()
	writeSignIn(t, realHome, "real-host-token-must-not-be-read")
	t.Setenv("HOME", realHome)

	recorder := &recorder{reply: func(call) (int, string) { return 200, codeUsageReply }}
	reader := quota.NewCodeUsage(quota.CodeUsageOptions{HTTPClient: recorder.client()})
	state := reader.Refresh(context.Background())
	if len(recorder.calls) != 0 {
		t.Fatalf("empty home must not fall back to os.UserHomeDir, got calls=%+v", recorder.calls)
	}
	if state.Status != "not_configured" {
		t.Fatalf("expected not_configured, got %+v", state)
	}
	for _, source := range state.Sources {
		if source.ID == quota.CodeSourceLocal && source.Availability != quota.CodeMissing {
			t.Fatalf("expected local source missing, got %+v", source)
		}
	}
}

func TestParseCodeUsageReplyPreservesUnknownWindowsAndMissing7dAndExactWallet(t *testing.T) {
	// New plan omits limit_7d, includes unknown windows, and carries fractional wallet cents.
	body := `{
	  "usages": {
	    "limit_5h": {"used_ratio": 0.25, "reset_time": "2026-11-16T19:01:15.24Z"},
	    "limit_month_total": {"used_ratio": 0.4},
	    "limit_month_code": {"used_ratio": 0.1},
	    "limit_daily_extra": {"used_ratio": 0.65, "reset_time": "2026-11-17T00:00:00Z"},
	    "limit_burst": {"used_ratio": 0.05},
	    "bad_extra": {"used_ratio": "oops"}
	  },
	  "boosterWallet": {
	    "balance": {"type": "BOOSTER", "amount": 500500000, "amountLeft": 125500000},
	    "monthlyChargeLimitEnabled": true,
	    "monthlyChargeLimit": {"priceInCents": 5000.25, "currency": "usd"},
	    "monthlyUsed": {"priceInCents": 1200.75, "currency": "usd"}
	  }
	}`
	payload, code := quota.ParseCodeUsageReply(decode(t, body))
	if code != "" {
		t.Fatalf("unexpected parse error %q", code)
	}
	if len(payload.Windows) != 5 {
		t.Fatalf("expected 5 windows (3 known + 2 valid unknown), got %+v", payload.Windows)
	}
	// Unknown windows must appear in deterministic sorted order after known windows.
	if payload.Windows[0].Key != "limit_5h" ||
		payload.Windows[1].Key != "limit_month_total" ||
		payload.Windows[2].Key != "limit_month_code" ||
		payload.Windows[3].Key != "limit_burst" ||
		payload.Windows[4].Key != "limit_daily_extra" {
		t.Fatalf("unexpected window order: %+v", payload.Windows)
	}
	if payload.Windows[3].UsedPercent != 5 || payload.Windows[4].UsedPercent != 65 {
		t.Fatalf("unknown window percentages wrong: %+v", payload.Windows[3:])
	}
	if len(payload.Notes) != 1 || payload.Notes[0] != "window_unreadable:bad_extra" {
		t.Fatalf("expected note for unreadable extra window, got %+v", payload.Notes)
	}
	w := payload.Wallet
	if w == nil {
		t.Fatal("wallet missing")
	}
	if w.TotalCents == nil || *w.TotalCents != 500.5 {
		t.Fatalf("TotalCents = %v, want 500.5", w.TotalCents)
	}
	if w.BalanceCents == nil || *w.BalanceCents != 125.5 {
		t.Fatalf("BalanceCents = %v, want 125.5", w.BalanceCents)
	}
	if w.MonthlyLimitCents == nil || *w.MonthlyLimitCents != 5000.25 {
		t.Fatalf("MonthlyLimitCents = %v, want 5000.25", w.MonthlyLimitCents)
	}
	if w.MonthlyUsedCents == nil || *w.MonthlyUsedCents != 1200.75 {
		t.Fatalf("MonthlyUsedCents = %v, want 1200.75", w.MonthlyUsedCents)
	}
	if w.MonthlyLimitEnabled == nil || !*w.MonthlyLimitEnabled {
		t.Fatalf("MonthlyLimitEnabled = %v, want true", w.MonthlyLimitEnabled)
	}
	if w.Currency == nil || *w.Currency != "USD" {
		t.Fatalf("Currency = %v, want USD", w.Currency)
	}
}

func TestParseCodeUsageReplyCapsWindowsDeterministically(t *testing.T) {
	body := `{"usages":{
		"limit_5h":{"used_ratio":0.1},
		"z_win":{"used_ratio":0.1},
		"a_win":{"used_ratio":0.2},
		"b_win":{"used_ratio":0.3},
		"c_win":{"used_ratio":0.4},
		"d_win":{"used_ratio":0.5},
		"e_win":{"used_ratio":0.6},
		"f_win":{"used_ratio":0.7},
		"g_win":{"used_ratio":0.8}
	}}`
	payload, code := quota.ParseCodeUsageReply(decode(t, body))
	if code != "" {
		t.Fatalf("code = %q", code)
	}
	if len(payload.Windows) != 8 {
		t.Fatalf("expected cap at 8 windows, got %d", len(payload.Windows))
	}
	wantKeys := []string{"limit_5h", "a_win", "b_win", "c_win", "d_win", "e_win", "f_win", "g_win"}
	for i, k := range wantKeys {
		if payload.Windows[i].Key != k {
			t.Fatalf("window[%d] = %q, want %q", i, payload.Windows[i].Key, k)
		}
	}
}

func TestCodeUsageCredentialResolverAndIdentitySwitchClearsOnFailure(t *testing.T) {
	var current atomic.Value
	current.Store(quota.CodeCredentialResolution{
		Source:      quota.CodeSourceLocal,
		Secret:      "token-account-a",
		IdentityKey: "kimi-code:user-a:ws-1:cv_1",
	})
	var failNext atomic.Bool
	var resolverCalls atomic.Int32

	recorder := &recorder{reply: func(c call) (int, string) {
		if failNext.Load() {
			return 500, `{"error":"upstream down"}`
		}
		return 200, codeUsageReply
	}}

	clock := int64(1794196800000)
	reader := quota.NewCodeUsage(quota.CodeUsageOptions{
		CredentialResolver: func(ctx context.Context) (quota.CodeCredentialResolution, bool) {
			resolverCalls.Add(1)
			return current.Load().(quota.CodeCredentialResolution), true
		},
		HTTPClient: recorder.client(),
		Now:        func() int64 { return clock },
	})

	// State() before any Refresh must be pure (zero resolver calls) and report not_read.
	initial := reader.State()
	if initial.Status != "not_read" || resolverCalls.Load() != 0 {
		t.Fatalf("initial state = %+v, resolverCalls=%d", initial, resolverCalls.Load())
	}
	if !reader.CredentialPresent() {
		t.Fatal("CredentialPresent() = false with CredentialResolver configured")
	}

	// First Refresh succeeds for account A and stamps per-window & wallet ObservedAt.
	stateA := reader.Refresh(context.Background())
	if stateA.Status != "ok" || len(stateA.Windows) != 4 || stateA.Wallet == nil {
		t.Fatalf("stateA = %+v", stateA)
	}
	if stateA.ObservedAt == nil || *stateA.ObservedAt == "" {
		t.Fatalf("stateA.ObservedAt missing: %+v", stateA)
	}
	for _, w := range stateA.Windows {
		if w.ObservedAt == nil || *w.ObservedAt != *stateA.ObservedAt {
			t.Fatalf("window %s ObservedAt = %v, want %v", w.Key, w.ObservedAt, stateA.ObservedAt)
		}
	}
	if stateA.Wallet.ObservedAt == nil || *stateA.Wallet.ObservedAt != *stateA.ObservedAt {
		t.Fatalf("wallet ObservedAt = %v, want %v", stateA.Wallet.ObservedAt, stateA.ObservedAt)
	}

	// Switch to account B (different IdentityKey / token) and fail the upstream request.
	// Refresh MUST immediately clear A's c.reading so B never inherits A's numbers as "stale".
	clock += 30_000
	current.Store(quota.CodeCredentialResolution{
		Source:      quota.CodeSourceLocal,
		Secret:      "token-account-b",
		IdentityKey: "kimi-code:user-b:ws-2:cv_2",
	})
	failNext.Store(true)
	stateB := reader.Refresh(context.Background())
	if stateB.Status != "error" || stateB.Stale {
		t.Fatalf("expected error (not stale) after identity switch failure, got %+v", stateB)
	}
	if len(stateB.Windows) != 0 || stateB.Wallet != nil || stateB.ObservedAt != nil {
		t.Fatalf("account A's reading leaked into account B: %+v", stateB)
	}

	// Verify State() remains pure and never invokes CredentialResolver.
	beforeStateCalls := resolverCalls.Load()
	_ = reader.State()
	if resolverCalls.Load() != beforeStateCalls {
		t.Fatalf("State() invoked CredentialResolver (%d -> %d)", beforeStateCalls, resolverCalls.Load())
	}

	// Same secret token but different IdentityKey (e.g., workspace switch) also clears reading.
	failNext.Store(false)
	stateB = reader.Refresh(context.Background())
	if stateB.Status != "ok" {
		t.Fatalf("stateB recover = %+v", stateB)
	}
	current.Store(quota.CodeCredentialResolution{
		Source:      quota.CodeSourceLocal,
		Secret:      "token-account-b",
		IdentityKey: "kimi-code:user-b:ws-other:cv_3",
	})
	failNext.Store(true)
	stateWorkspace := reader.Refresh(context.Background())
	if stateWorkspace.Status != "error" || len(stateWorkspace.Windows) != 0 || stateWorkspace.Wallet != nil {
		t.Fatalf("workspace identity change leaked old reading: %+v", stateWorkspace)
	}
}

func TestCodeUsageStateDetectsLocalDriftAndInvalidate(t *testing.T) {
	home := t.TempDir()
	writeSignIn(t, home, "token-alpha")
	recorder := &recorder{reply: func(call) (int, string) { return 200, codeUsageReply }}
	clock := int64(1794196800000)
	reader := quota.NewCodeUsage(quota.CodeUsageOptions{
		HomeDir:    home,
		HTTPClient: recorder.client(),
		Now:        func() int64 { return clock },
	})

	okState := reader.Refresh(context.Background())
	if okState.Status != "ok" || len(okState.Windows) != 4 || okState.Wallet == nil {
		t.Fatalf("initial refresh failed: %+v", okState)
	}

	// Local credential file changes on disk to a different account without calling Refresh.
	// State() must detect identity drift and refuse to serve alpha's windows.
	writeSignIn(t, home, "token-beta")
	drifted := reader.State()
	if drifted.Status != "not_read" {
		t.Fatalf("expected status not_read on local identity drift, got %+v", drifted)
	}
	if drifted.ErrorReason == nil || *drifted.ErrorReason != "identity_changed" {
		t.Fatalf("expected errorReason identity_changed, got %+v", drifted.ErrorReason)
	}
	if len(drifted.Windows) != 0 || drifted.Wallet != nil || drifted.ObservedAt != nil {
		t.Fatalf("drifted State() leaked old reading: %+v", drifted)
	}

	// Re-refresh for beta, then explicitly call Invalidate.
	if st := reader.Refresh(context.Background()); st.Status != "ok" {
		t.Fatalf("beta refresh failed: %+v", st)
	}
	reader.Invalidate("account_switched")
	inv := reader.State()
	if inv.Status != "not_read" || inv.ErrorReason == nil || *inv.ErrorReason != "account_switched" {
		t.Fatalf("invalidated State() = %+v", inv)
	}
	if len(inv.Windows) != 0 || inv.Wallet != nil || inv.ObservedAt != nil {
		t.Fatalf("invalidated State() retained windows/wallet: %+v", inv)
	}
}

func TestCodeUsageStateDoesNotDeadlockWhileResolverInFlight(t *testing.T) {
	entered := make(chan struct{})
	release := make(chan struct{})
	recorder := &recorder{reply: func(call) (int, string) { return 200, codeUsageReply }}
	reader := quota.NewCodeUsage(quota.CodeUsageOptions{
		CredentialResolver: func(ctx context.Context) (quota.CodeCredentialResolution, bool) {
			close(entered)
			select {
			case <-release:
			case <-ctx.Done():
			}
			return quota.CodeCredentialResolution{
				Source:      quota.CodeSourceLocal,
				Secret:      "token-concurrent",
				IdentityKey: "kimi-code:u1:ws1:cv1",
			}, true
		},
		HTTPClient: recorder.client(),
	})

	done := make(chan quota.CodeUsageState, 1)
	go func() {
		done <- reader.Refresh(context.Background())
	}()

	<-entered
	// State() MUST complete immediately without waiting on CredentialResolver.
	stateCh := make(chan quota.CodeUsageState, 1)
	go func() {
		stateCh <- reader.State()
	}()
	select {
	case st := <-stateCh:
		if st.Status != "not_read" {
			t.Fatalf("concurrent State() = %+v", st)
		}
	case <-time.After(500 * time.Millisecond):
		close(release)
		t.Fatal("State() blocked while CredentialResolver was running inside Refresh")
	}

	close(release)
	if res := <-done; res.Status != "ok" {
		t.Fatalf("Refresh result = %+v", res)
	}
}

func TestCodeUsageInvalidateCancelsInFlightRefreshWrite(t *testing.T) {
	inHTTP := make(chan struct{})
	releaseHTTP := make(chan struct{})
	recorder := &recorder{reply: func(call) (int, string) {
		close(inHTTP)
		<-releaseHTTP
		return 200, codeUsageReply
	}}
	reader := quota.NewCodeUsage(quota.CodeUsageOptions{
		CredentialResolver: func(ctx context.Context) (quota.CodeCredentialResolution, bool) {
			return quota.CodeCredentialResolution{
				Source:      quota.CodeSourceLocal,
				Secret:      "token-a",
				IdentityKey: "kimi-code:u-a::cv_1",
			}, true
		},
		HTTPClient: recorder.client(),
	})

	done := make(chan quota.CodeUsageState, 1)
	go func() {
		done <- reader.Refresh(context.Background())
	}()
	<-inHTTP
	reader.Invalidate("account_switched")
	close(releaseHTTP)
	<-done

	st := reader.State()
	if st.Status != "not_read" || len(st.Windows) != 0 || st.Wallet != nil {
		t.Fatalf("stale in-flight refresh overwrote invalidated state: %+v", st)
	}
}