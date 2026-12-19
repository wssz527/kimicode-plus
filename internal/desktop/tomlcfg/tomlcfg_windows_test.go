//go:build windows

package tomlcfg

import (
	"bytes"
	"errors"
	"os"
	"path/filepath"
	"sync/atomic"
	"testing"
	"time"

	"golang.org/x/sys/windows"
)

func openConfigTOMLWithoutDeleteShare(t *testing.T, path string) windows.Handle {
	t.Helper()
	pathPtr, err := windows.UTF16PtrFromString(path)
	if err != nil {
		t.Fatal(err)
	}
	handle, err := windows.CreateFile(
		pathPtr,
		windows.GENERIC_READ|windows.GENERIC_WRITE,
		windows.FILE_SHARE_READ|windows.FILE_SHARE_WRITE,
		nil,
		windows.OPEN_EXISTING,
		windows.FILE_ATTRIBUTE_NORMAL,
		0,
	)
	if err != nil {
		t.Fatalf("CreateFile without FILE_SHARE_DELETE: %v", err)
	}
	return handle
}

func TestConfigTOMLWindowsSharingViolationRetries(t *testing.T) {
	resetConfigTOMLTestHooks(t)
	orig := []byte("default_model = \"main/primary\"\n")
	replacement := []byte("default_model = \"changed\"\n")
	thirdParty := append(append([]byte(nil), orig...), []byte("\n[providers.other]\ntype = \"openai\"\n")...)

	setup := func(t *testing.T) (string, string, *os.Root) {
		t.Helper()
		dir := t.TempDir()
		cfgPath := filepath.Join(dir, "config.toml")
		if err := os.WriteFile(cfgPath, orig, 0o600); err != nil {
			t.Fatal(err)
		}
		root, err := OpenSafeKimiHomeRoot(dir)
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { _ = root.Close() })
		return dir, cfgPath, root
	}

	t.Run("checked-write-retries-until-sharing-handle-closes", func(t *testing.T) {
		resetConfigTOMLTestHooks(t)
		dir, cfgPath, root := setup(t)
		handle := openConfigTOMLWithoutDeleteShare(t, cfgPath)
		defer func() {
			if handle != 0 {
				_ = windows.CloseHandle(handle)
			}
		}()
		var attempts atomic.Int32
		TestBeforeConfigTOMLVerifyHook = func() {
			if attempts.Add(1) == 2 {
				_ = windows.CloseHandle(handle)
				handle = 0
			}
		}
		err := WriteSafeConfigTOMLAtomicIfUnchanged(root, orig, replacement)
		if err != nil {
			t.Fatalf("write did not recover after sharing handle closed: %v", err)
		}
		if attempts.Load() < 2 {
			t.Fatalf("rename attempts = %d, want at least 2", attempts.Load())
		}
		got, readErr := os.ReadFile(cfgPath)
		if readErr != nil || !bytes.Equal(got, replacement) {
			t.Fatalf("content mismatch after retry: readErr=%v got=%q", readErr, got)
		}
		assertNoConfigTOMLTempFiles(t, dir)
	})

	t.Run("checked-write-aborts-retry-when-original-bytes-change", func(t *testing.T) {
		resetConfigTOMLTestHooks(t)
		dir, cfgPath, root := setup(t)
		handle := openConfigTOMLWithoutDeleteShare(t, cfgPath)
		defer func() { _ = windows.CloseHandle(handle) }()
		var attempts atomic.Int32
		TestBeforeConfigTOMLVerifyHook = func() {
			if attempts.Add(1) == 2 {
				if err := os.WriteFile(cfgPath, thirdParty, 0o600); err != nil {
					t.Errorf("inject concurrent write during retry: %v", err)
				}
			}
		}
		err := WriteSafeConfigTOMLAtomicIfUnchanged(root, orig, replacement)
		if !errors.Is(err, ErrConfigTOMLChangedConcurrently) {
			t.Fatalf("err = %v, want ErrConfigTOMLChangedConcurrently", err)
		}
		if attempts.Load() < 2 {
			t.Fatalf("rename attempts = %d, want at least 2", attempts.Load())
		}
		got, readErr := os.ReadFile(cfgPath)
		if readErr != nil || !bytes.Equal(got, thirdParty) {
			t.Fatalf("concurrent write during retry was overwritten: readErr=%v got=%q", readErr, got)
		}
		assertNoConfigTOMLTempFiles(t, dir)
	})

	t.Run("unchecked-write-retries-sharing-violation", func(t *testing.T) {
		resetConfigTOMLTestHooks(t)
		dir, cfgPath, root := setup(t)
		handle := openConfigTOMLWithoutDeleteShare(t, cfgPath)
		defer func() {
			if handle != 0 {
				_ = windows.CloseHandle(handle)
			}
		}()
		var attempts atomic.Int32
		TestBeforeConfigTOMLVerifyHook = func() {
			if attempts.Add(1) == 2 {
				_ = windows.CloseHandle(handle)
				handle = 0
			}
		}
		if err := WriteSafeConfigTOMLAtomic(root, replacement); err != nil {
			t.Fatalf("unchecked write did not retry sharing violation: %v", err)
		}
		if attempts.Load() < 2 {
			t.Fatalf("rename attempts = %d, want at least 2", attempts.Load())
		}
		got, readErr := os.ReadFile(cfgPath)
		if readErr != nil || !bytes.Equal(got, replacement) {
			t.Fatalf("content mismatch after retry: readErr=%v got=%q", readErr, got)
		}
		assertNoConfigTOMLTempFiles(t, dir)
	})

	t.Run("unchecked-write-aborts-retry-when-target-changes", func(t *testing.T) {
		resetConfigTOMLTestHooks(t)
		dir, cfgPath, root := setup(t)
		handle := openConfigTOMLWithoutDeleteShare(t, cfgPath)
		defer func() { _ = windows.CloseHandle(handle) }()
		var attempts atomic.Int32
		TestBeforeConfigTOMLVerifyHook = func() {
			if attempts.Add(1) == 2 {
				if err := os.WriteFile(cfgPath, thirdParty, 0o600); err != nil {
					t.Errorf("inject concurrent write during retry: %v", err)
				}
			}
		}
		err := WriteSafeConfigTOMLAtomic(root, replacement)
		if !errors.Is(err, ErrConfigTOMLChangedConcurrently) {
			t.Fatalf("err = %v, want ErrConfigTOMLChangedConcurrently", err)
		}
		if attempts.Load() < 2 {
			t.Fatalf("rename attempts = %d, want at least 2", attempts.Load())
		}
		got, readErr := os.ReadFile(cfgPath)
		if readErr != nil || !bytes.Equal(got, thirdParty) {
			t.Fatalf("concurrent write during retry was overwritten: readErr=%v got=%q", readErr, got)
		}
		assertNoConfigTOMLTempFiles(t, dir)
	})
}

