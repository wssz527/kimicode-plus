package desktop

import (
	"context"
	"crypto/sha256"
	_ "embed"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"time"
)

//go:embed assets/bootstrap.js
var bootstrapSource string

//go:embed assets/renderer.js
var rendererSource string

// providerEnhanceSource is concatenated in front of rendererSource, so the
// enhancement ships as one injected script without extra host plumbing. Keeping
// it in its own file is what lets a parallel change to the entry injection edit
// renderer.js without touching the provider page work.
//
//go:embed assets/provider_enhance.js
var providerEnhanceSource string

var rendererBundle = buildRendererBundle(providerEnhanceSource, rendererSource)

type AttachOptions struct {
	// Profile narrows discovery to one isolated instance launched with this
	// --user-data-dir. An empty profile accepts the single running instance, which
	// is how a client started from the Dock or Start Menu is addressed.
	Profile      string
	CoreURL      string
	PairingToken string
	// DataDir identifies the enhancement core's data directory (used on Windows
	// to read launcher leases and shortcut metadata).
	DataDir string
	// KimiExecutable optionally pins the Windows Kimi Code.exe path.
	KimiExecutable string
	// DebugPort optionally overrides the loopback debugging port on Windows.
	DebugPort int
	// AllowDailyInstance is the user's explicit consent to attach to the client
	// they actually use. Without it, an instance with no isolated profile is
	// discovered but reported as需要授权 instead of being attached to.
	AllowDailyInstance bool
	// AppVersionOverride overrides the reported appVersion during isolated-host
	// contract acceptance (e.g. simulating an unknown future version "1.9.9").
	// It is ignored whenever Profile is empty.
	AppVersionOverride string
	// CoreVersion names the version of the enhancement core performing this attach
	// so bootstrap.js can distinguish a same-version core restart from an upgrade.
	CoreVersion string
	SkipCurrent bool
	// VerifiedCorePID, VerifiedCoreIdentity and VerifiedCoreAt let callers (such as
	// `attach`) reuse a fresh authenticated /enhance/v1/health verification from the
	// same attach round only when the full runtime identity (PID, URL, token, version)
	// still matches.
	VerifiedCorePID      int
	VerifiedCoreIdentity string
	VerifiedCoreAt       time.Time
}

type AttachResult struct {
	Status      string `json:"status"`
	Transport   string `json:"transport"`
	Protocol    int    `json:"protocol"`
	AppVersion  string `json:"appVersion"`
	Electron    string `json:"electron"`
	HostPID     int    `json:"hostPid"`
	DOMRevision int    `json:"domRevision"`
	Verified    bool   `json:"verified"`
	VersionNote string `json:"versionNote,omitempty"`
	// Daily is true when the attached instance is the user's normal client rather
	// than a disposable isolated host.
	Daily             bool   `json:"daily"`
	Platform          string `json:"platform,omitempty"`
	DebugPort         int    `json:"debugPort,omitempty"`
	DebugPortWarning  string `json:"debugPortWarning,omitempty"`
	MainBridgeWarning string `json:"mainBridgeWarning,omitempty"`
	SkipReason        string `json:"skipReason,omitempty"`
	attachKey         string
	bundleHash        string
	hostStarted       string
	stateRecorded     bool
}

// ErrConsentRequired is returned when the only running client is the user's daily
// instance and no explicit consent was given.
var ErrConsentRequired = errors.New("检测到日常客户端正在运行；接入会改变它的界面，需要你显式授权后才会继续")

const (
	darwinInspectorFuse  = 12 * time.Second
	darwinBootstrapFuse  = 24 * time.Second
	darwinDOMWaitBudget  = 6 * time.Second
	darwinMountedGrace   = 1200 * time.Millisecond
	verifiedCoreReuseTTL = 10 * time.Second
)

// CoreRuntimeIdentity computes a canonical digest over a core runtime's full
// identity (PID, URL, pairing token, version) so short-lived health reuse can
// never survive a credential or URL rewrite under the same PID.
func CoreRuntimeIdentity(pid int, coreURL, pairingToken, coreVersion string) string {
	cleanURL := strings.TrimRight(strings.TrimSpace(coreURL), "/")
	cleanToken := strings.TrimSpace(pairingToken)
	cleanVer := strings.TrimSpace(coreVersion)
	raw := fmt.Sprintf("%d\x00%s\x00%s\x00%s", pid, cleanURL, cleanToken, cleanVer)
	return fmt.Sprintf("%x", sha256.Sum256([]byte(raw)))
}

type attachSkipVerdict int

const (
	attachSkipMismatch attachSkipVerdict = iota
	attachSkipMatch
	attachSkipUnknown
)

// bootstrapConfig assembles the payload the host receives. The macOS path learns
// the core's runtime record so it can renew its session; without a data
// directory the record path is unknown and is omitted rather than sent empty.
func bootstrapConfig(options AttachOptions, expectedApp, reportedApp, electron string, assets HostUIAssets) (map[string]any, error) {
	config := map[string]any{
		"coreURL": options.CoreURL, "pairingToken": options.PairingToken,
		"expectedApp": expectedApp, "expectedElectron": electron,
		"reportedApp":    reportedApp,
		"moduleSource":   assets.ModuleJS,
		"cssSource":      assets.CSS,
		"rendererSource": assets.RendererBundle,
		"bundleHash":     assets.BundleHash,
		"hostUiSource":   assets.Source,
		"hostUiVersion":  assets.Version,
	}
	if options.CoreVersion != "" {
		config["coreVersion"] = options.CoreVersion
	}
	if options.DataDir != "" {
		runtimePath, err := filepath.Abs(filepath.Join(options.DataDir, "runtime.json"))
		if err != nil {
			return nil, err
		}
		config["runtimePath"] = runtimePath
	}
	return config, nil
}

