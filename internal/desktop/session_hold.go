package desktop

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode"
	"unicode/utf8"
)

const (
	sessionHoldDuration       = time.Hour
	maxActiveSessionHolds     = 64
	maxSessionHoldIDLength    = 128
	maxSessionHoldRevLength   = 64
	sessionHoldStateKeyPrefix = "session_holds:"
)

type sessionHoldItem struct {
	ID    string `json:"id"`
	Until string `json:"until"`
}

type sessionHoldSnapshot struct {
	Revision string            `json:"revision"`
	Items    []sessionHoldItem `json:"items"`
}

type persistedSessionHolds struct {
	Revision uint64            `json:"revision"`
	Holds    map[string]string `json:"holds"`
}

type sessionHoldState struct {
	Revision uint64
	Holds    map[string]time.Time
}

type setSessionHoldInput struct {
	ID               string
	Held             bool
	ExpectedRevision string
}

var (
	sessionHoldNow = func() time.Time {
		return time.Now().UTC()
	}
	sessionHoldScopeID = func(s *NativeService) string {
		return s.configScopeID()
	}
	sessionHoldNotify = func(s *NativeService) {
		if s == nil {
			return
		}
		if s.bus != nil {
			s.bus.Publish("automation", map[string]any{"type": "holds.changed"})
		}
		s.wakeAutomation()
	}
)

func sessionHoldsStateKey(scopeID string) string {
	trimmed := strings.TrimSpace(scopeID)
	if trimmed == "" {
		trimmed = "default"
	}
	return sessionHoldStateKeyPrefix + trimmed
}

func validateSessionHoldID(id string) error {
	if id == "" || strings.TrimSpace(id) == "" {
		return &NativeError{Code: "INVALID_ARGUMENT", Status: http.StatusBadRequest, Message: "会话 ID 不能为空"}
	}
	if strings.TrimSpace(id) != id {
		return &NativeError{Code: "INVALID_ARGUMENT", Status: http.StatusBadRequest, Message: "会话 ID 不能包含首尾空白字符"}
	}
	if len(id) > maxSessionHoldIDLength {
		return &NativeError{Code: "INVALID_ARGUMENT", Status: http.StatusBadRequest, Message: "会话 ID 长度超出限制"}
	}
	if !utf8.ValidString(id) {
		return &NativeError{Code: "INVALID_ARGUMENT", Status: http.StatusBadRequest, Message: "会话 ID 编码无效"}
	}
	for _, r := range id {
		if unicode.IsControl(r) || r == '\u2028' || r == '\u2029' {
			return &NativeError{Code: "INVALID_ARGUMENT", Status: http.StatusBadRequest, Message: "会话 ID 不能包含控制字符"}
		}
	}
	return nil
}

func validateExpectedRevision(rev string) error {
	if rev == "" || strings.TrimSpace(rev) == "" {
		return &NativeError{Code: "INVALID_ARGUMENT", Status: http.StatusBadRequest, Message: "缺少有效的 expectedRevision 版本号"}
	}
	if strings.TrimSpace(rev) != rev {
		return &NativeError{Code: "INVALID_ARGUMENT", Status: http.StatusBadRequest, Message: "expectedRevision 不能包含首尾空白字符"}
	}
	if len(rev) > maxSessionHoldRevLength {
		return &NativeError{Code: "INVALID_ARGUMENT", Status: http.StatusBadRequest, Message: "expectedRevision 长度超出限制"}
	}
	if !utf8.ValidString(rev) {
		return &NativeError{Code: "INVALID_ARGUMENT", Status: http.StatusBadRequest, Message: "expectedRevision 编码无效"}
	}
	for _, r := range rev {
		if unicode.IsControl(r) || r == '\u2028' || r == '\u2029' {
			return &NativeError{Code: "INVALID_ARGUMENT", Status: http.StatusBadRequest, Message: "expectedRevision 不能包含控制字符"}
		}
	}
	return nil
}

