package desktop

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/coder/websocket"
)

type fakeEventConn struct {
	incoming   chan []byte
	closed     chan struct{}
	closeOnce  sync.Once
	closeCount atomic.Int32
	pingCount  atomic.Int32
	reading    atomic.Int32
	readReady  chan struct{}
	readOnce   sync.Once
	pingFn     func(ctx context.Context, readActive bool) error
}

func newFakeEventConn(pingFn func(ctx context.Context, readActive bool) error) *fakeEventConn {
	return &fakeEventConn{
		incoming:  make(chan []byte, 16),
		closed:    make(chan struct{}),
		readReady: make(chan struct{}),
		pingFn:    pingFn,
	}
}

func (c *fakeEventConn) readFrame(ctx context.Context) ([]byte, error) {
	c.reading.Add(1)
	defer c.reading.Add(-1)
	c.readOnce.Do(func() { close(c.readReady) })
	select {
	case <-c.closed:
		return nil, errors.New("connection closed")
	case <-ctx.Done():
		return nil, ctx.Err()
	default:
	}
	select {
	case <-c.closed:
		return nil, errors.New("connection closed")
	case <-ctx.Done():
		return nil, ctx.Err()
	case data := <-c.incoming:
		return data, nil
	}
}

func (c *fakeEventConn) Ping(ctx context.Context) error {
	c.pingCount.Add(1)
	if c.pingFn != nil {
		return c.pingFn(ctx, c.reading.Load() > 0)
	}
	select {
	case <-c.closed:
		return errors.New("connection closed")
	case <-ctx.Done():
		return ctx.Err()
	default:
		return nil
	}
}

func (c *fakeEventConn) CloseNow() error {
	c.closeCount.Add(1)
	c.closeOnce.Do(func() { close(c.closed) })
	return nil
}

func (c *fakeEventConn) push(raw string) {
	c.incoming <- []byte(raw)
}

func TestEventConnIdleHealthyNoReplay(t *testing.T) {
	pingSeen := make(chan bool, 8)
	var conn *fakeEventConn
	conn = newFakeEventConn(func(ctx context.Context, readActive bool) error {
		select {
		case <-conn.readReady:
		case <-ctx.Done():
			return ctx.Err()
		}
		select {
		case pingSeen <- (readActive || conn.reading.Load() > 0):
		default:
		}
		return ctx.Err()
	})

	k := &KAPClient{}
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	var pongCount atomic.Int32
	done := make(chan struct{})
	go func() {
		defer close(done)
		k.runPublishedEventLoop(
			ctx,
			conn.readFrame,
			conn,
			func() bool { return true },
			func() { pongCount.Add(1) },
			1,
			map[string]replayTarget{},
			func(NativeFrame) {},
			10*time.Millisecond,
			50*time.Millisecond,
			15*time.Millisecond,
		)
	}()

	for i := 0; i < 3; i++ {
		select {
		case active := <-pingSeen:
			if !active {
				t.Fatalf("expected Ping #%d to run while Read is active", i+1)
			}
		case <-time.After(time.Second):
			t.Fatalf("timed out waiting for healthy idle ping #%d", i+1)
		}
	}

	select {
	case <-done:
		t.Fatal("healthy idle connection closed unexpectedly")
	default:
	}

	cancel()
	select {
	case <-done:
	case <-time.After(time.Second):
		t.Fatal("event loop did not exit promptly on cancel")
	}

	if got := conn.closeCount.Load(); got != 0 {
		t.Fatalf("expected 0 forced closes on healthy idle connection, got %d", got)
	}
	if got := pongCount.Load(); got != 0 {
		t.Fatalf("expected 0 business pong writes on idle connection, got %d", got)
	}
	if got := conn.pingCount.Load(); got < 3 {
		t.Fatalf("expected at least 3 protocol pings, got %d", got)
	}
}

