package plugins

import (
	"context"
	"encoding/json"
	"fmt"
	"math"
	"net/http"
	"net/url"
	"regexp"
	"sort"
	"strings"
	"time"
)

// This file implements the API v2 surface whose behaviour lives in the core: the
// browser-view registry, the plugin command registry, attachment validation and
// the handoff preview. Every entry point is reached only through runAction,
// which applies the capability and install integrity checks first.

const (
	commandPattern  = `^[a-zA-Z][a-zA-Z0-9._-]{0,63}$`
	maxViewsPerPlug = 4
	attachmentMax   = 16
	commandArgLimit = 64 << 10
)

var (
	viewIDExpr      = regexp.MustCompile(`^[a-zA-Z0-9_-]{1,64}$`)
	commandNameExpr = regexp.MustCompile(commandPattern)
)

// browserView is one web view owned by one plugin. The core owns the record and
// its authorization; the Electron side owns the actual WebContentsView and is
// told what the core accepted.
type browserView struct {
	PluginID   string `json:"pluginId"`
	InstanceID string `json:"instanceId"`
	ID         string `json:"viewId"`
	URL        string `json:"url"`
	Visible    bool   `json:"visible"`
	Created    string `json:"createdAt"`
}

// owned is the shape every browser answer uses. The host applies an Electron
// operation only for the plugin named here, and that name comes from the
// identity token this call was authorized with — never from the request body.
// A plugin therefore cannot address another plugin's page by naming it.
func owned(view browserView) map[string]any {
	return map[string]any{
		"pluginId":   view.PluginID,
		"instanceId": view.InstanceID,
		"viewId":     view.ID,
		"url":        view.URL,
		"visible":    view.Visible,
		"createdAt":  view.Created,
	}
}

// validateBrowserURL accepts only http(s), bounds the length, and refuses embedded
// credentials, so a plugin cannot smuggle file:, data: or javascript: into the
// isolated browser session.
func validateBrowserURL(raw string) (string, error) {
	raw = strings.TrimSpace(raw)
	if raw == "" || len(raw) > 2048 {
		return "", apiError(http.StatusBadRequest, "PLUGIN_BROWSER_URL", "网页地址必须为 1–2048 个字符")
	}
	parsed, err := url.Parse(raw)
	if err != nil || (parsed.Scheme != "http" && parsed.Scheme != "https") || parsed.Host == "" {
		return "", apiError(http.StatusBadRequest, "PLUGIN_BROWSER_URL", "只允许有效的 http 或 https 地址")
	}
	if parsed.User != nil {
		return "", apiError(http.StatusBadRequest, "PLUGIN_BROWSER_URL", "网页地址不能包含账号或密码")
	}
	return parsed.String(), nil
}

// browserAction handles create, navigate, bounds, visibility, extraction and
// destruction of the caller's own views. A view id is scoped to its owner:
// another plugin's id is reported as missing, not denied, so the answer cannot be
// used to enumerate other plugins.
func (m *Manager) browserAction(ctx context.Context, id, action string, r *http.Request, params json.RawMessage) (any, error) {
	var input struct {
		ViewID     string  `json:"viewId"`
		InstanceID string  `json:"instanceId"`
		URL        string  `json:"url"`
		Visible    bool    `json:"visible"`
		X          float64 `json:"x"`
		Y          float64 `json:"y"`
		Width      float64 `json:"width"`
		Height     float64 `json:"height"`
		Mode       string  `json:"mode"`
		// Adapter is the site adapter a plugin asks the host to run against its
		// own view. The plugin supplies the source and the arguments; the core
		// only bounds and checks them, and the Electron side executes them in the
		// page with no access to the bridge.
		Adapter json.RawMessage `json:"adapter"`
	}
	if err := decodeInto(ctx, r, params, &input); err != nil {
		return nil, err
	}
	viewID := strings.TrimSpace(input.ViewID)
	instanceID := strings.TrimSpace(input.InstanceID)
	if !viewIDExpr.MatchString(instanceID) {
		return nil, apiError(http.StatusBadRequest, "PLUGIN_BROWSER_VIEW", "网页视图实例 ID 无效")
	}
	registryID := instanceID + "/" + viewID
	if action != "browser.open" && viewID == "" {
		return nil, apiError(http.StatusBadRequest, "PLUGIN_BROWSER_VIEW", "缺少 viewId")
	}
	if viewID != "" && !viewIDExpr.MatchString(viewID) {
		return nil, apiError(http.StatusBadRequest, "PLUGIN_BROWSER_VIEW", "viewId 只允许字母、数字、下划线和连字符")
	}
	switch action {
	case "browser.open":
		target, err := validateBrowserURL(input.URL)
		if err != nil {
			return nil, err
		}
		m.mu.Lock()
		if m.views == nil {
			m.views = map[string]map[string]*browserView{}
		}
		views := m.views[id]
		if views == nil {
			views = map[string]*browserView{}
			m.views[id] = views
		}
		if _, exists := views[registryID]; !exists && len(views) >= maxViewsPerPlug {
			m.mu.Unlock()
			return nil, apiError(http.StatusConflict, "PLUGIN_BROWSER_LIMIT", fmt.Sprintf("每个插件最多 %d 个网页视图", maxViewsPerPlug))
		}
		view := &browserView{PluginID: id, InstanceID: instanceID, ID: viewID, URL: target, Created: m.now().UTC().Format(time.RFC3339)}
		views[registryID] = view
		snapshot := *view
		m.mu.Unlock()
		return owned(snapshot), nil
	}
	m.mu.Lock()
	view := m.views[id][registryID]
	if view == nil {
		m.mu.Unlock()
		return nil, apiError(http.StatusNotFound, "PLUGIN_BROWSER_VIEW_MISSING", "没有这个网页视图")
	}
	switch action {
	case "browser.navigate":
		target, err := validateBrowserURL(input.URL)
		if err != nil {
			m.mu.Unlock()
			return nil, err
		}
		view.URL = target
		snapshot := *view
		m.mu.Unlock()
		return owned(snapshot), nil
	case "browser.back", "browser.forward", "browser.reload", "browser.openExternal":
		snapshot := *view
		m.mu.Unlock()
		return owned(snapshot), nil
	case "browser.bounds", "browser.visible":
		visible := input.Visible && input.Width > 0 && input.Height > 0
		view.Visible = visible
		snapshot := *view
		m.mu.Unlock()
		return owned(snapshot), nil
	case "browser.close":
		snapshot := *view
		delete(m.views[id], registryID)
		if len(m.views[id]) == 0 {
			delete(m.views, id)
		}
		m.mu.Unlock()
		answer := owned(snapshot)
		answer["closed"] = true
		return answer, nil
	case "browser.extract", "browser.adapter":
		// Both read the live page, which only the Electron side can do. The answer
		// names the exact view the core authorized, so the renderer cannot be
		// talked into reading a different one. An adapter also carries the source
		// it is asked to run, so the caller's own code travels with the answer
		// instead of being looked up anywhere.
		snapshot := *view
		m.mu.Unlock()
		answer := owned(snapshot)
		if action == "browser.adapter" {
			adapter, adapterErr := normalizeAdapter(input.Adapter)
			if adapterErr != nil {
				return nil, adapterErr
			}
			answer["adapter"] = adapter
		}
		return answer, nil
	}
	m.mu.Unlock()
	return nil, apiError(http.StatusBadRequest, "PLUGIN_ACTION_UNKNOWN", "未知的网页视图动作")
}

// releaseViews drops every view a plugin owns. The Electron side is torn down by
// the renderer when the plugin's scope is released; this registry is the core's
// half of the same transition, so a stopped plugin cannot be addressed again.
func (m *Manager) releaseViews(id string) {
	m.mu.Lock()
	defer m.mu.Unlock()
	delete(m.views, id)
}

