package desktop

import (
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"slices"
	"sort"
	"strconv"
	"strings"
	"time"

	"enhancedkimi/internal/storage"
)

type managedUsageWindow struct {
	UsedRatio *float64 `json:"usedRatio"`
	ResetAt   string   `json:"resetAt"`
}

type managedUsage struct {
	Kind    string `json:"kind"`
	Message string `json:"message"`
	Status  int    `json:"status"`
	Quota   *struct {
		Usages map[string]managedUsageWindow `json:"usages"`
	} `json:"quota"`
}

type plannerRecoveryThread struct {
	ID       string `json:"id"`
	Title    string `json:"title"`
	Model    string `json:"model"`
	Status   string `json:"status"`
	Revision uint64 `json:"revision"`
}

func parseManagedUsage(raw json.RawMessage) (managedUsage, error) {
	var usage managedUsage
	if err := json.Unmarshal(raw, &usage); err != nil {
		return usage, errors.New("官方额度响应格式无效")
	}
	if usage.Quota != nil {
		usage.Quota.Usages = normalizedOAuthWindows(usage.Quota.Usages)
	}
	return usage, nil
}

func managedQuotaAvailability(usage managedUsage, now time.Time) (bool, time.Time, bool) {
	if usage.Kind != "ok" || usage.Quota == nil || len(usage.Quota.Usages) == 0 {
		return false, time.Time{}, false
	}
	known := false
	available := true
	var next time.Time
	for _, window := range usage.Quota.Usages {
		if window.UsedRatio == nil {
			// Unknown window ratio fails closed.
			return false, time.Time{}, false
		}
		var reset time.Time
		if strings.TrimSpace(window.ResetAt) != "" {
			parsed, err := time.Parse(time.RFC3339, strings.TrimSpace(window.ResetAt))
			if err != nil || !now.Before(parsed) {
				// Expired or invalid reset_at cannot synthesize 100% locally; requires live refresh.
				return false, time.Time{}, false
			}
			reset = parsed
		}
		known = true
		if *window.UsedRatio < 1 {
			continue
		}
		available = false
		// A single account must clear every exhausted window before retrying.
		if reset.After(next) {
			next = reset
		}
	}
	return available && known, next, known
}

func (s *NativeService) currentPlanner() PlannerActions {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.planner
}

func plannerRecoveryThreads(ctx context.Context, planner PlannerActions) ([]plannerRecoveryThread, error) {
	if planner == nil {
		return []plannerRecoveryThread{}, nil
	}
	value, err := planner.PlannerThreads(ctx)
	if err != nil {
		return nil, err
	}
	raw, err := json.Marshal(value)
	if err != nil {
		return nil, err
	}
	threads := []plannerRecoveryThread{}
	if err = json.Unmarshal(raw, &threads); err != nil {
		return nil, errors.New("规划线程响应格式无效")
	}
	return threads, nil
}

func recoveryEntryID(kind, id string) string  { return kind + ":" + id }
func recoveryIntentID(kind, id string) string { return "recovery:" + kind + ":" + id }

func recoveryEntry(entries []RecoveryEntry, kind, id string) *RecoveryEntry {
	for index := range entries {
		if entries[index].ID == recoveryEntryID(kind, id) {
			return &entries[index]
		}
	}
	return nil
}

func saveRecoveryIntent(ctx context.Context, s *NativeService, kind, id, model, revision, state, note string, now time.Time) error {
	return saveRecoveryIntentWithGuard(ctx, s, kind, id, model, revision, state, "", automationIntentReceipt{
		Origin:    "recovery",
		State:     state,
		Note:      note,
		UpdatedAt: storage.SortableTime(now),
	}, now)
}

func saveRecoveryIntentWithGuard(ctx context.Context, s *NativeService, kind, id, model, revision, state, guardJSON string, patch automationIntentReceipt, now time.Time) error {
	if s.db == nil {
		return nil
	}
	intentID := recoveryIntentID(kind, id)
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	var existingResult, existingGuard string
	scanErr := tx.QueryRowContext(ctx, `SELECT result,guard_json FROM automation_intents WHERE id=?`, intentID).Scan(&existingResult, &existingGuard)
	if scanErr != nil && !errors.Is(scanErr, sql.ErrNoRows) {
		_ = tx.Rollback()
		return scanErr
	}
	mergedResult := mergeAutomationReceipt(existingResult, patch)
	finalGuard := existingGuard
	if strings.TrimSpace(guardJSON) != "" {
		finalGuard = guardJSON
	}
	nowText := storage.SortableTime(now)
	if _, err := tx.ExecContext(ctx, `INSERT INTO automation_intents(id,kind,host_id,session_id,model_id,context_revision,state,created_at,updated_at,result,guard_json) VALUES(?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET model_id=excluded.model_id,context_revision=excluded.context_revision,state=excluded.state,updated_at=excluded.updated_at,result=excluded.result,guard_json=excluded.guard_json`,
		intentID, "recovery", kind, id, model, revision, state, nowText, nowText, mergedResult, finalGuard); err != nil {
		_ = tx.Rollback()
		return err
	}
	return tx.Commit()
}

func recoveryIntentBlocksDowngrade(intentRevision, intentState, revision string) bool {
	if intentRevision == "" || intentRevision != revision {
		return false
	}
	switch intentState {
	case "pending", "unknown", "completed":
		return true
	default:
		return false
	}
}

func recoveryIntentBlocksCommit(intentRevision, intentState, revision string) bool {
	if intentRevision == "" || intentRevision != revision {
		return false
	}
	switch intentState {
	case "pending", "unknown", "completed", "cancelled", "blocked":
		return true
	default:
		return false
	}
}

func recoveryIntentPreservedOnCancel(intentState string) bool {
	switch intentState {
	case "pending", "unknown", "completed":
		return true
	default:
		return false
	}
}

func recoveryUnconfirmedNote(kind, intentState string) string {
	if kind == "planner" {
		if intentState == "pending" {
			return "上一轮规划重试结果尚未确认，为避免重复提交已暂停自动重试，请查看原任务进度，状态未变化时不会自动重试"
		}
		return "核心重启后无法确认旧重试结果，请查看原任务进度，状态未变化时不会自动重试"
	}
	if intentState == "pending" {
		return "上一轮续跑请求结果尚未确认，为避免重复发送已暂停自动续跑，请查看原任务进度，状态未变化时不会自动重试"
	}
	return "核心重启后无法确认旧续跑结果，请查看原任务进度，状态未变化时不会自动重试"
}

func loadRecoveryIntentState(ctx context.Context, s *NativeService, kind, id string) (string, string, bool, error) {
	if s.db == nil {
		return "", "", false, nil
	}
	var revision, state string
	err := s.db.QueryRowContext(ctx, `SELECT context_revision,state FROM automation_intents WHERE id=?`, recoveryIntentID(kind, id)).Scan(&revision, &state)
	if errors.Is(err, sql.ErrNoRows) {
		return "", "", false, nil
	}
	if err != nil {
		return "", "", false, err
	}
	return revision, state, true, nil
}

func planRecoveryUpsert(settings *AutomationSettings, kind, id, revision, title, status, note, intentRevision, intentState string, now time.Time) (bool, bool) {
	entryID := recoveryEntryID(kind, id)
	entry := recoveryEntry(settings.Recovery.Entries, kind, id)
	nextAt := now.Add(time.Duration(settings.Recovery.IntervalSeconds) * time.Second).UTC().Format(time.RFC3339)
	if entry == nil {
		if recoveryIntentBlocksDowngrade(intentRevision, intentState, revision) {
			return false, false
		}
		if status == "WAITING" && intentRevision == revision && intentState == "cancelled" {
			return false, false
		}
		settings.Recovery.Entries = append(settings.Recovery.Entries, RecoveryEntry{ID: entryID, Kind: kind, Title: title, Status: status, NextAt: nextAt, Note: note})
		return true, true
	}
	if intentRevision != revision {
		entry.Title = title
		entry.Status = status
		entry.Note = note
		entry.NextAt = nextAt
		return true, true
	}
	if intentState == "pending" || intentState == "unknown" {
		entryNote := entry.Note
		if entry.Status != "UNKNOWN" || strings.TrimSpace(entryNote) == "" {
			entryNote = recoveryUnconfirmedNote(kind, intentState)
		}
		return setRecoveryState(entry, "UNKNOWN", entryNote, ""), false
	}
	if status == "WAITING" && (intentState == "completed" || intentState == "cancelled") {
		var removed bool
		settings.Recovery.Entries, removed = removeRecovery(settings.Recovery.Entries, kind, id)
		return removed, false
	}
	return false, false
}

func planManualWatchRecovery(settings *AutomationSettings, kind, id, revision, title, status, note, intentRevision, intentState string, now time.Time) (bool, bool) {
	entry := recoveryEntry(settings.Recovery.Entries, kind, id)
	nextAt := now.Add(time.Duration(settings.Recovery.IntervalSeconds) * time.Second).UTC().Format(time.RFC3339)
	switch {
	case intentRevision == revision && (intentState == "pending" || intentState == "unknown"):
		unconfirmedNote := recoveryUnconfirmedNote(kind, intentState)
		if entry == nil {
			settings.Recovery.Entries = append(settings.Recovery.Entries, RecoveryEntry{
				ID:     recoveryEntryID(kind, id),
				Kind:   kind,
				Title:  title,
				Status: "UNKNOWN",
				NextAt: "",
				Note:   unconfirmedNote,
			})
			return true, false
		}
		entryNote := entry.Note
		if entry.Status != "UNKNOWN" || strings.TrimSpace(entryNote) == "" {
			entryNote = unconfirmedNote
		}
		changed := false
		if entry.Title != title {
			entry.Title = title
			changed = true
		}
		if setRecoveryState(entry, "UNKNOWN", entryNote, "") {
			changed = true
		}
		return changed, false
	case intentRevision == revision && intentState == "completed":
		if status == "WAITING" {
			var removed bool
			settings.Recovery.Entries, removed = removeRecovery(settings.Recovery.Entries, kind, id)
			return removed, false
		}
		if entry == nil {
			settings.Recovery.Entries = append(settings.Recovery.Entries, RecoveryEntry{
				ID:     recoveryEntryID(kind, id),
				Kind:   kind,
				Title:  title,
				Status: status,
				NextAt: nextAt,
				Note:   note,
			})
			return true, false
		}
		changed := false
		if entry.Title != title {
			entry.Title = title
			changed = true
		}
		entryNextAt := entry.NextAt
		if entryNextAt == "" {
			entryNextAt = nextAt
		}
		if setRecoveryState(entry, status, note, entryNextAt) {
			changed = true
		}
		return changed, false
	case intentRevision == revision && entry != nil && intentState == "waiting":
		changed := false
		if entry.Title != title {
			entry.Title = title
			changed = true
		}
		if entry.Status == "WATCHING" && status == "WAITING" {
			entryNextAt := entry.NextAt
			if entryNextAt == "" {
				entryNextAt = nextAt
			}
			if setRecoveryState(entry, status, note, entryNextAt) {
				changed = true
			}
		} else if entry.Status == "ERROR" || entry.Status == "BLOCKED" {
			if setRecoveryState(entry, status, note, nextAt) {
				changed = true
			}
		}
		return changed, false
	default:
		if entry == nil {
			settings.Recovery.Entries = append(settings.Recovery.Entries, RecoveryEntry{
				ID:     recoveryEntryID(kind, id),
				Kind:   kind,
				Title:  title,
				Status: status,
				NextAt: nextAt,
				Note:   note,
			})
		} else {
			entry.Title, entry.Status, entry.Note = title, status, note
			entry.NextAt = nextAt
		}
		return true, true
	}
}

