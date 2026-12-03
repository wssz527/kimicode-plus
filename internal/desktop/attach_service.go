package desktop

import (
	"context"
	"errors"
	"runtime"
	"time"
)

func ManagedUpdateExecutable(dataDir string) string {
	if runtime.GOOS == "darwin" && managedCoreRegistered(dataDir) {
		return managedCoreExecutable(dataDir)
	}
	return ""
}

// AttachConfig carries the core and host identities for native integration.
type AttachConfig struct {
	DataDir      string
	KimiHome     string
	Profile      string
	CoreURL      string
	PairingToken string
	CoreVersion  string
	Executable   string
}

// UseAttach records where the agent should report and which host it targets.
func (s *NativeService) UseAttach(config AttachConfig) {
	s.mu.Lock()
	s.attach = config
	s.mu.Unlock()
}

func (s *NativeService) isSafe() bool {
	return s.safe != nil && s.safe()
}

func (s *NativeService) attachConfig() AttachConfig {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.attach
}

// attachStatus reports the discovery result, the agent state and the last run
// outcome in one object so the settings surface needs a single request.
func (s *NativeService) attachStatus(ctx context.Context) map[string]any {
	config := s.attachConfig()
	host := map[string]any{"running": false, "reason": "未配置 Kimi Code 数据目录，无法发现宿主"}
	if !hostPlatformSupported {
		// Discovery itself depends on platform host tools, so an unsupported
		// platform reports the support boundary instead of pretending a probe ran.
		host = map[string]any{"running": false, "reason": ErrUnsupportedPlatform.Error()}
	} else if config.KimiHome != "" || hostPlatformName == "windows" {
		if discovered, err := DiscoverHostWithDataDir(ctx, config.Profile, config.DataDir); err == nil {
			host = discovered
		} else {
			host = map[string]any{"running": false, "reason": err.Error()}
		}
	}
	if s.isSafe() {
		host["canReopen"] = false
	}
	agent := autoAttachStatusPlatform(config.DataDir)
	payload := map[string]any{
		"host":           host,
		"agent":          agent,
		"platform":       hostPlatformName,
		"autoAttachKind": hostAutoAttachKind,
	}
	if state := ReadAttachState(config.DataDir); state != nil {
		payload["last"] = state
	}
	// The agent cannot be offered when the core does not know its own binary or
	// the pairing details a background run needs. It is also never offered on a
	// platform whose host runtime has not been verified.
	payload["available"] = hostPlatformSupported && config.Executable != "" && (hostPlatformName == "windows" || (config.CoreURL != "" && len(config.PairingToken) >= 32))
	if !payload["available"].(bool) {
		payload["unavailableReason"] = "后台接入需要在带核心地址和配对凭据的增强核心中启用"
		if !hostPlatformSupported {
			payload["unavailableReason"] = ErrUnsupportedPlatform.Error()
		}
	}
	return payload
}

// enableAttach installs the platform login tasks after explicit consent.
func (s *NativeService) enableAttach(ctx context.Context, input map[string]any) (map[string]any, error) {
	if !hostPlatformSupported {
		return nil, ErrUnsupportedPlatform
	}
	config := s.attachConfig()
	if config.Executable == "" || (hostPlatformName != "windows" && (config.CoreURL == "" || len(config.PairingToken) < AttachTokenMinLength)) {
		return nil, errors.New("后台接入需要核心地址和配对凭据，请从完整的增强核心中启用")
	}
	allowDaily, _ := input["allowDailyInstance"].(bool)
	// A daily instance requires its own explicit confirmation; auto-attach alone
	// is not consent to change the interface the user is currently working in.
	if config.Profile == "" && !allowDaily {
		return nil, ErrConsentRequired
	}
	state, err := enableAutoAttachPlatform(config, allowDaily)
	if err != nil {
		return nil, err
	}
	return map[string]any{"agent": state}, nil
}

func (s *NativeService) disableAttach() (map[string]any, error) {
	state, err := disableAutoAttachPlatform(s.attachConfig().DataDir)
	if err != nil {
		return nil, err
	}
	return map[string]any{"agent": state}, nil
}

