package plugins

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"net/http"
	"strings"
	"time"

	"enhancedkimi/internal/credentials"
	"enhancedkimi/internal/httpx"
	"enhancedkimi/internal/redact"
)

const (
	storageKeyLimit   = 200
	storageValueLimit = 32 << 10
	storageListLimit  = 500
)

// actionEnvelope is the body of every plugin action call. The plugin id comes
// from the path and the token from a header; neither can be supplied by the body.
type actionEnvelope struct {
	Params json.RawMessage `json:"params,omitempty"`
	Token  string          `json:"token,omitempty"`
}

// IdentityHeader carries the renderer identity token. It is a header rather than
// a body field so an action payload written by plugin code cannot impersonate
// another plugin.
const IdentityHeader = "X-Plugin-Token"

func isInteractiveExtBridgePluginAction(action string) bool {
	switch action {
	case "extbridge.takeover", "extbridge.cert.install", "extbridge.cert.uninstall", "extbridge.sysproxy.apply", "extbridge.sysproxy.restore":
		return true
	}
	return false
}

func (m *Manager) handleAction(w http.ResponseWriter, r *http.Request) {
	id := strings.TrimSpace(r.PathValue("id"))
	action := strings.TrimSpace(r.PathValue("action"))
	if action == "" {
		httpx.Fail(w, http.StatusBadRequest, "PLUGIN_ACTION_REQUIRED", "缺少插件动作名")
		return
	}
	if isInteractiveExtBridgePluginAction(action) {
		_ = http.NewResponseController(w).SetWriteDeadline(time.Now().Add(3 * time.Minute))
	}
	value, err := m.Call(r.Context(), id, action, r.Header.Get(IdentityHeader), r)
	if err != nil {
		fail(w, err)
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"value": value})
}

// Call authorizes and runs one plugin action addressed by plugin id. The caller's
// token must match the token this manager issued to that plugin.
func (m *Manager) Call(ctx context.Context, id, action, token string, r *http.Request) (any, error) {
	id = strings.TrimSpace(id)
	action = strings.TrimSpace(action)
	m.mu.Lock()
	_, ok := m.entries[id]
	closed := m.closed
	m.mu.Unlock()
	if closed {
		return nil, m.closedError()
	}
	if !ok {
		return nil, apiError(http.StatusNotFound, "PLUGIN_NOT_FOUND", "插件未安装")
	}
	if !m.Verify(id, token) {
		return nil, apiError(http.StatusUnauthorized, "PLUGIN_IDENTITY_REJECTED", "插件身份令牌无效")
	}
	return m.runAction(ctx, id, token, action, nil, r)
}

