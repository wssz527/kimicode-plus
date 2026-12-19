package plugins

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"enhancedkimi/internal/storage"
)

func recoveryTestPluginFiles(id, version, marker string) map[string][]byte {
	manifest := fmt.Sprintf(`{"id":%q,"name":"Recovery","version":%q,"apiVersion":2,"hostVersions":["1.*"],"entry":{"renderer":"renderer.js"},"capabilities":["ui:thinking"]}`, id, version)
	return map[string][]byte{
		"plugin.json": []byte(manifest),
		"renderer.js": []byte("export function activate() { return '" + marker + "'; }\n"),
		"LICENSE":     []byte("MIT\n"),
	}
}

func writeRecoveryTestFiles(t *testing.T, dir string, files map[string][]byte) {
	t.Helper()
	if err := os.MkdirAll(dir, 0o700); err != nil {
		t.Fatal(err)
	}
	for name, data := range files {
		if err := os.WriteFile(filepath.Join(dir, name), data, 0o600); err != nil {
			t.Fatal(err)
		}
	}
}

func TestFailedUninstallRestartDoesNotRestoreUpdateBackup(t *testing.T) {
	ctx := context.Background()
	const id = "kimicode-plus.pending-uninstall"
	root := t.TempDir()
	dbPath := filepath.Join(root, "state.db")
	target := filepath.Join(root, "plugins", id)
	backup := target + ".previous"
	pendingDir := uninstallPendingDir(target)

	v1 := recoveryTestPluginFiles(id, "1.0.0", "v1")
	v2 := recoveryTestPluginFiles(id, "2.0.0", "v2")
	v1Digest := ContentDigest(v1)
	v2Digest := ContentDigest(v2)

	db1, err := storage.Open(dbPath)
	if err != nil {
		t.Fatal(err)
	}
	m1, err := New(db1, func() bool { return false }, WithDataDir(root), WithHostVersion("1.5.1"))
	if err != nil {
		t.Fatal(err)
	}
	if err := m1.ReleaseBundled(ctx, map[string]map[string][]byte{id: v1}); err != nil {
		t.Fatal(err)
	}
	if _, err := m1.Enable(ctx, id); err != nil {
		t.Fatal(err)
	}
	if err := m1.Close(); err != nil {
		t.Fatal(err)
	}
	if err := db1.Close(); err != nil {
		t.Fatal(err)
	}

	if err := os.Rename(target, backup); err != nil {
		t.Fatal(err)
	}
	writeRecoveryTestFiles(t, target, v2)

	db2, err := storage.Open(dbPath)
	if err != nil {
		t.Fatal(err)
	}
	now := time.Now().UTC()
	if err := saveRecord(ctx, db2, record{
		id: id, name: "Recovery", version: "2.0.0",
		manifest: v2["plugin.json"], capabilities: []string{"ui:thinking"},
		source: SourceBundled, installDigest: v2Digest,
		desired: true, state: StateEnabled,
		installedAt: now, updatedAt: now,
	}); err != nil {
		t.Fatal(err)
	}
	if err := writeUpdateTx(target, updateTransaction{
		PluginID: id, Phase: "pending_activation",
		OldVersion: "1.0.0", OldName: "Recovery",
		OldManifest: v1["plugin.json"], OldCapabilities: []string{"ui:thinking"},
		OldSource: SourceBundled, OldInstallDigest: v1Digest, OldDesired: true,
		NewVersion: "2.0.0", NewDigest: v2Digest, NewRevision: 1,
	}); err != nil {
		t.Fatal(err)
	}
	if err := db2.Close(); err != nil {
		t.Fatal(err)
	}

	db3, err := storage.Open(dbPath)
	if err != nil {
		t.Fatal(err)
	}
	m2, err := New(db3, func() bool { return false }, WithDataDir(root), WithHostVersion("1.5.1"))
	if err != nil {
		t.Fatal(err)
	}
	if got := m2.Get2(id); got.Version != "2.0.0" || !got.Enabled {
		t.Fatalf("pending update did not load as enabled v2: %+v", got)
	}

	block := blockTombstoneWrites(t, m2)
	uninstallErr := m2.UninstallWithOptions(ctx, id, true)
	block()
	if uninstallErr == nil {
		t.Fatal("uninstall unexpectedly succeeded while tombstone writes were blocked")
	}
	if err := m2.Close(); err != nil {
		t.Fatal(err)
	}
	if err := db3.Close(); err != nil {
		t.Fatal(err)
	}

	db4, err := storage.Open(dbPath)
	if err != nil {
		t.Fatal(err)
	}
	defer db4.Close()
	m3, err := New(db4, func() bool { return false }, WithDataDir(root), WithHostVersion("1.5.1"))
	if err != nil {
		t.Fatal(err)
	}
	defer m3.Close()

	got := m3.Get2(id)
	if got.State != StateDisabled || got.Enabled || got.Desired || got.Error != uninstallPendingMessage {
		t.Fatalf("restart after failed uninstall = %+v, want disabled pending-uninstall state", got)
	}
	if _, err := m3.Token(id); err == nil {
		t.Fatal("token was issued while uninstall was pending")
	}
	if _, err := m3.Enable(ctx, id); err == nil {
		t.Fatal("pending-uninstall plugin was enabled after restart")
	}
	if _, err := os.Stat(target); !os.IsNotExist(err) {
		t.Fatalf("startup recovery recreated the live plugin directory: %v", err)
	}
	if _, err := os.Stat(filepath.Join(pendingDir, "renderer.js")); err != nil {
		t.Fatalf("staged plugin files were lost: %v", err)
	}
	if _, err := os.Stat(backup); err != nil {
		t.Fatalf("old update backup was removed or moved during failed-uninstall recovery: %v", err)
	}
	if tx, err := readUpdateTx(target); err != nil || tx == nil {
		t.Fatalf("pending update transaction was lost: tx=%+v err=%v", tx, err)
	}
}

