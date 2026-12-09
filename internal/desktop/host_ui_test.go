package desktop

import (
	"archive/zip"
	"bytes"
	"context"
	"crypto/ed25519"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"

	"enhancedkimi/internal/webassets"
)

func buildTestHostUIArchive(t *testing.T, files map[string][]byte) ([]byte, string, string) {
	t.Helper()
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	for name, data := range files {
		w, err := zw.Create(name)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := w.Write(data); err != nil {
			t.Fatal(err)
		}
	}
	if err := zw.Close(); err != nil {
		t.Fatal(err)
	}
	archive := buf.Bytes()
	sum := sha256.Sum256(archive)
	return archive, hex.EncodeToString(sum[:]), HostUIContentDigest(files)
}

func signTestHostUIManifest(t *testing.T, priv ed25519.PrivateKey, keyID string, entry HostUIEntry) []byte {
	t.Helper()
	payload, err := json.Marshal(map[string]any{
		"format":  hostUIManifestFormat,
		"plugins": []any{},
		"hostUi":  entry,
	})
	if err != nil {
		t.Fatal(err)
	}
	msg := append([]byte(hostUIManifestDomain), payload...)
	sig := ed25519.Sign(priv, msg)
	env, err := json.Marshal(map[string]any{
		"format":    hostUIManifestFormat,
		"keyId":     keyID,
		"signature": base64.StdEncoding.EncodeToString(sig),
		"manifest":  json.RawMessage(payload),
	})
	if err != nil {
		t.Fatal(err)
	}
	return env
}

func hostUITestEntry(version, minCore string, archive []byte, archiveSHA, contentDigest string) HostUIEntry {
	return HostUIEntry{
		Version: version, MinCoreVersion: minCore, Archive: "host-ui-" + version + ".zip",
		ArchiveBytes: int64(len(archive)), ArchiveSHA256: archiveSHA, ContentDigest: contentDigest,
	}
}

func TestHostUIManagerCheckApplyResolveAndReset(t *testing.T) {
	pub, priv, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	keys := map[string]ed25519.PublicKey{"test-key": pub}
	prevKeys := DefaultHostUIKeys()
	SetDefaultHostUIKeys(keys)
	t.Cleanup(func() { SetDefaultHostUIKeys(prevKeys) })

	files := map[string][]byte{
		"renderer.js":          []byte("function installNativeRenderer(){ return {status:'installed', marker:'hot-ui-v1'}; }"),
		"provider_enhance.js":  []byte("function createProviderEnhance(){ return {marker:'hot-provider-v1'}; }"),
		"host/enhancement.js":  []byte("export const marker = 'hot-module-v1';"),
		"host/enhancement.css": []byte(".ekdp-hot { color: red; }"),
	}
	archive, archiveSHA, contentDigest := buildTestHostUIArchive(t, files)
	entry := hostUITestEntry("0.2.24", "0.2.14", archive, archiveSHA, contentDigest)
	entry.ReleaseNotes = "DOM probe hotfix"
	manifestBytes := signTestHostUIManifest(t, priv, "test-key", entry)

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/download/plugins-latest/plugins-manifest.json":
			_, _ = w.Write(manifestBytes)
		case "/download/plugins-latest/" + entry.Archive:
			_, _ = w.Write(archive)
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	dataDir := t.TempDir()
	embeddedHash := injectBundleHashFor(dataDir, "0.2.15")

	var applied atomic.Int32
	mgr := NewHostUIManager(HostUIOptions{
		DataDir:           dataDir,
		CoreVersion:       "0.2.15",
		ReleaseBaseURL:    srv.URL,
		AllowInsecureHTTP: true,
		OfficialKeys:      keys,
		OnApplied: func(context.Context) {
			applied.Add(1)
		},
	})

	status, err := mgr.Check(context.Background())
	if err != nil {
		t.Fatalf("Check failed: %v", err)
	}
	if status.Source != "embedded" || !status.UpdateAvailable || status.LatestVersion != entry.Version || !status.CoreCompatible || status.ActiveVersion != webassets.EmbeddedHostUIVersion {
		t.Fatalf("unexpected pre-apply status: %+v", status)
	}

	status, err = mgr.Apply(context.Background())
	if err != nil {
		t.Fatalf("Apply failed: %v", err)
	}
	if status.Source != "hot-update" || status.ActiveVersion != entry.Version || status.UpdateAvailable {
		t.Fatalf("unexpected post-apply status: %+v", status)
	}
	if applied.Load() != 1 {
		t.Fatalf("expected OnApplied callback once, got %d", applied.Load())
	}

	resolved, err := ResolveHostUIAssets(dataDir, "0.2.15", keys)
	if err != nil {
		t.Fatalf("ResolveHostUIAssets failed: %v", err)
	}
	if resolved.Source != "hot-update" || !strings.Contains(resolved.RendererBundle, "hot-ui-v1") || !strings.Contains(resolved.ModuleJS, "hot-module-v1") {
		t.Fatalf("resolved assets did not serve hot-update bundle: %+v", resolved)
	}
	hotHash := injectBundleHashFor(dataDir, "0.2.15")
	if hotHash == embeddedHash {
		t.Fatal("injectBundleHashFor did not change after activating external host-ui bundle")
	}

	// Tampering with an active file must immediately fall back to embedded assets.
	if err := os.WriteFile(filepath.Join(dataDir, "host-ui", "active", "files", "renderer.js"), []byte("tampered"), 0o600); err != nil {
		t.Fatal(err)
	}
	tampered, err := ResolveHostUIAssets(dataDir, "0.2.15", keys)
	if err != nil {
		t.Fatalf("tampered fallback returned error: %v", err)
	}
	if tampered.Source != "embedded" || tampered.FallbackReason == "" {
		t.Fatalf("expected fallback to embedded on tamper, got source=%s reason=%q", tampered.Source, tampered.FallbackReason)
	}

	// Reset removes active external bundle and restores clean embedded status.
	resetStatus, err := mgr.Reset(context.Background())
	if err != nil {
		t.Fatalf("Reset failed: %v", err)
	}
	if resetStatus.Source != "embedded" || resetStatus.FallbackReason != "" || resetStatus.ActiveVersion != webassets.EmbeddedHostUIVersion {
		t.Fatalf("unexpected post-reset status: %+v", resetStatus)
	}
	if applied.Load() != 2 {
		t.Fatalf("expected OnApplied callback on Reset, got %d", applied.Load())
	}
}

