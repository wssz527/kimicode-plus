package desktop

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"os"
	"strings"
	"time"

	"enhancedkimi/internal/config"
	"enhancedkimi/internal/extbridge"
)

// AttachExtBridge creates and attaches an extbridge.Manager backed by this
// NativeService's KAP/offline model catalog and multi-protocol chat forwarder.
func (s *NativeService) AttachExtBridge(stateDir string) *extbridge.Manager {
	mgr := extbridge.NewManager(extbridge.Options{
		Profile:  extbridge.KimiCodeProfile(),
		StateDir: stateDir,
		ListModels: func(ctx context.Context) []extbridge.GatewayModel {
			return s.extBridgeModels(ctx)
		},
		ChatHandler: func(w http.ResponseWriter, r *http.Request, modelID string) {
			s.serveExtBridgeChat(w, r, modelID)
		},
		OnModelsSynced: func() {
			s.publishExtBridgeEvent(context.Background())
		},
	})
	s.UseExtBridge(mgr)
	return mgr
}

// UseExtBridge attaches a pre-configured extbridge.Manager (used by tests and server wiring).
func (s *NativeService) UseExtBridge(mgr *extbridge.Manager) {
	s.extBridgeMu.Lock()
	s.extBridge = mgr
	s.extBridgeMu.Unlock()
}

func (s *NativeService) extBridgeManager() *extbridge.Manager {
	s.extBridgeMu.Lock()
	defer s.extBridgeMu.Unlock()
	return s.extBridge
}

func (s *NativeService) readExtBridgeConfig(ctx context.Context) extbridge.Config {
	cfg := extbridge.DefaultConfig()
	if s == nil || s.db == nil {
		return cfg
	}
	var raw string
	err := s.db.QueryRowContext(ctx, `SELECT config_json FROM extbridge_settings WHERE id = 1`).Scan(&raw)
	if err != nil {
		if !errors.Is(err, sql.ErrNoRows) {
			return cfg
		}
		return cfg
	}
	if err := json.Unmarshal([]byte(raw), &cfg); err != nil {
		return extbridge.DefaultConfig()
	}
	return extbridge.NormalizeConfig(cfg)
}

func (s *NativeService) writeExtBridgeConfig(ctx context.Context, cfg extbridge.Config) error {
	if s == nil || s.db == nil {
		return nil
	}
	cfg = extbridge.NormalizeConfig(cfg)
	raw, err := json.Marshal(cfg)
	if err != nil {
		return err
	}
	now := time.Now().UTC().Format(time.RFC3339Nano)
	_, err = s.db.ExecContext(ctx, `
		INSERT INTO extbridge_settings(id, config_json, updated_at)
		VALUES(1, ?, ?)
		ON CONFLICT(id) DO UPDATE SET config_json = excluded.config_json, updated_at = excluded.updated_at
	`, string(raw), now)
	return err
}

// ExtBridgeSyncOnStartup starts the extbridge listener and performs silent OS
// PAC sync (never stealing from KimiWork +) only when the persisted config is
// enabled, the browser-ext plugin is enabled, and core is not in Safe Mode.
func (s *NativeService) ExtBridgeSyncOnStartup(ctx context.Context, pluginEnabled bool) {
	s.extBridgeEditMu.Lock()
	defer s.extBridgeEditMu.Unlock()
	mgr := s.extBridgeManager()
	if mgr == nil || !pluginEnabled || s.isSafe() {
		return
	}
	if ctx == nil {
		ctx = context.Background()
	}
	cfg := s.readExtBridgeConfig(ctx)
	if !cfg.Enabled {
		return
	}
	if err := mgr.Configure(cfg); err != nil {
		return
	}
	mgr.SyncSilentSystemProxy(ctx)
}

// ExtBridgeStopForPlugin stops the relay when kimicode-plus.browser-ext is
// disabled or uninstalled. It restores OS PAC if live OS PAC belongs to
// KimiCode+ (never touching sibling KimiWork +) and resets persisted enabled=false.
func (s *NativeService) ExtBridgeStopForPlugin(ctx context.Context, deleteData bool) error {
	return s.stopExtBridge(ctx, deleteData, false)
}

// A fault revokes consent without opening a background authorization dialog.
func (s *NativeService) ExtBridgeFault(ctx context.Context) error {
	return s.stopExtBridge(ctx, false, true)
}