func parseSetSessionHoldInput(input map[string]any) (setSessionHoldInput, error) {
	if input == nil {
		return setSessionHoldInput{}, &NativeError{Code: "INVALID_ARGUMENT", Status: http.StatusBadRequest, Message: "接管请求参数不能为空"}
	}
	for key := range input {
		switch key {
		case "id", "held", "expectedRevision":
		default:
			return setSessionHoldInput{}, &NativeError{Code: "INVALID_ARGUMENT", Status: http.StatusBadRequest, Message: "接管请求包含不支持的字段"}
		}
	}

	rawID, ok := input["id"]
	if !ok {
		return setSessionHoldInput{}, &NativeError{Code: "INVALID_ARGUMENT", Status: http.StatusBadRequest, Message: "缺少会话 ID"}
	}
	id, ok := rawID.(string)
	if !ok {
		return setSessionHoldInput{}, &NativeError{Code: "INVALID_ARGUMENT", Status: http.StatusBadRequest, Message: "会话 ID 必须为字符串"}
	}
	if err := validateSessionHoldID(id); err != nil {
		return setSessionHoldInput{}, err
	}

	rawHeld, ok := input["held"]
	if !ok {
		return setSessionHoldInput{}, &NativeError{Code: "INVALID_ARGUMENT", Status: http.StatusBadRequest, Message: "缺少接管状态参数 held"}
	}
	held, ok := rawHeld.(bool)
	if !ok {
		return setSessionHoldInput{}, &NativeError{Code: "INVALID_ARGUMENT", Status: http.StatusBadRequest, Message: "接管状态参数 held 必须为布尔值"}
	}

	rawRev, ok := input["expectedRevision"]
	if !ok {
		return setSessionHoldInput{}, &NativeError{Code: "INVALID_ARGUMENT", Status: http.StatusBadRequest, Message: "缺少 expectedRevision 版本号"}
	}
	expectedRevision, ok := rawRev.(string)
	if !ok {
		return setSessionHoldInput{}, &NativeError{Code: "INVALID_ARGUMENT", Status: http.StatusBadRequest, Message: "expectedRevision 必须为字符串"}
	}
	if err := validateExpectedRevision(expectedRevision); err != nil {
		return setSessionHoldInput{}, err
	}

	return setSessionHoldInput{
		ID:               id,
		Held:             held,
		ExpectedRevision: expectedRevision,
	}, nil
}

func pruneExpiredSessionHolds(holds map[string]time.Time, now time.Time) map[string]time.Time {
	active := make(map[string]time.Time, len(holds))
	for id, until := range holds {
		if until.After(now) {
			active[id] = until.UTC()
		}
	}
	return active
}

func buildSessionHoldSnapshot(revision uint64, holds map[string]time.Time, now time.Time) sessionHoldSnapshot {
	items := make([]sessionHoldItem, 0, len(holds))
	for id, until := range holds {
		if until.After(now) {
			items = append(items, sessionHoldItem{
				ID:    id,
				Until: until.UTC().Format(time.RFC3339Nano),
			})
		}
	}
	sort.Slice(items, func(i, j int) bool {
		return items[i].ID < items[j].ID
	})
	return sessionHoldSnapshot{
		Revision: strconv.FormatUint(revision, 10),
		Items:    items,
	}
}

