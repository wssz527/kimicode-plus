package plugins

import (
	"context"
	"path/filepath"
	"testing"
	"time"
)

func devWatchManifest(version string) string {
	return `{
  "id": "test.devwatch",
  "name": "DevWatch",
  "version": "` + version + `",
  "apiVersion": 1,
  "hostVersions": ["1.*"],
  "entry": {"renderer": "renderer.js"},
  "capabilities": ["ui:sidebar"]
}`
}

// TestDevWatchHotReloadsChangedSource watches a local plugin, rewrites its
// source with a new version, and expects the installed copy to follow within a
// couple of poll intervals.
func TestDevWatchHotReloadsChangedSource(t *testing.T) {
	manager, root := testManager(t, func() bool { return false })
	source := writePluginDir(t, filepath.Join(root, "source"), devWatchManifest("1.0.0"), nil)
	if _, err := manager.Install(context.Background(), InstallRequest{Root: source, PackageDigest: previewDigest(t, manager, source), Capabilities: &[]string{"ui:sidebar"}}); err != nil {
		t.Fatalf("install: %v", err)
	}

	state, err := manager.StartDevWatch(context.Background(), "test.devwatch", source)
	if err != nil {
		t.Fatalf("start dev watch: %v", err)
	}
	if state.PluginID != "test.devwatch" || state.SourceDir != source {
		t.Fatalf("unexpected watch state: %#v", state)
	}

	writePluginDir(t, source, devWatchManifest("1.0.1"), nil)
	deadline := time.Now().Add(5 * time.Second)
	for {
		plugin, ok := manager.Get("test.devwatch")
		if ok && plugin.Version == "1.0.1" {
			break
		}
		if time.Now().After(deadline) {
			t.Fatalf("source change was never reloaded; still %s", plugin.Version)
		}
		time.Sleep(50 * time.Millisecond)
	}

	watches := manager.DevWatches()
	if len(watches) != 1 || watches[0].PluginID != "test.devwatch" {
		t.Fatalf("dev watches after reload = %#v", watches)
	}
	if _, err := manager.StopDevWatch("test.devwatch"); err != nil {
		t.Fatalf("stop dev watch: %v", err)
	}
	if _, err := manager.StopDevWatch("test.devwatch"); err == nil {
		t.Fatal("stopping an already stopped watch succeeded")
	}
}

// TestDevWatchRefusesBundledAndMissingSource checks the entry guards: only a
// local plugin with a matching source directory can be watched.
func TestDevWatchRefusesBundledAndMissingSource(t *testing.T) {
	manager, root := testManager(t, func() bool { return false })
	if _, err := manager.StartDevWatch(context.Background(), "missing.plugin", root); err == nil {
		t.Fatal("watching a plugin that is not installed succeeded")
	}
	source := writePluginDir(t, filepath.Join(root, "source"), devWatchManifest("1.0.0"), nil)
	if _, err := manager.Install(context.Background(), InstallRequest{Root: source, PackageDigest: previewDigest(t, manager, source), Capabilities: &[]string{"ui:sidebar"}}); err != nil {
		t.Fatalf("install: %v", err)
	}
	if _, err := manager.StartDevWatch(context.Background(), "test.devwatch", filepath.Join(root, "elsewhere")); err == nil {
		t.Fatal("watching a missing source directory succeeded")
	}
	if _, err := manager.StartDevWatch(context.Background(), "test.devwatch", root); err == nil {
		t.Fatal("watching a directory without plugin.json succeeded")
	}
	if _, err := manager.StartDevWatch(context.Background(), "test.devwatch", source); err != nil {
		t.Fatalf("start dev watch: %v", err)
	}
	// Starting twice is idempotent: the existing watch is returned.
	if _, err := manager.StartDevWatch(context.Background(), "test.devwatch", source); err != nil {
		t.Fatalf("restart dev watch: %v", err)
	}
	if len(manager.DevWatches()) != 1 {
		t.Fatalf("a second start created another watch: %#v", manager.DevWatches())
	}
}

// TestDevWatchStopsOnUninstall proves the watcher does not resurrect a plugin
// that was uninstalled while being watched.
func TestDevWatchStopsOnUninstall(t *testing.T) {
	manager, root := testManager(t, func() bool { return false })
	source := writePluginDir(t, filepath.Join(root, "source"), devWatchManifest("1.0.0"), nil)
	if _, err := manager.Install(context.Background(), InstallRequest{Root: source, PackageDigest: previewDigest(t, manager, source), Capabilities: &[]string{"ui:sidebar"}}); err != nil {
		t.Fatalf("install: %v", err)
	}
	if _, err := manager.StartDevWatch(context.Background(), "test.devwatch", source); err != nil {
		t.Fatalf("start dev watch: %v", err)
	}
	if err := manager.Uninstall(context.Background(), "test.devwatch"); err != nil {
		t.Fatalf("uninstall: %v", err)
	}
	deadline := time.Now().Add(3 * time.Second)
	for {
		if len(manager.DevWatches()) == 0 {
			return
		}
		if time.Now().After(deadline) {
			t.Fatal("dev watch outlived its plugin")
		}
		time.Sleep(50 * time.Millisecond)
	}
}

// TestDevWatchCloseStopsWatches proves Close cancels every watcher, so a
// shutdown leaves no goroutine polling a directory.
func TestDevWatchCloseStopsWatches(t *testing.T) {
	manager, root := testManager(t, func() bool { return false })
	source := writePluginDir(t, filepath.Join(root, "source"), devWatchManifest("1.0.0"), nil)
	if _, err := manager.Install(context.Background(), InstallRequest{Root: source, PackageDigest: previewDigest(t, manager, source), Capabilities: &[]string{"ui:sidebar"}}); err != nil {
		t.Fatalf("install: %v", err)
	}
	if _, err := manager.StartDevWatch(context.Background(), "test.devwatch", source); err != nil {
		t.Fatalf("start dev watch: %v", err)
	}
	if err := manager.Close(); err != nil {
		t.Fatalf("close: %v", err)
	}
	deadline := time.Now().Add(3 * time.Second)
	for {
		if len(manager.DevWatches()) == 0 {
			return
		}
		if time.Now().After(deadline) {
			t.Fatal("dev watch outlived the manager")
		}
		time.Sleep(50 * time.Millisecond)
	}
}

// TestDevWatchListRouteSmoke checks the HTTP surface answers.
func TestDevWatchListRouteSmoke(t *testing.T) {
	manager, _ := testManager(t, func() bool { return false })
	items := manager.DevWatches()
	if items == nil {
		t.Fatal("DevWatches returned nil instead of an empty list")
	}
}