func TestEventConnPingTimeoutClosesAndWakesRead(t *testing.T) {
	var conn *fakeEventConn
	conn = newFakeEventConn(func(ctx context.Context, readActive bool) error {
		select {
		case <-conn.readReady:
		case <-ctx.Done():
			return ctx.Err()
		}
		if !readActive && conn.reading.Load() == 0 {
			return errors.New("read not active")
		}
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-conn.closed:
			return errors.New("closed")
		}
	})

	k := &KAPClient{}
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()

	var pongCount atomic.Int32
	k.runPublishedEventLoop(
		ctx,
		conn.readFrame,
		conn,
		func() bool { return true },
		func() { pongCount.Add(1) },
		1,
		map[string]replayTarget{},
		func(NativeFrame) {},
		10*time.Millisecond,
		20*time.Millisecond,
		50*time.Millisecond,
	)

	if ctx.Err() != nil {
		t.Fatalf("expected ping timeout to wake Read before parent timeout: %v", ctx.Err())
	}
	if got := conn.pingCount.Load(); got != 1 {
		t.Fatalf("expected exactly 1 ping attempt before closing, got %d", got)
	}
	if got := conn.closeCount.Load(); got != 1 {
		t.Fatalf("expected CloseNow once on ping timeout, got %d", got)
	}
	if got := pongCount.Load(); got != 0 {
		t.Fatalf("expected 0 business pong writes, got %d", got)
	}
}

func TestEventConnReplayAckTimeoutPreservesWatchedAndIgnoresStaleAck(t *testing.T) {
	conn := newFakeEventConn(func(ctx context.Context, readActive bool) error {
		return ctx.Err()
	})

	taskKey := watchedTaskKey{sessionID: "s1", agentID: "main", taskID: "t1"}
	taskSpec := watchedTaskSpec{gen: 2}
	var rejected atomic.Int32
	k := &KAPClient{
		watched: map[string]map[string]uint64{
			"s1": {"main": 1},
		},
		watchedTasks: map[watchedTaskKey]watchedTaskSpec{
			taskKey: taskSpec,
		},
		watchVer: 2,
		onReplayRejected: func(kind, sessionID string, agentIDs []string, taskID string, droppedGens map[string]uint64) {
			rejected.Add(1)
		},
	}

	replayTargets := map[string]replayTarget{
		"resub-1": {
			kind:      "session",
			sessionID: "s1",
			agentIDs:  []string{"main"},
			agentGens: map[string]uint64{"main": 1},
		},
		"retask-2": {
			kind:     "task",
			taskKey:  taskKey,
			taskSpec: taskSpec,
		},
	}

	// Stale/unrelated ACKs must not satisfy or cancel the replay ACK deadline,
	// and partial ACK (only resub-1) must still time out on missing retask-2.
	conn.push(`{"type":"response","request_id":"resub-old","code":0}`)
	conn.push(`{"type":"response","request_id":"resub-old-err","code":4001}`)
	conn.push(`{"type":"response","request_id":"resub-1","code":0}`)

	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()

	k.runPublishedEventLoop(
		ctx,
		conn.readFrame,
		conn,
		func() bool { return true },
		nil,
		1,
		replayTargets,
		func(NativeFrame) {},
		10*time.Millisecond,
		50*time.Millisecond,
		45*time.Millisecond,
	)

	if ctx.Err() != nil {
		t.Fatalf("expected missing replay ACK to close conn before parent timeout: %v", ctx.Err())
	}
	if got := conn.closeCount.Load(); got != 1 {
		t.Fatalf("expected CloseNow once on replay ACK timeout, got %d", got)
	}
	if got := k.watched["s1"]["main"]; got != 1 {
		t.Fatalf("expected session watch to remain preserved, got gen %d", got)
	}
	if got := k.watchedTasks[taskKey].gen; got != 2 {
		t.Fatalf("expected task watch to remain preserved, got gen %d", got)
	}
	if got := k.activeAgents["s1"]["main"]; got != 1 {
		t.Fatalf("expected ACKed session to be active before close, got %d", got)
	}
	if got := k.activeTasks[taskKey]; got != 0 {
		t.Fatalf("expected un-ACKed task to remain inactive, got %d", got)
	}
	if got := rejected.Load(); got != 0 {
		t.Fatalf("missing replay ACK must not trigger onReplayRejected, got %d calls", got)
	}
}