// runAction is the single authorization gate. Both the id-addressed action route
// and the token-addressed runtime route end here, so the capability table, the
// credential injection and the activity rules cannot diverge between them.
func (m *Manager) runAction(ctx context.Context, id, token, action string, params json.RawMessage, r *http.Request) (any, error) {
	// Everything the action needs is copied while the lock is held. Reading the
	// entry afterwards would race with Enable/Disable/Uninstall, which rewrite the
	// same fields under a different lock acquisition.
	m.mu.Lock()
	installed, ok := m.entries[id]
	validToken := token != "" && subtleEqual(m.tokens[id], token)
	closed := m.closed
	core := m.core
	vault := m.vault
	var item entry
	if ok {
		item = *installed
	}
	m.mu.Unlock()
	if closed {
		return nil, m.closedError()
	}
	if !ok {
		return nil, apiError(http.StatusNotFound, "PLUGIN_NOT_FOUND", "插件未安装")
	}
	if !validToken {
		return nil, apiError(http.StatusUnauthorized, "PLUGIN_IDENTITY_REJECTED", "插件身份令牌无效")
	}
	if item.state != StateEnabled {
		return nil, apiError(http.StatusConflict, "PLUGIN_DISABLED", "插件未启用")
	}
	if m.safe != nil && m.safe() {
		return nil, apiError(http.StatusConflict, "SAFE_MODE", "安全模式已阻止插件运行")
	}
	if r != nil && len(params) > 0 {
		r = r.WithContext(context.WithValue(r.Context(), paramsKey{}, params))
	}

	m.sweepActivity(ctx)
	grants := item.grants
	switch {
	case action == "runtime.info":
		return m.runtimeInfo(ctx, item), nil
	case action == "log":
		var input struct {
			Level   string `json:"level"`
			Message string `json:"message"`
		}
		if err := decodeInto(ctx, r, params, &input); err != nil {
			return nil, err
		}
		level := strings.ToLower(strings.TrimSpace(input.Level))
		if level != "info" && level != "warn" && level != "error" {
			level = "info"
		}
		kind := ActivityLog
		if level == "error" {
			kind = ActivityError
		}
		message := truncate(redact.Text(input.Message), 300)
		_ = recordActivity(ctx, m.db, id, kind, level+": "+message, m.now())
		return map[string]any{"logged": true}, nil
	case action == "report.ready":
		return m.reportReady(ctx, id, token, r, params)
	case action == "report.error":
		return m.reportError(ctx, id, token, r, params)
	case strings.HasPrefix(action, "net."):
		switch action {
		case "net.fetch":
			return m.proxy(ctx, item, grants, vault, action, r, params)
		case "net.download":
			return m.netDownload(ctx, item, token, grants, vault, action, r, params)
		default:
			return nil, apiError(http.StatusBadRequest, "PLUGIN_ACTION_UNKNOWN", "未知的网络动作")
		}
	case strings.HasPrefix(action, "credentials."):
		// Credentials are handled here rather than forwarded to the core: the
		// plaintext lives in this process's vault, and a core adapter round trip
		// would only widen the surface that can see it. The namespace is keyed by
		// the verified install, so the privilege check runs before anything in the
		// vault is addressed.
		if err := grants.Authorize(action); err != nil {
			return nil, err
		}
		if err := m.verifyPrivilege(item); err != nil {
			return nil, err
		}
		return m.credentialsAction(ctx, item, token, grants, action, r, params)
	case isNotifyChannelAction(action):
		if err := grants.Authorize(action); err != nil {
			return nil, err
		}
		m.dataMu.RLock()
		defer m.dataMu.RUnlock()
		if err := m.ensureActiveWrite(id, token, item.source, item.installDigest); err != nil {
			return nil, err
		}
		if err := m.verifyPrivilege(item); err != nil {
			return nil, err
		}
		return m.notifyChannelAction(ctx, item, token, grants, action, r, params)
	case action == "events.poll":
		return m.pollEvents(ctx, token, m.effectiveGrants(item), r, params)
	case strings.HasPrefix(action, "commands."):
		// Commands are process-local bookkeeping: the manager, not the native
		// service, owns who registered what and which invocation is pending.
		if err := grants.Authorize(action); err != nil {
			return nil, err
		}
		if err := m.verifyPrivilege(item); err != nil {
			return nil, err
		}
		return m.commandsAction(ctx, id, action, r, params)
	case strings.HasPrefix(action, "browser."):
		if err := grants.Authorize(action); err != nil {
			return nil, err
		}
		if err := m.verifyPrivilege(item); err != nil {
			return nil, err
		}
		if err := CheckPlatformFeature(m.platformFor(ctx), FeatureBrowserView); err != nil {
			return nil, err
		}
		return m.browserAction(ctx, id, action, r, params)
	case strings.HasPrefix(action, "storage.blob."):
		if err := grants.Authorize(action); err != nil {
			return nil, err
		}
		if err := m.verifyPrivilege(item); err != nil {
			return nil, err
		}
		return m.blobStorage(ctx, item, token, action, r, params)
	case strings.HasPrefix(action, "storage."):
		// Storage is a capability like any other: dispatching on the action prefix
		// before the grant check would let a plugin use storage it never confirmed.
		if err := grants.Authorize(action); err != nil {
			return nil, err
		}
		return m.storage(ctx, item, token, action, r, params)
	}

	capability, known := actionCapability[action]
	if err := grants.Authorize(action); err != nil {
		return nil, err
	}
	// The privilege gate is deliberately separate from the capability table: a
	// grant must be backed by the verified contents of this install.
	if known && RequiresPrivilege(capability) {
		if err := m.verifyPrivilege(item); err != nil {
			return nil, err
		}
	}
	payload, err := resolveParams(r, params)
	if err != nil {
		return nil, err
	}
	switch {
	case action == "attachments.stage":
		return m.stageAttachments(ctx, id, token, payload)
	case action == "attachments.release":
		return m.releaseStagedAttachments(ctx, id, payload)
	case action == "attachments.send":
		return m.sendAttachments(ctx, id, token, payload)
	case action == "sessions.send":
		input, err := decodeObject(payload)
		if err != nil {
			return nil, err
		}
		if value := input["attachments"]; value != nil {
			paths, err := parseAttachmentPaths(value)
			if err != nil {
				return nil, err
			}
			if len(paths) > 0 {
				if err := grants.Authorize("attachments.send"); err != nil {
					return nil, err
				}
				if err := m.verifyPrivilege(item); err != nil {
					return nil, err
				}
				files, err := m.validateStagedPaths(id, token, paths)
				if err != nil {
					return nil, err
				}
				defer m.releaseSentPaths(files)
				input["attachments"] = files
				payload, err = json.Marshal(input)
				if err != nil {
					return nil, err
				}
			}
		}
	case action == "sessions.watch" || action == "sessions.unwatch":
		input, err := decodeObject(payload)
		if err != nil {
			return nil, err
		}
		agentIDs, err := parseAgentIDs(input["agentIds"])
		if err != nil {
			return nil, err
		}
		return m.sessionWatch(ctx, id, token, stringValue(input["id"]), agentIDs, action == "sessions.watch")
	case action == "tasks.watch" || action == "tasks.unwatch":
		input, err := decodeObject(payload)
		if err != nil {
			return nil, err
		}
		taskID := stringValue(input["taskId"])
		if taskID == "" {
			taskID = stringValue(input["task_id"])
		}
		agentID := stringValue(input["agentId"])
		if agentID == "" {
			agentID = stringValue(input["agent_id"])
		}
		var sinceOffset, tailBytes *int64
		if v, ok := input["sinceOffset"].(float64); ok && v >= 0 && v == math.Trunc(v) {
			vv := int64(v)
			sinceOffset = &vv
		} else if v, ok := input["since_offset"].(float64); ok && v >= 0 && v == math.Trunc(v) {
			vv := int64(v)
			sinceOffset = &vv
		}
		if v, ok := input["tailBytes"].(float64); ok && v > 0 && v == math.Trunc(v) {
			vv := int64(v)
			tailBytes = &vv
		} else if v, ok := input["tail_bytes"].(float64); ok && v > 0 && v == math.Trunc(v) {
			vv := int64(v)
			tailBytes = &vv
		}
		return m.taskWatch(ctx, id, token, stringValue(input["id"]), agentID, taskID, sinceOffset, tailBytes, action == "tasks.watch")
	case action == "ui.popout":
		if err := CheckPlatformFeature(m.platformFor(ctx), FeaturePopout); err != nil {
			return nil, err
		}
		return map[string]any{"pluginId": id}, nil
	case action == "ui.hud":
		if err := CheckPlatformFeature(m.platformFor(ctx), FeatureHUD); err != nil {
			return nil, err
		}
		return map[string]any{"pluginId": id}, nil
	case action == "workspace.worktrees":
		return m.workspaceWorktrees(ctx, payload)
	case action == "workspace.conflicts":
		return m.workspaceConflicts(ctx, payload)
	case action == "sessions.open":
		input, err := decodeObject(payload)
		if err != nil {
			return nil, err
		}
		if core == nil {
			return nil, apiError(http.StatusServiceUnavailable, "PLUGIN_CORE_UNAVAILABLE", "核心服务尚未就绪，无法执行该动作")
		}
		return m.openSession(ctx, core, input)
	case action == "handoff.preview":
		input, err := decodeObject(payload)
		if err != nil {
			return nil, err
		}
		return handoffPreview(stringValue(input["targetId"]), stringValue(input["mode"]), stringValue(input["text"]), stringValue(input["cwd"]), stringValue(input["model"]), stringValue(input["title"]))
	case action == "accounts.delete":
		// Deleting an account is irreversible, so the payload must carry the
		// explicit confirm flag. Requiring it here, in front of the core, is what
		// stops a buggy or hostile plugin from clearing an account without the
		// user-visible confirmation the renderer flow always sends.
		input, err := decodeObject(payload)
		if err != nil {
			return nil, err
		}
		if confirmed, ok := input["confirm"].(bool); !ok || !confirmed {
			return nil, apiError(http.StatusBadRequest, "PLUGIN_CONFIRM_REQUIRED", "缺少 confirm: true 确认字段，已拒绝删除账号")
		}
	}
	if core == nil {
		return nil, apiError(http.StatusServiceUnavailable, "PLUGIN_CORE_UNAVAILABLE", "核心服务尚未就绪，无法执行该动作")
	}
	native := action
	if mapped, ok := coreActionFor[action]; ok {
		native = mapped
	}
	var nativePayload json.RawMessage = payload
	// Planner threads remember which plugin created them, so stopping a plugin
	// can stop exactly the work it started. The owner travels as a reserved
	// field the planner strips; the plugin cannot set it, because this rewrites
	// whatever it sent.
	if strings.HasPrefix(action, "planner.") && action != "planner.threads" && action != "planner.models" {
		input, err := decodeObject(payload)
		if err != nil {
			return nil, err
		}
		delete(input, "pluginOwner")
		input["pluginOwner"] = id
		if nativePayload, err = json.Marshal(input); err != nil {
			return nil, err
		}
	}
	if strings.HasPrefix(action, "schedule.") {
		input, err := decodeObject(payload)
		if err != nil {
			return nil, err
		}
		delete(input, "pluginOwner")
		input["pluginOwner"] = id
		if nativePayload, err = json.Marshal(input); err != nil {
			return nil, err
		}
	}
	if action == "handoff.commit" {
		input, err := decodeObject(payload)
		if err != nil {
			return nil, err
		}
		targetID, text, mode := stringValue(input["targetId"]), stringValue(input["text"]), stringValue(input["mode"])
		preview, err := handoffPreview(targetID, mode, text, stringValue(input["cwd"]), stringValue(input["model"]), stringValue(input["title"]))
		if err != nil {
			return nil, err
		}
		native = "handoff"
		body := map[string]any{"text": text, "mode": preview.(map[string]any)["mode"]}
		if targetID != "" {
			body["targetId"] = targetID
		}
		// A new session's directory, model and title belong to the commit. They
		// are passed through only when no target is named; the core ignores them
		// for an existing session, and refusing them here would make the plugin
		// guess which of its parameters apply.
		if targetID == "" {
			for _, key := range []string{"cwd", "model", "title"} {
				if value := stringValue(input[key]); value != "" {
					body[key] = value
				}
			}
		}
		nativePayload, _ = json.Marshal(body)
	}
	if action == "automation.set" {
		sanitized, err := validatePluginAutomationSet(payload)
		if err != nil {
			return nil, err
		}
		nativePayload = sanitized
	}
	if action == "extbridge.save" || action == "extbridge.takeover" {
		sanitized, err := validatePluginExtBridgePayload(payload)
		if err != nil {
			return nil, err
		}
		nativePayload = sanitized
	}
	var waitLimitMS int
	if action == "sessions.contextMedia" || action == "sessions.mediaImage" ||
		action == "sessions.history" || action == "sessions.approve" || action == "sessions.abort" || action == "sessions.diff" ||
		action == "sessions.prompts" || action == "sessions.wait" || action == "sessions.continue" || action == "sessions.compact" ||
		action == "accounts.switch" || action == "keepalive.session.set" ||
		action == "tools.list" || action == "mcp.servers" || action == "mcp.test" ||
		action == "tasks.list" || action == "tasks.stop" || action == "recovery.get" {
		input, err := decodeObject(payload)
		if err != nil {
			return nil, err
		}
		if err := validateSessionAction(action, input); err != nil {
			return nil, err
		}
		if action == "sessions.approve" {
			if input, err = m.enforceSessionApprovalPassGuard(ctx, item, input); err != nil {
				return nil, err
			}
		}
		if action == "sessions.wait" {
			if v, ok := input["timeoutMs"].(float64); ok && v > 0 {
				waitLimitMS = int(v)
			} else {
				waitLimitMS = pluginWaitLimit
			}
		}
		nativePayload, _ = json.Marshal(forwardParams(action, input))
	}
	callCtx := ctx
	if action == "sessions.wait" {
		var cancel context.CancelFunc
		callCtx, cancel = context.WithTimeout(ctx, time.Duration(waitLimitMS+1000)*time.Millisecond)
		untrack := m.trackInflightCancel(id, cancel)
		defer func() {
			untrack()
			cancel()
		}()
	}
	var value any
	if action == "automation.hold.set" || (strings.HasPrefix(action, "schedule.") && action != "schedule.checkGit" && action != "schedule.summary") {
		m.dataMu.RLock()
		defer m.dataMu.RUnlock()
		if err := m.ensureActiveWrite(id, token, item.source, item.installDigest); err != nil {
			return nil, err
		}
		if err := m.verifyPrivilege(item); err != nil {
			return nil, err
		}
		value, err = core.Action(callCtx, native, nativePayload)
	} else {
		value, err = core.Action(callCtx, native, nativePayload)
	}
	if err != nil {
		return nil, mcpRedactActionFailure(action, coreFailure(action, err))
	}
	// MCP answers describe how servers are configured, and that description
	// routinely carries env values, headers, tokens inside URLs and secret
	// command-line flags. They are stripped here, at the single point every
	// mcp.* result passes on its way back to a plugin.
	switch action {
	case "mcp.servers":
		value = sanitizeMCPServersPayload(value)
	case "mcp.test":
		value = sanitizeMCPTestWhitelisted(value)
	}
	switch action {
	case "sessions.send", "sessions.create":
		_ = recordActivity(ctx, m.db, id, ActivitySession, "插件经核心发送会话动作："+action, m.now())
	case "config.save":
		_ = recordActivity(ctx, m.db, id, ActivityConfig, "插件修改了 Kimi Code 配置", m.now())
	case "extbridge.takeover", "extbridge.cert.install", "extbridge.cert.uninstall", "extbridge.sysproxy.apply", "extbridge.sysproxy.restore":
		_ = recordActivity(ctx, m.db, id, ActivityConfig, "插件执行了浏览器扩展桥接操作："+action, m.now())
	}
	return value, nil
}

