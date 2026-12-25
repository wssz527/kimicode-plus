package desktop

import (
	"archive/zip"
	"bytes"
	"context"
	"crypto/ed25519"
	"crypto/rand"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"
	"unicode/utf8"

	"enhancedkimi/internal/storage"
	"enhancedkimi/internal/webassets"

	"github.com/coder/websocket"
)

func TestHostUISemverAndCoreVersionGuards(t *testing.T) {
	if cmp, ok := compareHostUISemver("0.2.15-beta.2", "0.2.15-beta.10"); !ok || cmp >= 0 {
		t.Fatalf("expected beta.2 < beta.10 under SemVer 2.0 numeric prerelease compare, got cmp=%d ok=%v", cmp, ok)
	}
	if cmp, ok := compareHostUISemver("0.2.15-beta.1", "0.2.15"); !ok || cmp >= 0 {
		t.Fatalf("expected prerelease < release, got cmp=%d ok=%v", cmp, ok)
	}
	if cmp, ok := compareHostUISemver("0.2.15+build.1", "0.2.15+build.2"); !ok || cmp != 0 {
		t.Fatalf("expected build metadata ignored in compare, got cmp=%d ok=%v", cmp, ok)
	}
	if hostUICoreCompatible("", "0.2.15") {
		t.Fatal("empty coreVersion must not satisfy non-empty minCoreVersion")
	}
	if hostUICoreCompatible("0.2.15", "") || hostUICoreCompatible("", "") {
		t.Fatal("empty minCoreVersion must be rejected fail-closed")
	}
	if !hostUICoreCompatible("0.2.15", "0.2.15") {
		t.Fatal("equal coreVersion and minCoreVersion should be compatible")
	}
	if hostUICoreCompatible("0.2.14", "0.2.15") {
		t.Fatal("older coreVersion must not satisfy higher minCoreVersion")
	}
}

func TestHostUIRejectsSymlinkParentAndZipTraversal(t *testing.T) {
	pub, priv, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	keys := map[string]ed25519.PublicKey{"test-key": pub}
	files := map[string][]byte{
		"renderer.js":          []byte("function installNativeRenderer(){ return {status:'installed'}; }"),
		"provider_enhance.js":  []byte("function createProviderEnhance(){ return {}; }"),
		"host/enhancement.js":  []byte("export const ok = true;"),
		"host/enhancement.css": []byte("body{}"),
	}
	archive, archiveSHA, contentDigest := buildTestHostUIArchive(t, files)
	entry := HostUIEntry{
		Version:        "0.9.1",
		MinCoreVersion: "0.2.14",
		Archive:        "host-ui-0.2.15.zip",
		ArchiveBytes:   int64(len(archive)),
		ArchiveSHA256:  archiveSHA,
		ContentDigest:  contentDigest,
	}
	manifestBytes := signTestHostUIManifest(t, priv, "test-key", entry)

	// 1. Symlinked host-ui parent directory must fall back to embedded.
	outside := t.TempDir()
	activeFilesDir := filepath.Join(outside, "active", "files", "host")
	if err := os.MkdirAll(activeFilesDir, 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(outside, "active", hostUIManifestAssetName), manifestBytes, 0o600); err != nil {
		t.Fatal(err)
	}
	for name, body := range files {
		if err := os.WriteFile(filepath.Join(outside, "active", "files", filepath.FromSlash(name)), body, 0o600); err != nil {
			t.Fatal(err)
		}
	}
	dataDir := t.TempDir()
	if err := os.Symlink(outside, filepath.Join(dataDir, "host-ui")); err != nil {
		t.Skipf("symlink unavailable: %v", err)
	}
	resolved, err := ResolveHostUIAssets(dataDir, "0.2.15", keys)
	if err != nil {
		t.Fatalf("ResolveHostUIAssets returned error: %v", err)
	}
	if resolved.Source != "embedded" || resolved.FallbackReason == "" {
		t.Fatalf("symlinked host-ui parent should fall back to embedded, got source=%s reason=%q", resolved.Source, resolved.FallbackReason)
	}

	// 2. ZIP with raw path traversal segment ("a/../renderer.js") must be rejected.
	var traversalBuf bytes.Buffer
	zw := zip.NewWriter(&traversalBuf)
	for name, body := range files {
		entryName := name
		if name == "renderer.js" {
			entryName = "a/../renderer.js"
		}
		w, err := zw.Create(entryName)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := w.Write(body); err != nil {
			t.Fatal(err)
		}
	}
	if err := zw.Close(); err != nil {
		t.Fatal(err)
	}
	if _, err := extractVerifiedHostUIZip(traversalBuf.Bytes(), contentDigest); err == nil {
		t.Fatal("extractVerifiedHostUIZip accepted a zip containing a/../ traversal")
	}

	// 3. ZIP containing a symlink entry must be rejected.
	var symlinkBuf bytes.Buffer
	zw2 := zip.NewWriter(&symlinkBuf)
	for name, body := range files {
		hdr := &zip.FileHeader{Name: name, Method: zip.Deflate}
		if name == "renderer.js" {
			hdr.SetMode(os.ModeSymlink | 0o777)
		}
		w, err := zw2.CreateHeader(hdr)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := w.Write(body); err != nil {
			t.Fatal(err)
		}
	}
	if err := zw2.Close(); err != nil {
		t.Fatal(err)
	}
	if _, err := extractVerifiedHostUIZip(symlinkBuf.Bytes(), contentDigest); err == nil {
		t.Fatal("extractVerifiedHostUIZip accepted a symlink zip entry")
	}
}