func planUnwatchRecovery(settings *AutomationSettings, kind, id, intentState string) (bool, bool) {
	var removed bool
	settings.Recovery.Entries, removed = removeRecovery(settings.Recovery.Entries, kind, id)
	if !removed {
		return false, false
	}
	return true, !recoveryIntentPreservedOnCancel(intentState)
}

func canCommitRecoverySend(settings AutomationSettings, kind, id, revision, intentRevision, intentState string, intentErr error) bool {
	if !settings.Recovery.Enabled || recoveryEntry(settings.Recovery.Entries, kind, id) == nil || intentErr != nil {
		return false
	}
	if recoveryIntentBlocksCommit(intentRevision, intentState, revision) {
		return false
	}
	if intentRevision != "" && intentRevision != revision {
		return false
	}
	return true
}

func planContinueFallbackDecision(settings AutomationSettings, kind, id, revision, intentRevision, intentState string, intentErr error) (bool, string, string) {
	if intentErr != nil || intentRevision != revision || intentState != "pending" {
		return false, "", ""
	}
	if recoveryEntry(settings.Recovery.Entries, kind, id) == nil {
		return false, "cancelled", "降级发送前用户已停止监听，已取消自动续跑"
	}
	if !settings.Recovery.Enabled {
		return false, "waiting", "降级发送前自动恢复已关闭，已暂停续跑"
	}
	return true, "", ""
}

func planDefiniteRecoveryFailure(settings *AutomationSettings, kind, id, errMsg string, now time.Time) (string, string, bool) {
	entry := recoveryEntry(settings.Recovery.Entries, kind, id)
	if entry == nil {
		return "cancelled", "用户已停止监听且上一轮恢复请求未被接受：" + errMsg, false
	}
	nextAt := ""
	if settings.Recovery.Enabled {
		nextAt = now.Add(time.Duration(settings.Recovery.IntervalSeconds) * time.Second).UTC().Format(time.RFC3339)
	}
	return "failed", errMsg, setRecoveryState(entry, "ERROR", errMsg, nextAt)
}

func applyRecoveryEntryUpdate(settings *AutomationSettings, kind, id, revision, intentRevision, intentState string, intentErr error, status, note, nextAt string) bool {
	entry := recoveryEntry(settings.Recovery.Entries, kind, id)
	if entry == nil {
		return false
	}
	if status != "UNKNOWN" {
		if intentErr != nil || recoveryIntentBlocksCommit(intentRevision, intentState, revision) {
			return false
		}
		if !settings.Recovery.Enabled {
			nextAt = ""
		}
	}
	return setRecoveryState(entry, status, note, nextAt)
}

func upsertRecovery(ctx context.Context, s *NativeService, settings *AutomationSettings, kind, id, model, revision, title, status, note string, now time.Time) (bool, error) {
	intentRevision, intentState, _, err := loadRecoveryIntentState(ctx, s, kind, id)
	if err != nil {
		return false, err
	}
	entryChanged, writeWaiting := planRecoveryUpsert(settings, kind, id, revision, title, status, note, intentRevision, intentState, now)
	if writeWaiting {
		if err := saveRecoveryIntent(ctx, s, kind, id, model, revision, "waiting", note, now); err != nil {
			return false, err
		}
	}
	return entryChanged, nil
}

func removeRecovery(entries []RecoveryEntry, kind, id string) ([]RecoveryEntry, bool) {
	for index := range entries {
		if entries[index].ID == recoveryEntryID(kind, id) {
			return append(entries[:index], entries[index+1:]...), true
		}
	}
	return entries, false
}

func (s *NativeService) watchRecovery(ctx context.Context, input map[string]any) (RecoverySettings, error) {
	id, kind := stringInput(input, "id"), stringInput(input, "kind")
	if kind == "" {
		kind = "session"
	}
	if id == "" || kind != "session" && kind != "planner" {
		return RecoverySettings{}, errors.New("请选择有效的原生会话或规划线程")
	}
	now := time.Now().UTC()
	title, revision, model, status, note := id, "", "", "WATCHING", "已监听；只有明确的额度错误才会进入恢复等待"
	if kind == "planner" {
		planner := s.currentPlanner()
		if planner == nil {
			return RecoverySettings{}, errors.New("规划模块尚未启用")
		}
		value, actionErr := planner.PlannerAction(ctx, "planner.get", []byte(fmt.Sprintf(`{"id":%q}`, id)))
		if actionErr != nil {
			return RecoverySettings{}, actionErr
		}
		raw, _ := json.Marshal(value)
		var thread plannerRecoveryThread
		if json.Unmarshal(raw, &thread) != nil {
			return RecoverySettings{}, errors.New("规划线程响应格式无效")
		}
		title, model, revision = thread.Title, thread.Model, strconv.FormatUint(thread.Revision, 10)
		if thread.Status == "quota" {
			status, note = "WAITING", "规划线程因限流或额度不足暂停"
		}
	} else {
		view, viewErr := s.sessionView(ctx, id)
		if viewErr != nil {
			return RecoverySettings{}, viewErr
		}
		title = view.Session.Title
		snapshot, _ := s.automationSnapshot(id)
		revision = contextRevision(snapshot)
		if snapshot.quota {
			status, note = "WAITING", "官方会话最后一轮返回 429"
		}
	}
	s.automationMu.Lock()
	settings, err := s.automationSettings(ctx)
	if err != nil {
		s.automationMu.Unlock()
		return settings.Recovery, err
	}
	intentRevision, intentState, _, err := loadRecoveryIntentState(ctx, s, kind, id)
	if err != nil {
		s.automationMu.Unlock()
		return settings.Recovery, err
	}
	settingsChanged, writeWaiting := planManualWatchRecovery(&settings, kind, id, revision, title, status, note, intentRevision, intentState, now)
	if writeWaiting {
		if err = saveRecoveryIntent(ctx, s, kind, id, model, revision, "waiting", note, now); err != nil {
			s.automationMu.Unlock()
			return settings.Recovery, err
		}
	}
	if settingsChanged {
		if err = s.storeAutomationSettings(ctx, settings); err != nil {
			s.automationMu.Unlock()
			return settings.Recovery, err
		}
	}
	s.automationMu.Unlock()
	if settingsChanged {
		s.publishAutomationSettings(settings)
	}
	return settings.Recovery, nil
}

func (s *NativeService) unwatchRecovery(ctx context.Context, input map[string]any) (RecoverySettings, error) {
	id, kind := stringInput(input, "id"), stringInput(input, "kind")
	if kind == "" {
		kind = "session"
	}
	if id == "" || kind != "session" && kind != "planner" {
		return RecoverySettings{}, errors.New("请选择有效的原生会话或规划线程")
	}
	s.automationMu.Lock()
	settings, err := s.automationSettings(ctx)
	if err != nil {
		s.automationMu.Unlock()
		return settings.Recovery, err
	}
	revision, intentState, _, err := loadRecoveryIntentState(ctx, s, kind, id)
	if err != nil {
		s.automationMu.Unlock()
		return settings.Recovery, err
	}
	removed, writeCancelled := planUnwatchRecovery(&settings, kind, id, intentState)
	if !removed {
		s.automationMu.Unlock()
		return settings.Recovery, nil
	}
	now := time.Now().UTC()
	if writeCancelled {
		if err = saveRecoveryIntent(ctx, s, kind, id, "", revision, "cancelled", "用户已停止监听当前额度状态", now); err != nil {
			s.automationMu.Unlock()
			return settings.Recovery, err
		}
	}
	if err = s.storeAutomationSettings(ctx, settings); err != nil {
		s.automationMu.Unlock()
		return settings.Recovery, err
	}
	s.automationMu.Unlock()
	s.publishAutomationSettings(settings)
	return settings.Recovery, nil
}

func (s *NativeService) cachedOfficialConfigSnapshot() map[string]any {
	s.idleMu.Lock()
	defer s.idleMu.Unlock()
	return s.idleConfigCache
}

func (s *NativeService) rateLimitedSessions() []RateLimitedSession {
	ids := s.automationSessionIDs()
	sort.Strings(ids)
	cfg := s.cachedOfficialConfigSnapshot()
	out := make([]RateLimitedSession, 0)
	for _, id := range ids {
		snap, ok := s.automationSnapshot(id)
		if !ok || !snap.quota || snap.session.Archived {
			continue
		}
		attr := s.classifySessionRateLimit(context.Background(), snap, cfg)
		if attr.FailureClass == "keepalive_probe" || attr.ProviderType != ProviderTypeSubscription {
			continue
		}
		attrCopy := attr
		out = append(out, RateLimitedSession{
			SessionID:       id,
			Title:           snap.session.Title,
			TurnID:          snap.quotaTurnID,
			ContextRevision: contextRevision(snap),
			DetectedAt:      snap.quotaDetectedAt,
			Status:          "WAITING",
			Note:            "官方订阅会话最后一轮返回 429",
			Attribution:     &attrCopy,
		})
	}
	return out
}