// sessionWatch runs one watch or unwatch for a plugin, forwarding to the core
// only on the transition. The plugin's own count is what decides, so a plugin
// with two panes on one session sends one subscribe and one unsubscribe, and
// another plugin watching the same session is unaffected.
//
// The whole adjust-then-forward sequence holds sessionWatchMu. Two panes that
// open on the same session at the same time would otherwise both read zero,
// both claim the transition, and the one whose subscribe was refused would roll
// its count back while the other kept a stream it never opened.
func parseAgentIDs(raw any) ([]string, error) {
	if raw == nil {
		return nil, nil
	}
	list, ok := raw.([]any)
	if !ok {
		return nil, apiError(http.StatusBadRequest, "PLUGIN_PARAMS_INVALID", "agentIds 必须是字符串数组")
	}
	if len(list) > 32 {
		return nil, apiError(http.StatusBadRequest, "PLUGIN_PARAMS_INVALID", "单次最多订阅 32 个子代理")
	}
	seen := make(map[string]bool, len(list))
	out := make([]string, 0, len(list))
	for _, item := range list {
		text, ok := item.(string)
		if !ok {
			return nil, apiError(http.StatusBadRequest, "PLUGIN_PARAMS_INVALID", "agentIds 必须全部为非空字符串")
		}
		trimmed := strings.TrimSpace(text)
		if trimmed == "" || len(trimmed) > 200 || strings.ContainsAny(trimmed, "\x00\r\n") {
			return nil, apiError(http.StatusBadRequest, "PLUGIN_PARAMS_INVALID", "agentIds 包含无效代理 ID")
		}
		if !seen[trimmed] {
			seen[trimmed] = true
			out = append(out, trimmed)
		}
	}
	sort.Strings(out)
	return out, nil
}

func (m *Manager) watchActiveLocked(id, token string) error {
	if m.closed {
		return m.closedError()
	}
	if m.safe() {
		return apiError(http.StatusConflict, "SAFE_MODE", "安全模式下插件订阅不可用")
	}
	item := m.entries[id]
	if item == nil || item.state != StateEnabled {
		return apiError(http.StatusConflict, "PLUGIN_DISABLED", "插件未启用")
	}
	if token != "" && !subtleEqual(m.tokens[id], token) {
		return apiError(http.StatusConflict, "PLUGIN_DISABLED", "插件会话凭据已失效")
	}
	return nil
}

type watchActiveChecker interface {
	WatchActive(kind, sessionID, agentID, taskID string) bool
}

// watchGenChecker is implemented by the core when it tracks KAP subscription
// generations. A generation replaces the subscription that came before it, so a
// plugin-layer lease recorded against an older generation is dead even though a
// subscription with that key still exists: the new one belongs to whoever
// re-subscribed after the drop, not to this plugin.
type watchGenChecker interface {
	WatchGen(kind, sessionID, agentID, taskID string) uint64
}

func normalizeSessionWatchTargets(agentIDs []string) (wantMain bool, subAgents []string) {
	if len(agentIDs) == 0 {
		return true, nil
	}
	seen := make(map[string]bool, len(agentIDs))
	for _, raw := range agentIDs {
		aid := strings.TrimSpace(raw)
		if aid == "" {
			continue
		}
		if aid == "main" {
			wantMain = true
			continue
		}
		if !seen[aid] {
			seen[aid] = true
			subAgents = append(subAgents, aid)
		}
	}
	if !wantMain && len(subAgents) == 0 {
		return true, nil
	}
	sort.Strings(subAgents)
	return wantMain, subAgents
}

func (m *Manager) sessionWatch(ctx context.Context, id, token, sessionID string, agentIDs []string, watch bool) (map[string]any, error) {
	sessionID = strings.TrimSpace(sessionID)
	if sessionID == "" || len(sessionID) > 200 || strings.ContainsAny(sessionID, "\x00\r\n") {
		return nil, apiError(http.StatusBadRequest, "PLUGIN_SESSION_REQUIRED", "缺少会话 ID")
	}
	explicitAgents := len(agentIDs) > 0
	wantMain, subAgents := normalizeSessionWatchTargets(agentIDs)
	m.sessionWatchMu.Lock()
	defer m.sessionWatchMu.Unlock()
	m.mu.Lock()
	if watch {
		if err := m.watchActiveLocked(id, token); err != nil {
			m.mu.Unlock()
			return nil, err
		}
	}
	core := m.core
	if watch {
		if checker, ok := core.(watchActiveChecker); ok {
			var dead []string
			if wantMain && !checker.WatchActive("session", sessionID, "main", "") {
				dead = append(dead, "main")
			}
			for _, aid := range subAgents {
				if !checker.WatchActive("session", sessionID, aid, "") {
					dead = append(dead, aid)
				}
			}
			if len(dead) > 0 {
				m.dropSessionWatchLocked(sessionID, dead)
			}
		}
		// A lease from a replaced generation is stale even when the core still has
		// a subscription under the same key: drop this plugin's stale handles before
		// incrementing so the fresh subscribe is forwarded cleanly.
		if gen, ok := core.(watchGenChecker); ok {
			if wantMain {
				curGen := gen.WatchGen("session", sessionID, "main", "")
				if stored := m.storedSessionWatchGenLocked(id, sessionID, "main"); stored != curGen {
					if curGen == 0 {
						m.dropSessionWatchLocked(sessionID, []string{"main"})
					} else {
						m.pruneSessionWatchGensLocked(sessionID, []string{"main"}, curGen)
						if stored != 0 {
							m.dropPluginSessionWatchHandlesLocked(id, sessionID)
						}
					}
				}
			}
			for _, aid := range subAgents {
				curGen := gen.WatchGen("session", sessionID, aid, "")
				if stored := m.storedSessionWatchGenLocked(id, sessionID, aid); stored != curGen {
					if curGen == 0 {
						m.dropSessionWatchLocked(sessionID, []string{aid})
					} else {
						m.pruneSessionWatchGensLocked(sessionID, []string{aid}, curGen)
						if stored != 0 {
							m.dropSessionAgentWatchHandlesLocked(id, sessionID, aid)
						}
					}
				}
			}
		}
	}
	var mainForward, mainChanged bool
	var subTransitioned, subChanged []string
	if wantMain {
		mainForward, mainChanged = m.adjustSessionWatchLocked(id, sessionID, watch)
	}
	if len(subAgents) > 0 {
		subTransitioned, subChanged = m.adjustSessionAgentWatchLocked(id, sessionID, subAgents, watch)
	}
	if !watch {
		if gen, ok := core.(watchGenChecker); ok {
			if wantMain {
				if stored := m.storedSessionWatchGenLocked(id, sessionID, "main"); stored != 0 && stored != gen.WatchGen("session", sessionID, "main", "") {
					m.dropPluginSessionWatchHandlesLocked(id, sessionID)
					m.dropSessionWatchGenLocked(id, sessionID, []string{"main"})
					mainForward = false
					mainChanged = false
				}
			}
			if len(subAgents) > 0 {
				// Filter stale agent leases individually so one expired agent never
				// suppresses forwarding unwatch for other still-current agents in
				// the same mixed batch. A stale lease held under several local
				// handles disappears wholesale: keeping the extra handles would let
				// a later unwatch reach zero and cancel the subscription that
				// belongs to whoever re-subscribed after the generation change.
				staleSet := make(map[string]bool)
				for _, aid := range subAgents {
					if stored := m.storedSessionWatchGenLocked(id, sessionID, aid); stored != 0 && stored != gen.WatchGen("session", sessionID, aid, "") {
						staleSet[aid] = true
						m.dropSessionWatchGenLocked(id, sessionID, []string{aid})
						m.dropSessionAgentWatchHandlesLocked(id, sessionID, aid)
					}
				}
				if len(staleSet) > 0 {
					kept := subTransitioned[:0]
					for _, aid := range subTransitioned {
						if !staleSet[aid] {
							kept = append(kept, aid)
						}
					}
					subTransitioned = kept
					keptChanged := subChanged[:0]
					for _, aid := range subChanged {
						if !staleSet[aid] {
							keptChanged = append(keptChanged, aid)
						}
					}
					subChanged = keptChanged
				}
			}
		}
	}
	m.mu.Unlock()
	forward := mainForward || len(subTransitioned) > 0
	if !forward {
		return map[string]any{"sessionId": sessionID, "watching": watch, "forwarded": false}, nil
	}
	rollbackLocal := func() {
		if mainChanged {
			m.adjustSessionWatch(id, sessionID, !watch)
		}
		if len(subChanged) > 0 {
			m.adjustSessionAgentWatch(id, sessionID, subChanged, !watch)
		}
	}
	if core == nil {
		rollbackLocal()
		return nil, apiError(http.StatusServiceUnavailable, "PLUGIN_CORE_UNAVAILABLE", "核心服务尚未就绪，无法执行该动作")
	}
	action := "sessions.unwatch"
	if watch {
		action = "sessions.watch"
	}
	body := map[string]any{"id": sessionID}
	if len(subTransitioned) > 0 {
		if mainForward {
			forwardAgents := make([]string, 0, 1+len(subTransitioned))
			forwardAgents = append(forwardAgents, "main")
			forwardAgents = append(forwardAgents, subTransitioned...)
			body["agentIds"] = forwardAgents
		} else {
			body["agentIds"] = subTransitioned
		}
	} else if explicitAgents {
		body["agentIds"] = []string{"main"}
	}
	payload, _ := json.Marshal(body)
	value, err := core.Action(ctx, action, payload)
	if err != nil {
		rollbackLocal()
		return nil, coreFailure(action, err)
	}
	if watch {
		m.mu.Lock()
		staleErr := m.watchActiveLocked(id, token)
		var rbMainForward bool
		var rbSubTransitioned []string
		if staleErr != nil {
			if mainChanged {
				rbMainForward, _ = m.adjustSessionWatchLocked(id, sessionID, false)
			}
			if len(subChanged) > 0 {
				rbSubTransitioned, _ = m.adjustSessionAgentWatchLocked(id, sessionID, subChanged, false)
			}
		} else if gen, ok := core.(watchGenChecker); ok {
			// Record the generation the lease actually holds while still holding
			// sessionWatchMu, so a concurrent release cannot interleave between the
			// core answering and the lease being stamped.
			if wantMain {
				m.recordSessionWatchGenLocked(id, sessionID, "main", gen.WatchGen("session", sessionID, "main", ""))
			}
			for _, aid := range subAgents {
				m.recordSessionWatchGenLocked(id, sessionID, aid, gen.WatchGen("session", sessionID, aid, ""))
			}
		}
		m.mu.Unlock()
		if staleErr != nil {
			if rbMainForward || len(rbSubTransitioned) > 0 {
				rbBody := map[string]any{"id": sessionID}
				if len(rbSubTransitioned) > 0 {
					if rbMainForward {
						rbAgents := make([]string, 0, 1+len(rbSubTransitioned))
						rbAgents = append(rbAgents, "main")
						rbAgents = append(rbAgents, rbSubTransitioned...)
						rbBody["agentIds"] = rbAgents
					} else {
						rbBody["agentIds"] = rbSubTransitioned
					}
				} else if explicitAgents {
					rbBody["agentIds"] = []string{"main"}
				}
				rbPayload, _ := json.Marshal(rbBody)
				rbCtx, rbCancel := context.WithTimeout(context.Background(), 5*time.Second)
				_, _ = core.Action(rbCtx, "sessions.unwatch", rbPayload)
				rbCancel()
			}
			return nil, staleErr
		}
	}
	if result, ok := value.(map[string]any); ok {
		result["forwarded"] = true
		return result, nil
	}
	return map[string]any{"sessionId": sessionID, "watching": watch, "forwarded": true}, nil
}