func TestTriggerHostUIReattachSerializesAndReportsError(t *testing.T) {
	if !hostPlatformSupported {
		t.Skip("host attach unsupported on this platform")
	}
	dataDir := t.TempDir()
	if err := writeAttachState(dataDir, map[string]any{"status": "installed", "daily": false}); err != nil {
		t.Fatal(err)
	}
	db, err := storage.Open(filepath.Join(dataDir, "core.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()

	service, err := NewNativeService(db, NewKAPClient(""), dataDir, func() bool { return false })
	if err != nil {
		t.Fatal(err)
	}
	defer service.Close()

	mgr := NewHostUIManager(HostUIOptions{DataDir: dataDir, CoreVersion: "0.2.23"})
	service.UseHostUI(mgr)
	service.UseAttach(AttachConfig{
		DataDir:      dataDir,
		CoreURL:      "http://127.0.0.1:18999",
		PairingToken: strings.Repeat("a", AttachTokenMinLength),
		CoreVersion:  "0.2.23",
	})

	firstStarted := make(chan struct{})
	releaseFirst := make(chan struct{})
	secondDone := make(chan struct{})
	var calls atomic.Int32
	service.reattachFn = func(ctx context.Context, opts AttachOptions) (*AttachResult, error) {
		n := calls.Add(1)
		if opts.DataDir != dataDir {
			t.Errorf("attachFn received DataDir=%q want %q", opts.DataDir, dataDir)
		}
		if n == 1 {
			close(firstStarted)
			<-releaseFirst
			return nil, errors.New("simulated attach failure")
		}
		defer close(secondDone)
		return &AttachResult{Status: "installed"}, nil
	}

	service.TriggerHostUIReattach(context.Background())
	select {
	case <-firstStarted:
	case <-time.After(3 * time.Second):
		t.Fatal("first reattach did not start")
	}

	// Triggering while first run is in flight must queue a follow-up pass.
	service.TriggerHostUIReattach(context.Background())
	close(releaseFirst)

	select {
	case <-secondDone:
	case <-time.After(3 * time.Second):
		t.Fatal("queued second reattach did not run")
	}
	if calls.Load() != 2 {
		t.Fatalf("expected 2 serialized reattach attempts, got %d", calls.Load())
	}

	// Verify the failure event reached the bus and the subsequent success cleared ReattachError.
	page := service.bus.Poll(context.Background(), 0, []string{"host-ui"}, 20*time.Millisecond)
	sawFailedEvent := false
	for _, ev := range page.Events {
		data, _ := json.Marshal(ev.Value)
		if strings.Contains(string(data), "host-ui.reattach-failed") && strings.Contains(string(data), "simulated attach failure") {
			sawFailedEvent = true
		}
	}
	if !sawFailedEvent {
		t.Fatalf("expected host-ui.reattach-failed event on bus, got %+v", page.Events)
	}

	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		if mgr.Status().ReattachError == "" {
			return
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatalf("expected ReattachError to clear after second pass succeeded, got %q", mgr.Status().ReattachError)
}

func TestKAPUnifiedAgentRefCountRejectionAndTaskWatch(t *testing.T) {
	var (
		mu       sync.Mutex
		received []map[string]any
	)
	wsReady := make(chan struct{})
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != NativeAPI+"/ws" {
			http.NotFound(w, r)
			return
		}
		conn, err := websocket.Accept(w, r, &websocket.AcceptOptions{InsecureSkipVerify: true})
		if err != nil {
			return
		}
		defer conn.CloseNow()
		closeOnce(wsReady)
		for {
			_, data, err := conn.Read(r.Context())
			if err != nil {
				return
			}
			var msg map[string]any
			if json.Unmarshal(data, &msg) != nil {
				continue
			}
			mu.Lock()
			received = append(received, msg)
			mu.Unlock()
			switch msg["type"] {
			case "subscribe":
				code := 0
				errMsg := ""
				if ids, ok := msg["agent_ids"].([]any); ok {
					for _, raw := range ids {
						if s, _ := raw.(string); s == "sub-bad" {
							code = 40301
							errMsg = "agent denied"
						}
					}
				}
				resp, _ := json.Marshal(map[string]any{
					"type":       "response",
					"request_id": msg["request_id"],
					"code":       code,
					"msg":        errMsg,
				})
				_ = conn.Write(r.Context(), websocket.MessageText, resp)
			case "task.watch":
				resp, _ := json.Marshal(map[string]any{
					"type":       "response",
					"request_id": msg["request_id"],
					"code":       0,
					"task": map[string]any{
						"task_id": msg["task_id"],
						"status":  "running",
					},
				})
				_ = conn.Write(r.Context(), websocket.MessageText, resp)
			}
		}
	}))
	defer server.Close()

	db, err := storage.Open(filepath.Join(t.TempDir(), "watch.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	kap := NewKAPClient("")
	kap.base = server.URL
	kap.token = "synthetic"
	service, err := NewNativeService(db, kap, t.TempDir(), func() bool { return false })
	if err != nil {
		t.Fatal(err)
	}
	defer service.Close()

	select {
	case <-wsReady:
	case <-time.After(3 * time.Second):
		t.Fatal("websocket never connected")
	}
	connectDeadline := time.Now().Add(3 * time.Second)
	for {
		service.kap.mu.Lock()
		connected := service.kap.socket != nil
		service.kap.mu.Unlock()
		if connected {
			break
		}
		if time.Now().After(connectDeadline) {
			t.Fatal("client websocket handle never became ready")
		}
		time.Sleep(5 * time.Millisecond)
	}

	ctx := context.Background()
	// 1. Default watch and explicit agentIds:["main"] share the same (s1, main) counter,
	//    and the first watch seeds an empty cache entry for s1.
	if _, err := service.Action(ctx, "sessions.watch", json.RawMessage(`{"id":"s1"}`)); err != nil {
		t.Fatalf("first sessions.watch failed: %v", err)
	}
	service.mu.Lock()
	_, cacheSeeded := service.cache["s1"]
	service.mu.Unlock()
	if !cacheSeeded {
		t.Fatal("sessions.watch did not seed session cache for s1")
	}
	if _, err := service.Action(ctx, "sessions.watch", json.RawMessage(`{"id":"s1","agentIds":["main"]}`)); err != nil {
		t.Fatalf("second sessions.watch with explicit main failed: %v", err)
	}
	if refs := service.WatchedSessions()["s1"]; refs != 2 {
		t.Fatalf("expected unified main refcount=2, got %d", refs)
	}
	if _, err := service.Action(ctx, "sessions.unwatch", json.RawMessage(`{"id":"s1","agentIds":["main"]}`)); err != nil {
		t.Fatalf("first unwatch failed: %v", err)
	}
	if refs := service.WatchedSessions()["s1"]; refs != 1 {
		t.Fatalf("expected refcount=1 after releasing one handle, got %d", refs)
	}

	// 2. Rejected agent subscription must return error and NOT stay in kap.watched.
	if _, err := service.Action(ctx, "sessions.watch", json.RawMessage(`{"id":"s1","agentIds":["sub-bad"]}`)); err == nil {
		t.Fatal("expected rejected sub-bad watch to return an error")
	}
	service.kap.mu.Lock()
	_, leaked := service.kap.watched["s1"]["sub-bad"]
	service.kap.mu.Unlock()
	if leaked {
		t.Fatal("rejected agent sub-bad leaked into kap.watched")
	}

	// 3. tasks.watch and tasks.unwatch send task.watch / task.unwatch frames.
	res, err := service.Action(ctx, "tasks.watch", json.RawMessage(`{"id":"s1","agentId":"main","taskId":"task-7","sinceOffset":12,"tailBytes":2048}`))
	if err != nil {
		t.Fatalf("tasks.watch failed: %v", err)
	}
	if raw, _ := json.Marshal(res); !strings.Contains(string(raw), "task-7") {
		t.Fatalf("tasks.watch response missing task-7: %s", raw)
	}
	if _, err := service.Action(ctx, "tasks.unwatch", json.RawMessage(`{"id":"s1","agentId":"main","taskId":"task-7"}`)); err != nil {
		t.Fatalf("tasks.unwatch failed: %v", err)
	}

	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		mu.Lock()
		sawWatch, sawUnwatch := false, false
		for _, f := range received {
			if f["type"] == "task.watch" && f["task_id"] == "task-7" {
				sawWatch = true
			}
			if f["type"] == "task.unwatch" && f["task_id"] == "task-7" {
				sawUnwatch = true
			}
		}
		mu.Unlock()
		if sawWatch && sawUnwatch {
			return
		}
		time.Sleep(15 * time.Millisecond)
	}
	t.Fatal("did not observe both task.watch and task.unwatch frames on wire")
}

func TestSanitizeTaskActivityDropsDescription(t *testing.T) {
	frame := NativeFrame{
		Type:      "task.list",
		SessionID: "s1",
		AgentID:   "main",
		Tasks: []NativeTask{
			{
				TaskID:      "t1",
				Kind:        "shell",
				Status:      "running",
				Description: "curl -H 'Authorization: Bearer secret-token' https://example.com",
				Detached:    boolPtr(true),
			},
		},
	}
	ev := activityForFrame(frame)
	if ev == nil {
		t.Fatal("expected activity event for task.list")
	}
	raw, _ := json.Marshal(ev)
	if strings.Contains(string(raw), "secret-token") || strings.Contains(string(raw), `"description"`) {
		t.Fatalf("sanitized task activity leaked description: %s", raw)
	}
}

func TestRecoveryDoesNotFallbackOn40940AndDetectsUncertainTransport(t *testing.T) {
	if shouldFallbackFromContinue(&NativeError{Status: http.StatusConflict, NativeCode: 40940, Message: "not continuable"}) {
		t.Fatal("40940 non-continuable error must not blindly fall back to sending a user prompt")
	}
	if !shouldFallbackFromContinue(&NativeError{Status: http.StatusNotFound, Message: "not found"}) {
		t.Fatal("404 unsupported :continue endpoint should still fall back")
	}
	if !isUncertainRecoveryError(&kapTransportError{message: "eof", cause: errors.New("eof"), sent: true}) {
		t.Fatal("transport error after request sent must be classified as uncertain")
	}
	if isUncertainRecoveryError(&kapTransportError{message: "dial failed", cause: errors.New("dial"), sent: false}) {
		t.Fatal("transport error before request sent should not be uncertain")
	}
	if isUncertainRecoveryError(&NativeError{Status: http.StatusBadRequest, Message: "bad request"}) {
		t.Fatal("structured NativeError should not be classified as uncertain")
	}
}

func TestHostUIApplyRollsBackAndReattachesOnReattachFailure(t *testing.T) {
	pub, priv, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	keys := map[string]ed25519.PublicKey{"test-key": pub}

	v1Files := map[string][]byte{
		"renderer.js":          []byte("function installNativeRenderer(){ return {status:'installed', v:1}; }"),
		"provider_enhance.js":  []byte("function createProviderEnhance(){ return {v:1}; }"),
		"host/enhancement.js":  []byte("export const v = 1;"),
		"host/enhancement.css": []byte(".v1{color:blue}"),
	}
	v2Files := map[string][]byte{
		"renderer.js":          []byte("function installNativeRenderer(){ throw new Error('broken v2'); }"),
		"provider_enhance.js":  []byte("function createProviderEnhance(){ return {v:2}; }"),
		"host/enhancement.js":  []byte("export const v = 2;"),
		"host/enhancement.css": []byte(".v2{color:red}"),
	}
	arch1, sha1, dig1 := buildTestHostUIArchive(t, v1Files)
	arch2, sha2, dig2 := buildTestHostUIArchive(t, v2Files)
	e1 := HostUIEntry{Version: "0.9.1", MinCoreVersion: "0.2.14", Archive: "host-ui-0.2.15.zip", ArchiveBytes: int64(len(arch1)), ArchiveSHA256: sha1, ContentDigest: dig1}
	e2 := HostUIEntry{Version: "0.9.2", MinCoreVersion: "0.2.14", Archive: "host-ui-0.2.16.zip", ArchiveBytes: int64(len(arch2)), ArchiveSHA256: sha2, ContentDigest: dig2}
	m1 := signTestHostUIManifest(t, priv, "test-key", e1)
	m2 := signTestHostUIManifest(t, priv, "test-key", e2)

	var serveV2 atomic.Bool
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/download/plugins-latest/plugins-manifest.json":
			if serveV2.Load() {
				_, _ = w.Write(m2)
			} else {
				_, _ = w.Write(m1)
			}
		case "/download/plugins-latest/" + e1.Archive:
			_, _ = w.Write(arch1)
		case "/download/plugins-latest/" + e2.Archive:
			_, _ = w.Write(arch2)
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	dataDir := t.TempDir()
	var (
		reattachMu     sync.Mutex
		seenVersions   []string
		failNextAttach bool
	)
	mgr := NewHostUIManager(HostUIOptions{
		DataDir:           dataDir,
		CoreVersion:       "0.2.23",
		ReleaseBaseURL:    srv.URL,
		AllowInsecureHTTP: true,
		OfficialKeys:      keys,
		OnApplyReattach: func(context.Context) error {
			resolved, rErr := ResolveHostUIAssets(dataDir, "0.2.15", keys)
			if rErr != nil {
				return rErr
			}
			reattachMu.Lock()
			seenVersions = append(seenVersions, resolved.Version)
			shouldFail := failNextAttach
			failNextAttach = false
			reattachMu.Unlock()
			if shouldFail {
				return errors.New("renderer v2 threw during attach")
			}
			return nil
		},
	})

	if _, err := mgr.Apply(context.Background()); err != nil {
		t.Fatalf("v1 Apply failed: %v", err)
	}
	serveV2.Store(true)
	if _, err := mgr.Check(context.Background()); err != nil {
		t.Fatalf("v2 Check failed: %v", err)
	}
	reattachMu.Lock()
	failNextAttach = true
	reattachMu.Unlock()

	status, err := mgr.Apply(context.Background())
	if err == nil {
		t.Fatal("expected v2 Apply to fail when host reattach fails")
	}
	if status.Source != "hot-update" || status.ActiveVersion != "0.9.1" {
		t.Fatalf("expected rollback to v1 0.9.1, got %+v", status)
	}
	if status.ReattachError == "" {
		t.Fatalf("expected ReattachError recorded on rollback, got %+v", status)
	}
	reattachMu.Lock()
	versionsCopy := append([]string(nil), seenVersions...)
	reattachMu.Unlock()
	// Sequence: v1 install -> v2 failed attach -> v1 rollback reattach.
	if len(versionsCopy) != 3 || versionsCopy[0] != "0.9.1" || versionsCopy[1] != "0.9.2" || versionsCopy[2] != "0.9.1" {
		t.Fatalf("unexpected reattach version sequence: %v", versionsCopy)
	}

	mgr.SetOnApplyReattach(func(context.Context) error { return nil })
	for i := 0; i < 2; i++ {
		if _, err := mgr.Apply(context.Background()); err != nil {
			t.Fatalf("offline apply %d: %v", i, err)
		}
		previous, err := os.ReadFile(filepath.Join(dataDir, "host-ui", "previous", hostUIManifestAssetName))
		if err != nil || string(previous) != string(m1) {
			t.Fatalf("offline apply %d lost the previous bundle: %v", i, err)
		}
	}
	mgr.SetOnApplyReattach(func(context.Context) error {
		return recordAttachUnlocked(dataDir, &AttachResult{Status: "installed", HostPID: 23})
	})
	if _, err := mgr.Apply(context.Background()); err != nil {
		t.Fatalf("apply with confirmed host binding: %v", err)
	}
	if _, err := os.Stat(filepath.Join(dataDir, "host-ui", "previous")); !os.IsNotExist(err) {
		t.Fatalf("previous not cleaned up after host confirmed binding: %v", err)
	}

}

func TestHostUIApplyAndResetRefuseSymlinkHostUIDir(t *testing.T) {
	outside := t.TempDir()
	outsideActive := filepath.Join(outside, "active")
	if err := os.MkdirAll(outsideActive, 0o700); err != nil {
		t.Fatal(err)
	}
	sentinel := filepath.Join(outsideActive, "keep.txt")
	if err := os.WriteFile(sentinel, []byte("untouched"), 0o600); err != nil {
		t.Fatal(err)
	}
	dataDir := t.TempDir()
	if err := os.Symlink(outside, filepath.Join(dataDir, "host-ui")); err != nil {
		t.Skipf("symlink unavailable: %v", err)
	}

	mgr := NewHostUIManager(HostUIOptions{DataDir: dataDir, CoreVersion: "0.2.23"})
	if _, err := mgr.Reset(context.Background()); err == nil {
		t.Fatal("Reset must refuse symlinked host-ui parent directory")
	}
	if data, err := os.ReadFile(sentinel); err != nil || string(data) != "untouched" {
		t.Fatalf("Reset traversed symlink and modified outside directory: %v %q", err, data)
	}
	if _, err := mgr.CommitActiveBundle([]byte("{}"), map[string][]byte{"renderer.js": []byte("x")}, &HostUIAssets{Source: "embedded"}); err == nil {
		t.Fatal("commitActiveBundle must refuse symlinked host-ui parent directory")
	}
}

func TestKAPReconnectReplayAndUnwatchRaceFree(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != NativeAPI+"/ws" {
			http.NotFound(w, r)
			return
		}
		conn, err := websocket.Accept(w, r, &websocket.AcceptOptions{InsecureSkipVerify: true})
		if err != nil {
			return
		}
		defer conn.CloseNow()
		for {
			_, data, err := conn.Read(r.Context())
			if err != nil {
				return
			}
			var msg map[string]any
			if json.Unmarshal(data, &msg) != nil {
				continue
			}
			if msg["type"] == "subscribe" || msg["type"] == "task.watch" {
				resp, _ := json.Marshal(map[string]any{
					"type":       "response",
					"request_id": msg["request_id"],
					"code":       0,
				})
				_ = conn.Write(r.Context(), websocket.MessageText, resp)
			}
		}
	}))
	defer server.Close()

	kap := NewKAPClient("")
	kap.base = server.URL
	kap.token = "synthetic"
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	// Pre-populate watched set before connection starts, then hammer Watch/Unwatch
	// concurrently while runEventConnection replays and publishes k.socket.
	_ = kap.WatchAgents("s-race", []string{"main"})
	done := make(chan struct{})
	go func() {
		defer close(done)
		_, _ = kap.runEventConnection(ctx, func(NativeFrame) {})
	}()
	for i := 0; i < 20; i++ {
		_ = kap.WatchAgents("s-race", []string{"sub-1"})
		kap.UnwatchAgents("s-race", []string{"sub-1"})
		kap.UnwatchTask("s-race", "main", "t-1")
	}
	cancel()
	<-done
}

