//go:build darwin

package updater

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
	"time"

	"enhancedkimi/internal/platform"

	"golang.org/x/sys/unix"
)

type launchdServiceState int

const (
	launchdStateUnloaded launchdServiceState = iota
	launchdStateLoadedIdle
	launchdStateRunning
)

type launchdJobStatus struct {
	State     launchdServiceState
	PID       int
	Program   string
	Arguments []string
	HasArgs   bool
}

// launchdController drives launchd through launchctl and reports the job's
// current status so the supervisor can verify ownership, unload, and start.
type launchdController interface {
	// kickstart starts an already-loaded idle job WITHOUT -k (never force-kills).
	kickstart(ctx context.Context, label string) error
	bootstrap(ctx context.Context, plist string) error
	bootout(ctx context.Context, label string) error
	jobStatus(ctx context.Context, label string) (launchdJobStatus, error)
	kill(ctx context.Context, label, signal string) error
}

type launchdSystem struct{}

var launchdRunner launchdController = launchdSystem{}

// launchdDefaultLabel is the login item that keeps the resident core alive.
// The updater NEVER boots out or bootstraps the attach LaunchAgent; WatchPaths
// naturally re-schedules attach without risking disabling or mis-enabling it.
const launchdDefaultLabel = "com.user.enhanced-kimi.core-managed"

// launchdPlistPath is a test seam for resolving a LaunchAgent plist path
// without touching the real ~/Library/LaunchAgents directory.
var launchdPlistPath = launchAgentPlistPath

// launchdCommandTimeout bounds each individual launchctl subprocess invocation.
var launchdCommandTimeout = 3 * time.Second

// launchdReloadDelay controls the polling interval while waiting for bootout
// or RunAtLoad to settle.
var launchdReloadDelay = 120 * time.Millisecond

// launchdUnloadTimeout bounds waiting for launchd to fully drop a booted-out job.
var launchdUnloadTimeout = 4 * time.Second

// launchdRunAtLoadWait bounds waiting for RunAtLoad=true to spawn a PID after
// bootstrap before attempting a non-destructive kickstart.
var launchdRunAtLoadWait = 1200 * time.Millisecond

// launchdStopTimeout bounds how long a rollback waits for the candidate job to
// fully unload and exit before restoring files.
var launchdStopTimeout = 10 * time.Second

func boundedLaunchctlContext(parent context.Context) (context.Context, context.CancelFunc) {
	if parent == nil {
		return context.WithTimeout(context.Background(), launchdCommandTimeout)
	}
	if deadline, ok := parent.Deadline(); ok {
		remaining := time.Until(deadline)
		if remaining <= 0 {
			return context.WithDeadline(parent, deadline)
		}
		if remaining < launchdCommandTimeout {
			return context.WithDeadline(parent, deadline)
		}
	}
	return context.WithTimeout(parent, launchdCommandTimeout)
}

func runLaunchctlCtx(parent context.Context, args ...string) ([]byte, error) {
	ctx, cancel := boundedLaunchctlContext(parent)
	defer cancel()
	return exec.CommandContext(ctx, "/bin/launchctl", args...).CombinedOutput()
}

func launchdDomain() string { return fmt.Sprintf("gui/%d", os.Getuid()) }

func launchdService(label string) string {
	return fmt.Sprintf("gui/%d/%s", os.Getuid(), label)
}

func (launchdSystem) kickstart(ctx context.Context, label string) error {
	out, err := runLaunchctlCtx(ctx, "kickstart", launchdService(label))
	if err != nil {
		if detail := strings.TrimSpace(string(out)); detail != "" {
			return fmt.Errorf("%w (%s)", err, detail)
		}
		return err
	}
	return nil
}

