package desktop

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"enhancedkimi/internal/cache"
	"enhancedkimi/internal/security"
	"enhancedkimi/internal/storage"
)

const (
	automationCooldown          = 5 * time.Minute
	automationScanInterval      = 5 * time.Second
	automationQuietScanInterval = 30 * time.Second
)

type automationScanSchedule struct {
	lastScan   time.Time
	nextPolicy time.Time
	active     bool
	dirty      bool
}

func (s *NativeService) wakeAutomation() {
	select {
	case s.automationWake <- struct{}{}:
	default:
	}
}

func (schedule *automationScanSchedule) scanDue(now time.Time, recovery RecoverySettings) bool {
	if schedule == nil || schedule.lastScan.IsZero() || schedule.dirty && !schedule.active {
		return true
	}
	elapsed := now.Sub(schedule.lastScan)
	if elapsed >= automationQuietScanInterval {
		return true
	}
	if elapsed < automationScanInterval {
		return false
	}
	if schedule.active || schedule.dirty || !schedule.nextPolicy.IsZero() && !now.Before(schedule.nextPolicy) {
		return true
	}
	for _, entry := range recovery.Entries {
		if recovery.Enabled && entry.Kind == "session" && entry.NextAt != "" && recoveryDue(entry, now) {
			return true
		}
	}
	return false
}

func (schedule *automationScanSchedule) consider(at time.Time) {
	if schedule != nil && !at.IsZero() && (schedule.nextPolicy.IsZero() || at.Before(schedule.nextPolicy)) {
		schedule.nextPolicy = at
	}
}

type automationSnapshot struct {
	session              NativeSession
	revision             uint64
	lastActivity         time.Time
	approvals            int
	queuedInput          bool
	quota                bool
	probe429             bool
	quotaTurnID          string
	quotaUserMessageID   string
	quotaUserText        string
	quotaRetryAfter      string
	quotaDetectedAt      string
	sessionModel         string
	goal                 json.RawMessage
	goalKnown            bool
	goalEpoch            uint64
	rateLimitAttribution *RateLimitAttribution
}

func snapshotFromCache(cache cachedSession) automationSnapshot {
	if cache.baseState == nil {
		reduceSessionState(&cache)
	}
	quota := false
	quotaTurnID := ""
	quotaUserMessageID := ""
	quotaUserText := ""
	quotaRetryAfter := ""
	quotaDetectedAt := ""
	sessionModel := strings.TrimSpace(cache.session.Model)
	if cache.agent != nil && strings.TrimSpace(cache.agent.Model) != "" {
		sessionModel = strings.TrimSpace(cache.agent.Model)
	}
	if len(cache.turns) > 0 {
		last := cache.turns[len(cache.turns)-1]
		quota = last.Error != nil && last.Error.StatusCode == http.StatusTooManyRequests
		if quota {
			quotaTurnID = strings.TrimSpace(last.TurnID)
			quotaDetectedAt = firstNonEmpty(
				strings.TrimSpace(last.EndedAt),
				strings.TrimSpace(cache.session.UpdatedAt),
				cache.lastActivity.UTC().Format(time.RFC3339Nano),
			)
			for _, item := range last.Items {
				if item.Type == "user" || item.Type == "user_message" {
					quotaUserMessageID = strings.TrimSpace(item.ItemID)
					quotaUserText = firstNonEmpty(strings.TrimSpace(item.Text), strings.TrimSpace(item.InputText))
					break
				}
			}
			if len(last.Retry) > 0 && string(last.Retry) != "null" {
				var retryObj struct {
					RetryAfter string `json:"retry_after"`
					RetryAlt   string `json:"retryAfter"`
				}
				if json.Unmarshal(last.Retry, &retryObj) == nil {
					quotaRetryAfter = firstNonEmpty(strings.TrimSpace(retryObj.RetryAfter), strings.TrimSpace(retryObj.RetryAlt))
				}
			}
		}
	}
	return automationSnapshot{
		session: cache.session, revision: cache.revision, lastActivity: latestSessionActivity(cache),
		approvals: len(cache.approvals), queuedInput: cache.queuedInput, quota: quota, quotaTurnID: quotaTurnID,
		quotaUserMessageID: quotaUserMessageID, quotaUserText: quotaUserText, quotaRetryAfter: quotaRetryAfter,
		quotaDetectedAt: quotaDetectedAt, sessionModel: sessionModel,
		goal: cloneGoalRaw(cache.goal), goalKnown: cache.goalKnown, goalEpoch: cache.goalEpoch,
	}
}

func latestSessionActivity(cached cachedSession) time.Time {
	if updated := sessionActivityTime(cached.session, cached.lastActivity); updated.After(cached.lastActivity) {
		return updated
	}
	return cached.lastActivity
}

func (s *NativeService) snapshotWithAttribution(cache cachedSession) automationSnapshot {
	if s != nil && cache.goalEpoch != 0 && !s.hasCurrentLiveGoalEpoch(cache.goalEpoch) {
		cache.goal = nil
		cache.goalKnown = false
		cache.goalEpoch = 0
	}
	snap := snapshotFromCache(cache)
	if !snap.quota || s == nil {
		return snap
	}
	if s.isKeepAliveProbeTurn(context.Background(), snap.session.ID, snap.quotaTurnID, snap.quotaUserMessageID, snap.quotaUserText) {
		snap.quota = false
		snap.probe429 = true
		snap.rateLimitAttribution = &RateLimitAttribution{
			FailureClass: "keepalive_probe",
			FailedTurnID: snap.quotaTurnID,
			RetryAfter:   snap.quotaRetryAfter,
		}
		return snap
	}
	attr := s.classifySessionRateLimit(context.Background(), snap, s.cachedOfficialConfigSnapshot())
	snap.rateLimitAttribution = &attr
	return snap
}

