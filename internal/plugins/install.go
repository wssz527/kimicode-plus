package plugins

import (
	"archive/zip"
	"bytes"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"enhancedkimi/internal/pluginpackage"
	"enhancedkimi/internal/redact"
)

const (
	unpackFileLimit  = pluginpackage.MaxArchiveFileBytes
	unpackTotalLimit = pluginpackage.MaxArchiveExtractedBytes
	zipLimit         = pluginpackage.MaxArchiveBytes
)

// InstallRequest is what the plugin page sends. Root is a folder or a zip on
// disk that the user picked; the core never downloads anything.
//
// Capabilities is the set the user confirmed. It is a pointer so the core can
// tell "the user confirmed exactly these capabilities" from "the user confirmed
// nothing", which would otherwise be indistinguishable from an omitted field and
// would silently grant everything the manifest asks for.
type InstallRequest struct {
	Root              string    `json:"root"`
	PackageDigest     string    `json:"packageDigest"`
	Capabilities      *[]string `json:"capabilities"`
	ConfirmPrivileged bool      `json:"confirmPrivileged,omitempty"`
}

// PackagePreview is what the plugin page shows before asking for consent. It
// validates the package and reports the declared capabilities without installing
// anything, so a user decides from what the plugin actually asked for.
type PackagePreview struct {
	PlatformLimitations    []PlatformLimitation `json:"platformLimitations,omitempty"`
	PackageDigest          string               `json:"packageDigest"`
	ID                     string               `json:"id"`
	Name                   string               `json:"name"`
	Version                string               `json:"version"`
	Description            string               `json:"description,omitempty"`
	Author                 string               `json:"author,omitempty"`
	License                string               `json:"license,omitempty"`
	HostVersions           []string             `json:"hostVersions"`
	Capabilities           []string             `json:"capabilities"`
	Compatible             bool                 `json:"compatible"`
	Installed              bool                 `json:"installed"`
	Source                 string               `json:"source"`
	Upstream               string               `json:"upstream,omitempty"`
	APIVersion             int                  `json:"apiVersion"`
	PrivilegedCapabilities []string             `json:"privilegedCapabilities,omitempty"`
	HasNotice              bool                 `json:"hasNotice,omitempty"`
	PluginUpstream
}

// Preview validates a package exactly as Install would, but writes nothing.
func (m *Manager) Preview(ctx context.Context, root string) (PackagePreview, error) {
	staging, err := m.preparePackage(root)
	if err != nil {
		return PackagePreview{}, err
	}
	defer func() { _ = removePluginDir(staging.dir) }()
	if err := staging.validate(); err != nil {
		return PackagePreview{}, err
	}
	staging.digest, err = localDirectoryDigest(staging.pluginDir())
	if err != nil {
		return PackagePreview{}, apiError(http.StatusBadRequest, "PLUGIN_PACKAGE_INVALID", redact.Text(err.Error()))
	}
	manifest := staging.manifest
	m.mu.Lock()
	_, installed := m.entries[manifest.ID]
	compatible := m.compatible(manifest)
	m.mu.Unlock()
	capabilities := manifest.CapabilityNames()
	return PackagePreview{
		PackageDigest: staging.digest, ID: manifest.ID, Name: manifest.Name, Version: manifest.Version,
		Description: manifest.Description, Author: manifest.Author, License: manifest.License,
		HostVersions: manifest.HostVersions, APIVersion: manifest.APIVersion,
		Capabilities: capabilities, PrivilegedCapabilities: privilegedNames(capabilities),
		PlatformLimitations: pluginPlatformLimitations(m.platformFor(ctx), capabilities, manifest.ExecutionMode),
		Compatible:          compatible, Installed: installed, Source: SourceLocal,
		Upstream: upstreamLabel(manifest), PluginUpstream: manifest.upstreamMetadata(),
		HasNotice: hasNotice(staging.pluginDir()),
	}, nil
}

type stagedPackage struct {
	dir      string
	manifest Manifest
	data     []byte
	digest   string
}

func (p stagedPackage) pluginDir() string { return filepath.Join(p.dir, "plugin") }

func (m *Manager) preparePackage(root string) (_ stagedPackage, resultErr error) {
	root = strings.TrimSpace(root)
	if root == "" {
		return stagedPackage{}, apiError(http.StatusBadRequest, "PLUGIN_SOURCE_REQUIRED", "请选择插件文件夹或 zip")
	}
	info, err := os.Stat(root)
	if err != nil {
		return stagedPackage{}, apiError(http.StatusBadRequest, "PLUGIN_SOURCE_MISSING", "插件来源不存在或无法读取")
	}
	parent := m.dataDir
	if parent == "" {
		parent = os.TempDir()
	}
	staging, err := os.MkdirTemp(parent, ".plugin-package-*")
	if err != nil {
		return stagedPackage{}, apiError(http.StatusInternalServerError, "PLUGIN_STORAGE_UNAVAILABLE", "无法准备插件暂存目录")
	}
	defer func() {
		if resultErr != nil {
			_ = removePluginDir(staging)
		}
	}()
	pkg := stagedPackage{dir: staging}
	if info.IsDir() {
		err = copyTree(root, pkg.pluginDir())
	} else {
		err = extractZip(root, pkg.pluginDir())
	}
	if err != nil {
		var pluginErr *Error
		if errors.As(err, &pluginErr) {
			return stagedPackage{}, pluginErr
		}
		return stagedPackage{}, apiError(http.StatusBadRequest, "PLUGIN_PACKAGE_INVALID", redact.Text(err.Error()))
	}
	return pkg, nil
}

