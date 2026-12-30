package desktop

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"strings"
	"time"

	"enhancedkimi/internal/cache"
)

const flashKeepAliveModel = "kimi-code/k3.2-flash"
const forkProbeText = "[保活]仅回复1，不调用工具"

// The fork inherits the parent's wire history. Use only the KAP turn carrying our
// prompt ID, never the copied steps or a turn number in the original session.
type forkProbeTurn struct {
	NativeTurn
	Items []struct {
		Type      string            `json:"type"`
		Text      string            `json:"text"`
		PromptIDs []string          `json:"prompt_ids"`
		ToolCalls []json.RawMessage `json:"tool_calls"`
		Debug     struct {
			Provider  string `json:"provider"`
			Model     string `json:"model"`
			RequestID string `json:"request_id"`
		} `json:"debug"`
	} `json:"items"`
}

func (t forkProbeTurn) matches(promptID string) bool {
	users := 0
	for _, it := range t.Items {
		if it.Type != "user_message" {
			continue
		}
		if it.Text != forkProbeText || len(it.PromptIDs) != 1 || it.PromptIDs[0] != promptID {
			return false
		}
		users++
	}
	return users == 1
}

func (t forkProbeTurn) officialReply() bool {
	if t.Error != nil || (t.Outcome != "completed" && !(t.Outcome == "" && t.Status == "completed")) || len(t.Items) == 0 {
		return false
	}
	last := t.Items[len(t.Items)-1]
	return last.Type == "assistant_message" && last.Debug.Provider == defaultManagedProviderID && last.Debug.Model == "k3.2-flash" && last.Debug.RequestID != ""
}

func (s *NativeService) forkProbeTurns(ctx context.Context, id string) ([]forkProbeTurn, error) {
	raw, err := s.kap.Request(ctx, http.MethodGet, "/sessions/"+url.PathEscape(id)+"/agents/main/turns?page_size=2", nil)
	if err != nil {
		return nil, err
	}
	var page struct {
		Turns []forkProbeTurn `json:"turns"`
	}
	err = json.Unmarshal(raw, &page)
	return page.Turns, err
}

func (job idleKeepAliveJob) ownsFork(f NativeSession) bool {
	return f.ID != job.sessionID && validateSessionOpenID(f.ID) == nil && f.Metadata["ekdKeepAliveProbe"] == job.intentID && f.Title == cache.KeepAliveForkTitle(job.intentID) && f.CWD == job.cwd
}

func (s *NativeService) archivedFork(ctx context.Context, job idleKeepAliveJob, id string) (NativeSession, bool) {
	if id == job.sessionID || validateSessionOpenID(id) != nil {
		return NativeSession{}, false
	}
	raw, err := s.kap.Request(ctx, http.MethodGet, "/sessions/"+url.PathEscape(id), nil)
	if err != nil {
		return NativeSession{}, false
	}
	f, err := decodeNativeSession(raw)
	return f, err == nil && f.ID == id && job.ownsFork(f) && f.Archived
}

func (s *NativeService) forkIdle(ctx context.Context, job idleKeepAliveJob, id string) bool {
	f, ok := s.archivedFork(ctx, job, id)
	return ok && !f.Busy && !f.MainTurnActive && f.Activity == "idle" && (f.PendingInteraction == "none" || f.PendingInteraction == "")
}

func (s *NativeService) prepareFork(ctx context.Context, job idleKeepAliveJob) (string, []string, error) {
	invalid := errors.New("无法核实保活副本")
	if job.binding.ProviderID != defaultManagedProviderID || normalizeBindingBaseURL(job.binding.BaseURL) != defaultManagedBaseURL || job.priorStep.Model != flashKeepAliveModel || !s.validFlashConfig(ctx) {
		return "", nil, invalid
	}
	parent, err := s.forkProbeTurns(ctx, job.sessionID)
	if err != nil || len(parent) == 0 || parent[len(parent)-1].TurnID != job.preLastTurnID || !parent[len(parent)-1].officialReply() {
		return "", nil, invalid
	}
	raw, err := s.kap.Request(ctx, http.MethodPost, "/sessions/"+url.PathEscape(job.sessionID)+":fork", map[string]any{
		"title": cache.KeepAliveForkTitle(job.intentID), "metadata": map[string]string{"ekdKeepAliveProbe": job.intentID},
	})
	if err != nil {
		return "", nil, err
	}
	f, err := decodeNativeSession(raw)
	if err != nil || !job.ownsFork(f) {
		return "", nil, invalid
	}
	err = s.updateAutomationReceipt(ctx, job.intentID, "pending", automationIntentReceipt{ProbeSessionID: f.ID}, time.Now().UTC())
	_ = s.kap.ArchiveSession(ctx, f.ID)
	if !s.forkIdle(ctx, job, f.ID) {
		return f.ID, nil, errForkArchive
	}
	if err != nil {
		return f.ID, nil, err
	}
	tools, err := s.kap.Tools(ctx, f.ID)
	if err != nil {
		return f.ID, nil, err
	}
	items, _ := tools["tools"].([]any)
	if len(items) == 0 {
		return f.ID, nil, invalid
	}
	names := make([]string, 0, len(items))
	for _, item := range items {
		fields, _ := item.(map[string]any)
		name, _ := fields["name"].(string)
		if strings.TrimSpace(name) == "" {
			return f.ID, nil, invalid
		}
		names = append(names, name)
	}
	history, err := s.forkProbeTurns(ctx, f.ID)
	if err != nil || len(history) == 0 || history[len(history)-1].TurnID != job.preLastTurnID || !history[len(history)-1].officialReply() {
		return f.ID, nil, invalid
	}
	return f.ID, names, nil
}

