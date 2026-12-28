package desktop

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"sort"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/coder/websocket"
)

type NativeTurnError struct {
	Code       string `json:"code"`
	Message    string `json:"message"`
	StatusCode int    `json:"status_code"`
}

type NativeTokenUsage struct {
	InputOther         int64 `json:"input_other,omitempty"`
	Output             int64 `json:"output,omitempty"`
	InputCacheRead     int64 `json:"input_cache_read,omitempty"`
	InputCacheCreation int64 `json:"input_cache_creation,omitempty"`
}

type NativeTurnStep struct {
	Index        int               `json:"index"`
	Outcome      string            `json:"outcome,omitempty"`
	StartedAt    string            `json:"started_at,omitempty"`
	EndedAt      string            `json:"ended_at,omitempty"`
	FinishReason string            `json:"finish_reason,omitempty"`
	Usage        *NativeTokenUsage `json:"usage,omitempty"`
}

type NativeTask struct {
	TaskID           string `json:"task_id"`
	ID               string `json:"id,omitempty"`
	SessionID        string `json:"session_id,omitempty"`
	AgentID          string `json:"agent_id,omitempty"`
	Kind             string `json:"kind,omitempty"`
	Status           string `json:"status,omitempty"`
	Outcome          string `json:"outcome,omitempty"`
	Phase            string `json:"phase,omitempty"`
	Detached         *bool  `json:"detached,omitempty"`
	Description      string `json:"description,omitempty"`
	ChildAgentID     string `json:"child_agent_id,omitempty"`
	ParentToolCallID string `json:"parent_tool_call_id,omitempty"`
	SwarmIndex       *int   `json:"swarm_index,omitempty"`
	Command          string `json:"command,omitempty"`
	StartedAt        string `json:"started_at,omitempty"`
	EndedAt          string `json:"ended_at,omitempty"`
	ResultSummary    string `json:"result_summary,omitempty"`
	Error            string `json:"error,omitempty"`
	StateReason      string `json:"state_reason,omitempty"`
	Model            string `json:"model,omitempty"`
	Thinking         string `json:"thinking,omitempty"`
}

type NativeTodoItem struct {
	Title  string `json:"title"`
	Status string `json:"status"`
}

type NativeAgentState struct {
	AgentID        string `json:"agent_id,omitempty"`
	Status         string `json:"status,omitempty"`
	Compacting     bool   `json:"compacting,omitempty"`
	Model          string `json:"model,omitempty"`
	Thinking       string `json:"thinking,omitempty"`
	PermissionMode string `json:"permission_mode,omitempty"`
	PlanMode       bool   `json:"plan_mode,omitempty"`
	SwarmMode      bool   `json:"swarm_mode,omitempty"`
	TowerMode      bool   `json:"tower_mode,omitempty"`
}

type NativeNotice struct {
	Level  string `json:"level,omitempty"`
	Title  string `json:"title,omitempty"`
	Detail string `json:"detail,omitempty"`
	Code   string `json:"code,omitempty"`
	At     string `json:"event_created_at,omitempty"`
}

type NativeItem struct {
	ItemID        string             `json:"item_id"`
	CreatedAt     string             `json:"created_at,omitempty"`
	StartedAt     string             `json:"started_at,omitempty"`
	EndedAt       string             `json:"ended_at,omitempty"`
	Attachments   []NativeAttachment `json:"attachments,omitempty"`
	Type          string             `json:"type"`
	Text          string             `json:"text"`
	Reasoning     string             `json:"reasoning,omitempty"`
	Thinking      string             `json:"thinking,omitempty"`
	ToolCalls     []NativeToolCall   `json:"tool_calls,omitempty"`
	Duration      *int64             `json:"duration_ms,omitempty"`
	Output        any                `json:"output"`
	Error         any                `json:"error"`
	Name          string             `json:"name"`
	Stage         string             `json:"stage"`
	Status        string             `json:"status"`
	Outcome       string             `json:"outcome"`
	InteractionID string             `json:"interaction_id"`
	TaskID        string             `json:"task_id,omitempty"`
	AgentRefs     json.RawMessage    `json:"agent_refs,omitempty"`
	Media         []NativeMedia      `json:"media,omitempty"`
	Input         any                `json:"input"`
	InputText     string             `json:"input_text"`
	Display       json.RawMessage    `json:"display"`
	toolPreview   *cachedToolPreview
}

func (item NativeItem) reasoningText() string {
	if (item.Type == "reasoning" || item.Type == "thinking") && item.Text != "" {
		return item.Text
	}
	if item.Reasoning != "" {
		return item.Reasoning
	}
	return item.Thinking
}

const (
	cachedItemDisplayLimit = 20000
	// Keep 8 bytes past the 20,000-byte display truncation limit so backing off
	// to a valid UTF-8 rune boundary still leaves len > 20000 and preserves the
	// exact boundedText truncation suffix without pinning multi-MB strings.
	cachedItemRawMaxBytes = cachedItemDisplayLimit + 8
)

func clipRawUTF8(s string, maxBytes int) string {
	if len(s) <= maxBytes {
		return s
	}
	cut := maxBytes
	for cut > 0 && !utf8.RuneStart(s[cut]) {
		cut--
	}
	return strings.Clone(s[:cut])
}

func appendBoundedDelta(current, delta string, maxBytes int) string {
	if delta == "" || len(current) >= maxBytes {
		return current
	}
	rem := maxBytes - len(current)
	if len(delta) <= rem {
		return current + delta
	}
	cut := rem
	for cut > 0 && !utf8.RuneStart(delta[cut]) {
		cut--
	}
	if cut == 0 {
		return current
	}
	if current == "" {
		return strings.Clone(delta[:cut])
	}
	return current + delta[:cut]
}

func (item *NativeItem) isUserPrompt() bool {
	return item.Type == "user_message" || item.Type == "user"
}