func (pkg *stagedPackage) validate() (err error) {
	pkg.data, err = os.ReadFile(filepath.Join(pkg.pluginDir(), "plugin.json"))
	if err != nil {
		return apiError(http.StatusBadRequest, "PLUGIN_MANIFEST_MISSING", "插件包缺少 plugin.json")
	}
	pkg.manifest, err = ParseManifest(pkg.data)
	if err != nil {
		return apiError(http.StatusBadRequest, "PLUGIN_MANIFEST_INVALID", redact.Text(err.Error()))
	}
	if err = pkg.manifest.ValidateFiles(pkg.pluginDir()); err != nil {
		return apiError(http.StatusBadRequest, "PLUGIN_FILES_INVALID", redact.Text(err.Error()))
	}
	return nil
}

func packageChanged() error {
	return apiError(http.StatusConflict, "PLUGIN_PACKAGE_CHANGED", "插件包在预览后发生了变化，请重新预览")
}

// Install copies a plugin folder or zip into <dataDir>/plugins/<id>, validates
// the copy, and stores the granted capabilities. The capabilities are the set the
// user confirmed after Preview; a request without them is refused rather than
// defaulted, because defaulting would grant whatever the manifest asked for
// without the user ever seeing it.
func (m *Manager) Install(ctx context.Context, request InstallRequest) (Plugin, error) {
	if m.safe() {
		return Plugin{}, apiError(http.StatusConflict, "SAFE_MODE", "安全模式不允许安装插件")
	}
	if request.Capabilities == nil {
		return Plugin{}, apiError(http.StatusBadRequest, "PLUGIN_CONSENT_REQUIRED", "安装前需要先查看并确认插件申请的能力")
	}
	digest, err := hex.DecodeString(request.PackageDigest)
	if err != nil || len(digest) != sha256.Size {
		return Plugin{}, apiError(http.StatusBadRequest, "PLUGIN_PACKAGE_DIGEST_REQUIRED", "安装前需要先预览插件包")
	}
	if m.pluginsDir() == "" {
		return Plugin{}, apiError(http.StatusConflict, "PLUGIN_STORAGE_UNAVAILABLE", "没有可用的数据目录，无法安装插件")
	}
	pkg, err := m.preparePackage(request.Root)
	if err != nil {
		var pluginErr *Error
		if errors.As(err, &pluginErr) && pluginErr.Status == http.StatusBadRequest && pluginErr.Code != "PLUGIN_SOURCE_REQUIRED" {
			return Plugin{}, packageChanged()
		}
		return Plugin{}, err
	}
	defer func() { _ = removePluginDir(pkg.dir) }()
	pkg.digest, err = localDirectoryDigest(pkg.pluginDir())
	if err != nil || pkg.digest != strings.ToLower(request.PackageDigest) {
		return Plugin{}, packageChanged()
	}
	if err := pkg.validate(); err != nil {
		return Plugin{}, err
	}
	if !request.ConfirmPrivileged {
		for _, name := range *request.Capabilities {
			if RequiresPrivilege(strings.TrimSpace(name)) {
				return Plugin{}, apiError(http.StatusBadRequest, "PLUGIN_PRIVILEGED_CONFIRM_REQUIRED", "授予高权限能力前需要明确确认风险")
			}
		}
	}
	grants, err := m.resolveGrants(pkg.manifest, *request.Capabilities)
	if err != nil {
		return Plugin{}, err
	}
	item, host, err := m.commitLocalInstall(ctx, pkg, grants)
	if err != nil {
		return Plugin{}, err
	}
	_ = recordActivity(ctx, m.db, item.manifest.ID, ActivityInstall, "已从本地安装 "+item.manifest.Name+" "+item.manifest.Version, item.installed)
	m.notifyChange()
	return m.present(item, host), nil
}

func (m *Manager) commitLocalInstall(ctx context.Context, pkg stagedPackage, grants Grants) (entry, string, error) {
	m.installMu.Lock()
	defer m.installMu.Unlock()
	return m.commitLocalInstallLocked(ctx, pkg, grants)
}

// prepareFreshInstall runs under installMu before replacing a tombstone.
// Recovery treats a staged blob directory next to a live install as an
// interrupted uninstall. Never let an older deletion reappear under a new
// install with the same ID. A retained (non-staged) data directory is untouched.
func (m *Manager) prepareFreshInstall(ctx context.Context, id, source, target string) error {
	var tombstone bool
	err := m.db.QueryRowContext(ctx, "SELECT tombstone FROM plugin_installs WHERE id=?", id).Scan(&tombstone)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return apiError(http.StatusInternalServerError, "PLUGIN_STATE_UNAVAILABLE", "无法读取插件卸载状态")
	}
	if err == nil && !tombstone {
		return apiError(http.StatusConflict, "PLUGIN_UNINSTALL_PENDING", "插件仍有安装记录，请重启完成恢复后再安装")
	}
	if err := removePluginDir(uninstallPendingDir(target)); err != nil {
		return apiError(http.StatusInternalServerError, "PLUGIN_UNINSTALL_FAILED", "无法清理上次卸载的插件文件，请解除文件占用后重试")
	}
	if tombstone {
		if err := m.clearPendingUpdateFiles(id, target); err != nil {
			return apiError(http.StatusInternalServerError, "PLUGIN_UNINSTALL_FAILED", "无法清理上次卸载遗留的插件更新记录，请稍后重试")
		}
	}
	if m.dataRoot != nil {
		if err := m.finishPluginBlobDirRemoval(".removing-" + blobScopeDirName(source, id)); err != nil {
			return apiError(http.StatusInternalServerError, "PLUGIN_UNINSTALL_FAILED", "无法清理上次卸载的插件文件存储，请解除文件占用后重试")
		}
	}
	return nil
}

