// Package cache reads Kimi Code session records and turns them into cache
// metrics. It is strictly read-only towards the official records: the only file
// this package writes is KimiCode+'s own SQLite database.
package cache

import (
	"bufio"
	"encoding/json"
	"errors"
	"io"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"
)

// FileRef identifies one wire.jsonl file. Inode and device pin the identity so a
// rotated or replaced file is detected even when size and mtime happen to match.
type FileRef struct {
	Path   string `json:"path"`
	Inode  uint64 `json:"inode"`
	Device uint64 `json:"device"`
	Offset int64  `json:"offset"`
}

// Step is one model step parsed from a step.end loop event.
//
// DecodeMS is llmServerDecodeMs, never llmStreamDurationMs - llmFirstTokenLatencyMs.
// On 160692 real samples llmFirstTokenLatencyMs exceeded llmStreamDurationMs in
// 109239 of them, so that subtraction goes negative; and
// llmStreamDurationMs == llmServerDecodeMs + llmClientConsumeMs held in 160690
// of them. See work/replan-20261116/keepalive-findings.md section 2.
type Step struct {
	SessionID string
	Agent     string
	StepUUID  string
	Model     string
	At        time.Time
	TurnID    string
	StepIndex int
	Finish    string

	InputOther         int64
	InputCacheRead     int64
	InputCacheCreation int64
	Output             int64

	FirstTokenMS int64
	DecodeMS     int64
}

// ModelUnknown marks a step whose usage.record could not be matched. It is never
// invented: a step that pairs with no record keeps this value.
const ModelUnknown = "UNKNOWN"

// used for the local decode speed guard; short steps make speed meaningless.
const (
	minSpeedOutput   = 20
	minSpeedDecodeMS = 300
)

// Null, omitted and zero counts all represent zero usage. A comparable
// value lets the parser match step.end without formatting a key per record.
type usageCounts struct {
	InputOther         int64 `json:"inputOther"`
	Output             int64 `json:"output"`
	InputCacheRead     int64 `json:"inputCacheRead"`
	InputCacheCreation int64 `json:"inputCacheCreation"`
}

// wireLine is the union of the line shapes this package cares about. Every field
// is decoded defensively: the official writer may add fields freely, and an
// unknown line must never abort a scan.
type wireLine struct {
	Type  string `json:"type"`
	Time  int64  `json:"time"`
	Agent string `json:"agentId"`

	// usage.record
	Model      string      `json:"model"`
	Usage      usageCounts `json:"usage"`
	UsageScope string      `json:"usageScope"`

	// context.append_loop_event
	Event *struct {
		Type       string      `json:"type"`
		UUID       string      `json:"uuid"`
		TurnID     string      `json:"turnId"`
		Step       int         `json:"step"`
		FinishType string      `json:"finishReason"`
		Usage      usageCounts `json:"usage"`
		FirstToken *int64      `json:"llmFirstTokenLatencyMs"`
		ServerDec  *int64      `json:"llmServerDecodeMs"`
		// tool.call / tool.result identity, used to derive a blocking window from the
		// call lifecycle rather than from the delivery of a finished wait.
		Name       string `json:"name"`
		ToolCallID string `json:"toolCallId"`
	} `json:"event"`

	// task.started / task.terminated
	Info *struct {
		TaskID   string `json:"taskId"`
		Kind     string `json:"kind"`
		Status   string `json:"status"`
		Detached bool   `json:"detached"`
		Started  int64  `json:"startedAt"`
		Ended    *int64 `json:"endedAt"`
		AgentID  string `json:"agentId"`
	} `json:"info"`

	// turn.prompt
	Origin *struct {
		Kind   string `json:"kind"`
		TaskID string `json:"taskId"`
		Status string `json:"status"`
	} `json:"origin"`

	// subagent.spawned / subagent.completed. This is the authoritative open/close pair
	// for a background subagent: task.started only appears once the subagent has been
	// registered, and a rejected Agent call produces no subagent events at all.
	SubagentID      string `json:"subagentId"`
	RunInBackground bool   `json:"runInBackground"`
	SubagentName    string `json:"subagentName"`
	TaskID          string `json:"taskId"`
}

// pendingUsage is one usage.record waiting for its step.end.
type pendingUsage struct {
	model string
	usage usageCounts
}

