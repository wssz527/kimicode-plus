package desktop

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"reflect"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"testing"
	"testing/synctest"
	"time"
)

type errReadCloser struct {
	err error
}

func (e errReadCloser) Read([]byte) (int, error) { return 0, e.err }
func (e errReadCloser) Close() error             { return nil }

// P2-4: minimal NativeService with no background goroutines so cache, sequence,
// and automationWake assertions cannot race against background consumers.
func newSessionOpenTestService(t *testing.T, rt http.RoundTripper) (*NativeService, func() []string) {
	t.Helper()
	var mu sync.Mutex
	var calls []string
	kap := NewKAPClient(t.TempDir())
	kap.base = "http://kap.test"
	kap.token = "synthetic-token"
	kap.client = &http.Client{
		Transport: roundTripFunc(func(r *http.Request) (*http.Response, error) {
			mu.Lock()
			calls = append(calls, r.Method+" "+r.URL.RequestURI())
			mu.Unlock()
			return rt.RoundTrip(r)
		}),
	}
	service := &NativeService{
		kap:            kap,
		cache:          map[string]cachedSession{},
		sessionViewSeq: map[string]uint64{},
		automationWake: make(chan struct{}, 1),
	}
	return service, func() []string {
		mu.Lock()
		defer mu.Unlock()
		return append([]string(nil), calls...)
	}
}

func handlerRoundTrip(handler http.HandlerFunc) http.RoundTripper {
	return roundTripFunc(func(r *http.Request) (*http.Response, error) {
		if err := r.Context().Err(); err != nil {
			return nil, err
		}
		rec := httptest.NewRecorder()
		handler(rec, r)
		if err := r.Context().Err(); err != nil {
			return nil, err
		}
		return rec.Result(), nil
	})
}

func TestVerifySessionForOpenMetadataOnlyAndNoSideEffects(t *testing.T) {
	service, calls := newSessionOpenTestService(t, handlerRoundTrip(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		switch r.URL.Path {
		case "/api/v1/sessions/sess-open-1":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"code": 0,
				"data": map[string]any{"id": "sess-open-1", "title": "新标题", "status": "idle"},
			})
		case "/api/v1/sessions/sess-archived-1":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"code": 0,
				"data": map[string]any{"id": "sess-archived-1", "title": "归档会话", "archived": true},
			})
		default:
			w.WriteHeader(http.StatusNotFound)
			_ = json.NewEncoder(w).Encode(map[string]any{"code": 404, "msg": "not found"})
		}
	}))

	// P2-4: pre-seed cache and sequence for both existing and missing IDs.
	seedAccess := time.Unix(1700000000, 0).UTC()
	seedCache := map[string]cachedSession{
		"sess-open-1": {
			session:    NativeSession{ID: "sess-open-1", Title: "旧缓存标题", Status: "running"},
			revision:   7,
			lastAccess: seedAccess,
		},
		"sess-missing-cached": {
			session:    NativeSession{ID: "sess-missing-cached", Title: "已删但还在缓存"},
			revision:   3,
			lastAccess: seedAccess,
		},
	}
	seedSeq := map[string]uint64{
		"sess-open-1":         42,
		"sess-missing-cached": 9,
	}
	for k, v := range seedCache {
		service.cache[k] = v
	}
	for k, v := range seedSeq {
		service.sessionViewSeq[k] = v
	}

	assertUnchanged := func() {
		t.Helper()
		if !reflect.DeepEqual(service.cache, seedCache) || !reflect.DeepEqual(service.sessionViewSeq, seedSeq) {
			t.Fatal("session preflight mutated cached metadata or view sequences")
		}
		if len(service.automationWake) != 0 {
			t.Fatal("session preflight woke automation")
		}
	}

	if err := service.VerifySessionForOpen(context.Background(), "sess-open-1"); err != nil {
		t.Fatalf("VerifySessionForOpen valid session: %v", err)
	}
	got := calls()
	if len(got) != 1 || got[0] != "GET /api/v1/sessions/sess-open-1" {
		t.Fatalf("expected exactly 1 metadata GET without turns/goal, got %#v", got)
	}
	assertUnchanged()

	// Missing upstream must return 404 even when cache has a stale entry.
	err := service.VerifySessionForOpen(context.Background(), "sess-missing-cached")
	var nativeErr *NativeError
	if !errors.As(err, &nativeErr) || nativeErr.Status != http.StatusNotFound {
		t.Fatalf("stale cached missing session => %T %v, want 404", err, err)
	}
	assertUnchanged()

	// Archived readable sessions must succeed.
	if err := service.VerifySessionForOpen(context.Background(), "sess-archived-1"); err != nil {
		t.Fatalf("VerifySessionForOpen archived session should succeed: %v", err)
	}
	want := []string{"GET /api/v1/sessions/sess-open-1", "GET /api/v1/sessions/sess-missing-cached", "GET /api/v1/sessions/sess-archived-1"}
	if got := calls(); !reflect.DeepEqual(got, want) {
		t.Fatalf("unexpected KAP requests: %v", got)
	}
	assertUnchanged()
}

