package desktop

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"path/filepath"
	"strings"
	"time"

	"enhancedkimi/internal/storage"
)

type IdleKeepAliveSettings struct {
	Enabled                bool `json:"enabled"`
	PinnedOnly             bool `json:"pinnedOnly"`
	DefaultCount           int  `json:"defaultCount"`
	MinQuotaPercent        int  `json:"minQuotaPercent"`
	AutoMinContextTokens   int  `json:"autoMinContextTokens"`
	AutoMaxCount           int  `json:"autoMaxCount"`
	AutoMaxDurationMinutes int  `json:"autoMaxDurationMinutes"`
	AutoMaxSessions        int  `json:"autoMaxSessions"`
	AutoAllowWallet        bool `json:"autoAllowWallet"`
}

// KeepAliveSettings preserves the serialized shape used by older automation clients.
type KeepAliveSettings struct {
	Enabled bool `json:"enabled"`
	Minutes int  `json:"minutes"`
}

// CompactionSettings configures idle auto-compaction. When idle keepalive is active
// for a session, compaction waits until keepalive finishes before taking over.
type CompactionSettings struct {
	Enabled          bool `json:"enabled"`
	IdleMinutes      int  `json:"idleMinutes"`
	ContextThreshold int  `json:"contextThreshold"`
	WarmOnly         bool `json:"warmOnly"`
	PinnedOnly       bool `json:"pinnedOnly"`
}

type RecoveryEntry struct {
	ID              string `json:"id"`
	Kind            string `json:"kind"`
	Title           string `json:"title"`
	Status          string `json:"status"`
	NextAt          string `json:"nextAt,omitempty"`
	Note            string `json:"note,omitempty"`
	TurnID          string `json:"turnId,omitempty"`
	ContextRevision string `json:"contextRevision,omitempty"`
	DetectedAt      string `json:"detectedAt,omitempty"`
}

type RateLimitAttribution struct {
	Provider         string `json:"provider,omitempty"`
	ProviderType     string `json:"providerType,omitempty"`
	BillingPrincipal string `json:"billingPrincipal,omitempty"`
	FailedTurnID     string `json:"failedTurnId,omitempty"`
	FailureClass     string `json:"failureClass,omitempty"`
	RetryAfter       string `json:"retryAfter,omitempty"`
}

type RateLimitedSession struct {
	SessionID       string                `json:"sessionId"`
	Title           string                `json:"title,omitempty"`
	TurnID          string                `json:"turnId,omitempty"`
	ContextRevision string                `json:"contextRevision,omitempty"`
	DetectedAt      string                `json:"detectedAt,omitempty"`
	Status          string                `json:"status"`
	Note            string                `json:"note,omitempty"`
	Attribution     *RateLimitAttribution `json:"attribution,omitempty"`
}

type RecoverySettings struct {
	Enabled             bool                 `json:"enabled"`
	IntervalSeconds     int                  `json:"intervalSeconds"`
	Entries             []RecoveryEntry      `json:"entries"`
	RateLimitedSessions []RateLimitedSession `json:"rateLimitedSessions,omitempty"`
}

type AutomationSettings struct {
	KeepAlive     KeepAliveSettings     `json:"keepAlive"`
	IdleKeepAlive IdleKeepAliveSettings `json:"idleKeepAlive"`
	Compaction    CompactionSettings    `json:"compaction"`
	Recovery      RecoverySettings      `json:"recovery"`
}

func defaultIdleKeepAliveSettings() IdleKeepAliveSettings {
	return IdleKeepAliveSettings{
		Enabled:                false,
		DefaultCount:           2,
		MinQuotaPercent:        10,
		AutoMinContextTokens:   80_000,
		AutoMaxCount:           2,
		AutoMaxDurationMinutes: 60,
		AutoMaxSessions:        1,
		AutoAllowWallet:        false,
	}
}

func defaultAutomationSettings() AutomationSettings {
	return AutomationSettings{
		KeepAlive:     KeepAliveSettings{Enabled: false, Minutes: 25},
		IdleKeepAlive: defaultIdleKeepAliveSettings(),
		Compaction:    CompactionSettings{Enabled: false, IdleMinutes: 25, ContextThreshold: 60},
		Recovery:      RecoverySettings{Enabled: false, IntervalSeconds: 60, Entries: []RecoveryEntry{}},
	}
}

