package pluginpackage

import (
	"archive/zip"
	"bytes"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

type testArchiveEntry struct {
	name string
	data []byte
	mode os.FileMode
}

func testArchiveBytes(t *testing.T, entries ...testArchiveEntry) []byte {
	t.Helper()
	var buffer bytes.Buffer
	writer := zip.NewWriter(&buffer)
	for _, entry := range entries {
		mode := entry.mode
		if mode == 0 {
			mode = 0o644
		}
		header := &zip.FileHeader{Name: entry.name, Method: zip.Deflate}
		header.SetMode(mode)
		part, err := writer.CreateHeader(header)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := part.Write(entry.data); err != nil {
			t.Fatal(err)
		}
	}
	if err := writer.Close(); err != nil {
		t.Fatal(err)
	}
	return buffer.Bytes()
}

func TestUnpackZipNormalizesAcceptedPaths(t *testing.T) {
	archive := testArchiveBytes(t,
		testArchiveEntry{name: "nested/", mode: os.ModeDir | 0o755},
		testArchiveEntry{name: "./plugin.json", data: []byte(`{"id":"test.example"}`)},
		testArchiveEntry{name: `nested\file.txt`, data: []byte("content")},
	)
	files, err := UnpackZip(archive)
	if err != nil {
		t.Fatal(err)
	}
	if len(files) != 2 || string(files["plugin.json"]) != `{"id":"test.example"}` || string(files["nested/file.txt"]) != "content" {
		t.Fatalf("unexpected files: %#v", files)
	}
}

func TestUnpackZipRejectsUnsafePaths(t *testing.T) {
	for _, name := range []string{
		"../escape.txt",
		"nested/../../escape.txt",
		"/absolute.txt",
		`\absolute.txt`,
		`nested\..\..\escape.txt`,
		"bad..name.txt",
		"C:/absolute.txt",
		"nul\x00name.txt",
		".",
	} {
		t.Run(name, func(t *testing.T) {
			_, err := UnpackZip(testArchiveBytes(t, testArchiveEntry{name: name, data: []byte("bad")}))
			if err == nil || !strings.Contains(err.Error(), "escapes archive") {
				t.Fatalf("expected path rejection for %q, got %v", name, err)
			}
		})
	}
}

func TestUnpackZipRejectsDuplicates(t *testing.T) {
	for _, test := range []struct {
		name    string
		entries []testArchiveEntry
	}{
		{
			name: "exact",
			entries: []testArchiveEntry{
				{name: "plugin.json", data: []byte("one")},
				{name: "plugin.json", data: []byte("two")},
			},
		},
		{
			name: "normalized",
			entries: []testArchiveEntry{
				{name: "nested/file.txt", data: []byte("one")},
				{name: `nested\file.txt`, data: []byte("two")},
			},
		},
		{
			name: "directories",
			entries: []testArchiveEntry{
				{name: "nested/", mode: os.ModeDir | 0o755},
				{name: "nested/", mode: os.ModeDir | 0o755},
			},
		},
		{
			name: "case-insensitive",
			entries: []testArchiveEntry{
				{name: "nested/File.txt", data: []byte("one")},
				{name: "nested/file.txt", data: []byte("two")},
			},
		},
	} {
		t.Run(test.name, func(t *testing.T) {
			_, err := UnpackZip(testArchiveBytes(t, test.entries...))
			if err == nil || !strings.Contains(err.Error(), "duplicate") {
				t.Fatalf("expected duplicate rejection, got %v", err)
			}
		})
	}
}

func TestUnpackZipRejectsSymlinks(t *testing.T) {
	archive := testArchiveBytes(t, testArchiveEntry{
		name: "link",
		data: []byte("plugin.json"),
		mode: os.ModeSymlink | 0o777,
	})
	if _, err := UnpackZip(archive); err == nil || !strings.Contains(err.Error(), "symlink") {
		t.Fatalf("expected symlink rejection, got %v", err)
	}
}

func TestUnpackZipEnforcesArchiveAndExtractionLimits(t *testing.T) {
	t.Run("archive bytes", func(t *testing.T) {
		_, err := UnpackZip(make([]byte, MaxArchiveBytes+1))
		if err == nil || !strings.Contains(err.Error(), "exceeds") {
			t.Fatalf("expected archive size rejection, got %v", err)
		}
	})
	t.Run("entry count", func(t *testing.T) {
		entries := make([]testArchiveEntry, MaxArchiveEntries+1)
		for i := range entries {
			entries[i] = testArchiveEntry{name: "file-" + string(rune('a'+i)), data: []byte("x")}
		}
		if _, err := UnpackZip(testArchiveBytes(t, entries...)); err == nil || !strings.Contains(err.Error(), "entries") {
			t.Fatalf("expected entry count rejection, got %v", err)
		}
	})
	t.Run("single file exact limit", func(t *testing.T) {
		data := make([]byte, MaxArchiveFileBytes)
		files, err := UnpackZip(testArchiveBytes(t, testArchiveEntry{name: "large.bin", data: data}))
		if err != nil {
			t.Fatal(err)
		}
		if int64(len(files["large.bin"])) != MaxArchiveFileBytes {
			t.Fatalf("got %d bytes, want %d", len(files["large.bin"]), MaxArchiveFileBytes)
		}
	})
	t.Run("single file over limit", func(t *testing.T) {
		archive := testArchiveBytes(t, testArchiveEntry{
			name: "large.bin",
			data: make([]byte, MaxArchiveFileBytes+1),
		})
		if _, err := UnpackZip(archive); err == nil || !strings.Contains(err.Error(), "limit") {
			t.Fatalf("expected file size rejection, got %v", err)
		}
	})
	t.Run("total extracted", func(t *testing.T) {
		entries := make([]testArchiveEntry, 5)
		data := make([]byte, MaxArchiveFileBytes)
		for i := range entries {
			entries[i] = testArchiveEntry{name: "part-" + string(rune('a'+i)), data: data}
		}
		if _, err := UnpackZip(testArchiveBytes(t, entries...)); err == nil || !strings.Contains(err.Error(), "expands beyond") {
			t.Fatalf("expected extracted size rejection, got %v", err)
		}
	})
}

func TestReadArchiveFileIsBounded(t *testing.T) {
	dir := t.TempDir()
	valid := filepath.Join(dir, "valid.zip")
	if err := os.WriteFile(valid, []byte("archive"), 0o600); err != nil {
		t.Fatal(err)
	}
	data, err := ReadArchiveFile(valid)
	if err != nil || string(data) != "archive" {
		t.Fatalf("ReadArchiveFile valid = %q, %v", data, err)
	}

	oversized := filepath.Join(dir, "oversized.zip")
	if err := os.WriteFile(oversized, nil, 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.Truncate(oversized, MaxArchiveBytes+1); err != nil {
		t.Fatal(err)
	}
	if _, err := ReadArchiveFile(oversized); err == nil || !strings.Contains(err.Error(), "exceeds") {
		t.Fatalf("expected bounded read rejection, got %v", err)
	}
}