func (s *NativeService) enrichRecoverySettings(rec RecoverySettings) RecoverySettings {
	entries := make([]RecoveryEntry, len(rec.Entries))
	copy(entries, rec.Entries)
	for i := range entries {
		if entries[i].Kind != "session" {
			continue
		}
		sid := strings.TrimPrefix(entries[i].ID, "session:")
		if snap, ok := s.automationSnapshot(sid); ok && snap.quota {
			entries[i].TurnID = snap.quotaTurnID
			entries[i].ContextRevision = contextRevision(snap)
			entries[i].DetectedAt = snap.quotaDetectedAt
		}
	}
	rec.Entries = entries
	rec.RateLimitedSessions = s.rateLimitedSessions()
	if s.db != nil && (len(rec.RateLimitedSessions) > 0 || len(rec.Entries) > 0) {
		if rows, err := s.loadAccountRows(context.Background()); err == nil && len(rows) > 0 {
			accounts := make([]AccountSummary, 0, len(rows))
			rowsByID := make(map[string]accountRow, len(rows))
			for _, row := range rows {
				accounts = append(accounts, s.accountRowToSummary(context.Background(), row, ""))
				rowsByID[row.ID] = row
			}
			sel := s.selectRelayAccount(context.Background(), accounts, rowsByID, relaySelectionRequest{
				Trigger: "quota_exhausted",
				Now:     time.Now().UTC(),
			})
			if sel.WaitTarget != nil && sel.WaitTarget.Known && sel.WaitTarget.WaitUntil != "" {
				for i := range rec.RateLimitedSessions {
					if rec.RateLimitedSessions[i].Attribution != nil && rec.RateLimitedSessions[i].Attribution.RetryAfter == "" {
						rec.RateLimitedSessions[i].Attribution.RetryAfter = sel.WaitTarget.WaitUntil
					}
				}
				for i := range rec.Entries {
					if rec.Entries[i].Status == "WAITING" && rec.Entries[i].NextAt == "" {
						rec.Entries[i].NextAt = sel.WaitTarget.WaitUntil
					}
				}
			}
		}
	}
	return rec
}

// recoveryDiscoveryState tracks the sweep currently running. startedAt lets a
// force request that arrived mid-sweep tell whether the running sweep already
// covers it; done wakes waiters the sweep finishes.
type recoveryDiscoveryState struct {
	startedAt time.Time
	done      chan struct{}
	succeeded bool
}

// recoveryDiscoveryTTL bounds how often recovery.get sweeps the official session
// list, so a page left open cannot poll it continuously.
const recoveryDiscoveryTTL = 30 * time.Second

// recoveryDiscoveryCap caps how many recently updated sessions one sweep fetches
// in detail, keeping the cold-start cost bounded on large session lists.
const recoveryDiscoveryCap = 20

func (s *NativeService) recoveryView(ctx context.Context, force bool) (RecoverySettings, error) {
	settings, err := s.automationSettings(ctx)
	if err != nil {
		return settings.Recovery, err
	}
	// force=true is the read-only "sweep now" switch: it bypasses the 30s
	// discovery TTL so a user-facing refresh sees brand-new 429s immediately.
	// Nothing here enables or continues anything.
	s.waitForRateLimitedDiscovery(ctx, force)
	if s.kap != nil {
		_ = s.cachedOfficialConfig(ctx, time.Now().UTC())
	}
	return s.enrichRecoverySettings(settings.Recovery), nil
}

// waitForRateLimitedDiscovery runs or joins the 429 discovery sweep. A
// non-forced call is throttled by the TTL and returns immediately when a sweep
// is running. A forced call waits for an in-flight sweep and, when that sweep
// started before the request arrived, merges itself into one follow-up sweep
// instead of leaving the caller with a list that predates its request.
// Every path stays read-only: nothing is enabled, nothing is continued.
func (s *NativeService) waitForRateLimitedDiscovery(ctx context.Context, force bool) {
	reqAt := time.Now()
	for {
		s.mu.Lock()
		running := s.recoveryDiscovery
		if !force && (running != nil || time.Since(s.recoveryDiscoveryAt) < recoveryDiscoveryTTL) {
			s.mu.Unlock()
			return
		}
		if force && running == nil && !s.recoveryDiscoveryLastStartedAt.Before(reqAt) {
			s.mu.Unlock()
			return
		}
		if running != nil {
			s.mu.Unlock()
			select {
			case <-running.done:
			case <-ctx.Done():
				return
			}
			s.mu.Lock()
			if s.recoveryDiscovery == running {
				s.recoveryDiscovery = nil
			}
			covered := (running.succeeded && !running.startedAt.Before(reqAt)) || !s.recoveryDiscoveryLastStartedAt.Before(reqAt)
			s.mu.Unlock()
			if covered {
				return
			}
			continue
		}
		state := &recoveryDiscoveryState{startedAt: time.Now(), done: make(chan struct{})}
		s.recoveryDiscovery = state
		s.mu.Unlock()
		s.runRateLimitedDiscovery(ctx, state)
		return
	}
}

// discoverRateLimitedSessions is the read-only discovery entry other callers
// (recoveryCheck, keepalive) use; the scheduling semantics live in
// waitForRateLimitedDiscovery.
func (s *NativeService) discoverRateLimitedSessions(ctx context.Context, force bool) {
	s.waitForRateLimitedDiscovery(ctx, force)
}

// runRateLimitedDiscovery executes one sweep and releases its state, waking
// every waiter joined on it.
func (s *NativeService) runRateLimitedDiscovery(ctx context.Context, state *recoveryDiscoveryState) {
	succeeded := false
	defer func() {
		s.mu.Lock()
		state.succeeded = succeeded
		if s.recoveryDiscovery == state {
			s.recoveryDiscovery = nil
		}
		if succeeded {
			if state.startedAt.After(s.recoveryDiscoveryLastStartedAt) {
				s.recoveryDiscoveryLastStartedAt = state.startedAt
			}
			s.recoveryDiscoveryAt = time.Now()
		}
		close(state.done)
		s.mu.Unlock()
	}()

	if s.kap != nil {
		_ = s.cachedOfficialConfig(ctx, time.Now().UTC())
	}
	sessions, err := s.kap.Sessions(ctx)
	if err != nil {
		return
	}
	sort.Slice(sessions, func(i, j int) bool {
		return sessions[i].UpdatedAt > sessions[j].UpdatedAt
	})
	discovered := 0
	hadDetailFailure := false
	for _, session := range sessions {
		if discovered >= recoveryDiscoveryCap {
			break
		}
		if session.Archived || session.Busy || session.MainTurnActive || (session.PendingInteraction != "" && session.PendingInteraction != "none") {
			continue
		}
		s.mu.Lock()
		cached, cachedExists := s.cache[session.ID]
		mySeq := s.beginSessionReadLocked(session.ID)
		s.mu.Unlock()
		if cachedExists {
			// A session an active live subscription feeds needs no cold read:
			// its cache is fresher than any list answer. Without one, an
			// UpdatedAt that differs from the cached copy (or a cache written
			// before the session had any UpdatedAt) is worth a bounded refresh.
			cachedUpdatedAt := cached.session.UpdatedAt
			if s.WatchActive("session", session.ID, "", "") || cachedUpdatedAt != "" && cachedUpdatedAt == session.UpdatedAt {
				s.endSessionRead(session.ID)
				continue
			}
		}
		discovered++
		prevRevision := cached.revision
		loaded, readErr := s.readSession(ctx, session.ID)
		if readErr != nil {
			s.endSessionRead(session.ID)
			hadDetailFailure = true
			continue
		}
		s.mu.Lock()
		cur, nowExists := s.cache[session.ID]
		stale := coldReadStale(cachedExists, prevRevision, cur, nowExists) || s.sessionViewSeq[session.ID] > mySeq
		if !stale {
			s.storeSessionViewSeqLocked(session.ID, mySeq)
			s.mergeColdSession(&loaded, cur, false)
			loaded.turns = s.filterRemovedTurnsLocked(session.ID, loaded.turns)
			loaded.revision = prevRevision + 1
			if loaded.session.UpdatedAt != cur.session.UpdatedAt || loaded.lastActivity.IsZero() {
				loaded.lastActivity = sessionActivityTime(loaded.session, time.Now().UTC())
			}
			loaded.lastAccess = time.Now().UTC()
			reduceSessionState(&loaded)
			s.cache[session.ID] = loaded
		}
		s.mu.Unlock()
		s.endSessionRead(session.ID)
		if !stale {
			s.publishRateLimitedEvent(session.ID)
		}
	}
	succeeded = ctx.Err() == nil && !hadDetailFailure
}

// coldReadStale reports whether a finished cold read must be discarded because
// the cache changed while the read was in flight: a live frame bumped the
// revision, or an entry appeared under a key that was empty before. Either way
// the cold copy would regress or duplicate newer state.
func coldReadStale(cachedExists bool, prevRevision uint64, cur cachedSession, nowExists bool) bool {
	if cachedExists {
		return !nowExists || cur.revision != prevRevision
	}
	return nowExists
}

// publishRateLimitedEvent emits recovery.rate_limited for a session that just
// turned out to be rate limited, including one only just discovered: the live
// frame path and the discovery path share this so an uncached session never
// stays invisible to recovery listeners.
func (s *NativeService) publishRateLimitedEvent(sessionID string) {
	snap, ok := s.automationSnapshot(sessionID)
	if !ok || !snap.quota || snap.session.Archived {
		return
	}
	attr := s.classifySessionRateLimit(context.Background(), snap, s.cachedOfficialConfigSnapshot())
	if attr.FailureClass == "keepalive_probe" || attr.ProviderType != ProviderTypeSubscription {
		return
	}
	eventID, at := newEventIdentity()
	s.bus.Publish("recovery", map[string]any{
		"type":            "recovery.rate_limited",
		"sessionId":       sessionID,
		"title":           snap.session.Title,
		"turnId":          snap.quotaTurnID,
		"contextRevision": contextRevision(snap),
		"detectedAt":      snap.quotaDetectedAt,
		"attribution":     attr,
		"eventId":         eventID,
		"at":              at,
	})
}

