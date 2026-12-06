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
	return usage, nil
}

func managedQuotaAvailability(usage managedUsage, now time.Time) (bool, time.Time, bool) {
	if usage.Kind != "ok" || usage.Quota == nil {
		return false, time.Time{}, false
	}
	known := false
	available := true
	var next time.Time
	for _, window := range usage.Quota.Usages {
		if window.UsedRatio == nil {
			continue
		}
		known = true
		if *window.UsedRatio < 1 {
			continue
		}
		reset, err := time.Parse(time.RFC3339, window.ResetAt)
		if err == nil && !now.Before(reset) {
			continue
		}
		available = false
		if err == nil && (next.IsZero() || reset.Before(next)) {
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
	_, err := s.db.ExecContext(ctx, `INSERT INTO automation_intents(id,kind,host_id,session_id,model_id,context_revision,state,created_at,updated_at,result) VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET model_id=excluded.model_id,context_revision=excluded.context_revision,state=excluded.state,updated_at=excluded.updated_at,result=excluded.result`,
		recoveryIntentID(kind, id), "recovery", kind, id, model, revision, state, storage.SortableTime(now), storage.SortableTime(now), note)
	return err
}

func upsertRecovery(ctx context.Context, s *NativeService, settings *AutomationSettings, kind, id, model, revision, title, status, note string, now time.Time) (bool, error) {
	entryID := recoveryEntryID(kind, id)
	entry := recoveryEntry(settings.Recovery.Entries, kind, id)
	changed := false
	nextAt := now.Add(time.Duration(settings.Recovery.IntervalSeconds) * time.Second).UTC().Format(time.RFC3339)
	var intentRevision, intentState string
	err := s.db.QueryRowContext(ctx, `SELECT context_revision,state FROM automation_intents WHERE id=?`, recoveryIntentID(kind, id)).Scan(&intentRevision, &intentState)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return false, err
	}
	if entry == nil {
		if status == "WAITING" && intentRevision == revision && (intentState == "completed" || intentState == "unknown" || intentState == "cancelled") {
			return false, nil
		}
		settings.Recovery.Entries = append(settings.Recovery.Entries, RecoveryEntry{ID: entryID, Kind: kind, Title: title, Status: status, NextAt: nextAt, Note: note})
		changed = true
	} else if intentRevision != revision {
		entry.Status = status
		entry.Note = note
		entry.NextAt = nextAt
		changed = true
	}
	if changed {
		if err := saveRecoveryIntent(ctx, s, kind, id, model, revision, "waiting", note, now); err != nil {
			return false, err
		}
	}
	return changed, nil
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
	s.automationMu.Lock()
	defer s.automationMu.Unlock()
	settings, err := s.automationSettings(ctx)
	if err != nil {
		return settings.Recovery, err
	}
	id, kind := stringInput(input, "id"), stringInput(input, "kind")
	if kind == "" {
		kind = "session"
	}
	if id == "" || kind != "session" && kind != "planner" {
		return settings.Recovery, errors.New("请选择有效的原生会话或规划线程")
	}
	now := time.Now().UTC()
	title, revision, model, status, note := id, "", "", "WATCHING", "已监听；只有明确的额度错误才会进入恢复等待"
	if kind == "planner" {
		planner := s.currentPlanner()
		if planner == nil {
			return settings.Recovery, errors.New("规划模块尚未启用")
		}
		value, actionErr := planner.PlannerAction(ctx, "planner.get", []byte(fmt.Sprintf(`{"id":%q}`, id)))
		if actionErr != nil {
			return settings.Recovery, actionErr
		}
		raw, _ := json.Marshal(value)
		var thread plannerRecoveryThread
		if json.Unmarshal(raw, &thread) != nil {
			return settings.Recovery, errors.New("规划线程响应格式无效")
		}
		title, model, revision = thread.Title, thread.Model, strconv.FormatUint(thread.Revision, 10)
		if thread.Status == "quota" {
			status, note = "WAITING", "规划线程因限流或额度不足暂停"
		}
	} else {
		view, viewErr := s.sessionView(ctx, id)
		if viewErr != nil {
			return settings.Recovery, viewErr
		}
		title = view.Session.Title
		snapshot, _ := s.automationSnapshot(id)
		revision = contextRevision(snapshot)
		if snapshot.quota {
			status, note = "WAITING", "官方会话最后一轮返回 429"
		}
	}
	changed, err := upsertRecovery(ctx, s, &settings, kind, id, model, revision, title, status, note, now)
	if err != nil {
		return settings.Recovery, err
	}
	if !changed {
		entry := recoveryEntry(settings.Recovery.Entries, kind, id)
		nextAt := now.Add(time.Duration(settings.Recovery.IntervalSeconds) * time.Second).Format(time.RFC3339)
		if entry == nil {
			settings.Recovery.Entries = append(settings.Recovery.Entries, RecoveryEntry{ID: recoveryEntryID(kind, id), Kind: kind, Title: title, Status: status, NextAt: nextAt, Note: note})
		} else {
			entry.Title, entry.Status, entry.Note = title, status, note
			entry.NextAt = nextAt
		}
		if err = saveRecoveryIntent(ctx, s, kind, id, model, revision, "waiting", note, now); err != nil {
			return settings.Recovery, err
		}
	}
	if err = s.storeAutomationSettings(ctx, settings); err != nil {
		return settings.Recovery, err
	}
	s.publishAutomationSettings(settings)
	return settings.Recovery, nil
}

func (s *NativeService) unwatchRecovery(ctx context.Context, input map[string]any) (RecoverySettings, error) {
	s.automationMu.Lock()
	defer s.automationMu.Unlock()
	settings, err := s.automationSettings(ctx)
	if err != nil {
		return settings.Recovery, err
	}
	id, kind := stringInput(input, "id"), stringInput(input, "kind")
	if kind == "" {
		kind = "session"
	}
	if id == "" || kind != "session" && kind != "planner" {
		return settings.Recovery, errors.New("请选择有效的原生会话或规划线程")
	}
	var revision string
	if err = s.db.QueryRowContext(ctx, `SELECT context_revision FROM automation_intents WHERE id=?`, recoveryIntentID(kind, id)).Scan(&revision); err != nil && !errors.Is(err, sql.ErrNoRows) {
		return settings.Recovery, err
	}
	var removed bool
	settings.Recovery.Entries, removed = removeRecovery(settings.Recovery.Entries, kind, id)
	if !removed {
		return settings.Recovery, nil
	}
	now := time.Now().UTC()
	if err = saveRecoveryIntent(ctx, s, kind, id, "", revision, "cancelled", "用户已停止监听当前额度状态", now); err != nil {
		return settings.Recovery, err
	}
	if err = s.storeAutomationSettings(ctx, settings); err != nil {
		return settings.Recovery, err
	}
	s.publishAutomationSettings(settings)
	return settings.Recovery, nil
}

func (s *NativeService) rateLimitedSessions() []RateLimitedSession {
	ids := s.automationSessionIDs()
	sort.Strings(ids)
	out := make([]RateLimitedSession, 0)
	for _, id := range ids {
		snap, ok := s.automationSnapshot(id)
		if !ok || !snap.quota || snap.session.Archived {
			continue
		}
		out = append(out, RateLimitedSession{
			SessionID:       id,
			Title:           snap.session.Title,
			TurnID:          snap.quotaTurnID,
			ContextRevision: contextRevision(snap),
			DetectedAt:      snap.quotaDetectedAt,
			Status:          "WAITING",
			Note:            "官方会话最后一轮返回 429",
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
	if !ok || !snap.quota {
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
		"eventId":         eventID,
		"at":              at,
	})
}

func (s *NativeService) continueSession(ctx context.Context, input map[string]any) (any, error) {
	id := strings.TrimSpace(stringInput(input, "id"))
	if id == "" {
		return nil, errors.New("缺少会话 ID")
	}
	expectedAccountID := strings.TrimSpace(stringInput(input, "expectedAccountId"))
	expectedUserID := strings.TrimSpace(stringInput(input, "expectedAccountUserId"))
	expectedRevision := strings.TrimSpace(stringInput(input, "expectedContextRevision"))
	expectedTurnID := strings.TrimSpace(stringInput(input, "expectedTurnId"))
	if expectedAccountID == "" && expectedUserID == "" && expectedRevision == "" && expectedTurnID == "" {
		return s.kap.ContinueSession(ctx, id)
	}

	// The guarded path must hold switchMu across the whole check-and-submit
	// sequence: executeAccountSwitch serializes account changes on the same
	// mutex, so a switch cannot interleave between verifying the active account
	// and submitting :continue. Lock order is switchMu before automationMu
	// everywhere; no switch path takes automationMu, so this cannot invert.
	s.switchMu.Lock()
	defer s.switchMu.Unlock()
	s.automationMu.Lock()
	defer s.automationMu.Unlock()

	if expectedAccountID != "" || expectedUserID != "" {
		accState, err := s.accountsList(ctx, nil)
		if err != nil {
			return nil, fmt.Errorf("核对当前登录账号失败：%w", err)
		}
		if accState.PendingSwitch != nil {
			return nil, errors.New("账号切换仍在进行中，请稍候再续跑")
		}
		// Every provided field must match the same resolved current account; a
		// partial match used to pass and let the relay submit under a mixed
		// identity. The saved-account list may not yet mark a current row while
		// the official profile is readable, so the profile user ID resolves it.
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
	revision := contextRevision(snap)
	// An expectedTurnId is a hard promise: an empty quotaTurnID means the snapshot
	// no longer shows the rate-limited turn at all, so it must not pass the check.
	if !snap.quota ||
		(expectedRevision != "" && revision != expectedRevision) ||
		(expectedTurnID != "" && snap.quotaTurnID != expectedTurnID) {
		return map[string]any{
			"continued":       false,
			"alreadyAdvanced": true,
			"reason":          "session_state_changed",
			"currentRevision": revision,
			"currentTurnId":   snap.quotaTurnID,
		}, nil
	}
	if snap.session.Busy || snap.session.MainTurnActive || pendingNativeInteraction(snap) {
		return nil, errors.New("会话正在运行或等待处理，请先核对会话状态")
	}

	var intentRevision, intentState string
	_ = s.db.QueryRowContext(ctx, `SELECT context_revision,state FROM automation_intents WHERE id=?`, recoveryIntentID("session", id)).Scan(&intentRevision, &intentState)
	if intentRevision == revision {
		if intentState == "completed" {
			return map[string]any{
				"continued":       false,
				"alreadyAdvanced": true,
				"reason":          "already_continued",
				"currentRevision": revision,
			}, nil
		}
		if intentState == "pending" || intentState == "unknown" {
			return nil, errors.New("上一轮续跑请求结果尚未确认，为避免重复提交已暂停，请先核对会话进度")
		}
	}

	if err := saveRecoveryIntent(ctx, s, "session", id, "", revision, "pending", "多账号接力提交续跑", now); err != nil {
		return nil, fmt.Errorf("无法写入续跑去重保护，已中止续跑：%w", err)
	}
	res, sendErr := s.kap.ContinueSession(ctx, id)
	if sendErr != nil {
		if isUncertainRecoveryError(sendErr) {
			persistCtx, persistCancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
			_ = saveRecoveryIntent(persistCtx, s, "session", id, "", revision, "unknown", "多账号接力续跑结果未确认："+sendErr.Error(), now)
			persistCancel()
			return nil, sendErr
		}
		_ = saveRecoveryIntent(ctx, s, "session", id, "", revision, "failed", sendErr.Error(), now)
		return nil, sendErr
	}

	_ = saveRecoveryIntent(ctx, s, "session", id, "", revision, "completed", "多账号接力已通过原生无痕续跑恢复会话", now)
	if settings, readErr := s.automationSettings(ctx); readErr == nil {
		var removed bool
		settings.Recovery.Entries, removed = removeRecovery(settings.Recovery.Entries, "session", id)
		if removed {
			if storeErr := s.storeAutomationSettings(ctx, settings); storeErr == nil {
				s.publishAutomationSettings(settings)
			}
		}
	}
	s.bus.Publish("recovery", func() map[string]any {
		eventID, at := newEventIdentity()
		return map[string]any{
			"type":      "recovery.resumed",
			"sessionId": id,
			"mode":      "continue",
			"eventId":   eventID,
			"at":        at,
		}
	}())
	return res, nil
}

func (s *NativeService) recoveryCheck(ctx context.Context) (RecoverySettings, error) {
	s.automationMu.Lock()
	defer s.automationMu.Unlock()
	settings, err := s.automationSettings(ctx)
	if err != nil {
		return settings.Recovery, err
	}
	if s.isSafe() {
		return settings.Recovery, errors.New("安全模式下不执行额度恢复")
	}
	// An explicit check bypasses the discovery TTL so the answer reflects the
	// official session list as of now, not the last sweep within 30 seconds.
	s.discoverRateLimitedSessions(ctx, true)
	err = s.recoveryTick(ctx, settings, time.Now().UTC())
	updated, readErr := s.automationSettings(ctx)
	if readErr != nil {
		return settings.Recovery, readErr
	}
	return updated.Recovery, err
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

func (s *NativeService) recoveryTick(ctx context.Context, settings AutomationSettings, now time.Time) error {
	if !settings.Recovery.Enabled && len(settings.Recovery.Entries) == 0 {
		return nil
	}
	changed := false
	planner := s.currentPlanner()
	threads, err := plannerRecoveryThreads(ctx, planner)
	if err != nil {
		return err
	}
	threadByID := map[string]plannerRecoveryThread{}
	for _, thread := range threads {
		threadByID[thread.ID] = thread
		if thread.Status != "quota" {
			continue
		}
		updated, updateErr := upsertRecovery(ctx, s, &settings, "planner", thread.ID, thread.Model, strconv.FormatUint(thread.Revision, 10), thread.Title, "WAITING", "规划线程因限流或额度不足暂停", now)
		if updateErr != nil {
			return updateErr
		}
		changed = changed || updated
	}
	for _, id := range s.automationSessionIDs() {
		snapshot, _ := s.automationSnapshot(id)
		if !snapshot.quota {
			continue
		}
		updated, updateErr := upsertRecovery(ctx, s, &settings, "session", id, "", contextRevision(snapshot), snapshot.session.Title, "WAITING", "官方会话最后一轮返回 429", now)
		if updateErr != nil {
			return updateErr
		}
		changed = changed || updated
	}

	entries := append([]RecoveryEntry(nil), settings.Recovery.Entries...)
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
		if !recoveryDue(pending, now) {
			continue
		}
		kind, id := pending.Kind, strings.TrimPrefix(pending.ID, pending.Kind+":")
		if kind == "planner" {
			thread, exists := threadByID[id]
			if !exists || thread.Status != "quota" {
				var removed bool
				settings.Recovery.Entries, removed = removeRecovery(settings.Recovery.Entries, kind, id)
				changed = changed || removed
				if removed {
					_ = saveRecoveryIntent(ctx, s, kind, id, "", "", "cancelled", "线程已离开额度等待，不自动重发", now)
				}
				continue
			}
			revision := strconv.FormatUint(thread.Revision, 10)
			var intentRevision, intentState string
			_ = s.db.QueryRowContext(ctx, `SELECT context_revision,state FROM automation_intents WHERE id=?`, recoveryIntentID(kind, id)).Scan(&intentRevision, &intentState)
			if intentRevision != revision {
				updated, updateErr := upsertRecovery(ctx, s, &settings, kind, id, thread.Model, revision, thread.Title, "WAITING", "规划线程产生了新的额度等待", now)
				if updateErr != nil {
					return updateErr
				}
				changed = changed || updated
				continue
			}
			entry := recoveryEntry(settings.Recovery.Entries, kind, id)
			if entry == nil {
				continue
			}
			if intentState == "completed" {
				settings.Recovery.Entries, _ = removeRecovery(settings.Recovery.Entries, kind, id)
				changed = true
				continue
			}
			if intentState == "unknown" || intentState == "pending" {
				note := "核心重启后无法确认旧重试结果，请核对后重新监听"
				if intentState == "pending" {
					note = "上一轮规划重试结果尚未确认，为避免重复提交已暂停自动重试，请核对后重新监听"
				}
				changed = setRecoveryState(entry, "UNKNOWN", note, "") || changed
				continue
			}
			if !settings.Recovery.Enabled {
				changed = setRecoveryState(entry, entry.Status, entry.Note, "") || changed
				continue
			}
			entry.NextAt = now.Add(time.Duration(settings.Recovery.IntervalSeconds) * time.Second).Format(time.RFC3339)
			changed = true
			if err := saveRecoveryIntent(ctx, s, kind, id, thread.Model, revision, "pending", "受控重试已提交", now); err != nil {
				entry.Status, entry.Note = "ERROR", "无法记录规划重试意图，已跳过本轮重试："+err.Error()
				continue
			}
			_, retryErr := planner.PlannerAction(ctx, "planner.retry", []byte(fmt.Sprintf(`{"id":%q,"revision":%d}`, id, thread.Revision)))
			if retryErr != nil {
				if isUncertainRecoveryError(retryErr) || ctx.Err() != nil {
					entry.Status = "UNKNOWN"
					entry.Note = "规划重试请求结果不确定，为避免重复提交已暂停自动重试，请核对后重新监听"
					entry.NextAt = ""
					persistCtx, persistCancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
					persistErr := saveRecoveryIntent(persistCtx, s, kind, id, thread.Model, revision, "unknown", entry.Note, now)
					persistCancel()
					if persistErr != nil {
						entry.Note += "（状态落盘失败，已保留 pending 保护：" + persistErr.Error() + "）"
					}
					continue
				}
				entry.Status, entry.Note = "ERROR", retryErr.Error()
				_ = saveRecoveryIntent(ctx, s, kind, id, thread.Model, revision, "failed", retryErr.Error(), now)
				continue
			}
			settings.Recovery.Entries, _ = removeRecovery(settings.Recovery.Entries, kind, id)
			_ = saveRecoveryIntent(ctx, s, kind, id, thread.Model, revision, "completed", "规划器已接受原任务重试，未追加重复用户消息", now)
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
				entry := recoveryEntry(settings.Recovery.Entries, kind, id)
				if entry != nil {
					entry.Status, entry.Note = "ERROR", readErr.Error()
					entry.NextAt = now.Add(time.Duration(settings.Recovery.IntervalSeconds) * time.Second).Format(time.RFC3339)
					changed = true
				}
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
				snapshot = snapshotFromCache(cur)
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
				snapshot = snapshotFromCache(loaded)
			}
		} else {
			snapshot, exists, err = s.refreshAutomationSnapshot(ctx, id, now)
			if err != nil || !exists {
				continue
			}
		}
		entry := recoveryEntry(settings.Recovery.Entries, kind, id)
		if entry == nil {
			continue
		}
		if !snapshot.quota {
			if entry.Status != "WATCHING" {
				settings.Recovery.Entries, _ = removeRecovery(settings.Recovery.Entries, kind, id)
				changed = true
				_ = saveRecoveryIntent(ctx, s, kind, id, "", contextRevision(snapshot), "cancelled", "会话已由新活动接管或不再处于额度错误，不自动续跑", now)
			}
			continue
		}
		revision := contextRevision(snapshot)
		var intentRevision, intentState string
		_ = s.db.QueryRowContext(ctx, `SELECT context_revision,state FROM automation_intents WHERE id=?`, recoveryIntentID(kind, id)).Scan(&intentRevision, &intentState)
		if intentRevision != revision {
			updated, updateErr := upsertRecovery(ctx, s, &settings, kind, id, "", revision, snapshot.session.Title, "WAITING", "官方会话产生了新的额度等待", now)
			if updateErr != nil {
				return updateErr
			}
			changed = changed || updated
			continue
		}
		if intentState == "completed" {
			settings.Recovery.Entries, _ = removeRecovery(settings.Recovery.Entries, kind, id)
			changed = true
			continue
		}
		if intentState == "unknown" || intentState == "pending" {
			note := "核心重启后无法确认旧续跑结果，请核对后重新监听"
			if intentState == "pending" {
				note = "上一轮续跑请求结果尚未确认，为避免重复发送已暂停自动续跑，请核对后重新监听"
			}
			changed = setRecoveryState(entry, "UNKNOWN", note, "") || changed
			continue
		}
		if goalAutomationBlocked(snapshot) {
			note := "Goal 已停止或达到硬预算，未自动续跑"
			if !snapshot.goalKnown {
				note = "Goal 状态不可用，无法确认硬预算，未自动续跑"
			}
			if setRecoveryState(entry, "BLOCKED", note, "") {
				changed = true
				_ = saveRecoveryIntent(ctx, s, kind, id, "", revision, "blocked", entry.Note, now)
			}
			continue
		}
		if snapshot.session.Busy || snapshot.session.MainTurnActive || pendingNativeInteraction(snapshot) {
			changed = setRecoveryState(entry, "PAUSED", "会话运行中或等待审批，不自动续跑", entry.NextAt) || changed
			continue
		}
		if !settings.Recovery.Enabled {
			changed = setRecoveryState(entry, entry.Status, entry.Note, "") || changed
			continue
		}
		loadUsage()
		if usageErr != nil {
			entry.Status, entry.Note = "ERROR", usageErr.Error()
			entry.NextAt = now.Add(time.Duration(settings.Recovery.IntervalSeconds) * time.Second).Format(time.RFC3339)
			changed = true
			continue
		}
		available, reset, known := managedQuotaAvailability(usage, now)
		if !available {
			entry.Status = "WAITING"
			entry.Note = "官方额度尚未明确恢复"
			if !known && usage.Kind == "error" {
				entry.Note = "官方额度读取失败：" + usage.Message
			}
			entry.NextAt = now.Add(time.Duration(settings.Recovery.IntervalSeconds) * time.Second).Format(time.RFC3339)
			if !reset.IsZero() {
				entry.NextAt = reset.Format(time.RFC3339)
			}
			changed = true
			continue
		}
		if err := saveRecoveryIntent(ctx, s, kind, id, "", revision, "pending", "额度已明确可用，提交续跑", now); err != nil {
			entry.Status, entry.Note = "ERROR", "无法写入续跑意图，已中止本次提交："+err.Error()
			entry.NextAt = now.Add(time.Duration(settings.Recovery.IntervalSeconds) * time.Second).Format(time.RFC3339)
			changed = true
			continue
		}
		resumeMode := "continue"
		resumeNote := "已通过原生无痕续跑恢复会话；任务结果仍以会话事件为准"
		_, sendErr := s.kap.ContinueSession(ctx, id)
		if sendErr != nil && shouldFallbackFromContinue(sendErr) {
			latestSnap, latestExists, refErr := s.refreshAutomationSnapshot(ctx, id, now)
			if refErr != nil {
				sendErr = refErr
			} else if !latestExists || !latestSnap.quota || contextRevision(latestSnap) != revision || latestSnap.session.Busy || latestSnap.session.MainTurnActive || pendingNativeInteraction(latestSnap) {
				settings.Recovery.Entries, _ = removeRecovery(settings.Recovery.Entries, kind, id)
				changed = true
				_ = saveRecoveryIntent(ctx, s, kind, id, "", revision, "cancelled", "降级发送前检测到会话状态已变化，已取消自动续跑", now)
				continue
			} else {
				resumeMode = "prompt"
				resumeNote = "续跑消息已被官方接收；任务结果仍以会话事件为准"
				_, sendErr = s.sendPrompt(ctx, map[string]any{"id": id, "text": "额度已恢复，请继续上一个未完成的任务。先核对已有结果和工具状态，不要重复已完成的操作。", "mode": "inherit"})
			}
		}
		if sendErr != nil {
			if isUncertainRecoveryError(sendErr) {
				entry.Status = "UNKNOWN"
				entry.Note = "续跑请求结果未确认，为避免重复发送已暂停重试：" + sendErr.Error()
				entry.NextAt = ""
				changed = true
				persistCtx, persistCancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
				persistErr := saveRecoveryIntent(persistCtx, s, kind, id, "", revision, "unknown", entry.Note, now)
				persistCancel()
				if persistErr != nil {
					entry.Note += "（状态落盘失败，已保留 pending 保护：" + persistErr.Error() + "）"
				}
				continue
			}
			var nativeErr *NativeError
			if errors.As(sendErr, &nativeErr) && nativeErr.NativeCode == 40940 {
				if latestSnap, latestExists, refErr := s.refreshAutomationSnapshot(ctx, id, now); refErr == nil && (!latestExists || !latestSnap.quota || contextRevision(latestSnap) != revision) {
					settings.Recovery.Entries, _ = removeRecovery(settings.Recovery.Entries, kind, id)
					changed = true
					_ = saveRecoveryIntent(ctx, s, kind, id, "", revision, "cancelled", "目标回合已不可续跑且会话已有新进展，已取消自动续跑", now)
					continue
				}
			}
			entry.Status, entry.Note = "ERROR", sendErr.Error()
			entry.NextAt = now.Add(time.Duration(settings.Recovery.IntervalSeconds) * time.Second).Format(time.RFC3339)
			changed = true
			_ = saveRecoveryIntent(ctx, s, kind, id, "", revision, "failed", sendErr.Error(), now)
			continue
		}
		settings.Recovery.Entries, _ = removeRecovery(settings.Recovery.Entries, kind, id)
		changed = true
		_ = saveRecoveryIntent(ctx, s, kind, id, "", revision, "completed", resumeNote, now)
		s.bus.Publish("recovery", func() map[string]any {
			eventID, at := newEventIdentity()
			return map[string]any{
				"type":      "recovery.resumed",
				"sessionId": id,
				"mode":      resumeMode,
				"eventId":   eventID,
				"at":        at,
			}
		}())
	}
	if changed {
		if err = s.storeAutomationSettings(ctx, settings); err != nil {
			return err
		}
		s.publishAutomationSettings(settings)
	}
	return nil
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
		return false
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
