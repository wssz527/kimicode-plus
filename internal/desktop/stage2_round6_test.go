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
	"sync/atomic"
	"testing"
	"time"
)

func TestHostUIApplyReportsRollbackFailureWhenPreviousBackupMissing(t *testing.T) {
	pub, priv, err := generateRound5Keys()
	if err != nil {
		t.Fatal(err)
	}
	keys := map[string]ed25519.PublicKey{"test-key": pub}
	v1Files := map[string][]byte{
		"renderer.js":          []byte("function installNativeRenderer(){ return { v: 1 }; }"),
		"provider_enhance.js":  []byte("function createProviderEnhance(){ return {}; }"),
		"host/enhancement.js":  []byte("export const v = 1;"),
		"host/enhancement.css": []byte(".v1{}"),
	}
	v2Files := map[string][]byte{
		"renderer.js":          []byte("function installNativeRenderer(){ return { v: 2 }; }"),
		"provider_enhance.js":  []byte("function createProviderEnhance(){ return {}; }"),
		"host/enhancement.js":  []byte("export const v = 2;"),
		"host/enhancement.css": []byte(".v2{}"),
	}
	a1, s1, d1 := buildTestHostUIArchive(t, v1Files)
	a2, s2, d2 := buildTestHostUIArchive(t, v2Files)
	e1 := HostUIEntry{Version: "0.9.1", MinCoreVersion: "0.2.14", Archive: "host-ui-0.2.21.zip", ArchiveBytes: int64(len(a1)), ArchiveSHA256: s1, ContentDigest: d1}
	e2 := HostUIEntry{Version: "0.9.2", MinCoreVersion: "0.2.14", Archive: "host-ui-0.2.22.zip", ArchiveBytes: int64(len(a2)), ArchiveSHA256: s2, ContentDigest: d2}
	m1 := signTestHostUIManifest(t, priv, "test-key", e1)
	m2 := signTestHostUIManifest(t, priv, "test-key", e2)
	serveV2 := false
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/download/plugins-latest/plugins-manifest.json":
			if serveV2 {
				_, _ = w.Write(m2)
			} else {
				_, _ = w.Write(m1)
			}
		case "/download/plugins-latest/" + e1.Archive:
			_, _ = w.Write(a1)
		case "/download/plugins-latest/" + e2.Archive:
			_, _ = w.Write(a2)
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	dir := t.TempDir()
	mgr1 := NewHostUIManager(HostUIOptions{DataDir: dir, CoreVersion: "0.2.14", ReleaseBaseURL: srv.URL, AllowInsecureHTTP: true, OfficialKeys: keys})
	if _, err := mgr1.Apply(context.Background()); err != nil {
		t.Fatalf("install v1 failed: %v", err)
	}

	serveV2 = true
	reattachCalls := 0
	mgr2 := NewHostUIManager(HostUIOptions{
		DataDir:           dir,
		CoreVersion:       "0.2.14",
		ReleaseBaseURL:    srv.URL,
		AllowInsecureHTTP: true,
		OfficialKeys:      keys,
		OnApplyReattach: func(ctx context.Context) error {
			reattachCalls++
			_ = os.RemoveAll(filepath.Join(dir, "host-ui", "previous"))
			return errors.New("v2 attach failed")
		},
	})
	_, applyErr := mgr2.Apply(context.Background())
	if applyErr == nil {
		t.Fatal("expected Apply to fail")
	}
	if strings.Contains(applyErr.Error(), "已自动回退") {
		t.Fatalf("must NOT claim automatic rollback succeeded when previous backup could not be restored: %v", applyErr)
	}
	if !strings.Contains(applyErr.Error(), "回退恢复旧界面包也失败") {
		t.Fatalf("expected rollback failure detail in error, got: %v", applyErr)
	}
	if reattachCalls != 1 {
		t.Fatalf("must not run rollback reattach when restoring previous files failed; calls=%d", reattachCalls)
	}
}

