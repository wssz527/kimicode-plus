package desktop

import (
	"bytes"
	"crypto/sha256"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
	"unicode/utf16"

	"enhancedkimi/internal/platform"
)

const windowsShortcutManifestName = "manifest.json"

// WindowsShortcutInfo describes an existing .lnk shortcut discovered on Windows.
type WindowsShortcutInfo struct {
	Path             string `json:"path"`
	TargetPath       string `json:"targetPath"`
	Arguments        string `json:"arguments"`
	WorkingDirectory string `json:"workingDirectory"`
	IconLocation     string `json:"iconLocation"`
	Location         string `json:"location"` // "start_menu" | "desktop"
	Elevated         bool   `json:"elevated,omitempty"`
}

// WindowsShortcutBackup records one backed-up original Kimi Code .lnk shortcut.
type WindowsShortcutBackup struct {
	OriginalPath    string `json:"originalPath"`
	BackupPath      string `json:"backupPath"`
	SHA256          string `json:"sha256"`
	OriginalTarget  string `json:"originalTarget"`
	OriginalArgs    string `json:"originalArgs"`
	OriginalWorkDir string `json:"originalWorkDir"`
	OriginalIcon    string `json:"originalIcon"`
	Location        string `json:"location"`
}

// WindowsShortcutManifest tracks the fixed launcher and every backed-up shortcut
// so one-click restore can put every Start Menu / Desktop shortcut back verbatim.
type WindowsShortcutManifest struct {
	Version        int                     `json:"version"`
	Enabled        bool                    `json:"enabled"`
	LauncherScript string                  `json:"launcherScript"`
	Executable     string                  `json:"executable"`
	KimiExecutable string                  `json:"kimiExecutable"`
	KimiHome       string                  `json:"kimiHome,omitempty"`
	DebugPort      int                     `json:"debugPort,omitempty"`
	UpdatedAt      string                  `json:"updatedAt"`
	Entries        []WindowsShortcutBackup `json:"entries"`
}

// WindowsLauncherConfig caches the verified installation for later launches.
// It is not an attach-state transaction and never grants trust by itself.
type WindowsLauncherConfig struct {
	DataDir            string `json:"dataDir"`
	Executable         string `json:"executable"`
	KimiExecutable     string `json:"kimiExecutable"`
	KimiHome           string `json:"kimiHome,omitempty"`
	DebugPort          int    `json:"debugPort,omitempty"`
	AllowDailyInstance bool   `json:"allowDailyInstance"`
	UpdatedAt          string `json:"updatedAt"`
}

// WindowsShortcutBackend abstracts reading and retargeting Windows .lnk files.
// On Windows this delegates to WScript.Shell via PowerShell; tests inject a fake.
type WindowsShortcutBackend interface {
	ListKimiShortcuts(kimiExecutable string) ([]WindowsShortcutInfo, error)
	RetargetShortcut(lnkPath, targetPath, arguments, workingDir, iconLocation string) error
}

type WindowsShortcutStateBackend interface {
	// ShortcutStillManaged reports whether the shortcut still points at the
	// launcher shim under this data directory. Comparing the full script path
	// prevents one data directory from restoring or retaking another's shortcut.
	ShortcutStillManaged(lnkPath, scriptPath string) (bool, error)
}

func windowsShortcutBackupDir(dataDir string) string {
	return filepath.Join(dataDir, "shortcut-backups")
}

func windowsShortcutManifestPath(dataDir string) string {
	return filepath.Join(windowsShortcutBackupDir(dataDir), windowsShortcutManifestName)
}

func escapeVBScriptString(value string) string {
	return strings.ReplaceAll(value, `"`, `""`)
}

// WindowsLaunchArguments renders the command shared by both VBScript launchers.
// It deliberately does not pin a Kimi Code path: every launch re-resolves the
// verified installation from the saved config or a live process.
func WindowsLaunchArguments(executable, dataDir, kimiHome string, debugPort int) ([]string, error) {
	if strings.TrimSpace(executable) == "" {
		return nil, errors.New("缺少增强核心可执行文件路径，无法生成 Windows 启动器")
	}
	if strings.TrimSpace(dataDir) == "" {
		return nil, errors.New("缺少增强数据目录，无法生成 Windows 启动器")
	}
	if debugPort < 0 || debugPort > 65535 {
		return nil, errors.New("Windows 启动器调试端口超出范围")
	}
	args := []string{executable, "launch", "--data-dir", dataDir, "--allow-daily-instance"}
	if strings.TrimSpace(kimiHome) != "" {
		args = append(args, "--kimi-home", kimiHome)
	}
	if debugPort > 0 {
		args = append(args, "--debug-port", strconv.Itoa(debugPort))
	}
	return args, nil
}