func (s *NativeService) automationSettings(ctx context.Context) (AutomationSettings, error) {
	settings := defaultAutomationSettings()
	settings.IdleKeepAlive.PinnedOnly = true
	settings.Compaction.WarmOnly = true
	settings.Compaction.PinnedOnly = true
	var raw string
	err := s.db.QueryRowContext(ctx, `SELECT data FROM native_state WHERE key='automation'`).Scan(&raw)
	if errors.Is(err, sql.ErrNoRows) {
		return settings, nil
	}
	if err != nil {
		return settings, err
	}
	if err = json.Unmarshal([]byte(raw), &settings); err != nil {
		return settings, errors.New("自动化设置无法读取，请重新保存")
	}
	if settings.Recovery.Entries == nil {
		settings.Recovery.Entries = []RecoveryEntry{}
	}
	settings.KeepAlive.Enabled = false
	return settings, validateAutomationSettings(settings)
}

const (
	idleKeepAliveMinCount            = 1
	idleKeepAliveMaxCount            = 20
	idleKeepAliveAutoMinContextFloor = 80_000
	idleKeepAliveAutoMinContextCap   = 2_000_000
	idleKeepAliveAutoMaxCountCap     = 2
	idleKeepAliveAutoMaxDurationCap  = 60
	idleKeepAliveAutoMaxSessionsCap  = 2
)

func validateAutomationSettings(settings AutomationSettings) error {
	if settings.IdleKeepAlive.DefaultCount < idleKeepAliveMinCount || settings.IdleKeepAlive.DefaultCount > idleKeepAliveMaxCount {
		return errors.New("默认保活次数须为 1–20 次")
	}
	if settings.IdleKeepAlive.MinQuotaPercent < 0 || settings.IdleKeepAlive.MinQuotaPercent > 100 {
		return errors.New("额度停止阈值须为 0–100%")
	}
	if settings.IdleKeepAlive.AutoMinContextTokens < idleKeepAliveAutoMinContextFloor || settings.IdleKeepAlive.AutoMinContextTokens > idleKeepAliveAutoMinContextCap {
		return errors.New("自动保活上下文门槛须为 80000–2000000 Token")
	}
	if settings.IdleKeepAlive.AutoMaxCount < 1 || settings.IdleKeepAlive.AutoMaxCount > idleKeepAliveAutoMaxCountCap {
		return errors.New("自动保活单轮次数上限须为 1–2 次")
	}
	if settings.IdleKeepAlive.AutoMaxDurationMinutes < 1 || settings.IdleKeepAlive.AutoMaxDurationMinutes > idleKeepAliveAutoMaxDurationCap {
		return errors.New("自动保活最长时长须为 1–60 分钟")
	}
	if settings.IdleKeepAlive.AutoMaxSessions < 1 || settings.IdleKeepAlive.AutoMaxSessions > idleKeepAliveAutoMaxSessionsCap {
		return errors.New("同时自动保活会话数上限须为 1–2 个")
	}
	if settings.IdleKeepAlive.AutoAllowWallet {
		return errors.New("受限自动保活不允许自动授权额外钱包额度")
	}
	if settings.Compaction.IdleMinutes < 5 || settings.Compaction.IdleMinutes > 1440 {
		return errors.New("空闲阈值须为 5–1440 分钟")
	}
	if settings.Compaction.ContextThreshold < 1 || settings.Compaction.ContextThreshold > 100 {
		return errors.New("上下文阈值须为 1–100%")
	}
	if settings.Recovery.IntervalSeconds < 15 || settings.Recovery.IntervalSeconds > 3600 {
		return errors.New("额度检测间隔须为 15–3600 秒")
	}
	return nil
}

func (s *NativeService) storeAutomationSettings(ctx context.Context, settings AutomationSettings) error {
	if err := validateAutomationSettings(settings); err != nil {
		return err
	}
	if settings.Recovery.Entries == nil {
		settings.Recovery.Entries = []RecoveryEntry{}
	}
	settings.Recovery.RateLimitedSessions = nil
	settings.KeepAlive.Enabled = false
	data, err := json.Marshal(settings)
	if err != nil {
		return err
	}
	_, err = s.db.ExecContext(ctx, `INSERT INTO native_state(key,data) VALUES('automation',?) ON CONFLICT(key) DO UPDATE SET data=excluded.data`, string(data))
	return err
}

func (s *NativeService) publishAutomationSettings(settings AutomationSettings) {
	settings.Recovery = s.enrichRecoverySettings(settings.Recovery)
	s.bus.Publish("automation", settings)
	s.bus.Publish("recovery", settings.Recovery)
}