func (s *NativeService) automationSnapshot(id string) (automationSnapshot, bool) {
	s.watchMu.Lock()
	s.mu.Lock()
	cache, ok := s.cache[id]
	held := ok && s.mainAgentHeldLocked(id)
	s.mu.Unlock()
	s.watchMu.Unlock()
	if !ok {
		return automationSnapshot{}, false
	}
	if cache.goalEpoch != 0 && !s.hasCurrentLiveGoal(cache, held) {
		cache.goal = nil
		cache.goalKnown = false
		cache.goalEpoch = 0
	}
	return s.snapshotWithAttribution(cache), true
}

func (s *NativeService) automationSessionIDs() []string {
	s.mu.Lock()
	defer s.mu.Unlock()
	ids := make([]string, 0, len(s.cache))
	for id := range s.cache {
		ids = append(ids, id)
	}
	return ids
}

func (s *NativeService) touchSession(id string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	cache, ok := s.cache[id]
	if !ok {
		return
	}
	cache.revision++
	cache.lastActivity = time.Now().UTC()
	s.cache[id] = cache
	s.wakeAutomation()
}

func contextRevision(snapshot automationSnapshot) string {
	if snapshot.session.UpdatedAt != "" {
		return snapshot.session.UpdatedAt
	}
	return "runtime:" + strconv.FormatUint(snapshot.revision, 10)
}

func goalBlocksAutomation(raw json.RawMessage) bool {
	trimmed := strings.TrimSpace(string(raw))
	if trimmed == "" || trimmed == "null" {
		return false
	}
	var goal struct {
		Status string `json:"status"`
		Budget struct {
			RemainingTokens             *float64 `json:"remainingTokens"`
			RemainingTokensSnake        *float64 `json:"remaining_tokens"`
			RemainingTurns              *float64 `json:"remainingTurns"`
			RemainingTurnsSnake         *float64 `json:"remaining_turns"`
			RemainingWallClockMs        *float64 `json:"remainingWallClockMs"`
			RemainingWallClockMsSnake   *float64 `json:"remaining_wall_clock_ms"`
			TokenBudgetReached          bool     `json:"tokenBudgetReached"`
			TokenBudgetReachedSnake     bool     `json:"token_budget_reached"`
			TurnBudgetReached           bool     `json:"turnBudgetReached"`
			TurnBudgetReachedSnake      bool     `json:"turn_budget_reached"`
			WallClockBudgetReached      bool     `json:"wallClockBudgetReached"`
			WallClockBudgetReachedSnake bool     `json:"wall_clock_budget_reached"`
			OverBudget                  bool     `json:"overBudget"`
			OverBudgetSnake             bool     `json:"over_budget"`
		} `json:"budget"`
	}
	if json.Unmarshal([]byte(trimmed), &goal) != nil {
		return true
	}
	if !strings.EqualFold(strings.TrimSpace(goal.Status), "active") {
		return true
	}
	budget := goal.Budget
	if budget.OverBudget || budget.OverBudgetSnake ||
		budget.TokenBudgetReached || budget.TokenBudgetReachedSnake ||
		budget.TurnBudgetReached || budget.TurnBudgetReachedSnake ||
		budget.WallClockBudgetReached || budget.WallClockBudgetReachedSnake {
		return true
	}
	for _, remaining := range []*float64{
		budget.RemainingTokens, budget.RemainingTokensSnake,
		budget.RemainingTurns, budget.RemainingTurnsSnake,
		budget.RemainingWallClockMs, budget.RemainingWallClockMsSnake,
	} {
		if remaining != nil && *remaining <= 0 {
			return true
		}
	}
	return false
}

// goalAutomationBlocked reports whether a goal's budget forbids automation.
//
// An unread goal counts as blocking. That is the safe answer for recovery, which
// must not resume a spent budget: "cannot confirm the budget" has to mean "do not
// spend". Idle automation does not share that trade-off and uses goalBlocksIdle
// instead, because a cache entry created by the KAP session list has goalKnown=false
// until something fetches the goal, and treating that as blocked silently disabled
// keepalive and compaction for every such session with no receipt explaining why.
func goalAutomationBlocked(snapshot automationSnapshot) bool {
	return !snapshot.goalKnown || goalBlocksAutomation(snapshot.goal)
}

// goalBlocksIdle is the goal test for keepalive and compaction: only a goal that was
// actually read and is stopped or over budget forbids the action.
func goalBlocksIdle(snapshot automationSnapshot) bool {
	return snapshot.goalKnown && goalBlocksAutomation(snapshot.goal)
}

func pendingNativeInteraction(snapshot automationSnapshot) bool {
	pending := snapshot.session.PendingInteraction
	return snapshot.approvals > 0 || snapshot.queuedInput || pending != "" && pending != "none"
}

func (s *NativeService) isKeepAliveProbeTurn(ctx context.Context, sessionID, turnID, userMessageID, userText string) bool {
	if origin := s.turnOriginForSessionTurn(sessionID, turnID, userMessageID); origin != nil && origin.Kind == "keepalive_probe" {
		return true
	}
	receipt, found := s.keepAliveReceiptForPrompt(ctx, sessionID, userText)
	return found && !receipt.ForkProbe && receipt.ProbeSessionID == ""
}

func (s *NativeService) keepAliveReceiptForPrompt(ctx context.Context, sessionID, prompt string) (automationIntentReceipt, bool) {
	id, ok := extractKeepAliveIntentToken(prompt)
	var raw string
	if !ok || s.db == nil || sessionID == "" || s.db.QueryRowContext(ctx, `SELECT result FROM automation_intents WHERE id=? AND kind='idle_keepalive' AND session_id=?`, id, sessionID).Scan(&raw) != nil {
		return automationIntentReceipt{}, false
	}
	receipt, _ := parseAutomationIntentReceipt(raw)
	return receipt, true
}

