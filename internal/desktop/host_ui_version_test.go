package desktop

import (
	"context"
	"crypto/ed25519"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"enhancedkimi/internal/webassets"
)

func installHostUIBundleFixture(t *testing.T, dir string, entry HostUIEntry, manifest, archive []byte, files map[string][]byte) {
	t.Helper()
	active := filepath.Join(dir, "host-ui", "active")
	if err := os.MkdirAll(filepath.Join(active, "files", "host"), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(active, hostUIManifestAssetName), manifest, 0o600); err != nil {
		t.Fatal(err)
	}
	for name, data := range files {
		if err := os.WriteFile(filepath.Join(active, "files", filepath.FromSlash(name)), data, 0o600); err != nil {
			t.Fatal(err)
		}
	}
}

func TestHostUIVersionComparisonTracksEmbeddedVersion(t *testing.T) {
	for _, tc := range []struct {
		candidate, embedded string
		want                bool
	}{
		{"0.2.23", "0.2.19", true},
		{"0.2.23", "0.2.23", false},
		{"0.2.23-rc.1", "0.2.23", false},
		{"0.2.24-rc.1", "0.2.23", true},
		{"invalid", "0.2.23", false},
	} {
		if got := compareHostUIVersionNewer(tc.candidate, tc.embedded); got != tc.want {
			t.Fatalf("compareHostUIVersionNewer(%q, %q) = %v, want %v", tc.candidate, tc.embedded, got, tc.want)
		}
	}
}

func TestHostUIAttachRejectsOlderCoreBeforeResolvingAssets(t *testing.T) {
	for _, version := range []string{"0.2.35", "0.2.36", "0.2.37-rc.1", "unknown"} {
		t.Run(version, func(t *testing.T) {
			dir := t.TempDir()
			if _, err := AttachNative(context.Background(), AttachOptions{DataDir: dir, CoreVersion: version, Profile: dir}); err == nil || !strings.Contains(err.Error(), webassets.MinHostUICoreVersion) {
				t.Fatalf("old core accepted or platform attach attempted: %v", err)
			}
		})
	}
}

func TestAttachWithoutRuntimeVersionChecksActualCore(t *testing.T) {
	token := strings.Repeat("x", 48)
	hits := 0
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer "+token || r.URL.Path != "/enhance/v1/health" {
			t.Error("invalid probe")
		}
		hits++
		_, _ = w.Write([]byte(`{"status":"OK","version":"0.2.35"}`))
	}))
	dir := t.TempDir()
	_, err := AttachNative(t.Context(), AttachOptions{DataDir: dir, Profile: dir, CoreURL: srv.URL, PairingToken: token})
	srv.Close()
	if hits != 1 || err == nil || !strings.Contains(err.Error(), webassets.MinHostUICoreVersion) {
		t.Fatalf("fallback credentials bypassed core version check: hits=%d err=%v", hits, err)
	}
}

func TestHostUIEmbeddedVersionSelection(t *testing.T) {
	if webassets.EmbeddedHostUIVersion != "0.2.44" {
		t.Fatalf("embedded Host UI version = %q, want 0.2.44", webassets.EmbeddedHostUIVersion)
	}
	pub, priv, err := ed25519.GenerateKey(nil)
	if err != nil {
		t.Fatal(err)
	}
	keys := map[string]ed25519.PublicKey{"test": pub}
	files := map[string][]byte{
		"renderer.js":          []byte("function installNativeRenderer(){ return 'external'; }"),
		"provider_enhance.js":  []byte("function createProviderEnhance(){ return {}; }"),
		"host/enhancement.js":  []byte("export const external = true;"),
		"host/enhancement.css": []byte(".external{}"),
	}
	archive, archiveSHA, digest := buildTestHostUIArchive(t, files)
	for _, tc := range []struct {
		name    string
		version string
		source  string
		removed bool
	}{
		{"locked 0.2.19 on 0.2.32", "0.2.19", "embedded", true},
		{"older 0.2.26 on 0.2.32", "0.2.26", "embedded", true},
		{"previous runtime", "0.2.31", "embedded", true},
		{"previous signed provider bridge", "0.2.36", "embedded", true},
		{"previous browser-only notice", "0.2.38", "embedded", true},
		{"before standalone settings plugins", "0.2.43", "embedded", true},
		{"same version", webassets.EmbeddedHostUIVersion, "embedded", true},
		{"same release prerelease", webassets.EmbeddedHostUIVersion + "-rc.1", "embedded", true},
		{"newer prerelease", "0.9.1-rc.1", "hot-update", false},
		{"newer release", "0.9.1", "hot-update", false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			entry := HostUIEntry{
				Version: tc.version, MinCoreVersion: "0.2.22", Archive: "host-ui-" + tc.version + ".zip",
				ArchiveBytes: int64(len(archive)), ArchiveSHA256: archiveSHA, ContentDigest: digest,
			}
			manifest := signTestHostUIManifest(t, priv, "test", entry)
			dir := t.TempDir()
			installHostUIBundleFixture(t, dir, entry, manifest, archive, files)
			resolved, err := ResolveHostUIAssets(dir, "0.2.22", keys)
			if err != nil {
				t.Fatal(err)
			}
			if resolved.Source != tc.source {
				t.Fatalf("source = %q, want %q (reason %q)", resolved.Source, tc.source, resolved.FallbackReason)
			}
			_, statErr := os.Stat(filepath.Join(dir, "host-ui", "active"))
			if tc.removed && !os.IsNotExist(statErr) {
				t.Fatalf("stale active was not removed: %v", statErr)
			}
			if !tc.removed && statErr != nil {
				t.Fatalf("newer active was removed: %v", statErr)
			}
		})
	}
}

