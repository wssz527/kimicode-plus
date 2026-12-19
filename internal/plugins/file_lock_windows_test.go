//go:build windows

package plugins

import (
	"os"
	"path/filepath"
	"testing"
	"time"

	"golang.org/x/sys/windows"
)

type windowsExclusiveHandle struct {
	handle windows.Handle
}

func openWindowsNoDeleteHandle(t *testing.T, path string) *windowsExclusiveHandle {
	t.Helper()
	pathPtr, err := windows.UTF16PtrFromString(path)
	if err != nil {
		t.Fatal(err)
	}
	handle, err := windows.CreateFile(
		pathPtr,
		windows.GENERIC_READ,
		windows.FILE_SHARE_READ|windows.FILE_SHARE_WRITE,
		nil,
		windows.OPEN_EXISTING,
		windows.FILE_FLAG_BACKUP_SEMANTICS,
		0,
	)
	if err != nil {
		t.Fatalf("open %q without FILE_SHARE_DELETE: %v", path, err)
	}
	wrapped := &windowsExclusiveHandle{handle: handle}
	t.Cleanup(wrapped.close)
	return wrapped
}

func (h *windowsExclusiveHandle) close() {
	if h.handle != 0 {
		_ = windows.CloseHandle(h.handle)
		h.handle = 0
	}
}

func runWithTransientWindowsLock(t *testing.T, handle *windowsExclusiveHandle, action func() error) {
	t.Helper()
	done := make(chan error, 1)
	started := time.Now()
	go func() { done <- action() }()
	time.Sleep(600 * time.Millisecond)
	handle.close()
	select {
	case err := <-done:
		if err != nil {
			t.Fatalf("operation did not recover after transient lock release: %v", err)
		}
		if elapsed := time.Since(started); elapsed < 450*time.Millisecond {
			t.Fatalf("operation bypassed the retry window and completed in %s", elapsed)
		}
	case <-time.After(7 * time.Second):
		t.Fatal("operation stayed blocked after the transient lock was released")
	}
}

func TestWindowsRetryFileOperationsHandleUnicodePathsWithSpaces(t *testing.T) {
	root := filepath.Join(t.TempDir(), "插件 更新 数据")
	target := filepath.Join(root, "旧版 插件 目录")
	backup := target + ".previous"
	if err := os.MkdirAll(target, 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(target, "plugin.json"), []byte(`{"id":"test.windows-lock"}`), 0o600); err != nil {
		t.Fatal(err)
	}

	handle := openWindowsNoDeleteHandle(t, target)
	runWithTransientWindowsLock(t, handle, func() error {
		return renamePluginDir(target, backup)
	})
	if _, err := os.Stat(target); !os.IsNotExist(err) {
		t.Fatalf("source directory still exists after rename: %v", err)
	}
	if _, err := os.Stat(backup); err != nil {
		t.Fatalf("backup directory missing after rename: %v", err)
	}

	handle = openWindowsNoDeleteHandle(t, backup)
	runWithTransientWindowsLock(t, handle, func() error {
		return removePluginDir(backup)
	})
	if _, err := os.Stat(backup); !os.IsNotExist(err) {
		t.Fatalf("locked backup directory was not removed after lock release: %v", err)
	}

	if err := os.MkdirAll(target, 0o700); err != nil {
		t.Fatal(err)
	}
	txPath := updateTxPath(target)
	if err := os.WriteFile(txPath, []byte(`{"phase":"committed"}`), 0o600); err != nil {
		t.Fatal(err)
	}
	fileHandle, err := windows.CreateFile(
		func() *uint16 {
			ptr, convErr := windows.UTF16PtrFromString(txPath)
			if convErr != nil {
				t.Fatal(convErr)
			}
			return ptr
		}(),
		windows.GENERIC_READ|windows.GENERIC_WRITE,
		windows.FILE_SHARE_READ|windows.FILE_SHARE_WRITE,
		nil,
		windows.OPEN_EXISTING,
		windows.FILE_ATTRIBUTE_NORMAL,
		0,
	)
	if err != nil {
		t.Fatalf("open transaction file without FILE_SHARE_DELETE: %v", err)
	}
	wrapped := &windowsExclusiveHandle{handle: fileHandle}
	t.Cleanup(wrapped.close)
	runWithTransientWindowsLock(t, wrapped, func() error {
		return removeUpdateTx(target)
	})
	if _, err := os.Stat(txPath); !os.IsNotExist(err) {
		t.Fatalf("locked transaction file was not removed after lock release: %v", err)
	}
}