func TestEventConnReplayAckSettledStaysAliveAndBusinessPingWorks(t *testing.T) {
	pingSeen := make(chan struct{}, 8)
	conn := newFakeEventConn(func(ctx context.Context, readActive bool) error {
		select {
		case pingSeen <- struct{}{}:
		default:
		}
		return ctx.Err()
	})

	k := &KAPClient{
		watched: map[string]map[string]uint64{
			"s1": {"main": 1},
		},
		watchVer: 1,
	}
	replayTargets := map[string]replayTarget{
		"resub-1": {
			kind:      "session",
			sessionID: "s1",
			agentIDs:  []string{"main"},
			agentGens: map[string]uint64{"main": 1},
		},
	}

	conn.push(`{"type":"ping"}`)
	conn.push(`{"type":"notice","title":"ok"}`)
	conn.push(`{"type":"response","request_id":"resub-1","code":0}`)

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	var pongCount atomic.Int32
	frameCh := make(chan NativeFrame, 4)
	done := make(chan struct{})
	go func() {
		defer close(done)
		k.runPublishedEventLoop(
			ctx,
			conn.readFrame,
			conn,
			func() bool { return true },
			func() { pongCount.Add(1) },
			7,
			replayTargets,
			func(f NativeFrame) { frameCh <- f },
			10*time.Millisecond,
			50*time.Millisecond,
			30*time.Millisecond,
		)
	}()

	select {
	case f := <-frameCh:
		if f.Title != "ok" || f.epoch != 7 {
			t.Fatalf("unexpected frame delivered: %+v", f)
		}
	case <-time.After(time.Second):
		t.Fatal("timed out waiting for business frame")
	}

	// Wait past replayAckTimeout (30ms) across multiple ping intervals.
	for i := 0; i < 4; i++ {
		select {
		case <-pingSeen:
		case <-time.After(time.Second):
			t.Fatalf("timed out waiting for post-replay ping #%d", i+1)
		}
	}

	cancel()
	select {
	case <-done:
	case <-time.After(time.Second):
		t.Fatal("event loop did not exit on cancel")
	}

	if got := conn.closeCount.Load(); got != 0 {
		t.Fatalf("settled replay connection should stay open, got %d closes", got)
	}
	if got := pongCount.Load(); got != 1 {
		t.Fatalf("expected 1 business pong reply, got %d", got)
	}
	if got := k.activeAgents["s1"]["main"]; got != 1 {
		t.Fatalf("expected settled session active gen 1, got %d", got)
	}
}

func TestEventConnInvalidResponsesCannotSettleWatch(t *testing.T) {
	for _, tc := range []struct {
		name, code string
		current    bool
	}{
		{"missing", "", true}, {"null", `,"code":null`, true}, {"text", `,"code":"0"`, true},
		{"fraction", `,"code":0.5`, true}, {"stale-rejection", `,"code":401`, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			k := &KAPClient{watched: map[string]map[string]uint64{"s1": {"main": 3}}}
			req, ch := k.nextPendingRequest("sub")
			defer k.clearPendingRequest(req)
			targets := map[string]replayTarget{"replay": {kind: "session", sessionID: "s1", agentIDs: []string{"main"}, agentGens: map[string]uint64{"main": 3}}}
			// Deliver the malformed reply to both replay and the ordinary subscribe path.
			run := func(code string, current bool) {
				batch := []byte(`[{"type":"response","request_id":"replay"` + code + `},{"type":"response","request_id":"` + req + `"` + code + `}]`)
				read := func(context.Context) ([]byte, error) {
					if batch == nil {
						return nil, errors.New("end of batch")
					}
					next := batch
					batch = nil
					return next, nil
				}
				k.runPublishedEventLoop(context.Background(), read, nil, func() bool { return current }, nil, 1, targets, func(NativeFrame) {}, 0, 0, 0)
			}
			run(tc.code, tc.current)
			if k.watched["s1"]["main"] != 3 || k.activeAgents["s1"]["main"] != 0 || len(ch) != 0 || len(targets) != 1 {
				t.Fatalf("invalid response changed watch: wanted=%v active=%v ordinary=%d pending=%d", k.watched, k.activeAgents, len(ch), len(targets))
			}
			run(`,"code":0`, true)
			if k.activeAgents["s1"]["main"] != 3 || len(ch) != 1 || len(targets) != 0 {
				t.Fatal("valid follow-up response lost")
			}
		})
	}
}

