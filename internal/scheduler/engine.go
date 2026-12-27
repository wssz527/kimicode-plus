package scheduler

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"enhancedkimi/internal/security"
	"enhancedkimi/internal/storage"
)

func isAutoPermissionMode(mode string) bool {
	return mode == "auto" || mode == "yolo"
}

func autoPermissionModeLabel(mode string) string {
	switch mode {
	case "auto":
		return "完全自动"
	case "yolo":
		return "必要时询问"
	default:
		return mode
	}
}

func gitWorktreeNeedsConfirm(status GitWorktreeStatus) bool {
	return strings.TrimSpace(status.Error) != "" || (status.IsGitRepo && !status.Clean)
}

func worktreeRiskMessage(permissionMode string, status GitWorktreeStatus, forPreflight bool) string {
	modeLabel := autoPermissionModeLabel(permissionMode)
	var risk string
	if errDetail := strings.TrimSpace(status.Error); errDetail != "" {
		risk = fmt.Sprintf("无法确认 Git 工作区状态（%s）", errDetail)
	} else {
		risk = fmt.Sprintf("Git 工作区存在 %d 处未提交改动", max(1, status.DirtyCount))
	}
	if forPreflight {
		return fmt.Sprintf("运行前校验失败：任务使用「%s」，但%s。可能修改或覆盖未提交文件，下一步：请先确认或清理工作区改动，或在编辑任务中勾选风险确认后保存。", modeLabel, risk)
	}
	return fmt.Sprintf("项目目录%s。使用「%s」可能修改或覆盖未提交文件，请先确认或清理工作区，或在勾选风险确认后再保存", risk, modeLabel)
}

type PromptAborter interface {
	// AbortPrompt aborts a single scheduled prompt without stopping unrelated
	// turns in a shared session. Host adapters implement this against
	// POST /sessions/{session_id}/prompts/{prompt_id}:abort.
	AbortPrompt(ctx context.Context, sessionID, promptID string) error
}

type Option func(*Engine)

func WithNow(fn func() time.Time) Option {
	return func(e *Engine) {
		if fn != nil {
			e.now = fn
		}
	}
}

func WithLocation(loc *time.Location) Option {
	return func(e *Engine) {
		if loc != nil {
			e.loc = loc
		}
	}
}

func WithMaxConcurrent(n int) Option {
	return func(e *Engine) {
		if n > 0 {
			e.maxConcurrent = clampInt(n, 1, MaxAllowedConcurrent)
			e.maxConcurrentOverride = true
		}
	}
}

func WithTickInterval(d time.Duration) Option {
	return func(e *Engine) {
		if d > 0 {
			e.tickInterval = d
		}
	}
}

func WithBusyWaitTimeout(d time.Duration) Option {
	return func(e *Engine) {
		if d > 0 {
			e.busyWaitTimeout = d
		}
	}
}

func WithPollInterval(d time.Duration) Option {
	return func(e *Engine) {
		if d > 0 {
			e.pollInterval = d
		}
	}
}

func WithCatchupGrace(d time.Duration) Option {
	return func(e *Engine) {
		if d >= 0 {
			e.catchupGrace = d
		}
	}
}

func WithPluginEnabled(fn func(pluginID string) bool) Option {
	return func(e *Engine) {
		if fn != nil {
			e.pluginEnabled = fn
		}
	}
}

func WithDefaultCWD(cwd string) Option {
	return func(e *Engine) {
		e.defaultCWD = strings.TrimSpace(cwd)
	}
}

func WithTimeoutScale(d time.Duration) Option {
	return func(e *Engine) {
		if d > 0 {
			e.timeoutScale = d
		}
	}
}

func WithGitChecker(fn func(ctx context.Context, cwd string) GitWorktreeStatus) Option {
	return func(e *Engine) {
		if fn != nil {
			e.gitChecker = fn
		}
	}
}

type Engine struct {
	store *Store
	exec  Executor

	now                   func() time.Time
	loc                   *time.Location
	maxConcurrent         int
	maxConcurrentOverride bool
	tickInterval          time.Duration
	busyWaitTimeout       time.Duration
	pollInterval          time.Duration
	catchupGrace          time.Duration
	timeoutScale          time.Duration
	pluginEnabled         func(string) bool
	gitChecker            func(ctx context.Context, cwd string) GitWorktreeStatus
	defaultCWD            string

	ctx    context.Context
	cancel context.CancelFunc
	wg     sync.WaitGroup

	slotMu       sync.Mutex
	runningSlots int
	slotChanged  chan struct{}

	mu          sync.Mutex
	activeTasks map[string]activeRun
	started     bool
	closed      bool
	pauseCount  int

	// turnEvidenceGrace bounds how long the observer waits for attribution
	// evidence (the ACK turn surfacing, or the history catching up) before the
	// run is declared unverifiable instead of completed.
	turnEvidenceGrace time.Duration
}

type activeRun struct {
	pluginID string
	runID    string
	cancel   context.CancelFunc
}

type SaveTaskInput struct {
	ID               string       `json:"id,omitempty"`
	Name             string       `json:"name"`
	Prompt           string       `json:"prompt"`
	CWD              string       `json:"cwd"`
	Mode             string       `json:"mode"`
	SessionID        string       `json:"sessionId,omitempty"`
	Model            string       `json:"model,omitempty"`
	Effort           string       `json:"effort,omitempty"`
	PermissionMode   string       `json:"permissionMode"`
	Schedule         ScheduleRule `json:"schedule"`
	MissedPolicy     string       `json:"missedPolicy"`
	ArchiveOnRead    *bool        `json:"archiveOnRead,omitempty"`
	TimeoutMinutes   *int         `json:"timeoutMinutes,omitempty"`
	MaxTurns         *int         `json:"maxTurns,omitempty"`
	ConfirmDirtyYolo bool         `json:"confirmDirtyYolo,omitempty"`
	Enabled          *bool        `json:"enabled,omitempty"`
}

func NewEngine(store *Store, exec Executor, opts ...Option) (*Engine, error) {
	if store == nil {
		return nil, errors.New("scheduler engine requires a store")
	}
	if exec == nil {
		return nil, errors.New("scheduler engine requires an executor")
	}
	ctx, cancel := context.WithCancel(context.Background())
	e := &Engine{
		store:             store,
		exec:              exec,
		now:               time.Now,
		loc:               time.Local,
		maxConcurrent:     DefaultMaxConcurrent,
		tickInterval:      5 * time.Second,
		busyWaitTimeout:   10 * time.Minute,
		pollInterval:      1 * time.Second,
		catchupGrace:      90 * time.Second,
		timeoutScale:      time.Minute,
		pluginEnabled:     func(string) bool { return true },
		gitChecker:        CheckGitWorktree,
		ctx:               ctx,
		cancel:            cancel,
		activeTasks:       map[string]activeRun{},
		turnEvidenceGrace: 15 * time.Second,
	}
	for _, opt := range opts {
		if opt != nil {
			opt(e)
		}
	}
	if _, err := store.RecoverInFlight(context.Background(), e.now().UTC()); err != nil {
		cancel()
		return nil, err
	}
	return e, nil
}

func (e *Engine) SetPluginEnabledChecker(fn func(pluginID string) bool) {
	e.mu.Lock()
	defer e.mu.Unlock()
	if fn != nil {
		e.pluginEnabled = fn
	}
}

func (e *Engine) isPluginEnabled(pluginID string) bool {
	e.mu.Lock()
	fn := e.pluginEnabled
	e.mu.Unlock()
	if fn == nil {
		return true
	}
	return fn(pluginID)
}

func (e *Engine) effectiveMaxConcurrent(ctx context.Context, pluginID string) int {
	prefs := e.store.GetPrefs(ctx, pluginID)
	if prefs.MaxConcurrent >= 1 && prefs.MaxConcurrent <= MaxAllowedConcurrent {
		if e.maxConcurrentOverride && prefs.MaxConcurrent == DefaultMaxConcurrent && e.maxConcurrent != DefaultMaxConcurrent {
			return e.maxConcurrent
		}
		return prefs.MaxConcurrent
	}
	if e.maxConcurrent > 0 {
		return e.maxConcurrent
	}
	return DefaultMaxConcurrent
}

func (e *Engine) acquireSlot(ctx context.Context, pluginID string) bool {
	for ctx.Err() == nil {
		e.slotMu.Lock()
		if e.slotChanged == nil {
			e.slotChanged = make(chan struct{})
		}
		changed := e.slotChanged
		e.slotMu.Unlock()

		limit := e.effectiveMaxConcurrent(ctx, pluginID)
		e.slotMu.Lock()
		if changed == e.slotChanged && ctx.Err() == nil && e.runningSlots < limit {
			e.runningSlots++
			e.slotMu.Unlock()
			return true
		}
		e.slotMu.Unlock()
		select {
		case <-changed:
		case <-ctx.Done():
			return false
		}
	}
	return false
}

func (e *Engine) releaseSlot() {
	e.slotMu.Lock()
	if e.runningSlots > 0 {
		e.runningSlots--
	}
	e.notifySlotsLocked()
	e.slotMu.Unlock()
}

func (e *Engine) wakeSlotWaiters() {
	e.slotMu.Lock()
	e.notifySlotsLocked()
	e.slotMu.Unlock()
}

func (e *Engine) notifySlotsLocked() {
	if e.slotChanged != nil {
		close(e.slotChanged)
		e.slotChanged = nil
	}
}

