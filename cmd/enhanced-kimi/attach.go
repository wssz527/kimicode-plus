package main

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"net/url"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"time"

	"enhancedkimi/internal/desktop"
	"enhancedkimi/internal/platform"

	"github.com/gofrs/flock"
)

// attachOptions is the argument set launchd runs. It mirrors the flags the
// LaunchAgent plist renders so a manual run and an agent run behave identically.
type attachOptions struct {
	dataDir            string
	kimiHome           string
	kimiExe            string
	profile            string
	debugPort          int
	allowDailyInstance bool
	appVersionOverride string
	coreURL            string
	pairingToken       string
	install            bool
	uninstall          bool
	status             bool
	background         bool
	force              bool
}

// runAttach implements `enhanced-kimi attach`. Without --install/--uninstall it
// performs one attach attempt, which is exactly what the WatchPaths agent does
// per event: no process polling anywhere.
func runAttach(args []string) error {
	options := attachOptions{}
	set := flag.NewFlagSet("attach", flag.ContinueOnError)
	set.StringVar(&options.dataDir, "data-dir", "", "independent data directory")
	set.StringVar(&options.kimiHome, "kimi-home", "", "KIMI_CODE_HOME of the host")
	set.StringVar(&options.kimiExe, "kimi-exe", "", "explicit path to Kimi Code.exe on Windows")
	set.StringVar(&options.profile, "host-profile", "", "isolated Kimi Code profile (empty: the running client)")
	set.IntVar(&options.debugPort, "debug-port", 0, "optional loopback debugging port on Windows")
	set.BoolVar(&options.background, "background", false, "skip an existing attachment to the same running core")
	set.BoolVar(&options.force, "force", false, "force re-attaching even when the current host instance is already attached")
	set.BoolVar(&options.allowDailyInstance, "allow-daily-instance", false, "attach to the client you actually use")
	set.StringVar(&options.appVersionOverride, "app-version-override", "", "override reported host version on isolated profile for contract acceptance")
	set.StringVar(&options.coreURL, "core-url", "", "core base URL to report to")
	set.StringVar(&options.pairingToken, "pairing-token", "", "core pairing token")
	set.BoolVar(&options.install, "install", false, "install login and auto-attach tasks")
	set.BoolVar(&options.uninstall, "uninstall", false, "remove login and auto-attach tasks")
	set.BoolVar(&options.status, "status", false, "print the current attach state")
	if err := set.Parse(args); err != nil {
		return err
	}
	if options.dataDir == "" {
		dir, err := platform.DefaultDataDir()
		if err != nil {
			return err
		}
		options.dataDir = dir
	}
	if options.status {
		state := desktop.AutoAttachStatus(options.dataDir)
		payload := map[string]any{"agent": state, "last": desktop.ReadAttachState(options.dataDir)}
		return json.NewEncoder(os.Stdout).Encode(payload)
	}
	executable, err := os.Executable()
	if err != nil {
		return err
	}
	config := desktop.LaunchAgentConfig{
		DataDir: options.dataDir, KimiHome: options.kimiHome, Profile: options.profile,
		AllowDailyInstance: options.allowDailyInstance, Executable: executable,
	}
	switch {
	case options.uninstall:
		removed, err := desktop.DisableAutoAttach(options.dataDir)
		if err != nil {
			return err
		}
		return json.NewEncoder(os.Stdout).Encode(map[string]any{"agent": removed})
	case options.install:
		// Validate before writing: an installed agent whose command cannot run is
		// worse than no agent, because the settings surface reports it as enabled
		// while every wake-up fails. The same argument builder renders the plist,
		// so a passing check here is the contract the installed agent will run.
		if err = validateAgentArguments(desktop.AttachArguments(config)); err != nil {
			return fmt.Errorf("后台接入参数校验失败，未写入接入定义：%w", err)
		}
		if config.KimiHome == "" {
			config.KimiHome = effectiveCommandKimiHome(config.KimiHome, config.Profile, config.AllowDailyInstance)
			if config.KimiHome == "" {
				return errors.New("无法确定 Kimi Code 数据目录：日常实例请加 --allow-daily-instance，隔离实例请指定 --host-profile 与 --kimi-home")
			}
		}
		installed, err := installLaunchAgent(config)
		if err != nil {
			return err
		}
		return json.NewEncoder(os.Stdout).Encode(map[string]any{"agent": installed})
	}
	if err = validateAgentArguments(desktop.AttachArguments(config)); err != nil {
		return err
	}
	bgThrottleActive := options.background && !options.force && options.dataDir != ""
	bgKimiHome := effectiveCommandKimiHome(options.kimiHome, options.profile, options.allowDailyInstance)
	var bgSnap bgAttachFileSnapshot
	var bgGen string
	var bgAttemptHost bgAttachHostIdentity
	bgSlotFinished := false
	if bgThrottleActive {
		bgSnap = snapshotBGAttachFiles(options.dataDir, bgKimiHome)
		var skip bool
		bgGen, skip, bgAttemptHost = claimBackgroundAttachSlot(options.dataDir, options.profile, bgSnap, attachNow())
		if skip {
			return nil
		}
		defer func() {
			if !bgSlotFinished {
				clearBackgroundAttachInFlight(options.dataDir, bgGen)
			}
		}()
	}
	finishBG := func(outcome string) {
		if !bgThrottleActive {
			return
		}
		bgSlotFinished = true
		postSnap := snapshotBGAttachFiles(options.dataDir, bgKimiHome)
		recordedHost := resolveBGAttachRecordedHost(options.dataDir, bgSnap, postSnap, bgAttemptHost, outcome)
		finishBackgroundAttachSlot(options.dataDir, bgGen, bgSnap, postSnap, recordedHost, outcome, attachNow())
	}
	ctx, cancel := context.WithTimeout(context.Background(), 90*time.Second)
	defer cancel()
	if err := validateAttachCredentials(options.coreURL, options.pairingToken); err != nil {
		return err
	}
	if bgThrottleActive && bgAttachGOOS == "darwin" && !bgAttemptHost.complete() {
		if installed := readInstalledHostIdentity(options.dataDir); installed.complete() {
			bgAttemptHost = installed
		} else if cur, ok := probeBGAttachCurrentHost(options.profile); ok {
			bgAttemptHost = cur
		}
	}
	resolveCurrent := func(probeCtx context.Context) (string, string, string, int, string, time.Time) {
		return resolveAttachRuntimeWithIdentity(probeCtx, options.dataDir, options.coreURL, options.pairingToken)
	}
	coreURL, pairingToken, coreVersion, verifiedPID, verifiedIdentity, verifiedAt := resolveCurrent(ctx)
	if coreURL == "" {
		wait, stop := context.WithTimeout(ctx, 6*time.Second)
		defer stop()
		ticker := time.NewTicker(300 * time.Millisecond)
		defer ticker.Stop()
		for coreURL == "" && wait.Err() == nil {
			select {
			case <-wait.Done():
			case <-ticker.C:
				coreURL, pairingToken, coreVersion, verifiedPID, verifiedIdentity, verifiedAt = resolveAttachRuntimeWithIdentity(wait, options.dataDir, "", "")
			}
		}
		if coreURL == "" {
			finishBG(bgOutcomeError)
			return errors.New("增强核心尚未就绪，待核心启动后重试接入")
		}
	}
	invokeAttach := func(cURL, pToken, cVer string, vPID int, vID string, vAt time.Time) (*desktop.AttachResult, error) {
		return attachOnce(ctx, desktop.AttachOptions{
			DataDir: options.dataDir, KimiExecutable: options.kimiExe, DebugPort: options.debugPort,
			Profile: options.profile, CoreURL: cURL, PairingToken: pToken, CoreVersion: cVer,
			AllowDailyInstance:   options.allowDailyInstance,
			AppVersionOverride:   options.appVersionOverride,
			SkipCurrent:          !options.force,
			VerifiedCorePID:      vPID,
			VerifiedCoreIdentity: vID,
			VerifiedCoreAt:       vAt,
		})
	}
	result, attachErr := invokeAttach(coreURL, pairingToken, coreVersion, verifiedPID, verifiedIdentity, verifiedAt)
	// R2-P1-04: macOS LaunchAgent uses WatchPaths (no periodic StartInterval).
	// When a background run gets a transient `skipped` defer, perform ONE
	// bounded in-process retry after bgDeferredRetryWait so transient hiccups
	// self-heal without waiting indefinitely for another file event.
	if options.background && attachErr == nil && result != nil && result.Status == "skipped" && bgDeferredRetryWait > 0 {
		if deadline, hasDeadline := ctx.Deadline(); !hasDeadline || time.Until(deadline) > bgDeferredRetryWait+5*time.Second {
			timer := time.NewTimer(bgDeferredRetryWait)
			select {
			case <-ctx.Done():
				timer.Stop()
			case <-timer.C:
				rURL, rTok, rVer, rPID, rID, rAt := resolveCurrent(ctx)
				if rURL != "" {
					if bgThrottleActive && bgAttachGOOS == "darwin" {
						if cur, ok := probeBGAttachCurrentHost(options.profile); ok {
							bgAttemptHost = cur
						} else if installed := readInstalledHostIdentity(options.dataDir); installed.complete() {
							bgAttemptHost = installed
						} else {
							bgAttemptHost = bgAttachHostIdentity{}
						}
					}
					result, attachErr = invokeAttach(rURL, rTok, rVer, rPID, rID, rAt)
				}
			}
		}
	}
	if result == nil && attachErr == nil {
		finishBG(bgOutcomeOK)
		if options.background {
			return nil
		}
		if existing := desktop.ReadAttachState(options.dataDir); existing != nil {
			return json.NewEncoder(attachStdout).Encode(existing)
		}
		return nil
	}
	if attachErr == nil && result != nil && result.Status == "skipped" {
		finishBG(bgOutcomeDeferred)
		if options.background {
			return nil
		}
		if existing := desktop.ReadAttachState(options.dataDir); existing != nil {
			return json.NewEncoder(attachStdout).Encode(existing)
		}
		return json.NewEncoder(attachStdout).Encode(result)
	}
	if attachErr != nil {
		if !desktop.IsAttachStateRecorded(attachErr) && !desktop.IsAttachPersistFailed(attachErr) {
			if recordErr := desktop.RecordAttach(options.dataDir, attachErr); recordErr != nil {
				fmt.Fprintln(os.Stderr, "接入结果未能写入状态文件：", recordErr)
			}
		}
		finishBG(bgOutcomeError)
		return attachErr
	}
	if result != nil && !desktop.IsAttachStateRecordedResult(result) {
		if recordErr := desktop.RecordAttach(options.dataDir, result); recordErr != nil {
			fmt.Fprintln(os.Stderr, "接入结果未能写入状态文件：", recordErr)
		}
	}
	finishBG(bgOutcomeOK)
	return json.NewEncoder(attachStdout).Encode(result)
}

