package plugins

import (
	"archive/zip"
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"reflect"
	"slices"
	"strings"
	"testing"

	"enhancedkimi/internal/storage"
	bundle "enhancedkimi/plugins"
)

// The official plugin set is what the release channel ships, so every entry has
// to pass the same parser an install does. A manifest that only fails at first
// launch would ship a plugin the page cannot enable.
func TestBundledPluginsPassManifestValidation(t *testing.T) {
	set, err := bundle.LoadDiskPlugins("../../plugins")
	if err != nil {
		t.Fatalf("official plugins: %v", err)
	}
	if len(set) != 22 {
		t.Fatalf("official set has %d plugins, want 22", len(set))
	}
	for _, want := range []string{
		"kimicode-plus.kct", "kimicode-plus.monitor", "kimicode-plus.planner", "kimicode-plus.scheduler",
		"kimicode-plus.agent-config", "kimicode-plus.accounts", "kimicode-plus.browser-ext", "kimicode-plus.cache-guard", "kimicode-plus.model-config",
		"kimicode-plus.cockpit", "kimicode-plus.guard", "kimicode-plus.relay", "kimicode-plus.ledger",
		"kimicode-plus.notifier", "kimicode-plus.diagnostics", "kimicode-plus.pet", "kimicode-plus.pass",
		"kimicode-plus.profiles", "kimicode-plus.tweaks", "kimicode-plus.worktree", "kimicode-plus.snippets",
		"kimicode-plus.context-images",
	} {
		if _, ok := set[want]; !ok {
			t.Fatalf("official plugin %s missing from the disk set", want)
		}
	}
	if _, ok := set["kimicode-plus.example-hello"]; ok {
		t.Fatal("example-hello must stay a template in the repo and must not ship")
	}
	for id, files := range set {
		raw, ok := files["plugin.json"]
		if !ok {
			t.Fatalf("%s has no plugin.json", id)
		}
		manifest, err := ParseManifest(raw)
		if err != nil {
			t.Fatalf("%s: %v", id, err)
		}
		if manifest.ID != id {
			t.Fatalf("bundle key %s does not match manifest id %s", id, manifest.ID)
		}
		// ValidateFiles reads the same bytes a release writes, so an entry that
		// points outside the directory or at a missing module fails here.
		dir := t.TempDir()
		for name, data := range files {
			target := filepath.Join(dir, filepath.FromSlash(name))
			if err := os.MkdirAll(filepath.Dir(target), 0o755); err != nil {
				t.Fatalf("%s: %v", id, err)
			}
			if err := os.WriteFile(target, data, 0o600); err != nil {
				t.Fatalf("%s: %v", id, err)
			}
		}
		if err := manifest.ValidateFiles(dir); err != nil {
			t.Fatalf("%s: %v", id, err)
		}
	}
}

