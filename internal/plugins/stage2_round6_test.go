package plugins

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"os"
	"path/filepath"
	"sync"
	"testing"
	"time"

	"enhancedkimi/internal/storage"
)

func TestDisableAndUninstallKeepPendingBackupWhenDBWriteFails(t *testing.T) {
	ctx := context.Background()
	root := t.TempDir()
	db, err := storage.Open(filepath.Join(root, "state.db"))
	if err != nil {
		t.Fatal(err)
	}
	v1Files := map[string][]byte{
		"plugin.json": []byte(`{"id":"kimicode-plus.r6db","name":"R6DB","version":"1.0.0","apiVersion":2,"hostVersions":["1.*"],"entry":{"renderer":"renderer.js"},"capabilities":["ui:thinking"]}`),
		"renderer.js": []byte("export function activate() {}\n"),
		"LICENSE":     []byte("MIT\n"),
	}
	m, err := New(db, func() bool { return false }, WithDataDir(root), WithHostVersion("1.5.1"))
	if err != nil {
		t.Fatal(err)
	}
	defer m.Close()
	if err := m.ReleaseBundled(ctx, map[string]map[string][]byte{"kimicode-plus.r6db": v1Files}); err != nil {
		t.Fatal(err)
	}
	if _, err := m.Enable(ctx, "kimicode-plus.r6db"); err != nil {
		t.Fatal(err)
	}

	target := filepath.Join(root, "plugins", "kimicode-plus.r6db")
	backup := target + ".previous"
	if err := os.MkdirAll(backup, 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(backup, "marker.txt"), []byte("keep"), 0o600); err != nil {
		t.Fatal(err)
	}
	tx := updateTransaction{
		PluginID: "kimicode-plus.r6db", Phase: "pending_activation",
		OldVersion: "1.0.0", OldName: "R6DB", OldManifest: v1Files["plugin.json"],
		OldCapabilities: []string{"ui:thinking"}, OldSource: SourceBundled,
		OldDesired: true, NewVersion: "2.0.0",
	}
	if err := writeUpdateTx(target, tx); err != nil {
		t.Fatal(err)
	}
	m.mu.Lock()
	m.entries["kimicode-plus.r6db"].pendingUpdate = &tx
	m.mu.Unlock()

	_ = db.Close()

	if err := m.Disable(ctx, "kimicode-plus.r6db"); err == nil {
		t.Fatal("expected Disable to fail when DB is closed")
	}
	if _, err := os.Stat(backup); err != nil {
		t.Fatalf(".previous backup must survive failed Disable DB write: %v", err)
	}
	if _, err := os.Stat(updateTxPath(target)); err != nil {
		t.Fatalf(".update-tx.json must survive failed Disable DB write: %v", err)
	}
	m.mu.Lock()
	hasPendingAfterDisable := m.entries["kimicode-plus.r6db"].pendingUpdate != nil
	m.mu.Unlock()
	if !hasPendingAfterDisable {
		t.Fatal("in-memory pendingUpdate must survive failed Disable DB write")
	}

	if err := m.Uninstall(ctx, "kimicode-plus.r6db"); err == nil {
		t.Fatal("expected Uninstall to fail when DB is closed")
	}
	if _, err := os.Stat(backup); err != nil {
		t.Fatalf(".previous backup must survive failed Uninstall DB write: %v", err)
	}
	if _, err := os.Stat(updateTxPath(target)); err != nil {
		t.Fatalf(".update-tx.json must survive failed Uninstall DB write: %v", err)
	}
}