func resolveAttachCredentials(ctx context.Context, dataDir, fallbackURL, fallbackToken string) (string, string) {
	url, token, _ := resolveAttachRuntime(ctx, dataDir, fallbackURL, fallbackToken)
	return url, token
}

func resolveAttachRuntime(ctx context.Context, dataDir, fallbackURL, fallbackToken string) (string, string, string) {
	coreURL, token, version, _, _, _ := resolveAttachRuntimeWithIdentity(ctx, dataDir, fallbackURL, fallbackToken)
	return coreURL, token, version
}

func resolveAttachRuntimeWithIdentity(ctx context.Context, dataDir, fallbackURL, fallbackToken string) (string, string, string, int, string, time.Time) {
	if dataDir == "" {
		return fallbackURL, fallbackToken, "", 0, "", time.Time{}
	}
	data, err := os.ReadFile(filepath.Join(dataDir, "runtime.json"))
	if err != nil {
		return fallbackURL, fallbackToken, "", 0, "", time.Time{}
	}
	var runtimeInfo desktop.CoreRuntimeRecord
	if json.Unmarshal(data, &runtimeInfo) != nil {
		return fallbackURL, fallbackToken, "", 0, "", time.Time{}
	}
	runtimeInfo.URL = strings.TrimRight(strings.TrimSpace(runtimeInfo.URL), "/")
	runtimeInfo.PairingToken = strings.TrimSpace(runtimeInfo.PairingToken)
	runtimeInfo.Version = strings.TrimSpace(runtimeInfo.Version)
	if !isLoopbackHTTPURL(runtimeInfo.URL) || len(runtimeInfo.PairingToken) < desktop.AttachTokenMinLength {
		return fallbackURL, fallbackToken, "", 0, "", time.Time{}
	}
	if !desktop.CheckCoreRuntimeHealth(ctx, runtimeInfo) {
		return fallbackURL, fallbackToken, "", 0, "", time.Time{}
	}
	identity := desktop.CoreRuntimeIdentity(runtimeInfo.PID, runtimeInfo.URL, runtimeInfo.PairingToken, runtimeInfo.Version)
	return runtimeInfo.URL, runtimeInfo.PairingToken, runtimeInfo.Version, runtimeInfo.PID, identity, attachNow()
}