// parser keeps the cross-line state needed to pair steps with models. It is
// per-file because pairing must not cross agent or session boundaries.
type parser struct {
	agent   string
	pending []pendingUsage
	steps   []Step

	// Background agent bookkeeping. Keyed by taskId; the open set is what makes
	// keepalive decide "a background subagent is still running".
	tasks map[string]taskState
	// taskAgents maps a spawned background taskId to its subagentId so terminal
	// notifications that only carry taskId can clear backgroundSubagents too.
	taskAgents map[string]string
	// OpenTasks is the number of detached agent tasks started and not yet
	// terminated as of the last parsed line.
	openTasks int
	// Blocked is true while a call to a structurally blocking tool (WaitFor) has been
	// issued and its result has not yet arrived. It is derived from the tool call
	// lifecycle, because no event is written when a wait begins: task.waitDelivered is
	// the delivery of a wait that has already finished.
	blocked bool
	// pendingBlockingCalls holds the ToolCallID of every issued blocking call whose
	// result has not arrived, so a result for a different call cannot clear the flag.
	pendingBlockingCalls map[string]struct{}
	// lastUserPrompt is the time of the newest turn.prompt written by the user.
	lastUserPrompt int64
	// backgroundSubagents holds the subagent IDs spawned with run_in_background that
	// have not completed yet.
	backgroundSubagents map[string]bool
}

type taskState struct {
	kind     string
	detached bool
	agentID  string
}

func newParser(agent string) *parser {
	return &parser{
		agent:                agent,
		tasks:                map[string]taskState{},
		taskAgents:           map[string]string{},
		backgroundSubagents:  map[string]bool{},
		pendingBlockingCalls: map[string]struct{}{},
	}
}

func (p *parser) consume(line []byte) {
	var wire wireLine
	if err := json.Unmarshal(line, &wire); err != nil {
		// A malformed line is not fatal: the official writer may be mid-flush or
		// the file may contain a line from a newer protocol.
		return
	}
	switch wire.Type {
	case "usage.record":
		if wire.UsageScope != "" && wire.UsageScope != "turn" {
			return
		}
		if wire.Usage == (usageCounts{}) {
			return
		}
		model := wire.Model
		if model == "" {
			model = ModelUnknown
		}
		p.pending = append(p.pending, pendingUsage{model: model, usage: wire.Usage})
	case "context.append_loop_event":
		if wire.Event == nil {
			return
		}
		switch wire.Event.Type {
		case "tool.call":
			if isBlockingTool(wire.Event.Name) && wire.Event.ToolCallID != "" {
				p.pendingBlockingCalls[wire.Event.ToolCallID] = struct{}{}
				p.blocked = true
			}
			return
		case "tool.result":
			if wire.Event.ToolCallID != "" {
				if _, ok := p.pendingBlockingCalls[wire.Event.ToolCallID]; ok {
					delete(p.pendingBlockingCalls, wire.Event.ToolCallID)
				}
				p.blocked = len(p.pendingBlockingCalls) > 0
			}
			return
		}
		if wire.Event.Type != "step.end" {
			return
		}
		if wire.Event.Usage == (usageCounts{}) {
			// error/interrupted steps carry no usage; there is nothing to store and
			// they must not be recorded as UNKNOWN.
			return
		}
		step := Step{
			Agent:        p.agent,
			StepUUID:     wire.Event.UUID,
			TurnID:       wire.Event.TurnID,
			StepIndex:    wire.Event.Step,
			Finish:       wire.Event.FinishType,
			At:           millis(wire.Time),
			Model:        ModelUnknown,
			DecodeMS:     -1,
			FirstTokenMS: -1,
		}
		if wire.Event.FirstToken != nil {
			step.FirstTokenMS = *wire.Event.FirstToken
		}
		if wire.Event.ServerDec != nil {
			step.DecodeMS = *wire.Event.ServerDec
		}
		u := wire.Event.Usage
		step.InputOther, step.Output = u.InputOther, u.Output
		step.InputCacheRead, step.InputCacheCreation = u.InputCacheRead, u.InputCacheCreation
		for index := len(p.pending) - 1; index >= 0; index-- {
			if p.pending[index].usage != wire.Event.Usage {
				continue
			}
			step.Model = p.pending[index].model
			clear(p.pending[:index+1])
			if index+1 == len(p.pending) {
				p.pending = p.pending[:0]
			} else {
				p.pending = p.pending[index+1:]
			}
			break
		}
		if step.StepUUID != "" {
			p.steps = append(p.steps, step)
		}
	case "subagent.spawned":
		if wire.SubagentID == "" || !wire.RunInBackground {
			return
		}
		p.backgroundSubagents[wire.SubagentID] = true
		if wire.TaskID != "" {
			p.taskAgents[wire.TaskID] = wire.SubagentID
			if existing, ok := p.tasks[wire.TaskID]; ok && existing.agentID == "" {
				existing.agentID = wire.SubagentID
				p.tasks[wire.TaskID] = existing
			}
		}
	case "subagent.completed":
		if wire.SubagentID == "" {
			return
		}
		delete(p.backgroundSubagents, wire.SubagentID)
	case "task.started":
		if wire.Info == nil || wire.Info.TaskID == "" {
			return
		}
		agentID := wire.Info.AgentID
		if agentID == "" {
			agentID = p.taskAgents[wire.Info.TaskID]
		}
		prev, existed := p.tasks[wire.Info.TaskID]
		wasOpenAgent := existed && prev.kind == "agent" && prev.detached
		p.tasks[wire.Info.TaskID] = taskState{kind: wire.Info.Kind, detached: wire.Info.Detached, agentID: agentID}
		if wire.Info.Kind == "agent" && wire.Info.Detached {
			if !wasOpenAgent {
				p.openTasks++
			}
			if agentID != "" {
				p.taskAgents[wire.Info.TaskID] = agentID
				p.backgroundSubagents[agentID] = true
			}
		}
	case "task.terminated":
		if wire.Info == nil {
			return
		}
		p.closeTask(wire.Info.TaskID, wire.Info.AgentID)
		p.blocked = false
		p.pendingBlockingCalls = map[string]struct{}{}
	case "task.waitDelivered":
		// NOT a blocking-start marker. Verified against a real record: the sequence is
		// WaitFor tool.call -> tool.result -> task.waitDelivered -> tool.result ->
		// llm.request. waitDelivered fires when the wait FINISHES and its result is
		// delivered, so treating it as "blocking started" inverts the meaning.
	case "turn.prompt":
		if wire.Origin == nil {
			return
		}
		switch wire.Origin.Kind {
		case "user":
			p.lastUserPrompt = wire.Time
		case "task":
			if isTerminalTaskStatus(wire.Origin.Status) {
				p.closeTask(wire.Origin.TaskID, "")
				if strings.EqualFold(strings.TrimSpace(wire.Origin.Status), "lost") {
					p.blocked = false
					p.pendingBlockingCalls = map[string]struct{}{}
				}
			}
		}
	}
}