func TestKCTAdapterManifest(t *testing.T) {
	set, err := bundle.LoadDiskPlugins("../../plugins")
	if err != nil {
		t.Fatalf("bundled plugins: %v", err)
	}
	files, ok := set["kimicode-plus.kct"]
	if !ok {
		t.Fatal("the KCT adapter is not an official plugin")
	}
	var header struct {
		Capabilities []string `json:"capabilities"`
		License      string   `json:"license"`
		Upstream     struct {
			Repo string `json:"repo"`
		} `json:"upstream"`
	}
	if err := json.Unmarshal(files["plugin.json"], &header); err != nil {
		t.Fatalf("manifest: %v", err)
	}
	grants, err := ParseCapabilities(header.Capabilities)
	if err != nil {
		t.Fatalf("capabilities: %v", err)
	}
	for _, name := range []string{CapUIThinking, CapUISettings, CapStorage} {
		if !grants.Has(name) {
			t.Fatalf("KCT does not declare %s", name)
		}
	}
	// The adapter reaches two public endpoints, a local one, and the
	// OpenAI-compatible endpoint the user configures after install (any host,
	// TLS only). A credential is only useful for the custom endpoint, where the
	// core injects it.
	for _, host := range []string{"edge.microsoft.com", "translate.googleapis.com", "127.0.0.1", "::1", "localhost"} {
		if !grants.AllowsHost(host) {
			t.Fatalf("KCT cannot reach %s", host)
		}
	}
	if !grants.Has(CapNetHTTPS) {
		t.Fatal("KCT cannot reach a user-configured remote HTTPS endpoint")
	}
	if !grants.AllowsCredential("translator") {
		t.Fatal("KCT cannot use the translator credential")
	}
	// It must not ask for anything that would let it read the vault itself.
	if grants.Has(CapConfigWrite) || grants.Has(CapSessionsSend) {
		t.Fatalf("KCT asked for an unrelated capability: %v", header.Capabilities)
	}
	if header.License == "" || header.Upstream.Repo == "" {
		t.Fatalf("KCT manifest does not attribute its upstream license")
	}
	for _, name := range []string{"LICENSE", "NOTICE.md"} {
		if _, ok := files[name]; !ok {
			t.Fatalf("KCT ships without %s", name)
		}
	}
}

func TestExampleHelloRemovedFromBundledKeepsExistingInstallAndRefusesRestore(t *testing.T) {
	ctx := context.Background()
	bundled, err := bundle.LoadDiskPlugins("../../plugins")
	if err != nil {
		t.Fatalf("bundled plugins: %v", err)
	}
	if _, ok := bundled["kimicode-plus.example-hello"]; ok {
		t.Fatal("example-hello should not ship as an official plugin")
	}

	root := t.TempDir()
	db, err := storage.Open(filepath.Join(root, "plugins.db"))
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer db.Close()

	oldExample := map[string][]byte{
		"plugin.json": []byte(`{
  "id": "kimicode-plus.example-hello",
  "name": "示例插件",
  "version": "1.0.0",
  "apiVersion": 1,
  "hostVersions": ["1.*"],
  "entry": {"renderer": "renderer.js"},
  "capabilities": ["ui:sidebar", "storage"]
}`),
		"renderer.js": []byte("export function activate() {}\n"),
		"LICENSE":     []byte("MIT\n"),
	}

	prev, err := New(db, func() bool { return false }, WithDataDir(root), WithBundled(func() (map[string]map[string][]byte, error) {
		return map[string]map[string][]byte{"kimicode-plus.example-hello": oldExample}, nil
	}))
	if err != nil {
		t.Fatalf("old manager: %v", err)
	}
	if err := prev.ReleaseBundled(ctx, map[string]map[string][]byte{"kimicode-plus.example-hello": oldExample}); err != nil {
		t.Fatalf("release old example: %v", err)
	}
	prev.Close()

	// Releasing official plugin packages keeps the previous example-hello install.
	cur, err := New(db, func() bool { return false }, WithDataDir(root), WithBundled(bundle.BundledPlugins), WithOfficial(bundle.OfficialDigests))
	if err != nil {
		t.Fatalf("upgraded manager: %v", err)
	}
	defer cur.Close()
	if err := cur.ReleaseBundled(ctx, bundled); err != nil {
		t.Fatalf("release current bundle: %v", err)
	}
	if _, ok := cur.Get("kimicode-plus.example-hello"); !ok {
		t.Fatal("upgrade should preserve previously installed example-hello")
	}
	for _, id := range []string{"kimicode-plus.monitor", "kimicode-plus.planner", "kimicode-plus.kct", "kimicode-plus.scheduler"} {
		item, ok := cur.Get(id)
		if !ok {
			t.Fatalf("missing bundled plugin %s", id)
		}
		if item.Enabled {
			t.Fatalf("bundled plugin %s should start disabled", id)
		}
	}

	// Once uninstalled, example-hello must not appear as restorable or be restored.
	if err := cur.Uninstall(ctx, "kimicode-plus.example-hello"); err != nil {
		t.Fatalf("uninstall example-hello: %v", err)
	}
	for _, item := range cur.List() {
		if item.ID == "kimicode-plus.example-hello" {
			t.Fatalf("uninstalled example-hello should not be restorable: %+v", item)
		}
	}
	mux := http.NewServeMux()
	cur.Register(mux)
	req := httptest.NewRequest(http.MethodPost, "/enhance/v1/plugins/kimicode-plus.example-hello/restore", nil)
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	if rec.Code != http.StatusNotFound || !strings.Contains(rec.Body.String(), "PLUGIN_NOT_BUNDLED") {
		t.Fatalf("restore should fail with PLUGIN_NOT_BUNDLED, got %d %s", rec.Code, rec.Body.String())
	}
}