const (
	bgAttachThrottleFile      = "attach-bg-state.json"
	bgAttachThrottleLockFile  = "attach-bg-state.lock"
	bgAttachHealthyWindow     = 45 * time.Second
	bgAttachDeferredBackoff   = 30 * time.Second
	bgAttachBaseErrorBackoff  = 30 * time.Second
	bgAttachMaxErrorBackoff   = 4 * time.Minute
	bgAttachMaxAllowedHorizon = 10 * time.Minute
	bgAttachInFlightTTL       = 60 * time.Second
	bgAttachMaxFailureCount   = 8
	bgAttachLockTimeout       = 500 * time.Millisecond
	bgAttachHostProbeTimeout  = 2 * time.Second

	bgOutcomeOK       = "ok"
	bgOutcomeDeferred = "deferred"
	bgOutcomeError    = "error"
)

var bgDeferredRetryWait = 20 * time.Second

func randomBGGeneration() string {
	var buf [16]byte
	if _, err := rand.Read(buf[:]); err != nil {
		return fmt.Sprintf("gen-%d-%d", os.Getpid(), time.Now().UnixNano())
	}
	return hex.EncodeToString(buf[:])
}

func withBGAttachThrottleLock(dataDir string, fn func()) bool {
	if dataDir == "" {
		fn()
		return true
	}
	if err := os.MkdirAll(dataDir, 0o700); err != nil {
		return false
	}
	lock := flock.New(filepath.Join(dataDir, bgAttachThrottleLockFile))
	ctx, cancel := context.WithTimeout(context.Background(), bgAttachLockTimeout)
	defer cancel()
	locked, err := lock.TryLockContext(ctx, 20*time.Millisecond)
	if err != nil || !locked {
		_ = lock.Close()
		return false
	}
	defer lock.Close()
	fn()
	return true
}

