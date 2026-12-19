//go:build windows

package plugins

import (
	"os"
	"path/filepath"
	"testing"
	"time"

	"golang.org/x/sys/windows"
)

func holdFileWithoutDeleteShare(t *testing.T, path string) <-chan error {
	t.Helper()
	name, err := windows.UTF16PtrFromString(path)
	if err != nil {
		t.Fatal(err)
	}
	handle, err := windows.CreateFile(name, windows.GENERIC_READ,
		windows.FILE_SHARE_READ|windows.FILE_SHARE_WRITE, nil, windows.OPEN_EXISTING,
		windows.FILE_ATTRIBUTE_NORMAL, 0)
	if err != nil {
		t.Fatal(err)
	}
	released := make(chan error, 1)
	time.AfterFunc(500*time.Millisecond, func() {
		released <- windows.CloseHandle(handle)
	})
	return released
}

func TestBlobAtomicWritesWaitForExistingReader(t *testing.T) {
	dir := t.TempDir()
	root, err := os.OpenRoot(dir)
	if err != nil {
		t.Fatal(err)
	}
	defer root.Close()

	id := "0123456789abcdef"
	if err := writeBlobIndexAtomicLocked(root, pluginBlobIndex{}); err != nil {
		t.Fatal(err)
	}
	if err := writeBlobFileAtomicLocked(root, id, []byte("old")); err != nil {
		t.Fatal(err)
	}

	releaseIndex := holdFileWithoutDeleteShare(t, filepath.Join(dir, "index.json"))
	nextIndex := pluginBlobIndex{Items: []PluginBlobMeta{{ID: id, Name: "new.bin"}}}
	if err := writeBlobIndexAtomicLocked(root, nextIndex); err != nil {
		t.Fatalf("replace locked index: %v", err)
	}
	if err := <-releaseIndex; err != nil {
		t.Fatal(err)
	}
	gotIndex, err := readBlobIndexLocked(root)
	if err != nil {
		t.Fatal(err)
	}
	if len(gotIndex.Items) != 1 || gotIndex.Items[0].ID != id {
		t.Fatalf("index after replacement = %+v", gotIndex)
	}

	releaseBlob := holdFileWithoutDeleteShare(t, filepath.Join(dir, id+".bin"))
	if err := writeBlobFileAtomicLocked(root, id, []byte("updated")); err != nil {
		t.Fatalf("replace locked blob: %v", err)
	}
	if err := <-releaseBlob; err != nil {
		t.Fatal(err)
	}
	gotData, err := root.ReadFile(id + ".bin")
	if err != nil {
		t.Fatal(err)
	}
	if string(gotData) != "updated" {
		t.Fatalf("blob after replacement = %q, want updated", gotData)
	}
}