func TestVerifySessionForOpenPreservesValidIDs(t *testing.T) {
	for _, id := range []string{"session_0abc", "d53a2200-1111-4888-baaa-111111111111", strings.Repeat("x", 160)} {
		service, calls := newSessionOpenTestService(t, handlerRoundTrip(func(w http.ResponseWriter, r *http.Request) {
			_ = json.NewEncoder(w).Encode(map[string]string{"id": id})
		}))
		if err := service.VerifySessionForOpen(t.Context(), id); err != nil {
			t.Fatal(err)
		}
		if got := calls(); len(got) != 1 || got[0] != "GET /api/v1/sessions/"+id {
			t.Fatalf("unexpected requests %v", got)
		}
	}
}

func TestVerifySessionForOpenEscapingAndRedirect(t *testing.T) {
	service, calls := newSessionOpenTestService(t, handlerRoundTrip(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/api/v1/sessions/session_a%2Fb":
			_ = json.NewEncoder(w).Encode(map[string]string{"id": "session_a%2Fb"})
		case "/api/v1/sessions/redirect":
			http.Redirect(w, r, "/api/v1/sessions/other", http.StatusTemporaryRedirect)
		default:
			t.Fatalf("unexpected GET %s", r.URL.RequestURI())
		}
	}))
	if err := service.VerifySessionForOpen(t.Context(), "session_a%2Fb"); err != nil {
		t.Fatal(err)
	}
	err := service.VerifySessionForOpen(t.Context(), "redirect")
	var native *NativeError
	if !errors.As(err, &native) || native.Status != 502 || native.Code != "NATIVE_REDIRECT" {
		t.Fatalf("unexpected redirect result: %v", err)
	}
	if got := calls(); !reflect.DeepEqual(got, []string{"GET /api/v1/sessions/session_a%252Fb", "GET /api/v1/sessions/redirect"}) {
		t.Fatalf("incorrect path escaping or redirect followed: %v", got)
	}
}

func TestVerifySessionForOpenWarmConnectionEOF(t *testing.T) {
	var mu sync.Mutex
	var paths, peers []string
	targets := 0
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		defer mu.Unlock()
		paths = append(paths, r.Method+" "+r.RequestURI)
		peers = append(peers, r.RemoteAddr)
		id := strings.TrimPrefix(r.URL.Path, "/api/v1/sessions/")
		if id == "target" {
			targets++
			if targets == 1 {
				conn, _, err := w.(http.Hijacker).Hijack()
				if err != nil {
					t.Errorf("hijack: %v", err)
					return
				}
				_ = conn.Close() // EOF before the response header on a replayable GET.
				return
			}
		}
		_ = json.NewEncoder(w).Encode(map[string]string{"id": id})
	}))
	t.Cleanup(server.Close)
	kap := NewKAPClient(t.TempDir())
	kap.base, kap.token = server.URL, t.Name()
	t.Cleanup(kap.client.CloseIdleConnections)
	service := &NativeService{kap: kap}
	ordinary := func(id string) {
		t.Helper()
		if _, err := kap.Request(t.Context(), http.MethodGet, "/sessions/"+id, nil); err != nil {
			t.Fatal(err)
		}
	}
	ordinary("prime")
	err := service.VerifySessionForOpen(t.Context(), "target")
	ordinary("after")
	mu.Lock()
	defer mu.Unlock()
	want := []string{"GET /api/v1/sessions/prime", "GET /api/v1/sessions/target", "GET /api/v1/sessions/after"}
	if targets != 1 || !reflect.DeepEqual(paths, want) || peers[0] == peers[1] || peers[0] != peers[2] {
		t.Fatalf("expected one isolated GET and an intact warm pool, got %v from %v, err=%v", paths, peers, err)
	}
	var native *NativeError
	if !errors.As(err, &native) || native.Status != 502 || native.Code != "NATIVE_UNAVAILABLE" ||
		native.Message != "无法核验目标会话，请确认官方客户端已连接" {
		t.Fatalf("unexpected EOF result: %v", err)
	}
}