type bgAttachFileSnapshot struct {
	runtimeMtime     int64
	attachStateMtime int64
	serverTokenMtime int64
}

type bgAttachHostIdentity struct {
	PID     int
	Started string
}

func (h bgAttachHostIdentity) complete() bool {
	return h.PID > 0 && h.Started != ""
}

type bgAttachThrottleState struct {
	CheckedAtUnixNano     int64  `json:"checkedAtUnixNano"`
	RuntimeMtimeUnixNano  int64  `json:"runtimeMtimeUnixNano"`
	AttachStateMtimeNano  int64  `json:"attachStateMtimeNano"`
	ServerTokenMtimeNano  int64  `json:"serverTokenMtimeNano"`
	AttachStatus          string `json:"attachStatus,omitempty"`
	HostPID               int    `json:"hostPid,omitempty"`
	HostStarted           string `json:"hostStarted,omitempty"`
	Outcome               string `json:"outcome"`
	ConsecutiveFailures   int    `json:"consecutiveFailures,omitempty"`
	NextAllowedUnixNano   int64  `json:"nextAllowedUnixNano,omitempty"`
	Generation            string `json:"generation,omitempty"`
	InFlightUntilUnixNano int64  `json:"inFlightUntilUnixNano,omitempty"`
}

func parseAttachStatePID(raw any) (int, bool) {
	switch value := raw.(type) {
	case int:
		return value, value > 0
	case int64:
		return int(value), value > 0
	case float64:
		pid := int(value)
		return pid, value > 0 && float64(pid) == value
	case json.Number:
		pid, err := value.Int64()
		return int(pid), err == nil && pid > 0
	default:
		return 0, false
	}
}