func compactCachedItem(item *NativeItem, turnTerminal bool) {
	if len(item.Media) > 0 {
		media := item.Media
		item.Media = nil
		for _, m := range media {
			if m.isImage() {
				item.Media = []NativeMedia{{Kind: "image"}}
				break
			}
		}
	}
	item.Reasoning = clipRawUTF8(item.Reasoning, cachedItemRawMaxBytes)
	item.Thinking = clipRawUTF8(item.Thinking, cachedItemRawMaxBytes)
	if !item.isUserPrompt() {
		item.InputText = clipRawUTF8(item.InputText, cachedItemRawMaxBytes)
		item.Text = clipRawUTF8(item.Text, cachedItemRawMaxBytes)
	}
	ended := turnTerminal || item.Status == "ended"
	item.Output = compactToolValue(item.Output, ended)
	item.Error = compactToolValue(item.Error, ended)
	if ended {
		item.Display = nil
		item.Input = compactToolValue(item.Input, true)
	}
	item.toolPreview = nil
	if !turnTerminal && item.Type == "tool_call" && item.ItemID != "" {
		preview := renderToolPreview(item.ItemID, *item)
		item.toolPreview = &preview
	}
}

func compactToolValue(value any, ended bool) any {
	if s, ok := value.(string); ok {
		return clipRawUTF8(s, cachedItemRawMaxBytes)
	}
	if ended && value != nil {
		if data, err := json.Marshal(value); err == nil && len(data) > cachedItemDisplayLimit {
			return toolJSONPrefix(data)
		}
	}
	return value
}

func toolJSONPrefix(data []byte) string {
	cut := min(len(data), cachedItemRawMaxBytes)
	for cut > 0 && cut < len(data) && !utf8.RuneStart(data[cut]) {
		cut--
	}
	return string(data[:cut])
}

func compactCachedTurn(turn *NativeTurn) {
	term := terminalTurn(*turn)
	for i := range turn.Items {
		compactCachedItem(&turn.Items[i], term)
	}
}

func compactCachedTurns(turns []NativeTurn) {
	for i := range turns {
		compactCachedTurn(&turns[i])
	}
}

func (item *NativeItem) applyPatch(raw json.RawMessage, terminal bool) {
	var fields map[string]json.RawMessage
	if json.Unmarshal(raw, &fields) != nil || len(fields) == 0 {
		return
	}
	next := *item
	// Unmarshal reuses slices and pointers. Detach patched fields from earlier snapshots.
	for field := range fields {
		switch strings.ToLower(field) {
		case "display":
			next.Display = nil
		case "agent_refs":
			next.AgentRefs = nil
		case "duration_ms":
			next.Duration = nil
		case "attachments":
			next.Attachments = nil
		case "media":
			next.Media = nil
		case "tool_calls":
			next.ToolCalls = nil
		case "input":
			next.Input = nil
		case "output":
			next.Output = nil
		case "error":
			next.Error = nil
		}
	}
	if json.Unmarshal(raw, &next) == nil {
		compactCachedItem(&next, terminal)
		*item = next
	}
}

func (item *NativeItem) appendDelta(field, delta string) {
	switch field {
	case "text", "thinking", "reasoning":
		if item.Type == "reasoning" || item.Type == "thinking" {
			item.Text = appendBoundedDelta(item.reasoningText(), delta, cachedItemRawMaxBytes)
		} else if field == "text" {
			if item.isUserPrompt() {
				item.Text += delta
			} else {
				item.Text = appendBoundedDelta(item.Text, delta, cachedItemRawMaxBytes)
			}
		} else {
			item.Reasoning = appendBoundedDelta(item.reasoningText(), delta, cachedItemRawMaxBytes)
		}
	case "input_text":
		item.toolPreview = nil
		if item.isUserPrompt() {
			item.InputText += delta
		} else {
			item.InputText = appendBoundedDelta(item.InputText, delta, cachedItemRawMaxBytes)
		}
	case "output":
		if output, ok := item.Output.(string); ok || item.Output == nil {
			item.toolPreview = nil
			item.Output = appendBoundedDelta(output, delta, cachedItemRawMaxBytes)
		}
	}
}

type NativeTurn struct {
	TurnID string `json:"turn_id"`
	// Ordinal is the official page cursor. Older turns carry a smaller ordinal,
	// so a history page asks for the turns below the smallest one it already has.
	Ordinal      *int64            `json:"ordinal,omitempty"`
	Kind         string            `json:"kind,omitempty"`
	Status       string            `json:"status,omitempty"`
	Outcome      string            `json:"outcome,omitempty"`
	EndReason    string            `json:"end_reason,omitempty"`
	Continuation string            `json:"continuation,omitempty"`
	StartedAt    string            `json:"started_at,omitempty"`
	EndedAt      string            `json:"ended_at,omitempty"`
	DurationMS   *int64            `json:"duration_ms,omitempty"`
	Usage        *NativeTokenUsage `json:"usage,omitempty"`
	Steps        []NativeTurnStep  `json:"steps,omitempty"`
	Retry        json.RawMessage   `json:"retry,omitempty"`
	Items        []NativeItem      `json:"items"`
	Error        *NativeTurnError  `json:"error"`
}