func TestVerifySessionForOpenEndpointDeadline(t *testing.T) {
	service, calls := newSessionOpenTestService(t, handlerRoundTrip(func(w http.ResponseWriter, _ *http.Request) {
		_ = json.NewEncoder(w).Encode(map[string]string{"id": "target"})
	}))
	service.kap.mu.Lock()
	unlock := sync.OnceFunc(service.kap.mu.Unlock)
	defer unlock()
	// The safety release also lets a synchronous implementation fail promptly.
	fallback := time.AfterFunc(450*time.Millisecond, unlock)
	defer fallback.Stop()
	ctx, cancel := context.WithTimeout(t.Context(), 50*time.Millisecond)
	defer cancel()
	start := time.Now()
	err := service.VerifySessionForOpen(ctx, "target")
	elapsed := time.Since(start)
	var native *NativeError
	if !errors.As(err, &native) || native.Status != 504 || native.Code != "NATIVE_TIMEOUT" || elapsed >= 200*time.Millisecond {
		t.Fatalf("endpoint deadline after %v, err=%v", elapsed, err)
	}
	service.openEndpointMu.Lock()
	pending := service.openEndpoint
	service.openEndpointMu.Unlock()
	if pending == nil {
		t.Fatal("expected a lookup still waiting for the KAP lock")
	}
	var group sync.WaitGroup
	for range 8 {
		group.Go(func() {
			ctx, cancel := context.WithTimeout(t.Context(), 25*time.Millisecond)
			defer cancel()
			err := service.VerifySessionForOpen(ctx, "target")
			var native *NativeError
			if !errors.As(err, &native) || native.Status != 504 {
				t.Errorf("concurrent endpoint timeout: %v", err)
			}
		})
	}
	group.Wait()
	service.openEndpointMu.Lock()
	sameLookup := service.openEndpoint == pending
	service.openEndpointMu.Unlock()
	if !sameLookup || len(calls()) != 0 {
		t.Fatal("blocked callers must share the pending lookup and send no requests")
	}
	unlock()
	select {
	case <-pending.done:
	case <-time.After(time.Second):
		t.Fatal("endpoint worker did not finish after the lock was released")
	}
	if len(calls()) != 0 {
		t.Fatal("late endpoint resolution sent a GET after cancellation")
	}
	if err := service.VerifySessionForOpen(t.Context(), "target"); err != nil {
		t.Fatal(err)
	}
	if got := calls(); len(got) != 1 {
		t.Fatalf("timed out endpoint lookup sent a request: %v", got)
	}
}

