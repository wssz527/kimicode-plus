package plugins

import (
	"context"
	"crypto/ed25519"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"enhancedkimi/internal/storage"
)

func updateRollbackTestFiles(id string) (map[string][]byte, map[string][]byte) {
	v1 := map[string][]byte{
		"plugin.json": []byte(`{"id":"` + id + `","name":"Rollback","version":"1.0.0","apiVersion":2,"hostVersions":["1.*"],"entry":{"renderer":"renderer.js"},"capabilities":["ui:thinking"]}`),
		"renderer.js": []byte("export function activate() { return 'v1-clean'; }\n"),
		"LICENSE":     []byte("MIT\n"),
	}
	v2 := map[string][]byte{
		"plugin.json": []byte(`{"id":"` + id + `","name":"Rollback","version":"2.0.0","apiVersion":2,"hostVersions":["1.*"],"entry":{"renderer":"renderer.js"},"capabilities":["ui:thinking"]}`),
		"renderer.js": []byte("export function activate() { return 'v2'; }\n"),
		"LICENSE":     []byte("MIT\n"),
	}
	return v1, v2
}

func injectRollbackFailure(t *testing.T, target, backup, mode string) func() {
	t.Helper()
	originalRemoveAll, originalRename := pluginRemoveAllPath, pluginRenamePath
	restore := func() {
		pluginRemoveAllPath = originalRemoveAll
		pluginRenamePath = originalRename
	}
	t.Cleanup(restore)
	switch mode {
	case "remove":
		pluginRemoveAllPath = func(path string) error {
			if path == target {
				return errors.New("simulated persistent sharing violation while removing new version")
			}
			return originalRemoveAll(path)
		}
	case "rename":
		pluginRenamePath = func(src, dst string) error {
			if src == backup && dst == target {
				return errors.New("simulated persistent sharing violation while restoring previous version")
			}
			return originalRename(src, dst)
		}
	default:
		t.Fatalf("unknown rollback failure mode %q", mode)
	}
	return restore
}

