package desktop

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/coder/websocket"
)

const NativeAPI = "/api/v1"
const maxKAPResponseBytes = 8 << 20

type NativeUsage struct {
	ContextTokens int64  `json:"context_tokens"`
	ContextLimit  *int64 `json:"context_limit"`
}

type NativeAgentConfig struct {
	Model          string `json:"model,omitempty"`
	Thinking       string `json:"thinking,omitempty"`
	PermissionMode string `json:"permission_mode,omitempty"`
	Profile        string `json:"profile,omitempty"`
	PlanMode       *bool  `json:"plan_mode,omitempty"`
	SwarmMode      *bool  `json:"swarm_mode,omitempty"`
	TowerMode      *bool  `json:"tower_mode,omitempty"`
}

type NativeSession struct {
	ID                 string             `json:"id"`
	Title              string             `json:"title"`
	CWD                string             `json:"cwd,omitempty"`
	Model              string             `json:"model,omitempty"`
	Status             string             `json:"status,omitempty"`
	Activity           string             `json:"activity,omitempty"`
	Phase              string             `json:"phase,omitempty"`
	Archived           bool               `json:"archived,omitempty"`
	ArchivedAt         string             `json:"archived_at,omitempty"`
	UpdatedAt          string             `json:"updated_at,omitempty"`
	LastTurnReason     string             `json:"last_turn_reason,omitempty"`
	Busy               bool               `json:"busy"`
	MainTurnActive     bool               `json:"main_turn_active"`
	PendingInteraction string             `json:"pending_interaction"`
	ParentSessionID    string             `json:"parent_session_id,omitempty"`
	Metadata           map[string]any     `json:"metadata,omitempty"`
	AgentConfig        *NativeAgentConfig `json:"agent_config,omitempty"`
	Usage              *NativeUsage       `json:"usage,omitempty"`
}

type NativeAttachment struct {
	Kind string `json:"kind"`
	Name string `json:"name,omitempty"`
}

type NativeTurnOrigin struct {
	Kind          string `json:"kind"`
	IntentID      string `json:"intentId,omitempty"`
	LeaseID       string `json:"leaseId,omitempty"`
	State         string `json:"state,omitempty"`
	Anomalous     bool   `json:"anomalous,omitempty"`
	AnomalyReason string `json:"anomalyReason,omitempty"`
}

type NativeMessage struct {
	ID          string             `json:"id"`
	TurnID      string             `json:"turnId,omitempty"`
	Role        string             `json:"role"`
	Text        string             `json:"text"`
	ErrorCode   string             `json:"errorCode,omitempty"`
	Tool        string             `json:"tool,omitempty"`
	Reasoning   string             `json:"reasoning,omitempty"`
	Streaming   bool               `json:"streaming,omitempty"`
	ToolCalls   []NativeToolCall   `json:"toolCalls,omitempty"`
	At          string             `json:"at,omitempty"`
	Attachments []NativeAttachment `json:"attachments,omitempty"`
	Origin      *NativeTurnOrigin  `json:"origin,omitempty"`
}

type NativeToolCall struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	Status    string `json:"status"`
	Input     any    `json:"input,omitempty"`
	Output    any    `json:"output,omitempty"`
	Duration  *int64 `json:"duration,omitempty"`
	StartedAt string `json:"startedAt,omitempty"`
	EndedAt   string `json:"endedAt,omitempty"`
	TaskID    string `json:"taskId,omitempty"`
}

type NativeOption struct {
	Label    string `json:"label"`
	Value    string `json:"value"`
	Decision string `json:"decision,omitempty"`
}

type NativeQuestion struct {
	ID       string `json:"id"`
	Question string `json:"question"`
	Header   string `json:"header,omitempty"`
	Body     string `json:"body,omitempty"`
	Options  []struct {
		ID    string `json:"id"`
		Label string `json:"label"`
	} `json:"options"`
	MultiSelect bool   `json:"multi_select,omitempty"`
	AllowOther  bool   `json:"allow_other,omitempty"`
	OtherLabel  string `json:"other_label,omitempty"`
}

type NativeApproval struct {
	ID         string           `json:"id"`
	Title      string           `json:"title"`
	Detail     string           `json:"detail,omitempty"`
	ToolCallID string           `json:"toolCallId,omitempty"`
	ToolName   string           `json:"toolName,omitempty"`
	ToolInput  any              `json:"toolInput,omitempty"`
	Options    []NativeOption   `json:"options,omitempty"`
	Questions  []NativeQuestion `json:"questions,omitempty"`
}

type NativeTurnMeta struct {
	TurnID       string            `json:"turn_id"`
	Ordinal      *int64            `json:"ordinal,omitempty"`
	Kind         string            `json:"kind,omitempty"`
	Status       string            `json:"status,omitempty"`
	Outcome      string            `json:"outcome,omitempty"`
	EndReason    string            `json:"end_reason,omitempty"`
	Continuation string            `json:"continuation,omitempty"`
	StartedAt    string            `json:"started_at,omitempty"`
	EndedAt      string            `json:"ended_at,omitempty"`
	DurationMS   *int64            `json:"duration_ms,omitempty"`
	Error        *NativeTurnError  `json:"error,omitempty"`
	Usage        *NativeTokenUsage `json:"usage,omitempty"`
	Steps        []NativeTurnStep  `json:"steps,omitempty"`
	Retry        json.RawMessage   `json:"retry,omitempty"`
	Origin       *NativeTurnOrigin `json:"origin,omitempty"`
}

type SessionView struct {
	Session    NativeSession     `json:"session"`
	Phase      string            `json:"phase,omitempty"`
	Messages   []NativeMessage   `json:"messages"`
	Approvals  []NativeApproval  `json:"approvals"`
	Goal       json.RawMessage   `json:"goal,omitempty"`
	Turns      []NativeTurnMeta  `json:"turns,omitempty"`
	Tasks      []NativeTask      `json:"tasks,omitempty"`
	Agent      *NativeAgentState `json:"agent,omitempty"`
	Todos      []NativeTodoItem  `json:"todos,omitempty"`
	Notices    []NativeNotice    `json:"notices,omitempty"`
	TurnsError string            `json:"turnsError,omitempty"`
}

