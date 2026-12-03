package plugins

// BundledPlugins used to return the plugin set embedded in the binary. The core
// no longer embeds any plugin: official plugins install on demand from the
// signed `plugins-latest` catalog, so the embedded set is permanently empty and
// the release-restore path never fires. The signature stays so existing callers
// and tests keep compiling.
func BundledPlugins() (map[string]map[string][]byte, error) {
	return map[string]map[string][]byte{}, nil
}