func (m *Manager) adjustSessionAgentWatch(id, sessionID string, agentIDs []string, watch bool) ([]string, []string) {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.adjustSessionAgentWatchLocked(id, sessionID, agentIDs, watch)
}

func (m *Manager) adjustSessionAgentWatchLocked(id, sessionID string, agentIDs []string, watch bool) (transitioned []string, changed []string) {
	if m.sessionAgentWatches == nil {
		m.sessionAgentWatches = map[string]map[string]map[string]int{}
	}
	bySession := m.sessionAgentWatches[id]
	if bySession == nil && watch {
		bySession = map[string]map[string]int{}
		m.sessionAgentWatches[id] = bySession
	}
	if bySession == nil {
		return nil, nil
	}
	held := bySession[sessionID]
	if held == nil && watch {
		held = map[string]int{}
		bySession[sessionID] = held
	}
	if held == nil {
		return nil, nil
	}
	for _, aid := range agentIDs {
		switch {
		case watch:
			if held[aid] == 0 {
				transitioned = append(transitioned, aid)
			}
			held[aid] += 1
			changed = append(changed, aid)
		case held[aid] > 1:
			held[aid] -= 1
			changed = append(changed, aid)
		case held[aid] == 1:
			delete(held, aid)
			transitioned = append(transitioned, aid)
			changed = append(changed, aid)
		}
	}
	if len(held) == 0 {
		delete(bySession, sessionID)
	}
	if len(bySession) == 0 {
		delete(m.sessionAgentWatches, id)
	}
	return transitioned, changed
}

// dropSessionAgentWatchHandlesLocked removes every local handle one plugin
// holds on one agent lease, without producing a transition. It is how an
// expired multi-handle lease is retired wholesale so no later unwatch can hit
// zero and forward a cancellation for a subscription this plugin no longer owns.
func (m *Manager) dropSessionAgentWatchHandlesLocked(id, sessionID, agentID string) {
	bySession := m.sessionAgentWatches[id]
	if bySession == nil {
		return
	}
	held := bySession[sessionID]
	if held == nil {
		return
	}
	delete(held, agentID)
	if len(held) == 0 {
		delete(bySession, sessionID)
	}
	if len(bySession) == 0 {
		delete(m.sessionAgentWatches, id)
	}
}

// adjustSessionWatch applies one handle change and reports whether it is the
// plugin-wide transition that has to reach the core and whether the local count
// actually changed. It is also how a failed forward is rolled back, which is
// why it takes the direction rather than assuming a watch.
func (m *Manager) adjustSessionWatch(id, sessionID string, watch bool) (bool, bool) {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.adjustSessionWatchLocked(id, sessionID, watch)
}

func (m *Manager) adjustSessionWatchLocked(id, sessionID string, watch bool) (forward bool, changed bool) {
	if m.sessionWatches == nil {
		m.sessionWatches = map[string]map[string]int{}
	}
	held := m.sessionWatches[id]
	if held == nil {
		if !watch {
			return false, false
		}
		held = map[string]int{}
		m.sessionWatches[id] = held
	}
	switch {
	case watch:
		forward = held[sessionID] == 0
		held[sessionID] += 1
		changed = true
	case held[sessionID] > 1:
		held[sessionID] -= 1
		changed = true
	case held[sessionID] == 1:
		delete(held, sessionID)
		forward = true
		changed = true
	}
	if len(held) == 0 {
		delete(m.sessionWatches, id)
	}
	return forward, changed
}

func (m *Manager) dropTaskWatchLocked(key pluginTaskWatchKey) {
	for pluginID, held := range m.taskWatches {
		delete(held, key)
		if len(held) == 0 {
			delete(m.taskWatches, pluginID)
		}
	}
}

func (m *Manager) dropSessionWatchLocked(sid string, targets []string) {
	dropMain := false
	for _, aid := range targets {
		if strings.TrimSpace(aid) == "main" {
			dropMain = true
			break
		}
	}
	if dropMain {
		for pluginID, held := range m.sessionWatches {
			delete(held, sid)
			if len(held) == 0 {
				delete(m.sessionWatches, pluginID)
			}
		}
		for pluginID, held := range m.sessionWatchGens {
			delete(held, sid)
			if len(held) == 0 {
				delete(m.sessionWatchGens, pluginID)
			}
		}
	}
	for pluginID, bySession := range m.sessionAgentWatches {
		held := bySession[sid]
		if held == nil {
			continue
		}
		for _, aid := range targets {
			delete(held, strings.TrimSpace(aid))
		}
		if len(held) == 0 {
			delete(bySession, sid)
		}
		if len(bySession) == 0 {
			delete(m.sessionAgentWatches, pluginID)
		}
	}
	for pluginID, bySession := range m.sessionAgentWatchGens {
		held := bySession[sid]
		if held == nil {
			continue
		}
		for _, aid := range targets {
			delete(held, strings.TrimSpace(aid))
		}
		if len(held) == 0 {
			delete(bySession, sid)
		}
		if len(bySession) == 0 {
			delete(m.sessionAgentWatchGens, pluginID)
		}
	}
}