func missingNativeCapability(capabilities map[string]bool) string {
	for _, capability := range []string{"ptShell", "ptBody", "sideColumn", "sideFooter"} {
		if !capabilities[capability] {
			return capability
		}
	}
	return ""
}

func domReadyForNativeAttach(capabilities map[string]bool, mountedElapsed time.Duration) bool {
	if missingNativeCapability(capabilities) == "" {
		return true
	}
	return capabilities["appMounted"] && mountedElapsed >= darwinMountedGrace
}

func resolveHost(ctx context.Context, options AttachOptions) (ProcessInfo, error) {
	pid, err := FindMainPID(ctx, options.Profile)
	if err != nil {
		return ProcessInfo{}, err
	}
	info, err := ProcessIdentity(ctx, pid)
	if err != nil {
		return ProcessInfo{}, err
	}
	if !slices.Contains(kimiExecutables(), info.Executable) {
		return ProcessInfo{}, errors.New("目标进程不是 Kimi Code 主进程")
	}
	command, err := CommandLine(ctx, pid)
	if err != nil {
		return ProcessInfo{}, err
	}
	if IsDebugInstance(command) && options.Profile == "" {
		return ProcessInfo{}, errors.New("检测到调试或测试实例，增强不会自动接入")
	}
	if options.Profile == "" && !options.AllowDailyInstance {
		return ProcessInfo{}, ErrConsentRequired
	}
	return info, nil
}

func AttachNative(ctx context.Context, options AttachOptions) (*AttachResult, error) {
	if options.CoreVersion == "" {
		options.CoreVersion, _ = probeCoreVersion(ctx, options.CoreURL, options.PairingToken)
	}
	if err := checkHostUIAttachVersion(options.CoreVersion); err != nil {
		return nil, markAttachStateRecorded(err)
	}
	return attachNativePlatform(ctx, options)
}

type bridgeTornDownError struct {
	err error
}

func (e *bridgeTornDownError) Error() string {
	return e.err.Error()
}

func (e *bridgeTornDownError) Unwrap() error {
	return e.err
}

func markBridgeTornDown(err error) error {
	if err == nil || isBridgeTornDown(err) {
		return err
	}
	return &bridgeTornDownError{err: err}
}

func isBridgeTornDown(err error) bool {
	var target *bridgeTornDownError
	return errors.As(err, &target)
}

func MarkBridgeTornDown(err error) error {
	return markBridgeTornDown(err)
}

func IsBridgeTornDown(err error) bool {
	return isBridgeTornDown(err)
}

type attachStateRecordedError struct {
	err error
}

func (e *attachStateRecordedError) Error() string {
	return e.err.Error()
}

func (e *attachStateRecordedError) Unwrap() error {
	return e.err
}

func markAttachStateRecorded(err error) error {
	if err == nil || isAttachStateRecorded(err) {
		return err
	}
	return &attachStateRecordedError{err: err}
}

func isAttachStateRecorded(err error) bool {
	var target *attachStateRecordedError
	return errors.As(err, &target)
}

func MarkAttachStateRecorded(err error) error {
	return markAttachStateRecorded(err)
}

func IsAttachStateRecorded(err error) bool {
	return isAttachStateRecorded(err)
}

func MarkAttachStateRecordedResult(result *AttachResult) *AttachResult {
	if result != nil {
		result.stateRecorded = true
	}
	return result
}

func IsAttachStateRecordedResult(result *AttachResult) bool {
	return result != nil && result.stateRecorded
}

type attachStatePersistFailedError struct {
	err error
}

func (e *attachStatePersistFailedError) Error() string {
	return e.err.Error()
}

func (e *attachStatePersistFailedError) Unwrap() error {
	return e.err
}

func markAttachPersistFailed(err error) error {
	if err == nil || isAttachPersistFailed(err) {
		return err
	}
	return &attachStatePersistFailedError{err: err}
}

func isAttachPersistFailed(err error) bool {
	var target *attachStatePersistFailedError
	return errors.As(err, &target)
}

func MarkAttachPersistFailed(err error) error {
	return markAttachPersistFailed(err)
}

func IsAttachPersistFailed(err error) bool {
	return isAttachPersistFailed(err)
}

func commitAttachOutcomeUnlocked(dataDir string, result *AttachResult, retErr error) (*AttachResult, error) {
	return commitAttachOutcomeWithPreviousUnlocked(dataDir, nil, result, retErr)
}

func commitAttachOutcomeWithPreviousUnlocked(dataDir string, prevInstalled map[string]any, result *AttachResult, retErr error) (*AttachResult, error) {
	if dataDir == "" {
		return result, retErr
	}
	if retErr != nil {
		if !isAttachStateRecorded(retErr) && !isAttachPersistFailed(retErr) {
			var recordErr error
			if !isBridgeTornDown(retErr) {
				currentCore := corePID(dataDir)
				if shouldPreserveInstalledAttach(dataDir, currentCore) {
					recordErr = nil
				} else if prevInstalled != nil && shouldPreserveInstalledAttachState(prevInstalled, currentCore) {
					recordErr = writeAttachState(dataDir, prevInstalled)
				} else {
					recordErr = recordAttachUnlocked(dataDir, retErr)
				}
			} else {
				recordErr = recordAttachUnlocked(dataDir, retErr)
			}
			if recordErr != nil {
				persistErr := fmt.Errorf("写入接入状态文件失败：%w", recordErr)
				if removeErr := os.Remove(filepath.Join(dataDir, "attach-state.json")); removeErr != nil && !errors.Is(removeErr, os.ErrNotExist) {
					persistErr = errors.Join(persistErr, fmt.Errorf("移除旧接入状态文件失败：%w", removeErr))
				}
				retErr = markAttachPersistFailed(errors.Join(retErr, persistErr))
			} else {
				retErr = markAttachStateRecorded(retErr)
			}
		}
		return nil, retErr
	}
	if result != nil && !result.stateRecorded {
		if recordErr := recordAttachUnlocked(dataDir, result); recordErr != nil {
			return nil, markAttachPersistFailed(fmt.Errorf("写入接入状态文件失败：%w", recordErr))
		}
		result.stateRecorded = true
	}
	return result, nil
}