func (s *NativeService) classifySessionRateLimit(ctx context.Context, snap automationSnapshot, cfg map[string]any) RateLimitAttribution {
	if snap.probe429 {
		return RateLimitAttribution{
			FailureClass: "keepalive_probe",
			FailedTurnID: snap.quotaTurnID,
			RetryAfter:   snap.quotaRetryAfter,
		}
	}
	attr := RateLimitAttribution{
		FailedTurnID: snap.quotaTurnID,
		RetryAfter:   snap.quotaRetryAfter,
	}
	if !snap.quota {
		return attr
	}
	if s.isKeepAliveProbeTurn(ctx, snap.session.ID, snap.quotaTurnID, snap.quotaUserMessageID, snap.quotaUserText) {
		attr.FailureClass = "keepalive_probe"
		return attr
	}
	policy := resolveCachePolicyFromConfig(snap.sessionModel, cfg)
	attr.Provider = policy.Provider
	attr.ProviderType = policy.ProviderType
	if scopeState, ok, err := s.loadBindingScopeState(ctx, s.configScopeID()); err == nil && ok {
		attr.BillingPrincipal = principalKey(scopeState.Principal.UserID, scopeState.Principal.WorkspaceID)
	}
	if policy.ProviderType == ProviderTypeSubscription {
		attr.FailureClass = "subscription_rate_limit"
	} else if policy.ProviderType == ProviderTypeOpenPlatform || policy.Provider != "" {
		attr.FailureClass = "external_rate_limit"
	} else {
		attr.FailureClass = "unknown_provider_rate_limit"
	}
	return attr
}

func (s *NativeService) beginAutomationWithGuard(ctx context.Context, kind, sessionID, revision, guardJSON string, initialReceipt automationIntentReceipt, now time.Time) (automationIntent, bool, error) {
	initialResult := ""
	if initialReceipt != (automationIntentReceipt{}) {
		initialResult = mergeAutomationReceipt("", initialReceipt)
	}
	intent := automationIntent{
		ID: security.Random()[:24], Kind: kind, HostID: "native", SessionID: sessionID,
		ContextRevision: revision, State: "pending", CreatedAt: now, UpdatedAt: now,
		Result: initialResult, GuardJSON: guardJSON,
	}
	result, err := s.db.ExecContext(ctx, `INSERT INTO automation_intents(id,kind,host_id,session_id,model_id,context_revision,state,created_at,updated_at,result,guard_json)
		SELECT ?,?,?,?,?,?,?,?,?,?,? WHERE ? <> 'compaction' OR NOT EXISTS (
			SELECT 1 FROM automation_intents WHERE kind='compaction' AND session_id=? AND state IN ('pending','acknowledged')
		)`, intent.ID, intent.Kind, intent.HostID, intent.SessionID, intent.ModelID, intent.ContextRevision,
		intent.State, storage.SortableTime(intent.CreatedAt), storage.SortableTime(intent.UpdatedAt), intent.Result, intent.GuardJSON, kind, sessionID)
	if err != nil {
		return intent, false, err
	}
	count, err := result.RowsAffected()
	if err == nil && count == 1 && kind == "idle_keepalive" {
		s.turnOriginVersion.Add(1)
	}
	return intent, count == 1, err
}

func (s *NativeService) compactionAllowedAt(ctx context.Context, sessionID, revision string) (time.Time, bool, error) {
	var previousRevision, state, updated string
	err := s.db.QueryRowContext(ctx, `SELECT context_revision,state,updated_at FROM automation_intents WHERE kind='compaction' AND session_id=? ORDER BY created_at DESC,rowid DESC LIMIT 1`, sessionID).Scan(&previousRevision, &state, &updated)
	if errors.Is(err, sql.ErrNoRows) {
		return time.Time{}, true, nil
	}
	if err != nil || state == "pending" || state == "acknowledged" || previousRevision == revision && state != "failed" {
		return time.Time{}, false, err
	}
	at, err := time.Parse(time.RFC3339Nano, updated)
	return at.Add(automationCooldown), err == nil, err
}

func (s *NativeService) updateAutomationReceipt(ctx context.Context, id, state string, patch automationIntentReceipt, now time.Time) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	var existing string
	if err := tx.QueryRowContext(ctx, `SELECT result FROM automation_intents WHERE id=?`, id).Scan(&existing); err != nil {
		_ = tx.Rollback()
		return err
	}
	merged := mergeAutomationReceipt(existing, patch)
	if _, err := tx.ExecContext(ctx, `UPDATE automation_intents SET state=?,result=?,updated_at=? WHERE id=?`, state, merged, storage.SortableTime(now), id); err != nil {
		_ = tx.Rollback()
		return err
	}
	if err := tx.Commit(); err != nil {
		return err
	}
	s.turnOriginVersion.Add(1)
	return nil
}

func (s *NativeService) publishAutomationReceipt(kind, sessionID, state, note string) {
	s.bus.Publish("automation", map[string]any{"type": kind + "." + state, "kind": kind, "sessionId": sessionID, "state": state, "note": note})
}

func (s *NativeService) advanceCompaction(ctx context.Context, id, sessionID, expected, state, note, receipt string, now time.Time) error {
	s.compactionMu.Lock()
	defer s.compactionMu.Unlock()
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	var existing string
	if err := tx.QueryRowContext(ctx, `SELECT result FROM automation_intents WHERE id=? AND state=?`, id, expected).Scan(&existing); err != nil {
		_ = tx.Rollback()
		if errors.Is(err, sql.ErrNoRows) {
			return nil
		}
		return err
	}
	merged := mergeAutomationReceipt(existing, automationIntentReceipt{
		Origin:    "compaction",
		State:     state,
		Note:      note,
		UpdatedAt: storage.SortableTime(now),
	})
	result, err := tx.ExecContext(ctx, `UPDATE automation_intents SET state=?,result=?,updated_at=? WHERE id=? AND state=?`,
		state, merged, storage.SortableTime(now), id, expected)
	if err != nil {
		_ = tx.Rollback()
		return err
	}
	updated, err := result.RowsAffected()
	if err != nil {
		_ = tx.Rollback()
		return err
	}
	if err := tx.Commit(); err != nil {
		return err
	}
	if updated == 0 {
		return nil
	}
	if receipt != "" {
		s.publishAutomationReceipt("compaction", sessionID, state, receipt)
	}
	return nil
}