func (s *NativeService) saveAutomationSettings(ctx context.Context, payload json.RawMessage) (AutomationSettings, error) {
	s.automationMu.Lock()
	settings, err := s.automationSettings(ctx)
	if err != nil {
		settings = defaultAutomationSettings()
	}
	var rawMap map[string]json.RawMessage
	if err := json.Unmarshal(payload, &rawMap); err != nil || rawMap == nil {
		s.automationMu.Unlock()
		return settings, errors.New("自动化设置格式无效")
	}
	if raw, ok := rawMap["keepAlive"]; ok {
		if err := json.Unmarshal(raw, &settings.KeepAlive); err != nil {
			s.automationMu.Unlock()
			return settings, errors.New("自动化设置 keepAlive 格式无效")
		}
	}
	if raw, ok := rawMap["idleKeepAlive"]; ok {
		if err := json.Unmarshal(raw, &settings.IdleKeepAlive); err != nil {
			s.automationMu.Unlock()
			return settings, errors.New("自动化设置 idleKeepAlive 格式无效")
		}
	}
	if raw, ok := rawMap["compaction"]; ok {
		if err := json.Unmarshal(raw, &settings.Compaction); err != nil {
			s.automationMu.Unlock()
			return settings, errors.New("自动化设置 compaction 格式无效")
		}
	}
	if raw, ok := rawMap["recovery"]; ok {
		// Clients may only adjust recovery policy knobs here; recovery.entries is
		// exclusively maintained by watch/unwatch and the recovery ticker so a
		// stale snapshot from another tab can never resurrect or drop watched items.
		var patch struct {
			Enabled         *bool `json:"enabled"`
			IntervalSeconds *int  `json:"intervalSeconds"`
		}
		if err := json.Unmarshal(raw, &patch); err != nil {
			s.automationMu.Unlock()
			return settings, errors.New("自动化设置 recovery 格式无效")
		}
		if patch.Enabled != nil {
			settings.Recovery.Enabled = *patch.Enabled
		}
		if patch.IntervalSeconds != nil {
			settings.Recovery.IntervalSeconds = *patch.IntervalSeconds
		}
		for index := range settings.Recovery.Entries {
			if settings.Recovery.Enabled {
				if settings.Recovery.Entries[index].NextAt == "" {
					settings.Recovery.Entries[index].NextAt = time.Now().UTC().Add(time.Duration(settings.Recovery.IntervalSeconds) * time.Second).Format(time.RFC3339)
				}
			} else {
				settings.Recovery.Entries[index].NextAt = ""
			}
		}
	}
	settings.KeepAlive.Enabled = false
	if err := s.storeAutomationSettings(ctx, settings); err != nil {
		s.automationMu.Unlock()
		return settings, err
	}
	s.automationMu.Unlock()
	s.wakeAutomation()
	s.publishAutomationSettings(settings)
	return settings, nil
}

func (s *NativeService) setRecovery(ctx context.Context, payload json.RawMessage) (RecoverySettings, error) {
	s.automationMu.Lock()
	settings, err := s.automationSettings(ctx)
	if err != nil {
		s.automationMu.Unlock()
		return settings.Recovery, err
	}
	var input struct {
		Enabled         *bool `json:"enabled"`
		IntervalSeconds *int  `json:"intervalSeconds"`
	}
	if err = json.Unmarshal(payload, &input); err != nil {
		s.automationMu.Unlock()
		return settings.Recovery, errors.New("额度恢复设置格式无效")
	}
	if input.Enabled != nil {
		settings.Recovery.Enabled = *input.Enabled
	}
	if input.IntervalSeconds != nil {
		settings.Recovery.IntervalSeconds = *input.IntervalSeconds
	}
	for index := range settings.Recovery.Entries {
		if settings.Recovery.Enabled {
			if settings.Recovery.Entries[index].NextAt == "" {
				settings.Recovery.Entries[index].NextAt = time.Now().UTC().Add(time.Duration(settings.Recovery.IntervalSeconds) * time.Second).Format(time.RFC3339)
			}
		} else {
			settings.Recovery.Entries[index].NextAt = ""
		}
	}
	if err = s.storeAutomationSettings(ctx, settings); err != nil {
		s.automationMu.Unlock()
		return settings.Recovery, err
	}
	s.automationMu.Unlock()
	s.wakeAutomation()
	s.publishAutomationSettings(settings)
	return settings.Recovery, nil
}