func (m *Manager) commitLocalInstallLocked(ctx context.Context, pkg stagedPackage, grants Grants) (installed entry, host string, installErr error) {
	if m.safe() {
		return entry{}, "", apiError(http.StatusConflict, "SAFE_MODE", "安全模式已阻止安装插件")
	}
	manifest := pkg.manifest
	target := filepath.Join(m.pluginsDir(), manifest.DataDirName())
	if err := os.MkdirAll(m.pluginsDir(), 0o700); err != nil {
		return entry{}, "", apiError(http.StatusInternalServerError, "PLUGIN_STORAGE_UNAVAILABLE", "无法创建插件目录")
	}
	m.mu.Lock()
	live := m.entries[manifest.ID]
	pendingUpdate := live != nil && live.pendingUpdate != nil
	m.mu.Unlock()
	if live == nil {
		if err := m.prepareFreshInstall(ctx, manifest.ID, SourceLocal, target); err != nil {
			return entry{}, "", err
		}
	}
	if pendingUpdate {
		return entry{}, "", apiError(http.StatusConflict, "PLUGIN_UPDATE_PENDING_ACTIVATION", "插件仍有未完成的更新事务，请先完成确认或重启恢复后再安装")
	}
	if _, err := os.Lstat(updateTxPath(target)); err == nil {
		return entry{}, "", apiError(http.StatusConflict, "PLUGIN_UPDATE_PENDING_ACTIVATION", "插件仍有待处理的更新事务，请重启完成恢复后再安装")
	} else if !os.IsNotExist(err) {
		return entry{}, "", apiError(http.StatusInternalServerError, "PLUGIN_INSTALL_FAILED", "无法检查插件更新事务")
	}
	if _, err := os.Lstat(target + ".previous"); err == nil {
		return entry{}, "", apiError(http.StatusConflict, "PLUGIN_INSTALL_RECOVERY_PENDING", "检测到上次安装保留的旧版本备份，请重启完成恢复后再安装")
	} else if !os.IsNotExist(err) {
		return entry{}, "", apiError(http.StatusInternalServerError, "PLUGIN_INSTALL_FAILED", "无法检查插件备份目录")
	}
	if live != nil && m.enabled(manifest.ID) {
		m.mu.Lock()
		previous := *live
		m.mu.Unlock()
		if err := m.disable(ctx, manifest.ID); err != nil {
			return entry{}, "", err
		}
		// A transient Windows lock can prevent the very first rename after
		// disabling. Only resume the original, verified local package after
		// the commit lock below is released. installMu still serializes intent.
		defer func() {
			if installErr == nil || previous.source != SourceLocal || previous.installDigest == "" || m.safe() {
				return
			}
			m.mu.Lock()
			unchanged := m.entries[manifest.ID] == live && !m.closed && live.state == StateDisabled
			m.mu.Unlock()
			if !unchanged {
				return
			}
			if digest, err := localDirectoryDigest(previous.dir); err != nil || digest != previous.installDigest {
				return
			}
			restoreCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
			defer cancel()
			if _, err := m.enable(restoreCtx, manifest.ID, previous.forced); err != nil {
				installErr = errors.Join(installErr, fmt.Errorf("重新启用原插件失败：%w", err))
			}
		}()
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.closed {
		return entry{}, "", m.closedError()
	}
	if item := m.entries[manifest.ID]; item != nil {
		if item.uninstallFailed {
			return entry{}, "", apiError(http.StatusConflict, "PLUGIN_UNINSTALL_PENDING", "该插件存在未完成的卸载记录，请先重试卸载后再安装")
		}
		if item.state == StateEnabled {
			return entry{}, "", apiError(http.StatusConflict, "PLUGIN_INSTALL_FAILED", "插件正在运行，请先停用后重试安装")
		}
	}
	backup := ""
	if _, err := os.Lstat(target); err == nil {
		backup = target + ".previous"
		if err := removePluginDir(backup); err != nil {
			return entry{}, "", apiError(http.StatusInternalServerError, "PLUGIN_INSTALL_FAILED", "无法清理上次安装的备份")
		}
		if err := renamePluginDir(target, backup); err != nil {
			return entry{}, "", apiError(http.StatusInternalServerError, "PLUGIN_INSTALL_FAILED", "无法替换现有插件文件")
		}
	} else if !os.IsNotExist(err) {
		return entry{}, "", apiError(http.StatusInternalServerError, "PLUGIN_INSTALL_FAILED", "无法检查现有插件文件")
	}
	if err := renamePluginDir(pkg.pluginDir(), target); err != nil {
		if backup != "" {
			if restoreErr := restoreLocalInstall(target, backup); restoreErr != nil {
				return entry{}, "", apiError(http.StatusInternalServerError, "PLUGIN_INSTALL_FAILED", "无法写入插件文件，且未能恢复旧版本："+redact.Text(restoreErr.Error()))
			}
		}
		return entry{}, "", apiError(http.StatusInternalServerError, "PLUGIN_INSTALL_FAILED", "无法写入插件文件")
	}
	digest, err := localDirectoryDigest(target)
	if err != nil {
		if restoreErr := restoreLocalInstall(target, backup); restoreErr != nil {
			return entry{}, "", apiError(http.StatusInternalServerError, "PLUGIN_INSTALL_FAILED", "无法校验安装后的插件文件，且未能恢复旧版本："+redact.Text(restoreErr.Error()))
		}
		return entry{}, "", apiError(http.StatusInternalServerError, "PLUGIN_INSTALL_FAILED", "无法校验安装后的插件文件")
	}

	if digest != pkg.digest {
		if restoreErr := restoreLocalInstall(target, backup); restoreErr != nil {
			return entry{}, "", apiError(http.StatusInternalServerError, "PLUGIN_INSTALL_FAILED", "插件包在预览后发生了变化，且未能恢复旧版本："+redact.Text(restoreErr.Error()))
		}
		return entry{}, "", packageChanged()
	}

	now := m.now()
	item := entry{
		manifest: manifest, grants: grants, declared: manifest.CapabilityNames(),
		source: SourceLocal, dir: target, installDigest: digest, state: StateDisabled, updated: now, installed: now,
	}
	stored := record{
		id: manifest.ID, name: manifest.Name, version: manifest.Version,
		manifest: pkg.data, capabilities: grants.Names(), source: SourceLocal, installDigest: digest,
		state: StateDisabled, installedAt: now, updatedAt: now,
	}
	if err := saveRecord(ctx, m.db, stored); err != nil {
		if restoreErr := restoreLocalInstall(target, backup); restoreErr != nil {
			return entry{}, "", apiError(http.StatusInternalServerError, "PLUGIN_INSTALL_FAILED", "无法保存插件安装状态，且未能恢复旧版本："+redact.Text(restoreErr.Error()))
		}
		return entry{}, "", apiError(http.StatusInternalServerError, "PLUGIN_STATE_UNAVAILABLE", "无法保存插件安装状态")
	}
	if backup != "" {
		if err := removePluginDir(backup); err != nil {
			_ = recordActivity(ctx, m.db, manifest.ID, ActivityError, "旧插件备份未能清理："+redact.Text(err.Error()), now)
		}
	}
	item.revision = m.nextRevisionLocked()
	m.entries[manifest.ID] = &item
	if !contains(m.order, manifest.ID) {
		m.order = append(m.order, manifest.ID)
		sortStrings(m.order)
	}
	return item, m.host, nil
}

func restoreLocalInstall(target, backup string) error {
	if err := removePluginDir(target); err != nil {
		return fmt.Errorf("remove replacement plugin files: %w", err)
	}
	if backup != "" {
		if err := renamePluginDir(backup, target); err != nil {
			return fmt.Errorf("restore previous plugin files: %w", err)
		}
	}
	return nil
}

func sortStrings(list []string) {
	for i := 1; i < len(list); i++ {
		for j := i; j > 0 && list[j] < list[j-1]; j-- {
			list[j], list[j-1] = list[j-1], list[j]
		}
	}
}

// resolveGrants narrows the manifest declaration to what the user accepted. A
// capability the user did not confirm is not silently granted, and a capability
// that is not declared at all cannot be granted.
func (m *Manager) resolveGrants(manifest Manifest, accepted []string) (Grants, error) {
	declared, err := ParseCapabilities(manifest.Capabilities)
	if err != nil {
		return Grants{}, apiError(http.StatusBadRequest, "PLUGIN_MANIFEST_INVALID", redact.Text(err.Error()))
	}
	// An explicitly empty list is a real decision: the user installed the plugin
	// but granted nothing, so it can mount only what needs no capability.
	granted, err := ParseCapabilities(accepted)
	if err != nil {
		return Grants{}, apiError(http.StatusBadRequest, "PLUGIN_CAPABILITY_INVALID", redact.Text(err.Error()))
	}
	for _, name := range granted.Names() {
		if !contains(declared.Names(), name) {
			return Grants{}, apiError(http.StatusBadRequest, "PLUGIN_CAPABILITY_UNDECLARED", "插件清单没有声明 "+name+"，不能授予")
		}
	}
	return granted, nil
}

// copyTree copies a plugin folder. Symbolic links are refused: a link would let
// the package point outside its own directory after installation.
func copyTree(source, target string) error {
	var total int64
	return filepath.WalkDir(source, func(current string, entry os.DirEntry, err error) error {
		if err != nil {
			return err
		}
		relative, err := filepath.Rel(source, current)
		if err != nil {
			return err
		}
		if relative == "." {
			return os.MkdirAll(target, 0o700)
		}
		if strings.HasPrefix(entry.Name(), ".") && entry.IsDir() {
			return filepath.SkipDir
		}
		destination := filepath.Join(target, relative)
		if entry.IsDir() {
			return os.MkdirAll(destination, 0o700)
		}
		if entry.Type()&os.ModeSymlink != 0 {
			return fmt.Errorf("插件包不能包含符号链接：%s", relative)
		}
		if !entry.Type().IsRegular() {
			return fmt.Errorf("插件包包含非普通文件：%s", relative)
		}
		info, err := entry.Info()
		if err != nil {
			return err
		}
		if info.Size() > unpackFileLimit {
			return fmt.Errorf("文件 %s 超过 %d 字节", relative, unpackFileLimit)
		}
		total += info.Size()
		if total > unpackTotalLimit {
			return fmt.Errorf("插件包超过 %d 字节", unpackTotalLimit)
		}
		return copyFile(current, destination)
	})
}

func copyFile(source, target string) error {
	in, err := os.Open(source)
	if err != nil {
		return err
	}
	defer in.Close()
	return writeStagedFile(target, io.LimitReader(in, unpackFileLimit+1))
}

func writeStagedFile(target string, in io.Reader) error {
	out, err := os.OpenFile(target, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
	if err != nil {
		return err
	}
	n, err := io.Copy(out, in)
	if closeErr := out.Close(); err == nil {
		err = closeErr
	}
	if n > unpackFileLimit {
		return fmt.Errorf("文件超过 %d 字节", unpackFileLimit)
	}
	return err
}

func extractZip(source, target string) error {
	file, err := os.Open(source)
	if err != nil {
		return err
	}
	defer file.Close()
	info, err := file.Stat()
	if err != nil {
		return err
	}
	if info.Size() > zipLimit {
		return fmt.Errorf("zip 超过 %d 字节", zipLimit)
	}
	reader, err := zip.NewReader(file, info.Size())
	if err != nil {
		return errors.New("无法读取 zip：文件损坏或不是 zip 格式")
	}
	return pluginpackage.WalkZip(reader, func(name string, r io.Reader) error {
		relative, err := filepath.Localize(name)
		if err != nil {
			return err
		}
		dst := filepath.Join(target, relative)
		if err := os.MkdirAll(filepath.Dir(dst), 0700); err != nil {
			return err
		}
		return writeStagedFile(dst, r)
	})
}

// ReleaseBundled installs or upgrades the plugins embedded in the binary. Three
// rules make it safe to run on every start:
//
//   - a tombstone wins: a bundled plugin the user uninstalled is never released;
//   - a newer embedded version replaces an older bundled install, keeping the
//     granted capabilities and the private storage, and restoring the old files
//     if the replacement fails;
//   - an existing install at the same or a newer version is left alone, so a
//     user's edits are not overwritten on every launch.
func (m *Manager) ReleaseBundled(ctx context.Context, bundled map[string]map[string][]byte) error {
	if m.pluginsDir() == "" {
		return nil
	}
	m.installMu.Lock()
	defer m.installMu.Unlock()
	tombstones, err := m.tombstones(ctx)
	if err != nil {
		return err
	}
	if err = os.MkdirAll(m.pluginsDir(), 0o700); err != nil {
		return err
	}
	for id, files := range bundled {
		target := filepath.Join(m.pluginsDir(), id)
		if tombstones[id] {
			_ = removePluginDir(uninstallPendingDir(target))
			continue
		}
		m.mu.Lock()
		existingEntry := m.entries[id]
		local := existingEntry != nil && existingEntry.source == SourceLocal
		pendingUninstall := existingEntry != nil && existingEntry.uninstallFailed
		// A faulted, corrupt or mid-activation install keeps whatever the update
		// transaction left on disk. Rewriting it here would delete a rollback
		// backup or re-enable a version the renderer just failed to activate.
		faulted := existingEntry != nil && (existingEntry.state == StateFaulted || existingEntry.state == StateCorrupt || existingEntry.pendingUpdate != nil)
		txInterrupted := false
		if _, txErr := os.Lstat(updateTxPath(target)); txErr == nil {
			txInterrupted = true
		}
		m.mu.Unlock()
		if pendingUninstall {
			continue
		}
		if faulted || txInterrupted {
			continue
		}
		manifest, err := bundledManifest(id, files)
		if err != nil {
			return err
		}
		targetExists := false
		if _, statErr := os.Stat(target); statErr == nil {
			targetExists = true
		} else if !os.IsNotExist(statErr) {
			return fmt.Errorf("inspect bundled plugin %s: %w", id, statErr)
		}
		if targetExists {
			existing, versionErr := readInstalledVersion(target)
			if versionErr != nil {
				if local {
					continue
				}
				// A directory the core cannot read is the user's to inspect, not
				// ours to overwrite: it is marked corrupt and left in place.
				if err = m.adopt(ctx, id, target, SourceBundled); err != nil {
					return err
				}
				continue
			}
			if !newerVersion(manifest.Version, existing) {
				if existingEntry != nil && (local || existingEntry.manifest.Version == existing) {
					continue
				}
				digest := ContentDigest(files)
				if !digestMatches(target, digest, nil) {
					digest = ""
				}
				if err = m.adoptWithDigest(ctx, id, target, SourceBundled, digest, true); err != nil {
					return err
				}
				continue
			}
			if err = m.upgradeBundled(ctx, id, target, manifest, files); err != nil {
				// The upgrade already restored the previous files; the old version
				// keeps running and the failure is reported, not propagated as a
				// reason to abandon every other plugin.
				_ = m.markUpgradeFailure(ctx, id, err)
			}
			continue
		}
		if err = writeBundle(target, files); err != nil {
			_ = removePluginDir(target)
			return fmt.Errorf("release bundled plugin %s: %w", id, err)
		}
		if err = m.adoptWithDigest(ctx, id, target, SourceBundled, ContentDigest(files), true); err != nil {
			_ = removePluginDir(target)
			return err
		}
	}
	return nil
}

func bundledManifest(id string, files map[string][]byte) (Manifest, error) {
	data, ok := files["plugin.json"]
	if !ok {
		return Manifest{}, fmt.Errorf("bundled plugin %s has no plugin.json", id)
	}
	manifest, err := ParseManifest(data)
	if err != nil {
		return Manifest{}, fmt.Errorf("bundled plugin %s: %w", id, err)
	}
	return manifest, nil
}

// readInstalledVersion reports the version a directory currently holds. A missing
// manifest is reported as an error so the caller falls through to a fresh write.
func readInstalledVersion(dir string) (string, error) {
	data, err := os.ReadFile(filepath.Join(dir, "plugin.json"))
	if err != nil {
		return "", err
	}
	if bytes.HasPrefix(data, utf8BOM) {
		data = data[len(utf8BOM):]
	}
	var header struct {
		Version string `json:"version"`
	}
	if err := json.Unmarshal(data, &header); err != nil || header.Version == "" {
		return "", errors.New("installed manifest is unreadable")
	}
	return header.Version, nil
}

// newerVersion reports whether candidate is strictly newer than current. The
// comparison is numeric per component, so 1.0.10 is newer than 1.0.9.
func newerVersion(candidate, current string) bool {
	left := strings.Split(candidate, ".")
	right := strings.Split(current, ".")
	for index := 0; index < len(left) || index < len(right); index++ {
		var a, b int
		if index < len(left) {
			a, _ = strconv.Atoi(left[index])
		}
		if index < len(right) {
			b, _ = strconv.Atoi(right[index])
		}
		if a != b {
			return a > b
		}
	}
	return false
}

// upgradeBundled swaps in a new bundled version while preserving the grant and
// the storage. Files are staged next to the target and swapped by rename, so a
// failure leaves the previous version intact.
func (m *Manager) upgradeBundled(ctx context.Context, id, target string, manifest Manifest, files map[string][]byte) error {
	staging := target + ".upgrade"
	previous := target + ".previous"
	if err := removePluginDir(staging); err != nil {
		return err
	}
	if err := removePluginDir(previous); err != nil {
		return err
	}
	if err := writeBundle(staging, files); err != nil {
		_ = removePluginDir(staging)
		return err
	}
	if err := manifest.ValidateFiles(staging); err != nil {
		_ = removePluginDir(staging)
		return err
	}
	m.mu.Lock()
	live := m.entries[id]
	wasLive := live != nil && live.state == StateEnabled
	// The enable decision is what has to survive the swap. A running plugin is
	// always a desired one, but a desired plugin that was blocked by a transient
	// failure must come back too, so both are read before anything is stopped.
	wanted := live != nil && live.enabled
	m.mu.Unlock()
	if wasLive {
		if err := m.disableInternal(ctx, id, false); err != nil {
			_ = removePluginDir(staging)
			return err
		}
	}
	resumeOld := func(cause error) error {
		_ = removePluginDir(staging)
		if wasLive {
			_, err := m.enable(context.WithoutCancel(ctx), id, true)
			return errors.Join(cause, err)
		}
		return cause
	}
	if err := renamePluginDir(target, previous); err != nil {
		return resumeOld(err)
	}
	if err := renamePluginDir(staging, target); err != nil {
		if restoreErr := replacePluginDirWithBackup(target, previous); restoreErr != nil {
			return errors.Join(err, restoreErr)
		}
		return resumeOld(err)
	}
	if err := m.adoptWithDigest(ctx, id, target, SourceBundled, ContentDigest(files), false); err != nil {
		if restoreErr := restoreLocalInstall(target, previous); restoreErr != nil {
			return errors.Join(err, restoreErr)
		}
		if wanted {
			_, _ = m.enable(ctx, id, true)
		}
		return err
	}
	if err := removePluginDir(previous); err != nil {
		_ = recordActivity(ctx, m.db, id, ActivityError, "预装插件已升级，但旧版本备份未能清理："+redact.Text(err.Error()), m.now())
	}
	_ = recordActivity(ctx, m.db, id, ActivityUpgrade, "预装插件已升级到 "+manifest.Version, m.now())
	if wanted {
		// The upgrade replaced the files, not the user's decision. Grants were
		// carried over by adopt, so the plugin goes back to the state it had.
		if _, err := m.enable(ctx, id, true); err != nil {
			_ = m.markUpgradeFailure(ctx, id, err)
		}
	}
	return nil
}

func (m *Manager) markUpgradeFailure(ctx context.Context, id string, err error) error {
	message := "预装插件升级失败，保持原版本：" + redact.Text(err.Error())
	m.mu.Lock()
	if item := m.entries[id]; item != nil {
		item.errText = message
		item.updated = m.now()
	}
	m.mu.Unlock()
	return recordActivity(ctx, m.db, id, ActivityError, message, m.now())
}

// RestoreBundled clears the tombstone of a plugin the user uninstalled and
// releases the embedded copy again. It is the explicit path behind "恢复预装插件".
func (m *Manager) RestoreBundled(ctx context.Context, id string, files map[string][]byte) (Plugin, error) {
	if m.pluginsDir() == "" {
		return Plugin{}, apiError(http.StatusConflict, "PLUGIN_STORAGE_UNAVAILABLE", "没有可用的数据目录")
	}
	m.installMu.Lock()
	defer m.installMu.Unlock()
	manifest, err := bundledManifest(id, files)
	if err != nil || manifest.ID != id {
		return Plugin{}, apiError(http.StatusNotFound, "PLUGIN_NOT_BUNDLED", "没有这个预装插件")
	}
	if _, live := m.Get(manifest.ID); live {
		return Plugin{}, apiError(http.StatusConflict, "PLUGIN_ALREADY_INSTALLED", "插件已经安装")
	}
	target := filepath.Join(m.pluginsDir(), id)
	if err := m.prepareFreshInstall(ctx, id, SourceBundled, target); err != nil {
		return Plugin{}, err
	}
	for _, path := range []string{updateTxPath(target), target + ".previous"} {
		if _, err := os.Lstat(path); !os.IsNotExist(err) {
			return Plugin{}, apiError(http.StatusConflict, "PLUGIN_INSTALL_RECOVERY_PENDING", "插件存在待恢复的更新记录，请重启后再恢复预装插件")
		}
	}
	if err := removePluginDir(target); err != nil {
		return Plugin{}, apiError(http.StatusInternalServerError, "PLUGIN_RESTORE_FAILED", "无法清理旧文件")
	}
	if err := writeBundle(target, files); err != nil {
		_ = removePluginDir(target)
		return Plugin{}, apiError(http.StatusInternalServerError, "PLUGIN_RESTORE_FAILED", "无法写入预装插件文件")
	}
	if err := manifest.ValidateFiles(target); err != nil {
		_ = removePluginDir(target)
		return Plugin{}, apiError(http.StatusConflict, "PLUGIN_FILES_INVALID", redact.Text(err.Error()))
	}
	if err := m.adoptWithDigest(ctx, id, target, SourceBundled, ContentDigest(files), false); err != nil {
		_ = removePluginDir(target)
		return Plugin{}, err
	}
	_ = recordActivity(ctx, m.db, id, ActivityRestore, "已恢复预装插件", m.now())
	return m.Get2(id), nil
}

// adopt records a plugin directory the core found on disk. A file that fails
// validation is kept and marked corrupt rather than deleted, because deleting a
// user's files to tidy a scan is not the core's decision to make.
func (m *Manager) adopt(ctx context.Context, id, dir, source string) error {
	return m.adoptWithDigest(ctx, id, dir, source, "", false)
}

func (m *Manager) adoptWithDigest(ctx context.Context, id, dir, source, trustedDigest string, autoEnable bool) error {
	data, err := os.ReadFile(filepath.Join(dir, "plugin.json"))
	if err != nil {
		return m.markCorrupt(ctx, id, dir, source, "插件目录缺少 plugin.json")
	}
	manifest, err := ParseManifest(data)
	if err != nil {
		return m.markCorrupt(ctx, id, dir, source, err.Error())
	}
	if manifest.ID != id {
		return m.markCorrupt(ctx, id, dir, source, "目录名与清单 id 不一致")
	}
	if err = manifest.ValidateFiles(dir); err != nil {
		return m.markCorrupt(ctx, id, dir, source, err.Error())
	}
	// The persisted install is the authority on what the user granted and asked
	// for. Rebuilding either from the manifest would re-widen a grant the user
	// narrowed and drop an enable decision every time a bundled copy is released.
	persisted, persistedErr := m.persistedInstall(ctx, id)
	if persistedErr != nil {
		return persistedErr
	}
	grants, err := ParseCapabilities(manifest.Capabilities)
	if err != nil {
		return m.markCorrupt(ctx, id, dir, source, err.Error())
	}
	desired := false
	state := StateDisabled
	var blockedReason string
	if autoEnable && persisted == nil && trustedDigest != "" && m.officialCatalogEntry(id).DefaultInstalled &&
		contains(m.officialCandidates(manifest, source), trustedDigest) && digestMatches(dir, trustedDigest, nil) {
		if m.safe() {
			state, blockedReason = StateBlocked, "安全模式已阻止插件启动。"
		} else if code, reason := m.checkEnableGates(ctx, id); code != "" {
			state, blockedReason = StateBlocked, reason
		} else {
			desired = true
		}
	}
	installDigest := trustedDigest
	var officialManifest []byte
	if persisted != nil {
		if source == SourceLocal && persisted.source == source {
			installDigest = persisted.installDigest
		} else if source == SourceBundled && persisted.source == SourceBundled && persisted.version == manifest.Version {
			if len(persisted.officialManifest) > 0 {
				installDigest = persisted.installDigest
				officialManifest = persisted.officialManifest
			} else if installDigest == "" {
				installDigest = persisted.installDigest
			}
		}
		if stored, storedErr := ParseCapabilities(persisted.capabilities); storedErr == nil {
			grants = stored
		}
		desired = persisted.desired
	}

	m.mu.Lock()
	existing := m.entries[id]
	if existing != nil && existing.state == StateEnabled {
		// A rescan must not disturb a running plugin.
		m.mu.Unlock()
		return nil
	}
	now := m.now()
	item := &entry{
		manifest: manifest, grants: grants, declared: manifest.CapabilityNames(),
		source: source, dir: dir, installDigest: installDigest, officialManifest: officialManifest,
		state: state, errText: blockedReason, enabled: desired,
		forced:  desired && !m.compatible(manifest),
		updated: now, installed: now,
	}
	if existing != nil {
		item.installed = existing.installed
		if existing.state != StateDisabled {
			item.state = existing.state
			item.errText = existing.errText
		}
		// A faulted or corrupt entry must never come back enabled from a rescan,
		// and a pending update transaction still owns its rollback backup: keep
		// both, or the next launch re-enables the version that just failed.
		if existing.pendingUpdate != nil {
			item.pendingUpdate = existing.pendingUpdate
		}
		if existing.state == StateFaulted || existing.state == StateCorrupt {
			desired = false
			item.state = existing.state
			item.errText = existing.errText
			item.enabled = false
			item.forced = false
		}
	}
	// A plugin the user enabled goes back to running after a rescan, because that
	// is what the persisted record says and nothing about the rescan changed it.
	if desired && item.state != StateFaulted && item.state != StateCorrupt {
		if m.safe() {
			item.state, item.errText = StateBlocked, "安全模式已阻止插件启动。"
			item.enabled, item.forced = false, false
		} else {
			item.state = StateEnabled
			item.errText = ""
		}
	}

	stored := record{
		id: manifest.ID, name: manifest.Name, version: manifest.Version,
		manifest: data, capabilities: grants.Names(), source: source, installDigest: installDigest,
		officialManifest: officialManifest,
		desired:          item.state == StateEnabled, state: item.state, err: item.errText,
		installedAt: item.installed, updatedAt: now,
	}
	if item.pendingUpdate != nil && existing != nil && existing.pendingUpdate != nil {
		// The persisted record must not advertise an enable intent while an update
		// transaction is still deciding whether the new version or the old one
		// wins, or a restart would rebuild the entry as enabled and discard the
		// backup the transaction is protecting.
		stored.desired = false
	}
	if err := saveRecord(ctx, m.db, stored); err != nil {
		m.mu.Unlock()
		return err
	}
	item.revision = m.nextRevisionLocked()
	if item.state == StateEnabled {
		m.registerDeclarativeCommandsLocked(item)
	}
	m.entries[id] = item
	if !contains(m.order, id) {
		m.order = append(m.order, id)
		sortStrings(m.order)
	}
	m.mu.Unlock()
	return nil
}

// persistedInstall reads the record for one plugin. A missing record is not an
// error: it is what a first release of a bundled plugin looks like.
func (m *Manager) persistedInstall(ctx context.Context, id string) (*record, error) {
	records, err := loadRecords(ctx, m.db)
	if err != nil {
		return nil, apiError(http.StatusInternalServerError, "PLUGIN_STATE_UNAVAILABLE", "无法读取插件记录")
	}
	for index := range records {
		if records[index].id == id && !records[index].tombstone {
			return &records[index], nil
		}
	}
	return nil, nil
}

func (m *Manager) markCorrupt(ctx context.Context, id, dir, source, reason string) error {
	message := redact.Text(reason)
	// A corrupt directory is a file problem, not a permission decision. The
	// stored grant and the enable intent are carried over so fixing the files
	// restores what the user had agreed to, instead of silently widening it to
	// the manifest declaration on the next successful adopt.
	persisted, persistedErr := m.persistedInstall(ctx, id)
	desired := false
	capabilities := []string{}
	var grants Grants
	var installDigest string
	var officialManifest []byte
	if persistedErr == nil && persisted != nil && persisted.source == source {
		installDigest = persisted.installDigest
		desired = persisted.desired
		capabilities = persisted.capabilities
		// The signed official manifest is version-agnostic evidence about the
		// install channel; a corrupt directory says nothing against it, and
		// dropping it here would permanently demote an official plugin to
		// unprivileged after one unreadable file.
		officialManifest = persisted.officialManifest
		if parsed, parseErr := ParseCapabilities(persisted.capabilities); parseErr == nil {
			grants = parsed
		}
	}
	if grants.fixed == nil {
		grants = Grants{fixed: make(map[string]bool)}
	}
	m.mu.Lock()
	now := m.now()
	item := m.entries[id]
	if item == nil {
		item = &entry{manifest: Manifest{ID: id, Name: id}, dir: dir, installed: now}
		m.entries[id] = item
		if !contains(m.order, id) {
			m.order = append(m.order, id)
			sortStrings(m.order)
		}
	}
	item.grants = grants
	item.installDigest = installDigest
	item.officialManifest = officialManifest
	item.state = StateCorrupt
	item.enabled = desired
	item.errText = message
	item.source = source
	item.updated = now
	delete(m.tokens, id)
	m.mu.Unlock()
	_ = saveRecord(ctx, m.db, record{
		id: id, name: id, version: "0.0.0", manifest: mustJSON(map[string]any{"id": id}), capabilities: capabilities,
		source: source, installDigest: installDigest, officialManifest: officialManifest,
		desired: desired, state: StateCorrupt, err: message, installedAt: now, updatedAt: now,
	})
	_ = recordActivity(ctx, m.db, id, ActivityCorrupt, "插件异常已停用："+message, now)
	return nil
}

func writeBundle(target string, files map[string][]byte) error {
	for name, data := range files {
		cleaned := path.Clean(strings.ReplaceAll(name, "\\", "/"))
		if strings.HasPrefix(cleaned, "..") || path.IsAbs(cleaned) {
			return fmt.Errorf("bundle entry escapes plugin directory: %s", name)
		}
		destination := filepath.Join(target, filepath.FromSlash(cleaned))
		if err := os.MkdirAll(filepath.Dir(destination), 0o700); err != nil {
			return err
		}
		if err := os.WriteFile(destination, data, 0o600); err != nil {
			return err
		}
	}
	return nil
}

func (m *Manager) tombstones(ctx context.Context) (map[string]bool, error) {
	rows, err := m.db.QueryContext(ctx, `SELECT id FROM plugin_installs WHERE tombstone=1`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string]bool{}
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		out[id] = true
	}
	return out, rows.Err()
}