func (s *NativeService) continueSession(ctx context.Context, input map[string]any) (any, error) {
	// Hold switchMu read lock across the verification-and-submit sequence so
	// executeAccountSwitch (exclusive Lock) cannot mutate the active provider/token
	// mid-flight while allowing concurrent session operations. Strict lock order:
	// switchMu -> accountMu -> automationMu. Never acquire automationCommitWG here.
	s.switchMu.RLock()
	defer s.switchMu.RUnlock()
	return s.continueSessionLocked(ctx, input)
}

func (s *NativeService) continueSessionLocked(ctx context.Context, input map[string]any) (any, error) {
	id := strings.TrimSpace(stringInput(input, "id"))
	if id == "" {
		return nil, errors.New("缺少会话 ID")
	}
	expectedAccountID := strings.TrimSpace(stringInput(input, "expectedAccountId"))
	expectedUserID := strings.TrimSpace(stringInput(input, "expectedAccountUserId"))
	expectedRevision := strings.TrimSpace(stringInput(input, "expectedContextRevision"))
	expectedTurnID := strings.TrimSpace(stringInput(input, "expectedTurnId"))
	expectedEpoch := intInput(input, "expectedBindingEpoch", 0)
	if expectedEpoch <= 0 {
		expectedEpoch = intInput(input, "bindingEpoch", 0)
	}

	if s.isSafe() {
		return nil, errors.New("安全模式下不执行会话续跑")
	}
	if s.isAutomationPausedForSwitch() {
		return nil, errors.New("账号切换仍在进行中，请稍候再续跑")
	}

	if expectedAccountID != "" || expectedUserID != "" {
		accState, err := s.accountsList(ctx, nil)
		if err != nil {
			return nil, fmt.Errorf("核对当前登录账号失败：%w", err)
		}
		if accState.PendingSwitch != nil {
			return nil, errors.New("账号切换仍在进行中，请稍候再续跑")
		}
		currentUserID := ""
		if accState.CurrentProfile != nil {
			currentUserID = accState.CurrentProfile.UserID
		}
		currentAccountID := accState.CurrentAccountID
		if currentAccountID == "" && currentUserID != "" {
			for _, acc := range accState.Accounts {
				if acc.UserID == currentUserID {
					currentAccountID = acc.ID
					break
				}
			}
		}
		if expectedAccountID != "" && currentAccountID != expectedAccountID {
			return nil, errors.New("当前登录账号已变化，与确认接力的目标账号不一致，已中止续跑")
		}
		if expectedUserID != "" && currentUserID != expectedUserID {
			return nil, errors.New("当前登录账号已变化，与确认接力的目标账号不一致，已中止续跑")
		}
	}

	now := time.Now().UTC()
	cfg := s.cachedOfficialConfig(ctx, now)
	liveBinding, _, bindingErr := s.resolveLivePrincipalBinding(ctx)
	if expectedEpoch > 0 {
		if bindingErr != nil || liveBinding.BindingEpoch != uint64(expectedEpoch) {
			return nil, &NativeError{
				Code:    "CONFIRMATION_STALE",
				Message: "账号绑定周期已变化，请刷新后再试",
				Status:  http.StatusConflict,
			}
		}
	}

	snap, exists, err := s.refreshAutomationSnapshot(ctx, id, now)
	if err != nil {
		return nil, err
	}
	if !exists {
		if _, viewErr := s.sessionView(ctx, id); viewErr == nil {
			snap, exists = s.automationSnapshot(id)
		}
	}
	if !exists || snap.session.Archived {
		return map[string]any{"continued": false, "alreadyAdvanced": true, "reason": "session_missing"}, nil
	}
	if !snap.goalKnown {
		if _, viewErr := s.sessionView(ctx, id); viewErr == nil {
			if refreshed, ok := s.automationSnapshot(id); ok {
				snap = refreshed
			}
		}
	}
	if goalAutomationBlocked(snap) {
		if !snap.goalKnown {
			return nil, errors.New("Goal 状态不可用，无法确认硬预算，已拒绝续跑")
		}
		return nil, errors.New("Goal 已停止或达到硬预算，已拒绝续跑")
	}

	// Physical tail-turn verification: ensure the actual last turn in session turns
	// is a failed business 429 (not a keepalive_probe, not an older/completed turn).
	var tailTurns []NativeTurn
	var turnsKnown bool
	s.mu.Lock()
	if cur, ok := s.cache[id]; ok {
		tailTurns = slices.Clone(cur.turns)
		turnsKnown = cur.turnsKnown
	}
	s.mu.Unlock()
	if !turnsKnown && s.kap != nil {
		if _, viewErr := s.sessionView(ctx, id); viewErr == nil {
			s.mu.Lock()
			if cur, ok := s.cache[id]; ok {
				tailTurns = slices.Clone(cur.turns)
				turnsKnown = cur.turnsKnown
			}
			s.mu.Unlock()
			if refreshed, ok := s.automationSnapshot(id); ok {
				snap = refreshed
			}
		}
	}
	revision := contextRevision(snap)
	if snap.probe429 {
		return nil, errors.New("保活探针触发的 429 禁止自动或接力续跑")
	}
	if len(tailTurns) == 0 {
		return map[string]any{
			"continued":       false,
			"alreadyAdvanced": true,
			"reason":          "tail_not_business_429",
			"currentRevision": revision,
			"currentTurnId":   "",
		}, nil
	}
	lastTurn := tailTurns[len(tailTurns)-1]
	var lastUserMsgID, lastUserText string
	for _, item := range lastTurn.Items {
		if item.Type == "user" || item.Type == "user_message" {
			lastUserMsgID = strings.TrimSpace(item.ItemID)
			lastUserText = firstNonEmpty(strings.TrimSpace(item.Text), strings.TrimSpace(item.InputText))
			break
		}
	}
	if s.isKeepAliveProbeTurn(ctx, id, lastTurn.TurnID, lastUserMsgID, lastUserText) {
		return nil, errors.New("保活探针触发的 429 禁止自动或接力续跑")
	}
	if lastTurn.Error == nil || lastTurn.Error.StatusCode != http.StatusTooManyRequests {
		return map[string]any{
			"continued":       false,
			"alreadyAdvanced": true,
			"reason":          "tail_not_business_429",
			"currentRevision": revision,
			"currentTurnId":   lastTurn.TurnID,
		}, nil
	}
	if !snap.quota ||
		(expectedRevision != "" && revision != expectedRevision) ||
		(expectedTurnID != "" && lastTurn.TurnID != expectedTurnID) {
		return map[string]any{
			"continued":       false,
			"alreadyAdvanced": true,
			"reason":          "session_state_changed",
			"currentRevision": revision,
			"currentTurnId":   lastTurn.TurnID,
		}, nil
	}
	if snap.session.Busy || snap.session.MainTurnActive || pendingNativeInteraction(snap) {
		return nil, errors.New("会话正在运行或等待处理，请先核对会话状态")
	}
	attr := s.classifySessionRateLimit(ctx, snap, cfg)
	if attr.FailureClass == "keepalive_probe" {
		return nil, errors.New("保活探针触发的 429 禁止自动或接力续跑")
	}
	if attr.ProviderType != ProviderTypeSubscription {
		return nil, errors.New("仅订阅提供商的 429 支持自动或接力续跑")
	}

	consumeKey := principalKey(liveBinding.UserID, liveBinding.WorkspaceID)
	releaseConsume, consumeOK := s.acquireAccountConsumeLock(consumeKey)
	if !consumeOK {
		return nil, errors.New("当前账号已有正在进行的自动消费操作，请稍候再试")
	}
	defer releaseConsume()

	s.automationMu.Lock()
	if s.isSafe() || s.isAutomationPausedForSwitch() {
		s.automationMu.Unlock()
		return nil, errors.New("当前状态不允许执行会话续跑")
	}
	latestSnap, latestOK := s.automationSnapshot(id)
	if !latestOK || !latestSnap.quota || contextRevision(latestSnap) != revision {
		s.automationMu.Unlock()
		return map[string]any{
			"continued":       false,
			"alreadyAdvanced": true,
			"reason":          "session_state_changed",
			"currentRevision": contextRevision(latestSnap),
		}, nil
	}
	if goalAutomationBlocked(latestSnap) {
		s.automationMu.Unlock()
		if !latestSnap.goalKnown {
			return nil, errors.New("Goal 状态不可用，无法确认硬预算，已拒绝续跑")
		}
		return nil, errors.New("Goal 已停止或达到硬预算，已拒绝续跑")
	}
	if latestSnap.session.Busy || latestSnap.session.MainTurnActive || pendingNativeInteraction(latestSnap) {
		s.automationMu.Unlock()
		return nil, errors.New("会话正在运行或等待处理，请先核对会话状态")
	}
	intentRevision, intentState, _, intentErr := loadRecoveryIntentState(ctx, s, "session", id)
	if intentErr != nil {
		s.automationMu.Unlock()
		return nil, fmt.Errorf("无法核对续跑去重状态，已中止续跑：%w", intentErr)
	}
	if intentRevision == revision {
		if intentState == "completed" {
			s.automationMu.Unlock()
			return map[string]any{
				"continued":       false,
				"alreadyAdvanced": true,
				"reason":          "already_continued",
				"currentRevision": revision,
			}, nil
		}
		if intentState == "pending" || intentState == "unknown" {
			s.automationMu.Unlock()
			return nil, errors.New("上一轮续跑请求结果尚未确认，为避免重复提交已暂停，请先核对会话进度")
		}
	}

	guardBytes, _ := json.Marshal(automationIntentGuard{
		Principal:        liveBinding,
		ExpectedTurnID:   snap.quotaTurnID,
		ExpectedRevision: revision,
		ProviderID:       attr.Provider,
		FailureClass:     attr.FailureClass,
		OriginKind:       "user_turn",
	})
	if err := saveRecoveryIntentWithGuard(ctx, s, "session", id, "", revision, "pending", string(guardBytes), automationIntentReceipt{
		Origin:    "recovery_continue",
		TurnID:    snap.quotaTurnID,
		State:     "pending",
		Note:      "多账号接力提交续跑",
		UpdatedAt: storage.SortableTime(now),
	}, now); err != nil {
		s.automationMu.Unlock()
		return nil, fmt.Errorf("无法写入续跑去重保护，已中止续跑：%w", err)
	}
	s.automationMu.Unlock()

	res, sendErr := s.kap.ContinueSession(ctx, id)
	if sendErr != nil {
		if isUncertainRecoveryError(sendErr) || ctx.Err() != nil {
			persistCtx, persistCancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
			note := "多账号接力续跑结果未确认：" + sendErr.Error()
			_ = saveRecoveryIntentWithGuard(persistCtx, s, "session", id, "", revision, "unknown", string(guardBytes), automationIntentReceipt{
				Origin:    "recovery_continue",
				TurnID:    snap.quotaTurnID,
				State:     "unknown",
				Note:      note,
				UpdatedAt: storage.SortableTime(time.Now().UTC()),
			}, time.Now().UTC())
			s.setRecoveryEntryState(persistCtx, "session", id, "UNKNOWN", note, "")
			persistCancel()
			return nil, sendErr
		}
		persistCtx, persistCancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
		_ = saveRecoveryIntentWithGuard(persistCtx, s, "session", id, "", revision, "failed", string(guardBytes), automationIntentReceipt{
			Origin:    "recovery_continue",
			TurnID:    snap.quotaTurnID,
			State:     "failed",
			Note:      sendErr.Error(),
			UpdatedAt: storage.SortableTime(time.Now().UTC()),
		}, time.Now().UTC())
		persistCancel()
		return nil, sendErr
	}

	persistCtx, persistCancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
	_ = saveRecoveryIntentWithGuard(persistCtx, s, "session", id, "", revision, "completed", string(guardBytes), automationIntentReceipt{
		Origin:    "recovery_continue",
		TurnID:    snap.quotaTurnID,
		State:     "completed",
		Note:      "多账号接力已通过原生无痕续跑恢复会话",
		UpdatedAt: storage.SortableTime(time.Now().UTC()),
	}, time.Now().UTC())
	var publishSettings *AutomationSettings
	s.automationMu.Lock()
	if settings, readErr := s.automationSettings(persistCtx); readErr == nil {
		var removed bool
		settings.Recovery.Entries, removed = removeRecovery(settings.Recovery.Entries, "session", id)
		if removed {
			if storeErr := s.storeAutomationSettings(persistCtx, settings); storeErr == nil {
				copied := settings
				publishSettings = &copied
			}
		}
	}
	s.automationMu.Unlock()
	persistCancel()
	if publishSettings != nil {
		s.publishAutomationSettings(*publishSettings)
	}
	resumedTurnID := extractResumedTurnID(res)
	s.bus.Publish("recovery", func() map[string]any {
		eventID, at := newEventIdentity()
		payload := map[string]any{
			"type":           "recovery.resumed",
			"sessionId":      id,
			"mode":           "continue",
			"previousTurnId": snap.quotaTurnID,
			"eventId":        eventID,
			"at":             at,
		}
		if resumedTurnID != "" {
			payload["turnId"] = resumedTurnID
		}
		return payload
	}())
	return res, nil
}