func TestExplicitDisableSurvivesRestartWithResidualUpdateTransaction(t *testing.T) {
	ctx := context.Background()
	const id = "kimicode-plus.explicit-disable"
	root := t.TempDir()
	dbPath := filepath.Join(root, "state.db")
	target := filepath.Join(root, "plugins", id)
	backup := target + ".previous"

	v1 := recoveryTestPluginFiles(id, "1.0.0", "v1")
	v2 := recoveryTestPluginFiles(id, "2.0.0", "v2")
	v1Digest := ContentDigest(v1)
	v2Digest := ContentDigest(v2)

	db1, err := storage.Open(dbPath)
	if err != nil {
		t.Fatal(err)
	}
	m1, err := New(db1, func() bool { return false }, WithDataDir(root), WithHostVersion("1.5.1"))
	if err != nil {
		t.Fatal(err)
	}
	if err := m1.ReleaseBundled(ctx, map[string]map[string][]byte{id: v1}); err != nil {
		t.Fatal(err)
	}
	if _, err := m1.Enable(ctx, id); err != nil {
		t.Fatal(err)
	}
	writeRecoveryTestFiles(t, backup, v1)
	if err := writeUpdateTx(target, updateTransaction{
		PluginID: id, Phase: "swapped",
		OldVersion: "1.0.0", OldName: "Recovery",
		OldManifest: v1["plugin.json"], OldCapabilities: []string{"ui:thinking"},
		OldSource: SourceBundled, OldInstallDigest: v1Digest, OldDesired: true,
		NewVersion: "2.0.0", NewDigest: v2Digest,
	}); err != nil {
		t.Fatal(err)
	}

	originalRemoveAll := pluginRemoveAllPath
	pluginRemoveAllPath = func(path string) error {
		if path == backup {
			return errors.New("simulated persistent backup sharing violation")
		}
		return originalRemoveAll(path)
	}
	t.Cleanup(func() { pluginRemoveAllPath = originalRemoveAll })
	if err := m1.Disable(ctx, id); err != nil {
		t.Fatalf("Disable failed: %v", err)
	}
	pluginRemoveAllPath = originalRemoveAll

	persisted, err := readUpdateTx(target)
	if err != nil || persisted == nil || !persisted.UserDisabled {
		t.Fatalf("explicit disable intent was not persisted in the residual transaction: tx=%+v err=%v", persisted, err)
	}
	if _, err := os.Stat(backup); err != nil {
		t.Fatalf("backup disappeared before restart: %v", err)
	}
	if err := m1.Close(); err != nil {
		t.Fatal(err)
	}
	if err := db1.Close(); err != nil {
		t.Fatal(err)
	}

	db2, err := storage.Open(dbPath)
	if err != nil {
		t.Fatal(err)
	}
	defer db2.Close()
	m2, err := New(db2, func() bool { return false }, WithDataDir(root), WithHostVersion("1.5.1"))
	if err != nil {
		t.Fatal(err)
	}
	defer m2.Close()

	got := m2.Get2(id)
	if got.Version != "1.0.0" || got.State != StateDisabled || got.Enabled || got.Desired {
		t.Fatalf("restart overrode explicit disable: %+v", got)
	}
	if _, err := m2.Token(id); err == nil {
		t.Fatal("token was issued for a plugin explicitly disabled before restart")
	}
	if _, err := os.Stat(backup); !os.IsNotExist(err) {
		t.Fatalf("residual backup survived clean recovery: %v", err)
	}
	if _, err := os.Stat(updateTxPath(target)); !os.IsNotExist(err) {
		t.Fatalf("residual transaction survived clean recovery: %v", err)
	}
}

