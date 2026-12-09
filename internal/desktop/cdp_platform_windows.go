//go:build windows

package desktop

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"syscall"

	"enhancedkimi/internal/platform"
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
}

func windowsCoreProcessAlive(_ context.Context, pid int) bool {
	if pid <= 0 {
		return false
	}
	handle, err := syscall.OpenProcess(winProcessQueryLimitedInformation, false, uint32(pid))
	if err != nil {
		return false
	}
	defer syscall.CloseHandle(handle)
	var exitCode uint32
	if err := syscall.GetExitCodeProcess(handle, &exitCode); err != nil {
		return false
	}
	return exitCode == winStillActive
}

func verifyRuntimeImage(context.Context, ProcessInfo) error {
	return ErrUnsupportedPlatform
}

func activateInspector(int) error {
	return ErrUnsupportedPlatform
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
	cmd := exec.CommandContext(ctx, windowsPowerShellPath(),
		"-NoLogo", "-NoProfile", "-NonInteractive", "-EncodedCommand", encoded)
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true}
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

type windowsDiscoverPayload struct {
	SessionID int                  `json:"sessionId"`
	SID       string               `json:"sid"`
	Processes []WindowsProcessInfo `json:"processes"`
}

func windowsDiscoverRaw(ctx context.Context) (windowsDiscoverPayload, error) {
	const script = `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$sid = [System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value
$procs = @(Get-CimInstance Win32_Process -Filter "Name = 'Kimi Code.exe'" | ForEach-Object {
  $owner = Invoke-CimMethod -InputObject $_ -MethodName GetOwnerSid
  if ($owner.ReturnValue -eq 0 -and $owner.Sid -eq $sid) {
    [pscustomobject]@{
      pid = [int]$_.ProcessId
      sessionId = [int]$_.SessionId
      ownerSid = $owner.Sid
      executable = [string]$_.ExecutablePath
      commandLine = [string]$_.CommandLine
      started = $_.CreationDate.ToUniversalTime().ToString('o')
    }
  }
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

func windowsCurrentSID(ctx context.Context) (string, error) {
	payload, err := windowsDiscoverRaw(ctx)
	if err != nil {
		return "", err
	}
	return payload.SID, nil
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

func windowsListProcesses(ctx context.Context) ([]WindowsProcessInfo, error) {
	payload, err := windowsDiscoverRaw(ctx)
	if err != nil {
		return nil, err
	}
	return payload.desktopProcesses(), nil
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
$roots = @(
  @{ dir = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs'; loc = 'start_menu' },
  @{ dir = Join-Path $env:USERPROFILE 'Desktop'; loc = 'desktop' }
)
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
        $found += [pscustomobject]@{
          path = $_.FullName
          targetPath = $tp
          arguments = $args
          workingDirectory = [string]$sc.WorkingDirectory
          iconLocation = [string]$sc.IconLocation
          location = $r.loc
        }
      }
    } catch {}
  }
}
ConvertTo-Json -InputObject $found -Depth 4 -Compress
`
	raw, err := runWindowsPowerShell(context.Background(), script, "EKD_TARGET_EXE="+kimiExecutable)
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
if ($env:EKD_SC_WORKDIR) { $sc.WorkingDirectory = $env:EKD_SC_WORKDIR }
if ($env:EKD_SC_ICON) { $sc.IconLocation = $env:EKD_SC_ICON }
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

func windowsExecutablePathOnHost(candidate string) (string, error) {
	candidate = strings.TrimSpace(candidate)
	if !strings.Contains(candidate, `\`) && !filepath.IsAbs(candidate) {
		if _, err := os.Stat(candidate); err == nil {
			return candidate, nil
		}
	}
	if windowsInstallationCandidate(candidate) == "" || !strings.EqualFold(windowsPathBase(candidate), WindowsKimiExecutableName) {
		return "", errors.New("Kimi Code 安装路径必须是 Kimi Code.exe 的绝对路径")
	}
	info, err := os.Stat(candidate)
	if err != nil {
		return "", fmt.Errorf("无法读取 Windows 宿主可执行文件 %s：%w；请确认实际安装目录并使用 --kimi-exe 指定 Kimi Code.exe", candidate, err)
	}
	if !info.Mode().IsRegular() {
		return "", fmt.Errorf("Windows 宿主路径不是可执行文件：%s", candidate)
	}
	return candidate, nil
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
	if discovery.SID == "" && len(discovery.Processes) == 0 {
		if payload, discoverErr := windowsDiscoverRaw(ctx); discoverErr == nil {
			discovery.SID = payload.SID
			discovery.Processes = payload.desktopProcesses()
		} else if saved == nil {
			if configErr != nil {
				return "", fmt.Errorf("无法读取 Windows 启动器配置：%w；可使用 --kimi-exe 指定实际路径以重建配置", configErr)
			}
			return "", fmt.Errorf("无法发现 Kimi Code 安装目录：%w；请使用 --kimi-exe 指定 Kimi Code.exe 的完整路径", discoverErr)
		}
	}
	if len(discovery.Installed) == 0 {
		if installed, discoverErr := discoverWindowsKimiInstallations(ctx); discoverErr == nil {
			discovery.Installed = installed
		}
	}
	resolved, err := ResolveWindowsKimiExecutable(os.Getenv("LOCALAPPDATA"), explicit, saved, discovery)
	if err != nil {
		return "", err
	}
	resolved, err = windowsExecutablePathOnHost(resolved)
	if err != nil {
		return "", err
	}
	return resolved, nil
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
  if ([string]::IsNullOrWhiteSpace($path)) { return }
  $candidate = $path.Trim().Trim('"')
  if ($candidate -match ',\s*-?\d+$') { $candidate = ($candidate -replace ',\s*-?\d+$', '').Trim() }
  if ([IO.Path]::IsPathRooted($candidate) -and (Test-Path -LiteralPath $candidate -PathType Container)) {
    $candidate = Join-Path $candidate 'Kimi Code.exe'
  }
  if ([IO.Path]::GetFileName($candidate).Equals('Kimi Code.exe', [StringComparison]::OrdinalIgnoreCase) -and
      [IO.Path]::IsPathRooted($candidate) -and (Test-Path -LiteralPath $candidate -PathType Leaf)) {
    [void]$found.Add([IO.Path]::GetFullPath($candidate))
  }
}
$roots = @(
  'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*',
  'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*',
  'HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*'
)
foreach ($root in $roots) {
  Get-ItemProperty -Path $root -ErrorAction SilentlyContinue | Where-Object {
    $_.DisplayName -match '^\s*Kimi\s*Code\s*$'
  } | ForEach-Object {
    & $addExecutable ([string]$_.DisplayIcon)
    & $addExecutable ([string]$_.InstallLocation)
    if ($_.InstallLocation) { & $addExecutable (Join-Path ([string]$_.InstallLocation) 'Kimi Code.exe') }
  }
}
$appPaths = @(
  'HKCU:\Software\Microsoft\Windows\CurrentVersion\App Paths\Kimi Code.exe',
  'HKLM:\Software\Microsoft\Windows\CurrentVersion\App Paths\Kimi Code.exe',
  'HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\App Paths\Kimi Code.exe'
)
foreach ($path in $appPaths) {
  & $addExecutable ([string](Get-ItemProperty -LiteralPath $path -ErrorAction SilentlyContinue).'(default)')
}
$roots = @(
  (Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs'),
  (Join-Path $env:ProgramData 'Microsoft\Windows\Start Menu\Programs'),
  [Environment]::GetFolderPath('Desktop'),
  [Environment]::GetFolderPath('CommonDesktopDirectory')
)
$shell = New-Object -ComObject WScript.Shell
foreach ($root in $roots) {
  if (-not $root -or -not (Test-Path -LiteralPath $root)) { continue }
  Get-ChildItem -LiteralPath $root -Filter '*.lnk' -Recurse -ErrorAction SilentlyContinue | ForEach-Object {
    try {
      $shortcut = $shell.CreateShortcut($_.FullName)
      $icon = ([string]$shortcut.IconLocation).Split(',')[0]
      & $addExecutable ([string]$shortcut.TargetPath)
      & $addExecutable $icon
    } catch {}
  }
}
@($found) | Sort-Object | ConvertTo-Json -Compress
`
	raw, err := runWindowsPowerShell(ctx, script)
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
	payload, err := windowsDiscoverRaw(ctx)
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
	matches, err := SelectWindowsMainProcesses(payload.SID, payload.desktopProcesses(), kimiExe, profile)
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
	port, hasPort := extractDebugPortArg(SplitWindowsCommandLine(proc.CommandLine))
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
	payload, err := windowsDiscoverRaw(ctx)
	if err != nil {
		return nil, err
	}
	kimiExe, err := resolveWindowsKimiExecutable(ctx, options.DataDir, options.KimiExecutable, WindowsExecutableDiscovery{SID: payload.SID, Processes: payload.desktopProcesses()})
	if err != nil {
		return nil, err
	}
	matches, err := SelectWindowsMainProcesses(payload.SID, payload.desktopProcesses(), kimiExe, options.Profile)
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
		if port, ok := extractDebugPortArg(SplitWindowsCommandLine(proc.CommandLine)); ok {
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
				// Re-check process identity right before connecting.
				recheck, err := windowsDiscoverRaw(verifyCtx)
				if err != nil {
					return err
				}
				recheckMatches, err := SelectWindowsMainProcesses(recheck.SID, recheck.desktopProcesses(), kimiExe, options.Profile)
				if err != nil || len(recheckMatches) != 1 {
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
	state := WindowsLauncherStatus(dataDir)
	if state.Enabled {
		state.NeedsMigration = true
	}
	return state
}

func enableAutoAttachPlatform(config AttachConfig, allowDaily bool) (LaunchAgentState, error) {
	if config.Profile == "" && !allowDaily {
		return LaunchAgentState{}, ErrConsentRequired
	}
	state, err := installWindowsResident(config)
	if err != nil {
		return state, err
	}
	if WindowsLauncherStatus(config.DataDir).Enabled {
		if _, _, err := RestoreWindowsShortcuts(config.DataDir); err != nil {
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
	if WindowsLauncherStatus(dataDir).Enabled {
		state, _, err := RestoreWindowsShortcuts(dataDir)
		return state, err
	}
	return LaunchAgentState{}, nil
}

func refreshWindowsLauncherScript(opts WindowsLaunchOptions) error {
	_, scriptPath, _, _ := WindowsLauncherPaths(opts.DataDir)
	current, err := os.ReadFile(scriptPath)
	if err != nil {
		return nil
	}
	script, err := RenderWindowsLauncherVBS(opts.Executable, opts.DataDir, opts.KimiHome, opts.DebugPort)
	if err != nil {
		return err
	}
	if string(current) == script {
		return nil
	}
	if err := platform.AtomicPrivateFile(scriptPath, []byte(script)); err != nil {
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
		ListProcesses:   windowsListProcesses,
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
		PickPort:        PickFreeLoopbackPort,
		AttachCDP:       AttachWindowsCDP,
		AttachRunning:   attachRunningWindowsMain,
		CheckCoreHealth: defaultCheckCoreHealth,
		SelfPID:         os.Getpid,
	})
	if opts.Executable != "" {
		if err := refreshWindowsLauncherScript(opts); err != nil {
			return nil, err
		}
	}
	return result, err
}

// Ensure strconv is referenced cleanly if needed.
var _ = strconv.Itoa