func (s *NativeService) recoveryCheck(ctx context.Context) (RecoverySettings, error) {
	s.automationMu.Lock()
	settings, err := s.automationSettings(ctx)
	s.automationMu.Unlock()
	if err != nil {
		return settings.Recovery, err
	}
	if s.isSafe() {
		return settings.Recovery, errors.New("安全模式下不执行额度恢复")
	}
	if s.isAutomationPausedForSwitch() {
		return s.enrichRecoverySettings(settings.Recovery), nil
	}
	// An explicit check bypasses the discovery TTL so the answer reflects the
	// official session list as of now, not the last sweep within 30 seconds.
	s.discoverRateLimitedSessions(ctx, true)
	err = s.recoveryTick(ctx, settings, time.Now().UTC())
	s.automationMu.Lock()
	updated, readErr := s.automationSettings(ctx)
	s.automationMu.Unlock()
	if readErr != nil {
		return settings.Recovery, readErr
	}
	return s.enrichRecoverySettings(updated.Recovery), err
}

func recoveryDue(entry RecoveryEntry, now time.Time) bool {
	if entry.NextAt == "" {
		return true
	}
	next, err := time.Parse(time.RFC3339, entry.NextAt)
	return err != nil || !now.Before(next)
}

func setRecoveryState(entry *RecoveryEntry, status, note, nextAt string) bool {
	if entry.Status == status && entry.Note == note && entry.NextAt == nextAt {
		return false
	}
	entry.Status, entry.Note, entry.NextAt = status, note, nextAt
	return true
}

func (s *NativeService) mutateRecoveryEntry(ctx context.Context, kind, id string, fn func(settings *AutomationSettings, entry *RecoveryEntry) bool) error {
	s.automationMu.Lock()
	settings, err := s.automationSettings(ctx)
	if err != nil {
		s.automationMu.Unlock()
		return err
	}
	entry := recoveryEntry(settings.Recovery.Entries, kind, id)
	if !fn(&settings, entry) {
		s.automationMu.Unlock()
		return nil
	}
	if err := s.storeAutomationSettings(ctx, settings); err != nil {
		s.automationMu.Unlock()
		return err
	}
	s.automationMu.Unlock()
	s.publishAutomationSettings(settings)
	return nil
}

func (s *NativeService) removeRecoveryEntry(ctx context.Context, kind, id string) {
	_ = s.mutateRecoveryEntry(ctx, kind, id, func(settings *AutomationSettings, _ *RecoveryEntry) bool {
		var removed bool
		settings.Recovery.Entries, removed = removeRecovery(settings.Recovery.Entries, kind, id)
		return removed
	})
}

func (s *NativeService) setRecoveryEntryState(ctx context.Context, kind, id, status, note, nextAt string) {
	_ = s.mutateRecoveryEntry(ctx, kind, id, func(_ *AutomationSettings, entry *RecoveryEntry) bool {
		if entry == nil {
			return false
		}
		return setRecoveryState(entry, status, note, nextAt)
	})
}

func (s *NativeService) setRecoveryEntryStateForRevision(ctx context.Context, kind, id, revision, status, note, nextAt string) {
	_ = s.mutateRecoveryEntry(ctx, kind, id, func(settings *AutomationSettings, _ *RecoveryEntry) bool {
		intentRevision, intentState, _, loadErr := loadRecoveryIntentState(ctx, s, kind, id)
		return applyRecoveryEntryUpdate(settings, kind, id, revision, intentRevision, intentState, loadErr, status, note, nextAt)
	})
}

func (s *NativeService) cancelRecoveryEntryAndIntent(ctx context.Context, kind, id, revision, note string, now time.Time) {
	s.automationMu.Lock()
	settings, err := s.automationSettings(ctx)
	if err != nil {
		s.automationMu.Unlock()
		return
	}
	_, intentState, _, loadErr := loadRecoveryIntentState(ctx, s, kind, id)
	var removed bool
	settings.Recovery.Entries, removed = removeRecovery(settings.Recovery.Entries, kind, id)
	if loadErr == nil && !recoveryIntentPreservedOnCancel(intentState) {
		_ = saveRecoveryIntent(ctx, s, kind, id, "", revision, "cancelled", note, now)
	}
	var publish *AutomationSettings
	if removed {
		if storeErr := s.storeAutomationSettings(ctx, settings); storeErr == nil {
			copied := settings
			publish = &copied
		}
	}
	s.automationMu.Unlock()
	if publish != nil {
		s.publishAutomationSettings(*publish)
	}
}

func (s *NativeService) blockRecoveryEntryAndIntent(ctx context.Context, kind, id, revision, note string, now time.Time) {
	s.automationMu.Lock()
	settings, err := s.automationSettings(ctx)
	if err != nil {
		s.automationMu.Unlock()
		return
	}
	intentRevision, intentState, _, loadErr := loadRecoveryIntentState(ctx, s, kind, id)
	if loadErr != nil || recoveryIntentBlocksDowngrade(intentRevision, intentState, revision) || (intentRevision == revision && intentState == "cancelled") {
		s.automationMu.Unlock()
		return
	}
	entry := recoveryEntry(settings.Recovery.Entries, kind, id)
	if entry == nil {
		s.automationMu.Unlock()
		return
	}
	_ = saveRecoveryIntent(ctx, s, kind, id, "", revision, "blocked", note, now)
	var publish *AutomationSettings
	if setRecoveryState(entry, "BLOCKED", note, "") {
		if storeErr := s.storeAutomationSettings(ctx, settings); storeErr == nil {
			copied := settings
			publish = &copied
		}
	}
	s.automationMu.Unlock()
	if publish != nil {
		s.publishAutomationSettings(*publish)
	}
}

func (s *NativeService) finishDefiniteRecoveryFailure(ctx context.Context, kind, id, model, revision, guardJSON, origin, turnID, errMsg string, now time.Time) {
	persistCtx, persistCancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
	defer persistCancel()

	s.automationMu.Lock()
	settings, readErr := s.automationSettings(persistCtx)
	state := "failed"
	receiptNote := errMsg
	var publish *AutomationSettings
	if readErr == nil {
		var changed bool
		state, receiptNote, changed = planDefiniteRecoveryFailure(&settings, kind, id, errMsg, now)
		if changed {
			if storeErr := s.storeAutomationSettings(persistCtx, settings); storeErr == nil {
				copied := settings
				publish = &copied
			}
		}
	}
	_ = saveRecoveryIntentWithGuard(persistCtx, s, kind, id, model, revision, state, guardJSON, automationIntentReceipt{
		Origin:    origin,
		TurnID:    turnID,
		State:     state,
		Note:      receiptNote,
		UpdatedAt: storage.SortableTime(time.Now().UTC()),
	}, time.Now().UTC())
	s.automationMu.Unlock()
	if publish != nil {
		s.publishAutomationSettings(*publish)
	}
}

func (s *NativeService) clearRecoveryRetry(ctx context.Context, kind, id string) {
	_ = s.mutateRecoveryEntry(ctx, kind, id, func(_ *AutomationSettings, entry *RecoveryEntry) bool {
		if entry == nil {
			return false
		}
		return setRecoveryState(entry, entry.Status, entry.Note, "")
	})
}