func (v SessionView) EventByteSize() int {
	s := &v.Session
	total := 512 + len(v.Phase) + len(v.TurnsError) + cap(v.Goal) + estimateValueBytes(s.Metadata, 1)
	total += len(s.ID) + len(s.Title) + len(s.CWD) + len(s.Model) + len(s.Status) + len(s.Activity) + len(s.Phase)
	total += len(s.ArchivedAt) + len(s.UpdatedAt) + len(s.LastTurnReason) + len(s.PendingInteraction) + len(s.ParentSessionID)
	if config := s.AgentConfig; config != nil {
		total += 128 + len(config.Model) + len(config.Thinking) + len(config.PermissionMode) + len(config.Profile)
	}
	if a := v.Agent; a != nil {
		total += 128 + len(a.AgentID) + len(a.Status) + len(a.Model) + len(a.Thinking) + len(a.PermissionMode)
	}
	total += (cap(v.Messages) - len(v.Messages)) * 256
	for i := range v.Messages {
		m := &v.Messages[i]
		total += 256 + len(m.ID) + len(m.TurnID) + len(m.Role) + len(m.Text) + len(m.ErrorCode) + len(m.Tool) + len(m.Reasoning) + len(m.At) + len(m.Attachments)*64
		for _, a := range m.Attachments {
			total += len(a.Kind) + len(a.Name)
		}
		for j := range m.ToolCalls {
			tc := &m.ToolCalls[j]
			total += 192 + len(tc.ID) + len(tc.Name) + len(tc.Status) + len(tc.TaskID) + len(tc.StartedAt) + len(tc.EndedAt) + estimateValueBytes(tc.Input, 1)
			if text, ok := tc.Output.(string); !ok || m.Role != "tool" || text != m.Text {
				total += estimateValueBytes(tc.Output, 1)
			}
		}
	}
	for i := range v.Approvals {
		a := &v.Approvals[i]
		total += 256 + len(a.ID) + len(a.Title) + len(a.Detail) + len(a.ToolCallID) + len(a.ToolName) + estimateValueBytes(a.ToolInput, 1)
		for _, opt := range a.Options {
			total += 64 + len(opt.Label) + len(opt.Value) + len(opt.Decision)
		}
		for _, q := range a.Questions {
			total += 160 + len(q.ID) + len(q.Header) + len(q.Body) + len(q.Question) + len(q.OtherLabel)
			for _, opt := range q.Options {
				total += 32 + len(opt.ID) + len(opt.Label)
			}
		}
	}
	for i := range v.Turns {
		t := &v.Turns[i]
		total += 256 + len(t.TurnID) + len(t.Kind) + len(t.Status) + len(t.Outcome) + len(t.EndReason) + len(t.Continuation) + len(t.StartedAt) + len(t.EndedAt) + cap(t.Retry)
		for _, step := range t.Steps {
			total += 112 + len(step.Outcome) + len(step.StartedAt) + len(step.EndedAt) + len(step.FinishReason)
		}
		if o := t.Origin; o != nil {
			total += 128 + len(o.Kind) + len(o.IntentID) + len(o.LeaseID) + len(o.State) + len(o.AnomalyReason)
		}
	}
	for i := range v.Tasks {
		t := &v.Tasks[i]
		total += 384 + len(t.TaskID) + len(t.ID) + len(t.SessionID) + len(t.AgentID) + len(t.Kind) + len(t.Status) + len(t.Outcome) + len(t.Phase)
		total += len(t.Description) + len(t.ChildAgentID) + len(t.ParentToolCallID) + len(t.Command) + len(t.StartedAt) + len(t.EndedAt)
		total += len(t.ResultSummary) + len(t.Error) + len(t.StateReason) + len(t.Model) + len(t.Thinking)
	}
	for _, todo := range v.Todos {
		total += 96 + len(todo.Title) + len(todo.Status)
	}
	for _, notice := range v.Notices {
		total += 192 + len(notice.Level) + len(notice.Title) + len(notice.Detail) + len(notice.Code) + len(notice.At)
	}
	return total
}

type nativeEnvelope struct {
	Code    int             `json:"code"`
	Message string          `json:"msg"`
	Data    json.RawMessage `json:"data"`
}

type NativeError struct {
	Code       string
	NativeCode int
	Message    string
	Status     int
}

func (e *NativeError) Error() string { return e.Message }

// kapTransportError keeps the user-facing message while preserving the cause so
// the retry policy can tell a refused connection from a mid-flight break.
type kapTransportError struct {
	message string
	cause   error
	// sent records whether the request may have reached the server.
	sent bool
}

func (e *kapTransportError) Error() string { return e.message }
func (e *kapTransportError) Unwrap() error { return e.cause }

// kapRequestWasSent reports whether a failed KAP round trip may already have
// delivered its request to the server. A dial failure never left the machine;
// a mid-flight break, a read timeout or a deadline that fired while the
// response body was pending leaves the server-side outcome unknown.
func kapRequestWasSent(err error) bool {
	var transport *kapTransportError
	if errors.As(err, &transport) {
		return transport.sent
	}
	return false
}

type KAPClient struct {
	home   string
	client *http.Client

	mu    sync.Mutex
	base  string
	token string
	// watched records the replay generation each session agent was subscribed
	// with. A replay rejection compares the generation the subscribe frame
	// carried against this map, so an ACK for an old subscription can never
	// delete an entry a newer WatchAgents has already replaced.
	watched       map[string]map[string]uint64
	watchedTasks  map[watchedTaskKey]watchedTaskSpec
	watchVer      uint64
	writeMu       sync.Mutex
	socket        *websocket.Conn
	socketEpoch   uint64
	activeAgents  map[string]map[string]uint64
	activeTasks   map[watchedTaskKey]uint64
	onDisconnect  func(uint64)
	pendingMu     sync.Mutex
	pendingSeq    uint64
	pendingFrames map[string]chan NativeFrame
	// watchHook, when set, decides whether a subscribe succeeds. Tests install it
	// to exercise the rollback a refused subscribe triggers; production leaves it
	// nil and only the official side can refuse.
	watchHook        func(string) error
	replayPassHook   func()
	onReplayRejected any

	// resolved marks base/token as read from the official instance record, so
	// only a disk-derived endpoint is invalidated. Endpoints injected directly
	// (tests, diagnostics) are owned by the caller.
	resolved   bool
	backoffMin time.Duration
	backoffMax time.Duration
}

// Home reports the KIMI_CODE_HOME this client reads instance records from. The
// cache layer roots its session scan at the same directory.
func (k *KAPClient) Home() string { return k.home }

// SetOnReplayRejected registers a callback invoked when the official WebSocket
// rejects a replayed session or task subscription on reconnect. The callback may
// either take the public four-argument form or an internal five-argument form
// that also receives the rejected replay generations.
func (k *KAPClient) SetOnReplayRejected(fn any) {
	if fn == nil {
		k.mu.Lock()
		k.onReplayRejected = nil
		k.mu.Unlock()
		return
	}
	k.mu.Lock()
	k.onReplayRejected = fn
	k.mu.Unlock()
}

// HasSessionAgentWatch reports whether sessionID/agentID is currently tracked
// as an active subscription in the KAP client.
func (k *KAPClient) HasSessionAgentWatch(sessionID, agentID string) bool {
	return k.SessionAgentWatchGen(sessionID, agentID) != 0
}