func validatePluginExtBridgePayload(payload json.RawMessage) (json.RawMessage, error) {
	input, err := decodeObject(payload)
	if err != nil {
		return nil, err
	}
	clean := make(map[string]any, len(input))
	for _, key := range []string{"enabled", "autoSystemProxy", "overrideQuickActions", "overrideOfficial", "injectModels", "hideOfficialModels", "allowHandover"} {
		if raw, exists := input[key]; exists {
			b, ok := raw.(bool)
			if !ok {
				return nil, apiError(http.StatusBadRequest, "PLUGIN_INVALID_PARAMS", "参数 "+key+" 必须是布尔值")
			}
			clean[key] = b
		}
	}
	if rawPort, exists := input["port"]; exists && rawPort != nil {
		f, ok := rawPort.(float64)
		if !ok || math.Trunc(f) != f {
			return nil, apiError(http.StatusBadRequest, "PLUGIN_INVALID_PARAMS", "参数 port 必须是整数")
		}
		port := int(f)
		if port != 0 && (port < 1024 || port > 65535) {
			return nil, apiError(http.StatusBadRequest, "PLUGIN_INVALID_PARAMS", "参数 port 必须在 1024–65535 之间")
		}
		clean["port"] = port
	}
	if rawTarget, exists := input["targetModelId"]; exists {
		s, ok := rawTarget.(string)
		if !ok || len(s) > 256 || strings.ContainsAny(s, "\x00\r\n") {
			return nil, apiError(http.StatusBadRequest, "PLUGIN_INVALID_PARAMS", "参数 targetModelId 无效")
		}
		clean["targetModelId"] = strings.TrimSpace(s)
	}
	if rawMode, exists := input["modelSyncMode"]; exists {
		s, ok := rawMode.(string)
		trimmed := strings.ToLower(strings.TrimSpace(s))
		if !ok || (trimmed != "all" && trimmed != "selected") {
			return nil, apiError(http.StatusBadRequest, "PLUGIN_INVALID_PARAMS", "参数 modelSyncMode 必须为 all 或 selected")
		}
		clean["modelSyncMode"] = trimmed
	}
	if rawSelected, exists := input["selectedModelIds"]; exists && rawSelected != nil {
		items, ok := rawSelected.([]any)
		if !ok || len(items) > 256 {
			return nil, apiError(http.StatusBadRequest, "PLUGIN_INVALID_PARAMS", "参数 selectedModelIds 必须是模型 ID 数组")
		}
		out := make([]string, 0, len(items))
		seen := make(map[string]struct{}, len(items))
		for _, rawItem := range items {
			s, ok := rawItem.(string)
			trimmed := strings.TrimSpace(s)
			if !ok || trimmed == "" || len(trimmed) > 256 || strings.ContainsAny(trimmed, "\x00\r\n") {
				return nil, apiError(http.StatusBadRequest, "PLUGIN_INVALID_PARAMS", "参数 selectedModelIds 包含无效项")
			}
			if _, dup := seen[trimmed]; dup {
				continue
			}
			seen[trimmed] = struct{}{}
			out = append(out, trimmed)
		}
		clean["selectedModelIds"] = out
	}
	return json.Marshal(clean)
}

