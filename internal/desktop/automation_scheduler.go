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
	session         NativeSession
	revision        uint64
	lastActivity    time.Time
	approvals       int
	quota           bool
	quotaTurnID     string
	quotaDetectedAt string
	goal            json.RawMessage
	goalKnown       bool
}

func snapshotFromCache(cache cachedSession) automationSnapshot {
	if cache.baseState == nil {
		reduceSessionState(&cache)
	}
	quota := false
	quotaTurnID := ""
	quotaDetectedAt := ""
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
		}
	}
	return automationSnapshot{
		session: cache.session, revision: cache.revision, lastActivity: latestSessionActivity(cache),
		approvals: len(cache.approvals), quota: quota, quotaTurnID: quotaTurnID, quotaDetectedAt: quotaDetectedAt,
		goal: append(json.RawMessage(nil), cache.goal...), goalKnown: cache.goalKnown,
	}
}

func latestSessionActivity(cached cachedSession) time.Time {
	if updated := sessionActivityTime(cached.session, cached.lastActivity); updated.After(cached.lastActivity) {
		return updated
	}
	return cached.lastActivity
}

func (s *NativeService) automationSnapshot(id string) (automationSnapshot, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	cache, ok := s.cache[id]
	if !ok {
		return automationSnapshot{}, false
	}
	return snapshotFromCache(cache), true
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
	if len(raw) == 0 || string(raw) == "null" {
		return false
	}
	var goal struct {
		Status string `json:"status"`
		Budget struct {
			RemainingTokens        *float64 `json:"remainingTokens"`
			RemainingTurns         *float64 `json:"remainingTurns"`
			RemainingWallClockMs   *float64 `json:"remainingWallClockMs"`
			TokenBudgetReached     bool     `json:"tokenBudgetReached"`
			TurnBudgetReached      bool     `json:"turnBudgetReached"`
			WallClockBudgetReached bool     `json:"wallClockBudgetReached"`
			OverBudget             bool     `json:"overBudget"`
		} `json:"budget"`
	}
	if json.Unmarshal(raw, &goal) != nil {
		return true
	}
	if goal.Status != "" && goal.Status != "active" {
		return true
	}
	budget := goal.Budget
	if budget.OverBudget || budget.TokenBudgetReached || budget.TurnBudgetReached || budget.WallClockBudgetReached {
		return true
	}
	for _, remaining := range []*float64{budget.RemainingTokens, budget.RemainingTurns, budget.RemainingWallClockMs} {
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
	return snapshot.approvals > 0 || pending != "" && pending != "none"
}

func (s *NativeService) beginAutomation(ctx context.Context, kind, sessionID, revision string, now time.Time) (automationIntent, bool, error) {
	intent := automationIntent{
		ID: security.Random()[:24], Kind: kind, HostID: "native", SessionID: sessionID,
		ContextRevision: revision, State: "pending", CreatedAt: now, UpdatedAt: now,
	}
	result, err := s.db.ExecContext(ctx, `INSERT INTO automation_intents(id,kind,host_id,session_id,model_id,context_revision,state,created_at,updated_at,result)
		SELECT ?,?,?,?,?,?,?,?,?,'' WHERE ? <> 'compaction' OR NOT EXISTS (
			SELECT 1 FROM automation_intents WHERE kind='compaction' AND session_id=? AND state IN ('pending','acknowledged')
		)`, intent.ID, intent.Kind, intent.HostID, intent.SessionID, intent.ModelID, intent.ContextRevision,
		intent.State, storage.SortableTime(intent.CreatedAt), storage.SortableTime(intent.UpdatedAt), kind, sessionID)
	if err != nil {
		return intent, false, err
	}
	count, err := result.RowsAffected()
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

func (s *NativeService) updateAutomation(ctx context.Context, id, state, result string, now time.Time) error {
	_, err := s.db.ExecContext(ctx, `UPDATE automation_intents SET state=?,result=?,updated_at=? WHERE id=?`, state, result, storage.SortableTime(now), id)
	return err
}

func (s *NativeService) publishAutomationReceipt(kind, sessionID, state, note string) {
	s.bus.Publish("automation", map[string]any{"type": kind + "." + state, "kind": kind, "sessionId": sessionID, "state": state, "note": note})
}

func (s *NativeService) advanceCompaction(ctx context.Context, id, sessionID, expected, state, note, receipt string, now time.Time) error {
	s.compactionMu.Lock()
	defer s.compactionMu.Unlock()
	result, err := s.db.ExecContext(ctx, `UPDATE automation_intents SET state=?,result=?,updated_at=? WHERE id=? AND state=?`,
		state, note, storage.SortableTime(now), id, expected)
	if err != nil {
		return err
	}
	if updated, err := result.RowsAffected(); err != nil || updated == 0 {
		return err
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
	s.compactionMu.Lock()
	defer s.compactionMu.Unlock()
	var id string
	err := s.db.QueryRowContext(ctx, `UPDATE automation_intents SET state=?,result=?,updated_at=? WHERE id=(
		SELECT id FROM automation_intents WHERE kind='compaction' AND session_id=? AND state IN ('pending','acknowledged')
		ORDER BY created_at DESC,rowid DESC LIMIT 1) RETURNING id`,
		state, note, storage.SortableTime(time.Now().UTC()), frame.SessionID).Scan(&id)
	if err == nil {
		s.publishAutomationReceipt("compaction", frame.SessionID, state, note)
	}
}

func (s *NativeService) expireCompactions(ctx context.Context, now time.Time) error {
	rows, err := s.db.QueryContext(ctx, `SELECT id,session_id FROM automation_intents WHERE kind='compaction' AND state='acknowledged' AND updated_at<?`, storage.SortableTime(now.Add(-2*time.Minute)))
	if err != nil {
		return err
	}
	type expired struct{ id, sessionID string }
	items := []expired{}
	for rows.Next() {
		var item expired
		if err = rows.Scan(&item.id, &item.sessionID); err != nil {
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
		if err = s.advanceCompaction(ctx, item.id, item.sessionID, "acknowledged", "unknown", "压缩 ACK 后两分钟内未收到完成事件，结果 UNKNOWN，未自动重发", "未收到官方完成事件，结果 UNKNOWN", now); err != nil {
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
	current := snapshotFromCache(curCache)
	s.mu.Unlock()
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
	return snapshotFromCache(loaded), true, nil
}

func (s *NativeService) runCompaction(ctx context.Context, settings AutomationSettings, id string, now time.Time) (nextAt time.Time) {
	snapshot, ok := s.automationSnapshot(id)
	if !ok || sessionIsArchivedOrDone(snapshot.session) || goalBlocksIdle(snapshot) || compactionBlocked(snapshot, s.automationLive(ctx, snapshot)) || s.isIdleKeepAliveProtecting(ctx, settings, id, now) {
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
	idleAt := snapshot.lastActivity.Add(time.Duration(settings.Compaction.IdleMinutes) * time.Minute)
	if allowedAt.After(idleAt) {
		idleAt = allowedAt
	}
	if now.Before(idleAt) {
		return idleAt
	}
	nextAt = now.Add(automationScanInterval)
	snapshot, ok, err = s.refreshAutomationSnapshot(ctx, id, now)
	if err != nil || !ok || sessionIsArchivedOrDone(snapshot.session) || goalBlocksIdle(snapshot) || compactionBlocked(snapshot, s.automationLive(ctx, snapshot)) || s.isIdleKeepAliveProtecting(ctx, settings, id, now) || now.Sub(snapshot.lastActivity) < time.Duration(settings.Compaction.IdleMinutes)*time.Minute {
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
	intent, inserted, err := s.beginAutomation(ctx, "compaction", id, revision, now)
	if err != nil || !inserted {
		return
	}
	latest, ok := s.automationSnapshot(id)
	if !ok || latest.revision != snapshot.revision || latest.session.Busy || latest.session.MainTurnActive || pendingNativeInteraction(latest) || contextRevision(latest) != revision {
		_ = s.advanceCompaction(ctx, intent.ID, id, "pending", "cancelled", "压缩前出现新活动或审批，候选已失效", "", now)
		return
	}
	if err = s.WatchSessionInternal(id); err != nil {
		_ = s.advanceCompaction(ctx, intent.ID, id, "pending", "failed", "无法订阅压缩完成事件："+err.Error(), "", now)
		return now.Add(automationCooldown)
	}
	_, err = s.kap.Request(ctx, http.MethodPost, "/sessions/"+url.PathEscape(id)+":compact", map[string]any{})
	if err != nil {
		note := "官方未接受压缩请求：" + err.Error()
		nextAt = now.Add(automationCooldown)
		_ = s.advanceCompaction(ctx, intent.ID, id, "pending", "failed", note, note, now)
		return
	}
	_ = s.advanceCompaction(ctx, intent.ID, id, "pending", "acknowledged", "官方已接受压缩请求，等待完成事件", "ACK 不是完成，正在等待官方事件", now)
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
	if !s.intentPrunedAt.IsZero() && now.Sub(s.intentPrunedAt) < time.Hour {
		return nil
	}
	// Recovery rows are persistent state. Old compaction revisions also prevent
	// repeating an already completed compaction until the session changes.
	_, err := s.db.ExecContext(ctx, `DELETE FROM automation_intents AS old
		WHERE old.updated_at < ? AND old.kind IN ('keepalive','idle_keepalive','compaction')
		AND (old.kind <> 'compaction' OR old.rowid <> (
			SELECT newer.rowid FROM automation_intents newer WHERE newer.kind=old.kind AND newer.session_id=old.session_id
			ORDER BY newer.created_at DESC,newer.rowid DESC LIMIT 1
		))`, storage.SortableTime(now.Add(-automationIntentRetention)))
	if err == nil {
		s.intentPrunedAt = now
	}
	return err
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
	defer s.automationMu.Unlock()
	settings, err := s.automationSettings(ctx)
	if err != nil {
		return err
	}
	if s.isSafe() || s.isAutomationPausedForSwitch() {
		if schedule != nil {
			*schedule = automationScanSchedule{}
		}
		return nil
	}
	var syncErr error
	needsScan := settings.IdleKeepAlive.Enabled || settings.Compaction.Enabled || settings.Recovery.Enabled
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
			schedule.active = schedule.dirty || syncErr != nil || result.Steps > 0 || s.automationHasActiveSessions()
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
	if syncErr == nil && scanned && (settings.IdleKeepAlive.Enabled || settings.Compaction.Enabled) {
		for _, id := range s.automationSessionIDs() {
			if settings.IdleKeepAlive.Enabled {
				schedule.consider(s.runIdleKeepAliveOnce(ctx, settings, id, now))
			}
			if settings.Compaction.Enabled {
				schedule.consider(s.runCompaction(ctx, settings, id, now))
			}
		}
	}
	return errors.Join(syncErr, s.pruneAutomationIntents(ctx, now), s.recoveryTick(ctx, settings, now))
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