type automationIntent struct {
	ID              string
	Kind            string
	HostID          string
	SessionID       string
	ModelID         string
	ContextRevision string
	State           string
	CreatedAt       time.Time
	UpdatedAt       time.Time
	Result          string
	GuardJSON       string
}

type PrincipalBinding struct {
	UserID            string `json:"userId"`
	WorkspaceID       string `json:"workspaceId,omitempty"`
	ProviderID        string `json:"providerId"`
	BaseURL           string `json:"baseUrl"`
	ConfigScopeID     string `json:"configScopeId"`
	CredentialVersion string `json:"credentialVersion,omitempty"`
	BindingEpoch      uint64 `json:"bindingEpoch"`
}

func normalizeBindingBaseURL(raw string) string {
	return strings.TrimRight(strings.TrimSpace(raw), "/")
}

func principalKey(userID, workspaceID string) string {
	u := strings.TrimSpace(userID)
	w := strings.TrimSpace(workspaceID)
	if u == "" && w == "" {
		return "local:default"
	}
	return u + "::" + w
}

func SameBillingPrincipal(a, b PrincipalBinding) bool {
	return strings.TrimSpace(a.UserID) == strings.TrimSpace(b.UserID) &&
		strings.TrimSpace(a.WorkspaceID) == strings.TrimSpace(b.WorkspaceID) &&
		strings.TrimSpace(a.ProviderID) == strings.TrimSpace(b.ProviderID) &&
		normalizeBindingBaseURL(a.BaseURL) == normalizeBindingBaseURL(b.BaseURL)
}

func SameExecutionBinding(a, b PrincipalBinding) bool {
	return SameBillingPrincipal(a, b) &&
		strings.TrimSpace(a.ConfigScopeID) != "" &&
		strings.TrimSpace(a.ConfigScopeID) == strings.TrimSpace(b.ConfigScopeID) &&
		a.BindingEpoch != 0 &&
		a.BindingEpoch == b.BindingEpoch
}

type persistedBindingScopeState struct {
	BindingEpoch uint64           `json:"bindingEpoch"`
	Principal    PrincipalBinding `json:"principal"`
	UpdatedAt    string           `json:"updatedAt,omitempty"`
}

type automationIntentGuard struct {
	Principal        PrincipalBinding `json:"principal"`
	LeaseID          string           `json:"leaseId,omitempty"`
	ExpectedTurnID   string           `json:"expectedTurnId,omitempty"`
	ForkAnchorTurnID string           `json:"forkAnchorTurnId,omitempty"`
	ExpectedRevision string           `json:"expectedRevision,omitempty"`
	ProviderID       string           `json:"providerId,omitempty"`
	FailureClass     string           `json:"failureClass,omitempty"`
	AllowWallet      bool             `json:"allowWallet,omitempty"`
	OriginKind       string           `json:"originKind,omitempty"`
}

type automationIntentUsage struct {
	InputOther         int64    `json:"inputOther,omitempty"`
	InputCacheRead     int64    `json:"inputCacheRead,omitempty"`
	InputCacheCreation int64    `json:"inputCacheCreation,omitempty"`
	Output             int64    `json:"output,omitempty"`
	Coverage           *float64 `json:"coverage,omitempty"`
	Model              string   `json:"model,omitempty"`
	LateReconciled     bool     `json:"lateReconciled,omitempty"`
}

type automationIntentReceipt struct {
	ForkProbe            bool                   `json:"forkProbe,omitempty"`
	ProbeSessionID       string                 `json:"probeSessionId,omitempty"`
	LeaseID              string                 `json:"leaseId,omitempty"`
	Origin               string                 `json:"origin,omitempty"`
	UserMessageID        string                 `json:"userMessageId,omitempty"`
	TurnID               string                 `json:"turnId,omitempty"`
	State                string                 `json:"state,omitempty"`
	Note                 string                 `json:"note,omitempty"`
	Usage                *automationIntentUsage `json:"usage,omitempty"`
	Anomaly              bool                   `json:"anomaly,omitempty"`
	AnomalyReason        string                 `json:"anomalyReason,omitempty"`
	AttributionCertainty string                 `json:"attributionCertainty,omitempty"`
	UpdatedAt            string                 `json:"updatedAt,omitempty"`
}

func parseAutomationIntentReceipt(raw string) (automationIntentReceipt, bool) {
	trimmed := strings.TrimSpace(raw)
	if strings.HasPrefix(trimmed, "{") {
		var parsed automationIntentReceipt
		if json.Unmarshal([]byte(trimmed), &parsed) == nil {
			return parsed, true
		}
	}
	return automationIntentReceipt{Note: raw}, false
}

