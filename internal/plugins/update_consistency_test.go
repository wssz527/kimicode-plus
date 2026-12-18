package plugins

import (
	"context"
	"crypto/ed25519"
	"crypto/rand"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"testing"

	"enhancedkimi/internal/storage"
)

type callbackEnableGate struct {
	mu       sync.Mutex
	calls    int
	refuseOn int
	onRefuse func()
}

func (g *callbackEnableGate) CheckEnable(context.Context, string) (string, string) {
	g.mu.Lock()
	g.calls++
	call := g.calls
	g.mu.Unlock()
	if call != g.refuseOn {
		return "", ""
	}
	if g.onRefuse != nil {
		g.onRefuse()
	}
	return "TEST_UPDATE_BLOCKED", "测试门禁拒绝新版本"
}

func signSingleOfficialPlugin(t *testing.T, files map[string][]byte, remoteHosts []string, remoteMinCore string) (OfficialPluginEntry, []byte, []byte, ed25519.PublicKey) {
	t.Helper()
	pub, priv, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatalf("keygen: %v", err)
	}
	entry, archive := makeSignedEntry(t, files, "", "")
	if remoteHosts != nil {
		entry.HostVersions = append([]string(nil), remoteHosts...)
	}
	entry.MinCoreVersion = remoteMinCore
	signed, err := SignPluginCatalog(OfficialPluginCatalog{
		GeneratedAt: "2026-12-18T00:00:00Z",
		Plugins:     []OfficialPluginEntry{entry},
	}, DefaultOfficialKeyID, priv)
	if err != nil {
		t.Fatalf("sign catalog: %v", err)
	}
	return entry, archive, signed, pub
}

func serveSignedPlugin(t *testing.T, entry OfficialPluginEntry, archive, signed []byte) *httptest.Server {
	t.Helper()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case strings.HasSuffix(r.URL.Path, "/plugins-manifest.json"):
			_, _ = w.Write(signed)
		case strings.HasSuffix(r.URL.Path, "/"+entry.Archive):
			_, _ = w.Write(archive)
		default:
			http.NotFound(w, r)
		}
	}))
	t.Cleanup(srv.Close)
	return srv
}