func (m *Manager) storedSessionWatchGenLocked(id, sid, aid string) uint64 {
	if aid == "" || aid == "main" {
		return m.sessionWatchGens[id][sid]
	}
	return m.sessionAgentWatchGens[id][sid][aid]
}

func (m *Manager) dropPluginSessionWatchHandlesLocked(id, sessionID string) {
	held := m.sessionWatches[id]
	if held == nil {
		return
	}
	delete(held, sessionID)
	if len(held) == 0 {
		delete(m.sessionWatches, id)
	}
}

// dropSessionWatchGenLocked clears generation leases for one session across
// plugins. curGen==0 means the core holds no subscription under the key at all,
// so every recorded lease is stale and disappears.
func (m *Manager) dropSessionWatchGenLocked(id, sid string, targets []string) {
	dropMain := len(targets) == 0
	var agentTargets []string
	for _, aid := range targets {
		trimmed := strings.TrimSpace(aid)
		if trimmed == "" || trimmed == "main" {
			dropMain = true
			continue
		}
		agentTargets = append(agentTargets, trimmed)
	}
	if dropMain {
		for pluginID, held := range m.sessionWatchGens {
			if id != "" && pluginID != id {
				continue
			}
			delete(held, sid)
			if len(held) == 0 {
				delete(m.sessionWatchGens, pluginID)
			}
		}
	}
	if len(agentTargets) > 0 || len(targets) == 0 {
		for pluginID, bySession := range m.sessionAgentWatchGens {
			if id != "" && pluginID != id {
				continue
			}
			held := bySession[sid]
			if held == nil {
				continue
			}
			if len(targets) == 0 {
				delete(bySession, sid)
			} else {
				for _, aid := range agentTargets {
					delete(held, aid)
				}
				if len(held) == 0 {
					delete(bySession, sid)
				}
			}
			if len(bySession) == 0 {
				delete(m.sessionAgentWatchGens, pluginID)
			}
		}
	}
}

// pruneSessionWatchGensLocked removes generation leases older than curGen
// across all plugins for one key, keeping leases that already match the live
// subscription generation (a lease taken by the native panel, for instance).
func (m *Manager) pruneSessionWatchGensLocked(sid string, targets []string, curGen uint64) {
	pruneMain := len(targets) == 0
	var agentTargets []string
	for _, aid := range targets {
		trimmed := strings.TrimSpace(aid)
		if trimmed == "" || trimmed == "main" {
			pruneMain = true
			continue
		}
		agentTargets = append(agentTargets, trimmed)
	}
	if pruneMain {
		for pluginID, held := range m.sessionWatchGens {
			if stored := held[sid]; stored != 0 && stored != curGen {
				delete(held, sid)
				m.dropPluginSessionWatchHandlesLocked(pluginID, sid)
			}
			if len(held) == 0 {
				delete(m.sessionWatchGens, pluginID)
			}
		}
	}
	if len(agentTargets) > 0 {
		for pluginID, bySession := range m.sessionAgentWatchGens {
			held := bySession[sid]
			if held == nil {
				continue
			}
			for _, aid := range agentTargets {
				if stored := held[aid]; stored != 0 && stored != curGen {
					delete(held, aid)
					m.dropSessionAgentWatchHandlesLocked(pluginID, sid, aid)
				}
			}
			if len(held) == 0 {
				delete(bySession, sid)
			}
			if len(bySession) == 0 {
				delete(m.sessionAgentWatchGens, pluginID)
			}
		}
	}
}

func (m *Manager) recordSessionWatchGenLocked(id, sid, aid string, gen uint64) {
	if gen == 0 {
		m.dropSessionWatchGenLocked(id, sid, []string{aid})
		return
	}
	if aid == "main" {
		if m.sessionWatchGens == nil {
			m.sessionWatchGens = map[string]map[string]uint64{}
		}
		if m.sessionWatchGens[id] == nil {
			m.sessionWatchGens[id] = map[string]uint64{}
		}
		m.sessionWatchGens[id][sid] = gen
		return
	}
	if m.sessionAgentWatchGens == nil {
		m.sessionAgentWatchGens = map[string]map[string]map[string]uint64{}
	}
	if m.sessionAgentWatchGens[id] == nil {
		m.sessionAgentWatchGens[id] = map[string]map[string]uint64{}
	}
	if m.sessionAgentWatchGens[id][sid] == nil {
		m.sessionAgentWatchGens[id][sid] = map[string]uint64{}
	}
	m.sessionAgentWatchGens[id][sid][aid] = gen
}

// DropWatch clears plugin-layer watch reference counts when the underlying KAP
// WebSocket replay is rejected by the host, so a consumer's retry forwards a
// fresh subscribe / task.watch instead of short-circuiting on a stale count.
func (m *Manager) DropWatch(kind, sessionID string, agentIDs []string, taskID string) {
	sid := strings.TrimSpace(sessionID)
	if sid == "" {
		return
	}
	m.sessionWatchMu.Lock()
	defer m.sessionWatchMu.Unlock()
	m.mu.Lock()
	defer m.mu.Unlock()
	checker, hasChecker := m.core.(watchActiveChecker)
	genChecker, hasGenChecker := m.core.(watchGenChecker)
	switch kind {
	case "task":
		tid := strings.TrimSpace(taskID)
		if tid == "" {
			return
		}
		aid := "main"
		if len(agentIDs) > 0 && strings.TrimSpace(agentIDs[0]) != "" {
			aid = strings.TrimSpace(agentIDs[0])
		}
		key := pluginTaskWatchKey{sessionID: sid, agentID: aid, taskID: tid}
		if hasGenChecker {
			curGen := genChecker.WatchGen("task", sid, aid, tid)
			if curGen == 0 {
				m.dropTaskWatchLocked(key)
				m.dropTaskWatchGenLocked(key)
				return
			}
			// Remove every lease recorded against an older generation; plugins that
			// already re-subscribed with the live generation keep their counts.
			for pluginID, held := range m.taskWatches {
				if stored := held[key]; stored > 0 {
					if storedGen := m.taskWatchGens[pluginID][key]; storedGen != 0 && storedGen != curGen {
						delete(held, key)
						delete(m.taskWatchGens[pluginID], key)
						if len(held) == 0 {
							delete(m.taskWatches, pluginID)
						}
						if len(m.taskWatchGens[pluginID]) == 0 {
							delete(m.taskWatchGens, pluginID)
						}
					}
				}
			}
			return
		}
		if hasChecker && checker.WatchActive("task", sid, aid, tid) {
			return
		}
		m.dropTaskWatchLocked(key)
	case "session":
		targets := agentIDs
		if len(targets) == 0 {
			targets = []string{"main"}
		}
		var dead []string
		for _, rawAid := range targets {
			aid := strings.TrimSpace(rawAid)
			if aid == "" {
				continue
			}
			dead = append(dead, aid)
		}
		if len(dead) == 0 {
			return
		}
		if hasGenChecker {
			for _, aid := range dead {
				curGen := genChecker.WatchGen("session", sid, aid, "")
				if curGen == 0 {
					// No live subscription at all: every plugin count under the key is stale.
					m.dropSessionWatchLocked(sid, []string{aid})
					m.dropSessionWatchGenLocked("", sid, []string{aid})
					continue
				}
				if aid == "main" {
					for pluginID, held := range m.sessionWatches {
						if stored := held[sid]; stored > 0 {
							if storedGen := m.sessionWatchGens[pluginID][sid]; storedGen != 0 && storedGen != curGen {
								delete(held, sid)
								delete(m.sessionWatchGens[pluginID], sid)
								if len(held) == 0 {
									delete(m.sessionWatches, pluginID)
								}
								if len(m.sessionWatchGens[pluginID]) == 0 {
									delete(m.sessionWatchGens, pluginID)
								}
							}
						}
					}
					continue
				}
				for pluginID, bySession := range m.sessionAgentWatches {
					held := bySession[sid]
					if held == nil || held[aid] == 0 {
						continue
					}
					if storedGen := m.sessionAgentWatchGens[pluginID][sid][aid]; storedGen != 0 && storedGen != curGen {
						delete(held, aid)
						delete(m.sessionAgentWatchGens[pluginID][sid], aid)
						if len(held) == 0 {
							delete(bySession, sid)
						}
						if len(bySession) == 0 {
							delete(m.sessionAgentWatches, pluginID)
						}
						if agents := m.sessionAgentWatchGens[pluginID][sid]; len(agents) == 0 {
							delete(m.sessionAgentWatchGens[pluginID], sid)
						}
						if byGen := m.sessionAgentWatchGens[pluginID]; len(byGen) == 0 {
							delete(m.sessionAgentWatchGens, pluginID)
						}
					}
				}
			}
			return
		}
		var active []string
		for _, aid := range dead {
			if hasChecker && checker.WatchActive("session", sid, aid, "") {
				continue
			}
			active = append(active, aid)
		}
		if len(active) == 0 {
			return
		}
		m.dropSessionWatchLocked(sid, active)
	}
}

