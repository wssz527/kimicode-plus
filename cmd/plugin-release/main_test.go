package main

import (
	"crypto/ed25519"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"testing"

	"enhancedkimi/internal/plugins"
	bundledPlugins "enhancedkimi/plugins"
)

func TestPackageAndVerifyBundledPlugins(t *testing.T) {
	pub, priv, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatalf("keygen: %v", err)
	}
	bundled, err := bundledPlugins.BundledPlugins()
	if err != nil {
		t.Fatalf("bundled plugins: %v", err)
	}
	outDir := t.TempDir()
	if err := packagePlugins(bundled, nil, outDir, plugins.DefaultOfficialKeyID, priv, "0.2.8", "Fix KCT style", "2026-11-23T00:00:00Z"); err != nil {
		t.Fatalf("packagePlugins: %v", err)
	}
	keys := map[string]ed25519.PublicKey{plugins.DefaultOfficialKeyID: pub}
	if err := verifyReleaseDir(outDir, keys); err != nil {
		t.Fatalf("verifyReleaseDir: %v", err)
	}

	kct, err := plugins.ParseManifest(bundled["kimicode-plus.kct"]["plugin.json"])
	if err != nil {
		t.Fatalf("parse bundled KCT manifest: %v", err)
	}
	kctZip := filepath.Join(outDir, kct.ID+"-"+kct.Version+".zip")
	data, err := os.ReadFile(kctZip)
	if err != nil {
		t.Fatalf("read kct zip: %v", err)
	}
	data[len(data)-1] ^= 0xff
	if err := os.WriteFile(kctZip, data, 0o644); err != nil {
		t.Fatalf("corrupt kct zip: %v", err)
	}
	if err := verifyReleaseDir(outDir, keys); err == nil {
		t.Fatal("expected verifyReleaseDir to reject corrupted zip")
	}
}

func TestPackagePluginsPrefersPerPluginMinCoreVersion(t *testing.T) {
	pub, priv, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatalf("keygen: %v", err)
	}
	manifest := func(id, version, minCore string) []byte {
		value := `{"id":"` + id + `","name":"` + id + `","version":"` + version + `","apiVersion":1,"hostVersions":["1.*"],"entry":{"renderer":"renderer.js"},"capabilities":[]`
		if minCore != "" {
			value += `,"minCoreVersion":"` + minCore + `"`
		}
		return []byte(value + `}`)
	}
	bundled := map[string]map[string][]byte{
		"kimicode-plus.alpha": {
			"plugin.json": manifest("kimicode-plus.alpha", "1.0.0", "0.3.0"),
			"renderer.js": []byte("export function activate() {}\n"),
		},
		"kimicode-plus.beta": {
			"plugin.json": manifest("kimicode-plus.beta", "1.0.0", ""),
			"renderer.js": []byte("export function activate() {}\n"),
		},
	}
	outDir := t.TempDir()
	if err := packagePlugins(bundled, nil, outDir, plugins.DefaultOfficialKeyID, priv, "9.9.9", "", "2026-11-23T00:00:00Z"); err != nil {
		t.Fatalf("packagePlugins: %v", err)
	}
	raw, err := os.ReadFile(filepath.Join(outDir, plugins.PluginManifestAssetName))
	if err != nil {
		t.Fatalf("read manifest: %v", err)
	}
	catalog, err := plugins.VerifySignedPluginManifest(raw, map[string]ed25519.PublicKey{plugins.DefaultOfficialKeyID: pub})
	if err != nil {
		t.Fatalf("verify manifest: %v", err)
	}
	got := map[string]string{}
	for _, entry := range catalog.AllPlugins() {
		got[entry.ID] = entry.MinCoreVersion
	}
	if got["kimicode-plus.alpha"] != "0.3.0" {
		t.Fatalf("per-plugin minCoreVersion was ignored: %#v", got)
	}
	if got["kimicode-plus.beta"] != "9.9.9" {
		t.Fatalf("--min-core fallback was not applied: %#v", got)
	}
}

// hostUITestFiles is the minimal complete host UI enhancement package.
func hostUITestFiles() map[string][]byte {
	return map[string][]byte{
		"renderer.js":          []byte("export const version = 'test';\n"),
		"provider_enhance.js":  []byte("export function enhance() {}\n"),
		"host/enhancement.js":  []byte("window.__ekd = true;\n"),
		"host/enhancement.css": []byte(":root { --ekd: 1; }\n"),
	}
}

