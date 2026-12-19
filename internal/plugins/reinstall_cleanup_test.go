package plugins

import (
	"errors"
	"os"
	"path/filepath"
	"testing"
)

// A completed uninstall can leave files behind when a scanner has them open.
// Reinstalling before a restart must not make the original staged data live.
func TestReinstallCleansCommittedUninstallBeforePublishing(t *testing.T) {
	const id = "test.sample"
	for _, source := range []string{SourceLocal, SourceBundled} {
		t.Run(source, func(t *testing.T) {
			ctx := t.Context()
			m, root := testManager(t, func() bool { return false })
			src := writePluginDir(t, t.TempDir(), testManifest, nil)
			bundle := map[string][]byte{"plugin.json": []byte(testManifest), "renderer.js": []byte("export function activate(){}\n"), "LICENSE": []byte("MIT\n")}
			install := func() (Plugin, error) {
				if source == SourceBundled {
					return m.RestoreBundled(ctx, id, bundle)
				}
				return m.Install(ctx, InstallRequest{Root: src, PackageDigest: previewDigest(t, m, src), Capabilities: confirmAll(t, src)})
			}
			if _, err := install(); err != nil {
				t.Fatal(err)
			}
			if err := m.UninstallWithOptions(ctx, id, true); err != nil {
				t.Fatal(err)
			}
			target := filepath.Join(root, "plugins", id)
			marker := uninstallPendingDir(target)
			scope := blobScopeDirName(source, id)
			pending := filepath.Join(root, "plugin-data", ".removing-"+scope)
			for _, d := range []string{marker, pending, target + ".previous"} {
				if err := os.MkdirAll(d, 0700); err != nil {
					t.Fatal(err)
				}
				if err := os.WriteFile(filepath.Join(d, "old"), []byte("deleted"), 0600); err != nil {
					t.Fatal(err)
				}
			}
			if err := writeUpdateTx(target, updateTransaction{Phase: "rolling_back", PluginID: id, OldDesired: true}); err != nil {
				t.Fatal(err)
			}
			original := pluginRemoveAllPath
			t.Cleanup(func() { pluginRemoveAllPath = original })
			pluginRemoveAllPath = func(path string) error {
				if path == marker {
					return errors.New("file still in use")
				}
				return original(path)
			}
			if _, err := install(); err == nil {
				t.Fatal("published a new install while the uninstall marker was locked")
			}
			if _, ok := m.Get(id); ok {
				t.Fatal("blocked reinstall became visible")
			}
			if records, err := m.tombstones(ctx); err != nil || !records[id] {
				t.Fatalf("tombstone lost: %v", err)
			}
			pluginRemoveAllPath = original
			if _, err := install(); err != nil {
				t.Fatal(err)
			}
			for _, path := range []string{marker, pending, target + ".previous", updateTxPath(target)} {
				if _, err := os.Lstat(path); !os.IsNotExist(err) {
					t.Fatalf("leftover %q: %v", path, err)
				}
			}
			restarted, err := New(m.db, func() bool { return false }, WithDataDir(root))
			if err != nil {
				t.Fatal(err)
			}
			defer restarted.Close()
			if got, ok := restarted.Get(id); !ok || got.State != StateDisabled || got.Desired {
				t.Fatalf("unexpected recovered install: %+v", got)
			}
			if _, err := os.Stat(filepath.Join(root, "plugin-data", scope, "old")); !os.IsNotExist(err) {
				t.Fatalf("deleted data restored: %v", err)
			}
		})
	}
}
