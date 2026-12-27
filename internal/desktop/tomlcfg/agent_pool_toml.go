package tomlcfg

import (
	"bytes"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"unicode/utf8"

	"enhancedkimi/internal/platform"

	"github.com/gofrs/flock"
)

var (
	ErrConfigTOMLChangedConcurrently = errors.New("官方配置文件在写入前已被并发修改")
	ErrAtomicSwapUnsupported         = errors.New("filesystem does not support atomic directory entry swap")
	// AtomicSwapFn defaults to the OS atomic directory-entry swap primitive and
	// can be overridden in tests to exercise the non-swap fallback path.
	AtomicSwapFn = AtomicSwapInDir
	// TestBeforeAtomicSwapHook is nil in production; tests use it to inject a
	// concurrent third-party write between the pre-check and the atomic swap/rename.
	TestBeforeAtomicSwapHook func()
	// TestBeforeSwapBackHook is nil in production; tests use it to inject a fourth-
	// party write between the initial swap and the conflict swap-back.
	TestBeforeSwapBackHook func()
	// TestBeforeConfigTOMLVerifyHook is nil in production; tests use it to
	// coordinate concurrent writes or Windows sharing locks before each retry check.
	TestBeforeConfigTOMLVerifyHook func()
	// TestBeforeConfigTOMLRenameHook is nil in production; tests use it to inject
	// a write between the retry verification and the fallback Rename.
	TestBeforeConfigTOMLRenameHook func()
)

const (
	configTOMLRecoveryPrefix       = ".config.toml.ekd-recovery-"
	configTOMLRecoveryBackupPrefix = ".config.toml.recovery-backup-"
)

var (
	// Test seams for the post-rename fallback verification and recovery path.
	configTOMLReplacedReader = readReplacedConfigTOML
	configTOMLRecoveryReader = readSafeConfigTOMLWithRetry
	configTOMLRecoveryWriter = func(root *os.Root, expected, data []byte) error {
		return writeSafeConfigTOMLAtomicLocked(root, data, expected)
	}
)

func lockConfigTOMLDir(dirPath string) (*flock.Flock, error) {
	sum := sha256.Sum256([]byte(filepath.Clean(dirPath)))
	lockPath := filepath.Join(os.TempDir(), "ekd-config-toml-"+hex.EncodeToString(sum[:8])+".lock")
	fl := flock.New(lockPath)
	if err := fl.Lock(); err != nil {
		return nil, err
	}
	return fl, nil
}

// AgentPoolEntry identifies one model in Kimi Code's [secondary_model.models] pool.
type AgentPoolEntry struct {
	Key    string `json:"key"`
	Desc   string `json:"desc"`
	Effort string `json:"effort,omitempty"`
}

type SectionBlock struct {
	HeaderPath []string
	IsArray    bool
	RawHeader  string
	BodyLines  []string
}

func OpenSafeKimiHomeRoot(kimiHome string) (*os.Root, error) {
	cleaned := filepath.Clean(strings.TrimSpace(kimiHome))
	if cleaned == "" || cleaned == "." {
		return nil, errors.New("无法定位 KIMI_CODE_HOME 配置目录")
	}
	info, err := os.Lstat(cleaned)
	if err != nil {
		return nil, fmt.Errorf("无法访问 KIMI_CODE_HOME 目录：%w", err)
	}
	if info.Mode()&os.ModeSymlink != 0 || !info.IsDir() {
		return nil, errors.New("KIMI_CODE_HOME 必须是普通目录，拒绝跟随符号链接")
	}
	root, err := os.OpenRoot(cleaned)
	if err != nil {
		return nil, fmt.Errorf("无法打开 KIMI_CODE_HOME 目录：%w", err)
	}
	return root, nil
}

func ReadSafeConfigTOML(root *os.Root) ([]byte, error) {
	info, err := root.Lstat("config.toml")
	if err != nil {
		return nil, err
	}
	if info.Mode()&os.ModeSymlink != 0 || !info.Mode().IsRegular() {
		return nil, errors.New("config.toml 必须是普通文件，拒绝跟随符号链接")
	}
	return root.ReadFile("config.toml")
}

func WriteSafeConfigTOMLAtomic(root *os.Root, data []byte) error {
	return writeSafeConfigTOMLAtomicChecked(root, nil, false, data)
}

func WriteSafeConfigTOMLAtomicIfUnchanged(root *os.Root, expectedOriginal, data []byte) error {
	return writeSafeConfigTOMLAtomicChecked(root, expectedOriginal, true, data)
}

func createSafeConfigTOMLTemp(root *os.Root, data []byte) (string, os.FileInfo, error) {
	if info, err := root.Lstat("config.toml"); err == nil {
		if info.Mode()&os.ModeSymlink != 0 || !info.Mode().IsRegular() {
			return "", nil, errors.New("config.toml 必须是普通文件，拒绝写入符号链接")
		}
	} else if !errors.Is(err, fs.ErrNotExist) {
		return "", nil, err
	}
	var rnd [8]byte
	_, _ = rand.Read(rnd[:])
	tmpName := ".config.toml.ekd-" + hex.EncodeToString(rnd[:]) + ".tmp"
	f, err := root.OpenFile(tmpName, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o600)
	if err != nil {
		return "", nil, err
	}
	cleanup := true
	defer func() {
		if cleanup {
			_ = root.Remove(tmpName)
		}
	}()
	if _, err := f.Write(data); err != nil {
		_ = f.Close()
		return "", nil, err
	}
	if err := f.Sync(); err != nil {
		_ = f.Close()
		return "", nil, err
	}
	// Capture the identity from the writing handle. A path-based Stat on
	// Windows may fetch the ID lazily, after another writer replaces the file.
	info, err := f.Stat()
	if err != nil {
		_ = f.Close()
		return "", nil, err
	}
	if err := f.Close(); err != nil {
		return "", nil, err
	}
	cleanup = false
	return tmpName, info, nil
}

type configTOMLSnapshot struct {
	absent bool
	file   *os.File
	info   os.FileInfo
	data   []byte
}

func (s *configTOMLSnapshot) close() {
	if s != nil && s.file != nil {
		_ = s.file.Close()
	}
}

func snapshotConfigTOML(root *os.Root) (*configTOMLSnapshot, error) {
	info, err := root.Lstat("config.toml")
	if errors.Is(err, fs.ErrNotExist) {
		return &configTOMLSnapshot{absent: true}, nil
	}
	if err != nil {
		return nil, err
	}
	if info.Mode()&os.ModeSymlink != 0 || !info.Mode().IsRegular() {
		return nil, errors.New("config.toml 必须是普通文件，拒绝写入符号链接")
	}
	file, err := root.Open("config.toml")
	if err != nil {
		return nil, ErrConfigTOMLChangedConcurrently
	}
	fileInfo, statErr := file.Stat()
	if statErr != nil || !fileInfo.Mode().IsRegular() {
		_ = file.Close()
		return nil, ErrConfigTOMLChangedConcurrently
	}
	data, readErr := io.ReadAll(file)
	if readErr != nil {
		_ = file.Close()
		return nil, readErr
	}
	return &configTOMLSnapshot{file: file, info: fileInfo, data: data}, nil
}

func verifyConfigTOMLUnchanged(root *os.Root, file *os.File, fileInfo os.FileInfo, expected []byte) error {
	afterInfo, err := root.Lstat("config.toml")
	if err != nil || afterInfo.Mode()&os.ModeSymlink != 0 || !afterInfo.Mode().IsRegular() || !os.SameFile(fileInfo, afterInfo) {
		return ErrConfigTOMLChangedConcurrently
	}
	if _, err := file.Seek(0, io.SeekStart); err != nil {
		return ErrConfigTOMLChangedConcurrently
	}
	current, err := io.ReadAll(file)
	if err != nil || !bytes.Equal(current, expected) {
		return ErrConfigTOMLChangedConcurrently
	}
	return nil
}

func (s *configTOMLSnapshot) verify(root *os.Root) error {
	if s == nil {
		return nil
	}
	if s.absent {
		_, err := root.Lstat("config.toml")
		if errors.Is(err, fs.ErrNotExist) {
			return nil
		}
		if err != nil {
			return err
		}
		return ErrConfigTOMLChangedConcurrently
	}
	return verifyConfigTOMLUnchanged(root, s.file, s.info, s.data)
}

func verifyConfigTOMLTemp(root *os.Root, tmpName string, tmpInfo os.FileInfo, data []byte) error {
	info, err := root.Lstat(tmpName)
	if err != nil || info.Mode()&os.ModeSymlink != 0 || !info.Mode().IsRegular() || !os.SameFile(tmpInfo, info) {
		return errors.New("config.toml 临时文件在写入前被替换或移除，已拒绝覆盖")
	}
	current, err := root.ReadFile(tmpName)
	if err != nil || !bytes.Equal(current, data) {
		return errors.New("config.toml 临时文件在写入前被修改，已拒绝覆盖")
	}
	return nil
}

