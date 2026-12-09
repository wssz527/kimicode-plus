package desktop

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"strconv"
	"strings"
	"time"
	"unicode/utf16"

	"enhancedkimi/internal/platform"
)

const (
	WindowsKimiExecutableName  = "Kimi Code.exe"
	windowsLauncherStateFile   = "windows-launcher-state.json"
	windowsLauncherConfigFile  = "launcher-config.json"
	windowsLauncherScriptName  = "enhanced-kimi-launcher.vbs"
	windowsPEHeaderOffsetField = 0x3c
	windowsPEMachineAMD64      = 0x8664
	windowsPEMachineARM64      = 0xaa64
	windowsRunAsNodeFuse       = 0
	windowsInspectorFuse       = 3
	windowsFuseScanChunkSize   = 1 << 20
	windowsFuseScanCarrySize   = len(fuseSentinelPrefix) + len(fuseSentinelSuffix) + fuseBlockPrefixLen + fuseMaxCount + 32
)

var (
	ErrWindowsInvalidPE     = errors.New("目标程序不是有效的 Windows PE x64/ARM64 可执行文件")
	ErrWindowsNotElectron   = errors.New("目标程序不包含 Electron 运行时特征，拒绝接入")
	ErrWindowsPortNotOwned  = errors.New("调试端口的监听者不是已校验的 Kimi Code 主进程，拒绝接入")
	ErrWindowsPortNotLocal  = errors.New("调试端口监听在非本机环回地址，存在暴露风险，拒绝接入")
	ErrWindowsDebugInstance = errors.New("检测到非本启动器拉起的调试或测试实例，增强不会自动接入")
)

type windowsDiscoverPayload struct {
	SID       string               `json:"sid"`
	SessionID int                  `json:"sessionId"`
	Processes []WindowsProcessInfo `json:"processes"`
}

var windowsFastDiscovery = func(context.Context, string, windowsDiscoveryIntent) (windowsDiscoverPayload, error) {
	return windowsDiscoverPayload{}, os.ErrNotExist
}

var windowsSlowDiscovery = func(context.Context) (windowsDiscoverPayload, error) {
	return windowsDiscoverPayload{}, ErrUnsupportedPlatform
}

// windowsDiscoveryIntent tells the discovery layer what the caller needs. A
// verified lease probe can only return the leased daily instance, so callers
// that must see every Kimi Code process (isolated profiles, empty selections,
// ambiguity checks) request the full enumeration instead.
type windowsDiscoveryIntent int

const (
	windowsDiscoverLeased windowsDiscoveryIntent = iota
	windowsDiscoverFull
)

var (
	// ErrWindowsHostElevated 等四类哨兵跨越平台文件共享：原生发现的诊断
	// 必须能穿透 windowsDiscoverWithFastPath 的慢路径回退，并在纯逻辑选择
	// 层给出可判定的错误。
	ErrWindowsHostElevated              = errors.New("Windows 宿主进程以管理员身份运行，而增强核心未提权")
	ErrWindowsHostSessionMismatch       = errors.New("Windows 宿主进程位于其他桌面会话")
	ErrWindowsHostCommandLineUnreadable = errors.New("Windows 宿主进程命令行不可读")
	ErrWindowsHostAccessDenied          = errors.New("Windows 宿主进程访问被拒绝")
)

// windowsProcessSession resolves a pid's terminal-services session. The
// Windows platform file registers the real ProcessIdToSessionId.
var windowsProcessSession = func(pid uint32) (uint32, error) {
	return 0, errors.New("Windows 会话解析仅在 Windows 上可用")
}

type windowsSessionMatch uint8

const (
	windowsSessionSame windowsSessionMatch = iota
	windowsSessionOther
	windowsSessionUnresolvable
)

// errWindowsNativeSessionUnresolvable is a non-diagnostic miss signaling that
// Toolhelp found candidate executables whose session could not be queried
// (either another user's instance or a same-user elevated UAC host). Returning
// it lets windowsDiscoverWithFastPath run the WMI slow path once, where
// Win32_Process + GetOwnerSid cleanly drops other users while surfacing
// same-user elevated hosts via ErrWindowsHostCommandLineUnreadable.
var errWindowsNativeSessionUnresolvable = errors.New("Windows 原生发现遇到无法解析会话的 Kimi Code 进程")

// windowsEntrySessionState classifies a Toolhelp entry against the caller's
// session: same-session entries are inspected directly, explicitly foreign
// sessions are dropped, and resolution failures trigger a non-diagnostic slow
// path fallback only when no same-session instance was found.
func windowsEntrySessionState(entryPID uint32, currentSession uint32) windowsSessionMatch {
	entrySession, err := windowsProcessSession(entryPID)
	if err != nil {
		return windowsSessionUnresolvable
	}
	if entrySession != currentSession {
		return windowsSessionOther
	}
	return windowsSessionSame
}

func windowsEntrySessionMatches(entryPID uint32, currentSession uint32) bool {
	return windowsEntrySessionState(entryPID, currentSession) == windowsSessionSame
}

// windowsElevationRejected reports whether the host's elevation blocks attach:
// only a host running above the core's integrity level is rejected (the core
// could not read its command line); an elevated core attaching a normal host
// is allowed.
func windowsElevationRejected(hostElevated, coreElevated bool) bool {
	return hostElevated && !coreElevated
}

func windowsDiscoveryDiagnostic(err error) bool {
	return errors.Is(err, ErrWindowsHostElevated) ||
		errors.Is(err, ErrWindowsHostSessionMismatch) ||
		errors.Is(err, ErrWindowsHostCommandLineUnreadable) ||
		errors.Is(err, ErrWindowsHostAccessDenied)
}

func windowsDiscoverWithFastPath(ctx context.Context, dataDir string, intent windowsDiscoveryIntent) (windowsDiscoverPayload, error) {
	payload, fastErr := windowsFastDiscovery(ctx, dataDir, intent)
	if fastErr == nil {
		return payload, nil
	}
	if ctxErr := ctx.Err(); ctxErr != nil {
		return windowsDiscoverPayload{}, ctxErr
	}
	slowPayload, slowErr := windowsSlowDiscovery(ctx)
	// 慢路径同样 0 命中或失败时，快路径收集的显式诊断（提权/会话/命令行
	// 不可读/拒绝访问）不能被吞掉，否则用户只会看到“找到 0 个”。
	if (slowErr != nil || len(slowPayload.Processes) == 0) && windowsDiscoveryDiagnostic(fastErr) {
		return windowsDiscoverPayload{}, fastErr
	}
	return slowPayload, slowErr
}

// windowsDiscoverForAttach discovers the process snapshot with the intent the
// caller's profile implies: isolated profiles need full enumeration because a
// leased daily instance can never match them.
func windowsDiscoverForAttach(ctx context.Context, dataDir, profile string) (windowsDiscoverPayload, error) {
	if strings.TrimSpace(profile) != "" {
		return windowsDiscoverWithFastPath(ctx, dataDir, windowsDiscoverFull)
	}
	return windowsDiscoverWithFastPath(ctx, dataDir, windowsDiscoverLeased)
}