func (s *NativeService) stopExtBridge(ctx context.Context, deleteData, silentOnly bool) error {
	s.extBridgeEditMu.Lock()
	defer s.extBridgeEditMu.Unlock()
	if ctx == nil {
		ctx = context.Background()
	}
	var cleanupErr, writeErr error
	cfg := s.readExtBridgeConfig(ctx)
	// An installed module alone does not own a system proxy. In particular,
	// never start a privileged restore when this profile has not opted in.
	if mgr := s.extBridgeManager(); mgr != nil {
		if cfg.Enabled && cfg.AutoSystemProxy {
			cleanupErr = mgr.StopAndRestoreIfSelf(ctx, silentOnly)
		} else {
			stopped := cfg
			stopped.Enabled = false
			cleanupErr = mgr.Configure(stopped)
		}
	}
	if deleteData && s.db != nil && cleanupErr == nil {
		_, writeErr = s.db.ExecContext(ctx, "DELETE FROM extbridge_settings WHERE id = 1")
	} else if cfg.Enabled {
		cfg.Enabled = false
		writeErr = s.writeExtBridgeConfig(ctx, cfg)
	}
	s.publishExtBridgeEvent(ctx)
	return errors.Join(cleanupErr, writeErr)
}

// ExtBridgePauseForSafeMode stops the live relay when Safe Mode turns on while
// preserving persisted preferences for when Safe Mode is turned off.
func (s *NativeService) ExtBridgePauseForSafeMode(ctx context.Context) {
	s.extBridgeEditMu.Lock()
	defer s.extBridgeEditMu.Unlock()
	if ctx == nil {
		ctx = context.Background()
	}
	if mgr := s.extBridgeManager(); mgr != nil {
		mgr.StopAndRestoreIfSelf(ctx, true)
	}
	s.publishExtBridgeEvent(ctx)
}

// ExtBridgeResumeFromSafeMode restarts the relay and silently re-syncs OS PAC
// (on silent platforms only) when Safe Mode turns off and the browser-ext
// plugin is enabled.
func (s *NativeService) ExtBridgeResumeFromSafeMode(ctx context.Context, pluginEnabled bool) {
	if ctx == nil {
		ctx = context.Background()
	}
	s.ExtBridgeSyncOnStartup(ctx, pluginEnabled)
	s.publishExtBridgeEvent(ctx)
}

func (s *NativeService) extBridgeListenPort() int {
	mgr := s.extBridgeManager()
	if mgr == nil {
		return 0
	}
	return mgr.ListenPort()
}

func (s *NativeService) closeExtBridge() {
	s.extBridgeEditMu.Lock()
	defer s.extBridgeEditMu.Unlock()
	s.extBridgeMu.Lock()
	mgr := s.extBridge
	tr := s.extBridgeDefaultTransport
	s.extBridgeMu.Unlock()
	if mgr != nil {
		_ = mgr.Close()
	}
	if tr != nil {
		tr.CloseIdleConnections()
	}
}

func (s *NativeService) publishExtBridgeEvent(ctx context.Context) {
	if s == nil || s.bus == nil {
		return
	}
	s.bus.Publish("extbridge", map[string]any{
		"at": time.Now().UTC().Format(time.RFC3339Nano),
	})
}

// ExtBridgeState builds the full UI state snapshot for the browser-ext plugin.
func (s *NativeService) ExtBridgeState(ctx context.Context) map[string]any {
	cfg := s.readExtBridgeConfig(ctx)
	models := s.extBridgeModels(ctx)
	recommended := recommendedExtBridgeModelID(models)

	var runtimeStatus extbridge.Status
	if mgr := s.extBridgeManager(); mgr != nil {
		checkCtx, cancel := context.WithTimeout(ctx, 3*time.Second)
		runtimeStatus = mgr.Status(checkCtx)
		cancel()
	} else {
		runtimeStatus = extbridge.Status{
			Running:    false,
			Port:       cfg.Port,
			TargetHost: extbridge.TargetHost,
		}
	}

	var activeTarget any
	if cfg.TargetModelID != "" {
		found := false
		for _, m := range models {
			if m.ID == cfg.TargetModelID {
				activeTarget = map[string]any{
					"id":            m.ID,
					"displayName":   m.DisplayName,
					"providerLabel": m.ProviderLabel,
					"protocol":      m.Protocol,
					"isKimiCode":    m.IsKimiCode,
					"available":     true,
				}
				found = true
				break
			}
		}
		if !found {
			activeTarget = map[string]any{
				"id":          cfg.TargetModelID,
				"displayName": cfg.TargetModelID,
				"available":   false,
			}
		}
	}

	profile := extbridge.KimiCodeProfile()
	if mgr := s.extBridgeManager(); mgr != nil {
		profile = mgr.Profile()
	}
	selectedIDs := cfg.SelectedModelIDs
	if selectedIDs == nil {
		selectedIDs = []string{}
	}
	return map[string]any{
		"appId":                profile.AppID,
		"appName":              profile.AppName,
		"modelPrefix":          profile.ModelPrefix,
		"pacPath":              profile.CanonicalPACPath,
		"enabled":              cfg.Enabled,
		"port":                 cfg.Port,
		"targetModelId":        cfg.TargetModelID,
		"overrideQuickActions": cfg.OverrideQuickActions,
		"overrideOfficial":     cfg.OverrideOfficial,
		"injectModels":         cfg.InjectModels,
		"hideOfficialModels":   cfg.HideOfficialModels,
		"modelSyncMode":        cfg.ModelSyncMode,
		"selectedModelIds":     selectedIDs,
		"autoSystemProxy":      cfg.AutoSystemProxy,
		"recommendedModelId":   recommended,
		"activeTargetModel":    activeTarget,
		"models":               models,
		"runtime":              runtimeStatus,
	}
}