// A nil identity denotes an absent entry. A nil payload with a known identity
// delegates the in-place edit check to the caller holding the original handle.
type configVersion struct {
	info os.FileInfo
	data []byte
}

func renameConfigTOMLWithRetry(root *os.Root, tmpName string, prior, next configVersion, verify func() error) error {
	// Never retry the initial rename once the replacement consumed the
	// staged file. Rollback retries validate the live version separately.
	var finalErr error
	err := platform.RetryFileOperation(func() error {
		if hook := TestBeforeConfigTOMLVerifyHook; hook != nil {
			hook()
		}
		if verify != nil {
			if err := verify(); err != nil {
				return err
			}
		}
		if hook := TestBeforeConfigTOMLRenameHook; hook != nil {
			hook()
		}
		err := replaceConfigEntry(root, tmpName, prior, next)
		if errors.Is(err, ErrConfigTOMLChangedConcurrently) {
			finalErr = err
			return nil
		}
		return err
	})
	if finalErr != nil {
		return finalErr
	}
	return err
}

func writeSafeConfigTOMLAtomicLocked(root *os.Root, data []byte, expected ...[]byte) error {
	if len(expected) > 1 {
		return errors.New("config.toml 原子写入只接受一个预期内容")
	}
	snapshot, err := snapshotConfigTOML(root)
	if err != nil {
		return err
	}
	defer snapshot.close()
	if len(expected) == 1 && (snapshot.absent || !bytes.Equal(snapshot.data, expected[0])) {
		return ErrConfigTOMLChangedConcurrently
	}
	tmpName, tmpInfo, err := createSafeConfigTOMLTemp(root, data)
	if err != nil {
		return err
	}
	defer func() { _ = root.Remove(tmpName) }()
	if err := renameConfigTOMLWithRetry(root, tmpName, configVersion{snapshot.info, snapshot.data}, configVersion{tmpInfo, data}, func() error {
		if err := snapshot.verify(root); err != nil {
			return err
		}
		return verifyConfigTOMLTemp(root, tmpName, tmpInfo, data)
	}); err != nil {
		return err
	}
	return nil
}

func configTOMLDigestToken(data []byte) string {
	sum := sha256.Sum256(data)
	return hex.EncodeToString(sum[:])
}

func configTOMLRecoveryFileName(overwritten, replaced []byte) string {
	return configTOMLRecoveryPrefix + configTOMLDigestToken(overwritten) + "-" + configTOMLDigestToken(replaced)
}

func parseConfigTOMLRecoveryFileName(name string) (string, string, bool) {
	suffix, ok := strings.CutPrefix(name, configTOMLRecoveryPrefix)
	if !ok {
		return "", "", false
	}
	overwritten, replaced, ok := strings.Cut(suffix, "-")
	if !ok || len(overwritten) != sha256.Size*2 || len(replaced) != sha256.Size*2 {
		return "", "", false
	}
	if _, err := hex.DecodeString(overwritten + replaced); err != nil {
		return "", "", false
	}
	return overwritten, replaced, true
}

func persistConfigTOMLRecovery(root *os.Root, overwritten, replaced []byte) (string, error) {
	name := configTOMLRecoveryFileName(overwritten, replaced)
	file, err := root.OpenFile(name, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o600)
	if errors.Is(err, fs.ErrExist) {
		info, statErr := root.Lstat(name)
		if statErr != nil {
			return "", statErr
		}
		if info.Mode()&os.ModeSymlink != 0 || !info.Mode().IsRegular() {
			return "", fmt.Errorf("config.toml 恢复副本 %q 不是普通文件", name)
		}
		existing, readErr := root.ReadFile(name)
		if readErr != nil {
			return "", readErr
		}
		if !bytes.Equal(existing, replaced) {
			return "", fmt.Errorf("config.toml 恢复副本 %q 内容不一致", name)
		}
		return name, nil
	}
	if err != nil {
		return "", err
	}
	cleanup := true
	defer func() {
		if cleanup {
			_ = root.Remove(name)
		}
	}()
	if _, err := file.Write(replaced); err != nil {
		_ = file.Close()
		return "", err
	}
	if err := file.Sync(); err != nil {
		_ = file.Close()
		return "", err
	}
	if err := file.Close(); err != nil {
		return "", err
	}
	cleanup = false
	return name, nil
}

func removeConfigTOMLRecovery(root *os.Root, name string) error {
	err := platform.RetryFileOperation(func() error { return root.Remove(name) })
	if errors.Is(err, fs.ErrNotExist) {
		return nil
	}
	return err
}

// archiveConfigTOMLRecovery moves a stale recovery copy out of the blocking
// recovery namespace without overwriting any existing backup.
func archiveConfigTOMLRecovery(root *os.Root, name string, data []byte) (string, error) {
	base := configTOMLRecoveryBackupPrefix + strings.TrimPrefix(name, configTOMLRecoveryPrefix)
	for attempt := 0; attempt < 1000; attempt += 1 {
		backupName := base
		if attempt > 0 {
			backupName += "-" + strconv.Itoa(attempt)
		}
		file, err := root.OpenFile(backupName, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o600)
		if errors.Is(err, fs.ErrExist) {
			continue
		}
		if err != nil {
			return "", err
		}
		if _, err := file.Write(data); err != nil {
			_ = file.Close()
			_ = root.Remove(backupName)
			return "", err
		}
		if err := file.Sync(); err != nil {
			_ = file.Close()
			_ = root.Remove(backupName)
			return "", err
		}
		if err := file.Close(); err != nil {
			_ = root.Remove(backupName)
			return "", err
		}
		if err := removeConfigTOMLRecovery(root, name); err != nil {
			return "", fmt.Errorf("已归档恢复副本为 %q，但清理原恢复副本 %q 失败：%w", backupName, name, err)
		}
		return backupName, nil
	}
	return "", fmt.Errorf("无法为恢复副本 %q 分配不冲突的备份文件名", name)
}

func readReplacedConfigTOML(file *os.File) ([]byte, error) {
	if _, err := file.Seek(0, io.SeekStart); err != nil {
		return nil, err
	}
	return io.ReadAll(file)
}

func readSafeConfigTOMLWithRetry(root *os.Root) ([]byte, error) {
	var data []byte
	err := platform.RetryFileOperation(func() error {
		var readErr error
		data, readErr = ReadSafeConfigTOML(root)
		return readErr
	})
	return data, err
}

func pendingConfigTOMLRecoveries(root *os.Root) ([]string, error) {
	dir, err := root.Open(".")
	if err != nil {
		return nil, err
	}
	entries, readErr := dir.ReadDir(-1)
	closeErr := dir.Close()
	if err := errors.Join(readErr, closeErr); err != nil {
		return nil, err
	}
	var names []string
	for _, entry := range entries {
		if strings.HasPrefix(entry.Name(), configTOMLRecoveryPrefix) {
			names = append(names, entry.Name())
		}
	}
	return names, nil
}