func (e *Engine) Start() {
	e.mu.Lock()
	if e.closed || e.started {
		e.mu.Unlock()
		return
	}
	e.started = true
	e.wg.Add(1)
	e.mu.Unlock()
	go func() {
		defer e.wg.Done()
		ticker := time.NewTicker(e.tickInterval)
		defer ticker.Stop()
		for {
			select {
			case <-e.ctx.Done():
				return
			case <-ticker.C:
				ctx, cancel := context.WithTimeout(e.ctx, 30*time.Second)
				_ = e.Tick(ctx)
				cancel()
			}
		}
	}()
}

func (e *Engine) Close() {
	e.mu.Lock()
	e.closed = true
	cancels := make([]context.CancelFunc, 0, len(e.activeTasks))
	for _, item := range e.activeTasks {
		cancels = append(cancels, item.cancel)
	}
	e.mu.Unlock()
	for _, cancel := range cancels {
		cancel()
	}
	e.cancel()
	e.wakeSlotWaiters()
	e.wg.Wait()
}

func (e *Engine) StopPlugin(ctx context.Context, pluginID string) error {
	e.mu.Lock()
	cancels := []context.CancelFunc{}
	for _, item := range e.activeTasks {
		if item.pluginID == pluginID {
			cancels = append(cancels, item.cancel)
		}
	}
	e.mu.Unlock()
	for _, cancel := range cancels {
		cancel()
	}
	return nil
}

func (e *Engine) DeletePluginData(ctx context.Context, pluginID string) error {
	_ = e.StopPlugin(ctx, pluginID)
	if err := e.store.DeletePluginData(ctx, pluginID); err != nil {
		return err
	}
	e.publishScheduleUpdate(pluginID, "plugin.cleared", "")
	return nil
}

// Pause temporarily suspends scheduled ticks (for example while switching
// accounts) and returns an idempotent resume callback.
func (e *Engine) Pause() func() {
	e.mu.Lock()
	e.pauseCount++
	e.mu.Unlock()
	var once sync.Once
	return func() {
		once.Do(func() {
			e.mu.Lock()
			if e.pauseCount > 0 {
				e.pauseCount--
			}
			e.mu.Unlock()
		})
	}
}

func (e *Engine) Paused() bool {
	e.mu.Lock()
	defer e.mu.Unlock()
	return e.pauseCount > 0
}

func (e *Engine) Tick(ctx context.Context) error {
	e.mu.Lock()
	closed := e.closed
	paused := e.pauseCount > 0
	e.mu.Unlock()
	if closed || paused || e.ctx.Err() != nil {
		return nil
	}
	now := e.now().UTC()
	due, err := e.store.DueTasks(ctx, now)
	if err != nil {
		return err
	}
	if len(due) == 0 {
		return nil
	}
	for _, task := range due {
		if !e.isPluginEnabled(task.PluginID) {
			continue
		}
		scheduledAt, _ := storage.ParseSortableTime(task.NextRunAt)
		nextTime, hasNext := NextRun(task.Schedule, now, e.loc)
		nextStr := ""
		if hasNext {
			nextStr = storage.SortableTime(nextTime)
		}
		nextEnabled := task.Enabled && (task.Schedule.Kind != "once" || hasNext)

		if e.isTaskActive(task.ID) {
			if err := e.store.UpdateTaskSchedule(ctx, task, nextEnabled, nextStr, now); err == nil {
				e.recordSkipped(ctx, task, TriggerScheduled, task.NextRunAt, FailureOverlap, "上一次运行尚未结束，已跳过本次重叠调度", now)
			}
			continue
		}

		missed := !scheduledAt.IsZero() && now.Sub(scheduledAt) > e.catchupGrace
		if missed && task.MissedPolicy == MissedSkip {
			if err := e.store.UpdateTaskSchedule(ctx, task, nextEnabled, nextStr, now); err == nil {
				label := scheduledAt.In(e.loc).Format("2006-01-02 15:04")
				e.recordSkipped(ctx, task, TriggerScheduled, task.NextRunAt, FailureMissed, fmt.Sprintf("错过预定时间（%s），按任务设置已跳过", label), now)
			}
			continue
		}

		limit := e.effectiveMaxConcurrent(ctx, task.PluginID)
		if e.activeTaskCount() >= limit {
			if err := e.store.UpdateTaskSchedule(ctx, task, nextEnabled, nextStr, now); err == nil {
				e.recordSkipped(ctx, task, TriggerScheduled, task.NextRunAt, FailureConcurrencyLimit,
					fmt.Sprintf("当前并发运行任务已达全局上限（%d），已跳过本次调度", limit), now)
			}
			continue
		}

		if err := e.store.UpdateTaskSchedule(ctx, task, nextEnabled, nextStr, now); err != nil {
			continue
		}
		triggerKind := TriggerScheduled
		if missed {
			triggerKind = TriggerCatchup
		}
		_, _ = e.dispatch(ctx, task, triggerKind, task.NextRunAt)
	}
	return nil
}

func (e *Engine) recordSkipped(ctx context.Context, task Task, triggerKind, scheduledFor, failureKind, message string, now time.Time) {
	stamp := storage.SortableTime(now)
	run := RunRecord{
		ID:             newID("run"),
		TaskID:         task.ID,
		PluginID:       task.PluginID,
		TaskName:       task.Name,
		TriggerKind:    triggerKind,
		Mode:           task.Mode,
		SessionID:      task.SessionID,
		Model:          task.Model,
		Effort:         task.Effort,
		PermissionMode: task.PermissionMode,
		Status:         RunSkipped,
		FailureKind:    failureKind,
		Message:        message,
		Unread:         true,
		ScheduledFor:   scheduledFor,
		StartedAt:      stamp,
		FinishedAt:     stamp,
	}
	if err := e.store.InsertRun(ctx, run); err != nil {
		return
	}
	_ = e.store.UpdateTaskLastResult(ctx, task.ID, stamp, RunSkipped, message, "", now)
	e.publishScheduleUpdate(task.PluginID, "run.finished", run.ID)
	e.maybePublishNotification(run)
}

func (e *Engine) isTaskActive(taskID string) bool {
	e.mu.Lock()
	defer e.mu.Unlock()
	_, ok := e.activeTasks[taskID]
	return ok
}

func (e *Engine) activeTaskCount() int {
	e.mu.Lock()
	defer e.mu.Unlock()
	return len(e.activeTasks)
}

func (e *Engine) runningTaskIDs(pluginID string) []string {
	e.mu.Lock()
	defer e.mu.Unlock()
	out := []string{}
	for taskID, item := range e.activeTasks {
		if item.pluginID == pluginID {
			out = append(out, taskID)
		}
	}
	return out
}

