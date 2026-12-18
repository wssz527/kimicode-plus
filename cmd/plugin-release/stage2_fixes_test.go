package main

import (
	"crypto/ed25519"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"enhancedkimi/internal/plugins"
)

func TestPreserveHostUIFromCarriesEntryAndArchive(t *testing.T) {
	pub, priv, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	keys := map[string]ed25519.PublicKey{plugins.DefaultOfficialKeyID: pub}
	keyFile := filepath.Join(t.TempDir(), "signing.key")
	if err := os.WriteFile(keyFile, []byte(base64.StdEncoding.EncodeToString(priv.Seed())), 0o600); err != nil {
		t.Fatal(err)
	}

	dirA := t.TempDir()
	hostUIDir := writeHostUIDir(t)
	if err := runPackage([]string{
		"--out", dirA,
		"--plugins-dir", "../../plugins",
		"--key-file", keyFile,
		"--host-ui-dir", hostUIDir,
		"--host-ui-version", "1.2.3",
		"--host-ui-min-core", "0.2.15",
		"--published-at", "2026-12-03T00:00:00Z",
	}); err != nil {
		t.Fatalf("initial runPackage with host-ui failed: %v", err)
	}

	dirB := t.TempDir()
	if err := runPackage([]string{
		"--out", dirB,
		"--plugins-dir", "../../plugins",
		"--key-file", keyFile,
		"--preserve-host-ui-from", filepath.Join(dirA, plugins.PluginManifestAssetName),
		"--published-at", "2026-12-03T01:00:00Z",
	}); err != nil {
		t.Fatalf("follow-up runPackage with --preserve-host-ui-from failed: %v", err)
	}

	if err := verifyReleaseDir(dirB, keys); err != nil {
		t.Fatalf("verifyReleaseDir on preserved output failed: %v", err)
	}
	raw, err := os.ReadFile(filepath.Join(dirB, plugins.PluginManifestAssetName))
	if err != nil {
		t.Fatal(err)
	}
	catalog, err := plugins.VerifySignedPluginManifest(raw, keys)
	if err != nil {
		t.Fatal(err)
	}
	if catalog.HostUI == nil || catalog.HostUI.Version != "1.2.3" || catalog.HostUI.MinCoreVersion != "0.2.15" {
		t.Fatalf("preserved hostUi metadata mismatch: %+v", catalog.HostUI)
	}
	if len(catalog.HostUI.HostVersions) != 1 || catalog.HostUI.HostVersions[0] != "1.*" {
		t.Fatalf("expected hostVersions [1.*], got %+v", catalog.HostUI.HostVersions)
	}
	if _, err := os.Stat(filepath.Join(dirB, "host-ui-1.2.3.zip")); err != nil {
		t.Fatalf("preserved host-ui archive missing in dirB: %v", err)
	}
}

func TestContributesOrActivationEventsForcesExtendedPluginsAndMinCore(t *testing.T) {
	pub, priv, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	keys := map[string]ed25519.PublicKey{plugins.DefaultOfficialKeyID: pub}

	// Both plugins use ONLY legacy v0.2.14 capabilities ("ui:entry", "storage")
	// and declare minCoreVersion="0.2.8", yet use new v0.2.15 manifest fields.
	set := map[string]map[string][]byte{
		"kimicode-plus.with-contributes": {
			"plugin.json": []byte(`{
				"id": "kimicode-plus.with-contributes",
				"name": "With Contributes",
				"version": "1.0.0",
				"apiVersion": 2,
				"hostVersions": ["1.*"],
				"minCoreVersion": "0.2.8",
				"entry": {"renderer": "renderer.js"},
				"capabilities": ["ui:entry", "storage"],
				"contributes": {
					"entries": [{"id": "open", "title": "Open", "slot": "entry"}]
				}
			}`),
			"renderer.js": []byte("export function activate() {}\n"),
			"LICENSE":     []byte("MIT\n"),
		},
		"kimicode-plus.with-activation": {
			"plugin.json": []byte(`{
				"id": "kimicode-plus.with-activation",
				"name": "With Activation",
				"version": "1.0.0",
				"apiVersion": 2,
				"hostVersions": ["1.*"],
				"minCoreVersion": "0.2.8",
				"entry": {"renderer": "renderer.js"},
				"capabilities": ["ui:entry", "storage"],
				"activationEvents": ["onSlot:composer-toolbar"]
			}`),
			"renderer.js": []byte("export function activate() {}\n"),
			"LICENSE":     []byte("MIT\n"),
		},
	}

	outDir := t.TempDir()
	if err := packagePlugins(set, nil, outDir, plugins.DefaultOfficialKeyID, priv, "0.2.8", nil, "2026-12-03T00:00:00Z"); err != nil {
		t.Fatalf("packagePlugins failed: %v", err)
	}
	if err := verifyReleaseDir(outDir, keys); err != nil {
		t.Fatalf("verifyReleaseDir failed: %v", err)
	}
	raw, err := os.ReadFile(filepath.Join(outDir, plugins.PluginManifestAssetName))
	if err != nil {
		t.Fatal(err)
	}
	catalog, err := plugins.VerifySignedPluginManifest(raw, keys)
	if err != nil {
		t.Fatal(err)
	}
	if len(catalog.Plugins) != 0 {
		t.Fatalf("plugins using contributes/activationEvents must not enter legacy v0.2.14 plugins list: %+v", catalog.Plugins)
	}
	if len(catalog.ExtendedPlugins) != 2 {
		t.Fatalf("expected 2 entries in extendedPlugins, got %d", len(catalog.ExtendedPlugins))
	}
	for _, entry := range catalog.ExtendedPlugins {
		if entry.MinCoreVersion != "0.2.15" {
			t.Fatalf("extended plugin %s minCoreVersion=%q, want raised >= 0.2.15", entry.ID, entry.MinCoreVersion)
		}
	}
	// Strict v0.2.14 reader must still verify cleanly with zero legacy plugins.
	legacy, err := verifyLegacyV0214Manifest(raw, keys)
	if err != nil {
		t.Fatalf("legacy v0.2.14 reader failed: %v", err)
	}
	if len(legacy.Plugins) != 0 {
		t.Fatalf("legacy reader saw incompatible entries: %+v", legacy.Plugins)
	}
}

