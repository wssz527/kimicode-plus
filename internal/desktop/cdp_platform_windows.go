//go:build windows

package desktop

import (
	"bytes"
	"context"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
	"time"
	"unsafe"

	"enhancedkimi/internal/platform"

	"golang.org/x/sys/windows"
)

const (
	hostPlatformSupported = true
	hostPlatformName      = "windows"
	hostAutoAttachKind    = "windows_launcher"
)

const (
	winCreateNewProcessGroup          = 0x00000200
	winDetachedProcess                = 0x00000008
	winProcessQueryLimitedInformation = 0x1000
	winStillActive                    = 259
)

func init() {
	coreProcessAlive = windowsCoreProcessAlive
	coreProcessAliveVerdict = windowsCoreProcessAliveStatus
	runtimePortListeners = windowsListListeners
	windowsFinalPathNative = windowsCanonicalPath
	windowsAttachHealthyInstanceAliveDefault = windowsHealthyInstanceAlive
	windowsFastDiscovery = windowsNativeDiscovery
	windowsSlowDiscovery = windowsDiscoverRawPowerShell
	windowsLeaseProbeAliveNative = windowsLauncherLeaseAliveNative
	windowsProcessSession = func(pid uint32) (uint32, error) {
		var session uint32
		err := windows.ProcessIdToSessionId(pid, &session)
		return session, err
	}
	windowsEscapeArgument = syscall.EscapeArg
}

func windowsCoreProcessAliveStatus(_ context.Context, pid int) attachSkipVerdict {
	if pid <= 0 {
		return attachSkipMismatch
	}
	handle, err := syscall.OpenProcess(winProcessQueryLimitedInformation, false, uint32(pid))
	if err != nil {
		if errors.Is(err, windows.ERROR_INVALID_PARAMETER) {
			return attachSkipMismatch
		}
		// Access denied or transient OS failure cannot prove the core exited.
		return attachSkipUnknown
	}
	defer syscall.CloseHandle(handle)
	var exitCode uint32
	if err := syscall.GetExitCodeProcess(handle, &exitCode); err != nil {
		return attachSkipUnknown
	}
	if exitCode == winStillActive {
		return attachSkipMatch
	}
	return attachSkipMismatch
}

func windowsCoreProcessAlive(ctx context.Context, pid int) bool {
	return windowsCoreProcessAliveStatus(ctx, pid) == attachSkipMatch
}

func verifyRuntimeImage(context.Context, ProcessInfo) error {
	return ErrUnsupportedPlatform
}

func activateInspector(int) error {
	return ErrUnsupportedPlatform
}

func isConnRefusedErr(err error) bool {
	return errors.Is(err, windows.WSAECONNREFUSED)
}