func (e *Engine) SaveTask(ctx context.Context, pluginID string, input SaveTaskInput) (TaskView, error) {
	now := e.now().UTC()
	name := strings.TrimSpace(input.Name)
	if name == "" || len([]rune(name)) > 120 {
		return TaskView{}, errors.New("任务名称必须为 1–120 个字符")
	}
	prompt := strings.TrimSpace(input.Prompt)
	if prompt == "" || len(prompt) > 200000 {
		return TaskView{}, errors.New("提示词必须为 1–200000 字节")
	}
	mode := strings.TrimSpace(input.Mode)
	if mode == "" {
		mode = ModeNewSession
	}
	if mode != ModeNewSession && mode != ModeBoundSession {
		return TaskView{}, errors.New("执行方式必须是 new_session 或 bound_session")
	}

	sessionID := strings.TrimSpace(input.SessionID)
	rawCWD := strings.TrimSpace(input.CWD)
	cwd := rawCWD
	if mode == ModeBoundSession {
		if sessionID == "" {
			return TaskView{}, errors.New("绑定会话模式需要选择目标会话")
		}
		if connected, _ := e.exec.KAPConnected(ctx); connected {
			sess, err := e.exec.GetSession(ctx, sessionID)
			if err != nil {
				return TaskView{}, fmt.Errorf("无法读取绑定会话：%w", err)
			}
			if liveDir := strings.TrimSpace(sess.CWD); liveDir != "" {
				cwd = liveDir
			}
		}
		if cwd == "" {
			cwd = e.defaultCWD
		}
		if cwd != "" {
			cwd = filepath.Clean(cwd)
		}
	} else {
		sessionID = ""
		if cwd == "" {
			cwd = e.defaultCWD
		}
		if cwd == "" || !filepath.IsAbs(cwd) {
			return TaskView{}, errors.New("项目目录必须是本机绝对路径")
		}
		info, err := os.Stat(cwd)
		if err != nil || !info.IsDir() {
			return TaskView{}, errors.New("项目目录不存在或不是文件夹")
		}
		cwd = filepath.Clean(cwd)
	}
	if rawCWD == "" || (cwd != "" && filepath.Clean(rawCWD) != cwd) {
		input.ConfirmDirtyYolo = false
	}

	permissionMode := strings.TrimSpace(input.PermissionMode)
	if permissionMode == "" {
		permissionMode = "manual"
	}
	if permissionMode != "manual" && permissionMode != "yolo" && permissionMode != "auto" {
		return TaskView{}, errors.New("权限模式只支持 manual、yolo 或 auto")
	}

	allowDirtyYolo := false
	if isAutoPermissionMode(permissionMode) && cwd != "" {
		gitStatus := e.gitChecker(ctx, cwd)
		if gitWorktreeNeedsConfirm(gitStatus) {
			if !input.ConfirmDirtyYolo {
				return TaskView{}, errors.New(worktreeRiskMessage(permissionMode, gitStatus, false))
			}
			allowDirtyYolo = true
		} else if input.ConfirmDirtyYolo {
			allowDirtyYolo = true
		}
	}

	missedPolicy := strings.TrimSpace(input.MissedPolicy)
	if missedPolicy == "" {
		missedPolicy = MissedCatchup
	}
	if missedPolicy != MissedCatchup && missedPolicy != MissedSkip {
		return TaskView{}, errors.New("错过运行策略只支持 catchup 或 skip")
	}

	rule, err := ValidateRule(input.Schedule)
	if err != nil {
		return TaskView{}, err
	}

	model := strings.TrimSpace(input.Model)
	effort := strings.TrimSpace(input.Effort)
	if model != "" {
		if models, mErr := e.exec.Models(ctx); mErr == nil && len(models) > 0 {
			var matched *ModelInfo
			for i := range models {
				if models[i].ID == model {
					matched = &models[i]
					break
				}
			}
			if matched == nil {
				return TaskView{}, errors.New("所选模型不在当前可用模型列表中")
			}
			if effort != "" && effort != "off" && effort != "on" && len(matched.SupportEfforts) > 0 {
				allowed := false
				for _, item := range matched.SupportEfforts {
					if item == effort {
						allowed = true
						break
					}
				}
				if !allowed {
					return TaskView{}, fmt.Errorf("模型 %s 不支持推理强度 %s", matched.Name, effort)
				}
			}
		}
	} else {
		effort = ""
	}

	var existing *Task
	id := strings.TrimSpace(input.ID)
	if id != "" {
		found, getErr := e.store.GetTask(ctx, pluginID, id)
		if getErr != nil {
			return TaskView{}, getErr
		}
		existing = &found
	} else {
		id = newID("task")
	}

	archiveOnRead := mode == ModeNewSession
	if input.ArchiveOnRead != nil {
		archiveOnRead = *input.ArchiveOnRead && mode == ModeNewSession
	} else if existing != nil {
		archiveOnRead = existing.ArchiveOnRead && mode == ModeNewSession
	}

	timeoutMinutes := DefaultTimeoutMinutes
	if existing != nil && existing.TimeoutMinutes > 0 {
		timeoutMinutes = existing.TimeoutMinutes
	}
	if input.TimeoutMinutes != nil {
		if *input.TimeoutMinutes < 1 || *input.TimeoutMinutes > MaxTimeoutMinutes {
			return TaskView{}, fmt.Errorf("单次超时必须在 1–%d 分钟之间", MaxTimeoutMinutes)
		}
		timeoutMinutes = *input.TimeoutMinutes
	}

	maxTurns := 0
	if existing != nil {
		maxTurns = existing.MaxTurns
	}
	if input.MaxTurns != nil {
		if *input.MaxTurns < 0 || *input.MaxTurns > 500 {
			return TaskView{}, errors.New("最大回合数必须在 0–500 之间（0 表示不限）")
		}
		maxTurns = *input.MaxTurns
	}

	enabled := true
	if input.Enabled != nil {
		enabled = *input.Enabled
	} else if existing != nil {
		enabled = existing.Enabled
	}

	nextRunAt := ""
	if enabled {
		nextTime, hasNext := NextRun(rule, now, e.loc)
		if !hasNext {
			if rule.Kind == "once" {
				return TaskView{}, errors.New("单次调度时间必须晚于当前时间")
			}
			return TaskView{}, errors.New("当前调度规则在有效日期范围内没有可执行时间")
		}
		nextRunAt = storage.SortableTime(nextTime)
	}

	stamp := storage.SortableTime(now)
	task := Task{
		ID:             id,
		PluginID:       pluginID,
		Name:           name,
		Prompt:         prompt,
		CWD:            cwd,
		Mode:           mode,
		SessionID:      sessionID,
		Model:          model,
		Effort:         effort,
		PermissionMode: permissionMode,
		Schedule:       rule,
		MissedPolicy:   missedPolicy,
		ArchiveOnRead:  archiveOnRead,
		TimeoutMinutes: timeoutMinutes,
		MaxTurns:       maxTurns,
		AllowDirtyYolo: allowDirtyYolo,
		Enabled:        enabled,
		NextRunAt:      nextRunAt,
		CreatedAt:      stamp,
		UpdatedAt:      stamp,
	}
	if existing != nil {
		task.LastRunAt = existing.LastRunAt
		task.LastStatus = existing.LastStatus
		task.LastSummary = existing.LastSummary
		task.LastSessionID = existing.LastSessionID
		task.CreatedAt = existing.CreatedAt
	}
	if err := e.store.SaveTask(ctx, task); err != nil {
		return TaskView{}, err
	}
	e.publishScheduleUpdate(pluginID, "task.saved", task.ID)
	return e.buildTaskView(ctx, task), nil
}

func (e *Engine) ToggleTask(ctx context.Context, pluginID, id string, enabled bool) (TaskView, error) {
	task, err := e.store.GetTask(ctx, pluginID, id)
	if err != nil {
		return TaskView{}, err
	}
	now := e.now().UTC()
	nextRunAt := ""
	if enabled {
		nextTime, hasNext := NextRun(task.Schedule, now, e.loc)
		if !hasNext {
			if task.Schedule.Kind == "once" {
				return TaskView{}, errors.New("单次任务时间已过，请编辑新的执行时间后再启用")
			}
			return TaskView{}, errors.New("当前调度规则在有效日期范围内没有可执行时间")
		}
		nextRunAt = storage.SortableTime(nextTime)
	}
	if err := e.store.UpdateTaskSchedule(ctx, task, enabled, nextRunAt, now); err != nil {
		return TaskView{}, err
	}
	task.Enabled = enabled
	task.NextRunAt = nextRunAt
	task.UpdatedAt = storage.SortableTime(now)
	e.publishScheduleUpdate(pluginID, "task.toggled", task.ID)
	return e.buildTaskView(ctx, task), nil
}

func (e *Engine) DeleteTask(ctx context.Context, pluginID, id string) error {
	e.mu.Lock()
	active, running := e.activeTasks[id]
	e.mu.Unlock()
	if running && active.pluginID == pluginID {
		active.cancel()
	}
	if err := e.store.DeleteTask(ctx, pluginID, id); err != nil {
		return err
	}
	e.publishScheduleUpdate(pluginID, "task.deleted", id)
	return nil
}

func (e *Engine) RunNow(ctx context.Context, pluginID, id string) (RunRecord, error) {
	if e.Paused() {
		return RunRecord{}, errors.New("账号切换中，定时任务已暂停，请稍后重试")
	}
	task, err := e.store.GetTask(ctx, pluginID, id)
	if err != nil {
		return RunRecord{}, err
	}
	if !e.isPluginEnabled(pluginID) {
		return RunRecord{}, errors.New("插件未启用，无法运行任务")
	}
	if e.isTaskActive(task.ID) {
		return RunRecord{}, errors.New("该任务正在运行中，请等待当前运行结束")
	}
	return e.dispatch(ctx, task, TriggerManual, "")
}

func (e *Engine) ListTaskViews(ctx context.Context, pluginID string) ([]TaskView, error) {
	tasks, err := e.store.ListTasks(ctx, pluginID)
	if err != nil {
		return nil, err
	}
	sessionTitles := map[string]string{}
	if connected, _ := e.exec.KAPConnected(ctx); connected {
		if sessions, sErr := e.exec.Sessions(ctx); sErr == nil {
			for _, s := range sessions {
				sessionTitles[s.ID] = s.Title
			}
		}
	}
	boundIDs := []string{}
	for _, t := range tasks {
		if t.Mode == ModeBoundSession && t.SessionID != "" {
			boundIDs = append(boundIDs, t.SessionID)
		}
	}
	stats, keepAliveEnabled, keepAliveMinutes := e.exec.SessionCacheStats(ctx, boundIDs)
	views := make([]TaskView, 0, len(tasks))
	for _, t := range tasks {
		views = append(views, enrichTaskView(t, sessionTitles, stats, keepAliveEnabled, keepAliveMinutes))
	}
	return views, nil
}

func (e *Engine) buildTaskView(ctx context.Context, task Task) TaskView {
	sessionTitles := map[string]string{}
	boundIDs := []string{}
	if task.Mode == ModeBoundSession && task.SessionID != "" {
		boundIDs = append(boundIDs, task.SessionID)
		if sess, err := e.exec.GetSession(ctx, task.SessionID); err == nil {
			sessionTitles[sess.ID] = sess.Title
		}
	}
	stats, keepAliveEnabled, keepAliveMinutes := e.exec.SessionCacheStats(ctx, boundIDs)
	return enrichTaskView(task, sessionTitles, stats, keepAliveEnabled, keepAliveMinutes)
}