// SessionAgentWatchGen reports the replay generation of the session agent's
// current subscription, or 0 when nothing is tracked.
func (k *KAPClient) SessionAgentWatchGen(sessionID, agentID string) uint64 {
	sid := strings.TrimSpace(sessionID)
	aid := strings.TrimSpace(agentID)
	if aid == "" {
		aid = "main"
	}
	if sid == "" {
		return 0
	}
	k.mu.Lock()
	defer k.mu.Unlock()
	agents := k.watched[sid]
	if agents == nil {
		return 0
	}
	return agents[aid]
}

// HasTaskWatch reports whether the background task watch is currently tracked
// as an active subscription in the KAP client.
func (k *KAPClient) HasTaskWatch(sessionID, agentID, taskID string) bool {
	return k.TaskWatchGen(sessionID, agentID, taskID) != 0
}

// TaskWatchGen reports the replay generation of the task watch's current
// subscription, or 0 when nothing is tracked.
func (k *KAPClient) TaskWatchGen(sessionID, agentID, taskID string) uint64 {
	sid := strings.TrimSpace(sessionID)
	tid := strings.TrimSpace(taskID)
	aid := strings.TrimSpace(agentID)
	if aid == "" {
		aid = "main"
	}
	if sid == "" || tid == "" {
		return 0
	}
	k.mu.Lock()
	defer k.mu.Unlock()
	spec, ok := k.watchedTasks[watchedTaskKey{sessionID: sid, agentID: aid, taskID: tid}]
	if !ok {
		return 0
	}
	return spec.gen
}

var defaultKAPNoRedirectClient = &http.Client{
	Transport:     &http.Transport{Proxy: nil},
	CheckRedirect: rejectKAPRedirect,
}

func rejectKAPRedirect(*http.Request, []*http.Request) error {
	return http.ErrUseLastResponse
}

func noRedirectHTTPClient(base *http.Client) *http.Client {
	if base == nil {
		return defaultKAPNoRedirectClient
	}
	cloned := *base
	cloned.CheckRedirect = rejectKAPRedirect
	return &cloned
}

func NewKAPClient(home string) *KAPClient {
	return &KAPClient{
		home:          filepath.Clean(home),
		watched:       map[string]map[string]uint64{},
		watchedTasks:  map[watchedTaskKey]watchedTaskSpec{},
		pendingFrames: map[string]chan NativeFrame{},
		client: &http.Client{
			Transport:     &http.Transport{Proxy: nil},
			CheckRedirect: rejectKAPRedirect,
		},
		backoffMin: 500 * time.Millisecond,
		backoffMax: 30 * time.Second,
	}
}

// invalidate forgets the resolved endpoint so the next call re-reads the
// instance record and token. The official client writes a new port and token on
// every launch, so a cached pair only stays valid for the process that wrote it.
// An endpoint injected by the caller is not disk state and must survive.
func (k *KAPClient) invalidate() {
	k.mu.Lock()
	if k.resolved {
		k.base = ""
		k.token = ""
		k.resolved = false
	}
	k.mu.Unlock()
}

func (k *KAPClient) resolve() error {
	k.mu.Lock()
	defer k.mu.Unlock()
	if k.base != "" && k.token != "" {
		return nil
	}
	base, token, err := readKAPEndpoint(k.home, 0)
	if err != nil {
		return err
	}
	k.base, k.token, k.resolved = base, token, true
	return nil
}

type kapInstance struct {
	Port        int    `json:"port"`
	Host        string `json:"host"`
	PID         int    `json:"pid"`
	HeartbeatAt int64  `json:"heartbeat_at"`
	origin      string
}

// Opening a FIFO can block even before the first read. Follow ordinary file
// symlinks as ReadFile does, but skip special files in the discovery directory.
func readKAPRegularFile(path string) ([]byte, error) {
	info, err := os.Stat(path)
	if err != nil {
		return nil, err
	}
	if !info.Mode().IsRegular() {
		return nil, os.ErrInvalid
	}
	return os.ReadFile(path)
}

func readKAPInstances(home string) ([]kapInstance, error) {
	if home == "" || !filepath.IsAbs(home) {
		return nil, errors.New("必须指定独立的 KIMI_CODE_HOME 绝对路径")
	}
	entries, err := os.ReadDir(filepath.Join(home, "server", "instances"))
	if err != nil {
		return nil, errors.New("未找到官方服务实例，请确认隔离客户端已启动")
	}
	instances := []kapInstance{}
	for _, entry := range entries {
		if entry.IsDir() || filepath.Ext(entry.Name()) != ".json" {
			continue
		}
		data, err := readKAPRegularFile(filepath.Join(home, "server", "instances", entry.Name()))
		if err != nil || len(data) > 65536 {
			continue
		}
		var item kapInstance
		if json.Unmarshal(data, &item) == nil && item.Port > 0 && item.Port <= 65535 {
			instances = append(instances, item)
		}
	}
	return instances, nil
}

func readKAPToken(home string) (string, error) {
	secret, err := readKAPRegularFile(filepath.Join(home, "server.token"))
	if err != nil {
		return "", errors.New("官方服务访问凭据不可用，请重新打开隔离客户端")
	}
	token := strings.TrimSpace(string(secret))
	if token == "" || len(token) > 4096 {
		return "", errors.New("官方服务访问凭据格式无效")
	}
	return token, nil
}

func readKAPEndpoint(home string, expectedPID int) (string, string, error) {
	all, err := readKAPInstances(home)
	if err != nil {
		return "", "", err
	}
	instances := make([]kapInstance, 0, len(all))
	for _, item := range all {
		if expectedPID == 0 || item.PID == expectedPID {
			instances = append(instances, item)
		}
	}
	if len(instances) == 0 {
		return "", "", errors.New("未找到对应的官方服务实例记录")
	}
	sort.Slice(instances, func(i, j int) bool { return instances[i].HeartbeatAt > instances[j].HeartbeatAt })
	host := instances[0].Host
	if host == "" {
		host = "127.0.0.1"
	}
	ip := net.ParseIP(host)
	if ip == nil || !ip.IsLoopback() {
		return "", "", errors.New("官方服务地址不是本机回环")
	}
	token, err := readKAPToken(home)
	if err != nil {
		return "", "", err
	}
	return "http://" + net.JoinHostPort(host, strconv.Itoa(instances[0].Port)), token, nil
}

func kapOriginMismatchError() error {
	return &NativeError{
		Code:    "KAP_ORIGIN_MISMATCH",
		Message: "当前窗口连接的官方服务实例与增强核心不一致，已中止保存",
		Status:  http.StatusConflict,
	}
}