func (s *NativeService) finishCompaction(frame NativeFrame) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	state := strings.TrimPrefix(frame.Type, "compaction.")
	note := map[string]string{"completed": "官方确认压缩完成", "cancelled": "官方取消了压缩，未重发", "blocked": "官方阻止了压缩，未重发"}[state]
	if note == "" {
		return
	}
	now := time.Now().UTC()
	s.compactionMu.Lock()
	defer s.compactionMu.Unlock()
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return
	}
	var id, existing string
	err = tx.QueryRowContext(ctx, `SELECT id,result FROM automation_intents WHERE kind='compaction' AND session_id=? AND state IN ('pending','acknowledged')
		ORDER BY created_at DESC,rowid DESC LIMIT 1`, frame.SessionID).Scan(&id, &existing)
	if err != nil {
		_ = tx.Rollback()
		return
	}
	merged := mergeAutomationReceipt(existing, automationIntentReceipt{
		Origin:    "compaction",
		State:     state,
		Note:      note,
		UpdatedAt: storage.SortableTime(now),
	})
	if _, err := tx.ExecContext(ctx, `UPDATE automation_intents SET state=?,result=?,updated_at=? WHERE id=?`,
		state, merged, storage.SortableTime(now), id); err != nil {
		_ = tx.Rollback()
		return
	}
	if err := tx.Commit(); err == nil {
		s.publishAutomationReceipt("compaction", frame.SessionID, state, note)
	}
}

func (s *NativeService) expireCompactions(ctx context.Context, now time.Time) error {
	rows, err := s.db.QueryContext(ctx, `SELECT id,session_id,state FROM automation_intents WHERE kind='compaction' AND state IN ('pending','acknowledged') AND updated_at<?`, storage.SortableTime(now.Add(-2*time.Minute)))
	if err != nil {
		return err
	}
	type expired struct{ id, sessionID, state string }
	items := []expired{}
	for rows.Next() {
		var item expired
		if err = rows.Scan(&item.id, &item.sessionID, &item.state); err != nil {
			rows.Close()
			return err
		}
		items = append(items, item)
	}
	rows.Close()
	if err = rows.Err(); err != nil {
		return err
	}
	for _, item := range items {
		note := "压缩 ACK 后两分钟内未收到完成事件，结果 UNKNOWN，未自动重发"
		if item.state == "pending" {
			note = "压缩请求提交结果未确认（两分钟内仍处于 pending），结果 UNKNOWN，未自动重发"
		}
		if err = s.advanceCompaction(ctx, item.id, item.sessionID, item.state, "unknown", note, "未收到官方完成事件，结果 UNKNOWN", now); err != nil {
			return err
		}
	}
	return nil
}

func (s *NativeService) refreshAutomationSnapshot(ctx context.Context, id string, now time.Time) (automationSnapshot, bool, error) {
	s.mu.Lock()
	curCache, ok := s.cache[id]
	if !ok {
		s.mu.Unlock()
		return automationSnapshot{}, false, nil
	}
	mySeq := s.beginSessionReadLocked(id)
	s.mu.Unlock()
	current := s.snapshotWithAttribution(curCache)
	defer s.endSessionRead(id)
	loaded, err := s.readSession(ctx, id)
	if err != nil {
		return current, false, err
	}
	s.watchMu.Lock()
	defer s.watchMu.Unlock()
	s.mu.Lock()
	latest, ok := s.cache[id]
	if !ok || latest.revision != current.revision || s.sessionViewSeq[id] > mySeq {
		s.mu.Unlock()
		return automationSnapshot{}, false, nil
	}
	s.storeSessionViewSeqLocked(id, mySeq)
	s.mergeColdSession(&loaded, latest, s.mainAgentHeldLocked(id))
	loaded.turns = s.filterRemovedTurnsLocked(id, loaded.turns)
	loaded.revision = latest.revision
	loaded.lastActivity = latest.lastActivity
	if loaded.session.UpdatedAt != latest.session.UpdatedAt {
		loaded.revision++
		loaded.lastActivity = now
	}
	reduceSessionState(&loaded)
	s.cache[id] = loaded
	s.mu.Unlock()
	return s.snapshotWithAttribution(loaded), true, nil
}

func (s *NativeService) runCompaction(ctx context.Context, settings AutomationSettings, id string, now time.Time) (nextAt time.Time) {
	return s.runCompactionWithPrefetch(ctx, settings, id, now, nil)
}

func (s *NativeService) isSessionRecoveryOwned(settings AutomationSettings, sessionID string) bool {
	if sessionID == "" {
		return false
	}
	for _, entry := range settings.Recovery.Entries {
		targetID := strings.TrimPrefix(strings.TrimSpace(entry.ID), "session:")
		if targetID != sessionID && strings.TrimSpace(entry.ID) != sessionID {
			continue
		}
		switch strings.ToUpper(strings.TrimSpace(entry.Status)) {
		case "WAITING", "PAUSED":
			return true
		}
	}
	if snapshot, ok := s.automationSnapshot(sessionID); ok && snapshot.quota {
		return true
	}
	return false
}