// selectWindowsMainProcessesFromDiscovery selects verified main processes from
// an already discovered snapshot, degrading a lease-truncated snapshot (exactly
// one process) to a full native enumeration when the selection comes up empty.
// A full snapshot that found nothing or many is never re-enumerated, so idle
// status polls do not pay for a second snapshot.
func selectWindowsMainProcessesFromDiscovery(ctx context.Context, dataDir string, payload windowsDiscoverPayload, profile, expectedExecutable string) (windowsDiscoverPayload, []WindowsProcessInfo, error) {
	matches, err := SelectWindowsMainProcesses(payload.SID, payload.desktopProcesses(), expectedExecutable, profile)
	if err != nil {
		return payload, nil, err
	}
	if len(matches) > 0 || len(payload.Processes) != 1 {
		return payload, matches, nil
	}
	full, fullErr := windowsDiscoverWithFastPath(ctx, dataDir, windowsDiscoverFull)
	if fullErr != nil {
		return payload, matches, nil
	}
	fullMatches, selErr := SelectWindowsMainProcesses(full.SID, full.desktopProcesses(), expectedExecutable, profile)
	if selErr != nil {
		return payload, matches, nil
	}
	return full, fullMatches, nil
}

// selectWindowsMainProcessesDiscovered discovers the current Kimi Code process
// snapshot honoring the caller's profile and selects verified main processes.
// A valid lease probe returns only the leased daily instance, so an isolated
// profile (which can never match it) or an empty selection degrades to a full
// native enumeration before any PowerShell slow path runs.
func selectWindowsMainProcessesDiscovered(ctx context.Context, dataDir, profile, expectedExecutable string) (windowsDiscoverPayload, []WindowsProcessInfo, error) {
	payload, err := windowsDiscoverForAttach(ctx, dataDir, profile)
	if err != nil {
		return windowsDiscoverPayload{}, nil, err
	}
	return selectWindowsMainProcessesFromDiscovery(ctx, dataDir, payload, profile, expectedExecutable)
}

func (p windowsDiscoverPayload) desktopProcesses() []WindowsProcessInfo {
	var processes []WindowsProcessInfo
	for _, proc := range p.Processes {
		if p.SessionID != 0 && proc.SessionID == p.SessionID {
			processes = append(processes, proc)
		}
	}
	return processes
}

// WindowsProcessInfo captures the identity of a running Kimi Code process on Windows.
type WindowsProcessInfo struct {
	PID             int    `json:"pid"`
	ParentProcessID int    `json:"parentProcessId,omitempty"`
	SessionID       int    `json:"sessionId"`
	OwnerSID        string `json:"ownerSid"`
	Executable      string `json:"executable"`
	CommandLine     string `json:"commandLine"`
	Started         string `json:"started"`
	Elevated        bool   `json:"elevated,omitempty"`
}

// WindowsLauncherState records the exact Kimi Code process and loopback debug
// port launched by our Windows launcher so we can distinguish launcher-managed
// daily instances from unrelated debugging sessions.
type WindowsLauncherState struct {
	PID           int    `json:"pid"`
	DebugPort     int    `json:"debugPort"`
	InspectorPort int    `json:"inspectorPort,omitempty"`
	OwnerSID      string `json:"ownerSid,omitempty"`
	SessionID     int    `json:"sessionId,omitempty"`
	Executable    string `json:"executable"`
	Started       string `json:"started"`
	LaunchedByUs  bool   `json:"launchedByUs"`
	LaunchedAt    string `json:"launchedAt"`
}

// WindowsPortListener represents one TCP listening socket entry reported by the OS.
type WindowsPortListener struct {
	PID          int    `json:"pid"`
	LocalAddress string `json:"localAddress"`
	LocalPort    int    `json:"localPort"`
}

// WindowsTCPConnection represents an established TCP connection used to audit
// whether any foreign local process connected to Kimi Code's debugging port.
type WindowsTCPConnection struct {
	PID           int    `json:"pid"`
	LocalAddress  string `json:"localAddress"`
	LocalPort     int    `json:"localPort"`
	RemoteAddress string `json:"remoteAddress"`
	RemotePort    int    `json:"remotePort"`
	State         string `json:"state"`
}

// WindowsDebugClientAlert records a non-self process connected to the debugging port.
type WindowsDebugClientAlert struct {
	PeerPID       int    `json:"peerPid"`
	PeerLocalPort int    `json:"peerLocalPort"`
	DebugPort     int    `json:"debugPort"`
	Reason        string `json:"reason"`
}

// WindowsBinaryInfo summarizes the verified PE/Electron binary properties.
type WindowsBinaryInfo struct {
	Arch            string `json:"arch"`
	ElectronPresent bool   `json:"electronPresent"`
	FuseVersion     byte   `json:"fuseVersion"`
	FuseCount       int    `json:"fuseCount"`
	InspectorFuseOn bool   `json:"inspectorFuseOn"`
	RunAsNodeFuseOn bool   `json:"runAsNodeFuseOn"`
}

func (info WindowsBinaryInfo) supportsInspector() bool {
	return info.FuseVersion == 1 && info.FuseCount > windowsInspectorFuse && info.InspectorFuseOn
}

func (info WindowsBinaryInfo) supportsLiveAttach() bool {
	return info.supportsInspector() && info.RunAsNodeFuseOn
}

func windowsResidentTaskName(dir string) (string, error) {
	if dir == "" {
		return "", errors.New("缺少增强数据目录")
	}
	absolute, err := filepath.Abs(dir)
	if err != nil {
		return "", fmt.Errorf("无法解析后台接入数据目录：%w", err)
	}
	return "KimiCodePlus-" + sha256Hex([]byte(strings.ToLower(cleanWindowsPath(absolute))))[:16], nil
}

// WindowsLauncherPaths returns the fixed launcher locations under dataDir.
func WindowsLauncherPaths(dataDir string) (launcherDir, scriptPath, configPath, statePath string) {
	launcherDir = filepath.Join(dataDir, "launcher")
	scriptPath = filepath.Join(launcherDir, windowsLauncherScriptName)
	configPath = filepath.Join(launcherDir, windowsLauncherConfigFile)
	statePath = filepath.Join(dataDir, windowsLauncherStateFile)
	return
}

// DefaultWindowsKimiExecutable resolves the standard per-user Kimi Code.exe path.
func DefaultWindowsKimiExecutable(localAppData, explicitExe string) (string, error) {
	if trimmed := strings.TrimSpace(explicitExe); trimmed != "" {
		candidate, err := WindowsExecutablePath(trimmed, runtime.GOOS == "windows")
		if err != nil {
			return "", err
		}
		return candidate, nil
	}
	base := strings.TrimSpace(localAppData)
	if !isWindowsAbsPath(base) {
		return "", errors.New("无法定位 LOCALAPPDATA 目录，请显式指定 Kimi Code.exe 路径")
	}
	return joinWindowsPath(base, "Programs", "Kimi Code", WindowsKimiExecutableName), nil
}