func TestStartupIgnoresResidualUpdateTransactionForDifferentInstall(t *testing.T) {
	cases := []struct {
		name       string
		version    string
		marker     string
		oldVersion string
		oldMarker  string
	}{
		{name: "newer install", version: "3.0.0", marker: "newer-v3", oldVersion: "1.0.0", oldMarker: "old-v1"},
		{name: "same version different content", version: "1.0.0", marker: "restored-content", oldVersion: "1.0.0", oldMarker: "old-content"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			ctx := context.Background()
			const id = "kimicode-plus.residual-tx"
			root := t.TempDir()
			dbPath := filepath.Join(root, "state.db")
			target := filepath.Join(root, "plugins", id)
			backup := target + ".previous"

			current := recoveryTestPluginFiles(id, tc.version, tc.marker)
			old := recoveryTestPluginFiles(id, tc.oldVersion, tc.oldMarker)
			updated := recoveryTestPluginFiles(id, "2.0.0", "v2")
			currentDigest := ContentDigest(current)
			oldDigest := ContentDigest(old)
			updatedDigest := ContentDigest(updated)

			writeRecoveryTestFiles(t, target, current)
			writeRecoveryTestFiles(t, backup, old)

			db, err := storage.Open(dbPath)
			if err != nil {
				t.Fatal(err)
			}
			defer db.Close()
			if err := migrate(db); err != nil {
				t.Fatal(err)
			}
			now := time.Now().UTC()
			if err := saveRecord(ctx, db, record{
				id: id, name: "Recovery", version: tc.version,
				manifest: current["plugin.json"], capabilities: []string{"ui:thinking"},
				source: SourceBundled, installDigest: currentDigest,
				desired: false, state: StateDisabled,
				installedAt: now, updatedAt: now,
			}); err != nil {
				t.Fatal(err)
			}
			if err := writeUpdateTx(target, updateTransaction{
				PluginID: id, Phase: "pending_activation",
				OldVersion: tc.oldVersion, OldName: "Recovery",
				OldManifest: old["plugin.json"], OldCapabilities: []string{"ui:thinking"},
				OldSource: SourceBundled, OldInstallDigest: oldDigest, OldDesired: true,
				NewVersion: "2.0.0", NewDigest: updatedDigest,
			}); err != nil {
				t.Fatal(err)
			}

			m, err := New(db, func() bool { return false }, WithDataDir(root), WithHostVersion("1.5.1"))
			if err != nil {
				t.Fatal(err)
			}
			defer m.Close()

			got := m.Get2(id)
			if got.Version != tc.version || got.State != StateDisabled || got.Enabled || got.Desired {
				t.Fatalf("residual transaction changed current install: %+v", got)
			}
			raw, err := os.ReadFile(filepath.Join(target, "renderer.js"))
			if err != nil {
				t.Fatal(err)
			}
			if !strings.Contains(string(raw), tc.marker) {
				t.Fatalf("residual transaction overwrote live files: %s", raw)
			}
			if _, err := os.Stat(updateTxPath(target)); !os.IsNotExist(err) {
				t.Fatalf("stale update transaction survived startup: %v", err)
			}
			var storedVersion string
			var desired int
			if err := db.QueryRow(`SELECT version, desired FROM plugin_installs WHERE id=?`, id).Scan(&storedVersion, &desired); err != nil {
				t.Fatal(err)
			}
			if storedVersion != tc.version || desired != 0 {
				t.Fatalf("residual transaction rewrote DB record: version=%s desired=%d", storedVersion, desired)
			}
		})
	}
}