// clearSessionWatchKeyLocked removes every plugin count and lease under one
// session key. The caller must hold sessionWatchMu; m.mu may be released around
// the call, so the map cleanup re-locks by itself.
func (m *Manager) clearSessionWatchKeyLocked(sid string, targets []string) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.dropSessionWatchLocked(sid, targets)
	m.dropSessionWatchGenLocked("", sid, targets)
}

func (m *Manager) dropTaskWatchGenLocked(key pluginTaskWatchKey) {
	for pluginID, held := range m.taskWatchGens {
		delete(held, key)
		if len(held) == 0 {
			delete(m.taskWatchGens, pluginID)
		}
	}
}

type pluginTaskWatchKey struct {
	sessionID string
	agentID   string
	taskID    string
}

func (m *Manager) taskWatch(ctx context.Context, id, token, sessionID, agentID, taskID string, sinceOffset, tailBytes *int64, watch bool) (any, error) {
	sid := strings.TrimSpace(sessionID)
	tid := strings.TrimSpace(taskID)
	if sid == "" {
		return nil, apiError(http.StatusBadRequest, "PLUGIN_SESSION_REQUIRED", "缺少会话 ID")
	}
	if tid == "" {
		return nil, apiError(http.StatusBadRequest, "PLUGIN_TASK_REQUIRED", "缺少任务 ID")
	}
	aid := strings.TrimSpace(agentID)
	if aid == "" {
		aid = "main"
	}
	m.sessionWatchMu.Lock()
	defer m.sessionWatchMu.Unlock()
	key := pluginTaskWatchKey{sessionID: sid, agentID: aid, taskID: tid}

	m.mu.Lock()
	if watch {
		if err := m.watchActiveLocked(id, token); err != nil {
			m.mu.Unlock()
			return nil, err
		}
	}
	core := m.core
	if core == nil {
		m.mu.Unlock()
		return nil, apiError(http.StatusServiceUnavailable, "PLUGIN_CORE_UNAVAILABLE", "核心服务尚未就绪，无法执行该动作")
	}
	if watch {
		if checker, ok := core.(watchActiveChecker); ok && !checker.WatchActive("task", sid, aid, tid) {
			m.dropTaskWatchLocked(key)
			m.dropTaskWatchGenLocked(key)
		}
	}
	if watch {
		if gen, ok := core.(watchGenChecker); ok {
			curGen := gen.WatchGen("task", sid, aid, tid)
			storedGen := m.taskWatchGens[id][key]
			if storedGen != curGen {
				if curGen == 0 {
					m.dropTaskWatchLocked(key)
					m.dropTaskWatchGenLocked(key)
				} else {
					for pluginID, held := range m.taskWatches {
						if held[key] > 0 {
							if g := m.taskWatchGens[pluginID][key]; g != 0 && g != curGen {
								delete(held, key)
								delete(m.taskWatchGens[pluginID], key)
								if len(held) == 0 {
									delete(m.taskWatches, pluginID)
								}
								if len(m.taskWatchGens[pluginID]) == 0 {
									delete(m.taskWatchGens, pluginID)
								}
							}
						}
					}
					if m.taskWatches[id][key] > 0 {
						if m.taskWatches == nil {
							m.taskWatches = map[string]map[pluginTaskWatchKey]int{}
						}
						if m.taskWatches[id] == nil {
							m.taskWatches[id] = map[pluginTaskWatchKey]int{}
						}
						m.taskWatches[id][key]++
					}
				}
			}
		}
	}
	// watch=false: a lease recorded against a replaced generation is not this
	// plugin's subscription any more, so it is dropped locally and never
	// forwarded as unwatch — the live subscription belongs to whoever
	// re-subscribed (the native panel, for instance).
	localStaleUnwatch := false
	if !watch {
		if gen, ok := core.(watchGenChecker); ok {
			curGen := gen.WatchGen("task", sid, aid, tid)
			storedGen := m.taskWatchGens[id][key]
			if storedGen != 0 && storedGen != curGen {
				localStaleUnwatch = true
			}
		}
	}
	forward := m.adjustTaskWatchLocked(id, key, watch)
	if localStaleUnwatch {
		m.dropTaskWatchLocked(key)
		m.dropTaskWatchGenLocked(key)
		forward = false
	}
	m.mu.Unlock()
	if !forward {
		return map[string]any{"watching": watch, "sessionId": sid, "agentId": aid, "taskId": tid}, nil
	}
	action := "tasks.watch"
	bodyMap := map[string]any{"id": sid, "agentId": aid, "taskId": tid}
	if !watch {
		action = "tasks.unwatch"
	} else {
		if sinceOffset != nil && *sinceOffset >= 0 {
			bodyMap["sinceOffset"] = *sinceOffset
		}
		if tailBytes != nil && *tailBytes > 0 {
			bodyMap["tailBytes"] = *tailBytes
		}
	}
	body, _ := json.Marshal(bodyMap)
	value, err := core.Action(ctx, action, body)
	if err != nil {
		m.adjustTaskWatch(id, key, !watch)
		return nil, coreFailure(action, err)
	}
	if watch {
		m.mu.Lock()
		staleErr := m.watchActiveLocked(id, token)
		rollbackForward := false
		if staleErr != nil {
			rollbackForward = m.adjustTaskWatchLocked(id, key, false)
		} else if gen, ok := core.(watchGenChecker); ok {
			curGen := gen.WatchGen("task", sid, aid, tid)
			if curGen == 0 {
				m.dropTaskWatchGenLocked(key)
			} else {
				if m.taskWatchGens == nil {
					m.taskWatchGens = map[string]map[pluginTaskWatchKey]uint64{}
				}
				if m.taskWatchGens[id] == nil {
					m.taskWatchGens[id] = map[pluginTaskWatchKey]uint64{}
				}
				m.taskWatchGens[id][key] = curGen
			}
		}
		m.mu.Unlock()
		if staleErr != nil {
			if rollbackForward {
				rbBody, _ := json.Marshal(map[string]any{"id": sid, "agentId": aid, "taskId": tid})
				rbCtx, rbCancel := context.WithTimeout(context.Background(), 5*time.Second)
				_, _ = core.Action(rbCtx, "tasks.unwatch", rbBody)
				rbCancel()
			}
			return nil, staleErr
		}
	}
	return value, nil
}

func (m *Manager) adjustTaskWatch(id string, key pluginTaskWatchKey, watch bool) bool {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.adjustTaskWatchLocked(id, key, watch)
}