func canonicalLoopbackOrigin(raw string) (string, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return "", errors.New("缺少官方服务来源地址")
	}
	if strings.ContainsAny(trimmed, "?#") {
		return "", errors.New("官方服务来源地址无效")
	}
	parsed, err := url.Parse(trimmed)
	if err != nil {
		return "", errors.New("官方服务来源地址无效")
	}
	scheme := strings.ToLower(parsed.Scheme)
	if scheme != "http" && scheme != "https" {
		return "", errors.New("官方服务来源地址协议无效")
	}
	if parsed.Opaque != "" || parsed.User != nil {
		return "", errors.New("官方服务来源地址无效")
	}
	if (parsed.Path != "" && parsed.Path != "/") || (parsed.RawPath != "" && parsed.RawPath != "/") {
		return "", errors.New("官方服务来源地址不能包含路径")
	}
	if parsed.RawQuery != "" || parsed.ForceQuery || parsed.Fragment != "" || parsed.RawFragment != "" {
		return "", errors.New("官方服务来源地址无效")
	}
	host, portStr, err := net.SplitHostPort(parsed.Host)
	if err != nil || host == "" || portStr == "" {
		return "", errors.New("官方服务来源地址缺少有效端口")
	}
	port, err := strconv.Atoi(portStr)
	if err != nil || port < 1 || port > 65535 || strconv.Itoa(port) != portStr {
		return "", errors.New("官方服务来源地址端口无效")
	}
	var canonicalHost string
	if strings.EqualFold(host, "localhost") {
		canonicalHost = "localhost"
	} else {
		ip := net.ParseIP(host)
		if ip == nil || !ip.IsLoopback() {
			return "", errors.New("官方服务来源地址必须是本机回环地址")
		}
		canonicalHost = ip.String()
	}
	return scheme + "://" + net.JoinHostPort(canonicalHost, strconv.Itoa(port)), nil
}

func readKAPEndpointForOrigin(home, expectedOrigin string) (string, string, error) {
	if home == "" || !filepath.IsAbs(home) {
		return "", "", errors.New("必须指定独立的 KIMI_CODE_HOME 绝对路径")
	}
	canonicalExpected, err := canonicalLoopbackOrigin(expectedOrigin)
	if err != nil {
		return "", "", err
	}
	all, err := readKAPInstances(home)
	if err != nil {
		return "", "", err
	}
	matched := []kapInstance{}
	for _, item := range all {
		host := strings.TrimSpace(item.Host)
		if host == "" {
			host = "127.0.0.1"
		}
		origin, originErr := canonicalLoopbackOrigin("http://" + net.JoinHostPort(host, strconv.Itoa(item.Port)))
		if originErr != nil || origin != canonicalExpected {
			continue
		}
		item.origin = origin
		matched = append(matched, item)
	}
	if len(matched) == 0 {
		return "", "", kapOriginMismatchError()
	}
	sort.Slice(matched, func(i, j int) bool { return matched[i].HeartbeatAt > matched[j].HeartbeatAt })
	token, err := readKAPToken(home)
	if err != nil {
		return "", "", err
	}
	return matched[0].origin, token, nil
}

func (k *KAPClient) resolvePinnedEndpoint(canonicalExpected string) (base, token string, injected bool, err error) {
	k.mu.Lock()
	injected = !k.resolved && k.base != "" && k.token != ""
	injectedBase := k.base
	injectedToken := k.token
	home := k.home
	k.mu.Unlock()

	if injected {
		canonicalBase, baseErr := canonicalLoopbackOrigin(injectedBase)
		if baseErr != nil || canonicalBase != canonicalExpected {
			return "", "", true, kapOriginMismatchError()
		}
		return canonicalBase, injectedToken, true, nil
	}
	base, token, err = readKAPEndpointForOrigin(home, canonicalExpected)
	if err != nil {
		return "", "", false, err
	}
	return base, token, false, nil
}

func (k *KAPClient) endpoint() (string, string, error) {
	if err := k.resolve(); err != nil {
		return "", "", err
	}
	k.mu.Lock()
	defer k.mu.Unlock()
	return k.base, k.token, nil
}

func (k *KAPClient) Request(ctx context.Context, method, path string, body any) (json.RawMessage, error) {
	return k.requestWithPrefix(ctx, NativeAPI, method, path, body)
}

func (k *KAPClient) RequestPinnedOrigin(ctx context.Context, expectedOrigin, method, path string, body any) (json.RawMessage, error) {
	if !strings.HasPrefix(path, "/") || strings.Contains(path, "..") {
		return nil, errors.New("官方接口路径无效")
	}
	canonicalExpected, err := canonicalLoopbackOrigin(expectedOrigin)
	if err != nil {
		return nil, err
	}
	var payload []byte
	if body != nil {
		encoded, err := json.Marshal(body)
		if err != nil {
			return nil, err
		}
		payload = encoded
	}
	base, token, injected, err := k.resolvePinnedEndpoint(canonicalExpected)
	if err != nil {
		return nil, err
	}
	raw, err := k.sendToEndpoint(ctx, base, token, NativeAPI, method, path, payload)
	if err == nil {
		return raw, nil
	}
	if !retryableRequest(ctx, method, err) {
		return nil, err
	}
	if ctxErr := ctx.Err(); ctxErr != nil {
		return nil, ctxErr
	}
	if !injected {
		base, token, _, err = k.resolvePinnedEndpoint(canonicalExpected)
		if err != nil {
			return nil, err
		}
	}
	return k.sendToEndpoint(ctx, base, token, NativeAPI, method, path, payload)
}

func (k *KAPClient) requestWithPrefix(ctx context.Context, prefix, method, path string, body any) (json.RawMessage, error) {
	if !strings.HasPrefix(path, "/") || strings.Contains(path, "..") {
		return nil, errors.New("官方接口路径无效")
	}
	var payload []byte
	if body != nil {
		encoded, err := json.Marshal(body)
		if err != nil {
			return nil, err
		}
		payload = encoded
	}
	raw, err := k.sendWithPrefix(ctx, prefix, method, path, payload)
	if err == nil {
		return raw, nil
	}
	if !retryableRequest(ctx, method, err) {
		return nil, err
	}
	// A retryable failure (401 or an unsent connection error) must not turn
	// into a second POST once the caller's deadline has passed: re-check the
	// context before rebuilding and executing the request.
	if ctxErr := ctx.Err(); ctxErr != nil {
		return nil, ctxErr
	}
	k.invalidate()
	return k.sendWithPrefix(ctx, prefix, method, path, payload)
}

// retryableRequest allows exactly one re-resolve-and-retry. A rejected token or
// a connection that never opened cannot have executed anything, so resending is
// side-effect free. Anything that may have reached the server is retried only
// for idempotent methods: a truncated response must not duplicate a prompt.
func retryableRequest(ctx context.Context, method string, err error) bool {
	if ctx.Err() != nil {
		return false
	}
	var native *NativeError
	if errors.As(err, &native) {
		return native.Status == http.StatusUnauthorized
	}
	var transport *kapTransportError
	if !errors.As(err, &transport) {
		return false
	}
	if !transport.sent {
		return true
	}
	return method == http.MethodGet || method == http.MethodHead
}

func (k *KAPClient) send(ctx context.Context, method, path string, payload []byte) (json.RawMessage, error) {
	return k.sendWithPrefix(ctx, NativeAPI, method, path, payload)
}