func (s *NativeService) loadSessionHoldStateLocked(ctx context.Context, key string) (sessionHoldState, error) {
	state := sessionHoldState{
		Revision: 0,
		Holds:    make(map[string]time.Time),
	}
	if s == nil || s.db == nil {
		return state, &NativeError{Code: "HOLD_STORAGE_ERROR", Status: http.StatusServiceUnavailable, Message: "会话接管存储不可用"}
	}
	if ctx == nil {
		ctx = context.Background()
	}
	var raw string
	err := s.db.QueryRowContext(ctx, `SELECT data FROM native_state WHERE key=?`, key).Scan(&raw)
	if errors.Is(err, sql.ErrNoRows) {
		return state, nil
	}
	if err != nil {
		return state, &NativeError{Code: "HOLD_STORAGE_ERROR", Status: http.StatusServiceUnavailable, Message: "读取会话接管状态失败"}
	}
	trimmed := strings.TrimSpace(raw)
	if !strings.HasPrefix(trimmed, "{") {
		return state, &NativeError{Code: "HOLD_STORAGE_ERROR", Status: http.StatusInternalServerError, Message: "会话接管状态存储数据损坏"}
	}
	var persisted persistedSessionHolds
	if err := json.Unmarshal([]byte(trimmed), &persisted); err != nil || persisted.Holds == nil || persisted.Revision == 0 || persisted.Revision == ^uint64(0) || len(persisted.Holds) > maxActiveSessionHolds {
		return state, &NativeError{Code: "HOLD_STORAGE_ERROR", Status: http.StatusInternalServerError, Message: "会话接管状态存储数据无法解析"}
	}
	state.Revision = persisted.Revision
	for id, rawUntil := range persisted.Holds {
		if err := validateSessionHoldID(id); err != nil {
			return state, &NativeError{Code: "HOLD_STORAGE_ERROR", Status: http.StatusInternalServerError, Message: "会话接管状态包含无效会话 ID"}
		}
		until, err := time.Parse(time.RFC3339Nano, rawUntil)
		if err != nil {
			return state, &NativeError{Code: "HOLD_STORAGE_ERROR", Status: http.StatusInternalServerError, Message: "会话接管状态包含无效到期时间"}
		}
		state.Holds[id] = until.UTC()
	}
	return state, nil
}

func (s *NativeService) storeSessionHoldStateLocked(ctx context.Context, key string, state sessionHoldState) error {
	if s == nil || s.db == nil {
		return &NativeError{Code: "HOLD_STORAGE_ERROR", Status: http.StatusServiceUnavailable, Message: "会话接管存储不可用"}
	}
	if ctx == nil {
		ctx = context.Background()
	}
	persisted := persistedSessionHolds{
		Revision: state.Revision,
		Holds:    make(map[string]string, len(state.Holds)),
	}
	for id, until := range state.Holds {
		persisted.Holds[id] = until.UTC().Format(time.RFC3339Nano)
	}
	data, err := json.Marshal(persisted)
	if err != nil {
		return &NativeError{Code: "HOLD_STORAGE_ERROR", Status: http.StatusInternalServerError, Message: "序列化会话接管状态失败"}
	}
	if _, err := s.db.ExecContext(ctx, `INSERT INTO native_state(key,data) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET data=excluded.data`, key, string(data)); err != nil {
		return &NativeError{Code: "HOLD_STORAGE_ERROR", Status: http.StatusServiceUnavailable, Message: "保存会话接管状态失败"}
	}
	return nil
}

func (s *NativeService) sessionHolds(ctx context.Context) (sessionHoldSnapshot, error) {
	if s == nil || s.db == nil {
		return sessionHoldSnapshot{}, &NativeError{Code: "HOLD_STORAGE_ERROR", Status: http.StatusServiceUnavailable, Message: "会话接管存储不可用"}
	}
	key := sessionHoldsStateKey(sessionHoldScopeID(s))

	s.sessionHoldMu.Lock()
	state, err := s.loadSessionHoldStateLocked(ctx, key)
	now := sessionHoldNow().UTC()
	s.sessionHoldMu.Unlock()
	if err != nil {
		return sessionHoldSnapshot{}, err
	}
	return buildSessionHoldSnapshot(state.Revision, state.Holds, now), nil
}