func (s *NativeService) handleExtBridgeAction(ctx context.Context, action string, input map[string]any) (any, error) {
	if action != "extbridge.status" && action != "extbridge.test" {
		s.extBridgeEditMu.Lock()
		defer s.extBridgeEditMu.Unlock()
	}
	if s.isSafe() && action != "extbridge.status" {
		return nil, config.ErrSafeMode
	}
	mgr := s.extBridgeManager()
	if mgr == nil && action != "extbridge.status" {
		return nil, errors.New("ext_bridge_unavailable")
	}

	switch action {
	case "extbridge.status":
		return s.ExtBridgeState(ctx), nil

	case "extbridge.save", "extbridge.takeover":
		return s.editExtBridge(ctx, mgr, input, action == "extbridge.takeover")
	case "extbridge.cert.install":
		cert, err := mgr.InstallCA(ctx)
		s.publishExtBridgeEvent(ctx)
		if err != nil {
			fmt.Fprintf(os.Stderr, "[extbridge] %s failed: %v\n", action, err)
			return nil, errors.New(shortExtBridgeErr(err))
		}
		return map[string]any{"ok": true, "cert": cert, "state": s.ExtBridgeState(ctx)}, nil

	case "extbridge.cert.uninstall":
		cert, err := mgr.UninstallCA(ctx)
		s.publishExtBridgeEvent(ctx)
		if err != nil {
			fmt.Fprintf(os.Stderr, "[extbridge] %s failed: %v\n", action, err)
			return nil, errors.New(shortExtBridgeErr(err))
		}
		return map[string]any{"ok": true, "cert": cert, "state": s.ExtBridgeState(ctx)}, nil

	case "extbridge.sysproxy.apply":
		st, err := mgr.ApplySystemProxy(ctx)
		s.publishExtBridgeEvent(ctx)
		if err != nil {
			fmt.Fprintf(os.Stderr, "[extbridge] %s failed: %v\n", action, err)
			return nil, errors.New(shortExtBridgeErr(err))
		}
		return map[string]any{"ok": true, "systemProxy": st, "state": s.ExtBridgeState(ctx)}, nil

	case "extbridge.sysproxy.restore":
		st, err := mgr.RestoreSystemProxy(ctx)
		s.publishExtBridgeEvent(ctx)
		if err != nil {
			fmt.Fprintf(os.Stderr, "[extbridge] %s failed: %v\n", action, err)
			return nil, errors.New(shortExtBridgeErr(err))
		}
		return map[string]any{"ok": true, "systemProxy": st, "state": s.ExtBridgeState(ctx)}, nil

	case "extbridge.test":
		res := mgr.SelfTest(ctx)
		return map[string]any{"ok": res.OK, "result": res, "state": s.ExtBridgeState(ctx)}, nil

	default:
		return nil, errors.New("未知的浏览器扩展桥接动作")
	}
}

