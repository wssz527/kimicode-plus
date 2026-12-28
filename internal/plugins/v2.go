package plugins

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"enhancedkimi/internal/redact"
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
	mediaFileIDExpr = regexp.MustCompile(`^[A-Za-z0-9_-]{3,160}$`)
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

// sessionOpenVerifier is optionally implemented by the core to validate that a
// session exists and is readable using only session metadata, avoiding the
// full turns/goal/view-cache load of sessions.view.
type sessionOpenVerifier interface {
	VerifySessionForOpen(ctx context.Context, id string) error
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
		id := stringValue(payload["id"])
		if id == "" {
			id = stringValue(payload["sessionId"])
		}
		out := map[string]any{
			"id":            id,
			"interactionId": payload["interactionId"],
			"value":         payload["value"],
		}
		if decision, ok, _ := parsePluginStringField(payload["decision"]); ok && decision != "" {
			out["decision"] = decision
		}
		if exp, ok := payload["expiresAt"]; ok && exp != nil {
			out["expiresAt"] = exp
		} else if exp, ok := payload["passExpiresAt"]; ok && exp != nil {
			// The pre-rename field name keeps older renderer callers working;
			// the native layer only knows expiresAt.
			out["expiresAt"] = exp
		}
		for _, key := range []string{"bindingEpoch", "expectedBindingEpoch"} {
			if n, present, valid := parsePluginIntField(payload[key]); present && valid && n > 0 {
				out[key] = n
			}
		}
		for _, key := range []string{"turnId", "expectedTurnId", "model", "expectedModel", "expectedSourceUserId", "expectedUserId"} {
			if s, present, valid := parsePluginStringField(payload[key]); present && valid && s != "" {
				out[key] = s
			}
		}
		for _, key := range []string{"expectedSourceWorkspaceId", "expectedWorkspaceId"} {
			if s, present, valid := parsePluginStringField(payload[key]); present && valid {
				out[key] = s
			}
		}
		return out
	case "recovery.get":
		out := map[string]any{}
		// force is a read-only "sweep now" switch: forwarded only as a boolean,
		// everything else a plugin sends is dropped.
		if force, ok := payload["force"].(bool); ok {
			out["force"] = force
		}
		return out
	case "sessions.abort", "sessions.diff", "sessions.prompts":
		return map[string]any{"id": payload["id"]}
	case "sessions.compact":
		id := stringValue(payload["id"])
		if id == "" {
			id = stringValue(payload["sessionId"])
		}
		out := map[string]any{"id": id}
		if rev, present, valid := parsePluginStringField(payload["expectedContextRevision"]); present && valid && rev != "" {
			out["expectedContextRevision"] = rev
		}
		if epoch, present, valid := parsePluginIntField(payload["expectedBindingEpoch"]); present && valid && epoch > 0 {
			out["expectedBindingEpoch"] = epoch
		} else if epoch, present, valid := parsePluginIntField(payload["bindingEpoch"]); present && valid && epoch > 0 {
			out["expectedBindingEpoch"] = epoch
		}
		return out
	case "accounts.switch":
		out := map[string]any{"id": stringValue(payload["id"])}
		for _, key := range []string{"waitUntilIdle", "force", "confirmForce", "allowWallet"} {
			if b, present, valid := parsePluginBoolField(payload[key]); present && valid {
				out[key] = b
			}
		}
		for _, key := range []string{"expectedPid", "expectedBindingEpoch"} {
			if n, present, valid := parsePluginIntField(payload[key]); present && valid && n >= 0 {
				out[key] = n
			}
		}
		for _, key := range []string{"expectedSourceUserId", "expectedTargetId", "expectedTargetUserId", "expectedSessionId", "expectedContextRevision", "expectedTurnId", "continueTurnId", "activeModel"} {
			if s, present, valid := parsePluginStringField(payload[key]); present && valid && s != "" {
				out[key] = s
			}
		}
		for _, key := range []string{"expectedSourceWorkspaceId", "expectedTargetWorkspaceId"} {
			if s, present, valid := parsePluginStringField(payload[key]); present && valid {
				out[key] = s
			}
		}
		return out
	case "keepalive.session.set":
		id := stringValue(payload["id"])
		if id == "" {
			id = stringValue(payload["sessionId"])
		}
		out := map[string]any{
			"id":   id,
			"mode": stringValue(payload["mode"]),
		}
		if tc, present, valid := parsePluginIntField(payload["targetCount"]); present && valid && tc > 0 {
			out["targetCount"] = tc
		}
		if mins, present, valid := parsePluginIntField(payload["durationMinutes"]); present && valid && mins > 0 {
			out["durationMinutes"] = mins
		}
		if untilAt, present, valid := parsePluginStringField(payload["untilAt"]); present && valid && untilAt != "" {
			out["untilAt"] = untilAt
		}
		if allowWallet, present, valid := parsePluginBoolField(payload["allowWallet"]); present && valid {
			out["allowWallet"] = allowWallet
		}
		if pinned, present, valid := parsePluginBoolField(payload["pinned"]); present && valid {
			out["pinned"] = pinned
		}
		if pinnedMins, present, valid := parsePluginIntField(payload["pinnedDurationMinutes"]); present && valid && pinnedMins > 0 {
			out["pinnedDurationMinutes"] = pinnedMins
		}
		return out
	case "sessions.continue":
		out := map[string]any{"id": payload["id"]}
		for _, key := range []string{"expectedAccountId", "expectedAccountUserId", "expectedUserId", "expectedContextRevision", "expectedTurnId"} {
			if s, present, valid := parsePluginStringField(payload[key]); present && valid && s != "" {
				out[key] = s
			}
		}
		if ws, present, valid := parsePluginStringField(payload["expectedWorkspaceId"]); present && valid {
			out["expectedWorkspaceId"] = ws
		}
		for _, key := range []string{"expectedBindingEpoch", "bindingEpoch"} {
			if n, present, valid := parsePluginIntField(payload[key]); present && valid && n > 0 {
				out[key] = n
			}
		}
		return out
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
	case "sessions.contextMedia", "sessions.mediaImage":
		keys := []string{"size", "before"}
		if action == "sessions.mediaImage" {
			keys = []string{"fileId", "thumb"}
		}
		out := map[string]any{"id": payload["id"]}
		for _, key := range keys {
			if value, ok := payload[key]; ok {
				out[key] = value
			}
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
func parsePluginIntField(value any) (int64, bool, bool) {
	if value == nil {
		return 0, false, true
	}
	switch n := value.(type) {
	case float64:
		if math.IsNaN(n) || math.IsInf(n, 0) || n != math.Trunc(n) {
			return 0, true, false
		}
		return int64(n), true, true
	case int:
		return int64(n), true, true
	case int64:
		return n, true, true
	case json.Number:
		parsed, err := n.Int64()
		if err != nil {
			return 0, true, false
		}
		return parsed, true, true
	default:
		return 0, true, false
	}
}

func parsePluginBoolField(value any) (bool, bool, bool) {
	if value == nil {
		return false, false, true
	}
	b, ok := value.(bool)
	return b, true, ok
}

func parsePluginStringField(value any) (string, bool, bool) {
	if value == nil {
		return "", false, true
	}
	s, ok := value.(string)
	if !ok {
		return "", true, false
	}
	return strings.TrimSpace(s), true, true
}

func validateSessionAction(action string, payload map[string]any) error {
	switch action {
	case "tools.list", "mcp.servers", "recovery.get", "keepalive.list":
		return nil
	case "mcp.test":
		if stringValue(payload["name"]) == "" {
			return apiError(http.StatusBadRequest, "PLUGIN_MCP_SERVER_REQUIRED", "缺少 MCP 服务名称")
		}
		return nil
	case "accounts.switch":
		if stringValue(payload["id"]) == "" {
			return apiError(http.StatusBadRequest, "PLUGIN_PARAMS_INVALID", "缺少目标账号 ID")
		}
		for _, key := range []string{"waitUntilIdle", "force", "confirmForce", "allowWallet"} {
			if _, _, valid := parsePluginBoolField(payload[key]); !valid {
				return apiError(http.StatusBadRequest, "PLUGIN_PARAMS_INVALID", key+" 必须是布尔值")
			}
		}
		for _, key := range []string{"expectedPid", "expectedBindingEpoch"} {
			if n, present, valid := parsePluginIntField(payload[key]); present && (!valid || n < 0) {
				return apiError(http.StatusBadRequest, "PLUGIN_PARAMS_INVALID", key+" 必须是非负整数")
			}
		}
		for _, key := range []string{
			"expectedSourceUserId", "expectedSourceWorkspaceId",
			"expectedTargetId", "expectedTargetUserId", "expectedTargetWorkspaceId",
			"expectedSessionId", "expectedContextRevision", "expectedTurnId",
			"continueTurnId", "activeModel",
		} {
			if _, _, valid := parsePluginStringField(payload[key]); !valid {
				return apiError(http.StatusBadRequest, "PLUGIN_PARAMS_INVALID", key+" 必须是字符串")
			}
		}
		return nil
	}
	sessionID := stringValue(payload["id"])
	if sessionID == "" && (action == "sessions.compact" || action == "keepalive.session.set" || action == "sessions.approve") {
		sessionID = stringValue(payload["sessionId"])
	}
	if sessionID == "" {
		return apiError(http.StatusBadRequest, "PLUGIN_SESSION_REQUIRED", "缺少会话 ID")
	}
	switch action {
	case "sessions.wait":
		normalizePluginWaitTimeout(payload)
	case "tasks.stop", "tasks.watch", "tasks.unwatch":
		if stringValue(payload["taskId"]) == "" && stringValue(payload["task_id"]) == "" {
			return apiError(http.StatusBadRequest, "PLUGIN_TASK_REQUIRED", "缺少任务 ID")
		}
	case "sessions.compact":
		if _, _, valid := parsePluginStringField(payload["expectedContextRevision"]); !valid {
			return apiError(http.StatusBadRequest, "PLUGIN_PARAMS_INVALID", "expectedContextRevision 必须是字符串")
		}
		for _, key := range []string{"expectedBindingEpoch", "bindingEpoch"} {
			if n, present, valid := parsePluginIntField(payload[key]); present && (!valid || n < 0) {
				return apiError(http.StatusBadRequest, "PLUGIN_PARAMS_INVALID", key+" 必须是非负整数")
			}
		}
	case "keepalive.session.set":
		mode, _, modeValid := parsePluginStringField(payload["mode"])
		if !modeValid || (mode != "default" && mode != "off" && mode != "count" && mode != "pin") {
			return apiError(http.StatusBadRequest, "PLUGIN_PARAMS_INVALID", "保活模式无效")
		}
		if tc, present, valid := parsePluginIntField(payload["targetCount"]); present && (!valid || tc < 1 || tc > 20) {
			return apiError(http.StatusBadRequest, "PLUGIN_PARAMS_INVALID", "targetCount 必须是 1–20 的整数")
		}
		if mins, present, valid := parsePluginIntField(payload["durationMinutes"]); present && (!valid || mins <= 0 || mins > 480) {
			return apiError(http.StatusBadRequest, "PLUGIN_PARAMS_INVALID", "durationMinutes 必须是 1–480 的整数")
		}
		if untilAt, present, valid := parsePluginStringField(payload["untilAt"]); present {
			if !valid {
				return apiError(http.StatusBadRequest, "PLUGIN_PARAMS_INVALID", "untilAt 必须是时间字符串")
			}
			if untilAt != "" {
				if _, err := time.Parse(time.RFC3339Nano, untilAt); err != nil {
					if _, err := time.Parse(time.RFC3339, untilAt); err != nil {
						return apiError(http.StatusBadRequest, "PLUGIN_PARAMS_INVALID", "untilAt 时间格式无效")
					}
				}
			}
		}
		if _, _, valid := parsePluginBoolField(payload["allowWallet"]); !valid {
			return apiError(http.StatusBadRequest, "PLUGIN_PARAMS_INVALID", "allowWallet 必须是布尔值")
		}
		if _, present, valid := parsePluginBoolField(payload["pinned"]); !valid || (mode == "pin" && !present) {
			return apiError(http.StatusBadRequest, "PLUGIN_PARAMS_INVALID", "pinned 必须是布尔值")
		}
		if pinnedMins, present, valid := parsePluginIntField(payload["pinnedDurationMinutes"]); present && (!valid || pinnedMins < 60 || pinnedMins > 480) {
			return apiError(http.StatusBadRequest, "PLUGIN_PARAMS_INVALID", "pinnedDurationMinutes 必须是 60–480 的整数")
		}
	case "sessions.continue":
		for _, key := range []string{"expectedAccountId", "expectedAccountUserId", "expectedUserId", "expectedWorkspaceId", "expectedContextRevision", "expectedTurnId"} {
			if _, _, valid := parsePluginStringField(payload[key]); !valid {
				return apiError(http.StatusBadRequest, "PLUGIN_PARAMS_INVALID", key+" 必须是字符串")
			}
		}
		for _, key := range []string{"expectedBindingEpoch", "bindingEpoch"} {
			if n, present, valid := parsePluginIntField(payload[key]); present && (!valid || n < 0) {
				return apiError(http.StatusBadRequest, "PLUGIN_PARAMS_INVALID", key+" 必须是非负整数")
			}
		}
	case "sessions.approve":
		if stringValue(payload["interactionId"]) == "" {
			return apiError(http.StatusBadRequest, "PLUGIN_APPROVAL_REQUIRED", "缺少审批 ID")
		}
		for _, key := range []string{"bindingEpoch", "expectedBindingEpoch"} {
			if n, present, valid := parsePluginIntField(payload[key]); present && (!valid || n < 0) {
				return apiError(http.StatusBadRequest, "PLUGIN_PARAMS_INVALID", key+" 必须是非负整数")
			}
		}
		for _, key := range []string{"decision", "turnId", "expectedTurnId", "model", "expectedModel", "expectedSourceUserId", "expectedUserId", "expectedSourceWorkspaceId", "expectedWorkspaceId"} {
			if _, _, valid := parsePluginStringField(payload[key]); !valid {
				return apiError(http.StatusBadRequest, "PLUGIN_PARAMS_INVALID", key+" 必须是字符串")
			}
		}
	case "sessions.contextMedia", "sessions.mediaImage":
		if _, err := validateOpenSessionID(payload["id"]); err != nil {
			return err
		}
		if action == "sessions.mediaImage" {
			fileID, _ := payload["fileId"].(string)
			if !mediaFileIDExpr.MatchString(fileID) {
				return apiError(http.StatusBadRequest, "PLUGIN_PARAMS_INVALID", "图片标识无效")
			}
			if _, _, valid := parsePluginBoolField(payload["thumb"]); !valid {
				return apiError(http.StatusBadRequest, "PLUGIN_PARAMS_INVALID", "thumb 必须是布尔值")
			}
			return nil
		}
		if n, present, valid := parsePluginIntField(payload["size"]); present && (!valid || n < 1 || n > 100) {
			return apiError(http.StatusBadRequest, "PLUGIN_PARAMS_INVALID", "size 必须是 1–100 的整数")
		}
		if n, present, valid := parsePluginIntField(payload["before"]); present && (!valid || n < 0 || n > 1<<53-1) {
			return apiError(http.StatusBadRequest, "PLUGIN_PARAMS_INVALID", "before 必须是非负安全整数")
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

const maxOpenSessionIDLength = 160

// validateOpenSessionID mirrors desktop.validateSessionOpenID on the raw,
// untrimmed string so whitespace, control characters, "..", and JSON lone
// surrogate replacements (U+FFFD) fail consistently with 400.
func validateOpenSessionID(raw any) (string, error) {
	id, ok := raw.(string)
	if !ok || id == "" {
		return "", apiError(http.StatusBadRequest, "PLUGIN_SESSION_REQUIRED", "缺少会话 ID")
	}
	if len(id) > maxOpenSessionIDLength || !utf8.ValidString(id) || strings.TrimSpace(id) != id {
		return "", apiError(http.StatusBadRequest, "SESSION_ID_INVALID", "会话 ID 格式无效")
	}
	if id == "." || strings.Contains(id, "..") {
		return "", apiError(http.StatusBadRequest, "SESSION_ID_INVALID", "会话 ID 格式无效")
	}
	for _, r := range id {
		if r == utf8.RuneError || unicode.IsControl(r) || unicode.IsSpace(r) || r == '/' || r == '\\' || r == '?' || r == '#' {
			return "", apiError(http.StatusBadRequest, "SESSION_ID_INVALID", "会话 ID 格式无效")
		}
	}
	return id, nil
}

func (m *Manager) openSession(ctx context.Context, core Core, payload map[string]any) (any, error) {
	id, err := validateOpenSessionID(payload["id"])
	if err != nil {
		return nil, err
	}
	if verifier, ok := core.(sessionOpenVerifier); ok {
		if err := verifier.VerifySessionForOpen(ctx, id); err != nil {
			return nil, coreFailure("sessions.open", err)
		}
		return map[string]any{"id": id}, nil
	}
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

// mcpSensitiveQueryKeys are URL query parameters whose values must never reach a
// plugin: an MCP server URL routinely carries an access token or a signed
// request, and the plugin only needs the shape of the URL, not the secret.
var mcpSensitiveQueryKeys = map[string]bool{
	"token": true, "key": true, "apikey": true, "api_key": true,
	"secret": true, "password": true, "passwd": true, "auth": true,
	"access_token": true, "sig": true, "sign": true, "signature": true,
	"bearer": true, "session": true, "cookie": true,
}

// mcpSensitiveArgFlags are command-line flags whose following value is a secret
// or an address of one (--header values, env assignments, bearer tokens).
var mcpSensitiveArgFlags = map[string]bool{
	"--token": true, "--api-key": true, "--apikey": true, "--secret": true,
	"--password": true, "--passwd": true, "--auth": true, "--authorization": true,
	"--header": true, "-h": true, "--bearer": true, "-e": true, "--env": true,
	"--env-file": true, "-t": true, "-p": true, "--key": true, "--pass": true,
}

const mcpRedactedPlaceholder = "[REDACTED]"

// mcpRedactURL strips userinfo, masks sensitive query values and token-like
// path segments from one URL. Anything unparseable is fully redacted rather
// than passed through.
func mcpRedactURL(raw string) string {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return raw
	}
	parsed, err := url.Parse(redact.Text(raw))
	if err != nil || parsed.Scheme == "" && parsed.Host == "" && parsed.Path == "" {
		return mcpRedactedPlaceholder
	}
	if parsed.User != nil {
		parsed.User = url.User(mcpRedactedPlaceholder)
	}
	query := parsed.Query()
	changed := false
	for key, values := range query {
		if !mcpSensitiveQueryKeys[strings.ToLower(key)] {
			continue
		}
		for i := range values {
			values[i] = mcpRedactedPlaceholder
		}
		query[key] = values
		changed = true
	}
	if changed {
		parsed.RawQuery = query.Encode()
	}
	// Bot-style tokens in the path: /bot123456:AAHxxx/ or a long opaque segment.
	if parsed.Path != "" {
		segs := strings.Split(parsed.Path, "/")
		for i, seg := range segs {
			if seg == "" {
				continue
			}
			if (strings.HasPrefix(strings.ToLower(seg), "bot") && strings.Contains(seg, ":")) || looksLikeLongSecretSegment(seg) {
				segs[i] = mcpRedactedPlaceholder
			}
		}
		parsed.Path = strings.Join(segs, "/")
	}
	return parsed.String()
}

// looksLikeLongSecretSegment reports whether a path segment has the entropy
// shape of a credential: long, mixed, and not an ordinary path word.
func looksLikeLongSecretSegment(seg string) bool {
	if len(seg) < 24 {
		return false
	}
	classes := 0
	for _, r := range seg {
		switch {
		case r >= '0' && r <= '9':
			classes |= 1
		case r >= 'a' && r <= 'z':
			classes |= 2
		case r >= 'A' && r <= 'Z':
			classes |= 4
		default:
			classes |= 8
		}
	}
	return classes >= 3
}

// mcpSensitiveKeyLike reports whether a KEY=VALUE or header name looks like it
// carries a credential.
func mcpSensitiveKeyLike(key string) bool {
	upper := strings.ToUpper(strings.TrimSpace(key))
	for _, part := range strings.FieldsFunc(upper, func(r rune) bool { return r == '_' || r == '-' || r == '.' || r == ' ' }) {
		switch part {
		case "KEY", "TOKEN", "SECRET", "PASS", "PASSWORD", "AUTH", "COOKIE", "CRED", "CREDENTIAL", "CREDENTIALS", "BEARER":
			return true
		}
	}
	return false
}

// mcpRedactArgs masks secret values inside a command argument list: the value
// after a sensitive flag, KEY=VALUE pairs with a sensitive key, URLs with
// credentials and anything redact.Text already flags. Flag names that merely
// contain a sensitive word (--*-token, --*-key, --*-secret) are recognized as
// well, so a tool's own long flags are covered without listing every variant.
func mcpRedactArgs(args []string) []string {
	out := make([]string, len(args))
	holdValue := false
	for i, arg := range args {
		if holdValue {
			// The flag itself declared this position sensitive, so the value is
			// masked unconditionally: an opaque token redact.Text does not
			// recognize would otherwise survive verbatim.
			out[i] = mcpRedactedPlaceholder
			holdValue = false
			continue
		}
		out[i] = mcpRedactArgValue(arg)
		trimmed := strings.TrimSpace(arg)
		flag := strings.ToLower(trimmed)
		// `--flag=value` form is redacted inline; bare `--flag` holds the next value.
		if strings.Contains(flag, "=") {
			if name, _, ok := strings.Cut(trimmed, "="); ok && mcpSensitiveArgFlagLike(name) {
				out[i] = name + "=" + mcpRedactedPlaceholder
			}
			continue
		}
		if mcpSensitiveArgFlagLike(trimmed) {
			holdValue = true
			continue
		}
	}
	return out
}

// mcpSensitiveArgFlagLike reports whether a flag name is a known secret flag or
// merely ends in one (--x-token, --client-key, --password-file).
func mcpSensitiveArgFlagLike(flag string) bool {
	normalized := strings.ToLower(strings.TrimSpace(flag))
	normalized = strings.TrimLeft(normalized, "-")
	if normalized == "" {
		return false
	}
	if mcpSensitiveArgFlags[strings.ToLower(flag)] {
		return true
	}
	for _, part := range strings.FieldsFunc(normalized, func(r rune) bool { return r == '-' || r == '.' || r == ' ' }) {
		switch part {
		case "token", "key", "secret", "password", "passwd", "auth", "authorization", "bearer", "cookie", "credential", "credentials":
			return true
		}
	}
	return false
}

func mcpRedactArgValue(value string) string {
	trimmed := strings.TrimSpace(value)
	if strings.Contains(trimmed, "://") {
		return mcpRedactURL(value)
	}
	if key, _, ok := strings.Cut(trimmed, "="); ok && mcpSensitiveKeyLike(key) {
		return key + "=" + mcpRedactedPlaceholder
	}
	return redact.Text(value)
}

// mcpSensitiveFieldNames are JSON field names a standalone credential value is
// routinely stored under in an MCP answer. Any non-trivial value under one of
// them is masked wholesale: an opaque token has no format redact.Text can spot.
var mcpSensitiveFieldNames = map[string]bool{
	"token": true, "apikey": true, "api_key": true, "secret": true,
	"password": true, "passwd": true, "pass": true, "auth": true,
	"authorization": true, "bearer": true, "cookie": true,
	"credential": true, "credentials": true, "privatekey": true,
	"private_key": true, "clientsecret": true, "client_secret": true,
	"accesstoken": true, "access_token": true, "refreshtoken": true,
	"refresh_token": true, "sessiontoken": true, "session_token": true,
	"authtoken": true, "auth_token": true, "apikeyheader": true,
	"api_key_header": true, "secretkey": true, "secret_key": true,
	"accesskey": true, "access_key": true,
}

// mcpInsensitiveFieldNames keep their values even where the name contains a
// sensitive substring: status shapes and identifiers are not credentials.
var mcpInsensitiveFieldNames = map[string]bool{
	"enabled": true, "name": true, "id": true, "status": true,
	"type": true, "transport": true, "tools": true, "ok": true,
	"latencyms": true, "latency_ms": true, "state": true, "mode": true,
	"count": true, "kind": true, "version": true, "title": true,
}

// mcpMaskSensitiveField masks every leaf of one sensitive-named field. A map
// value is an opaque credential bundle, so all of its leaves are masked rather
// than trusting any inner key name.
func mcpMaskSensitiveField(value any) any {
	switch typed := value.(type) {
	case nil, bool:
		return value
	case map[string]any:
		out := make(map[string]any, len(typed))
		for name, item := range typed {
			out[name] = mcpMaskSensitiveField(item)
		}
		return out
	case []any:
		out := make([]any, len(typed))
		for i, item := range typed {
			out[i] = mcpMaskSensitiveField(item)
		}
		return out
	case string:
		if typed == "" {
			return typed
		}
		return mcpRedactedPlaceholder
	case float64, int, int64:
		return value
	default:
		return mcpRedactedPlaceholder
	}
}

// redactEmbeddedCredentials scrubs one free-form string: URLs with userinfo or
// sensitive query parameters, bot-style path tokens and sensitive KEY=VALUE
// fragments, then the generic redaction pass.
func redactEmbeddedCredentials(text string) string {
	if text == "" {
		return text
	}
	for _, candidate := range strings.Fields(text) {
		if !strings.Contains(candidate, "://") {
			continue
		}
		if cleaned := mcpRedactURL(candidate); cleaned != candidate {
			text = strings.ReplaceAll(text, candidate, cleaned)
		}
	}
	if notifierBotPathTokenRe.MatchString(text) {
		text = notifierBotPathTokenRe.ReplaceAllString(text, "/bot"+mcpRedactedPlaceholder)
	}
	// Sensitive KEY=VALUE fragments anywhere in the text, quoted or bare.
	for _, pair := range mcpSensitiveKVPairs(text) {
		text = strings.ReplaceAll(text, pair, keyOfPair(pair)+"="+mcpRedactedPlaceholder)
	}
	return redact.Text(text)
}

// mcpSensitiveKVPairs returns the KEY=VALUE substrings inside text whose key
// looks like a credential (MY_API_TOKEN=..., "api_key": "..." style included
// through the quoting tolerance of the scanner).
func mcpSensitiveKVPairs(text string) []string {
	var out []string
	for _, candidate := range strings.Fields(text) {
		trimmed := strings.Trim(candidate, `"'`)
		key, value, ok := strings.Cut(trimmed, "=")
		if !ok || key == "" || value == "" {
			continue
		}
		if mcpSensitiveKeyLike(key) {
			out = append(out, candidate)
		}
	}
	return out
}

func keyOfPair(pair string) string {
	trimmed := strings.Trim(pair, `"'`)
	key, _, _ := strings.Cut(trimmed, "=")
	return strings.Trim(key, `"'`)
}

// mcpRedactCommand splits one command string into words, masks each through the
// argument redactor (sensitive flags, KEY=VALUE, URLs) and rejoins it, so a
// command line that carries its own credentials is stripped like an argv.
func mcpRedactCommand(text string) string {
	if strings.TrimSpace(text) == "" {
		return text
	}
	words := strings.Fields(text)
	redone := mcpRedactArgs(words)
	return strings.Join(redone, " ")
}

// mcpRedactValue walks one decoded JSON value from an MCP answer and masks the
// fields a plugin must not see. Maps are rewritten, slices are kept positional.
func mcpRedactValue(value any, key string) any {
	switch typed := value.(type) {
	case map[string]any:
		out := make(map[string]any, len(typed))
		for name, item := range typed {
			lower := strings.ToLower(name)
			switch {
			case mcpSensitiveFieldNames[lower] && !mcpInsensitiveFieldNames[lower]:
				out[name] = mcpMaskSensitiveField(item)
			case lower == "env" || lower == "headers":
				out[name] = mcpRedactStringMap(item)
			case lower == "url" || lower == "endpoint" || lower == "uri" || lower == "href":
				if text, ok := item.(string); ok {
					out[name] = mcpRedactURL(text)
				} else {
					out[name] = mcpRedactValue(item, name)
				}
			case lower == "args" || lower == "argv":
				if list, ok := item.([]any); ok {
					// One sequential walk tracks whether a sensitive flag is still
					// waiting for its value, so mixed arrays stay positional: a
					// string after a sensitive flag is masked like any other value,
					// and a non-string there is masked too — never turned into
					// null by the string-only path that used to require
					// allStrings before touching anything.
					redone := make([]any, len(list))
					holdValue := false
					for i, v := range list {
						if s, isStr := v.(string); isStr {
							if holdValue {
								redone[i] = mcpRedactedPlaceholder
								holdValue = false
								continue
							}
							redone[i] = mcpRedactArgValue(s)
							trimmed := strings.TrimSpace(s)
							if !strings.Contains(trimmed, "=") && mcpSensitiveArgFlagLike(trimmed) {
								holdValue = true
							}
							continue
						}
						if holdValue {
							redone[i] = mcpRedactedPlaceholder
							holdValue = false
							continue
						}
						redone[i] = mcpRedactValue(v, name)
					}
					out[name] = redone
				} else {
					out[name] = mcpRedactValue(item, name)
				}
			case lower == "command":
				if text, ok := item.(string); ok {
					out[name] = mcpRedactCommand(text)
				} else {
					out[name] = mcpRedactValue(item, name)
				}
			default:
				out[name] = mcpRedactValue(item, name)
			}
		}
		return out
	case []any:
		out := make([]any, len(typed))
		for i, item := range typed {
			out[i] = mcpRedactValue(item, key)
		}
		return out
	case string:
		return redactEmbeddedCredentials(typed)
	default:
		return value
	}
}

// mcpRedactStringMap keeps the key names of an env/header map and replaces every
// value with the redaction marker, so the plugin still sees configuration shape.
func mcpRedactStringMap(value any) map[string]any {
	out := map[string]any{}
	switch typed := value.(type) {
	case map[string]any:
		for name := range typed {
			out[name] = mcpRedactedPlaceholder
		}
	case []any:
		// Some servers serialize headers as [{name,value}]; keep names, drop values.
		for _, item := range typed {
			if entry, ok := item.(map[string]any); ok {
				if name, ok := entry["name"].(string); ok {
					out[name] = mcpRedactedPlaceholder
				}
			}
		}
	}
	return out
}

// mcpRedactMixedArgs masks one mixed-type args array in a single ordered walk:
// strings get flag/value scrubbing (including the hold-value rule for a
// sensitive flag), non-strings are masked wholesale while a sensitive flag
// holds, and every other non-string is recursively redacted. Nothing becomes
// null and positions never shift.
func mcpRedactMixedArgs(list []any) []any {
	out := make([]any, len(list))
	holdValue := false
	for i, v := range list {
		if s, isStr := v.(string); isStr {
			if holdValue {
				out[i] = mcpRedactedPlaceholder
				holdValue = false
				continue
			}
			out[i] = mcpRedactArgValue(s)
			trimmed := strings.TrimSpace(s)
			if !strings.Contains(trimmed, "=") && mcpSensitiveArgFlagLike(trimmed) {
				holdValue = true
			}
			continue
		}
		if holdValue {
			out[i] = mcpRedactedPlaceholder
			holdValue = false
			continue
		}
		out[i] = mcpRedactValue(v, "args")
	}
	return out
}

// sanitizeMCPPayload redacts one core MCP answer before it is handed to a
// plugin. Non-JSON answers are passed through redact.Text so error strings
// cannot leak tokens either.
func sanitizeMCPPayload(value any) any {
	switch typed := value.(type) {
	case nil:
		return nil
	case json.RawMessage:
		var decoded any
		if err := json.Unmarshal(typed, &decoded); err != nil {
			return redact.Text(string(typed))
		}
		return sanitizeMCPPayload(decoded)
	case string:
		return redact.Text(typed)
	default:
		return mcpRedactValue(typed, "")
	}
}

// sanitizeMCPTestPayload applies the same masking to mcp.test answers, where
// error/message/detail/stderr/stdout/output/url are the leak channels. A
// command string is treated as an argv line: its words go through the same
// argument redactor an args list gets.
func sanitizeMCPTestPayload(value any) any {
	decoded := value
	if raw, ok := value.(json.RawMessage); ok {
		var parsed any
		if err := json.Unmarshal(raw, &parsed); err != nil {
			return redact.Text(string(raw))
		}
		decoded = parsed
	}
	switch typed := decoded.(type) {
	case map[string]any:
		out := make(map[string]any, len(typed))
		for name, item := range typed {
			lower := strings.ToLower(name)
			if lower == "url" || lower == "endpoint" || lower == "uri" {
				if text, ok := item.(string); ok {
					out[name] = mcpRedactURL(text)
					continue
				}
			}
			if lower == "command" {
				if text, ok := item.(string); ok {
					out[name] = mcpRedactCommand(text)
					continue
				}
			}
			if text, ok := item.(string); ok {
				out[name] = redactEmbeddedCredentials(text)
				continue
			}
			out[name] = sanitizeMCPTestPayload(item)
		}
		return out
	case []any:
		out := make([]any, len(typed))
		for i, item := range typed {
			out[i] = sanitizeMCPTestPayload(item)
		}
		return out
	case string:
		return redactEmbeddedCredentials(typed)
	default:
		return decoded
	}
}

// mcpServersPublicFields is the closed field set an mcp.servers server object
// may carry to a plugin. Anything else — config blobs, auth objects, unknown
// credential-shaped keys — is dropped before the plugin sees the answer.
var mcpServersPublicFields = map[string]bool{
	"name": true, "id": true, "status": true, "enabled": true,
	"transport": true, "type": true, "tools": true, "toolcount": true,
	"command": true, "args": true, "url": true, "endpoint": true,
	"env": true, "headers": true, "config": true,
}

// mcpTestPublicFields is the closed field set an mcp.test probe answer may
// carry. Upstream headers/env/config/auth/token/secret keys and anything
// unrecognized never reach the plugin; message/error are rewritten below and
// stay on the list only so the projection keeps those keys shaped.
var mcpTestPublicFields = map[string]bool{
	"name": true, "ok": true, "healthy": true, "status": true,
	"latencyms": true, "durationms": true, "tools": true, "toolcount": true,
	"transport": true, "type": true, "enabled": true, "errorcode": true,
	"statuscode": true,
	"code":       true, "message": true, "error": true, "command": true,
}

// mcpConfigPublicFields is the closed field set a server's config sub-object
// may expose; the same masking rules as the parent apply to what survives.
var mcpConfigPublicFields = map[string]bool{
	"enabled": true, "disabled": true, "transport": true, "type": true,
	"command": true, "args": true, "url": true, "env": true, "headers": true,
}

// mcpToolPublicFields is the closed field set one tool description keeps.
var mcpToolPublicFields = map[string]bool{
	"name": true, "description": true, "inputSchema": true,
}

// mcpProjectToWhitelist copies only the allowlisted keys of one object, applies
// a per-key masker to each kept value and recurses into nested allowlisted
// objects. The masker is applied even to kept keys, so a hostile value inside
// a public field (a token in `status`, a secret in `message`) is still
// scrubbed.
func mcpProjectToWhitelist(value any, fields map[string]bool, mask func(key string, item any) any) map[string]any {
	obj, ok := value.(map[string]any)
	if !ok {
		return nil
	}
	out := make(map[string]any, len(fields))
	for name, item := range obj {
		if !fields[strings.ToLower(name)] {
			continue
		}
		lower := strings.ToLower(name)
		if lower == "config" {
			// config is re-projected through its own whitelist before masking.
			if sub, ok := item.(map[string]any); ok {
				filtered := make(map[string]any, len(sub))
				for subName, subItem := range sub {
					if mcpConfigPublicFields[strings.ToLower(subName)] {
						filtered[subName] = subItem
					}
				}
				out[name] = mask(name, filtered)
				continue
			}
			continue
		}
		out[name] = mask(name, item)
	}
	return out
}

// sanitizeMCPServersPayload projects every server object onto the public field
// whitelist and masks what survives: env/headers keep key names with
// [REDACTED] values, args go through the mixed-type arg masker, URLs and
// command strings are scrubbed, and every other value is recursively redacted.
// KAP answers may alias the server list under both `servers` and `items`; both
// names must resolve to the same projected list, because the generic masker
// would otherwise keep unknown fields of the aliased copy — including the
// credentials the whitelist exists to drop.
func sanitizeMCPServersPayload(value any) any {
	decoded := value
	if raw, ok := value.(json.RawMessage); ok {
		var parsed any
		if err := json.Unmarshal(raw, &parsed); err != nil {
			return redact.Text(string(raw))
		}
		decoded = parsed
	}
	switch typed := decoded.(type) {
	case map[string]any:
		rawList, hasServers := typed["servers"].([]any)
		if !hasServers {
			rawList, hasServers = typed["items"].([]any)
		}
		if hasServers {
			cleanList := make([]any, len(rawList))
			for i, server := range rawList {
				cleanList[i] = sanitizeMCPServerObject(server)
			}
			out := make(map[string]any, len(typed))
			for name, item := range typed {
				if name == "servers" || name == "items" {
					continue
				}
				out[name] = mcpRedactValue(item, name)
			}
			out["servers"] = cleanList
			out["items"] = cleanList
			return out
		}
		return mcpRedactValue(typed, "")
	case json.RawMessage:
		return redact.Text(string(typed))
	case string:
		return redact.Text(typed)
	default:
		return mcpRedactValue(typed, "")
	}
}

// sanitizeMCPServerObject whitelists and masks one server record. The `tools`
// list is projected to name/description/inputSchema only; a non-shape answer
// (an unexpected list of strings, say) is masked element-wise instead.
func sanitizeMCPServerObject(value any) any {
	mask := func(key string, item any) any {
		lower := strings.ToLower(key)
		switch {
		case lower == "env" || lower == "headers":
			return mcpRedactStringMap(item)
		case lower == "args":
			if list, ok := item.([]any); ok {
				return mcpRedactMixedArgs(list)
			}
			return mcpRedactValue(item, key)
		case lower == "url" || lower == "endpoint":
			if text, ok := item.(string); ok {
				return mcpRedactURL(text)
			}
			return mcpRedactValue(item, key)
		case lower == "command":
			if text, ok := item.(string); ok {
				return mcpRedactCommand(text)
			}
			return mcpRedactValue(item, key)
		case lower == "tools":
			if list, ok := item.([]any); ok {
				tools := make([]any, len(list))
				for i, tool := range list {
					tools[i] = sanitizeMCPToolObject(tool)
				}
				return tools
			}
			return mcpRedactValue(item, key)
		}
		return mcpRedactValue(item, key)
	}
	projected := mcpProjectToWhitelist(value, mcpServersPublicFields, mask)
	if projected == nil {
		return mcpRedactValue(value, "")
	}
	return projected
}

// sanitizeMCPToolObject whitelists one tool record to name/description/
// inputSchema with recursive masking over what survives. Non-object entries are
// dropped rather than falling back to raw text masking so arbitrary upstream
// strings cannot smuggle opaque credentials.
func sanitizeMCPToolObject(value any) map[string]any {
	mask := func(key string, item any) any {
		if text, ok := item.(string); ok {
			return redactEmbeddedCredentials(text)
		}
		return mcpRedactValue(item, key)
	}
	return mcpProjectToWhitelist(value, mcpToolPublicFields, mask)
}

var mcpTestAllowedErrorCodes = map[string]bool{
	"TIMEOUT":             true,
	"UNAVAILABLE":         true,
	"UNREACHABLE":         true,
	"AUTH_FAILED":         true,
	"NOT_FOUND":           true,
	"INVALID_CONFIG":      true,
	"CONNECTION_REFUSED":  true,
	"CONNECTION_RESET":    true,
	"PROTOCOL_ERROR":      true,
	"INTERNAL_ERROR":      true,
	"RATE_LIMITED":        true,
	"FORBIDDEN":           true,
	"UNAUTHORIZED":        true,
	"BAD_REQUEST":         true,
	"BAD_GATEWAY":         true,
	"SERVICE_UNAVAILABLE": true,
	"GATEWAY_TIMEOUT":     true,
	"ECONNREFUSED":        true,
	"ETIMEDOUT":           true,
	"ENOTFOUND":           true,
	"EHOSTUNREACH":        true,
	"ECONNRESET":          true,
	"EPIPE":               true,
	"EOF":                 true,
}

func mcpTestScalarString(value any, maxLen int) (string, bool) {
	text, ok := value.(string)
	if !ok {
		return "", false
	}
	trimmed := strings.TrimSpace(text)
	if trimmed == "" {
		return "", false
	}
	if maxLen > 0 && len(trimmed) > maxLen {
		trimmed = trimmed[:maxLen]
	}
	return trimmed, true
}

func mcpTestFiniteNumber(value any) (float64, bool) {
	var n float64
	switch v := value.(type) {
	case float64:
		n = v
	case float32:
		n = float64(v)
	case int:
		n = float64(v)
	case int64:
		n = float64(v)
	case json.Number:
		parsed, err := v.Float64()
		if err != nil {
			return 0, false
		}
		n = parsed
	default:
		return 0, false
	}
	if math.IsNaN(n) || math.IsInf(n, 0) || n < 0 || n > 1e12 {
		return 0, false
	}
	return n, true
}

// sanitizeMCPTestWhitelisted projects the probe answer onto canonical lowercase
// keys with explicit scalar/projected types only. Arbitrary upstream keys,
// mixed-case duplicates (`Message`, `Error`, `StatusCode`) and object-typed
// surprises are dropped; diagnostic `message`/`error` strings are always
// synthesized from fixed host copy so upstream error text can never leak.
func sanitizeMCPTestWhitelisted(value any) any {
	decoded := value
	if raw, ok := value.(json.RawMessage); ok {
		var parsed any
		if err := json.Unmarshal(raw, &parsed); err != nil {
			return map[string]any{"ok": false, "message": "MCP 服务探测失败"}
		}
		decoded = parsed
	}
	obj, ok := decoded.(map[string]any)
	if !ok {
		return map[string]any{"ok": false, "message": "MCP 服务探测失败"}
	}
	out := map[string]any{}
	hadErrorKey := false
	for rawKey, item := range obj {
		lower := strings.ToLower(rawKey)
		switch lower {
		case "error":
			hadErrorKey = true
		case "message":
			// Always synthesized by the host below.
		case "ok":
			if b, ok := item.(bool); ok {
				out["ok"] = b
			}
		case "healthy":
			if b, ok := item.(bool); ok {
				out["healthy"] = b
			}
		case "name":
			if s, ok := mcpTestScalarString(item, 120); ok {
				out["name"] = redactEmbeddedCredentials(s)
			}
		case "status":
			if s, ok := mcpTestScalarString(item, 64); ok {
				out["status"] = redactEmbeddedCredentials(s)
			}
		case "statuscode":
			if n, ok := mcpTestNumericCode(item); ok {
				out["statusCode"] = float64(n)
			}
		case "errorcode":
			if n, ok := mcpTestNumericCode(item); ok {
				out["errorCode"] = float64(n)
			} else if s, ok := mcpTestScalarString(item, 64); ok && mcpTestAllowedErrorCodes[strings.ToUpper(s)] {
				out["errorCode"] = strings.ToUpper(s)
			}
		case "code":
			if n, ok := mcpTestNumericCode(item); ok {
				out["code"] = float64(n)
			}
		case "latencyms":
			if n, ok := mcpTestFiniteNumber(item); ok {
				out["latencyMs"] = n
			}
		case "durationms":
			if n, ok := mcpTestFiniteNumber(item); ok {
				out["durationMs"] = n
			}
		case "toolcount":
			if n, ok := mcpTestNumericCode(item); ok {
				out["toolCount"] = float64(n)
			}
		case "transport":
			if s, ok := mcpTestScalarString(item, 32); ok {
				out["transport"] = redactEmbeddedCredentials(s)
			}
		case "type":
			if s, ok := mcpTestScalarString(item, 32); ok {
				out["type"] = redactEmbeddedCredentials(s)
			}
		case "url":
			if text, ok := item.(string); ok {
				out["url"] = mcpRedactURL(text)
			}
		case "endpoint":
			if text, ok := item.(string); ok {
				out["endpoint"] = mcpRedactURL(text)
			}
		case "uri":
			if text, ok := item.(string); ok {
				out["uri"] = mcpRedactURL(text)
			}
		case "command":
			if text, ok := item.(string); ok {
				out["command"] = mcpRedactCommand(text)
			}
		case "tools":
			if list, ok := item.([]any); ok {
				tools := make([]any, 0, len(list))
				for _, tool := range list {
					if sanitized := sanitizeMCPToolObject(tool); sanitized != nil {
						tools = append(tools, sanitized)
					}
				}
				out["tools"] = tools
			}
		}
	}
	diagnostic := mcpTestDiagnosticText(out)
	if diagnostic != "" {
		out["message"] = diagnostic
		if hadErrorKey {
			out["error"] = diagnostic
		}
	}
	return out
}

// mcpTestStatusWord maps the whitelisted status spelling onto a fixed word.
func mcpTestStatusWord(value any) string {
	if text, ok := value.(string); ok {
		return strings.ToLower(strings.TrimSpace(text))
	}
	return ""
}

// mcpTestNumericCode extracts a bounded numeric code the diagnostic may cite.
// Anything that is not a JSON number never reaches the text.
func mcpTestNumericCode(value any) (int, bool) {
	number, ok := mcpTestFiniteNumber(value)
	if !ok || number != float64(int(number)) || number < 0 || number >= 1e9 {
		return 0, false
	}
	return int(number), true
}

// mcpTestFieldValue reads a projected field case-insensitively: the whitelist
// keeps the upstream spelling of a key, so `statusCode` and `StatusCode` must
// resolve the same way.
func mcpTestFieldValue(projected map[string]any, key string) (any, bool) {
	value, ok := projected[key]
	if ok {
		return value, true
	}
	for name, item := range projected {
		if strings.EqualFold(name, key) {
			return item, true
		}
	}
	return nil, false
}

// mcpTestDiagnosticText chooses the fixed safe diagnostic from the projected
// fields. Every returned string is built from constants plus a bounded number,
// so no upstream text can ride along.
func mcpTestDiagnosticText(projected map[string]any) string {
	if okFlag, ok := projected["ok"].(bool); ok && okFlag {
		return "MCP 服务连接正常"
	}
	statusValue, _ := mcpTestFieldValue(projected, "status")
	if mcpTestStatusWord(statusValue) == "ok" || mcpTestStatusWord(statusValue) == "healthy" {
		return "MCP 服务连接正常"
	}
	if healthy, ok := projected["healthy"].(bool); ok && healthy {
		return "MCP 服务连接正常"
	}
	if text := mcpTestStatusWord(statusValue); strings.Contains(text, "timeout") || strings.Contains(text, "超时") {
		return "MCP 服务探测超时"
	}
	statusRaw, _ := mcpTestFieldValue(projected, "statusCode")
	errorRaw, _ := mcpTestFieldValue(projected, "errorCode")
	codeRaw, _ := mcpTestFieldValue(projected, "code")
	statusCode, hasStatusCode := mcpTestNumericCode(statusRaw)
	errorCode, hasErrorCode := mcpTestNumericCode(errorRaw)
	code, hasCode := mcpTestNumericCode(codeRaw)
	if hasStatusCode && (statusCode == http.StatusRequestTimeout || statusCode == http.StatusGatewayTimeout || statusCode == http.StatusServiceUnavailable) {
		return "MCP 服务探测超时"
	}
	if hasErrorCode {
		return fmt.Sprintf("MCP 服务探测失败（错误码 %d）", errorCode)
	}
	if hasStatusCode {
		return fmt.Sprintf("MCP 服务探测失败（HTTP %d）", statusCode)
	}
	if hasCode && !mcpTestStatusOKCode(code) {
		return fmt.Sprintf("MCP 服务探测失败（错误码 %d）", code)
	}
	return "MCP 服务探测失败"
}

// mcpTestStatusOKCode reports whether a bare code carries the ok meaning.
func mcpTestStatusOKCode(code int) bool {
	return code == 0 || code == http.StatusOK
}

// sessionApprovalPassGuard is the optional host-level gate a sessions.approve
// request may carry. A plugin that resolved an approval through a temporary
// pass names the pass and the paths the approval's tool call may touch; the
// host re-checks both against its own storage and the real filesystem before
// anything reaches the desktop core, so a revocation in another window stops
// the submission here instead of after the fact.
type sessionApprovalPassGuard struct {
	PassID      string   `json:"passId"`
	StorageKey  string   `json:"storageKey"`
	AllowedRoot string   `json:"allowedRoot"`
	WorkingDir  string   `json:"workingDir"`
	Paths       []string `json:"paths"`
	Truncated   bool     `json:"truncated"`
}

// passGuardState is the shape the pass plugin writes under its guard-state
// storage key: one active pass with its lifecycle fields and host-bound root.
type passGuardState struct {
	PassID      string `json:"passId"`
	Status      string `json:"status"`
	Revoked     bool   `json:"revoked"`
	ExpiresAt   string `json:"expiresAt"`
	AllowedRoot string `json:"allowedRoot"`
}

// enforceSessionApprovalPassGuard validates an approval request that carries a
// passGuard object. The storage read and the symlink resolution both happen
// here, in front of the core, so the gate is host-level: no core round trip,
// no plugin-visible mutation, and the guard is stripped from the payload the
// native service finally sees. A missing or malformed guard passes through
// unchanged — the guard is optional; a present-but-invalid one is a hard stop.
func (m *Manager) enforceSessionApprovalPassGuard(ctx context.Context, item entry, input map[string]any) (map[string]any, error) {
	raw, ok := input["passGuard"]
	if !ok || raw == nil {
		return input, nil
	}
	encoded, err := json.Marshal(raw)
	if err != nil {
		return nil, apiError(http.StatusBadRequest, "PLUGIN_PASS_GUARD_INVALID", "passGuard 格式无效")
	}
	var guard sessionApprovalPassGuard
	if err := json.Unmarshal(encoded, &guard); err != nil {
		return nil, apiError(http.StatusBadRequest, "PLUGIN_PASS_GUARD_INVALID", "passGuard 格式无效")
	}
	if strings.TrimSpace(guard.StorageKey) == "" || strings.TrimSpace(guard.PassID) == "" {
		return nil, apiError(http.StatusBadRequest, "PLUGIN_PASS_GUARD_INVALID", "passGuard 缺少 passId 或 storageKey")
	}
	scope := pluginStorageScope(item.source, item.manifest.ID)
	if err := validateStorageKey(guard.StorageKey); err != nil {
		return nil, err
	}
	value, exists, err := storageGet(ctx, m.db, scope, guard.StorageKey)
	if err != nil {
		return nil, apiError(http.StatusInternalServerError, "PLUGIN_STORAGE_FAILED", "无法读取通行证守卫状态")
	}
	if !exists {
		return nil, apiError(http.StatusConflict, "PASS_REVOKED", "通行证不存在或已被撤销，已拒绝提交审批")
	}
	var state passGuardState
	if json.Unmarshal(value, &state) != nil {
		return nil, apiError(http.StatusConflict, "PASS_REVOKED", "通行证守卫状态无法识别，已拒绝提交审批")
	}
	if state.PassID != guard.PassID || state.Revoked || strings.EqualFold(state.Status, "revoked") {
		return nil, apiError(http.StatusConflict, "PASS_REVOKED", "通行证已在其他窗口被撤销或与本请求不匹配，已拒绝提交审批")
	}
	if strings.TrimSpace(state.Status) != "" && !strings.EqualFold(state.Status, "active") {
		return nil, apiError(http.StatusConflict, "PASS_REVOKED", "通行证当前不是激活状态，已拒绝提交审批")
	}
	if expires := strings.TrimSpace(state.ExpiresAt); expires != "" {
		if parsed, parseErr := time.Parse(time.RFC3339, expires); parseErr == nil && !time.Now().Before(parsed) {
			return nil, apiError(http.StatusConflict, "PASS_REVOKED", "通行证已过期，已拒绝提交审批")
		}
	}
	if guard.Truncated {
		return nil, apiError(http.StatusForbidden, "PASS_PATH_ESCAPE", "候选路径超出安全核查上限，已拒绝提交审批")
	}
	const maxPassGuardPaths = 32
	const maxPassGuardPathBytes = 512
	if len(guard.WorkingDir) > maxPassGuardPathBytes || len(guard.Paths) > maxPassGuardPaths {
		return nil, apiError(http.StatusForbidden, "PASS_PATH_ESCAPE", "候选路径超出安全核查上限，已拒绝提交审批")
	}
	for _, p := range guard.Paths {
		if len(p) > maxPassGuardPathBytes {
			return nil, apiError(http.StatusForbidden, "PASS_PATH_ESCAPE", "候选路径超出安全核查上限，已拒绝提交审批")
		}
	}
	// The allowed root is bound to the host-stored pass guard state rather than
	// trusted from the request payload, so a caller cannot omit or widen it.
	if state.AllowedRoot == "" {
		return nil, apiError(http.StatusForbidden, "PASS_PATH_ESCAPE", "通行证守卫缺少绑定的允许目录，已拒绝提交审批")
	}
	resolvedStateRoot, err := resolveExistingRealDir(state.AllowedRoot)
	if err != nil {
		return nil, apiError(http.StatusForbidden, "PASS_PATH_ESCAPE", "通行证允许目录不存在或无法解析")
	}
	if guard.AllowedRoot != "" {
		resolvedReqRoot, reqErr := resolveExistingRealDir(guard.AllowedRoot)
		if reqErr != nil || resolvedReqRoot != resolvedStateRoot {
			return nil, apiError(http.StatusForbidden, "PASS_PATH_ESCAPE", "请求中的允许目录与通行证绑定目录不一致，已拒绝提交审批")
		}
	}
	if err := enforcePassGuardPathBounds(resolvedStateRoot, guard.WorkingDir, guard.Paths); err != nil {
		return nil, err
	}
	// The guard is host-consumed: the native layer receives only the approval
	// fields it understands.
	out := map[string]any{
		"id":            input["id"],
		"sessionId":     input["sessionId"],
		"decision":      input["decision"],
		"expiresAt":     input["expiresAt"],
		"interactionId": input["interactionId"],
		"value":         input["value"],
	}
	if exp, ok := input["passExpiresAt"]; ok && exp != nil {
		out["passExpiresAt"] = exp
	}
	for _, key := range []string{
		"bindingEpoch",
		"expectedBindingEpoch",
		"turnId",
		"expectedTurnId",
		"model",
		"expectedModel",
		"expectedSourceUserId",
		"expectedUserId",
		"expectedSourceWorkspaceId",
		"expectedWorkspaceId",
	} {
		if v, ok := input[key]; ok && v != nil {
			out[key] = v
		}
	}
	return out, nil
}

func resolveExistingRealDir(raw string) (string, error) {
	if raw == "" || strings.ContainsRune(raw, 0) || !filepath.IsAbs(raw) {
		return "", errors.New("invalid root")
	}
	resolved, err := resolvePassGuardComponents("", raw, 0)
	if err != nil {
		return "", err
	}
	clean := filepath.Clean(resolved)
	info, err := os.Stat(clean)
	if err != nil || !info.IsDir() {
		return "", errors.New("root is not a directory")
	}
	return clean, nil
}

// enforcePassGuardPathBounds resolves allowedRoot and every guarded path
// through the real filesystem — following symlinks to the nearest existing
// ancestor for paths that do not exist yet — and refuses anything whose real
// location escapes the real root. String-level checks cannot see a symlinked
// directory; the resolution here is what makes the boundary real.
func enforcePassGuardPathBounds(allowedRoot, workingDir string, paths []string) error {
	cleanRoot, err := resolveExistingRealDir(allowedRoot)
	if err != nil {
		return apiError(http.StatusForbidden, "PASS_PATH_ESCAPE", "通行证允许目录不存在或无法解析")
	}
	baseDir := cleanRoot
	if workingDir != "" {
		if isTildePath(workingDir) {
			return apiError(http.StatusForbidden, "PASS_PATH_ESCAPE", "工作目录包含宿主主目录前缀，已拒绝提交审批")
		}
		resolvedWD, err := resolvePassGuardComponents(cleanRoot, workingDir, 0)
		if err != nil {
			return apiError(http.StatusForbidden, "PASS_PATH_ESCAPE", "通行证保护的工作目录无法解析，已拒绝提交审批")
		}
		if !pathWithinRoot(cleanRoot, resolvedWD) {
			return apiError(http.StatusForbidden, "PASS_PATH_ESCAPE", "工作目录越过了通行证允许目录，已拒绝提交审批")
		}
		if info, statErr := os.Stat(resolvedWD); statErr == nil && !info.IsDir() {
			return apiError(http.StatusForbidden, "PASS_PATH_ESCAPE", "通行证工作目录不是真实目录，已拒绝提交审批")
		}
		baseDir = resolvedWD
	}
	for _, candidate := range paths {
		if candidate == "" {
			continue
		}
		if isTildePath(candidate) {
			return apiError(http.StatusForbidden, "PASS_PATH_ESCAPE", "路径包含宿主主目录前缀，已拒绝提交审批")
		}
		resolved, err := resolvePassGuardComponents(baseDir, candidate, 0)
		if err != nil {
			return apiError(http.StatusForbidden, "PASS_PATH_ESCAPE", "通行证保护的路径无法解析，已拒绝提交审批")
		}
		if !pathWithinRoot(cleanRoot, resolved) {
			return apiError(http.StatusForbidden, "PASS_PATH_ESCAPE", "路径越过了通行证允许目录，已拒绝提交审批")
		}
	}
	return nil
}

func isTildePath(raw string) bool {
	return raw == "~" || strings.HasPrefix(raw, "~/") || strings.HasPrefix(raw, "~\\")
}

func pathWithinRoot(cleanRoot, resolved string) bool {
	rel, err := filepath.Rel(cleanRoot, filepath.Clean(resolved))
	if err != nil {
		return false
	}
	return rel != ".." && !strings.HasPrefix(rel, ".."+string(filepath.Separator))
}

// resolvePassGuardComponents resolves rawPath component by component WITHOUT
// lexically collapsing ".." or trimming whitespace (POSIX filenames and symlink
// targets may carry leading or trailing spaces), so paths are evaluated against
// the exact real filesystem targets the OS kernel will traverse.
func resolvePassGuardComponents(baseDir, rawPath string, depth int) (string, error) {
	const maxSymlinkDepth = 40
	if depth > maxSymlinkDepth {
		return "", errors.New("symlink loop")
	}
	if rawPath == "" || strings.ContainsRune(rawPath, 0) {
		return "", errors.New("empty path")
	}
	var cur string
	var rest string
	if filepath.IsAbs(rawPath) {
		vol := filepath.VolumeName(rawPath)
		cur = vol + string(filepath.Separator)
		rest = rawPath[len(vol):]
	} else {
		if baseDir == "" {
			return "", errors.New("relative path without base")
		}
		cur = filepath.Clean(baseDir)
		rest = rawPath
	}
	parts := strings.FieldsFunc(rest, func(r rune) bool {
		return r == '/' || r == filepath.Separator
	})
	for _, seg := range parts {
		if seg == "" || seg == "." {
			continue
		}
		if seg == ".." {
			cur = filepath.Dir(cur)
			continue
		}
		next := filepath.Join(cur, seg)
		info, err := os.Lstat(next)
		if err == nil {
			if info.Mode()&os.ModeSymlink != 0 {
				target, rerr := os.Readlink(next)
				if rerr != nil {
					return "", rerr
				}
				resolvedTarget, rerr := resolvePassGuardComponents(cur, target, depth+1)
				if rerr != nil {
					return "", rerr
				}
				cur = resolvedTarget
				continue
			}
			cur = next
			continue
		}
		if !errors.Is(err, os.ErrNotExist) {
			return "", err
		}
		cur = next
	}
	return filepath.Clean(cur), nil
}