func attachStateMatchesCurrentCore(dataDir string, state map[string]any, key string) bool {
	if dataDir == "" || state == nil || state["status"] != "installed" || key == "" || state["attachKey"] != key {
		return false
	}
	recordedCore, ok := attachStatePID(state["corePid"])
	if !ok {
		return false
	}
	runtimePID, err := readCoreRuntimePID(dataDir)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return recordedCore == os.Getpid()
		}
		return false
	}
	return recordedCore == runtimePID
}

var (
	coreProcessAlive             = defaultCoreProcessAlive
	coreProcessAliveVerdict      = defaultCoreProcessAliveVerdict
	verifyLiveCoreForSkip        = defaultVerifyLiveCoreForSkip
	verifyLiveCoreForSkipVerdict = defaultVerifyLiveCoreVerdict
)

func darwinCoreProcessAliveVerdict(ctx context.Context, pid int) attachSkipVerdict {
	if pid <= 0 {
		return attachSkipMismatch
	}
	if pid == os.Getpid() {
		return attachSkipMatch
	}
	info, err := ProcessIdentity(ctx, pid)
	if err == nil && info.PID == pid {
		return attachSkipMatch
	}
	if ctx != nil && ctx.Err() != nil {
		return attachSkipUnknown
	}
	if errors.Is(err, context.DeadlineExceeded) || errors.Is(err, context.Canceled) {
		return attachSkipUnknown
	}
	if err != nil && err.Error() == "宿主进程不存在" {
		return attachSkipMismatch
	}
	var exitErr *exec.ExitError
	if errors.As(err, &exitErr) {
		// On macOS, `ps -p <pid>` exits 1 when the PID does not exist.
		// Signal terminations (-1) or other failures are transient.
		if exitErr.ExitCode() == 1 {
			return attachSkipMismatch
		}
		return attachSkipUnknown
	}
	return attachSkipUnknown
}

func defaultCoreProcessAlive(ctx context.Context, pid int) bool {
	if pid <= 0 {
		return false
	}
	if pid == os.Getpid() {
		return true
	}
	if runtime.GOOS == "darwin" {
		return darwinCoreProcessAliveVerdict(ctx, pid) == attachSkipMatch
	}
	return false
}

func defaultCoreProcessAliveVerdict(ctx context.Context, pid int) attachSkipVerdict {
	if pid <= 0 {
		return attachSkipMismatch
	}
	if pid == os.Getpid() {
		return attachSkipMatch
	}
	if runtime.GOOS == "darwin" {
		return darwinCoreProcessAliveVerdict(ctx, pid)
	}
	if coreProcessAlive(ctx, pid) {
		return attachSkipMatch
	}
	return attachSkipMismatch
}

func isStrictLoopbackHTTPURL(raw string) bool {
	parsed, err := url.Parse(strings.TrimRight(strings.TrimSpace(raw), "/"))
	if err != nil || parsed.Scheme != "http" || parsed.User != nil || parsed.Port() == "" ||
		parsed.Path != "" || parsed.RawQuery != "" || parsed.ForceQuery || parsed.Fragment != "" {
		return false
	}
	host := parsed.Hostname()
	return host == "127.0.0.1" || host == "localhost" || host == "::1"
}

func defaultVerifyLiveCoreForSkip(ctx context.Context, corePID int, coreURL, pairingToken string) bool {
	verdict, _ := defaultVerifyLiveCoreVerdict(ctx, corePID, coreURL, pairingToken)
	return verdict == attachSkipMatch
}

func defaultVerifyLiveCoreVerdict(ctx context.Context, corePID int, coreURL, pairingToken string) (attachSkipVerdict, string) {
	if corePID <= 0 {
		return attachSkipMismatch, "invalid-core-pid"
	}
	cleanURL := strings.TrimRight(strings.TrimSpace(coreURL), "/")
	cleanToken := strings.TrimSpace(pairingToken)
	if !isStrictLoopbackHTTPURL(cleanURL) || len(cleanToken) < AttachTokenMinLength {
		return attachSkipMismatch, "invalid-core-credentials"
	}
	if ctx == nil {
		ctx = context.Background()
	}
	probeCtx, cancel := context.WithTimeout(ctx, 2*time.Second)
	defer cancel()
	if corePID != os.Getpid() {
		switch coreProcessAliveVerdict(probeCtx, corePID) {
		case attachSkipMismatch:
			return attachSkipMismatch, "core-process-exited"
		case attachSkipUnknown:
			return attachSkipUnknown, "core-process-probe-timeout"
		}
	}
	req, err := http.NewRequestWithContext(probeCtx, http.MethodGet, cleanURL+"/enhance/v1/health", nil)
	if err != nil {
		return attachSkipMismatch, "invalid-health-request"
	}
	req.Header.Set("Authorization", "Bearer "+cleanToken)
	client := &http.Client{
		Transport: &http.Transport{Proxy: nil, DisableKeepAlives: true},
		CheckRedirect: func(*http.Request, []*http.Request) error {
			return http.ErrUseLastResponse
		},
	}
	resp, err := client.Do(req)
	if err != nil {
		// Connection refused on loopback alone only proves the port is not
		// listening right now. Only classify as mismatch when the core process
		// itself is confirmed exited; if the process is still alive (or alive
		// status is unknown), treat as transient unknown so the bridge is kept.
		if isConnRefusedErr(err) {
			if corePID != os.Getpid() && coreProcessAliveVerdict(probeCtx, corePID) == attachSkipMismatch {
				return attachSkipMismatch, "core-process-exited"
			}
			return attachSkipUnknown, "core-connection-refused-alive"
		}
		return attachSkipUnknown, "core-health-transport-error"
	}
	defer resp.Body.Close()
	switch {
	case resp.StatusCode == http.StatusUnauthorized || resp.StatusCode == http.StatusForbidden:
		return attachSkipMismatch, fmt.Sprintf("core-health-http-%d", resp.StatusCode)
	case resp.StatusCode == http.StatusTooManyRequests:
		return attachSkipUnknown, "core-health-rate-limited"
	case resp.StatusCode >= 500 && resp.StatusCode < 600:
		return attachSkipUnknown, fmt.Sprintf("core-health-http-%d", resp.StatusCode)
	case resp.StatusCode != http.StatusOK:
		return attachSkipUnknown, fmt.Sprintf("core-health-http-%d", resp.StatusCode)
	}
	const coreHealthMaxBodyBytes = 64 << 10
	body, err := io.ReadAll(io.LimitReader(resp.Body, coreHealthMaxBodyBytes))
	if err != nil {
		return attachSkipUnknown, "core-health-body-read-error"
	}
	trimmed := strings.TrimSpace(string(body))
	if trimmed == "" {
		return attachSkipUnknown, "core-health-empty-body"
	}
	var payload struct {
		Status string `json:"status"`
	}
	if json.Unmarshal([]byte(trimmed), &payload) != nil {
		return attachSkipUnknown, "core-health-invalid-json"
	}
	statusVal := strings.TrimSpace(payload.Status)
	if strings.EqualFold(statusVal, "error") {
		return attachSkipMismatch, "core-health-error-status"
	}
	if statusVal != "OK" {
		return attachSkipUnknown, "core-health-unexpected-status"
	}
	return attachSkipMatch, ""
}