func TestEventConnNegativeAckPreservesGenerationSemantics(t *testing.T) {
	pingSeen := make(chan struct{}, 8)
	conn := newFakeEventConn(func(ctx context.Context, readActive bool) error {
		select {
		case pingSeen <- struct{}{}:
		default:
		}
		return ctx.Err()
	})

	type rejection struct {
		kind        string
		sessionID   string
		agentIDs    []string
		taskID      string
		droppedGens map[string]uint64
	}
	rejCh := make(chan rejection, 4)

	taskKey := watchedTaskKey{sessionID: "s1", agentID: "main", taskID: "t1"}
	k := &KAPClient{
		watched: map[string]map[string]uint64{
			"s1": {"main": 2, "sub1": 1},
		},
		watchedTasks: map[watchedTaskKey]watchedTaskSpec{
			taskKey: {gen: 5},
		},
		watchVer: 5,
		onReplayRejected: func(kind, sessionID string, agentIDs []string, taskID string, droppedGens map[string]uint64) {
			rejCh <- rejection{
				kind:        kind,
				sessionID:   sessionID,
				agentIDs:    agentIDs,
				taskID:      taskID,
				droppedGens: droppedGens,
			}
		},
	}

	replayTargets := map[string]replayTarget{
		"resub-1": {
			kind:      "session",
			sessionID: "s1",
			agentIDs:  []string{"main", "sub1"},
			agentGens: map[string]uint64{"main": 1, "sub1": 1},
		},
		"retask-2": {
			kind:     "task",
			taskKey:  taskKey,
			taskSpec: watchedTaskSpec{gen: 4},
		},
	}

	conn.push(`{"type":"response","request_id":"resub-1","code":4001,"msg":"gone"}`)
	conn.push(`{"type":"response","request_id":"retask-2","code":4001,"msg":"gone"}`)

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	done := make(chan struct{})
	go func() {
		defer close(done)
		k.runPublishedEventLoop(
			ctx,
			conn.readFrame,
			conn,
			func() bool { return true },
			nil,
			1,
			replayTargets,
			func(NativeFrame) {},
			10*time.Millisecond,
			50*time.Millisecond,
			30*time.Millisecond,
		)
	}()

	var gotRej rejection
	select {
	case gotRej = <-rejCh:
	case <-time.After(time.Second):
		t.Fatal("expected onReplayRejected for exact-generation negative ACK")
	}

	for i := 0; i < 4; i++ {
		select {
		case <-pingSeen:
		case <-time.After(time.Second):
			t.Fatalf("timed out waiting for ping #%d after negative ACK", i+1)
		}
	}

	cancel()
	select {
	case <-done:
	case <-time.After(time.Second):
		t.Fatal("event loop did not exit on cancel")
	}

	if got := conn.closeCount.Load(); got != 0 {
		t.Fatalf("negative ACKs should settle replay without closing conn, got %d closes", got)
	}
	if got := k.watched["s1"]["main"]; got != 2 {
		t.Fatalf("stale negative ACK must not remove newer generation, got gen %d", got)
	}
	if _, exists := k.watched["s1"]["sub1"]; exists {
		t.Fatal("exact-generation negative ACK must remove matching agent")
	}
	if got := k.watchedTasks[taskKey].gen; got != 5 {
		t.Fatalf("stale task negative ACK must not remove newer task gen, got %d", got)
	}
	if gotRej.kind != "session" || gotRej.sessionID != "s1" || len(gotRej.agentIDs) != 1 || gotRej.agentIDs[0] != "sub1" || gotRej.droppedGens["sub1"] != 1 {
		t.Fatalf("unexpected rejection payload: %+v", gotRej)
	}
	select {
	case extra := <-rejCh:
		t.Fatalf("unexpected extra rejection for stale generation: %+v", extra)
	default:
	}
}