func bootstrapWithRetry(ctx context.Context, ctrl launchdController, plist string) error {
	var lastErr error
	for attempt := 0; attempt < 6; attempt++ {
		if ctx.Err() != nil {
			if lastErr != nil {
				return lastErr
			}
			return ctx.Err()
		}
		if err := ctrl.bootstrap(ctx, plist); err == nil {
			return nil
		} else {
			lastErr = err
		}
		select {
		case <-ctx.Done():
			return lastErr
		case <-time.After(launchdReloadDelay):
		}
	}
	return lastErr
}

func verifyCorePlist(label, dataDir, targetExe string) (string, string, error) {
	if label == "" {
		return "", "", errors.New("缺少核心登录项 label")
	}
	path, err := launchdPlistPath(label)
	if err != nil {
		return "", "", fmt.Errorf("无法定位核心登录项 plist：%w", err)
	}
	parsed, err := platform.VerifyLaunchdCorePlist(path, label, dataDir, targetExe)
	if err != nil {
		return "", "", err
	}
	return path, parsed.Digest, nil
}

func verifyLiveCoreOwnership(st launchdJobStatus, dataDir, targetExe string) error {
	return platform.VerifyLoadedLaunchdCore(platform.ParsedLaunchctlPrint{
		PID:          st.PID,
		Program:      st.Program,
		Arguments:    st.Arguments,
		HasArguments: st.HasArgs,
	}, dataDir, targetExe)
}

func waitLaunchdServiceUnloaded(ctx context.Context, label string) (launchdStopOutcome, error) {
	var lastErr error
	lastOutcome := launchdStopUnknown
	for {
		status, err := launchdRunner.jobStatus(ctx, label)
		if err == nil {
			if status.State == launchdStateUnloaded {
				return launchdStopUnloaded, nil
			}
			lastOutcome = launchdStopStillLoaded
			lastErr = fmt.Errorf("launchd 任务 %s 仍处于加载状态（state=%d pid=%d）", label, status.State, status.PID)
		} else {
			lastOutcome = launchdStopUnknown
			lastErr = fmt.Errorf("无法查询 launchd 任务 %s 状态：%w", label, err)
		}
		select {
		case <-ctx.Done():
			return lastOutcome, lastErr
		case <-time.After(launchdReloadDelay):
		}
	}
}

type launchdSwapGuard struct {
	label             string
	dataDir           string
	executable        string
	plist             string
	plistDigest       string
	wasLoaded         bool
	unloadRequested   bool
	confirmedUnloaded bool
	healthyActive     bool
	allowDeferRestore bool
}

func (g *launchdSwapGuard) markCoreUnloaded() {
	if g == nil {
		return
	}
	g.healthyActive = false
	g.unloadRequested = true
	g.confirmedUnloaded = true
}

func (g *launchdSwapGuard) markCoreHealthy() {
	if g == nil {
		return
	}
	g.healthyActive = true
	g.unloadRequested = false
	g.confirmedUnloaded = false
	g.allowDeferRestore = false
}

func (g *launchdSwapGuard) setAllowDeferRestore(allow bool) {
	if g == nil {
		return
	}
	g.allowDeferRestore = allow
}

func (g *launchdSwapGuard) needsRestore() bool {
	return g != nil && g.wasLoaded && g.unloadRequested && !g.healthyActive && g.allowDeferRestore
}