// readAttachStateStrict distinguishes:
//   - missing/empty file or corrupt JSON syntax -> (nil, nil) so the caller
//     treats it as having no reusable state and self-heals on the next valid
//     attach (under the cross-process attach lock);
//   - non-NotExist filesystem I/O errors (permission/transient) -> (nil, err)
//     so the caller preserves the existing bridge as unknown/skipped.
func readAttachStateStrict(dataDir string) (map[string]any, error) {
	if dataDir == "" {
		return nil, nil
	}
	data, err := os.ReadFile(filepath.Join(dataDir, "attach-state.json"))
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return nil, nil
		}
		return nil, err
	}
	if strings.TrimSpace(string(data)) == "" {
		return nil, nil
	}
	var value map[string]any
	if err := json.Unmarshal(data, &value); err != nil {
		return nil, nil
	}
	return value, nil
}

func readRuntimeRecordStrict(dataDir string) (CoreRuntimeRecord, bool, error) {
	if dataDir == "" {
		return CoreRuntimeRecord{}, false, nil
	}
	raw, err := os.ReadFile(filepath.Join(dataDir, "runtime.json"))
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return CoreRuntimeRecord{}, false, nil
		}
		return CoreRuntimeRecord{}, false, err
	}
	var rec CoreRuntimeRecord
	if err := json.Unmarshal(raw, &rec); err != nil {
		return CoreRuntimeRecord{}, true, err
	}
	rec.URL = strings.TrimRight(strings.TrimSpace(rec.URL), "/")
	rec.PairingToken = strings.TrimSpace(rec.PairingToken)
	rec.Version = strings.TrimSpace(rec.Version)
	return rec, true, nil
}

func runtimeFileMatchesOptionsStrictly(dataDir string, recordedCore int, options AttachOptions) (bool, CoreRuntimeRecord, bool, error) {
	rec, exists, err := readRuntimeRecordStrict(dataDir)
	if err != nil {
		return false, CoreRuntimeRecord{}, exists, err
	}
	if !exists {
		return recordedCore == os.Getpid() && options.DataDir == "", CoreRuntimeRecord{}, false, nil
	}
	if rec.PID != recordedCore {
		return false, rec, true, nil
	}
	optURL := strings.TrimRight(strings.TrimSpace(options.CoreURL), "/")
	optToken := strings.TrimSpace(options.PairingToken)
	optVer := strings.TrimSpace(options.CoreVersion)
	if rec.URL == "" || rec.PairingToken == "" || rec.Version == "" || optURL == "" || optToken == "" || optVer == "" {
		return false, rec, true, nil
	}
	match := rec.URL == optURL && rec.PairingToken == optToken && rec.Version == optVer
	return match, rec, true, nil
}

func verifyLiveCoreForSkipWithOptions(ctx context.Context, recordedCore int, options AttachOptions) (attachSkipVerdict, string) {
	if ctx == nil {
		ctx = context.Background()
	}
	strictMatch, rec, exists, readErr := runtimeFileMatchesOptionsStrictly(options.DataDir, recordedCore, options)
	if readErr != nil {
		return attachSkipUnknown, "runtime-read-error"
	}
	if options.VerifiedCorePID > 0 && options.VerifiedCorePID == recordedCore && !options.VerifiedCoreAt.IsZero() {
		age := time.Since(options.VerifiedCoreAt)
		expectedID := CoreRuntimeIdentity(recordedCore, options.CoreURL, options.PairingToken, options.CoreVersion)
		if options.VerifiedCoreIdentity != "" && options.VerifiedCoreIdentity == expectedID &&
			age >= -time.Second && age <= verifiedCoreReuseTTL &&
			isStrictLoopbackHTTPURL(options.CoreURL) &&
			len(strings.TrimSpace(options.PairingToken)) >= AttachTokenMinLength &&
			strictMatch {
			return attachSkipMatch, ""
		}
	}
	probeURL := strings.TrimRight(strings.TrimSpace(options.CoreURL), "/")
	probeToken := strings.TrimSpace(options.PairingToken)
	// When runtime.json on disk carries a complete credentialed runtime record
	// with a different URL or pairing token than the caller's options (identity
	// drift), probe the LATEST runtime record instead of sending stale
	// credentials to the old URL.
	if exists && rec.PID == recordedCore && rec.URL != "" && rec.PairingToken != "" {
		drifted := rec.URL != probeURL || rec.PairingToken != probeToken
		if drifted {
			if !isStrictLoopbackHTTPURL(rec.URL) || len(rec.PairingToken) < AttachTokenMinLength {
				return attachSkipUnknown, "runtime-identity-drifted"
			}
			probeURL = rec.URL
			probeToken = rec.PairingToken
		}
	}
	return verifyLiveCoreForSkipVerdict(ctx, recordedCore, probeURL, probeToken)
}