// recoverPendingConfigTOMLWrites applies a third-party write saved during a
// fallback rollback failure. It only overwrites config.toml while it still
// matches the content that replaced the third-party write. If a newer config
// exists, the stale recovery copy is archived out of the blocking namespace.
func recoverPendingConfigTOMLWrites(root *os.Root) error {
	names, err := pendingConfigTOMLRecoveries(root)
	if err != nil {
		return fmt.Errorf("扫描 config.toml 待恢复副本失败：%w", err)
	}
	for _, name := range names {
		overwrittenToken, replacedToken, ok := parseConfigTOMLRecoveryFileName(name)
		if !ok {
			return fmt.Errorf("发现无法识别的 config.toml 恢复副本 %q", name)
		}
		info, err := root.Lstat(name)
		if err != nil {
			return err
		}
		if info.Mode()&os.ModeSymlink != 0 || !info.Mode().IsRegular() {
			return fmt.Errorf("config.toml 恢复副本 %q 不是普通文件", name)
		}
		replaced, err := root.ReadFile(name)
		if err != nil {
			return fmt.Errorf("读取 config.toml 恢复副本 %q 失败：%w", name, err)
		}
		if configTOMLDigestToken(replaced) != replacedToken {
			return fmt.Errorf("config.toml 恢复副本 %q 摘要不匹配，已保留", name)
		}
		live, err := configTOMLRecoveryReader(root)
		if err != nil {
			return errors.Join(ErrConfigTOMLChangedConcurrently,
				fmt.Errorf("读取 config.toml 以恢复第三方写入失败：%w", err))
		}
		if bytes.Equal(live, replaced) {
			if err := removeConfigTOMLRecovery(root, name); err != nil {
				return errors.Join(ErrConfigTOMLChangedConcurrently,
					fmt.Errorf("第三方写入已恢复，但清理恢复副本 %q 失败：%w", name, err))
			}
			return ErrConfigTOMLChangedConcurrently
		}
		if configTOMLDigestToken(live) != overwrittenToken {
			if _, err := archiveConfigTOMLRecovery(root, name, replaced); err != nil {
				return errors.Join(ErrConfigTOMLChangedConcurrently,
					fmt.Errorf("config.toml 已被后续写入更新，归档过期恢复副本 %q 失败：%w", name, err))
			}
			continue
		}
		if err := configTOMLRecoveryWriter(root, live, replaced); err != nil {
			return errors.Join(ErrConfigTOMLChangedConcurrently,
				fmt.Errorf("恢复 config.toml 第三方写入失败：%w", err))
		}
		confirmed, err := configTOMLRecoveryReader(root)
		if err != nil {
			return errors.Join(ErrConfigTOMLChangedConcurrently,
				fmt.Errorf("恢复 config.toml 第三方写入后无法复核：%w", err))
		}
		if !bytes.Equal(confirmed, replaced) {
			return errors.Join(ErrConfigTOMLChangedConcurrently,
				fmt.Errorf("恢复 config.toml 第三方写入后内容不一致，已保留恢复副本 %q", name))
		}
		if err := removeConfigTOMLRecovery(root, name); err != nil {
			return errors.Join(ErrConfigTOMLChangedConcurrently,
				fmt.Errorf("恢复 config.toml 第三方写入后清理副本 %q 失败：%w", name, err))
		}
		// The caller's expected snapshot predates this recovery. Require it to
		// re-read the restored config before starting another write.
		return ErrConfigTOMLChangedConcurrently
	}
	return nil
}

func writeSafeConfigTOMLAtomicChecked(root *os.Root, expectedOriginal []byte, checkUnchanged bool, data []byte) error {
	if fl, lockErr := lockConfigTOMLDir(root.Name()); lockErr == nil {
		defer func() { _ = fl.Unlock() }()
	}
	if err := recoverPendingConfigTOMLWrites(root); err != nil {
		return err
	}
	if !checkUnchanged {
		return writeSafeConfigTOMLAtomicLocked(root, data)
	}
	tmpName, tmpInfo, err := createSafeConfigTOMLTemp(root, data)
	if err != nil {
		return err
	}
	cleanup := true
	defer func() {
		if cleanup {
			_ = root.Remove(tmpName)
		}
	}()

	origInfo, lstatErr := root.Lstat("config.toml")
	if lstatErr != nil {
		return ErrConfigTOMLChangedConcurrently
	}
	if origInfo.Mode()&os.ModeSymlink != 0 || !origInfo.Mode().IsRegular() {
		return errors.New("config.toml 必须是普通文件，拒绝写入符号链接")
	}
	origFile, openErr := root.Open("config.toml")
	if openErr != nil {
		return ErrConfigTOMLChangedConcurrently
	}
	// Stat the open handle immediately so Windows populates FileIndex/Volume
	// eagerly via GetFileInformationByHandle; root.Lstat populates FileID lazily
	// by path during os.SameFile, which would re-open a concurrently renamed file.
	origFileInfo, origStatErr := origFile.Stat()
	if origStatErr != nil || !origFileInfo.Mode().IsRegular() {
		_ = origFile.Close()
		return ErrConfigTOMLChangedConcurrently
	}
	current, readErr := io.ReadAll(origFile)
	if readErr != nil || !bytes.Equal(current, expectedOriginal) {
		_ = origFile.Close()
		return ErrConfigTOMLChangedConcurrently
	}

	if hook := TestBeforeAtomicSwapHook; hook != nil {
		hook()
	}

	// Atomically swap tmpName <-> config.toml so whatever exact file occupied
	// config.toml at the instant of the kernel rename lands intact in tmpName.
	// If a third party modified or replaced config.toml between the pre-check
	// and the swap, swapping tmpName right back restores their exact write.
	swapErr := AtomicSwapFn(root.Name(), tmpName, "config.toml")
	if swapErr == nil {
		_ = origFile.Close()
		swInfo, stErr := root.Lstat(tmpName)
		if stErr != nil || swInfo.Mode()&os.ModeSymlink != 0 || !swInfo.Mode().IsRegular() {
			_ = AtomicSwapFn(root.Name(), tmpName, "config.toml")
			return errors.New("config.toml 在写入窗口内变为非普通文件，已拒绝覆盖")
		}
		swappedOut, swReadErr := root.ReadFile(tmpName)
		if swReadErr == nil && bytes.Equal(swappedOut, expectedOriginal) {
			return nil
		}
		if hook := TestBeforeSwapBackHook; hook != nil {
			hook()
		}
		// Concurrent modification detected: swap the third-party version back immediately.
		if backErr := AtomicSwapFn(root.Name(), tmpName, "config.toml"); backErr == nil {
			reclaimedInfo, infoErr := root.Lstat(tmpName)
			reclaimed, rErr := root.ReadFile(tmpName)
			sameTemp := infoErr == nil && os.SameFile(tmpInfo, reclaimedInfo) && rErr == nil && bytes.Equal(reclaimed, data)
			if !sameTemp {
				// A fourth writer superseded our temporary write (either modifying it in place
				// or atomically replacing it with a new inode); put that newer file back.
				_ = AtomicSwapFn(root.Name(), tmpName, "config.toml")
			}
		} else {
			cleanup = false
		}
		return ErrConfigTOMLChangedConcurrently
	}
	if !errors.Is(swapErr, ErrAtomicSwapUnsupported) {
		_ = origFile.Close()
		return swapErr
	}

	// Fallback for platforms/filesystems without atomic directory-entry swap.
	// Before every attempt (including every Windows sharing-violation retry),
	// re-verify the directory entry and bytes still belong to the original file
	// and the temp file is intact. Then re-read the opened inode after Rename to
	// catch and restore in-place appends without re-acquiring flock.
	verifyFallback := func() error {
		if err := verifyConfigTOMLUnchanged(root, origFile, origFileInfo, expectedOriginal); err != nil {
			return err
		}
		return verifyConfigTOMLTemp(root, tmpName, tmpInfo, data)
	}
	if err := renameConfigTOMLWithRetry(root, tmpName, configVersion{origFileInfo, nil}, configVersion{tmpInfo, data}, verifyFallback); err != nil {
		_ = origFile.Close()
		return err
	}
	cleanup = false
	replacedBytes, rereadErr := configTOMLReplacedReader(origFile)
	if rereadErr != nil {
		_ = origFile.Close()
		return fmt.Errorf("config.toml 已替换，但无法重读被替换文件确认并发修改：%w", rereadErr)
	}
	if bytes.Equal(replacedBytes, expectedOriginal) {
		_ = origFile.Close()
		return nil
	}
	if bytes.Equal(replacedBytes, data) {
		_ = origFile.Close()
		return ErrConfigTOMLChangedConcurrently
	}

	// Keep the third-party bytes durable before attempting the bounded rollback.
	// The open original-file handle stays open until this copy is safe.
	recoveryName, persistErr := persistConfigTOMLRecovery(root, data, replacedBytes)
	live, liveErr := configTOMLRecoveryReader(root)
	var recoveryErr error
	switch {
	case liveErr != nil:
		recoveryErr = fmt.Errorf("读取当前 config.toml 以确认第三方写入恢复失败：%w", liveErr)
	case bytes.Equal(live, replacedBytes):
		// Another writer already restored this content.
	case bytes.Equal(live, data):
		if err := configTOMLRecoveryWriter(root, data, replacedBytes); err != nil {
			recoveryErr = fmt.Errorf("恢复第三方写入失败：%w", err)
			break
		}
		confirmed, verifyErr := configTOMLRecoveryReader(root)
		if verifyErr != nil {
			recoveryErr = fmt.Errorf("恢复第三方写入后无法复核 config.toml：%w", verifyErr)
		} else if !bytes.Equal(confirmed, replacedBytes) {
			recoveryErr = errors.New("恢复第三方写入后 config.toml 内容不一致")
		}
	default:
		recoveryErr = errors.New("config.toml 已被后续写入更新，无法确认第三方写入已恢复")
	}
	if recoveryErr == nil && recoveryName != "" {
		if err := removeConfigTOMLRecovery(root, recoveryName); err != nil {
			recoveryErr = fmt.Errorf("第三方写入已恢复，但清理恢复副本失败：%w", err)
		}
	}
	_ = origFile.Close()
	if recoveryErr != nil {
		if persistErr != nil {
			recoveryErr = errors.Join(recoveryErr, fmt.Errorf("保留第三方写入恢复副本失败：%w", persistErr))
		}
		return errors.Join(ErrConfigTOMLChangedConcurrently, recoveryErr)
	}
	return ErrConfigTOMLChangedConcurrently
}

