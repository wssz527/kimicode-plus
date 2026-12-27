package desktop

import (
	"errors"
	"testing"
	"time"
)

func TestPlanRecoveryUpsertProtectsPendingAndUnknownAfterRestart(t *testing.T) {
	now := time.Date(2026, 12, 27, 1, 0, 0, 0, time.UTC)

	t.Run("missing entry with same-revision pending is not downgraded to waiting", func(t *testing.T) {
		settings := defaultAutomationSettings()
		settings.Recovery.Enabled = true
		changed, writeWaiting := planRecoveryUpsert(
			&settings, "session", "s1", "rev-1", "Task 1", "WAITING", "官方订阅会话最后一轮返回 429",
			"rev-1", "pending", now,
		)
		if changed || writeWaiting {
			t.Fatalf("expected no entry/intent downgrade for pending revision, got changed=%v writeWaiting=%v", changed, writeWaiting)
		}
		if len(settings.Recovery.Entries) != 0 {
			t.Fatalf("expected no recovery entry added, got %+v", settings.Recovery.Entries)
		}
	})

	t.Run("existing waiting entry after restart reconciles to UNKNOWN without rewriting intent", func(t *testing.T) {
		for _, state := range []string{"pending", "unknown"} {
			settings := defaultAutomationSettings()
			settings.Recovery.Enabled = true
			settings.Recovery.Entries = []RecoveryEntry{{
				ID:     "session:s1",
				Kind:   "session",
				Title:  "Task 1",
				Status: "WAITING",
				NextAt: now.Add(5 * time.Minute).Format(time.RFC3339),
				Note:   "官方订阅会话最后一轮返回 429",
			}}
			changed, writeWaiting := planRecoveryUpsert(
				&settings, "session", "s1", "rev-1", "Task 1", "WAITING", "官方订阅会话最后一轮返回 429",
				"rev-1", state, now,
			)
			if !changed || writeWaiting {
				t.Fatalf("state=%s: expected entry reconciled without waiting rewrite, got changed=%v writeWaiting=%v", state, changed, writeWaiting)
			}
			entry := recoveryEntry(settings.Recovery.Entries, "session", "s1")
			if entry == nil || entry.Status != "UNKNOWN" || entry.NextAt != "" {
				t.Fatalf("state=%s: expected UNKNOWN entry with cleared NextAt, got %+v", state, entry)
			}
		}
	})

	t.Run("new revision after pending or unknown is allowed to enter waiting", func(t *testing.T) {
		for _, state := range []string{"pending", "unknown", "completed", "cancelled"} {
			settings := defaultAutomationSettings()
			settings.Recovery.Enabled = true
			settings.Recovery.Entries = []RecoveryEntry{{
				ID:     "session:s1",
				Kind:   "session",
				Title:  "Task 1",
				Status: "UNKNOWN",
				NextAt: "",
			}}
			changed, writeWaiting := planRecoveryUpsert(
				&settings, "session", "s1", "rev-2", "Task 1", "WAITING", "官方订阅会话最后一轮返回 429",
				"rev-1", state, now,
			)
			if !changed || !writeWaiting {
				t.Fatalf("prev=%s: expected new revision to transition to waiting, got changed=%v writeWaiting=%v", state, changed, writeWaiting)
			}
			entry := recoveryEntry(settings.Recovery.Entries, "session", "s1")
			if entry == nil || entry.Status != "WAITING" || entry.NextAt == "" {
				t.Fatalf("prev=%s: expected WAITING entry for new revision, got %+v", state, entry)
			}
		}
	})
}