func (s *NativeService) compactionWindow(ctx context.Context, settings CompactionSettings, snap automationSnapshot, now time.Time, prefetch *automationTickPrefetch) (time.Time, time.Time, bool) {
	if settings.PinnedOnly {
		record, err := prefetch.recordFor(ctx, s, snap.session.ID)
		binding, _ := parseKeepAliveLeaseBinding(record.BindingJSON)
		if err != nil || !binding.Pinned {
			return time.Time{}, time.Time{}, false
		}
	}
	idle := time.Duration(settings.IdleMinutes) * time.Minute
	if !settings.WarmOnly {
		return snap.lastActivity.Add(idle), time.Time{}, true
	}
	store := s.initializedCacheStore()
	if store == nil {
		return time.Time{}, time.Time{}, false
	}
	id := snap.session.ID
	step, found, err := prefetch.lastStepFor(ctx, store, id)
	if err != nil || !found || step.TurnID == "" || step.Model == "" || step.Model == cache.ModelUnknown ||
		(step.InputCacheRead <= 0 && step.InputCacheCreation <= 0) {
		return time.Time{}, time.Time{}, false
	}
	config := s.cachedOfficialConfig(ctx, now)
	model := firstNonEmpty(snap.sessionModel, snap.session.Model)
	policy := applyRetentionPolicy(resolveCachePolicyFromConfig(model, config), nil)
	stepPolicy := resolveCachePolicyFromConfig(step.Model, config)
	if model == "" || policy.Provider != stepPolicy.Provider || policy.ProviderType != stepPolicy.ProviderType || policy.Model != stepPolicy.Model {
		return time.Time{}, time.Time{}, false
	}
	anchor, _ := s.resolveStepAnchor(id, step)
	expiresAt := anchor.Add(time.Duration(policy.WindowMinutes) * time.Minute)
	idleAt := anchor.Add(idle)
	if anchor.IsZero() || now.Before(anchor) || !now.Before(expiresAt) || !idleAt.Before(expiresAt) {
		return time.Time{}, time.Time{}, false
	}
	if prefetch == nil {
		s.mu.Lock()
		turns := s.cache[id].turns
		s.mu.Unlock()
		if len(turns) == 0 {
			return time.Time{}, time.Time{}, false
		}
		last := turns[len(turns)-1]
		if last.TurnID != step.TurnID || last.Error != nil || !terminalTurn(last) {
			return time.Time{}, time.Time{}, false
		}
	}
	return idleAt, expiresAt, true
}