type IntFieldOp uint8

const (
	IntFieldKeep IntFieldOp = iota
	IntFieldSet
	IntFieldRestore
)

type IntEntry struct {
	Key   string
	Value int64
}

type IntFieldPatch struct {
	Section          string
	Canonical        string
	Aliases          []string
	Op               IntFieldOp
	Value            int64
	KeepEmptySection bool
	RestoreEntries   []IntEntry
}

func (p IntFieldPatch) matchesKey(key string) bool {
	if key == p.Canonical {
		return true
	}
	for _, alias := range p.Aliases {
		if key == alias {
			return true
		}
	}
	return false
}

// RewriteAgentPoolConfigTOML performs a lossless replacement of managed pool fields
// (default_model/defaultModel/model/models and [secondary_model.models]) inside Kimi
// Code's config.toml, keeping all comments, unrelated sections, root-level dotted or
// inline non-pool secondary_model fields, and non-pool subsections intact.
func RewriteAgentPoolConfigTOML(original []byte, clearPool bool, entries []AgentPoolEntry, defaultModel string) ([]byte, error) {
	return RewriteAgentPoolConfigTOMLWithRuntime(original, clearPool, entries, defaultModel, nil)
}

// RewriteAgentPoolConfigTOMLWithRuntime atomically updates [secondary_model] together
// with any requested integer runtime fields (such as subagent.timeout_ms and
// loop_control.max_steps_per_turn) in a single TOML rewrite validated by a full
// TOML 1.0 parser before returning.
func RewriteAgentPoolConfigTOMLWithRuntime(
	original []byte,
	clearPool bool,
	entries []AgentPoolEntry,
	defaultModel string,
	runtimePatches []IntFieldPatch,
) ([]byte, error) {
	lineEnding := "\n"
	if bytes.Contains(original, []byte("\r\n")) {
		lineEnding = "\r\n"
	}
	normalized := strings.ReplaceAll(string(original), "\r\n", "\n")
	rawLines := SplitLinesPreserveEmpty(normalized)

	sections, err := ParseTOMLSectionBlocks(rawLines)
	if err != nil {
		return nil, err
	}

	var kept []SectionBlock
	var preservedSecondaryStmts []string
	var preservedSubSections []SectionBlock
	insertAt := -1

	for _, sec := range sections {
		if len(sec.HeaderPath) == 0 {
			cleanedBody, rootPreserved, hadRootSecondary, stripErr := stripRootSecondaryModel(sec.BodyLines)
			if stripErr != nil {
				return nil, stripErr
			}
			if hadRootSecondary && insertAt < 0 {
				insertAt = len(kept) + 1
			}
			preservedSecondaryStmts = append(preservedSecondaryStmts, rootPreserved...)
			sec.BodyLines = cleanedBody
			kept = append(kept, sec)
			continue
		}
		if sec.HeaderPath[0] != "secondary_model" {
			kept = append(kept, sec)
			continue
		}
		if insertAt < 0 {
			insertAt = len(kept)
		}
		if len(sec.HeaderPath) == 1 && !sec.IsArray {
			preservedSecondaryStmts = append(preservedSecondaryStmts, extractPreservedSecondaryStatements(sec.BodyLines)...)
			continue
		}
		if len(sec.HeaderPath) >= 2 && sec.HeaderPath[1] == "models" {
			continue
		}
		preservedSubSections = append(preservedSubSections, sec)
	}

	newBlocks := buildSecondaryModelTOMLBlocks(clearPool, preservedSecondaryStmts, entries, defaultModel, preservedSubSections)
	result := joinSectionBlocks(kept, insertAt, newBlocks)

	for _, patch := range runtimePatches {
		if patch.Op == IntFieldKeep {
			continue
		}
		next, patchErr := applyTOMLIntFieldPatch(result, patch)
		if patchErr != nil {
			return nil, patchErr
		}
		result = next
	}

	if err := ValidateRewrittenAgentPoolTOMLWithRuntime(result, clearPool, entries, defaultModel, runtimePatches); err != nil {
		return nil, err
	}
	if lineEnding == "\r\n" {
		result = strings.ReplaceAll(result, "\n", "\r\n")
	}
	return []byte(result), nil
}

func joinSectionBlocks(kept []SectionBlock, insertAt int, newBlocks []SectionBlock) string {
	if insertAt < 0 || insertAt > len(kept) {
		insertAt = len(kept)
	}
	var outLines []string
	appendBlock := func(block SectionBlock) {
		if block.RawHeader != "" {
			outLines = append(outLines, block.RawHeader)
		}
		outLines = append(outLines, block.BodyLines...)
	}
	appendNew := func() {
		if len(newBlocks) == 0 {
			return
		}
		ensureBlankSeparator(&outLines)
		for _, block := range newBlocks {
			appendBlock(block)
		}
	}
	for i, block := range kept {
		if i == insertAt {
			appendNew()
		}
		appendBlock(block)
	}
	if insertAt == len(kept) {
		appendNew()
	}
	result := strings.TrimRight(strings.Join(outLines, "\n"), "\n")
	if result != "" {
		result += "\n"
	}
	return result
}

func applyTOMLIntFieldPatch(normalized string, patch IntFieldPatch) (string, error) {
	sections, err := ParseTOMLSectionBlocks(SplitLinesPreserveEmpty(normalized))
	if err != nil {
		return "", err
	}

	var kept []SectionBlock
	var preservedStmts []string
	insertAt := -1
	hadSection := false

	for _, sec := range sections {
		if len(sec.HeaderPath) == 0 {
			cleanedBody, rootPreserved, hadRoot, stripErr := stripRootSectionFields(sec.BodyLines, patch.Section, patch.matchesKey)
			if stripErr != nil {
				return "", stripErr
			}
			if hadRoot {
				hadSection = true
				if insertAt < 0 {
					insertAt = len(kept) + 1
				}
			}
			preservedStmts = append(preservedStmts, rootPreserved...)
			sec.BodyLines = cleanedBody
			kept = append(kept, sec)
			continue
		}
		if len(sec.HeaderPath) == 1 && !sec.IsArray && sec.HeaderPath[0] == patch.Section {
			hadSection = true
			if insertAt < 0 {
				insertAt = len(kept)
			}
			preservedStmts = append(preservedStmts, extractPreservedSectionStatements(sec.BodyLines, patch.matchesKey)...)
			continue
		}
		kept = append(kept, sec)
	}

	if !hadSection && patch.Op == IntFieldRestore && len(patch.RestoreEntries) == 0 && !patch.KeepEmptySection {
		return normalized, nil
	}

	var newBlocks []SectionBlock
	switch patch.Op {
	case IntFieldSet:
		body := preservedTOMLBody(preservedStmts, fmt.Sprintf("%s = %d", patch.Canonical, patch.Value))
		newBlocks = append(newBlocks, SectionBlock{
			HeaderPath: []string{patch.Section},
			RawHeader:  "[" + patch.Section + "]",
			BodyLines:  body,
		})
	case IntFieldRestore:
		if hasPreservedTOMLAssignment(preservedStmts) || len(patch.RestoreEntries) > 0 || patch.KeepEmptySection {
			body := preservedTOMLStatements(preservedStmts)
			for _, entry := range patch.RestoreEntries {
				body = append(body, fmt.Sprintf("%s = %d", entry.Key, entry.Value))
			}
			body = append(body, "")
			newBlocks = append(newBlocks, SectionBlock{
				HeaderPath: []string{patch.Section},
				RawHeader:  "[" + patch.Section + "]",
				BodyLines:  body,
			})
		} else if comments := preservedTOMLCommentLines(preservedStmts); len(comments) > 0 {
			newBlocks = append(newBlocks, SectionBlock{
				BodyLines: append(comments, ""),
			})
		}
	}

	return joinSectionBlocks(kept, insertAt, newBlocks), nil
}

func preservedTOMLBody(statements []string, extra ...string) []string {
	body := preservedTOMLStatements(statements)
	body = append(body, extra...)
	return append(body, "")
}

func preservedTOMLStatements(statements []string) []string {
	body := make([]string, 0, len(statements))
	for _, statement := range statements {
		body = append(body, strings.Split(statement, "\n")...)
	}
	return body
}

func ensureBlankSeparator(lines *[]string) {
	if len(*lines) == 0 {
		return
	}
	if strings.TrimSpace((*lines)[len(*lines)-1]) != "" {
		*lines = append(*lines, "")
	}
}

func hasPreservedTOMLAssignment(stmts []string) bool {
	for _, stmt := range stmts {
		trimmed := strings.TrimSpace(stmt)
		if trimmed == "" || strings.HasPrefix(trimmed, "#") {
			continue
		}
		return true
	}
	return false
}