func enrichTaskView(task Task, sessionTitles map[string]string, stats map[string]SessionCacheStat, keepAliveEnabled bool, keepAliveMinutes int) TaskView {
	view := TaskView{
		Task:             task,
		ScheduleSummary:  FormatScheduleSummary(task.Schedule),
		KeepAliveMinutes: keepAliveMinutes,
		KeepAliveEnabled: keepAliveEnabled,
	}
	if task.Mode == ModeBoundSession && task.SessionID != "" {
		view.SessionTitle = sessionTitles[task.SessionID]
		if stat, ok := stats[task.SessionID]; ok {
			if stat.KeepAliveMinutes > 0 {
				view.KeepAliveMinutes = stat.KeepAliveMinutes
			}
			view.KeepAliveEnabled = stat.KeepAliveEnabled
			if stat.LastRequestAt != nil {
				iso := storage.SortableTime(*stat.LastRequestAt)
				view.SessionLastRequestAt = &iso
			}
			if stat.IdleMinutes != nil {
				idle := *stat.IdleMinutes
				view.SessionIdleMinutes = &idle
				if view.KeepAliveMinutes > 0 {
					within := idle <= float64(view.KeepAliveMinutes)
					view.WithinKeepAlive = &within
				}
			}
		}
	}
	return view
}

func (e *Engine) dispatch(ctx context.Context, task Task, triggerKind, scheduledFor string) (RunRecord, error) {
	now := e.now().UTC()
	stamp := storage.SortableTime(now)
	run := RunRecord{
		ID:             newID("run"),
		TaskID:         task.ID,
		PluginID:       task.PluginID,
		TaskName:       task.Name,
		TriggerKind:    triggerKind,
		Mode:           task.Mode,
		SessionID:      task.SessionID,
		Model:          task.Model,
		Effort:         task.Effort,
		PermissionMode: task.PermissionMode,
		Status:         RunQueued,
		Message:        "等待执行槽位…",
		Unread:         true,
		ScheduledFor:   scheduledFor,
		StartedAt:      stamp,
	}

	e.mu.Lock()
	if e.closed {
		e.mu.Unlock()
		return RunRecord{}, errors.New("调度引擎已关闭")
	}
	if _, exists := e.activeTasks[task.ID]; exists {
		e.mu.Unlock()
		return RunRecord{}, errors.New("该任务正在运行中")
	}
	runCtx, runCancel := context.WithCancel(e.ctx)
	e.activeTasks[task.ID] = activeRun{pluginID: task.PluginID, runID: run.ID, cancel: runCancel}
	e.wg.Add(1)
	e.mu.Unlock()

	if err := e.store.InsertRun(ctx, run); err != nil {
		e.clearActive(task.ID, run.ID)
		runCancel()
		e.wg.Done()
		return RunRecord{}, err
	}
	_ = e.store.UpdateTaskLastResult(ctx, task.ID, stamp, RunQueued, run.Message, "", now)
	e.publishScheduleUpdate(task.PluginID, "run.queued", run.ID)

	go func() {
		defer e.wg.Done()
		defer runCancel()
		defer e.clearActive(task.ID, run.ID)
		e.executeRun(runCtx, task, run)
	}()
	return run, nil
}

func (e *Engine) clearActive(taskID, runID string) {
	e.mu.Lock()
	if cur, ok := e.activeTasks[taskID]; ok && cur.runID == runID {
		delete(e.activeTasks, taskID)
	}
	e.mu.Unlock()
}

func (e *Engine) preflightCheck(ctx context.Context, task Task) (bool, string) {
	connected, connReason := e.exec.KAPConnected(ctx)
	if !connected {
		detail := strings.TrimSpace(connReason)
		if detail == "" {
			detail = "本地服务未连接"
		}
		return false, fmt.Sprintf("运行前校验失败：官方客户端尚未接入（%s）。下一步：请启动 Kimi Code 并在「设置 → KimiCode+ → 状态与诊断」中重新接入或开启自动接入。", detail)
	}

	validAccount, accReason := e.exec.CheckAccount(ctx)
	if !validAccount {
		detail := strings.TrimSpace(accReason)
		if detail == "" {
			detail = "账号未登录或凭据已失效"
		}
		return false, fmt.Sprintf("运行前校验失败：当前账号不可用（%s）。下一步：请打开「设置 → 账户」重新登录或切换至有效账号。", detail)
	}

	if ok, dirMsg := e.checkTaskDirectoryRisk(ctx, task, nil); !ok {
		return false, dirMsg
	}

	if model := strings.TrimSpace(task.Model); model != "" {
		models, err := e.exec.Models(ctx)
		if err != nil {
			return false, fmt.Sprintf("运行前校验失败：无法读取官方模型列表（%s）。下一步：请确认官方客户端服务正常后重试。", err.Error())
		}
		found := false
		for _, item := range models {
			if item.ID == model {
				found = true
				break
			}
		}
		if !found {
			return false, fmt.Sprintf("运行前校验失败：任务指定的模型「%s」已不在官方可用模型列表中。下一步：请编辑任务重新选择可用模型，或在「设置 → 模型供应商」中恢复该模型。", model)
		}
	}

	return true, ""
}

func (e *Engine) checkTaskDirectoryRisk(ctx context.Context, task Task, liveSession *SessionInfo) (bool, string) {
	dirToCheck := strings.TrimSpace(task.CWD)
	allowDirty := task.AllowDirtyYolo
	if task.Mode == ModeBoundSession {
		var sess SessionInfo
		if liveSession != nil {
			sess = *liveSession
		} else {
			var err error
			sess, err = e.exec.GetSession(ctx, task.SessionID)
			if err != nil {
				return false, fmt.Sprintf("运行前校验失败：绑定的会话（%s）不存在或无法读取（%s）。下一步：请编辑任务重新绑定会话，或改为「新开会话」模式。", task.SessionID, err.Error())
			}
		}
		if liveDir := strings.TrimSpace(sess.CWD); liveDir != "" {
			allowDirty = allowDirty && dirToCheck != "" && filepath.Clean(liveDir) == filepath.Clean(dirToCheck)
			dirToCheck = liveDir
		} else if isAutoPermissionMode(task.PermissionMode) {
			return false, "运行前校验失败：无法确认绑定会话的项目目录，请重新绑定或切换为手动审批。"
		}
	}
	if task.Mode == ModeNewSession || dirToCheck != "" {
		if dirToCheck == "" || !filepath.IsAbs(dirToCheck) {
			return false, "运行前校验失败：项目目录无效。下一步：请编辑该任务并选择有效的本机绝对目录。"
		}
		info, err := os.Stat(dirToCheck)
		if err != nil || !info.IsDir() {
			return false, fmt.Sprintf("运行前校验失败：项目目录「%s」不存在或不是文件夹。下一步：请恢复该目录，或编辑任务重新选择工作目录。", dirToCheck)
		}
	}
	if isAutoPermissionMode(task.PermissionMode) && !allowDirty && dirToCheck != "" {
		gitStatus := e.gitChecker(ctx, dirToCheck)
		if gitWorktreeNeedsConfirm(gitStatus) {
			return false, worktreeRiskMessage(task.PermissionMode, gitStatus, true)
		}
	}
	return true, ""
}