type NativeFrame struct {
	Type             string           `json:"type"`
	SessionID        string           `json:"session_id"`
	AgentID          string           `json:"agent_id"`
	EventCreatedAt   string           `json:"event_created_at,omitempty"`
	RequestID        string           `json:"request_id,omitempty"`
	TurnID           string           `json:"turn_id"`
	Turn             NativeTurn       `json:"turn"`
	Turns            []NativeTurn     `json:"turns"`
	Step             *NativeTurnStep  `json:"step,omitempty"`
	Retry            json.RawMessage  `json:"retry,omitempty"`
	Item             NativeItem       `json:"item"`
	ItemID           string           `json:"item_id"`
	Set              json.RawMessage  `json:"set"`
	Field            string           `json:"field"`
	Delta            string           `json:"delta"`
	TurnIDs          []string         `json:"turn_ids"`
	Goal             json.RawMessage  `json:"goal"`
	Tasks            []NativeTask     `json:"tasks,omitempty"`
	Task             *NativeTask      `json:"task,omitempty"`
	TaskID           string           `json:"task_id,omitempty"`
	Outcome          string           `json:"outcome,omitempty"`
	Phase            string           `json:"phase,omitempty"`
	Detached         *bool            `json:"detached,omitempty"`
	Description      string           `json:"description,omitempty"`
	ChildAgentID     string           `json:"child_agent_id,omitempty"`
	ParentToolCallID string           `json:"parent_tool_call_id,omitempty"`
	SwarmIndex       *int             `json:"swarm_index,omitempty"`
	Command          string           `json:"command,omitempty"`
	StartedAt        string           `json:"started_at,omitempty"`
	EndedAt          string           `json:"ended_at,omitempty"`
	ResultSummary    string           `json:"result_summary,omitempty"`
	ErrorText        string           `json:"error,omitempty"`
	StateReason      string           `json:"state_reason,omitempty"`
	Offset           int64            `json:"offset,omitempty"`
	Text             string           `json:"text,omitempty"`
	Compacting       bool             `json:"compacting,omitempty"`
	Model            string           `json:"model,omitempty"`
	Thinking         string           `json:"thinking,omitempty"`
	PermissionMode   string           `json:"permission_mode,omitempty"`
	PlanMode         bool             `json:"plan_mode,omitempty"`
	SwarmMode        bool             `json:"swarm_mode,omitempty"`
	TowerMode        bool             `json:"tower_mode,omitempty"`
	ContextTokens    *int64           `json:"context_tokens,omitempty"`
	MaxContextTokens *int64           `json:"max_context_tokens,omitempty"`
	TodoItems        []NativeTodoItem `json:"items,omitempty"`
	Level            string           `json:"level,omitempty"`
	Title            string           `json:"title,omitempty"`
	Detail           string           `json:"detail,omitempty"`
	Code             json.RawMessage  `json:"code,omitempty"`
	Msg              string           `json:"msg,omitempty"`
	Raw              json.RawMessage  `json:"-"`
	NativeInteraction
	epoch uint64
}

func (f NativeFrame) CodeInt() int {
	if len(f.Code) == 0 {
		return 0
	}
	var value int
	if json.Unmarshal(f.Code, &value) == nil {
		return value
	}
	return 0
}

func (f NativeFrame) CodeString() string {
	if len(f.Code) == 0 {
		return ""
	}
	var value string
	if json.Unmarshal(f.Code, &value) == nil {
		return value
	}
	return strings.TrimSpace(string(f.Code))
}

func (f NativeFrame) AsTask() NativeTask {
	if len(f.Raw) > 0 {
		var task NativeTask
		if json.Unmarshal(f.Raw, &task) == nil && task.TaskID != "" {
			if task.SessionID == "" {
				task.SessionID = f.SessionID
			}
			if task.AgentID == "" {
				task.AgentID = f.AgentID
			}
			if task.Detached == nil {
				task.Detached = f.Detached
			}
			return task
		}
	}
	return NativeTask{
		TaskID:           f.TaskID,
		SessionID:        f.SessionID,
		AgentID:          f.AgentID,
		Kind:             f.NativeInteraction.Kind,
		Status:           f.NativeInteraction.Status,
		Outcome:          f.Outcome,
		Phase:            f.Phase,
		Detached:         f.Detached,
		Description:      f.Description,
		ChildAgentID:     f.ChildAgentID,
		ParentToolCallID: f.ParentToolCallID,
		SwarmIndex:       f.SwarmIndex,
		Command:          f.Command,
		StartedAt:        f.StartedAt,
		EndedAt:          f.EndedAt,
		ResultSummary:    f.ResultSummary,
		Error:            f.ErrorText,
		StateReason:      f.StateReason,
		Model:            f.Model,
		Thinking:         f.Thinking,
	}
}

func (f NativeFrame) AsAgentState() NativeAgentState {
	agentID := f.AgentID
	if agentID == "" {
		agentID = "main"
	}
	return NativeAgentState{
		AgentID:        agentID,
		Status:         f.NativeInteraction.Status,
		Compacting:     f.Compacting,
		Model:          f.Model,
		Thinking:       f.Thinking,
		PermissionMode: f.PermissionMode,
		PlanMode:       f.PlanMode,
		SwarmMode:      f.SwarmMode,
		TowerMode:      f.TowerMode,
	}
}

func (f NativeFrame) AsNotice() NativeNotice {
	return NativeNotice{
		Level:  f.Level,
		Title:  f.Title,
		Detail: f.Detail,
		Code:   f.CodeString(),
		At:     f.EventCreatedAt,
	}
}

type NativeInteraction struct {
	turnID  string
	ID      string `json:"interaction_id"`
	Kind    string `json:"kind"`
	Status  string `json:"status"`
	Request struct {
		ToolName  string           `json:"tool_name"`
		Action    string           `json:"action"`
		Display   json.RawMessage  `json:"tool_input_display"`
		Questions []NativeQuestion `json:"questions"`
	} `json:"request"`
}

func (k *KAPClient) connectionEpoch() uint64 {
	if k == nil {
		return 0
	}
	k.mu.Lock()
	defer k.mu.Unlock()
	if k.socket == nil {
		return 0
	}
	return k.socketEpoch
}

func (k *KAPClient) watchActive(kind, sessionID, agentID, taskID string) bool {
	sid := strings.TrimSpace(sessionID)
	aid := firstNonEmpty(strings.TrimSpace(agentID), "main")
	k.mu.Lock()
	defer k.mu.Unlock()
	if k.socket == nil {
		return false
	}
	switch kind {
	case "session":
		return k.activeAgents[sid][aid] != 0
	case "task":
		return k.activeTasks[watchedTaskKey{sid, aid, strings.TrimSpace(taskID)}] != 0
	}
	return false
}

func (k *KAPClient) activateAgentLocked(sessionID, agentID string, gen uint64) {
	if k.activeAgents == nil {
		k.activeAgents = map[string]map[string]uint64{}
	}
	if k.activeAgents[sessionID] == nil {
		k.activeAgents[sessionID] = map[string]uint64{}
	}
	k.activeAgents[sessionID][agentID] = gen
}

func (k *KAPClient) activateTaskLocked(key watchedTaskKey, gen uint64) {
	if k.activeTasks == nil {
		k.activeTasks = map[watchedTaskKey]uint64{}
	}
	k.activeTasks[key] = gen
}