func TestRollbackIntentWriteFailureDefersRollbackToRestart(t *testing.T) {
	ctx := context.Background()
	const id = "kimicode-plus.rollback-intent"
	v1Files := map[string][]byte{
		"plugin.json": []byte(`{"id":"kimicode-plus.rollback-intent","name":"Rollback","version":"1.0.0","apiVersion":1,"hostVersions":["1.*"],"entry":{"renderer":"renderer.js"},"capabilities":["ui:thinking","storage"]}`),
		"renderer.js": []byte("export function activate() { return 'v1'; }\n"),
		"LICENSE":     []byte("MIT\n"),
	}
	v2Files := map[string][]byte{
		"plugin.json": []byte(`{"id":"kimicode-plus.rollback-intent","name":"Rollback","version":"1.0.1","apiVersion":1,"hostVersions":["1.*"],"entry":{"renderer":"renderer.js"},"capabilities":["ui:thinking","storage"]}`),
		"renderer.js": []byte("export function activate() { return 'v2'; }\n"),
		"LICENSE":     []byte("MIT\n"),
	}
	entryV2, archiveV2, signedManifest, pub := signSingleOfficialPlugin(t, v2Files, nil, "0.2.8")
	srv := serveSignedPlugin(t, entryV2, archiveV2, signedManifest)

	root := t.TempDir()
	dbPath := filepath.Join(root, "plugins.db")
	db, err := storage.Open(dbPath)
	if err != nil {
		t.Fatal(err)
	}
	bundledSet := map[string]map[string][]byte{id: v1Files}
	manager, err := New(
		db,
		func() bool { return false },
		WithDataDir(root),
		WithHostVersion("1.3.7"),
		WithBundled(func() (map[string]map[string][]byte, error) { return bundledSet, nil }),
		WithOfficial(func() (map[string]string, error) {
			return map[string]string{id: ContentDigest(v1Files)}, nil
		}),
		WithUpdater(UpdateOptions{
			CoreVersion:       "0.2.8",
			Repo:              "owner/repo",
			ReleaseBaseURL:    srv.URL,
			AllowInsecureHTTP: true,
			HTTPClient:        srv.Client(),
			OfficialKeys:      map[string]ed25519.PublicKey{DefaultOfficialKeyID: pub},
		}),
	)
	if err != nil {
		t.Fatal(err)
	}
	if err := manager.ReleaseBundled(ctx, bundledSet); err != nil {
		t.Fatalf("release bundled: %v", err)
	}
	if _, err := manager.Enable(ctx, id); err != nil {
		t.Fatalf("enable v1: %v", err)
	}

	target := filepath.Join(root, "plugins", id)
	blocker := updateTxPath(target) + ".tmp"
	var blockErr error
	manager.UseEnableGate(&callbackEnableGate{
		refuseOn: 1,
		onRefuse: func() {
			blockErr = os.MkdirAll(blocker, 0o700)
		},
	})
	_, err = manager.ApplyUpdate(ctx, id, UpdateRequest{ExpectedVersion: "1.0.1"})
	if blockErr != nil {
		t.Fatalf("create update transaction blocker: %v", blockErr)
	}
	var pluginErr *Error
	if !errors.As(err, &pluginErr) || pluginErr.Code != "PLUGIN_UPDATE_ROLLBACK_FAILED" || pluginErr.Status != http.StatusInternalServerError {
		t.Fatalf("ApplyUpdate error = %v, want 500 PLUGIN_UPDATE_ROLLBACK_FAILED", err)
	}
	deferred := manager.Get2(id)
	if deferred.Version != "1.0.1" || deferred.State != StateFaulted || !deferred.Desired || deferred.Enabled {
		t.Fatalf("deferred rollback state = %+v, want faulted v2 with preserved desired=true", deferred)
	}
	if _, statErr := os.Stat(target + ".previous"); statErr != nil {
		t.Fatalf("previous backup missing before restart: %v", statErr)
	}
	tx, txErr := readUpdateTx(target)
	if txErr != nil || tx == nil || tx.NewVersion != "1.0.1" {
		t.Fatalf("update transaction missing before restart: tx=%+v err=%v", tx, txErr)
	}
	_ = manager.Close()
	_ = db.Close()

	if err := os.RemoveAll(blocker); err != nil {
		t.Fatalf("remove update transaction blocker: %v", err)
	}
	dbReopen, err := storage.Open(dbPath)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = dbReopen.Close() })
	reopened, err := New(
		dbReopen,
		func() bool { return false },
		WithDataDir(root),
		WithHostVersion("1.3.7"),
		WithBundled(func() (map[string]map[string][]byte, error) { return bundledSet, nil }),
	)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = reopened.Close() })
	recovered := reopened.Get2(id)
	if recovered.Version != "1.0.0" || recovered.State != StateEnabled || !recovered.Desired {
		t.Fatalf("restart recovery = %+v, want enabled v1", recovered)
	}
	renderer, readErr := os.ReadFile(filepath.Join(target, "renderer.js"))
	if readErr != nil || !strings.Contains(string(renderer), "v1") {
		t.Fatalf("restart recovery did not restore v1 files: %v", readErr)
	}
	if _, statErr := os.Stat(target + ".previous"); !os.IsNotExist(statErr) {
		t.Fatalf("backup survived recovered rollback: %v", statErr)
	}
	if _, statErr := os.Stat(updateTxPath(target)); !os.IsNotExist(statErr) {
		t.Fatalf("update transaction survived recovered rollback: %v", statErr)
	}
}

