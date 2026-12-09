//go:build windows

package desktop

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"syscall"
	"time"

	"enhancedkimi/internal/platform"

	"golang.org/x/sys/windows"
)

func init() {
	runHostAttachWatcher = watchWindowsAttach
	reopenHost = reopenWindowsHost
}

func windowsAutoAttachMarker(dir string) string {
	return filepath.Join(dir, "windows-auto-attach")
}

func windowsAutoAttachEnabled(dir string) bool {
	if dir == "" {
		return false
	}
	_, err := os.Stat(windowsAutoAttachMarker(dir))
	return err == nil
}

const windowsResidentVersion = "silent-v2\n"

func windowsResidentScript(dir string) string {
	return filepath.Join(dir, "windows-resident.vbs")
}

func installWindowsResidentScript(config AttachConfig) error {
	if config.DataDir == "" || config.KimiHome == "" {
		return errors.New("后台接入缺少增强数据目录或 Kimi Code 数据目录")
	}
	absoluteDataDir, err := filepath.Abs(config.DataDir)
	if err != nil {
		return fmt.Errorf("无法解析后台接入数据目录：%w", err)
	}
	config.DataDir = absoluteDataDir
	args := []string{config.Executable, "--resident", "--data-dir", config.DataDir, "--kimi-home", config.KimiHome}
	if config.Profile != "" {
		args = append(args, "--host-profile", config.Profile)
	}
	data, err := EncodeWindowsVBScript(renderWindowsVBScript(args, true))
	if err != nil {
		return err
	}
	return platform.AtomicPrivateFile(windowsResidentScript(config.DataDir), data)
}

func windowsResidentNeedsMigration(dir string) bool {
	data, err := os.ReadFile(windowsAutoAttachMarker(dir))
	return err == nil && string(data) != windowsResidentVersion
}

func windowsResidentTask(config AttachConfig, install bool) error {
	taskName, err := windowsResidentTaskName(config.DataDir)
	if err != nil {
		return err
	}
	return windowsResidentTaskNamed(taskName, config, install)
}

func windowsResidentTaskNamed(taskName string, config AttachConfig, install bool) error {
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	const script = `
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
$name=$env:EKD_TASK_NAME
if ($env:EKD_TASK_ENABLE -ne 'yes') {
  if (Get-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue) {
    Unregister-ScheduledTask -TaskName $name -Confirm:$false
  }
  return
}
$user=[Security.Principal.WindowsIdentity]::GetCurrent().Name
$hostExe=$env:EKD_TASK_HOST
if (!(Test-Path -LiteralPath $hostExe -PathType Leaf)) { throw 'Windows Script Host unavailable' }
$action=New-ScheduledTaskAction -Execute $hostExe -Argument $env:EKD_TASK_ARGS -WorkingDirectory $env:EKD_TASK_DIR
$trigger=New-ScheduledTaskTrigger -AtLogOn -User $user
$principal=New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
$settings=New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1)
Register-ScheduledTask -TaskName $name -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null
`
	args := "//B //Nologo " + syscall.EscapeArg(windowsResidentScript(config.DataDir))
	if config.DataDir != "" {
		if absolute, absErr := filepath.Abs(config.DataDir); absErr == nil {
			config.DataDir = absolute
			args = "//B //Nologo " + syscall.EscapeArg(windowsResidentScript(config.DataDir))
		}
	}
	enable := "no"
	if install {
		enable = "yes"
	}
	hostExe, err := windowsScriptHostPath()
	if err != nil {
		return err
	}
	_, err = runWindowsPowerShell(ctx, script, "EKD_TASK_NAME="+taskName,
		"EKD_TASK_ENABLE="+enable, "EKD_TASK_ARGS="+args, "EKD_TASK_DIR="+config.DataDir,
		"EKD_TASK_HOST="+hostExe)
	return err
}

func installWindowsResident(config AttachConfig) (LaunchAgentState, error) {
	if config.DataDir == "" || config.KimiHome == "" || !filepath.IsAbs(config.Executable) {
		return LaunchAgentState{}, errors.New("后台接入缺少增强核心或 Kimi Code 数据目录")
	}
	absoluteDataDir, err := filepath.Abs(config.DataDir)
	if err != nil {
		return LaunchAgentState{}, fmt.Errorf("无法解析后台接入数据目录：%w", err)
	}
	config.DataDir = absoluteDataDir
	if err := installWindowsResidentScript(config); err != nil {
		return LaunchAgentState{}, fmt.Errorf("无法写入无窗口启动项：%w", err)
	}
	if err := windowsResidentTask(config, true); err != nil {
		return LaunchAgentState{}, fmt.Errorf("无法注册 KimiCode+ 登录任务：%w", err)
	}
	marker := windowsAutoAttachMarker(config.DataDir)
	if err := platform.AtomicPrivateFile(marker, []byte(windowsResidentVersion)); err != nil {
		return LaunchAgentState{}, errors.Join(err, windowsResidentTask(config, false))
	}
	return LaunchAgentState{Enabled: true, Path: marker}, nil
}