func (s *NativeService) setSessionHold(ctx context.Context, input map[string]any) (sessionHoldSnapshot, error) {
	req, err := parseSetSessionHoldInput(input)
	if err != nil {
		return sessionHoldSnapshot{}, err
	}
	if s == nil || s.db == nil {
		return sessionHoldSnapshot{}, &NativeError{Code: "HOLD_STORAGE_ERROR", Status: http.StatusServiceUnavailable, Message: "会话接管存储不可用"}
	}
	key := sessionHoldsStateKey(sessionHoldScopeID(s))

	s.sessionHoldMu.Lock()
	state, err := s.loadSessionHoldStateLocked(ctx, key)
	if err != nil {
		s.sessionHoldMu.Unlock()
		return sessionHoldSnapshot{}, err
	}
	currentRev := strconv.FormatUint(state.Revision, 10)
	if req.ExpectedRevision != currentRev {
		s.sessionHoldMu.Unlock()
		return sessionHoldSnapshot{}, &NativeError{Code: "REVISION_CONFLICT", Status: http.StatusConflict, Message: "接管状态版本已变更，请刷新后重试"}
	}

	now := sessionHoldNow().UTC()
	active := pruneExpiredSessionHolds(state.Holds, now)

	if req.Held {
		if s.sessionSending != nil && s.sessionSending[req.ID] > 0 {
			s.sessionHoldMu.Unlock()
			return sessionHoldSnapshot{}, &NativeError{Code: "SESSION_AUTOMATION_IN_FLIGHT", Status: http.StatusConflict, Message: "该会话正在执行自动提交，请稍后重试"}
		}
		if _, exists := active[req.ID]; !exists && len(active) >= maxActiveSessionHolds {
			s.sessionHoldMu.Unlock()
			return sessionHoldSnapshot{}, &NativeError{Code: "HOLD_LIMIT_REACHED", Status: http.StatusConflict, Message: "最多同时接管 64 个有效会话，请先解除部分接管后再试"}
		}
		active[req.ID] = now.Add(sessionHoldDuration)
	} else {
		delete(active, req.ID)
	}

	nextState := sessionHoldState{
		Revision: state.Revision + 1,
		Holds:    active,
	}
	if err := s.storeSessionHoldStateLocked(ctx, key, nextState); err != nil {
		s.sessionHoldMu.Unlock()
		return sessionHoldSnapshot{}, err
	}
	snapshot := buildSessionHoldSnapshot(nextState.Revision, nextState.Holds, now)
	s.sessionHoldMu.Unlock()

	sessionHoldNotify(s)
	return snapshot, nil
}

func (s *NativeService) beginSessionAutomation(ctx context.Context, id string) (release func(), err error) {
	if err := validateSessionHoldID(id); err != nil {
		return nil, err
	}
	if s == nil || s.db == nil {
		return nil, &NativeError{Code: "HOLD_STORAGE_ERROR", Status: http.StatusServiceUnavailable, Message: "会话接管存储不可用，已拒绝自动提交"}
	}
	key := sessionHoldsStateKey(sessionHoldScopeID(s))

	s.sessionHoldMu.Lock()
	state, loadErr := s.loadSessionHoldStateLocked(ctx, key)
	if loadErr != nil {
		s.sessionHoldMu.Unlock()
		status := http.StatusServiceUnavailable
		var ne *NativeError
		if errors.As(loadErr, &ne) && ne.Status != 0 {
			status = ne.Status
		}
		return nil, &NativeError{Code: "HOLD_STORAGE_ERROR", Status: status, Message: "会话接管状态异常，已拒绝自动提交"}
	}
	now := sessionHoldNow().UTC()
	if until, ok := state.Holds[id]; ok && until.After(now) {
		s.sessionHoldMu.Unlock()
		return nil, &NativeError{Code: "SESSION_HELD", Status: http.StatusConflict, Message: "该会话处于手动接管中，已暂停自动提交"}
	}
	if s.sessionSending == nil {
		s.sessionSending = make(map[string]int)
	}
	s.sessionSending[id]++
	s.sessionHoldMu.Unlock()

	var once sync.Once
	return func() {
		once.Do(func() {
			s.sessionHoldMu.Lock()
			if s.sessionSending != nil {
				if n := s.sessionSending[id]; n <= 1 {
					delete(s.sessionSending, id)
				} else {
					s.sessionSending[id] = n - 1
				}
			}
			s.sessionHoldMu.Unlock()
		})
	}, nil
}

func (s *NativeService) sessionAutomationHeld(ctx context.Context, id string) bool {
	if s == nil || s.db == nil || validateSessionHoldID(id) != nil {
		return true
	}
	key := sessionHoldsStateKey(sessionHoldScopeID(s))

	s.sessionHoldMu.Lock()
	state, err := s.loadSessionHoldStateLocked(ctx, key)
	now := sessionHoldNow().UTC()
	s.sessionHoldMu.Unlock()
	if err != nil {
		return true
	}
	until, ok := state.Holds[id]
	return ok && until.After(now)
}