func (e *Engine) executeRun(ctx context.Context, task Task, run RunRecord) {
	if !e.acquireSlot(ctx, task.PluginID) {
		e.finishRun(task, run, RunSkipped, FailureCancelled, "任务已取消或插件已停用", "")
		return
	}
	defer e.releaseSlot()

	if !e.isPluginEnabled(task.PluginID) {
		e.finishRun(task, run, RunSkipped, FailureCancelled, "插件已停用，已取消本次运行", "")
		return
	}
	if e.Paused() {
		e.finishRun(task, run, RunSkipped, FailureCancelled, "账号切换中，定时任务已暂停", "")
		return
	}

	run.Status = RunRunning
	run.Message = "正在执行运行前校验…"
	_ = e.store.UpdateRun(context.Background(), run)
	_ = e.store.UpdateTaskLastResult(context.Background(), task.ID, run.StartedAt, RunRunning, run.Message, "", e.now().UTC())
	e.publishScheduleUpdate(task.PluginID, "run.started", run.ID)

	if ok, preflightMsg := e.preflightCheck(ctx, task); !ok {
		e.finishRun(task, run, RunFailed, FailurePreflight, preflightMsg, "")
		return
	}

	prefs := e.store.GetPrefs(context.Background(), task.PluginID)
	if prefs.MinQuotaPercent > 0 {
		rem, known, _, detail := e.exec.QuotaRemainingPercent(ctx)
		if !known {
			msg := fmt.Sprintf("跳过（额度未知）：已设置最小剩余额度阈值 %d%%，但当前无法获取剩余额度，已保守跳过本次运行", prefs.MinQuotaPercent)
			if strings.TrimSpace(detail) != "" {
				msg += "（" + strings.TrimSpace(detail) + "）"
			}
			e.finishRun(task, run, RunSkipped, FailureQuotaInsufficient, msg, "")
			return
		}
		if rem < float64(prefs.MinQuotaPercent) {
			msg := fmt.Sprintf("跳过（额度不足）：当前剩余额度约 %.0f%%，低于阈值 %d%%", rem, prefs.MinQuotaPercent)
			if strings.TrimSpace(detail) != "" {
				msg += "（" + strings.TrimSpace(detail) + "）"
			}
			e.finishRun(task, run, RunSkipped, FailureQuotaInsufficient, msg, "")
			return
		}
	}

	timeoutMin := task.TimeoutMinutes
	if timeoutMin <= 0 {
		timeoutMin = DefaultTimeoutMinutes
	}
	execCtx, execCancel := context.WithTimeout(ctx, time.Duration(timeoutMin)*e.timeoutScale)
	defer execCancel()

	run.Message = "正在执行…"
	_ = e.store.UpdateRun(context.Background(), run)

	targetSessionID := task.SessionID
	if task.Mode == ModeNewSession {
		title := FormatScheduledSessionTitle(task.Name)
		sess, err := e.exec.CreateSession(execCtx, task.CWD, title, task.Model, task.Effort, task.PermissionMode)
		if err != nil {
			if errors.Is(execCtx.Err(), context.DeadlineExceeded) {
				e.finishRun(task, run, RunFailed, FailureTimeout, fmt.Sprintf("运行超时（超过单次超时限制 %d 分钟）", timeoutMin), "")
				return
			}
			e.finishRun(task, run, RunFailed, FailureExecution, "创建会话失败："+err.Error(), "")
			return
		}
		targetSessionID = sess.ID
		run.SessionID = sess.ID
		run.SessionTitle = sess.Title
		e.exec.RecordPluginActivity(context.Background(), task.PluginID, fmt.Sprintf("定时任务「%s」新建会话 %s", task.Name, sess.ID))
		_ = e.store.UpdateRun(context.Background(), run)
	} else {
		sess, ok, waitErr := e.waitForSessionIdle(execCtx, task, &run)
		if !ok {
			if errors.Is(execCtx.Err(), context.DeadlineExceeded) {
				e.finishRun(task, run, RunFailed, FailureTimeout, fmt.Sprintf("运行超时（超过单次超时限制 %d 分钟）", timeoutMin), targetSessionID)
				return
			}
			if ctx.Err() != nil {
				e.finishRun(task, run, RunSkipped, FailureCancelled, "任务已取消或插件已停用", "")
				return
			}
			if waitErr != nil {
				e.finishRun(task, run, RunFailed, FailureExecution, waitErr.Error(), "")
				return
			}
			e.finishRun(task, run, RunSkipped, FailureBusyTimeout, fmt.Sprintf("绑定会话持续忙碌超过 %s，已跳过本次运行", formatDuration(e.busyWaitTimeout)), "")
			return
		}
		if ok, dirMsg := e.checkTaskDirectoryRisk(execCtx, task, &sess); !ok {
			if errors.Is(execCtx.Err(), context.DeadlineExceeded) {
				e.finishRun(task, run, RunFailed, FailureTimeout, fmt.Sprintf("运行超时（超过单次超时限制 %d 分钟）", timeoutMin), targetSessionID)
				return
			}
			if ctx.Err() != nil {
				e.finishRun(task, run, RunSkipped, FailureCancelled, "任务已取消或插件已停用", targetSessionID)
				return
			}
			e.finishRun(task, run, RunFailed, FailurePreflight, dirMsg, targetSessionID)
			return
		}
	}

	outcome := e.sessionBaseline(execCtx, targetSessionID)
	outcome.mode = task.Mode

	expandedPrompt := ExpandPrompt(task.Prompt, e.now(), e.loc, task.LastRunAt, task.LastSummary)
	if ctx.Err() != nil || !e.isPluginEnabled(task.PluginID) {
		e.finishRun(task, run, RunSkipped, FailureCancelled, "任务已取消或插件已停用", targetSessionID)
		return
	}
	if e.Paused() {
		e.finishRun(task, run, RunSkipped, FailureCancelled, "账号切换中，定时任务已暂停", targetSessionID)
		return
	}
	receipt, err := e.exec.SendPrompt(execCtx, targetSessionID, expandedPrompt, task.Model, task.Effort, task.PermissionMode)
	if err != nil {
		if errors.Is(execCtx.Err(), context.DeadlineExceeded) {
			status, failureKind, msg := timeoutOutcome(timeoutMin, e.stopRemoteRun(targetSessionID, outcome, nil, task.MaxTurns))
			e.finishRun(task, run, status, failureKind, msg, targetSessionID)
			return
		}
		// StopPlugin, DeleteTask and safe mode cancel the run while the prompt is
		// still being delivered. That is a cancellation, not an execution failure,
		// and the remote prompt has to be stopped when ownership can be verified.
		if execCtx.Err() != nil || ctx.Err() != nil {
			status, failureKind, msg := cancelOutcome(e.stopRemoteRun(targetSessionID, outcome, nil, task.MaxTurns))
			e.finishRun(task, run, status, failureKind, msg, targetSessionID)
			return
		}
		e.finishRun(task, run, RunFailed, FailureExecution, "发送提示词失败："+err.Error(), targetSessionID)
		return
	}
	outcome.receipt = receipt
	e.exec.RecordPluginActivity(context.Background(), task.PluginID, fmt.Sprintf("定时任务「%s」向会话 %s 发送提示词", task.Name, targetSessionID))

	status, failureKind, msg := e.observeTurnOutcome(execCtx, ctx, targetSessionID, outcome, timeoutMin, task.MaxTurns)
	e.finishRun(task, run, status, failureKind, msg, targetSessionID)
}

func (e *Engine) waitForSessionIdle(ctx context.Context, task Task, run *RunRecord) (SessionInfo, bool, error) {
	deadline := e.now().Add(e.busyWaitTimeout)
	waitedNotice := false
	for {
		sess, err := e.exec.GetSession(ctx, task.SessionID)
		if err != nil {
			return SessionInfo{}, false, fmt.Errorf("无法读取绑定会话状态：%w", err)
		}
		if sess.Title != "" {
			run.SessionTitle = sess.Title
		}
		busy := sess.Busy || sess.MainTurnActive || (sess.PendingInteraction != "" && sess.PendingInteraction != "none")
		if !busy {
			return sess, true, nil
		}
		if !waitedNotice {
			waitedNotice = true
			run.Message = "绑定会话正在忙碌或等待交互，正在等待其空闲…"
			_ = e.store.UpdateRun(context.Background(), *run)
			e.publishScheduleUpdate(task.PluginID, "run.waiting", run.ID)
		}
		if e.now().After(deadline) {
			return SessionInfo{}, false, nil
		}
		select {
		case <-ctx.Done():
			return SessionInfo{}, false, ctx.Err()
		case <-time.After(e.pollInterval):
		}
	}
}

// sendOutcome ties one SendPrompt call to the session turns that belong to it.
// The receipt's user_message_id comes from the official prompt ACK; a run may
// only judge success or failure over turns it can prove are its own.
type sendOutcome struct {
	mode    string
	receipt SendPromptReceipt
	// anchor is the newest turn seen just before sending. It is only set when
	// a baseline read succeeded; an empty pre-send session owns every turn.
	anchor        string
	baselineKnown bool
}

// sessionBaseline reads the newest turn as the attribution anchor for a run.
// Transient read failures are retried: a missing anchor would leave the run
// unable to prove anything about its own outcome.
func (e *Engine) sessionBaseline(ctx context.Context, sessionID string) sendOutcome {
	var out sendOutcome
	for attempt := 0; attempt < 3; attempt++ {
		if attempt > 0 {
			select {
			case <-ctx.Done():
				return out
			case <-time.After(250 * time.Millisecond):
			}
		}
		turns, err := e.exec.GetSessionTurns(ctx, sessionID, 1)
		if err != nil {
			continue
		}
		if len(turns) == 0 {
			out.baselineKnown = true
			return out
		}
		if id := turns[len(turns)-1].TurnID; id != "" {
			out.anchor = id
			out.baselineKnown = true
		}
		return out
	}
	return out
}

// turnOwnership tracks which session turns belong to the current run. The
// preferred anchor is the ACK's user_message_id; for dedicated new sessions
// without an ACK, the pre-send baseline turn marks the boundary. Shared bound
// sessions require an ACK receipt so a manual turn cannot be mistaken for the
// scheduled run. Ownership stops before the next turn with a different
// user_message_id, and refuses to speculate if the same turn contains another
// user message or the page boundary scrolls out.
type turnOwnership struct {
	ackID              string
	baseline           sendOutcome
	resolved           bool
	boundary           string
	inclusive          bool
	firstTurnID        string
	ownerMsgIDs        map[string]bool
	superseded         bool
	endBoundary        string
	unverifiable       bool
	unverifiableReason string
	counted            map[string]bool
	count              int
	view               []TurnInfo
	hasOwned           bool
	lastOwned          TurnInfo
}

func (o *turnOwnership) update(turns []TurnInfo) {
	if len(turns) == 0 || o.unverifiable {
		return
	}
	if !o.resolved {
		o.resolve(turns)
	}
	if !o.resolved || o.unverifiable {
		o.view = nil
		return
	}
	start := 0
	if o.boundary != "" {
		idx := indexOfTurnID(turns, o.boundary)
		if idx < 0 {
			if o.superseded && o.endBoundary != "" {
				o.view = nil
				return
			}
			o.markUnverifiable("会话历史页边界已丢失，无法确认归属")
			return
		}
		start = idx
		if !o.inclusive {
			start++
		}
	}
	if start >= len(turns) {
		o.view = nil
		return
	}

	end := len(turns)
	if o.superseded {
		if o.endBoundary != "" {
			if idx := indexOfTurnID(turns, o.endBoundary); idx >= 0 {
				end = idx
			} else {
				o.view = nil
				return
			}
		} else {
			o.view = nil
			return
		}
	}
	if end <= start {
		o.view = nil
		return
	}

	if o.firstTurnID == "" {
		o.firstTurnID = turns[start].TurnID
	} else if turns[start].TurnID != o.firstTurnID {
		o.markUnverifiable("会话历史页边界已丢失，无法确认归属")
		return
	}

	firstIDs := distinctUserMessageIDs(turns[start])
	if o.ackID != "" {
		if hasForeignUserMessageID(turns[start], o.ackID) {
			o.markUnverifiable("同一回合包含其他用户消息，无法确认归属")
			return
		}
	} else if len(o.ownerMsgIDs) == 0 {
		if len(firstIDs) > 1 {
			o.markUnverifiable("同一回合包含其他用户消息，无法确认归属")
			return
		}
		if len(firstIDs) == 1 {
			o.ownerMsgIDs = map[string]bool{firstIDs[0]: true}
		}
	} else if o.isForeignUserTurn(turns[start]) {
		o.markUnverifiable("同一回合包含其他用户消息，无法确认归属")
		return
	}

	for i := start + 1; i < end; i++ {
		if o.isForeignUserTurn(turns[i]) {
			o.superseded = true
			o.endBoundary = turns[i].TurnID
			end = i
			break
		}
	}
	if end <= start {
		o.view = nil
		return
	}

	o.view = turns[start:end]
	if o.counted == nil {
		o.counted = make(map[string]bool, len(o.view))
	}
	for _, turn := range o.view {
		if turn.TurnID == "" {
			continue
		}
		if !o.counted[turn.TurnID] {
			o.counted[turn.TurnID] = true
			o.count++
		}
	}
	if o.count < len(o.view) {
		o.count = len(o.view)
	}
	o.hasOwned = true
	o.lastOwned = o.view[len(o.view)-1]
}