func TestHostUIRejectsInvalidVersionAndBadSignature(t *testing.T) {
	pub, priv, err := ed25519.GenerateKey(nil)
	if err != nil {
		t.Fatal(err)
	}
	_, wrongPriv, err := ed25519.GenerateKey(nil)
	if err != nil {
		t.Fatal(err)
	}
	keys := map[string]ed25519.PublicKey{"test": pub}
	files := map[string][]byte{
		"renderer.js":          []byte("renderer"),
		"provider_enhance.js":  []byte("provider"),
		"host/enhancement.js":  []byte("module"),
		"host/enhancement.css": []byte("css"),
	}
	archive, archiveSHA, digest := buildTestHostUIArchive(t, files)
	for _, tc := range []struct {
		name    string
		version string
		key     ed25519.PrivateKey
	}{
		{"invalid version", "not-a-version", priv},
		{"leading zero", "0.2.023", priv},
		{"build metadata", "0.2.23+build.1", priv},
		{"old signing key", "0.2.23", wrongPriv},
	} {
		t.Run(tc.name, func(t *testing.T) {
			entry := HostUIEntry{
				Version: tc.version, MinCoreVersion: "0.2.22", Archive: "host-ui.zip",
				ArchiveBytes: int64(len(archive)), ArchiveSHA256: archiveSHA, ContentDigest: digest,
			}
			manifest := signTestHostUIManifest(t, tc.key, "test", entry)
			dir := t.TempDir()
			installHostUIBundleFixture(t, dir, entry, manifest, archive, files)
			resolved, err := ResolveHostUIAssets(dir, "0.2.22", keys)
			if err != nil {
				t.Fatal(err)
			}
			if resolved.Source != "embedded" || resolved.FallbackReason == "" {
				t.Fatalf("invalid bundle did not fall back: %+v", resolved)
			}
			if _, err := os.Stat(filepath.Join(dir, "host-ui", "active")); err != nil {
				t.Fatalf("invalid bundle should not be deleted: %v", err)
			}
		})
	}
}

func TestHostUIStaleCleanupDoesNotDeleteReplacement(t *testing.T) {
	_, priv, err := ed25519.GenerateKey(nil)
	if err != nil {
		t.Fatal(err)
	}
	files := map[string][]byte{
		"renderer.js":          []byte("renderer"),
		"provider_enhance.js":  []byte("provider"),
		"host/enhancement.js":  []byte("module"),
		"host/enhancement.css": []byte("css"),
	}
	archive, archiveSHA, digest := buildTestHostUIArchive(t, files)
	entry := HostUIEntry{
		Version: "0.2.19", MinCoreVersion: "0.2.22", Archive: "host-ui-0.2.19.zip",
		ArchiveBytes: int64(len(archive)), ArchiveSHA256: archiveSHA, ContentDigest: digest,
	}
	staleManifest := signTestHostUIManifest(t, priv, "test", entry)
	newEntry := entry
	newEntry.Version = "0.2.23"
	newEntry.Archive = "host-ui-0.2.23.zip"
	newManifest := signTestHostUIManifest(t, priv, "test", newEntry)

	dir := t.TempDir()
	installHostUIBundleFixture(t, dir, entry, staleManifest, archive, files)
	hostRoot, err := os.OpenRoot(filepath.Join(dir, "host-ui"))
	if err != nil {
		t.Fatal(err)
	}
	defer hostRoot.Close()
	if err := hostRoot.WriteFile("active/"+hostUIManifestAssetName, newManifest, 0o600); err != nil {
		t.Fatal(err)
	}
	if err := removeStaleHostUIBundle(hostRoot, "active", staleManifest, digest); err == nil {
		t.Fatal("stale cleanup accepted a replaced active manifest")
	}
	if _, err := os.Stat(filepath.Join(dir, "host-ui", "active")); err != nil {
		t.Fatalf("replacement active was deleted: %v", err)
	}
}