func TestRecoveryPendingIntentBlocksDuplicateContinue(t *testing.T) {
	ctx := context.Background()
	var continues atomic.Int32
	var prompts atomic.Int32
	session := nativeTestSession("s1", 0, nil)
	session["last_turn_reason"] = "failed"
	turns := []NativeTurn{{TurnID: "t1", Error: &NativeTurnError{StatusCode: 429, Message: "quota"}}}
	usage := map[string]any{"kind": "ok", "quota": map[string]any{"usages": map[string]any{"limit5h": map[string]any{"usedRatio": 0.2}}}}
	handler := automationTestSessionHandler(t, session, turns, nil, usage, func(path string, value map[string]any) {
		switch path {
		case "/api/v1/sessions/s1:continue":
			continues.Add(1)
		case "/api/v1/sessions/s1/prompts":
			prompts.Add(1)
		}
	})
	svc, _ := newAutomationTestService(t, handler)
	if _, err := svc.watchRecovery(ctx, map[string]any{"id": "s1", "kind": "session"}); err != nil {
		t.Fatal(err)
	}
	settings, err := svc.automationSettings(ctx)
	if err != nil {
		t.Fatal(err)
	}
	settings.Recovery.Enabled = true
	now := time.Now().UTC()
	snap, ok, err := svc.refreshAutomationSnapshot(ctx, "s1", now)
	if err != nil || !ok {
		t.Fatalf("refresh snapshot: ok=%v err=%v", ok, err)
	}
	rev := contextRevision(snap)
	if err := saveRecoveryIntent(ctx, svc, "session", "s1", "", rev, "pending", "in flight", now); err != nil {
		t.Fatal(err)
	}
	if err := svc.storeAutomationSettings(ctx, settings); err != nil {
		t.Fatal(err)
	}

	if err := svc.recoveryTick(ctx, settings, now.Add(time.Minute)); err != nil {
		t.Fatalf("recoveryTick failed: %v", err)
	}
	if continues.Load() != 0 || prompts.Load() != 0 {
		t.Fatalf("must NOT re-send continue/prompt when same-revision intent is still pending; continue=%d prompts=%d", continues.Load(), prompts.Load())
	}
	after, err := svc.automationSettings(ctx)
	if err != nil {
		t.Fatal(err)
	}
	entry := recoveryEntry(after.Recovery.Entries, "session", "s1")
	if entry == nil || entry.Status != "UNKNOWN" {
		t.Fatalf("expected entry transitioned to UNKNOWN on pending intent, got %+v", entry)
	}
}

func TestAutomationSetPartialMergeProtectsRecoveryEntriesAndOtherSections(t *testing.T) {
	ctx := context.Background()
	handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.NotFound(w, r)
	})
	svc, _ := newAutomationTestService(t, handler)

	initial := defaultAutomationSettings()
	initial.Compaction.Enabled = true
	initial.Compaction.IdleMinutes = 40
	initial.Recovery.Enabled = true
	initial.Recovery.IntervalSeconds = 45
	initial.Recovery.Entries = []RecoveryEntry{{
		ID:     "session:s-live",
		Kind:   "session",
		Title:  "Live Watch",
		Status: "WAITING",
	}}
	if err := svc.storeAutomationSettings(ctx, initial); err != nil {
		t.Fatal(err)
	}

	afterKeepAlive, err := svc.saveAutomationSettings(ctx, []byte(`{"idleKeepAlive":{"enabled":true,"defaultCount":5,"minQuotaPercent":20}}`))
	if err != nil {
		t.Fatalf("saveAutomationSettings idleKeepAlive failed: %v", err)
	}
	if !afterKeepAlive.IdleKeepAlive.Enabled || afterKeepAlive.IdleKeepAlive.DefaultCount != 5 {
		t.Fatalf("idleKeepAlive not applied: %+v", afterKeepAlive.IdleKeepAlive)
	}
	if !afterKeepAlive.Compaction.Enabled || afterKeepAlive.Compaction.IdleMinutes != 40 {
		t.Fatalf("compaction clobbered: %+v", afterKeepAlive.Compaction)
	}
	if len(afterKeepAlive.Recovery.Entries) != 1 || afterKeepAlive.Recovery.Entries[0].ID != "session:s-live" {
		t.Fatalf("recovery.entries clobbered: %+v", afterKeepAlive.Recovery.Entries)
	}

	afterRecovery, err := svc.saveAutomationSettings(ctx, []byte(`{"recovery":{"enabled":true,"intervalSeconds":90,"entries":[]}}`))
	if err != nil {
		t.Fatalf("saveAutomationSettings recovery failed: %v", err)
	}
	if afterRecovery.Recovery.IntervalSeconds != 90 {
		t.Fatalf("intervalSeconds = %d, want 90", afterRecovery.Recovery.IntervalSeconds)
	}
	if len(afterRecovery.Recovery.Entries) != 1 || afterRecovery.Recovery.Entries[0].ID != "session:s-live" {
		t.Fatalf("stale recovery.entries overwrote server state: %+v", afterRecovery.Recovery.Entries)
	}
}