func TestHostUISyncReattachSurvivesCallerCancelAndRunsRollbackAfterErrorState(t *testing.T) {
	if !hostPlatformSupported {
		t.Skip("host platform attach unsupported in this build")
	}
	dataDir := t.TempDir()
	db, err := storage.Open(filepath.Join(dataDir, "state.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()

	svc, err := NewNativeService(db, NewKAPClient(""), dataDir, func() bool { return false })
	if err != nil {
		t.Fatal(err)
	}
	defer svc.Close()

	svc.UseAttach(AttachConfig{
		DataDir:      dataDir,
		CoreURL:      "http://127.0.0.1:18080",
		PairingToken: strings.Repeat("a", AttachTokenMinLength),
		CoreVersion:  "0.2.23",
	})
	if err := writeAttachState(dataDir, map[string]any{
		"status": "installed",
		"daily":  true,
		"at":     time.Now().UTC().Format(time.RFC3339Nano),
	}); err != nil {
		t.Fatal(err)
	}

	pub, priv, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	keys := map[string]ed25519.PublicKey{"k1": pub}
	filesV1 := map[string][]byte{
		"renderer.js":          []byte("async function installNativeRenderer() { return 'v1'; }\n"),
		"provider_enhance.js":  []byte("function createProviderEnhance() { return { install() {}, remove() {} }; }\n"),
		"host/enhancement.js":  []byte("export const HOST = 'v1';\n"),
		"host/enhancement.css": []byte(".ekd-v1{}\n"),
	}
	zipV1, shaV1, digV1 := buildTestHostUIArchive(t, filesV1)
	entryV1 := HostUIEntry{Version: "0.9.1", MinCoreVersion: "0.2.23", Archive: "host-ui-0.2.15.zip", ArchiveBytes: int64(len(zipV1)), ArchiveSHA256: shaV1, ContentDigest: digV1}
	manifestV1 := signTestHostUIManifest(t, priv, "k1", entryV1)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case strings.HasSuffix(r.URL.Path, "/plugins-manifest.json"):
			_, _ = w.Write(manifestV1)
		case strings.HasSuffix(r.URL.Path, "/host-ui-0.2.15.zip"):
			_, _ = w.Write(zipV1)
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	reqCtx, cancelReq := context.WithCancel(context.Background())
	defer cancelReq()

	var calls []AttachOptions
	var attachCtxCanceled []bool
	var activeSources []string
	svc.reattachFn = func(attachCtx context.Context, opts AttachOptions) (*AttachResult, error) {
		calls = append(calls, opts)
		resolved, _ := ResolveHostUIAssets(dataDir, "0.2.23", keys)
		activeSources = append(activeSources, resolved.Source)
		if len(calls) == 1 {
			// Simulate old bridge closing HTTP connection mid-attach.
			cancelReq()
			attachCtxCanceled = append(attachCtxCanceled, attachCtx.Err() != nil)
			// Simulate failed attach overwriting attach-state.json with status=error and no daily flag.
			_ = writeAttachState(dataDir, map[string]any{
				"status": "error",
				"at":     time.Now().UTC().Format(time.RFC3339Nano),
			})
			return nil, errors.New("simulated new bundle mount failure")
		}
		attachCtxCanceled = append(attachCtxCanceled, attachCtx.Err() != nil)
		_ = writeAttachState(dataDir, map[string]any{
			"status": "installed",
			"daily":  opts.AllowDailyInstance,
			"at":     time.Now().UTC().Format(time.RFC3339Nano),
		})
		return &AttachResult{Status: "installed"}, nil
	}

	mgr := NewHostUIManager(HostUIOptions{
		DataDir:           dataDir,
		CoreVersion:       "0.2.23",
		ReleaseBaseURL:    srv.URL,
		AllowInsecureHTTP: true,
		OfficialKeys:      keys,
		OnApplyReattach:   svc.ReattachHostUISync,
	})
	if _, err := mgr.Check(reqCtx); err != nil {
		t.Fatalf("Check failed: %v", err)
	}
	if _, err := mgr.Apply(reqCtx); err == nil {
		t.Fatal("expected Apply to fail when initial reattach fails")
	}
	if len(calls) != 2 {
		t.Fatalf("expected 2 attach calls (apply + rollback restore), got %d (%+v)", len(calls), calls)
	}
	if attachCtxCanceled[0] || attachCtxCanceled[1] {
		t.Fatalf("attach context must stay detached from caller HTTP cancel: %v", attachCtxCanceled)
	}
	if !calls[1].AllowDailyInstance || calls[1].SkipCurrent {
		t.Fatalf("rollback reattach must preserve AllowDailyInstance=true and force SkipCurrent=false, got %+v", calls[1])
	}
	if activeSources[0] != "hot-update" || activeSources[1] != "embedded" {
		t.Fatalf("expected apply saw hot-update and rollback restored embedded, got %v", activeSources)
	}
}

func TestHostUIRefusesRuntimeAncestorSymlinkSwap(t *testing.T) {
	base := t.TempDir()
	realParent := filepath.Join(base, "real-parent")
	dataDir := filepath.Join(realParent, "data")
	if err := os.MkdirAll(filepath.Join(dataDir, "host-ui", "active"), 0o700); err != nil {
		t.Fatal(err)
	}
	victimParent := filepath.Join(base, "victim-parent")
	victimActive := filepath.Join(victimParent, "data", "host-ui", "active")
	if err := os.MkdirAll(victimActive, 0o700); err != nil {
		t.Fatal(err)
	}
	sentinel := filepath.Join(victimActive, "victim.txt")
	if err := os.WriteFile(sentinel, []byte("precious"), 0o600); err != nil {
		t.Fatal(err)
	}

	// Construct HostUIManager while realParent is a genuine directory.
	mgr := NewHostUIManager(HostUIOptions{DataDir: dataDir, CoreVersion: "0.2.23"})

	// Now swap the ANCESTOR realParent with a symlink pointing to victimParent
	// (whose leaf `data` and `host-ui` are ordinary non-symlink directories).
	movedAside := filepath.Join(base, "real-parent-moved")
	if err := os.Rename(realParent, movedAside); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(victimParent, realParent); err != nil {
		t.Skipf("symlink unavailable: %v", err)
	}

	if _, err := mgr.Reset(context.Background()); err == nil {
		t.Fatal("Reset must refuse operation after ancestor directory was swapped with a symlink")
	}
	if data, err := os.ReadFile(sentinel); err != nil || string(data) != "precious" {
		t.Fatalf("ancestor symlink swap allowed Reset to touch victim directory: %v %q", err, data)
	}
	if _, err := mgr.CommitActiveBundle([]byte("{}"), map[string][]byte{"renderer.js": []byte("x")}, &HostUIAssets{Source: "embedded"}); err == nil {
		t.Fatal("commitActiveBundle must refuse operation after ancestor directory symlink swap")
	}
}

func TestKAPReplayUpdatesTaskParamsAndPrunesRejectedWatch(t *testing.T) {
	var mu sync.Mutex
	var received []map[string]any

	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != NativeAPI+"/ws" {
			http.NotFound(w, r)
			return
		}
		conn, err := websocket.Accept(w, r, &websocket.AcceptOptions{InsecureSkipVerify: true})
		if err != nil {
			return
		}
		defer conn.CloseNow()
		for {
			_, data, err := conn.Read(r.Context())
			if err != nil {
				return
			}
			var msg map[string]any
			if json.Unmarshal(data, &msg) != nil {
				continue
			}
			mu.Lock()
			received = append(received, msg)
			mu.Unlock()
			if msg["type"] == "task.watch" && msg["task_id"] == "t-param" {
				code := 0
				if off, ok := msg["since_offset"].(float64); ok && off == 999 {
					code = 404 // simulate host rejecting the replayed watch
				}
				resp, _ := json.Marshal(map[string]any{
					"type":       "response",
					"request_id": msg["request_id"],
					"code":       code,
					"msg":        "task not found",
				})
				_ = conn.Write(r.Context(), websocket.MessageText, resp)
			}
		}
	}))
	defer server.Close()

	kap := NewKAPClient("")
	kap.base = server.URL
	kap.token = "synthetic"
	off1 := int64(100)
	_, _ = kap.WatchTask(context.Background(), "s1", "main", "t-param", &off1, nil)

	// Strictly between the first replay pass (since_offset=100) and publishing
	// k.socket, cancel and re-watch the same task with since_offset=999.
	var hooked atomic.Bool
	kap.replayPassHook = func() {
		if hooked.CompareAndSwap(false, true) {
			kap.UnwatchTask("s1", "main", "t-param")
			off2 := int64(999)
			_, _ = kap.WatchTask(context.Background(), "s1", "main", "t-param", &off2, nil)
		}
	}

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	done := make(chan struct{})
	go func() {
		defer close(done)
		_, _ = kap.runEventConnection(ctx, func(NativeFrame) {})
	}()

	deadline := time.Now().Add(3 * time.Second)
	for time.Now().Before(deadline) {
		kap.mu.Lock()
		_, stillWatched := kap.watchedTasks[watchedTaskKey{sessionID: "s1", agentID: "main", taskID: "t-param"}]
		kap.mu.Unlock()
		if !stillWatched {
			break
		}
		time.Sleep(20 * time.Millisecond)
	}
	cancel()
	<-done

	mu.Lock()
	receivedCopy := append([]map[string]any(nil), received...)
	mu.Unlock()

	sawFirst := false
	sawUnwatch := false
	sawUpdatedOffset := false
	for _, m := range receivedCopy {
		if m["type"] == "task.watch" && m["task_id"] == "t-param" {
			if off, ok := m["since_offset"].(float64); ok && off == 100 {
				sawFirst = true
			}
			if off, ok := m["since_offset"].(float64); ok && off == 999 {
				sawUpdatedOffset = true
			}
		}
		if m["type"] == "task.unwatch" && m["task_id"] == "t-param" {
			sawUnwatch = true
		}
	}
	if !sawFirst || !sawUnwatch || !sawUpdatedOffset {
		t.Fatalf("expected initial watch(100) -> unwatch -> watch(999), got received=%+v", receivedCopy)
	}
	kap.mu.Lock()
	_, stillWatched := kap.watchedTasks[watchedTaskKey{sessionID: "s1", agentID: "main", taskID: "t-param"}]
	kap.mu.Unlock()
	if stillWatched {
		t.Fatal("host-rejected replayed task.watch should have been pruned from watchedTasks")
	}
}