// prepareLaunchdReplacement strictly verifies both disk plist ownership AND
// live launchd arguments before unloading the managed core job. If ownership
// cannot be proven or the job is not currently loaded, it aborts before any
// bootout or file mutation. If bootout is issued and confirmation times out,
// it returns a non-nil guard with unloadRequested=true so exit recovery still
// restores the service even if bootout finishes late.
func (job supervisorJob) prepareLaunchdReplacement() (*launchdSwapGuard, error) {
	if job.LaunchdLabel == "" {
		return nil, nil
	}
	plistPath, digest, err := verifyCorePlist(job.LaunchdLabel, job.DataDir, job.Executable)
	if err != nil {
		return nil, fmt.Errorf("核心登录项归属校验未通过，已中止 launchd 换版：%w", err)
	}
	probeCtx, probeCancel := context.WithTimeout(context.Background(), launchdCommandTimeout)
	st, err := launchdRunner.jobStatus(probeCtx, job.LaunchdLabel)
	probeCancel()
	if err != nil {
		return nil, fmt.Errorf("无法确认核心登录项当前加载状态，已中止替换：%w", err)
	}
	if st.State == launchdStateUnloaded {
		return nil, errors.New("核心登录项当前未加载，已中止 launchd 换版以保留原停用状态")
	}
	if err := verifyLiveCoreOwnership(st, job.DataDir, job.Executable); err != nil {
		return nil, fmt.Errorf("当前已加载的核心登录项不属于本实例，已拒绝卸载：%w", err)
	}

	guard := &launchdSwapGuard{
		label:             job.LaunchdLabel,
		dataDir:           job.DataDir,
		executable:        job.Executable,
		plist:             plistPath,
		plistDigest:       digest,
		wasLoaded:         true,
		unloadRequested:   true,
		allowDeferRestore: true,
	}

	unloadCtx, unloadCancel := context.WithTimeout(context.Background(), launchdUnloadTimeout)
	defer unloadCancel()
	bootoutErr := launchdRunner.bootout(unloadCtx, guard.label)
	outcome, waitErr := waitLaunchdServiceUnloaded(unloadCtx, guard.label)
	if waitErr != nil || outcome != launchdStopUnloaded {
		if bootoutErr != nil {
			return guard, fmt.Errorf("卸载核心登录项 %s 失败：%w（%v）", guard.label, bootoutErr, waitErr)
		}
		return guard, fmt.Errorf("等待核心登录项 %s 卸载超时：%w", guard.label, waitErr)
	}
	guard.confirmedUnloaded = true
	return guard, nil
}

func (g *launchdSwapGuard) verifyPlistUnchanged() error {
	if g == nil || g.plist == "" {
		return errors.New("缺少核心登录项 plist 路径")
	}
	path, digest, err := verifyCorePlist(g.label, g.dataDir, g.executable)
	if err != nil {
		return fmt.Errorf("恢复前复核核心登录项归属失败：%w", err)
	}
	if !platform.SamePathCleanOrSymlink(path, g.plist) || digest != g.plistDigest {
		return errors.New("换版期间核心登录项 plist 已被修改，已拒绝使用旧路径重新加载")
	}
	return nil
}

func waitForLaunchdRunningPID(ctx context.Context, label string) (launchdJobStatus, error) {
	var lastSt launchdJobStatus
	var lastErr error
	for {
		st, err := launchdRunner.jobStatus(ctx, label)
		if err == nil {
			lastSt = st
			lastErr = nil
			if st.State == launchdStateRunning && st.PID > 0 {
				return st, nil
			}
		} else {
			lastErr = err
		}
		select {
		case <-ctx.Done():
			if lastErr != nil {
				return lastSt, lastErr
			}
			return lastSt, fmt.Errorf("等待登录项 %s 启动超时（state=%d pid=%d）", label, lastSt.State, lastSt.PID)
		case <-time.After(launchdReloadDelay):
		}
	}
}

