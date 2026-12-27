package server

import (
	"archive/zip"
	"bytes"
	"context"
	"crypto/ed25519"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"enhancedkimi/internal/plugins"
	"enhancedkimi/internal/security"
	"enhancedkimi/internal/storage"
	bundle "enhancedkimi/plugins"
)

func TestSupervisedStartupDefersBundledFilesUntilConfirmed(t *testing.T) {
	dir := t.TempDir()
	db, err := storage.Open(filepath.Join(dir, "enhancement.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	app, err := NewWithNative(db, security.New("127.0.0.1:4321"), false, "", NativeOptions{DataDir: dir, SupervisedStartup: true})
	if err != nil {
		t.Fatal(err)
	}
	defer app.Close()
	manifest := filepath.Join(dir, "plugins", "kimicode-plus.model-config", "plugin.json")
	if err := os.MkdirAll(filepath.Join(dir, "updates"), 0o700); err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		receipt   string
		confirmed bool
	}{
		{`{"state":"updated","targetVersion":"0.2.35"}`, false},
		{`{"state":"rolled_back","previousVersion":"0.2.35"}`, false},
		{`{"state":"failed"}`, false},
		{`{"state":"updated","targetVersion":"` + Version + `"}`, true},
	} {
		if _, err := os.Stat(manifest); !os.IsNotExist(err) {
			t.Fatalf("plugin released before confirmation: %v", err)
		}
		if err := os.WriteFile(filepath.Join(dir, "updates", "result.json"), []byte(tc.receipt), 0o600); err != nil {
			t.Fatal(err)
		}
		if err := app.FinishSupervisedStartup(t.Context(), dir, false); (err == nil) != tc.confirmed {
			t.Fatalf("receipt %s: %v", tc.receipt, err)
		}
	}
	if _, err := os.Stat(manifest); err != nil {
		t.Fatal(err)
	}
}

func TestSupervisedStartupIsolatesBundleFailureAfterCommit(t *testing.T) {
	dir := t.TempDir()
	db, err := storage.Open(filepath.Join(dir, "enhancement.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	app, err := NewWithNative(db, security.New("127.0.0.1:4321"), false, "", NativeOptions{DataDir: dir, SupervisedStartup: true})
	if err != nil {
		t.Fatal(err)
	}
	defer app.Close()
	if err := os.MkdirAll(filepath.Join(dir, "updates"), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "updates", "result.json"), []byte(`{"state":"updated","targetVersion":"`+Version+`"}`), 0o600); err != nil {
		t.Fatal(err)
	}
	root := filepath.Join(dir, "plugins")
	if err := os.Remove(root); err != nil && !os.IsNotExist(err) {
		t.Fatal(err)
	}
	if err := os.WriteFile(root, []byte("occupied"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := app.FinishSupervisedStartup(t.Context(), dir, false); err != nil {
		t.Fatal(err)
	}
	for _, id := range app.healthyModules() {
		if id == "plugins" {
			t.Fatal("failed release reported healthy")
		}
	}
	if _, err := app.Settings.Get(); err != nil {
		t.Fatal(err)
	}
}

func zipPluginFiles(t *testing.T, files map[string][]byte) []byte {
	t.Helper()
	buf := &bytes.Buffer{}
	zw := zip.NewWriter(buf)
	for name, data := range files {
		f, err := zw.Create(name)
		if err != nil {
			t.Fatalf("zip create %s: %v", name, err)
		}
		if _, err := f.Write(data); err != nil {
			t.Fatalf("zip write %s: %v", name, err)
		}
	}
	if err := zw.Close(); err != nil {
		t.Fatalf("zip close: %v", err)
	}
	return buf.Bytes()
}

// TestServerVersionInstallsSignedPluginAtOfficialMinCore proves the default
// build's Version can install, over the real signed-catalog flow, an official
// plugin whose catalog entry pins minCoreVersion 0.2.15 — and that one version
// lower is genuinely blocked, so the gate decides on 0.2.15 itself.
func TestServerVersionInstallsSignedPluginAtOfficialMinCore(t *testing.T) {
	ctx := context.Background()
	pub, priv, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	keys := map[string]ed25519.PublicKey{plugins.DefaultOfficialKeyID: pub}

	v1Files := map[string][]byte{
		"plugin.json": []byte(`{"id":"kimicode-plus.monitor","name":"Monitor","version":"1.1.3","apiVersion":1,"hostVersions":["1.*"],"entry":{"renderer":"renderer.js"},"capabilities":["ui:sidebar","storage"]}`),
		"renderer.js": []byte("export function activate() {}\n"),
		"LICENSE":     []byte("MIT\n"),
	}
	v2Files := map[string][]byte{
		"plugin.json": []byte(`{"id":"kimicode-plus.monitor","name":"Monitor","version":"1.1.4","apiVersion":1,"hostVersions":["1.*"],"entry":{"renderer":"renderer.js"},"capabilities":["ui:sidebar","storage"],"minCoreVersion":"0.2.15"}`),
		"renderer.js": []byte("export function activate() { return 2; }\n"),
		"LICENSE":     []byte("MIT\n"),
	}
	manifest, err := plugins.ParseManifest(v2Files["plugin.json"])
	if err != nil {
		t.Fatal(err)
	}
	archive := zipPluginFiles(t, v2Files)
	sum := sha256.Sum256(archive)
	entry := plugins.OfficialPluginEntry{
		ID:             manifest.ID,
		Name:           manifest.Name,
		Version:        manifest.Version,
		APIVersion:     manifest.APIVersion,
		HostVersions:   manifest.HostVersions,
		MinCoreVersion: manifest.MinCoreVersion,
		Capabilities:   manifest.CapabilityNames(),
		Archive:        manifest.ID + "-" + manifest.Version + ".zip",
		ArchiveBytes:   int64(len(archive)),
		ArchiveSHA256:  hex.EncodeToString(sum[:]),
		ContentDigest:  plugins.ContentDigest(v2Files),
		PublishedAt:    "2026-12-03T00:00:00Z",
	}
	signed, err := plugins.SignPluginCatalog(plugins.OfficialPluginCatalog{
		GeneratedAt: "2026-12-03T00:00:00Z",
		Plugins:     []plugins.OfficialPluginEntry{entry},
	}, plugins.DefaultOfficialKeyID, priv)
	if err != nil {
		t.Fatal(err)
	}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/owner/repo/releases/download/plugins-latest/" + plugins.PluginManifestAssetName:
			_, _ = w.Write(signed)
		case "/owner/repo/releases/download/plugins-latest/" + entry.Archive:
			_, _ = w.Write(archive)
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	newManager := func(t *testing.T, coreVersion string) (*plugins.Manager, string) {
		t.Helper()
		root := t.TempDir()
		db, err := storage.Open(filepath.Join(root, "plugins.db"))
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { _ = db.Close() })
		mgr, err := plugins.New(
			db,
			func() bool { return false },
			plugins.WithDataDir(root),
			plugins.WithBundled(func() (map[string]map[string][]byte, error) {
				return map[string]map[string][]byte{"kimicode-plus.monitor": v1Files}, nil
			}),
			plugins.WithOfficial(func() (map[string]string, error) {
				return map[string]string{"kimicode-plus.monitor": plugins.ContentDigest(v1Files)}, nil
			}),
			plugins.WithUpdater(plugins.UpdateOptions{
				CoreVersion:       coreVersion,
				Repo:              "owner/repo",
				ReleaseBaseURL:    srv.URL,
				AllowInsecureHTTP: true,
				OfficialKeys:      keys,
			}),
		)
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { mgr.Close() })
		if err := mgr.ReleaseBundled(ctx, map[string]map[string][]byte{"kimicode-plus.monitor": v1Files}); err != nil {
			t.Fatal(err)
		}
		return mgr, root
	}

	// The real default Version must clear the 0.2.15 gate and install.
	mgr, root := newManager(t, Version)
	st, err := mgr.CheckUpdates(ctx)
	if err != nil {
		t.Fatalf("check updates: %v", err)
	}
	item := st.Items["kimicode-plus.monitor"]
	if !item.UpdateAvailable || !item.CanApply {
		t.Fatalf("server.Version %s must install a minCoreVersion 0.2.15 plugin, got %+v", Version, item)
	}
	updated, err := mgr.ApplyUpdate(ctx, "kimicode-plus.monitor", plugins.UpdateRequest{ExpectedVersion: "1.1.4"})
	if err != nil {
		t.Fatalf("apply update with server.Version %s: %v", Version, err)
	}
	if updated.Version != "1.1.4" || !updated.Official {
		t.Fatalf("expected official 1.1.4 installed, got %+v", updated)
	}
	if _, err := os.Stat(filepath.Join(root, "plugins", "kimicode-plus.monitor", "renderer.js")); err != nil {
		t.Fatalf("installed plugin files missing: %v", err)
	}

	// One version lower must be blocked by the same signed catalog.
	oldMgr, _ := newManager(t, "0.2.14")
	st14, err := oldMgr.CheckUpdates(ctx)
	if err != nil {
		t.Fatalf("check updates at 0.2.14: %v", err)
	}
	blocked := st14.Items["kimicode-plus.monitor"]
	if blocked.CanApply {
		t.Fatalf("core 0.2.14 must not install a minCoreVersion 0.2.15 plugin: %+v", blocked)
	}
	if !strings.Contains(blocked.CannotApplyReason, "0.2.15") {
		t.Fatalf("block reason must cite the required core version: %q", blocked.CannotApplyReason)
	}
}

// TestServerVersionGateWithRealDiskPlugins packages real plugins from ../../plugins
// so the version gate is verified against the actual shipped manifests rather than
// hand-written JSON fixtures.
func TestServerVersionGateWithRealDiskPlugins(t *testing.T) {
	ctx := context.Background()
	pub, priv, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	keys := map[string]ed25519.PublicKey{plugins.DefaultOfficialKeyID: pub}
	disk, err := bundle.LoadDiskPlugins("../../plugins")
	if err != nil {
		t.Fatalf("load disk plugins: %v", err)
	}
	makeEntry := func(id, fallbackMinCore string) (plugins.OfficialPluginEntry, []byte) {
		files := disk[id]
		if len(files) == 0 {
			t.Fatalf("missing disk plugin %s", id)
		}
		manifest, err := plugins.ParseManifest(files["plugin.json"])
		if err != nil {
			t.Fatalf("parse %s: %v", id, err)
		}
		minCore := strings.TrimSpace(manifest.MinCoreVersion)
		if minCore == "" {
			minCore = fallbackMinCore
		}
		archive := zipPluginFiles(t, files)
		sum := sha256.Sum256(archive)
		return plugins.OfficialPluginEntry{
			ID:             manifest.ID,
			Name:           manifest.Name,
			Version:        manifest.Version,
			APIVersion:     manifest.APIVersion,
			HostVersions:   manifest.HostVersions,
			MinCoreVersion: minCore,
			Capabilities:   manifest.CapabilityNames(),
			Archive:        manifest.ID + "-" + manifest.Version + ".zip",
			ArchiveBytes:   int64(len(archive)),
			ArchiveSHA256:  hex.EncodeToString(sum[:]),
			ContentDigest:  plugins.ContentDigest(files),
			PublishedAt:    "2026-12-03T00:00:00Z",
		}, archive
	}
	accountsEntry, accountsArchive := makeEntry("kimicode-plus.accounts", "0.2.8")
	monitorEntry, monitorArchive := makeEntry("kimicode-plus.monitor", "0.2.8")
	browserExtEntry, browserExtArchive := makeEntry("kimicode-plus.browser-ext", "0.2.8")
	if accountsEntry.MinCoreVersion != "0.2.25" {
		t.Fatalf("real accounts minCoreVersion = %q, want 0.2.25", accountsEntry.MinCoreVersion)
	}
	if monitorEntry.MinCoreVersion != "0.2.30" {
		t.Fatalf("real monitor minCoreVersion = %q, want 0.2.30", monitorEntry.MinCoreVersion)
	}
	if browserExtEntry.MinCoreVersion != "0.2.31" {
		t.Fatalf("real browser-ext minCoreVersion = %q, want 0.2.31", browserExtEntry.MinCoreVersion)
	}
	signed, err := plugins.SignPluginCatalog(plugins.OfficialPluginCatalog{
		GeneratedAt:     "2026-12-03T00:00:00Z",
		Plugins:         []plugins.OfficialPluginEntry{monitorEntry},
		ExtendedPlugins: []plugins.OfficialPluginEntry{accountsEntry, browserExtEntry},
	}, plugins.DefaultOfficialKeyID, priv)
	if err != nil {
		t.Fatal(err)
	}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/owner/repo/releases/download/plugins-latest/" + plugins.PluginManifestAssetName:
			_, _ = w.Write(signed)
		case "/owner/repo/releases/download/plugins-latest/" + accountsEntry.Archive:
			_, _ = w.Write(accountsArchive)
		case "/owner/repo/releases/download/plugins-latest/" + monitorEntry.Archive:
			_, _ = w.Write(monitorArchive)
		case "/owner/repo/releases/download/plugins-latest/" + browserExtEntry.Archive:
			_, _ = w.Write(browserExtArchive)
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	newMgr := func(coreVersion string) *plugins.Manager {
		root := t.TempDir()
		db, err := storage.Open(filepath.Join(root, "plugins.db"))
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { _ = db.Close() })
		mgr, err := plugins.New(
			db,
			func() bool { return false },
			plugins.WithDataDir(root),
			plugins.WithOfficialSets(bundle.OfficialDigestSets),
			plugins.WithUpdater(plugins.UpdateOptions{
				CoreVersion:       coreVersion,
				Repo:              "owner/repo",
				ReleaseBaseURL:    srv.URL,
				AllowInsecureHTTP: true,
				OfficialKeys:      keys,
			}),
		)
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { mgr.Close() })
		return mgr
	}

	curMgr := newMgr(Version)
	stCur, err := curMgr.CheckUpdates(ctx)
	if err != nil {
		t.Fatalf("check updates at %s: %v", Version, err)
	}
	if !stCur.Items["kimicode-plus.accounts"].CanApply {
		t.Fatalf("core %s must allow installing real accounts plugin: %+v", Version, stCur.Items["kimicode-plus.accounts"])
	}
	if !stCur.Items["kimicode-plus.monitor"].CanApply {
		t.Fatalf("core %s must allow installing real monitor plugin: %+v", Version, stCur.Items["kimicode-plus.monitor"])
	}
	if !stCur.Items["kimicode-plus.browser-ext"].CanApply {
		t.Fatalf("core %s must allow installing real browser-ext plugin: %+v", Version, stCur.Items["kimicode-plus.browser-ext"])
	}
	if _, err := curMgr.ApplyUpdate(ctx, "kimicode-plus.accounts", plugins.UpdateRequest{ExpectedVersion: accountsEntry.Version, ConfirmCapabilities: true, ConfirmPrivileged: true}); err != nil {
		t.Fatalf("install real accounts plugin on core %s: %v", Version, err)
	}

	// Core 0.2.30 allows accounts (0.2.25) and monitor (0.2.30), but must block browser-ext (0.2.31).
	v30Mgr := newMgr("0.2.30")
	stV30, err := v30Mgr.CheckUpdates(ctx)
	if err != nil {
		t.Fatalf("check updates at 0.2.30: %v", err)
	}
	if !stV30.Items["kimicode-plus.monitor"].CanApply {
		t.Fatalf("core 0.2.30 must allow installing real monitor plugin: %+v", stV30.Items["kimicode-plus.monitor"])
	}
	if stV30.Items["kimicode-plus.browser-ext"].CanApply {
		t.Fatalf("core 0.2.30 must block browser-ext requiring 0.2.31: %+v", stV30.Items["kimicode-plus.browser-ext"])
	}
	if !strings.Contains(stV30.Items["kimicode-plus.browser-ext"].CannotApplyReason, "0.2.31") {
		t.Fatalf("browser-ext block reason on 0.2.30 must cite 0.2.31: %q", stV30.Items["kimicode-plus.browser-ext"].CannotApplyReason)
	}

	// Core 0.2.29 allows accounts (0.2.25) but must block monitor (0.2.30) and browser-ext (0.2.31).
	prevMgr := newMgr("0.2.29")
	stPrev, err := prevMgr.CheckUpdates(ctx)
	if err != nil {
		t.Fatalf("check updates at 0.2.29: %v", err)
	}
	if !stPrev.Items["kimicode-plus.accounts"].CanApply {
		t.Fatalf("core 0.2.29 must allow installing real accounts plugin: %+v", stPrev.Items["kimicode-plus.accounts"])
	}
	for id, wantMin := range map[string]string{
		"kimicode-plus.monitor":     "0.2.30",
		"kimicode-plus.browser-ext": "0.2.31",
	} {
		if stPrev.Items[id].CanApply {
			t.Fatalf("core 0.2.29 must block %s requiring %s: %+v", id, wantMin, stPrev.Items[id])
		}
		if !strings.Contains(stPrev.Items[id].CannotApplyReason, wantMin) {
			t.Fatalf("%s block reason on 0.2.29 must cite %s: %q", id, wantMin, stPrev.Items[id].CannotApplyReason)
		}
	}

	oldMgr := newMgr("0.2.24")
	stOld, err := oldMgr.CheckUpdates(ctx)
	if err != nil {
		t.Fatalf("check updates at 0.2.24: %v", err)
	}
	if stOld.Items["kimicode-plus.accounts"].CanApply {
		t.Fatalf("core 0.2.24 must block real accounts plugin requiring 0.2.25: %+v", stOld.Items["kimicode-plus.accounts"])
	}
	if !strings.Contains(stOld.Items["kimicode-plus.accounts"].CannotApplyReason, "0.2.25") {
		t.Fatalf("accounts block reason on 0.2.24 must cite 0.2.25: %q", stOld.Items["kimicode-plus.accounts"].CannotApplyReason)
	}
	if stOld.Items["kimicode-plus.monitor"].CanApply {
		t.Fatalf("core 0.2.24 must block real monitor plugin requiring 0.2.30: %+v", stOld.Items["kimicode-plus.monitor"])
	}
	if !strings.Contains(stOld.Items["kimicode-plus.monitor"].CannotApplyReason, "0.2.30") {
		t.Fatalf("monitor block reason on 0.2.24 must cite 0.2.30: %q", stOld.Items["kimicode-plus.monitor"].CannotApplyReason)
	}
}