func attachStateMatchesLiveCoreVerdict(ctx context.Context, dataDir string, state map[string]any, key string, options AttachOptions) (attachSkipVerdict, string) {
	if dataDir == "" || state == nil || state["status"] != "installed" || key == "" || state["attachKey"] != key {
		return attachSkipMismatch, "attach-state-mismatch"
	}
	recordedCore, ok := attachStatePID(state["corePid"])
	if !ok {
		return attachSkipMismatch, "missing-recorded-core-pid"
	}
	runtimePID, err := readCoreRuntimePID(dataDir)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			if recordedCore != os.Getpid() {
				return attachSkipMismatch, "runtime-missing"
			}
		} else {
			return attachSkipUnknown, "runtime-read-error"
		}
	} else if recordedCore != runtimePID {
		return attachSkipMismatch, "core-pid-changed"
	}
	return verifyLiveCoreForSkipWithOptions(ctx, recordedCore, options)
}

func attachStateMatchesLiveCore(ctx context.Context, dataDir string, state map[string]any, key string, options AttachOptions) bool {
	verdict, _ := attachStateMatchesLiveCoreVerdict(ctx, dataDir, state, key, options)
	return verdict == attachSkipMatch
}

type darwinCDPDeadlineRefresher interface {
	RefreshDeadline(ctx context.Context, timeout time.Duration) error
}

func refreshDarwinCDPDeadline(ctx context.Context, cdp darwinCDPSession, budget time.Duration) error {
	refresher, ok := cdp.(darwinCDPDeadlineRefresher)
	if !ok {
		return nil
	}
	effective := budget
	if deadline, hasDeadline := ctx.Deadline(); hasDeadline {
		remaining := time.Until(deadline)
		if remaining <= 0 {
			return context.DeadlineExceeded
		}
		if remaining < effective {
			effective = remaining
		}
	}
	refreshCtx, cancel := context.WithTimeout(ctx, 2*time.Second)
	defer cancel()
	return refresher.RefreshDeadline(refreshCtx, effective)
}

const darwinBridgeProbeExpression = `(()=>{const s=globalThis.__ekdNative;if(!s)return{present:false,cleaned:false,listening:false,hasReady:false,ready:false,hasChannels:false};const hasReady=Object.prototype.hasOwnProperty.call(s,'ready');const channels=s.channels&&typeof s.channels.size==='number'?s.channels.size:0;return{present:true,cleaned:!!s.cleaned,listening:!!s.server?.listening,hasReady,ready:hasReady?s.ready===true:false,hasChannels:channels>0};})()`

type darwinBridgeProbeResult int

const (
	darwinBridgeProbeUnknown darwinBridgeProbeResult = iota
	darwinBridgeProbeIntact
	darwinBridgeProbeAbsentOrBroken
)

func classifyDarwinBridgeProbe(raw json.RawMessage) darwinBridgeProbeResult {
	var status struct {
		Present     bool `json:"present"`
		Cleaned     bool `json:"cleaned"`
		Listening   bool `json:"listening"`
		HasReady    bool `json:"hasReady"`
		Ready       bool `json:"ready"`
		HasChannels bool `json:"hasChannels"`
	}
	if json.Unmarshal(raw, &status) != nil {
		return darwinBridgeProbeUnknown
	}
	if !status.Present || status.Cleaned || !status.Listening {
		return darwinBridgeProbeAbsentOrBroken
	}
	// v0.2.34 and older healthy bridges have no `ready` property: treat them as
	// compatible-intact rather than broken so an upgrade timeout never tears down
	// or quarantines a healthy bundle over a legacy bridge.
	if !status.HasReady {
		return darwinBridgeProbeIntact
	}
	if status.Ready && status.HasChannels {
		return darwinBridgeProbeIntact
	}
	// New bridge explicitly not ready yet (or window closed/re-binding): unknown,
	// never allowed to trigger hot-update quarantine or proactive teardown.
	return darwinBridgeProbeUnknown
}

// probeDarwinBridgeState uses an independent short-lived context so a timed-out
// outer evalCtx does not prevent confirming whether the CDP session is alive and
// whether the host bridge is intact (with v0.2.34 legacy bridge compatibility).
func probeDarwinBridgeState(cdp darwinCDPSession) darwinBridgeProbeResult {
	probeCtx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	raw, err := cdp.Evaluate(probeCtx, darwinBridgeProbeExpression)
	if err != nil {
		return darwinBridgeProbeUnknown
	}
	return classifyDarwinBridgeProbe(raw)
}

func isBootstrapBundleFaultError(err error) bool {
	if err == nil {
		return false
	}
	msg := err.Error()
	return strings.Contains(msg, "[ekd-stage:renderer-install]") ||
		strings.Contains(msg, "[ekd-stage:bundle-load]")
}

type darwinCDPSession interface {
	Evaluate(ctx context.Context, expression string) (json.RawMessage, error)
	Close(ctx context.Context) error
}

type darwinAttachDeps struct {
	checkFuse     func(framework string) error
	verifyProcess func(ctx context.Context, info ProcessInfo) error
	attachCDP     func(ctx context.Context, pid int) (darwinCDPSession, error)
}