func (s *NativeService) runCompactionWithPrefetch(ctx context.Context, settings AutomationSettings, id string, now time.Time, prefetch *automationTickPrefetch) (nextAt time.Time) {
	if s.isSafe() || s.isAutomationPausedForSwitch() || s.isSessionRecoveryOwned(settings, id) || s.sessionAutomationHeld(ctx, id) {
		return
	}
	snapshot, ok := s.automationSnapshot(id)
	if !ok || sessionIsArchivedOrDone(snapshot.session) || goalBlocksIdle(snapshot) || compactionBlocked(snapshot, prefetch.liveFor(ctx, s, snapshot)) || s.isIdleKeepAliveProtectingWithPrefetch(ctx, settings, id, now, prefetch) {
		return
	}
	// Check the cheap local signals before refreshing: refreshAutomationSnapshot
	// makes official requests, and running it for every historical idle session
	// every tick caused a request storm.
	if !compactionContextOverThreshold(snapshot.session.Usage, settings.Compaction.ContextThreshold) {
		return
	}
	revision := contextRevision(snapshot)
	allowedAt, allowed, err := s.compactionAllowedAt(ctx, id, revision)
	if err != nil || !allowed {
		return
	}
	idleAt, expiresAt, eligible := s.compactionWindow(ctx, settings.Compaction, snapshot, now, prefetch)
	if !eligible || (!expiresAt.IsZero() && !allowedAt.Before(expiresAt)) {
		return
	}
	if allowedAt.After(idleAt) {
		idleAt = allowedAt
	}
	if now.Before(idleAt) {
		return idleAt
	}
	nextAt = now.Add(automationScanInterval)
	snapshot, ok, err = s.refreshAutomationSnapshot(ctx, id, now)
	if err != nil || !ok || sessionIsArchivedOrDone(snapshot.session) || goalBlocksIdle(snapshot) || compactionBlocked(snapshot, s.automationLive(ctx, snapshot)) || s.isIdleKeepAliveProtecting(ctx, settings, id, now) {
		return
	}
	if !compactionContextOverThreshold(snapshot.session.Usage, settings.Compaction.ContextThreshold) {
		return
	}
	revision = contextRevision(snapshot)
	allowedAt, allowed, err = s.compactionAllowedAt(ctx, id, revision)
	if err != nil || !allowed || now.Before(allowedAt) {
		return
	}
	leaveCommit, entered := s.tryEnterAutomationCommit()
	if !entered {
		return now.Add(automationScanInterval)
	}
	defer leaveCommit()

	binding, principalOK, bindingErr := s.resolveLivePrincipalBinding(ctx)
	commitAt := now
	if settings.Compaction.WarmOnly {
		commitAt = maxTime(now, time.Now().UTC())
	}
	idleAt, expiresAt, eligible = s.compactionWindow(ctx, settings.Compaction, snapshot, commitAt, nil)
	if !eligible || commitAt.Before(idleAt) {
		return
	}
	if settings.Compaction.WarmOnly {
		if bindingErr != nil || binding.BindingEpoch == 0 {
			return
		}
		policy := resolveCachePolicyFromConfig(firstNonEmpty(snapshot.sessionModel, snapshot.session.Model), s.cachedOfficialConfig(ctx, commitAt))
		if policy.ProviderType == ProviderTypeSubscription && !principalOK {
			return
		}
		state, found, err := s.loadBindingScopeState(ctx, binding.ConfigScopeID)
		bindingAt := parseSortableOrRFC3339(state.UpdatedAt)
		requestAt := idleAt.Add(-time.Duration(settings.Compaction.IdleMinutes) * time.Minute)
		if err != nil || !found || !SameExecutionBinding(state.Principal, binding) || bindingAt.IsZero() || requestAt.Before(bindingAt) {
			return
		}
	}

	s.automationMu.Lock()
	freshSettings, settingsErr := s.automationSettings(ctx)
	if settingsErr != nil || freshSettings.Compaction != settings.Compaction || s.isSafe() || s.isAutomationPausedForSwitch() || s.isSessionRecoveryOwned(freshSettings, id) {
		s.automationMu.Unlock()
		return
	}
	latest, ok := s.automationSnapshot(id)
	if !ok || latest.revision != snapshot.revision || latest.sessionModel != snapshot.sessionModel || compactionBlocked(latest, cache.LiveSignals{}) || contextRevision(latest) != revision || sessionIsArchivedOrDone(latest.session) || goalBlocksIdle(latest) {
		s.automationMu.Unlock()
		return
	}
	guardBytes, _ := json.Marshal(automationIntentGuard{
		Principal:        binding,
		ExpectedRevision: revision,
		OriginKind:       "compaction",
	})
	intent, inserted, err := s.beginAutomationWithGuard(ctx, "compaction", id, revision, string(guardBytes), automationIntentReceipt{
		Origin:    "compaction",
		State:     "pending",
		Note:      "准备提交自动压缩",
		UpdatedAt: storage.SortableTime(now),
	}, now)
	s.automationMu.Unlock()
	if err != nil || !inserted {
		return
	}

	if err = s.WatchSessionInternal(id); err != nil {
		persistCtx, persistCancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
		_ = s.advanceCompaction(persistCtx, intent.ID, id, "pending", "failed", "无法订阅压缩完成事件："+err.Error(), "", time.Now().UTC())
		persistCancel()
		return now.Add(automationCooldown)
	}
	if !expiresAt.IsZero() && !maxTime(now, time.Now().UTC()).Before(expiresAt) {
		persistCtx, persistCancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
		_ = s.advanceCompaction(persistCtx, intent.ID, id, "pending", "cancelled", "发送前缓存窗口已结束", "", time.Now().UTC())
		persistCancel()
		return
	}
	release, err := s.beginSessionAutomation(ctx, id)
	if err != nil {
		persistCtx, persistCancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
		_ = s.advanceCompaction(persistCtx, intent.ID, id, "pending", "failed", "发送前接管或本地设置读取失败，未发送压缩请求："+err.Error(), "", time.Now().UTC())
		persistCancel()
		return now.Add(automationCooldown)
	}
	blockedState := ""
	blockedNote := ""
	func() {
		if release != nil {
			defer release()
		}
		if ctx.Err() != nil {
			blockedState = "failed"
			blockedNote = "发送前上下文已取消，未发送压缩请求：" + ctx.Err().Error()
			return
		}
		if !expiresAt.IsZero() && !maxTime(now, time.Now().UTC()).Before(expiresAt) {
			blockedState = "cancelled"
			blockedNote = "发送前缓存窗口已结束"
			return
		}
		if s.isSafe() || s.isAutomationPausedForSwitch() || s.isSessionRecoveryOwned(freshSettings, id) {
			blockedState = "failed"
			blockedNote = "发送前自动化已暂停或被恢复接管，未发送压缩请求"
			return
		}
		latest, ok := s.automationSnapshot(id)
		if !ok || latest.sessionModel != snapshot.sessionModel || latest.session.UpdatedAt != snapshot.session.UpdatedAt || sessionIsArchivedOrDone(latest.session) || goalBlocksIdle(latest) || compactionBlocked(latest, s.automationLive(ctx, latest)) {
			blockedState = "failed"
			blockedNote = "发送前会话状态已变化或存在待处理人工输入，未发送压缩请求"
			return
		}
		_, err = s.kap.Request(ctx, http.MethodPost, "/sessions/"+url.PathEscape(id)+":compact", map[string]any{})
	}()
	persistCtx, persistCancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
	defer persistCancel()
	if blockedState != "" {
		_ = s.advanceCompaction(persistCtx, intent.ID, id, "pending", blockedState, blockedNote, "", time.Now().UTC())
		if blockedState == "cancelled" {
			return
		}
		return now.Add(automationCooldown)
	}
	if err != nil {
		nextAt = now.Add(automationCooldown)
		if isUncertainRecoveryError(err) || ctx.Err() != nil {
			note := "官方压缩请求结果未确认，结果 UNKNOWN，未自动重发：" + err.Error()
			_ = s.advanceCompaction(persistCtx, intent.ID, id, "pending", "unknown", note, note, time.Now().UTC())
			return
		}
		note := "官方未接受压缩请求：" + err.Error()
		_ = s.advanceCompaction(persistCtx, intent.ID, id, "pending", "failed", note, note, time.Now().UTC())
		return
	}
	_ = s.advanceCompaction(persistCtx, intent.ID, id, "pending", "acknowledged", "官方已接受压缩请求，等待完成事件", "ACK 不是完成，正在等待官方事件", time.Now().UTC())
	return time.Time{}
}

// compactionContextOverThreshold answers the local half of the compaction
// policy: does this session report a context ratio at or above the threshold?
// It reads only cached session data, so it can be checked before any refresh.
func compactionContextOverThreshold(usage *NativeUsage, threshold int) bool {
	if usage == nil || usage.ContextLimit == nil || *usage.ContextLimit <= 0 || usage.ContextTokens < 0 || threshold <= 0 {
		return false
	}
	return float64(usage.ContextTokens)/float64(*usage.ContextLimit)*100 >= float64(threshold)
}

func compactionBlocked(snapshot automationSnapshot, live cache.LiveSignals) bool {
	status := strings.ToLower(strings.TrimSpace(snapshot.session.Status))
	return snapshot.session.Busy || snapshot.session.MainTurnActive || status == "background" || status == "turn" || pendingNativeInteraction(snapshot) || live.OpenBackground > 0 || live.Blocked
}