func TestPlanManualWatchRecoveryPreventsDowngradeAndPreservesUserContracts(t *testing.T) {
	now := time.Date(2026, 12, 27, 1, 0, 0, 0, time.UTC)

	t.Run("duplicate manual watch cannot downgrade same-revision pending or unknown", func(t *testing.T) {
		for _, state := range []string{"pending", "unknown"} {
			settings := defaultAutomationSettings()
			settings.Recovery.Enabled = true
			settings.Recovery.Entries = []RecoveryEntry{{
				ID:     "session:s1",
				Kind:   "session",
				Title:  "Task 1",
				Status: "UNKNOWN",
				NextAt: "",
				Note:   "上一轮结果未知",
			}}
			_, writeWaiting := planManualWatchRecovery(
				&settings, "session", "s1", "rev-1", "Task 1", "WAITING", "官方会话最后一轮返回 429",
				"rev-1", state, now,
			)
			if writeWaiting {
				t.Fatalf("state=%s: manual watch must not downgrade intent to waiting", state)
			}
			entry := recoveryEntry(settings.Recovery.Entries, "session", "s1")
			if entry == nil || entry.Status != "UNKNOWN" || entry.NextAt != "" {
				t.Fatalf("state=%s: expected entry to stay UNKNOWN with empty NextAt, got %+v", state, entry)
			}
		}
	})

	t.Run("manual watch on missing entry with same-revision pending/unknown surfaces UNKNOWN without waiting", func(t *testing.T) {
		settings := defaultAutomationSettings()
		settings.Recovery.Enabled = true
		changed, writeWaiting := planManualWatchRecovery(
			&settings, "session", "s1", "rev-1", "Task 1", "WAITING", "官方会话最后一轮返回 429",
			"rev-1", "pending", now,
		)
		if !changed || writeWaiting {
			t.Fatalf("expected UNKNOWN entry without waiting intent, got changed=%v writeWaiting=%v", changed, writeWaiting)
		}
		entry := recoveryEntry(settings.Recovery.Entries, "session", "s1")
		if entry == nil || entry.Status != "UNKNOWN" || entry.NextAt != "" {
			t.Fatalf("expected UNKNOWN entry with empty NextAt, got %+v", entry)
		}
	})

	t.Run("manual watch on same-revision completed never downgrades to waiting", func(t *testing.T) {
		settings := defaultAutomationSettings()
		settings.Recovery.Entries = []RecoveryEntry{{
			ID:     "session:s1",
			Kind:   "session",
			Title:  "Task 1",
			Status: "WAITING",
			NextAt: now.Add(time.Minute).Format(time.RFC3339),
		}}
		changed, writeWaiting := planManualWatchRecovery(
			&settings, "session", "s1", "rev-1", "Task 1", "WAITING", "官方会话最后一轮返回 429",
			"rev-1", "completed", now,
		)
		if !changed || writeWaiting {
			t.Fatalf("expected stale waiting entry removed without waiting rewrite, got changed=%v writeWaiting=%v", changed, writeWaiting)
		}
		if len(settings.Recovery.Entries) != 0 {
			t.Fatalf("expected stale completed entry removed, got %+v", settings.Recovery.Entries)
		}
	})

	t.Run("duplicate manual watch on already-waiting entry is idempotent and preserves backoff", func(t *testing.T) {
		backoffAt := now.Add(2 * time.Hour).Format(time.RFC3339)
		settings := defaultAutomationSettings()
		settings.Recovery.Enabled = true
		settings.Recovery.Entries = []RecoveryEntry{{
			ID:     "session:s1",
			Kind:   "session",
			Title:  "Task 1",
			Status: "WAITING",
			NextAt: backoffAt,
			Note:   "官方额度尚未明确恢复",
		}}
		changed, writeWaiting := planManualWatchRecovery(
			&settings, "session", "s1", "rev-1", "Task 1", "WAITING", "官方会话最后一轮返回 429",
			"rev-1", "waiting", now,
		)
		if changed || writeWaiting {
			t.Fatalf("expected idempotent no-op for duplicate waiting watch, got changed=%v writeWaiting=%v", changed, writeWaiting)
		}
		if len(settings.Recovery.Entries) != 1 || settings.Recovery.Entries[0].NextAt != backoffAt {
			t.Fatalf("expected single entry with preserved backoff %q, got %+v", backoffAt, settings.Recovery.Entries)
		}
	})

	t.Run("explicit user re-watch after cancelled or definite failed is allowed", func(t *testing.T) {
		for _, prevState := range []string{"cancelled", "failed", "blocked"} {
			settings := defaultAutomationSettings()
			settings.Recovery.Enabled = true
			changed, writeWaiting := planManualWatchRecovery(
				&settings, "session", "s1", "rev-1", "Task 1", "WAITING", "官方会话最后一轮返回 429",
				"rev-1", prevState, now,
			)
			if !changed || !writeWaiting {
				t.Fatalf("prevState=%s: expected explicit re-watch to succeed, got changed=%v writeWaiting=%v", prevState, changed, writeWaiting)
			}
			entry := recoveryEntry(settings.Recovery.Entries, "session", "s1")
			if entry == nil || entry.Status != "WAITING" {
				t.Fatalf("prevState=%s: expected WAITING entry, got %+v", prevState, entry)
			}
		}
	})

	t.Run("manual watch on genuinely new revision after unknown is allowed", func(t *testing.T) {
		settings := defaultAutomationSettings()
		settings.Recovery.Enabled = true
		settings.Recovery.Entries = []RecoveryEntry{{
			ID:     "session:s1",
			Kind:   "session",
			Title:  "Task 1",
			Status: "UNKNOWN",
		}}
		changed, writeWaiting := planManualWatchRecovery(
			&settings, "session", "s1", "rev-2", "Task 1", "WAITING", "官方会话最后一轮返回 429",
			"rev-1", "unknown", now,
		)
		if !changed || !writeWaiting {
			t.Fatalf("expected new revision to reset to waiting, got changed=%v writeWaiting=%v", changed, writeWaiting)
		}
		entry := recoveryEntry(settings.Recovery.Entries, "session", "s1")
		if entry == nil || entry.Status != "WAITING" || entry.NextAt == "" {
			t.Fatalf("expected WAITING entry for rev-2, got %+v", entry)
		}
	})
}

