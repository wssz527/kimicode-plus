package desktop

import (
	"context"
	"database/sql"
	"database/sql/driver"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

type memNativeStateStore struct {
	mu       sync.Mutex
	data     map[string]string
	readErr  error
	writeErr error
}

func newMemNativeStateStore() *memNativeStateStore {
	return &memNativeStateStore{
		data: make(map[string]string),
	}
}

func (m *memNativeStateStore) setRaw(key, val string) {
	m.mu.Lock()
	m.data[key] = val
	m.mu.Unlock()
}

func (m *memNativeStateStore) raw(key string) (string, bool) {
	m.mu.Lock()
	val, ok := m.data[key]
	m.mu.Unlock()
	return val, ok
}

func (m *memNativeStateStore) setReadErr(err error) {
	m.mu.Lock()
	m.readErr = err
	m.mu.Unlock()
}

func (m *memNativeStateStore) setWriteErr(err error) {
	m.mu.Lock()
	m.writeErr = err
	m.mu.Unlock()
}

func (m *memNativeStateStore) Connect(context.Context) (driver.Conn, error) {
	return &memNativeStateConn{store: m}, nil
}

func (m *memNativeStateStore) Driver() driver.Driver {
	return memNativeStateDriver{store: m}
}

type memNativeStateDriver struct {
	store *memNativeStateStore
}

func (d memNativeStateDriver) Open(string) (driver.Conn, error) {
	return &memNativeStateConn{store: d.store}, nil
}

type memNativeStateConn struct {
	store *memNativeStateStore
}

func (c *memNativeStateConn) Prepare(string) (driver.Stmt, error) {
	return nil, errors.New("prepare not supported in synthetic test driver")
}

func (c *memNativeStateConn) Close() error {
	return nil
}

func (c *memNativeStateConn) Begin() (driver.Tx, error) {
	return memNativeStateTx{}, nil
}

func (c *memNativeStateConn) QueryContext(ctx context.Context, query string, args []driver.NamedValue) (driver.Rows, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	c.store.mu.Lock()
	defer c.store.mu.Unlock()
	if c.store.readErr != nil {
		return nil, c.store.readErr
	}
	upper := strings.ToUpper(strings.TrimSpace(query))
	if !strings.Contains(upper, "FROM NATIVE_STATE") || len(args) != 1 {
		return nil, fmt.Errorf("unexpected query: %s", query)
	}
	key, ok := args[0].Value.(string)
	if !ok {
		return nil, errors.New("expected string key argument")
	}
	val, exists := c.store.data[key]
	if !exists {
		return &memNativeStateRows{}, nil
	}
	return &memNativeStateRows{rows: []string{val}}, nil
}

func (c *memNativeStateConn) ExecContext(ctx context.Context, query string, args []driver.NamedValue) (driver.Result, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	c.store.mu.Lock()
	defer c.store.mu.Unlock()
	if c.store.writeErr != nil {
		return nil, c.store.writeErr
	}
	upper := strings.ToUpper(strings.TrimSpace(query))
	if !strings.Contains(upper, "INSERT INTO NATIVE_STATE") || len(args) != 2 {
		return nil, fmt.Errorf("unexpected exec: %s", query)
	}
	key, ok1 := args[0].Value.(string)
	val, ok2 := args[1].Value.(string)
	if !ok1 || !ok2 {
		return nil, errors.New("expected string key/data arguments")
	}
	c.store.data[key] = val
	return driver.RowsAffected(1), nil
}

type memNativeStateTx struct{}

func (memNativeStateTx) Commit() error   { return nil }
func (memNativeStateTx) Rollback() error { return nil }

type memNativeStateRows struct {
	rows []string
	idx  int
}

func (r *memNativeStateRows) Columns() []string { return []string{"data"} }
func (r *memNativeStateRows) Close() error      { return nil }
func (r *memNativeStateRows) Next(dest []driver.Value) error {
	if r.idx >= len(r.rows) {
		return io.EOF
	}
	dest[0] = r.rows[r.idx]
	r.idx++
	return nil
}

type sessionHoldTestEnv struct {
	svc         *NativeService
	store       *memNativeStateStore
	clockMu     sync.Mutex
	now         time.Time
	scopeMu     sync.Mutex
	scope       string
	notifyCount atomic.Int64
}

func newSessionHoldTestEnv(t *testing.T, scope string, start time.Time) *sessionHoldTestEnv {
	t.Helper()
	store := newMemNativeStateStore()
	db := sql.OpenDB(store)
	t.Cleanup(func() { _ = db.Close() })

	env := &sessionHoldTestEnv{
		svc:   &NativeService{db: db},
		store: store,
		now:   start.UTC(),
		scope: scope,
	}

	prevNow := sessionHoldNow
	prevScope := sessionHoldScopeID
	prevNotify := sessionHoldNotify

	sessionHoldNow = func() time.Time {
		env.clockMu.Lock()
		defer env.clockMu.Unlock()
		return env.now
	}
	sessionHoldScopeID = func(*NativeService) string {
		env.scopeMu.Lock()
		defer env.scopeMu.Unlock()
		return env.scope
	}
	sessionHoldNotify = func(*NativeService) { env.notifyCount.Add(1) }

	t.Cleanup(func() {
		sessionHoldNow = prevNow
		sessionHoldScopeID = prevScope
		sessionHoldNotify = prevNotify
	})

	return env
}

func (e *sessionHoldTestEnv) advance(d time.Duration) {
	e.clockMu.Lock()
	e.now = e.now.Add(d)
	e.clockMu.Unlock()
}

func (e *sessionHoldTestEnv) setScope(scope string) {
	e.scopeMu.Lock()
	e.scope = scope
	e.scopeMu.Unlock()
}

func assertNativeError(t *testing.T, err error, wantStatus int, wantCode string) *NativeError {
	t.Helper()
	if err == nil {
		t.Fatalf("expected NativeError(status=%d, code=%s), got nil", wantStatus, wantCode)
	}
	var ne *NativeError
	if !errors.As(err, &ne) {
		t.Fatalf("expected *NativeError, got %T: %v", err, err)
	}
	if ne.Status != wantStatus {
		t.Fatalf("status = %d, want %d (code=%s, msg=%q)", ne.Status, wantStatus, ne.Code, ne.Message)
	}
	if wantCode != "" && ne.Code != wantCode {
		t.Fatalf("code = %q, want %q (status=%d, msg=%q)", ne.Code, wantCode, ne.Status, ne.Message)
	}
	return ne
}

func TestSessionHoldLifecycleAndExpiry(t *testing.T) {
	start := time.Date(2026, 6, 1, 10, 0, 0, 0, time.UTC)
	env := newSessionHoldTestEnv(t, "/synthetic/scope-a", start)
	env.store.setRaw("automation", `{"keepAlive":{"enabled":false,"minutes":25}}`)
	ctx := context.Background()

	snap, err := env.svc.sessionHolds(ctx)
	if err != nil {
		t.Fatalf("sessionHolds initial failed: %v", err)
	}
	if snap.Revision != "0" || snap.Items == nil || len(snap.Items) != 0 {
		t.Fatalf("unexpected initial snapshot: %+v", snap)
	}
	encoded, err := json.Marshal(snap)
	if err != nil {
		t.Fatalf("marshal initial snapshot: %v", err)
	}
	if string(encoded) != `{"revision":"0","items":[]}` {
		t.Fatalf("initial json = %s, want empty items array", string(encoded))
	}

	// Set hold on sess-b then sess-a; verify sorted items, 1h expiry, and notification.
	snap, err = env.svc.setSessionHold(ctx, map[string]any{
		"id":               "sess-b",
		"held":             true,
		"expectedRevision": "0",
	})
	if err != nil {
		t.Fatalf("setSessionHold sess-b failed: %v", err)
	}
	if snap.Revision != "1" || len(snap.Items) != 1 || snap.Items[0].ID != "sess-b" {
		t.Fatalf("unexpected snapshot after sess-b: %+v", snap)
	}
	untilB, err := time.Parse(time.RFC3339Nano, snap.Items[0].Until)
	if err != nil || !untilB.Equal(start.Add(time.Hour)) {
		t.Fatalf("sess-b until = %q, want %s", snap.Items[0].Until, start.Add(time.Hour).Format(time.RFC3339Nano))
	}
	if env.notifyCount.Load() != 1 {
		t.Fatalf("notifyCount = %d, want 1", env.notifyCount.Load())
	}

	env.advance(10 * time.Minute)
	snap, err = env.svc.setSessionHold(ctx, map[string]any{
		"id":               "sess-a",
		"held":             true,
		"expectedRevision": "1",
	})
	if err != nil {
		t.Fatalf("setSessionHold sess-a failed: %v", err)
	}
	if snap.Revision != "2" || len(snap.Items) != 2 || snap.Items[0].ID != "sess-a" || snap.Items[1].ID != "sess-b" {
		t.Fatalf("unexpected sorted snapshot: %+v", snap)
	}
	if !env.svc.sessionAutomationHeld(ctx, "sess-b") || !env.svc.sessionAutomationHeld(ctx, "sess-a") {
		t.Fatalf("expected sess-a and sess-b to be held")
	}
	if env.svc.sessionAutomationHeld(ctx, "sess-other") {
		t.Fatalf("expected sess-other not held")
	}

	// Held session rejects beginSessionAutomation.
	rel, err := env.svc.beginSessionAutomation(ctx, "sess-b")
	if rel != nil {
		t.Fatalf("expected nil release when held")
	}
	assertNativeError(t, err, http.StatusConflict, "SESSION_HELD")

	// Advance to exact 1h from sess-b creation: sess-b expires, sess-a remains active.
	env.advance(50 * time.Minute)
	if env.svc.sessionAutomationHeld(ctx, "sess-b") {
		t.Fatalf("expected sess-b expired at exact 1h boundary")
	}
	if !env.svc.sessionAutomationHeld(ctx, "sess-a") {
		t.Fatalf("expected sess-a still active")
	}
	snap, err = env.svc.sessionHolds(ctx)
	if err != nil {
		t.Fatalf("sessionHolds after expiry failed: %v", err)
	}
	if snap.Revision != "2" || len(snap.Items) != 1 || snap.Items[0].ID != "sess-a" {
		t.Fatalf("unexpected snapshot after sess-b expiry: %+v", snap)
	}

	// Expired session allows beginSessionAutomation again.
	rel, err = env.svc.beginSessionAutomation(ctx, "sess-b")
	if err != nil || rel == nil {
		t.Fatalf("expected expired sess-b to allow automation, err=%v", err)
	}
	rel()

	// Release sess-a explicitly.
	snap, err = env.svc.setSessionHold(ctx, map[string]any{
		"id":               "sess-a",
		"held":             false,
		"expectedRevision": "2",
	})
	if err != nil {
		t.Fatalf("release sess-a failed: %v", err)
	}
	if snap.Revision != "3" || len(snap.Items) != 0 {
		t.Fatalf("unexpected snapshot after release: %+v", snap)
	}
	if env.svc.sessionAutomationHeld(ctx, "sess-a") {
		t.Fatalf("expected sess-a unheld after release")
	}

	// Unrelated native_state keys remain untouched.
	if raw, ok := env.store.raw("automation"); !ok || raw != `{"keepAlive":{"enabled":false,"minutes":25}}` {
		t.Fatalf("unrelated native_state key modified: ok=%v raw=%q", ok, raw)
	}
}

func TestSessionHoldRevisionConflictAndValidation(t *testing.T) {
	start := time.Date(2026, 6, 1, 10, 0, 0, 0, time.UTC)
	env := newSessionHoldTestEnv(t, "/synthetic/validation", start)
	ctx := context.Background()

	badInputs := []struct {
		name  string
		input map[string]any
	}{
		{"nil input", nil},
		{"empty map", map[string]any{}},
		{"missing id", map[string]any{"held": true, "expectedRevision": "0"}},
		{"empty id", map[string]any{"id": "", "held": true, "expectedRevision": "0"}},
		{"whitespace id", map[string]any{"id": "   ", "held": true, "expectedRevision": "0"}},
		{"padded id", map[string]any{"id": " sess-1 ", "held": true, "expectedRevision": "0"}},
		{"overlong id", map[string]any{"id": strings.Repeat("a", maxSessionHoldIDLength+1), "held": true, "expectedRevision": "0"}},
		{"control char newline", map[string]any{"id": "sess\n1", "held": true, "expectedRevision": "0"}},
		{"control char nul", map[string]any{"id": "sess\x001", "held": true, "expectedRevision": "0"}},
		{"control char del", map[string]any{"id": "sess\x7f1", "held": true, "expectedRevision": "0"}},
		{"invalid utf8 id", map[string]any{"id": string([]byte{0xff, 0xfe}), "held": true, "expectedRevision": "0"}},
		{"non-string id", map[string]any{"id": 42, "held": true, "expectedRevision": "0"}},
		{"missing held", map[string]any{"id": "sess-1", "expectedRevision": "0"}},
		{"non-bool held", map[string]any{"id": "sess-1", "held": "true", "expectedRevision": "0"}},
		{"missing expectedRevision", map[string]any{"id": "sess-1", "held": true}},
		{"empty expectedRevision", map[string]any{"id": "sess-1", "held": true, "expectedRevision": ""}},
		{"whitespace expectedRevision", map[string]any{"id": "sess-1", "held": true, "expectedRevision": "   "}},
		{"non-string expectedRevision", map[string]any{"id": "sess-1", "held": true, "expectedRevision": 0}},
		{"control char expectedRevision", map[string]any{"id": "sess-1", "held": true, "expectedRevision": "0\t"}},
		{"arbitrary duration field", map[string]any{"id": "sess-1", "held": true, "expectedRevision": "0", "duration": 7200}},
		{"arbitrary until field", map[string]any{"id": "sess-1", "held": true, "expectedRevision": "0", "until": "2099-01-01T00:00:00Z"}},
		{"extra nil field", map[string]any{"id": "sess-1", "held": true, "expectedRevision": "0", "force": nil}},
	}

	for _, tc := range badInputs {
		t.Run(tc.name, func(t *testing.T) {
			_, err := env.svc.setSessionHold(ctx, tc.input)
			assertNativeError(t, err, http.StatusBadRequest, "INVALID_ARGUMENT")
		})
	}
	if env.notifyCount.Load() != 0 {
		t.Fatalf("notifyCount = %d, want 0 after validation errors", env.notifyCount.Load())
	}

	// Wildcard revision cannot bypass version check.
	_, err := env.svc.setSessionHold(ctx, map[string]any{
		"id":               "sess-1",
		"held":             true,
		"expectedRevision": "*",
	})
	assertNativeError(t, err, http.StatusConflict, "REVISION_CONFLICT")

	// Advance revision to 1, then stale "0" must fail with 409 without side effects.
	if _, err := env.svc.setSessionHold(ctx, map[string]any{
		"id":               "sess-1",
		"held":             true,
		"expectedRevision": "0",
	}); err != nil {
		t.Fatalf("valid setSessionHold failed: %v", err)
	}
	_, err = env.svc.setSessionHold(ctx, map[string]any{
		"id":               "sess-2",
		"held":             true,
		"expectedRevision": "0",
	})
	assertNativeError(t, err, http.StatusConflict, "REVISION_CONFLICT")
	if env.notifyCount.Load() != 1 {
		t.Fatalf("notifyCount = %d, want 1", env.notifyCount.Load())
	}
	if env.svc.sessionAutomationHeld(ctx, "sess-2") {
		t.Fatalf("stale write must not mutate state")
	}
}

func TestSessionHoldInFlightSendGuard(t *testing.T) {
	start := time.Date(2026, 6, 1, 10, 0, 0, 0, time.UTC)
	env := newSessionHoldTestEnv(t, "/synthetic/inflight", start)
	ctx := context.Background()

	rel1, err := env.svc.beginSessionAutomation(ctx, "sess-busy")
	if err != nil {
		t.Fatalf("beginSessionAutomation #1 failed: %v", err)
	}

	// Lock must not be held while network submission is in progress.
	if !env.svc.sessionHoldMu.TryLock() {
		t.Fatalf("sessionHoldMu must not stay locked after beginSessionAutomation")
	}
	env.svc.sessionHoldMu.Unlock()

	rel2, err := env.svc.beginSessionAutomation(ctx, "sess-busy")
	if err != nil {
		t.Fatalf("beginSessionAutomation #2 failed: %v", err)
	}

	// Hold must be rejected while submission is in flight, advising retry later.
	_, err = env.svc.setSessionHold(ctx, map[string]any{
		"id":               "sess-busy",
		"held":             true,
		"expectedRevision": "0",
	})
	ne := assertNativeError(t, err, http.StatusConflict, "SESSION_AUTOMATION_IN_FLIGHT")
	if !strings.Contains(ne.Message, "稍后重试") {
		t.Fatalf("expected retry-later guidance in message, got %q", ne.Message)
	}
	if env.notifyCount.Load() != 0 {
		t.Fatalf("notifyCount = %d, want 0", env.notifyCount.Load())
	}

	// Calling rel1 multiple times must be idempotent and leave rel2 active.
	rel1()
	rel1()
	rel1()

	_, err = env.svc.setSessionHold(ctx, map[string]any{
		"id":               "sess-busy",
		"held":             true,
		"expectedRevision": "0",
	})
	assertNativeError(t, err, http.StatusConflict, "SESSION_AUTOMATION_IN_FLIGHT")

	// Releasing rel2 (idempotently) allows hold to succeed and cleans up map entry.
	rel2()
	rel2()

	env.svc.sessionHoldMu.Lock()
	_, stillPresent := env.svc.sessionSending["sess-busy"]
	env.svc.sessionHoldMu.Unlock()
	if stillPresent {
		t.Fatalf("expected sessionSending entry deleted after all releases")
	}

	snap, err := env.svc.setSessionHold(ctx, map[string]any{
		"id":               "sess-busy",
		"held":             true,
		"expectedRevision": "0",
	})
	if err != nil || snap.Revision != "1" {
		t.Fatalf("expected hold to succeed after release, snap=%+v err=%v", snap, err)
	}

	// Subsequent beginSessionAutomation must fail and not touch sessionSending.
	rel3, err := env.svc.beginSessionAutomation(ctx, "sess-busy")
	if rel3 != nil {
		t.Fatalf("expected nil release when held")
	}
	assertNativeError(t, err, http.StatusConflict, "SESSION_HELD")
	env.svc.sessionHoldMu.Lock()
	count := env.svc.sessionSending["sess-busy"]
	env.svc.sessionHoldMu.Unlock()
	if count != 0 {
		t.Fatalf("sessionSending count = %d, want 0", count)
	}
}

func TestSessionHoldMaxLimitNoEviction(t *testing.T) {
	start := time.Date(2026, 6, 1, 10, 0, 0, 0, time.UTC)
	env := newSessionHoldTestEnv(t, "/synthetic/limit", start)
	ctx := context.Background()

	rev := "0"
	// Hold #0 at T0.
	snap, err := env.svc.setSessionHold(ctx, map[string]any{
		"id":               "sess-00",
		"held":             true,
		"expectedRevision": rev,
	})
	if err != nil {
		t.Fatalf("hold sess-00 failed: %v", err)
	}
	rev = snap.Revision

	// Holds #1..#63 at T0+5m.
	env.advance(5 * time.Minute)
	for i := 1; i < maxActiveSessionHolds; i++ {
		snap, err = env.svc.setSessionHold(ctx, map[string]any{
			"id":               fmt.Sprintf("sess-%02d", i),
			"held":             true,
			"expectedRevision": rev,
		})
		if err != nil {
			t.Fatalf("hold sess-%02d failed: %v", i, err)
		}
		rev = snap.Revision
	}
	if len(snap.Items) != maxActiveSessionHolds {
		t.Fatalf("active count = %d, want %d", len(snap.Items), maxActiveSessionHolds)
	}

	// 65th distinct active hold must fail without silent eviction.
	prevNotifies := env.notifyCount.Load()
	_, err = env.svc.setSessionHold(ctx, map[string]any{
		"id":               "sess-64",
		"held":             true,
		"expectedRevision": rev,
	})
	assertNativeError(t, err, http.StatusConflict, "HOLD_LIMIT_REACHED")
	if env.notifyCount.Load() != prevNotifies {
		t.Fatalf("notifyCount changed on limit error")
	}
	if env.svc.sessionAutomationHeld(ctx, "sess-64") {
		t.Fatalf("sess-64 must not be held")
	}
	if !env.svc.sessionAutomationHeld(ctx, "sess-00") {
		t.Fatalf("sess-00 must not be silently evicted")
	}

	// Refreshing an existing held session while at capacity must succeed.
	snap, err = env.svc.setSessionHold(ctx, map[string]any{
		"id":               "sess-01",
		"held":             true,
		"expectedRevision": rev,
	})
	if err != nil || len(snap.Items) != maxActiveSessionHolds {
		t.Fatalf("refresh existing hold at capacity failed: snap=%+v err=%v", snap, err)
	}
	rev = snap.Revision

	// Once sess-00 expires at T0+1h, adding sess-64 must succeed.
	env.advance(55 * time.Minute)
	snap, err = env.svc.setSessionHold(ctx, map[string]any{
		"id":               "sess-64",
		"held":             true,
		"expectedRevision": rev,
	})
	if err != nil {
		t.Fatalf("expected sess-64 to succeed after sess-00 expired, err=%v", err)
	}
	if len(snap.Items) != maxActiveSessionHolds {
		t.Fatalf("active count = %d, want %d", len(snap.Items), maxActiveSessionHolds)
	}
	if env.svc.sessionAutomationHeld(ctx, "sess-00") || !env.svc.sessionAutomationHeld(ctx, "sess-64") {
		t.Fatalf("unexpected hold status after expiry slot reuse")
	}
}

func TestSessionHoldScopeIsolation(t *testing.T) {
	start := time.Date(2026, 6, 1, 10, 0, 0, 0, time.UTC)
	env := newSessionHoldTestEnv(t, "/synthetic/scope-a", start)
	ctx := context.Background()

	if _, err := env.svc.setSessionHold(ctx, map[string]any{
		"id":               "shared-id",
		"held":             true,
		"expectedRevision": "0",
	}); err != nil {
		t.Fatalf("scope-a hold failed: %v", err)
	}

	env.setScope("/synthetic/scope-b::profile2")
	snap, err := env.svc.sessionHolds(ctx)
	if err != nil {
		t.Fatalf("scope-b sessionHolds failed: %v", err)
	}
	if snap.Revision != "0" || len(snap.Items) != 0 {
		t.Fatalf("scope-b should start isolated and empty: %+v", snap)
	}
	if env.svc.sessionAutomationHeld(ctx, "shared-id") {
		t.Fatalf("scope-a hold must not bleed into scope-b")
	}

	if _, err := env.svc.setSessionHold(ctx, map[string]any{
		"id":               "shared-id",
		"held":             true,
		"expectedRevision": "0",
	}); err != nil {
		t.Fatalf("scope-b hold failed: %v", err)
	}

	if _, ok := env.store.raw("session_holds:/synthetic/scope-a"); !ok {
		t.Fatalf("expected scope-a persisted key")
	}
	if _, ok := env.store.raw("session_holds:/synthetic/scope-b::profile2"); !ok {
		t.Fatalf("expected scope-b persisted key")
	}
}

func TestSessionHoldStorageFailureFailsClosed(t *testing.T) {
	start := time.Date(2026, 6, 1, 10, 0, 0, 0, time.UTC)
	env := newSessionHoldTestEnv(t, "/synthetic/storage-err", start)
	ctx := context.Background()

	// 1. DB read failure -> fail closed.
	env.store.setReadErr(errors.New("disk io error"))
	if _, err := env.svc.sessionHolds(ctx); err == nil {
		t.Fatalf("expected sessionHolds read error")
	}
	if _, err := env.svc.setSessionHold(ctx, map[string]any{
		"id":               "sess-1",
		"held":             true,
		"expectedRevision": "0",
	}); err == nil {
		t.Fatalf("expected setSessionHold read error")
	}
	rel, err := env.svc.beginSessionAutomation(ctx, "sess-1")
	if rel != nil {
		t.Fatalf("expected nil release on storage error")
	}
	assertNativeError(t, err, http.StatusServiceUnavailable, "HOLD_STORAGE_ERROR")
	if !env.svc.sessionAutomationHeld(ctx, "sess-1") {
		t.Fatalf("sessionAutomationHeld must fail closed (true) on read error")
	}
	env.store.setReadErr(nil)

	// 2. DB write failure -> no notify, no partial state.
	env.store.setWriteErr(errors.New("readonly db"))
	_, err = env.svc.setSessionHold(ctx, map[string]any{
		"id":               "sess-1",
		"held":             true,
		"expectedRevision": "0",
	})
	assertNativeError(t, err, http.StatusServiceUnavailable, "HOLD_STORAGE_ERROR")
	if env.notifyCount.Load() != 0 {
		t.Fatalf("notifyCount = %d, want 0 on write failure", env.notifyCount.Load())
	}
	env.store.setWriteErr(nil)

	// 3. Corrupted persisted payloads -> fail closed.
	corruptPayloads := []string{
		"",
		"null",
		"{not-json",
		`{"revision":1,"holds":{"sess-1":"not-a-timestamp"}}`,
		`{"revision":1,"holds":{"":"2026-06-01T11:00:00Z"}}`,
	}
	for _, bad := range corruptPayloads {
		env.store.setRaw("session_holds:/synthetic/storage-err", bad)
		if !env.svc.sessionAutomationHeld(ctx, "sess-1") {
			t.Fatalf("sessionAutomationHeld must fail closed for corrupt payload %q", bad)
		}
		rel, err := env.svc.beginSessionAutomation(ctx, "sess-1")
		if rel != nil {
			t.Fatalf("expected nil release for corrupt payload %q", bad)
		}
		assertNativeError(t, err, http.StatusInternalServerError, "HOLD_STORAGE_ERROR")
	}

	// 4. Canceled context -> fail closed.
	env.store.setRaw("session_holds:/synthetic/storage-err", `{"revision":1,"holds":{}}`)
	canceledCtx, cancel := context.WithCancel(ctx)
	cancel()
	if !env.svc.sessionAutomationHeld(canceledCtx, "sess-1") {
		t.Fatalf("sessionAutomationHeld must fail closed on canceled context")
	}
	if rel, err := env.svc.beginSessionAutomation(canceledCtx, "sess-1"); err == nil || rel != nil {
		t.Fatalf("beginSessionAutomation must fail on canceled context")
	}

	// 5. Nil DB -> fail closed.
	nilDBSvc := &NativeService{}
	if !nilDBSvc.sessionAutomationHeld(ctx, "sess-1") {
		t.Fatalf("nil db must fail closed")
	}
	if rel, err := nilDBSvc.beginSessionAutomation(ctx, "sess-1"); err == nil || rel != nil {
		t.Fatalf("nil db beginSessionAutomation must fail")
	}
}

func TestSessionHoldNotifiesAfterUnlock(t *testing.T) {
	env := newSessionHoldTestEnv(t, "/synthetic/notify", time.Date(2026, 6, 1, 10, 0, 0, 0, time.UTC))
	// TryLock can only prove the caller released the mutex when no other writer is competing.
	var notified []string
	sessionHoldNotify = func(s *NativeService) {
		if !s.sessionHoldMu.TryLock() {
			t.Fatal("sessionHoldMu must be released before notifying")
		}
		s.sessionHoldMu.Unlock()
		snap, err := s.sessionHolds(t.Context())
		if err != nil {
			t.Fatalf("read back during notification: %v", err)
		}
		notified = append(notified, snap.Revision)
	}
	for i, held := range []bool{true, false} {
		_, err := env.svc.setSessionHold(t.Context(), map[string]any{
			"id": "sess-notify", "held": held, "expectedRevision": fmt.Sprint(i),
		})
		if err != nil {
			t.Fatal(err)
		}
	}
	if len(notified) != 2 || notified[0] != "1" || notified[1] != "2" {
		t.Fatalf("notified revisions = %v, want [1 2]", notified)
	}
}

func TestSessionHoldConcurrentOptimisticLockAndGuard(t *testing.T) {
	start := time.Date(2026, 6, 1, 10, 0, 0, 0, time.UTC)
	env := newSessionHoldTestEnv(t, "/synthetic/race", start)
	ctx := context.Background()

	// Concurrent setSessionHold with same expectedRevision: exactly 1 succeeds.
	const workers = 8
	var wg sync.WaitGroup
	var succeeded atomic.Int64
	var conflicts atomic.Int64
	wg.Add(workers)
	for i := 0; i < workers; i++ {
		id := fmt.Sprintf("sess-%d", i)
		go func() {
			defer wg.Done()
			_, err := env.svc.setSessionHold(ctx, map[string]any{
				"id":               id,
				"held":             true,
				"expectedRevision": "0",
			})
			if err == nil {
				succeeded.Add(1)
				return
			}
			var ne *NativeError
			if errors.As(err, &ne) && ne.Status == http.StatusConflict && ne.Code == "REVISION_CONFLICT" {
				conflicts.Add(1)
			} else {
				t.Errorf("unexpected concurrent error: %v", err)
			}
		}()
	}
	wg.Wait()

	if succeeded.Load() != 1 || conflicts.Load() != workers-1 {
		t.Fatalf("succeeded=%d conflicts=%d, want 1 and %d", succeeded.Load(), conflicts.Load(), workers-1)
	}
	snap, err := env.svc.sessionHolds(ctx)
	if err != nil || snap.Revision != "1" || len(snap.Items) != 1 {
		t.Fatalf("unexpected snapshot after race: snap=%+v err=%v", snap, err)
	}

	// Concurrent beginSessionAutomation vs setSessionHold on same session: mutual exclusion.
	var beginOK atomic.Int64
	var holdOK atomic.Int64
	var wg2 sync.WaitGroup
	wg2.Add(2)
	go func() {
		defer wg2.Done()
		rel, err := env.svc.beginSessionAutomation(ctx, "sess-contend")
		if err == nil {
			beginOK.Add(1)
			// While begin is active, hold must not be active for sess-contend.
			if env.svc.sessionAutomationHeld(ctx, "sess-contend") {
				t.Errorf("sess-contend became held while automation send was in flight")
			}
			rel()
		} else {
			var ne *NativeError
			if !errors.As(err, &ne) || ne.Status != http.StatusConflict || ne.Code != "SESSION_HELD" {
				t.Errorf("unexpected begin error under contention: %v", err)
			}
		}
	}()
	go func() {
		defer wg2.Done()
		_, err := env.svc.setSessionHold(ctx, map[string]any{
			"id":               "sess-contend",
			"held":             true,
			"expectedRevision": "1",
		})
		if err == nil {
			holdOK.Add(1)
		} else {
			var ne *NativeError
			if !errors.As(err, &ne) || ne.Status != http.StatusConflict || ne.Code != "SESSION_AUTOMATION_IN_FLIGHT" {
				t.Errorf("unexpected hold error under contention: %v", err)
			}
		}
	}()
	wg2.Wait()

	if beginOK.Load() == 0 && holdOK.Load() == 0 {
		t.Fatalf("expected at least one of begin or hold to succeed")
	}
	if got, want := env.notifyCount.Load(), succeeded.Load()+holdOK.Load(); got != want {
		t.Fatalf("got %d notifications for %d committed changes", got, want)
	}
}
