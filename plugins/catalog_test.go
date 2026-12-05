package plugins_test

import (
	"slices"
	"testing"

	manager "enhancedkimi/internal/plugins"
	"enhancedkimi/plugins"
)

func TestOfficialCatalogMatchesCurrentPluginPackages(t *testing.T) {
	disk, err := plugins.LoadDiskPlugins(".")
	if err != nil {
		t.Fatal(err)
	}
	if err := plugins.CheckOfficialIDSet(disk); err != nil {
		t.Fatal(err)
	}
	defaults, err := plugins.BundledPlugins()
	if err != nil {
		t.Fatal(err)
	}
	for _, item := range plugins.OfficialCatalog() {
		files := disk[item.ID]
		manifest, err := manager.ParseManifest(files["plugin.json"])
		if err != nil {
			t.Fatal(err)
		}
		if item.Name != manifest.Name || item.Description != manifest.Description || item.Version != manifest.Version || item.APIVersion != manifest.APIVersion || item.MinCoreVersion != manifest.MinCoreVersion || !slices.Equal(item.HostVersions, manifest.HostVersions) || !slices.Equal(item.Capabilities, manifest.Capabilities) {
			t.Fatalf("%s catalog metadata differs from its manifest", item.ID)
		}
		if item.Category == "" || item.EntryHint == "" || item.DefaultInstalled != (defaults[item.ID] != nil) {
			t.Fatalf("%s lacks catalog presentation metadata: %+v", item.ID, item)
		}
		if got := manager.ContentDigest(files); got != plugins.CurrentOfficialDigests[item.ID] {
			t.Fatalf("%s runtime content digest = %s, want %s", item.ID, got, plugins.CurrentOfficialDigests[item.ID])
		}
	}
}