func TestHostUIManagerRejectsBadSignatureAndMinCoreMismatch(t *testing.T) {
	pub, priv, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	_, wrongPriv, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	keys := map[string]ed25519.PublicKey{"test-key": pub}
	files := map[string][]byte{
		"renderer.js":          []byte("function installNativeRenderer(){ return {status:'installed'}; }"),
		"provider_enhance.js":  []byte("function createProviderEnhance(){ return {}; }"),
		"host/enhancement.js":  []byte("export const ok = true;"),
		"host/enhancement.css": []byte("body{}"),
	}
	archive, archiveSHA, contentDigest := buildTestHostUIArchive(t, files)

	t.Run("bad signature rejected", func(t *testing.T) {
		entry := hostUITestEntry("0.2.24", "0.2.14", archive, archiveSHA, contentDigest)
		badManifest := signTestHostUIManifest(t, wrongPriv, "test-key", entry)
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			_, _ = w.Write(badManifest)
		}))
		defer srv.Close()

		mgr := NewHostUIManager(HostUIOptions{
			DataDir:           t.TempDir(),
			CoreVersion:       "0.2.15",
			ReleaseBaseURL:    srv.URL,
			AllowInsecureHTTP: true,
			OfficialKeys:      keys,
		})
		if _, err := mgr.Check(context.Background()); err == nil {
			t.Fatal("expected signature verification failure")
		}
	})

	t.Run("incompatible minCoreVersion rejected and falls back", func(t *testing.T) {
		entry := HostUIEntry{
			Version:        "0.3.0",
			MinCoreVersion: "0.3.0",
			Archive:        "host-ui-0.3.0.zip",
			ArchiveBytes:   int64(len(archive)),
			ArchiveSHA256:  archiveSHA,
			ContentDigest:  contentDigest,
		}
		manifest := signTestHostUIManifest(t, priv, "test-key", entry)
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			switch r.URL.Path {
			case "/download/plugins-latest/plugins-manifest.json":
				_, _ = w.Write(manifest)
			case "/download/plugins-latest/" + entry.Archive:
				_, _ = w.Write(archive)
			default:
				http.NotFound(w, r)
			}
		}))
		defer srv.Close()

		dataDir := t.TempDir()
		mgr := NewHostUIManager(HostUIOptions{
			DataDir:           dataDir,
			CoreVersion:       "0.2.15",
			ReleaseBaseURL:    srv.URL,
			AllowInsecureHTTP: true,
			OfficialKeys:      keys,
		})
		status, err := mgr.Check(context.Background())
		if err != nil {
			t.Fatalf("Check failed: %v", err)
		}
		if status.CoreCompatible || status.UpdateAvailable {
			t.Fatalf("incompatible bundle should not be marked updateAvailable: %+v", status)
		}
		if _, err := mgr.Apply(context.Background()); err == nil {
			t.Fatal("Apply should fail when CoreVersion < MinCoreVersion")
		}
	})
}

func TestHostUIManagerDualSourceMirrorFallback(t *testing.T) {
	pub, priv, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	keys := map[string]ed25519.PublicKey{"test-key": pub}
	files := map[string][]byte{
		"renderer.js":          []byte("function installNativeRenderer(){ return {status:'installed'}; }"),
		"provider_enhance.js":  []byte("function createProviderEnhance(){ return {}; }"),
		"host/enhancement.js":  []byte("export const fallback = true;"),
		"host/enhancement.css": []byte("body{}"),
	}
	archive, archiveSHA, contentDigest := buildTestHostUIArchive(t, files)
	entry := hostUITestEntry("0.2.24", "0.2.14", archive, archiveSHA, contentDigest)
	manifest := signTestHostUIManifest(t, priv, "test-key", entry)

	brokenMirror := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusServiceUnavailable)
	}))
	defer brokenMirror.Close()

	fallbackPrimary := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/download/plugins-latest/plugins-manifest.json":
			_, _ = w.Write(manifest)
		case "/download/plugins-latest/" + entry.Archive:
			_, _ = w.Write(archive)
		default:
			http.NotFound(w, r)
		}
	}))
	defer fallbackPrimary.Close()

	mgr := NewHostUIManager(HostUIOptions{
		DataDir:              t.TempDir(),
		CoreVersion:          "0.2.15",
		MirrorReleaseBaseURL: brokenMirror.URL,
		ReleaseBaseURL:       fallbackPrimary.URL,
		AllowInsecureHTTP:    true,
		OfficialKeys:         keys,
	})
	status, err := mgr.Apply(context.Background())
	if err != nil {
		t.Fatalf("Apply with fallback failed: %v", err)
	}
	if status.Source != "hot-update" || status.CheckSource != fallbackPrimary.URL {
		t.Fatalf("expected fallback primary to succeed, got %+v", status)
	}
}
