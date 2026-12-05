package main

import (
	"crypto/ed25519"
	"crypto/rand"
	"encoding/base64"
	"os"
	"path/filepath"
	"testing"

	"enhancedkimi/internal/plugins"
	bundledPlugins "enhancedkimi/plugins"
)

func TestPackageUsesIndependentPluginReleaseNotes(t *testing.T) {
	source, err := bundledPlugins.LoadDiskPlugins("../../plugins")
	if err != nil {
		t.Fatal(err)
	}
	root, out := t.TempDir(), t.TempDir()
	writeFile := func(name string, data []byte) {
		t.Helper()
		if err := os.MkdirAll(filepath.Dir(name), 0o700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(name, data, 0o600); err != nil {
			t.Fatal(err)
		}
	}
	want := map[string]string{
		"kimicode-plus.monitor": "## Monitor\n支持按需刷新。",
		"kimicode-plus.kct":     "## 翻译\n简化设置。",
	}
	for id, files := range source {
		dir := filepath.Join(root, id)
		for name, data := range files {
			writeFile(filepath.Join(dir, filepath.FromSlash(name)), data)
		}
		if notes, ok := want[id]; ok {
			writeFile(filepath.Join(dir, "RELEASE_NOTES.md"), []byte("\n"+notes+"\n"))
		}
	}
	dir := filepath.Join(root, "kimicode-plus.monitor")
	for _, name := range []string{"README.md", ".DS_Store", "build/renderer.js.map"} {
		writeFile(filepath.Join(dir, name), []byte("excluded"))
	}
	writeFile(filepath.Join(root, "kimicode-plus.agent-config", "RELEASE_NOTES.md"), []byte(" \n\t"))
	pub, priv, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	t.Setenv("TEST_PLUGIN_RELEASE_SEED", base64.StdEncoding.EncodeToString(priv.Seed()))
	if err := runPackage([]string{
		"--out", out, "--plugins-dir", root, "--key-env", "TEST_PLUGIN_RELEASE_SEED",
		"--notes", "Host-only release notes", "--published-at", "2026-12-05T00:00:00Z",
		"--host-ui-dir", writeHostUIDir(t), "--host-ui-version", "1.2.3", "--host-ui-min-core", "0.2.16",
	}); err != nil {
		t.Fatal(err)
	}
	keys := map[string]ed25519.PublicKey{plugins.DefaultOfficialKeyID: pub}
	if err := verifyReleaseDir(out, keys); err != nil {
		t.Fatal(err)
	}
	raw, err := os.ReadFile(filepath.Join(out, plugins.PluginManifestAssetName))
	if err != nil {
		t.Fatal(err)
	}
	catalog, err := plugins.VerifySignedPluginManifest(raw, keys)
	if err != nil {
		t.Fatal(err)
	}
	if catalog.HostUI == nil || catalog.HostUI.ReleaseNotes != "Host-only release notes" {
		t.Fatalf("incorrect host UI notes: %+v", catalog.HostUI)
	}
	if len(catalog.AllPlugins()) != len(source) {
		t.Fatalf("packaged %d plugins, want %d", len(catalog.AllPlugins()), len(source))
	}
	for _, item := range catalog.AllPlugins() {
		archive, err := os.ReadFile(filepath.Join(out, item.Archive))
		if err != nil {
			t.Fatal(err)
		}
		files, err := unpackZipBytes(archive)
		if err != nil {
			t.Fatal(err)
		}
		if len(files) != len(source[item.ID]) || item.ContentDigest != bundledPlugins.CurrentOfficialDigests[item.ID] {
			t.Fatalf("unexpected zip files or digest for %s", item.ID)
		}
		if item.ReleaseNotes != want[item.ID] {
			t.Fatalf("%s got release notes %q, want %q", item.ID, item.ReleaseNotes, want[item.ID])
		}
	}
}