func TestFailedOfficialUpdateRollbackPreservesBackupAndRecoversOnRestart(t *testing.T) {
	for _, mode := range []string{"remove", "rename"} {
		t.Run(mode, func(t *testing.T) {
			ctx := context.Background()
			const id = "kimicode-plus.rollback-lock"
			v1, v2 := updateRollbackTestFiles(id)
			entry, archive, signed, pub := signSingleOfficialPlugin(t, v2, nil, "0.2.8")
			srv := serveSignedPlugin(t, entry, archive, signed)

			root := t.TempDir()
			dbPath := filepath.Join(root, "state.db")
			db, err := storage.Open(dbPath)
			if err != nil {
				t.Fatal(err)
			}
			bundled := map[string]map[string][]byte{id: v1}
			manager, err := New(
				db,
				func() bool { return false },
				WithDataDir(root),
				WithHostVersion("1.5.1"),
				WithBundled(func() (map[string]map[string][]byte, error) { return bundled, nil }),
				WithOfficial(func() (map[string]string, error) {
					return map[string]string{id: ContentDigest(v1)}, nil
				}),
				WithUpdater(UpdateOptions{
					CoreVersion:       "0.2.8",
					ReleaseBaseURL:    srv.URL,
					AllowInsecureHTTP: true,
					HTTPClient:        srv.Client(),
					OfficialKeys:      map[string]ed25519.PublicKey{DefaultOfficialKeyID: pub},
				}),
			)
			if err != nil {
				t.Fatal(err)
			}
			if err := manager.ReleaseBundled(ctx, bundled); err != nil {
				t.Fatal(err)
			}
			if _, err := manager.Enable(ctx, id); err != nil {
				t.Fatal(err)
			}
			manager.UseEnableGate(&callbackEnableGate{refuseOn: 1})

			target := filepath.Join(root, "plugins", id)
			backup := target + ".previous"
			restoreHooks := injectRollbackFailure(t, target, backup, mode)
			_, applyErr := manager.ApplyUpdate(ctx, id, UpdateRequest{})
			var pluginErr *Error
			if !errors.As(applyErr, &pluginErr) || pluginErr.Code != "PLUGIN_UPDATE_ROLLBACK_FAILED" {
				t.Fatalf("ApplyUpdate error = %v, want PLUGIN_UPDATE_ROLLBACK_FAILED", applyErr)
			}
			failed := manager.Get2(id)
			if failed.State != StateFaulted || failed.Enabled || !failed.Desired || failed.Version != "2.0.0" {
				t.Fatalf("failed rollback state = %+v, want faulted v2 with desired=true", failed)
			}
			if _, statErr := os.Stat(backup); statErr != nil {
				t.Fatalf("previous backup must survive failed rollback: %v", statErr)
			}
			tx, txErr := readUpdateTx(target)
			if txErr != nil || tx == nil || tx.Phase != "rolling_back" || tx.OldVersion != "1.0.0" {
				t.Fatalf("recoverable rollback transaction missing: tx=%+v err=%v", tx, txErr)
			}
			_ = manager.Close()
			_ = db.Close()

			// Disable the injected fault, then restart to exercise the normal
			// startup recovery path.
			restoreHooks()

			db2, err := storage.Open(dbPath)
			if err != nil {
				t.Fatal(err)
			}
			t.Cleanup(func() { _ = db2.Close() })
			reopened, err := New(
				db2,
				func() bool { return false },
				WithDataDir(root),
				WithHostVersion("1.5.1"),
				WithBundled(func() (map[string]map[string][]byte, error) { return bundled, nil }),
				WithOfficial(func() (map[string]string, error) {
					return map[string]string{id: ContentDigest(v1)}, nil
				}),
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
			if readErr != nil || !strings.Contains(string(renderer), "v1-clean") {
				t.Fatalf("restart recovery did not restore v1 files: %v", readErr)
			}
			if _, statErr := os.Stat(backup); !os.IsNotExist(statErr) {
				t.Fatalf("backup survived recovered rollback: %v", statErr)
			}
			if _, statErr := os.Stat(updateTxPath(target)); !os.IsNotExist(statErr) {
				t.Fatalf("update transaction survived recovered rollback: %v", statErr)
			}
		})
	}
}

func TestFailedPreCommitRollbackPreservesBackupAndRecoversOnRestart(t *testing.T) {
	for _, mode := range []string{"remove", "rename"} {
		t.Run(mode, func(t *testing.T) {
			ctx := context.Background()
			const id = "kimicode-plus.precommit-lock"
			fileV1, fileV2 := updateRollbackTestFiles(id)
			root := t.TempDir()
			dbPath := filepath.Join(root, "state.db")
			db, err := storage.Open(dbPath)
			if err != nil {
				t.Fatal(err)
			}
			bundled := map[string]map[string][]byte{id: fileV1}
			manager, err := New(
				db,
				func() bool { return false },
				WithDataDir(root),
				WithHostVersion("1.5.1"),
				WithBundled(func() (map[string]map[string][]byte, error) { return bundled, nil }),
				WithOfficial(func() (map[string]string, error) {
					return map[string]string{id: ContentDigest(fileV1)}, nil
				}),
			)
			if err != nil {
				t.Fatal(err)
			}
			if err := manager.ReleaseBundled(ctx, bundled); err != nil {
				t.Fatal(err)
			}
			if _, err := manager.Enable(ctx, id); err != nil {
				t.Fatal(err)
			}

			stageDir := t.TempDir()
			stagePlugin := filepath.Join(stageDir, "plugin")
			if err := os.MkdirAll(stagePlugin, 0o700); err != nil {
				t.Fatal(err)
			}
			for name, data := range fileV2 {
				if err := os.WriteFile(filepath.Join(stagePlugin, name), data, 0o600); err != nil {
					t.Fatal(err)
				}
			}
			v2Manifest, err := ParseManifest(fileV2["plugin.json"])
			if err != nil {
				t.Fatal(err)
			}
			badStaged := stagedPackage{
				dir:      stageDir,
				manifest: v2Manifest,
				data:     fileV2["plugin.json"],
				digest:   strings.Repeat("0", 64),
			}
			target := filepath.Join(root, "plugins", id)
			backup := target + ".previous"
			restoreHooks := injectRollbackFailure(t, target, backup, mode)
			_, commitErr := manager.commitOfficialUpdate(ctx, badStaged, nil, false)
			var pluginErr *Error
			if !errors.As(commitErr, &pluginErr) || pluginErr.Code != "PLUGIN_UPDATE_ROLLBACK_FAILED" {
				t.Fatalf("commitOfficialUpdate error = %v, want PLUGIN_UPDATE_ROLLBACK_FAILED", commitErr)
			}
			failed := manager.Get2(id)
			if failed.State != StateFaulted || failed.Enabled || !failed.Desired {
				t.Fatalf("failed pre-commit rollback state = %+v, want faulted with desired=true", failed)
			}
			if _, statErr := os.Stat(backup); statErr != nil {
				t.Fatalf("previous backup must survive failed pre-commit rollback: %v", statErr)
			}
			tx, txErr := readUpdateTx(target)
			if txErr != nil || tx == nil || tx.Phase != "rolling_back" {
				t.Fatalf("recoverable pre-commit transaction missing: tx=%+v err=%v", tx, txErr)
			}
			_ = manager.Close()
			_ = db.Close()

			restoreHooks()
			db2, err := storage.Open(dbPath)
			if err != nil {
				t.Fatal(err)
			}
			t.Cleanup(func() { _ = db2.Close() })
			reopened, err := New(
				db2,
				func() bool { return false },
				WithDataDir(root),
				WithHostVersion("1.5.1"),
				WithBundled(func() (map[string]map[string][]byte, error) { return bundled, nil }),
				WithOfficial(func() (map[string]string, error) {
					return map[string]string{id: ContentDigest(fileV1)}, nil
				}),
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
			if readErr != nil || !strings.Contains(string(renderer), "v1-clean") {
				t.Fatalf("restart recovery did not restore v1 files: %v", readErr)
			}
			if _, statErr := os.Stat(backup); !os.IsNotExist(statErr) {
				t.Fatalf("backup survived recovered pre-commit rollback: %v", statErr)
			}
			if _, statErr := os.Stat(updateTxPath(target)); !os.IsNotExist(statErr) {
				t.Fatalf("transaction survived recovered pre-commit rollback: %v", statErr)
			}
		})
	}
}

func TestPendingUpdateCleanupKeepsTransactionWhenBackupRemovalFails(t *testing.T) {
	root := t.TempDir()
	target := filepath.Join(root, "插件 空格")
	backup := target + ".previous"
	if err := os.MkdirAll(target, 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(backup, 0o700); err != nil {
		t.Fatal(err)
	}
	if err := writeUpdateTx(target, updateTransaction{PluginID: "test.cleanup", Phase: "pending_activation"}); err != nil {
		t.Fatal(err)
	}

	originalRemoveAll, originalRename := pluginRemoveAllPath, pluginRenamePath
	t.Cleanup(func() {
		pluginRemoveAllPath = originalRemoveAll
		pluginRenamePath = originalRename
	})
	pluginRemoveAllPath = func(path string) error {
		if path == backup {
			return errors.New("simulated persistent sharing violation")
		}
		return originalRemoveAll(path)
	}

	var manager Manager
	if err := manager.clearPendingUpdateFiles("test.cleanup", target); err == nil {
		t.Fatal("cleanup must fail while the previous backup cannot be removed")
	}
	if _, err := os.Stat(backup); err != nil {
		t.Fatalf("backup disappeared after failed cleanup: %v", err)
	}
	if _, err := os.Stat(updateTxPath(target)); err != nil {
		t.Fatalf("transaction must survive failed backup cleanup: %v", err)
	}

	pluginRemoveAllPath = originalRemoveAll
	if err := manager.clearPendingUpdateFiles("test.cleanup", target); err != nil {
		t.Fatalf("cleanup after lock release failed: %v", err)
	}
	if _, err := os.Stat(backup); !os.IsNotExist(err) {
		t.Fatalf("backup should be removed after cleanup succeeds: %v", err)
	}
	if _, err := os.Stat(updateTxPath(target)); !os.IsNotExist(err) {
		t.Fatalf("transaction should be removed after cleanup succeeds: %v", err)
	}
}

func TestFailedUninstallPreservesPendingUpdateBackupUntilCommit(t *testing.T) {
	ctx := context.Background()
	const id = "test.uninstall-lock"
	root := t.TempDir()
	db, err := storage.Open(filepath.Join(root, "state.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = db.Close() })
	files := map[string][]byte{
		"plugin.json": []byte(`{"id":"` + id + `","name":"Uninstall Lock","version":"1.0.0","apiVersion":2,"hostVersions":["1.*"],"entry":{"renderer":"renderer.js"},"capabilities":["ui:thinking"]}`),
		"renderer.js": []byte("export function activate() {}\n"),
		"LICENSE":     []byte("MIT\n"),
	}
	manager, err := New(db, func() bool { return false }, WithDataDir(root), WithHostVersion("1.5.1"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = manager.Close() })
	if err := manager.ReleaseBundled(ctx, map[string]map[string][]byte{id: files}); err != nil {
		t.Fatal(err)
	}
	target := filepath.Join(root, "plugins", id)
	backup := target + ".previous"
	if err := os.MkdirAll(backup, 0o700); err != nil {
		t.Fatal(err)
	}
	if err := writeUpdateTx(target, updateTransaction{
		PluginID: id, Phase: "rolling_back", OldVersion: "1.0.0", OldDesired: true,
		OldSource: SourceBundled, OldInstallDigest: ContentDigest(files), NewVersion: "2.0.0",
	}); err != nil {
		t.Fatal(err)
	}
	pendingDir := uninstallPendingDir(target)
	originalRemoveAll, originalRename := pluginRemoveAllPath, pluginRenamePath
	t.Cleanup(func() {
		pluginRemoveAllPath = originalRemoveAll
		pluginRenamePath = originalRename
	})
	pluginRenamePath = func(src, dst string) error {
		if src == target && dst == pendingDir {
			return errors.New("simulated persistent sharing violation")
		}
		return originalRename(src, dst)
	}
	if err := manager.Uninstall(ctx, id); err == nil {
		t.Fatal("uninstall must fail while the plugin directory cannot be moved")
	}
	if _, err := os.Stat(backup); err != nil {
		t.Fatalf("pending update backup disappeared after failed uninstall: %v", err)
	}
	if _, err := os.Stat(updateTxPath(target)); err != nil {
		t.Fatalf("pending update transaction disappeared after failed uninstall: %v", err)
	}
	pluginRenamePath = originalRename
	if err := manager.Uninstall(ctx, id); err != nil {
		t.Fatalf("uninstall after lock release failed: %v", err)
	}
	if _, err := os.Stat(backup); !os.IsNotExist(err) {
		t.Fatalf("backup should be removed after committed uninstall: %v", err)
	}
	if _, err := os.Stat(updateTxPath(target)); !os.IsNotExist(err) {
		t.Fatalf("transaction should be removed after committed uninstall: %v", err)
	}
}

func TestFailedLocalInstallRestorePreservesBackupAndRecoversOnRestart(t *testing.T) {
	ctx := context.Background()
	const id = "test.local-install-lock"
	root := t.TempDir()
	dbPath := filepath.Join(root, "state.db")
	db, err := storage.Open(dbPath)
	if err != nil {
		t.Fatal(err)
	}
	manager, err := New(db, func() bool { return false }, WithDataDir(root), WithHostVersion("1.5.1"))
	if err != nil {
		t.Fatal(err)
	}

	writeSource := func(version, content string) string {
		t.Helper()
		dir := t.TempDir()
		manifest := []byte(`{"id":"` + id + `","name":"Local Lock","version":"` + version + `","apiVersion":2,"hostVersions":["1.*"],"entry":{"renderer":"renderer.js"},"capabilities":["ui:thinking"]}`)
		if err := os.WriteFile(filepath.Join(dir, "plugin.json"), manifest, 0o600); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(dir, "renderer.js"), []byte(content), 0o600); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(dir, "LICENSE"), []byte("MIT\n"), 0o600); err != nil {
			t.Fatal(err)
		}
		return dir
	}

	sourceV1 := writeSource("1.0.0", "export function activate() { return 'v1-clean'; }\n")
	caps := []string{"ui:thinking"}
	if _, err := manager.Install(ctx, InstallRequest{
		Root:          sourceV1,
		PackageDigest: previewDigest(t, manager, sourceV1),
		Capabilities:  &caps,
	}); err != nil {
		t.Fatal(err)
	}
	sourceV2 := writeSource("2.0.0", "export function activate() { return 'v2'; }\n")
	pkg, err := manager.preparePackage(sourceV2)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = removePluginDir(pkg.dir) })
	pkg.digest, err = localDirectoryDigest(pkg.pluginDir())
	if err != nil {
		t.Fatal(err)
	}
	if err := pkg.validate(); err != nil {
		t.Fatal(err)
	}
	grants, err := manager.resolveGrants(pkg.manifest, caps)
	if err != nil {
		t.Fatal(err)
	}
	if err := db.Close(); err != nil {
		t.Fatal(err)
	}

	target := filepath.Join(root, "plugins", id)
	backup := target + ".previous"
	originalRemoveAll, originalRename := pluginRemoveAllPath, pluginRenamePath
	t.Cleanup(func() {
		pluginRemoveAllPath = originalRemoveAll
		pluginRenamePath = originalRename
	})
	pluginRemoveAllPath = func(path string) error {
		if path == target {
			return errors.New("simulated persistent sharing violation while restoring local install")
		}
		return originalRemoveAll(path)
	}
	if _, _, err := manager.commitLocalInstall(ctx, pkg, grants); err == nil {
		t.Fatal("local install commit must fail when both DB save and old-version restore fail")
	}
	if _, statErr := os.Stat(backup); statErr != nil {
		t.Fatalf("local install backup disappeared after failed restore: %v", statErr)
	}
	pluginRemoveAllPath = originalRemoveAll
	_ = manager.Close()

	db2, err := storage.Open(dbPath)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = db2.Close() })
	reopened, err := New(db2, func() bool { return false }, WithDataDir(root), WithHostVersion("1.5.1"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = reopened.Close() })
	recovered := reopened.Get2(id)
	if recovered.Version != "1.0.0" {
		t.Fatalf("restart recovery = %+v, want old local version 1.0.0", recovered)
	}
	renderer, readErr := os.ReadFile(filepath.Join(target, "renderer.js"))
	if readErr != nil || !strings.Contains(string(renderer), "v1-clean") {
		t.Fatalf("restart recovery did not restore local v1 files: %v", readErr)
	}
	if _, statErr := os.Stat(backup); !os.IsNotExist(statErr) {
		t.Fatalf("local install backup survived restart recovery: %v", statErr)
	}
}