// futureCapabilityManifest declares a capability v0.2.14 cannot parse, which is
// what forces the entry into extendedPlugins.
func futureCapabilityManifest() []byte {
	return []byte(`{"id":"kimicode-plus.future","name":"Future","version":"2.0.0","apiVersion":2,"hostVersions":["1.*"],"entry":{"renderer":"renderer.js"},"capabilities":["ui:floating","sessions:read"],"minCoreVersion":"0.3.0"}`)
}

func futurePluginSet() map[string]map[string][]byte {
	return map[string]map[string][]byte{
		"kimicode-plus.future": {
			"plugin.json": futureCapabilityManifest(),
			"renderer.js": []byte("export function activate() {}\n"),
			"LICENSE":     []byte("MIT\n"),
		},
	}
}

// TestPackageHostUIAndExtendedPluginsSplitsLegacyCompatibility packages one
// extended plugin plus a host UI bundle, then verifies the same signed file
// three ways: the new verifier, the release dir verifier, and a strict v0.2.14
// schema that only knows generatedAt + plugins and the v0.2.14 capability set.
func TestPackageHostUIAndExtendedPluginsSplitsLegacyCompatibility(t *testing.T) {
	pub, priv, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatalf("keygen: %v", err)
	}
	keys := map[string]ed25519.PublicKey{plugins.DefaultOfficialKeyID: pub}
	hostUI, err := loadHostUIPackage(writeHostUIDir(t), "1.2.3", "0.3.0", "Host UI notes", "2026-11-23T00:00:00Z")
	if err != nil {
		t.Fatalf("loadHostUIPackage: %v", err)
	}
	outDir := t.TempDir()
	if err := packagePlugins(futurePluginSet(), hostUI, outDir, plugins.DefaultOfficialKeyID, priv, "", "", "2026-11-23T00:00:00Z"); err != nil {
		t.Fatalf("packagePlugins: %v", err)
	}

	// 1. The new verifier accepts the extended entry and the host UI entry.
	if err := verifyReleaseDir(outDir, keys); err != nil {
		t.Fatalf("verifyReleaseDir: %v", err)
	}

	raw, err := os.ReadFile(filepath.Join(outDir, plugins.PluginManifestAssetName))
	if err != nil {
		t.Fatalf("read manifest: %v", err)
	}
	catalog, err := plugins.VerifySignedPluginManifest(raw, keys)
	if err != nil {
		t.Fatalf("VerifySignedPluginManifest: %v", err)
	}
	if len(catalog.Plugins) != 0 || len(catalog.ExtendedPlugins) != 1 || catalog.HostUI == nil {
		t.Fatalf("unexpected catalog split: legacy=%d extended=%d hostUI=%v", len(catalog.Plugins), len(catalog.ExtendedPlugins), catalog.HostUI != nil)
	}
	if catalog.HostUI.Version != "1.2.3" || catalog.HostUI.MinCoreVersion != "0.3.0" {
		t.Fatalf("unexpected host UI entry: %#v", catalog.HostUI)
	}
	if _, err := os.Stat(filepath.Join(outDir, "host-ui-1.2.3.zip")); err != nil {
		t.Fatalf("host UI archive missing: %v", err)
	}

	// 2. A v0.2.14-shaped strict reader still verifies the signature and every
	// legacy entry, while silently ignoring extendedPlugins and hostUi.
	legacy, err := verifyLegacyV0214Manifest(raw, keys)
	if err != nil {
		t.Fatalf("legacy v0.2.14 verification failed: %v", err)
	}
	if legacy.GeneratedAt != "2026-11-23T00:00:00Z" {
		t.Fatalf("legacy reader lost generatedAt: %q", legacy.GeneratedAt)
	}
	if len(legacy.Plugins) != 0 {
		t.Fatalf("legacy reader saw plugins the old client must not parse: %#v", legacy.Plugins)
	}

	// 3. Packaging a v0.2.14-compatible plugin set keeps everything in the
	// legacy array, and the legacy reader then sees those entries.
	legacySet := map[string]map[string][]byte{
		"kimicode-plus.kct": {
			"plugin.json": []byte(`{"id":"kimicode-plus.kct","name":"KCT","version":"1.0.0","apiVersion":2,"hostVersions":["1.*"],"entry":{"renderer":"renderer.js"},"capabilities":["ui:entry","storage"],"minCoreVersion":"0.2.8"}`),
			"renderer.js": []byte("export function activate() {}\n"),
			"LICENSE":     []byte("MIT\n"),
		},
	}
	legacyDir := t.TempDir()
	if err := packagePlugins(legacySet, nil, legacyDir, plugins.DefaultOfficialKeyID, priv, "", "", "2026-11-23T00:00:00Z"); err != nil {
		t.Fatalf("packagePlugins legacy set: %v", err)
	}
	legacyRaw, err := os.ReadFile(filepath.Join(legacyDir, plugins.PluginManifestAssetName))
	if err != nil {
		t.Fatalf("read legacy manifest: %v", err)
	}
	legacyParsed, err := verifyLegacyV0214Manifest(legacyRaw, keys)
	if err != nil {
		t.Fatalf("legacy verification of compatible set failed: %v", err)
	}
	if len(legacyParsed.Plugins) != 1 || legacyParsed.Plugins[0].ID != "kimicode-plus.kct" {
		t.Fatalf("legacy reader lost the compatible entry: %#v", legacyParsed.Plugins)
	}
	if err := verifyReleaseDir(legacyDir, keys); err != nil {
		t.Fatalf("verifyReleaseDir legacy set: %v", err)
	}
}