func (m *Manager) runtimeInfo(ctx context.Context, item entry) map[string]any {
	m.mu.Lock()
	host := m.host
	m.mu.Unlock()
	grants := m.effectiveGrants(item)
	return map[string]any{
		"id": item.manifest.ID, "name": item.manifest.Name, "version": item.manifest.Version,
		"apiVersion": item.manifest.APIVersion, "hostVersion": host,
		"capabilities": grants.Names(), "slots": grantedSlots(grants),
		"platformLimitations": pluginPlatformLimitations(m.platformFor(ctx), item.declared, item.manifest.ExecutionMode),
	}
}

// reportError records a runtime failure the plugin could not handle itself.
//
// A fatal report is the renderer telling the core that this plugin's activation
// threw, which is a different event from a plugin that misbehaves occasionally:
// the plugin must be stopped before its next poll, the reason must survive for
// the plugin page, and its identity token must die with it. A non-fatal report is
// just an activity row; the renderer applies its own rate window before it
// escalates one of those to fatal, so the core never accumulates a threshold of
// its own on top of the renderer's.
//
// The failure goes through fail() rather than Disable(): Disable clears errText,
// which would leave a faulted plugin listed as "disabled" with no explanation.
func (m *Manager) reportReady(ctx context.Context, id, token string, r *http.Request, params json.RawMessage) (any, error) {
	var input struct {
		Revision json.RawMessage `json:"revision"`
		Surface  string          `json:"surface"`
	}
	if err := decodeInto(ctx, r, params, &input); err != nil {
		return nil, err
	}
	rev, hasRev, err := parseStrictOptionalPositiveInt64(input.Revision)
	if err != nil {
		return nil, err
	}
	// Only the main host may confirm a pending official update: a popout shares
	// the plugin token with the host, and an unknown surface has no provenance at
	// all, so neither may delete `.previous` before the host finishes mounting.
	// Surface matching is exact (no case/whitespace folding) and malformed bodies
	// or invalid revision types are rejected outright.
	switch input.Surface {
	case "popout":
		return map[string]any{"recorded": false, "committed": false, "stale": false, "ignored": "popout"}, nil
	case "host":
	default:
		return map[string]any{"recorded": false, "committed": false, "stale": false, "confirmed": false, "ignored": true}, nil
	}
	committed, stale, err := m.commitPendingOfficialUpdate(id, token, rev, hasRev)
	if err != nil {
		return nil, err
	}
	if stale {
		return map[string]any{"recorded": false, "stale": true, "committed": false}, nil
	}
	return map[string]any{"recorded": true, "committed": committed, "stale": false, "confirmed": committed}, nil
}

func parseStrictOptionalPositiveInt64(raw json.RawMessage) (int64, bool, error) {
	trimmed := strings.TrimSpace(string(raw))
	if trimmed == "" {
		return 0, false, nil
	}
	if trimmed == "null" {
		return 0, false, apiError(http.StatusBadRequest, "PLUGIN_PARAMS_INVALID", "revision 必须是正整数")
	}
	// Accept only base-10 positive JSON integers (reject strings, booleans, floats, objects, arrays, 0, negatives).
	for i := 0; i < len(trimmed); i++ {
		if trimmed[i] < '0' || trimmed[i] > '9' {
			return 0, false, apiError(http.StatusBadRequest, "PLUGIN_PARAMS_INVALID", "revision 必须是正整数")
		}
	}
	var value int64
	if err := json.Unmarshal([]byte(trimmed), &value); err != nil || value <= 0 {
		return 0, false, apiError(http.StatusBadRequest, "PLUGIN_PARAMS_INVALID", "revision 必须是正整数")
	}
	return value, true, nil
}

func parseStrictInt64InRange(raw json.RawMessage, minVal, maxVal int64, msg string) (int64, error) {
	trimmed := strings.TrimSpace(string(raw))
	if trimmed == "" || trimmed == "null" {
		return 0, apiError(http.StatusBadRequest, "PLUGIN_PARAMS_INVALID", msg)
	}
	for i := 0; i < len(trimmed); i++ {
		if trimmed[i] < '0' || trimmed[i] > '9' {
			return 0, apiError(http.StatusBadRequest, "PLUGIN_PARAMS_INVALID", msg)
		}
	}
	var value int64
	if err := json.Unmarshal([]byte(trimmed), &value); err != nil || value < minVal || value > maxVal {
		return 0, apiError(http.StatusBadRequest, "PLUGIN_PARAMS_INVALID", msg)
	}
	return value, nil
}