func TestHostUIStaleCleanupRefusesChangedContent(t *testing.T) {
	pub, priv, err := ed25519.GenerateKey(nil)
	if err != nil {
		t.Fatal(err)
	}
	files := map[string][]byte{
		"renderer.js":          []byte("renderer"),
		"provider_enhance.js":  []byte("provider"),
		"host/enhancement.js":  []byte("module"),
		"host/enhancement.css": []byte("css"),
	}
	archive, archiveSHA, digest := buildTestHostUIArchive(t, files)
	entry := HostUIEntry{
		Version: "0.2.19", MinCoreVersion: "0.2.22", Archive: "host-ui-0.2.19.zip",
		ArchiveBytes: int64(len(archive)), ArchiveSHA256: archiveSHA, ContentDigest: digest,
	}
	manifest := signTestHostUIManifest(t, priv, "test", entry)
	dir := t.TempDir()
	installHostUIBundleFixture(t, dir, entry, manifest, archive, files)
	if err := os.WriteFile(filepath.Join(dir, "host-ui", "active", "files", "renderer.js"), []byte("changed"), 0o600); err != nil {
		t.Fatal(err)
	}
	resolved, err := ResolveHostUIAssets(dir, "0.2.22", map[string]ed25519.PublicKey{"test": pub})
	if err != nil {
		t.Fatal(err)
	}
	if resolved.Source != "embedded" || !strings.Contains(resolved.FallbackReason, "清理陈旧包失败") {
		t.Fatalf("changed stale bundle should fall back without deletion: %+v", resolved)
	}
	if _, err := os.Stat(filepath.Join(dir, "host-ui", "active")); err != nil {
		t.Fatalf("changed stale bundle was deleted: %v", err)
	}
}

func TestHostUIRejectsSymlinkedActiveFile(t *testing.T) {
	pub, priv, err := ed25519.GenerateKey(nil)
	if err != nil {
		t.Fatal(err)
	}
	files := map[string][]byte{
		"renderer.js":          []byte("renderer"),
		"provider_enhance.js":  []byte("provider"),
		"host/enhancement.js":  []byte("module"),
		"host/enhancement.css": []byte("css"),
	}
	archive, archiveSHA, digest := buildTestHostUIArchive(t, files)
	entry := HostUIEntry{
		Version: "0.9.1", MinCoreVersion: "0.2.22", Archive: "host-ui-0.9.1.zip",
		ArchiveBytes: int64(len(archive)), ArchiveSHA256: archiveSHA, ContentDigest: digest,
	}
	manifest := signTestHostUIManifest(t, priv, "test", entry)
	dir := t.TempDir()
	installHostUIBundleFixture(t, dir, entry, manifest, archive, files)
	outside := filepath.Join(t.TempDir(), "renderer.js")
	if err := os.WriteFile(outside, files["renderer.js"], 0o600); err != nil {
		t.Fatal(err)
	}
	activeRenderer := filepath.Join(dir, "host-ui", "active", "files", "renderer.js")
	if err := os.Remove(activeRenderer); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(outside, activeRenderer); err != nil {
		t.Skipf("symlink unavailable: %v", err)
	}
	resolved, err := ResolveHostUIAssets(dir, "0.2.22", map[string]ed25519.PublicKey{"test": pub})
	if err != nil {
		t.Fatal(err)
	}
	if resolved.Source != "embedded" || resolved.FallbackReason == "" {
		t.Fatalf("symlinked active file did not fall back: %+v", resolved)
	}
}