func readInstalledHostIdentity(dataDir string) bgAttachHostIdentity {
	st := desktop.ReadAttachState(dataDir)
	if st == nil || st["status"] != "installed" {
		return bgAttachHostIdentity{}
	}
	pid, ok := parseAttachStatePID(st["hostPid"])
	if !ok {
		return bgAttachHostIdentity{}
	}
	started, _ := st["hostStarted"].(string)
	return bgAttachHostIdentity{PID: pid, Started: strings.TrimSpace(started)}
}

func expectedBGAttachHost(dataDir string, prev bgAttachThrottleState) bgAttachHostIdentity {
	if prev.HostPID > 0 {
		host := bgAttachHostIdentity{
			PID:     prev.HostPID,
			Started: strings.TrimSpace(prev.HostStarted),
		}
		if host.Started == "" {
			if installed := readInstalledHostIdentity(dataDir); installed.PID == host.PID && installed.Started != "" {
				host.Started = installed.Started
			}
		}
		return host
	}
	if prev.Outcome == bgOutcomeOK && prev.AttachStatus == "installed" {
		return readInstalledHostIdentity(dataDir)
	}
	return bgAttachHostIdentity{}
}

func probeBGAttachProcessIdentity(ctx context.Context, pid int) (bgAttachHostIdentity, bool) {
	if pid <= 0 || bgProcessIdentity == nil {
		return bgAttachHostIdentity{}, false
	}
	info, err := bgProcessIdentity(ctx, pid)
	if err != nil || info.PID != pid {
		return bgAttachHostIdentity{}, false
	}
	started := strings.TrimSpace(info.Started)
	if started == "" {
		return bgAttachHostIdentity{}, false
	}
	return bgAttachHostIdentity{PID: info.PID, Started: started}, true
}

func probeBGAttachCurrentHost(profile string) (bgAttachHostIdentity, bool) {
	if bgAttachGOOS != "darwin" || bgFindMainPID == nil || bgProcessIdentity == nil {
		return bgAttachHostIdentity{}, false
	}
	ctx, cancel := context.WithTimeout(context.Background(), bgAttachHostProbeTimeout)
	defer cancel()
	pid, err := bgFindMainPID(ctx, profile)
	if err != nil || pid <= 0 {
		return bgAttachHostIdentity{}, false
	}
	return probeBGAttachProcessIdentity(ctx, pid)
}

func detectBGAttachHostChange(profile string, expected bgAttachHostIdentity) (bgAttachHostIdentity, bool) {
	if bgAttachGOOS != "darwin" || bgProcessIdentity == nil || bgFindMainPID == nil {
		return bgAttachHostIdentity{}, false
	}
	ctx, cancel := context.WithTimeout(context.Background(), bgAttachHostProbeTimeout)
	defer cancel()
	if expected.complete() {
		if info, ok := probeBGAttachProcessIdentity(ctx, expected.PID); ok && info.Started == expected.Started {
			return info, false
		}
	}
	pid, err := bgFindMainPID(ctx, profile)
	if err != nil || pid <= 0 {
		return bgAttachHostIdentity{}, false
	}
	cur, ok := probeBGAttachProcessIdentity(ctx, pid)
	if !ok {
		return bgAttachHostIdentity{}, false
	}
	if expected.PID > 0 && cur.PID == expected.PID && (expected.Started == "" || cur.Started == expected.Started) {
		return cur, false
	}
	return cur, true
}

func resolveBGAttachRecordedHost(dataDir string, preSnap, postSnap bgAttachFileSnapshot, attemptHost bgAttachHostIdentity, outcome string) bgAttachHostIdentity {
	if bgAttachGOOS != "darwin" {
		return bgAttachHostIdentity{}
	}
	if outcome == bgOutcomeOK {
		installed := readInstalledHostIdentity(dataDir)
		if postSnap.attachStateMtime != preSnap.attachStateMtime && installed.complete() {
			return installed
		}
		if attemptHost.complete() {
			return attemptHost
		}
		return installed
	}
	return attemptHost
}