func preservedTOMLCommentLines(stmts []string) []string {
	var comments []string
	for _, stmt := range stmts {
		for _, line := range strings.Split(stmt, "\n") {
			if strings.HasPrefix(strings.TrimSpace(line), "#") {
				comments = append(comments, line)
			}
		}
	}
	return comments
}

func buildSecondaryModelTOMLBlocks(
	clearPool bool,
	preservedStmts []string,
	entries []AgentPoolEntry,
	defaultModel string,
	preservedSubSections []SectionBlock,
) []SectionBlock {
	if clearPool {
		hasAssign := hasPreservedTOMLAssignment(preservedStmts)
		var blocks []SectionBlock
		if hasAssign {
			body := make([]string, 0, len(preservedStmts)+1)
			for _, stmt := range preservedStmts {
				body = append(body, strings.Split(stmt, "\n")...)
			}
			body = append(body, "")
			blocks = append(blocks, SectionBlock{
				HeaderPath: []string{"secondary_model"},
				RawHeader:  "[secondary_model]",
				BodyLines:  body,
			})
		} else if comments := preservedTOMLCommentLines(preservedStmts); len(comments) > 0 {
			body := append(comments, "")
			blocks = append(blocks, SectionBlock{
				BodyLines: body,
			})
		}
		blocks = append(blocks, preservedSubSections...)
		if len(blocks) == 0 {
			return nil
		}
		return blocks
	}
	var blocks []SectionBlock
	body := make([]string, 0, len(preservedStmts)+2)
	for _, stmt := range preservedStmts {
		body = append(body, strings.Split(stmt, "\n")...)
	}
	if defaultModel != "" {
		body = append(body, fmt.Sprintf("default_model = %s", FormatTOMLString(defaultModel)))
	}
	body = append(body, "")
	blocks = append(blocks, SectionBlock{
		HeaderPath: []string{"secondary_model"},
		RawHeader:  "[secondary_model]",
		BodyLines:  body,
	})
	if len(entries) > 0 {
		modelBody := make([]string, 0, len(entries)+1)
		for _, entry := range entries {
			desc := entry.Desc
			if desc == "" {
				desc = entry.Key
			}
			modelBody = append(modelBody, fmt.Sprintf("%s = %s", FormatTOMLKey(entry.Key), FormatTOMLString(desc)))
		}
		modelBody = append(modelBody, "")
		blocks = append(blocks, SectionBlock{
			HeaderPath: []string{"secondary_model", "models"},
			RawHeader:  "[secondary_model.models]",
			BodyLines:  modelBody,
		})
	}
	blocks = append(blocks, preservedSubSections...)
	return blocks
}

func SplitLinesPreserveEmpty(s string) []string {
	if s == "" {
		return nil
	}
	s = strings.TrimSuffix(s, "\n")
	return strings.Split(s, "\n")
}

type tomlScanState struct {
	comment            string
	inMultilineBasic   bool
	inMultilineLiteral bool
	bracketDepth       int
	braceDepth         int
	syntaxErr          error
}

func (st *tomlScanState) atStatementBoundary() bool {
	return !st.inMultilineBasic && !st.inMultilineLiteral && st.bracketDepth == 0 && st.braceDepth == 0
}

func (st *tomlScanState) advanceLine(line string) {
	st.comment = ""
	if st.syntaxErr != nil {
		return
	}
	i := 0
	n := len(line)
	for i < n {
		if st.inMultilineBasic {
			if line[i] == '\\' {
				if i+1 < n {
					i += 2
				} else {
					i++
				}
				continue
			}
			if line[i] == '"' {
				count := 0
				for i+count < n && line[i+count] == '"' {
					count++
				}
				if count < 3 {
					i += count
					continue
				}
				if count <= 5 {
					st.inMultilineBasic = false
					i += count
					continue
				}
				st.syntaxErr = fmt.Errorf("多行基本字符串包含非法连续引号（%d 个）", count)
				return
			}
			i++
			continue
		}
		if st.inMultilineLiteral {
			if line[i] == '\'' {
				count := 0
				for i+count < n && line[i+count] == '\'' {
					count++
				}
				if count < 3 {
					i += count
					continue
				}
				if count <= 5 {
					st.inMultilineLiteral = false
					i += count
					continue
				}
				st.syntaxErr = fmt.Errorf("多行字面字符串包含非法连续引号（%d 个）", count)
				return
			}
			i++
			continue
		}
		ch := line[i]
		if ch == '#' {
			st.comment = line[i:]
			return
		}
		if strings.HasPrefix(line[i:], `"""`) {
			st.inMultilineBasic = true
			i += 3
			continue
		}
		if strings.HasPrefix(line[i:], `'''`) {
			st.inMultilineLiteral = true
			i += 3
			continue
		}
		if ch == '"' {
			i++
			closed := false
			for i < n {
				if line[i] == '\\' {
					if i+1 < n {
						i += 2
						continue
					}
					break
				}
				if line[i] == '"' {
					i++
					closed = true
					break
				}
				i++
			}
			if !closed {
				st.syntaxErr = errors.New("存在未闭合的基本字符串引号")
				return
			}
			continue
		}
		if ch == '\'' {
			i++
			closed := false
			for i < n {
				if line[i] == '\'' {
					i++
					closed = true
					break
				}
				i++
			}
			if !closed {
				st.syntaxErr = errors.New("存在未闭合的字面字符串引号")
				return
			}
			continue
		}
		switch ch {
		case '[':
			st.bracketDepth++
		case ']':
			if st.bracketDepth == 0 {
				st.syntaxErr = errors.New("存在多余的闭合方括号 ]")
				return
			}
			st.bracketDepth--
		case '{':
			st.braceDepth++
		case '}':
			if st.braceDepth == 0 {
				st.syntaxErr = errors.New("存在多余的闭合花括号 }")
				return
			}
			st.braceDepth--
		}
		i++
	}
}

func ParseTOMLSectionBlocks(lines []string) ([]SectionBlock, error) {
	blocks := []SectionBlock{{}}
	var st tomlScanState
	for _, line := range lines {
		if st.atStatementBoundary() {
			if path, IsArray, ok := parseTOMLTableHeader(line); ok {
				blocks = append(blocks, SectionBlock{
					HeaderPath: path,
					IsArray:    IsArray,
					RawHeader:  line,
				})
				continue
			}
		}
		blocks[len(blocks)-1].BodyLines = append(blocks[len(blocks)-1].BodyLines, line)
		st.advanceLine(line)
		if st.syntaxErr != nil {
			return nil, st.syntaxErr
		}
	}
	if !st.atStatementBoundary() {
		return nil, errors.New("config.toml 存在未闭合的多行字符串或括号结构")
	}
	return blocks, nil
}

func parseTOMLTableHeader(line string) ([]string, bool, bool) {
	trimmed := strings.TrimSpace(line)
	if !strings.HasPrefix(trimmed, "[") {
		return nil, false, false
	}
	IsArray := strings.HasPrefix(trimmed, "[[")
	pos := 1
	if IsArray {
		pos = 2
	}
	var segments []string
	for {
		for pos < len(trimmed) && (trimmed[pos] == ' ' || trimmed[pos] == '\t') {
			pos++
		}
		if pos >= len(trimmed) {
			return nil, false, false
		}
		seg, nextPos, ok := ParseTOMLKeySegment(trimmed, pos)
		if !ok {
			return nil, false, false
		}
		segments = append(segments, seg)
		pos = nextPos
		for pos < len(trimmed) && (trimmed[pos] == ' ' || trimmed[pos] == '\t') {
			pos++
		}
		if pos < len(trimmed) && trimmed[pos] == '.' {
			pos++
			continue
		}
		break
	}
	if IsArray {
		if !strings.HasPrefix(trimmed[pos:], "]]") {
			return nil, false, false
		}
		pos += 2
	} else {
		if pos >= len(trimmed) || trimmed[pos] != ']' {
			return nil, false, false
		}
		pos++
	}
	rest := strings.TrimSpace(trimmed[pos:])
	if rest != "" && !strings.HasPrefix(rest, "#") {
		return nil, false, false
	}
	return segments, IsArray, len(segments) > 0
}