func startVerifiedLaunchdCore(ctx context.Context, g *launchdSwapGuard) error {
	if err := g.verifyPlistUnchanged(); err != nil {
		return err
	}
	if err := bootstrapWithRetry(ctx, launchdRunner, g.plist); err != nil {
		return fmt.Errorf("无法重新加载登录项：%w", err)
	}
	g.confirmedUnloaded = false

	// Give RunAtLoad=true a bounded wall-clock grace window to spawn a PID.
	graceCtx, graceCancel := context.WithTimeout(ctx, launchdRunAtLoadWait)
	st, err := waitForLaunchdRunningPID(graceCtx, g.label)
	graceCancel()
	if err == nil && st.State == launchdStateRunning && st.PID > 0 {
		return nil
	}
	// Only attempt a non-destructive kickstart (NO -k) when launchd explicitly
	// confirms the job is loaded but idle. Query errors abort without guessing.
	if st.State == launchdStateLoadedIdle {
		if ksErr := launchdRunner.kickstart(ctx, g.label); ksErr != nil {
			return fmt.Errorf("无法启动已加载的登录项：%w", ksErr)
		}
		postCtx, postCancel := context.WithTimeout(ctx, launchdRunAtLoadWait)
		st2, err2 := waitForLaunchdRunningPID(postCtx, g.label)
		postCancel()
		if err2 == nil && st2.State == launchdStateRunning && st2.PID > 0 {
			return nil
		}
		if err2 != nil {
			return err2
		}
	}
	if err != nil {
		return err
	}
	return fmt.Errorf("登录项 %s 重新加载后未进入运行状态（state=%d）", g.label, st.State)
}

// restorePending re-establishes the original core-managed login item when a
// pre-swap failure (including a late-completing bootout) left it unloaded or
// idle while disk files remain intact. It NEVER bootstraps after partial/mixed
// file mutations (allowDeferRestore=false) and always re-verifies the plist
// digest before bootstrapping.
func (g *launchdSwapGuard) restorePending() error {
	if g == nil || !g.wasLoaded || !g.unloadRequested || g.healthyActive || !g.allowDeferRestore {
		return nil
	}
	ctx, cancel := context.WithTimeout(context.Background(), 12*time.Second)
	defer cancel()

	// Check current live status; if bootout was still settling after timeout,
	// give it a brief moment or observe whether it became unloaded/idle/running.
	st, err := launchdRunner.jobStatus(ctx, g.label)
	if err != nil {
		return fmt.Errorf("恢复前无法查询核心登录项状态：%w", err)
	}
	switch st.State {
	case launchdStateRunning:
		if st.PID > 0 {
			if ownErr := verifyLiveCoreOwnership(st, g.dataDir, g.executable); ownErr != nil {
				return fmt.Errorf("恢复时检测到运行中服务归属不符：%w", ownErr)
			}
			// If bootout timed out earlier, poll briefly in case the
			// asynchronous bootout completes right after the prepare timeout.
			if !g.confirmedUnloaded {
				lateUnloaded := false
				for i := 0; i < 6; i++ {
					select {
					case <-ctx.Done():
						return ctx.Err()
					case <-time.After(launchdReloadDelay):
					}
					st2, err2 := launchdRunner.jobStatus(ctx, g.label)
					if err2 != nil {
						return fmt.Errorf("恢复复查核心登录项状态失败：%w", err2)
					}
					if st2.State == launchdStateUnloaded {
						lateUnloaded = true
						break
					}
					if st2.State == launchdStateLoadedIdle {
						st = st2
						break
					}
				}
				if lateUnloaded {
					break
				}
				if st.State == launchdStateRunning && st.PID > 0 {
					g.markCoreHealthy()
					return nil
				}
			} else {
				g.markCoreHealthy()
				return nil
			}
		}
	case launchdStateLoadedIdle:
		if ownErr := verifyLiveCoreOwnership(st, g.dataDir, g.executable); ownErr != nil {
			return fmt.Errorf("恢复时检测到已加载空闲服务归属不符：%w", ownErr)
		}
		if ksErr := launchdRunner.kickstart(ctx, g.label); ksErr != nil {
			// If a late bootout unloaded the service right before kickstart,
			// re-check and bootstrap cleanly below.
			stAfter, stErr := launchdRunner.jobStatus(ctx, g.label)
			if stErr != nil || stAfter.State != launchdStateUnloaded {
				return fmt.Errorf("恢复空闲核心登录项失败：%w", ksErr)
			}
		} else {
			waitCtx, waitCancel := context.WithTimeout(ctx, launchdRunAtLoadWait)
			stRun, runErr := waitForLaunchdRunningPID(waitCtx, g.label)
			waitCancel()
			if runErr == nil && stRun.State == launchdStateRunning && stRun.PID > 0 {
				g.markCoreHealthy()
				return nil
			}
			// Re-check if late bootout happened while waiting.
			stAfter, stErr := launchdRunner.jobStatus(ctx, g.label)
			if stErr != nil || stAfter.State != launchdStateUnloaded {
				return fmt.Errorf("恢复空闲核心登录项后未确认启动：%w", runErr)
			}
		}
	case launchdStateUnloaded:
		// Proceed to verified bootstrap below.
	}

	if err := startVerifiedLaunchdCore(ctx, g); err != nil {
		return fmt.Errorf("恢复核心登录项 %s 失败：%w", g.label, err)
	}
	g.markCoreHealthy()
	return nil
}