func TestFailedLocalInstallKeepsVerifiedRunningPlugin(t *testing.T) {
	m, root := testManager(t, func() bool { return false })
	ctx := t.Context()
	source := filepath.Join(root, "source")
	install := func(version string) error {
		writePluginDir(t, source, devWatchManifest(version), nil)
		_, err := m.Install(ctx, InstallRequest{Root: source, PackageDigest: previewDigest(t, m, source), Capabilities: &[]string{"ui:sidebar"}})
		return err
	}
	if err := install("1.0.0"); err != nil {
		t.Fatal(err)
	}
	if _, err := m.Enable(ctx, "test.devwatch"); err != nil {
		t.Fatal(err)
	}
	original := pluginRenamePath
	t.Cleanup(func() { pluginRenamePath = original })
	locked := false
	pluginRenamePath = func(src, dst string) error {
		if dst == src+".previous" {
			locked = true
			return os.ErrPermission
		}
		return original(src, dst)
	}
	if err := install("1.0.1"); err == nil || !locked {
		t.Fatalf("expected failed rename: %v", err)
	}
	pluginRenamePath = original
	current, ok := m.Get("test.devwatch")
	if !ok || !current.Enabled || current.Version != "1.0.0" {
		t.Fatalf("did not resume intact original: %+v", current)
	}
	if _, err := m.Token("test.devwatch"); err != nil {
		t.Fatal(err)
	}
}