func attachNativeDarwin(ctx context.Context, options AttachOptions) (*AttachResult, error) {
	if options.CoreURL == "" || len(options.PairingToken) < AttachTokenMinLength {
		return nil, errors.New("缺少增强核心地址或配对凭据")
	}
	info, err := resolveHost(ctx, options)
	if err != nil {
		return nil, err
	}
	return attachDarwinHost(ctx, info, options, darwinAttachDeps{
		checkFuse:     CheckInspectorFuse,
		verifyProcess: VerifyLiveProcess,
		attachCDP: func(attachCtx context.Context, pid int) (darwinCDPSession, error) {
			return Attach(attachCtx, pid)
		},
	})
}

func attachDarwinHost(ctx context.Context, info ProcessInfo, options AttachOptions, deps darwinAttachDeps) (result *AttachResult, retErr error) {
	gate, err := acquireHostAttachLock(ctx, options.DataDir)
	if err != nil {
		return nil, err
	}
	if gate != nil {
		defer gate.Close()
	}
	var prevInstalled map[string]any
	if options.DataDir != "" {
		defer func() {
			result, retErr = commitAttachOutcomeWithPreviousUnlocked(options.DataDir, prevInstalled, result, retErr)
		}()
	}
	checkFuse := deps.checkFuse
	if checkFuse == nil {
		checkFuse = CheckInspectorFuse
	}
	if err := checkFuse(kimiFrameworkFor(info.Executable)); err != nil {
		return nil, err
	}
	verifyProcess := deps.verifyProcess
	if verifyProcess == nil {
		verifyProcess = VerifyLiveProcess
	}
	if err := verifyProcess(ctx, info); err != nil {
		return nil, err
	}
	resolved, err := ResolveHostUIAssets(options.DataDir, options.CoreVersion, DefaultHostUIKeys())
	if err != nil {
		return nil, err
	}
	key := darwinAttachKeyWithHash(info, options, resolved.BundleHash)
	if options.SkipCurrent {
		state, stateErr := readAttachStateStrict(options.DataDir)
		if stateErr != nil {
			return &AttachResult{
				Status:        "skipped",
				HostPID:       info.PID,
				Daily:         options.Profile == "",
				Platform:      "darwin",
				SkipReason:    "attach-state-read-error",
				stateRecorded: true,
			}, nil
		}
		verdict, reason := attachStateMatchesLiveCoreVerdict(ctx, options.DataDir, state, key, options)
		switch verdict {
		case attachSkipMatch:
			return nil, nil
		case attachSkipUnknown:
			return &AttachResult{
				Status:        "skipped",
				HostPID:       info.PID,
				Daily:         options.Profile == "",
				Platform:      "darwin",
				SkipReason:    reason,
				stateRecorded: true,
			}, nil
		}
	}
	prevInstalled = readInstalledAttachState(options.DataDir)
	if invalidateErr := invalidateInstalledAttachBeforeInjectUnlocked(options.DataDir); invalidateErr != nil {
		return nil, markAttachPersistFailed(fmt.Errorf("无法更新接入状态文件，已中止接入以免破坏现有增强桥：%w", invalidateErr))
	}
	attachCtx, cancel := context.WithTimeout(ctx, 75*time.Second)
	defer cancel()
	attachCDP := deps.attachCDP
	if attachCDP == nil {
		attachCDP = func(c context.Context, pid int) (darwinCDPSession, error) {
			return Attach(c, pid)
		}
	}
	cdp, err := attachCDP(attachCtx, info.PID)
	if err != nil {
		return nil, err
	}
	return runDarwinCDPAttachWithAssets(attachCtx, cdp, info, options, key, prevInstalled, &resolved)
}

func runDarwinCDPAttach(attachCtx context.Context, cdp darwinCDPSession, info ProcessInfo, options AttachOptions, key string) (result *AttachResult, retErr error) {
	return runDarwinCDPAttachWithAssets(attachCtx, cdp, info, options, key, nil, nil)
}

type darwinBridgeState int

const (
	darwinBridgeUntouched darwinBridgeState = iota
	darwinBridgeEvalUnknown
	darwinBridgeTornDown
)

