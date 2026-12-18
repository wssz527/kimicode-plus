package hostui

import (
	"testing"

	"enhancedkimi/internal/webassets"
)

func TestResolveEmbeddedAndVersionComparison(t *testing.T) {
	SetEmbeddedSources(EmbeddedSources{
		BootstrapJS: "/* bootstrap */",
		ProviderJS:  "/* provider */",
		RendererJS:  "/* renderer */",
	})

	assets, err := ResolveEmbeddedAssets("")
	if err != nil {
		t.Fatalf("ResolveEmbeddedAssets: %v", err)
	}
	if assets.Source != "embedded" || assets.Version != webassets.EmbeddedHostUIVersion || assets.BundleHash == "" {
		t.Fatalf("unexpected embedded assets: %+v", assets)
	}
	if !CompareVersionNewer("9.9.9", webassets.EmbeddedHostUIVersion) {
		t.Fatalf("expected 9.9.9 > %s", webassets.EmbeddedHostUIVersion)
	}
	if CompareVersionNewer(webassets.EmbeddedHostUIVersion, webassets.EmbeddedHostUIVersion) {
		t.Fatalf("equal version must not compare newer")
	}
	if !CoreCompatible("0.2.30", "0.2.28") || CoreCompatible("0.2.27", "0.2.28") {
		t.Fatalf("unexpected CoreCompatible result")
	}
}