func (job supervisorJob) launchdStartFresh(guard *launchdSwapGuard) error {
	if guard == nil || guard.plist == "" {
		return errors.New("缺少已校验的核心登录项状态，拒绝绕过归属门禁启动 launchd 任务")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 12*time.Second)
	defer cancel()
	return startVerifiedLaunchdCore(ctx, guard)
}

// prepareExecutableBeforeRename clears any quarantine extended attribute on the
// staged copy before atomically swapping it into destination. Missing attribute
// errors are normal; unexpected filesystem/permission errors are returned as a
// diagnostic warning without mutating binary bytes or breaking SHA-256 digests.
func prepareExecutableBeforeRename(stagedPath string) (string, error) {
	if err := unix.Removexattr(stagedPath, "com.apple.quarantine"); err != nil {
		if !errors.Is(err, unix.ENOATTR) && !errors.Is(err, unix.ENOENT) &&
			!errors.Is(err, unix.ENOTSUP) && !errors.Is(err, unix.EOPNOTSUPP) {
			return fmt.Sprintf("未能清除新核心 quarantine 属性（%v）", err), nil
		}
	}
	return "", nil
}

func (launchdSystem) bootstrap(ctx context.Context, plist string) error {
	out, err := runLaunchctlCtx(ctx, "bootstrap", launchdDomain(), plist)
	if err != nil {
		if detail := strings.TrimSpace(string(out)); detail != "" {
			return fmt.Errorf("%w (%s)", err, detail)
		}
		return err
	}
	return nil
}

func (launchdSystem) bootout(ctx context.Context, label string) error {
	out, err := runLaunchctlCtx(ctx, "bootout", launchdService(label))
	if err != nil {
		if detail := strings.TrimSpace(string(out)); detail != "" {
			return fmt.Errorf("%w (%s)", err, detail)
		}
		return err
	}
	return nil
}

func isLaunchdNotFoundError(err error, output string) bool {
	if err == nil {
		return false
	}
	var exitErr *exec.ExitError
	if errors.As(err, &exitErr) && exitErr.ExitCode() == 113 {
		return true
	}
	lower := strings.ToLower(output)
	return strings.Contains(lower, "could not find service") || strings.Contains(lower, "no such process")
}

func (launchdSystem) jobStatus(ctx context.Context, label string) (launchdJobStatus, error) {
	output, err := runLaunchctlCtx(ctx, "print", launchdService(label))
	if err != nil {
		if isLaunchdNotFoundError(err, string(output)) {
			return launchdJobStatus{State: launchdStateUnloaded}, nil
		}
		return launchdJobStatus{}, err
	}
	printed := platform.ParseLaunchctlPrint(string(output))
	status := launchdJobStatus{
		State:     launchdStateLoadedIdle,
		PID:       printed.PID,
		Program:   printed.Program,
		Arguments: printed.Arguments,
		HasArgs:   printed.HasArguments,
	}
	if status.PID > 0 {
		status.State = launchdStateRunning
	}
	return status, nil
}