var errForkArchive = errors.New("保活副本归档状态未确认，请检查会话列表")

func (s *NativeService) validFlashConfig(ctx context.Context) bool {
	raw, err := s.kap.Request(ctx, http.MethodGet, "/config", nil)
	if err != nil {
		return false
	}
	var cfg struct {
		Models    map[string]struct{ Provider, Model string } `json:"models"`
		Providers map[string]struct {
			Type    string `json:"type"`
			BaseURL string `json:"base_url"`
			Base    string `json:"baseUrl"`
		} `json:"providers"`
	}
	if json.Unmarshal(raw, &cfg) != nil {
		return false
	}
	m := cfg.Models[flashKeepAliveModel]
	p := cfg.Providers[defaultManagedProviderID]
	base := firstNonEmpty(strings.TrimSpace(p.Base), strings.TrimSpace(p.BaseURL), defaultManagedBaseURL)
	return m.Provider == defaultManagedProviderID && m.Model == "k3.2-flash" && p.Type == "kimi" && normalizeBindingBaseURL(base) == defaultManagedBaseURL
}

func (s *NativeService) forkStillAuthorized(ctx context.Context, job idleKeepAliveJob, updated string) bool {
	binding, ok, err := s.resolveLivePrincipalBinding(ctx)
	if err != nil || !ok || !SameExecutionBinding(job.binding, binding) || !s.validFlashConfig(ctx) {
		return false
	}
	loaded, err := s.readSession(ctx, job.sessionID)
	if err != nil || !loaded.goalKnown || len(loaded.turns) == 0 || loaded.turns[len(loaded.turns)-1].TurnID != job.preLastTurnID || loaded.session.ID != job.sessionID || loaded.session.UpdatedAt != updated || loaded.session.CWD != job.cwd || sessionIsArchivedOrDone(loaded.session) || (loaded.session.Model != "" && loaded.session.Model != flashKeepAliveModel) {
		return false
	}
	snap := snapshotFromCache(loaded)
	if idleKeepAliveBlocked(snap, s.automationLive(ctx, snap)) || (loaded.goalEpoch != 0 && !s.liveGoalAllowsIdleKeepAlive(job.sessionID, loaded.goalEpoch)) {
		return false
	}
	settings, err := s.automationSettings(ctx)
	if err != nil {
		return false
	}
	record, err := s.loadSessionKeepAlive(ctx, job.sessionID)
	enabled, limit := effectiveIdleConfig(settings, record)
	return err == nil && enabled && record.LeaseID == job.leaseID && record.LastPrompt == job.message && record.AnchorAt == job.before.AnchorAt && record.UsedCount <= limit && !isKeepAliveTerminalStop(record.StoppedReason) && (record.UntilAt == "" || time.Now().Before(parseSortableOrRFC3339(record.UntilAt))) && !s.isSafe() && !s.isAutomationPausedForSwitch() && !s.isSessionRecoveryOwned(settings, job.sessionID)
}