func (k *KAPClient) sendWithPrefix(ctx context.Context, prefix, method, path string, payload []byte) (json.RawMessage, error) {
	// Every actual HTTP execution funnels through here, on both the initial
	// attempt and any retry path: an expired or canceled caller context must
	// stop before a request is built and sent, so an approval can never be
	// submitted after its deadline has passed.
	if ctxErr := ctx.Err(); ctxErr != nil {
		return nil, ctxErr
	}
	base, token, err := k.endpoint()
	if err != nil {
		return nil, err
	}
	return k.sendToEndpoint(ctx, base, token, prefix, method, path, payload)
}

func (k *KAPClient) sendToEndpoint(ctx context.Context, base, token, prefix, method, path string, payload []byte) (json.RawMessage, error) {
	return sendKAPRequest(ctx, k.client, base, token, prefix, method, path, payload)
}

// A reused HTTP connection can cause net/http to replay a GET on EOF before
// the headers. Keep this one-shot read off the ordinary KAP connection pool.
func (k *KAPClient) sendSessionOpen(ctx context.Context, base, token, path string) (json.RawMessage, error) {
	client := *noRedirectHTTPClient(k.client)
	if transport, ok := client.Transport.(*http.Transport); ok {
		isolated := transport.Clone()
		isolated.Proxy = nil
		isolated.DisableKeepAlives = true
		client.Transport = isolated
	} else if client.Transport == nil {
		client.Transport = &http.Transport{Proxy: nil, DisableKeepAlives: true}
	}
	return sendKAPRequest(ctx, &client, base, token, NativeAPI, http.MethodGet, path, nil)
}

func sendKAPRequest(ctx context.Context, client *http.Client, base, token, prefix, method, path string, payload []byte) (json.RawMessage, error) {
	var reader io.Reader
	if payload != nil {
		reader = bytes.NewReader(payload)
	}
	ctx, cancel := context.WithTimeout(ctx, 120*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, method, base+prefix+path, reader)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Authorization", "Bearer "+token)
	req.Header.Set("Accept", "application/json")
	if payload != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	response, err := noRedirectHTTPClient(client).Do(req)
	if err != nil {
		return nil, &kapTransportError{message: "无法连接官方会话服务", cause: err, sent: !unsentFailure(err)}
	}
	defer response.Body.Close()
	data, err := io.ReadAll(io.LimitReader(response.Body, maxKAPResponseBytes))
	if err != nil {
		return nil, &kapTransportError{message: "官方会话服务在响应中断开", cause: err, sent: true}
	}
	if response.StatusCode == http.StatusUnauthorized {
		return nil, &NativeError{Code: "NATIVE_UNAUTHORIZED", Message: "官方会话服务拒绝了当前访问凭据，请重新打开客户端", Status: response.StatusCode}
	}
	if response.StatusCode >= 300 && response.StatusCode < 400 {
		return nil, &NativeError{
			Code:    "NATIVE_REDIRECT",
			Message: "官方接口返回异常重定向 HTTP " + strconv.Itoa(response.StatusCode),
			Status:  http.StatusBadGateway,
		}
	}
	var envelope nativeEnvelope
	if len(data) > 0 && json.Unmarshal(data, &envelope) == nil && (envelope.Code != 0 || envelope.Message != "" || envelope.Data != nil) {
		if envelope.Code != 0 {
			return nil, &NativeError{Code: "NATIVE_ERROR", NativeCode: envelope.Code, Message: "官方接口返回：" + envelope.Message, Status: response.StatusCode}
		}
		if response.StatusCode >= 400 {
			return nil, &NativeError{Code: "NATIVE_HTTP", Message: "官方接口返回 HTTP " + strconv.Itoa(response.StatusCode), Status: response.StatusCode}
		}
		return envelope.Data, nil
	}
	if response.StatusCode >= 400 {
		return nil, &NativeError{Code: "NATIVE_HTTP", Message: "官方接口返回 HTTP " + strconv.Itoa(response.StatusCode), Status: response.StatusCode}
	}
	if len(data) == 0 {
		return json.RawMessage("null"), nil
	}
	return json.RawMessage(data), nil
}

// unsentFailure reports connection failures raised while dialing, where the
// request never reached the server.
func unsentFailure(err error) bool {
	var op *net.OpError
	return errors.As(err, &op) && op.Op == "dial"
}

func decodeNative[T any](raw json.RawMessage, label string) (T, error) {
	var value T
	if err := json.Unmarshal(raw, &value); err != nil {
		return value, fmt.Errorf("%s的响应格式与当前适配器不兼容", label)
	}
	return value, nil
}

func mapNativeSession(raw json.RawMessage) (NativeSession, error) {
	session, err := decodeNativeSession(raw)
	if err != nil {
		return NativeSession{}, err
	}
	cache := cachedSession{session: session}
	reduceSessionState(&cache)
	return cache.session, nil
}