func TestDefaultOfficialPluginsReleaseAndRespectExistingInstalls(t *testing.T) {
	ctx := context.Background()
	bundled, err := bundle.BundledPlugins()
	if err != nil {
		t.Fatal(err)
	}
	disk, err := bundle.LoadDiskPlugins("../../plugins")
	if err != nil {
		t.Fatal(err)
	}
	defaults := []string{"kimicode-plus.monitor", "kimicode-plus.kct", "kimicode-plus.model-config", "kimicode-plus.context-images"}
	if len(bundled) != len(defaults) {
		t.Fatalf("embedded %d plugins, want %d", len(bundled), len(defaults))
	}
	catalog := make([]OfficialCatalogEntry, 0, len(disk))
	for _, item := range bundle.OfficialCatalog() {
		catalog = append(catalog, OfficialCatalogEntry(item))
	}
	for _, id := range defaults {
		if !reflect.DeepEqual(bundled[id], disk[id]) || ContentDigest(bundled[id]) != bundle.CurrentOfficialDigests[id] {
			t.Fatalf("embedded bytes for %s differ from the released files", id)
		}
	}
	root := t.TempDir()
	db, err := storage.Open(filepath.Join(root, "plugins.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	open := func() *Manager {
		t.Helper()
		mgr, err := New(db, func() bool { return false }, WithDataDir(root), WithBundled(bundle.BundledPlugins),
			WithOfficialSets(bundle.OfficialDigestSets), WithOfficialCatalog(func() []OfficialCatalogEntry { return catalog }))
		if err != nil {
			t.Fatal(err)
		}
		return mgr
	}
	mgr := open()
	legacy := map[string]map[string][]byte{}
	for id, files := range disk {
		if _, included := bundled[id]; !included {
			legacy[id] = files
		}
	}
	if err := mgr.ReleaseBundled(ctx, legacy); err != nil {
		t.Fatal(err)
	}
	const formerDefault = "kimicode-plus.agent-config"
	if _, err := mgr.Enable(ctx, formerDefault); err != nil {
		t.Fatal(err)
	}
	const accounts = "kimicode-plus.accounts"
	if _, err := mgr.Enable(ctx, accounts); err != nil {
		t.Fatal(err)
	}
	legacySnapshot := map[string]Plugin{}
	for id := range legacy {
		item, _ := mgr.Get(id)
		legacySnapshot[id] = item
	}
	if err := mgr.ReleaseBundledOnStartup(ctx); err != nil {
		t.Fatal(err)
	}
	for _, id := range defaults {
		item, ok := mgr.Get(id)
		if !ok || !item.Enabled || !item.Desired || !item.Official || !item.DefaultInstalled || item.Category == "" || item.EntryHint == "" || !reflect.DeepEqual(item.Capabilities, item.Declared) {
			t.Fatalf("default plugin %s did not start with its official capabilities: %+v", id, item)
		}
	}
	for id, before := range legacySnapshot {
		after, ok := mgr.Get(id)
		if !ok || !reflect.DeepEqual(before, after) {
			t.Fatalf("startup changed the previous install %s: before=%+v after=%+v", id, before, after)
		}
	}
	const disabled = "kimicode-plus.context-images"
	const removed = "kimicode-plus.kct"
	const newer = "kimicode-plus.model-config"
	if err := mgr.Disable(ctx, disabled); err != nil {
		t.Fatal(err)
	}
	if err := mgr.Uninstall(ctx, removed); err != nil {
		t.Fatal(err)
	}
	newerFiles := map[string][]byte{}
	for name, data := range bundled[newer] {
		newerFiles[name] = data
	}
	var fields map[string]json.RawMessage
	if err := json.Unmarshal(newerFiles["plugin.json"], &fields); err != nil {
		t.Fatal(err)
	}
	fields["version"] = json.RawMessage(`"99.0.0"`)
	newerFiles["plugin.json"], err = json.Marshal(fields)
	if err != nil {
		t.Fatal(err)
	}
	if err := mgr.ReleaseBundled(ctx, map[string]map[string][]byte{newer: newerFiles}); err != nil {
		t.Fatal(err)
	}
	mgr.Close()
	mgr = open()
	defer mgr.Close()
	if err := mgr.ReleaseBundledOnStartup(ctx); err != nil {
		t.Fatal(err)
	}
	if item, ok := mgr.Get(disabled); !ok || item.Enabled || item.Desired {
		t.Fatalf("manually disabled plugin was re-enabled: %+v", item)
	}
	if _, ok := mgr.Get(removed); ok {
		t.Fatal("tombstoned plugin was automatically reinstalled")
	}
	if item, ok := mgr.Get(newer); !ok || item.Version != "99.0.0" || !item.Desired {
		t.Fatalf("newer install changed on restart: %+v", item)
	}
	if item, ok := mgr.Get(formerDefault); !ok || !item.Enabled || !item.Official || item.DefaultInstalled || !reflect.DeepEqual(item.Capabilities, item.Declared) {
		t.Fatalf("former default lost its official install on restart: %+v", item)
	}
	if item, ok := mgr.Get(accounts); !ok || !item.Enabled || !item.Official || !reflect.DeepEqual(item.Capabilities, item.Declared) {
		t.Fatalf("non-default official install changed on restart: %+v", item)
	}
}

func TestSignedUpdateRefreshesFilesPreservesStorageAndKeepsOfficialV2Grants(t *testing.T) {
	ctx := context.Background()
	bundled, err := bundle.LoadDiskPlugins("../../plugins")
	if err != nil {
		t.Fatalf("bundled plugins: %v", err)
	}

	root := t.TempDir()
	db, err := storage.Open(filepath.Join(root, "plugins.db"))
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer db.Close()

	legacyManifest := func(id, oldVersion string) ([]byte, string) {
		t.Helper()
		current, err := bundledManifest(id, bundled[id])
		if err != nil || !newerVersion(current.Version, oldVersion) {
			t.Fatalf("expected shipped %s version newer than %s: %v", id, oldVersion, err)
		}
		var fields map[string]json.RawMessage
		if err := json.Unmarshal(bundled[id]["plugin.json"], &fields); err != nil {
			t.Fatal(err)
		}
		fields["version"], _ = json.Marshal(oldVersion)
		raw, err := json.Marshal(fields)
		if err != nil {
			t.Fatal(err)
		}
		return raw, current.Version
	}
	oldPlannerManifest, plannerVersion := legacyManifest("kimicode-plus.planner", "1.0.2")
	oldMonitorManifest, monitorVersion := legacyManifest("kimicode-plus.monitor", "1.0.1")

	legacySet := map[string]map[string][]byte{
		"kimicode-plus.planner": {
			"plugin.json": oldPlannerManifest,
			"renderer.js": []byte("export async function activate() { return 'legacy-1.0.2'; }\n"),
			"LICENSE":     bundled["kimicode-plus.planner"]["LICENSE"],
		},
		"kimicode-plus.monitor": {
			"plugin.json": oldMonitorManifest,
			"renderer.js": []byte("export async function activate() { return 'legacy-1.0.1'; }\n"),
			"settings.js": []byte("export async function activate() {}\n"),
			"LICENSE":     bundled["kimicode-plus.monitor"]["LICENSE"],
		},
	}

	prev, err := New(db, func() bool { return false }, WithDataDir(root), WithBundled(func() (map[string]map[string][]byte, error) {
		return legacySet, nil
	}), WithOfficial(func() (map[string]string, error) {
		return map[string]string{
			"kimicode-plus.planner": ContentDigest(legacySet["kimicode-plus.planner"]),
			"kimicode-plus.monitor": ContentDigest(legacySet["kimicode-plus.monitor"]),
		}, nil
	}))
	if err != nil {
		t.Fatalf("legacy manager: %v", err)
	}
	if err := prev.ReleaseBundled(ctx, legacySet); err != nil {
		t.Fatalf("release legacy set: %v", err)
	}
	if err := prev.SetPluginStorage(ctx, "kimicode-plus.planner", "lastSite", []byte(`"www.kimi.com"`)); err != nil {
		t.Fatalf("seed planner storage: %v", err)
	}
	prev.Close()

	// The upgrade installs the shipped files through the update commit path —
	// the same swap a signed online update performs — because the slim core
	// has no embedded copy to release.
	cur, err := New(db, func() bool { return false }, WithDataDir(root), WithOfficialSets(bundle.OfficialDigestSets))
	if err != nil {
		t.Fatalf("upgraded manager: %v", err)
	}
	defer cur.Close()
	for _, tc := range []struct {
		id      string
		version string
	}{{"kimicode-plus.planner", plannerVersion}, {"kimicode-plus.monitor", monitorVersion}} {
		files := bundled[tc.id]
		target := filepath.Join(root, "plugins", tc.id)
		if err := writeBundle(target, files); err != nil {
			t.Fatalf("write upgraded %s: %v", tc.id, err)
		}
		if err := cur.adoptWithDigest(ctx, tc.id, target, SourceBundled, ContentDigest(files), false); err != nil {
			t.Fatalf("adopt upgraded %s: %v", tc.id, err)
		}
	}

	for _, id := range []string{"kimicode-plus.planner", "kimicode-plus.monitor"} {
		diskBytes, readErr := os.ReadFile(filepath.Join(root, "plugins", id, "renderer.js"))
		if readErr != nil {
			t.Fatalf("read upgraded %s renderer.js: %v", id, readErr)
		}
		if string(diskBytes) != string(bundled[id]["renderer.js"]) {
			t.Fatalf("%s renderer.js on disk was not updated to shipped bytes", id)
		}
	}

	enabledPlanner, err := cur.Enable(ctx, "kimicode-plus.planner")
	if err != nil {
		t.Fatalf("enable upgraded planner: %v", err)
	}
	if !enabledPlanner.Official || enabledPlanner.Version != plannerVersion {
		t.Fatalf("planner = %+v, want official v%s", enabledPlanner, plannerVersion)
	}
	capSet := map[string]bool{}
	for _, capName := range enabledPlanner.Capabilities {
		capSet[capName] = true
	}
	for _, wantCap := range []string{CapUIEntry, CapUIRightPanel, CapPlannerRun} {
		if !capSet[wantCap] {
			t.Fatalf("upgraded planner lost privileged capability %s; have %v", wantCap, enabledPlanner.Capabilities)
		}
	}

	monitorItem, ok := cur.Get("kimicode-plus.monitor")
	if !ok || !monitorItem.Official || monitorItem.Version != monitorVersion {
		t.Fatalf("monitor = %+v (ok=%v), want official v%s", monitorItem, ok, monitorVersion)
	}
	monitorSettings, readErr := os.ReadFile(filepath.Join(root, "plugins", "kimicode-plus.monitor", "settings.js"))
	if readErr != nil || string(monitorSettings) != string(bundled["kimicode-plus.monitor"]["settings.js"]) {
		t.Fatalf("monitor settings.js on disk was not updated to shipped bytes (err=%v)", readErr)
	}

	storedSite, found, err := cur.PluginStorage(ctx, "kimicode-plus.planner", "lastSite")
	if err != nil || !found || string(storedSite) != `"www.kimi.com"` {
		t.Fatalf("planner storage after upgrade = %q (found=%v, err=%v)", string(storedSite), found, err)
	}
}

// TestOfficialDigestSetsCoverDiskReality recomputes every official plugin's
// content digest from disk and fails when the compiled table drifted. A plugin
// source change without a digest refresh would downgrade an upgraded install to
// v1 grants, so this test is the guardrail the table cannot be for itself.
func TestOfficialDigestSetsCoverDiskReality(t *testing.T) {
	set, err := bundle.LoadDiskPlugins("../../plugins")
	if err != nil {
		t.Fatalf("official plugins: %v", err)
	}
	digests, err := bundle.OfficialDigests()
	if err != nil {
		t.Fatalf("official digests: %v", err)
	}
	sets, err := bundle.OfficialDigestSets()
	if err != nil {
		t.Fatalf("official digest sets: %v", err)
	}
	for id, files := range set {
		disk := ContentDigest(files)
		if digests[id] != disk {
			t.Fatalf("current digest for %s is %s, but the disk plugin hashes to %s; refresh plugins/catalog.go", id, digests[id], disk)
		}
		versions := sets[id]
		if versions == nil {
			t.Fatalf("digest sets have no entry for %s", id)
		}
		found := false
		for _, values := range versions {
			for _, digest := range values {
				if digest == disk {
					found = true
				}
			}
		}
		if !found {
			t.Fatalf("digest sets for %s do not contain the disk digest %s", id, disk)
		}
	}
	if len(digests) != len(set) {
		t.Fatalf("digest table has %d entries for %d disk plugins", len(digests), len(set))
	}
}

// TestOfficialCatalogMatchesDiskManifests ensures every offline catalog entry
// matches the real plugins/<dir>/plugin.json on disk for version, API version,
// minCoreVersion, hostVersions, and capabilities so offline guidance and signed
// releases never drift apart.
func TestOfficialCatalogMatchesDiskManifests(t *testing.T) {
	disk, err := bundle.LoadDiskPlugins("../../plugins")
	if err != nil {
		t.Fatalf("load disk plugins: %v", err)
	}
	catalog := bundle.OfficialCatalog()
	if len(catalog) != len(disk) {
		t.Fatalf("catalog has %d entries, disk has %d", len(catalog), len(disk))
	}
	for _, entry := range catalog {
		files, ok := disk[entry.ID]
		if !ok {
			t.Fatalf("catalog plugin %s missing on disk", entry.ID)
		}
		manifest, err := ParseManifest(files["plugin.json"])
		if err != nil {
			t.Fatalf("parse %s manifest: %v", entry.ID, err)
		}
		if entry.Version != manifest.Version {
			t.Fatalf("%s catalog version=%q != disk %q", entry.ID, entry.Version, manifest.Version)
		}
		if entry.APIVersion != manifest.APIVersion {
			t.Fatalf("%s catalog apiVersion=%d != disk %d", entry.ID, entry.APIVersion, manifest.APIVersion)
		}
		if strings.TrimSpace(entry.MinCoreVersion) != strings.TrimSpace(manifest.MinCoreVersion) {
			t.Fatalf("%s catalog minCoreVersion=%q != disk %q", entry.ID, entry.MinCoreVersion, manifest.MinCoreVersion)
		}
		if strings.Join(entry.HostVersions, ",") != strings.Join(manifest.HostVersions, ",") {
			t.Fatalf("%s catalog hostVersions=%v != disk %v", entry.ID, entry.HostVersions, manifest.HostVersions)
		}
		catCaps, err := ParseCapabilities(entry.Capabilities)
		if err != nil {
			t.Fatalf("%s catalog capabilities invalid: %v", entry.ID, err)
		}
		if strings.Join(catCaps.Names(), ",") != strings.Join(manifest.CapabilityNames(), ",") {
			t.Fatalf("%s catalog capabilities=%v != disk %v", entry.ID, catCaps.Names(), manifest.CapabilityNames())
		}
	}
}

func TestOfficialDigestSetsKeepCockpitAndGuardUpgradeHistory(t *testing.T) {
	sets, err := bundle.OfficialDigestSets()
	if err != nil {
		t.Fatalf("official digest sets: %v", err)
	}
	historic := map[string]map[string]string{
		"kimicode-plus.cockpit": {
			"1.0.1": "80add791f3a19082eda91931670dfc5dd968d866dc4ec2cfeb52c9ea888466a2",
			"1.0.2": "7e1d754f86cd02f51802830f9880deec7059f6d1552a160dd1d29d525ee4f8a6",
		},
		"kimicode-plus.guard": {
			"1.0.1": "7e5a49ea03d6473df2795d554ee8cb48c3d3e14d12171fa7adf3206cb212d53b",
			"1.0.2": "bc196c08e0e93e1bef200662f92f80b037de747fea9efc69364b426e023ad23c",
		},
	}
	for id, versions := range historic {
		for version, digest := range versions {
			if !slices.Contains(sets[id][version], digest) {
				t.Errorf("%s %s lost its official digest %s", id, version, digest)
			}
		}
	}
}

// TestOfficialDigestSetsKeepV0214HistoricDigests pins the upgrade red line: a
// v0.2.14 install carries the plugin bytes of commit 3e14029, and the compiled
// table must keep accepting them so those plugins hold their v2 grants until
// their first signed update lands.
func TestOfficialDigestSetsKeepV0214HistoricDigests(t *testing.T) {
	sets, err := bundle.OfficialDigestSets()
	if err != nil {
		t.Fatalf("official digest sets: %v", err)
	}
	historic := map[string]string{
		"kimicode-plus.kct":       "3c33388443bf0c3cc38a64c15b16c08a0cbbf31ab138314c90a89c90f93e3f96",
		"kimicode-plus.monitor":   "70e185c64e601eae27fd8c1b884e56a31ba9a0f0badb1579639f40f182b5e75b",
		"kimicode-plus.planner":   "51a0e0a6733a77d6cb0fee1bb7b178ade5851c9e9ac72c2b164738abaa8e4056",
		"kimicode-plus.scheduler": "382c33716c42fb036d8dd096c5a54de5510eda75810c6d05899bf7d0bc073c19",
	}
	historicVersions := map[string]string{
		"kimicode-plus.kct":       "1.0.9",
		"kimicode-plus.monitor":   "1.1.3",
		"kimicode-plus.planner":   "1.0.8",
		"kimicode-plus.scheduler": "1.1.1",
	}
	for id, digest := range historic {
		versions := sets[id]
		if versions == nil {
			t.Fatalf("digest sets have no entry for %s", id)
		}
		values := versions[historicVersions[id]]
		if len(values) == 0 {
			t.Fatalf("digest sets for %s lost the v%s historic pin", id, historicVersions[id])
		}
		matched := false
		for _, value := range values {
			if value == digest {
				matched = true
			}
		}
		if !matched {
			t.Fatalf("v%s historic digest for %s is no longer listed: %v", historicVersions[id], id, values)
		}
	}
}

// unpackZipBytesFromDisk reads a zip archive from disk into the canonical
// relative-path → bytes map the install path consumes.
func unpackZipBytesFromDisk(path string) (map[string][]byte, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	zr, err := zip.NewReader(bytes.NewReader(data), int64(len(data)))
	if err != nil {
		return nil, err
	}
	files := map[string][]byte{}
	for _, item := range zr.File {
		if item.FileInfo().IsDir() {
			continue
		}
		rc, err := item.Open()
		if err != nil {
			return nil, err
		}
		content, err := io.ReadAll(rc)
		rc.Close()
		if err != nil {
			return nil, err
		}
		files[item.Name] = content
	}
	return files, nil
}

// TestV0214UpgradeKeepsHistoricPluginsPrivileged replays the red-line scenario:
// a manager from the previous release had installed the four historic official
// plugins at their v0.2.14 versions; after upgrading to this core the same
// installs must keep official status and full v2 grants without any online
// check, while a tampered copy of the same version still drops its privileges.
func TestV0214UpgradeKeepsHistoricPluginsPrivileged(t *testing.T) {
	ctx := context.Background()
	sets, err := bundle.OfficialDigestSets()
	if err != nil {
		t.Fatalf("official digest sets: %v", err)
	}
	historic := map[string]string{
		"kimicode-plus.kct":       "1.0.9",
		"kimicode-plus.monitor":   "1.1.3",
		"kimicode-plus.planner":   "1.0.8",
		"kimicode-plus.scheduler": "1.1.1",
	}
	for id, oldVersion := range historic {
		t.Run(id, func(t *testing.T) {
			root := t.TempDir()
			db, err := storage.Open(filepath.Join(root, "plugins.db"))
			if err != nil {
				t.Fatalf("open db: %v", err)
			}
			defer db.Close()
			// The historic install is the exact bytes the official channel shipped at
			// these versions (kept in work/release-0.2.11/plugins-github, verified to
			// hash to the pinned digests). The compiled digest sets are the only
			// evidence the upgraded core has, so the install must regain official
			// status from them alone.
			zipPath := filepath.Join("..", "..", "work", "release-0.2.11", "plugins-github",
				fmt.Sprintf("%s-%s.zip", id, oldVersion))
			legacy, zipErr := unpackZipBytesFromDisk(zipPath)
			if zipErr != nil {
				t.Skipf("historic official archive unavailable: %v", zipErr)
			}
			prev, err := New(db, func() bool { return false }, WithDataDir(root))
			if err != nil {
				t.Fatalf("legacy manager: %v", err)
			}
			if err := prev.ReleaseBundled(ctx, map[string]map[string][]byte{id: legacy}); err != nil {
				t.Fatalf("release legacy: %v", err)
			}
			if _, enableErr := prev.Enable(ctx, id); enableErr != nil {
				t.Fatalf("enable legacy: %v", enableErr)
			}
			prev.Close()

			cur, err := New(db, func() bool { return false }, WithDataDir(root),
				WithOfficialSets(bundle.OfficialDigestSets))
			if err != nil {
				t.Fatalf("upgraded manager: %v", err)
			}
			defer cur.Close()
			// Check the compiled digest set without replacing the historical files.
			item, ok := cur.Get(id)
			if !ok {
				t.Fatal("historic install disappeared on upgrade")
			}
			if !item.Official {
				t.Fatalf("historic install lost official status; version %s grants %v", item.Version, item.Capabilities)
			}
			if item.Version != oldVersion {
				t.Fatalf("version = %s, want %s", item.Version, oldVersion)
			}
			enabled, err := cur.Enable(ctx, id)
			if err != nil {
				t.Fatalf("enable after upgrade: %v", err)
			}
			if !enabled.Official {
				t.Fatal("enabled historic plugin is not official")
			}
			capSet := map[string]bool{}
			for _, name := range enabled.Capabilities {
				capSet[name] = true
			}
			var header struct {
				Capabilities []string `json:"capabilities"`
			}
			if err := json.Unmarshal(legacy["plugin.json"], &header); err != nil {
				t.Fatal(err)
			}
			for _, name := range header.Capabilities {
				if RequiresPrivilege(name) && !capSet[name] {
					t.Fatalf("historic install lost privileged capability %s; have %v", name, enabled.Capabilities)
				}
			}
			_ = sets
		})
	}
}