func (s *NativeService) automationLive(ctx context.Context, snapshot automationSnapshot) cache.LiveSignals {
	// A daemon restart can leave a background counter open in the session log.
	if strings.EqualFold(strings.TrimSpace(snapshot.session.Status), "idle") {
		return cache.LiveSignals{}
	}
	store, err := s.cacheStore()
	if err != nil {
		return cache.LiveSignals{}
	}
	live, _ := store.Live(ctx, snapshot.session.ID)
	return live
}

func (s *NativeService) openBackground(ctx context.Context, id string) int {
	store, err := s.cacheStore()
	if err != nil {
		return 0
	}
	live, _ := store.Live(ctx, id)
	return live.OpenBackground
}

const automationIntentRetention = 30 * 24 * time.Hour

func (s *NativeService) pruneAutomationIntents(ctx context.Context, now time.Time) error {
	s.automationMu.Lock()
	if !s.intentPrunedAt.IsZero() && now.Sub(s.intentPrunedAt) < time.Hour {
		s.automationMu.Unlock()
		return nil
	}
	s.automationMu.Unlock()

	// Snapshot active/tail turns from in-memory session cache and session_keepalive_state
	// so intents whose turn_id is still visible are never pruned.
	activeTurns := map[string]map[string]bool{}
	s.mu.Lock()
	for sid, cached := range s.cache {
		if len(cached.turns) == 0 {
			continue
		}
		set := make(map[string]bool, len(cached.turns))
		for _, turn := range cached.turns {
			if turn.TurnID != "" {
				set[turn.TurnID] = true
			}
		}
		if len(set) > 0 {
			activeTurns[sid] = set
		}
	}
	s.mu.Unlock()
	if kaRows, err := s.db.QueryContext(ctx, `SELECT session_id,last_keepalive_turn_id FROM session_keepalive_state WHERE last_keepalive_turn_id <> ''`); err == nil {
		for kaRows.Next() {
			var sid, tid string
			if kaRows.Scan(&sid, &tid) == nil && sid != "" && tid != "" {
				if activeTurns[sid] == nil {
					activeTurns[sid] = map[string]bool{}
				}
				activeTurns[sid][tid] = true
			}
		}
		kaRows.Close()
	}

	cutoff := storage.SortableTime(now.Add(-automationIntentRetention))
	rows, err := s.db.QueryContext(ctx, `SELECT old.rowid,old.id,old.kind,old.session_id,old.state,old.result
		FROM automation_intents AS old
		WHERE old.updated_at < ? AND old.kind IN ('keepalive','idle_keepalive','compaction')
		AND old.state NOT IN ('pending','acknowledged','sent','unknown','unconfirmed')
		AND (old.kind <> 'compaction' OR old.rowid <> (
			SELECT newer.rowid FROM automation_intents newer WHERE newer.kind=old.kind AND newer.session_id=old.session_id
			ORDER BY newer.created_at DESC,newer.rowid DESC LIMIT 1
		))`, cutoff)
	if err != nil {
		return err
	}
	var deleteIDs []string
	for rows.Next() {
		var rowid int64
		var id, kind, sid, state, resultRaw string
		if scanErr := rows.Scan(&rowid, &id, &kind, &sid, &state, &resultRaw); scanErr != nil {
			rows.Close()
			return scanErr
		}
		receipt, _ := parseAutomationIntentReceipt(resultRaw)
		receiptState := strings.ToLower(strings.TrimSpace(receipt.State))
		if receiptState == "pending" || receiptState == "acknowledged" || receiptState == "sent" || receiptState == "unknown" || receiptState == "unconfirmed" {
			continue
		}
		if receipt.Anomaly || receipt.AttributionCertainty == "uncertain_cross_switch" {
			continue
		}
		if receipt.TurnID != "" && activeTurns[sid][receipt.TurnID] {
			continue
		}
		deleteIDs = append(deleteIDs, id)
	}
	if err = rows.Err(); err != nil {
		rows.Close()
		return err
	}
	rows.Close()

	if len(deleteIDs) > 0 {
		err = storage.Transaction(ctx, s.db, func(tx *sql.Tx) error {
			stmt, prepErr := tx.PrepareContext(ctx, `DELETE FROM automation_intents WHERE id=?`)
			if prepErr != nil {
				return prepErr
			}
			defer stmt.Close()
			for _, id := range deleteIDs {
				if _, execErr := stmt.ExecContext(ctx, id); execErr != nil {
					return execErr
				}
			}
			return nil
		})
		if err != nil {
			return err
		}
	}
	s.automationMu.Lock()
	if now.After(s.intentPrunedAt) {
		s.intentPrunedAt = now
	}
	s.automationMu.Unlock()
	return nil
}

func (s *NativeService) syncAutomationSessions(ctx context.Context, now time.Time) error {
	s.mu.Lock()
	revisions := make(map[string]uint64, len(s.cache))
	for id, cache := range s.cache {
		revisions[id] = cache.revision
	}
	s.mu.Unlock()
	sessions, err := s.kap.Sessions(ctx)
	if err != nil {
		return err
	}
	s.watchMu.Lock()
	defer s.watchMu.Unlock()
	s.mu.Lock()
	defer s.mu.Unlock()
	listed := make(map[string]bool, len(sessions))
	epoch := s.kap.connectionEpoch()
	for _, session := range sessions {
		id := session.ID
		listed[id] = !sessionIsArchivedOrDone(session)
		if !listed[id] && !s.cacheHeldLocked(id) {
			continue
		}
		activity := sessionActivityTime(session, now)
		cached, exists := s.cache[id]
		if exists && cached.revision != revisions[id] {
			continue
		}
		if !exists {
			s.cache[id] = cachedSession{session: session, baseState: stateFromSession(session), revision: 1, lastActivity: activity, lastAccess: now}
			continue
		}
		if cached.lastAccess.IsZero() {
			cached.lastAccess = now
		}
		previous := cached.session
		cached.session = session
		cached.baseState = stateFromSession(session)
		updated := session.UpdatedAt != previous.UpdatedAt
		if cached.liveEpoch == 0 || cached.liveEpoch != epoch || updated && (session.Phase == "idle" || session.Phase == "error") {
			cached.liveForeground = ""
			cached.ignoreTurnActivity = true
			cached.agent = nil
			cached.tasks, cached.tasksKnown = nil, nil
			cached.subagentTurns = nil
			cached.interactions = retainEndedInteractions(cached.interactions)
			cached.liveInteractionsCurrent = false
		}
		if cached.goalEpoch != 0 && (epoch == 0 || cached.goalEpoch != epoch || !s.mainAgentHeldLocked(id)) {
			cached.goal = nil
			cached.goalKnown = false
			cached.goalEpoch = 0
		}
		if updated {
			cached.ignoreTurnActivity = true
		}
		reduceSessionState(&cached)
		if session.UpdatedAt != previous.UpdatedAt || cached.session.Phase != previous.Phase {
			cached.revision++
			if session.UpdatedAt == previous.UpdatedAt {
				activity = now
			}
			cached.lastActivity = activity
			if activity.After(cached.lastAccess) {
				cached.lastAccess = activity
			}
		}
		s.cache[id] = cached
	}
	s.pruneSessionCacheLocked(now, listed)
	return nil
}

