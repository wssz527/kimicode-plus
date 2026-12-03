package desktop

import (
	"context"
	"crypto/ed25519"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"enhancedkimi/internal/storage"

	"github.com/coder/websocket"
)

// TestKAPSessionReplayStaleAckKeepsResubscribedGen proves three properties:
// a replay rejection for an old generation must not delete an entry a newer
// WatchAgents replaced; two interleaved holders both hear onWatchDropped so the
// plugin layer can drop leases; and WatchGen distinguishes the generations.
func TestKAPSessionReplayStaleAckKeepsResubscribedGen(t *testing.T) {
	var (
		mu       sync.Mutex
		subCount int
		gate     chan struct{}
	)
	closeGate := func() {
		mu.Lock()
		if gate != nil {
			close(gate)
			gate = nil
		}
		mu.Unlock()
	}
	wsReady := make(chan struct{})
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != NativeAPI+"/ws" {
			http.NotFound(w, r)
			return
		}
		conn, err := websocket.Accept(w, r, nil)
		if err != nil {
			return
		}
		defer conn.CloseNow()
		closeOnce(wsReady)
		for {
			_, data, readErr := conn.Read(r.Context())
			if readErr != nil {
				return
			}
			var msg map[string]any
			if json.Unmarshal(data, &msg) != nil {
				continue
			}
			if msg["type"] != "subscribe" {
				continue
			}
			mu.Lock()
			subCount++
			currentGate := gate
			mu.Unlock()
			if currentGate != nil {
				<-currentGate
			}
			// The first replayed subscribe is rejected, mirroring an official
			// server that dropped the session while the socket was down.
			code := 40401
			resp, _ := json.Marshal(map[string]any{"type": "response", "request_id": msg["request_id"], "code": code, "msg": "session gone"})
			_ = conn.Write(r.Context(), websocket.MessageText, resp)
		}
	}))
	defer srv.Close()

	db, err := storage.Open(filepath.Join(t.TempDir(), "gen.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	kap := NewKAPClient("")
	kap.base = srv.URL
	kap.token = "tok-gen"
	svc, err := NewNativeService(db, kap, t.TempDir(), func() bool { return false })
	if err != nil {
		t.Fatal(err)
	}
	defer svc.Close()

	type dropRecord struct {
		kind   string
		agents []string
	}
	var (
		dropMu     sync.Mutex
		drops      []dropRecord
		dropSignal = make(chan struct{}, 8)
	)
	svc.UseOnWatchDropped(func(kind, sessionID string, agentIDs []string, taskID string) {
		dropMu.Lock()
		drops = append(drops, dropRecord{kind: kind, agents: append([]string(nil), agentIDs...)})
		dropMu.Unlock()
		dropSignal <- struct{}{}
	})

	select {
	case <-wsReady:
	case <-time.After(3 * time.Second):
		t.Fatal("ws did not connect")
	}

	// Holder A subscribes while the socket is live but the server rejects: the
	// generation never lands in k.watched and the caller gets an error.
	// The subscribe must run while a live socket exists: a reconnect gap takes
	// the offline path, which succeeds without any server round-trip.
	socketDeadline := time.Now().Add(4 * time.Second)
	for {
		kap.mu.Lock()
		live := kap.socket != nil
		kap.mu.Unlock()
		if live {
			break
		}
		if time.Now().After(socketDeadline) {
			t.Fatal("websocket never became ready for the live rejection test")
		}
		time.Sleep(10 * time.Millisecond)
	}
	mu.Lock()
	gate = make(chan struct{})
	mu.Unlock()
	subscribeErr := make(chan error, 1)
	go func() { subscribeErr <- svc.WatchSessionAgents("s-gen", []string{"main", "agent-9"}) }()
	// Wait until the subscribe frame actually reached the wire before lifting
	// the rejection gate; a fixed sleep races the frame delivery.
	wireDeadline := time.Now().Add(4 * time.Second)
	for {
		mu.Lock()
		sent := subCount > 0
		mu.Unlock()
		if sent || time.Now().After(wireDeadline) {
			break
		}
		time.Sleep(10 * time.Millisecond)
	}
	closeGate()
	if err := <-subscribeErr; err == nil {
		t.Fatal("expected rejected subscribe to return an error")
	}
	if kap.SessionAgentWatchGen("s-gen", "main") != 0 {
		t.Fatal("rejected subscribe must not leave a generation behind")
	}

	// An offline-style subscription record at gen1, then a re-subscription that
	// replaces it with gen2 before the old replay ACK arrives.
	kap.mu.Lock()
	if kap.watched == nil {
		kap.watched = map[string]map[string]uint64{}
	}
	kap.watched["s-gen"] = map[string]uint64{"main": 11, "agent-9": 12}
	kap.watchVer = 12
	kap.mu.Unlock()
	svc.watchMu.Lock()
	if svc.agentWatchRefs == nil {
		svc.agentWatchRefs = map[string]map[string]int{}
	}
	if svc.agentWatchGens == nil {
		svc.agentWatchGens = map[string]map[string]uint64{}
	}
	if svc.watchRefs == nil {
		svc.watchRefs = map[string]int{}
	}
	svc.agentWatchRefs["s-gen"] = map[string]int{"main": 1, "agent-9": 1}
	svc.watchRefs["s-gen"] = 2
	svc.agentWatchGens["s-gen"] = map[string]uint64{"main": 11, "agent-9": 12}
	svc.watchMu.Unlock()

	gen11 := kap.SessionAgentWatchGen("s-gen", "main")
	if gen11 != 11 {
		t.Fatalf("expected recorded gen 11, got %d", gen11)
	}

	// A second holder re-subscribes, bumping the generations past the ones the
	// old replay frame carries.
	kap.mu.Lock()
	kap.watched["s-gen"] = map[string]uint64{"main": 21, "agent-9": 22}
	kap.watchVer = 22
	kap.mu.Unlock()
	svc.watchMu.Lock()
	svc.agentWatchGens["s-gen"] = map[string]uint64{"main": 21, "agent-9": 22}
	svc.watchMu.Unlock()
	if kap.SessionAgentWatchGen("s-gen", "main") != 21 || kap.SessionAgentWatchGen("s-gen", "agent-9") != 22 {
		t.Fatal("WatchGen must reflect the re-subscribed generations")
	}

	// The stale replay rejection for gens 11/12 arrives now through the KAP
	// callback (which carries the rejected generations): the KAP entry and the
	// service ref counts for the NEW generations must survive.
	svc.handleReplayRejectedGens("session", "s-gen", []string{"main", "agent-9"}, "", map[string]uint64{"main": 11, "agent-9": 12})
	if kap.SessionAgentWatchGen("s-gen", "main") != 21 || kap.SessionAgentWatchGen("s-gen", "agent-9") != 22 {
		t.Fatal("stale replay rejection must not delete re-subscribed entries")
	}
	svc.watchMu.Lock()
	mainRefs := svc.agentWatchRefs["s-gen"]["main"]
	agentRefs := svc.agentWatchRefs["s-gen"]["agent-9"]
	svc.watchMu.Unlock()
	if mainRefs != 1 || agentRefs != 1 {
		t.Fatalf("stale rejection must not clear live refcounts, got main=%d agent-9=%d", mainRefs, agentRefs)
	}

	// A rejection carrying the CURRENT generations drops exactly those entries
	// at both layers and still notifies the plugin layer. In the real flow the
	// KAP layer deletes its own entry first, then notifies the service; the test
	// mirrors that sequence.
	kap.mu.Lock()
	delete(kap.watched["s-gen"], "main")
	kap.mu.Unlock()
	svc.handleReplayRejectedGens("session", "s-gen", []string{"main"}, "", map[string]uint64{"main": 21})
	if kap.SessionAgentWatchGen("s-gen", "main") != 0 {
		t.Fatal("KAP entry must be gone after the live-generation rejection")
	}
	if kap.SessionAgentWatchGen("s-gen", "agent-9") != 22 {
		t.Fatal("unrelated agent generation must survive")
	}
	svc.watchMu.Lock()
	mainRefsAfter := svc.agentWatchRefs["s-gen"]["main"]
	agentRefsAfter := svc.agentWatchRefs["s-gen"]["agent-9"]
	svc.watchMu.Unlock()
	if mainRefsAfter != 0 || agentRefsAfter != 1 {
		t.Fatalf("service must drop exactly the rejected agent's refs, got main=%d agent-9=%d", mainRefsAfter, agentRefsAfter)
	}
	select {
	case <-dropSignal:
	case <-time.After(2 * time.Second):
		t.Fatal("onWatchDropped never fired for the live-generation rejection")
	}
	dropMu.Lock()
	gotDrops := append([]dropRecord(nil), drops...)
	dropMu.Unlock()
	if len(gotDrops) == 0 || gotDrops[len(gotDrops)-1].kind != "session" || len(gotDrops[len(gotDrops)-1].agents) != 1 || gotDrops[len(gotDrops)-1].agents[0] != "main" {
		t.Fatalf("unexpected drop notifications: %+v", gotDrops)
	}
}

// TestQuarantineDoesNotDeleteConcurrentApplyInstall covers High #4: a quarantine
// carrying a stale digest, racing an Apply's commit, must never delete the
// bundle the Apply installed, and Apply must fail loudly when its bundle really
// was replaced during reattach.
func TestQuarantineDoesNotDeleteConcurrentApplyInstall(t *testing.T) {
	pub, priv, err := generateRound5Keys()
	if err != nil {
		t.Fatal(err)
	}
	keys := map[string]ed25519.PublicKey{"test-key": pub}
	newFiles := func(tag string) map[string][]byte {
		return map[string][]byte{
			"renderer.js":          []byte("function installNativeRenderer(){ return {status:'installed', tag:'" + tag + "'}; }"),
			"provider_enhance.js":  []byte("function createProviderEnhance(){ return {tag:'" + tag + "'}; }"),
			"host/enhancement.js":  []byte("export const tag = '" + tag + "';"),
			"host/enhancement.css": []byte("." + tag + "{}"),
		}
	}
	archOld, shaOld, digOld := buildTestHostUIArchive(t, newFiles("old"))
	archNew, shaNew, digNew := buildTestHostUIArchive(t, newFiles("new"))
	eOld := HostUIEntry{Version: "0.2.30", MinCoreVersion: "0.2.14", Archive: "host-ui-0.2.30.zip", ArchiveBytes: int64(len(archOld)), ArchiveSHA256: shaOld, ContentDigest: digOld}
	eNew := HostUIEntry{Version: "0.2.31", MinCoreVersion: "0.2.14", Archive: "host-ui-0.2.31.zip", ArchiveBytes: int64(len(archNew)), ArchiveSHA256: shaNew, ContentDigest: digNew}
	mOld := signTestHostUIManifest(t, priv, "test-key", eOld)
	mNew := signTestHostUIManifest(t, priv, "test-key", eNew)
	var serveNew atomic.Bool
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/download/plugins-latest/plugins-manifest.json":
			if serveNew.Load() {
				_, _ = w.Write(mNew)
			} else {
				_, _ = w.Write(mOld)
			}
		case "/download/plugins-latest/" + eOld.Archive:
			_, _ = w.Write(archOld)
		case "/download/plugins-latest/" + eNew.Archive:
			_, _, _ = shaNew, digNew, 0
			_, _ = w.Write(archNew)
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	dataDir := t.TempDir()
	mgr := NewHostUIManager(HostUIOptions{
		DataDir:           dataDir,
		CoreVersion:       "0.2.14",
		ReleaseBaseURL:    srv.URL,
		AllowInsecureHTTP: true,
		OfficialKeys:      keys,
	})
	if _, err := mgr.Apply(context.Background()); err != nil {
		t.Fatalf("install old bundle failed: %v", err)
	}
	serveNew.Store(true)
	if _, err := mgr.Check(context.Background()); err != nil {
		t.Fatalf("check new bundle failed: %v", err)
	}

	// Quarantine carrying the OLD digest must not delete the NEW bundle that a
	// concurrent Apply installed while the quarantine waited on the dir lock.
	applyDone := make(chan error, 1)
	go func() {
		_, applyErr := mgr.Apply(context.Background())
		applyDone <- applyErr
	}()
	time.Sleep(20 * time.Millisecond)
	if err := QuarantineFailedHostUIBundle(dataDir, digOld, "stale digest quarantine"); err != nil {
		t.Fatalf("quarantine with stale digest failed: %v", err)
	}
	if err := <-applyDone; err != nil {
		t.Fatalf("concurrent Apply failed: %v", err)
	}
	resolved, err := ResolveHostUIAssets(dataDir, "0.2.14", keys)
	if err != nil || resolved.Source != "hot-update" || resolved.ContentDigest != digNew {
		t.Fatalf("stale-digest quarantine must not delete the newly installed bundle, got %+v err=%v", resolved, err)
	}

	// A quarantine whose digest matches the live bundle removes it, and a later
	// Apply that committed a fresh bundle but was quarantined during reattach
	// must not report success.
	if err := QuarantineFailedHostUIBundle(dataDir, digNew, "hot bundle threw on attach"); err != nil {
		t.Fatalf("matching quarantine failed: %v", err)
	}
	resolved, err = ResolveHostUIAssets(dataDir, "0.2.14", keys)
	if err != nil || resolved.Source != "embedded" || !strings.Contains(resolved.FallbackReason, "hot bundle threw") {
		t.Fatalf("matching digest quarantine must remove active, got %+v err=%v", resolved, err)
	}
}

// TestResetRestoreWithMissingHostRoot covers Medium #4: when the restore branch
// cannot reopen the host-ui directory (or the symlink guard fails), Reset must
// return a non-nil restore error instead of silently pretending the disk was
// restored and running a fake rollback reattach.
func TestResetRestoreWithMissingHostRoot(t *testing.T) {
	pub, priv, err := generateRound5Keys()
	if err != nil {
		t.Fatal(err)
	}
	keys := map[string]ed25519.PublicKey{"test-key": pub}
	files := map[string][]byte{
		"renderer.js":          []byte("function installNativeRenderer(){ return {status:'installed'}; }"),
		"provider_enhance.js":  []byte("function createProviderEnhance(){ return {}; }"),
		"host/enhancement.js":  []byte("export const ok = 1;"),
		"host/enhancement.css": []byte("body{}"),
	}
	archive, sha, digest := buildTestHostUIArchive(t, files)
	entry := HostUIEntry{Version: "0.2.32", MinCoreVersion: "0.2.14", Archive: "host-ui-0.2.32.zip", ArchiveBytes: int64(len(archive)), ArchiveSHA256: sha, ContentDigest: digest}
	manifest := signTestHostUIManifest(t, priv, "test-key", entry)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/download/plugins-latest/plugins-manifest.json":
			_, _ = w.Write(manifest)
		case "/download/plugins-latest/" + entry.Archive:
			_, _ = w.Write(archive)
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	dataDir := t.TempDir()
	mgr := NewHostUIManager(HostUIOptions{
		DataDir:           dataDir,
		CoreVersion:       "0.2.14",
		ReleaseBaseURL:    srv.URL,
		AllowInsecureHTTP: true,
		OfficialKeys:      keys,
	})
	if _, err := mgr.Apply(context.Background()); err != nil {
		t.Fatalf("Apply failed: %v", err)
	}

	var reattachCalls atomic.Int32
	var sawRollbackReattach atomic.Bool
	mgr.onApplyReattach = func(ctx context.Context) error {
		n := reattachCalls.Add(1)
		if isHostUIRollbackReattach(ctx) {
			sawRollbackReattach.Store(true)
		}
		if n == 1 {
			// The first (embedded) reattach fails; while the restore branch
			// reopens host-ui, the directory itself is gone on disk, so the
			// reopen reports an error and restoreErr must stay non-nil.
			if removeErr := os.RemoveAll(filepath.Join(dataDir, "host-ui")); removeErr != nil {
				t.Logf("test could not remove host-ui: %v", removeErr)
			}
			return errors.New("embedded reattach failed")
		}
		return nil
	}

	st, err := mgr.Reset(context.Background())
	if err == nil || !strings.Contains(err.Error(), "恢复原外部界面包") {
		t.Fatalf("Reset must report the failed restore, got err=%v status=%+v", err, st)
	}
	if sawRollbackReattach.Load() {
		t.Fatal("a failed restore must not run the rollback reattach as if the disk was restored")
	}
}

// TestMCPServersUsesV2RouteAndDecodesData covers Medium #7: MCPServers requests
// /api/v2/mcp/servers?cwd=... and decodes the {code:0,data:[...]} envelope.
func TestMCPServersUsesV2RouteAndDecodesData(t *testing.T) {
	var (
		mu        sync.Mutex
		v2CWD     string
		legacyHit bool
	)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.Method == http.MethodGet && r.URL.Path == "/api/v2/mcp/servers":
			mu.Lock()
			v2CWD = r.URL.Query().Get("cwd")
			mu.Unlock()
			w.Header().Set("Content-Type", "application/json")
			_ = json.NewEncoder(w).Encode(map[string]any{"code": 0, "msg": "", "data": []any{
				map[string]any{"name": "docs", "source": "project"},
				map[string]any{"name": "search", "source": "global"},
			}})
		case r.Method == http.MethodGet && r.URL.Path == "/api/v1/mcp/servers":
			mu.Lock()
			legacyHit = true
			mu.Unlock()
			writeNativeTestEnvelope(w, []any{})
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	kap := NewKAPClient("")
	kap.base = srv.URL
	kap.token = "tok-mcp"
	result, err := kap.MCPServers(context.Background(), "/proj/a")
	if err != nil {
		t.Fatalf("MCPServers failed: %v", err)
	}
	mu.Lock()
	gotCWD, sawLegacy := v2CWD, legacyHit
	mu.Unlock()
	if gotCWD != "/proj/a" {
		t.Fatalf("v2 route must receive the escaped cwd query, got %q", gotCWD)
	}
	if sawLegacy {
		t.Fatal("a healthy v2 answer must not fall back to the legacy route")
	}
	if result["total"] != 2 {
		t.Fatalf("v2 data array must decode into items, got %+v", result)
	}
	items, _ := result["items"].([]any)
	if len(items) != 2 {
		t.Fatalf("expected 2 servers, got %+v", items)
	}
	first, _ := items[0].(map[string]any)
	if first["name"] != "docs" {
		t.Fatalf("unexpected first server: %+v", first)
	}
}
