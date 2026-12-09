package plugins

import "testing"

func TestHostUIEntryValidationPreservesPluginContract(t *testing.T) {
	valid := OfficialHostUIEntry{
		Version:        "0.2.23",
		MinCoreVersion: "0.2.22",
		HostVersions:   []string{"1.*"},
		Archive:        "host-ui-0.2.23.zip",
		ArchiveBytes:   zipLimit,
		ArchiveSHA256:  "0000000000000000000000000000000000000000000000000000000000000000",
		ContentDigest:  "0000000000000000000000000000000000000000000000000000000000000000",
	}
	if err := validateHostUIEntry(&valid); err != nil {
		t.Fatalf("valid entry rejected: %v", err)
	}
	oversized := valid
	oversized.ArchiveBytes = zipLimit + 1
	if err := validateHostUIEntry(&oversized); err == nil {
		t.Fatal("plugin catalog accepted host UI archive above plugin zipLimit")
	}
	badHost := valid
	badHost.HostVersions = []string{"not-a-host-version"}
	if err := validateHostUIEntry(&badHost); err == nil {
		t.Fatal("plugin catalog accepted invalid hostVersions")
	}
}