func (s *NativeService) recoveryTick(ctx context.Context, settings AutomationSettings, now time.Time) error {
	if !settings.Recovery.Enabled && len(settings.Recovery.Entries) == 0 {
		return nil
	}
	if s.isSafe() || s.isAutomationPausedForSwitch() {
		return nil
	}
	var cfg map[string]any
	if s.kap != nil {
		cfg = s.cachedOfficialConfig(ctx, now)
	}
	planner := s.currentPlanner()
	threads, err := plannerRecoveryThreads(ctx, planner)
	if err != nil {
		return err
	}
	threadByID := map[string]plannerRecoveryThread{}
	for _, thread := range threads {
		threadByID[thread.ID] = thread
	}

	s.automationMu.Lock()
	if freshSettings, readErr := s.automationSettings(ctx); readErr == nil {
		settings = freshSettings
	}
	changed := false
	for _, thread := range threads {
		if thread.Status != "quota" {
			continue
		}
		updated, updateErr := upsertRecovery(ctx, s, &settings, "planner", thread.ID, thread.Model, strconv.FormatUint(thread.Revision, 10), thread.Title, "WAITING", "规划线程因限流或额度不足暂停", now)
		if updateErr != nil {
			s.automationMu.Unlock()
			return updateErr
		}
		changed = changed || updated
	}
	for _, id := range s.automationSessionIDs() {
		snapshot, ok := s.automationSnapshot(id)
		if !ok || !snapshot.quota || snapshot.session.Archived {
			continue
		}
		attr := s.classifySessionRateLimit(ctx, snapshot, cfg)
		if attr.FailureClass == "keepalive_probe" || attr.ProviderType != ProviderTypeSubscription {
			continue
		}
		updated, updateErr := upsertRecovery(ctx, s, &settings, "session", id, "", contextRevision(snapshot), snapshot.session.Title, "WAITING", "官方订阅会话最后一轮返回 429", now)
		if updateErr != nil {
			s.automationMu.Unlock()
			return updateErr
		}
		changed = changed || updated
	}
	var publishTickSettings *AutomationSettings
	if changed {
		if err = s.storeAutomationSettings(ctx, settings); err != nil {
			s.automationMu.Unlock()
			return err
		}
		copied := settings
		publishTickSettings = &copied
	}
	entries := append([]RecoveryEntry(nil), settings.Recovery.Entries...)
	recoveryEnabled := settings.Recovery.Enabled
	intervalSeconds := settings.Recovery.IntervalSeconds
	s.automationMu.Unlock()
	if publishTickSettings != nil {
		s.publishAutomationSettings(*publishTickSettings)
	}

	var usage managedUsage
	var usageErr error
	usageLoaded := false
	loadUsage := func() {
		if usageLoaded {
			return
		}
		usageLoaded = true
		var raw json.RawMessage
		raw, usageErr = s.kap.Request(ctx, http.MethodGet, "/oauth/usage", nil)
		if usageErr == nil {
			usage, usageErr = parseManagedUsage(raw)
		}
	}

	for _, pending := range entries {
		if s.isSafe() || s.isAutomationPausedForSwitch() {
			return nil
		}
		if !recoveryDue(pending, now) {
			continue
		}
		kind, id := pending.Kind, strings.TrimPrefix(pending.ID, pending.Kind+":")
		if kind == "planner" {
			if planner == nil {
				continue
			}
			thread, exists := threadByID[id]
			if !exists || thread.Status != "quota" {
				cancelRevision := ""
				if exists {
					cancelRevision = strconv.FormatUint(thread.Revision, 10)
				}
				s.cancelRecoveryEntryAndIntent(ctx, kind, id, cancelRevision, "线程已离开额度等待，不自动重发", now)
				continue
			}
			revision := strconv.FormatUint(thread.Revision, 10)
			intentRevision, intentState, _, intentErr := loadRecoveryIntentState(ctx, s, kind, id)
			if intentErr != nil {
				continue
			}
			if intentRevision != revision {
				_ = s.mutateRecoveryEntry(ctx, kind, id, func(st *AutomationSettings, entry *RecoveryEntry) bool {
					if entry == nil {
						return false
					}
					updated, _ := upsertRecovery(ctx, s, st, kind, id, thread.Model, revision, thread.Title, "WAITING", "规划线程产生了新的额度等待", now)
					return updated
				})
				continue
			}
			if intentState == "completed" || intentState == "cancelled" {
				s.removeRecoveryEntry(ctx, kind, id)
				continue
			}
			if intentState == "unknown" || intentState == "pending" {
				s.setRecoveryEntryState(ctx, kind, id, "UNKNOWN", recoveryUnconfirmedNote(kind, intentState), "")
				continue
			}
			if !recoveryEnabled {
				s.clearRecoveryRetry(ctx, kind, id)
				continue
			}

			binding, _, _ := s.resolveLivePrincipalBinding(ctx)
			leaveCommit, entered := s.tryEnterAutomationCommit()
			if !entered {
				continue
			}
			releaseConsume, consumeOK := s.acquireAccountConsumeLock(principalKey(binding.UserID, binding.WorkspaceID))
			if !consumeOK {
				leaveCommit()
				nextAt := now.Add(time.Duration(intervalSeconds) * time.Second).Format(time.RFC3339)
				s.setRecoveryEntryStateForRevision(ctx, kind, id, revision, "WAITING", "当前账号已有正在进行的自动消费操作，稍后重试", nextAt)
				continue
			}

			s.automationMu.Lock()
			if s.isSafe() || s.isAutomationPausedForSwitch() {
				s.automationMu.Unlock()
				releaseConsume()
				leaveCommit()
				return nil
			}
			curSettings, settingsErr := s.automationSettings(ctx)
			curRev, curState, _, curIntentErr := loadRecoveryIntentState(ctx, s, kind, id)
			if settingsErr != nil || !canCommitRecoverySend(curSettings, kind, id, revision, curRev, curState, curIntentErr) {
				s.automationMu.Unlock()
				releaseConsume()
				leaveCommit()
				continue
			}
			intervalSeconds = curSettings.Recovery.IntervalSeconds
			guardBytes, _ := json.Marshal(automationIntentGuard{
				Principal:        binding,
				ExpectedRevision: revision,
				OriginKind:       "planner_retry",
			})
			nextAt := now.Add(time.Duration(intervalSeconds) * time.Second).Format(time.RFC3339)
			intentErr = saveRecoveryIntentWithGuard(ctx, s, kind, id, thread.Model, revision, "pending", string(guardBytes), automationIntentReceipt{
				Origin:    "recovery_planner",
				State:     "pending",
				Note:      "受控重试已提交",
				UpdatedAt: storage.SortableTime(now),
			}, now)
			if intentErr != nil {
				s.automationMu.Unlock()
				releaseConsume()
				leaveCommit()
				s.setRecoveryEntryStateForRevision(ctx, kind, id, revision, "ERROR", "无法记录规划重试意图，已跳过本轮重试："+intentErr.Error(), nextAt)
				continue
			}
			var publishCommitSettings *AutomationSettings
			if curEntry := recoveryEntry(curSettings.Recovery.Entries, kind, id); curEntry != nil {
				curEntry.NextAt = nextAt
				if s.storeAutomationSettings(ctx, curSettings) == nil {
					copied := curSettings
					publishCommitSettings = &copied
				}
			}
			s.automationMu.Unlock()
			if publishCommitSettings != nil {
				s.publishAutomationSettings(*publishCommitSettings)
			}

			_, retryErr := planner.PlannerAction(ctx, "planner.retry", []byte(fmt.Sprintf(`{"id":%q,"revision":%d}`, id, thread.Revision)))
			releaseConsume()
			leaveCommit()

			if retryErr != nil {
				if isUncertainRecoveryError(retryErr) || ctx.Err() != nil {
					note := "规划重试请求结果不确定，为避免重复提交已暂停自动重试，请查看原任务进度，状态未变化时不会自动重试"
					persistCtx, persistCancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
					persistErr := saveRecoveryIntentWithGuard(persistCtx, s, kind, id, thread.Model, revision, "unknown", string(guardBytes), automationIntentReceipt{
						Origin:    "recovery_planner",
						State:     "unknown",
						Note:      note,
						UpdatedAt: storage.SortableTime(time.Now().UTC()),
					}, time.Now().UTC())
					if persistErr != nil {
						note += "（状态落盘失败，已保留 pending 保护：" + persistErr.Error() + "）"
					}
					s.setRecoveryEntryState(persistCtx, kind, id, "UNKNOWN", note, "")
					persistCancel()
					continue
				}
				s.finishDefiniteRecoveryFailure(ctx, kind, id, thread.Model, revision, string(guardBytes), "recovery_planner", "", retryErr.Error(), now)
				continue
			}
			persistCtx, persistCancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
			_ = saveRecoveryIntentWithGuard(persistCtx, s, kind, id, thread.Model, revision, "completed", string(guardBytes), automationIntentReceipt{
				Origin:    "recovery_planner",
				State:     "completed",
				Note:      "规划器已接受原任务重试，未追加重复用户消息",
				UpdatedAt: storage.SortableTime(time.Now().UTC()),
			}, time.Now().UTC())
			s.removeRecoveryEntry(persistCtx, kind, id)
			persistCancel()
			continue
		}

		// Session recovery Prepare phase (NO automationMu, NO commit barrier).
		if s.sessionAutomationHeld(ctx, id) {
			continue
		}
		snapshot, exists := s.automationSnapshot(id)
		if !exists {
			s.mu.Lock()
			mySeq := s.beginSessionReadLocked(id)
			s.mu.Unlock()
			loaded, readErr := s.readSession(ctx, id)
			if readErr != nil {
				s.endSessionRead(id)
				nextAt := now.Add(time.Duration(intervalSeconds) * time.Second).Format(time.RFC3339)
				_ = s.mutateRecoveryEntry(ctx, kind, id, func(st *AutomationSettings, entry *RecoveryEntry) bool {
					if entry == nil || entry.Status == "UNKNOWN" {
						return false
					}
					if !st.Recovery.Enabled {
						nextAt = ""
					}
					return setRecoveryState(entry, "ERROR", readErr.Error(), nextAt)
				})
				continue
			}
			s.mu.Lock()
			cur, nowExists := s.cache[id]
			if nowExists || s.sessionViewSeq[id] > mySeq {
				s.mu.Unlock()
				s.endSessionRead(id)
				if !nowExists {
					continue
				}
				_ = s.WatchSessionInternal(id)
				snapshot = s.snapshotWithAttribution(cur)
			} else {
				s.storeSessionViewSeqLocked(id, mySeq)
				loaded.turns = s.filterRemovedTurnsLocked(id, loaded.turns)
				loaded.revision = 1
				loaded.lastActivity = sessionActivityTime(loaded.session, now)
				loaded.lastAccess = now
				reduceSessionState(&loaded)
				s.cache[id] = loaded
				s.mu.Unlock()
				_ = s.WatchSessionInternal(id)
				s.endSessionRead(id)
				snapshot = s.snapshotWithAttribution(loaded)
			}
		} else {
			snapshot, exists, err = s.refreshAutomationSnapshot(ctx, id, now)
			if err != nil || !exists {
				continue
			}
		}
		if !snapshot.quota {
			if pending.Status != "WATCHING" {
				s.cancelRecoveryEntryAndIntent(ctx, kind, id, contextRevision(snapshot), "会话已由新活动接管或不再处于额度错误，不自动续跑", now)
			}
			continue
		}
		revision := contextRevision(snapshot)
		intentRevision, intentState, _, intentErr := loadRecoveryIntentState(ctx, s, kind, id)
		if intentErr != nil {
			continue
		}
		if intentRevision != revision {
			_ = s.mutateRecoveryEntry(ctx, kind, id, func(st *AutomationSettings, entry *RecoveryEntry) bool {
				if entry == nil {
					return false
				}
				updated, _ := upsertRecovery(ctx, s, st, kind, id, "", revision, snapshot.session.Title, "WAITING", "官方会话产生了新的额度等待", now)
				return updated
			})
			continue
		}
		if intentState == "completed" || intentState == "cancelled" {
			s.removeRecoveryEntry(ctx, kind, id)
			continue
		}
		if intentState == "unknown" || intentState == "pending" {
			s.setRecoveryEntryState(ctx, kind, id, "UNKNOWN", recoveryUnconfirmedNote(kind, intentState), "")
			continue
		}
		attr := s.classifySessionRateLimit(ctx, snapshot, cfg)
		if attr.FailureClass == "keepalive_probe" {
			s.cancelRecoveryEntryAndIntent(ctx, kind, id, revision, "保活探针触发的 429 不自动续跑", now)
			continue
		}
		if attr.ProviderType != ProviderTypeSubscription {
			note := "非订阅或未知提供商的 429 不得自动触发 Kimi 订阅恢复"
			s.blockRecoveryEntryAndIntent(ctx, kind, id, revision, note, now)
			continue
		}
		if !snapshot.goalKnown {
			if _, viewErr := s.sessionView(ctx, id); viewErr == nil {
				if refreshed, ok := s.automationSnapshot(id); ok {
					snapshot = refreshed
				}
			}
		}
		if goalAutomationBlocked(snapshot) {
			note := "Goal 已停止或达到硬预算，未自动续跑"
			if !snapshot.goalKnown {
				note = "Goal 状态不可用，无法确认硬预算，未自动续跑"
			}
			s.blockRecoveryEntryAndIntent(ctx, kind, id, revision, note, now)
			continue
		}
		if snapshot.session.Busy || snapshot.session.MainTurnActive || pendingNativeInteraction(snapshot) {
			_ = s.mutateRecoveryEntry(ctx, kind, id, func(st *AutomationSettings, entry *RecoveryEntry) bool {
				if entry == nil {
					return false
				}
				curRev, curState, _, loadErr := loadRecoveryIntentState(ctx, s, kind, id)
				return applyRecoveryEntryUpdate(st, kind, id, revision, curRev, curState, loadErr, "PAUSED", "会话运行中或等待审批，不自动续跑", entry.NextAt)
			})
			continue
		}
		if !recoveryEnabled {
			s.clearRecoveryRetry(ctx, kind, id)
			continue
		}

		binding, bindingOK, bindingErr := s.resolveLivePrincipalBinding(ctx)
		if bindingErr != nil || !bindingOK {
			nextAt := now.Add(time.Duration(intervalSeconds) * time.Second).Format(time.RFC3339)
			s.setRecoveryEntryStateForRevision(ctx, kind, id, revision, "WAITING", "无法确认当前订阅账号绑定，已暂停自动续跑", nextAt)
			continue
		}
		if attr.BillingPrincipal != "" && attr.BillingPrincipal != principalKey(binding.UserID, binding.WorkspaceID) {
			note := "当前活动订阅账号与 429 所属计费主体不一致，已停止自动恢复（如需跨账号请使用接力续跑）"
			s.blockRecoveryEntryAndIntent(ctx, kind, id, revision, note, now)
			continue
		}

		loadUsage()
		if usageErr != nil {
			nextAt := now.Add(time.Duration(intervalSeconds) * time.Second).Format(time.RFC3339)
			s.setRecoveryEntryStateForRevision(ctx, kind, id, revision, "ERROR", usageErr.Error(), nextAt)
			continue
		}
		available, reset, known := managedQuotaAvailability(usage, now)
		if !available {
			note := "官方额度尚未明确恢复"
			if !known && usage.Kind == "error" {
				note = "官方额度读取失败：" + usage.Message
			}
			nextAt := now.Add(time.Duration(intervalSeconds) * time.Second).Format(time.RFC3339)
			if !reset.IsZero() {
				nextAt = reset.Format(time.RFC3339)
			}
			s.setRecoveryEntryStateForRevision(ctx, kind, id, revision, "WAITING", note, nextAt)
			continue
		}
		if s.quota != nil {
			summary, summaryOK := s.readCombinedSubscriptionQuota(ctx, binding, now, true)
			if !summaryOK {
				nextAt := now.Add(time.Duration(intervalSeconds) * time.Second).Format(time.RFC3339)
				s.setRecoveryEntryStateForRevision(ctx, kind, id, revision, "WAITING", "订阅额度状态暂不可用，等待实时刷新确认", nextAt)
				continue
			}
			if _, admOK, _, admReason := evaluateSubscriptionQuotaAdmission(summary, false, 1, now); !admOK {
				nextAt := now.Add(time.Duration(intervalSeconds) * time.Second).Format(time.RFC3339)
				s.setRecoveryEntryStateForRevision(ctx, kind, id, revision, "WAITING", admReason, nextAt)
				continue
			}
		}

		// Commit barrier: tryEnterAutomationCommit -> acquireAccountConsumeLock -> automationMu.
		leaveCommit, entered := s.tryEnterAutomationCommit()
		if !entered {
			continue
		}
		releaseConsume, consumeOK := s.acquireAccountConsumeLock(principalKey(binding.UserID, binding.WorkspaceID))
		if !consumeOK {
			leaveCommit()
			nextAt := now.Add(time.Duration(intervalSeconds) * time.Second).Format(time.RFC3339)
			s.setRecoveryEntryStateForRevision(ctx, kind, id, revision, "WAITING", "当前账号已有正在进行的自动消费操作，稍后重试", nextAt)
			continue
		}

		s.automationMu.Lock()
		if s.isSafe() || s.isAutomationPausedForSwitch() {
			s.automationMu.Unlock()
			releaseConsume()
			leaveCommit()
			return nil
		}
		curSettings, settingsErr := s.automationSettings(ctx)
		curRev, curState, _, curIntentErr := loadRecoveryIntentState(ctx, s, kind, id)
		if settingsErr != nil || !canCommitRecoverySend(curSettings, kind, id, revision, curRev, curState, curIntentErr) {
			s.automationMu.Unlock()
			releaseConsume()
			leaveCommit()
			continue
		}
		latestSnap, latestOK := s.automationSnapshot(id)
		if !latestOK || !latestSnap.quota || contextRevision(latestSnap) != revision || goalAutomationBlocked(latestSnap) || latestSnap.session.Busy || latestSnap.session.MainTurnActive || pendingNativeInteraction(latestSnap) {
			s.automationMu.Unlock()
			releaseConsume()
			leaveCommit()
			continue
		}
		latestAttr := s.classifySessionRateLimit(ctx, latestSnap, s.cachedOfficialConfigSnapshot())
		if latestAttr.FailureClass == "keepalive_probe" || latestAttr.ProviderType != ProviderTypeSubscription {
			s.automationMu.Unlock()
			releaseConsume()
			leaveCommit()
			continue
		}
		if scopeState, scopeOK, scopeErr := s.loadBindingScopeState(ctx, s.configScopeID()); scopeErr == nil && scopeOK && !SameExecutionBinding(binding, scopeState.Principal) {
			s.automationMu.Unlock()
			releaseConsume()
			leaveCommit()
			continue
		}
		// Reserve through native continue and its optional fallback. No hold lock spans I/O.
		releaseSession, holdErr := s.beginSessionAutomation(ctx, id)
		if holdErr != nil {
			s.automationMu.Unlock()
			releaseConsume()
			leaveCommit()
			continue
		}
		releaseAccount := releaseConsume
		releaseConsume = func() { releaseSession(); releaseAccount() }
		intervalSeconds = curSettings.Recovery.IntervalSeconds
		guardBytes, _ := json.Marshal(automationIntentGuard{
			Principal:        binding,
			ExpectedTurnID:   latestSnap.quotaTurnID,
			ExpectedRevision: revision,
			ProviderID:       latestAttr.Provider,
			FailureClass:     latestAttr.FailureClass,
			OriginKind:       "user_turn",
		})
		if err := saveRecoveryIntentWithGuard(ctx, s, kind, id, "", revision, "pending", string(guardBytes), automationIntentReceipt{
			Origin:    "recovery_continue",
			TurnID:    latestSnap.quotaTurnID,
			State:     "pending",
			Note:      "额度已明确可用，提交续跑",
			UpdatedAt: storage.SortableTime(now),
		}, now); err != nil {
			s.automationMu.Unlock()
			releaseConsume()
			leaveCommit()
			nextAt := now.Add(time.Duration(intervalSeconds) * time.Second).Format(time.RFC3339)
			s.setRecoveryEntryStateForRevision(ctx, kind, id, revision, "ERROR", "无法写入续跑意图，已中止本次提交："+err.Error(), nextAt)
			continue
		}
		s.automationMu.Unlock()

		resumeMode := "continue"
		resumeNote := "已通过原生无痕续跑恢复会话；任务结果仍以会话事件为准"
		resumeRes, sendErr := s.kap.ContinueSession(ctx, id)
		if sendErr != nil && shouldFallbackFromContinue(sendErr) {
			latestSnap2, latestExists2, refErr := s.refreshAutomationSnapshot(ctx, id, time.Now().UTC())
			liveBinding2, liveOK2, liveErr2 := s.resolveLivePrincipalBinding(ctx)
			if refErr != nil {
				sendErr = refErr
			} else if !latestExists2 || !latestSnap2.quota || contextRevision(latestSnap2) != revision || goalAutomationBlocked(latestSnap2) || latestSnap2.session.Busy || latestSnap2.session.MainTurnActive || pendingNativeInteraction(latestSnap2) || s.isSafe() || s.isAutomationPausedForSwitch() || liveErr2 != nil || !liveOK2 || !SameExecutionBinding(binding, liveBinding2) {
				releaseConsume()
				leaveCommit()
				persistCtx, persistCancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
				s.removeRecoveryEntry(persistCtx, kind, id)
				_ = saveRecoveryIntentWithGuard(persistCtx, s, kind, id, "", revision, "cancelled", string(guardBytes), automationIntentReceipt{
					Origin:    "recovery_continue",
					TurnID:    latestSnap.quotaTurnID,
					State:     "cancelled",
					Note:      "降级发送前检测到会话状态或账号绑定已变化，已取消自动续跑",
					UpdatedAt: storage.SortableTime(time.Now().UTC()),
				}, time.Now().UTC())
				persistCancel()
				continue
			} else {
				s.automationMu.Lock()
				fbSettings, fbSettingsErr := s.automationSettings(ctx)
				fbRev, fbState, _, fbIntentErr := loadRecoveryIntentState(ctx, s, kind, id)
				allowFallback := false
				abortState, abortNote := "", ""
				if fbSettingsErr == nil {
					allowFallback, abortState, abortNote = planContinueFallbackDecision(fbSettings, kind, id, revision, fbRev, fbState, fbIntentErr)
				}
				var publishFallback *AutomationSettings
				if !allowFallback && abortState != "" {
					persistCtx, persistCancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
					_ = saveRecoveryIntentWithGuard(persistCtx, s, kind, id, "", revision, abortState, string(guardBytes), automationIntentReceipt{
						Origin:    "recovery_continue",
						TurnID:    latestSnap.quotaTurnID,
						State:     abortState,
						Note:      abortNote,
						UpdatedAt: storage.SortableTime(time.Now().UTC()),
					}, time.Now().UTC())
					if abortState == "waiting" {
						if fbEntry := recoveryEntry(fbSettings.Recovery.Entries, kind, id); fbEntry != nil && setRecoveryState(fbEntry, fbEntry.Status, fbEntry.Note, "") {
							if s.storeAutomationSettings(persistCtx, fbSettings) == nil {
								copied := fbSettings
								publishFallback = &copied
							}
						}
					}
					persistCancel()
				}
				s.automationMu.Unlock()
				if !allowFallback {
					releaseConsume()
					leaveCommit()
					if publishFallback != nil {
						s.publishAutomationSettings(*publishFallback)
					}
					continue
				}
				resumeMode = "prompt"
				resumeNote = "续跑消息已被官方接收；任务结果仍以会话事件为准"
				resumeRes, sendErr = s.sendPrompt(ctx, map[string]any{"id": id, "text": "额度已恢复，请继续上一个未完成的任务。先核对已有结果和工具状态，不要重复已完成的操作。", "mode": "inherit"})
			}
		}
		releaseConsume()
		leaveCommit()

		if sendErr != nil {
			if isUncertainRecoveryError(sendErr) || ctx.Err() != nil {
				note := "续跑请求结果未确认，为避免重复发送已暂停重试：" + sendErr.Error()
				persistCtx, persistCancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
				persistErr := saveRecoveryIntentWithGuard(persistCtx, s, kind, id, "", revision, "unknown", string(guardBytes), automationIntentReceipt{
					Origin:    "recovery_" + resumeMode,
					TurnID:    latestSnap.quotaTurnID,
					State:     "unknown",
					Note:      note,
					UpdatedAt: storage.SortableTime(time.Now().UTC()),
				}, time.Now().UTC())
				if persistErr != nil {
					note += "（状态落盘失败，已保留 pending 保护：" + persistErr.Error() + "）"
				}
				s.setRecoveryEntryState(persistCtx, kind, id, "UNKNOWN", note, "")
				persistCancel()
				continue
			}
			var nativeErr *NativeError
			if errors.As(sendErr, &nativeErr) && nativeErr.NativeCode == 40940 {
				if latestSnap3, latestExists3, refErr := s.refreshAutomationSnapshot(ctx, id, time.Now().UTC()); refErr == nil && (!latestExists3 || !latestSnap3.quota || contextRevision(latestSnap3) != revision) {
					persistCtx, persistCancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
					s.removeRecoveryEntry(persistCtx, kind, id)
					_ = saveRecoveryIntentWithGuard(persistCtx, s, kind, id, "", revision, "cancelled", string(guardBytes), automationIntentReceipt{
						Origin:    "recovery_" + resumeMode,
						TurnID:    latestSnap.quotaTurnID,
						State:     "cancelled",
						Note:      "目标回合已不可续跑且会话已有新进展，已取消自动续跑",
						UpdatedAt: storage.SortableTime(time.Now().UTC()),
					}, time.Now().UTC())
					persistCancel()
					continue
				}
			}
			s.finishDefiniteRecoveryFailure(ctx, kind, id, "", revision, string(guardBytes), "recovery_"+resumeMode, latestSnap.quotaTurnID, sendErr.Error(), now)
			continue
		}
		persistCtx, persistCancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
		_ = saveRecoveryIntentWithGuard(persistCtx, s, kind, id, "", revision, "completed", string(guardBytes), automationIntentReceipt{
			Origin:    "recovery_" + resumeMode,
			TurnID:    latestSnap.quotaTurnID,
			State:     "completed",
			Note:      resumeNote,
			UpdatedAt: storage.SortableTime(time.Now().UTC()),
		}, time.Now().UTC())
		s.removeRecoveryEntry(persistCtx, kind, id)
		persistCancel()
		resumedTurnID := extractResumedTurnID(resumeRes)
		s.bus.Publish("recovery", func() map[string]any {
			eventID, at := newEventIdentity()
			payload := map[string]any{
				"type":           "recovery.resumed",
				"sessionId":      id,
				"mode":           resumeMode,
				"previousTurnId": latestSnap.quotaTurnID,
				"eventId":        eventID,
				"at":             at,
			}
			if resumedTurnID != "" {
				payload["turnId"] = resumedTurnID
			}
			return payload
		}())
	}
	return nil
}