func TestVerifySessionForOpenSkipsInstanceFIFO(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("POSIX named pipes are not supported on Windows")
	}
	mkfifo, err := exec.LookPath("mkfifo")
	if err != nil {
		t.Skip("named pipes require mkfifo")
	}
	home := t.TempDir()
	instances := filepath.Join(home, "server", "instances")
	if err := os.MkdirAll(instances, 0700); err != nil {
		t.Fatal(err)
	}
	pipe := filepath.Join(instances, "pending.json")
	if err := exec.CommandContext(t.Context(), mkfifo, pipe).Run(); err != nil {
		t.Fatal(err)
	}
	// Keep the FIFO open but empty, so a regression blocks until cleanup.
	writer, err := os.OpenFile(pipe, os.O_RDWR, 0600)
	if err != nil {
		t.Fatal(err)
	}
	defer writer.Close()
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != "GET" || r.RequestURI != "/api/v1/sessions/target" || r.Header.Get("Authorization") != "Bearer "+t.Name() {
			t.Error("unexpected metadata request or authentication")
		}
		_ = json.NewEncoder(w).Encode(map[string]any{"code": 0, "data": map[string]string{"id": "target"}})
	}))
	t.Cleanup(server.Close)
	port := server.Listener.Addr().(*net.TCPAddr).Port
	if err := os.WriteFile(filepath.Join(instances, "valid.json"), []byte(`{"port":`+strconv.Itoa(port)+`}`), 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(home, "server.token"), []byte(t.Name()), 0600); err != nil {
		t.Fatal(err)
	}
	service := &NativeService{kap: NewKAPClient(home)}
	ctx, cancel := context.WithTimeout(t.Context(), time.Second)
	defer cancel()
	if err := service.VerifySessionForOpen(ctx, "target"); err != nil {
		t.Fatalf("FIFO prevented discovery of the regular instance: %v", err)
	}
}

func TestVerifySessionForOpenCancelledDuringResponse(t *testing.T) {
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	service, calls := newSessionOpenTestService(t, roundTripFunc(func(r *http.Request) (*http.Response, error) {
		rec := httptest.NewRecorder()
		_ = json.NewEncoder(rec).Encode(map[string]string{"id": "s1"})
		cancel()
		return rec.Result(), nil
	}))
	err := service.VerifySessionForOpen(ctx, "s1")
	var native *NativeError
	if !errors.As(err, &native) || native.Status != 499 || native.Code != "SESSION_OPEN_CANCELLED" || len(calls()) != 1 {
		t.Fatalf("late success after cancellation: %v, calls %v", err, calls())
	}
}

func TestVerifySessionForOpenRejectsInvalidIDsWithoutUpstreamCall(t *testing.T) {
	service, calls := newSessionOpenTestService(t, handlerRoundTrip(func(w http.ResponseWriter, r *http.Request) {
		t.Fatalf("invalid id must not hit upstream: %s", r.URL.RequestURI())
	}))
	badIDs := []string{
		"", "   ", ".", "..", "a..b", "a/b", "../secret", "a\\b", "a?x=1", "a#frag",
		"s\n1", "s\t1", "s\x001", "s\uFFFDa", " lead", "trail ", strings.Repeat("x", 161),
	}
	for _, id := range badIDs {
		err := service.VerifySessionForOpen(context.Background(), id)
		var nativeErr *NativeError
		if !errors.As(err, &nativeErr) || nativeErr.Status != http.StatusBadRequest {
			t.Fatalf("id=%q: want 400 NativeError, got %T %v", id, err, err)
		}
	}
	if got := calls(); len(got) != 0 {
		t.Fatalf("expected 0 upstream calls for invalid IDs, got %#v", got)
	}
}

// P1-1: Upstream business error messages must never leak to plugins.
func TestVerifySessionForOpenSanitizesUpstreamMessages(t *testing.T) {
	const marker = "SYNTHETIC_INTERNAL_PATH_MARKER_9X"
	cases := []struct {
		name       string
		httpStatus int
		bizCode    int
		wantStatus int
	}{
		{name: "403 forbidden envelope", httpStatus: http.StatusForbidden, bizCode: 403, wantStatus: http.StatusForbidden},
		{name: "404 not found envelope", httpStatus: http.StatusNotFound, bizCode: 404, wantStatus: http.StatusNotFound},
		{name: "500 internal error envelope", httpStatus: http.StatusInternalServerError, bizCode: 500, wantStatus: http.StatusInternalServerError},
		{name: "200 nonzero business code", httpStatus: http.StatusOK, bizCode: 1001, wantStatus: http.StatusConflict},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			service, _ := newSessionOpenTestService(t, handlerRoundTrip(func(w http.ResponseWriter, _ *http.Request) {
				w.Header().Set("Content-Type", "application/json")
				w.WriteHeader(tc.httpStatus)
				_ = json.NewEncoder(w).Encode(map[string]any{"code": tc.bizCode, "msg": "internal detail " + marker})
			}))
			err := service.VerifySessionForOpen(context.Background(), "sess-err-1")
			var nativeErr *NativeError
			if !errors.As(err, &nativeErr) {
				t.Fatalf("want *NativeError, got %T %v", err, err)
			}
			if nativeErr.Status != tc.wantStatus {
				t.Fatalf("status = %d (%s), want %d", nativeErr.Status, nativeErr.Code, tc.wantStatus)
			}
			if strings.Contains(nativeErr.Message, marker) || strings.Contains(err.Error(), marker) {
				t.Fatalf("P1-1 leak: error exposed upstream message marker: %q", nativeErr.Message)
			}
		})
	}
}