func (p *parser) closeTask(taskID, agentID string) {
	if taskID != "" {
		if previous, ok := p.tasks[taskID]; ok {
			delete(p.tasks, taskID)
			if previous.kind == "agent" && previous.detached && p.openTasks > 0 {
				p.openTasks--
			}
			if agentID == "" {
				agentID = previous.agentID
			}
		}
		if mapped, ok := p.taskAgents[taskID]; ok {
			delete(p.taskAgents, taskID)
			if agentID == "" {
				agentID = mapped
			}
		}
	}
	if agentID != "" && !p.hasOpenTaskForAgent(agentID) {
		delete(p.backgroundSubagents, agentID)
	}
}

func (p *parser) hasOpenTaskForAgent(agentID string) bool {
	for _, state := range p.tasks {
		if state.kind == "agent" && state.detached && state.agentID == agentID {
			return true
		}
	}
	return false
}

func isTerminalTaskStatus(status string) bool {
	switch strings.ToLower(strings.TrimSpace(status)) {
	case "completed", "failed", "killed", "lost", "timed_out", "cancelled", "canceled", "aborted", "error":
		return true
	default:
		return false
	}
}

// blockingTools are the tools whose call keeps the main agent from producing another
// model request until they return. WaitFor is the structural case; the subagent tools
// block only when they are not run in the background, which the call arguments decide
// and which this reader cannot see, so they are deliberately not listed here.
func isBlockingTool(name string) bool {
	return name == "WaitFor"
}

func millis(value int64) time.Time {
	if value <= 0 {
		return time.Time{}
	}
	return time.UnixMilli(value).UTC()
}

// fileState carries the incremental read position and the parser state across
// scans, so an appended file is read once and a replaced file restarts cleanly.
type fileState struct {
	ref    FileRef
	parser *parser
}