func extractResumedTurnID(res any) string {
	m, ok := res.(map[string]any)
	if !ok || m == nil {
		return ""
	}
	for _, key := range []string{"turnId", "turn_id"} {
		if v, ok := m[key].(string); ok && strings.TrimSpace(v) != "" {
			return strings.TrimSpace(v)
		}
	}
	if turn, ok := m["turn"].(map[string]any); ok && turn != nil {
		for _, key := range []string{"turnId", "turn_id", "id"} {
			if v, ok := turn[key].(string); ok && strings.TrimSpace(v) != "" {
				return strings.TrimSpace(v)
			}
		}
	}
	return ""
}

// newEventIdentity returns the unique eventId and RFC3339Nano timestamp every
// published automation/activity event carries. Two independent events that a
// plugin deduplicates on key must never collapse into one unknown key, so the
// ID is random per publish rather than derived from session state.
func newEventIdentity() (string, string) {
	var raw [8]byte
	if _, err := rand.Read(raw[:]); err != nil {
		return fmt.Sprintf("evt-%d", time.Now().UnixNano()), time.Now().UTC().Format(time.RFC3339Nano)
	}
	return "evt-" + hex.EncodeToString(raw[:]), time.Now().UTC().Format(time.RFC3339Nano)
}

// shouldFallbackFromContinue distinguishes hosts where native :continue is
// unsupported from busy, non-continuable (40940), or uncertain transport errors
// where falling back to a prompt could duplicate work or inject into a newer turn.
func shouldFallbackFromContinue(err error) bool {
	if err == nil {
		return false
	}
	var native *NativeError
	if !errors.As(err, &native) {
		return false
	}
	switch native.Status {
	case http.StatusNotFound, http.StatusMethodNotAllowed, http.StatusNotImplemented:
		return true
	}
	if native.NativeCode == 40001 && strings.Contains(strings.ToLower(native.Message), "unsupported action") {
		return true
	}
	return false
}