func TestHostUIRollbackAndVerifyDetectsCorruptedPrevious(t *testing.T) {
	pub, priv, err := generateRound5Keys()
	if err != nil {
		t.Fatal(err)
	}
	keys := map[string]ed25519.PublicKey{"test-key": pub}
	v1Files := map[string][]byte{
		"renderer.js":          []byte("function installNativeRenderer(){ return { v: 1 }; }"),
		"provider_enhance.js":  []byte("function createProviderEnhance(){ return {}; }"),
		"host/enhancement.js":  []byte("export const v = 1;"),
		"host/enhancement.css": []byte(".v1{}"),
	}
	a1, s1, d1 := buildTestHostUIArchive(t, v1Files)
	e1 := HostUIEntry{Version: "0.9.1", MinCoreVersion: "0.2.14", Archive: "host-ui-0.2.21.zip", ArchiveBytes: int64(len(a1)), ArchiveSHA256: s1, ContentDigest: d1}
	m1 := signTestHostUIManifest(t, priv, "test-key", e1)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/download/plugins-latest/plugins-manifest.json":
			_, _ = w.Write(m1)
		case "/download/plugins-latest/" + e1.Archive:
			_, _ = w.Write(a1)
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	dir := t.TempDir()
	mgr := NewHostUIManager(HostUIOptions{DataDir: dir, CoreVersion: "0.2.14", ReleaseBaseURL: srv.URL, AllowInsecureHTTP: true, OfficialKeys: keys})
	if _, err := mgr.Apply(context.Background()); err != nil {
		t.Fatalf("install v1 failed: %v", err)
	}
	prevResolved, err := ResolveHostUIAssets(dir, "0.2.14", keys)
	if err != nil || prevResolved.Source != "hot-update" {
		t.Fatalf("resolve v1 failed: src=%s err=%v", prevResolved.Source, err)
	}
	prevDir := filepath.Join(dir, "host-ui", "previous")
	if err := os.Rename(filepath.Join(dir, "host-ui", "active"), prevDir); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(prevDir, "files", "renderer.js"), []byte("tampered"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(filepath.Join(dir, "host-ui", "active"), 0o700); err != nil {
		t.Fatal(err)
	}
	rbErr := mgr.WithDirLock(func() error {
		return mgr.RollbackAndVerifyLocked(true, prevResolved)
	})
	if rbErr == nil {
		t.Fatal("expected rollbackAndVerifyLocked to fail when previous backup is tampered")
	}
}

type fakePlannerRecovery struct {
	threads []map[string]any
	retries atomic.Int32
	failErr error
}

func (f *fakePlannerRecovery) PlannerThreads(ctx context.Context) (any, error) {
	return f.threads, nil
}

func (f *fakePlannerRecovery) PlannerAction(ctx context.Context, action string, params json.RawMessage) (any, error) {
	switch action {
	case "planner.get":
		if len(f.threads) > 0 {
			return f.threads[0], nil
		}
		return map[string]any{}, nil
	case "planner.retry":
		f.retries.Add(1)
		if f.failErr != nil {
			return nil, f.failErr
		}
		return map[string]any{"ok": true}, nil
	default:
		return nil, errors.New("unexpected planner action: " + action)
	}
}

func TestPlannerRecoveryPendingIntentBlocksDuplicateRetry(t *testing.T) {
	ctx := context.Background()
	handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.NotFound(w, r)
	})
	svc, _ := newAutomationTestService(t, handler)
	fp := &fakePlannerRecovery{
		threads: []map[string]any{{
			"id": "th1", "title": "Plan 1", "status": "quota", "model": "m1", "revision": 7,
		}},
	}
	svc.UsePlanner(fp)

	now := time.Now().UTC()
	settings := defaultAutomationSettings()
	settings.Recovery.Enabled = true
	settings.Recovery.Entries = []RecoveryEntry{{
		ID:     "planner:th1",
		Kind:   "planner",
		Title:  "Plan 1",
		Status: "WAITING",
		NextAt: now.Add(-time.Second).UTC().Format(time.RFC3339),
	}}
	if err := svc.storeAutomationSettings(ctx, settings); err != nil {
		t.Fatal(err)
	}
	if err := saveRecoveryIntent(ctx, svc, "planner", "th1", "m1", "7", "pending", "in flight", now); err != nil {
		t.Fatal(err)
	}
	if err := svc.recoveryTick(ctx, settings, now.Add(time.Minute)); err != nil {
		t.Fatalf("recoveryTick failed: %v", err)
	}
	if fp.retries.Load() != 0 {
		t.Fatalf("must NOT re-send planner.retry while same-revision intent is pending; retries=%d", fp.retries.Load())
	}
	after, err := svc.automationSettings(ctx)
	if err != nil {
		t.Fatal(err)
	}
	entry := recoveryEntry(after.Recovery.Entries, "planner", "th1")
	if entry == nil || entry.Status != "UNKNOWN" {
		t.Fatalf("expected planner entry transitioned to UNKNOWN, got %+v", entry)
	}
}