// readIncremental reads new complete lines from path, starting at state's offset.
//
// Behaviour by case:
//   - new file            -> read from 0
//   - grown file          -> read from the stored offset
//   - truncated file      -> offset past size, restart from 0
//   - replaced file       -> inode/device changed, restart from 0
//   - incomplete last line-> kept in carry and completed on the next scan
func readIncremental(path string, state *fileState) ([]Step, bool, error) {
	handle, err := os.Open(path)
	if err != nil {
		if os.IsNotExist(err) {
			return nil, false, nil
		}
		return nil, false, err
	}
	defer handle.Close()
	info, err := handle.Stat()
	if err != nil {
		return nil, false, err
	}
	inode, device, err := identityOf(handle, info)
	if err != nil {
		return nil, false, err
	}
	replaced := state.ref.Inode != 0 && (state.ref.Inode != inode || state.ref.Device != device)
	truncated := state.ref.Inode != 0 && !replaced && info.Size() < state.ref.Offset
	if replaced || truncated || state.ref.Inode == 0 {
		state.parser = newParser(state.parser.agent)
		state.ref.Offset = 0
	}
	state.ref.Path = path
	state.ref.Inode = inode
	state.ref.Device = device
	if info.Size() <= state.ref.Offset {
		return nil, replaced || truncated, nil
	}

	if _, err = handle.Seek(state.ref.Offset, 0); err != nil {
		return nil, replaced || truncated, err
	}
	// Parse short records directly in the reader buffer. Only a record
	// spanning buffers needs a separate allocation. Leave an incomplete tail
	// at its original offset so an append can finish it on the next scan.
	r := bufio.NewReaderSize(handle, 64<<10)
	var pending []byte
	for {
		part, readErr := r.ReadSlice('\n')
		if readErr == io.EOF {
			break
		}
		if readErr == bufio.ErrBufferFull {
			pending = append(pending, part...)
			continue
		}
		if readErr != nil {
			*state = fileState{parser: newParser(state.parser.agent)}
			return nil, false, readErr
		}
		if len(pending) > 0 {
			part = append(pending, part...)
			pending = nil
		}
		state.ref.Offset += int64(len(part))
		state.parser.consume(part)
	}
	// Transfer ownership. Keeping steps[:0] here retained the entire history
	// of every file in the parser long after its SQLite transaction completed.
	steps := state.parser.steps
	state.parser.steps = nil
	return steps, replaced || truncated, nil
}

// SessionMeta is the subset of state.json this package uses.
type SessionMeta struct {
	keepAliveFork bool
	ID            string `json:"id"`
	CWD           string `json:"cwd"`
	Archived      bool   `json:"archived"`
	Title         string `json:"title"`
	CreatedAt     int64  `json:"createdAt"`
	UpdatedAt     int64  `json:"updatedAt"`
	Agents        map[string]struct {
		Type string `json:"type"`
	} `json:"agents"`
}

func KeepAliveForkTitle(intentID string) string {
	return "缓存保活 · " + intentID
}

func readSessionMeta(path string) (SessionMeta, error) {
	meta := SessionMeta{}
	file, err := os.Open(path)
	if err != nil {
		return meta, err
	}
	defer file.Close()
	data, err := io.ReadAll(io.LimitReader(file, (1<<20)+1))
	if err != nil {
		return meta, err
	}
	if len(data) > 1<<20 {
		return meta, errors.New("state.json 超出预期大小")
	}
	var decoded struct {
		*SessionMeta
		ForkedFrom json.RawMessage `json:"forkedFrom"`
		Custom     json.RawMessage `json:"custom"`
	}
	decoded.SessionMeta = &meta
	if err = json.Unmarshal(data, &decoded); err != nil {
		return meta, errors.New("state.json 无法解析")
	}
	var parent string
	if len(decoded.ForkedFrom) != 0 && json.Unmarshal(decoded.ForkedFrom, &parent) == nil && parent != "" {
		var marker struct {
			Probe string `json:"ekdKeepAliveProbe"`
		}
		if json.Unmarshal(decoded.Custom, &marker) == nil && marker.Probe != "" && meta.Title == KeepAliveForkTitle(marker.Probe) {
			meta.keepAliveFork = true
		}
	}
	return meta, nil
}

// sessionDir describes one discovered session on disk.
type sessionDir struct {
	ID      string
	Dir     string
	Meta    SessionMeta
	Agents  []string
	ModTime time.Time
}