func runDarwinCDPAttachWithAssets(attachCtx context.Context, cdp darwinCDPSession, info ProcessInfo, options AttachOptions, key string, prevInstalled map[string]any, preResolved *HostUIAssets) (result *AttachResult, retErr error) {
	pid := info.PID
	succeeded := false
	bridgeState := darwinBridgeUntouched
	defer func() {
		closeCtx, closeCancel := context.WithTimeout(context.Background(), darwinBootstrapFuse+6*time.Second)
		defer closeCancel()
		if !succeeded && bridgeState == darwinBridgeTornDown {
			_, _ = cdp.Evaluate(closeCtx, `(async()=>{if(globalThis.__ekdNative?.cleanup){await globalThis.__ekdNative.cleanup();return true;}return false;})()`)
		}
		// A failed detach leaves 9229 listening on the client. That is a
		// debugging endpoint nobody asked to keep, so it is reported instead of
		// swallowed: the result must not claim success while the port is open.
		if closeErr := cdp.Close(closeCtx); closeErr != nil {
			result = nil
			retErr = errors.Join(retErr, fmt.Errorf("未能确认关闭宿主临时调试端口，请正常退出并重新打开 Kimi Code：%w", closeErr))
		}
		if retErr != nil && bridgeState != darwinBridgeUntouched {
			retErr = markBridgeTornDown(retErr)
		}
		if retErr != nil || (succeeded && result != nil) {
			result, retErr = commitAttachOutcomeWithPreviousUnlocked(options.DataDir, prevInstalled, result, retErr)
		}
	}()
	raw, err := cdp.Evaluate(attachCtx, `(()=>{const req=typeof require==='function'?require:process.mainModule.require.bind(process.mainModule);return{pid:process.pid,type:process.type,appVersion:req('electron').app.getVersion(),electron:process.versions.electron}})()`)
	if err != nil {
		return nil, err
	}
	var identity HostIdentity
	if err = json.Unmarshal(raw, &identity); err != nil {
		return nil, err
	}
	if identity.PID != pid {
		return nil, errors.New("宿主进程身份在附着时发生变化")
	}
	realAppVersion := strings.TrimSpace(identity.AppVersion)
	if options.Profile != "" && strings.TrimSpace(options.AppVersionOverride) != "" {
		identity.AppVersion = strings.TrimSpace(options.AppVersionOverride)
	}
	contract, err := identity.Contract()
	if err != nil {
		return nil, err
	}
	var capabilities map[string]bool
	domDeadline := time.Now().Add(darwinDOMWaitBudget)
	var mountedAt time.Time
	for {
		domRaw, domErr := cdp.Evaluate(attachCtx, `(async()=>{const req=typeof require==='function'?require:process.mainModule.require.bind(process.mainModule);const{webContents}=req('electron');const isMain=u=>{if(typeof u!=='string'||!u.startsWith('app://renderer/'))return false;if(/screenshot|browser-overlay|browser-control/.test(u))return false;const p=u.slice('app://renderer/'.length).split(/[?#]/)[0];return p===''||p==='index.html'||!p.endsWith('.html');};const wc=webContents.getAllWebContents().find(item=>!item.isDestroyed()&&isMain(item.getURL()));if(!wc)throw new Error('隔离主窗口未找到');return wc.executeJavaScript("(()=>({appMounted:!!(document.querySelector('#app')&&document.querySelector('#app').childElementCount>0),ptShell:!!document.querySelector('.pt-shell'),ptBody:!!document.querySelector('.pt-body'),sideColumn:!!document.querySelector('.side .col'),sideFooter:!!document.querySelector('.side-footer'),chat:!!document.querySelector('.chat'),composer:!!document.querySelector('.composer'),sideChat:[...document.querySelectorAll('button.sit-link')].some(button=>button.textContent.trim()==='侧边聊天')}))()")})()`)
		missing := ""
		if domErr == nil {
			if json.Unmarshal(domRaw, &capabilities) == nil {
				missing = missingNativeCapability(capabilities)
				if capabilities["appMounted"] && mountedAt.IsZero() {
					mountedAt = time.Now()
				}
				mountedElapsed := time.Duration(0)
				if !mountedAt.IsZero() {
					mountedElapsed = time.Since(mountedAt)
				}
				if domReadyForNativeAttach(capabilities, mountedElapsed) {
					break
				}
			}
		}
		if time.Now().After(domDeadline) {
			if domErr != nil {
				return nil, domErr
			}
			if capabilities["appMounted"] {
				break
			}
			return nil, fmt.Errorf("宿主 DOM 契约缺少 %s，增强保持停用", missing)
		}
		select {
		case <-attachCtx.Done():
			return nil, attachCtx.Err()
		case <-time.After(100 * time.Millisecond):
		}
	}
	var resolved HostUIAssets
	if preResolved != nil {
		resolved = *preResolved
	} else {
		var resErr error
		resolved, resErr = ResolveHostUIAssets(options.DataDir, options.CoreVersion, DefaultHostUIKeys())
		if resErr != nil {
			return nil, resErr
		}
	}
	tryEval := func(evalCtx context.Context, assets HostUIAssets) (AttachResult, bool, error) {
		config, cfgErr := bootstrapConfig(options, realAppVersion, contract.AppVersion, contract.Electron, assets)
		if cfgErr != nil {
			return AttachResult{}, false, cfgErr
		}
		encoded, encErr := json.Marshal(config)
		if encErr != nil {
			return AttachResult{}, false, encErr
		}
		// Re-arm the host-side inspector fuse right before bootstrap runs using
		// attachCtx's remaining budget (bounded by darwinBootstrapFuse = 24s), so
		// hot-update's 20s eval budget and bootstrap's 12s renderer timeout always
		// fire BEFORE the inspector fuse self-closes.
		if refreshErr := refreshDarwinCDPDeadline(attachCtx, cdp, darwinBootstrapFuse); refreshErr != nil {
			return AttachResult{}, false, fmt.Errorf("续期临时调试端口超时失败：%w", refreshErr)
		}
		evalRaw, evalErr := cdp.Evaluate(evalCtx, "("+bootstrapSource+")("+string(encoded)+")")
		if evalErr != nil {
			if isCDPNotSent(evalErr) {
				return AttachResult{}, false, evalErr
			}
			if errors.Is(evalErr, ErrCDPDisconnected) || errors.Is(evalErr, context.DeadlineExceeded) || errors.Is(evalErr, context.Canceled) {
				if errors.Is(evalErr, ErrCDPDisconnected) || errors.Is(evalErr, context.Canceled) {
					bridgeState = darwinBridgeEvalUnknown
					return AttachResult{}, false, evalErr
				}
				// Eval deadline expired: probe with an independent short context to
				// distinguish (1) intact ready/legacy bridge, (2) dead/unresponsive
				// or half-ready CDP (unknown), and (3) responsive CDP where a hanging
				// hot-update bundle left no active bridge.
				switch probeDarwinBridgeState(cdp) {
				case darwinBridgeProbeIntact:
					return AttachResult{}, false, evalErr
				case darwinBridgeProbeAbsentOrBroken:
					if assets.Source == "hot-update" {
						bridgeState = darwinBridgeTornDown
						return AttachResult{}, true, evalErr
					}
					bridgeState = darwinBridgeEvalUnknown
					return AttachResult{}, false, evalErr
				default:
					bridgeState = darwinBridgeEvalUnknown
					return AttachResult{}, false, evalErr
				}
			}
			if isBootstrapBundleFaultError(evalErr) {
				bridgeState = darwinBridgeTornDown
				return AttachResult{}, true, evalErr
			}
			// For hot-update bundles, host-side window close, pairing failure,
			// cleanup error, or untagged main-process JS errors must never blame
			// or quarantine the external Host UI bundle. For embedded attaches,
			// clean up any partially installed bridge on failure.
			if assets.Source == "hot-update" {
				bridgeState = darwinBridgeEvalUnknown
				return AttachResult{}, false, evalErr
			}
			bridgeState = darwinBridgeTornDown
			return AttachResult{}, false, evalErr
		}
		bridgeState = darwinBridgeTornDown
		var out AttachResult
		if unmarshalErr := json.Unmarshal(evalRaw, &out); unmarshalErr != nil {
			return AttachResult{}, true, unmarshalErr
		}
		if out.Status != "installed" || out.Transport != "main-loopback-rpc" || out.Protocol != 1 {
			return AttachResult{}, true, errors.New("宿主没有确认正式 RPC 已挂载")
		}
		return out, false, nil
	}
	firstCtx, firstCancel := hostUIEvalContext(attachCtx, resolved.Source == "hot-update")
	attached, bundleFault, err := tryEval(firstCtx, resolved)
	firstCancel()
	if err != nil && bundleFault && bridgeState == darwinBridgeTornDown && resolved.Source == "hot-update" && !isHostUIApplyReattach(attachCtx) && !errors.Is(attachCtx.Err(), context.Canceled) {
		retryCtx, retryCancel := hostUIFallbackContext(attachCtx)
		cleanupCtx, cleanupCancel := context.WithTimeout(retryCtx, 3*time.Second)
		_, _ = cdp.Evaluate(cleanupCtx, `(async()=>{if(globalThis.__ekdNative?.cleanup){await globalThis.__ekdNative.cleanup();return true;}return false;})()`)
		cleanupCancel()
		quarantineReason := "外部 host-ui 资源包注入宿主失败，已隔离并回退内嵌版本：" + err.Error()
		if quarantineErr := QuarantineFailedHostUIBundle(options.DataDir, resolved.ContentDigest, quarantineReason); quarantineErr != nil {
			quarantineReason = errors.Join(errors.New(quarantineReason), fmt.Errorf("隔离失败的外部界面包失败：%w", quarantineErr)).Error()
		}
		if embedded, embErr := resolveEmbeddedHostUIAssets(quarantineReason); embErr == nil {
			if retryAttached, _, retryErr := tryEval(retryCtx, embedded); retryErr == nil {
				resolved = embedded
				key = darwinAttachKeyWithHash(info, options, resolved.BundleHash)
				attached = retryAttached
				err = nil
			} else {
				err = errors.Join(err, fmt.Errorf("回退内嵌界面包重试仍失败：%w", retryErr))
			}
		} else {
			err = errors.Join(err, fmt.Errorf("隔离外部界面包后加载内嵌版本失败：%w", embErr))
		}
		retryCancel()
	}
	if err != nil {
		return nil, err
	}
	attached.AppVersion = contract.AppVersion
	attached.Electron = contract.Electron
	attached.Verified = contract.Verified
	attached.VersionNote = HostVersionNote(contract.AppVersion, contract.Electron)
	attached.HostPID = pid
	attached.DOMRevision = contract.DOMRevision
	attached.Daily = options.Profile == ""
	attached.Platform = "darwin"
	attached.bundleHash = resolved.BundleHash
	attached.attachKey = key
	if attached.attachKey == "" {
		attached.attachKey = darwinAttachKeyWithHash(info, options, resolved.BundleHash)
	}
	attached.hostStarted = info.Started
	succeeded = true
	return &attached, nil
}