func TestTaskOutputPreserves32KiBAndExactOffsetsAcrossChunks(t *testing.T) {
	db, err := storage.Open(filepath.Join(t.TempDir(), "state.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	svc, err := NewNativeService(db, NewKAPClient(""), t.TempDir(), func() bool { return false })
	if err != nil {
		t.Fatal(err)
	}
	defer svc.Close()

	// 1) Standard 32 KiB KAP initial chunk must arrive untouched with exact offset 0.
	payload32k := strings.Repeat("A", 32768)
	svc.applyFrame(NativeFrame{Type: "task.output", SessionID: "s-out", AgentID: "main", TaskID: "t1", Offset: 0, Text: payload32k})
	page1 := svc.bus.Poll(context.Background(), 0, []string{"session:s-out"}, 0)
	if len(page1.Events) != 1 {
		t.Fatalf("expected 1 event for 32 KiB chunk, got %d", len(page1.Events))
	}
	m := page1.Events[0].Value.(map[string]any)
	if m["offset"].(int64) != 0 || len(m["text"].(string)) != 32768 || m["text"].(string) != payload32k {
		t.Fatalf("32 KiB task.output was altered: offset=%v len=%d", m["offset"], len(m["text"].(string)))
	}

	// 2) Oversized 80,000-byte multi-byte UTF-8 frame starting at offset 32768 must
	// split cleanly along UTF-8 boundaries with exact advancing byte offsets and zero loss.
	large := strings.Repeat("你好AB", 10000) // 80,000 bytes (6+2=8 bytes per repeat)
	svc.applyFrame(NativeFrame{Type: "task.output", SessionID: "s-out", AgentID: "main", TaskID: "t1", Offset: 32768, Text: large})
	page2 := svc.bus.Poll(context.Background(), page1.Next, []string{"session:s-out"}, 0)
	var rebuilt strings.Builder
	expectedOffset := int64(32768)
	for _, ev := range page2.Events {
		dm := ev.Value.(map[string]any)
		off := dm["offset"].(int64)
		txt := dm["text"].(string)
		if off != expectedOffset {
			t.Fatalf("offset discontinuity: got %d want %d", off, expectedOffset)
		}
		if !utf8.ValidString(txt) {
			t.Fatalf("chunk at offset %d is not valid UTF-8", off)
		}
		expectedOffset += int64(len(txt))
		rebuilt.WriteString(txt)
	}
	if len(page2.Events) < 2 {
		t.Fatalf("expected oversized output to split into multiple chunks, got %d", len(page2.Events))
	}
	if rebuilt.String() != large {
		t.Fatalf("reconstructed output mismatch: got %d bytes want %d", rebuilt.Len(), len(large))
	}
}

func TestRound3HostUIResetRestoreQuarantineSymlinkAndWindowsBundleHash(t *testing.T) {
	pub, priv, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	keys := map[string]ed25519.PublicKey{"test-key": pub}
	files := map[string][]byte{
		"renderer.js":          []byte("function installNativeRenderer(){ return {status:'installed'}; }"),
		"provider_enhance.js":  []byte("function createProviderEnhance(){ return {}; }"),
		"host/enhancement.js":  []byte("export const v = '0.2.15';"),
		"host/enhancement.css": []byte("body{color:#111;}"),
	}
	archive, archiveSHA, contentDigest := buildTestHostUIArchive(t, files)
	entry := HostUIEntry{
		Version:        "0.9.1",
		MinCoreVersion: "0.2.14",
		Archive:        "host-ui-0.2.15.zip",
		ArchiveBytes:   int64(len(archive)),
		ArchiveSHA256:  archiveSHA,
		ContentDigest:  contentDigest,
	}
	manifestBytes := signTestHostUIManifest(t, priv, "test-key", entry)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case strings.HasSuffix(r.URL.Path, "/plugins-manifest.json"):
			_, _ = w.Write(manifestBytes)
		case strings.HasSuffix(r.URL.Path, "/host-ui-0.2.15.zip"):
			_, _ = w.Write(archive)
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	// 1) Medium #2: Reset failure must restore active bundle and return an error.
	dataDir := t.TempDir()
	failReattach := false
	mgr := NewHostUIManager(HostUIOptions{
		DataDir:           dataDir,
		CoreVersion:       "0.2.23",
		ReleaseBaseURL:    srv.URL,
		AllowInsecureHTTP: true,
		HTTPClient:        srv.Client(),
		OfficialKeys:      keys,
		OnApplyReattach: func(context.Context) error {
			if failReattach {
				return errors.New("reattach failed")
			}
			return nil
		},
	})
	if _, err := mgr.Apply(context.Background()); err != nil {
		t.Fatalf("Apply failed: %v", err)
	}
	failReattach = true
	resetSt, resetErr := mgr.Reset(context.Background())
	if resetErr == nil {
		t.Fatal("Reset must return an error when reattach fails")
	}
	if resetSt.Source != "hot-update" || resetSt.ReattachError == "" {
		t.Fatalf("Reset failure must restore active hot-update bundle and set ReattachError, got %+v", resetSt)
	}
	failReattach = false
	okResetSt, okResetErr := mgr.Reset(context.Background())
	if okResetErr != nil || okResetSt.Source != "embedded" || okResetSt.ReattachError != "" {
		t.Fatalf("Reset must succeed when reattach succeeds, err=%v st=%+v", okResetErr, okResetSt)
	}

	// 2) High 2.2: QuarantineFailedHostUIBundle isolates broken offline bundle and falls back to embedded.
	if _, err := mgr.Apply(context.Background()); err != nil {
		t.Fatalf("second Apply failed: %v", err)
	}
	if err := QuarantineFailedHostUIBundle(dataDir, contentDigest, "外部脚本抛出异常"); err != nil {
		t.Fatalf("QuarantineFailedHostUIBundle failed: %v", err)
	}
	resolved, err := ResolveHostUIAssets(dataDir, "0.2.15", keys)
	if err != nil {
		t.Fatal(err)
	}
	if resolved.Source != "embedded" || !strings.Contains(resolved.FallbackReason, "外部脚本抛出异常") {
		t.Fatalf("expected embedded fallback with quarantine reason, got source=%s reason=%q", resolved.Source, resolved.FallbackReason)
	}

	// 3) Medium #4: ResolveHostUIAssets detects ancestor directory symlink swap after initial pin.
	parent := t.TempDir()
	realBase := filepath.Join(parent, "real")
	otherBase := filepath.Join(parent, "other")
	pinnedDataDir := filepath.Join(realBase, "data")
	otherDataDir := filepath.Join(otherBase, "data")
	if err := os.MkdirAll(pinnedDataDir, 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(filepath.Join(otherDataDir, "host-ui", "active", "files", "host"), 0o700); err != nil {
		t.Fatal(err)
	}
	_ = os.WriteFile(filepath.Join(otherDataDir, "host-ui", "active", hostUIManifestAssetName), manifestBytes, 0o600)
	for name, body := range files {
		_ = os.WriteFile(filepath.Join(otherDataDir, "host-ui", "active", "files", filepath.FromSlash(name)), body, 0o600)
	}
	// Pin original dataDir via ResolveHostUIAssets first.
	if _, err := ResolveHostUIAssets(pinnedDataDir, "0.2.15", keys); err != nil {
		t.Fatal(err)
	}
	// Swap ancestor `realBase` -> symlink pointing to `otherBase`.
	if err := os.RemoveAll(realBase); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(otherBase, realBase); err != nil {
		t.Skipf("symlink unavailable: %v", err)
	}
	afterSwap, err := ResolveHostUIAssets(pinnedDataDir, "0.2.15", keys)
	if err != nil {
		t.Fatal(err)
	}
	if afterSwap.Source != "embedded" || !strings.Contains(afterSwap.FallbackReason, "重定向") {
		t.Fatalf("ResolveHostUIAssets must reject ancestor symlink swap and fall back to embedded, got source=%s reason=%q", afterSwap.Source, afterSwap.FallbackReason)
	}

	// 4) Medium 2.2: Windows CDP bootstrap compares bundleHash before short-circuiting.
	boot := buildWindowsRendererBootstrap(`{"endpoint":"http://127.0.0.1:1","bundleHash":"hash-v2"}`, "function installNativeRenderer(){}")
	if !strings.Contains(boot, "ui?.bundleHash === cfg.bundleHash") {
		t.Fatalf("Windows CDP bootstrap must check ui?.bundleHash === cfg.bundleHash before short-circuiting")
	}
}

func TestRound3KAPReplayRejectionClearsServiceRefsAndCancelSendsTaskUnwatch(t *testing.T) {
	var (
		mu             sync.Mutex
		frames         []map[string]any
		rejectTaskOnce atomic.Bool
		holdTaskWatch  atomic.Bool
	)
	rejectTaskOnce.Store(true)
	allowConnect := make(chan struct{})
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		select {
		case <-allowConnect:
		case <-r.Context().Done():
			return
		}
		conn, err := websocket.Accept(w, r, nil)
		if err != nil {
			return
		}
		defer conn.Close(websocket.StatusNormalClosure, "done")
		for {
			_, data, err := conn.Read(r.Context())
			if err != nil {
				return
			}
			var msg map[string]any
			if json.Unmarshal(data, &msg) != nil {
				continue
			}
			mu.Lock()
			frames = append(frames, msg)
			mu.Unlock()
			typ, _ := msg["type"].(string)
			reqID, _ := msg["request_id"].(string)
			if typ == "task.watch" {
				if holdTaskWatch.Load() {
					// Hold response to simulate client context cancellation before ACK.
					continue
				}
				code := 0
				if rejectTaskOnce.CompareAndSwap(true, false) {
					code = 404
				}
				resp, _ := json.Marshal(map[string]any{"type": "response", "request_id": reqID, "code": code, "msg": "gone"})
				_ = conn.Write(r.Context(), websocket.MessageText, resp)
			} else if typ == "subscribe" {
				resp, _ := json.Marshal(map[string]any{"type": "response", "request_id": reqID, "code": 404, "msg": "session gone"})
				_ = conn.Write(r.Context(), websocket.MessageText, resp)
			}
		}
	}))
	defer srv.Close()

	db, err := storage.Open(filepath.Join(t.TempDir(), "state.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	kap := NewKAPClient("")
	kap.base = srv.URL
	kap.token = "tok-r3"
	svc, err := NewNativeService(db, kap, t.TempDir(), func() bool { return false })
	if err != nil {
		t.Fatal(err)
	}
	defer svc.Close()

	var droppedKinds []string
	var droppedMu sync.Mutex
	svc.UseOnWatchDropped(func(kind, sessionID string, agentIDs []string, taskID string) {
		droppedMu.Lock()
		droppedKinds = append(droppedKinds, kind+":"+sessionID+":"+taskID)
		droppedMu.Unlock()
	})

	// Pre-register watches before connection connects so replay runs and gets rejected by server.
	if _, err := svc.WatchTask(context.Background(), "s-rep", "main", "t-rep", nil, nil); err != nil {
		t.Fatalf("offline WatchTask failed: %v", err)
	}
	if err := svc.WatchSessionAgents("s-rep", []string{"main"}); err != nil {
		t.Fatalf("offline WatchSessionAgents failed: %v", err)
	}
	close(allowConnect)

	deadline := time.Now().Add(4 * time.Second)
	for time.Now().Before(deadline) {
		svc.watchMu.Lock()
		tRefs := svc.taskWatchRefs[watchedTaskKey{sessionID: "s-rep", agentID: "main", taskID: "t-rep"}]
		sRefs := svc.watchRefs["s-rep"]
		svc.watchMu.Unlock()
		if tRefs == 0 && sRefs == 0 {
			break
		}
		time.Sleep(25 * time.Millisecond)
	}
	svc.watchMu.Lock()
	tRefs := svc.taskWatchRefs[watchedTaskKey{sessionID: "s-rep", agentID: "main", taskID: "t-rep"}]
	sRefs := svc.watchRefs["s-rep"]
	svc.watchMu.Unlock()
	if tRefs != 0 || sRefs != 0 {
		t.Fatalf("expected NativeService refcounts cleared on replay rejection, got task=%d sess=%d", tRefs, sRefs)
	}
	droppedMu.Lock()
	gotDropped := append([]string(nil), droppedKinds...)
	droppedMu.Unlock()
	if len(gotDropped) < 2 {
		t.Fatalf("expected onWatchDropped callback for both task and session replay rejections, got %+v", gotDropped)
	}

	// Retry WatchTask must now actually send a fresh task.watch and succeed (rejectTaskOnce already flipped to false).
	if _, err := svc.WatchTask(context.Background(), "s-rep", "main", "t-rep", nil, nil); err != nil {
		t.Fatalf("retry WatchTask after replay rejection failed: %v", err)
	}

	// Medium #9: cancelling WatchTask before response must emit a best-effort task.unwatch.
	holdTaskWatch.Store(true)
	cancelCtx, cancelFn := context.WithTimeout(context.Background(), 120*time.Millisecond)
	defer cancelFn()
	if _, err := svc.WatchTask(cancelCtx, "s-cancel", "main", "t-cancel", nil, nil); err == nil {
		t.Fatal("expected WatchTask to fail on context cancellation")
	}
	unwatchDeadline := time.Now().Add(2 * time.Second)
	sawUnwatch := false
	for time.Now().Before(unwatchDeadline) && !sawUnwatch {
		mu.Lock()
		for _, f := range frames {
			if f["type"] == "task.unwatch" && f["session_id"] == "s-cancel" && f["task_id"] == "t-cancel" {
				sawUnwatch = true
				break
			}
		}
		mu.Unlock()
		if !sawUnwatch {
			time.Sleep(20 * time.Millisecond)
		}
	}
	if !sawUnwatch {
		t.Fatal("expected best-effort task.unwatch frame when WatchTask context is cancelled")
	}
}

type round4TimeoutDarwinCDP struct {
	mu          sync.Mutex
	pid         int
	evalCount   int
	hotStarted  chan struct{}
	sawEmbedded bool
	cancelOnHot context.CancelFunc
}

func (f *round4TimeoutDarwinCDP) Evaluate(ctx context.Context, expression string) (json.RawMessage, error) {
	f.mu.Lock()
	f.evalCount++
	n := f.evalCount
	cancelOnHot := f.cancelOnHot
	f.mu.Unlock()
	switch {
	case n == 1:
		return json.Marshal(map[string]any{
			"pid":        f.pid,
			"type":       "browser",
			"appVersion": "1.5.1",
			"electron":   "40.4.1",
		})
	case n == 2:
		return json.Marshal(map[string]bool{
			"appMounted": true,
			"ptShell":    true,
			"ptBody":     true,
			"sideColumn": true,
			"sideFooter": true,
			"chat":       true,
			"composer":   true,
			"sideChat":   true,
		})
	case expression == darwinBridgeProbeExpression:
		return json.RawMessage(`{"present":false,"cleaned":true,"listening":false,"hasReady":true,"ready":false,"hasChannels":false}`), nil
	case strings.Contains(expression, `globalThis.__ekdNative?.cleanup`):
		return json.RawMessage(`true`), nil
	case strings.Contains(expression, `"hostUiSource":"hot-update"`):
		if f.hotStarted != nil {
			closeOnce(f.hotStarted)
		}
		if cancelOnHot != nil {
			cancelOnHot()
		}
		<-ctx.Done()
		return nil, ctx.Err()
	case strings.Contains(expression, `"hostUiSource":"embedded"`):
		f.mu.Lock()
		f.sawEmbedded = true
		f.mu.Unlock()
		return json.RawMessage(`{"status":"installed","transport":"main-loopback-rpc","protocol":1}`), nil
	default:
		return json.RawMessage(`{}`), nil
	}
}

func (f *round4TimeoutDarwinCDP) Close(context.Context) error { return nil }

func TestRound4ResetReattachRollbackAndHotUITimeoutQuarantine(t *testing.T) {
	pub, priv, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	keys := map[string]ed25519.PublicKey{"test-key": pub}
	v1Files := map[string][]byte{
		"renderer.js":          []byte("function installNativeRenderer(){ return {status:'installed', v:1}; }"),
		"provider_enhance.js":  []byte("function createProviderEnhance(){ return {v:1}; }"),
		"host/enhancement.js":  []byte("export const v = 1;"),
		"host/enhancement.css": []byte(".v1{color:blue}"),
	}
	arch1, sha1, dig1 := buildTestHostUIArchive(t, v1Files)
	e1 := HostUIEntry{
		Version:        "0.9.1",
		MinCoreVersion: "0.2.14",
		Archive:        "host-ui-0.2.15.zip",
		ArchiveBytes:   int64(len(arch1)),
		ArchiveSHA256:  sha1,
		ContentDigest:  dig1,
	}
	m1 := signTestHostUIManifest(t, priv, "test-key", e1)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/download/plugins-latest/plugins-manifest.json":
			_, _ = w.Write(m1)
		case "/download/plugins-latest/" + e1.Archive:
			_, _ = w.Write(arch1)
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	// 1) Medium #3: Reset failure restores active bundle AND invokes rollback reattach.
	dataDir := t.TempDir()
	type reattachCall struct {
		version  string
		rollback bool
	}
	var (
		rcMu             sync.Mutex
		calls            []reattachCall
		failNextNonRB    bool
		failNextRollback bool
	)
	mgr := NewHostUIManager(HostUIOptions{
		DataDir:           dataDir,
		CoreVersion:       "0.2.23",
		ReleaseBaseURL:    srv.URL,
		AllowInsecureHTTP: true,
		OfficialKeys:      keys,
		OnApplyReattach: func(ctx context.Context) error {
			resolved, rErr := ResolveHostUIAssets(dataDir, "0.2.15", keys)
			if rErr != nil {
				return rErr
			}
			rb := isHostUIRollbackReattach(ctx)
			rcMu.Lock()
			calls = append(calls, reattachCall{version: resolved.Version, rollback: rb})
			failNon := !rb && failNextNonRB
			if failNon {
				failNextNonRB = false
			}
			failRB := rb && failNextRollback
			if failRB {
				failNextRollback = false
			}
			rcMu.Unlock()
			if failNon {
				return errors.New("reset embedded reattach failed")
			}
			if failRB {
				return errors.New("rollback external reattach failed")
			}
			return nil
		},
	})
	if _, err := mgr.Apply(context.Background()); err != nil {
		t.Fatalf("Apply v1 failed: %v", err)
	}
	rcMu.Lock()
	failNextNonRB = true
	rcMu.Unlock()
	st, err := mgr.Reset(context.Background())
	if err == nil {
		t.Fatal("expected Reset to fail when embedded reattach fails")
	}
	if st.Source != "hot-update" || st.ActiveVersion != "0.9.1" {
		t.Fatalf("expected active 0.9.1 restored after failed Reset, got %+v", st)
	}
	rcMu.Lock()
	gotCalls := append([]reattachCall(nil), calls...)
	rcMu.Unlock()
	if len(gotCalls) != 3 || gotCalls[1].version != webassets.EmbeddedHostUIVersion || gotCalls[1].rollback || gotCalls[2].version != "0.9.1" || !gotCalls[2].rollback {
		t.Fatalf("expected Reset failure to trigger rollback reattach of 0.9.1, got calls=%+v", gotCalls)
	}
	rcMu.Lock()
	failNextNonRB = true
	failNextRollback = true
	rcMu.Unlock()
	st2, err2 := mgr.Reset(context.Background())
	if err2 == nil || !strings.Contains(st2.ReattachError, "reset embedded reattach failed") || !strings.Contains(st2.ReattachError, "rollback external reattach failed") {
		t.Fatalf("expected joined ReattachError when both Reset and rollback reattach fail, got err=%v status=%+v", err2, st2)
	}

	// 2) High #3 (Darwin): offline bad hot-update that hangs until timeout must quarantine and fall back to embedded.
	SetDefaultHostUIKeys(keys)
	defer SetDefaultHostUIKeys(nil)
	darwinDir := t.TempDir()
	darwinMgr := NewHostUIManager(HostUIOptions{
		DataDir:           darwinDir,
		CoreVersion:       "0.2.23",
		ReleaseBaseURL:    srv.URL,
		AllowInsecureHTTP: true,
		OfficialKeys:      keys,
	})
	if _, err := darwinMgr.Apply(context.Background()); err != nil {
		t.Fatalf("offline Apply failed: %v", err)
	}
	fakeCDP := &round4TimeoutDarwinCDP{pid: 4242, hotStarted: make(chan struct{})}
	timeoutCtx, timeoutCancel := context.WithTimeout(context.Background(), 180*time.Millisecond)
	defer timeoutCancel()
	attachRes, attachErr := runDarwinCDPAttachWithAssets(timeoutCtx, fakeCDP, ProcessInfo{PID: 4242, UID: 501, Started: "100", Executable: "/Applications/Kimi Code.app"}, AttachOptions{
		DataDir:      darwinDir,
		CoreURL:      "http://127.0.0.1:18999",
		PairingToken: strings.Repeat("b", AttachTokenMinLength),
		CoreVersion:  "0.2.23",
	}, "", nil, nil)
	if attachErr != nil {
		t.Fatalf("expected darwin attach to quarantine timed-out hot-update and succeed with embedded, got %v", attachErr)
	}
	if attachRes == nil || !fakeCDP.sawEmbedded {
		t.Fatalf("expected darwin attach retry with embedded assets, got res=%+v sawEmbedded=%v", attachRes, fakeCDP.sawEmbedded)
	}
	afterDarwin, err := ResolveHostUIAssets(darwinDir, "0.2.15", keys)
	if err != nil || afterDarwin.Source != "embedded" || afterDarwin.FallbackReason == "" {
		t.Fatalf("expected timed-out hot-update quarantined on disk, got source=%s reason=%q err=%v", afterDarwin.Source, afterDarwin.FallbackReason, err)
	}

	// Explicit context.Canceled must NOT quarantine active bundle.
	if _, err := darwinMgr.Apply(context.Background()); err != nil {
		t.Fatalf("re-Apply failed: %v", err)
	}
	cancelCtx, cancelFn := context.WithCancel(context.Background())
	fakeCancelCDP := &round4TimeoutDarwinCDP{pid: 4242, cancelOnHot: cancelFn}
	if _, err := runDarwinCDPAttachWithAssets(cancelCtx, fakeCancelCDP, ProcessInfo{PID: 4242, UID: 501, Started: "100", Executable: "/Applications/Kimi Code.app"}, AttachOptions{
		DataDir:      darwinDir,
		CoreURL:      "http://127.0.0.1:18999",
		PairingToken: strings.Repeat("b", AttachTokenMinLength),
		CoreVersion:  "0.2.23",
	}, "", nil, nil); !errors.Is(err, context.Canceled) {
		t.Fatalf("expected explicit context.Canceled to abort without fallback, got %v", err)
	}
	stillHot, err := ResolveHostUIAssets(darwinDir, "0.2.15", keys)
	if err != nil || stillHot.Source != "hot-update" {
		t.Fatalf("explicit cancel must not quarantine active hot-update, got source=%s reason=%q err=%v", stillHot.Source, stillHot.FallbackReason, err)
	}

	// 3) High #3 (Windows CDP): hot-update page eval timeout quarantines and retries embedded in the same call.
	winDir := t.TempDir()
	winMgr := NewHostUIManager(HostUIOptions{
		DataDir:           winDir,
		CoreVersion:       "0.2.23",
		ReleaseBaseURL:    srv.URL,
		AllowInsecureHTTP: true,
		OfficialKeys:      keys,
	})
	if _, err := winMgr.Apply(context.Background()); err != nil {
		t.Fatalf("win offline Apply failed: %v", err)
	}
	pairToken := strings.Repeat("c", AttachTokenMinLength)
	coreMux := http.NewServeMux()
	coreMux.HandleFunc("POST /enhance/v1/pair", func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewEncoder(w).Encode(map[string]any{"sessionToken": strings.Repeat("s", 48)})
	})
	coreMux.HandleFunc("POST /enhance/v1/desktop/bridge-session", func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewEncoder(w).Encode(map[string]any{"bridgeKey": strings.Repeat("b", 48)})
	})
	coreSrv := httptest.NewServer(coreMux)
	defer coreSrv.Close()

	var cdpPort int
	var sawWinEmbedded atomic.Bool
	cdpSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/json/version":
			_ = json.NewEncoder(w).Encode(WindowsCDPVersion{
				Browser:   "Chrome/156.0",
				UserAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) kimi-code-app/1.5.1 Chrome/156.0 Electron/40.4.1 Safari/537.36",
			})
		case "/json/list":
			wsURL := "ws://127.0.0.1:" + strconv.Itoa(cdpPort) + "/devtools/page/main-1"
			_ = json.NewEncoder(w).Encode([]WindowsCDPTarget{
				{ID: "main-1", Type: "page", URL: "app://renderer/sessions/s1", WebSocketDebuggerURL: wsURL},
			})
		case "/devtools/page/main-1":
			conn, accErr := websocket.Accept(w, r, nil)
			if accErr != nil {
				return
			}
			conn.SetReadLimit(32 << 20)
			defer conn.Close(websocket.StatusNormalClosure, "")
			for {
				_, raw, readErr := conn.Read(r.Context())
				if readErr != nil {
					return
				}
				var msg struct {
					ID     int             `json:"id"`
					Method string          `json:"method"`
					Params json.RawMessage `json:"params"`
				}
				if json.Unmarshal(raw, &msg) != nil {
					return
				}
				if msg.Method == "Runtime.evaluate" {
					var p struct {
						Expression string `json:"expression"`
					}
					_ = json.Unmarshal(msg.Params, &p)
					if strings.Contains(p.Expression, `"hostUiSource":"hot-update"`) {
						<-r.Context().Done()
						return
					}
					if strings.Contains(p.Expression, `"hostUiSource":"embedded"`) {
						sawWinEmbedded.Store(true)
					}
					resp, _ := json.Marshal(map[string]any{
						"id": msg.ID,
						"result": map[string]any{
							"result": map[string]any{
								"value": map[string]any{
									"status":    "installed",
									"userAgent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) kimi-code-app/1.5.1 Chrome/156.0 Electron/40.4.1 Safari/537.36",
								},
							},
						},
					})
					_ = conn.Write(r.Context(), websocket.MessageText, resp)
				} else {
					out, _ := json.Marshal(map[string]any{"id": msg.ID, "result": map[string]any{}})
					_ = conn.Write(r.Context(), websocket.MessageText, out)
				}
			}
		}
	}))
	defer cdpSrv.Close()
	parsedCDP, _ := url.Parse(cdpSrv.URL)
	cdpPort, _ = strconv.Atoi(parsedCDP.Port())

	winCtx, winCancel := context.WithTimeout(context.Background(), 220*time.Millisecond)
	defer winCancel()
	winRes, winErr := AttachWindowsCDP(winCtx, WindowsCDPAttachOptions{
		DebugPort:    cdpPort,
		HostPID:      6001,
		CoreURL:      coreSrv.URL,
		PairingToken: pairToken,
		DataDir:      winDir,
		CoreVersion:  "0.2.23",
		Profile:      `C:\Temp\iso-r4`,
	})
	if winErr != nil || winRes == nil || !sawWinEmbedded.Load() {
		t.Fatalf("expected AttachWindowsCDP to quarantine timed-out hot-update and succeed with embedded, got res=%+v err=%v sawEmbedded=%v", winRes, winErr, sawWinEmbedded.Load())
	}
	afterWin, err := ResolveHostUIAssets(winDir, "0.2.15", keys)
	if err != nil || afterWin.Source != "embedded" || afterWin.FallbackReason == "" {
		t.Fatalf("expected Windows timed-out hot-update quarantined on disk, got source=%s reason=%q err=%v", afterWin.Source, afterWin.FallbackReason, err)
	}
}