func (m *Manager) adjustTaskWatchLocked(id string, key pluginTaskWatchKey, watch bool) bool {
	if m.taskWatches == nil {
		m.taskWatches = map[string]map[pluginTaskWatchKey]int{}
	}
	held := m.taskWatches[id]
	if held == nil {
		held = map[pluginTaskWatchKey]int{}
		m.taskWatches[id] = held
	}
	forward := false
	switch {
	case watch:
		forward = held[key] == 0
		held[key] += 1
	case held[key] > 1:
		held[key] -= 1
	case held[key] == 1:
		delete(held, key)
		forward = true
	}
	if len(held) == 0 {
		delete(m.taskWatches, id)
	}
	return forward
}

// releaseSessionWatches drops everything a plugin was watching, forwarding one
// unsubscribe per session and task it actually held.
func (m *Manager) releaseSessionWatches(ctx context.Context, id string) error {
	// Taking the transition lock keeps a watch that is already forwarding from
	// re-creating the count after the release read it, which would leave a
	// subscription nothing owns any more.
	m.sessionWatchMu.Lock()
	defer m.sessionWatchMu.Unlock()
	m.mu.Lock()
	held := m.sessionWatches[id]
	heldGens := m.sessionWatchGens[id]
	heldAgents := m.sessionAgentWatches[id]
	heldAgentGens := m.sessionAgentWatchGens[id]
	heldTasks := m.taskWatches[id]
	heldTaskGens := m.taskWatchGens[id]
	core := m.core
	genChecker, hasGenChecker := core.(watchGenChecker)
	if hasGenChecker {
		// A lease whose generation no longer matches the live subscription belongs
		// to whoever re-subscribed after this plugin's stream was dropped, so it is
		// dropped locally and never released at the core.
		filtered := map[string]int{}
		for sid := range held {
			if storedGen := heldGens[sid]; storedGen != 0 && storedGen != genChecker.WatchGen("session", sid, "main", "") {
				continue
			}
			filtered[sid] = held[sid]
		}
		held = filtered
		filteredAgents := map[string]map[string]int{}
		for sid, agents := range heldAgents {
			kept := map[string]int{}
			for aid := range agents {
				if storedGen := heldAgentGens[sid][aid]; storedGen != 0 && storedGen != genChecker.WatchGen("session", sid, aid, "") {
					continue
				}
				kept[aid] = agents[aid]
			}
			if len(kept) > 0 {
				filteredAgents[sid] = kept
			}
		}
		heldAgents = filteredAgents
		filteredTasks := map[pluginTaskWatchKey]int{}
		for key := range heldTasks {
			if storedGen := heldTaskGens[key]; storedGen != 0 && storedGen != genChecker.WatchGen("task", key.sessionID, key.agentID, key.taskID) {
				continue
			}
			filteredTasks[key] = heldTasks[key]
		}
		heldTasks = filteredTasks
	}
	delete(m.sessionWatches, id)
	delete(m.sessionWatchGens, id)
	delete(m.sessionAgentWatches, id)
	delete(m.sessionAgentWatchGens, id)
	delete(m.taskWatches, id)
	delete(m.taskWatchGens, id)
	m.mu.Unlock()
	if (len(held) == 0 && len(heldAgents) == 0 && len(heldTasks) == 0) || core == nil {
		return nil
	}
	var failures []string
	for key := range heldTasks {
		payload, _ := json.Marshal(map[string]any{
			"id":      key.sessionID,
			"agentId": key.agentID,
			"taskId":  key.taskID,
		})
		if _, err := core.Action(ctx, "tasks.unwatch", payload); err != nil {
			failures = append(failures, key.sessionID+"/"+key.taskID)
		}
	}
	for sessionID, agents := range heldAgents {
		if len(agents) == 0 {
			continue
		}
		ids := make([]string, 0, len(agents)+1)
		if held[sessionID] > 0 {
			ids = append(ids, "main")
			delete(held, sessionID)
		}
		for aid := range agents {
			ids = append(ids, aid)
		}
		sort.Strings(ids)
		payload, _ := json.Marshal(map[string]any{"id": sessionID, "agentIds": ids})
		if _, err := core.Action(ctx, "sessions.unwatch", payload); err != nil {
			failures = append(failures, sessionID)
		}
	}
	for sessionID := range held {
		payload, _ := json.Marshal(map[string]any{"id": sessionID})
		if _, err := core.Action(ctx, "sessions.unwatch", payload); err != nil {
			failures = append(failures, sessionID)
		}
	}
	if len(failures) > 0 {
		return fmt.Errorf("会话订阅未能全部释放：%s", strings.Join(failures, ", "))
	}
	return nil
}

// Views reports the views one plugin still owns, which is the observable proof
// that a stopped plugin released everything.
func (m *Manager) Views(id string) []browserView {
	m.mu.Lock()
	defer m.mu.Unlock()
	out := []browserView{}
	for _, view := range m.views[id] {
		out = append(out, *view)
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].ID == out[j].ID {
			return out[i].InstanceID < out[j].InstanceID
		}
		return out[i].ID < out[j].ID
	})
	return out
}

// command is one registered plugin command.
type command struct {
	Name    string `json:"name"`
	OwnerID string `json:"pluginId"`
	Owner   string `json:"pluginName"`
	Title   string `json:"title,omitempty"`
}

// registerCommand records a command owned by one plugin. Re-registering the same
// name by the same owner replaces it; a different owner cannot take a name that
// is already in use, which keeps one plugin from hijacking another's entry point.
func (m *Manager) registerCommand(id, name, title string) (command, error) {
	name = strings.TrimSpace(name)
	if !commandNameExpr.MatchString(name) {
		return command{}, apiError(http.StatusBadRequest, "PLUGIN_COMMAND_NAME", "命令名只允许字母、数字、点、下划线和连字符，并以字母开头")
	}
	title = strings.TrimSpace(title)
	if len(title) > 80 {
		return command{}, apiError(http.StatusBadRequest, "PLUGIN_COMMAND_NAME", "命令标题不超过 80 个字符")
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.commands == nil {
		m.commands = map[string]command{}
	}
	if existing, ok := m.commands[name]; ok && existing.OwnerID != id {
		return command{}, apiError(http.StatusConflict, "PLUGIN_COMMAND_TAKEN", "命令 "+name+" 已被另一个插件注册")
	}
	owner := ""
	if item := m.entries[id]; item != nil {
		owner = item.manifest.Name
	}
	entry := command{Name: name, OwnerID: id, Owner: owner, Title: title}
	m.commands[name] = entry
	return entry, nil
}

func (m *Manager) unregisterCommand(id, name string) bool {
	name = strings.TrimSpace(name)
	m.mu.Lock()
	defer m.mu.Unlock()
	existing, ok := m.commands[name]
	if !ok || existing.OwnerID != id {
		return false
	}
	delete(m.commands, name)
	return true
}

// listCommands reports every visible command. The list is what one plugin uses to
// discover a capability another plugin published.
func (m *Manager) listCommands() []command {
	m.mu.Lock()
	defer m.mu.Unlock()
	out := make([]command, 0, len(m.commands))
	for _, entry := range m.commands {
		out = append(out, entry)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Name < out[j].Name })
	return out
}

// releaseCommands drops every command one plugin owned and cancels any
// in-flight long-poll calls (such as sessions.wait) owned by that plugin.
func (m *Manager) releaseCommands(id string) {
	m.mu.Lock()
	for name, entry := range m.commands {
		if entry.OwnerID == id {
			delete(m.commands, name)
		}
	}
	cancels := m.inflightCancels[id]
	delete(m.inflightCancels, id)
	m.mu.Unlock()
	for _, cancel := range cancels {
		cancel()
	}
}

func (m *Manager) registerDeclarativeCommandsLocked(item *entry) {
	if item == nil || item.manifest.Contributes == nil || len(item.manifest.Contributes.Commands) == 0 {
		return
	}
	if !item.grants.Has(CapCommands) {
		return
	}
	if m.commands == nil {
		m.commands = map[string]command{}
	}
	for _, cmd := range item.manifest.Contributes.Commands {
		name := strings.TrimSpace(cmd.ID)
		if name == "" || !commandNameExpr.MatchString(name) {
			continue
		}
		if existing, ok := m.commands[name]; ok && existing.OwnerID != item.manifest.ID {
			continue
		}
		m.commands[name] = command{
			Name:    name,
			OwnerID: item.manifest.ID,
			Owner:   item.manifest.Name,
			Title:   strings.TrimSpace(cmd.Title),
		}
	}
}