func removeWindowsResident(dir string) error {
	if dir == "" {
		return errors.New("缺少增强数据目录")
	}
	absoluteDir, err := filepath.Abs(dir)
	if err != nil {
		return fmt.Errorf("无法解析后台接入数据目录：%w", err)
	}
	newName, err := windowsResidentTaskName(absoluteDir)
	if err != nil {
		return fmt.Errorf("无法解析后台接入数据目录：%w", err)
	}
	if err := windowsResidentTaskNamed(newName, AttachConfig{DataDir: absoluteDir}, false); err != nil {
		return fmt.Errorf("无法移除 KimiCode+ 登录任务：%w", err)
	}
	// 旧版本用未绝对化的相对 --data-dir 派生任务名（hash("data")），升级后
	// 新名按绝对路径派生，需要一并反注册；PS 的注销分支对缺失任务静默返回。
	if legacy := windowsLegacyResidentTaskName(dir); legacy != newName {
		if err := windowsResidentTaskNamed(legacy, AttachConfig{DataDir: absoluteDir}, false); err != nil {
			return fmt.Errorf("无法移除旧版相对目录派生的 KimiCode+ 登录任务：%w", err)
		}
	}
	var failures []error
	for _, filePath := range []string{windowsResidentScript(dir), windowsResidentScript(absoluteDir)} {
		if err := os.Remove(filePath); err != nil && !errors.Is(err, os.ErrNotExist) {
			failures = append(failures, err)
		}
	}
	// The marker is the only enablement source of truth, so always clear it even
	// when the helper script was already missing or could not be deleted.
	if err := os.Remove(windowsAutoAttachMarker(dir)); err != nil && !errors.Is(err, os.ErrNotExist) {
		failures = append(failures, err)
	}
	return errors.Join(failures...)
}

// windowsAttachTargetFor identifies one process lifetime from the snapshot.
func windowsAttachTargetFor(pid uint32, started windows.Filetime) windowsAttachTarget {
	return windowsAttachTarget{PID: int(pid), Started: fmt.Sprintf("%d:%d", started.HighDateTime, started.LowDateTime)}
}

func windowsAttachTargets(candidates map[uint32]windows.Filetime) map[windowsAttachTarget]bool {
	targets := make(map[windowsAttachTarget]bool, len(candidates))
	for pid, started := range candidates {
		targets[windowsAttachTargetFor(pid, started)] = true
	}
	return targets
}

func watchWindowsAttach(s *NativeService) {
	var session uint32
	if err := windows.ProcessIdToSessionId(windows.GetCurrentProcessId(), &session); err != nil || session == 0 {
		return
	}
	ticker := time.NewTicker(time.Second)
	defer ticker.Stop()
	var retries *windowsAttachRetries
	for {
		select {
		case <-s.ctx.Done():
			return
		case <-ticker.C:
		}
		cfg := s.attachConfig()
		if !windowsAutoAttachEnabled(cfg.DataDir) || s.isSafe() {
			retries = nil
			continue
		}
		candidates, err := windowsHostCandidates(session)
		if err != nil {
			continue
		}
		if len(candidates) == 0 {
			retries = nil
			continue
		}
		corePID := currentCorePID(cfg.DataDir)
		if retries == nil {
			retries = newWindowsAttachRetries(corePID)
		} else {
			retries.observeCore(corePID)
		}
		targets := windowsAttachTargets(candidates)
		retries.prune(targets)
		// The retry schedule, not a snapshot comparison, decides when the next
		// attempt is allowed: a failed process must still be revisited once its
		// backoff window elapses even though the process set never changed.
		if !retries.discoveryAllowed(time.Now()) || !retries.dueAny(targets, time.Now()) {
			continue
		}
		if !s.attachOpMu.TryLock() {
			continue
		}
		tryWindowsBackgroundAttach(s, cfg, candidates, retries, corePID)
		s.attachOpMu.Unlock()
	}
}

func tryWindowsBackgroundAttach(s *NativeService, cfg AttachConfig, candidates map[uint32]windows.Filetime, retries *windowsAttachRetries, corePID int) {
	if !windowsAutoAttachEnabled(cfg.DataDir) || s.isSafe() {
		return
	}
	ctx, cancel := context.WithTimeout(s.ctx, 24*time.Second)
	defer cancel()
	runWindowsBackgroundAttachStep(ctx, cfg, retries, corePID, windowsBackgroundAttachDeps{
		now:          time.Now,
		serviceAlive: func() bool { return s.ctx.Err() == nil },
		discoverHost: func(ctx context.Context) (WindowsProcessInfo, error) {
			return findWindowsAttachHost(ctx, cfg.DataDir, "", cfg.Profile)
		},
		targetForPID: func(pid int) (windowsAttachTarget, bool) {
			started, found := candidates[uint32(pid)]
			if !found {
				return windowsAttachTarget{}, false
			}
			return windowsAttachTargetFor(uint32(pid), started), true
		},
		readLease:       func() *WindowsLauncherState { return ReadWindowsLauncherState(cfg.DataDir) },
		readAttachState: func() map[string]any { return ReadAttachState(cfg.DataDir) },
		attach:          AttachNative,
		recordInstalled: func(proc WindowsProcessInfo, result *AttachResult) error {
			return recordWindowsAttachInstalled(cfg.DataDir, proc, result)
		},
		recordFailure: func(proc WindowsProcessInfo, err error) error {
			return recordWindowsAttachFailure(cfg.DataDir, proc, err)
		},
	})
}