func TestWindowsConfigEntryChangedAtRename(t *testing.T) {
	for _, mode := range []string{"checked", "unchecked", "absent", "same-content", "locked-rollback"} {
		t.Run(mode, func(t *testing.T) {
			resetConfigTOMLTestHooks(t)
			dir := t.TempDir()
			root, err := OpenSafeKimiHomeRoot(dir)
			if err != nil {
				t.Fatal(err)
			}
			defer root.Close()
			original, third := []byte("model = 'old'\n"), []byte("model = 'external'\n")
			if mode == "same-content" {
				third = original
			}
			if mode != "absent" {
				if err := root.WriteFile("config.toml", original, 0600); err != nil {
					t.Fatal(err)
				}
			}
			if err := root.WriteFile("external.tmp", third, 0600); err != nil {
				t.Fatal(err)
			}
			thirdID, err := openFileInfo(filepath.Join(dir, "external.tmp"))
			if err != nil {
				t.Fatal(err)
			}
			TestBeforeConfigTOMLRenameHook = func() {
				TestBeforeConfigTOMLRenameHook = nil
				if err := root.Rename("external.tmp", "config.toml"); err != nil {
					t.Fatal(err)
				}
			}
			if mode == "locked-rollback" {
				TestBeforeSwapBackHook = func() {
					TestBeforeSwapBackHook = nil
					h := openConfigTOMLWithoutDeleteShare(t, filepath.Join(dir, "config.toml"))
					released := make(chan struct{})
					time.AfterFunc(400*time.Millisecond, func() {
						_ = windows.CloseHandle(h)
						close(released)
					})
					t.Cleanup(func() { <-released })
				}
			}
			own := []byte("model = 'own'\n")
			if mode == "checked" || mode == "same-content" {
				err = WriteSafeConfigTOMLAtomicIfUnchanged(root, original, own)
			} else {
				err = WriteSafeConfigTOMLAtomic(root, own)
			}
			if !errors.Is(err, ErrConfigTOMLChangedConcurrently) {
				t.Fatalf("conflict not reported: %v", err)
			}
			got, err := ReadSafeConfigTOML(root)
			if err != nil || !bytes.Equal(got, third) {
				t.Fatalf("concurrent file lost: %q %v", got, err)
			}
			finalID, err := openFileInfo(filepath.Join(dir, "config.toml"))
			if err != nil || !os.SameFile(thirdID, finalID) {
				t.Fatalf("concurrent identity lost: %v", err)
			}
			assertNoConfigTOMLTempFiles(t, dir)
		})
	}
}