func validatePluginAutomationSet(payload json.RawMessage) (json.RawMessage, error) {
	var raw map[string]json.RawMessage
	if err := json.Unmarshal(payload, &raw); err != nil || raw == nil {
		return nil, apiError(http.StatusBadRequest, "PLUGIN_PARAMS_INVALID", "automation.set 参数必须是 JSON 对象")
	}
	if len(raw) == 0 {
		return nil, apiError(http.StatusBadRequest, "PLUGIN_PARAMS_INVALID", "automation.set 缺少可编辑字段")
	}
	sanitized := make(map[string]json.RawMessage, len(raw))
	for key, val := range raw {
		switch key {
		case "idleKeepAlive":
			var obj map[string]json.RawMessage
			if err := json.Unmarshal(val, &obj); err != nil || obj == nil {
				return nil, apiError(http.StatusBadRequest, "PLUGIN_PARAMS_INVALID", "idleKeepAlive 必须是对象")
			}
			if len(obj) == 0 {
				return nil, apiError(http.StatusBadRequest, "PLUGIN_PARAMS_INVALID", "idleKeepAlive 缺少可编辑字段")
			}
			for ik, iv := range obj {
				switch ik {
				case "enabled":
					var b bool
					if err := json.Unmarshal(iv, &b); err != nil {
						return nil, apiError(http.StatusBadRequest, "PLUGIN_PARAMS_INVALID", "idleKeepAlive.enabled 必须是布尔值")
					}
				case "pinnedOnly":
					var b bool
					if err := json.Unmarshal(iv, &b); err != nil {
						return nil, apiError(http.StatusBadRequest, "PLUGIN_PARAMS_INVALID", "idleKeepAlive.pinnedOnly 必须是布尔值")
					}
				case "defaultCount":
					if _, err := parseStrictInt64InRange(iv, 1, 20, "idleKeepAlive.defaultCount 须为 1–20 的整数"); err != nil {
						return nil, err
					}
				case "minQuotaPercent":
					if _, err := parseStrictInt64InRange(iv, 0, 100, "idleKeepAlive.minQuotaPercent 须为 0–100 的整数"); err != nil {
						return nil, err
					}
				case "autoMinContextTokens":
					if _, err := parseStrictInt64InRange(iv, 80_000, 2_000_000, "idleKeepAlive.autoMinContextTokens 须为 80000–2000000 的整数"); err != nil {
						return nil, err
					}
				case "autoMaxCount":
					if _, err := parseStrictInt64InRange(iv, 1, 2, "idleKeepAlive.autoMaxCount 须为 1–2 的整数"); err != nil {
						return nil, err
					}
				case "autoMaxDurationMinutes":
					if _, err := parseStrictInt64InRange(iv, 1, 60, "idleKeepAlive.autoMaxDurationMinutes 须为 1–60 的整数"); err != nil {
						return nil, err
					}
				case "autoMaxSessions":
					if _, err := parseStrictInt64InRange(iv, 1, 2, "idleKeepAlive.autoMaxSessions 须为 1–2 的整数"); err != nil {
						return nil, err
					}
				case "autoAllowWallet":
					var allow bool
					if err := json.Unmarshal(iv, &allow); err != nil {
						return nil, apiError(http.StatusBadRequest, "PLUGIN_PARAMS_INVALID", "idleKeepAlive.autoAllowWallet 必须是布尔值")
					}
					if allow {
						return nil, apiError(http.StatusBadRequest, "PLUGIN_PARAMS_INVALID", "受限自动保活不允许自动授权额外钱包额度")
					}
				default:
					return nil, apiError(http.StatusBadRequest, "PLUGIN_PARAMS_INVALID", "插件不允许修改 idleKeepAlive."+ik)
				}
			}
			sanitized["idleKeepAlive"] = val
		case "compaction":
			var obj map[string]json.RawMessage
			if err := json.Unmarshal(val, &obj); err != nil || obj == nil {
				return nil, apiError(http.StatusBadRequest, "PLUGIN_PARAMS_INVALID", "compaction 必须是对象")
			}
			if len(obj) == 0 {
				return nil, apiError(http.StatusBadRequest, "PLUGIN_PARAMS_INVALID", "compaction 缺少可编辑字段")
			}
			for ck, cv := range obj {
				switch ck {
				case "enabled":
					var b bool
					if err := json.Unmarshal(cv, &b); err != nil {
						return nil, apiError(http.StatusBadRequest, "PLUGIN_PARAMS_INVALID", "compaction.enabled 必须是布尔值")
					}
				case "warmOnly":
					var b bool
					if err := json.Unmarshal(cv, &b); err != nil {
						return nil, apiError(http.StatusBadRequest, "PLUGIN_PARAMS_INVALID", "compaction.warmOnly 必须是布尔值")
					}
				case "pinnedOnly":
					var b bool
					if err := json.Unmarshal(cv, &b); err != nil {
						return nil, apiError(http.StatusBadRequest, "PLUGIN_PARAMS_INVALID", "compaction.pinnedOnly 必须是布尔值")
					}
				case "idleMinutes":
					if _, err := parseStrictInt64InRange(cv, 5, 1440, "compaction.idleMinutes 须为 5–1440 的整数"); err != nil {
						return nil, err
					}
				case "contextThreshold":
					if _, err := parseStrictInt64InRange(cv, 1, 100, "compaction.contextThreshold 须为 1–100 的整数"); err != nil {
						return nil, err
					}
				default:
					return nil, apiError(http.StatusBadRequest, "PLUGIN_PARAMS_INVALID", "插件不允许修改 compaction."+ck)
				}
			}
			sanitized["compaction"] = val
		case "recovery":
			var rec map[string]json.RawMessage
			if err := json.Unmarshal(val, &rec); err != nil || rec == nil {
				return nil, apiError(http.StatusBadRequest, "PLUGIN_PARAMS_INVALID", "recovery 必须是对象")
			}
			if len(rec) == 0 {
				return nil, apiError(http.StatusBadRequest, "PLUGIN_PARAMS_INVALID", "recovery 缺少可编辑字段")
			}
			for rk := range rec {
				if rk != "enabled" && rk != "intervalSeconds" {
					return nil, apiError(http.StatusBadRequest, "PLUGIN_PARAMS_INVALID", "插件不允许修改 recovery."+rk)
				}
			}
			sanitized["recovery"] = val
		default:
			return nil, apiError(http.StatusBadRequest, "PLUGIN_PARAMS_INVALID", "插件不允许修改自动化配置节 "+key)
		}
	}
	encoded, err := json.Marshal(sanitized)
	if err != nil {
		return nil, apiError(http.StatusBadRequest, "PLUGIN_PARAMS_INVALID", "无法序列化 automation.set 参数")
	}
	return encoded, nil
}

func parseOptionalInt64(v any) (int64, bool) {
	switch n := v.(type) {
	case float64:
		if n == math.Trunc(n) && n > 0 {
			return int64(n), true
		}
	case int64:
		if n > 0 {
			return n, true
		}
	case int:
		if n > 0 {
			return int64(n), true
		}
	}
	return 0, false
}

func (m *Manager) reportError(ctx context.Context, id, token string, r *http.Request, params json.RawMessage) (any, error) {
	var input struct {
		Message           string `json:"message"`
		Code              string `json:"code"`
		Fatal             bool   `json:"fatal"`
		Revision          any    `json:"revision"`
		PendingUpdateOnly bool   `json:"pendingUpdateOnly"`
	}
	if err := decodeInto(ctx, r, params, &input); err != nil {
		return nil, err
	}
	message := truncate(redact.Text(strings.TrimSpace(input.Message)), 300)
	code := truncate(redact.Text(strings.TrimSpace(input.Code)), 60)
	if message == "" {
		message = "插件报告了未说明的异常"
	}
	detail := message
	if code != "" {
		detail = code + ": " + message
	}
	rev, hasRev := parseOptionalInt64(input.Revision)
	if !input.Fatal {
		m.mu.Lock()
		live := m.entries[id]
		stale := live == nil || !subtleEqual(m.tokens[id], token) || (hasRev && live.revision != rev)
		m.mu.Unlock()
		if stale {
			return map[string]any{"recorded": false, "stale": true}, nil
		}
		_ = recordActivity(ctx, m.db, id, ActivityError, detail, m.now())
		return map[string]any{"recorded": true}, nil
	}

	// Hold the lifecycle lock across identity/revision verification, pending-update
	// rollback, and faulting so a delayed report from an older renderer instance can
	// never fault or roll back a newer enabled revision.
	m.installMu.Lock()
	defer m.installMu.Unlock()

	m.mu.Lock()
	item := m.entries[id]
	if item == nil || !subtleEqual(m.tokens[id], token) || (hasRev && item.revision != rev) {
		m.mu.Unlock()
		return map[string]any{"recorded": false, "stale": true, "stopped": false}, nil
	}
	hasPending := item.pendingUpdate != nil
	if input.PendingUpdateOnly && (!hasRev || !hasPending || item.pendingUpdate.NewRevision != rev) {
		m.mu.Unlock()
		return map[string]any{"recorded": false, "stopped": false, "rolledBack": false}, nil
	}
	alreadyStopped := item.state != StateEnabled && item.errText != ""
	m.mu.Unlock()

	if hasPending {
		rolledBack, deferred, restoredVersion, state := m.tryRollbackPendingOfficialUpdateLocked(ctx, id, token, rev, hasRev, detail)
		if rolledBack {
			return map[string]any{
				"recorded":        true,
				"stopped":         false,
				"rolledBack":      true,
				"restoredVersion": restoredVersion,
				"state":           state,
			}, nil
		}
		if deferred {
			return map[string]any{
				"recorded":         true,
				"stopped":          true,
				"rolledBack":       false,
				"rollbackDeferred": true,
				"state":            state,
			}, nil
		}
		// The pending update existed but the rollback failed (backup refused or
		// unrestorable): report rolledBack=false with the post-rollback state so
		// the renderer shows a failure, not a recovery.
		if state != "" {
			return map[string]any{
				"recorded":   true,
				"stopped":    true,
				"rolledBack": false,
				"state":      state,
			}, nil
		}
	}
	if alreadyStopped {
		_ = recordActivity(ctx, m.db, id, ActivityError, detail, m.now())
		return map[string]any{"recorded": true, "stopped": false}, nil
	}
	now := m.now()
	m.fail(ctx, id, StateFaulted, detail, ActivityError, now)
	return map[string]any{"recorded": true, "stopped": true, "state": StateFaulted}, nil
}