// EffectiveKimiHomeDefault is the single KimiHome default used by the CLI
// (attach/launch/core) and the Windows launcher: an explicit value wins, daily
// instances fall back to KIMI_CODE_HOME and then ~/.kimi-code, and isolated
// profiles must always be explicit.
func EffectiveKimiHomeDefault(explicit, profile string, allowDaily bool) string {
	if strings.TrimSpace(explicit) != "" {
		return explicit
	}
	if strings.TrimSpace(profile) != "" || !allowDaily {
		return ""
	}
	if envHome := strings.TrimSpace(os.Getenv("KIMI_CODE_HOME")); envHome != "" {
		return envHome
	}
	if home, err := os.UserHomeDir(); err == nil && home != "" {
		return filepath.Join(home, ".kimi-code")
	}
	return ""
}

// windowsLegacyResidentTaskName derives the scheduled-task name the
// pre-refactor installer hashed from the raw directory (possibly relative), so
// upgrading an old relative --data-dir install can still unregister its task.
func windowsLegacyResidentTaskName(dir string) string {
	return "KimiCodePlus-" + sha256Hex([]byte(strings.ToLower(filepath.Clean(dir))))[:16]
}

// windowsLeaseProbeAliveNative answers whether the saved launcher lease still
// describes a live, matching host. The Windows platform file registers the
// native probe; it never runs the debug-port audit so restart-time consent
// checks cannot swallow the audit budget.
var windowsLeaseProbeAliveNative = func(string) bool { return false }

// WindowsLauncherLeaseAlive reports whether the launcher lease names a running
// host: same PID, same start time, same executable and same debugging port.
func WindowsLauncherLeaseAlive(dataDir string) bool {
	return windowsLeaseProbeAliveNative(dataDir)
}

var windowsDriveRelativePath = regexp.MustCompile(`^[A-Za-z]:[^\\/]`)

func cleanWindowsPath(p string) string {
	p = strings.TrimSpace(p)
	if p == "" {
		return ""
	}
	// A path that is already absolute in the host's own syntax (POSIX form,
	// no drive or backslash) must round-trip unchanged: rewriting separators
	// would corrupt it into a relative Windows-shaped string. A leading
	// double slash is the forward-slash UNC form and stays on the Windows path.
	if filepath.IsAbs(p) && !strings.HasPrefix(p, "//") && !strings.ContainsAny(p, `:\`) {
		return filepath.Clean(p)
	}
	p = strings.ReplaceAll(p, "/", `\`)
	// 扩展长度（\\?\C:\...）与设备（\\.\...）形态：卷/设备元素原样保留，
	// 只规范化其余部分；按 UNC 解析会把 \\?\C: 丢成 \\?\C。
	if strings.HasPrefix(p, `\\?\`) || strings.HasPrefix(p, `\\.\`) {
		if len(p) >= 7 && isWindowsDriveByte(p[4]) && p[5] == ':' {
			if p[6] == '\\' {
				return p[:7] + cleanWindowsRelative(p[7:], true)
			}
			return p[:6] + `\` + cleanWindowsRelative(p[6:], true)
		}
		// 设备名等其他形态原样保留。
		return p
	}
	root := ""
	rest := p
	if strings.HasPrefix(p, `\\`) {
		if p == `\\` {
			return p
		}
		// UNC form: keep exactly \\server\share as the root so the remainder
		// is cleaned like any relative part; consuming the whole remainder
		// here would duplicate it into the result.
		root = `\\`
		rest = strings.TrimLeft(p[2:], `\`)
		if slash := strings.IndexByte(rest, '\\'); slash < 0 {
			root += rest
			rest = ""
		} else {
			server := rest[:slash]
			rest = rest[slash+1:]
			share := rest
			if shareEnd := strings.IndexByte(rest, '\\'); shareEnd >= 0 {
				share = rest[:shareEnd]
				rest = rest[shareEnd+1:]
			} else {
				rest = ""
			}
			root += server + `\` + share
			if rest != "" {
				root += `\`
			}
		}
	} else if len(p) >= 2 && p[1] == ':' {
		root, rest = p[:2]+`\`, p[2:]
	} else if strings.HasPrefix(p, `\`) {
		// A single leading backslash is the drive-relative rooted form
		// (\Apps\Kimi Code.exe); dropping it would turn the path relative.
		root, rest = `\`, p[1:]
	}
	return root + cleanWindowsRelative(rest, root != "")
}

func isWindowsDriveByte(b byte) bool {
	return b >= 'A' && b <= 'Z' || b >= 'a' && b <= 'z'
}

// cleanWindowsRelative resolves . / .. and empty segments against a root that
// is already established; on a relative path leading .. survive verbatim.
func cleanWindowsRelative(rest string, rooted bool) string {
	parts := strings.Split(strings.Trim(rest, `\`), `\`)
	cleaned := make([]string, 0, len(parts))
	for _, part := range parts {
		switch part {
		case "", ".":
		case "..":
			if len(cleaned) > 0 && cleaned[len(cleaned)-1] != ".." {
				cleaned = cleaned[:len(cleaned)-1]
			} else if !rooted {
				cleaned = append(cleaned, part)
			}
		default:
			cleaned = append(cleaned, part)
		}
	}
	return strings.Join(cleaned, `\`)
}

func joinWindowsPath(parts ...string) string {
	cleaned := make([]string, 0, len(parts))
	for _, part := range parts {
		part = strings.TrimSpace(part)
		if part == "" {
			continue
		}
		part = cleanWindowsPath(part)
		if part == "" || part == `\` || part == `\\` || part == `/` {
			continue
		}
		cleaned = append(cleaned, part)
	}
	if len(cleaned) == 0 {
		return ""
	}
	// cleanWindowsPath preserves each part's root (drive, UNC, drive-relative
	// or POSIX), so the join only inserts separators; trimming here would
	// strip the root off UNC candidates like \\NAS\Tools.
	joined := cleaned[0]
	separator := `\`
	if strings.HasPrefix(joined, "/") {
		separator = `/`
	}
	for _, part := range cleaned[1:] {
		if !strings.HasSuffix(joined, separator) && !strings.HasPrefix(part, separator) {
			joined += separator
		}
		joined += part
	}
	return joined
}

func isWindowsAbsPath(p string) bool {
	if len(p) >= 3 && ((p[0] >= 'A' && p[0] <= 'Z') || (p[0] >= 'a' && p[0] <= 'z')) && p[1] == ':' && (p[2] == '\\' || p[2] == '/') {
		return true
	}
	return strings.HasPrefix(p, `\\`) || filepath.IsAbs(p)
}

func windowsPathBase(p string) string {
	trimmed := strings.TrimRight(strings.TrimSpace(p), `/\`)
	if separator := strings.LastIndexAny(trimmed, `/\`); separator >= 0 {
		return trimmed[separator+1:]
	}
	return trimmed
}

var windowsEnvironmentPattern = regexp.MustCompile(`%([^%]+)%`)

func windowsExpandEnvironment(value string) string {
	value = strings.TrimSpace(value)
	if len(value) >= 2 && value[0] == '"' && value[len(value)-1] == '"' {
		value = strings.TrimSpace(value[1 : len(value)-1])
	}
	return windowsEnvironmentPattern.ReplaceAllStringFunc(value, func(token string) string {
		name := token[1 : len(token)-1]
		if expanded, ok := os.LookupEnv(name); ok {
			return expanded
		}
		return token
	})
}

func windowsStripIconLocation(value string) string {
	candidate := strings.TrimSpace(value)
	if strings.HasPrefix(candidate, `"`) {
		if end := strings.IndexByte(candidate[1:], '"'); end >= 0 {
			candidate = strings.TrimSpace(candidate[1 : end+1])
		}
	}
	if comma := strings.LastIndexByte(candidate, ','); comma >= 0 {
		if index := strings.TrimSpace(candidate[comma+1:]); index != "" {
			valid := true
			for i, r := range index {
				if i == 0 && (r == '-' || r == '+') {
					continue
				}
				if r < '0' || r > '9' {
					valid = false
					break
				}
			}
			if valid && index != "-" && index != "+" {
				return strings.TrimSpace(candidate[:comma])
			}
		}
	}
	return candidate
}