func (k *KAPClient) sendFrameTo(conn *websocket.Conn, value any) error {
	if conn == nil {
		return errors.New("官方事件连接尚未建立")
	}
	data, err := json.Marshal(value)
	if err != nil {
		return err
	}
	k.writeMu.Lock()
	defer k.writeMu.Unlock()
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	return conn.Write(ctx, websocket.MessageText, data)
}

func (k *KAPClient) sendFrame(value any) error {
	k.mu.Lock()
	conn := k.socket
	k.mu.Unlock()
	return k.sendFrameTo(conn, value)
}

func normalizeAgentIDs(agentIDs []string) []string {
	if len(agentIDs) == 0 {
		return nil
	}
	seen := make(map[string]bool, len(agentIDs))
	out := make([]string, 0, len(agentIDs))
	for _, raw := range agentIDs {
		id := strings.TrimSpace(raw)
		if id == "" || seen[id] {
			continue
		}
		seen[id] = true
		out = append(out, id)
	}
	sort.Strings(out)
	return out
}

type watchedTaskKey struct {
	sessionID string
	agentID   string
	taskID    string
}

type watchedTaskSpec struct {
	sinceOffset *int64
	tailBytes   *int64
	gen         uint64
}

func sameTaskSpec(a, b watchedTaskSpec) bool {
	if a.gen != b.gen {
		return false
	}
	if (a.sinceOffset == nil) != (b.sinceOffset == nil) {
		return false
	}
	if a.sinceOffset != nil && *a.sinceOffset != *b.sinceOffset {
		return false
	}
	if (a.tailBytes == nil) != (b.tailBytes == nil) {
		return false
	}
	if a.tailBytes != nil && *a.tailBytes != *b.tailBytes {
		return false
	}
	return true
}

func (k *KAPClient) nextReplayRequestID(prefix string) string {
	k.pendingMu.Lock()
	k.pendingSeq++
	id := fmt.Sprintf("%s-%d", prefix, k.pendingSeq)
	k.pendingMu.Unlock()
	return id
}

func buildSubscribeFrame(requestID, sessionID string, agentIDs []string) map[string]any {
	if requestID == "" {
		requestID = sessionID
	}
	frame := map[string]any{
		"type":       "subscribe",
		"request_id": requestID,
		"session_id": sessionID,
	}
	if len(agentIDs) > 0 && !(len(agentIDs) == 1 && agentIDs[0] == "main") {
		frame["agent_ids"] = agentIDs
	}
	return frame
}

func buildTaskWatchFrame(requestID string, key watchedTaskKey, spec watchedTaskSpec) map[string]any {
	frame := map[string]any{
		"type":       "task.watch",
		"request_id": requestID,
		"session_id": key.sessionID,
		"agent_id":   key.agentID,
		"task_id":    key.taskID,
	}
	if spec.sinceOffset != nil && *spec.sinceOffset >= 0 {
		frame["since_offset"] = *spec.sinceOffset
	}
	if spec.tailBytes != nil && *spec.tailBytes > 0 {
		frame["tail_bytes"] = *spec.tailBytes
	}
	return frame
}

func (k *KAPClient) nextPendingRequest(prefix string) (string, chan NativeFrame) {
	k.pendingMu.Lock()
	if k.pendingFrames == nil {
		k.pendingFrames = map[string]chan NativeFrame{}
	}
	k.pendingSeq++
	reqID := fmt.Sprintf("%s-%d", prefix, k.pendingSeq)
	ch := make(chan NativeFrame, 1)
	k.pendingFrames[reqID] = ch
	k.pendingMu.Unlock()
	return reqID, ch
}

func (k *KAPClient) clearPendingRequest(reqID string) {
	k.pendingMu.Lock()
	delete(k.pendingFrames, reqID)
	k.pendingMu.Unlock()
}

func (k *KAPClient) Watch(id string) error {
	return k.WatchAgents(id, nil)
}

// WatchAgents subscribes to one session and optionally additional agent_ids
// (such as subagents). When a live WebSocket is connected, it waits for the
// official server's response frame before adding the agents to k.watched so a
// rejected subscription never stays in the reconnect set.
func (k *KAPClient) WatchAgents(id string, agentIDs []string) error {
	if id == "" {
		return errors.New("缺少会话 ID")
	}
	normalized := normalizeAgentIDs(agentIDs)
	effective := normalized
	if len(effective) == 0 {
		effective = []string{"main"}
	}
	k.mu.Lock()
	hook := k.watchHook
	k.mu.Unlock()
	if hook != nil {
		if err := hook(id); err != nil {
			return err
		}
	}
	for {
		k.mu.Lock()
		conn := k.socket
		if conn != nil {
			k.mu.Unlock()
			if err := k.subscribeAgents(conn, id, normalized, effective); err != nil {
				return err
			}
			k.mu.Lock()
			if k.socket != nil && k.socket != conn {
				k.mu.Unlock()
				continue
			}
		}
		if k.watched == nil {
			k.watched = map[string]map[string]uint64{}
		}
		agents := k.watched[id]
		if agents == nil {
			agents = map[string]uint64{}
			k.watched[id] = agents
		}
		for _, aid := range effective {
			k.watchVer++
			agents[aid] = k.watchVer
			if conn != nil && k.socket == conn {
				k.activateAgentLocked(id, aid, k.watchVer)
			}
		}
		k.mu.Unlock()
		return nil
	}
}

func (k *KAPClient) subscribeAgents(conn *websocket.Conn, id string, normalized, effective []string) error {
	reqID, ch := k.nextPendingRequest("sub")
	defer k.clearPendingRequest(reqID)
	if err := k.sendFrameTo(conn, buildSubscribeFrame(reqID, id, normalized)); err != nil {
		return err
	}
	timer := time.NewTimer(5 * time.Second)
	defer timer.Stop()
	select {
	case resp := <-ch:
		if code := resp.CodeInt(); code != 0 {
			msg := resp.Msg
			if msg == "" {
				msg = "官方服务拒绝了会话订阅"
			}
			return &NativeError{Code: "NATIVE_ERROR", NativeCode: code, Message: "官方接口返回：" + msg, Status: http.StatusConflict}
		}
	case <-timer.C:
		k.sendBestEffortUnsubscribe(conn, id, effective)
		return errors.New("等待官方会话订阅确认超时")
	}
	return nil
}