func (o *turnOwnership) resolve(turns []TurnInfo) {
	if o.ackID != "" {
		for i := len(turns) - 1; i >= 0; i-- {
			if turnHasUserMessageID(turns[i], o.ackID) {
				if hasForeignUserMessageID(turns[i], o.ackID) {
					o.markUnverifiable("同一回合包含其他用户消息，无法确认归属")
					return
				}
				o.ownerMsgIDs = map[string]bool{o.ackID: true}
				o.setBoundary(turns[i].TurnID, true)
				return
			}
		}
		return
	}
	if o.baseline.mode == ModeBoundSession {
		return
	}
	if !o.baseline.baselineKnown {
		return
	}
	o.setBoundary(o.baseline.anchor, o.baseline.anchor == "")
}

func (o *turnOwnership) setBoundary(boundary string, inclusive bool) {
	o.resolved = true
	o.boundary = boundary
	o.inclusive = inclusive
}

func (o *turnOwnership) markUnverifiable(reason string) {
	o.unverifiable = true
	o.unverifiableReason = reason
	o.view = nil
	o.hasOwned = false
	o.count = 0
}

func (o *turnOwnership) isForeignUserTurn(turn TurnInfo) bool {
	hasAny := false
	for _, raw := range turn.UserMessageIDs {
		id := strings.TrimSpace(raw)
		if id == "" {
			continue
		}
		hasAny = true
		if !o.ownerMsgIDs[id] {
			return true
		}
	}
	return hasAny && len(o.ownerMsgIDs) == 0
}

func (o *turnOwnership) canAbortSession() bool {
	return o != nil && o.resolved && !o.superseded && !o.unverifiable && o.count > 0
}

func distinctUserMessageIDs(turn TurnInfo) []string {
	var out []string
	for _, raw := range turn.UserMessageIDs {
		id := strings.TrimSpace(raw)
		if id == "" {
			continue
		}
		seen := false
		for _, existing := range out {
			if existing == id {
				seen = true
				break
			}
		}
		if !seen {
			out = append(out, id)
		}
	}
	return out
}

func hasForeignUserMessageID(turn TurnInfo, allowed string) bool {
	for _, raw := range turn.UserMessageIDs {
		if id := strings.TrimSpace(raw); id != "" && id != allowed {
			return true
		}
	}
	return false
}

func turnHasUserMessageID(turn TurnInfo, target string) bool {
	for _, raw := range turn.UserMessageIDs {
		if strings.TrimSpace(raw) == target {
			return true
		}
	}
	return false
}

func indexOfTurnID(turns []TurnInfo, id string) int {
	for i := range turns {
		if turns[i].TurnID == id {
			return i
		}
	}
	return -1
}

// observePageSize keeps the boundary turn visible for the whole observation:
// only the turns this run creates can push it towards the page head.
func observePageSize(maxTurns int) int {
	size := 20
	if maxTurns > 0 {
		size = max(size, maxTurns+8)
	} else {
		size = max(size, 38)
	}
	return size
}

func (e *Engine) observeTurnOutcome(execCtx, parentCtx context.Context, sessionID string, outcome sendOutcome, timeoutMin, maxTurns int) (string, string, string) {
	ackID := strings.TrimSpace(outcome.receipt.UserMessageID)
	grace := e.turnEvidenceGrace
	if grace <= 0 {
		grace = 15 * time.Second
	}
	sawBusy := false
	var idleWithoutProof time.Time
	ownership := &turnOwnership{ackID: ackID, baseline: outcome}
	unprovableMsg := "已发送提示词，但无法确认本次运行的执行结果（无官方消息回执且缺少可信基线），请打开会话查看实际执行情况"
	if ackID != "" {
		unprovableMsg = "已发送提示词，但无法确认本次运行的执行结果（未在会话历史中观测到对应回执回合），请打开会话查看实际执行情况"
	} else if outcome.mode == ModeBoundSession {
		unprovableMsg = "已发送提示词，但无法确认本次运行的执行结果（绑定会话缺少官方消息回执，无法验证回合归属），请打开会话查看实际执行情况"
	}
	for {
		if errors.Is(execCtx.Err(), context.DeadlineExceeded) {
			return timeoutOutcome(timeoutMin, e.stopRemoteRun(sessionID, outcome, ownership, maxTurns))
		}
		if parentCtx.Err() != nil {
			return cancelOutcome(e.stopRemoteRun(sessionID, outcome, ownership, maxTurns))
		}

		sess, err := e.exec.GetSession(execCtx, sessionID)
		if err != nil {
			if errors.Is(execCtx.Err(), context.DeadlineExceeded) {
				return timeoutOutcome(timeoutMin, e.stopRemoteRun(sessionID, outcome, ownership, maxTurns))
			}
			if parentCtx.Err() != nil {
				return cancelOutcome(e.stopRemoteRun(sessionID, outcome, ownership, maxTurns))
			}
			return RunFailed, FailureExecution, "读取会话执行状态失败：" + err.Error()
		}
		turns, tErr := e.exec.GetSessionTurns(execCtx, sessionID, observePageSize(maxTurns))
		if tErr == nil {
			ownership.update(turns)
		}
		if ownership.unverifiable {
			msg := unprovableMsg
			if ownership.unverifiableReason != "" {
				msg = fmt.Sprintf("已发送提示词，但无法确认本次运行的执行结果（%s），请打开会话查看实际执行情况", ownership.unverifiableReason)
			}
			return RunFailed, FailureExecution, msg
		}
		if ownership.count > 0 {
			if maxTurns > 0 && ownership.count > maxTurns {
				return maxTurnsOutcome(maxTurns, e.stopRemoteRun(sessionID, outcome, ownership, maxTurns))
			}
			for _, turn := range ownership.view {
				if turn.HasApproval {
					detail := "会话出现待批准操作，无人值守模式不会自动批准，请打开会话处理"
					if turn.ApprovalTitle != "" {
						detail = fmt.Sprintf("会话正在等待批准（%s），无人值守模式不会自动批准，请打开会话处理", turn.ApprovalTitle)
					}
					return RunAwaitingApproval, FailureNone, detail
				}
			}
		}
		if ownership.superseded {
			if ownership.hasOwned {
				if latestErr := ownership.lastOwned.ErrorMessage; latestErr != "" {
					return RunFailed, FailureExecution, "执行失败：" + latestErr
				}
				return RunCompleted, FailureNone, "已完成"
			}
			return RunFailed, FailureExecution, unprovableMsg
		}
		if (ownership.count > 0 || outcome.mode == ModeNewSession) && sess.PendingInteraction != "" && sess.PendingInteraction != "none" {
			return RunAwaitingApproval, FailureNone, fmt.Sprintf("会话处于等待交互状态（%s），无人值守模式不会自动批准，请打开会话处理", sess.PendingInteraction)
		}
		if sess.Busy || sess.MainTurnActive {
			sawBusy = true
			idleWithoutProof = time.Time{}
		} else if ownership.hasOwned {
			// Idle over turns this run owns: their outcome is real evidence.
			if latestErr := ownership.lastOwned.ErrorMessage; latestErr != "" {
				return RunFailed, FailureExecution, "执行失败：" + latestErr
			}
			return RunCompleted, FailureNone, "已完成"
		} else {
			// Idle without provable owned turns. Give the session history a
			// bounded grace period to catch up (including when idle from the
			// first poll) before declaring the run unverifiable.
			if idleWithoutProof.IsZero() {
				idleWithoutProof = e.now()
			}
			waitMore := false
			switch {
			case ownership.resolved, ackID != "", !sawBusy:
				waitMore = e.now().Sub(idleWithoutProof) <= grace
			}
			if !waitMore {
				return RunFailed, FailureExecution, unprovableMsg
			}
		}

		select {
		case <-execCtx.Done():
			if errors.Is(execCtx.Err(), context.DeadlineExceeded) {
				return timeoutOutcome(timeoutMin, e.stopRemoteRun(sessionID, outcome, ownership, maxTurns))
			}
			// StopPlugin, DeleteTask and safe mode cancel the run context. The
			// prompt is already sent, so the remote run must be stopped with an
			// independent context: this one is already cancelled.
			return cancelOutcome(e.stopRemoteRun(sessionID, outcome, ownership, maxTurns))
		case <-time.After(e.pollInterval):
		}
	}
}