func TestStartEventConnProbeCancelStopsPromptly(t *testing.T) {
	t.Run("idle_cancel", func(t *testing.T) {
		conn := newFakeEventConn(nil)
		ctx, cancel := context.WithCancel(context.Background())
		_, stop := startEventConnProbe(ctx, conn, true, 10*time.Second, 10*time.Second, 10*time.Second)

		cancel()
		stopped := make(chan struct{})
		go func() {
			stop()
			close(stopped)
		}()

		select {
		case <-stopped:
		case <-time.After(200 * time.Millisecond):
			t.Fatal("probe did not stop promptly on context cancel")
		}
		if got := conn.closeCount.Load(); got != 0 {
			t.Fatalf("cancel must not trigger CloseNow, got %d", got)
		}
	})

	t.Run("in_flight_ping_stop", func(t *testing.T) {
		pingStarted := make(chan struct{}, 1)
		conn := newFakeEventConn(func(ctx context.Context, _ bool) error {
			select {
			case pingStarted <- struct{}{}:
			default:
			}
			<-ctx.Done()
			return ctx.Err()
		})

		_, stop := startEventConnProbe(context.Background(), conn, false, 5*time.Millisecond, 10*time.Second, 10*time.Second)
		select {
		case <-pingStarted:
		case <-time.After(time.Second):
			t.Fatal("expected ping to start")
		}

		stopped := make(chan struct{})
		go func() {
			stop()
			close(stopped)
		}()

		select {
		case <-stopped:
		case <-time.After(200 * time.Millisecond):
			t.Fatal("stop did not cancel in-flight Ping promptly")
		}
		if got := conn.closeCount.Load(); got != 0 {
			t.Fatalf("stop must not trigger CloseNow, got %d", got)
		}
	})
}

func TestRunEventsLoopRecoversAfterReplayAckTimeout(t *testing.T) {
	k := &KAPClient{
		backoffMin: 5 * time.Millisecond,
		backoffMax: 40 * time.Millisecond,
		watched: map[string]map[string]uint64{
			"s1": {"main": 1},
		},
		watchVer: 1,
	}

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	var attempts atomic.Int32
	var firstConn, secondConn *fakeEventConn
	recovered := make(chan struct{}, 1)

	runConn := func(connCtx context.Context, onFrame func(NativeFrame)) (bool, error) {
		n := attempts.Add(1)
		conn := newFakeEventConn(func(pCtx context.Context, _ bool) error {
			return pCtx.Err()
		})

		k.mu.Lock()
		gen := k.watched["s1"]["main"]
		k.activeAgents, k.activeTasks = nil, nil
		k.mu.Unlock()
		if gen != 1 {
			t.Errorf("attempt %d: expected preserved session watch gen 1, got %d", n, gen)
		}

		reqID := "resub-1"
		replayTimeout := 30 * time.Millisecond
		if n == 1 {
			firstConn = conn
		} else {
			secondConn = conn
			reqID = "resub-2"
			replayTimeout = 200 * time.Millisecond
			conn.push(`{"type":"response","request_id":"resub-2","code":0}`)
			conn.push(`{"type":"notice","title":"recovered"}`)
		}

		replayTargets := map[string]replayTarget{
			reqID: {
				kind:      "session",
				sessionID: "s1",
				agentIDs:  []string{"main"},
				agentGens: map[string]uint64{"main": gen},
			},
		}

		k.runPublishedEventLoop(
			connCtx,
			conn.readFrame,
			conn,
			func() bool { return true },
			nil,
			uint64(n),
			replayTargets,
			onFrame,
			10*time.Millisecond,
			50*time.Millisecond,
			replayTimeout,
		)

		k.mu.Lock()
		k.activeAgents, k.activeTasks = nil, nil
		k.mu.Unlock()
		return true, nil
	}

	done := make(chan struct{})
	go func() {
		defer close(done)
		k.runEventsLoop(ctx, func(f NativeFrame) {
			if f.Title == "recovered" {
				k.mu.Lock()
				activeGen := k.activeAgents["s1"]["main"]
				k.mu.Unlock()
				if activeGen != 1 {
					t.Errorf("expected reconnected session to be active gen 1, got %d", activeGen)
				}
				select {
				case recovered <- struct{}{}:
				default:
				}
				cancel()
			}
		}, runConn)
	}()

	select {
	case <-recovered:
	case <-time.After(2 * time.Second):
		cancel()
		t.Fatal("timed out waiting for RunEvents reconnect recovery")
	}

	select {
	case <-done:
	case <-time.After(time.Second):
		t.Fatal("runEventsLoop did not exit on cancel")
	}

	if got := attempts.Load(); got != 2 {
		t.Fatalf("expected 2 connection attempts, got %d", got)
	}
	if firstConn == nil || firstConn.closeCount.Load() != 1 {
		t.Fatal("expected first connection to be closed by replay ACK timeout")
	}
	if secondConn == nil || secondConn.closeCount.Load() != 0 {
		t.Fatal("expected recovered second connection not to be force-closed")
	}
}