func isBGAttachThrottled(prev bgAttachThrottleState, snap bgAttachFileSnapshot, now time.Time) bool {
	nowNano := now.UnixNano()
	sameFiles := prev.RuntimeMtimeUnixNano == snap.runtimeMtime &&
		prev.AttachStateMtimeNano == snap.attachStateMtime &&
		prev.ServerTokenMtimeNano == snap.serverTokenMtime
	if !sameFiles || nowNano < prev.CheckedAtUnixNano ||
		prev.NextAllowedUnixNano > now.Add(bgAttachMaxAllowedHorizon).UnixNano() {
		return false
	}
	if prev.NextAllowedUnixNano > 0 && nowNano < prev.NextAllowedUnixNano {
		return true
	}
	return prev.Outcome == bgOutcomeOK && prev.AttachStatus == "installed" &&
		nowNano-prev.CheckedAtUnixNano < bgAttachHealthyWindow.Nanoseconds()
}

func statMtimeUnixNano(path string) int64 {
	if path == "" {
		return 0
	}
	info, err := os.Stat(path)
	if err != nil {
		return 0
	}
	return info.ModTime().UnixNano()
}

func snapshotBGAttachFiles(dataDir, kimiHome string) bgAttachFileSnapshot {
	snap := bgAttachFileSnapshot{
		runtimeMtime:     statMtimeUnixNano(filepath.Join(dataDir, "runtime.json")),
		attachStateMtime: statMtimeUnixNano(filepath.Join(dataDir, "attach-state.json")),
	}
	if kimiHome != "" {
		snap.serverTokenMtime = statMtimeUnixNano(filepath.Join(kimiHome, "server.token"))
	}
	return snap
}

func readBGAttachThrottleState(dataDir string) (bgAttachThrottleState, bool) {
	raw, err := os.ReadFile(filepath.Join(dataDir, bgAttachThrottleFile))
	if err != nil {
		return bgAttachThrottleState{}, false
	}
	var state bgAttachThrottleState
	if json.Unmarshal(raw, &state) != nil || state.CheckedAtUnixNano <= 0 {
		return bgAttachThrottleState{}, false
	}
	if state.ConsecutiveFailures < 0 {
		state.ConsecutiveFailures = 0
	}
	if state.ConsecutiveFailures > bgAttachMaxFailureCount {
		state.ConsecutiveFailures = bgAttachMaxFailureCount
	}
	return state, true
}