func mergeAutomationReceipt(existingRaw string, patch automationIntentReceipt) string {
	merged, _ := parseAutomationIntentReceipt(existingRaw)
	merged.ForkProbe = merged.ForkProbe || patch.ForkProbe
	if patch.ProbeSessionID != "" {
		merged.ProbeSessionID = patch.ProbeSessionID
	}
	if patch.LeaseID != "" {
		merged.LeaseID = patch.LeaseID
	}
	if patch.Origin != "" {
		merged.Origin = patch.Origin
	}
	if patch.UserMessageID != "" {
		merged.UserMessageID = patch.UserMessageID
	}
	if patch.TurnID != "" {
		merged.TurnID = patch.TurnID
	}
	if patch.State != "" {
		merged.State = patch.State
	}
	if patch.Note != "" {
		merged.Note = patch.Note
	}
	if patch.Usage != nil {
		merged.Usage = patch.Usage
	}
	if patch.Anomaly {
		merged.Anomaly = true
	}
	if patch.AnomalyReason != "" {
		merged.AnomalyReason = patch.AnomalyReason
	}
	if patch.AttributionCertainty != "" {
		merged.AttributionCertainty = patch.AttributionCertainty
	}
	if patch.UpdatedAt != "" {
		merged.UpdatedAt = patch.UpdatedAt
	}
	encoded, err := json.Marshal(merged)
	if err != nil {
		return existingRaw
	}
	return string(encoded)
}

func canonicalScopePath(raw string) string {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" || trimmed == "." {
		return "default"
	}
	if resolved, err := filepath.EvalSymlinks(trimmed); err == nil {
		return filepath.Clean(resolved)
	}
	if abs, err := filepath.Abs(trimmed); err == nil {
		return filepath.Clean(abs)
	}
	return filepath.Clean(trimmed)
}

func (s *NativeService) configScopeID() string {
	home := ""
	if s.kap != nil {
		home = strings.TrimSpace(s.kap.Home())
	}
	attach := s.attachConfig()
	if home == "" {
		home = strings.TrimSpace(attach.KimiHome)
	}
	scope := canonicalScopePath(home)
	if profile := strings.TrimSpace(attach.Profile); profile != "" && profile != "default" {
		scope += "::" + profile
	}
	return scope
}

func bindingScopeStateKey(scopeID string) string {
	return "binding_scope:" + scopeID
}

func (s *NativeService) loadBindingScopeState(ctx context.Context, scopeID string) (persistedBindingScopeState, bool, error) {
	if s.db == nil {
		return persistedBindingScopeState{}, false, nil
	}
	var raw string
	err := s.db.QueryRowContext(ctx, `SELECT data FROM native_state WHERE key=?`, bindingScopeStateKey(scopeID)).Scan(&raw)
	if errors.Is(err, sql.ErrNoRows) {
		return persistedBindingScopeState{}, false, nil
	}
	if err != nil {
		return persistedBindingScopeState{}, false, err
	}
	var state persistedBindingScopeState
	if err := json.Unmarshal([]byte(raw), &state); err != nil {
		return persistedBindingScopeState{}, false, err
	}
	return state, true, nil
}