func TestHostUIStatusUpdateAvailableRespectsEmbeddedVersion(t *testing.T) {
	pub, priv, err := ed25519.GenerateKey(nil)
	if err != nil {
		t.Fatal(err)
	}
	files := map[string][]byte{
		"renderer.js":          []byte("renderer"),
		"provider_enhance.js":  []byte("provider"),
		"host/enhancement.js":  []byte("module"),
		"host/enhancement.css": []byte("css"),
	}
	archive, archiveSHA, digest := buildTestHostUIArchive(t, files)
	for _, version := range []string{"0.2.19", "0.2.32", "0.9.1"} {
		entry := HostUIEntry{
			Version: version, MinCoreVersion: "0.2.22", Archive: "host-ui-" + version + ".zip",
			ArchiveBytes: int64(len(archive)), ArchiveSHA256: archiveSHA, ContentDigest: digest,
		}
		manifest := signTestHostUIManifest(t, priv, "test", entry)
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			_, _ = w.Write(manifest)
		}))
		mgr := NewHostUIManager(HostUIOptions{
			DataDir: t.TempDir(), CoreVersion: "0.2.22", ReleaseBaseURL: srv.URL,
			AllowInsecureHTTP: true, OfficialKeys: map[string]ed25519.PublicKey{"test": pub},
		})
		status, err := mgr.Check(context.Background())
		srv.Close()
		if err != nil {
			t.Fatal(err)
		}
		want := version == "0.9.1"
		if status.UpdateAvailable != want {
			t.Fatalf("version %s updateAvailable = %v, want %v", version, status.UpdateAvailable, want)
		}
	}
}

func TestHostUIManagerApplyRejectsStaleAndInvalidVersions(t *testing.T) {
	pub, priv, err := ed25519.GenerateKey(nil)
	if err != nil {
		t.Fatal(err)
	}
	files := map[string][]byte{
		"renderer.js":          []byte("renderer"),
		"provider_enhance.js":  []byte("provider"),
		"host/enhancement.js":  []byte("module"),
		"host/enhancement.css": []byte("css"),
	}
	archive, archiveSHA, digest := buildTestHostUIArchive(t, files)
	for _, version := range []string{"0.2.19", "0.2.32", "0.9.1-rc.1", "invalid"} {
		entry := HostUIEntry{
			Version: version, MinCoreVersion: "0.2.22", Archive: "host-ui-" + version + ".zip",
			ArchiveBytes: int64(len(archive)), ArchiveSHA256: archiveSHA, ContentDigest: digest,
		}
		manifest := signTestHostUIManifest(t, priv, "test", entry)
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			switch {
			case strings.HasSuffix(r.URL.Path, "plugins-manifest.json"):
				_, _ = w.Write(manifest)
			case strings.HasSuffix(r.URL.Path, entry.Archive):
				_, _ = w.Write(archive)
			default:
				http.NotFound(w, r)
			}
		}))
		mgr := NewHostUIManager(HostUIOptions{
			DataDir: t.TempDir(), CoreVersion: "0.2.22", ReleaseBaseURL: srv.URL,
			AllowInsecureHTTP: true, OfficialKeys: map[string]ed25519.PublicKey{"test": pub},
		})
		_, err := mgr.Apply(context.Background())
		srv.Close()
		if version == "0.9.1-rc.1" {
			if err != nil {
				t.Fatalf("newer prerelease rejected: %v", err)
			}
			continue
		}
		if err == nil {
			t.Fatalf("Apply accepted %s", version)
		}
	}
}

func TestHostUIApplyRollbackAfterReattachFailure(t *testing.T) {
	pub, priv, err := ed25519.GenerateKey(nil)
	if err != nil {
		t.Fatal(err)
	}
	keys := map[string]ed25519.PublicKey{"test": pub}
	files := map[string][]byte{
		"renderer.js":          []byte("renderer"),
		"provider_enhance.js":  []byte("provider"),
		"host/enhancement.js":  []byte("module"),
		"host/enhancement.css": []byte("css"),
	}
	archive, archiveSHA, digest := buildTestHostUIArchive(t, files)
	entry := HostUIEntry{
		Version: "0.9.1", MinCoreVersion: "0.2.22", Archive: "host-ui-0.9.1.zip",
		ArchiveBytes: int64(len(archive)), ArchiveSHA256: archiveSHA, ContentDigest: digest,
	}
	manifest := signTestHostUIManifest(t, priv, "test", entry)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.HasSuffix(r.URL.Path, "plugins-manifest.json") {
			_, _ = w.Write(manifest)
			return
		}
		_, _ = w.Write(archive)
	}))
	defer srv.Close()
	dir := t.TempDir()
	calls := 0
	mgr := NewHostUIManager(HostUIOptions{
		DataDir: dir, CoreVersion: "0.2.22", ReleaseBaseURL: srv.URL,
		AllowInsecureHTTP: true, OfficialKeys: keys,
		OnApplyReattach: func(context.Context) error {
			calls++
			if calls == 1 {
				return errors.New("renderer threw")
			}
			return nil
		},
	})
	if _, err := mgr.Apply(context.Background()); err == nil {
		t.Fatal("expected failed hot update")
	}
	resolved, err := ResolveHostUIAssets(dir, "0.2.22", keys)
	if err != nil || resolved.Source != "embedded" || resolved.Version != webassets.EmbeddedHostUIVersion {
		t.Fatalf("rollback did not restore embedded: %+v err=%v", resolved, err)
	}
	if calls != 2 {
		t.Fatalf("reattach calls = %d, want 2", calls)
	}
}