// WindowsExecutablePath normalizes explicit host paths, accepting a directory,
// an omitted .exe suffix and a relative path against the working directory.
func WindowsExecutablePath(value string, resolveFinal bool) (string, error) {
	candidate := strings.TrimSpace(value)
	if candidate == "" {
		return "", errors.New("Windows Kimi Code 可执行文件路径不能为空")
	}
	if len(candidate) >= 2 && candidate[0] == '"' && candidate[len(candidate)-1] == '"' {
		candidate = strings.TrimSpace(candidate[1 : len(candidate)-1])
	}
	if runtime.GOOS != "windows" && windowsDriveRelativePath.MatchString(candidate) {
		candidate = `\` + candidate
	}
	if !isWindowsAbsPath(candidate) {
		if runtime.GOOS == "windows" {
			absolute, err := filepath.Abs(windowsStripIconLocation(candidate))
			if err != nil {
				return "", fmt.Errorf("无法解析 Windows 宿主相对路径：%w", err)
			}
			candidate = absolute
		} else if filepath.IsAbs(candidate) {
			candidate = filepath.Clean(candidate)
		} else {
			return "", errors.New("Windows Kimi Code 可执行文件路径必须是绝对路径，或相对于当前目录的路径")
		}
	}
	if strings.EqualFold(windowsPathBase(candidate), WindowsKimiExecutableName) {
		candidate = cleanWindowsPath(candidate)
	} else {
		base := windowsPathBase(candidate)
		if len(base) >= 4 && strings.EqualFold(base[len(base)-4:], ".exe") {
			return "", fmt.Errorf("Windows 宿主可执行文件必须命名为 %s", WindowsKimiExecutableName)
		}
		candidate = joinWindowsPath(candidate, WindowsKimiExecutableName)
	}
	if runtime.GOOS == "windows" && resolveFinal {
		if final, err := windowsFinalPath(candidate); err == nil {
			candidate = final
		}
	}
	return candidate, nil
}

func windowsInstallationCandidate(value string) string {
	candidate := windowsStripIconLocation(windowsExpandEnvironment(value))
	if candidate == "" {
		return ""
	}
	if strings.EqualFold(windowsPathBase(candidate), WindowsKimiExecutableName) {
		if !isWindowsAbsPath(candidate) {
			return ""
		}
		return cleanWindowsPath(candidate)
	}
	if isWindowsAbsPath(candidate) {
		return joinWindowsPath(candidate, WindowsKimiExecutableName)
	}
	if filepath.IsAbs(candidate) && filepath.Base(candidate) != "." {
		return filepath.Join(candidate, WindowsKimiExecutableName)
	}
	return ""
}

var windowsFinalPathNative = func(string) (string, error) {
	return "", errors.New("Windows 最终路径仅在 Windows 上可用")
}

func windowsFinalPath(candidate string) (string, error) {
	return windowsFinalPathNative(candidate)
}

var windowsAttachHealthyInstanceAliveDefault = func(context.Context, int, int, string) bool { return false }

// windowsCanonicalIdentity resolves a path to the filesystem's own name for the
// same file when possible; ok reports whether Windows could resolve it.
func windowsCanonicalIdentity(candidate string) (string, bool) {
	final, err := windowsFinalPath(candidate)
	if err != nil || strings.TrimSpace(final) == "" {
		return candidate, false
	}
	return cleanWindowsPath(final), true
}

// WindowsPathEqual compares logical paths first, then asks Windows for their
// final filesystem identities. The final lookup handles 8.3 names, junctions,
// Scoop shims and UNC aliases without treating unrelated directories as equal.
// A one-sided resolution still compares against the other path's logical form:
// the side that failed to resolve may simply not exist (yet).
func WindowsPathEqual(a, b string) bool {
	a, b = windowsExpandEnvironment(a), windowsExpandEnvironment(b)
	if a == "" || b == "" {
		return false
	}
	a, b = cleanWindowsPath(a), cleanWindowsPath(b)
	if strings.EqualFold(a, b) {
		return true
	}
	canonicalA, okA := windowsCanonicalIdentity(a)
	canonicalB, okB := windowsCanonicalIdentity(b)
	switch {
	case okA && okB:
		return strings.EqualFold(canonicalA, canonicalB)
	case okA:
		return strings.EqualFold(canonicalA, b)
	case okB:
		return strings.EqualFold(a, canonicalB)
	}
	return false
}

type WindowsExecutableDiscovery struct {
	SID       string
	Processes []WindowsProcessInfo
	Installed []string
}

// ResolveWindowsKimiExecutable discovers an installation without weakening the
// existing process identity, PE and Electron checks. Only previously saved and
// OS-discovered candidates require an existing file here; an explicit path is
// diagnosed by VerifyWindowsBinaryFile so its original error is preserved.
func ResolveWindowsKimiExecutable(localAppData, explicitExe string, saved *WindowsLauncherConfig, discovery WindowsExecutableDiscovery) (string, error) {
	if strings.TrimSpace(explicitExe) != "" {
		return DefaultWindowsKimiExecutable(localAppData, explicitExe)
	}
	if discovery.SID != "" && len(discovery.Processes) > 0 {
		procs, err := SelectWindowsMainProcesses(discovery.SID, discovery.Processes, "", "")
		if err != nil && !errors.Is(err, ErrWindowsHostCommandLineUnreadable) {
			return "", err
		}
		// 命令行不可读的提权宿主不阻断解析：继续走保存配置/注册表候选，
		// 显式诊断由后续按 exe 的选择层给出。
		if err == nil {
			var executable string
			paths := map[string]bool{}
			for _, proc := range procs {
				if !isWindowsAbsPath(proc.Executable) || !strings.EqualFold(windowsPathBase(proc.Executable), WindowsKimiExecutableName) {
					continue
				}
				pathKey := strings.ToLower(cleanWindowsPath(proc.Executable))
				if !paths[pathKey] {
					for existing := range paths {
						if WindowsPathEqual(existing, proc.Executable) {
							pathKey = existing
							break
						}
					}
				}
				paths[pathKey] = true
				executable = cleanWindowsPath(proc.Executable)
			}
			if len(paths) > 1 {
				return "", errors.New("检测到多个不同安装目录的 Kimi Code 主进程，请关闭多余的客户端，或使用 --kimi-exe 显式指定 Kimi Code.exe 的完整路径")
			}
			if executable != "" {
				return executable, nil
			}
		}
	}
	var savedPath string
	if saved != nil {
		savedPath = saved.KimiExecutable
	}
	candidates := append([]string{savedPath}, discovery.Installed...)
	if base := strings.TrimSpace(localAppData); isWindowsAbsPath(base) {
		candidates = append(candidates, filepath.Join(base, "Programs", "Kimi Code", WindowsKimiExecutableName))
	}
	seen := map[string]bool{}
	for _, candidate := range candidates {
		candidate = windowsInstallationCandidate(candidate)
		if candidate == "" || !strings.EqualFold(windowsPathBase(candidate), WindowsKimiExecutableName) {
			continue
		}
		key := strings.ToLower(candidate)
		duplicate := seen[key]
		if !duplicate {
			for existing := range seen {
				if WindowsPathEqual(existing, candidate) {
					key = existing
					duplicate = true
					break
				}
			}
		}
		if duplicate {
			continue
		}
		seen[key] = true
		info, err := os.Stat(candidate)
		if err == nil && info.Mode().IsRegular() {
			return candidate, nil
		}
	}
	return "", errors.New("未找到 Kimi Code.exe。若 Kimi Code 安装在自定义目录，请使用 --kimi-exe 指定完整路径，例如 --kimi-exe \"D:\\Apps\\Kimi Code\\Kimi Code.exe\"")
}

// SplitWindowsCommandLine applies the Windows CRT argv rules: backslashes only
// escape a following quote and a run before the closing quote is halved.
func SplitWindowsCommandLine(commandLine string) []string {
	var args []string
	for len(strings.TrimSpace(commandLine)) > 0 {
		commandLine = strings.TrimLeft(commandLine, " \t\r\n")
		if commandLine == "" {
			break
		}
		var cur strings.Builder
		inQuotes := false
		for len(commandLine) > 0 {
			slashes := 0
			for len(commandLine) > 0 && commandLine[0] == '\\' {
				slashes++
				commandLine = commandLine[1:]
			}
			if len(commandLine) > 0 && commandLine[0] == '"' {
				cur.WriteString(strings.Repeat(`\`, slashes/2))
				if slashes%2 == 1 {
					cur.WriteByte('"')
					commandLine = commandLine[1:]
					continue
				}
				if inQuotes && len(commandLine) > 1 && commandLine[1] == '"' {
					cur.WriteByte('"')
					commandLine = commandLine[2:]
					continue
				}
				inQuotes = !inQuotes
				commandLine = commandLine[1:]
				continue
			}
			cur.WriteString(strings.Repeat(`\`, slashes))
			if commandLine == "" {
				break
			}
			ch := commandLine[0]
			commandLine = commandLine[1:]
			if !inQuotes && (ch == ' ' || ch == '\t' || ch == '\r' || ch == '\n') {
				break
			}
			cur.WriteByte(ch)
		}
		args = append(args, cur.String())
	}
	return args
}

// WindowsExecutableFromCommandLine accepts a quoted path or a legacy unquoted
// path by anchoring the argv[0] boundary at the final .exe suffix.
func WindowsExecutableFromCommandLine(commandLine string) string {
	trimmed := strings.TrimSpace(commandLine)
	if trimmed == "" {
		return ""
	}
	if trimmed[0] != '"' {
		if lower := strings.ToLower(trimmed); strings.HasPrefix(lower, strings.ToLower(WindowsKimiExecutableName)) {
			rest := trimmed[len(WindowsKimiExecutableName):]
			if rest == "" || rest[0] == ' ' || rest[0] == '\t' {
				return WindowsKimiExecutableName
			}
		}
		if args := SplitWindowsCommandLine(trimmed); len(args) > 0 && strings.EqualFold(args[0], WindowsKimiExecutableName) {
			return args[0]
		}
		if end := strings.Index(strings.ToLower(trimmed), strings.ToLower(WindowsKimiExecutableName)); end >= 0 {
			after := end + len(WindowsKimiExecutableName)
			if after == len(trimmed) || trimmed[after] == ' ' || trimmed[after] == '\t' {
				candidate := strings.TrimSpace(trimmed[:after])
				if isWindowsAbsPath(candidate) || strings.Contains(candidate, `\`) || strings.Contains(candidate, "/") {
					return candidate
				}
			}
		}
	}
	args := SplitWindowsCommandLine(trimmed)
	if len(args) == 0 {
		return ""
	}
	return args[0]
}

func windowsCommandLineWithoutExecutable(commandLine string) string {
	trimmed := strings.TrimLeft(commandLine, " \t\r\n")
	if trimmed == "" {
		return ""
	}
	declared := WindowsExecutableFromCommandLine(trimmed)
	if declared == "" {
		return ""
	}
	if trimmed[0] == '"' {
		if end := strings.IndexByte(trimmed[1:], '"'); end >= 0 {
			return strings.TrimLeft(trimmed[end+2:], " \t\r\n")
		}
		return ""
	}
	if strings.HasPrefix(trimmed, declared) {
		return strings.TrimLeft(trimmed[len(declared):], " \t\r\n")
	}
	if end := strings.Index(strings.ToLower(trimmed), strings.ToLower(declared)); end >= 0 {
		return strings.TrimLeft(trimmed[end+len(declared):], " \t\r\n")
	}
	return ""
}

func windowsArgumentsForMainProcess(commandLine string) []string {
	return SplitWindowsCommandLine(windowsCommandLineWithoutExecutable(commandLine))
}

var windowsFlagValuePrefixes = []string{
	"--remote-debugging-port", "--remote-debugging-address", "--user-data-dir", "--user-data-path",
	"--session-data-dir", "--inspect", "--inspect-brk", "--profile",
}

func windowsArgumentConsumesValue(index int, args []string) bool {
	if index < 0 || index >= len(args) {
		return false
	}
	arg := strings.ToLower(args[index])
	for _, prefix := range windowsFlagValuePrefixes {
		if arg == prefix {
			return true
		}
	}
	return false
}

func isWindowsOpeningArgument(arg string) bool {
	trimmed := strings.TrimSpace(arg)
	if trimmed == "" || trimmed[0] == '-' {
		return false
	}
	if isWindowsAbsPath(trimmed) || filepath.IsAbs(trimmed) || strings.ContainsAny(trimmed, `/\`) {
		return true
	}
	return strings.Contains(trimmed, ":")
}

func windowsHasPositionalOpenTarget(args []string) bool {
	for i := 0; i < len(args); i++ {
		if windowsArgumentConsumesValue(i-1, args) {
			continue
		}
		if isWindowsOpeningArgument(args[i]) {
			return true
		}
	}
	return false
}

func expectedExecutableOrDeclared(expected, declared string) string {
	if expected != "" {
		return expected
	}
	return declared
}

func windowsProcessMatchesProfile(args []string, profile string) bool {
	for i, arg := range args {
		lower := strings.ToLower(arg)
		for _, flag := range []string{"--user-data-dir", "--user-data-path", "--session-data-dir"} {
			if strings.HasPrefix(lower, flag+"=") && WindowsPathEqual(arg[len(flag)+1:], profile) {
				return true
			}
			if lower == flag && i+1 < len(args) && WindowsPathEqual(args[i+1], profile) {
				return true
			}
		}
	}
	return false
}

func extractDebugPortArg(args []string) (int, bool) {
	for i := 0; i < len(args); i++ {
		lower := strings.ToLower(args[i])
		if strings.HasPrefix(lower, "--remote-debugging-port=") {
			val := strings.TrimPrefix(lower, "--remote-debugging-port=")
			if port, err := strconv.Atoi(val); err == nil && port > 0 && port <= 65535 {
				return port, true
			}
		} else if lower == "--remote-debugging-port" && i+1 < len(args) {
			if port, err := strconv.Atoi(args[i+1]); err == nil && port > 0 && port <= 65535 {
				return port, true
			}
		}
	}
	return 0, false
}

func isWindowsDebugArg(arg string) bool {
	lower := strings.ToLower(strings.TrimSpace(arg))
	for _, prefix := range []string{
		"--inspect", "-inspect",
		"--debug", "-debug",
		"--remote-debugging", "-remote-debugging",
		"--user-data-dir", "-user-data-dir",
		"--user-data-path", "-user-data-path",
		"--session-data-dir", "-session-data-dir",
		"--profile", "-profile",
		"--guest", "-guest",
		"--incognito", "-incognito",
	} {
		if lower == prefix || strings.HasPrefix(lower, prefix+"=") || strings.HasPrefix(lower, prefix+"-") {
			return true
		}
	}
	return false
}

// windowsLauncherOwnsProcess reports whether the lease describes exactly this
// process lifetime: the launcher's pid, start time, owner and executable.
func windowsLauncherOwnsProcess(launcher *WindowsLauncherState, info WindowsProcessInfo) bool {
	return launcher != nil &&
		launcher.LaunchedByUs &&
		launcher.PID == info.PID &&
		launcher.OwnerSID != "" && launcher.OwnerSID == info.OwnerSID &&
		launcher.Started != "" &&
		hostStartedEqual(launcher.Started, info.Started) &&
		(launcher.SessionID == 0 || launcher.SessionID == info.SessionID) &&
		WindowsPathEqual(launcher.Executable, info.Executable)
}

// windowsLauncherLeaseExpired reports whether a saved lease points at a process
// that no longer exists in the active process list. Leases are matched by pid
// and start time so pid reuse cannot keep an old lease alive. Start times are
// compared through hostStartedEqual: leases written by the PowerShell path
// carry seven fractional digits while the native probe trims trailing zeros.
func windowsLauncherLeaseExpired(lease *WindowsLauncherState, processes []WindowsProcessInfo) bool {
	if lease == nil {
		return false
	}
	for _, proc := range processes {
		if proc.PID == lease.PID && lease.Started != "" && hostStartedEqual(lease.Started, proc.Started) {
			return false
		}
	}
	return true
}

// IsWindowsDebugInstance determines whether a Windows Kimi Code command line
// represents an external debugging/test instance. An instance launched by our
// launcher whose PID, start time, executable, and loopback debugging port all
// match the launcher lease is treated as a daily instance (returns false), while
// any other debug/alternate-profile flag is still treated as a debug instance.
func IsWindowsDebugInstance(info WindowsProcessInfo, launcher *WindowsLauncherState) bool {
	args := windowsArgumentsForMainProcess(info.CommandLine)
	matchesLauncher := windowsLauncherOwnsProcess(launcher, info) && launcher.DebugPort > 0

	expectedPortFlag := ""
	if matchesLauncher {
		expectedPortFlag = fmt.Sprintf("--remote-debugging-port=%d", launcher.DebugPort)
	}

	for i := 0; i < len(args); i++ {
		arg := args[i]
		lower := strings.ToLower(arg)
		if matchesLauncher {
			if launcher.InspectorPort > 0 && lower == "--inspect=127.0.0.1:"+strconv.Itoa(launcher.InspectorPort) {
				continue
			}
			if lower == expectedPortFlag {
				continue
			}
			if lower == "--remote-debugging-address=127.0.0.1" {
				continue
			}
			if lower == "--remote-debugging-port" && i+1 < len(args) && args[i+1] == strconv.Itoa(launcher.DebugPort) {
				i++
				continue
			}
			if lower == "--remote-debugging-address" && i+1 < len(args) && args[i+1] == "127.0.0.1" {
				i++
				continue
			}
		}
		if isWindowsDebugArg(arg) {
			return true
		}
	}
	return false
}

// SelectWindowsMainProcesses filters raw Win32_Process records down to verified
// Kimi Code main Electron processes owned by currentSID. Helper processes
// (--type=...) and non-flag script invocations (e.g. Kimi Code.exe ./bin/...)
// are ignored.
func SelectWindowsMainProcesses(
	currentSID string,
	processes []WindowsProcessInfo,
	expectedExecutable string,
	profile string,
) ([]WindowsProcessInfo, error) {
	currentSID = strings.TrimSpace(currentSID)
	if currentSID == "" {
		return nil, errors.New("无法确定当前 Windows 用户 SID，拒绝接入")
	}
	kimiPIDs := map[int]bool{}
	for _, proc := range processes {
		if proc.PID > 0 && strings.EqualFold(windowsPathBase(proc.Executable), WindowsKimiExecutableName) {
			kimiPIDs[proc.PID] = true
		}
	}
	var matches []WindowsProcessInfo
	var unreadableErr error
	for _, proc := range processes {
		if proc.PID <= 0 {
			continue
		}
		if strings.TrimSpace(proc.OwnerSID) != currentSID {
			continue
		}
		if proc.ParentProcessID > 0 && kimiPIDs[proc.ParentProcessID] {
			continue
		}
		declaredExecutable := WindowsExecutableFromCommandLine(proc.CommandLine)
		if declaredExecutable == "" {
			if strings.TrimSpace(proc.Executable) != "" {
				// 同用户的 Kimi Code.exe 记录缺少命令行几乎总是提权宿主：
				// 收集诊断而不是静默跳过，但同快照里的有效主进程优先，
				// 只在没有任何有效匹配时才把诊断返回给用户。
				unreadableErr = fmt.Errorf("%w（PID %d，可能以管理员身份运行）；请在相同权限级别重新打开 Kimi Code", ErrWindowsHostCommandLineUnreadable, proc.PID)
			}
			continue
		}
		if expectedExecutable != "" && !WindowsPathEqual(declaredExecutable, expectedExecutable) {
			continue
		}
		args := windowsArgumentsForMainProcess(proc.CommandLine)
		if windowsHasPositionalOpenTarget(args) {
			continue
		}
		isHelper := false
		for _, arg := range args {
			lower := strings.ToLower(arg)
			if strings.HasPrefix(lower, "--type=") || lower == "--type" || strings.HasPrefix(lower, "-type=") {
				isHelper = true
				break
			}
		}
		if isHelper {
			continue
		}
		if _, err := time.Parse(time.RFC3339Nano, strings.TrimSpace(proc.Started)); err != nil {
			return nil, errors.New("无法解析 Windows 宿主进程启动时间，拒绝接入")
		}
		if !WindowsPathEqual(proc.Executable, expectedExecutableOrDeclared(expectedExecutable, declaredExecutable)) {
			return nil, errors.New("运行中的 Kimi Code 进程可执行文件与命令行不一致，拒绝接入")
		}
		if profile != "" && !windowsProcessMatchesProfile(args, profile) {
			continue
		}
		matches = append(matches, proc)
	}
	if len(matches) == 0 && unreadableErr != nil {
		return nil, unreadableErr
	}
	return matches, nil
}

// VerifyWindowsProcessIdentity compares a freshly queried process snapshot
// against the previously verified identity so PID reuse or ownership change is
// caught before any CDP command runs.
func VerifyWindowsProcessIdentity(expected, current WindowsProcessInfo) error {
	if expected.PID <= 0 || current.PID != expected.PID {
		return errors.New("Windows 宿主进程号在接入过程中发生变化，已停止接入")
	}
	if expected.OwnerSID == "" || current.OwnerSID != expected.OwnerSID {
		return errors.New("Windows 宿主进程属主 SID 不匹配，拒绝接入")
	}
	if current.SessionID != expected.SessionID {
		return errors.New("Windows 宿主桌面会话已变化，拒绝接入")
	}
	// Start times compare through hostStartedEqual: the PowerShell discovery
	// and the native probe serialize the same instant with different trailing
	// zeros, and PID reuse must still be caught by a genuinely different time.
	if expected.Started == "" || !hostStartedEqual(expected.Started, current.Started) {
		return errors.New("Windows 宿主进程启动时间已变化（可能发生 PID 复用），已停止接入")
	}
	if !WindowsPathEqual(expected.Executable, current.Executable) {
		return errors.New("Windows 宿主进程可执行文件路径发生变化，拒绝接入")
	}
	return nil
}

// VerifyWindowsPEAndFuses validates the PE header (x64 or ARM64), presence of
// the Electron runtime marker, and the Electron fuse sentinel block in memory.
func VerifyWindowsPEAndFuses(data []byte) (WindowsBinaryInfo, error) {
	info, err := verifyPEHeader(data)
	if err != nil {
		return WindowsBinaryInfo{}, err
	}
	if !bytes.Contains(data, []byte("Electron/")) {
		return WindowsBinaryInfo{}, ErrWindowsNotElectron
	}
	sentinel := []byte(fuseSentinelPrefix + fuseSentinelSuffix)
	at := bytes.Index(data, sentinel)
	if at < 0 {
		return WindowsBinaryInfo{}, ErrUnknownFuseLayout
	}
	block := at + len(sentinel)
	if block+fuseBlockPrefixLen > len(data) {
		return WindowsBinaryInfo{}, ErrUnknownFuseLayout
	}
	version := data[block]
	count := int(data[block+1])
	if version != 1 || count <= windowsInspectorFuse || count > fuseMaxCount || block+fuseBlockPrefixLen+count > len(data) {
		return WindowsBinaryInfo{}, ErrUnknownFuseLayout
	}
	fuses := data[block+fuseBlockPrefixLen : block+fuseBlockPrefixLen+count]
	for _, b := range fuses {
		if b != '0' && b != '1' && b != 'r' {
			return WindowsBinaryInfo{}, ErrUnknownFuseLayout
		}
	}
	info.ElectronPresent = true
	info.FuseVersion = version
	info.FuseCount = count
	info.InspectorFuseOn = fuses[windowsInspectorFuse] == '1'
	info.RunAsNodeFuseOn = fuses[windowsRunAsNodeFuse] == '1'
	if !info.InspectorFuseOn {
		return info, ErrInspectorDisabled
	}
	return info, nil
}

func verifyPEHeader(header []byte) (WindowsBinaryInfo, error) {
	if len(header) < 64 || header[0] != 'M' || header[1] != 'Z' {
		return WindowsBinaryInfo{}, ErrWindowsInvalidPE
	}
	peOffset := int(binary.LittleEndian.Uint32(header[windowsPEHeaderOffsetField : windowsPEHeaderOffsetField+4]))
	if peOffset < 0 || peOffset+6 > len(header) {
		return WindowsBinaryInfo{}, ErrWindowsInvalidPE
	}
	if string(header[peOffset:peOffset+4]) != "PE\x00\x00" {
		return WindowsBinaryInfo{}, ErrWindowsInvalidPE
	}
	machine := binary.LittleEndian.Uint16(header[peOffset+4 : peOffset+6])
	switch machine {
	case windowsPEMachineAMD64:
		return WindowsBinaryInfo{Arch: "amd64"}, nil
	case windowsPEMachineARM64:
		return WindowsBinaryInfo{Arch: "arm64"}, nil
	default:
		return WindowsBinaryInfo{}, ErrWindowsInvalidPE
	}
}

// VerifyWindowsBinaryFile streams Kimi Code.exe from disk to verify PE header,
// Electron marker, and Electron fuse block without loading the entire 200MB EXE
// into memory at once.
func VerifyWindowsBinaryFile(executable string) (WindowsBinaryInfo, error) {
	f, err := os.Open(executable)
	if err != nil {
		return WindowsBinaryInfo{}, fmt.Errorf("无法读取 Windows 宿主可执行文件：%w", err)
	}
	defer f.Close()

	head := make([]byte, 4096)
	n, err := io.ReadFull(f, head)
	if err != nil && !errors.Is(err, io.EOF) && !errors.Is(err, io.ErrUnexpectedEOF) {
		return WindowsBinaryInfo{}, err
	}
	info, err := verifyPEHeader(head[:n])
	if err != nil {
		return WindowsBinaryInfo{}, err
	}

	if _, err := f.Seek(0, io.SeekStart); err != nil {
		return WindowsBinaryInfo{}, err
	}
	sentinel := []byte(fuseSentinelPrefix + fuseSentinelSuffix)
	electronMarker := []byte("Electron/")
	buf := make([]byte, windowsFuseScanChunkSize+windowsFuseScanCarrySize)
	carry := 0
	foundElectron := false
	foundFuse := false
	var fuseErr error

	for {
		readN, readErr := f.Read(buf[carry : carry+windowsFuseScanChunkSize])
		window := buf[:carry+readN]
		if !foundElectron && bytes.Contains(window, electronMarker) {
			foundElectron = true
		}
		if !foundFuse {
			if at := bytes.Index(window, sentinel); at >= 0 {
				block := at + len(sentinel)
				if block+fuseBlockPrefixLen <= len(window) {
					count := int(window[block+1])
					if count > fuseMaxCount {
						fuseErr = ErrFuseBlockTooLarge
						foundFuse = true
					} else if block+fuseBlockPrefixLen+count <= len(window) {
						version := window[block]
						if version != 1 || count <= windowsInspectorFuse {
							fuseErr = ErrUnknownFuseLayout
						} else {
							fuses := window[block+fuseBlockPrefixLen : block+fuseBlockPrefixLen+count]
							valid := true
							for _, b := range fuses {
								if b != '0' && b != '1' && b != 'r' {
									valid = false
									break
								}
							}
							if !valid {
								fuseErr = ErrUnknownFuseLayout
							} else {
								info.FuseVersion = version
								info.FuseCount = count
								info.InspectorFuseOn = fuses[windowsInspectorFuse] == '1'
								info.RunAsNodeFuseOn = fuses[windowsRunAsNodeFuse] == '1'
								if !info.InspectorFuseOn {
									fuseErr = ErrInspectorDisabled
								}
							}
						}
						foundFuse = true
					}
				}
			}
		}
		if foundElectron && foundFuse {
			break
		}
		if readErr == io.EOF {
			break
		}
		if readErr != nil {
			return WindowsBinaryInfo{}, readErr
		}
		if len(window) > windowsFuseScanCarrySize {
			copy(buf, window[len(window)-windowsFuseScanCarrySize:])
			carry = windowsFuseScanCarrySize
		} else {
			carry = len(window)
		}
	}
	if !foundElectron {
		return WindowsBinaryInfo{}, ErrWindowsNotElectron
	}
	if !foundFuse {
		return WindowsBinaryInfo{}, ErrUnknownFuseLayout
	}
	if fuseErr != nil {
		return info, fuseErr
	}
	info.ElectronPresent = true
	return info, nil
}

func isLoopbackIPString(addr string) bool {
	addr = strings.TrimSpace(strings.Trim(addr, "[]"))
	if addr == "127.0.0.1" || addr == "::1" || strings.EqualFold(addr, "localhost") {
		return true
	}
	ip := net.ParseIP(addr)
	return ip != nil && ip.IsLoopback()
}

// VerifyWindowsDebugPortOwner ensures the TCP listener on debugPort belongs
// strictly to expectedPID and binds exclusively to a loopback interface.
func VerifyWindowsDebugPortOwner(listeners []WindowsPortListener, debugPort int, expectedPID int) error {
	if debugPort <= 0 || debugPort > 65535 {
		return errors.New("无效的调试端口号")
	}
	if expectedPID <= 0 {
		return errors.New("无效的目标宿主 PID")
	}
	matchedExpected := false
	for _, l := range listeners {
		if l.LocalPort != debugPort {
			continue
		}
		if !isLoopbackIPString(l.LocalAddress) {
			return fmt.Errorf("%w（%s:%d）", ErrWindowsPortNotLocal, l.LocalAddress, l.LocalPort)
		}
		if l.PID != expectedPID {
			return fmt.Errorf("%w（端口 %d 实际属主 PID %d，预期 %d）", ErrWindowsPortNotOwned, debugPort, l.PID, expectedPID)
		}
		matchedExpected = true
	}
	if !matchedExpected {
		return fmt.Errorf("未在 127.0.0.1:%d 检测到目标宿主进程（PID %d）的调试监听端口", debugPort, expectedPID)
	}
	return nil
}

// DetectForeignDebugClients inspects established TCP connections against the
// debugging port and flags any local peer process other than hostPID and selfPID.
func DetectForeignDebugClients(connections []WindowsTCPConnection, debugPort, hostPID, selfPID int) []WindowsDebugClientAlert {
	if debugPort <= 0 {
		return nil
	}
	// Map local client port -> owning PID for connections targeting debugPort.
	peerByClientPort := map[int]int{}
	serverPeerPorts := map[int]bool{}
	for _, c := range connections {
		if !strings.EqualFold(c.State, "Established") && c.State != "" {
			continue
		}
		if c.LocalPort == debugPort && c.PID == hostPID {
			serverPeerPorts[c.RemotePort] = true
		}
		if c.RemotePort == debugPort && isLoopbackIPString(c.RemoteAddress) {
			peerByClientPort[c.LocalPort] = c.PID
		}
	}
	var alerts []WindowsDebugClientAlert
	seen := map[int]bool{}
	for clientPort := range serverPeerPorts {
		peerPID, ok := peerByClientPort[clientPort]
		if !ok {
			alerts = append(alerts, WindowsDebugClientAlert{
				PeerPID:       0,
				PeerLocalPort: clientPort,
				DebugPort:     debugPort,
				Reason:        fmt.Sprintf("检测到未知进程经本机端口 %d 连接到调试端口 %d", clientPort, debugPort),
			})
			continue
		}
		if peerPID == selfPID || peerPID == hostPID {
			continue
		}
		if seen[peerPID] {
			continue
		}
		seen[peerPID] = true
		alerts = append(alerts, WindowsDebugClientAlert{
			PeerPID:       peerPID,
			PeerLocalPort: clientPort,
			DebugPort:     debugPort,
			Reason:        fmt.Sprintf("检测到其他进程（PID %d）连接到 Kimi Code 调试端口 %d", peerPID, debugPort),
		})
	}
	return alerts
}

// FormatDebugClientAlerts renders a human-readable diagnostic warning string.
func FormatDebugClientAlerts(alerts []WindowsDebugClientAlert) string {
	if len(alerts) == 0 {
		return ""
	}
	parts := make([]string, 0, len(alerts))
	for _, a := range alerts {
		parts = append(parts, a.Reason)
	}
	return "调试端口安全告警：" + strings.Join(parts, "；")
}

// WriteWindowsLauncherState atomically persists the launcher lease file.
func WriteWindowsLauncherState(dataDir string, state WindowsLauncherState) error {
	if strings.TrimSpace(dataDir) == "" {
		return errors.New("缺少增强数据目录，无法保存启动器状态")
	}
	if err := os.MkdirAll(dataDir, 0o700); err != nil {
		return err
	}
	_, _, _, statePath := WindowsLauncherPaths(dataDir)
	encoded, err := json.MarshalIndent(state, "", "  ")
	if err != nil {
		return err
	}
	return platform.AtomicPrivateFile(statePath, append(encoded, '\n'))
}

// ReadWindowsLauncherState loads the saved launcher lease, returning nil if absent.
func ReadWindowsLauncherState(dataDir string) *WindowsLauncherState {
	if strings.TrimSpace(dataDir) == "" {
		return nil
	}
	_, _, _, statePath := WindowsLauncherPaths(dataDir)
	raw, err := os.ReadFile(statePath)
	if err != nil {
		return nil
	}
	var state WindowsLauncherState
	if err := json.Unmarshal(raw, &state); err != nil || state.PID <= 0 || state.DebugPort <= 0 {
		return nil
	}
	return &state
}

// ClearWindowsLauncherState removes a launcher lease that no longer describes a
// live process. Only the dedicated lease file is touched.
func ClearWindowsLauncherState(dataDir string) error {
	if strings.TrimSpace(dataDir) == "" {
		return errors.New("缺少增强数据目录，无法清理启动器状态")
	}
	_, _, _, statePath := WindowsLauncherPaths(dataDir)
	err := os.Remove(statePath)
	if err != nil && !errors.Is(err, os.ErrNotExist) {
		return err
	}
	return nil
}

// PickFreeLoopbackPort allocates an unused ephemeral TCP port on 127.0.0.1.
func PickFreeLoopbackPort() (int, error) {
	ln, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		return 0, err
	}
	defer ln.Close()
	addr, ok := ln.Addr().(*net.TCPAddr)
	if !ok || addr.Port <= 0 {
		return 0, errors.New("无法分配本机环回调试端口")
	}
	return addr.Port, nil
}

// EncodeWindowsPowerShellCommand encodes a PowerShell script as UTF-16LE base64
// for powershell.exe -EncodedCommand, avoiding Windows command-line quote mangling.
func EncodeWindowsPowerShellCommand(script string) string {
	units := utf16.Encode([]rune(script))
	raw := make([]byte, len(units)*2)
	for i, u := range units {
		binary.LittleEndian.PutUint16(raw[i*2:], u)
	}
	return base64.StdEncoding.EncodeToString(raw)
}