func windowsCanonicalPath(candidate string) (string, error) {
	name, err := windows.UTF16PtrFromString(candidate)
	if err != nil {
		return "", err
	}
	handle, err := windows.CreateFile(name, 0, windows.FILE_SHARE_READ|windows.FILE_SHARE_WRITE|windows.FILE_SHARE_DELETE,
		nil, windows.OPEN_EXISTING, windows.FILE_FLAG_BACKUP_SEMANTICS, 0)
	if err != nil {
		return "", err
	}
	defer windows.CloseHandle(handle)
	buf := make([]uint16, 32768)
	n, err := windows.GetFinalPathNameByHandle(handle, &buf[0], uint32(len(buf)), 0)
	if err != nil {
		return "", err
	}
	if n == 0 || int(n) >= len(buf) {
		return "", errors.New("Windows 最终路径长度无效")
	}
	final := windows.UTF16ToString(buf[:n])
	final = strings.TrimPrefix(final, `\\?\`)
	if strings.HasPrefix(strings.ToUpper(final), `UNC\`) {
		final = `\\` + final[4:]
	}
	return cleanWindowsPath(final), nil
}

func windowsHealthyInstanceAlive(ctx context.Context, corePid, hostPid int, hostStarted string) bool {
	if corePid <= 0 || hostPid <= 0 || ctx.Err() != nil {
		return false
	}
	if !windowsCoreProcessAlive(ctx, corePid) || !windowsCoreProcessAlive(ctx, hostPid) {
		return false
	}
	handle, err := windows.OpenProcess(windows.PROCESS_QUERY_LIMITED_INFORMATION, false, uint32(hostPid))
	if err != nil {
		return false
	}
	defer windows.CloseHandle(handle)
	buf := make([]uint16, 32768)
	size := uint32(len(buf))
	if err := windows.QueryFullProcessImageName(handle, 0, &buf[0], &size); err != nil {
		return false
	}
	if !strings.EqualFold(windowsPathBase(windows.UTF16ToString(buf[:size])), WindowsKimiExecutableName) {
		return false
	}
	if hostStarted == "" {
		return true
	}
	var created, exited, kernel, user windows.Filetime
	if err := windows.GetProcessTimes(handle, &created, &exited, &kernel, &user); err != nil || exited != (windows.Filetime{}) {
		return false
	}
	actual := time.Unix(0, created.Nanoseconds()).UTC().Format(time.RFC3339Nano)
	return hostStartedEqual(hostStarted, actual)
}

func windowsPowerShellPath() string {
	root := os.Getenv("SystemRoot")
	if root == "" {
		root = `C:\Windows`
	}
	return filepath.Join(root, "System32", "WindowsPowerShell", "v1.0", "powershell.exe")
}

func runWindowsPowerShell(ctx context.Context, script string, extraEnv ...string) ([]byte, error) {
	encoded := EncodeWindowsPowerShellCommand(script)
	cmd := platform.BackgroundCommand(ctx, windowsPowerShellPath(),
		"-NoLogo", "-NoProfile", "-NonInteractive", "-EncodedCommand", encoded)
	cmd.SysProcAttr.HideWindow = true
	env := os.Environ()
	env = append(env, extraEnv...)
	cmd.Env = env
	var stdout, stderr bytes.Buffer
	cmd.Stdout = &stdout
	cmd.Stderr = &stderr
	if err := cmd.Run(); err != nil {
		detail := strings.TrimSpace(stderr.String())
		if detail == "" {
			detail = strings.TrimSpace(stdout.String())
		}
		return nil, fmt.Errorf("PowerShell 执行失败：%w (%s)", err, detail)
	}
	// Strip UTF-8 BOM if emitted by PowerShell.
	return []byte(strings.TrimPrefix(strings.TrimSpace(stdout.String()), "\ufeff")), nil
}

func windowsCurrentSID(ctx context.Context) (string, error) {
	if err := ctx.Err(); err != nil {
		return "", err
	}
	owner, _, _, err := windowsNativeSIDAndSession()
	return owner, err
}

func windowsListProcesses(ctx context.Context) ([]WindowsProcessInfo, error) {
	payload, err := windowsDiscoverRaw(ctx)
	if err != nil {
		return nil, err
	}
	return payload.desktopProcesses(), nil
}

// windowsListProcessesForAttach feeds the launcher's process seam with the
// profile-aware discovery and the lease→full degradation shared by attach,
// discover, live and reopen. It returns the raw desktop snapshot (not the
// selection) so lease-expiry checks keep seeing every process.
func windowsListProcessesForAttach(dataDir, profile, expectedExecutable string) func(context.Context) ([]WindowsProcessInfo, error) {
	return func(ctx context.Context) ([]WindowsProcessInfo, error) {
		payload, _, err := selectWindowsMainProcessesDiscovered(ctx, dataDir, profile, expectedExecutable)
		if err != nil {
			return nil, err
		}
		return payload.desktopProcesses(), nil
	}
}

func windowsListListeners(ctx context.Context, port int) ([]WindowsPortListener, error) {
	script := fmt.Sprintf(`
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$items = @(Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | Where-Object { $_.LocalPort -eq %d } | ForEach-Object {
  [pscustomobject]@{
    pid = [int]$_.OwningProcess
    localAddress = [string]$_.LocalAddress
    localPort = [int]$_.LocalPort
  }
})
ConvertTo-Json -InputObject $items -Compress
`, port)
	raw, err := runWindowsPowerShell(ctx, script)
	if err != nil {
		return nil, err
	}
	if len(raw) == 0 || string(raw) == "null" {
		return nil, nil
	}
	var list []WindowsPortListener
	if err := json.Unmarshal(raw, &list); err != nil {
		var single WindowsPortListener
		if sErr := json.Unmarshal(raw, &single); sErr == nil {
			return []WindowsPortListener{single}, nil
		}
		return nil, err
	}
	return list, nil
}

func windowsListConnections(ctx context.Context, port int) ([]WindowsTCPConnection, error) {
	script := fmt.Sprintf(`
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$items = @(Get-NetTCPConnection -State Established -ErrorAction SilentlyContinue | Where-Object { $_.LocalPort -eq %d -or $_.RemotePort -eq %d } | ForEach-Object {
  [pscustomobject]@{
    pid = [int]$_.OwningProcess
    localAddress = [string]$_.LocalAddress
    localPort = [int]$_.LocalPort
    remoteAddress = [string]$_.RemoteAddress
    remotePort = [int]$_.RemotePort
    state = [string]$_.State
  }
})
ConvertTo-Json -InputObject $items -Compress
`, port, port)
	raw, err := runWindowsPowerShell(ctx, script)
	if err != nil {
		return nil, err
	}
	if len(raw) == 0 || string(raw) == "null" {
		return nil, nil
	}
	var list []WindowsTCPConnection
	if err := json.Unmarshal(raw, &list); err != nil {
		var single WindowsTCPConnection
		if sErr := json.Unmarshal(raw, &single); sErr == nil {
			return []WindowsTCPConnection{single}, nil
		}
		return nil, err
	}
	return list, nil
}

func windowsSpawnInspectable(executable string, args []string, kimiHome string) (*os.Process, error) {
	cmd := exec.Command(executable, args...)
	if kimiHome != "" {
		cmd.Env = append(os.Environ(), "KIMI_CODE_HOME="+kimiHome)
	}
	cmd.SysProcAttr = &syscall.SysProcAttr{
		CreationFlags: winCreateNewProcessGroup | winDetachedProcess,
		HideWindow:    true,
	}
	if err := cmd.Start(); err != nil {
		return nil, err
	}
	return cmd.Process, nil
}

func windowsSpawnDetached(executable string, args []string, kimiHome string) (int, error) {
	process, err := windowsSpawnInspectable(executable, args, kimiHome)
	if err != nil {
		return 0, err
	}
	pid := process.Pid
	_ = process.Release()
	return pid, nil
}

type windowsShortcutPSBackend struct{}

func (windowsShortcutPSBackend) ListKimiShortcuts(kimiExecutable string) ([]WindowsShortcutInfo, error) {
	const script = `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$targetExe = $env:EKD_TARGET_EXE
$shell = New-Object -ComObject WScript.Shell
$roots = @(ConvertFrom-Json $env:EKD_SHORTCUT_ROOTS)
# Go 侧 env 根之外合并 Shell 的真实桌面位置（随“位置”页签重定向而变），
# 空值跳过并按规范化路径去重。
$shellRoots = @(
  @{ dir = [Environment]::GetFolderPath('Desktop'); location = 'desktop' },
  @{ dir = [Environment]::GetFolderPath('CommonDesktopDirectory'); location = 'common_desktop' }
)
$seenRoots = @{}
$roots = @(@($roots) + $shellRoots | Where-Object {
  if (-not $_.dir) { return $false }
  $key = $_.dir.TrimEnd('\\').ToLowerInvariant()
  if ($seenRoots.ContainsKey($key)) { return $false }
  $seenRoots[$key] = $true
  return $true
})
$found = @()
foreach ($r in $roots) {
  if (-not $r.dir -or -not (Test-Path -LiteralPath $r.dir)) { continue }
  Get-ChildItem -LiteralPath $r.dir -Filter '*.lnk' -Recurse -ErrorAction SilentlyContinue | ForEach-Object {
    try {
      $sc = $shell.CreateShortcut($_.FullName)
      $tp = [string]$sc.TargetPath
      $args = [string]$sc.Arguments
      $isKimi = ($targetExe -and $tp.Equals($targetExe, [System.StringComparison]::OrdinalIgnoreCase)) -or
                ([System.IO.Path]::GetFileName($tp).Equals('Kimi Code.exe', [System.StringComparison]::OrdinalIgnoreCase)) -or
                ($_.Name -match 'Kimi\s*Code' -and $args -match 'enhanced-kimi-launcher\.vbs')
      if ($isKimi) {
        $elevated = $false
        try {
          $bytes = [IO.File]::ReadAllBytes($_.FullName)
          if ($bytes.Length -ge 0x18) { $elevated = (($bytes[0x15] -band 0x20) -ne 0) }
        } catch {}
        $found += [pscustomobject]@{
          path = $_.FullName
          targetPath = $tp
          arguments = $args
          workingDirectory = [string]$sc.WorkingDirectory
          iconLocation = [string]$sc.IconLocation
          location = $r.location
          elevated = $elevated
        }
      }
    } catch {}
  }
}
ConvertTo-Json -InputObject $found -Depth 4 -Compress
`
	roots, err := json.Marshal(windowsShortcutSearchRoots())
	if err != nil {
		return nil, err
	}
	raw, err := runWindowsPowerShell(context.Background(), script,
		"EKD_TARGET_EXE="+kimiExecutable, "EKD_SHORTCUT_ROOTS="+string(roots))
	if err != nil {
		return nil, err
	}
	if len(raw) == 0 || string(raw) == "null" {
		return nil, nil
	}
	var list []WindowsShortcutInfo
	if err := json.Unmarshal(raw, &list); err != nil {
		var single WindowsShortcutInfo
		if sErr := json.Unmarshal(raw, &single); sErr == nil {
			return []WindowsShortcutInfo{single}, nil
		}
		return nil, err
	}
	return list, nil
}

func (windowsShortcutPSBackend) RetargetShortcut(lnkPath, targetPath, arguments, workingDir, iconLocation string) error {
	const script = `
$ErrorActionPreference = 'Stop'
$shell = New-Object -ComObject WScript.Shell
$sc = $shell.CreateShortcut($env:EKD_SC_PATH)
$sc.TargetPath = $env:EKD_SC_TARGET
$sc.Arguments = $env:EKD_SC_ARGS
# 无条件赋值：恢复路径必须把原始空值也写回（清掉接管期写入的 wscript
# workdir/icon），否则不是逐字恢复。
$sc.WorkingDirectory = $env:EKD_SC_WORKDIR
$sc.IconLocation = $env:EKD_SC_ICON
$sc.Save()
`
	_, err := runWindowsPowerShell(
		context.Background(),
		script,
		"EKD_SC_PATH="+lnkPath,
		"EKD_SC_TARGET="+targetPath,
		"EKD_SC_ARGS="+arguments,
		"EKD_SC_WORKDIR="+workingDir,
		"EKD_SC_ICON="+iconLocation,
	)
	return err
}

func (windowsShortcutPSBackend) ShortcutStillManaged(lnkPath, scriptPath string) (bool, error) {
	const script = `
$ErrorActionPreference = 'Stop'
$shell = New-Object -ComObject WScript.Shell
$sc = $shell.CreateShortcut($env:EKD_SC_PATH)
if ([IO.Path]::GetFileName($sc.TargetPath) -ine 'wscript.exe') { Write-Output 'false'; return }
# 只认指向本数据目录启动脚本的入口；其他目录的 launcher 不属于本目录接管。
if ([string]::IsNullOrWhiteSpace($env:EKD_SC_SCRIPT)) { Write-Output 'false'; return }
$expected = [IO.Path]::GetFullPath($env:EKD_SC_SCRIPT)
$managed = ([string]$sc.Arguments).Trim().EndsWith('"' + $expected + '"', [System.StringComparison]::OrdinalIgnoreCase)
Write-Output ($(if ($managed) { 'true' } else { 'false' }))
`
	raw, err := runWindowsPowerShell(context.Background(), script,
		"EKD_SC_PATH="+lnkPath, "EKD_SC_SCRIPT="+scriptPath)
	if err != nil {
		return false, err
	}
	return strings.TrimSpace(string(raw)) == "true", nil
}

func windowsExecutablePathOnHost(candidate string) (string, error) {
	resolved, err := WindowsExecutablePath(candidate, true)
	if err != nil {
		return "", err
	}
	info, err := os.Stat(resolved)
	if err != nil {
		return "", fmt.Errorf("无法读取 Windows 宿主可执行文件 %s：%w；请确认实际安装目录并使用 --kimi-exe 指定 Kimi Code.exe", resolved, err)
	}
	if !info.Mode().IsRegular() {
		return "", fmt.Errorf("Windows 宿主路径不是可执行文件：%s", resolved)
	}
	return resolved, nil
}

func resolveWindowsKimiExecutable(ctx context.Context, dataDir, explicit string, discovery WindowsExecutableDiscovery) (string, error) {
	if strings.TrimSpace(explicit) != "" {
		resolved, err := DefaultWindowsKimiExecutable(os.Getenv("LOCALAPPDATA"), explicit)
		if err != nil {
			return "", err
		}
		return windowsExecutablePathOnHost(resolved)
	}
	saved, configErr := ReadWindowsLauncherConfig(dataDir)
	if configErr != nil {
		saved = nil
	}
	if len(discovery.Processes) == 0 {
		if payload, discoverErr := windowsDiscoverRawWithDataDir(ctx, dataDir); discoverErr == nil {
			discovery.SID = payload.SID
			discovery.Processes = payload.desktopProcesses()
		} else if saved == nil {
			if configErr != nil {
				return "", fmt.Errorf("无法读取 Windows 启动器配置：%w；可使用 --kimi-exe 指定实际路径以重建配置", configErr)
			}
			return "", fmt.Errorf("无法发现 Kimi Code 安装目录：%w；请使用 --kimi-exe 指定 Kimi Code.exe 的完整路径", discoverErr)
		}
	}
	resolved, err := ResolveWindowsKimiExecutable(os.Getenv("LOCALAPPDATA"), explicit, saved, discovery)
	if err != nil {
		if installed, discoverErr := discoverWindowsKimiInstallations(ctx); discoverErr == nil && len(installed) > 0 {
			discovery.Processes = nil
			discovery.Installed = installed
			resolved, err = ResolveWindowsKimiExecutable(os.Getenv("LOCALAPPDATA"), explicit, saved, discovery)
		}
		if err != nil {
			return "", err
		}
	}
	return windowsExecutablePathOnHost(resolved)
}

// discoverWindowsKimiInstallations reads Windows' own registration and shortcut
// targets instead of assuming that per-user programs live on the C: drive.
func discoverWindowsKimiInstallations(ctx context.Context) ([]string, error) {
	const script = `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$found = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::OrdinalIgnoreCase)
$addExecutable = {
  param([string]$path)
  try {
    if ([string]::IsNullOrWhiteSpace($path)) { return }
    $candidate = [Environment]::ExpandEnvironmentVariables($path.Trim().Trim('"'))
    if ($candidate -match ',\s*-?\d+$') { $candidate = ($candidate -replace ',\s*-?\d+$', '').Trim().Trim('"') }
    if ([IO.Path]::IsPathRooted($candidate) -and (Test-Path -LiteralPath $candidate -PathType Container)) {
      $candidate = Join-Path $candidate 'Kimi Code.exe'
    }
    if ([IO.Path]::GetFileName($candidate).Equals('Kimi Code.exe', [StringComparison]::OrdinalIgnoreCase) -and
        [IO.Path]::IsPathRooted($candidate) -and (Test-Path -LiteralPath $candidate -PathType Leaf)) {
      [void]$found.Add([IO.Path]::GetFullPath($candidate))
    }
  } catch {}
}
$roots = @(
  'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*',
  'HKCU:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*',
  'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*',
  'HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*'
)
foreach ($root in $roots) {
  try {
    Get-ItemProperty -Path $root -ErrorAction SilentlyContinue | Where-Object {
      $_.DisplayName -match '^\s*Kimi\s*Code\s*$'
    } | ForEach-Object { & $addExecutable ([string]$_.DisplayIcon); & $addExecutable ([string]$_.InstallLocation) }
  } catch {}
}
$appPaths = @(
  'HKCU:\Software\Microsoft\Windows\CurrentVersion\App Paths\Kimi Code.exe',
  'HKCU:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\App Paths\Kimi Code.exe',
  'HKLM:\Software\Microsoft\Windows\CurrentVersion\App Paths\Kimi Code.exe',
  'HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\App Paths\Kimi Code.exe'
)
foreach ($path in $appPaths) {
  try { & $addExecutable ([string](Get-ItemProperty -LiteralPath $path -ErrorAction SilentlyContinue).'(default)') } catch {}
}
# Squirrel 根来自环境变量：逐项过滤非空并单独包进 try，避免单个缺失环境变量
# （如 ARM64 缺少 ProgramFiles(x86)）连带丢弃其余 Squirrel 根。
$squirrelRoots = @(
  @($env:ProgramFiles, ${env:ProgramFiles(x86)}, $env:LOCALAPPDATA) | Where-Object { $_ } | ForEach-Object {
    try { Join-Path $_ 'Squirrel\Kimi Code' } catch {}
  } | Where-Object { $_ }
)
foreach ($squirrelRoot in $squirrelRoots) {
  try {
    if ($squirrelRoot -and (Test-Path -LiteralPath $squirrelRoot)) {
      Get-ChildItem -LiteralPath $squirrelRoot -Directory -Filter 'app-*' -ErrorAction SilentlyContinue | ForEach-Object {
        & $addExecutable (Join-Path $_.FullName 'Kimi Code.exe')
      }
    }
  } catch {}
}
$roots = @(ConvertFrom-Json $env:EKD_SHORTCUT_ROOTS)
# Go 侧 env 根之外合并 Shell 的真实桌面位置（随“位置”页签重定向而变），
# 空值跳过并按规范化路径去重。
$shellRoots = @(
  @{ dir = [Environment]::GetFolderPath('Desktop'); location = 'desktop' },
  @{ dir = [Environment]::GetFolderPath('CommonDesktopDirectory'); location = 'common_desktop' }
)
$seenRoots = @{}
$roots = @(@($roots) + $shellRoots | Where-Object {
  if (-not $_.dir) { return $false }
  $key = $_.dir.TrimEnd('\\').ToLowerInvariant()
  if ($seenRoots.ContainsKey($key)) { return $false }
  $seenRoots[$key] = $true
  return $true
})
$shell = $null
try { $shell = New-Object -ComObject WScript.Shell } catch {}
if ($shell) {
  foreach ($root in $roots) {
    try {
      if (-not $root.dir -or -not (Test-Path -LiteralPath $root.dir)) { continue }
      Get-ChildItem -LiteralPath $root.dir -Filter '*.lnk' -Recurse -ErrorAction SilentlyContinue | ForEach-Object {
        try {
          $shortcut = $shell.CreateShortcut($_.FullName)
          & $addExecutable ([string]$shortcut.TargetPath)
          & $addExecutable ([string]$shortcut.IconLocation)
        } catch {}
      }
    } catch {}
  }
}
@($found) | Sort-Object | ConvertTo-Json -Compress
`
	roots, err := json.Marshal(windowsShortcutSearchRoots())
	if err != nil {
		return nil, err
	}
	raw, err := runWindowsPowerShell(ctx, script, "EKD_SHORTCUT_ROOTS="+string(roots))
	if err != nil {
		return nil, err
	}
	if len(raw) == 0 || string(raw) == "null" {
		return nil, nil
	}
	var installed []string
	if err := json.Unmarshal(raw, &installed); err != nil {
		var single string
		if singleErr := json.Unmarshal(raw, &single); singleErr == nil {
			return []string{single}, nil
		}
		return nil, fmt.Errorf("解析 Kimi Code 安装记录失败：%w", err)
	}
	return installed, nil
}

func discoverHostPlatform(ctx context.Context, profile, dataDir string) (map[string]any, error) {
	payload, err := windowsDiscoverForAttach(ctx, dataDir, profile)
	if err != nil {
		return map[string]any{"running": false, "reason": err.Error()}, nil
	}
	lease := ReadWindowsLauncherState(dataDir)
	if windowsLauncherLeaseExpired(lease, payload.Processes) {
		_ = ClearWindowsLauncherState(dataDir)
		lease = nil
	}
	kimiExe, err := resolveWindowsKimiExecutable(ctx, dataDir, "", WindowsExecutableDiscovery{SID: payload.SID, Processes: payload.desktopProcesses()})
	if err != nil {
		return map[string]any{"running": false, "reason": err.Error()}, nil
	}
	payload, matches, err := selectWindowsMainProcessesFromDiscovery(ctx, dataDir, payload, profile, kimiExe)
	if err != nil {
		return map[string]any{"running": false, "reason": err.Error()}, nil
	}
	corePID, _ := readCoreRuntimePID(dataDir)
	if len(matches) != 1 {
		state := ReadAttachState(dataDir)
		if windowsCurrentAttachStateForCore(WindowsProcessInfo{}, state, false, corePID) == "reopening" {
			return map[string]any{"running": false, "attachState": "reopening"}, nil
		}
		return map[string]any{"running": false, "reason": fmt.Sprintf("需要且只能找到一个 Kimi Code 主进程，实际找到 %d 个", len(matches))}, nil
	}
	proc := matches[0]
	debug := IsWindowsDebugInstance(proc, lease)
	port, hasPort := extractDebugPortArg(windowsArgumentsForMainProcess(proc.CommandLine))
	fuse := "ready"
	if _, err := VerifyWindowsBinaryFile(proc.Executable); err != nil {
		if errors.Is(err, ErrInspectorDisabled) {
			fuse = "signal-disabled"
		} else {
			fuse = "unknown-layout"
		}
	}
	portWarning := ""
	if hasPort {
		if conns, err := windowsListConnections(ctx, port); err == nil {
			alerts := DetectForeignDebugClients(conns, port, proc.PID, os.Getpid())
			portWarning = FormatDebugClientAlerts(alerts)
		}
	}
	res := map[string]any{
		"running":         true,
		"pid":             proc.PID,
		"profile":         profile,
		"isolated":        profile != "",
		"debugInstance":   debug,
		"dailyInstance":   profile == "",
		"fuse":            fuse,
		"inspectorBusy":   false,
		"consentRequired": profile == "",
		"platform":        hostPlatformName,
	}
	if hasPort {
		res["debugPort"] = port
	}
	if portWarning != "" {
		res["debugPortWarning"] = portWarning
	}
	state := ReadAttachState(dataDir)
	res["attachState"] = windowsCurrentAttachStateForDir(dataDir, proc, state, hasPort, corePID)
	res["canReopen"] = (!debug || profile != "") && fuse != "unknown-layout"
	return res, nil
}

func attachNativePlatform(ctx context.Context, options AttachOptions) (*AttachResult, error) {
	if options.CoreURL == "" || len(options.PairingToken) < AttachTokenMinLength {
		return nil, errors.New("缺少增强核心地址或配对凭据")
	}
	payload, err := windowsDiscoverForAttach(ctx, options.DataDir, options.Profile)
	if err != nil {
		return nil, err
	}
	kimiExe, err := resolveWindowsKimiExecutable(ctx, options.DataDir, options.KimiExecutable, WindowsExecutableDiscovery{SID: payload.SID, Processes: payload.desktopProcesses()})
	if err != nil {
		return nil, err
	}
	payload, matches, err := selectWindowsMainProcessesFromDiscovery(ctx, options.DataDir, payload, options.Profile, kimiExe)
	if err != nil {
		return nil, err
	}
	if len(matches) != 1 {
		return nil, fmt.Errorf("需要且只能找到一个 Kimi Code 主进程，实际找到 %d 个", len(matches))
	}
	proc := matches[0]
	lease := ReadWindowsLauncherState(options.DataDir)
	if windowsLauncherLeaseExpired(lease, payload.Processes) {
		_ = ClearWindowsLauncherState(options.DataDir)
		lease = nil
	}
	if options.Profile == "" && IsWindowsDebugInstance(proc, lease) {
		return nil, ErrWindowsDebugInstance
	}
	if options.Profile == "" && !options.AllowDailyInstance {
		return nil, ErrConsentRequired
	}
	binary, err := VerifyWindowsBinaryFile(proc.Executable)
	if err != nil && !errors.Is(err, ErrInspectorDisabled) {
		return nil, err
	}
	if options.DataDir != "" {
		if err := RememberWindowsKimiExecutable(options.DataDir, proc.Executable); err != nil {
			return nil, err
		}
	}
	debugPort := options.DebugPort
	if debugPort <= 0 {
		if port, ok := extractDebugPortArg(windowsArgumentsForMainProcess(proc.CommandLine)); ok {
			debugPort = port
		}
	}
	tryLive := (debugPort <= 0 || (lease != nil && !IsWindowsDebugInstance(proc, lease))) && binary.supportsLiveAttach()
	return attachWindowsWithFallback(ctx, options, proc, debugPort, windowsAttachFallbackDeps{
		tryLive:    tryLive,
		liveAttach: attachRunningWindowsMainUnlocked,
		compat: windowsCompatCDPDeps{
			verifyReady: func(verifyCtx context.Context) error {
				listeners, err := windowsListListeners(verifyCtx, debugPort)
				if err != nil {
					return err
				}
				if err := VerifyWindowsDebugPortOwner(listeners, debugPort, proc.PID); err != nil {
					return err
				}
				// Re-check process identity right before connecting. Isolated
				// profiles need full enumeration; the leased snapshot would
				// never contain them.
				recheck, err := windowsDiscoverForAttach(verifyCtx, options.DataDir, options.Profile)
				if err != nil {
					return err
				}
				recheckMatches, err := SelectWindowsMainProcesses(recheck.SID, recheck.desktopProcesses(), kimiExe, options.Profile)
				if err != nil {
					return err
				}
				if len(recheckMatches) != 1 {
					return errors.New("Windows 宿主进程在接入过程中退出")
				}
				return VerifyWindowsProcessIdentity(proc, recheckMatches[0])
			},
			attachCDP: AttachWindowsCDP,
			auditClient: func(auditCtx context.Context, port, hostPID int) ([]WindowsDebugClientAlert, error) {
				conns, cErr := windowsListConnections(auditCtx, port)
				if cErr != nil {
					return nil, cErr
				}
				return DetectForeignDebugClients(conns, port, hostPID, os.Getpid()), nil
			},
		},
	})
}

func autoAttachStatusPlatform(dataDir string) LaunchAgentState {
	if windowsAutoAttachEnabled(dataDir) {
		return LaunchAgentState{Enabled: true, Path: windowsAutoAttachMarker(dataDir), NeedsMigration: windowsResidentNeedsMigration(dataDir)}
	}
	return WindowsLauncherStatus(dataDir)
}

func enableAutoAttachPlatform(config AttachConfig, allowDaily bool) (LaunchAgentState, error) {
	if config.Profile == "" && !allowDaily {
		return LaunchAgentState{}, ErrConsentRequired
	}
	state, err := installWindowsResident(config)
	if err != nil {
		return state, err
	}
	if manifest, readErr := ReadWindowsShortcutManifest(config.DataDir); readErr == nil && manifest != nil && len(manifest.Entries) > 0 {
		if _, _, err := restoreWindowsShortcuts(config.DataDir, windowsShortcutPSBackend{}); err != nil {
			return state, fmt.Errorf("已开启后台接入，但旧快捷方式恢复失败：%w", err)
		}
	}
	return state, nil
}

func disableAutoAttachPlatform(dataDir string) (LaunchAgentState, error) {
	if windowsAutoAttachEnabled(dataDir) {
		if err := removeWindowsResident(dataDir); err != nil {
			return LaunchAgentState{}, err
		}
	}
	manifest, err := ReadWindowsShortcutManifest(dataDir)
	if err != nil {
		return LaunchAgentState{}, fmt.Errorf("无法读取 Windows 快捷方式接管记录：%w", err)
	}
	if manifest != nil && (manifest.Enabled || len(manifest.Entries) > 0) {
		state, _, err := restoreWindowsShortcuts(dataDir, windowsShortcutPSBackend{})
		return state, err
	}
	return LaunchAgentState{}, nil
}

func refreshWindowsLauncherScript(opts WindowsLaunchOptions) error {
	_, scriptPath, _, _ := WindowsLauncherPaths(opts.DataDir)
	if strings.TrimSpace(opts.Executable) == "" {
		return nil
	}
	encoded, err := windowsLauncherScriptBytes(opts)
	if err != nil {
		return err
	}
	current, err := os.ReadFile(scriptPath)
	if err == nil && bytes.Equal(current, encoded) {
		return nil
	}
	if err != nil && !errors.Is(err, os.ErrNotExist) {
		return fmt.Errorf("无法读取 Windows 启动脚本：%w", err)
	}
	if err := platform.AtomicPrivateFile(scriptPath, encoded); err != nil {
		return fmt.Errorf("无法更新 Windows 启动脚本：%w", err)
	}
	return nil
}

// RunWindowsLauncherPlatform executes the Windows launcher with real OS deps.
func RunWindowsLauncherPlatform(ctx context.Context, opts WindowsLaunchOptions) (*WindowsLaunchResult, error) {
	kimiExe, err := resolveWindowsKimiExecutable(ctx, opts.DataDir, opts.KimiExecutable, WindowsExecutableDiscovery{})
	if err != nil {
		return nil, err
	}
	opts.KimiExecutable = kimiExe
	result, err := RunWindowsLauncher(ctx, opts, WindowsLauncherDeps{
		CurrentSID:      windowsCurrentSID,
		ListProcesses:   windowsListProcessesForAttach(opts.DataDir, opts.Profile, opts.KimiExecutable),
		ListListeners:   windowsListListeners,
		ListConnections: windowsListConnections,
		RefreshLauncher: refreshWindowsLauncherScript,
		VerifyBinary:    VerifyWindowsBinaryFile,
		SpawnDetached: func(executable string, args []string) (int, error) {
			return windowsSpawnDetached(executable, args, opts.KimiHome)
		},
		SpawnInspectable: func(executable string, args []string) (*os.Process, error) {
			return windowsSpawnInspectable(executable, args, opts.KimiHome)
		},
		PickPort:      PickFreeLoopbackPort,
		AttachCDP:     AttachWindowsCDP,
		AttachRunning: attachRunningWindowsMain,
		CheckCoreHealth: func(ctx context.Context, runtime CoreRuntimeRecord) bool {
			return defaultCheckCoreHealth(ctx, runtime, windowsListListeners)
		},
		SelfPID: os.Getpid,
	})
	if shouldRefreshWindowsLauncher(opts, result, err) {
		if refreshErr := refreshWindowsLauncherScript(opts); refreshErr != nil {
			return result, refreshErr
		}
	}
	return result, err
}

func windowsReadProcessUnicode(handle windows.Handle, address uintptr, limit int) (string, error) {
	if address == 0 || limit <= 0 || limit > 1<<20 {
		return "", errors.New("Windows 进程命令行地址无效")
	}
	buf := make([]byte, limit)
	var read uintptr
	if err := windows.ReadProcessMemory(handle, address, &buf[0], uintptr(len(buf)), &read); err != nil {
		return "", err
	}
	if read < 2 {
		return "", errors.New("Windows 进程命令行数据为空")
	}
	units := make([]uint16, read/2)
	for i := range units {
		units[i] = binary.LittleEndian.Uint16(buf[i*2:])
	}
	return windows.UTF16ToString(units), nil
}

func windowsProcessCommandLine(handle windows.Handle) (string, error) {
	var basic windows.PROCESS_BASIC_INFORMATION
	var returned uint32
	if err := windows.NtQueryInformationProcess(handle, windows.ProcessBasicInformation,
		unsafe.Pointer(&basic), uint32(unsafe.Sizeof(basic)), &returned); err != nil {
		return "", err
	}
	if basic.PebBaseAddress == nil {
		return "", errors.New("Windows 宿主进程没有可读取的 PEB")
	}
	pebOffset := unsafe.Offsetof(windows.PEB{}.ProcessParameters)
	peb := make([]byte, unsafe.Sizeof(uintptr(0)))
	if err := windows.ReadProcessMemory(handle, uintptr(unsafe.Pointer(basic.PebBaseAddress))+pebOffset,
		&peb[0], uintptr(len(peb)), nil); err != nil {
		return "", err
	}
	parameters := *(*uintptr)(unsafe.Pointer(&peb[0]))
	if parameters == 0 {
		return "", errors.New("Windows 宿主进程参数为空")
	}
	commandLineOffset := unsafe.Offsetof(windows.RTL_USER_PROCESS_PARAMETERS{}.CommandLine)
	commandLine := make([]byte, unsafe.Sizeof(windows.NTUnicodeString{}))
	if err := windows.ReadProcessMemory(handle, parameters+commandLineOffset, &commandLine[0], uintptr(len(commandLine)), nil); err != nil {
		return "", err
	}
	unicodeString := *(*windows.NTUnicodeString)(unsafe.Pointer(&commandLine[0]))
	return windowsReadProcessUnicode(handle, uintptr(unsafe.Pointer(unicodeString.Buffer)), int(unicodeString.Length))
}

func windowsProcessOwnerSID(handle windows.Handle) (string, error) {
	var token windows.Token
	if err := windows.OpenProcessToken(handle, windows.TOKEN_QUERY, &token); err != nil {
		return "", err
	}
	defer token.Close()
	user, err := token.GetTokenUser()
	if err != nil {
		return "", err
	}
	return user.User.Sid.String(), nil
}

func windowsProcessElevated(handle windows.Handle) (bool, error) {
	var token windows.Token
	if err := windows.OpenProcessToken(handle, windows.TOKEN_QUERY, &token); err != nil {
		return false, err
	}
	defer token.Close()
	var elevated uint32
	var returned uint32
	if err := windows.GetTokenInformation(token, windows.TokenElevation, (*byte)(unsafe.Pointer(&elevated)),
		uint32(unsafe.Sizeof(elevated)), &returned); err != nil {
		return false, err
	}
	return elevated != 0, nil
}

type windowsNativeProcessProbe struct {
	handle       windows.Handle
	pid          int
	sessionID    int
	ownerSID     string
	executable   string
	commandLine  string
	started      string
	elevated     bool
	elevationErr error
}

func (probe windowsNativeProcessProbe) close() {
	if probe.handle != 0 {
		_ = windows.CloseHandle(probe.handle)
	}
}

func windowsInspectNativeProcess(pid uint32, parentProcessID uint32, currentSID string, currentSession uint32, currentElevated bool) (WindowsProcessInfo, error) {
	if pid == 0 {
		return WindowsProcessInfo{}, errors.New("Windows 进程号无效")
	}
	handle, err := windows.OpenProcess(uint32(windows.PROCESS_QUERY_LIMITED_INFORMATION|windows.PROCESS_VM_READ), false, pid)
	if errors.Is(err, windows.ERROR_ACCESS_DENIED) {
		// Same-user hosts running at a higher integrity level deny VM_READ.
		// Fall back to a limited probe so the discovery layer can report an
		// explicit diagnostic instead of silently pretending the process does
		// not exist.
		handle, err = windows.OpenProcess(windows.PROCESS_QUERY_LIMITED_INFORMATION, false, pid)
		if err != nil {
			return WindowsProcessInfo{}, fmt.Errorf("%w（PID %d）：%v", ErrWindowsHostAccessDenied, pid, err)
		}
		probe := windowsNativeProcessProbe{handle: handle, pid: int(pid)}
		defer probe.close()
		info, limitedErr := probe.limitedIdentity(currentSID)
		if limitedErr != nil {
			return WindowsProcessInfo{}, limitedErr
		}
		if info.OwnerSID == currentSID {
			return info, fmt.Errorf("%w（PID %d，可能以管理员身份运行）", ErrWindowsHostCommandLineUnreadable, pid)
		}
		return WindowsProcessInfo{}, fmt.Errorf("Windows 进程属于其他用户：%s", info.OwnerSID)
	}
	if err != nil {
		return WindowsProcessInfo{}, err
	}
	probe := windowsNativeProcessProbe{handle: handle, pid: int(pid)}
	defer probe.close()
	var session uint32
	if err := windows.ProcessIdToSessionId(pid, &session); err != nil {
		return WindowsProcessInfo{}, err
	}
	probe.sessionID = int(session)
	buf := make([]uint16, 32768)
	size := uint32(len(buf))
	if err := windows.QueryFullProcessImageName(handle, 0, &buf[0], &size); err != nil {
		return WindowsProcessInfo{}, err
	}
	probe.executable = windows.UTF16ToString(buf[:size])
	if probe.ownerSID, err = windowsProcessOwnerSID(handle); err != nil {
		return WindowsProcessInfo{}, err
	}
	if probe.ownerSID != currentSID {
		return WindowsProcessInfo{}, fmt.Errorf("Windows 进程属于其他用户：%s", probe.ownerSID)
	}
	var created, exited, kernel, user windows.Filetime
	if err := windows.GetProcessTimes(handle, &created, &exited, &kernel, &user); err != nil {
		return WindowsProcessInfo{}, err
	}
	if exited != (windows.Filetime{}) {
		return WindowsProcessInfo{}, errors.New("Windows 进程已经退出")
	}
	probe.started = time.Unix(0, created.Nanoseconds()).UTC().Format(time.RFC3339Nano)
	if probe.commandLine, err = windowsProcessCommandLine(handle); err != nil {
		return WindowsProcessInfo{}, fmt.Errorf("%w（PID %d）", ErrWindowsHostCommandLineUnreadable, pid)
	}
	// 只拒绝“宿主已提权而核心未提权”：核心已提权时宿主命令行可读、CDP 可
	// 接入，反向判断会迫使管理员终端里的每次发现都退回 PowerShell 慢路径。
	if probe.elevated, probe.elevationErr = windowsProcessElevated(handle); probe.elevationErr == nil && windowsElevationRejected(probe.elevated, currentElevated) {
		return WindowsProcessInfo{}, fmt.Errorf("%w，请在相同权限级别重新打开 Kimi Code", ErrWindowsHostElevated)
	}
	info := WindowsProcessInfo{
		PID: probe.pid, ParentProcessID: int(parentProcessID), SessionID: probe.sessionID, OwnerSID: probe.ownerSID,
		Executable: probe.executable, CommandLine: probe.commandLine, Started: probe.started, Elevated: probe.elevated,
	}
	if session != currentSession {
		return info, fmt.Errorf("%w（PID %d，session %d，当前 %d）", ErrWindowsHostSessionMismatch, pid, session, currentSession)
	}
	return info, nil
}

// limitedIdentity reads everything a PROCESS_QUERY_LIMITED_INFORMATION handle
// can provide: session, image path, owner and start time. The command line is
// intentionally absent — VM_READ was denied.
func (probe *windowsNativeProcessProbe) limitedIdentity(currentSID string) (WindowsProcessInfo, error) {
	var session uint32
	if err := windows.ProcessIdToSessionId(uint32(probe.pid), &session); err != nil {
		return WindowsProcessInfo{}, err
	}
	probe.sessionID = int(session)
	buf := make([]uint16, 32768)
	size := uint32(len(buf))
	if err := windows.QueryFullProcessImageName(probe.handle, 0, &buf[0], &size); err != nil {
		return WindowsProcessInfo{}, err
	}
	probe.executable = windows.UTF16ToString(buf[:size])
	ownerSID, err := windowsProcessOwnerSID(probe.handle)
	if err != nil {
		return WindowsProcessInfo{}, err
	}
	probe.ownerSID = ownerSID
	var created, exited, kernel, user windows.Filetime
	if err := windows.GetProcessTimes(probe.handle, &created, &exited, &kernel, &user); err != nil {
		return WindowsProcessInfo{}, err
	}
	if exited != (windows.Filetime{}) {
		return WindowsProcessInfo{}, errors.New("Windows 进程已经退出")
	}
	probe.started = time.Unix(0, created.Nanoseconds()).UTC().Format(time.RFC3339Nano)
	return WindowsProcessInfo{
		PID: probe.pid, SessionID: probe.sessionID, OwnerSID: probe.ownerSID,
		Executable: probe.executable, Started: probe.started,
	}, nil
}

func windowsNativeSIDAndSession() (string, uint32, bool, error) {
	handle := windows.CurrentProcess()
	owner, err := windowsProcessOwnerSID(handle)
	if err != nil {
		return "", 0, false, err
	}
	var session uint32
	if err := windows.ProcessIdToSessionId(windows.GetCurrentProcessId(), &session); err != nil {
		return "", 0, false, err
	}
	elevated, err := windowsProcessElevated(handle)
	return owner, session, elevated, err
}

func windowsNativeDiscovery(ctx context.Context, dataDir string, intent windowsDiscoveryIntent) (windowsDiscoverPayload, error) {
	if intent == windowsDiscoverLeased {
		if payload, err := windowsNativeLeaseProbe(ctx, dataDir); err == nil {
			return payload, nil
		}
	}
	if err := ctx.Err(); err != nil {
		return windowsDiscoverPayload{}, err
	}
	owner, session, elevated, err := windowsNativeSIDAndSession()
	if err != nil {
		return windowsDiscoverPayload{}, err
	}
	if session == 0 {
		return windowsDiscoverPayload{}, errors.New("无法确定当前 Windows 桌面会话")
	}
	snapshot, err := windows.CreateToolhelp32Snapshot(windows.TH32CS_SNAPPROCESS, 0)
	if err != nil {
		return windowsDiscoverPayload{}, err
	}
	defer windows.CloseHandle(snapshot)
	entry := windows.ProcessEntry32{Size: uint32(unsafe.Sizeof(windows.ProcessEntry32{}))}
	payload := windowsDiscoverPayload{SID: owner, SessionID: int(session)}
	var diagnostics []error
	seen := 0
	unresolvable := 0
	for err := windows.Process32First(snapshot, &entry); ; err = windows.Process32Next(snapshot, &entry) {
		if errors.Is(err, windows.ERROR_NO_MORE_FILES) {
			break
		}
		if err != nil {
			return windowsDiscoverPayload{}, err
		}
		if !strings.EqualFold(windows.UTF16ToString(entry.ExeFile[:]), WindowsKimiExecutableName) {
			continue
		}
		// Toolhelp 枚举是系统级的：明确位于其他会话的进程直接跳过；
		// 无法解析会话的条目不计入诊断错误（防止跨用户拒绝访问误报），
		// 仅在未命中任何同会话宿主时通过非诊断 miss 回退一次 WMI 慢路径，
		// 以识别同用户高完整性提权宿主并保留跨用户过滤。
		switch windowsEntrySessionState(entry.ProcessID, session) {
		case windowsSessionOther:
			continue
		case windowsSessionUnresolvable:
			unresolvable++
			continue
		}
		seen++
		if err := ctx.Err(); err != nil {
			return windowsDiscoverPayload{}, err
		}
		proc, inspectErr := windowsInspectNativeProcess(entry.ProcessID, entry.ParentProcessID, owner, session, elevated)
		if inspectErr != nil {
			switch {
			case errors.Is(inspectErr, ErrWindowsHostElevated), errors.Is(inspectErr, ErrWindowsHostSessionMismatch),
				errors.Is(inspectErr, ErrWindowsHostCommandLineUnreadable), errors.Is(inspectErr, ErrWindowsHostAccessDenied):
				diagnostics = append(diagnostics, inspectErr)
			}
			continue
		}
		payload.Processes = append(payload.Processes, proc)
	}
	if len(payload.Processes) == 0 && seen > 0 {
		if len(diagnostics) > 0 {
			parts := make([]string, 0, len(diagnostics))
			for _, d := range diagnostics {
				parts = append(parts, d.Error())
			}
			return windowsDiscoverPayload{}, fmt.Errorf("检测到 %d 个 Kimi Code 进程但无法校验身份（%s）：%w",
				seen, strings.Join(parts, "；"), errors.Join(diagnostics...))
		}
		return windowsDiscoverPayload{}, fmt.Errorf("检测到 %d 个 Kimi Code 进程但无法读取其身份", seen)
	}
	if len(payload.Processes) == 0 && seen == 0 && unresolvable > 0 {
		return windowsDiscoverPayload{}, errWindowsNativeSessionUnresolvable
	}
	return payload, nil
}

func windowsNativeLeaseProbe(ctx context.Context, dataDir string) (windowsDiscoverPayload, error) {
	if err := ctx.Err(); err != nil {
		return windowsDiscoverPayload{}, err
	}
	lease := ReadWindowsLauncherState(dataDir)
	if lease == nil {
		return windowsDiscoverPayload{}, os.ErrNotExist
	}
	owner, session, elevated, err := windowsNativeSIDAndSession()
	if err != nil {
		return windowsDiscoverPayload{}, err
	}
	if session == 0 || (lease.OwnerSID != "" && lease.OwnerSID != owner) {
		return windowsDiscoverPayload{}, errors.New("Windows 启动器租约不属于当前用户或桌面会话")
	}
	proc, err := windowsInspectNativeProcess(uint32(lease.PID), 0, owner, session, elevated)
	if err != nil {
		return windowsDiscoverPayload{}, fmt.Errorf("Windows 启动器租约进程不可用：%w", err)
	}
	if !hostStartedEqual(lease.Started, proc.Started) {
		return windowsDiscoverPayload{}, errors.New("Windows 启动器租约进程启动时间已变化")
	}
	if !windowsLauncherOwnsProcess(lease, proc) {
		return windowsDiscoverPayload{}, errors.New("Windows 启动器租约与运行进程身份不匹配")
	}
	args := windowsArgumentsForMainProcess(proc.CommandLine)
	port, hasPort := extractDebugPortArg(args)
	if !hasPort || port != lease.DebugPort {
		return windowsDiscoverPayload{}, errors.New("Windows 启动器租约调试端口已变化")
	}
	return windowsDiscoverPayload{SID: owner, SessionID: int(session), Processes: []WindowsProcessInfo{proc}}, nil
}

func windowsDiscoverRaw(ctx context.Context) (windowsDiscoverPayload, error) {
	return windowsDiscoverRawWithDataDir(ctx, "")
}

func windowsDiscoverRawWithDataDir(ctx context.Context, dataDir string) (windowsDiscoverPayload, error) {
	return windowsDiscoverWithFastPath(ctx, dataDir, windowsDiscoverLeased)
}

// windowsLauncherLeaseAliveNative runs only the native lease probe: PID, start
// time, executable and debug port against the saved lease. It never spawns
// PowerShell and never runs the debug-port audit, so restart-time consent
// checks cannot swallow the audit budget.
func windowsLauncherLeaseAliveNative(dataDir string) bool {
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	_, err := windowsNativeLeaseProbe(ctx, dataDir)
	return err == nil
}

func windowsDiscoverRawPowerShell(ctx context.Context) (windowsDiscoverPayload, error) {
	const script = `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$sid = [System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value
$procs = @(Get-CimInstance Win32_Process -Filter "Name = 'Kimi Code.exe'" | ForEach-Object {
  try {
    $owner = Invoke-CimMethod -InputObject $_ -MethodName GetOwnerSid
    if ($owner.ReturnValue -eq 0 -and $owner.Sid -eq $sid) {
      $started = ''
      if ($_.CreationDate) { $started = $_.CreationDate.ToUniversalTime().ToString('o') }
      [pscustomobject]@{
        pid = [int]$_.ProcessId
        parentProcessId = [int]$_.ParentProcessId
        sessionId = [int]$_.SessionId
        ownerSid = $owner.Sid
        executable = [string]$_.ExecutablePath
        commandLine = [string]$_.CommandLine
        started = [string]$started
      }
    }
  } catch {}
})
@{ sid = $sid; sessionId = [Diagnostics.Process]::GetCurrentProcess().SessionId; processes = $procs } | ConvertTo-Json -Depth 5 -Compress
`
	raw, err := runWindowsPowerShell(ctx, script)
	if err != nil {
		return windowsDiscoverPayload{}, err
	}
	var payload windowsDiscoverPayload
	if err := json.Unmarshal(raw, &payload); err != nil {
		return windowsDiscoverPayload{}, fmt.Errorf("解析 Windows 进程列表失败：%w", err)
	}
	return payload, nil
}
