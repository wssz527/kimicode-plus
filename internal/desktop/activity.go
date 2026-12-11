package desktop

import (
	"strings"
	"time"
)

// activityEvent is one sanitized session event for the Monitor panel. It carries
// the shape the upstream widget expects (a KAP-style `turn.step.completed`
// payload) and nothing else: no message text, no tool input, no tool output and
// no reasoning. The panel draws counters and an animation from these fields
// only, and a plugin holding `sessions:read` must not receive conversation
// bodies through the event stream it was granted for counters.
type activityEvent struct {
	Type      string            `json:"type"`
	SessionID string            `json:"session_id"`
	AgentID   string            `json:"agent_id,omitempty"`
	TurnID    string            `json:"turn_id,omitempty"`
	Origin    *NativeTurnOrigin `json:"origin,omitempty"`
	Payload   map[string]any    `json:"payload,omitempty"`
}

// toolPhases are the item stages that mean "a tool is being called right now".
// The panel's rule is that the pet keeps its loading animation and its clock
// through a tool call, so only the start and the settling stages are published.
var toolPhases = map[string]string{
	"started":   "tool.call.started",
	"streaming": "tool.call.started",
	"running":   "tool.call.started",
	"ended":     "tool.result",
	"completed": "tool.result",
	"failed":    "tool.result",
	"cancelled": "tool.result",
	"aborted":   "tool.result",
}

// activityForFrame translates one official frame into a sanitized event, or
// returns nil when the frame carries nothing the panel counts. The bus sequence
// is not copied here: the event envelope already carries it, and the adapter adds
// it back as `seq` so a duplicate replay is dropped the same way the upstream
// widget drops one.
func activityForFrame(frame NativeFrame) *activityEvent {
	if frame.SessionID == "" {
		return nil
	}
	agent := frame.AgentID
	if agent == "" {
		agent = "main"
	}
	base := activityEvent{SessionID: frame.SessionID, AgentID: agent, TurnID: firstNonEmpty(frame.TurnID, frame.Turn.TurnID)}
	switch frame.Type {
	case "turn.started":
		if agent != "main" {
			base.Type = "subagent.started"
			base.Payload = map[string]any{"subagentId": agent}
			return &base
		}
		base.Type = "turn.started"
		return &base
	case "turn.updated":
		base.Type = "turn.updated"
		payload := map[string]any{}
		if frame.Step != nil {
			payload["stepIndex"] = frame.Step.Index
		}
		if trimmed := strings.TrimSpace(string(frame.Retry)); trimmed != "" && trimmed != "null" {
			payload["retrying"] = true
		}
		if len(payload) > 0 {
			base.Payload = payload
		}
		return &base
	case "turn.ended":
		state := turnEndState(frame.Turn)
		base.Type = "turn.ended"
		base.Payload = map[string]any{"state": state}
		if agent != "main" {
			if state == "failed" {
				base.Type = "subagent.failed"
			} else {
				base.Type = "subagent.completed"
			}
			base.Payload["subagentId"] = agent
		}
		if state == "failed" && frame.Turn.Error != nil {
			base.Payload["errorCode"] = frame.Turn.Error.Code
		}
		return &base
	case "item.started", "item.updated", "item.ended":
		// Only a tool call's lifecycle is published. Assistant text, reasoning and
		// notifications all arrive as item frames too, and none of them belong in a
		// counter event.
		if frame.Item.Type != "tool_call" {
			return nil
		}
		kind, failed, ok := toolActivityKind(frame)
		if !ok {
			return nil
		}
		base.Type = kind
		base.Payload = map[string]any{"toolName": sanitizeToolName(frame.Item.Name)}
		if kind == "tool.result" && failed {
			base.Payload["ok"] = false
		}
		return &base
	case "interaction":
		if frame.NativeInteraction.ID == "" {
			return nil
		}
		if frame.NativeInteraction.Status == "ended" {
			base.Type = "interaction.ended"
		} else {
			base.Type = "interaction.pending"
		}
		base.Payload = map[string]any{
			"interactionId": frame.NativeInteraction.ID,
			"kind":          frame.NativeInteraction.Kind,
			"status":        frame.NativeInteraction.Status,
			"toolName":      sanitizeToolName(frame.NativeInteraction.Request.ToolName),
		}
		return &base
	case "task.list":
		tasks := make([]map[string]any, 0, len(frame.Tasks))
		for _, task := range frame.Tasks {
			tasks = append(tasks, sanitizeTaskActivity(task))
		}
		base.Type = "task.list"
		base.Payload = map[string]any{"tasks": tasks}
		return &base
	case "task":
		task := frame.AsTask()
		if task.TaskID == "" {
			return nil
		}
		base.Type = "task.updated"
		if task.Status == "ended" {
			base.Type = "task.ended"
		}
		base.Payload = sanitizeTaskActivity(task)
		return &base
	case "turns.failed":
		base.Type = "turns.failed"
		base.Payload = map[string]any{"code": frame.CodeInt()}
		return &base
	case "notice":
		notice := frame.AsNotice()
		base.Type = "notice"
		base.Payload = map[string]any{
			"level": notice.Level,
			"code":  notice.Code,
		}
		return &base
	}
	return nil
}