// TestPackageHostUIRejectsIncompletePackage proves packaging refuses a host UI
// directory that is missing one of the required files.
func TestPackageHostUIRejectsIncompletePackage(t *testing.T) {
	dir := t.TempDir()
	files := hostUITestFiles()
	delete(files, "provider_enhance.js")
	for name, content := range files {
		target := filepath.Join(dir, filepath.FromSlash(name))
		if err := os.MkdirAll(filepath.Dir(target), 0o700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(target, content, 0o600); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := loadHostUIPackage(dir, "1.0.0", "", "", "2026-11-23T00:00:00Z"); err == nil {
		t.Fatal("an incomplete host UI package was accepted")
	}
}

func writeHostUIDir(t *testing.T) string {
	t.Helper()
	dir := t.TempDir()
	for name, content := range hostUITestFiles() {
		target := filepath.Join(dir, filepath.FromSlash(name))
		if err := os.MkdirAll(filepath.Dir(target), 0o700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(target, content, 0o600); err != nil {
			t.Fatal(err)
		}
	}
	return dir
}

// legacyV0214Catalog mirrors what a v0.2.14 client can decode: a fixed schema
// with only generatedAt and plugins, no knowledge of extendedPlugins or hostUi.
type legacyV0214Catalog struct {
	GeneratedAt string             `json:"generatedAt"`
	Plugins     []legacyV0214Entry `json:"plugins"`
}

type legacyV0214Entry struct {
	ID             string   `json:"id"`
	Version        string   `json:"version"`
	APIVersion     int      `json:"apiVersion"`
	HostVersions   []string `json:"hostVersions"`
	MinCoreVersion string   `json:"minCoreVersion"`
	Capabilities   []string `json:"capabilities"`
	Archive        string   `json:"archive"`
	ArchiveBytes   int64    `json:"archiveBytes"`
	ArchiveSHA256  string   `json:"archiveSha256"`
	ContentDigest  string   `json:"contentDigest"`
}

// verifyLegacyV0214Manifest re-implements the v0.2.14 verification contract
// against the raw signed file: it decodes the envelope, re-hashes the exact
// manifest bytes, checks the Ed25519 signature, and validates only what the old
// client knew. Unknown top-level fields are silently ignored, exactly like the
// shipped client's json.Unmarshal.
func verifyLegacyV0214Manifest(raw []byte, keys map[string]ed25519.PublicKey) (*legacyV0214Catalog, error) {
	var env struct {
		Format    string          `json:"format"`
		KeyID     string          `json:"keyId"`
		Signature string          `json:"signature"`
		Manifest  json.RawMessage `json:"manifest"`
	}
	if err := json.Unmarshal(raw, &env); err != nil {
		return nil, fmt.Errorf("envelope: %w", err)
	}
	if env.Format != plugins.PluginManifestFormat {
		return nil, fmt.Errorf("format %q", env.Format)
	}
	pub, ok := keys[env.KeyID]
	if !ok {
		return nil, errors.New("key not trusted")
	}
	msg := append([]byte(plugins.PluginManifestDomain), env.Manifest...)
	sig, err := base64.StdEncoding.DecodeString(env.Signature)
	if err != nil {
		return nil, fmt.Errorf("signature encoding: %w", err)
	}
	if !ed25519.Verify(pub, msg, sig) {
		return nil, errors.New("signature mismatch")
	}
	var catalog legacyV0214Catalog
	if err := json.Unmarshal(env.Manifest, &catalog); err != nil {
		return nil, fmt.Errorf("manifest: %w", err)
	}
	for _, entry := range catalog.Plugins {
		if _, err := plugins.ParseCapabilities(entry.Capabilities); err != nil {
			return nil, fmt.Errorf("entry %s capabilities not parseable by v0.2.14: %w", entry.ID, err)
		}
	}
	return &catalog, nil
}