type stopResult struct {
	stopped    bool
	superseded bool
	unverified bool
	err        error
}

// stopRemoteRun stops the scheduled prompt or session after timeout, max-turns,
// or cancellation. It prefers single-prompt abort when available and refuses to
// abort a whole session when turn attribution cannot be verified or a different
// follow-up prompt has already taken over.
func (e *Engine) stopRemoteRun(sessionID string, outcome sendOutcome, ownership *turnOwnership, maxTurns int) stopResult {
	sessionID = strings.TrimSpace(sessionID)
	if sessionID == "" {
		return stopResult{unverified: true}
	}
	if ownership != nil && ownership.superseded {
		return stopResult{superseded: true}
	}

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	ackID := strings.TrimSpace(outcome.receipt.UserMessageID)
	if promptID := strings.TrimSpace(outcome.receipt.PromptID); promptID != "" {
		if aborter, ok := e.exec.(PromptAborter); ok {
			if err := aborter.AbortPrompt(ctx, sessionID, promptID); err != nil {
				return stopResult{err: err}
			}
			return stopResult{stopped: true}
		}
	}

	// A shared session can receive a manual prompt between the history read and
	// cancellation. Never escalate an unavailable prompt abort to session cancel.
	if outcome.mode != ModeNewSession {
		return stopResult{unverified: true}
	}
	if ownership == nil {
		ownership = &turnOwnership{ackID: ackID, baseline: outcome}
	}
	turns, err := e.exec.GetSessionTurns(ctx, sessionID, observePageSize(maxTurns))
	if err != nil {
		return stopResult{unverified: true, err: fmt.Errorf("无法验证会话归属：%w", err)}
	}
	ownership.update(turns)
	if ownership.superseded {
		return stopResult{superseded: true}
	}
	if !ownership.canAbortSession() || len(ownership.view) == 0 || len(turns) == 0 {
		return stopResult{unverified: true}
	}
	if err := e.exec.AbortSession(ctx, sessionID); err != nil {
		return stopResult{err: err}
	}
	return stopResult{stopped: true}
}

func timeoutOutcome(timeoutMin int, stop stopResult) (string, string, string) {
	base := fmt.Sprintf("运行超时（超过单次超时限制 %d 分钟）", timeoutMin)
	switch {
	case stop.err != nil:
		if stop.unverified {
			return RunFailed, FailureTimeout, fmt.Sprintf("%s，且停止远端运行失败（%s），未整会话停止，请打开会话确认", base, stop.err.Error())
		}
		return RunFailed, FailureTimeout, fmt.Sprintf("%s，但停止远端运行失败（%s），请打开会话确认是否仍在执行", base, stop.err.Error())
	case stop.superseded:
		return RunFailed, FailureTimeout, fmt.Sprintf("%s，因会话已进入新的后续对话未整会话停止，请打开会话确认", base)
	case stop.unverified:
		return RunFailed, FailureTimeout, fmt.Sprintf("%s，因无法验证回合归属未整会话停止，请打开会话确认", base)
	default:
		return RunFailed, FailureTimeout, fmt.Sprintf("%s，已中止本次运行", base)
	}
}

func maxTurnsOutcome(maxTurns int, stop stopResult) (string, string, string) {
	base := fmt.Sprintf("已超过单次最大回合数限制（%d 回合）", maxTurns)
	switch {
	case stop.err != nil:
		if stop.unverified {
			return RunFailed, FailureMaxTurns, fmt.Sprintf("%s，且停止远端运行失败（%s），未整会话停止，请打开会话确认", base, stop.err.Error())
		}
		return RunFailed, FailureMaxTurns, fmt.Sprintf("%s，但停止远端运行失败（%s），请打开会话确认是否仍在执行", base, stop.err.Error())
	case stop.superseded:
		return RunFailed, FailureMaxTurns, fmt.Sprintf("%s，因会话已进入新的后续对话未整会话停止，请打开会话确认", base)
	case stop.unverified:
		return RunFailed, FailureMaxTurns, fmt.Sprintf("%s，因无法验证回合归属未整会话停止，请打开会话确认", base)
	default:
		return RunFailed, FailureMaxTurns, fmt.Sprintf("%s，已中止本次运行", base)
	}
}

func cancelOutcome(stop stopResult) (string, string, string) {
	switch {
	case stop.err != nil:
		if stop.unverified {
			return RunFailed, FailureCancelled, fmt.Sprintf("任务已取消或插件已停用，但停止远端运行失败（%s），未整会话停止，请打开会话确认", stop.err.Error())
		}
		return RunFailed, FailureCancelled, fmt.Sprintf("任务已取消或插件已停用，但停止远端运行失败（%s），请打开会话确认是否仍在执行", stop.err.Error())
	case stop.superseded:
		return RunSkipped, FailureCancelled, "任务已取消或插件已停用（会话已进入新的后续对话，未中止后续任务）"
	case stop.unverified:
		return RunFailed, FailureCancelled, "任务已取消或插件已停用，因无法验证回合归属未整会话停止，请打开会话确认是否仍在执行"
	default:
		return RunSkipped, FailureCancelled, "任务已取消或插件已停用"
	}
}

func (e *Engine) finishRun(task Task, run RunRecord, status, failureKind, message, sessionID string) {
	now := e.now().UTC()
	finished := storage.SortableTime(now)
	if sessionID != "" {
		run.SessionID = sessionID
	}
	run.Status = status
	run.FailureKind = failureKind
	run.Message = message
	run.FinishedAt = finished
	prefs := e.store.GetPrefs(context.Background(), task.PluginID)
	if status == RunCompleted && prefs.AutoMarkRead {
		run.Unread = false
	} else {
		run.Unread = true
	}
	_ = e.store.UpdateRun(context.Background(), run)
	_ = e.store.UpdateTaskLastResult(context.Background(), task.ID, finished, status, message, run.SessionID, now)
	e.publishScheduleUpdate(task.PluginID, "run.finished", run.ID)
	e.maybePublishNotification(run)
}

func (e *Engine) maybePublishNotification(run RunRecord) {
	notif, ok := BuildNotification(run)
	if !ok {
		return
	}
	e.exec.PublishEvent("schedule", map[string]any{
		"pluginId":     run.PluginID,
		"kind":         "run.notify",
		"id":           run.ID,
		"at":           storage.SortableTime(e.now().UTC()),
		"notification": notif,
	})
}

func (e *Engine) publishScheduleUpdate(pluginID, kind, targetID string) {
	e.exec.PublishEvent("schedule", map[string]any{
		"pluginId": pluginID,
		"kind":     kind,
		"id":       targetID,
		"at":       storage.SortableTime(e.now().UTC()),
	})
}

func canArchiveOnRead(run RunRecord) bool {
	return run.Mode == ModeNewSession && strings.TrimSpace(run.SessionID) != "" && !run.Archived &&
		(run.Status == RunCompleted || run.Status == RunFailed || run.Status == RunSkipped)
}

func (e *Engine) shouldArchiveRun(ctx context.Context, pluginID string, run RunRecord) bool {
	if !canArchiveOnRead(run) {
		return false
	}
	task, err := e.store.GetTask(ctx, pluginID, run.TaskID)
	if err != nil {
		return false
	}
	return task.ArchiveOnRead
}

func (e *Engine) archiveRunSession(ctx context.Context, pluginID string, run RunRecord) (bool, string) {
	if strings.TrimSpace(run.SessionID) == "" || run.Mode != ModeNewSession {
		return false, ""
	}
	if run.Archived {
		return true, ""
	}
	if err := e.exec.ArchiveSession(ctx, run.SessionID); err != nil {
		msg := "已标为已读，但归档官方会话失败：" + err.Error()
		_ = e.store.MarkRunArchived(ctx, pluginID, run.ID, false, msg)
		return false, msg
	}
	_ = e.store.MarkRunArchived(ctx, pluginID, run.ID, true, "")
	e.exec.RecordPluginActivity(context.Background(), pluginID, fmt.Sprintf("定时任务「%s」会话 %s 已归档", run.TaskName, run.SessionID))
	return true, ""
}

func (e *Engine) SchedulerAction(ctx context.Context, pluginID, action string, payload json.RawMessage) (any, error) {
	return e.Action(ctx, pluginID, action, payload)
}