func ParseTOMLKeySegment(s string, pos int) (string, int, bool) {
	if pos >= len(s) {
		return "", pos, false
	}
	switch s[pos] {
	case '"':
		var buf strings.Builder
		pos++
		for pos < len(s) {
			if s[pos] == '\\' {
				if pos+1 >= len(s) {
					return "", pos, false
				}
				next := s[pos+1]
				switch next {
				case '"', '\\':
					buf.WriteByte(next)
					pos += 2
				case 'b':
					buf.WriteByte('\b')
					pos += 2
				case 'f':
					buf.WriteByte('\f')
					pos += 2
				case 'n':
					buf.WriteByte('\n')
					pos += 2
				case 't':
					buf.WriteByte('\t')
					pos += 2
				case 'r':
					buf.WriteByte('\r')
					pos += 2
				case 'u':
					if pos+6 > len(s) {
						return "", pos, false
					}
					cp, err := strconv.ParseUint(s[pos+2:pos+6], 16, 32)
					if err != nil || !utf8.ValidRune(rune(cp)) {
						return "", pos, false
					}
					buf.WriteRune(rune(cp))
					pos += 6
				case 'U':
					if pos+10 > len(s) {
						return "", pos, false
					}
					cp, err := strconv.ParseUint(s[pos+2:pos+10], 16, 32)
					if err != nil || !utf8.ValidRune(rune(cp)) {
						return "", pos, false
					}
					buf.WriteRune(rune(cp))
					pos += 10
				default:
					return "", pos, false
				}
				continue
			}
			if s[pos] == '"' {
				return buf.String(), pos + 1, true
			}
			buf.WriteByte(s[pos])
			pos++
		}
		return "", pos, false
	case '\'':
		start := pos + 1
		end := strings.IndexByte(s[start:], '\'')
		if end < 0 {
			return "", pos, false
		}
		return s[start : start+end], start + end + 1, true
	default:
		start := pos
		for pos < len(s) && isTOMLBareKeyChar(s[pos]) {
			pos++
		}
		if pos == start {
			return "", pos, false
		}
		return s[start:pos], pos, true
	}
}

func isTOMLBareKeyChar(b byte) bool {
	return (b >= 'a' && b <= 'z') || (b >= 'A' && b <= 'Z') || (b >= '0' && b <= '9') || b == '_' || b == '-'
}

func isManagedSecondaryKey(key string) bool {
	switch key {
	case "default_model", "defaultModel", "model", "models":
		return true
	default:
		return false
	}
}

func ParseTOMLAssignmentKeyPath(line string) ([]string, bool) {
	segments, _, _, ok := parseTOMLAssignmentKeyPathPos(line)
	return segments, ok
}

func parseTOMLAssignmentKeyPathPos(line string) (segments []string, afterFirstDot int, eqPos int, ok bool) {
	pos := 0
	for pos < len(line) && (line[pos] == ' ' || line[pos] == '\t') {
		pos++
	}
	if pos >= len(line) || line[pos] == '#' {
		return nil, 0, 0, false
	}
	for {
		for pos < len(line) && (line[pos] == ' ' || line[pos] == '\t') {
			pos++
		}
		seg, nextPos, segOK := ParseTOMLKeySegment(line, pos)
		if !segOK {
			return nil, 0, 0, false
		}
		segments = append(segments, seg)
		pos = nextPos
		for pos < len(line) && (line[pos] == ' ' || line[pos] == '\t') {
			pos++
		}
		if pos < len(line) && line[pos] == '.' {
			pos++
			for pos < len(line) && (line[pos] == ' ' || line[pos] == '\t') {
				pos++
			}
			if len(segments) == 1 {
				afterFirstDot = pos
			}
			continue
		}
		break
	}
	if pos >= len(line) || line[pos] != '=' {
		return nil, 0, 0, false
	}
	return segments, afterFirstDot, pos, len(segments) > 0
}

func extractPreservedInlineTableEntriesFor(section string, rhs string, dropKey func(string) bool) ([]string, error) {
	trimmed := strings.TrimSpace(rhs)
	if !strings.HasPrefix(trimmed, "{") {
		return nil, fmt.Errorf("无法无损解析根级 %s 赋值，请先检查 config.toml", section)
	}
	var rawEntries []string
	i := 1
	n := len(trimmed)
	braceDepth := 1
	bracketDepth := 0
	entryStart := 1
	closedAt := -1

	for i < n {
		if strings.HasPrefix(trimmed[i:], `"""`) {
			i += 3
			closed := false
			for i < n {
				if trimmed[i] == '\\' {
					if i+1 < n {
						i += 2
					} else {
						i++
					}
					continue
				}
				if trimmed[i] == '"' {
					count := 0
					for i+count < n && trimmed[i+count] == '"' {
						count++
					}
					if count < 3 {
						i += count
						continue
					}
					if count <= 5 {
						i += count
						closed = true
						break
					}
					return nil, fmt.Errorf("根级 %s 内联表包含非法连续引号（%d 个）", section, count)
				}
				i++
			}
			if !closed {
				return nil, fmt.Errorf("根级 %s 内联表包含未闭合的多行基本字符串", section)
			}
			continue
		}
		if strings.HasPrefix(trimmed[i:], `'''`) {
			i += 3
			closed := false
			for i < n {
				if trimmed[i] == '\'' {
					count := 0
					for i+count < n && trimmed[i+count] == '\'' {
						count++
					}
					if count < 3 {
						i += count
						continue
					}
					if count <= 5 {
						i += count
						closed = true
						break
					}
					return nil, fmt.Errorf("根级 %s 内联表包含非法连续单引号（%d 个）", section, count)
				}
				i++
			}
			if !closed {
				return nil, fmt.Errorf("根级 %s 内联表包含未闭合的多行字面字符串", section)
			}
			continue
		}
		ch := trimmed[i]
		if ch == '#' {
			for i < n && trimmed[i] != '\n' {
				i++
			}
			continue
		}
		if ch == '"' {
			i++
			closed := false
			for i < n {
				if trimmed[i] == '\\' {
					if i+1 < n {
						i += 2
						continue
					}
					break
				}
				if trimmed[i] == '"' {
					i++
					closed = true
					break
				}
				i++
			}
			if !closed {
				return nil, fmt.Errorf("根级 %s 内联表包含未闭合的基本字符串", section)
			}
			continue
		}
		if ch == '\'' {
			i++
			closed := false
			for i < n {
				if trimmed[i] == '\'' {
					i++
					closed = true
					break
				}
				i++
			}
			if !closed {
				return nil, fmt.Errorf("根级 %s 内联表包含未闭合的字面字符串", section)
			}
			continue
		}
		switch ch {
		case '{':
			braceDepth++
		case '}':
			braceDepth--
			if braceDepth == 0 {
				rawEntries = append(rawEntries, trimmed[entryStart:i])
				closedAt = i
			}
		case '[':
			bracketDepth++
		case ']':
			if bracketDepth > 0 {
				bracketDepth--
			}
		case ',':
			if braceDepth == 1 && bracketDepth == 0 {
				rawEntries = append(rawEntries, trimmed[entryStart:i])
				entryStart = i + 1
			}
		}
		i++
		if closedAt >= 0 {
			break
		}
	}
	if closedAt < 0 {
		return nil, fmt.Errorf("无法无损解析未闭合的根级 %s 内联表", section)
	}
	trailing := strings.TrimSpace(trimmed[closedAt+1:])
	if trailing != "" && !strings.HasPrefix(trailing, "#") {
		return nil, fmt.Errorf("根级 %s 内联表包含无法解析的尾随内容", section)
	}

	var preserved []string
	for _, rawEntry := range rawEntries {
		entry := strings.TrimSpace(rawEntry)
		if entry == "" {
			continue
		}
		entryPath, _, _, ok := parseTOMLAssignmentKeyPathPos(entry)
		if !ok {
			return nil, fmt.Errorf("无法无损解析 %s 内联表字段：%s", section, entry)
		}
		if dropKey(entryPath[0]) {
			continue
		}
		preserved = append(preserved, entry)
	}
	return preserved, nil
}

func stripRootSecondaryModel(lines []string) (kept []string, preservedStmts []string, hadSecondary bool, err error) {
	return stripRootSectionFields(lines, "secondary_model", isManagedSecondaryKey)
}

