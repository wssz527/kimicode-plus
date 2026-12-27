package desktop

import (
	"context"
	"crypto/ed25519"
	"fmt"
	"os"

	"enhancedkimi/internal/desktop/hostui"
	"enhancedkimi/internal/webassets"
)

func init() {
	hostui.SetEmbeddedSources(hostui.EmbeddedSources{
		BootstrapJS: bootstrapSource,
		ProviderJS:  providerEnhanceSource,
		RendererJS:  rendererSource,
	})
	hostui.SetAttachProbe(ReadAttachState, corePID)
}

const (
	hostUIManifestFormat    = hostui.ManifestFormat
	hostUIManifestDomain    = hostui.ManifestDomain
	hostUIManifestAssetName = hostui.ManifestAssetName
)

type (
	HostUIEntry   = hostui.Entry
	HostUIAssets  = hostui.Assets
	HostUIStatus  = hostui.Status
	HostUIOptions = hostui.Options
	HostUIManager = hostui.Manager
)

func NewHostUIManager(opts HostUIOptions) *HostUIManager {
	return hostui.NewManager(opts)
}

func SetDefaultHostUIKeys(keys map[string]ed25519.PublicKey) {
	hostui.SetDefaultKeys(keys)
}

func DefaultHostUIKeys() map[string]ed25519.PublicKey {
	return hostui.DefaultKeys()
}

func checkHostUIAttachVersion(coreVersion string) error {
	if !hostui.CoreCompatible(coreVersion, webassets.MinHostUICoreVersion) {
		return fmt.Errorf("当前界面需要 %s 或更高版本的增强核心，请先更新并重启核心", webassets.MinHostUICoreVersion)
	}
	return nil
}

func ResolveHostUIAssets(dataDir, coreVersion string, keys map[string]ed25519.PublicKey) (HostUIAssets, error) {
	return hostui.ResolveAssets(dataDir, coreVersion, keys)
}

func QuarantineFailedHostUIBundle(dataDir, failedDigest, reason string) error {
	return hostui.QuarantineFailedBundle(dataDir, failedDigest, reason)
}

func HostUIContentDigest(files map[string][]byte) string {
	return hostui.ContentDigest(files)
}

func buildRendererBundle(providerJS, rendererJS string) string {
	return hostui.BuildRendererBundle(providerJS, rendererJS)
}

func hostUIManifestSHA256(raw []byte) string {
	return hostui.ManifestSHA256(raw)
}

func resolveEmbeddedHostUIAssets(fallbackReason string) (HostUIAssets, error) {
	return hostui.ResolveEmbeddedAssets(fallbackReason)
}

func removeStaleHostUIBundle(hostRoot *os.Root, name string, rawManifest []byte, contentDigest string) error {
	return hostui.RemoveStaleBundle(hostRoot, name, rawManifest, contentDigest)
}

func injectBundleHashFor(dataDir, coreVersion string) string {
	return hostui.InjectBundleHashFor(dataDir, coreVersion)
}

func hostUICoreCompatible(coreVersion, minCoreVersion string) bool {
	return hostui.CoreCompatible(coreVersion, minCoreVersion)
}

func compareHostUISemver(left, right string) (int, bool) {
	return hostui.CompareSemver(left, right)
}

func compareHostUIVersionNewer(candidate, current string) bool {
	return hostui.CompareVersionNewer(candidate, current)
}

func isHostUIRollbackReattach(ctx context.Context) bool {
	return hostui.IsRollbackReattach(ctx)
}

func isHostUIApplyReattach(ctx context.Context) bool {
	return hostui.IsApplyReattach(ctx)
}

func hostUIEvalContext(parent context.Context, isHotUpdate bool) (context.Context, context.CancelFunc) {
	return hostui.EvalContext(parent, isHotUpdate)
}

func hostUIFallbackContext(parent context.Context) (context.Context, context.CancelFunc) {
	return hostui.FallbackContext(parent)
}

func extractVerifiedHostUIZip(archive []byte, expectedDigest string) (map[string][]byte, error) {
	return hostui.ExtractVerifiedZip(archive, expectedDigest)
}
