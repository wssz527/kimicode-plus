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
	// ShortcutStillManaged reports whether the shortcut still points at this
	// product's launcher shim. The launcher script name is fixed, so the check
	// is data-dir agnostic and needs no script path.
	ShortcutStillManaged(lnkPath string) (bool, error)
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
	existingByPath := map[string]WindowsShortcutBackup{}
	if existingManifest != nil {
		for _, entry := range existingManifest.Entries {
			existingByPath[strings.ToLower(cleanWindowsPath(entry.OriginalPath))] = entry
		}
	}

	wscriptArgs := fmt.Sprintf(`//B //Nologo "%s"`, scriptPath)
	entries := make([]WindowsShortcutBackup, 0, len(shortcuts))
	for _, sc := range shortcuts {
		if stateBackend, ok := backend.(WindowsShortcutStateBackend); ok {
			managed, stateErr := stateBackend.ShortcutStillManaged(sc.Path)
			if stateErr != nil {
				return LaunchAgentState{Path: scriptPath}, nil, fmt.Errorf("无法确认快捷方式 %s 是否仍由本启动器接管：%w", sc.Path, stateErr)
			}
			if managed {
				prev := existingByPath[strings.ToLower(cleanWindowsPath(sc.Path))]
				if raw, readErr := os.ReadFile(prev.BackupPath); readErr == nil && sha256Hex(raw) == prev.SHA256 {
					// A user may have re-enabled "Run as administrator" on a
					// shortcut after takeover; the live lnk bytes decide.
					current, curErr := os.ReadFile(sc.Path)
					if curErr == nil && (windowsShortcutElevatedBytes(current) || sc.Elevated) {
						return LaunchAgentState{Path: scriptPath}, nil, fmt.Errorf("快捷方式 %s 被设置为以管理员身份运行；请先取消提权后再接管，避免增强核心权限被静默提升", sc.Path)
					}
					entries = append(entries, prev)
					continue
				}
				return LaunchAgentState{Path: scriptPath}, nil, fmt.Errorf("快捷方式 %s 已被某个增强数据目录的启动器接管，而本目录没有它的原始备份；请先在原数据目录执行 attach --uninstall，或手动恢复该快捷方式后再接管，拒绝覆盖", sc.Path)
			}
		}
		key := strings.ToLower(cleanWindowsPath(sc.Path))
		if prev, ok := existingByPath[key]; ok {
			// Preserve the original unmodified backup on re-install.
			if raw, readErr := os.ReadFile(prev.BackupPath); readErr == nil && sha256Hex(raw) == prev.SHA256 {
				current, curErr := os.ReadFile(sc.Path)
				if curErr == nil && (windowsShortcutElevatedBytes(current) || sc.Elevated) {
					return LaunchAgentState{Path: scriptPath}, nil, fmt.Errorf("快捷方式 %s 被设置为以管理员身份运行；请先取消提权后再接管，避免增强核心权限被静默提升", sc.Path)
				}
				entries = append(entries, prev)
				continue
			}
		}
		raw, err := os.ReadFile(sc.Path)
		if err != nil {
			return LaunchAgentState{Path: scriptPath}, nil, fmt.Errorf("备份快捷方式 %s 失败：%w", sc.Path, err)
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
	manifestBytes, err := json.MarshalIndent(manifest, "", "  ")
	if err != nil {
		return LaunchAgentState{Path: scriptPath}, nil, err
	}
	if err := platform.AtomicPrivateFile(windowsShortcutManifestPath(cfg.DataDir), append(manifestBytes, '\n')); err != nil {
		return LaunchAgentState{Path: scriptPath}, nil, fmt.Errorf("写入快捷方式备份清单失败：%w", err)
	}

	// Retarget each shortcut to wscript.exe invoking the fixed-path .vbs shim,
	// preserving Kimi Code's original icon. Roll back any modified shortcuts on error.
	// The wscript lookup happens after every cheap validation: it is the last
	// dependency the retarget step needs.
	wscriptTarget, err := windowsScriptHostPath()
	if err != nil {
		return LaunchAgentState{Path: scriptPath}, nil, err
	}
	modified := make([]WindowsShortcutBackup, 0, len(entries))
	for _, entry := range entries {
		icon := entry.OriginalIcon
		if strings.TrimSpace(icon) == "" && strings.TrimSpace(entry.OriginalTarget) != "" {
			icon = entry.OriginalTarget + ",0"
		}
		workDir := entry.OriginalWorkDir
		if strings.TrimSpace(workDir) == "" && strings.TrimSpace(entry.OriginalTarget) != "" {
			workDir = filepath.Dir(entry.OriginalTarget)
		}
		if err := backend.RetargetShortcut(entry.OriginalPath, wscriptTarget, wscriptArgs, workDir, icon); err != nil {
			for _, prev := range modified {
				if raw, rErr := os.ReadFile(prev.BackupPath); rErr == nil {
					_ = writeFileDirect(prev.OriginalPath, raw)
				}
			}
			manifest.Enabled = false
			if rollbackBytes, mErr := json.MarshalIndent(manifest, "", "  "); mErr == nil {
				_ = platform.AtomicPrivateFile(windowsShortcutManifestPath(cfg.DataDir), append(rollbackBytes, '\n'))
			}
			return LaunchAgentState{Path: scriptPath, Error: err.Error()}, nil, fmt.Errorf("更新快捷方式 %s 失败（已回滚全部改动）：%w", entry.OriginalPath, err)
		}
		modified = append(modified, entry)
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

// windowsShortcutManagedBytes recognizes the takeover our installer writes
// into the .lnk directly from raw bytes: the target must be wscript.exe AND
// the arguments must reference the fixed launcher script name, so an external
// shortcut whose arguments merely contain the script name is never treated as
// ours. Used by the backend-less restore facade to refuse overwriting a
// shortcut that is no longer ours.
func windowsShortcutManagedBytes(raw []byte) bool {
	const scriptName = "enhanced-kimi-launcher.vbs"
	const hostName = "wscript.exe"
	if len(raw) == 0 {
		return false
	}
	return (bytesContainsFoldUTF16LE(raw, scriptName) || bytesContainsFoldASCII(raw, scriptName)) &&
		(bytesContainsFoldUTF16LE(raw, hostName) || bytesContainsFoldASCII(raw, hostName))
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
	n := len(needle)
	if n == 0 || len(haystack) < n*2 {
		return false
	}
	for i := 0; i <= len(haystack)-n*2; i++ {
		matched := true
		for j := 0; j < n; j++ {
			if foldASCIIByte(haystack[i+j*2]) != foldASCIIByte(needle[j]) || haystack[i+j*2+1] != 0 {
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
		_ = os.Remove(scriptPath)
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
		if stateBackend, ok := backend.(WindowsShortcutStateBackend); ok {
			managed, stateErr := stateBackend.ShortcutStillManaged(entry.OriginalPath)
			if stateErr != nil {
				return LaunchAgentState{Path: scriptPath, Error: stateErr.Error()}, restored, fmt.Errorf("无法确认快捷方式 %s 是否仍由启动器接管：%w", entry.OriginalPath, stateErr)
			}
			if !managed {
				continue
			}
		} else {
			// 无可用后端时的安全缺省：从当前 lnk 字节识别接管标记。识别不到
			// 就视为已指向别处并跳过，绝不无条件覆盖；文件已消失时按恢复
			// 原始快捷方式处理（重写的是备份里校验过的原始内容）。
			current, curErr := os.ReadFile(entry.OriginalPath)
			if curErr != nil && !errors.Is(curErr, os.ErrNotExist) {
				return LaunchAgentState{Path: scriptPath, Error: curErr.Error()}, restored, fmt.Errorf("无法读取当前快捷方式 %s：%w", entry.OriginalPath, curErr)
			}
			if curErr == nil && !windowsShortcutManagedBytes(current) {
				continue
			}
		}
		// 优先写回已通过 SHA-256 校验的原始备份字节：字段重写会丢失
		// RunAsUser 位与未知扩展数据块，不是逐字恢复。
		if err := writeFileDirect(entry.OriginalPath, raw); err != nil {
			return LaunchAgentState{Path: scriptPath}, restored, fmt.Errorf("恢复快捷方式 %s 失败：%w", entry.OriginalPath, err)
		}
		restored++
	}
	manifest.Enabled = false
	manifest.UpdatedAt = time.Now().UTC().Format(time.RFC3339)
	if encoded, err := json.MarshalIndent(manifest, "", "  "); err == nil {
		_ = platform.AtomicPrivateFile(windowsShortcutManifestPath(dataDir), append(encoded, '\n'))
	}
	_ = os.Remove(scriptPath)
	return LaunchAgentState{
		Enabled:       false,
		Path:          scriptPath,
		ShortcutCount: restored,
		BackupDir:     windowsShortcutBackupDir(dataDir),
	}, restored, nil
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
