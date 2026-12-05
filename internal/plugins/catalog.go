package plugins

// OfficialCatalogEntry is the offline guidance metadata for one official
// plugin. It carries no archive metadata: digests only become trustworthy
// through the signed online catalog or the compiled digest sets, so this entry
// exists to let the page offer on-demand first installs before any network
// check succeeds.
type OfficialCatalogEntry struct {
	ID               string   `json:"id"`
	Name             string   `json:"name"`
	Description      string   `json:"description,omitempty"`
	Version          string   `json:"version"`
	APIVersion       int      `json:"apiVersion,omitempty"`
	MinCoreVersion   string   `json:"minCoreVersion,omitempty"`
	HostVersions     []string `json:"hostVersions,omitempty"`
	Capabilities     []string `json:"capabilities,omitempty"`
	Category         string   `json:"category,omitempty"`
	EntryHint        string   `json:"entryHint,omitempty"`
	DefaultInstalled bool     `json:"defaultInstalled,omitempty"`
	Recommended      bool     `json:"recommended,omitempty"`
}
