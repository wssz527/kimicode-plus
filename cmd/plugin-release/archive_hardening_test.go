package main

import (
	"archive/zip"
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"enhancedkimi/internal/pluginpackage"
)

func TestVerifyCatalogArchiveRejectsOversizedFile(t *testing.T) {
	dir := t.TempDir()
	archive := filepath.Join(dir, "oversized.zip")
	if err := os.WriteFile(archive, nil, 0o600); err != nil {
		t.Fatal(err)
	}
	oversized := pluginpackage.MaxArchiveBytes + 1
	if err := os.Truncate(archive, oversized); err != nil {
		t.Fatal(err)
	}
	digest := strings.Repeat("0", 64)
	if _, err := verifyCatalogArchive(dir, "oversized.zip", oversized, digest, digest); err == nil || !strings.Contains(err.Error(), "exceeds") {
		t.Fatalf("expected oversized archive rejection, got %v", err)
	}
	if _, err := unpackZipBytes(make([]byte, oversized)); err == nil || !strings.Contains(err.Error(), "exceeds") {
		t.Fatalf("expected unpacked archive size rejection, got %v", err)
	}
}

func TestCatalogArchiveVerificationRejectsDuplicateEntries(t *testing.T) {
	var buffer bytes.Buffer
	writer := zip.NewWriter(&buffer)
	for _, data := range [][]byte{[]byte("one"), []byte("two")} {
		header := &zip.FileHeader{Name: "plugin.json", Method: zip.Deflate}
		header.SetMode(0o644)
		part, err := writer.CreateHeader(header)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := part.Write(data); err != nil {
			t.Fatal(err)
		}
	}
	if err := writer.Close(); err != nil {
		t.Fatal(err)
	}
	archive := buffer.Bytes()

	if _, err := unpackZipBytes(archive); err == nil || !strings.Contains(err.Error(), "duplicate") {
		t.Fatalf("expected unpack duplicate rejection, got %v", err)
	}

	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "duplicate.zip"), archive, 0o600); err != nil {
		t.Fatal(err)
	}
	sum := sha256.Sum256(archive)
	digest := strings.Repeat("0", 64)
	if _, err := verifyCatalogArchive(dir, "duplicate.zip", int64(len(archive)), hex.EncodeToString(sum[:]), digest); err == nil || !strings.Contains(err.Error(), "duplicate") {
		t.Fatalf("expected verify duplicate rejection, got %v", err)
	}
}