func (s *NativeService) editExtBridge(ctx context.Context, mgr *extbridge.Manager, input map[string]any, takeover bool) (any, error) {
	prev := s.readExtBridgeConfig(ctx)
	next, err := mergeExtBridgeInput(prev, input, takeover, func() []extbridge.GatewayModel { return s.extBridgeModels(ctx) })
	if err != nil {
		return nil, err
	}
	mode := extbridge.SaveSettings
	if takeover {
		mode = extbridge.EnableOrDisable
		if input["allowHandover"] == true {
			mode = extbridge.SwitchOwner
		}
	}
	res, err := mgr.CommitSettings(ctx, next, mode, func() (func() error, error) {
		if err := s.writeExtBridgeConfig(ctx, next); err != nil {
			return nil, err
		}
		return func() error { return s.writeExtBridgeConfig(context.WithoutCancel(ctx), prev) }, nil
	})
	s.publishExtBridgeEvent(ctx)
	if err != nil {
		fmt.Fprintf(os.Stderr, "[extbridge] edit(takeover=%v) failed: %v\n", takeover, err)
		return nil, errors.New(shortExtBridgeErr(err))
	}
	out := map[string]any{"ok": true, "state": s.ExtBridgeState(ctx)}
	if takeover {
		out["takeover"] = res
	}
	return out, nil
}

func mergeExtBridgeInput(prev extbridge.Config, input map[string]any, defaultEnable bool, listModels func() []extbridge.GatewayModel) (extbridge.Config, error) {
	next := prev
	if defaultEnable {
		next.Enabled = true
	}
	if v, ok := input["enabled"].(bool); ok {
		next.Enabled = v
	}
	if rawPort, exists := input["port"]; exists && rawPort != nil {
		port, ok := parseExtBridgePort(rawPort)
		if !ok {
			return prev, errors.New("invalid_ext_bridge_port")
		}
		next.Port = port
	}
	if v, ok := input["autoSystemProxy"].(bool); ok {
		next.AutoSystemProxy = v
	}
	if v, ok := input["overrideQuickActions"].(bool); ok {
		next.OverrideQuickActions = v
	}
	if v, ok := input["overrideOfficial"].(bool); ok {
		next.OverrideOfficial = v
	}
	if v, ok := input["injectModels"].(bool); ok {
		next.InjectModels = v
	}
	if v, ok := input["hideOfficialModels"].(bool); ok {
		next.HideOfficialModels = v
	}
	if rawMode, exists := input["modelSyncMode"]; exists {
		mStr, ok := rawMode.(string)
		if !ok {
			return prev, errors.New("invalid_ext_bridge_settings")
		}
		trimmed := strings.ToLower(strings.TrimSpace(mStr))
		if trimmed != "" && trimmed != extbridge.ModelSyncAll && trimmed != extbridge.ModelSyncSelected {
			return prev, errors.New("invalid_ext_bridge_settings")
		}
		next.ModelSyncMode = trimmed
	}
	if rawSelected, exists := input["selectedModelIds"]; exists {
		switch items := rawSelected.(type) {
		case nil:
			next.SelectedModelIDs = nil
		case []string:
			next.SelectedModelIDs = append([]string(nil), items...)
		case []any:
			out := make([]string, 0, len(items))
			for _, item := range items {
				s, ok := item.(string)
				if !ok {
					return prev, errors.New("invalid_ext_bridge_settings")
				}
				if trimmed := strings.TrimSpace(s); trimmed != "" {
					out = append(out, trimmed)
				}
			}
			next.SelectedModelIDs = out
		default:
			return prev, errors.New("invalid_ext_bridge_settings")
		}
	}
	if rawTarget, exists := input["targetModelId"]; exists {
		tStr, ok := rawTarget.(string)
		if !ok {
			return prev, errors.New("invalid_ext_bridge_settings")
		}
		next.TargetModelID = strings.TrimSpace(tStr)
	}
	if (next.OverrideQuickActions || next.OverrideOfficial) && next.TargetModelID == "" {
		if _, explicit := input["targetModelId"]; !explicit && listModels != nil {
			if rec := recommendedExtBridgeModelID(listModels()); rec != "" {
				next.TargetModelID = rec
			}
		}
	}
	return extbridge.NormalizeConfig(next), nil
}

func parseExtBridgePort(raw any) (int, bool) {
	var port int
	switch v := raw.(type) {
	case int:
		port = v
	case int64:
		port = int(v)
	case float64:
		if v != float64(int(v)) {
			return 0, false
		}
		port = int(v)
	default:
		return 0, false
	}
	if port == 0 {
		return extbridge.KimiCodeProfile().DefaultPort, true
	}
	if port < 1024 || port > 65535 {
		return 0, false
	}
	return port, true
}

func shortExtBridgeErr(err error) string {
	return extbridge.ShortErrCode(err)
}