func (e *Engine) Action(ctx context.Context, pluginID, action string, payload json.RawMessage) (any, error) {
	switch action {
	case "schedule.summary":
		// This cross-plugin view never accepts an owner, a filter or any run details from the caller.
		return e.store.UnreadSessionless(ctx, "kimicode-plus.scheduler")
	case "schedule.status":
		connected, reason := e.exec.KAPConnected(ctx)
		unread, err := e.store.UnreadCount(ctx, pluginID)
		if err != nil {
			return nil, err
		}
		return map[string]any{
			"kapConnected":   connected,
			"kapReason":      reason,
			"runningTaskIds": e.runningTaskIDs(pluginID),
			"unreadCount":    unread,
			"prefs":          e.store.GetPrefs(ctx, pluginID),
			"autoAttach":     e.exec.AutoAttachStatus(ctx),
		}, nil

	case "schedule.list":
		items, err := e.ListTaskViews(ctx, pluginID)
		if err != nil {
			return nil, err
		}
		connected, reason := e.exec.KAPConnected(ctx)
		unread, _ := e.store.UnreadCount(ctx, pluginID)
		return map[string]any{
			"items":          items,
			"total":          len(items),
			"kapConnected":   connected,
			"kapReason":      reason,
			"runningTaskIds": e.runningTaskIDs(pluginID),
			"unreadCount":    unread,
			"prefs":          e.store.GetPrefs(ctx, pluginID),
			"autoAttach":     e.exec.AutoAttachStatus(ctx),
		}, nil

	case "schedule.save":
		var input SaveTaskInput
		if err := json.Unmarshal(payload, &input); err != nil {
			return nil, errors.New("任务参数格式无效")
		}
		return e.SaveTask(ctx, pluginID, input)

	case "schedule.delete":
		var input struct {
			ID string `json:"id"`
		}
		if err := json.Unmarshal(payload, &input); err != nil || strings.TrimSpace(input.ID) == "" {
			return nil, errors.New("缺少任务 ID")
		}
		if err := e.DeleteTask(ctx, pluginID, strings.TrimSpace(input.ID)); err != nil {
			return nil, err
		}
		return map[string]any{"deleted": true, "id": strings.TrimSpace(input.ID)}, nil

	case "schedule.toggle":
		var input struct {
			ID      string `json:"id"`
			Enabled bool   `json:"enabled"`
		}
		if err := json.Unmarshal(payload, &input); err != nil || strings.TrimSpace(input.ID) == "" {
			return nil, errors.New("缺少任务 ID")
		}
		return e.ToggleTask(ctx, pluginID, strings.TrimSpace(input.ID), input.Enabled)

	case "schedule.runNow":
		var input struct {
			ID string `json:"id"`
		}
		if err := json.Unmarshal(payload, &input); err != nil || strings.TrimSpace(input.ID) == "" {
			return nil, errors.New("缺少任务 ID")
		}
		return e.RunNow(ctx, pluginID, strings.TrimSpace(input.ID))

	case "schedule.runs":
		var input struct {
			TaskID string `json:"taskId"`
			Limit  int    `json:"limit"`
		}
		if len(payload) > 0 && string(payload) != "null" {
			if err := json.Unmarshal(payload, &input); err != nil {
				return nil, errors.New("运行记录查询参数格式无效")
			}
		}
		items, err := e.store.ListRuns(ctx, pluginID, strings.TrimSpace(input.TaskID), input.Limit)
		if err != nil {
			return nil, err
		}
		unread, _ := e.store.UnreadCount(ctx, pluginID)
		return map[string]any{
			"items":       items,
			"total":       len(items),
			"unreadCount": unread,
			"prefs":       e.store.GetPrefs(ctx, pluginID),
		}, nil

	case "schedule.markRead":
		var input struct {
			ID      string `json:"id"`
			Read    *bool  `json:"read"`
			Archive *bool  `json:"archive"`
		}
		if err := json.Unmarshal(payload, &input); err != nil || strings.TrimSpace(input.ID) == "" {
			return nil, errors.New("缺少运行记录 ID")
		}
		runID := strings.TrimSpace(input.ID)
		read := true
		if input.Read != nil {
			read = *input.Read
		}
		allowArchive := true
		if input.Archive != nil {
			allowArchive = *input.Archive
		}
		run, err := e.store.GetRun(ctx, pluginID, runID)
		if err != nil {
			return nil, err
		}
		if err := e.store.MarkRunRead(ctx, pluginID, runID, read); err != nil {
			return nil, err
		}
		archived := run.Archived
		archiveErr := ""
		if read && allowArchive && e.shouldArchiveRun(ctx, pluginID, run) {
			archived, archiveErr = e.archiveRunSession(ctx, pluginID, run)
		}
		unread, _ := e.store.UnreadCount(ctx, pluginID)
		e.publishScheduleUpdate(pluginID, "runs.read", runID)
		return map[string]any{
			"unreadCount":  unread,
			"archived":     archived,
			"archiveError": archiveErr,
		}, nil

	case "schedule.archiveRun":
		var input struct {
			ID string `json:"id"`
		}
		if err := json.Unmarshal(payload, &input); err != nil || strings.TrimSpace(input.ID) == "" {
			return nil, errors.New("缺少运行记录 ID")
		}
		runID := strings.TrimSpace(input.ID)
		run, err := e.store.GetRun(ctx, pluginID, runID)
		if err != nil {
			return nil, err
		}
		if run.Mode != ModeNewSession || strings.TrimSpace(run.SessionID) == "" {
			return nil, errors.New("只有新开会话的运行记录支持归档对应会话")
		}
		archived, archiveErr := e.archiveRunSession(ctx, pluginID, run)
		e.publishScheduleUpdate(pluginID, "runs.archived", runID)
		if !archived && archiveErr != "" {
			return nil, errors.New(archiveErr)
		}
		return map[string]any{"archived": archived, "id": runID, "sessionId": run.SessionID}, nil

	case "schedule.markAllRead":
		unreadRuns, err := e.store.ListUnreadRuns(ctx, pluginID)
		if err != nil {
			return nil, err
		}
		if err := e.store.MarkAllRead(ctx, pluginID); err != nil {
			return nil, err
		}
		tasks, _ := e.store.ListTasks(ctx, pluginID)
		archiveEnabledByTask := map[string]bool{}
		for _, t := range tasks {
			archiveEnabledByTask[t.ID] = t.ArchiveOnRead
		}
		eligibleRuns := []RunRecord{}
		sessionIDs := []string{}
		seenSession := map[string]bool{}
		for _, run := range unreadRuns {
			if !canArchiveOnRead(run) {
				continue
			}
			if !archiveEnabledByTask[run.TaskID] {
				continue
			}
			eligibleRuns = append(eligibleRuns, run)
			if !seenSession[run.SessionID] {
				seenSession[run.SessionID] = true
				sessionIDs = append(sessionIDs, run.SessionID)
			}
		}
		archivedCount := 0
		archiveErr := ""
		if len(sessionIDs) > 0 {
			var err error
			if len(sessionIDs) == 1 {
				err = e.exec.ArchiveSession(ctx, sessionIDs[0])
			} else {
				err = e.exec.ArchiveSessions(ctx, sessionIDs)
			}
			if err != nil {
				archiveErr = "已全部标为已读，但批量归档官方会话失败：" + err.Error()
				for _, run := range eligibleRuns {
					_ = e.store.MarkRunArchived(ctx, pluginID, run.ID, false, archiveErr)
				}
			} else {
				archivedCount = len(sessionIDs)
				for _, run := range eligibleRuns {
					_ = e.store.MarkRunArchived(ctx, pluginID, run.ID, true, "")
				}
				e.exec.RecordPluginActivity(context.Background(), pluginID, fmt.Sprintf("批量归档 %d 个定时任务会话", archivedCount))
			}
		}
		e.publishScheduleUpdate(pluginID, "runs.readAll", "")
		return map[string]any{
			"unreadCount":   0,
			"archivedCount": archivedCount,
			"archiveError":  archiveErr,
		}, nil

	case "schedule.prefs":
		if len(payload) > 0 && string(payload) != "null" {
			var raw map[string]any
			if err := json.Unmarshal(payload, &raw); err != nil {
				return nil, errors.New("偏好设置格式无效")
			}
			cur := e.store.GetPrefs(ctx, pluginID)
			changed := false
			if val, has := raw["autoMarkRead"]; has {
				autoRead, ok := val.(bool)
				if !ok {
					return nil, errors.New("autoMarkRead 必须是布尔值")
				}
				cur.AutoMarkRead = autoRead
				changed = true
			}
			if val, has := raw["maxConcurrent"]; has {
				num, ok := val.(float64)
				if !ok || int(num) < 1 || int(num) > MaxAllowedConcurrent {
					return nil, fmt.Errorf("全局并发上限必须是 1–%d 的整数", MaxAllowedConcurrent)
				}
				cur.MaxConcurrent = int(num)
				changed = true
			}
			if val, has := raw["minQuotaPercent"]; has {
				num, ok := val.(float64)
				if !ok || int(num) < 0 || int(num) > 95 {
					return nil, errors.New("额度跳过阈值必须是 0–95 之间的百分比（0 表示关闭）")
				}
				cur.MinQuotaPercent = int(num)
				cur.MinQuotaPercentSet = true
				changed = true
			}
			if changed {
				if err := e.store.SetPrefs(ctx, pluginID, cur); err != nil {
					return nil, err
				}
				e.wakeSlotWaiters()
				e.publishScheduleUpdate(pluginID, "prefs.updated", "")
			}
		}
		return e.store.GetPrefs(ctx, pluginID), nil

	case "schedule.checkGit":
		var input struct {
			CWD string `json:"cwd"`
		}
		if len(payload) > 0 && string(payload) != "null" {
			if err := json.Unmarshal(payload, &input); err != nil {
				return nil, errors.New("目录参数格式无效")
			}
		}
		return e.gitChecker(ctx, strings.TrimSpace(input.CWD)), nil

	default:
		return nil, fmt.Errorf("未知的定时任务动作：%s", action)
	}
}

func newID(prefix string) string {
	token := security.Random()
	if len(token) > 16 {
		token = token[:16]
	}
	return prefix + "_" + token
}

func formatDuration(d time.Duration) string {
	if d%time.Minute == 0 && d >= time.Minute {
		return fmt.Sprintf("%d 分钟", int(d/time.Minute))
	}
	return d.Round(time.Second).String()
}