func isDirectory(path string, entry os.DirEntry) (isDir bool, brokenSymlink bool) {
	if entry.IsDir() {
		return true, false
	}
	mode := entry.Type()
	if mode&os.ModeSymlink == 0 && mode != 0 {
		return false, false
	}
	info, err := os.Stat(path)
	if err != nil {
		return false, mode&os.ModeSymlink != 0
	}
	return info.IsDir(), false
}

func canonicalDir(path string) string {
	if resolved, err := filepath.EvalSymlinks(path); err == nil && resolved != "" {
		return filepath.Clean(resolved)
	}
	return filepath.Clean(path)
}

func newerTime(a, b time.Time) time.Time {
	if b.After(a) {
		return b
	}
	return a
}

// discover walks <home>/sessions/<bucket>/<session_id>/ and returns sessions
// newest-modified first, so a bounded scan covers the sessions a user is
// actually looking at. It follows directory symlinks, deduplicates aliases
// pointing to the same target, and reports incomplete=true when any symlinked
// or unreadable bucket could not be traversed (for example an unmounted volume)
// so callers do not prune cached history on partial visibility.
func discover(home string) ([]sessionDir, bool, error) {
	root := filepath.Join(home, "sessions")
	buckets, err := os.ReadDir(root)
	if err != nil {
		if os.IsNotExist(err) {
			return nil, false, nil
		}
		return nil, false, err
	}
	found := []sessionDir{}
	seenBuckets := map[string]bool{}
	seenSessions := map[string]int{}
	incomplete := false
	for _, bucket := range buckets {
		bucketPath := filepath.Join(root, bucket.Name())
		isDir, broken := isDirectory(bucketPath, bucket)
		if broken {
			incomplete = true
			continue
		}
		if !isDir {
			continue
		}
		realBucket := canonicalDir(bucketPath)
		if seenBuckets[realBucket] {
			continue
		}
		seenBuckets[realBucket] = true
		sessions, readErr := os.ReadDir(realBucket)
		if readErr != nil {
			incomplete = true
			continue
		}
		for _, session := range sessions {
			if !strings.HasPrefix(session.Name(), "session_") {
				continue
			}
			sessionPath := filepath.Join(realBucket, session.Name())
			sessionIsDir, sessionBroken := isDirectory(sessionPath, session)
			if sessionBroken {
				incomplete = true
				continue
			}
			if !sessionIsDir {
				continue
			}
			dir := canonicalDir(sessionPath)
			meta, metaErr := readSessionMeta(filepath.Join(dir, "state.json"))
			if metaErr != nil && !os.IsNotExist(metaErr) {
				incomplete = true
				continue
			}
			if meta.keepAliveFork {
				continue
			}
			if meta.ID == "" {
				meta.ID = session.Name()
			}
			agentsDir := filepath.Join(dir, "agents")
			agents := []string{}
			modTime := millis(meta.UpdatedAt)
			if info, statErr := os.Stat(filepath.Join(dir, "state.json")); statErr == nil {
				modTime = newerTime(modTime, info.ModTime())
			}
			if info, statErr := os.Stat(agentsDir); statErr == nil {
				modTime = newerTime(modTime, info.ModTime())
			}
			if entries, agentErr := os.ReadDir(agentsDir); agentErr == nil {
				for _, entry := range entries {
					agentPath := filepath.Join(agentsDir, entry.Name())
					agentIsDir, broken := isDirectory(agentPath, entry)
					if broken {
						incomplete = true
					}
					if !agentIsDir {
						continue
					}
					agents = append(agents, entry.Name())
					if info, statErr := os.Stat(filepath.Join(agentPath, "wire.jsonl")); statErr == nil {
						modTime = newerTime(modTime, info.ModTime())
					}
				}
			} else if !os.IsNotExist(agentErr) {
				incomplete = true
			}
			sort.Strings(agents)
			candidate := sessionDir{ID: meta.ID, Dir: dir, Meta: meta, Agents: agents, ModTime: modTime}
			if existingIndex, exists := seenSessions[meta.ID]; exists {
				if candidate.ModTime.After(found[existingIndex].ModTime) {
					found[existingIndex] = candidate
				}
				continue
			}
			seenSessions[meta.ID] = len(found)
			found = append(found, candidate)
		}
	}
	sort.Slice(found, func(i, j int) bool {
		if found[i].ModTime.Equal(found[j].ModTime) {
			return found[i].ID > found[j].ID
		}
		return found[i].ModTime.After(found[j].ModTime)
	})
	return found, incomplete, nil
}