func (s *NativeService) observeBindingEpoch(ctx context.Context, principal PrincipalBinding) (PrincipalBinding, bool, error) {
	scopeID := strings.TrimSpace(principal.ConfigScopeID)
	if scopeID == "" {
		scopeID = s.configScopeID()
		principal.ConfigScopeID = scopeID
	}
	if s.db == nil {
		if principal.BindingEpoch == 0 {
			principal.BindingEpoch = 1
		}
		return principal, false, nil
	}
	// Fast read-only check: skip the SQLite write transaction when the stored binding is unchanged.
	if existing, ok, loadErr := s.loadBindingScopeState(ctx, scopeID); loadErr == nil && ok && existing.BindingEpoch > 0 {
		if SameBillingPrincipal(existing.Principal, principal) &&
			existing.Principal.CredentialVersion == principal.CredentialVersion &&
			existing.Principal.WorkspaceID == principal.WorkspaceID {
			principal.BindingEpoch = existing.BindingEpoch
			return principal, false, nil
		}
	}
	var bumped bool
	err := storage.Transaction(ctx, s.db, func(tx *sql.Tx) error {
		var raw string
		key := bindingScopeStateKey(scopeID)
		err := tx.QueryRowContext(ctx, `SELECT data FROM native_state WHERE key=?`, key).Scan(&raw)
		if errors.Is(err, sql.ErrNoRows) {
			principal.BindingEpoch = 1
			state := persistedBindingScopeState{
				BindingEpoch: 1,
				Principal:    principal,
				UpdatedAt:    storage.SortableTime(time.Now().UTC()),
			}
			encoded, encErr := json.Marshal(state)
			if encErr != nil {
				return encErr
			}
			_, execErr := tx.ExecContext(ctx, `INSERT INTO native_state(key,data) VALUES(?,?)`, key, string(encoded))
			return execErr
		}
		if err != nil {
			return err
		}
		var state persistedBindingScopeState
		if json.Unmarshal([]byte(raw), &state) != nil || state.BindingEpoch == 0 {
			state = persistedBindingScopeState{BindingEpoch: 1, Principal: principal}
		}
		if state.Principal.UserID != "" || principal.UserID != "" || state.Principal.ProviderID != "" || principal.ProviderID != "" {
			if !SameBillingPrincipal(state.Principal, principal) {
				state.BindingEpoch++
				bumped = true
			}
		}
		principal.BindingEpoch = state.BindingEpoch
		state.Principal = principal
		state.UpdatedAt = storage.SortableTime(time.Now().UTC())
		encoded, encErr := json.Marshal(state)
		if encErr != nil {
			return encErr
		}
		_, execErr := tx.ExecContext(ctx, `INSERT INTO native_state(key,data) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET data=excluded.data`, key, string(encoded))
		return execErr
	})
	if err != nil {
		return principal, false, err
	}
	return principal, bumped, nil
}

func (s *NativeService) bumpBindingEpoch(ctx context.Context, principal PrincipalBinding) (PrincipalBinding, error) {
	scopeID := strings.TrimSpace(principal.ConfigScopeID)
	if scopeID == "" {
		scopeID = s.configScopeID()
		principal.ConfigScopeID = scopeID
	}
	if s.db == nil {
		principal.BindingEpoch++
		return principal, nil
	}
	err := storage.Transaction(ctx, s.db, func(tx *sql.Tx) error {
		key := bindingScopeStateKey(scopeID)
		var epoch uint64
		var raw string
		if err := tx.QueryRowContext(ctx, `SELECT data FROM native_state WHERE key=?`, key).Scan(&raw); err == nil {
			var prev persistedBindingScopeState
			if json.Unmarshal([]byte(raw), &prev) == nil {
				epoch = prev.BindingEpoch
			}
		}
		epoch++
		principal.BindingEpoch = epoch
		state := persistedBindingScopeState{
			BindingEpoch: epoch,
			Principal:    principal,
			UpdatedAt:    storage.SortableTime(time.Now().UTC()),
		}
		encoded, encErr := json.Marshal(state)
		if encErr != nil {
			return encErr
		}
		_, execErr := tx.ExecContext(ctx, `INSERT INTO native_state(key,data) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET data=excluded.data`, key, string(encoded))
		return execErr
	})
	return principal, err
}

func (s *NativeService) resolveLivePrincipalBinding(ctx context.Context) (PrincipalBinding, bool, error) {
	scopeID := s.configScopeID()
	binding := PrincipalBinding{
		ConfigScopeID: scopeID,
	}
	oauthKey, _, baseURL, exists, cfgErr := s.readManagedProviderConfig(ctx)
	if cfgErr != nil {
		return binding, false, cfgErr
	}
	if exists {
		binding.ProviderID = defaultManagedProviderID
		binding.BaseURL = normalizeBindingBaseURL(baseURL)
		_ = oauthKey
	}
	profile, status, msg := s.readOfficialUserInfo(ctx)
	if profile != nil {
		binding.UserID = strings.TrimSpace(profile.UserID)
		binding.WorkspaceID = strings.TrimSpace(profile.WorkspaceID)
		if row, rowErr := s.loadAccountRowByUserID(ctx, binding.UserID); rowErr == nil {
			binding.CredentialVersion = row.CredentialVersion
			if binding.BaseURL == "" {
				binding.BaseURL = normalizeBindingBaseURL(row.BaseURL)
			}
		}
	} else if status == http.StatusUnauthorized || status == http.StatusForbidden {
		return binding, false, &NativeError{Code: "AUTH_REJECTED", Status: status, Message: firstNonEmpty(msg, "当前登录已失效")}
	}
	updated, _, err := s.observeBindingEpoch(ctx, binding)
	if err != nil {
		return updated, false, err
	}
	return updated, profile != nil && exists, nil
}