func (s *NativeService) sendForkKeepAlive(job idleKeepAliveJob, updated string, release func()) {
	prep, done := context.WithTimeout(s.ctx, 12*time.Second)
	id, disabled, err := s.prepareFork(prep, job)
	ready := err == nil && s.forkStillAuthorized(prep, job, updated) && s.forkIdle(prep, job, id)
	done()
	if !ready {
		release()
		note := "无法确认副本、官方模型或原会话状态，已停止保活"
		if err == errForkArchive {
			note = err.Error()
		} else if id != "" {
			note = suffixKeepAliveNote(note, "已保留副本")
		}
		s.finishIdleKeepAlive(job, "", "cancelled", note, "unconfirmed", false, true)
		return
	}
	promptID := "ekd-keepalive-" + job.intentID
	ctx, submitted := context.WithTimeout(s.ctx, 5*time.Second)
	raw, err := s.kap.Request(ctx, http.MethodPost, "/sessions/"+url.PathEscape(id)+"/prompts", map[string]any{
		"prompt_id": promptID, "model": flashKeepAliveModel, "permission_mode": "manual", "disabled_tools": disabled,
		"content": []map[string]string{{"type": "text", "text": forkProbeText}},
	})
	submitted()
	var receipt struct {
		PromptID string `json:"prompt_id"`
	}
	state, note := keepAliveSent, "保活副本已发送，等待核对缓存用量"
	var native *NativeError
	if errors.As(err, &native) && native.Status == http.StatusTooManyRequests {
		release()
		s.finishIdleKeepAlive(job, "", "failed", "保活副本触发 429 限流，已停止保活", "probe_429", false, false)
		return
	}
	var transport *kapTransportError
	if (errors.As(err, &native) && native.Status >= 400 && native.Status < 500 && native.Status != http.StatusRequestTimeout) || (errors.As(err, &transport) && !kapRequestWasSent(err)) {
		release()
		s.finishIdleKeepAlive(job, "", "failed", "保活副本请求未被接受，已停止保活并保留副本", "unconfirmed", false, true)
		return
	}
	if err != nil || json.Unmarshal(raw, &receipt) != nil || receipt.PromptID != promptID {
		state, note = keepAliveUnknown, "副本提交结果待核实，正在查找对应回合"
	}
	ack, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	_ = s.updateAutomationReceipt(ack, job.intentID, state, automationIntentReceipt{State: state, Note: note}, time.Now().UTC())
	cancel()
	release()
	s.completeForkKeepAlive(job, id, promptID)
}

func (s *NativeService) completeForkKeepAlive(job idleKeepAliveJob, id, promptID string) {
	ctx, cancel := context.WithTimeout(s.ctx, s.keepAliveWindow())
	defer cancel()
	tick := time.NewTicker(s.idleKeepAlivePoll())
	defer tick.Stop()
	for {
		select {
		case <-ctx.Done():
			s.finishTimedOutFork(job, id, promptID)
			return
		case <-tick.C:
		}
		list, err := s.forkProbeTurns(ctx, id)
		if err != nil || len(list) == 0 {
			continue
		}
		t := list[len(list)-1]
		if t.TurnID == job.preLastTurnID {
			continue
		}
		if !terminalTurn(t.NativeTurn) {
			continue
		}
		if !job.matchesForkTurn(list, promptID) {
			s.finishIdleKeepAlive(job, "", keepAliveUnknown, "副本回合归属不明，已停止保活并保留副本", "unconfirmed", false, false)
			return
		}
		state, note, reason := settleForkProbe(&job, t)
		if reason == "" && s.forkIdle(ctx, job, id) {
			last, readErr := s.forkProbeTurns(ctx, id)
			if readErr == nil && len(last) == 2 && last[0].TurnID == job.preLastTurnID && last[1].TurnID == t.TurnID && last[1].matches(promptID) && last[1].officialReply() {
				_, err = s.kap.Request(ctx, http.MethodPost, "/sessions/"+url.PathEscape(id)+":delete", map[string]any{})
				if err != nil {
					note = suffixKeepAliveNote(note, "副本清理结果未确认")
				}
			}
		}
		s.finishIdleKeepAlive(job, "", state, note, reason, false, false)
		return
	}
}

func (job idleKeepAliveJob) matchesForkTurn(list []forkProbeTurn, promptID string) bool {
	return len(list) == 2 && job.preLastTurnID != "" && list[0].TurnID == job.preLastTurnID && list[1].TurnID != "" && list[1].TurnID != job.preLastTurnID && list[1].matches(promptID)
}

func (s *NativeService) finishTimedOutFork(job idleKeepAliveJob, id, promptID string) {
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	state, note, reason := keepAliveUnknown, "未能确认副本回合，已停止保活并保留副本", "unconfirmed"
	if f, owned := s.archivedFork(ctx, job, id); owned {
		list, err := s.forkProbeTurns(ctx, id)
		if err == nil && job.matchesForkTurn(list, promptID) {
			t := list[1]
			if terminalTurn(t.NativeTurn) {
				state, note, reason = settleForkProbe(&job, t)
			} else if f.Busy || f.MainTurnActive || f.Activity == "running" || t.Status == "running" || t.Status == "in_progress" {
				if t.hasToolCalls() {
					reason = "tool_call"
				}
				if s.kap.AbortPrompt(ctx, id, promptID) == nil {
					note = "已请求中止超时的副本保活，保留副本供核对"
				}
			}
		}
	}
	s.finishIdleKeepAlive(job, "", state, note, reason, false, false)
}