// P1-2: VerifySessionForOpen enforces a short total timeout and never retries GET.
func TestVerifySessionForOpenSingleAttemptAndShortTimeout(t *testing.T) {
	t.Run("401 does not retry", func(t *testing.T) {
		service, calls := newSessionOpenTestService(t, handlerRoundTrip(func(w http.ResponseWriter, _ *http.Request) {
			w.WriteHeader(http.StatusUnauthorized)
			_ = json.NewEncoder(w).Encode(map[string]any{"code": 401, "msg": "unauthorized"})
		}))
		err := service.VerifySessionForOpen(context.Background(), "sess-401")
		var nativeErr *NativeError
		if !errors.As(err, &nativeErr) || nativeErr.Status != http.StatusUnauthorized {
			t.Fatalf("got %T %v, want 401", err, err)
		}
		if got := calls(); len(got) != 1 {
			t.Fatalf("P1-2: 401 triggered %d GET requests, want 1: %#v", len(got), got)
		}
	})

	t.Run("dial failure does not retry", func(t *testing.T) {
		service, calls := newSessionOpenTestService(t, roundTripFunc(func(_ *http.Request) (*http.Response, error) {
			return nil, &net.OpError{Op: "dial", Err: errors.New("connection refused 10.0.0.9:1234")}
		}))
		err := service.VerifySessionForOpen(context.Background(), "sess-dial")
		var nativeErr *NativeError
		if !errors.As(err, &nativeErr) || nativeErr.Status != http.StatusBadGateway {
			t.Fatalf("got %T %v, want 502", err, err)
		}
		if strings.Contains(nativeErr.Message, "10.0.0.9") {
			t.Fatalf("leaked internal address: %q", nativeErr.Message)
		}
		if got := calls(); len(got) != 1 {
			t.Fatalf("P1-2: dial error triggered %d GET requests, want 1: %#v", len(got), got)
		}
	})

	t.Run("body disconnect does not retry", func(t *testing.T) {
		service, calls := newSessionOpenTestService(t, roundTripFunc(func(_ *http.Request) (*http.Response, error) {
			return &http.Response{
				StatusCode: http.StatusOK,
				Header:     http.Header{"Content-Type": []string{"application/json"}},
				Body:       errReadCloser{err: io.ErrUnexpectedEOF},
			}, nil
		}))
		err := service.VerifySessionForOpen(context.Background(), "sess-eof")
		var nativeErr *NativeError
		if !errors.As(err, &nativeErr) || nativeErr.Status != http.StatusBadGateway {
			t.Fatalf("got %T %v, want 502", err, err)
		}
		if got := calls(); len(got) != 1 {
			t.Fatalf("P1-2: body disconnect triggered %d GET requests, want 1: %#v", len(got), got)
		}
	})

	// Exercise the actual timer with a virtual clock, without a four-second sleep.
	synctest.Test(t, func(t *testing.T) {
		service, calls := newSessionOpenTestService(t, roundTripFunc(func(r *http.Request) (*http.Response, error) {
			<-r.Context().Done()
			return nil, r.Context().Err()
		}))
		start := time.Now()
		err := service.VerifySessionForOpen(context.Background(), "sess-hang")
		if elapsed := time.Since(start); elapsed != 4*time.Second {
			t.Fatalf("expected a four-second total budget, got %v", elapsed)
		}
		var nativeErr *NativeError
		if !errors.As(err, &nativeErr) || nativeErr.Status != http.StatusGatewayTimeout || nativeErr.Code != "NATIVE_TIMEOUT" {
			t.Fatalf("got %T %v, want 504 NATIVE_TIMEOUT", err, err)
		}
		if got := calls(); len(got) != 1 {
			t.Fatalf("P1-2: timeout triggered %d GET requests, want 1: %#v", len(got), got)
		}
	})
}