func (m *Manager) trackInflightCancel(id string, cancel context.CancelFunc) func() {
	m.mu.Lock()
	if m.inflightCancels == nil {
		m.inflightCancels = map[string]map[uint64]context.CancelFunc{}
	}
	if m.inflightCancels[id] == nil {
		m.inflightCancels[id] = map[uint64]context.CancelFunc{}
	}
	m.inflightSeq++
	seq := m.inflightSeq
	m.inflightCancels[id][seq] = cancel
	m.mu.Unlock()
	return func() {
		m.mu.Lock()
		if set := m.inflightCancels[id]; set != nil {
			delete(set, seq)
			if len(set) == 0 {
				delete(m.inflightCancels, id)
			}
		}
		m.mu.Unlock()
	}
}

// authorizeCommand resolves the owner of a command the caller wants to invoke.
// Execution happens in the renderer that hosts the owning plugin, but the owner,
// its running state and its grant are decided here, so a cross-plugin call obeys
// the same rules as any other privileged action. An unknown command is a hard
// error: the runtime must never fabricate a successful call.
func (m *Manager) authorizeCommand(id, name string) (any, error) {
	name = strings.TrimSpace(name)
	if !commandNameExpr.MatchString(name) {
		return nil, apiError(http.StatusBadRequest, "PLUGIN_COMMAND_NAME", "命令名无效")
	}
	m.mu.Lock()
	registered, ok := m.commands[name]
	var owner *entry
	var ownerState string
	if ok {
		owner = m.entries[registered.OwnerID]
		if owner != nil {
			ownerState = owner.state
		}
	}
	m.mu.Unlock()
	if !ok {
		return nil, apiError(http.StatusNotFound, "PLUGIN_COMMAND_UNKNOWN", "没有插件注册命令 "+name)
	}
	if owner == nil || ownerState != StateEnabled {
		return nil, apiError(http.StatusConflict, "PLUGIN_COMMAND_UNAVAILABLE", "命令所属插件未运行，无法调用 "+name)
	}
	if !owner.grants.Has(CapCommands) {
		return nil, apiError(http.StatusConflict, "PLUGIN_COMMAND_UNAVAILABLE", "命令所属插件没有 commands 能力")
	}
	return map[string]any{"command": registered.Name, "ownerId": registered.OwnerID, "owner": registered.Owner, "title": registered.Title}, nil
}

// commandsAction is the plugin-facing command registry surface.
// coreActionFor maps a privileged plugin action to the native action that
// implements it. A name absent here is forwarded unchanged only after the
// capability table matched it exactly.
var coreActionFor = map[string]string{
	"sessions.approve":  "session.reply",
	"sessions.abort":    "session.abort",
	"sessions.history":  "sessions.history",
	"models.list":       "models.list",
	"handoff.commit":    "handoff",
	"planner.threads":   "planner.threads",
	"planner.models":    "planner.models",
	"planner.create":    "planner.service.planner.create",
	"planner.get":       "planner.service.planner.get",
	"planner.configure": "planner.service.planner.configure",
	"planner.rename":    "planner.service.planner.rename",
	"planner.send":      "planner.service.planner.send",
	"planner.retry":     "planner.service.planner.retry",
	"planner.stop":      "planner.service.planner.stop",
	"planner.approve":   "planner.service.planner.approve",
	"planner.delete":    "planner.service.planner.delete",
}

// forwardParams rewrites plugin parameters into the native action's shape. Each
// entry is explicit so a plugin cannot smuggle extra fields into the native
// service through a generic passthrough.
func forwardParams(action string, payload map[string]any) map[string]any {
	switch action {
	case "sessions.approve":
		return map[string]any{
			"id":            payload["id"],
			"interactionId": payload["interactionId"],
			"value":         payload["value"],
		}
	case "sessions.abort", "sessions.diff", "sessions.prompts", "sessions.continue":
		return map[string]any{"id": payload["id"]}
	case "sessions.wait":
		out := map[string]any{"id": payload["id"]}
		if v, ok := payload["timeoutMs"]; ok {
			out["timeoutMs"] = v
		} else if v, ok := payload["timeout_ms"]; ok {
			out["timeoutMs"] = v
		}
		return out
	case "tools.list":
		out := map[string]any{}
		if sid := stringValue(payload["sessionId"]); sid != "" {
			out["sessionId"] = sid
		} else if sid := stringValue(payload["session_id"]); sid != "" {
			out["sessionId"] = sid
		} else if sid := stringValue(payload["id"]); sid != "" {
			out["sessionId"] = sid
		}
		return out
	case "mcp.servers":
		out := map[string]any{}
		if cwd := stringValue(payload["cwd"]); cwd != "" {
			out["cwd"] = cwd
		}
		return out
	case "mcp.test":
		out := map[string]any{"name": stringValue(payload["name"])}
		if cwd := stringValue(payload["cwd"]); cwd != "" {
			out["cwd"] = cwd
		}
		return out
	case "tasks.list":
		out := map[string]any{"id": payload["id"]}
		if st := stringValue(payload["status"]); st != "" {
			out["status"] = st
		}
		return out
	case "tasks.stop":
		out := map[string]any{"id": payload["id"], "taskId": stringValue(payload["taskId"])}
		if out["taskId"] == "" {
			out["taskId"] = stringValue(payload["task_id"])
		}
		if aid := stringValue(payload["agentId"]); aid != "" {
			out["agentId"] = aid
		} else if aid := stringValue(payload["agent_id"]); aid != "" {
			out["agentId"] = aid
		}
		return out
	case "sessions.history":
		return map[string]any{
			"id":      payload["id"],
			"before":  payload["beforeOrdinal"],
			"size":    payload["pageSize"],
			"agentId": payload["agentId"],
		}
	case "sessions.watch", "sessions.unwatch":
		out := map[string]any{"id": payload["id"]}
		if agentIds, ok := payload["agentIds"]; ok {
			out["agentIds"] = agentIds
		}
		return out
	default:
		return payload
	}
}

// pluginWaitLimit bounds a plugin-supplied wait so one caller cannot hold a
// core long-poll open for minutes.
const (
	pluginWaitMin   = 100
	pluginWaitLimit = 10_000
)

// clampPluginWait caps plugin-supplied timeout fields (either spelling) at
// pluginWaitLimit and drops negative values, leaving the key absent when unset.
func clampPluginWait(payload map[string]any, keys ...string) {
	for _, key := range keys {
		value, ok := payload[key]
		if !ok || value == nil {
			continue
		}
		wait, ok := value.(float64)
		if !ok || wait != math.Trunc(wait) || wait < 0 {
			delete(payload, key)
			continue
		}
		if wait > pluginWaitLimit {
			payload[key] = float64(pluginWaitLimit)
		}
	}
}

// normalizePluginWaitTimeout guarantees sessions.wait always sends a bounded
// timeoutMs in [pluginWaitMin, pluginWaitLimit] so omitting or clearing the
// field can never fall back to the core's longer 15s default.
func normalizePluginWaitTimeout(payload map[string]any) int {
	ms := pluginWaitLimit
	for _, key := range []string{"timeoutMs", "timeout_ms"} {
		value, ok := payload[key]
		if !ok || value == nil {
			continue
		}
		wait, ok := value.(float64)
		if !ok || wait != math.Trunc(wait) || wait <= 0 {
			continue
		}
		if int(wait) > pluginWaitLimit {
			ms = pluginWaitLimit
		} else if int(wait) < pluginWaitMin {
			ms = pluginWaitMin
		} else {
			ms = int(wait)
		}
		break
	}
	delete(payload, "timeout_ms")
	payload["timeoutMs"] = float64(ms)
	return ms
}