func (s *NativeService) reconcileRestartedFork(ctx context.Context, now time.Time, parent, intentID string, guard automationIntentGuard, receipt automationIntentReceipt) {
	state, note, reason := keepAliveUnknown, "重启后未能核实副本，本轮保活已停止", "unconfirmed"
	job := idleKeepAliveJob{intentID: intentID, sessionID: parent, preLastTurnID: guard.ExpectedTurnID}
	if receipt.ProbeSessionID != "" {
		snapshot, ok := s.automationSnapshot(parent)
		if !ok {
			return
		}
		job.cwd = snapshot.session.CWD
		check, cancel := context.WithTimeout(ctx, 3*time.Second)
		defer cancel()
		if _, owned := s.archivedFork(check, job, receipt.ProbeSessionID); owned {
			list, err := s.forkProbeTurns(check, receipt.ProbeSessionID)
			if err == nil && job.matchesForkTurn(list, "ekd-keepalive-"+intentID) && list[0].officialReply() && terminalTurn(list[1].NativeTurn) {
				for _, step := range list[0].Steps {
					if step.Usage != nil {
						job.priorStep.InputCacheRead = step.Usage.InputCacheRead
						job.priorStep.InputCacheCreation = step.Usage.InputCacheCreation
					}
				}
				state, note, reason = settleForkProbe(&job, list[1])
				if job.settledUsage != nil {
					job.settledUsage.LateReconciled = true
				}
				note = suffixKeepAliveNote(note, "重启后核对，本轮保活已停止")
			}
		}
	}
	// Retire only the exact reservation before resolving its duplicate-send barrier.
	s.idleStateMu.Lock()
	record, err := s.loadSessionKeepAlive(ctx, parent)
	if err == nil && record.LeaseID == guard.LeaseID && record.LastPrompt == idleKeepAlivePrompt+" #"+intentID {
		record.LastResult, record.LastNote = state, note
		record.StoppedReason, record.StoppedDetail = firstNonEmpty(reason, "unconfirmed"), note
		record.LeaseID = ""
		err = s.saveSessionKeepAlive(ctx, record, now)
	}
	s.idleStateMu.Unlock()
	if err != nil {
		return
	}
	_ = s.updateAutomationReceipt(ctx, intentID, state, automationIntentReceipt{State: state, Note: note, Usage: job.settledUsage, AnomalyReason: firstNonEmpty(reason, "restart_reconciled")}, now)
}

func (t forkProbeTurn) hasToolCalls() bool {
	for _, item := range t.Items {
		if item.Type == "tool_call" || len(item.ToolCalls) > 0 {
			return true
		}
	}
	return false
}

func settleForkProbe(job *idleKeepAliveJob, t forkProbeTurn) (string, string, string) {
	if t.Error != nil && t.Error.StatusCode == http.StatusTooManyRequests {
		return "failed", "保活副本触发 429 限流，已停止保活", "probe_429"
	}
	if t.hasToolCalls() {
		return keepAliveUnknown, "副本尝试使用工具，已停止保活", "tool_call"
	}
	if !t.officialReply() || t.Error != nil || len(t.Steps) != 1 || t.Steps[0].Usage == nil {
		return keepAliveUnknown, "副本未返回可确认的官方模型用量，已停止保活", "unconfirmed"
	}
	u := t.Steps[0].Usage
	step := cache.Step{Model: flashKeepAliveModel, InputOther: u.InputOther, InputCacheRead: u.InputCacheRead, InputCacheCreation: u.InputCacheCreation, Output: u.Output}
	cov := cache.EvaluateStepCacheCoverage(step, job.priorStep.InputCacheRead > 0 || job.priorStep.InputCacheCreation > 0)
	job.actualTokens = cov.TotalInput + u.Output
	job.settledUsage = &automationIntentUsage{Model: step.Model, InputOther: u.InputOther, InputCacheRead: u.InputCacheRead, InputCacheCreation: u.InputCacheCreation, Output: u.Output, Coverage: cov.Coverage}
	state, note := formatCoverageEvidence(cov, step)
	note = strings.Replace(note, "保活请求", "保活副本", 1)
	if u.Output > keepAliveMaxProbeOutput {
		return state, suffixKeepAliveNote(note, "副本输出超出预算"), "output_exceeded"
	}
	if state == keepAliveMiss {
		return state, note, "coverage_low"
	}
	if state != keepAliveHit {
		return state, note, "unconfirmed"
	}
	return state, note, ""
}