func TestPlanUnwatchRecoveryPreservesUnconfirmedIntents(t *testing.T) {
	for _, state := range []string{"pending", "unknown", "completed"} {
		settings := defaultAutomationSettings()
		settings.Recovery.Entries = []RecoveryEntry{{ID: "session:s1", Kind: "session", Status: "UNKNOWN"}}
		removed, writeCancelled := planUnwatchRecovery(&settings, "session", "s1", state)
		if !removed {
			t.Fatalf("state=%s: expected entry removed on unwatch", state)
		}
		if writeCancelled {
			t.Fatalf("state=%s: unwatch must not overwrite %s intent with cancelled", state, state)
		}
		if len(settings.Recovery.Entries) != 0 {
			t.Fatalf("state=%s: expected empty entries after unwatch, got %+v", state, settings.Recovery.Entries)
		}
	}

	for _, state := range []string{"", "waiting", "failed", "blocked"} {
		settings := defaultAutomationSettings()
		settings.Recovery.Entries = []RecoveryEntry{{ID: "session:s1", Kind: "session", Status: "WAITING"}}
		removed, writeCancelled := planUnwatchRecovery(&settings, "session", "s1", state)
		if !removed || !writeCancelled {
			t.Fatalf("state=%s: expected entry removed and cancelled written, got removed=%v writeCancelled=%v", state, removed, writeCancelled)
		}
	}
}

func TestCanCommitRecoverySendGuardsStopAndSettingsRaces(t *testing.T) {
	base := defaultAutomationSettings()
	base.Recovery.Enabled = true
	base.Recovery.Entries = []RecoveryEntry{{ID: "session:s1", Kind: "session", Status: "WAITING"}}

	if !canCommitRecoverySend(base, "session", "s1", "rev-1", "rev-1", "waiting", nil) {
		t.Fatal("expected active waiting entry to be committable")
	}
	if !canCommitRecoverySend(base, "session", "s1", "rev-1", "rev-1", "failed", nil) {
		t.Fatal("expected definite failed entry to be committable for retry")
	}

	// Settings disabled mid-tick.
	disabled := base
	disabled.Recovery.Enabled = false
	if canCommitRecoverySend(disabled, "session", "s1", "rev-1", "rev-1", "waiting", nil) {
		t.Fatal("must not commit after recovery is disabled mid-tick")
	}

	// Entry unwatched mid-tick.
	unwatched := base
	unwatched.Recovery.Entries = nil
	if canCommitRecoverySend(unwatched, "session", "s1", "rev-1", "rev-1", "waiting", nil) {
		t.Fatal("must not commit after entry is unwatched mid-tick")
	}

	// Blocked/terminal/unconfirmed/cancelled intent states.
	for _, state := range []string{"pending", "unknown", "completed", "cancelled", "blocked"} {
		if canCommitRecoverySend(base, "session", "s1", "rev-1", "rev-1", state, nil) {
			t.Fatalf("must not commit when intent state is %q", state)
		}
	}

	// DB error must fail closed.
	if canCommitRecoverySend(base, "session", "s1", "rev-1", "", "", errors.New("db busy")) {
		t.Fatal("must fail closed when intent lookup fails")
	}

	// Concurrent revision change must block stale commit.
	if canCommitRecoverySend(base, "session", "s1", "rev-1", "rev-2", "waiting", nil) {
		t.Fatal("must not commit stale revision after newer intent revision recorded")
	}
}