func TestOfficialPackagesRejectUnpackedVersionMismatch(t *testing.T) {
	ctx := context.Background()

	t.Run("update host mismatch", func(t *testing.T) {
		const id = "kimicode-plus.compat-update"
		v1Files := map[string][]byte{
			"plugin.json": []byte(`{"id":"kimicode-plus.compat-update","name":"Compat","version":"1.0.0","apiVersion":1,"hostVersions":["1.*"],"entry":{"renderer":"renderer.js"},"capabilities":["ui:thinking","storage"]}`),
			"renderer.js": []byte("export function activate() { return 'v1'; }\n"),
			"LICENSE":     []byte("MIT\n"),
		}
		v2Files := map[string][]byte{
			"plugin.json": []byte(`{"id":"kimicode-plus.compat-update","name":"Compat","version":"1.0.1","apiVersion":1,"hostVersions":["2.*"],"entry":{"renderer":"renderer.js"},"capabilities":["ui:thinking","storage"]}`),
			"renderer.js": []byte("export function activate() { return 'v2'; }\n"),
			"LICENSE":     []byte("MIT\n"),
		}
		entry, archive, signed, pub := signSingleOfficialPlugin(t, v2Files, []string{"1.*"}, "0.2.8")
		srv := serveSignedPlugin(t, entry, archive, signed)
		root := t.TempDir()
		db, err := storage.Open(filepath.Join(root, "plugins.db"))
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { _ = db.Close() })
		manager, err := New(
			db,
			func() bool { return false },
			WithDataDir(root),
			WithHostVersion("1.3.7"),
			WithUpdater(UpdateOptions{
				CoreVersion:       "0.2.8",
				Repo:              "owner/repo",
				ReleaseBaseURL:    srv.URL,
				AllowInsecureHTTP: true,
				HTTPClient:        srv.Client(),
				OfficialKeys:      map[string]ed25519.PublicKey{DefaultOfficialKeyID: pub},
			}),
		)
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { _ = manager.Close() })
		if err := manager.ReleaseBundled(ctx, map[string]map[string][]byte{id: v1Files}); err != nil {
			t.Fatalf("release bundled: %v", err)
		}

		_, err = manager.ApplyUpdate(ctx, id, UpdateRequest{ConfirmCapabilities: true})
		var pluginErr *Error
		if !errors.As(err, &pluginErr) || pluginErr.Code != "PLUGIN_PACKAGE_MISMATCH" || pluginErr.Status != http.StatusBadGateway {
			t.Fatalf("ApplyUpdate error = %v, want 502 PLUGIN_PACKAGE_MISMATCH", err)
		}
		got := manager.Get2(id)
		if got.Version != "1.0.0" || got.State != StateDisabled {
			t.Fatalf("mismatched update changed installed plugin: %+v", got)
		}
		target := filepath.Join(root, "plugins", id)
		renderer, readErr := os.ReadFile(filepath.Join(target, "renderer.js"))
		if readErr != nil || !strings.Contains(string(renderer), "v1") {
			t.Fatalf("mismatched update replaced v1 files: %v", readErr)
		}
		if _, statErr := os.Stat(target + ".previous"); !os.IsNotExist(statErr) {
			t.Fatalf("mismatched update left a backup: %v", statErr)
		}
	})

	t.Run("install min core mismatch", func(t *testing.T) {
		const id = "kimicode-plus.compat-install"
		files := map[string][]byte{
			"plugin.json": []byte(`{"id":"kimicode-plus.compat-install","name":"Compat","version":"1.0.0","apiVersion":1,"hostVersions":["1.*"],"minCoreVersion":"9.9.9","entry":{"renderer":"renderer.js"},"capabilities":["ui:thinking","storage"]}`),
			"renderer.js": []byte("export function activate() { return 'new'; }\n"),
			"LICENSE":     []byte("MIT\n"),
		}
		entry, archive, signed, pub := signSingleOfficialPlugin(t, files, []string{"1.*"}, "0.1.0")
		srv := serveSignedPlugin(t, entry, archive, signed)
		root := t.TempDir()
		db, err := storage.Open(filepath.Join(root, "plugins.db"))
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { _ = db.Close() })
		manager, err := New(
			db,
			func() bool { return false },
			WithDataDir(root),
			WithHostVersion("1.3.7"),
			WithUpdater(UpdateOptions{
				CoreVersion:       "0.2.8",
				Repo:              "owner/repo",
				ReleaseBaseURL:    srv.URL,
				AllowInsecureHTTP: true,
				HTTPClient:        srv.Client(),
				OfficialKeys:      map[string]ed25519.PublicKey{DefaultOfficialKeyID: pub},
			}),
		)
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { _ = manager.Close() })

		_, err = manager.ApplyUpdate(ctx, id, UpdateRequest{ConfirmCapabilities: true})
		var pluginErr *Error
		if !errors.As(err, &pluginErr) || pluginErr.Code != "PLUGIN_PACKAGE_MISMATCH" || pluginErr.Status != http.StatusBadGateway {
			t.Fatalf("ApplyUpdate error = %v, want 502 PLUGIN_PACKAGE_MISMATCH", err)
		}
		if _, ok := manager.Get(id); ok {
			t.Fatal("incompatible package was installed")
		}
		target := filepath.Join(root, "plugins", id)
		if _, statErr := os.Stat(target); !os.IsNotExist(statErr) {
			t.Fatalf("incompatible package left files behind: %v", statErr)
		}
		var rows int
		if err := db.QueryRow(`SELECT count(*) FROM plugin_installs WHERE id=?`, id).Scan(&rows); err != nil {
			t.Fatal(err)
		}
		if rows != 0 {
			t.Fatalf("incompatible package wrote %d install records", rows)
		}
	})
}