func TestHostUIApplyPostReattachQuarantineRollsBackPreviousAndPreservesReplacement(t *testing.T) {
	pub, priv, err := generateRound5Keys()
	if err != nil {
		t.Fatal(err)
	}
	keys := map[string]ed25519.PublicKey{"test-key": pub}
	makeBundle := func(v string) ([]byte, HostUIEntry, []byte, map[string][]byte) {
		files := map[string][]byte{
			"renderer.js":          []byte("function installNativeRenderer(){ return { v: " + v + " }; }"),
			"provider_enhance.js":  []byte("function createProviderEnhance(){ return {}; }"),
			"host/enhancement.js":  []byte("export const v = " + v + ";"),
			"host/enhancement.css": []byte(".v" + v + "{}"),
		}
		arch, sha, dig := buildTestHostUIArchive(t, files)
		e := HostUIEntry{Version: "0.2." + v, MinCoreVersion: "0.2.14", Archive: "host-ui-0.2." + v + ".zip", ArchiveBytes: int64(len(arch)), ArchiveSHA256: sha, ContentDigest: dig}
		m := signTestHostUIManifest(t, priv, "test-key", e)
		return arch, e, m, files
	}
	a1, e1, m1, _ := makeBundle("91")
	a2, e2, m2, _ := makeBundle("92")
	_, e3, m3, f3 := makeBundle("93")

	// Subcase A: v2 quarantined during reattach -> previous v1 must be restored, verified, and reattached.
	{
		dir := t.TempDir()
		var currentManifest, currentArchive []byte
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if strings.HasSuffix(r.URL.Path, "plugins-manifest.json") {
				_, _ = w.Write(currentManifest)
				return
			}
			_, _ = w.Write(currentArchive)
		}))
		defer srv.Close()

		mgr := NewHostUIManager(HostUIOptions{
			DataDir:           dir,
			CoreVersion:       "0.2.23",
			ReleaseBaseURL:    srv.URL,
			AllowInsecureHTTP: true,
			OfficialKeys:      keys,
		})
		currentManifest, currentArchive = m1, a1
		if _, err := mgr.Check(context.Background()); err != nil {
			t.Fatal(err)
		}
		if _, err := mgr.Apply(context.Background()); err != nil {
			t.Fatalf("install v1 failed: %v", err)
		}

		var reattachCalls atomic.Int32
		mgr.SetOnApplyReattach(func(ctx context.Context) error {
			n := reattachCalls.Add(1)
			if n == 1 {
				// Simulate QuarantineFailedHostUIBundle removing active during apply reattach.
				_ = os.RemoveAll(filepath.Join(dir, "host-ui", "active"))
			}
			return nil
		})
		currentManifest, currentArchive = m2, a2
		if _, err := mgr.Check(context.Background()); err != nil {
			t.Fatal(err)
		}
		if _, err := mgr.Apply(context.Background()); err == nil {
			t.Fatal("expected Apply to fail when v2 was quarantined during reattach")
		}
		resolved, err := ResolveHostUIAssets(dir, "0.2.15", keys)
		if err != nil || resolved.Source != "hot-update" || resolved.ContentDigest != e1.ContentDigest {
			t.Fatalf("expected v1 hot-update restored after quarantine, got src=%s digest=%s err=%v", resolved.Source, resolved.ContentDigest, err)
		}
		if reattachCalls.Load() < 2 {
			t.Fatalf("expected rollback reattach after restoring v1, calls=%d", reattachCalls.Load())
		}
	}

	// Subcase B: active replaced by another valid signed bundle v3 during reattach -> keep v3, do NOT overwrite with v1.
	{
		dir := t.TempDir()
		var currentManifest, currentArchive []byte
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if strings.HasSuffix(r.URL.Path, "plugins-manifest.json") {
				_, _ = w.Write(currentManifest)
				return
			}
			_, _ = w.Write(currentArchive)
		}))
		defer srv.Close()

		mgr := NewHostUIManager(HostUIOptions{
			DataDir:           dir,
			CoreVersion:       "0.2.23",
			ReleaseBaseURL:    srv.URL,
			AllowInsecureHTTP: true,
			OfficialKeys:      keys,
		})
		currentManifest, currentArchive = m1, a1
		if _, err := mgr.Check(context.Background()); err != nil {
			t.Fatal(err)
		}
		if _, err := mgr.Apply(context.Background()); err != nil {
			t.Fatalf("install v1 failed: %v", err)
		}

		mgr.SetOnApplyReattach(func(ctx context.Context) error {
			// Simulate concurrent valid bundle v3 replacing active during reattach.
			activeDir := filepath.Join(dir, "host-ui", "active")
			if err := os.RemoveAll(activeDir); err != nil {
				return err
			}
			if err := os.MkdirAll(filepath.Join(activeDir, "files", "host"), 0o700); err != nil {
				return err
			}
			if err := os.WriteFile(filepath.Join(activeDir, hostUIManifestAssetName), m3, 0o600); err != nil {
				return err
			}
			for rel, data := range f3 {
				if err := os.WriteFile(filepath.Join(activeDir, "files", filepath.FromSlash(rel)), data, 0o600); err != nil {
					return err
				}
			}
			return nil
		})
		currentManifest, currentArchive = m2, a2
		if _, err := mgr.Check(context.Background()); err != nil {
			t.Fatal(err)
		}
		if _, err := mgr.Apply(context.Background()); err == nil {
			t.Fatal("expected Apply to fail when active was replaced by v3")
		}
		resolved, err := ResolveHostUIAssets(dir, "0.2.15", keys)
		if err != nil || resolved.Source != "hot-update" || resolved.ContentDigest != e3.ContentDigest {
			t.Fatalf("expected replacement v3 preserved intact, got src=%s digest=%s err=%v", resolved.Source, resolved.ContentDigest, err)
		}
	}

	// Subcase C: reattach returns an error AND active was replaced by valid signed v3 during reattach -> keep v3, do NOT overwrite with v1 or run rollback reattach.
	{
		dir := t.TempDir()
		var currentManifest, currentArchive []byte
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if strings.HasSuffix(r.URL.Path, "plugins-manifest.json") {
				_, _ = w.Write(currentManifest)
				return
			}
			_, _ = w.Write(currentArchive)
		}))
		defer srv.Close()

		mgr := NewHostUIManager(HostUIOptions{
			DataDir:           dir,
			CoreVersion:       "0.2.23",
			ReleaseBaseURL:    srv.URL,
			AllowInsecureHTTP: true,
			OfficialKeys:      keys,
		})
		currentManifest, currentArchive = m1, a1
		if _, err := mgr.Check(context.Background()); err != nil {
			t.Fatal(err)
		}
		if _, err := mgr.Apply(context.Background()); err != nil {
			t.Fatalf("install v1 failed: %v", err)
		}

		reattachCalls := 0
		mgr.SetOnApplyReattach(func(ctx context.Context) error {
			reattachCalls++
			activeDir := filepath.Join(dir, "host-ui", "active")
			if err := os.RemoveAll(activeDir); err != nil {
				return err
			}
			if err := os.MkdirAll(filepath.Join(activeDir, "files", "host"), 0o700); err != nil {
				return err
			}
			if err := os.WriteFile(filepath.Join(activeDir, hostUIManifestAssetName), m3, 0o600); err != nil {
				return err
			}
			for rel, data := range f3 {
				if err := os.WriteFile(filepath.Join(activeDir, "files", filepath.FromSlash(rel)), data, 0o600); err != nil {
					return err
				}
			}
			return errors.New("reattach failed after external swap to v3")
		})
		currentManifest, currentArchive = m2, a2
		if _, err := mgr.Check(context.Background()); err != nil {
			t.Fatal(err)
		}
		if _, err := mgr.Apply(context.Background()); err == nil {
			t.Fatal("expected Apply to fail when reattach errored and active was replaced by v3")
		}
		if reattachCalls != 1 {
			t.Fatalf("must not invoke rollback reattach when active was replaced by valid v3; calls=%d", reattachCalls)
		}
		resolved, err := ResolveHostUIAssets(dir, "0.2.15", keys)
		if err != nil || resolved.Source != "hot-update" || resolved.ContentDigest != e3.ContentDigest {
			t.Fatalf("expected replacement v3 preserved intact despite reattach error, got src=%s digest=%s err=%v", resolved.Source, resolved.ContentDigest, err)
		}
	}

	// Subcase D: tampered previous backup is caught BEFORE active is removed.
	{
		dir := t.TempDir()
		var currentManifest, currentArchive []byte
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if strings.HasSuffix(r.URL.Path, "plugins-manifest.json") {
				_, _ = w.Write(currentManifest)
				return
			}
			_, _ = w.Write(currentArchive)
		}))
		defer srv.Close()

		mgr := NewHostUIManager(HostUIOptions{
			DataDir:           dir,
			CoreVersion:       "0.2.23",
			ReleaseBaseURL:    srv.URL,
			AllowInsecureHTTP: true,
			OfficialKeys:      keys,
		})
		currentManifest, currentArchive = m1, a1
		if _, err := mgr.Check(context.Background()); err != nil {
			t.Fatal(err)
		}
		if _, err := mgr.Apply(context.Background()); err != nil {
			t.Fatalf("install v1 failed: %v", err)
		}
		mgr.SetOnApplyReattach(func(ctx context.Context) error {
			// Tamper with previous backup before reattach fails.
			if err := os.WriteFile(filepath.Join(dir, "host-ui", "previous", "files", "renderer.js"), []byte("tampered"), 0o600); err != nil {
				return err
			}
			return errors.New("v2 attach failed")
		})
		currentManifest, currentArchive = m2, a2
		if _, err := mgr.Check(context.Background()); err != nil {
			t.Fatal(err)
		}
		if _, err := mgr.Apply(context.Background()); err == nil || !strings.Contains(err.Error(), "回退恢复旧界面包也失败") {
			t.Fatalf("expected rollback failure on tampered previous backup, got: %v", err)
		}
		resolved, err := ResolveHostUIAssets(dir, "0.2.15", keys)
		if err != nil || resolved.Source != "hot-update" || resolved.ContentDigest != e2.ContentDigest {
			t.Fatalf("active must remain intact when previous backup fails verification before swap, got src=%s digest=%s err=%v", resolved.Source, resolved.ContentDigest, err)
		}
	}

	// Subcase E: replacement bundle v3 has IDENTICAL asset bytes (same ContentDigest)
	// as v2 but a DIFFERENT signed version/manifest. Both reattachErr==nil and
	// reattachErr!=nil must detect v3 as a distinct replacement, refuse to report
	// v2 success, refuse to delete v3, and leave v3 intact on disk.
	for _, reattachFails := range []bool{false, true} {
		dir := t.TempDir()
		v2Files := map[string][]byte{
			"renderer.js":          []byte("function installNativeRenderer(){ return { same: true }; }"),
			"provider_enhance.js":  []byte("function createProviderEnhance(){ return {}; }"),
			"host/enhancement.js":  []byte("export const same = true;"),
			"host/enhancement.css": []byte(".same{}"),
		}
		sameArch, sameSHA, sameDig := buildTestHostUIArchive(t, v2Files)
		sameE2 := HostUIEntry{Version: "0.2.42", MinCoreVersion: "0.2.14", Archive: "host-ui-0.2.42.zip", ArchiveBytes: int64(len(sameArch)), ArchiveSHA256: sameSHA, ContentDigest: sameDig}
		sameE3 := HostUIEntry{Version: "0.2.43", MinCoreVersion: "0.2.14", Archive: "host-ui-0.2.43.zip", ArchiveBytes: int64(len(sameArch)), ArchiveSHA256: sameSHA, ContentDigest: sameDig}
		sameM2 := signTestHostUIManifest(t, priv, "test-key", sameE2)
		sameM3 := signTestHostUIManifest(t, priv, "test-key", sameE3)

		var currentManifest, currentArchive []byte
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if strings.HasSuffix(r.URL.Path, "plugins-manifest.json") {
				_, _ = w.Write(currentManifest)
				return
			}
			_, _ = w.Write(currentArchive)
		}))
		defer srv.Close()

		mgr := NewHostUIManager(HostUIOptions{
			DataDir:           dir,
			CoreVersion:       "0.2.23",
			ReleaseBaseURL:    srv.URL,
			AllowInsecureHTTP: true,
			OfficialKeys:      keys,
		})
		currentManifest, currentArchive = m1, a1
		if _, err := mgr.Check(context.Background()); err != nil {
			t.Fatal(err)
		}
		if _, err := mgr.Apply(context.Background()); err != nil {
			t.Fatalf("install v1 failed: %v", err)
		}

		reattachCalls := 0
		mgr.SetOnApplyReattach(func(ctx context.Context) error {
			reattachCalls++
			activeDir := filepath.Join(dir, "host-ui", "active")
			if err := os.WriteFile(filepath.Join(activeDir, hostUIManifestAssetName), sameM3, 0o600); err != nil {
				return err
			}
			if reattachFails {
				return errors.New("reattach failed after same-digest v3 swap")
			}
			return nil
		})
		currentManifest, currentArchive = sameM2, sameArch
		if _, err := mgr.Check(context.Background()); err != nil {
			t.Fatal(err)
		}
		if _, err := mgr.Apply(context.Background()); err == nil {
			t.Fatalf("reattachFails=%v: expected Apply to fail when active was swapped to same-digest v3", reattachFails)
		}
		if reattachCalls != 1 {
			t.Fatalf("reattachFails=%v: must not invoke rollback reattach on same-digest v3 replacement; calls=%d", reattachFails, reattachCalls)
		}
		resolved, err := ResolveHostUIAssets(dir, "0.2.15", keys)
		if err != nil || resolved.Source != "hot-update" || resolved.Version != sameE3.Version || resolved.ManifestSHA256 != hostUIManifestSHA256(sameM3) {
			t.Fatalf("reattachFails=%v: expected same-digest v3 preserved intact, got src=%s ver=%s err=%v", reattachFails, resolved.Source, resolved.Version, err)
		}
	}
}