func TestHostUIEmptyFileRejectedByPackageAndVerify(t *testing.T) {
	dir := writeHostUIDir(t)
	if err := os.WriteFile(filepath.Join(dir, "host", "enhancement.css"), nil, 0o600); err != nil {
		t.Fatal(err)
	}
	if _, err := loadHostUIPackage(dir, "1.2.4", "0.2.15", "", "2026-12-03T00:00:00Z"); err == nil {
		t.Fatal("loadHostUIPackage accepted an empty host/enhancement.css")
	}

	// Even if an archive with an empty required file is manually crafted and signed,
	// verifyReleaseDir must reject it using the same strict unpack rules as the client.
	pub, priv, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	keys := map[string]ed25519.PublicKey{plugins.DefaultOfficialKeyID: pub}
	badFiles := hostUITestFiles()
	badFiles["host/enhancement.css"] = []byte{}
	archive, err := buildDeterministicPluginZip(badFiles)
	if err != nil {
		t.Fatal(err)
	}
	outDir := t.TempDir()
	hostPkg := &hostUIPackage{
		version:       "1.2.4",
		minCore:       "0.2.15",
		archiveName:   "host-ui-1.2.4.zip",
		archiveBytes:  archive,
		archiveSHA256: sha256HexForTest(archive),
		contentDigest: plugins.ContentDigest(badFiles),
		hostVersions:  []string{"1.*"},
		publishedAt:   "2026-12-03T00:00:00Z",
	}
	if err := packagePlugins(futurePluginSet(), hostPkg, outDir, plugins.DefaultOfficialKeyID, priv, "", nil, "2026-12-03T00:00:00Z"); err != nil {
		t.Fatalf("packagePlugins setup failed: %v", err)
	}
	err = verifyReleaseDir(outDir, keys)
	if err == nil {
		t.Fatal("verifyReleaseDir accepted a host-ui archive with an empty required file")
	}
	if !strings.Contains(err.Error(), "文件内容无效") || !strings.Contains(err.Error(), "host/enhancement.css") {
		t.Fatalf("expected strict empty-file unpack error, got: %v", err)
	}
}

func sha256HexForTest(data []byte) string {
	sum := sha256.Sum256(data)
	return hex.EncodeToString(sum[:])
}