func decodeNativeSession(raw json.RawMessage) (NativeSession, error) {
	var value struct {
		ID                 string             `json:"id"`
		Title              string             `json:"title"`
		CWD                string             `json:"cwd"`
		WorkspaceRoot      string             `json:"workspace_root"`
		Model              string             `json:"model"`
		Status             string             `json:"status"`
		Archived           bool               `json:"archived"`
		ArchivedAt         string             `json:"archived_at"`
		UpdatedAt          string             `json:"updated_at"`
		LastTurnReason     string             `json:"last_turn_reason"`
		LastTurnOutcome    string             `json:"last_turn_outcome"`
		Busy               bool               `json:"busy"`
		MainTurnActive     bool               `json:"main_turn_active"`
		PendingInteraction string             `json:"pending_interaction"`
		ParentSessionID    string             `json:"parent_session_id"`
		Usage              *NativeUsage       `json:"usage"`
		Activity           json.RawMessage    `json:"activity"`
		AgentConfig        *NativeAgentConfig `json:"agent_config"`
		Meta               struct {
			Archived   bool   `json:"archived"`
			ArchivedAt string `json:"archived_at"`
		} `json:"meta"`
		Metadata map[string]any `json:"metadata"`
	}
	if err := json.Unmarshal(raw, &value); err != nil {
		return NativeSession{}, errors.New("会话的响应格式与当前适配器不兼容")
	}
	if value.ID == "" {
		return NativeSession{}, errors.New("会话响应缺少有效 ID")
	}
	model := ""
	if value.AgentConfig != nil {
		model = strings.TrimSpace(value.AgentConfig.Model)
	}
	if model == "" {
		model = strings.TrimSpace(value.Model)
	}
	var activity string
	if len(value.Activity) != 0 && json.Unmarshal(value.Activity, &activity) != nil {
		var legacy struct {
			Status string `json:"status"`
		}
		if err := json.Unmarshal(value.Activity, &legacy); err != nil {
			return NativeSession{}, errors.New("会话活动状态的格式与当前适配器不兼容")
		}
		activity = strings.TrimSpace(legacy.Status)
		if value.Status == "" {
			value.Status = legacy.Status
		}
	}
	if value.Status == "" {
		value.Status = activity
	}
	if value.CWD == "" {
		if metaCWD, ok := value.Metadata["cwd"].(string); ok {
			value.CWD = metaCWD
		}
	}
	if value.CWD == "" {
		value.CWD = value.WorkspaceRoot
	}
	parentSessionID := strings.TrimSpace(value.ParentSessionID)
	if parentSessionID == "" {
		if metaParent, ok := value.Metadata["parent_session_id"].(string); ok {
			parentSessionID = strings.TrimSpace(metaParent)
		}
	}
	if value.LastTurnReason == "" {
		value.LastTurnReason = value.LastTurnOutcome
		if value.LastTurnOutcome == "interrupted" {
			value.LastTurnReason = "cancelled"
		}
	}
	archived := value.Archived || value.Meta.Archived
	archivedAt := strings.TrimSpace(value.ArchivedAt)
	if archivedAt == "" {
		archivedAt = strings.TrimSpace(value.Meta.ArchivedAt)
	}
	var agentConfig *NativeAgentConfig
	if value.AgentConfig != nil {
		cfg := *value.AgentConfig
		if cfg.Model != "" || cfg.Thinking != "" || cfg.PermissionMode != "" || cfg.Profile != "" || cfg.PlanMode != nil || cfg.SwarmMode != nil || cfg.TowerMode != nil {
			agentConfig = &cfg
		}
	}
	return NativeSession{
		ID:                 value.ID,
		Title:              value.Title,
		CWD:                value.CWD,
		Model:              model,
		Status:             strings.TrimSpace(value.Status),
		Activity:           strings.TrimSpace(activity),
		Archived:           archived,
		ArchivedAt:         archivedAt,
		UpdatedAt:          value.UpdatedAt,
		LastTurnReason:     value.LastTurnReason,
		Busy:               value.Busy,
		MainTurnActive:     value.MainTurnActive,
		PendingInteraction: value.PendingInteraction,
		ParentSessionID:    parentSessionID,
		Metadata:           value.Metadata,
		AgentConfig:        agentConfig,
		Usage:              value.Usage,
	}, nil
}

func (k *KAPClient) UndoSession(ctx context.Context, sessionID, turnID, agentID string) ([]string, error) {
	if strings.TrimSpace(sessionID) == "" || strings.TrimSpace(turnID) == "" {
		return nil, errors.New("撤回回合缺少会话 ID 或回合 ID")
	}
	body := map[string]any{"turn_id": turnID}
	if strings.TrimSpace(agentID) != "" {
		body["agent_id"] = strings.TrimSpace(agentID)
	}
	raw, err := k.Request(ctx, http.MethodPost, "/sessions/"+url.PathEscape(sessionID)+":undo", body)
	if err != nil {
		return nil, err
	}
	var out struct {
		RemovedTurnIDs []string `json:"removed_turn_ids"`
	}
	if len(raw) > 0 && string(raw) != "null" {
		_ = json.Unmarshal(raw, &out)
	}
	return out.RemovedTurnIDs, nil
}

func (k *KAPClient) Prompts(ctx context.Context, sessionID string) (any, error) {
	id := strings.TrimSpace(sessionID)
	if id == "" {
		return nil, errors.New("缺少会话 ID")
	}
	raw, err := k.Request(ctx, http.MethodGet, "/sessions/"+url.PathEscape(id)+"/prompts", nil)
	if err != nil {
		return nil, err
	}
	return rawAsAny(raw), nil
}

func (k *KAPClient) WaitSession(ctx context.Context, sessionID string, timeoutMS int) (map[string]any, error) {
	id := strings.TrimSpace(sessionID)
	if id == "" {
		return nil, errors.New("缺少会话 ID")
	}
	if timeoutMS < 0 {
		timeoutMS = 15000
	}
	if timeoutMS > 60000 {
		timeoutMS = 60000
	}
	raw, err := k.Request(ctx, http.MethodPost, "/sessions/"+url.PathEscape(id)+":wait", map[string]any{"timeout_ms": timeoutMS})
	if err != nil {
		return nil, err
	}
	var result struct {
		Session             json.RawMessage `json:"session"`
		PendingInteractions json.RawMessage `json:"pending_interactions"`
		TimedOut            bool            `json:"timed_out"`
	}
	if err := json.Unmarshal(raw, &result); err != nil {
		return nil, errors.New("等待会话响应格式与当前适配器不兼容")
	}
	out := map[string]any{
		"timedOut":             result.TimedOut,
		"timed_out":            result.TimedOut,
		"pendingInteractions":  []any{},
		"pending_interactions": []any{},
	}
	if len(result.Session) > 0 && string(result.Session) != "null" {
		if mapped, mapErr := mapNativeSession(result.Session); mapErr == nil {
			out["session"] = mapped
		} else {
			out["session"] = rawAsAny(result.Session)
		}
	}
	if len(result.PendingInteractions) > 0 && string(result.PendingInteractions) != "null" {
		if items := rawAsAny(result.PendingInteractions); items != nil {
			out["pendingInteractions"] = items
			out["pending_interactions"] = items
		}
	}
	return out, nil
}

func (k *KAPClient) ContinueSession(ctx context.Context, sessionID string) (any, error) {
	id := strings.TrimSpace(sessionID)
	if id == "" {
		return nil, errors.New("缺少会话 ID")
	}
	raw, err := k.Request(ctx, http.MethodPost, "/sessions/"+url.PathEscape(id)+":continue", map[string]any{})
	if err != nil {
		return nil, err
	}
	return rawAsAny(raw), nil
}

func (k *KAPClient) Tools(ctx context.Context, sessionID string) (map[string]any, error) {
	path := "/tools"
	if sid := strings.TrimSpace(sessionID); sid != "" {
		path += "?session_id=" + url.QueryEscape(sid)
	}
	raw, err := k.Request(ctx, http.MethodGet, path, nil)
	if err != nil {
		return nil, err
	}
	var payload struct {
		Tools []any `json:"tools"`
	}
	if err := json.Unmarshal(raw, &payload); err != nil {
		var list []any
		if listErr := json.Unmarshal(raw, &list); listErr != nil {
			return nil, errors.New("工具列表响应格式与当前适配器不兼容")
		}
		payload.Tools = list
	}
	if payload.Tools == nil {
		payload.Tools = []any{}
	}
	return map[string]any{"items": payload.Tools, "tools": payload.Tools, "total": len(payload.Tools)}, nil
}