func (k *KAPClient) sendBestEffortUnsubscribe(conn *websocket.Conn, id string, attempted []string) {
	if conn == nil || id == "" {
		return
	}
	k.mu.Lock()
	if k.socket != conn {
		k.mu.Unlock()
		return
	}
	agents := k.watched[id]
	var toDrop []string
	for _, aid := range attempted {
		if agents == nil || agents[aid] == 0 {
			toDrop = append(toDrop, aid)
		}
	}
	dropWhole := len(agents) == 0
	k.mu.Unlock()
	if len(toDrop) == 0 {
		return
	}
	reqID, _ := k.nextPendingRequest("unsub")
	k.clearPendingRequest(reqID)
	frame := map[string]any{"type": "unsubscribe", "request_id": reqID, "session_id": id}
	if !dropWhole {
		frame["agent_ids"] = toDrop
	}
	_ = k.sendFrameTo(conn, frame)
}

func (k *KAPClient) sendBestEffortTaskUnwatch(conn *websocket.Conn, key watchedTaskKey) {
	if conn == nil || key.sessionID == "" || key.taskID == "" {
		return
	}
	k.mu.Lock()
	sameConn := k.socket == conn
	_, stillWatched := k.watchedTasks[key]
	k.mu.Unlock()
	if !sameConn || stillWatched {
		return
	}
	reqID, _ := k.nextPendingRequest("task-unwatch")
	k.clearPendingRequest(reqID)
	_ = k.sendFrameTo(conn, map[string]any{
		"type":       "task.unwatch",
		"request_id": reqID,
		"session_id": key.sessionID,
		"agent_id":   key.agentID,
		"task_id":    key.taskID,
	})
}

func (k *KAPClient) Unwatch(id string) {
	k.UnwatchAgents(id, nil)
}

func (k *KAPClient) UnwatchAgents(id string, agentIDs []string) {
	normalized := normalizeAgentIDs(agentIDs)
	k.mu.Lock()
	if len(normalized) == 0 {
		delete(k.watched, id)
		delete(k.activeAgents, id)
	} else if agents := k.watched[id]; agents != nil {
		for _, aid := range normalized {
			delete(agents, aid)
			delete(k.activeAgents[id], aid)
		}
		if len(k.activeAgents[id]) == 0 {
			delete(k.activeAgents, id)
		}
		if len(agents) == 0 {
			delete(k.watched, id)
		}
	}
	k.watchVer++
	conn := k.socket
	k.mu.Unlock()
	if conn != nil {
		reqID, _ := k.nextPendingRequest("unsub")
		k.clearPendingRequest(reqID)
		frame := map[string]any{"type": "unsubscribe", "request_id": reqID, "session_id": id}
		if len(normalized) > 0 {
			frame["agent_ids"] = normalized
		}
		_ = k.sendFrameTo(conn, frame)
	}
}

func (k *KAPClient) WatchTask(ctx context.Context, sessionID, agentID, taskID string, sinceOffset, tailBytes *int64) (*NativeTask, error) {
	sid := strings.TrimSpace(sessionID)
	tid := strings.TrimSpace(taskID)
	if sid == "" || tid == "" {
		return nil, errors.New("缺少会话 ID 或任务 ID")
	}
	aid := strings.TrimSpace(agentID)
	if aid == "" {
		aid = "main"
	}
	key := watchedTaskKey{sessionID: sid, agentID: aid, taskID: tid}
	spec := watchedTaskSpec{sinceOffset: cloneInt64Ptr(sinceOffset), tailBytes: cloneInt64Ptr(tailBytes)}

	for {
		var task *NativeTask
		k.mu.Lock()
		conn := k.socket
		if conn != nil {
			k.mu.Unlock()
			var err error
			task, err = k.subscribeTask(ctx, conn, key, spec)
			if err != nil {
				return nil, err
			}
			k.mu.Lock()
			if k.socket != nil && k.socket != conn {
				k.mu.Unlock()
				continue
			}
		}
		if k.watchedTasks == nil {
			k.watchedTasks = map[watchedTaskKey]watchedTaskSpec{}
		}
		k.watchVer++
		spec.gen = k.watchVer
		k.watchedTasks[key] = spec
		if conn != nil && k.socket == conn {
			k.activateTaskLocked(key, spec.gen)
		}
		k.mu.Unlock()
		return task, nil
	}
}

func (k *KAPClient) subscribeTask(ctx context.Context, conn *websocket.Conn, key watchedTaskKey, spec watchedTaskSpec) (*NativeTask, error) {
	reqID, ch := k.nextPendingRequest("task-watch")
	defer k.clearPendingRequest(reqID)
	if err := k.sendFrameTo(conn, buildTaskWatchFrame(reqID, key, spec)); err != nil {
		return nil, err
	}
	timer := time.NewTimer(10 * time.Second)
	defer timer.Stop()
	select {
	case resp := <-ch:
		if code := resp.CodeInt(); code != 0 {
			msg := resp.Msg
			if msg == "" {
				msg = "订阅任务输出失败"
			}
			return nil, &NativeError{Code: "NATIVE_ERROR", NativeCode: code, Message: "官方接口返回：" + msg, Status: http.StatusConflict}
		}
		return resp.Task, nil
	case <-timer.C:
		k.sendBestEffortTaskUnwatch(conn, key)
		return nil, errors.New("等待任务输出订阅响应超时")
	case <-ctx.Done():
		k.sendBestEffortTaskUnwatch(conn, key)
		return nil, ctx.Err()
	}
}

func (k *KAPClient) UnwatchTask(sessionID, agentID, taskID string) {
	sid := strings.TrimSpace(sessionID)
	tid := strings.TrimSpace(taskID)
	if sid == "" || tid == "" {
		return
	}
	aid := strings.TrimSpace(agentID)
	if aid == "" {
		aid = "main"
	}
	key := watchedTaskKey{sessionID: sid, agentID: aid, taskID: tid}
	k.mu.Lock()
	delete(k.watchedTasks, key)
	delete(k.activeTasks, key)
	k.watchVer++
	conn := k.socket
	k.mu.Unlock()
	if conn != nil {
		reqID, _ := k.nextPendingRequest("task-unwatch")
		k.clearPendingRequest(reqID)
		_ = k.sendFrameTo(conn, map[string]any{
			"type":       "task.unwatch",
			"request_id": reqID,
			"session_id": sid,
			"agent_id":   aid,
			"task_id":    tid,
		})
	}
}