// claimBackgroundAttachSlot atomically reads, checks throttle/in-flight state,
// and reserves a unique generation lease under flock. If the lock times out or
// another background worker holds an unexpired in-flight lease, it skips
// silently instead of letting duplicate probes run concurrently. On macOS, when
// file mtimes are unchanged inside a throttle window, it verifies the running
// host identity outside the lock so a fast relaunch retries immediately while
// an unchanged or unreachable host stays throttled.
func claimBackgroundAttachSlot(dataDir, profile string, snap bgAttachFileSnapshot, now time.Time) (string, bool, bgAttachHostIdentity) {
	skip := true
	gen := ""
	needHostCheck := false
	var expectedHost bgAttachHostIdentity

	reserveLocked := func(prev bgAttachThrottleState, stamp time.Time) string {
		nowNano := stamp.UnixNano()
		g := randomBGGeneration()
		reserved := prev
		if reserved.CheckedAtUnixNano <= 0 {
			reserved.CheckedAtUnixNano = nowNano
		}
		reserved.Generation = g
		reserved.InFlightUntilUnixNano = stamp.Add(bgAttachInFlightTTL).UnixNano()
		if raw, err := json.Marshal(reserved); err == nil {
			_ = platform.AtomicPrivateFile(filepath.Join(dataDir, bgAttachThrottleFile), raw)
		}
		return g
	}

	locked := withBGAttachThrottleLock(dataDir, func() {
		nowNano := now.UnixNano()
		prev, ok := readBGAttachThrottleState(dataDir)
		if ok {
			// Active in-flight reservation from another concurrent background worker.
			if prev.InFlightUntilUnixNano > nowNano &&
				prev.InFlightUntilUnixNano <= now.Add(bgAttachMaxAllowedHorizon).UnixNano() {
				skip = true
				return
			}
			// Any mtime change on runtime.json, attach-state.json, or server.token
			// bypasses healthy/backoff throttle windows (but still respects active in-flight).
			if isBGAttachThrottled(prev, snap, now) {
				if bgAttachGOOS == "darwin" {
					needHostCheck = true
					expectedHost = expectedBGAttachHost(dataDir, prev)
				}
				skip = true
				return
			}
		}
		gen = reserveLocked(prev, now)
		skip = false
	})
	if !locked {
		return "", true, bgAttachHostIdentity{}
	}
	if !skip || !needHostCheck {
		return gen, skip, bgAttachHostIdentity{}
	}

	currentHost, changed := detectBGAttachHostChange(profile, expectedHost)
	if !changed {
		return "", true, bgAttachHostIdentity{}
	}

	skip = true
	gen = ""
	locked = withBGAttachThrottleLock(dataDir, func() {
		now2 := attachNow()
		nowNano := now2.UnixNano()
		prev, ok := readBGAttachThrottleState(dataDir)
		if ok {
			if prev.InFlightUntilUnixNano > nowNano &&
				prev.InFlightUntilUnixNano <= now2.Add(bgAttachMaxAllowedHorizon).UnixNano() {
				skip = true
				return
			}
			if isBGAttachThrottled(prev, snap, now2) {
				latestExpected := expectedBGAttachHost(dataDir, prev)
				if latestExpected.PID > 0 && latestExpected.PID == currentHost.PID &&
					(latestExpected.Started == "" || latestExpected.Started == currentHost.Started) {
					skip = true
					return
				}
			}
		}
		gen = reserveLocked(prev, now2)
		skip = false
	})
	if !locked || skip {
		return "", true, bgAttachHostIdentity{}
	}
	return gen, false, currentHost
}

func clearBackgroundAttachInFlight(dataDir, generation string) {
	if dataDir == "" || generation == "" {
		return
	}
	withBGAttachThrottleLock(dataDir, func() {
		prev, ok := readBGAttachThrottleState(dataDir)
		if !ok || prev.Generation != generation {
			return
		}
		prev.InFlightUntilUnixNano = 0
		if raw, err := json.Marshal(prev); err == nil {
			_ = platform.AtomicPrivateFile(filepath.Join(dataDir, bgAttachThrottleFile), raw)
		}
	})
}

func finishBackgroundAttachSlot(dataDir, generation string, preSnap, postSnap bgAttachFileSnapshot, recordedHost bgAttachHostIdentity, outcome string, now time.Time) {
	if dataDir == "" {
		return
	}
	withBGAttachThrottleLock(dataDir, func() {
		prev, ok := readBGAttachThrottleState(dataDir)
		if ok && generation != "" && prev.Generation != "" && prev.Generation != generation {
			// A newer writer replaced our generation lease; do not overwrite it.
			return
		}
		// If runtime.json or server.token changed while this attach was running,
		// clear in-flight without stamping the new mtime as processed.
		if preSnap.runtimeMtime != postSnap.runtimeMtime || preSnap.serverTokenMtime != postSnap.serverTokenMtime {
			if ok {
				prev.InFlightUntilUnixNano = 0
				if raw, err := json.Marshal(prev); err == nil {
					_ = platform.AtomicPrivateFile(filepath.Join(dataDir, bgAttachThrottleFile), raw)
				}
			}
			return
		}
		attachStatus := ""
		if st := desktop.ReadAttachState(dataDir); st != nil {
			attachStatus, _ = st["status"].(string)
		}
		next := bgAttachThrottleState{
			CheckedAtUnixNano:     now.UnixNano(),
			RuntimeMtimeUnixNano:  postSnap.runtimeMtime,
			AttachStateMtimeNano:  postSnap.attachStateMtime,
			ServerTokenMtimeNano:  postSnap.serverTokenMtime,
			AttachStatus:          attachStatus,
			HostPID:               recordedHost.PID,
			HostStarted:           recordedHost.Started,
			Outcome:               outcome,
			Generation:            generation,
			InFlightUntilUnixNano: 0,
		}
		switch outcome {
		case bgOutcomeOK:
			next.ConsecutiveFailures = 0
			if attachStatus == "installed" {
				next.NextAllowedUnixNano = now.Add(bgAttachHealthyWindow).UnixNano()
			}
		case bgOutcomeDeferred:
			next.ConsecutiveFailures = prev.ConsecutiveFailures
			next.NextAllowedUnixNano = now.Add(bgAttachDeferredBackoff).UnixNano()
		default:
			failures := prev.ConsecutiveFailures + 1
			if failures < 1 {
				failures = 1
			}
			if failures > bgAttachMaxFailureCount {
				failures = bgAttachMaxFailureCount
			}
			next.ConsecutiveFailures = failures
			backoff := bgAttachBaseErrorBackoff << min(failures-1, 3)
			if backoff > bgAttachMaxErrorBackoff {
				backoff = bgAttachMaxErrorBackoff
			}
			next.NextAllowedUnixNano = now.Add(backoff).UnixNano()
		}
		raw, err := json.Marshal(next)
		if err != nil {
			return
		}
		_ = platform.AtomicPrivateFile(filepath.Join(dataDir, bgAttachThrottleFile), raw)
	})
}