func TestPlanContinueFallbackDecisionRespectsUnwatchAndDisable(t *testing.T) {
	base := defaultAutomationSettings()
	base.Recovery.Enabled = true
	base.Recovery.Entries = []RecoveryEntry{{ID: "session:s1", Kind: "session", Status: "WAITING"}}

	allow, state, _ := planContinueFallbackDecision(base, "session", "s1", "rev-1", "rev-1", "pending", nil)
	if !allow || state != "" {
		t.Fatalf("expected fallback allowed while enabled+watched+pending, got allow=%v state=%q", allow, state)
	}

	unwatched := base
	unwatched.Recovery.Entries = nil
	allow, state, _ = planContinueFallbackDecision(unwatched, "session", "s1", "rev-1", "rev-1", "pending", nil)
	if allow || state != "cancelled" {
		t.Fatalf("expected fallback blocked with cancelled state after unwatch, got allow=%v state=%q", allow, state)
	}

	disabled := base
	disabled.Recovery.Enabled = false
	allow, state, _ = planContinueFallbackDecision(disabled, "session", "s1", "rev-1", "rev-1", "pending", nil)
	if allow || state != "waiting" {
		t.Fatalf("expected fallback blocked with waiting state after disable, got allow=%v state=%q", allow, state)
	}

	allow, state, _ = planContinueFallbackDecision(base, "session", "s1", "rev-1", "rev-1", "unknown", nil)
	if allow || state != "" {
		t.Fatalf("expected fallback blocked without clobbering unknown intent, got allow=%v state=%q", allow, state)
	}
}

func TestPlanDefiniteRecoveryFailureDoesNotResurrectUnwatchedEntry(t *testing.T) {
	now := time.Date(2026, 12, 27, 1, 0, 0, 0, time.UTC)

	unwatched := defaultAutomationSettings()
	unwatched.Recovery.Enabled = true
	state, _, changed := planDefiniteRecoveryFailure(&unwatched, "session", "s1", "HTTP 429", now)
	if state != "cancelled" || changed || len(unwatched.Recovery.Entries) != 0 {
		t.Fatalf("expected cancelled without resurrecting unwatched entry, got state=%q changed=%v entries=%+v", state, changed, unwatched.Recovery.Entries)
	}

	watched := defaultAutomationSettings()
	watched.Recovery.Enabled = false
	watched.Recovery.Entries = []RecoveryEntry{{ID: "session:s1", Kind: "session", Status: "WAITING", NextAt: now.Format(time.RFC3339)}}
	state, _, changed = planDefiniteRecoveryFailure(&watched, "session", "s1", "HTTP 429", now)
	if state != "failed" || !changed {
		t.Fatalf("expected failed state with updated entry, got state=%q changed=%v", state, changed)
	}
	if watched.Recovery.Entries[0].Status != "ERROR" || watched.Recovery.Entries[0].NextAt != "" {
		t.Fatalf("expected ERROR entry with empty NextAt when recovery disabled, got %+v", watched.Recovery.Entries[0])
	}
}

func TestApplyRecoveryEntryUpdateProtectsUnknownAndDisabledState(t *testing.T) {
	now := time.Date(2026, 12, 27, 1, 0, 0, 0, time.UTC)
	nextAt := now.Add(time.Minute).Format(time.RFC3339)

	// Lagging tick must not overwrite UNKNOWN / pending / unknown back to WAITING.
	for _, state := range []string{"pending", "unknown", "completed", "cancelled"} {
		settings := defaultAutomationSettings()
		settings.Recovery.Enabled = true
		settings.Recovery.Entries = []RecoveryEntry{{ID: "session:s1", Kind: "session", Status: "UNKNOWN", NextAt: ""}}
		if applyRecoveryEntryUpdate(&settings, "session", "s1", "rev-1", "rev-1", state, nil, "WAITING", "稍后重试", nextAt) {
			t.Fatalf("state=%s: lagging tick must not overwrite entry back to WAITING", state)
		}
		if settings.Recovery.Entries[0].Status != "UNKNOWN" || settings.Recovery.Entries[0].NextAt != "" {
			t.Fatalf("state=%s: entry mutated unexpectedly: %+v", state, settings.Recovery.Entries[0])
		}
	}

	// Lagging tick must not repopulate NextAt when recovery was turned off.
	disabled := defaultAutomationSettings()
	disabled.Recovery.Enabled = false
	disabled.Recovery.Entries = []RecoveryEntry{{ID: "session:s1", Kind: "session", Status: "WAITING", NextAt: ""}}
	if !applyRecoveryEntryUpdate(&disabled, "session", "s1", "rev-1", "rev-1", "waiting", nil, "PAUSED", "会话运行中", nextAt) {
		t.Fatal("expected PAUSED update to apply")
	}
	if disabled.Recovery.Entries[0].Status != "PAUSED" || disabled.Recovery.Entries[0].NextAt != "" {
		t.Fatalf("expected PAUSED with empty NextAt when disabled, got %+v", disabled.Recovery.Entries[0])
	}
}