func (k *KAPClient) StopTaskWS(ctx context.Context, sessionID, agentID, taskID string) (*NativeTask, error) {
	sid := strings.TrimSpace(sessionID)
	tid := strings.TrimSpace(taskID)
	if sid == "" || tid == "" {
		return nil, errors.New("缺少会话 ID 或任务 ID")
	}
	aid := strings.TrimSpace(agentID)
	if aid == "" {
		aid = "main"
	}
	k.pendingMu.Lock()
	if k.pendingFrames == nil {
		k.pendingFrames = map[string]chan NativeFrame{}
	}
	k.pendingSeq++
	reqID := fmt.Sprintf("task-stop-%d", k.pendingSeq)
	ch := make(chan NativeFrame, 1)
	k.pendingFrames[reqID] = ch
	k.pendingMu.Unlock()
	defer func() {
		k.pendingMu.Lock()
		delete(k.pendingFrames, reqID)
		k.pendingMu.Unlock()
	}()

	if err := k.sendFrame(map[string]any{
		"type":       "task.stop",
		"request_id": reqID,
		"session_id": sid,
		"agent_id":   aid,
		"task_id":    tid,
	}); err != nil {
		return nil, err
	}
	timer := time.NewTimer(10 * time.Second)
	defer timer.Stop()
	select {
	case resp := <-ch:
		if code := resp.CodeInt(); code != 0 {
			msg := resp.Msg
			if msg == "" {
				msg = "停止后台任务失败"
			}
			return nil, &NativeError{Code: "NATIVE_ERROR", NativeCode: code, Message: "官方接口返回：" + msg, Status: http.StatusConflict}
		}
		return resp.Task, nil
	case <-timer.C:
		return nil, errors.New("等待停止后台任务响应超时")
	case <-ctx.Done():
		return nil, ctx.Err()
	}
}

func (k *KAPClient) deliverResponseFrame(frame NativeFrame) {
	if frame.RequestID == "" {
		return
	}
	k.pendingMu.Lock()
	ch, ok := k.pendingFrames[frame.RequestID]
	if ok {
		delete(k.pendingFrames, frame.RequestID)
	}
	k.pendingMu.Unlock()
	if ok {
		select {
		case ch <- frame:
		default:
		}
	}
}

func decodeWSFrames(data []byte) []NativeFrame {
	trimmed := bytes.TrimSpace(data)
	if len(trimmed) == 0 {
		return nil
	}
	if trimmed[0] == '[' {
		var rawItems []json.RawMessage
		if json.Unmarshal(trimmed, &rawItems) != nil {
			return nil
		}
		frames := make([]NativeFrame, 0, len(rawItems))
		for _, item := range rawItems {
			var frame NativeFrame
			if json.Unmarshal(item, &frame) != nil {
				continue
			}
			frame.Raw = append(json.RawMessage(nil), item...)
			frames = append(frames, frame)
		}
		return frames
	}
	var frame NativeFrame
	if json.Unmarshal(trimmed, &frame) != nil {
		return nil
	}
	frame.Raw = append(json.RawMessage(nil), trimmed...)
	return []NativeFrame{frame}
}

const (
	defaultEventPingInterval     = 20 * time.Second
	defaultEventPingTimeout      = 10 * time.Second
	defaultEventReplayAckTimeout = 15 * time.Second
)

type eventConnProbe interface {
	Ping(ctx context.Context) error
	CloseNow() error
}

type replayTarget struct {
	kind      string
	sessionID string
	agentIDs  []string
	agentGens map[string]uint64
	taskKey   watchedTaskKey
	taskSpec  watchedTaskSpec
}

func startEventConnProbe(
	ctx context.Context,
	conn eventConnProbe,
	hasPendingReplay bool,
	pingInterval, pingTimeout, replayAckTimeout time.Duration,
) (markReplaySettled func(), stop func()) {
	noop := func() {}
	if conn == nil || ctx.Err() != nil || (pingInterval <= 0 && (!hasPendingReplay || replayAckTimeout <= 0)) {
		return noop, noop
	}

	probeCtx, probeCancel := context.WithCancel(ctx)
	replaySettled := make(chan struct{})
	var settleOnce sync.Once
	markReplaySettled = func() {
		settleOnce.Do(func() {
			close(replaySettled)
		})
	}
	done := make(chan struct{})

	go func() {
		defer close(done)

		var probeTimer *time.Timer
		var probeC <-chan time.Time
		if pingInterval > 0 {
			probeTimer = time.NewTimer(pingInterval)
			defer probeTimer.Stop()
			probeC = probeTimer.C
		}

		var replayTimer *time.Timer
		var replayC <-chan time.Time
		var settledC <-chan struct{}
		if hasPendingReplay && replayAckTimeout > 0 {
			replayTimer = time.NewTimer(replayAckTimeout)
			defer replayTimer.Stop()
			replayC = replayTimer.C
			settledC = replaySettled
		}

		for {
			select {
			case <-probeCtx.Done():
				return
			case <-settledC:
				if replayTimer != nil {
					replayTimer.Stop()
				}
				replayC = nil
				settledC = nil
				if probeC == nil {
					return
				}
			case <-replayC:
				select {
				case <-replaySettled:
					replayC = nil
					settledC = nil
					if probeC == nil {
						return
					}
					continue
				default:
				}
				if probeCtx.Err() != nil {
					return
				}
				_ = conn.CloseNow()
				return
			case <-probeC:
				if probeCtx.Err() != nil {
					return
				}
				pingCtx := probeCtx
				var pingCancel context.CancelFunc
				if pingTimeout > 0 {
					pingCtx, pingCancel = context.WithTimeout(probeCtx, pingTimeout)
				}
				err := conn.Ping(pingCtx)
				if pingCancel != nil {
					pingCancel()
				}
				if err != nil {
					if probeCtx.Err() != nil {
						return
					}
					_ = conn.CloseNow()
					return
				}
				if probeCtx.Err() != nil {
					return
				}
				probeTimer.Reset(pingInterval)
			}
		}
	}()

	stop = func() {
		probeCancel()
		<-done
	}
	return markReplaySettled, stop
}