func (s *NativeService) automationHasActiveSessions() bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, cached := range s.cache {
		if !sessionIsArchivedOrDone(cached.session) && (cached.session.Busy || cached.session.Phase == "awaiting_approval") {
			return true
		}
	}
	return false
}

func (s *NativeService) automationTick(ctx context.Context, now time.Time) error {
	return s.automationScheduledTick(ctx, now, nil)
}

func (s *NativeService) automationScheduledTick(ctx context.Context, now time.Time, schedule *automationScanSchedule) error {
	s.automationMu.Lock()
	settings, err := s.automationSettings(ctx)
	s.automationMu.Unlock()
	if err != nil {
		return err
	}
	if s.isSafe() || s.isAutomationPausedForSwitch() {
		if schedule != nil {
			*schedule = automationScanSchedule{}
		}
		return nil
	}
	hasManualLease := s.hasActiveManualKeepAliveLease(ctx)
	var syncErr error
	needsScan := settings.IdleKeepAlive.Enabled || settings.Compaction.Enabled || settings.Recovery.Enabled || hasManualLease
	scanned := needsScan && schedule.scanDue(now, settings.Recovery)
	if scanned {
		// A quiet-to-active transition may occur immediately after a quiet poll.
		// Follow it with one normal-cadence scan for records flushed after the event.
		wake := schedule != nil && schedule.dirty && !schedule.active
		var result cache.ScanResult
		result, syncErr = s.cacheScan(ctx, now, wake)
		if syncErr == nil {
			syncErr = s.syncAutomationSessions(ctx, now)
		}
		if schedule != nil {
			schedule.lastScan = now
			schedule.nextPolicy = time.Time{}
			schedule.active = schedule.dirty || syncErr != nil || result.Steps > 0 || s.automationHasActiveSessions() || hasManualLease
			schedule.dirty = false
		}
	} else if !needsScan && schedule != nil {
		*schedule = automationScanSchedule{}
	}
	if !scanned || syncErr != nil {
		s.watchMu.Lock()
		s.mu.Lock()
		s.pruneSessionCacheLocked(now, nil)
		s.mu.Unlock()
		s.watchMu.Unlock()
	}
	if err = s.expireCompactions(ctx, now); err != nil {
		return err
	}
	// Run recovery BEFORE keepalive and compaction so quota refreshes always resume
	// interrupted real tasks first rather than spending quota on keepalive probes.
	recoveryErr := s.recoveryTick(ctx, settings, now)
	if settings.Recovery.Enabled || len(settings.Recovery.Entries) > 0 {
		if freshSettings, freshErr := s.automationSettings(ctx); freshErr == nil {
			settings = freshSettings
		}
	}
	if syncErr == nil && scanned && (settings.IdleKeepAlive.Enabled || settings.Compaction.Enabled || hasManualLease) {
		s.reconcilePendingProbeUsage(ctx, now)
		prefetch := s.prefetchAutomationTick(ctx, now)
		if settings.IdleKeepAlive.Enabled {
			s.authorizeBoundedAutoKeepAliveLeasesWithPrefetch(ctx, settings, now, prefetch)
		}
		for _, id := range s.automationSessionIDs() {
			if settings.IdleKeepAlive.Enabled || hasManualLease {
				schedule.consider(s.runIdleKeepAliveOnceWithPrefetch(ctx, settings, id, now, prefetch))
			}
			if settings.Compaction.Enabled {
				schedule.consider(s.runCompactionWithPrefetch(ctx, settings, id, now, prefetch))
			}
		}
	}
	return errors.Join(syncErr, s.pruneAutomationIntents(ctx, now), recoveryErr)
}

func (s *NativeService) runAutomation() {
	ticker := time.NewTicker(automationScanInterval)
	defer ticker.Stop()
	schedule := automationScanSchedule{}
	var lastTick time.Time
	for {
		var now time.Time
		select {
		case <-s.ctx.Done():
			return
		case <-s.automationWake:
			if schedule.dirty {
				continue
			}
			schedule.dirty = true
			if schedule.active || schedule.lastScan.IsZero() && time.Since(lastTick) < automationScanInterval {
				continue
			}
			now = time.Now()
			ticker.Reset(automationScanInterval)
		case now = <-ticker.C:
		}
		lastTick = now
		ctx, cancel := context.WithTimeout(s.ctx, 30*time.Second)
		if err := s.automationScheduledTick(ctx, now.UTC(), &schedule); err != nil && ctx.Err() == nil {
			s.bus.Publish("automation", map[string]any{"type": "scheduler.error", "state": "failed", "note": err.Error()})
		}
		cancel()
	}
}