func (launchdSystem) kill(ctx context.Context, label, signal string) error {
	out, err := runLaunchctlCtx(ctx, "kill", signal, launchdService(label))
	if err != nil {
		if detail := strings.TrimSpace(string(out)); detail != "" {
			return fmt.Errorf("%w (%s)", err, detail)
		}
		return err
	}
	return nil
}

func launchAgentPlistPath(label string) (string, error) {
	home, err := os.UserHomeDir()
	if err != nil {
		return "", err
	}
	return filepath.Join(home, "Library", "LaunchAgents", label+".plist"), nil
}

// defaultLaunchdManaged reports whether the installed login item runs the
// managed copy in this data directory using the shared strict XML verifier.
func defaultLaunchdManaged(dataDir, targetExe string) bool {
	if dataDir == "" || targetExe == "" || !filepath.IsAbs(targetExe) {
		return false
	}
	expected := filepath.Join(dataDir, "resident", "enhanced-kimi")
	if !platform.SamePathCleanOrSymlink(targetExe, expected) {
		return false
	}
	_, _, err := verifyCorePlist(launchdDefaultLabel, dataDir, expected)
	return err == nil
}

// prepareRestartMarker clears the stale runtime record and persists the restart
// marker the candidate reads. It runs before launchd is asked for a process, so
// the health check can never see the previous core's record.
func (job supervisorJob) prepareRestartMarker() error {
	if err := writeUpdateJSON(filepath.Join(job.DataDir, restartName), job.Restart); err != nil {
		return fmt.Errorf("无法保存核心重启状态：%w", err)
	}
	return removeUpdateFile(filepath.Join(job.DataDir, "runtime.json"))
}

func defaultLaunchdServicePID(label string) (int, error) {
	ctx, cancel := context.WithTimeout(context.Background(), launchdCommandTimeout)
	defer cancel()
	status, err := launchdRunner.jobStatus(ctx, label)
	if err != nil {
		return 0, err
	}
	if status.State == launchdStateUnloaded {
		return 0, errors.New("launchd service not loaded")
	}
	return status.PID, nil
}

var launchdProcessAlive = func(pid int) bool {
	if pid <= 0 {
		return false
	}
	err := syscall.Kill(pid, 0)
	return err == nil || errors.Is(err, syscall.EPERM)
}

// processExecutableName is the test seam for the PID identity check.
var processExecutableName = processNameForPID

// processNameForPID reads the kernel's recorded command name for one process.
func processNameForPID(pid int) string {
	if pid <= 1 {
		return ""
	}
	info, err := unix.SysctlKinfoProc("kern.proc.pid", pid)
	if err != nil || info == nil {
		return ""
	}
	name := info.Proc.P_comm[:]
	end := 0
	for end < len(name) && name[end] != 0 {
		end++
	}
	return string(name[:end])
}

func sameProcessExecutable(pid int, executable string) bool {
	base := filepath.Base(strings.TrimSpace(executable))
	if base == "" || base == "." || base == string(filepath.Separator) {
		return false
	}
	name := processExecutableName(pid)
	if name == "" {
		return false
	}
	if len(name) > 16 {
		name = name[:16]
	}
	if len(base) > 16 {
		base = base[:16]
	}
	return name == base
}

func runtimeCorePID(dataDir string) int {
	data, err := os.ReadFile(filepath.Join(dataDir, "runtime.json"))
	if err != nil {
		return 0
	}
	var runtime struct {
		PID int `json:"pid"`
	}
	if json.Unmarshal(data, &runtime) != nil || runtime.PID <= 0 {
		return 0
	}
	return runtime.PID
}