func TestRound4KAPReplayRejectionConcurrentResubscribeNoRace(t *testing.T) {
	var (
		mu          sync.Mutex
		taskWatches int
		sessWatches int
	)
	wsReady := make(chan struct{})
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		conn, err := websocket.Accept(w, r, nil)
		if err != nil {
			return
		}
		defer conn.Close(websocket.StatusNormalClosure, "done")
		closeOnce(wsReady)
		for {
			_, data, err := conn.Read(r.Context())
			if err != nil {
				return
			}
			var msg map[string]any
			if json.Unmarshal(data, &msg) != nil {
				continue
			}
			typ, _ := msg["type"].(string)
			reqID, _ := msg["request_id"].(string)
			switch typ {
			case "task.watch":
				mu.Lock()
				taskWatches++
				mu.Unlock()
				resp, _ := json.Marshal(map[string]any{
					"type":       "response",
					"request_id": reqID,
					"code":       0,
					"task":       map[string]any{"task_id": msg["task_id"], "status": "running"},
				})
				_ = conn.Write(r.Context(), websocket.MessageText, resp)
			case "subscribe":
				mu.Lock()
				sessWatches++
				mu.Unlock()
				resp, _ := json.Marshal(map[string]any{"type": "response", "request_id": reqID, "code": 0})
				_ = conn.Write(r.Context(), websocket.MessageText, resp)
			}
		}
	}))
	defer srv.Close()

	db, err := storage.Open(filepath.Join(t.TempDir(), "r4.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	kap := NewKAPClient("")
	kap.base = srv.URL
	kap.token = "tok-r4"
	svc, err := NewNativeService(db, kap, t.TempDir(), func() bool { return false })
	if err != nil {
		t.Fatal(err)
	}
	defer svc.Close()

	select {
	case <-wsReady:
	case <-time.After(3 * time.Second):
		t.Fatal("ws did not connect")
	}
	deadline := time.Now().Add(3 * time.Second)
	for time.Now().Before(deadline) {
		kap.mu.Lock()
		ok := kap.socket != nil
		kap.mu.Unlock()
		if ok {
			break
		}
		time.Sleep(5 * time.Millisecond)
	}

	var droppedCount atomic.Int32
	svc.UseOnWatchDropped(func(string, string, []string, string) {
		droppedCount.Add(1)
	})

	if _, err := svc.WatchTask(context.Background(), "s-race", "main", "t-race", nil, nil); err != nil {
		t.Fatalf("initial WatchTask failed: %v", err)
	}
	if err := svc.WatchSessionAgents("s-race", []string{"main"}); err != nil {
		t.Fatalf("initial WatchSessionAgents failed: %v", err)
	}

	kap.mu.Lock()
	delete(kap.watchedTasks, watchedTaskKey{sessionID: "s-race", agentID: "main", taskID: "t-race"})
	delete(kap.watched, "s-race")
	kap.mu.Unlock()

	if _, err := svc.WatchTask(context.Background(), "s-race", "main", "t-race", nil, nil); err != nil {
		t.Fatalf("concurrent retry WatchTask failed: %v", err)
	}
	if err := svc.WatchSessionAgents("s-race", []string{"main"}); err != nil {
		t.Fatalf("concurrent retry WatchSessionAgents failed: %v", err)
	}

	mu.Lock()
	gotTaskWatches, gotSessWatches := taskWatches, sessWatches
	mu.Unlock()
	if gotTaskWatches != 2 || gotSessWatches != 2 {
		t.Fatalf("expected retries after KAP drop to send fresh subscribe/task.watch frames, got task=%d sess=%d", gotTaskWatches, gotSessWatches)
	}

	svc.handleReplayRejected("task", "s-race", []string{"main"}, "t-race")
	svc.handleReplayRejected("session", "s-race", []string{"main"}, "")

	svc.watchMu.Lock()
	tRefs := svc.taskWatchRefs[watchedTaskKey{sessionID: "s-race", agentID: "main", taskID: "t-race"}]
	sRefs := svc.watchRefs["s-race"]
	svc.watchMu.Unlock()
	if tRefs != 1 || sRefs != 1 {
		t.Fatalf("expected refcounts preserved at 1 after late replay rejection callback, got task=%d sess=%d", tRefs, sRefs)
	}
	if droppedCount.Load() != 0 {
		t.Fatalf("expected late replay rejection not to invoke onWatchDropped once re-subscribed, got %d", droppedCount.Load())
	}
}