// coreFailure keeps a coded plugin error as-is and hides everything else. The
// core adapter in package server is responsible for translating native service
// errors into *Error before they get here, so a raw Go error never reaches the
// renderer with its internal text.
func coreFailure(action string, err error) error {
	var pluginErr *Error
	if errors.As(err, &pluginErr) {
		return pluginErr
	}
	return apiError(http.StatusUnprocessableEntity, "PLUGIN_ACTION_FAILED", action+" 执行失败")
}

// mcpRedactActionFailure maps one MCP action failure onto a fixed safe
// message. An upstream NativeError.Message can embed anything the server put
// in its error text — URLs, tokens, opaque secrets no format detector spots —
// so the message is never forwarded: the plugin gets a category string chosen
// by status code, plus the safe HTTP status and error code it already had.
func mcpRedactActionFailure(action string, err error) error {
	if action != "mcp.servers" && action != "mcp.test" {
		return err
	}
	var pluginErr *Error
	if !errors.As(err, &pluginErr) {
		return err
	}
	if errors.Is(err, context.DeadlineExceeded) || pluginErr.Status == http.StatusRequestTimeout || pluginErr.Status == http.StatusGatewayTimeout {
		pluginErr.Message = "MCP 服务探测超时"
	} else if pluginErr.Status == http.StatusNotFound {
		pluginErr.Message = "未找到指定的 MCP 服务"
	} else if pluginErr.Status == http.StatusBadGateway || pluginErr.Status == http.StatusServiceUnavailable {
		pluginErr.Message = "官方 MCP 服务当前不可用"
	} else if action == "mcp.servers" {
		pluginErr.Message = "无法读取 MCP 服务列表"
	} else {
		pluginErr.Message = "MCP 服务探测失败"
	}
	return pluginErr
}

// resolveParams returns the action payload. The id-addressed route carries the
// params in the request body; the token-addressed route already has them. Both
// end at the same value, so a plugin cannot get a different payload shape
// depending on which route it used.
func resolveParams(r *http.Request, params json.RawMessage) (json.RawMessage, error) {
	if len(params) > 0 {
		if params[0] != '{' && params[0] != '[' && string(params) != "null" {
			return nil, apiError(http.StatusBadRequest, "PLUGIN_PARAMS_INVALID", "动作参数必须是 JSON 对象")
		}
		return params, nil
	}
	if r == nil {
		return json.RawMessage("{}"), nil
	}
	if stored, ok := r.Context().Value(paramsKey{}).(json.RawMessage); ok {
		return stored, nil
	}
	body := http.MaxBytesReader(nil, r.Body, httpx.BodyLimit(r))
	decoder := json.NewDecoder(body)
	envelope := actionEnvelope{}
	if err := decoder.Decode(&envelope); err != nil {
		return nil, apiError(http.StatusBadRequest, "PLUGIN_PARAMS_INVALID", "请求格式无效或超过大小限制")
	}
	if len(envelope.Params) == 0 {
		return json.RawMessage("{}"), nil
	}
	if envelope.Params[0] != '{' && envelope.Params[0] != '[' && string(envelope.Params) != "null" {
		return nil, apiError(http.StatusBadRequest, "PLUGIN_PARAMS_INVALID", "动作参数必须是 JSON 对象")
	}
	return envelope.Params, nil
}

func decodeInto(ctx context.Context, r *http.Request, params json.RawMessage, out any) error {
	payload, err := resolveParams(r, params)
	if err != nil {
		return err
	}
	if len(payload) == 0 || string(payload) == "null" {
		return nil
	}
	if err := json.Unmarshal(payload, out); err != nil {
		return apiError(http.StatusBadRequest, "PLUGIN_PARAMS_INVALID", "动作参数格式无效")
	}
	return nil
}

type paramsKey struct{}

