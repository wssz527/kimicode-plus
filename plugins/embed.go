package plugins

// No plugin source is embedded in the core binary any more. Official plugins
// install on demand from the signed `plugins-latest` catalog; the metadata they
// present offline lives in OfficialCatalog (catalog.go).