// validateSessionAction rejects a malformed call here instead of forwarding it to
// the native service. The native layer answers a missing id as a plain error,
// which the plugin surface would report as an opaque PLUGIN_ACTION_FAILED; a
// 400 names the field the plugin got wrong.
func validateSessionAction(action string, payload map[string]any) error {
	switch action {
	case "tools.list", "mcp.servers":
		return nil
	case "mcp.test":
		if stringValue(payload["name"]) == "" {
			return apiError(http.StatusBadRequest, "PLUGIN_MCP_SERVER_REQUIRED", "缺少 MCP 服务名称")
		}
		return nil
	}
	if stringValue(payload["id"]) == "" {
		return apiError(http.StatusBadRequest, "PLUGIN_SESSION_REQUIRED", "缺少会话 ID")
	}
	switch action {
	case "sessions.wait":
		normalizePluginWaitTimeout(payload)
	case "tasks.stop", "tasks.watch", "tasks.unwatch":
		if stringValue(payload["taskId"]) == "" && stringValue(payload["task_id"]) == "" {
			return apiError(http.StatusBadRequest, "PLUGIN_TASK_REQUIRED", "缺少任务 ID")
		}
	case "sessions.approve":
		if stringValue(payload["interactionId"]) == "" {
			return apiError(http.StatusBadRequest, "PLUGIN_APPROVAL_REQUIRED", "缺少审批 ID")
		}
	case "sessions.history":
		if size, ok := payload["pageSize"].(float64); ok && (size < 1 || size > 100 || size != math.Trunc(size)) {
			return apiError(http.StatusBadRequest, "PLUGIN_HISTORY_PAGE", "pageSize 必须是 1–100 的整数")
		}
		if before, ok := payload["beforeOrdinal"].(float64); ok && (before < 0 || before != math.Trunc(before)) {
			return apiError(http.StatusBadRequest, "PLUGIN_HISTORY_PAGE", "beforeOrdinal 必须是非负整数")
		}
	}
	return nil
}

func (m *Manager) openSession(ctx context.Context, core Core, payload map[string]any) (any, error) {
	if err := validateSessionAction("sessions.open", payload); err != nil {
		return nil, err
	}
	id := stringValue(payload["id"])
	body, _ := json.Marshal(map[string]any{"id": id})
	if _, err := core.Action(ctx, "sessions.view", body); err != nil {
		return nil, coreFailure("sessions.open", err)
	}
	return map[string]any{"id": id}, nil
}

func (m *Manager) commandsAction(ctx context.Context, id, action string, r *http.Request, params json.RawMessage) (any, error) {
	var input struct {
		Name    string          `json:"name"`
		Title   string          `json:"title"`
		Command string          `json:"command"`
		Args    json.RawMessage `json:"args"`
	}
	if err := decodeInto(ctx, r, params, &input); err != nil {
		return nil, err
	}
	switch action {
	case "commands.register":
		return m.registerCommand(id, input.Name, input.Title)
	case "commands.unregister":
		return map[string]any{"removed": m.unregisterCommand(id, input.Name)}, nil
	case "commands.list":
		return map[string]any{"items": m.listCommands()}, nil
	case "commands.invoke":
		if len(input.Args) > commandArgLimit {
			return nil, apiError(http.StatusRequestEntityTooLarge, "PLUGIN_COMMAND_ARGS", "命令参数超过 64 KiB")
		}
		if len(input.Args) > 0 && !json.Valid(input.Args) {
			return nil, apiError(http.StatusBadRequest, "PLUGIN_COMMAND_ARGS", "命令参数不是合法 JSON")
		}
		result, err := m.authorizeCommand(id, input.Command)
		if err != nil {
			return nil, err
		}
		_ = recordActivity(ctx, m.db, id, ActivityCommand, "插件调用命令："+input.Command, m.now())
		// The renderer that hosts the owner is the only place the command body
		// can run, so the authorized target travels with the call. The args are
		// forwarded verbatim and unparsed: the core has no idea what a command
		// expects and must not quietly reshape it.
		if len(input.Args) > 0 {
			result.(map[string]any)["args"] = json.RawMessage(input.Args)
		} else {
			result.(map[string]any)["args"] = nil
		}
		return result, nil
	}
	return nil, apiError(http.StatusBadRequest, "PLUGIN_ACTION_UNKNOWN", "未知的命令动作")
}

// sendAttachments validates the picked files and forwards them through the
// existing sessions.send path, so a plugin gets exactly the same attachment
// handling as the native composer.
func (m *Manager) sendAttachments(ctx context.Context, id, token string, payload json.RawMessage) (any, error) {
	input, err := decodeObject(payload)
	if err != nil {
		return nil, err
	}
	sessionID := stringValue(input["id"])
	text := stringValue(input["text"])
	if sessionID == "" {
		return nil, apiError(http.StatusBadRequest, "PLUGIN_ATTACHMENT_SESSION", "缺少会话 ID")
	}
	paths, err := parseAttachmentPaths(input["paths"])
	if err != nil {
		return nil, err
	}
	if len(paths) == 0 {
		return nil, apiError(http.StatusBadRequest, "PLUGIN_ATTACHMENT_EMPTY", "没有选择附件")
	}
	files, err := m.validateStagedPaths(id, token, paths)
	if err != nil {
		return nil, err
	}
	defer m.releaseSentPaths(files)
	m.mu.Lock()
	core := m.core
	m.mu.Unlock()
	if core == nil {
		return nil, apiError(http.StatusServiceUnavailable, "PLUGIN_CORE_UNAVAILABLE", "核心服务尚未就绪，无法发送附件")
	}
	mode := stringValue(input["mode"])
	body, _ := json.Marshal(map[string]any{"id": sessionID, "text": text, "attachments": files, "mode": mode})
	value, err := core.Action(ctx, "sessions.send", body)
	if err != nil {
		return nil, coreFailure("attachments.send", err)
	}
	_ = recordActivity(ctx, m.db, id, ActivitySession, "插件发送附件消息", m.now())
	return value, nil
}

// handoffPreview builds the preview a handoff shows before anything is sent. It
// reports the normalized target and the exact text, so the plugin can render a
// form without duplicating the core's validation. The directory, model and title
// are echoed for a new session only: an existing target keeps its own.
func handoffPreview(targetID, mode, text, cwd, model, title string) (any, error) {
	text = strings.TrimSpace(text)
	if text == "" || len(text) > 200000 {
		return nil, apiError(http.StatusBadRequest, "PLUGIN_HANDOFF_TEXT", "交接内容必须为 1–200000 字节")
	}
	targetID = strings.TrimSpace(targetID)
	mode = strings.TrimSpace(mode)
	switch mode {
	case "":
		mode = "inherit"
		if targetID == "" {
			mode = "plan"
		}
	case "inherit":
		if targetID == "" {
			return nil, apiError(http.StatusBadRequest, "PLUGIN_HANDOFF_MODE", "仅已有会话可以保留原模式")
		}
	case "normal", "plan", "tower":
	default:
		return nil, apiError(http.StatusBadRequest, "PLUGIN_HANDOFF_MODE", "交接模式必须是 inherit、normal、plan 或 tower")
	}
	preview := map[string]any{
		"targetId":   targetID,
		"mode":       mode,
		"text":       text,
		"bytes":      len(text),
		"newSession": targetID == "",
	}
	if targetID == "" {
		// The core makes the final call on every one of these (the directory must
		// exist, the model must be in the catalog); the preview only shows what
		// would be requested.
		if cwd = strings.TrimSpace(cwd); cwd != "" {
			preview["cwd"] = cwd
		}
		if model = strings.TrimSpace(model); model != "" {
			preview["model"] = model
		}
		if title = strings.TrimSpace(title); title != "" {
			preview["title"] = title
		}
	}
	return preview, nil
}

func stringValue(value any) string {
	text, _ := value.(string)
	return strings.TrimSpace(text)
}

func decodeObject(raw json.RawMessage) (map[string]any, error) {
	if len(raw) == 0 || string(raw) == "null" {
		return map[string]any{}, nil
	}
	value := map[string]any{}
	if err := json.Unmarshal(raw, &value); err != nil {
		return nil, apiError(http.StatusBadRequest, "PLUGIN_PARAMS_INVALID", "动作参数必须是 JSON 对象")
	}
	return value, nil
}