func isLoopbackHTTPURL(raw string) bool {
	parsed, err := url.Parse(raw)
	if err != nil || parsed.Scheme != "http" || parsed.User != nil || parsed.Port() == "" ||
		parsed.Path != "" || parsed.RawQuery != "" || parsed.ForceQuery || parsed.Fragment != "" {
		return false
	}
	host := parsed.Hostname()
	return host == "127.0.0.1" || host == "localhost" || host == "::1"
}

// installLaunchAgent is the install step, indirected so a test can prove
// --install validates before it writes anything without touching the real
// LaunchAgents directory.
var (
	installLaunchAgent           = desktop.EnableAutoAttach
	attachOnce                   = desktop.AttachOnce
	attachStdout       io.Writer = os.Stdout
	attachNow                    = time.Now
	bgAttachGOOS                 = runtime.GOOS
	bgProcessIdentity            = desktop.ProcessIdentity
	bgFindMainPID                = desktop.FindMainPID
)

// validateAgentArguments parses the agent's argument list with the same flag set
// the subcommand uses. This is the guard against the plist and the CLI drifting
// apart: if a rendered agent could not run, installing it fails instead of
// silently producing an agent that errors on every wake-up.
func validateAgentArguments(args []string) error {
	if len(args) == 0 || args[0] != "attach" {
		return errors.New("后台接入参数必须以 attach 子命令开头")
	}
	options := attachOptions{}
	set := flag.NewFlagSet("attach", flag.ContinueOnError)
	set.SetOutput(io.Discard)
	set.StringVar(&options.dataDir, "data-dir", "", "")
	set.StringVar(&options.kimiHome, "kimi-home", "", "")
	set.StringVar(&options.profile, "host-profile", "", "")
	set.BoolVar(&options.background, "background", false, "skip an existing attachment to the same running core")
	set.BoolVar(&options.allowDailyInstance, "allow-daily-instance", false, "")
	set.StringVar(&options.coreURL, "core-url", "", "")
	set.StringVar(&options.pairingToken, "pairing-token", "", "")
	if err := set.Parse(args[1:]); err != nil {
		return fmt.Errorf("后台接入参数无法解析：%w", err)
	}
	if options.dataDir == "" {
		return errors.New("后台接入缺少 --data-dir")
	}
	return validateAttachCredentials(options.coreURL, options.pairingToken)
}

func validateAttachCredentials(coreURL, token string) error {
	if coreURL == "" && token == "" {
		return nil
	}
	if !isLoopbackHTTPURL(strings.TrimRight(coreURL, "/")) {
		return errors.New("请提供本机回环的 --core-url，或让接入器从数据目录读取当前核心地址")
	}
	if len(token) < desktop.AttachTokenMinLength {
		return errors.New("提供核心地址时需要有效的 --pairing-token")
	}
	return nil
}