func TestReportReadyFromPopoutDoesNotCommitPendingUpdate(t *testing.T) {
	ctx := context.Background()
	root := t.TempDir()
	db, err := storage.Open(filepath.Join(root, "state.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	files := map[string][]byte{
		"plugin.json": []byte(`{"id":"kimicode-plus.r6pop","name":"R6Pop","version":"2.0.0","apiVersion":2,"hostVersions":["1.*"],"entry":{"renderer":"renderer.js"},"capabilities":["ui:thinking"]}`),
		"renderer.js": []byte("export function activate() {}\n"),
		"LICENSE":     []byte("MIT\n"),
	}
	m, err := New(db, func() bool { return false }, WithDataDir(root), WithHostVersion("1.5.1"))
	if err != nil {
		t.Fatal(err)
	}
	defer m.Close()
	if err := m.ReleaseBundled(ctx, map[string]map[string][]byte{"kimicode-plus.r6pop": files}); err != nil {
		t.Fatal(err)
	}
	enabled, err := m.Enable(ctx, "kimicode-plus.r6pop")
	if err != nil {
		t.Fatal(err)
	}
	target := filepath.Join(root, "plugins", "kimicode-plus.r6pop")
	backup := target + ".previous"
	if err := os.MkdirAll(backup, 0o700); err != nil {
		t.Fatal(err)
	}
	m.mu.Lock()
	rev := m.entries["kimicode-plus.r6pop"].revision
	tx := updateTransaction{PluginID: "kimicode-plus.r6pop", Phase: "pending_activation", OldVersion: "1.0.0", NewVersion: "2.0.0", NewRevision: rev}
	m.entries["kimicode-plus.r6pop"].pendingUpdate = &tx
	m.mu.Unlock()
	if err := writeUpdateTx(target, tx); err != nil {
		t.Fatal(err)
	}

	popPayload, _ := json.Marshal(map[string]any{"revision": rev, "surface": "popout"})
	res, err := m.runAction(ctx, "kimicode-plus.r6pop", enabled.Token, "report.ready", popPayload, nil)
	if err != nil {
		t.Fatalf("popout report.ready failed: %v", err)
	}
	resMap, _ := res.(map[string]any)
	if resMap["committed"] == true {
		t.Fatalf("popout report.ready must never commit pending update: %+v", resMap)
	}
	if _, err := os.Stat(backup); err != nil {
		t.Fatalf(".previous must remain intact after popout report.ready: %v", err)
	}

	hostPayload, _ := json.Marshal(map[string]any{"revision": rev, "surface": "host"})
	res2, err := m.runAction(ctx, "kimicode-plus.r6pop", enabled.Token, "report.ready", hostPayload, nil)
	if err != nil {
		t.Fatalf("host report.ready failed: %v", err)
	}
	res2Map, _ := res2.(map[string]any)
	if res2Map["committed"] != true {
		t.Fatalf("main host report.ready must commit pending update: %+v", res2Map)
	}
	if _, err := os.Stat(backup); !os.IsNotExist(err) {
		t.Fatalf(".previous should be removed after main host report.ready: %v", err)
	}
}

// TestReportReadySurfaceGatesConfirmPendingUpdate pins the surface contract:
// only surface="host" confirms a pending official update and clears `.previous`.
// A legacy unsigned report with no surface, a malformed JSON body, or a popout
// report must all keep the backup intact, and malformed JSON must be refused
// outright rather than silently treated as a host activation.
func TestReportReadySurfaceGatesConfirmPendingUpdate(t *testing.T) {
	type surfaceCase struct {
		name     string
		payload  json.RawMessage
		wantErr  bool
		checkRes func(t *testing.T, res map[string]any)
	}
	cases := []surfaceCase{
		{
			name:    "missing surface keeps backup",
			payload: json.RawMessage(`{"revision":10}`),
			checkRes: func(t *testing.T, res map[string]any) {
				t.Helper()
				if res["confirmed"] != false || res["committed"] != false || res["ignored"] != true {
					t.Fatalf("missing surface must ignore without confirming: %+v", res)
				}
			},
		},
		{
			name:    "malformed json refused",
			payload: json.RawMessage(`{"revision":10,"surface":"host"`),
			wantErr: true,
		},
		{
			name:    "wrong type json refused",
			payload: json.RawMessage(`{"revision":10,"surface":true}`),
			wantErr: true,
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			ctx := context.Background()
			root := t.TempDir()
			db, err := storage.Open(filepath.Join(root, "state.db"))
			if err != nil {
				t.Fatal(err)
			}
			defer db.Close()
			files := map[string][]byte{
				"plugin.json": []byte(`{"id":"kimicode-plus.r6gate","name":"R6Gate","version":"2.0.0","apiVersion":2,"hostVersions":["1.*"],"entry":{"renderer":"renderer.js"},"capabilities":["ui:thinking"]}`),
				"renderer.js": []byte("export function activate() {}\n"),
				"LICENSE":     []byte("MIT\n"),
			}
			m, err := New(db, func() bool { return false }, WithDataDir(root), WithHostVersion("1.5.1"))
			if err != nil {
				t.Fatal(err)
			}
			defer m.Close()
			if err := m.ReleaseBundled(ctx, map[string]map[string][]byte{"kimicode-plus.r6gate": files}); err != nil {
				t.Fatal(err)
			}
			enabled, err := m.Enable(ctx, "kimicode-plus.r6gate")
			if err != nil {
				t.Fatal(err)
			}
			target := filepath.Join(root, "plugins", "kimicode-plus.r6gate")
			backup := target + ".previous"
			if err := os.MkdirAll(backup, 0o700); err != nil {
				t.Fatal(err)
			}
			m.mu.Lock()
			tx := updateTransaction{PluginID: "kimicode-plus.r6gate", Phase: "pending_activation", OldVersion: "1.0.0", NewVersion: "2.0.0", NewRevision: 10}
			m.entries["kimicode-plus.r6gate"].pendingUpdate = &tx
			m.mu.Unlock()
			if err := writeUpdateTx(target, tx); err != nil {
				t.Fatal(err)
			}

			res, err := m.runAction(ctx, "kimicode-plus.r6gate", enabled.Token, "report.ready", tc.payload, nil)
			if tc.wantErr {
				var apiErr *Error
				if !errors.As(err, &apiErr) || apiErr.Status != http.StatusBadRequest {
					t.Fatalf("expected 400 for malformed report.ready body, got err=%v res=%v", err, res)
				}
			} else if err != nil {
				t.Fatalf("report.ready failed: %v", err)
			}
			if _, err := os.Stat(backup); err != nil {
				t.Fatalf(".previous must stay intact when the report is not from the host: %v", err)
			}
			if _, err := os.Stat(updateTxPath(target)); err != nil {
				t.Fatalf("update-tx.json must stay intact when the report is not from the host: %v", err)
			}
			if !tc.wantErr && tc.checkRes != nil {
				resMap, _ := res.(map[string]any)
				tc.checkRes(t, resMap)
			}
			m.mu.Lock()
			stillPending := m.entries["kimicode-plus.r6gate"].pendingUpdate != nil
			m.mu.Unlock()
			if !stillPending {
				t.Fatal("pending update must survive a report that is not from the host")
			}
		})
	}

	// A popout surface keeps reporting its dedicated ignored answer.
	ctx := context.Background()
	root := t.TempDir()
	db, err := storage.Open(filepath.Join(root, "state.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	files := map[string][]byte{
		"plugin.json": []byte(`{"id":"kimicode-plus.r6gate2","name":"R6Gate2","version":"2.0.0","apiVersion":2,"hostVersions":["1.*"],"entry":{"renderer":"renderer.js"},"capabilities":["ui:thinking"]}`),
		"renderer.js": []byte("export function activate() {}\n"),
		"LICENSE":     []byte("MIT\n"),
	}
	m, err := New(db, func() bool { return false }, WithDataDir(root), WithHostVersion("1.5.1"))
	if err != nil {
		t.Fatal(err)
	}
	defer m.Close()
	if err := m.ReleaseBundled(ctx, map[string]map[string][]byte{"kimicode-plus.r6gate2": files}); err != nil {
		t.Fatal(err)
	}
	enabled, err := m.Enable(ctx, "kimicode-plus.r6gate2")
	if err != nil {
		t.Fatal(err)
	}
	target := filepath.Join(root, "plugins", "kimicode-plus.r6gate2")
	backup := target + ".previous"
	if err := os.MkdirAll(backup, 0o700); err != nil {
		t.Fatal(err)
	}
	m.mu.Lock()
	rev := m.entries["kimicode-plus.r6gate2"].revision
	tx := updateTransaction{PluginID: "kimicode-plus.r6gate2", Phase: "pending_activation", OldVersion: "1.0.0", NewVersion: "2.0.0", NewRevision: rev}
	m.entries["kimicode-plus.r6gate2"].pendingUpdate = &tx
	m.mu.Unlock()
	if err := writeUpdateTx(target, tx); err != nil {
		t.Fatal(err)
	}

	popPayload, _ := json.Marshal(map[string]any{"revision": rev, "surface": "popout"})
	res, err := m.runAction(ctx, "kimicode-plus.r6gate2", enabled.Token, "report.ready", popPayload, nil)
	if err != nil {
		t.Fatalf("popout report.ready failed: %v", err)
	}
	resMap, _ := res.(map[string]any)
	if resMap["ignored"] != "popout" || resMap["committed"] != false {
		t.Fatalf("popout must keep its ignored answer without committing: %+v", resMap)
	}
	if _, err := os.Stat(backup); err != nil {
		t.Fatalf(".previous must survive a popout report: %v", err)
	}

	hostPayload, _ := json.Marshal(map[string]any{"revision": rev, "surface": "host"})
	res2, err := m.runAction(ctx, "kimicode-plus.r6gate2", enabled.Token, "report.ready", hostPayload, nil)
	if err != nil {
		t.Fatalf("host report.ready failed: %v", err)
	}
	res2Map, _ := res2.(map[string]any)
	if res2Map["confirmed"] != true || res2Map["committed"] != true {
		t.Fatalf("host surface must confirm the pending update: %+v", res2Map)
	}
	if _, err := os.Stat(backup); !os.IsNotExist(err) {
		t.Fatalf(".previous should be removed after the host confirms: %v", err)
	}
}

type r6MixedAgentCore struct {
	mu          sync.Mutex
	sessGen     map[string]uint64
	unwatchMain int
	unwatchA    int
	unwatchB    int
	unwatchC    int
	failUnwatch bool
}

func (c *r6MixedAgentCore) Action(_ context.Context, action string, payload json.RawMessage) (any, error) {
	var body struct {
		ID       string   `json:"id"`
		AgentIDs []string `json:"agentIds"`
	}
	_ = json.Unmarshal(payload, &body)
	c.mu.Lock()
	defer c.mu.Unlock()
	switch action {
	case "sessions.watch":
		if len(body.AgentIDs) == 0 {
			c.sessGen[body.ID+"|main"]++
		}
		for _, aid := range body.AgentIDs {
			c.sessGen[body.ID+"|"+aid]++
		}
		return map[string]any{"watching": true}, nil
	case "sessions.unwatch":
		if c.failUnwatch {
			return nil, errors.New("injected unwatch failure")
		}
		if len(body.AgentIDs) == 0 {
			c.unwatchMain++
			delete(c.sessGen, body.ID+"|main")
		}
		for _, aid := range body.AgentIDs {
			switch aid {
			case "main":
				c.unwatchMain++
			case "agent-a":
				c.unwatchA++
			case "agent-b":
				c.unwatchB++
			case "agent-c":
				c.unwatchC++
			}
			delete(c.sessGen, body.ID+"|"+aid)
		}
		return map[string]any{"watching": false}, nil
	}
	return map[string]any{"ok": true}, nil
}

func (c *r6MixedAgentCore) Events() EventSource { return nil }
func (c *r6MixedAgentCore) WatchActive(kind, sid, aid, _ string) bool {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.sessGen[sid+"|"+aid] != 0
}
func (c *r6MixedAgentCore) WatchGen(kind, sid, aid, _ string) uint64 {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.sessGen[sid+"|"+aid]
}

func TestMixedSessionAgentUnwatchForwardsCurrentAndSkipsStale(t *testing.T) {
	ctx := context.Background()
	core := &r6MixedAgentCore{sessGen: map[string]uint64{}}
	m, _ := testManager(t, func() bool { return false })
	m.UseCore(core)
	id := "kimicode-plus.r6watch"
	caps := []string{CapSessionsRead}
	src := writePluginDir(t, t.TempDir(), manifestFor(id, 2, caps), nil)
	if _, err := m.Install(ctx, InstallRequest{
		Root: src, PackageDigest: previewDigest(t, m, src), Capabilities: &caps, ConfirmPrivileged: true,
	}); err != nil {
		t.Fatal(err)
	}
	enabled, err := m.Enable(ctx, id)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := m.sessionWatch(ctx, id, enabled.Token, "sess-mix", []string{"agent-a", "agent-b"}, true); err != nil {
		t.Fatal(err)
	}
	// Bump only agent-a's generation; agent-b stays on this plugin's original generation.
	core.mu.Lock()
	core.sessGen["sess-mix|agent-a"]++
	core.mu.Unlock()

	if _, err := m.sessionWatch(ctx, id, enabled.Token, "sess-mix", []string{"agent-a", "agent-b"}, false); err != nil {
		t.Fatal(err)
	}
	core.mu.Lock()
	defer core.mu.Unlock()
	if core.unwatchA != 0 {
		t.Fatalf("stale agent-a unwatch must not be forwarded to core; unwatchA=%d", core.unwatchA)
	}
	if core.unwatchB != 1 {
		t.Fatalf("current agent-b unwatch must be forwarded to core; unwatchB=%d", core.unwatchB)
	}
}

// TestMixedUnwatchDropsAllHandlesOfExpiredAgentAndPreservesOthers covers the
// multi-handle hazard: one plugin holds two handles on agent-a and one on
// agent-c, all three under the same lease generation. After agent-a's
// generation changes, the first unwatch must retire agent-a's whole local
// count without forwarding anything to the core, a second unwatch of agent-a
// must be a no-op rather than cancel the re-subscription someone else opened,
// and agent-c's current lease must still forward exactly one unwatch.
func TestMixedUnwatchDropsAllHandlesOfExpiredAgentAndPreservesOthers(t *testing.T) {
	ctx := context.Background()
	core := &r6MixedAgentCore{sessGen: map[string]uint64{}}
	m, _ := testManager(t, func() bool { return false })
	m.UseCore(core)
	id := "kimicode-plus.r6multi"
	caps := []string{CapSessionsRead}
	src := writePluginDir(t, t.TempDir(), manifestFor(id, 2, caps), nil)
	if _, err := m.Install(ctx, InstallRequest{
		Root: src, PackageDigest: previewDigest(t, m, src), Capabilities: &caps, ConfirmPrivileged: true,
	}); err != nil {
		t.Fatal(err)
	}
	enabled, err := m.Enable(ctx, id)
	if err != nil {
		t.Fatal(err)
	}
	for i := 0; i < 2; i++ {
		if _, err := m.sessionWatch(ctx, id, enabled.Token, "sess-multi", []string{"agent-a"}, true); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := m.sessionWatch(ctx, id, enabled.Token, "sess-multi", []string{"agent-c"}, true); err != nil {
		t.Fatal(err)
	}
	// Bump only agent-a's generation; agent-c stays on this plugin's generation.
	core.mu.Lock()
	core.sessGen["sess-multi|agent-a"]++
	storedGens := map[string]uint64{
		"agent-a": m.sessionAgentWatchGens[id]["sess-multi"]["agent-a"],
		"agent-c": m.sessionAgentWatchGens[id]["sess-multi"]["agent-c"],
	}
	core.mu.Unlock()
	if storedGens["agent-a"] == 0 || storedGens["agent-c"] == 0 {
		t.Fatalf("expected recorded generation leases before unwatch: %+v", storedGens)
	}

	if _, err := m.sessionWatch(ctx, id, enabled.Token, "sess-multi", []string{"agent-a"}, false); err != nil {
		t.Fatal(err)
	}
	m.mu.Lock()
	handles := map[string]int{}
	for aid, count := range m.sessionAgentWatches[id]["sess-multi"] {
		handles[aid] = count
	}
	m.mu.Unlock()
	if handles["agent-a"] != 0 {
		t.Fatalf("first stale unwatch must clear every local handle on agent-a, got %+v", handles)
	}
	if handles["agent-c"] != 1 {
		t.Fatalf("agent-c handle must survive agent-a's wholesale drop, got %+v", handles)
	}

	// A second unwatch of the same agent sees no local count at all and must not
	// cancel the subscription another consumer re-opened after the generation bump.
	if _, err := m.sessionWatch(ctx, id, enabled.Token, "sess-multi", []string{"agent-a"}, false); err != nil {
		t.Fatal(err)
	}
	if _, err := m.sessionWatch(ctx, id, enabled.Token, "sess-multi", []string{"agent-c"}, false); err != nil {
		t.Fatal(err)
	}
	core.mu.Lock()
	defer core.mu.Unlock()
	if core.unwatchA != 0 {
		t.Fatalf("expired agent-a must never be forwarded to core; unwatchA=%d", core.unwatchA)
	}
	if core.unwatchC != 1 {
		t.Fatalf("current agent-c must forward exactly one unwatch; unwatchC=%d", core.unwatchC)
	}
}

func TestDevWatchDoesNotConsumeChangesWhileSafeModeActive(t *testing.T) {
	ctx := context.Background()
	var safeMu sync.Mutex
	safeOn := false
	isSafe := func() bool {
		safeMu.Lock()
		defer safeMu.Unlock()
		return safeOn
	}
	m, root := testManager(t, isSafe)
	source := writePluginDir(t, filepath.Join(root, "source"), devWatchManifest("1.0.0"), nil)
	if _, err := m.Install(ctx, InstallRequest{
		Root: source, PackageDigest: previewDigest(t, m, source), Capabilities: &[]string{"ui:sidebar"},
	}); err != nil {
		t.Fatalf("install: %v", err)
	}
	if _, err := m.StartDevWatch(ctx, "test.devwatch", source); err != nil {
		t.Fatalf("start dev watch: %v", err)
	}

	// Enable safe mode, edit source, wait past one poll cycle: must not reload or
	// advance the baseline digest.
	safeMu.Lock()
	safeOn = true
	safeMu.Unlock()
	writePluginDir(t, source, devWatchManifest("1.0.1"), nil)
	time.Sleep(1100 * time.Millisecond)
	if cur, ok := m.Get("test.devwatch"); !ok || cur.Version != "1.0.0" {
		t.Fatalf("must not reload during safe mode, got %+v", cur)
	}

	// Turn off safe mode without editing again: pending 1.0.1 must reload automatically.
	safeMu.Lock()
	safeOn = false
	safeMu.Unlock()
	deadline := time.Now().Add(15 * time.Second)
	for time.Now().Before(deadline) {
		if cur, ok := m.Get("test.devwatch"); ok && cur.Version == "1.0.1" {
			return
		}
		time.Sleep(50 * time.Millisecond)
	}
	cur, _ := m.Get("test.devwatch")
	t.Fatalf("dev watch permanently skipped change made during safe mode; version=%s", cur.Version)
}

func TestReportReadyStrictRevisionAndExactSurface(t *testing.T) {
	ctx := context.Background()
	m, _ := testManager(t, func() bool { return false })
	id := "kimicode-plus.r6strictready"
	caps := []string{CapUISidebar}
	src := writePluginDir(t, t.TempDir(), manifestFor(id, 1, caps), nil)
	if _, err := m.Install(ctx, InstallRequest{
		Root: src, PackageDigest: previewDigest(t, m, src), Capabilities: &caps,
	}); err != nil {
		t.Fatal(err)
	}
	enabled, err := m.Enable(ctx, id)
	if err != nil {
		t.Fatal(err)
	}
	m.mu.Lock()
	item := m.entries[id]
	rev := item.revision
	backup := item.dir + ".previous"
	item.pendingUpdate = &updateTransaction{PluginID: id, Phase: "pending_activation", OldVersion: "1.0.0", NewVersion: "2.0.0", NewRevision: rev}
	m.mu.Unlock()
	if err := os.MkdirAll(backup, 0o700); err != nil {
		t.Fatal(err)
	}

	// Bad revision types must return 400 and never confirm or delete .previous.
	for _, raw := range []string{
		`{"surface":"host","revision":"1"}`,
		`{"surface":"host","revision":0}`,
		`{"surface":"host","revision":-3}`,
		`{"surface":"host","revision":1.5}`,
		`{"surface":"host","revision":null}`,
		`{"surface":"host","revision":{}}`,
	} {
		if _, err := m.runAction(ctx, id, enabled.Token, "report.ready", json.RawMessage(raw), nil); err == nil {
			t.Fatalf("expected 400 for %s", raw)
		}
		if _, err := os.Stat(backup); err != nil {
			t.Fatalf(".previous deleted on bad revision %s: %v", raw, err)
		}
	}

	// Loose surface values (uppercase / whitespace) must be ignored, not confirmed.
	for _, loose := range []string{"HOST", " host ", "Host"} {
		payload, _ := json.Marshal(map[string]any{"surface": loose, "revision": rev})
		res, err := m.runAction(ctx, id, enabled.Token, "report.ready", payload, nil)
		if err != nil {
			t.Fatalf("loose surface %q errored: %v", loose, err)
		}
		if res.(map[string]any)["committed"] != false {
			t.Fatalf("loose surface %q must not commit: %+v", loose, res)
		}
		if _, err := os.Stat(backup); err != nil {
			t.Fatalf(".previous deleted on loose surface %q: %v", loose, err)
		}
	}

	// Omitted revision with pendingUpdate must be rejected as stale, not skip check.
	resNoRev, err := m.runAction(ctx, id, enabled.Token, "report.ready", json.RawMessage(`{"surface":"host"}`), nil)
	if err != nil {
		t.Fatalf("omitted revision returned unexpected error: %v", err)
	}
	if resNoRev.(map[string]any)["committed"] != false || resNoRev.(map[string]any)["stale"] != true {
		t.Fatalf("omitted revision must not confirm pendingUpdate: %+v", resNoRev)
	}
	if _, err := os.Stat(backup); err != nil {
		t.Fatalf(".previous deleted when revision omitted: %v", err)
	}

	// Exact surface="host" + matching positive integer revision commits cleanly.
	good, _ := json.Marshal(map[string]any{"surface": "host", "revision": rev})
	resGood, err := m.runAction(ctx, id, enabled.Token, "report.ready", good, nil)
	if err != nil {
		t.Fatalf("exact host report.ready failed: %v", err)
	}
	if resGood.(map[string]any)["committed"] != true {
		t.Fatalf("expected commit on exact host+revision, got %+v", resGood)
	}
	if _, err := os.Stat(backup); !os.IsNotExist(err) {
		t.Fatalf(".previous should be removed after valid confirm: %v", err)
	}
}

func TestUnwatchMainGenIsolationExplicitMainAndPreciseFailureRollback(t *testing.T) {
	ctx := context.Background()
	core := &r6MixedAgentCore{sessGen: map[string]uint64{}}
	m, _ := testManager(t, func() bool { return false })
	m.UseCore(core)
	id := "kimicode-plus.r6maingen"
	caps := []string{CapSessionsRead}
	src := writePluginDir(t, t.TempDir(), manifestFor(id, 2, caps), nil)
	if _, err := m.Install(ctx, InstallRequest{
		Root: src, PackageDigest: previewDigest(t, m, src), Capabilities: &caps, ConfirmPrivileged: true,
	}); err != nil {
		t.Fatal(err)
	}
	enabled, err := m.Enable(ctx, id)
	if err != nil {
		t.Fatal(err)
	}

	// 1. Watch implicit main + subagent agent-a. Expire BOTH on the core, then unwatch agent-a.
	// Clearing agent-a's generation must NOT erase main's recorded generation; otherwise
	// the subsequent unwatch of main would see stored==0 and wrongly cancel the new main subscription.
	if _, err := m.sessionWatch(ctx, id, enabled.Token, "sess-1", nil, true); err != nil {
		t.Fatal(err)
	}
	if _, err := m.sessionWatch(ctx, id, enabled.Token, "sess-1", []string{"agent-a"}, true); err != nil {
		t.Fatal(err)
	}
	core.mu.Lock()
	core.sessGen["sess-1|agent-a"]++
	core.sessGen["sess-1|main"]++
	core.mu.Unlock()

	if _, err := m.sessionWatch(ctx, id, enabled.Token, "sess-1", []string{"agent-a"}, false); err != nil {
		t.Fatal(err)
	}
	if _, err := m.sessionWatch(ctx, id, enabled.Token, "sess-1", nil, false); err != nil {
		t.Fatal(err)
	}
	core.mu.Lock()
	if core.unwatchMain != 0 || core.unwatchA != 0 {
		t.Fatalf("subagent expiry wiped main gen protection: unwatchMain=%d unwatchA=%d", core.unwatchMain, core.unwatchA)
	}
	core.mu.Unlock()

	// 2. Explicit agentIds: ["main"] must check the same main generation table.
	if _, err := m.sessionWatch(ctx, id, enabled.Token, "sess-2", []string{"main"}, true); err != nil {
		t.Fatal(err)
	}
	core.mu.Lock()
	core.sessGen["sess-2|main"]++
	core.mu.Unlock()
	if _, err := m.sessionWatch(ctx, id, enabled.Token, "sess-2", []string{"main"}, false); err != nil {
		t.Fatal(err)
	}
	core.mu.Lock()
	if core.unwatchMain != 0 {
		t.Fatalf("explicit main unwatch bypassed generation guard: unwatchMain=%d", core.unwatchMain)
	}
	core.mu.Unlock()

	// 3. Mixed unwatch [agent-a (expired), agent-b (valid)] when core.Action fails:
	// must rollback only agent-b and must NOT resurrect expired agent-a handles.
	if _, err := m.sessionWatch(ctx, id, enabled.Token, "sess-3", []string{"agent-a", "agent-b"}, true); err != nil {
		t.Fatal(err)
	}
	core.mu.Lock()
	core.sessGen["sess-3|agent-a"]++
	core.failUnwatch = true
	core.mu.Unlock()
	if _, err := m.sessionWatch(ctx, id, enabled.Token, "sess-3", []string{"agent-a", "agent-b"}, false); err == nil {
		t.Fatal("expected unwatch failure")
	}
	m.mu.Lock()
	countA := m.sessionAgentWatches[id]["sess-3"]["agent-a"]
	countB := m.sessionAgentWatches[id]["sess-3"]["agent-b"]
	m.mu.Unlock()
	if countA != 0 || countB != 1 {
		t.Fatalf("failure rollback resurrected stale agent-a or dropped valid agent-b: countA=%d countB=%d", countA, countB)
	}

	// 4. Implicit nil and explicit ["main"] share one unified count and generation:
	// expiring via implicit unwatch must retire the explicit handle too, so a
	// follow-up explicit ["main"] unwatch never touches a newer subscription.
	core.mu.Lock()
	core.failUnwatch = false
	core.unwatchMain = 0
	core.mu.Unlock()
	if _, err := m.sessionWatch(ctx, id, enabled.Token, "sess-4", nil, true); err != nil {
		t.Fatal(err)
	}
	if _, err := m.sessionWatch(ctx, id, enabled.Token, "sess-4", []string{"main"}, true); err != nil {
		t.Fatal(err)
	}
	m.mu.Lock()
	if gotMain := m.sessionWatches[id]["sess-4"]; gotMain != 2 {
		m.mu.Unlock()
		t.Fatalf("implicit+explicit main should unify in sessionWatches=2, got %d", gotMain)
	}
	if gotAgentMain := m.sessionAgentWatches[id]["sess-4"]["main"]; gotAgentMain != 0 {
		m.mu.Unlock()
		t.Fatalf("explicit main must not live in sessionAgentWatches, got %d", gotAgentMain)
	}
	m.mu.Unlock()
	core.mu.Lock()
	core.sessGen["sess-4|main"]++
	core.mu.Unlock()
	if _, err := m.sessionWatch(ctx, id, enabled.Token, "sess-4", nil, false); err != nil {
		t.Fatal(err)
	}
	if _, err := m.sessionWatch(ctx, id, enabled.Token, "sess-4", []string{"main"}, false); err != nil {
		t.Fatal(err)
	}
	core.mu.Lock()
	if core.unwatchMain != 0 {
		t.Fatalf("explicit main unwatch after implicit expiry must not decrement new gen, unwatchMain=%d", core.unwatchMain)
	}
	core.mu.Unlock()

	// 5. Batch unwatch including an unheld agent when core.Action fails must NOT
	// fabricate a refcount for the never-held agent.
	if _, err := m.sessionWatch(ctx, id, enabled.Token, "sess-5", []string{"agent-a"}, true); err != nil {
		t.Fatal(err)
	}
	core.mu.Lock()
	core.failUnwatch = true
	core.mu.Unlock()
	if _, err := m.sessionWatch(ctx, id, enabled.Token, "sess-5", []string{"agent-a", "agent-never-held"}, false); err == nil {
		t.Fatal("expected batch unwatch failure")
	}
	m.mu.Lock()
	countHeld := m.sessionAgentWatches[id]["sess-5"]["agent-a"]
	countNever := m.sessionAgentWatches[id]["sess-5"]["agent-never-held"]
	m.mu.Unlock()
	if countHeld != 1 || countNever != 0 {
		t.Fatalf("rollback fabricated unheld refcount: agent-a=%d agent-never-held=%d", countHeld, countNever)
	}

	// 6. DropWatch for a subagent whose current generation differs from main's
	// generation must NOT clear main's live count or generation.
	core.mu.Lock()
	core.failUnwatch = false
	core.sessGen["sess-6|main"] = 10
	core.sessGen["sess-6|agent-a"] = 20
	core.mu.Unlock()
	if _, err := m.sessionWatch(ctx, id, enabled.Token, "sess-6", nil, true); err != nil {
		t.Fatal(err)
	}
	if _, err := m.sessionWatch(ctx, id, enabled.Token, "sess-6", []string{"agent-a"}, true); err != nil {
		t.Fatal(err)
	}
	core.mu.Lock()
	wantMainGen := core.sessGen["sess-6|main"]
	core.sessGen["sess-6|agent-a"]++
	core.mu.Unlock()
	m.DropWatch("session", "sess-6", []string{"agent-a"}, "")
	m.mu.Lock()
	mainCountAfterDrop := m.sessionWatches[id]["sess-6"]
	mainGenAfterDrop := m.sessionWatchGens[id]["sess-6"]
	agentCountAfterDrop := m.sessionAgentWatches[id]["sess-6"]["agent-a"]
	m.mu.Unlock()
	if mainCountAfterDrop != 1 || mainGenAfterDrop != wantMainGen || agentCountAfterDrop != 0 {
		t.Fatalf("subagent DropWatch must leave main intact and drop stale agent-a: mainCount=%d mainGen=%d (want %d) agentA=%d", mainCountAfterDrop, mainGenAfterDrop, wantMainGen, agentCountAfterDrop)
	}

	// 7. Cross-plugin stale generation pruning: Plugin A holds gen 1 on main + agent-a;
	// host moves to gen 2; Plugin B watches the same targets (pruning A's old gen);
	// A's stale counts must be cleared atomically so A's subsequent unwatch or Disable
	// NEVER decrements gen 2.
	installIsoPlugin := func(pid, name string) string {
		src := t.TempDir()
		if err := os.WriteFile(filepath.Join(src, "plugin.json"), []byte(`{"id":"`+pid+`","name":"`+name+`","version":"1.0.0","apiVersion":2,"hostVersions":["1.*"],"entry":{"renderer":"renderer.js"},"capabilities":["sessions:read"]}`), 0o600); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(src, "renderer.js"), []byte("export function activate() {}\n"), 0o600); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(src, "LICENSE"), []byte("MIT\n"), 0o600); err != nil {
			t.Fatal(err)
		}
		caps := []string{"sessions:read"}
		if _, err := m.Install(ctx, InstallRequest{Root: src, PackageDigest: previewDigest(t, m, src), Capabilities: &caps, ConfirmPrivileged: true}); err != nil {
			t.Fatal(err)
		}
		en, err := m.Enable(ctx, pid)
		if err != nil {
			t.Fatal(err)
		}
		return en.Token
	}
	idA := "kimicode-plus.r6iso-a"
	idB := "kimicode-plus.r6iso-b"
	tokA := installIsoPlugin(idA, "R6IsoA")
	tokB := installIsoPlugin(idB, "R6IsoB")
	core.mu.Lock()
	core.unwatchMain = 0
	core.unwatchA = 0
	core.mu.Unlock()
	if _, err := m.sessionWatch(ctx, idA, tokA, "sess-7", nil, true); err != nil {
		t.Fatal(err)
	}
	if _, err := m.sessionWatch(ctx, idA, tokA, "sess-7", []string{"agent-a"}, true); err != nil {
		t.Fatal(err)
	}
	// Host establishes a fresh generation after a dropped stream.
	core.mu.Lock()
	core.sessGen["sess-7|main"] += 10
	core.sessGen["sess-7|agent-a"] += 10
	core.mu.Unlock()
	// Plugin B subscribes on the new generation, pruning Plugin A's stale gen records.
	if _, err := m.sessionWatch(ctx, idB, tokB, "sess-7", nil, true); err != nil {
		t.Fatal(err)
	}
	if _, err := m.sessionWatch(ctx, idB, tokB, "sess-7", []string{"agent-a"}, true); err != nil {
		t.Fatal(err)
	}
	m.mu.Lock()
	staleMainCount := m.sessionWatches[idA]["sess-7"]
	staleAgentCount := m.sessionAgentWatches[idA]["sess-7"]["agent-a"]
	m.mu.Unlock()
	if staleMainCount != 0 || staleAgentCount != 0 {
		t.Fatalf("pruning stale gens for Plugin B left orphaned counts on Plugin A: main=%d agentA=%d", staleMainCount, staleAgentCount)
	}
	// Plugin A unwatches and disables: must NEVER decrement Plugin B's live gen.
	if _, err := m.sessionWatch(ctx, idA, tokA, "sess-7", nil, false); err != nil {
		t.Fatal(err)
	}
	if _, err := m.sessionWatch(ctx, idA, tokA, "sess-7", []string{"agent-a"}, false); err != nil {
		t.Fatal(err)
	}
	if err := m.Disable(ctx, idA); err != nil {
		t.Fatal(err)
	}
	core.mu.Lock()
	gotUnwatchMain, gotUnwatchA := core.unwatchMain, core.unwatchA
	core.mu.Unlock()
	if gotUnwatchMain != 0 || gotUnwatchA != 0 {
		t.Fatalf("stale Plugin A unwatch/disable decremented Plugin B's new gen: unwatchMain=%d unwatchA=%d", gotUnwatchMain, gotUnwatchA)
	}
}