// MCPServers lists the MCP servers the official management plane knows about.
// The v2 route is the only one that scopes project-level servers by cwd, so it
// is preferred and the v1 agent-scoped list is only a fallback for hosts that
// predate the v2 management plane.
func (k *KAPClient) MCPServers(ctx context.Context, cwd string) (map[string]any, error) {
	decodeServers := func(raw json.RawMessage, requireShaped bool) ([]any, error) {
		var list []any
		if err := json.Unmarshal(raw, &list); err == nil {
			return list, nil
		}
		var wrapped struct {
			Servers []any `json:"servers"`
			Items   []any `json:"items"`
		}
		if wrapErr := json.Unmarshal(raw, &wrapped); wrapErr != nil {
			return nil, errors.New("MCP 服务列表响应格式与当前适配器不兼容")
		}
		if wrapped.Servers == nil && wrapped.Items == nil {
			if requireShaped {
				return nil, errors.New("MCP 服务列表响应格式与当前适配器不兼容")
			}
			return nil, nil
		}
		if wrapped.Servers != nil {
			return wrapped.Servers, nil
		}
		return wrapped.Items, nil
	}
	v2Path := "/mcp/servers"
	if trimmed := strings.TrimSpace(cwd); trimmed != "" {
		v2Path += "?cwd=" + url.QueryEscape(trimmed)
	}
	raw, v2Err := k.requestWithPrefix(ctx, "/api/v2", http.MethodGet, v2Path, nil)
	if v2Err == nil {
		// A v2 answer must be the servers array itself; anything else means the
		// host answered the route but not the contract, which falls back below.
		list, decodeErr := decodeServers(raw, true)
		if decodeErr == nil {
			if list == nil {
				list = []any{}
			}
			return map[string]any{"items": list, "servers": list, "total": len(list)}, nil
		}
		v2Err = decodeErr
	}
	// Only an unsupported v2 route (or an unusable response shape from one) falls
	// back to the legacy list; a real upstream failure is reported as-is.
	fallback := false
	var v2Native *NativeError
	if v2Err == nil {
		fallback = true
	} else if errors.As(v2Err, &v2Native) {
		fallback = v2Native.Status == http.StatusNotFound || v2Native.Status == http.StatusMethodNotAllowed || v2Native.Status == http.StatusNotImplemented
	} else if !errors.As(v2Err, new(*kapTransportError)) && !errors.Is(v2Err, ctx.Err()) {
		fallback = true
	}
	if !fallback {
		return nil, v2Err
	}
	legacyPath := "/mcp/servers"
	if trimmed := strings.TrimSpace(cwd); trimmed != "" {
		legacyPath += "?cwd=" + url.QueryEscape(trimmed)
	}
	raw, err := k.Request(ctx, http.MethodGet, legacyPath, nil)
	if err != nil {
		return nil, err
	}
	list, decodeErr := decodeServers(raw, false)
	if decodeErr != nil {
		return nil, decodeErr
	}
	if list == nil {
		list = []any{}
	}
	return map[string]any{"items": list, "servers": list, "total": len(list)}, nil
}

// TestMCPServer probes an existing configured MCP server by name only; inline
// ad-hoc server definitions are intentionally not forwarded so plugins cannot
// spawn arbitrary local commands.
func (k *KAPClient) TestMCPServer(ctx context.Context, name, cwd string) (any, error) {
	serverName := strings.TrimSpace(name)
	if serverName == "" {
		return nil, errors.New("缺少 MCP 服务名称")
	}
	body := map[string]any{"name": serverName}
	if trimmed := strings.TrimSpace(cwd); trimmed != "" {
		body["cwd"] = trimmed
	}
	raw, err := k.requestWithPrefix(ctx, "/api/v2", http.MethodPost, "/mcp/servers:test", body)
	if err != nil {
		var native *NativeError
		if errors.As(err, &native) && (native.Status == http.StatusNotFound || native.Status == http.StatusMethodNotAllowed) {
			raw, err = k.Request(ctx, http.MethodPost, "/mcp/servers:test", body)
		}
	}
	if err != nil {
		return nil, err
	}
	return rawAsAny(raw), nil
}

func (k *KAPClient) LegacySessionTasks(ctx context.Context, sessionID, status string) ([]NativeTask, error) {
	id := strings.TrimSpace(sessionID)
	if id == "" {
		return nil, errors.New("缺少会话 ID")
	}
	path := "/sessions/" + url.PathEscape(id) + "/tasks"
	if st := strings.TrimSpace(status); st != "" {
		path += "?status=" + url.QueryEscape(st)
	}
	raw, err := k.Request(ctx, http.MethodGet, path, nil)
	if err != nil {
		return nil, err
	}
	var payload struct {
		Items []NativeTask `json:"items"`
	}
	if err := json.Unmarshal(raw, &payload); err != nil {
		return nil, err
	}
	for i := range payload.Items {
		if payload.Items[i].TaskID == "" && payload.Items[i].ID != "" {
			payload.Items[i].TaskID = payload.Items[i].ID
		}
		if payload.Items[i].SessionID == "" {
			payload.Items[i].SessionID = id
		}
	}
	return payload.Items, nil
}

func (k *KAPClient) LegacyCancelTask(ctx context.Context, sessionID, taskID string) (any, error) {
	sid := strings.TrimSpace(sessionID)
	tid := strings.TrimSpace(taskID)
	if sid == "" || tid == "" {
		return nil, errors.New("缺少会话 ID 或任务 ID")
	}
	raw, err := k.Request(ctx, http.MethodPost, "/sessions/"+url.PathEscape(sid)+"/tasks/"+url.PathEscape(tid)+":cancel", map[string]any{})
	if err != nil {
		return nil, err
	}
	return rawAsAny(raw), nil
}

func (k *KAPClient) ArchiveSession(ctx context.Context, sessionID string) error {
	id := strings.TrimSpace(sessionID)
	if id == "" {
		return errors.New("归档会话缺少会话 ID")
	}
	_, err := k.Request(ctx, http.MethodPost, "/sessions/"+url.PathEscape(id)+":archive", map[string]any{})
	return err
}

func (k *KAPClient) ArchiveSessions(ctx context.Context, sessionIDs []string) error {
	cleaned := make([]string, 0, len(sessionIDs))
	seen := map[string]bool{}
	for _, raw := range sessionIDs {
		id := strings.TrimSpace(raw)
		if id == "" || seen[id] {
			continue
		}
		seen[id] = true
		cleaned = append(cleaned, id)
	}
	if len(cleaned) == 0 {
		return nil
	}
	if len(cleaned) == 1 {
		return k.ArchiveSession(ctx, cleaned[0])
	}
	_, err := k.requestWithPrefix(ctx, "/api/v2", http.MethodPost, "/sessions:archive", map[string]any{"ids": cleaned})
	if err == nil {
		return nil
	}
	var native *NativeError
	if errors.As(err, &native) && (native.Status == http.StatusNotFound || native.Status == http.StatusMethodNotAllowed || native.Status == http.StatusNotImplemented) {
		var firstErr error
		for _, id := range cleaned {
			if singleErr := k.ArchiveSession(ctx, id); singleErr != nil && firstErr == nil {
				firstErr = singleErr
			}
		}
		return firstErr
	}
	return err
}