func stripRootSectionFields(lines []string, section string, dropKey func(string) bool) (kept []string, preservedStmts []string, hadSection bool, err error) {
	var st tomlScanState
	var current []string
	var curPath []string
	var curAfterDot, curEqPos int
	curMatches := false

	flush := func() error {
		if len(current) == 0 {
			return nil
		}
		stmtLines := current
		path := curPath
		afterDot := curAfterDot
		eqPos := curEqPos
		matches := curMatches
		current = nil
		curPath = nil
		curAfterDot = 0
		curEqPos = 0
		curMatches = false

		if !matches {
			kept = append(kept, stmtLines...)
			return nil
		}
		hadSection = true
		if len(path) >= 2 {
			if dropKey(path[1]) {
				return nil
			}
			firstRest := strings.TrimLeft(stmtLines[0][afterDot:], " \t")
			if len(stmtLines) == 1 {
				preservedStmts = append(preservedStmts, firstRest)
			} else {
				rebuilt := make([]string, 0, len(stmtLines))
				rebuilt = append(rebuilt, firstRest)
				rebuilt = append(rebuilt, stmtLines[1:]...)
				preservedStmts = append(preservedStmts, strings.Join(rebuilt, "\n"))
			}
			return nil
		}
		joined := strings.Join(stmtLines, "\n")
		entries, parseErr := extractPreservedInlineTableEntriesFor(section, joined[eqPos+1:], dropKey)
		if parseErr != nil {
			return parseErr
		}
		preservedStmts = append(preservedStmts, entries...)
		return nil
	}

	for _, line := range lines {
		if len(current) == 0 {
			if path, afterDot, eqPos, ok := parseTOMLAssignmentKeyPathPos(line); ok && path[0] == section {
				curMatches = true
				curPath = path
				curAfterDot = afterDot
				curEqPos = eqPos
			} else {
				curMatches = false
			}
			current = append(current, line)
			st.advanceLine(line)
			if st.syntaxErr != nil {
				return nil, nil, false, st.syntaxErr
			}
			if st.atStatementBoundary() {
				if ferr := flush(); ferr != nil {
					return nil, nil, false, ferr
				}
			}
			continue
		}
		current = append(current, line)
		st.advanceLine(line)
		if st.syntaxErr != nil {
			return nil, nil, false, st.syntaxErr
		}
		if st.atStatementBoundary() {
			if ferr := flush(); ferr != nil {
				return nil, nil, false, ferr
			}
		}
	}
	if ferr := flush(); ferr != nil {
		return nil, nil, false, ferr
	}
	return kept, preservedStmts, hadSection, nil
}

func extractPreservedSecondaryStatements(lines []string) []string {
	return extractPreservedSectionStatements(lines, isManagedSecondaryKey)
}

func extractPreservedSectionStatements(lines []string, dropKey func(string) bool) []string {
	var preserved []string
	var st tomlScanState
	var current []string
	currentDropped := false
	flush := func() {
		if len(current) == 0 {
			return
		}
		if !currentDropped {
			preserved = append(preserved, strings.Join(current, "\n"))
		}
		current = nil
		currentDropped = false
	}
	for _, line := range lines {
		if len(current) == 0 {
			trimmed := strings.TrimSpace(line)
			if trimmed == "" {
				continue
			}
			if strings.HasPrefix(trimmed, "#") {
				preserved = append(preserved, line)
				continue
			}
			if path, ok := ParseTOMLAssignmentKeyPath(line); ok && dropKey(path[0]) {
				currentDropped = true
			} else {
				currentDropped = false
			}
			current = append(current, line)
			st.advanceLine(line)
			if st.atStatementBoundary() {
				flush()
			}
			continue
		}
		current = append(current, line)
		st.advanceLine(line)
		if st.atStatementBoundary() {
			flush()
		}
	}
	flush()
	return preserved
}

func extractSecondaryModelFingerprint(raw []byte) (string, error) {
	normalized := strings.ReplaceAll(string(raw), "\r\n", "\n")
	sections, err := ParseTOMLSectionBlocks(SplitLinesPreserveEmpty(normalized))
	if err != nil {
		return "", err
	}
	var parts []string
	for _, sec := range sections {
		if len(sec.HeaderPath) == 0 {
			var st tomlScanState
			var current []string
			curSec := false
			flush := func() {
				if len(current) > 0 && curSec {
					parts = append(parts, "ROOT:"+strings.TrimSpace(strings.Join(current, "\n")))
				}
				current = nil
				curSec = false
			}
			for _, line := range sec.BodyLines {
				if len(current) == 0 {
					if path, ok := ParseTOMLAssignmentKeyPath(line); ok && path[0] == "secondary_model" {
						curSec = true
					}
				}
				current = append(current, line)
				st.advanceLine(line)
				if st.atStatementBoundary() {
					flush()
				}
			}
			flush()
			continue
		}
		if sec.HeaderPath[0] != "secondary_model" {
			continue
		}
		parts = append(parts, "HDR:"+strings.TrimSpace(sec.RawHeader))
		for _, line := range sec.BodyLines {
			trimmed := strings.TrimSpace(line)
			if trimmed == "" {
				continue
			}
			parts = append(parts, "LN:"+trimmed)
		}
	}
	return strings.Join(parts, "\n"), nil
}

func sameSecondaryModelSection(a, b []byte) bool {
	fpA, errA := extractSecondaryModelFingerprint(a)
	if errA != nil {
		return false
	}
	fpB, errB := extractSecondaryModelFingerprint(b)
	if errB != nil {
		return false
	}
	return fpA == fpB
}

func ReadDiskTOMLIntEntriesOrdered(original []byte, doc map[string]any, section string, aliases []string) []IntEntry {
	if doc == nil {
		return nil
	}
	secVal, ok := doc[section]
	if !ok {
		return nil
	}
	secMap, ok := secVal.(map[string]any)
	if !ok {
		return nil
	}
	isAlias := func(k string) bool {
		for _, a := range aliases {
			if k == a {
				return true
			}
		}
		return false
	}

	normalized := strings.ReplaceAll(string(original), "\r\n", "\n")
	sections, err := ParseTOMLSectionBlocks(SplitLinesPreserveEmpty(normalized))
	if err != nil {
		return nil
	}

	var orderedKeys []string
	seen := map[string]bool{}
	addKey := func(k string) {
		if !isAlias(k) || seen[k] {
			return
		}
		seen[k] = true
		orderedKeys = append(orderedKeys, k)
	}

	for _, sec := range sections {
		if len(sec.HeaderPath) == 0 {
			var st tomlScanState
			var current []string
			var curPath []string
			var curEqPos int
			flush := func() {
				if len(current) == 0 {
					return
				}
				if len(curPath) == 2 && curPath[0] == section {
					addKey(curPath[1])
				} else if len(curPath) == 1 && curPath[0] == section {
					joined := strings.Join(current, "\n")
					if items, pErr := extractPreservedInlineTableEntriesFor(section, joined[curEqPos+1:], func(string) bool { return false }); pErr == nil {
						for _, item := range items {
							if ep, _, _, epOK := parseTOMLAssignmentKeyPathPos(item); epOK && len(ep) == 1 {
								addKey(ep[0])
							}
						}
					}
				}
				current = nil
				curPath = nil
				curEqPos = 0
			}
			for _, line := range sec.BodyLines {
				if len(current) == 0 {
					if path, _, eqPos, pathOK := parseTOMLAssignmentKeyPathPos(line); pathOK && path[0] == section {
						curPath = path
						curEqPos = eqPos
					}
				}
				current = append(current, line)
				st.advanceLine(line)
				if st.atStatementBoundary() {
					flush()
				}
			}
			flush()
			continue
		}
		if len(sec.HeaderPath) == 1 && !sec.IsArray && sec.HeaderPath[0] == section {
			var st tomlScanState
			for _, line := range sec.BodyLines {
				if st.atStatementBoundary() {
					if path, pathOK := ParseTOMLAssignmentKeyPath(line); pathOK && len(path) == 1 {
						addKey(path[0])
					}
				}
				st.advanceLine(line)
			}
		}
	}

	var entries []IntEntry
	for _, key := range orderedKeys {
		raw, exists := secMap[key]
		if !exists {
			continue
		}
		switch tv := raw.(type) {
		case int64:
			entries = append(entries, IntEntry{Key: key, Value: tv})
		case float64:
			entries = append(entries, IntEntry{Key: key, Value: int64(tv)})
		}
	}
	return entries
}

func sameTOMLIntEntries(a, b []IntEntry) bool {
	if len(a) != len(b) {
		return false
	}
	for i := range a {
		if a[i] != b[i] {
			return false
		}
	}
	return true
}

func SameManagedTOMLState(a, b []byte, runtimePatches []IntFieldPatch) bool {
	if !sameSecondaryModelSection(a, b) {
		return false
	}
	docA, errA := ParseTOMLDocument(string(a))
	if errA != nil {
		return false
	}
	docB, errB := ParseTOMLDocument(string(b))
	if errB != nil {
		return false
	}
	for _, patch := range runtimePatches {
		if patch.Op == IntFieldKeep {
			continue
		}
		keys := append([]string{patch.Canonical}, patch.Aliases...)
		entriesA := ReadDiskTOMLIntEntriesOrdered(a, docA, patch.Section, keys)
		entriesB := ReadDiskTOMLIntEntriesOrdered(b, docB, patch.Section, keys)
		if !sameTOMLIntEntries(entriesA, entriesB) {
			return false
		}
	}
	return true
}

func ValidateRewrittenAgentPoolTOML(normalized string, clearPool bool, entries []AgentPoolEntry, defaultModel string) error {
	return ValidateRewrittenAgentPoolTOMLWithRuntime(normalized, clearPool, entries, defaultModel, nil)
}