func (k *KAPClient) RunEvents(ctx context.Context, onFrame func(NativeFrame)) {
	k.runEventsLoop(ctx, onFrame, k.runEventConnection)
}

func (k *KAPClient) runEventsLoop(ctx context.Context, onFrame func(NativeFrame), runConn func(context.Context, func(NativeFrame)) (bool, error)) {
	backoff := k.backoffMin
	for ctx.Err() == nil {
		connected, err := runConn(ctx, onFrame)
		if ctx.Err() != nil {
			return
		}
		// A socket that carried traffic earns a fresh short backoff. A socket
		// that never opened keeps doubling, so a quit official client is found
		// within seconds instead of being polled every 1.5s forever.
		if connected {
			backoff = k.backoffMin
		} else if err != nil && k.home != "" {
			// The recorded port and token belong to the process that wrote them.
			k.invalidate()
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(backoff):
		}
		if backoff < k.backoffMax {
			if backoff *= 2; backoff > k.backoffMax {
				backoff = k.backoffMax
			}
		}
	}
}

// runEventConnection keeps one socket alive and reports whether it ever became
// usable, so the caller can decide how far to back off.
func (k *KAPClient) runEventConnection(ctx context.Context, onFrame func(NativeFrame)) (bool, error) {
	endpoint, token, err := k.websocketURL()
	if err != nil {
		return false, err
	}
	conn, _, err := websocket.Dial(ctx, endpoint, &websocket.DialOptions{Subprotocols: []string{"kimi-code.bearer." + token}, HTTPHeader: http.Header{"User-Agent": []string{"EKD/0.3"}}})
	if err != nil {
		return false, err
	}
	conn.SetReadLimit(8 << 20)
	// Replay subscriptions onto conn before publishing k.socket so a concurrent
	// UnwatchAgents/UnwatchTask can never overtake an older replay subscribe frame.
	sentSessions := map[string]map[string]uint64{}
	sentTasks := map[watchedTaskKey]watchedTaskSpec{}
	replayTargets := map[string]replayTarget{}
	var lastVer, epoch uint64
	replayedOnce := false
	for {
		k.mu.Lock()
		curVer := k.watchVer
		if replayedOnce && curVer == lastVer {
			k.socket = conn
			k.socketEpoch++
			epoch = k.socketEpoch
			k.activeAgents, k.activeTasks = nil, nil
			k.mu.Unlock()
			break
		}
		desiredSessions := make(map[string]map[string]uint64, len(k.watched))
		for sid, agents := range k.watched {
			copied := make(map[string]uint64, len(agents))
			for aid, gen := range agents {
				copied[aid] = gen
			}
			desiredSessions[sid] = copied
		}
		desiredTasks := make(map[watchedTaskKey]watchedTaskSpec, len(k.watchedTasks))
		for key, spec := range k.watchedTasks {
			desiredTasks[key] = spec
		}
		lastVer = curVer
		k.mu.Unlock()

		// Subscribe newly desired or generation-replaced session/agent pairs.
		for sid, agents := range desiredSessions {
			var toAdd []string
			for aid, wantGen := range agents {
				if sentSessions[sid] == nil || sentSessions[sid][aid] != wantGen {
					toAdd = append(toAdd, aid)
				}
			}
			if len(toAdd) > 0 {
				sort.Strings(toAdd)
				reqID := k.nextReplayRequestID("resub")
				if err = k.sendFrameTo(conn, buildSubscribeFrame(reqID, sid, toAdd)); err != nil {
					break
				}
				gens := make(map[string]uint64, len(toAdd))
				for _, aid := range toAdd {
					gens[aid] = agents[aid]
				}
				replayTargets[reqID] = replayTarget{kind: "session", sessionID: sid, agentIDs: append([]string(nil), toAdd...), agentGens: gens}
				if sentSessions[sid] == nil {
					sentSessions[sid] = map[string]uint64{}
				}
				for _, aid := range toAdd {
					sentSessions[sid][aid] = agents[aid]
				}
			}
		}
		if err != nil {
			break
		}
		// Unsubscribe session/agent pairs dropped during replay.
		for sid, agents := range sentSessions {
			var toDrop []string
			for aid := range agents {
				if desiredSessions[sid] == nil || desiredSessions[sid][aid] == 0 {
					toDrop = append(toDrop, aid)
				}
			}
			if len(toDrop) > 0 {
				sort.Strings(toDrop)
				reqID := k.nextReplayRequestID("reunsub")
				frame := map[string]any{"type": "unsubscribe", "request_id": reqID, "session_id": sid}
				if len(desiredSessions[sid]) > 0 {
					frame["agent_ids"] = toDrop
				}
				if err = k.sendFrameTo(conn, frame); err != nil {
					break
				}
				for _, aid := range toDrop {
					delete(agents, aid)
				}
				if len(agents) == 0 {
					delete(sentSessions, sid)
				}
			}
		}
		if err != nil {
			break
		}
		// Replay task watches (including re-subscribing with updated params/gen)
		// and cancel any task dropped during replay.
		for key, spec := range desiredTasks {
			if prev, sent := sentTasks[key]; sent {
				if sameTaskSpec(prev, spec) {
					continue
				}
				unwatchReqID := k.nextReplayRequestID("reuntask")
				if err = k.sendFrameTo(conn, map[string]any{
					"type":       "task.unwatch",
					"request_id": unwatchReqID,
					"session_id": key.sessionID,
					"agent_id":   key.agentID,
					"task_id":    key.taskID,
				}); err != nil {
					break
				}
			}
			reqID := k.nextReplayRequestID("retask")
			if err = k.sendFrameTo(conn, buildTaskWatchFrame(reqID, key, spec)); err != nil {
				break
			}
			replayTargets[reqID] = replayTarget{kind: "task", taskKey: key, taskSpec: spec}
			sentTasks[key] = spec
		}
		if err != nil {
			break
		}
		for key := range sentTasks {
			if _, stillWanted := desiredTasks[key]; stillWanted {
				continue
			}
			reqID := k.nextReplayRequestID("reuntask")
			if err = k.sendFrameTo(conn, map[string]any{
				"type":       "task.unwatch",
				"request_id": reqID,
				"session_id": key.sessionID,
				"agent_id":   key.agentID,
				"task_id":    key.taskID,
			}); err != nil {
				break
			}
			delete(sentTasks, key)
		}
		if err != nil {
			break
		}
		replayedOnce = true
		if k.replayPassHook != nil {
			k.replayPassHook()
		}
	}
	subscribed := err == nil
	if subscribed {
		k.runPublishedEventLoop(
			ctx,
			func(readCtx context.Context) ([]byte, error) {
				_, data, readErr := conn.Read(readCtx)
				return data, readErr
			},
			conn,
			func() bool { return k.socket == conn },
			func() { _ = k.sendFrameTo(conn, map[string]any{"type": "pong"}) },
			epoch,
			replayTargets,
			onFrame,
			defaultEventPingInterval,
			defaultEventPingTimeout,
			defaultEventReplayAckTimeout,
		)
	}
	k.mu.Lock()
	if k.socket == conn {
		k.socket = nil
		k.activeAgents, k.activeTasks = nil, nil
	}
	onDisconnect := k.onDisconnect
	k.mu.Unlock()
	if epoch != 0 && onDisconnect != nil {
		onDisconnect(epoch)
	}
	if ctx.Err() != nil {
		_ = conn.CloseNow()
	} else {
		_ = conn.Close(websocket.StatusNormalClosure, "reconnect")
	}
	if !subscribed {
		return false, errors.New("官方事件连接未能恢复订阅")
	}
	return true, nil
}