func TestHostUIApplyReportsReattachFailureWhenDataDirVanishes(t *testing.T) {
	pub, priv, err := ed25519.GenerateKey(nil)
	if err != nil {
		t.Fatal(err)
	}
	keys := map[string]ed25519.PublicKey{"test": pub}
	files := map[string][]byte{
		"renderer.js":          []byte("renderer"),
		"provider_enhance.js":  []byte("provider"),
		"host/enhancement.js":  []byte("module"),
		"host/enhancement.css": []byte("css"),
	}
	archive, archiveSHA, digest := buildTestHostUIArchive(t, files)
	entry := HostUIEntry{
		Version: "0.9.1", MinCoreVersion: "0.2.22", Archive: "host-ui-0.9.1.zip",
		ArchiveBytes: int64(len(archive)), ArchiveSHA256: archiveSHA, ContentDigest: digest,
	}
	manifest := signTestHostUIManifest(t, priv, "test", entry)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.HasSuffix(r.URL.Path, "plugins-manifest.json") {
			_, _ = w.Write(manifest)
			return
		}
		_, _ = w.Write(archive)
	}))
	defer srv.Close()
	dir := t.TempDir()
	moved := dir + "-vanished"
	t.Cleanup(func() {
		// Give the path back so t.TempDir's own cleanup can remove it.
		if _, statErr := os.Stat(dir); os.IsNotExist(statErr) {
			_ = os.Rename(moved, dir)
		}
	})
	mgr := NewHostUIManager(HostUIOptions{
		DataDir: dir, CoreVersion: "0.2.22", ReleaseBaseURL: srv.URL,
		AllowInsecureHTTP: true, OfficialKeys: keys,
		OnApplyReattach: func(context.Context) error {
			// The reattach callback runs outside the directory mutex: make the
			// data dir unreadable mid-reattach (as a rename/removal or ancestor
			// swap would) AND fail, so the post-reattach locked inspection can
			// never run. Apply must still surface the reattach failure instead
			// of reporting success and clearing ReattachError.
			if renameErr := os.Rename(dir, moved); renameErr != nil {
				t.Fatalf("could not move data dir during reattach: %v", renameErr)
			}
			return errors.New("renderer threw")
		},
	})
	status, err := mgr.Apply(context.Background())
	if err == nil {
		t.Fatal("Apply reported success after a failed reattach with an unreadable data dir")
	}
	if !strings.Contains(err.Error(), "renderer threw") {
		t.Fatalf("reattach failure must be propagated, got %v", err)
	}
	if status.ReattachError == "" {
		t.Fatalf("ReattachError must not be cleared, got %+v", status)
	}
}

func TestHostUIManagerLazyPinsCreatedDataDir(t *testing.T) {
	dataDir := filepath.Join(t.TempDir(), "created-later")
	mgr := NewHostUIManager(HostUIOptions{DataDir: dataDir, CoreVersion: "0.2.22"})
	if err := os.MkdirAll(dataDir, 0o700); err != nil {
		t.Fatal(err)
	}
	status := mgr.Status()
	if status.Source != "embedded" || status.FallbackReason != "" || status.ActiveVersion != webassets.EmbeddedHostUIVersion {
		t.Fatalf("lazy data-dir pin failed: %+v", status)
	}
}

func TestHostUIEmbeddedAssetsExposeVersion(t *testing.T) {
	assets, err := resolveEmbeddedHostUIAssets("")
	if err != nil {
		t.Fatal(err)
	}
	if assets.Version != webassets.EmbeddedHostUIVersion {
		t.Fatalf("embedded version = %q", assets.Version)
	}
	raw, err := json.Marshal(assets)
	if err != nil || !strings.Contains(string(raw), webassets.EmbeddedHostUIVersion) {
		t.Fatalf("embedded version not exposed: %s err=%v", raw, err)
	}
}