func (m *Manager) storage(ctx context.Context, item entry, token, action string, r *http.Request, params json.RawMessage) (any, error) {
	id := item.manifest.ID
	scope := pluginStorageScope(item.source, id)
	var input struct {
		Key    string          `json:"key"`
		Prefix string          `json:"prefix"`
		Value  json.RawMessage `json:"value"`
	}
	switch action {
	case "storage.get":
		if err := decodeInto(ctx, r, params, &input); err != nil {
			return nil, err
		}
		if err := validateStorageKey(input.Key); err != nil {
			return nil, err
		}
		value, ok, err := storageGet(ctx, m.db, scope, input.Key)
		if err != nil {
			return nil, apiError(http.StatusInternalServerError, "PLUGIN_STORAGE_FAILED", "无法读取插件存储")
		}
		if !ok {
			return map[string]any{"value": nil, "found": false}, nil
		}
		return map[string]any{"value": string(value), "found": true}, nil
	case "storage.set":
		if err := decodeInto(ctx, r, params, &input); err != nil {
			return nil, err
		}
		if err := validateStorageKey(input.Key); err != nil {
			return nil, err
		}
		if len(input.Value) == 0 {
			input.Value = json.RawMessage("null")
		}
		if len(input.Value) > storageValueLimit {
			return nil, apiError(http.StatusRequestEntityTooLarge, "PLUGIN_STORAGE_LIMIT", fmt.Sprintf("单个值不超过 %d 字节", storageValueLimit))
		}
		m.dataMu.RLock()
		defer m.dataMu.RUnlock()
		if err := m.ensureActiveWrite(id, token, item.source, ""); err != nil {
			return nil, err
		}
		if id == KCTPluginID && input.Key == KCTSettingsKey && item.source == SourceBundled {
			if err := m.verifyPrivilege(item); err != nil {
				return nil, err
			}
		}
		verifiedSource, err := m.resolveStorageVerifiedSource(ctx, item, scope, input.Key, input.Value)
		if err != nil {
			return nil, apiError(http.StatusInternalServerError, "PLUGIN_STORAGE_FAILED", "无法读取插件存储")
		}
		m.leaseMu.Lock()
		setErr := storageSetWithSource(ctx, m.db, scope, input.Key, input.Value, verifiedSource, m.now())
		m.leaseMu.Unlock()
		if setErr != nil {
			return nil, apiError(http.StatusInternalServerError, "PLUGIN_STORAGE_FAILED", "无法写入插件存储")
		}
		return map[string]any{"saved": true}, nil
	case "storage.delete":
		if err := decodeInto(ctx, r, params, &input); err != nil {
			return nil, err
		}
		if err := validateStorageKey(input.Key); err != nil {
			return nil, err
		}
		m.dataMu.RLock()
		defer m.dataMu.RUnlock()
		if err := m.ensureActiveWrite(id, token, item.source, ""); err != nil {
			return nil, err
		}
		if id == KCTPluginID && input.Key == KCTSettingsKey && item.source == SourceBundled {
			if err := m.verifyPrivilege(item); err != nil {
				return nil, err
			}
		}
		m.leaseMu.Lock()
		delErr := storageDelete(ctx, m.db, scope, input.Key)
		m.leaseMu.Unlock()
		if delErr != nil {
			return nil, apiError(http.StatusInternalServerError, "PLUGIN_STORAGE_FAILED", "无法删除插件存储项")
		}
		return map[string]any{"deleted": true}, nil
	case "storage.list":
		if err := decodeInto(ctx, r, params, &input); err != nil {
			return nil, err
		}
		keys, err := storageList(ctx, m.db, scope, input.Prefix, storageListLimit)
		if err != nil {
			return nil, apiError(http.StatusInternalServerError, "PLUGIN_STORAGE_FAILED", "无法列出插件存储")
		}
		return map[string]any{"keys": keys}, nil
	case "storage.lease":
		var leaseInput struct {
			Op    string `json:"op"`
			Key   string `json:"key"`
			Owner string `json:"owner"`
			TTLMs int64  `json:"ttlMs"`
		}
		if err := decodeInto(ctx, r, params, &leaseInput); err != nil {
			return nil, err
		}
		if err := validateStorageKey(leaseInput.Key); err != nil {
			return nil, err
		}
		op := strings.TrimSpace(leaseInput.Op)
		owner := strings.TrimSpace(leaseInput.Owner)
		if owner == "" || len(owner) > 128 {
			return nil, apiError(http.StatusBadRequest, "PLUGIN_PARAMS_INVALID", "租约持有者标识无效")
		}
		switch op {
		case "claim", "renew":
			if leaseInput.TTLMs < 1000 || leaseInput.TTLMs > 300000 {
				return nil, apiError(http.StatusBadRequest, "PLUGIN_PARAMS_INVALID", "租约有效期须在 1000 至 300000 毫秒之间")
			}
		case "release":
		default:
			return nil, apiError(http.StatusBadRequest, "PLUGIN_PARAMS_INVALID", "未知的租约操作")
		}
		m.dataMu.RLock()
		defer m.dataMu.RUnlock()
		if id == KCTPluginID && leaseInput.Key == KCTSettingsKey && item.source == SourceBundled {
			return nil, apiError(http.StatusForbidden, "PLUGIN_STORAGE_PROTECTED", "受保护的配置键不可用作租约")
		}
		m.leaseMu.Lock()
		if err := m.ensureActiveWrite(id, token, item.source, ""); err != nil {
			m.leaseMu.Unlock()
			return nil, err
		}
		res, err := storageLeaseOp(ctx, m.db, scope, leaseInput.Key, op, owner, leaseInput.TTLMs, m.now())
		if err == nil {
			m.trackLeaseLocked(id, scope, leaseInput.Key, op, owner, res)
		}
		m.leaseMu.Unlock()
		if err != nil {
			return nil, apiError(http.StatusInternalServerError, "PLUGIN_STORAGE_FAILED", "无法更新插件存储租约")
		}
		out := map[string]any{}
		switch op {
		case "claim":
			out["acquired"] = res.Acquired
		case "renew":
			out["renewed"] = res.Renewed
		case "release":
			out["released"] = res.Released
		}
		if res.Owner != "" {
			out["owner"] = res.Owner
		}
		if res.ExpiresAt != 0 {
			out["expiresAt"] = res.ExpiresAt
		}
		return out, nil
	case "storage.cas":
		var casInput struct {
			Key            string          `json:"key"`
			ExpectedExists bool            `json:"expectedExists"`
			Expected       json.RawMessage `json:"expected"`
			Value          json.RawMessage `json:"value"`
		}
		if err := decodeInto(ctx, r, params, &casInput); err != nil {
			return nil, err
		}
		if err := validateStorageKey(casInput.Key); err != nil {
			return nil, err
		}
		if len(casInput.Value) == 0 {
			return nil, apiError(http.StatusBadRequest, "PLUGIN_PARAMS_INVALID", "缺少要写入的值")
		}
		if len(casInput.Value) > storageValueLimit {
			return nil, apiError(http.StatusRequestEntityTooLarge, "PLUGIN_STORAGE_LIMIT", fmt.Sprintf("单个值不超过 %d 字节", storageValueLimit))
		}
		if casInput.ExpectedExists && len(casInput.Expected) == 0 {
			return nil, apiError(http.StatusBadRequest, "PLUGIN_PARAMS_INVALID", "缺少期望值")
		}
		m.dataMu.RLock()
		defer m.dataMu.RUnlock()
		if err := m.ensureActiveWrite(id, token, item.source, ""); err != nil {
			return nil, err
		}
		if id == KCTPluginID && casInput.Key == KCTSettingsKey && item.source == SourceBundled {
			return nil, apiError(http.StatusForbidden, "PLUGIN_STORAGE_PROTECTED", "受保护的配置键不可使用 CAS 写入")
		}
		m.leaseMu.Lock()
		res, err := storageCompareAndSet(ctx, m.db, scope, casInput.Key, casInput.ExpectedExists, casInput.Expected, casInput.Value, m.now())
		m.leaseMu.Unlock()
		if err != nil {
			return nil, apiError(http.StatusInternalServerError, "PLUGIN_STORAGE_FAILED", "无法原子更新插件存储")
		}
		out := map[string]any{
			"swapped": res.Swapped,
			"found":   res.Found,
		}
		if res.Found && len(res.Current) > 0 {
			out["current"] = string(res.Current)
		}
		return out, nil
	}
	return nil, apiError(http.StatusBadRequest, "PLUGIN_ACTION_UNKNOWN", "未知的存储动作")
}

type kctEndpointBinding struct {
	Provider          string `json:"provider"`
	CustomEndpoint    string `json:"customEndpoint"`
	UseCredential     *bool  `json:"useCredential"`
	EndpointConfirmed bool   `json:"endpointConfirmed"`
}

func (b kctEndpointBinding) sameBinding(other kctEndpointBinding) bool {
	useA := b.UseCredential == nil || *b.UseCredential
	useB := other.UseCredential == nil || *other.UseCredential
	return b.Provider == other.Provider && b.CustomEndpoint == other.CustomEndpoint && useA == useB
}

// resolveStorageVerifiedSource decides whether a storage.set write may mark a
// row as verified by item.source. Ordinary plugin keys are always verified by
// the authenticated caller. KCT's settings key is stricter: saving ordinary
// preferences from the inline popover (such as targetLanguage) must not
// silently promote a pre-upgrade customEndpoint whose provenance was unverified
// unless the settings form explicitly sent endpointConfirmed=true, or an
// already-verified customEndpoint binding stayed unchanged.
func (m *Manager) resolveStorageVerifiedSource(ctx context.Context, item entry, scope, key string, value json.RawMessage) (string, error) {
	if item.manifest.ID != KCTPluginID || key != KCTSettingsKey {
		return item.source, nil
	}
	var next kctEndpointBinding
	if err := json.Unmarshal(value, &next); err != nil {
		return "", nil
	}
	if next.Provider != "custom" {
		return item.source, nil
	}
	if next.EndpointConfirmed {
		return item.source, nil
	}
	prevRaw, prevVerified, found, err := storageGetWithSource(ctx, m.db, scope, key)
	if err != nil {
		return "", err
	}
	if found && prevVerified == item.source {
		var prev kctEndpointBinding
		if json.Unmarshal(prevRaw, &prev) == nil && prev.Provider == "custom" && prev.sameBinding(next) {
			return item.source, nil
		}
	}
	return "", nil
}