func (k *KAPClient) AbortPrompt(ctx context.Context, sessionID, promptID string) error {
	sid, pid := strings.TrimSpace(sessionID), strings.TrimSpace(promptID)
	if sid == "" || pid == "" || sid == "." || sid == ".." || pid == "." || pid == ".." {
		return errors.New("中止提示需要有效的会话 ID 和提示 ID")
	}
	_, err := k.Request(ctx, http.MethodPost, "/sessions/"+url.PathEscape(sid)+"/prompts/"+url.PathEscape(pid)+":abort", map[string]any{})
	return err
}

func (k *KAPClient) AbortSession(ctx context.Context, sessionID string) error {
	id := strings.TrimSpace(sessionID)
	if id == "" {
		return errors.New("中止会话缺少会话 ID")
	}
	_, err := k.Request(ctx, http.MethodPost, "/sessions/"+url.PathEscape(id)+":cancel", map[string]any{})
	return err
}

func (k *KAPClient) Sessions(ctx context.Context) ([]NativeSession, error) {
	items := []NativeSession{}
	seenIDs := map[string]bool{}
	seenTokens := map[string]bool{}
	query := url.Values{"page_size": {"100"}}
	for {
		raw, err := k.Request(ctx, http.MethodGet, "/sessions?"+query.Encode(), nil)
		if err != nil {
			return nil, err
		}
		page, err := decodeNative[struct {
			Items         []json.RawMessage `json:"items"`
			HasMore       bool              `json:"has_more"`
			NextPageToken string            `json:"next_page_token"`
		}](raw, "会话列表")
		if err != nil {
			return nil, err
		}
		for _, raw := range page.Items {
			item, err := mapNativeSession(raw)
			if err != nil {
				return nil, err
			}
			if !seenIDs[item.ID] {
				items = append(items, item)
				seenIDs[item.ID] = true
			}
		}
		if !page.HasMore {
			return items, nil
		}
		if page.NextPageToken == "" || seenTokens[page.NextPageToken] {
			return nil, errors.New("官方会话列表返回无效的分页标记")
		}
		seenTokens[page.NextPageToken] = true
		query.Set("page_token", page.NextPageToken)
	}
}

// NativeModel is one entry of the official model catalog. It carries the fields
// the pickers display (provider, capabilities, reasoning efforts), so a caller
// never has to re-read /config to describe a model the user is choosing.
type NativeModel struct {
	ReadonlyReason   string   `json:"readonlyReason,omitempty"`
	Revision         string   `json:"revision,omitempty"`
	Readonly         bool     `json:"readonly,omitempty"`
	ID               string   `json:"id"`
	Provider         string   `json:"provider"`
	Model            string   `json:"model"`
	Name             string   `json:"name"`
	MaxContextSize   int64    `json:"max_context_size,omitempty"`
	MaxOutputSize    int64    `json:"max_output_size,omitempty"`
	Capabilities     []string `json:"capabilities,omitempty"`
	SupportEfforts   []string `json:"support_efforts,omitempty"`
	AdaptiveThinking bool     `json:"adaptive_thinking,omitempty"`
	DefaultEffort    string   `json:"default_effort,omitempty"`
	OffEffort        string   `json:"off_effort,omitempty"`
}

// Models reads the official catalog. The config map is keyed by the
// provider-qualified name, and a model entry may either repeat that prefix in
// its own `model` field or carry the bare id; both forms collapse to one key.
func (k *KAPClient) Models(ctx context.Context) ([]NativeModel, error) {
	raw, err := k.Request(ctx, http.MethodGet, "/config", nil)
	if err != nil {
		return nil, err
	}
	return nativeModelCatalog(raw, false)
}

func nativeModelCatalog(raw json.RawMessage, revisions bool) ([]NativeModel, error) {
	config, err := decodeNative[map[string]any](raw, "模型配置")
	if err != nil {
		return nil, err
	}
	models, _ := config["models"].(map[string]any)
	items := []NativeModel{}
	for id, raw := range models {
		value, ok := raw.(map[string]any)
		entryProvider, _ := value["provider"].(string)
		entryModel, _ := value["model"].(string)
		provider, model := resolveProviderAndModelID(id, modelConfig{Provider: entryProvider, Model: entryModel})
		item := NativeModel{ID: id, Provider: provider, Model: model, Name: id}
		if !ok {
			items = append(items, item)
			continue
		}
		if revisions {
			var m modelConfig
			if encoded, err := json.Marshal(value); err == nil && json.Unmarshal(encoded, &m) == nil {
				item.Revision = modelRevision(m)
			}
		}
		for _, key := range []string{"display_name", "displayName", "name"} {
			if candidate, ok := value[key].(string); ok && candidate != "" {
				item.Name = candidate
				break
			}
		}
		if name, ok := extractOverridesDisplayName(value["overrides"]); ok {
			item.Name = name
		}
		item.MaxContextSize = intField(value, "max_context_size", "maxContextSize")
		item.MaxOutputSize = intField(value, "max_output_size", "maxOutputSize", "max_output_tokens", "maxOutputTokens")
		item.Capabilities = stringList(value["capabilities"])
		item.SupportEfforts = stringList(value["support_efforts"], value["supportEfforts"])
		item.AdaptiveThinking = value["adaptive_thinking"] == true || value["adaptiveThinking"] == true
		item.DefaultEffort, _ = value["default_effort"].(string)
		if item.DefaultEffort == "" {
			item.DefaultEffort, _ = value["defaultEffort"].(string)
		}
		item.OffEffort, _ = value["off_effort"].(string)
		if item.OffEffort == "" {
			item.OffEffort, _ = value["offEffort"].(string)
		}
		items = append(items, item)
	}
	sort.Slice(items, func(i, j int) bool {
		if items[i].Name != items[j].Name {
			return items[i].Name < items[j].Name
		}
		return items[i].ID < items[j].ID
	})
	return items, nil
}

func intField(entry map[string]any, keys ...string) int64 {
	for _, key := range keys {
		switch value := entry[key].(type) {
		case float64:
			return int64(value)
		case int64:
			return value
		case int:
			return int64(value)
		}
	}
	return 0
}

func stringList(values ...any) []string {
	out := []string{}
	for _, raw := range values {
		items, ok := raw.([]any)
		if !ok {
			continue
		}
		for _, item := range items {
			if value, ok := item.(string); ok {
				out = append(out, value)
			}
		}
		if len(out) > 0 {
			return out
		}
	}
	return out
}

func (k *KAPClient) websocketURL() (string, string, error) {
	base, token, err := k.endpoint()
	if err != nil {
		return "", "", err
	}
	u, err := url.Parse(base + NativeAPI + "/ws")
	if err != nil {
		return "", "", err
	}
	u.Scheme = "ws"
	return u.String(), token, nil
}