func turnEndState(turn NativeTurn) string {
	for _, value := range []string{turn.EndReason, turn.Outcome, turn.Status} {
		switch strings.ToLower(strings.TrimSpace(value)) {
		case "cancelled", "canceled", "aborted", "manual_abort", "user_abort", "user_cancelled", "user_canceled":
			return "cancelled"
		case "interrupted":
			return "interrupted"
		case "failed", "error":
			return "failed"
		}
	}
	if turn.Error != nil {
		return "failed"
	}
	return "completed"
}

func sanitizeTaskActivity(task NativeTask) map[string]any {
	item := map[string]any{
		"taskId":    task.TaskID,
		"kind":      task.Kind,
		"status":    task.Status,
		"startedAt": task.StartedAt,
	}
	if task.Detached != nil {
		item["detached"] = *task.Detached
	}
	if task.Outcome != "" {
		item["outcome"] = task.Outcome
	}
	if task.Phase != "" {
		item["phase"] = task.Phase
	}
	if task.EndedAt != "" {
		item["endedAt"] = task.EndedAt
	}
	if task.ChildAgentID != "" {
		item["childAgentId"] = task.ChildAgentID
	}
	return item
}

// toolActivityKind maps a tool_call item frame to its activity event type.
// KAP 1.3.7 sends status ("running"/"ended") and outcome ("completed"/"failed"/
// "interrupted") while stage may be "input" or empty; checking both status and
// stage avoids missing live tool calls and prevents item.updated patches from
// double-counting activeToolCalls in the panel.
func toolActivityKind(frame NativeFrame) (kind string, failed bool, ok bool) {
	stage := strings.ToLower(frame.Item.Stage)
	status := strings.ToLower(frame.Item.Status)
	outcome := strings.ToLower(frame.Item.Outcome)
	phaseKind, phaseKnown := toolPhases[stage]
	isFailed := frame.Item.Error != nil ||
		outcome == "failed" || outcome == "interrupted" ||
		stage == "failed" || stage == "cancelled" || stage == "aborted"
	if frame.Type == "item.ended" || status == "ended" || (phaseKnown && phaseKind == "tool.result") {
		return "tool.result", isFailed, true
	}
	if frame.Type == "item.started" || status == "running" || (phaseKnown && phaseKind == "tool.call.started") {
		return "tool.call.started", false, true
	}
	return "", false, false
}

// sanitizeToolName keeps a tool name short and printable. A tool name comes from
// the model's own tool call, so it is data, not a label the core chose.
func sanitizeToolName(name string) string {
	trimmed := strings.TrimSpace(name)
	if trimmed == "" {
		return ""
	}
	runes := []rune(trimmed)
	if len(runes) > 40 {
		runes = runes[:40]
	}
	for index, r := range runes {
		if r < 0x20 || r == 0x7f {
			runes[index] = '_'
		}
	}
	return string(runes)
}

// publishActivity sends the sanitized event on the `activity` scope, which is
// mapped to `metrics:read` and never carries conversation text. Keeping it off
// `session:<id>` lets the panel watch turn and tool lifecycles without holding
// `sessions:read`. Every payload carries its own eventId and timestamp so a
// plugin deduplicating on payload keys cannot collapse two independent events.
func (s *NativeService) publishActivity(frame NativeFrame) {
	s.publishActivityWithOrigin(frame, nil)
}

func (s *NativeService) publishActivityWithOrigin(frame NativeFrame, origin *NativeTurnOrigin) {
	event := activityForFrame(frame)
	if event == nil {
		return
	}
	if origin != nil && origin.Kind == "keepalive_probe" {
		switch event.Type {
		case "turn.started", "turn.updated", "turn.ended", "turns.failed", "tool.call.started", "tool.result":
			return
		}
		event.Origin = origin
	}
	eventID, at := newEventIdentity()
	if event.Payload == nil {
		event.Payload = map[string]any{}
	}
	event.Payload["eventId"] = eventID
	event.Payload["at"] = at
	if event.Origin != nil {
		event.Payload["origin"] = event.Origin
	}
	s.bus.Publish("activity", event)
}

// activityScan reports the newest visible turn for a session so the panel can
// tell a live turn from a replay without reading the transcript.
func (s *NativeService) activityScan(sessionID string) (map[string]any, bool) {
	s.mu.Lock()
	cache, ok := s.cache[sessionID]
	s.mu.Unlock()
	if !ok {
		return nil, false
	}
	return map[string]any{
		"busy":        cache.session.Busy,
		"revision":    cache.revision,
		"lastTouched": cache.lastActivity.UTC().Format(time.RFC3339Nano),
	}, true
}
