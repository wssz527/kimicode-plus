package webassets

import (
	"archive/zip"
	"bytes"
	"crypto/ed25519"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"os"
	"testing"
)

func TestCompareCoreSemver(t *testing.T) {
	tests := []struct {
		left, right string
		want        int
	}{
		{"0.2.19", "0.2.22", -1},
		{"0.2.22", "0.2.19", 1},
		{"0.2.22", "0.2.22", 0},
		{"0.2.22-rc.1", "0.2.22", -1},
		{"0.2.22-beta.2", "0.2.22-beta.10", -1},
		{"0.2.22+build.1", "0.2.22+build.2", 0},
		{"v0.2.22", "0.2.22", 0},
		{"0.2.22", "invalid", 0},
	}
	for _, tt := range tests {
		got, ok := CompareCoreSemver(tt.left, tt.right)
		if tt.right == "invalid" {
			if ok {
				t.Fatalf("CompareCoreSemver(%q, %q) accepted invalid version", tt.left, tt.right)
			}
			continue
		}
		if !ok || got != tt.want {
			t.Fatalf("CompareCoreSemver(%q, %q) = %d, %v; want %d, true", tt.left, tt.right, got, ok, tt.want)
		}
	}
}

func TestHostUIVersionValidation(t *testing.T) {
	if !IsValidCoreVersion("v0.2.22+build.1") {
		t.Fatal("core version grammar must retain optional v prefix and build metadata")
	}
	for _, value := range []string{" 0.2.22", "0.2.22 ", ""} {
		if IsValidCoreVersion(value) {
			t.Fatalf("IsValidCoreVersion(%q) = true", value)
		}
	}
	for _, value := range []string{"0.2.22", "0.2.23-rc.1"} {
		if !IsValidHostUIVersion(value) {
			t.Fatalf("IsValidHostUIVersion(%q) = false", value)
		}
	}
	for _, value := range []string{"", "v0.2.22", "0.2.22+build.1", "01.2.3", "0.2.22-01", " 0.2.22", "0.2.22 "} {
		if IsValidHostUIVersion(value) {
			t.Fatalf("IsValidHostUIVersion(%q) = true", value)
		}
	}
}

func hostUIReleaseVersionAllowed(version, embedded string) bool {
	if !IsValidHostUIVersion(version) || !IsValidHostUIVersion(embedded) {
		return false
	}
	cmp, ok := CompareCoreSemver(version, embedded)
	return ok && cmp > 0
}

func TestHostUIReleaseVersionGateMatrix(t *testing.T) {
	for _, tc := range []struct {
		version, embedded string
		want              bool
	}{
		{"0.2.19", "0.2.23", false},
		{"0.2.23", "0.2.23", false},
		{"0.2.23-rc.1", "0.2.23", false},
		{"0.2.24-rc.1", "0.2.23", true},
		{"0.2.24", "0.2.23", true},
		{"0.2.24", "0.2.19", true},
		{"0.2.25", "0.2.25", false},
		{"0.2.26", "0.2.26", false},
		{"0.2.27-rc.1", "0.2.26", true},
		{"0.2.27", "0.2.26", true},
		{"invalid", "0.2.23", false},
	} {
		if got := hostUIReleaseVersionAllowed(tc.version, tc.embedded); got != tc.want {
			t.Fatalf("hostUIReleaseVersionAllowed(%q, %q) = %v, want %v", tc.version, tc.embedded, got, tc.want)
		}
	}
}

func TestHostUIReleaseVersionGate(t *testing.T) {
	version := os.Getenv("EKD_HOST_UI_VERSION")
	if version == "" {
		t.Skip("EKD_HOST_UI_VERSION is only set by the host UI release workflow")
	}
	if !hostUIReleaseVersionAllowed(version, EmbeddedHostUIVersion) {
		t.Fatalf("hostUi.version %q must be a valid version strictly greater than embedded Host UI %q", version, EmbeddedHostUIVersion)
	}
}

