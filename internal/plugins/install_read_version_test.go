package plugins

import (
	"bytes"
	"crypto/sha256"
	"os"
	"path/filepath"
	"testing"
)

func TestReadInstalledVersionAcceptsUTF8BOMWithoutChangingOriginalBytes(t *testing.T) {
	plain := []byte(`{"id":"test.bom-read","version":"1.2.3"}`)
	raw := append(append([]byte(nil), utf8BOM...), plain...)
	dir := t.TempDir()
	manifestPath := filepath.Join(dir, "plugin.json")
	if err := os.WriteFile(manifestPath, raw, 0o600); err != nil {
		t.Fatal(err)
	}
	before := sha256.Sum256(raw)

	version, err := readInstalledVersion(dir)
	if err != nil {
		t.Fatalf("readInstalledVersion with UTF-8 BOM: %v", err)
	}
	if version != "1.2.3" {
		t.Fatalf("version = %q, want 1.2.3", version)
	}
	onDisk, err := os.ReadFile(manifestPath)
	if err != nil {
		t.Fatal(err)
	}
	if after := sha256.Sum256(onDisk); after != before || !bytes.HasPrefix(onDisk, utf8BOM) {
		t.Fatal("readInstalledVersion changed the original manifest bytes or removed the BOM")
	}
}