func windowsEscapeArguments(args []string) []string {
	escaped := make([]string, len(args))
	for i, arg := range args {
		escaped[i] = windowsEscapeArgument(arg)
	}
	return escaped
}

// windowsEscapeArgumentPortable mirrors syscall.EscapeArg (exec_windows.go
// appendEscapeArg): trailing backslashes are doubled only when the argument is
// quoted (contains a space or tab), and a run of backslashes before an
// embedded quote is flushed plus one. Keeping the algorithms identical makes
// the cross-platform rendering comparable against the real Windows syscall.
func windowsEscapeArgumentPortable(arg string) string {
	if arg == "" {
		return `""`
	}
	needsBackslash := false
	hasSpace := false
	for i := 0; i < len(arg); i++ {
		switch arg[i] {
		case '"', '\\':
			needsBackslash = true
		case ' ', '\t':
			hasSpace = true
		}
	}
	if !needsBackslash && !hasSpace {
		return arg
	}
	if !needsBackslash {
		return `"` + arg + `"`
	}
	var out strings.Builder
	if hasSpace {
		out.WriteByte('"')
	}
	slashes := 0
	for i := 0; i < len(arg); i++ {
		c := arg[i]
		switch c {
		default:
			slashes = 0
		case '\\':
			slashes++
		case '"':
			out.WriteString(strings.Repeat(`\`, slashes))
			out.WriteByte('\\')
			slashes = 0
		}
		out.WriteByte(c)
	}
	if hasSpace {
		// The loop already emitted each trailing backslash once; append one
		// more per slash so the quoted form carries 2N, exactly like the
		// syscall's final flush.
		out.WriteString(strings.Repeat(`\`, slashes))
		out.WriteByte('"')
	}
	return out.String()
}

var windowsEscapeArgument = windowsEscapeArgumentPortable

// EncodeWindowsVBScript returns the UTF-16LE BOM representation wscript.exe
// expects, preserving non-ASCII installation paths.
func EncodeWindowsVBScript(script string) ([]byte, error) {
	units := utf16.Encode([]rune(script))
	data := make([]byte, 2+len(units)*2)
	binary.LittleEndian.PutUint16(data, 0xfeff)
	for i, unit := range units {
		binary.LittleEndian.PutUint16(data[2+i*2:], unit)
	}
	return data, nil
}

func renderWindowsVBScript(args []string, exitAfter bool) string {
	var body strings.Builder
	body.WriteString("Option Explicit\r\nDim shell, cmd\r\nSet shell = CreateObject(\"WScript.Shell\")\r\n")
	for i, arg := range windowsEscapeArguments(args) {
		fmt.Fprintf(&body, "shell.Environment(\"Process\")(\"EKD_ARG_%d\") = \"%s\"\r\n", i, escapeVBScriptString(arg))
	}
	// WScript.Shell.Run 自身会对命令字符串做一次非递归环境变量展开；
	// 不再预先调用 ExpandEnvironmentStrings，避免路径中的字面 %TEMP% 被二次展开。
	body.WriteString("cmd = \"")
	for i := range args {
		if i > 0 {
			body.WriteString(" \" & \"")
		}
		fmt.Fprintf(&body, "%%EKD_ARG_%d%%", i)
	}
	body.WriteString("\"\r\n")
	if exitAfter {
		body.WriteString("WScript.Quit shell.Run(cmd, 0, True)\r\n")
	} else {
		body.WriteString("shell.Run cmd, 0, False\r\n")
	}
	return body.String()
}

// RenderWindowsLauncherVBS builds a silent VBScript launcher at a fixed path so
// Start Menu and Desktop shortcuts open Kimi Code without flashing a console.
func RenderWindowsLauncherVBS(executable, dataDir, kimiHome string, debugPort int) (string, error) {
	args, err := WindowsLaunchArguments(executable, dataDir, kimiHome, debugPort)
	if err != nil {
		return "", err
	}
	return renderWindowsVBScript(args, false), nil
}

// ReadWindowsShortcutManifest loads the saved shortcut backup manifest, if any.
func ReadWindowsShortcutManifest(dataDir string) (*WindowsShortcutManifest, error) {
	if strings.TrimSpace(dataDir) == "" {
		return nil, nil
	}
	raw, err := os.ReadFile(windowsShortcutManifestPath(dataDir))
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return nil, nil
		}
		return nil, err
	}
	var manifest WindowsShortcutManifest
	if err := json.Unmarshal(raw, &manifest); err != nil {
		return nil, err
	}
	return &manifest, nil
}

// ReadWindowsLauncherConfig loads the persisted launcher config if present.
func ReadWindowsLauncherConfig(dataDir string) (*WindowsLauncherConfig, error) {
	if strings.TrimSpace(dataDir) == "" {
		return nil, nil
	}
	_, _, cfgPath, _ := WindowsLauncherPaths(dataDir)
	raw, err := os.ReadFile(cfgPath)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return nil, nil
		}
		return nil, err
	}
	var cfg WindowsLauncherConfig
	if err := json.Unmarshal(raw, &cfg); err != nil {
		return nil, err
	}
	return &cfg, nil
}

// RememberWindowsKimiExecutable preserves the verified host path across core
// updates and shortcut launches without resetting the other launcher settings.
func RememberWindowsKimiExecutable(dataDir, executable string) error {
	if strings.TrimSpace(dataDir) == "" {
		return errors.New("缺少增强数据目录，无法保存 Kimi Code 安装路径")
	}
	if _, err := DefaultWindowsKimiExecutable("", executable); err != nil {
		return err
	}
	cfg, err := ReadWindowsLauncherConfig(dataDir)
	if err != nil {
		cfg = nil
	}
	if cfg == nil {
		cfg = &WindowsLauncherConfig{DataDir: dataDir}
	}
	_, _, configPath, _ := WindowsLauncherPaths(dataDir)
	if err := os.MkdirAll(filepath.Dir(configPath), 0o700); err != nil {
		return err
	}
	cfg.KimiExecutable = cleanWindowsPath(executable)
	encoded, err := json.MarshalIndent(cfg, "", "  ")
	if err != nil {
		return err
	}
	if err := platform.AtomicPrivateFile(configPath, append(encoded, '\n')); err != nil {
		return fmt.Errorf("无法保存 Kimi Code 安装路径：%w", err)
	}
	return nil
}

func sha256Hex(data []byte) string {
	sum := sha256.Sum256(data)
	return hex.EncodeToString(sum[:])
}

// InstallWindowsLauncherAndShortcuts writes the fixed-path launcher shim,
// backs up every discovered Start Menu / Desktop Kimi Code .lnk shortcut with
// SHA-256 verification before mutating anything, and retargets them to launch
// Kimi Code through the enhanced launcher. If retargeting fails partway through,
// already-modified shortcuts are rolled back from their backups.
func InstallWindowsLauncherAndShortcuts(
	cfg WindowsLauncherConfig,
	backend WindowsShortcutBackend,
) (LaunchAgentState, *WindowsShortcutManifest, error) {
	if strings.TrimSpace(cfg.DataDir) == "" {
		return LaunchAgentState{}, nil, errors.New("缺少增强数据目录，无法安装 Windows 启动器")
	}
	if strings.TrimSpace(cfg.Executable) == "" {
		return LaunchAgentState{}, nil, errors.New("缺少增强核心可执行文件路径，无法安装 Windows 启动器")
	}
	if !cfg.AllowDailyInstance {
		return LaunchAgentState{}, nil, ErrConsentRequired
	}
	if backend == nil {
		return LaunchAgentState{}, nil, errors.New("当前平台不支持修改 Windows 快捷方式")
	}
	launcherDir, scriptPath, configPath, _ := WindowsLauncherPaths(cfg.DataDir)
	if err := os.MkdirAll(launcherDir, 0o700); err != nil {
		return LaunchAgentState{}, nil, fmt.Errorf("无法创建启动器目录：%w", err)
	}
	script, err := RenderWindowsLauncherVBS(cfg.Executable, cfg.DataDir, cfg.KimiHome, cfg.DebugPort)
	if err != nil {
		return LaunchAgentState{}, nil, err
	}
	encodedScript, err := EncodeWindowsVBScript(script)
	if err != nil {
		return LaunchAgentState{}, nil, err
	}
	if err := platform.AtomicPrivateFile(scriptPath, encodedScript); err != nil {
		return LaunchAgentState{}, nil, fmt.Errorf("无法写入 Windows 启动器脚本：%w", err)
	}
	cfg.UpdatedAt = time.Now().UTC().Format(time.RFC3339)
	cfgBytes, err := json.MarshalIndent(cfg, "", "  ")
	if err != nil {
		return LaunchAgentState{}, nil, err
	}
	if err := platform.AtomicPrivateFile(configPath, append(cfgBytes, '\n')); err != nil {
		return LaunchAgentState{}, nil, fmt.Errorf("无法写入 Windows 启动器配置：%w", err)
	}

	shortcuts, err := backend.ListKimiShortcuts(cfg.KimiExecutable)
	if err != nil {
		return LaunchAgentState{Path: scriptPath}, nil, fmt.Errorf("无法扫描 Kimi Code 快捷方式：%w", err)
	}

	backupDir := windowsShortcutBackupDir(cfg.DataDir)
	if err := os.MkdirAll(backupDir, 0o700); err != nil {
		return LaunchAgentState{Path: scriptPath}, nil, fmt.Errorf("无法创建快捷方式备份目录：%w", err)
	}

	existingManifest, _ := ReadWindowsShortcutManifest(cfg.DataDir)
	preexistingActive := existingManifest != nil && existingManifest.Enabled
	existingByPath := map[string]WindowsShortcutBackup{}
	if existingManifest != nil {
		for _, entry := range existingManifest.Entries {
			existingByPath[strings.ToLower(cleanWindowsPath(entry.OriginalPath))] = entry
		}
	}

	wscriptArgs := fmt.Sprintf(`//B //Nologo "%s"`, scriptPath)
	entries := make([]WindowsShortcutBackup, 0, len(shortcuts))
	for _, sc := range shortcuts {
		raw, err := os.ReadFile(sc.Path)
		if err != nil {
			return LaunchAgentState{Path: scriptPath}, nil, fmt.Errorf("备份快捷方式 %s 失败：%w", sc.Path, err)
		}
		managed := windowsShortcutManagedBytes(raw, scriptPath)
		if stateBackend, ok := backend.(WindowsShortcutStateBackend); ok {
			stateManaged, stateErr := stateBackend.ShortcutStillManaged(sc.Path, scriptPath)
			if stateErr != nil {
				return LaunchAgentState{Path: scriptPath}, nil, fmt.Errorf("无法确认快捷方式 %s 是否仍由本启动器接管：%w", sc.Path, stateErr)
			}
			managed = managed || stateManaged
		}
		if managed {
			preexistingActive = true
			prev := existingByPath[strings.ToLower(cleanWindowsPath(sc.Path))]
			if prevRaw, readErr := os.ReadFile(prev.BackupPath); readErr == nil && sha256Hex(prevRaw) == prev.SHA256 {
				// A user may have re-enabled "Run as administrator" on a
				// shortcut after takeover; the live lnk bytes decide.
				if windowsShortcutElevatedBytes(raw) || sc.Elevated {
					return LaunchAgentState{Path: scriptPath}, nil, fmt.Errorf("快捷方式 %s 被设置为以管理员身份运行；请先取消提权后再接管，避免增强核心权限被静默提升", sc.Path)
				}
				entries = append(entries, prev)
				continue
			}
			return LaunchAgentState{Path: scriptPath}, nil, fmt.Errorf("快捷方式 %s 已被某个增强数据目录的启动器接管，而本目录没有它的原始备份；请先在原数据目录执行 attach --uninstall，或手动恢复该快捷方式后再接管，拒绝覆盖", sc.Path)
		}
		if windowsShortcutHasLauncherShim(raw) {
			return LaunchAgentState{Path: scriptPath}, nil, fmt.Errorf("快捷方式 %s 已被其他增强数据目录的启动器接管，拒绝跨目录覆盖；请先在原数据目录执行 attach --uninstall，或手动恢复该快捷方式后再接管", sc.Path)
		}
		key := strings.ToLower(cleanWindowsPath(sc.Path))
		if prev, ok := existingByPath[key]; ok {
			// Preserve the original unmodified backup on re-install.
			if prevRaw, readErr := os.ReadFile(prev.BackupPath); readErr == nil && sha256Hex(prevRaw) == prev.SHA256 {
				if windowsShortcutElevatedBytes(raw) || sc.Elevated {
					return LaunchAgentState{Path: scriptPath}, nil, fmt.Errorf("快捷方式 %s 被设置为以管理员身份运行；请先取消提权后再接管，避免增强核心权限被静默提升", sc.Path)
				}
				entries = append(entries, prev)
				continue
			}
		}
		if windowsShortcutElevatedBytes(raw) || sc.Elevated {
			return LaunchAgentState{Path: scriptPath}, nil, fmt.Errorf("快捷方式 %s 被设置为以管理员身份运行；请先取消提权后再接管，避免增强核心权限被静默提升", sc.Path)
		}
		digest := sha256Hex(raw)
		backupName := fmt.Sprintf("%s-%s", digest[:12], filepath.Base(sc.Path))
		backupPath := filepath.Join(backupDir, backupName)
		if err := platform.AtomicPrivateFile(backupPath, raw); err != nil {
			return LaunchAgentState{Path: scriptPath}, nil, fmt.Errorf("写入快捷方式备份失败：%w", err)
		}
		entries = append(entries, WindowsShortcutBackup{
			OriginalPath:    sc.Path,
			BackupPath:      backupPath,
			SHA256:          digest,
			OriginalTarget:  sc.TargetPath,
			OriginalArgs:    sc.Arguments,
			OriginalWorkDir: sc.WorkingDirectory,
			OriginalIcon:    sc.IconLocation,
			Location:        sc.Location,
		})
	}

	manifest := &WindowsShortcutManifest{
		Version:        1,
		Enabled:        true,
		LauncherScript: scriptPath,
		Executable:     cfg.Executable,
		KimiExecutable: cfg.KimiExecutable,
		KimiHome:       cfg.KimiHome,
		DebugPort:      cfg.DebugPort,
		UpdatedAt:      time.Now().UTC().Format(time.RFC3339),
		Entries:        entries,
	}
	if err := windowsShortcutWriteManifest(cfg.DataDir, manifest); err != nil {
		return LaunchAgentState{Path: scriptPath}, nil, fmt.Errorf("写入快捷方式备份清单失败：%w", err)
	}

	// Retarget each shortcut to wscript.exe invoking the fixed-path .vbs shim,
	// preserving Kimi Code's original icon. Roll back any modified shortcuts on error.
	// The wscript lookup happens after every cheap validation: it is the last
	// dependency the retarget step needs.
	wscriptTarget, err := windowsScriptHostPath()
	if err != nil {
		return failWindowsShortcutInstall(cfg.DataDir, scriptPath, manifest, err, nil, preexistingActive)
	}
	attempted := make([]windowsShortcutRollbackTarget, 0, len(entries))
	for _, entry := range entries {
		priorRaw, readErr := os.ReadFile(entry.OriginalPath)
		if readErr != nil {
			return failWindowsShortcutInstall(
				cfg.DataDir,
				scriptPath,
				manifest,
				fmt.Errorf("读取快捷方式 %s 安装前内容失败：%w", entry.OriginalPath, readErr),
				attempted,
				preexistingActive,
			)
		}
		if windowsShortcutManagedBytes(priorRaw, scriptPath) {
			preexistingActive = true
		}
		attempted = append(attempted, windowsShortcutRollbackTarget{backup: entry, priorRaw: priorRaw})
		icon := entry.OriginalIcon
		if strings.TrimSpace(icon) == "" && strings.TrimSpace(entry.OriginalTarget) != "" {
			icon = entry.OriginalTarget + ",0"
		}
		workDir := entry.OriginalWorkDir
		if strings.TrimSpace(workDir) == "" && strings.TrimSpace(entry.OriginalTarget) != "" {
			workDir = filepath.Dir(entry.OriginalTarget)
		}
		if err := backend.RetargetShortcut(entry.OriginalPath, wscriptTarget, wscriptArgs, workDir, icon); err != nil {
			return failWindowsShortcutInstall(
				cfg.DataDir,
				scriptPath,
				manifest,
				fmt.Errorf("更新快捷方式 %s 失败：%w", entry.OriginalPath, err),
				attempted,
				preexistingActive,
			)
		}
	}

	return LaunchAgentState{
		Enabled:       true,
		Path:          scriptPath,
		ShortcutCount: len(entries),
		BackupDir:     backupDir,
	}, manifest, nil
}

func writeFileDirect(path string, data []byte) error {
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return err
	}
	return platform.AtomicPrivateFile(path, data)
}

// Test seams for shortcut persistence and rollback failure paths.
var (
	windowsShortcutWriteFile     = writeFileDirect
	windowsShortcutWriteManifest = writeWindowsShortcutManifest
	windowsShortcutRemoveScript  = removeWindowsShortcutScript
)

func writeWindowsShortcutManifest(dataDir string, manifest *WindowsShortcutManifest) error {
	encoded, err := json.MarshalIndent(manifest, "", "  ")
	if err != nil {
		return err
	}
	return platform.AtomicPrivateFile(windowsShortcutManifestPath(dataDir), append(encoded, '\n'))
}

func removeWindowsShortcutScript(path string) error {
	return platform.RetryFileOperation(func() error {
		if err := os.Remove(path); err != nil && !errors.Is(err, os.ErrNotExist) {
			return err
		}
		return nil
	})
}

type windowsShortcutRollbackTarget struct {
	backup   WindowsShortcutBackup
	priorRaw []byte
}

func failWindowsShortcutInstall(
	dataDir, scriptPath string,
	manifest *WindowsShortcutManifest,
	primaryErr error,
	targets []windowsShortcutRollbackTarget,
	preexistingActive bool,
) (LaunchAgentState, *WindowsShortcutManifest, error) {
	rollbackErrs := rollbackWindowsShortcutTargets(targets, scriptPath)
	if len(rollbackErrs) > 0 {
		combined := fmt.Errorf(
			"%w（快捷方式回滚未完成，已保留接管清单供恢复重试：%v）",
			primaryErr,
			errors.Join(rollbackErrs...),
		)
		return LaunchAgentState{Enabled: true, Path: scriptPath, Error: combined.Error()}, nil, combined
	}
	if preexistingActive {
		manifest.Enabled = true
		combined := fmt.Errorf("%w（已恢复安装前状态，原有快捷方式接管保持启用）", primaryErr)
		return LaunchAgentState{Enabled: true, Path: scriptPath, Error: combined.Error()}, nil, combined
	}
	manifest.Enabled = false
	manifest.UpdatedAt = time.Now().UTC().Format(time.RFC3339)
	if err := windowsShortcutWriteManifest(dataDir, manifest); err != nil {
		combined := fmt.Errorf("%w（快捷方式已恢复，但更新备份清单失败，已保留恢复记录：%v）", primaryErr, err)
		return LaunchAgentState{Enabled: true, Path: scriptPath, Error: combined.Error()}, nil, combined
	}
	combined := fmt.Errorf("%w（已回滚全部改动）", primaryErr)
	return LaunchAgentState{Path: scriptPath, Error: combined.Error()}, nil, combined
}

func rollbackWindowsShortcutTargets(targets []windowsShortcutRollbackTarget, scriptPath string) []error {
	rollbackErrs := make([]error, 0)
	for _, target := range targets {
		backupRaw, err := os.ReadFile(target.backup.BackupPath)
		if err != nil {
			rollbackErrs = append(rollbackErrs, fmt.Errorf("读取快捷方式备份 %s 失败：%w", target.backup.BackupPath, err))
			continue
		}
		if strings.TrimSpace(target.backup.SHA256) == "" || sha256Hex(backupRaw) != target.backup.SHA256 {
			rollbackErrs = append(rollbackErrs, fmt.Errorf("快捷方式备份 %s 校验和缺失或不匹配，拒绝回滚", target.backup.BackupPath))
			continue
		}
		current, err := os.ReadFile(target.backup.OriginalPath)
		if err != nil {
			rollbackErrs = append(rollbackErrs, fmt.Errorf("读取当前快捷方式 %s 失败：%w", target.backup.OriginalPath, err))
			continue
		}
		if bytes.Equal(current, target.priorRaw) {
			continue
		}
		if !windowsShortcutManagedBytes(current, scriptPath) {
			rollbackErrs = append(rollbackErrs, fmt.Errorf("快捷方式 %s 已被外部改写，拒绝回滚覆盖", target.backup.OriginalPath))
			continue
		}
		if err := windowsShortcutWriteFile(target.backup.OriginalPath, target.priorRaw); err != nil {
			rollbackErrs = append(rollbackErrs, fmt.Errorf("写回快捷方式 %s 失败：%w", target.backup.OriginalPath, err))
			continue
		}
		confirmed, err := os.ReadFile(target.backup.OriginalPath)
		if err != nil {
			rollbackErrs = append(rollbackErrs, fmt.Errorf("校验回滚后的快捷方式 %s 失败：%w", target.backup.OriginalPath, err))
			continue
		}
		if !bytes.Equal(confirmed, target.priorRaw) {
			rollbackErrs = append(rollbackErrs, fmt.Errorf("回滚后的快捷方式 %s 内容不匹配", target.backup.OriginalPath))
		}
	}
	return rollbackErrs
}

// windowsShortcutHasLauncherShim recognizes any takeover written by this
// product from raw bytes: the target must be wscript.exe AND the arguments must
// reference the fixed launcher script name. It is used to refuse cross-data-dir
// takeover even when the shortcut is managed by another data directory.
func windowsShortcutHasLauncherShim(raw []byte) bool {
	const hostName = "wscript.exe"
	if len(raw) == 0 {
		return false
	}
	return (bytesContainsFoldUTF16LE(raw, windowsLauncherScriptName) || bytesContainsFoldASCII(raw, windowsLauncherScriptName)) &&
		(bytesContainsFoldUTF16LE(raw, hostName) || bytesContainsFoldASCII(raw, hostName))
}

// windowsShortcutManagedBytes recognizes a takeover owned by scriptPath only.
// A shortcut pointing at another data directory's launcher shim is deliberately
// rejected so restore cannot overwrite the active owner.
func windowsShortcutManagedBytes(raw []byte, scriptPath string) bool {
	scriptPath = strings.TrimSpace(scriptPath)
	if scriptPath == "" || !windowsShortcutHasLauncherShim(raw) {
		return false
	}
	return bytesContainsFoldUTF16LE(raw, scriptPath) || bytesContainsFoldASCII(raw, scriptPath)
}

func foldASCIIByte(b byte) byte {
	if b >= 'A' && b <= 'Z' {
		return b + ('a' - 'A')
	}
	return b
}

func bytesContainsFoldASCII(haystack []byte, needle string) bool {
	n := len(needle)
	if n == 0 || len(haystack) < n {
		return false
	}
	for i := 0; i <= len(haystack)-n; i++ {
		matched := true
		for j := 0; j < n; j++ {
			if foldASCIIByte(haystack[i+j]) != foldASCIIByte(needle[j]) {
				matched = false
				break
			}
		}
		if matched {
			return true
		}
	}
	return false
}

func bytesContainsFoldUTF16LE(haystack []byte, needle string) bool {
	units := utf16.Encode([]rune(needle))
	if len(units) == 0 || len(haystack) < len(units)*2 {
		return false
	}
	fold := func(unit uint16) uint16 {
		if unit >= 'A' && unit <= 'Z' {
			return unit + ('a' - 'A')
		}
		return unit
	}
	for i := 0; i <= len(haystack)-len(units)*2; i++ {
		matched := true
		for j, want := range units {
			if fold(binary.LittleEndian.Uint16(haystack[i+j*2:])) != fold(want) {
				matched = false
				break
			}
		}
		if matched {
			return true
		}
	}
	return false
}

// windowsShortcutElevatedBytes reports the shell link RunAsUser flag
// (MS-SHLLINK LinkFlags 0x2000, header byte 0x15 bit 0x20), which Explorer
// uses for "Run as administrator". Files that are not shell links compare
// false so unknown formats never block a takeover.
func windowsShortcutElevatedBytes(raw []byte) bool {
	if len(raw) < 0x18 || raw[0] != 0x4C || raw[1] != 0x00 || raw[2] != 0x00 || raw[3] != 0x00 {
		return false
	}
	if !bytes.Equal(raw[0x04:0x14], windowsShellLinkCLSID) {
		return false
	}
	return raw[0x15]&0x20 != 0
}

var windowsShellLinkCLSID = []byte{
	0x01, 0x14, 0x02, 0x00, 0x00, 0x00, 0x00, 0x00,
	0xC0, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x46,
}

func windowsScriptHostPath() (string, error) {
	root := os.Getenv("SystemRoot")
	if root == "" {
		root = `C:\Windows`
	}
	candidates := []string{
		filepath.Join(root, "System32", "wscript.exe"),
		filepath.Join(root, "SysWOW64", "wscript.exe"),
	}
	for _, candidate := range candidates {
		if info, err := os.Stat(candidate); err == nil && info.Mode().IsRegular() {
			return candidate, nil
		}
	}
	return "", errors.New("无法定位 Windows Script Host（wscript.exe）")
}

type windowsShortcutRoot struct {
	Dir      string `json:"dir"`
	Location string `json:"location"`
}

func windowsShortcutSearchRoots() []windowsShortcutRoot {
	roots := []windowsShortcutRoot{}
	add := func(base, suffix, location string) {
		if strings.TrimSpace(base) != "" {
			roots = append(roots, windowsShortcutRoot{Dir: filepath.Join(base, suffix), Location: location})
		}
	}
	appData := os.Getenv("APPDATA")
	programData := os.Getenv("ProgramData")
	userProfile := os.Getenv("USERPROFILE")
	publicDesktop := os.Getenv("PUBLIC")
	add(appData, `Microsoft\Windows\Start Menu\Programs`, "start_menu")
	add(programData, `Microsoft\Windows\Start Menu\Programs`, "common_start_menu")
	add(userProfile, "Desktop", "desktop")
	add(publicDesktop, "Desktop", "common_desktop")
	add(appData, `Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar`, "taskbar")
	add(programData, `Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar`, "common_taskbar")
	for _, key := range []string{"OneDrive", "OneDriveConsumer", "OneDriveCommercial"} {
		if root := os.Getenv(key); root != "" {
			add(root, "Desktop", "onedrive_desktop")
			add(root, `Microsoft\Windows\Start Menu\Programs`, "onedrive_start_menu")
		}
	}
	return roots
}

// RestoreWindowsShortcuts restores every backed-up Start Menu / Desktop .lnk
// shortcut verbatim after verifying each backup's SHA-256 digest.
func RestoreWindowsShortcuts(dataDir string) (LaunchAgentState, int, error) {
	return restoreWindowsShortcuts(dataDir, nil)
}

func restoreWindowsShortcuts(dataDir string, backend WindowsShortcutBackend) (LaunchAgentState, int, error) {
	if strings.TrimSpace(dataDir) == "" {
		return LaunchAgentState{}, 0, errors.New("缺少增强数据目录，无法恢复快捷方式")
	}
	_, scriptPath, _, _ := WindowsLauncherPaths(dataDir)
	manifest, err := ReadWindowsShortcutManifest(dataDir)
	if err != nil {
		return LaunchAgentState{Path: scriptPath}, 0, fmt.Errorf("无法读取快捷方式备份清单：%w", err)
	}
	if manifest == nil {
		if err := windowsShortcutRemoveScript(scriptPath); err != nil {
			return LaunchAgentState{Path: scriptPath, Error: err.Error()}, 0, fmt.Errorf("清除 Windows 启动器脚本失败：%w", err)
		}
		return LaunchAgentState{Enabled: false, Path: scriptPath}, 0, nil
	}
	restored := 0
	for _, entry := range manifest.Entries {
		raw, err := os.ReadFile(entry.BackupPath)
		if err != nil {
			return LaunchAgentState{Path: scriptPath, Error: err.Error()}, restored, fmt.Errorf("无法读取快捷方式备份 %s：%w", entry.BackupPath, err)
		}
		if strings.TrimSpace(entry.SHA256) == "" || sha256Hex(raw) != entry.SHA256 {
			return LaunchAgentState{Path: scriptPath}, restored, fmt.Errorf("快捷方式备份校验和缺失或不匹配，拒绝覆盖 %s", entry.OriginalPath)
		}
		current, curErr := os.ReadFile(entry.OriginalPath)
		if curErr != nil && !errors.Is(curErr, os.ErrNotExist) {
			return LaunchAgentState{Path: scriptPath, Error: curErr.Error()}, restored, fmt.Errorf("无法读取当前快捷方式 %s：%w", entry.OriginalPath, curErr)
		}
		if curErr == nil {
			if stateBackend, ok := backend.(WindowsShortcutStateBackend); ok {
				managed, stateErr := stateBackend.ShortcutStillManaged(entry.OriginalPath, scriptPath)
				if stateErr != nil {
					return LaunchAgentState{Path: scriptPath, Error: stateErr.Error()}, restored, fmt.Errorf("无法确认快捷方式 %s 是否仍由本数据目录启动器接管：%w", entry.OriginalPath, stateErr)
				}
				if !managed {
					continue
				}
			} else if !windowsShortcutManagedBytes(current, scriptPath) {
				// 无可用后端时的安全缺省：只认指向本数据目录启动脚本的入口。
				// 其他目录接管或外部改写的快捷方式跳过；缺失文件仍按恢复
				// 已校验原始备份处理。
				continue
			}
		}
		// 优先写回已通过 SHA-256 校验的原始备份字节：字段重写会丢失
		// RunAsUser 位与未知扩展数据块，不是逐字恢复。
		if err := windowsShortcutWriteFile(entry.OriginalPath, raw); err != nil {
			return LaunchAgentState{Path: scriptPath}, restored, fmt.Errorf("恢复快捷方式 %s 失败：%w", entry.OriginalPath, err)
		}
		restored++
	}
	manifest.Enabled = false
	manifest.UpdatedAt = time.Now().UTC().Format(time.RFC3339)
	if err := windowsShortcutWriteManifest(dataDir, manifest); err != nil {
		return LaunchAgentState{
			Enabled:       true,
			Path:          scriptPath,
			Error:         err.Error(),
			ShortcutCount: restored,
			BackupDir:     windowsShortcutBackupDir(dataDir),
		}, restored, fmt.Errorf("快捷方式已恢复，但更新快捷方式备份清单失败：%w", err)
	}
	state := LaunchAgentState{
		Enabled:       false,
		Path:          scriptPath,
		ShortcutCount: restored,
		BackupDir:     windowsShortcutBackupDir(dataDir),
	}
	if err := windowsShortcutRemoveScript(scriptPath); err != nil {
		state.Error = err.Error()
		return state, restored, fmt.Errorf("更新快捷方式清单后清除启动脚本失败：%w", err)
	}
	return state, restored, nil
}

// WindowsLauncherStatus reports whether the Windows fixed-path launcher and
// shortcut takeover are currently active.
func WindowsLauncherStatus(dataDir string) LaunchAgentState {
	if strings.TrimSpace(dataDir) == "" {
		return LaunchAgentState{}
	}
	_, scriptPath, _, _ := WindowsLauncherPaths(dataDir)
	manifest, err := ReadWindowsShortcutManifest(dataDir)
	if err != nil {
		return LaunchAgentState{Path: scriptPath, Error: err.Error()}
	}
	_, scriptErr := os.Stat(scriptPath)
	scriptExists := scriptErr == nil
	if manifest == nil {
		return LaunchAgentState{Enabled: false, Path: scriptPath}
	}
	state := LaunchAgentState{
		Enabled:       manifest.Enabled && scriptExists,
		Path:          scriptPath,
		ShortcutCount: len(manifest.Entries),
		BackupDir:     windowsShortcutBackupDir(dataDir),
	}
	if manifest.Enabled && !scriptExists {
		state.Enabled = false
		state.NeedsMigration = true
		state.Note = "检测到旧版快捷方式接管记录，但启动脚本缺失；可恢复原快捷方式后重新安装"
	}
	return state
}