func darwinAttachKey(info ProcessInfo, options AttachOptions) string {
	return darwinAttachKeyWithHash(info, options, injectBundleHashFor(options.DataDir, options.CoreVersion))
}

func darwinAttachKeyWithHash(info ProcessInfo, options AttachOptions, bundleHash string) string {
	appOverride := ""
	if options.Profile != "" {
		appOverride = strings.TrimSpace(options.AppVersionOverride)
	}
	identity := fmt.Sprintf(
		"%d\x00%d\x00%s\x00%s\x00%s\x00%s\x00%s\x00%s\x00%s",
		info.PID,
		info.UID,
		info.Started,
		info.Executable,
		options.CoreURL,
		options.PairingToken,
		options.CoreVersion,
		appOverride,
		bundleHash,
	)
	return fmt.Sprintf("%x", sha256.Sum256([]byte(identity)))
}

// DiscoverHost reports the running instance without attaching to it, so the
// settings surface can show the current state and offer the consent prompt.
func DiscoverHost(ctx context.Context, profile string) (map[string]any, error) {
	return DiscoverHostWithDataDir(ctx, profile, "")
}

// DiscoverHostWithDataDir discovers the running host using optional dataDir
// context (required on Windows to correlate launcher-owned debug ports).
func DiscoverHostWithDataDir(ctx context.Context, profile, dataDir string) (map[string]any, error) {
	return discoverHostPlatform(ctx, profile, dataDir)
}

func discoverHostDarwin(ctx context.Context, profile string) (map[string]any, error) {
	pid, err := FindMainPID(ctx, profile)
	if err != nil {
		return map[string]any{"running": false, "reason": err.Error()}, nil
	}
	info, err := ProcessIdentity(ctx, pid)
	if err != nil {
		return map[string]any{"running": false, "reason": err.Error()}, nil
	}
	command, _ := CommandLine(ctx, pid)
	debug := IsDebugInstance(command)
	fuse := "ready"
	if err := CheckInspectorFuse(kimiFrameworkFor(info.Executable)); err != nil {
		if errors.Is(err, ErrInspectorDisabled) {
			fuse = "signal-disabled"
		} else {
			fuse = "unknown-layout"
		}
	}
	inspectorBusy := inspectorOpen(ctx)
	return map[string]any{
		"running":         true,
		"pid":             pid,
		"profile":         profile,
		"isolated":        profile != "",
		"debugInstance":   debug,
		"dailyInstance":   profile == "",
		"fuse":            fuse,
		"inspectorBusy":   inspectorBusy,
		"consentRequired": profile == "",
	}, nil
}