// ReattachHostUISync synchronously re-attaches a running installed host after a
// host-ui hot-update commit or rollback, returning any attach error so
// HostUIManager.Apply can roll back automatically before discarding the previous
// known-good bundle. When no host is currently running or installed, it returns
// nil so the new bundle is picked up on the next launch.
func (s *NativeService) ReattachHostUISync(ctx context.Context) error {
	if !hostPlatformSupported || s.isSafe() {
		return nil
	}
	config := s.attachConfig()
	if config.DataDir == "" || config.CoreURL == "" || len(config.PairingToken) < AttachTokenMinLength {
		return nil
	}
	isRollback := isHostUIRollbackReattach(ctx)
	state := ReadAttachState(config.DataDir)
	allowDaily := config.Profile == ""
	if isRollback {
		s.reattachMu.Lock()
		hasRecorded := s.lastReattachDailySet
		recordedDaily := s.lastReattachDaily
		s.reattachMu.Unlock()
		if state == nil && !hasRecorded {
			return nil
		}
		if daily, ok := state["daily"].(bool); ok {
			allowDaily = daily
		} else if hasRecorded {
			allowDaily = recordedDaily
		}
	} else {
		if state == nil || state["status"] != "installed" {
			return nil
		}
		if daily, ok := state["daily"].(bool); ok {
			allowDaily = daily
		}
		s.reattachMu.Lock()
		s.lastReattachDaily = allowDaily
		s.lastReattachDailySet = true
		s.reattachMu.Unlock()
	}

	// Detach from caller HTTP cancellation (old bridge closes connections while
	// swapping in the new bridge), while still honoring NativeService shutdown.
	opCtx, opCancel := context.WithTimeout(context.WithoutCancel(ctx), 45*time.Second)
	var stopShutdown func() bool
	if s.ctx != nil {
		stopShutdown = context.AfterFunc(s.ctx, opCancel)
	}
	defer func() {
		if stopShutdown != nil {
			stopShutdown()
		}
		opCancel()
	}()

	s.reattachMu.Lock()
	attachFn := s.reattachFn
	s.reattachMu.Unlock()
	if attachFn == nil {
		discovered, err := DiscoverHostWithDataDir(opCtx, config.Profile, config.DataDir)
		if err != nil {
			return nil
		}
		if running, _ := discovered["running"].(bool); !running {
			return nil
		}
		attachFn = AttachOnce
	}

	s.attachOpMu.Lock()
	attachCtx, cancel := context.WithTimeout(opCtx, 40*time.Second)
	res, attachErr := attachFn(attachCtx, AttachOptions{
		Profile:            config.Profile,
		CoreURL:            config.CoreURL,
		PairingToken:       config.PairingToken,
		DataDir:            config.DataDir,
		CoreVersion:        config.CoreVersion,
		AllowDailyInstance: allowDaily,
		SkipCurrent:        !isRollback,
	})
	cancel()
	s.attachOpMu.Unlock()

	if attachErr == nil && res != nil && res.Status != "" && res.Status != "installed" && res.Status != "skipped" && res.Status != "current" {
		attachErr = errors.New("宿主重新接入状态异常：" + res.Status)
	}
	if attachErr != nil && s.bus != nil {
		s.bus.Publish("host-ui", map[string]any{
			"type":          "host-ui.reattach-failed",
			"reattachError": attachErr.Error(),
		})
	}
	return attachErr
}

// TriggerHostUIReattach asynchronously re-attaches an already-installed host
// after an external host-ui bundle is activated or reset. Because the attach
// key incorporates injectBundleHashFor(dataDir, coreVersion), SkipCurrent=true
// re-injects automatically when the active bundle changed and is a no-op if
// no host is running.
func (s *NativeService) TriggerHostUIReattach(ctx context.Context) {
	if !hostPlatformSupported || s.isSafe() {
		return
	}
	config := s.attachConfig()
	if config.DataDir == "" || config.CoreURL == "" || len(config.PairingToken) < AttachTokenMinLength {
		return
	}
	state := ReadAttachState(config.DataDir)
	if state == nil || state["status"] != "installed" {
		return
	}
	allowDaily := config.Profile == ""
	if daily, ok := state["daily"].(bool); ok {
		allowDaily = daily
	}
	s.reattachMu.Lock()
	s.reattachPending = true
	if s.reattachRunning {
		s.reattachMu.Unlock()
		return
	}
	s.reattachRunning = true
	s.reattachMu.Unlock()

	go func() {
		for {
			s.reattachMu.Lock()
			if !s.reattachPending {
				s.reattachRunning = false
				s.reattachMu.Unlock()
				return
			}
			s.reattachPending = false
			attachFn := s.reattachFn
			if attachFn == nil {
				attachFn = AttachOnce
			}
			s.reattachMu.Unlock()

			s.attachOpMu.Lock()
			attachCtx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
			_, attachErr := attachFn(attachCtx, AttachOptions{
				Profile:            config.Profile,
				CoreURL:            config.CoreURL,
				PairingToken:       config.PairingToken,
				DataDir:            config.DataDir,
				CoreVersion:        config.CoreVersion,
				AllowDailyInstance: allowDaily,
				SkipCurrent:        true,
			})
			cancel()
			s.attachOpMu.Unlock()

			if s.hostUI != nil {
				s.hostUI.SetReattachError(attachErr)
			}
			if attachErr != nil && s.bus != nil {
				s.bus.Publish("host-ui", map[string]any{
					"type":          "host-ui.reattach-failed",
					"reattachError": attachErr.Error(),
				})
			}
		}
	}()
}

// HostPlatformName reports the compiled native attach target ("darwin", "windows", or "other").
func HostPlatformName() string {
	return hostPlatformName
}

// AutoAttachStatus reports the current platform login and attach state.
func AutoAttachStatus(dataDir string) LaunchAgentState {
	return autoAttachStatusPlatform(dataDir)
}

// EnableAutoAttach installs the platform auto-attach mechanism.
func EnableAutoAttach(config LaunchAgentConfig) (LaunchAgentState, error) {
	return enableAutoAttachPlatform(AttachConfig{
		DataDir:    config.DataDir,
		KimiHome:   config.KimiHome,
		Profile:    config.Profile,
		Executable: config.Executable,
	}, config.AllowDailyInstance)
}

// DisableAutoAttach removes the platform login tasks and restores older launcher shortcuts when present.
func DisableAutoAttach(dataDir string) (LaunchAgentState, error) {
	return disableAutoAttachPlatform(dataDir)
}