// isUncertainRecoveryError reports whether a send failure leaves the server
// state ambiguous (request may already have been accepted).
func isUncertainRecoveryError(err error) bool {
	if err == nil {
		return false
	}
	var native *NativeError
	if errors.As(err, &native) {
		return native.Status == 0 || native.Status >= 500 || native.Status == http.StatusRequestTimeout
	}
	var transport *kapTransportError
	if errors.As(err, &transport) {
		return transport.sent
	}
	return true
}

func managedUsageMonitor(raw json.RawMessage) map[string]any {
	usage, err := parseManagedUsage(raw)
	if err != nil {
		return map[string]any{"state": "UNKNOWN", "source": "官方 /oauth/usage", "note": "响应缺少结构化额度数据"}
	}
	if usage.Kind == "error" {
		note := usage.Message
		if usage.Status != 0 {
			note = fmt.Sprintf("%s（HTTP %d）", note, usage.Status)
		}
		return map[string]any{"state": "ERROR", "source": "官方 /oauth/usage", "note": note}
	}
	if usage.Quota == nil {
		return map[string]any{"state": "UNKNOWN", "source": "官方 /oauth/usage", "note": "响应缺少结构化额度数据"}
	}
	if usage.Kind == "ok" {
		return map[string]any{"state": "AVAILABLE", "source": "官方 /oauth/usage", "value": rawAsAny(raw)}
	}
	return map[string]any{"state": "UNKNOWN", "source": "官方 /oauth/usage", "note": "额度响应种类未知"}
}