func TestHostUIVersionRejectsLeadingZerosAcrossPublisherAndVerifier(t *testing.T) {
	dir := t.TempDir()
	for rel, data := range hostUITestFiles() {
		full := filepath.Join(dir, filepath.FromSlash(rel))
		if err := os.MkdirAll(filepath.Dir(full), 0o700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(full, data, 0o600); err != nil {
			t.Fatal(err)
		}
	}
	for _, bad := range []string{"01.2.3", "1.02.3", "1.2.03", "v1.2.3", "1.2.3-01"} {
		if _, err := loadHostUIPackage(dir, bad, "0.2.15", "", "2026-12-03T00:00:00Z"); err == nil {
			t.Fatalf("loadHostUIPackage must reject invalid SemVer %q", bad)
		}
	}
	if _, err := loadHostUIPackage(dir, "1.2.3-rc.1", "0.2.15", "", "2026-12-03T00:00:00Z"); err != nil {
		t.Fatalf("loadHostUIPackage rejected valid SemVer 1.2.3-rc.1: %v", err)
	}

	// Both SignPluginCatalog and VerifySignedPluginManifest must reject leading-zero hostUi version.
	pub, priv, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	files := hostUITestFiles()
	archive, err := buildDeterministicPluginZip(files)
	if err != nil {
		t.Fatal(err)
	}
	badCatalog := plugins.OfficialPluginCatalog{
		GeneratedAt: "2026-12-03T00:00:00Z",
		Plugins:     []plugins.OfficialPluginEntry{},
		HostUI: &plugins.OfficialHostUIEntry{
			Version:        "01.2.3",
			MinCoreVersion: "0.2.15",
			Archive:        "host-ui-01.2.3.zip",
			ArchiveBytes:   int64(len(archive)),
			ArchiveSHA256:  sha256HexForTest(archive),
			ContentDigest:  plugins.ContentDigest(files),
		},
	}
	if _, err := plugins.SignPluginCatalog(badCatalog, plugins.DefaultOfficialKeyID, priv); err == nil {
		t.Fatal("SignPluginCatalog must reject leading-zero hostUi version 01.2.3")
	}
	// Craft a raw Ed25519-signed envelope directly to confirm VerifySignedPluginManifest also rejects it.
	rawManifest, err := json.Marshal(badCatalog)
	if err != nil {
		t.Fatal(err)
	}
	msg := append([]byte(plugins.PluginManifestDomain), rawManifest...)
	sig := ed25519.Sign(priv, msg)
	signedRaw, err := json.Marshal(plugins.SignedPluginManifest{
		Format:    plugins.PluginManifestFormat,
		KeyID:     plugins.DefaultOfficialKeyID,
		Signature: base64.StdEncoding.EncodeToString(sig),
		Manifest:  rawManifest,
	})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := plugins.VerifySignedPluginManifest(signedRaw, map[string]ed25519.PublicKey{plugins.DefaultOfficialKeyID: pub}); err == nil {
		t.Fatal("VerifySignedPluginManifest must reject leading-zero hostUi version 01.2.3")
	}
}

func TestVerifyManifestRejectsUnsignedEmptyJSON(t *testing.T) {
	badPath := filepath.Join(t.TempDir(), "plugins-manifest.json")
	if err := os.WriteFile(badPath, []byte("{}\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := runVerifyManifest([]string{"--manifest", badPath, "--print-host-ui-archive"}); err == nil {
		t.Fatal("runVerifyManifest must fail on unsigned {} manifest instead of treating hostUi as empty")
	}
}

func TestRound3HostUIVersionRejectsBuildMetadataPlus(t *testing.T) {
	if plugins.IsValidHostUIVersion("1.2.3+build.1") {
		t.Fatal("IsValidHostUIVersion must reject build metadata '+' so archive naming stays consistent")
	}
	dir := t.TempDir()
	for rel, data := range hostUITestFiles() {
		full := filepath.Join(dir, filepath.FromSlash(rel))
		if err := os.MkdirAll(filepath.Dir(full), 0o700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(full, data, 0o600); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := loadHostUIPackage(dir, "1.2.3+build.1", "0.2.15", "", "2026-12-03T00:00:00Z"); err == nil {
		t.Fatal("loadHostUIPackage must reject hostUi version containing '+' build metadata")
	}
}

func TestIsLegacyV0214ManifestRejectsUnknownNestedKeys(t *testing.T) {
	baseManifest := plugins.Manifest{
		ID:           "kimicode-plus.nested-check",
		Name:         "Nested Check",
		Version:      "1.0.0",
		APIVersion:   2,
		HostVersions: []string{"1.*"},
		Entry:        plugins.Entry{Renderer: "renderer.js"},
		Capabilities: []string{"storage"},
	}
	legacyRaw := []byte(`{"id":"kimicode-plus.nested-check","name":"Nested Check","version":"1.0.0","apiVersion":2,"hostVersions":["1.*"],"entry":{"renderer":"renderer.js"},"capabilities":["storage"]}`)
	if !isLegacyV0214Manifest(legacyRaw, baseManifest) {
		t.Fatal("expected valid v0.2.14 manifest to be classified as legacy")
	}
	withEntryFrame := []byte(`{"id":"kimicode-plus.nested-check","name":"Nested Check","version":"1.0.0","apiVersion":2,"hostVersions":["1.*"],"entry":{"renderer":"renderer.js","frame":"panel.html"},"capabilities":["storage"]}`)
	if isLegacyV0214Manifest(withEntryFrame, baseManifest) {
		t.Fatal("manifest with nested entry.frame must NOT be classified as legacy v0.2.14")
	}
	withUpstreamExtra := []byte(`{"id":"kimicode-plus.nested-check","name":"Nested Check","version":"1.0.0","apiVersion":2,"hostVersions":["1.*"],"entry":{"renderer":"renderer.js"},"upstream":{"repo":"a/b","branch":"main"},"capabilities":["storage"]}`)
	if isLegacyV0214Manifest(withUpstreamExtra, baseManifest) {
		t.Fatal("manifest with unknown nested upstream key must NOT be classified as legacy v0.2.14")
	}
}

func TestStage4SandboxPluginPackagesAndVerifiesInExtendedPlugins(t *testing.T) {
	pub, priv, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	keys := map[string]ed25519.PublicKey{plugins.DefaultOfficialKeyID: pub}
	set := map[string]map[string][]byte{
		"kimicode-plus.sandbox-demo": {
			"plugin.json": []byte(`{
				"id": "kimicode-plus.sandbox-demo",
				"name": "Sandbox Demo",
				"version": "1.0.0",
				"apiVersion": 2,
				"executionMode": "sandbox",
				"hostVersions": ["1.*"],
				"entry": {"frame": "frame.js"},
				"capabilities": ["ui:right-panel", "storage:blob", "workspace:read"]
			}`),
			"frame.js": []byte("export function mount(ctx, root) { root.textContent = 'ok'; }\n"),
			"LICENSE":  []byte("MIT\n"),
		},
	}
	outDir := t.TempDir()
	if err := packagePlugins(set, nil, outDir, plugins.DefaultOfficialKeyID, priv, "", nil, "2026-12-03T00:00:00Z"); err != nil {
		t.Fatalf("packagePlugins for sandbox plugin failed: %v", err)
	}
	if err := verifyReleaseDir(outDir, keys); err != nil {
		t.Fatalf("verifyReleaseDir for sandbox plugin failed: %v", err)
	}
	raw, err := os.ReadFile(filepath.Join(outDir, plugins.PluginManifestAssetName))
	if err != nil {
		t.Fatal(err)
	}
	catalog, err := plugins.VerifySignedPluginManifest(raw, keys)
	if err != nil {
		t.Fatal(err)
	}
	if len(catalog.Plugins) != 0 || len(catalog.ExtendedPlugins) != 1 || catalog.ExtendedPlugins[0].MinCoreVersion != "0.2.15" {
		t.Fatalf("sandbox plugin must land in extendedPlugins with minCoreVersion 0.2.15: %+v", catalog)
	}
}

func TestHostUIPackageRequiresMinCoreVersion(t *testing.T) {
	if _, err := loadHostUIPackage(writeHostUIDir(t), "1.2.3", "", "notes", "2026-12-03T00:00:00Z"); err == nil {
		t.Fatal("loadHostUIPackage must reject empty --host-ui-min-core")
	}
	pub, priv, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	catalog := plugins.OfficialPluginCatalog{
		GeneratedAt: "2026-12-03T00:00:00Z",
		HostUI: &plugins.OfficialHostUIEntry{
			Version:       "1.2.3",
			Archive:       "host-ui-1.2.3.zip",
			ArchiveBytes:  1024,
			ArchiveSHA256: strings.Repeat("a", 64),
			ContentDigest: strings.Repeat("b", 64),
			HostVersions:  []string{"1.*"},
		},
	}
	if _, err := plugins.SignPluginCatalog(catalog, plugins.DefaultOfficialKeyID, priv); err == nil {
		t.Fatal("SignPluginCatalog must reject hostUi without minCoreVersion")
	}
	// Also verify a manually constructed validly-signed envelope missing minCoreVersion is rejected on verify.
	rawManifest, err := json.Marshal(catalog)
	if err != nil {
		t.Fatal(err)
	}
	sig := ed25519.Sign(priv, append([]byte(plugins.PluginManifestDomain), rawManifest...))
	envelope, err := json.Marshal(map[string]any{
		"format":    plugins.PluginManifestFormat,
		"keyId":     plugins.DefaultOfficialKeyID,
		"signature": base64.StdEncoding.EncodeToString(sig),
		"manifest":  json.RawMessage(rawManifest),
	})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := plugins.VerifySignedPluginManifest(envelope, map[string]ed25519.PublicKey{plugins.DefaultOfficialKeyID: pub}); err == nil || !strings.Contains(err.Error(), "minCoreVersion") {
		t.Fatalf("VerifySignedPluginManifest must reject hostUi missing minCoreVersion specifically, got err=%v", err)
	}
}