func TestVerifySessionForOpenErrorMapping(t *testing.T) {
	cases := []struct {
		name       string
		id         string
		handler    http.HandlerFunc
		ctxFn      func() (context.Context, context.CancelFunc)
		wantStatus int
	}{
		{
			name: "404 not found",
			id:   "missing-1",
			handler: func(w http.ResponseWriter, _ *http.Request) {
				w.WriteHeader(http.StatusNotFound)
				_ = json.NewEncoder(w).Encode(map[string]any{"code": 404, "msg": "not found"})
			},
			wantStatus: http.StatusNotFound,
		},
		{
			name: "401 unauthorized",
			id:   "unauth-1",
			handler: func(w http.ResponseWriter, _ *http.Request) {
				w.WriteHeader(http.StatusUnauthorized)
				_ = json.NewEncoder(w).Encode(map[string]any{"code": 401, "msg": "unauthorized"})
			},
			wantStatus: http.StatusUnauthorized,
		},
		{
			name: "403 forbidden",
			id:   "forbid-1",
			handler: func(w http.ResponseWriter, _ *http.Request) {
				w.WriteHeader(http.StatusForbidden)
				_ = json.NewEncoder(w).Encode(map[string]any{"code": 403, "msg": "forbidden"})
			},
			wantStatus: http.StatusForbidden,
		},
		{
			name: "empty null response",
			id:   "empty-1",
			handler: func(w http.ResponseWriter, _ *http.Request) {
				w.Header().Set("Content-Type", "application/json")
				_, _ = w.Write([]byte("null"))
			},
			wantStatus: http.StatusBadGateway,
		},
		{
			name: "invalid json",
			id:   "badjson-1",
			handler: func(w http.ResponseWriter, _ *http.Request) {
				w.Header().Set("Content-Type", "application/json")
				_, _ = w.Write([]byte("{not-json"))
			},
			wantStatus: http.StatusBadGateway,
		},
		{
			name: "id mismatch",
			id:   "req-id",
			handler: func(w http.ResponseWriter, _ *http.Request) {
				w.Header().Set("Content-Type", "application/json")
				_ = json.NewEncoder(w).Encode(map[string]any{"code": 0, "data": map[string]any{"id": "other-id"}})
			},
			wantStatus: http.StatusBadGateway,
		},
		{
			name: "context canceled",
			id:   "cancel-1",
			handler: func(w http.ResponseWriter, _ *http.Request) {
				w.WriteHeader(http.StatusOK)
			},
			ctxFn: func() (context.Context, context.CancelFunc) {
				ctx, cancel := context.WithCancel(context.Background())
				cancel()
				return ctx, cancel
			},
			wantStatus: 499,
		},
		{
			name: "deadline exceeded",
			id:   "timeout-1",
			handler: func(w http.ResponseWriter, r *http.Request) {
				select {
				case <-time.After(200 * time.Millisecond):
					w.WriteHeader(http.StatusOK)
				case <-r.Context().Done():
				}
			},
			ctxFn: func() (context.Context, context.CancelFunc) {
				return context.WithTimeout(context.Background(), 20*time.Millisecond)
			},
			wantStatus: http.StatusGatewayTimeout,
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			service, _ := newSessionOpenTestService(t, handlerRoundTrip(tc.handler))
			ctx := context.Background()
			cancel := func() {}
			if tc.ctxFn != nil {
				ctx, cancel = tc.ctxFn()
			}
			defer cancel()
			err := service.VerifySessionForOpen(ctx, tc.id)
			var nativeErr *NativeError
			if !errors.As(err, &nativeErr) {
				t.Fatalf("want *NativeError, got %T %v", err, err)
			}
			if nativeErr.Status != tc.wantStatus {
				t.Fatalf("status = %d (%s), want %d", nativeErr.Status, nativeErr.Code, tc.wantStatus)
			}
			if strings.Contains(nativeErr.Message, "127.0.0.1") || strings.Contains(nativeErr.Message, "synthetic-token") {
				t.Fatalf("error message leaked sensitive detail: %q", nativeErr.Message)
			}
		})
	}
}