// stopAndConfirmLaunchdUnloaded is the single unified stop-and-unload gate used
// across rollback and health-failure paths. It returns launchdStopUnloaded ONLY
// when launchd explicitly confirms the service definition is unloaded AND the
// captured PID has exited; loaded-idle and query errors NEVER pass as unloaded.
func (job supervisorJob) stopAndConfirmLaunchdUnloaded(guard *launchdSwapGuard) (launchdStopOutcome, error) {
	if guard != nil {
		guard.healthyActive = false
		guard.unloadRequested = true
		guard.confirmedUnloaded = false
	}
	ctx, cancel := context.WithTimeout(context.Background(), launchdStopTimeout)
	defer cancel()

	initialSt, initialErr := launchdRunner.jobStatus(ctx, job.LaunchdLabel)
	pid := 0
	if initialErr == nil {
		pid = initialSt.PID
		if initialSt.State != launchdStateUnloaded {
			if ownErr := verifyLiveCoreOwnership(initialSt, job.DataDir, job.Executable); ownErr != nil {
				return launchdStopStillLoaded, fmt.Errorf("停止前校验登录项归属不符，已拒绝卸载：%w", ownErr)
			}
		}
	}
	if pid <= 0 {
		pid = runtimeCorePID(job.DataDir)
	}
	if initialErr == nil && initialSt.State == launchdStateUnloaded && (pid <= 0 || !launchdProcessAlive(pid)) {
		if guard != nil {
			guard.confirmedUnloaded = true
		}
		return launchdStopUnloaded, nil
	}

	_ = launchdRunner.kill(ctx, job.LaunchdLabel, "SIGTERM")
	_ = launchdRunner.bootout(ctx, job.LaunchdLabel)

	deadline := time.Now().Add(launchdStopTimeout)
	escalated := false
	lastOutcome := launchdStopUnknown
	var lastErr error
	for {
		st, stErr := launchdRunner.jobStatus(ctx, job.LaunchdLabel)
		processStopped := pid <= 0 || !launchdProcessAlive(pid)
		if stErr == nil {
			if st.State == launchdStateUnloaded && processStopped {
				if guard != nil {
					guard.confirmedUnloaded = true
				}
				return launchdStopUnloaded, nil
			}
			if st.State == launchdStateUnloaded {
				lastOutcome = launchdStopStillLoaded
				lastErr = fmt.Errorf("登录项已卸载但进程 %d 尚未退出", pid)
			} else {
				lastOutcome = launchdStopStillLoaded
				lastErr = fmt.Errorf("登录项 %s 仍处于加载状态（state=%d pid=%d）", job.LaunchdLabel, st.State, st.PID)
			}
		} else {
			lastOutcome = launchdStopUnknown
			lastErr = fmt.Errorf("无法确认登录项 %s 卸载状态：%w", job.LaunchdLabel, stErr)
		}

		remaining := time.Until(deadline)
		if remaining <= 0 || ctx.Err() != nil {
			if lastErr == nil {
				lastErr = errors.New("等待登录项核心卸载超时")
			}
			return lastOutcome, lastErr
		}
		if !escalated && remaining < launchdStopTimeout/2 {
			escalated = true
			_ = launchdRunner.kill(ctx, job.LaunchdLabel, "SIGKILL")
			if pid > 1 && sameProcessExecutable(pid, job.Executable) {
				_ = syscall.Kill(pid, syscall.SIGKILL)
			}
			_ = launchdRunner.bootout(ctx, job.LaunchdLabel)
		}
		select {
		case <-ctx.Done():
			if lastErr == nil {
				lastErr = errors.New("等待登录项核心卸载超时")
			}
			return lastOutcome, lastErr
		case <-time.After(100 * time.Millisecond):
		}
	}
}

func stopDetachedProcess(pid int) error {
	if pid <= 0 {
		return nil
	}
	process, err := os.FindProcess(pid)
	if err != nil {
		return err
	}
	if err := process.Kill(); err != nil && !errors.Is(err, os.ErrProcessDone) {
		return err
	}
	return nil
}
