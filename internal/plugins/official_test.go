package plugins

import (
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"sort"
	"testing"

	"enhancedkimi/internal/webassets"
)

func TestContentDigestMatchesLegacyAlgorithmAndFiltersRuntimeFiles(t *testing.T) {
	files := map[string][]byte{
		"renderer.js":          []byte("renderer"),
		"plugin.json":          []byte(`{"id":"test.plugin"}`),
		"README.md":            []byte("excluded"),
		"AGENTS.md":            []byte("excluded"),
		"RELEASE_NOTES.md":     []byte("excluded"),
		"renderer.js.map":      []byte("excluded"),
		".DS_Store":            []byte("excluded"),
		"assets/extension.css": []byte("css"),
	}
	names := make([]string, 0, len(files))
	for name := range files {
		names = append(names, name)
	}
	sort.Strings(names)
	digest := sha256.New()
	for _, name := range names {
		switch name {
		case "README.md", "AGENTS.md", "RELEASE_NOTES.md", ".DS_Store", "renderer.js.map":
			continue
		}
		data := files[name]
		fmt.Fprintf(digest, "%s\x00%d\x00", name, len(data))
		digest.Write(data)
	}
	want := hex.EncodeToString(digest.Sum(nil))
	if got := ContentDigest(files); got != want {
		t.Fatalf("ContentDigest = %s, want legacy %s", got, want)
	}
	if got := ContentDigest(files); got != webassets.ContentDigest(map[string][]byte{
		"renderer.js": files["renderer.js"], "plugin.json": files["plugin.json"], "assets/extension.css": files["assets/extension.css"],
	}) {
		t.Fatalf("ContentDigest did not preserve runtime filtering: %s", got)
	}
}