// Exercise the production socket, reader, deadline and retry loop together.
// The server reads control frames normally but loses the first subscribe ACK.
func TestKAPReconnectAfterLostReplayACK(t *testing.T) {
	if testing.Short() {
		t.Skip("uses the real replay deadline")
	}
	ctx, cancel := context.WithTimeout(context.Background(), defaultEventReplayAckTimeout+8*time.Second)
	var subscriptions atomic.Int32
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != NativeAPI+"/ws" {
			http.NotFound(w, r)
			return
		}
		c, err := websocket.Accept(w, r, nil)
		if err != nil {
			return
		}
		defer c.CloseNow()
		for {
			_, data, err := c.Read(ctx)
			if err != nil {
				return
			}
			var frame map[string]any
			if json.Unmarshal(data, &frame) != nil || frame["type"] != "subscribe" || frame["session_id"] != "s1" {
				t.Error("unexpected replay payload")
				return
			}
			if subscriptions.Add(1) == 1 {
				continue
			}
			ack, _ := json.Marshal(map[string]any{"type": "response", "request_id": frame["request_id"], "code": 0})
			if c.Write(ctx, websocket.MessageText, ack) != nil {
				return
			}
		}
	}))
	defer server.Close()
	defer cancel()
	home := t.TempDir()
	writeInstance(t, home, "instance.json", portOf(t, server), "synthetic")
	k := NewKAPClient(home)
	k.backoffMin = 10 * time.Millisecond
	k.backoffMax = 40 * time.Millisecond
	if err := k.Watch("s1"); err != nil {
		t.Fatal(err)
	}
	gen := k.SessionAgentWatchGen("s1", "main")
	done := make(chan struct{})
	go func() { defer close(done); k.RunEvents(ctx, func(NativeFrame) {}) }()
	defer func() {
		cancel()
		select {
		case <-done:
		case <-time.After(3 * time.Second):
			t.Error("event loop did not exit")
		}
	}()
	for !k.watchActive("session", "s1", "main", "") && ctx.Err() == nil {
		time.Sleep(20 * time.Millisecond)
	}
	if ctx.Err() != nil || gen == 0 || k.SessionAgentWatchGen("s1", "main") != gen || subscriptions.Load() != 2 {
		t.Fatalf("lost ACK: subscriptions=%d gen=%d err=%v", subscriptions.Load(), gen, ctx.Err())
	}
}