func TestHostUIReleaseMinCoreGate(t *testing.T) {
	version := os.Getenv("EKD_HOST_UI_MIN_CORE")
	if version == "" {
		t.Skip("EKD_HOST_UI_MIN_CORE is only set by the host UI release workflow")
	}
	if !IsValidCoreVersion(version) {
		t.Fatalf("hostUi.minCoreVersion %q is not a valid core version", version)
	}
	if cmp, ok := CompareCoreSemver(version, MinHostUICoreVersion); !ok || cmp < 0 {
		t.Fatalf("hostUi.minCoreVersion %q must be >= %q: the current Host UI line needs the shared DOM/sidebar host bus", version, MinHostUICoreVersion)
	}
}

func TestVerifyHostUIEntry(t *testing.T) {
	pub, priv, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	entry := OfficialHostUIEntry{
		Version:        "0.2.23",
		MinCoreVersion: "0.2.22",
		Archive:        "host-ui-0.2.23.zip",
		ArchiveBytes:   128,
		ArchiveSHA256:  SHA256([]byte("archive")),
		ContentDigest:  ContentDigest(map[string][]byte{"renderer.js": []byte("renderer")}),
	}
	manifest, err := json.Marshal(map[string]any{"format": PluginManifestFormat, "hostUi": entry})
	if err != nil {
		t.Fatal(err)
	}
	sig := ed25519.Sign(priv, append([]byte(PluginManifestDomain), manifest...))
	raw, err := json.Marshal(SignedPluginManifest{
		Format: PluginManifestFormat, KeyID: "test", Signature: base64.StdEncoding.EncodeToString(sig), Manifest: manifest,
	})
	if err != nil {
		t.Fatal(err)
	}
	keys := map[string]ed25519.PublicKey{"test": pub}
	got, err := VerifyHostUIEntry(raw, keys)
	if err != nil || got.Version != entry.Version {
		t.Fatalf("VerifyHostUIEntry = %+v, %v", got, err)
	}
	if _, err := VerifyHostUIEntry(append(raw, []byte(` {"extra":true}`)...), keys); err == nil {
		t.Fatal("trailing content accepted")
	}
}

func TestExtractHostUIArchive(t *testing.T) {
	files := map[string][]byte{
		"renderer.js":          []byte("renderer"),
		"provider_enhance.js":  []byte("provider"),
		"host/enhancement.js":  []byte("module"),
		"host/enhancement.css": []byte("css"),
	}
	required := []string{"renderer.js", "provider_enhance.js", "host/enhancement.js", "host/enhancement.css"}
	build := func(names []string, symlink bool) []byte {
		var buf bytes.Buffer
		zw := zip.NewWriter(&buf)
		for _, name := range names {
			hdr := &zip.FileHeader{Name: name, Method: zip.Deflate}
			if symlink && name == "renderer.js" {
				hdr.SetMode(os.ModeSymlink | 0o777)
			}
			w, err := zw.CreateHeader(hdr)
			if err != nil {
				t.Fatal(err)
			}
			if _, err := w.Write(files[name]); err != nil {
				t.Fatal(err)
			}
		}
		if err := zw.Close(); err != nil {
			t.Fatal(err)
		}
		return buf.Bytes()
	}
	all := []string{"renderer.js", "provider_enhance.js", "host/enhancement.js", "host/enhancement.css"}
	got, err := ExtractHostUIArchive(build(all, false), required, ContentDigest(files))
	if err != nil || ContentDigest(got) != ContentDigest(files) {
		t.Fatalf("valid archive rejected: %v", err)
	}
	for _, tc := range []struct {
		name    string
		names   []string
		symlink bool
	}{
		{"traversal", []string{"../renderer.js", "provider_enhance.js", "host/enhancement.js", "host/enhancement.css"}, false},
		{"symlink", all, true},
		{"missing", all[:3], false},
		{"extra", append(append([]string(nil), all...), "extra.txt"), false},
		{"duplicate", append(append([]string(nil), all...), "renderer.js"), false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			if _, err := ExtractHostUIArchive(build(tc.names, tc.symlink), required, ContentDigest(files)); err == nil {
				t.Fatal("invalid archive accepted")
			}
		})
	}
}