func TestOfficialReinstallClearsPendingUninstallBeforeCommit(t *testing.T) {
	if runtime.GOOS == "windows" || os.Geteuid() == 0 {
		t.Skip("chmod-based removal failure is not portable to Windows or root")
	}
	ctx := context.Background()
	const id = "kimicode-plus.reinstall"
	files := map[string][]byte{
		"plugin.json": []byte(`{"id":"kimicode-plus.reinstall","name":"Reinstall","version":"1.0.0","apiVersion":1,"hostVersions":["1.*"],"entry":{"renderer":"renderer.js"},"capabilities":["ui:thinking","storage"]}`),
		"renderer.js": []byte("export function activate() { return 'new'; }\n"),
		"LICENSE":     []byte("MIT\n"),
	}
	entry, archive, signed, pub := signSingleOfficialPlugin(t, files, nil, "0.2.8")
	srv := serveSignedPlugin(t, entry, archive, signed)

	root := t.TempDir()
	dbPath := filepath.Join(root, "plugins.db")
	db, err := storage.Open(dbPath)
	if err != nil {
		t.Fatal(err)
	}
	manager, err := New(
		db,
		func() bool { return false },
		WithDataDir(root),
		WithHostVersion("1.3.7"),
		WithUpdater(UpdateOptions{
			CoreVersion:       "0.2.8",
			Repo:              "owner/repo",
			ReleaseBaseURL:    srv.URL,
			AllowInsecureHTTP: true,
			HTTPClient:        srv.Client(),
			OfficialKeys:      map[string]ed25519.PublicKey{DefaultOfficialKeyID: pub},
		}),
	)
	if err != nil {
		t.Fatal(err)
	}
	if err := manager.ReleaseBundled(ctx, map[string]map[string][]byte{id: files}); err != nil {
		t.Fatalf("release bundled: %v", err)
	}
	if err := manager.Uninstall(ctx, id); err != nil {
		t.Fatalf("uninstall: %v", err)
	}

	target := filepath.Join(root, "plugins", id)
	pendingDir := uninstallPendingDir(target)
	lockedDir := filepath.Join(pendingDir, "locked")
	if err := os.MkdirAll(lockedDir, 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(lockedDir, "keep"), []byte("pending"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.Chmod(lockedDir, 0o500); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		_ = os.Chmod(lockedDir, 0o700)
		_ = os.RemoveAll(pendingDir)
	})

	_, err = manager.ApplyUpdate(ctx, id, UpdateRequest{ConfirmCapabilities: true})
	var pluginErr *Error
	if !errors.As(err, &pluginErr) || pluginErr.Code != "PLUGIN_UNINSTALL_FAILED" {
		t.Fatalf("ApplyUpdate over blocked pending-uninstall dir = %v, want PLUGIN_UNINSTALL_FAILED", err)
	}
	var count, tombstones int
	if err := db.QueryRow(`SELECT count(*), coalesce(sum(tombstone),0) FROM plugin_installs WHERE id=?`, id).Scan(&count, &tombstones); err != nil {
		t.Fatal(err)
	}
	if count != 1 || tombstones != 1 {
		t.Fatalf("failed reinstall left rows=%d tombstones=%d, want 1 tombstone", count, tombstones)
	}
	if _, statErr := os.Stat(target); !os.IsNotExist(statErr) {
		t.Fatalf("failed reinstall wrote plugin files: %v", statErr)
	}
	if _, statErr := os.Stat(pendingDir); statErr != nil {
		t.Fatalf("failed reinstall removed pending-uninstall directory: %v", statErr)
	}

	if err := os.Chmod(lockedDir, 0o700); err != nil {
		t.Fatal(err)
	}
	installed, err := manager.ApplyUpdate(ctx, id, UpdateRequest{ConfirmCapabilities: true})
	if err != nil {
		t.Fatalf("retry online install: %v", err)
	}
	if installed.Version != "1.0.0" || installed.State != StateDisabled {
		t.Fatalf("reinstalled plugin = %+v, want disabled 1.0.0", installed)
	}
	if _, statErr := os.Stat(pendingDir); !os.IsNotExist(statErr) {
		t.Fatalf("pending-uninstall directory survived successful reinstall: %v", statErr)
	}
	if err := db.QueryRow(`SELECT count(*), coalesce(sum(tombstone),0) FROM plugin_installs WHERE id=?`, id).Scan(&count, &tombstones); err != nil {
		t.Fatal(err)
	}
	if count != 1 || tombstones != 0 {
		t.Fatalf("successful reinstall left rows=%d tombstones=%d, want installed row", count, tombstones)
	}
	_ = manager.Close()
	_ = db.Close()

	dbReopen, err := storage.Open(dbPath)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = dbReopen.Close() })
	reopened, err := New(dbReopen, func() bool { return false }, WithDataDir(root), WithHostVersion("1.3.7"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = reopened.Close() })
	got, ok := reopened.Get(id)
	if !ok || got.Version != "1.0.0" || got.State != StateDisabled {
		t.Fatalf("restart after reinstall = %+v (ok=%v), want installed disabled 1.0.0", got, ok)
	}
}