func (k *KAPClient) runPublishedEventLoop(
	ctx context.Context,
	readFrame func(context.Context) ([]byte, error),
	probe eventConnProbe,
	isCurrentSocket func() bool,
	sendPong func(),
	epoch uint64,
	replayTargets map[string]replayTarget,
	onFrame func(NativeFrame),
	pingInterval, pingTimeout, replayAckTimeout time.Duration,
) {
	if ctx.Err() != nil {
		return
	}
	markReplaySettled, stopProbe := startEventConnProbe(
		ctx,
		probe,
		len(replayTargets) > 0,
		pingInterval,
		pingTimeout,
		replayAckTimeout,
	)
	defer stopProbe()

	for ctx.Err() == nil {
		data, readErr := readFrame(ctx)
		if readErr != nil {
			break
		}
		frames := decodeWSFrames(data)
		for _, frame := range frames {
			if frame.Type == "ping" {
				if sendPong != nil {
					sendPong()
				}
				continue
			}
			if frame.Type == "response" {
				// Desktop requires an integer response code. A malformed reply is
				// not an ACK: leave the request pending for a valid reply or timeout.
				var code *int
				if frame.RequestID == "" || json.Unmarshal(frame.Code, &code) != nil || code == nil {
					continue
				}
				k.mu.Lock()
				if isCurrentSocket != nil && !isCurrentSocket() {
					k.mu.Unlock()
					continue
				}
				if target, isReplay := replayTargets[frame.RequestID]; isReplay {
					delete(replayTargets, frame.RequestID)
					if len(replayTargets) == 0 {
						markReplaySettled()
					}
					if *code == 0 {
						if target.kind == "session" {
							for aid, gen := range target.agentGens {
								if k.watched[target.sessionID][aid] == gen {
									k.activateAgentLocked(target.sessionID, aid, gen)
								}
							}
						} else if k.watchedTasks[target.taskKey].gen == target.taskSpec.gen {
							k.activateTaskLocked(target.taskKey, target.taskSpec.gen)
						}
						k.mu.Unlock()
					} else {
						var droppedKind, droppedSession, droppedTask string
						var droppedAgents []string
						var droppedGens map[string]uint64
						switch target.kind {
						case "task":
							if cur, ok := k.watchedTasks[target.taskKey]; ok && cur.gen == target.taskSpec.gen {
								delete(k.watchedTasks, target.taskKey)
								k.watchVer++
								droppedKind = "task"
								droppedSession = target.taskKey.sessionID
								droppedAgents = []string{target.taskKey.agentID}
								droppedTask = target.taskKey.taskID
								droppedGens = map[string]uint64{target.taskKey.agentID: target.taskSpec.gen}
							}
						case "session":
							if agents := k.watched[target.sessionID]; agents != nil {
								for _, aid := range target.agentIDs {
									// Only the exact generation this replay frame subscribed may be
									// dropped: a stale ACK for an old subscription must never delete
									// an entry a newer WatchAgents has already replaced.
									if agents[aid] != 0 && agents[aid] == target.agentGens[aid] {
										delete(agents, aid)
										droppedAgents = append(droppedAgents, aid)
									}
								}
								if len(agents) == 0 {
									delete(k.watched, target.sessionID)
								}
								if len(droppedAgents) > 0 {
									k.watchVer++
									droppedKind = "session"
									droppedSession = target.sessionID
									droppedGens = make(map[string]uint64, len(droppedAgents))
									for _, aid := range droppedAgents {
										droppedGens[aid] = target.agentGens[aid]
									}
								}
							}
						}
						onRejected := k.onReplayRejected
						k.mu.Unlock()
						if droppedKind != "" && onRejected != nil {
							kind, sessionID, agents, taskID, gens := droppedKind, droppedSession, droppedAgents, droppedTask, droppedGens
							go func() {
								if withGens, ok := onRejected.(func(kind, sessionID string, agentIDs []string, taskID string, droppedGens map[string]uint64)); ok {
									withGens(kind, sessionID, agents, taskID, gens)
									return
								}
								if plain, ok := onRejected.(func(kind, sessionID string, agentIDs []string, taskID string)); ok {
									plain(kind, sessionID, agents, taskID)
								}
							}()
						}
					}
					continue
				}
				k.mu.Unlock()
				k.deliverResponseFrame(frame)
				continue
			}
			frame.epoch = epoch
			onFrame(frame)
		}
	}
}