func ValidateRewrittenAgentPoolTOMLWithRuntime(
	normalized string,
	clearPool bool,
	entries []AgentPoolEntry,
	defaultModel string,
	runtimePatches []IntFieldPatch,
) error {
	doc, err := ParseTOMLDocument(normalized)
	if err != nil {
		return fmt.Errorf("重写后的 config.toml 未通过 TOML 1.0 语法校验，已拒绝写入：%w", err)
	}
	if clearPool {
		if secVal, ok := doc["secondary_model"]; ok {
			if secMap, ok := secVal.(map[string]any); ok {
				for _, managed := range []string{"default_model", "defaultModel", "model", "models"} {
					if _, exists := secMap[managed]; exists {
						return fmt.Errorf("清空模型池后仍残留受管键 %s，已拒绝写入", managed)
					}
				}
			}
		}
	} else {
		secVal, ok := doc["secondary_model"]
		if !ok {
			return errors.New("重写后的 config.toml 缺少 secondary_model 节，已拒绝写入")
		}
		secMap, ok := secVal.(map[string]any)
		if !ok {
			return errors.New("重写后的 secondary_model 不是有效的表结构，已拒绝写入")
		}
		gotDefault, _ := secMap["default_model"].(string)
		if gotDefault != defaultModel {
			return fmt.Errorf("重写后的 default_model 校验不一致（%q != %q），已拒绝写入", gotDefault, defaultModel)
		}
		if len(entries) == 0 {
			if _, exists := secMap["models"]; exists {
				return errors.New("空模型池重写后不应包含 secondary_model.models，已拒绝写入")
			}
		} else {
			modelsVal, ok := secMap["models"]
			if !ok {
				return errors.New("重写后的 config.toml 缺少 secondary_model.models，已拒绝写入")
			}
			modelsMap, ok := modelsVal.(map[string]any)
			if !ok || len(modelsMap) != len(entries) {
				return errors.New("重写后的模型条目数量校验不一致，已拒绝写入")
			}
			for _, entry := range entries {
				expectedDesc := entry.Desc
				if expectedDesc == "" {
					expectedDesc = entry.Key
				}
				gotDesc, ok := modelsMap[entry.Key].(string)
				if !ok || gotDesc != expectedDesc {
					return fmt.Errorf("重写后的模型条目 %q 校验不一致，已拒绝写入", entry.Key)
				}
			}
		}
	}

	// Verify key order inside [secondary_model.models] and ensure no root-level secondary_model residue.
	lines := SplitLinesPreserveEmpty(normalized)
	sections, err := ParseTOMLSectionBlocks(lines)
	if err != nil {
		return fmt.Errorf("重写后的 config.toml 结构校验失败：%w", err)
	}
	var parsedModels []string
	for _, sec := range sections {
		if len(sec.HeaderPath) == 0 {
			var scan tomlScanState
			for _, line := range sec.BodyLines {
				if scan.atStatementBoundary() {
					if path, ok := ParseTOMLAssignmentKeyPath(line); ok && path[0] == "secondary_model" {
						return errors.New("重写后的 config.toml 仍残留根级 secondary_model 键，已拒绝写入")
					}
				}
				scan.advanceLine(line)
			}
			continue
		}
		if len(sec.HeaderPath) >= 2 && sec.HeaderPath[0] == "secondary_model" && sec.HeaderPath[1] == "models" {
			var scan tomlScanState
			for _, line := range sec.BodyLines {
				if scan.atStatementBoundary() {
					if path, ok := ParseTOMLAssignmentKeyPath(line); ok && len(path) == 1 {
						parsedModels = append(parsedModels, path[0])
					}
				}
				scan.advanceLine(line)
			}
		}
	}
	if !clearPool {
		if len(parsedModels) != len(entries) {
			return fmt.Errorf("重写后的模型条目数量校验不一致（%d != %d），已拒绝写入", len(parsedModels), len(entries))
		}
		for i, entry := range entries {
			if parsedModels[i] != entry.Key {
				return errors.New("重写后的模型条目顺序校验不一致，已拒绝写入")
			}
		}
	}

	return validateTOMLRuntimeIntPatches(normalized, doc, runtimePatches)
}

func validateTOMLRuntimeIntPatches(normalized string, doc map[string]any, runtimePatches []IntFieldPatch) error {
	for _, patch := range runtimePatches {
		if patch.Op == IntFieldKeep {
			continue
		}
		switch patch.Op {
		case IntFieldSet:
			secVal, ok := doc[patch.Section]
			if !ok {
				return fmt.Errorf("重写后的 config.toml 缺少 [%s] 节，已拒绝写入", patch.Section)
			}
			secMap, ok := secVal.(map[string]any)
			if !ok {
				return fmt.Errorf("重写后的 [%s] 不是有效表结构，已拒绝写入", patch.Section)
			}
			got, ok := secMap[patch.Canonical].(int64)
			if !ok || got != patch.Value {
				return fmt.Errorf("重写后的 %s.%s 校验不一致，已拒绝写入", patch.Section, patch.Canonical)
			}
			for _, alias := range patch.Aliases {
				if alias != patch.Canonical {
					if _, exists := secMap[alias]; exists {
						return fmt.Errorf("重写后的 [%s] 仍残留旧别名键 %s，已拒绝写入", patch.Section, alias)
					}
				}
			}
		case IntFieldRestore:
			secVal, exists := doc[patch.Section]
			if len(patch.RestoreEntries) > 0 {
				if !exists {
					return fmt.Errorf("回滚恢复后的 config.toml 缺少 [%s] 节，已拒绝写入", patch.Section)
				}
				secMap, ok := secVal.(map[string]any)
				if !ok {
					return fmt.Errorf("回滚恢复后的 [%s] 不是有效表结构，已拒绝写入", patch.Section)
				}
				expectedKeys := make(map[string]int64, len(patch.RestoreEntries))
				for _, entry := range patch.RestoreEntries {
					expectedKeys[entry.Key] = entry.Value
					got, ok := secMap[entry.Key].(int64)
					if !ok || got != entry.Value {
						return fmt.Errorf("回滚恢复后的 %s.%s 校验不一致，已拒绝写入", patch.Section, entry.Key)
					}
				}
				for _, alias := range patch.Aliases {
					if _, want := expectedKeys[alias]; !want {
						if _, present := secMap[alias]; present {
							return fmt.Errorf("回滚恢复后的 [%s] 存在多余别名键 %s，已拒绝写入", patch.Section, alias)
						}
					}
				}
				gotOrdered := ReadDiskTOMLIntEntriesOrdered([]byte(normalized), doc, patch.Section, append([]string{patch.Canonical}, patch.Aliases...))
				if !sameTOMLIntEntries(gotOrdered, patch.RestoreEntries) {
					return fmt.Errorf("回滚恢复后的 [%s] 键顺序校验不一致，已拒绝写入", patch.Section)
				}
			} else {
				if patch.KeepEmptySection {
					if !exists {
						return fmt.Errorf("回滚后丢失原有的 [%s] 表，已拒绝写入", patch.Section)
					}
					if _, ok := secVal.(map[string]any); !ok {
						return fmt.Errorf("回滚后的 [%s] 不是有效表结构，已拒绝写入", patch.Section)
					}
				}
				if exists {
					if secMap, ok := secVal.(map[string]any); ok {
						if _, present := secMap[patch.Canonical]; present {
							return fmt.Errorf("回滚删除 %s.%s 后仍残留该键，已拒绝写入", patch.Section, patch.Canonical)
						}
						for _, alias := range patch.Aliases {
							if _, present := secMap[alias]; present {
								return fmt.Errorf("回滚删除 %s.%s 后仍残留别名键 %s，已拒绝写入", patch.Section, patch.Canonical, alias)
							}
						}
					}
				}
			}
		}
	}

	return nil
}

func FormatTOMLString(value string) string {
	var buf strings.Builder
	buf.Grow(len(value) + 2)
	buf.WriteByte('"')
	for _, r := range value {
		switch r {
		case '\\':
			buf.WriteString(`\\`)
		case '"':
			buf.WriteString(`\"`)
		case '\b':
			buf.WriteString(`\b`)
		case '\t':
			buf.WriteString(`\t`)
		case '\n':
			buf.WriteString(`\n`)
		case '\f':
			buf.WriteString(`\f`)
		case '\r':
			buf.WriteString(`\r`)
		default:
			if r < 0x20 || r == 0x7f {
				fmt.Fprintf(&buf, `\u%04X`, r)
			} else {
				buf.WriteRune(r)
			}
		}
	}
	buf.WriteByte('"')
	return buf.String()
}

func FormatTOMLKey(key string) string {
	return FormatTOMLString(key)
}