func validateStorageKey(key string) error {
	if key == "" || len(key) > storageKeyLimit {
		return apiError(http.StatusBadRequest, "PLUGIN_STORAGE_KEY", fmt.Sprintf("存储键必须为 1–%d 个字符", storageKeyLimit))
	}
	if strings.ContainsAny(key, "\x00\n\r") {
		return apiError(http.StatusBadRequest, "PLUGIN_STORAGE_KEY", "存储键不能包含控制字符")
	}
	return nil
}

// pollEvents forwards only the scopes the grant covers. A plugin cannot widen
// its subscription by asking for a scope it was not granted: the denied scopes
// are dropped and the granted ones still work.
func (m *Manager) pollEvents(ctx context.Context, token string, grants Grants, r *http.Request, params json.RawMessage) (any, error) {
	var input struct {
		After      int64    `json:"after"`
		Scopes     []string `json:"scopes"`
		WaitMS     int      `json:"waitMs"`
		PeerTokens []string `json:"peerTokens"`
	}
	if err := decodeInto(ctx, r, params, &input); err != nil {
		return nil, err
	}
	if input.WaitMS < 0 {
		input.WaitMS = 0
	}
	if input.WaitMS > 10000 {
		input.WaitMS = 10000
	}
	if len(input.Scopes) > 32 {
		return nil, apiError(http.StatusBadRequest, "PLUGIN_EVENT_SCOPE", "订阅的 scope 数量过多")
	}
	if len(input.PeerTokens) > 32 {
		return nil, apiError(http.StatusBadRequest, "PLUGIN_EVENT_SCOPE", "参与轮询的插件数量过多")
	}
	allowed := allowedPollScopes(grants, input.Scopes)
	page := EventPage{Events: []Event{}, Next: input.After}
	m.mu.Lock()
	core := m.core
	m.mu.Unlock()
	if len(allowed) > 0 && core != nil {
		var err error
		page, err = core.Events().Poll(ctx, input.After, allowed, time.Duration(input.WaitMS)*time.Millisecond)
		if err != nil {
			return nil, apiError(http.StatusServiceUnavailable, "PLUGIN_EVENTS_UNAVAILABLE", "事件通道暂不可用")
		}
	}
	// Check live tokens and grants after the long poll, before handing events
	// back to the renderer.
	leader, ok := m.eventPollInstall(token)
	if !ok {
		return nil, apiError(http.StatusUnauthorized, "PLUGIN_IDENTITY_REJECTED", "插件身份令牌无效")
	}
	allowed = allowedPollScopes(m.effectiveGrants(leader), allowed)
	filtered := page.Events[:0]
	for _, event := range page.Events {
		for _, scope := range allowed {
			if event.Scope == scope {
				filtered = append(filtered, event)
				break
			}
		}
	}
	page.Events = filtered
	if len(input.PeerTokens) == 0 {
		return page, nil
	}
	peerScopes := make([][]string, len(input.PeerTokens))
	for i, peerToken := range input.PeerTokens {
		if peer, ok := m.eventPollInstall(peerToken); ok {
			peerScopes[i] = allowedPollScopes(m.effectiveGrants(peer), allowed)
		}
	}
	return struct {
		EventPage
		PeerScopes [][]string `json:"peerScopes"`
	}{page, peerScopes}, nil
}

func allowedPollScopes(grants Grants, scopes []string) []string {
	allowed := make([]string, 0, len(scopes))
	for _, scope := range scopes {
		if len(scope) <= 200 && EventScopeAllowed(grants, scope) {
			allowed = append(allowed, scope)
		}
	}
	return allowed
}

func (m *Manager) eventPollInstall(token string) (entry, bool) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.closed || token == "" {
		return entry{}, false
	}
	for id, candidate := range m.tokens {
		if subtleEqual(token, candidate) {
			item := m.entries[id]
			if item != nil && item.state == StateEnabled {
				return *item, true
			}
			break
		}
	}
	return entry{}, false
}

// credentialValue resolves one vault entry for injection. The plaintext is read
// only here, used immediately and never returned to the caller; a locked vault
// and a missing entry are distinguished so the plugin page can tell the user
// which one to fix.
func credentialValue(ctx context.Context, vault *credentials.Vault, name string) (string, error) {
	if vault == nil {
		return "", apiError(http.StatusServiceUnavailable, "PLUGIN_CREDENTIAL_UNAVAILABLE", "凭据库不可用")
	}
	value, err := vault.Get(ctx, name)
	if errors.Is(err, credentials.ErrLocked) {
		return "", apiError(http.StatusLocked, "PLUGIN_CREDENTIAL_LOCKED", "凭据库已锁定，请在凭据页解锁后重试")
	}
	if errors.Is(err, credentials.ErrNotFound) {
		return "", apiError(http.StatusNotFound, "PLUGIN_CREDENTIAL_MISSING", "凭据库中没有 "+name)
	}
	if err != nil {
		return "", apiError(http.StatusServiceUnavailable, "PLUGIN_CREDENTIAL_UNAVAILABLE", "无法读取凭据")
	}
	return string(value), nil
}

// pluginCredentialValue resolves one credential for injection under the calling
// plugin's verified namespace, with the legacy bare ref as a read-only fallback
// for the verified official plugin that stored it before credentials were
// namespaced. The plaintext is read only here, used immediately and never
// returned to the caller; a locked vault and a missing entry are distinguished
// so the plugin page can tell the user which one to fix.
func (m *Manager) pluginCredentialValue(ctx context.Context, vault *credentials.Vault, item entry, name string) (string, error) {
	if isReservedPluginCredentialName(name) {
		return "", reservedCredentialError()
	}
	if vault == nil {
		return "", apiError(http.StatusServiceUnavailable, "PLUGIN_CREDENTIAL_UNAVAILABLE", "凭据库不可用")
	}
	value, err := vault.Get(ctx, pluginCredentialKey(item.source, item.manifest.ID, name))
	if errors.Is(err, credentials.ErrNotFound) {
		if legacy, ok := m.legacyCredentialKey(item, name); ok {
			return credentialValue(ctx, vault, legacy)
		}
	}
	if err != nil {
		switch {
		case errors.Is(err, credentials.ErrLocked):
			return "", apiError(http.StatusLocked, "PLUGIN_CREDENTIAL_LOCKED", "凭据库已锁定，请在凭据页解锁后重试")
		case errors.Is(err, credentials.ErrNotFound):
			return "", apiError(http.StatusNotFound, "PLUGIN_CREDENTIAL_MISSING", "凭据库中没有 "+name)
		}
		return "", apiError(http.StatusServiceUnavailable, "PLUGIN_CREDENTIAL_UNAVAILABLE", "无法读取凭据")
	}
	return string(value), nil
}
