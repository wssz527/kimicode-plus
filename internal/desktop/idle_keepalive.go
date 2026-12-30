package desktop

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"time"

	"enhancedkimi/internal/cache"
	"enhancedkimi/internal/quota"
	"enhancedkimi/internal/security"
	"enhancedkimi/internal/storage"
)

const (
	ProviderTypeSubscription = "subscription"
	ProviderTypeOpenPlatform = "open_platform"
	ProviderTypeOther        = "other"

	IdleModeDefault = "default"
	IdleModeOff     = "off"
	IdleModeCount   = "count"

	KeepAliveStateDisabled = "disabled"
	KeepAliveStateActive   = "keeping_alive"
	KeepAliveStateStopped  = "stopped"
)

type ResolvedCachePolicy struct {
	Model           string `json:"model"`
	Provider        string `json:"provider"`
	ProviderType    string `json:"providerType"`
	ProviderLabel   string `json:"providerLabel"`
	WindowMinutes   int    `json:"windowMinutes"`
	IntervalMinutes int    `json:"intervalMinutes"`
	Source          string `json:"source"`
}

type keepAliveLeaseBinding struct {
	Principal             PrincipalBinding `json:"principal"`
	LeaseSource           string           `json:"leaseSource,omitempty"` // "manual" | "auto_bounded" | "pinned_auto"
	ModelID               string           `json:"modelId,omitempty"`
	MaxContextTokens      int64            `json:"maxContextTokens,omitempty"`
	AllowWallet           bool             `json:"allowWallet,omitempty"`
	CreatedAt             string           `json:"createdAt,omitempty"`
	AnchorTurnID          string           `json:"anchorTurnId,omitempty"`
	AnchorAt              string           `json:"anchorAt,omitempty"`
	PendingUserTurnAt     string           `json:"pendingUserTurnAt,omitempty"`
	Pinned                bool             `json:"pinned,omitempty"`
	PinnedDurationMinutes int              `json:"pinnedDurationMinutes,omitempty"`
}

func clampPinnedDurationMinutes(minutes int) int {
	if minutes < 60 {
		return 60
	}
	if minutes > 480 {
		return 480
	}
	return minutes
}

func pinnedKeepAliveMinutes(binding keepAliveLeaseBinding) int {
	if binding.PinnedDurationMinutes <= 0 {
		return 120
	}
	return clampPinnedDurationMinutes(binding.PinnedDurationMinutes)
}

func keepAliveCountForDuration(minutes int) int {
	if minutes < 30 {
		minutes = 30
	}
	if minutes > 480 {
		minutes = 480
	}
	count := (minutes + 24) / 25
	if count < idleKeepAliveMinCount {
		return idleKeepAliveMinCount
	}
	if count > idleKeepAliveMaxCount {
		return idleKeepAliveMaxCount
	}
	return count
}

const (
	keepAliveProbeInputOverhead  int64 = 256
	keepAliveProbeOutputReserve  int64 = 512
	keepAliveContextSafetyMargin int64 = 2048
	keepAliveMaxProbeOutput      int64 = 512
	keepAliveMinCoverage               = 0.50
	keepAliveCompactionHintLimit int64 = 300_000
)

type sessionKeepAliveRecord struct {
	SessionID           string
	Mode                string
	TargetCount         int
	UntilAt             string
	UsedCount           int
	AnchorAt            string
	AnchorSource        string
	LastRequestAt       string
	LastKeepAliveAt     string
	LastKeepAliveTurnID string
	LastPrompt          string
	LastResult          string
	LastNote            string
	StoppedReason       string
	StoppedDetail       string
	RetryAt             string
	SpentTokens         int64
	Misses              int
	LeaseID             string
	BindingJSON         string
}

type SessionKeepAliveView struct {
	SessionID               string              `json:"sessionId"`
	State                   string              `json:"state"`
	Mode                    string              `json:"mode"`
	TargetCount             int                 `json:"targetCount"`
	EffectiveEnabled        bool                `json:"effectiveEnabled"`
	EffectiveLimit          int                 `json:"effectiveLimit"`
	UsedCount               int                 `json:"usedCount"`
	RemainingCount          *int                `json:"remainingCount,omitempty"`
	StatusLabel             string              `json:"statusLabel"`
	StatusTone              string              `json:"statusTone"`
	LastResult              string              `json:"lastResult,omitempty"`
	LastResultLabel         string              `json:"lastResultLabel,omitempty"`
	LastNote                string              `json:"lastNote,omitempty"`
	LastKeepAliveAt         string              `json:"lastKeepAliveAt,omitempty"`
	StoppedReason           string              `json:"stoppedReason,omitempty"`
	StoppedDetail           string              `json:"stoppedDetail,omitempty"`
	EstimatedTokens         int64               `json:"estimatedTokens"`
	BudgetTokens            int64               `json:"budgetTokens"`
	SpentTokens             int64               `json:"spentTokens"`
	Policy                  ResolvedCachePolicy `json:"policy"`
	InFlight                bool                `json:"inFlight"`
	GlobalEnabled           bool                `json:"globalEnabled"`
	GlobalCount             int                 `json:"globalCount"`
	LeaseID                 string              `json:"leaseId,omitempty"`
	UntilAt                 string              `json:"untilAt,omitempty"`
	LeaseSource             string              `json:"leaseSource,omitempty"`
	AnchorSource            string              `json:"anchorSource,omitempty"`
	BindingEpoch            uint64              `json:"bindingEpoch,omitempty"`
	ContextTokens           int64               `json:"contextTokens,omitempty"`
	ContextLimit            *int64              `json:"contextLimit,omitempty"`
	CompactionHintThreshold int64               `json:"compactionHintThreshold,omitempty"`
	SuggestManualCompaction bool                `json:"suggestManualCompaction,omitempty"`
	LastCoverage            *float64            `json:"lastCoverage,omitempty"`
	LastOutputTokens        *int64              `json:"lastOutputTokens,omitempty"`
	Anomaly                 bool                `json:"anomaly,omitempty"`
	WalletStatus            string              `json:"walletStatus,omitempty"`
	Pinned                  bool                `json:"pinned,omitempty"`
	PinnedDurationMinutes   int                 `json:"pinnedDurationMinutes,omitempty"`
}

type idleInFlightState struct {
	Fork          bool
	IntentID      string
	LeaseID       string
	PreLastTurnID string
	UserMessageID string
	TurnID        string
}

func sessionIsArchivedOrDone(session NativeSession) bool {
	if session.Archived || strings.TrimSpace(session.ArchivedAt) != "" {
		return true
	}
	switch strings.ToLower(strings.TrimSpace(session.Status)) {
	case "archived", "done", "completed":
		return true
	}
	return false
}

func goalActiveForIdleKeepAlive(raw json.RawMessage) bool {
	trimmed := strings.TrimSpace(string(raw))
	if trimmed == "" || trimmed == "null" {
		return false
	}
	var goal struct {
		Status string `json:"status"`
	}
	if json.Unmarshal([]byte(trimmed), &goal) != nil {
		return false
	}
	return strings.EqualFold(strings.TrimSpace(goal.Status), "active")
}

func providerLabelForType(kind string) string {
	switch kind {
	case ProviderTypeSubscription:
		return "订阅"
	case ProviderTypeOpenPlatform:
		return "开放平台"
	default:
		return "其他"
	}
}

func providerBaseURL(cfg map[string]any) string {
	for _, key := range []string{"base_url", "baseUrl", "url"} {
		if value, ok := cfg[key].(string); ok && strings.TrimSpace(value) != "" {
			return strings.TrimSpace(value)
		}
	}
	return ""
}

func classifyProvider(providerKey string, providerCfg map[string]any) string {
	key := strings.ToLower(strings.TrimSpace(providerKey))
	baseURL := providerBaseURL(providerCfg)

	if providerCfg != nil {
		if oauth, ok := providerCfg["oauth"]; ok && oauth != nil {
			switch typed := oauth.(type) {
			case string:
				if strings.TrimSpace(typed) != "" {
					return ProviderTypeSubscription
				}
			case map[string]any:
				if len(typed) > 0 {
					return ProviderTypeSubscription
				}
			case bool:
				if typed {
					return ProviderTypeSubscription
				}
			}
		}
		if typ, ok := providerCfg["type"].(string); ok {
			switch strings.ToLower(strings.TrimSpace(typ)) {
			case "kimi", "kimi-code", "managed":
				return ProviderTypeSubscription
			}
		}
	}

	if baseURL != "" {
		if parsed, err := url.Parse(baseURL); err == nil {
			host := strings.ToLower(parsed.Hostname())
			path := strings.ToLower(strings.TrimRight(parsed.Path, "/"))
			if host == "api.kimi.com" && (path == "/coding" || strings.HasPrefix(path, "/coding/")) {
				return ProviderTypeSubscription
			}
			if host == "api.moonshot.cn" || host == "api.moonshot.ai" {
				return ProviderTypeOpenPlatform
			}
		}
	}

	switch key {
	case "kimi-code", "managed:kimi-code", "kimi-for-coding", "managed":
		return ProviderTypeSubscription
	}
	if strings.Contains(key, "api.kimi.com/coding") {
		return ProviderTypeSubscription
	}
	if strings.Contains(key, "api.moonshot.cn") || strings.Contains(key, "api.moonshot.ai") {
		return ProviderTypeOpenPlatform
	}
	return ProviderTypeOther
}

func configuredDefaultModel(cfg map[string]any) string {
	if cfg == nil {
		return ""
	}
	for _, key := range []string{"default_model", "defaultModel"} {
		if value, ok := cfg[key].(string); ok && strings.TrimSpace(value) != "" {
			return strings.TrimSpace(value)
		}
	}
	return ""
}

func configuredModelEntry(cfg map[string]any, modelID string) (map[string]any, string) {
	if cfg == nil || modelID == "" {
		return nil, ""
	}
	models, ok := cfg["models"].(map[string]any)
	if !ok {
		return nil, ""
	}
	if entry, ok := models[modelID].(map[string]any); ok {
		return entry, modelID
	}
	for key, raw := range models {
		entry, ok := raw.(map[string]any)
		if !ok {
			continue
		}
		entryModel, _ := entry["model"].(string)
		if key == modelID || strings.EqualFold(entryModel, modelID) || strings.HasSuffix(key, "/"+modelID) {
			return entry, key
		}
	}
	return nil, ""
}

func resolveCachePolicyFromConfig(modelID string, cfg map[string]any) ResolvedCachePolicy {
	modelID = strings.TrimSpace(modelID)
	if modelID == "" {
		modelID = configuredDefaultModel(cfg)
	}

	providerKey, _ := splitModelKey(modelID)
	if entry, key := configuredModelEntry(cfg, modelID); entry != nil {
		if p, _ := entry["provider"].(string); strings.TrimSpace(p) != "" {
			providerKey = strings.TrimSpace(p)
		} else if p, _ := splitModelKey(key); p != "" {
			providerKey = p
		}
	}

	var providerCfg map[string]any
	if cfg != nil && providerKey != "" {
		if providers, ok := cfg["providers"].(map[string]any); ok {
			if matched, ok := providers[providerKey].(map[string]any); ok {
				providerCfg = matched
			}
		}
	}

	kind := classifyProvider(providerKey, providerCfg)
	return ResolvedCachePolicy{Model: modelID, Provider: providerKey, ProviderType: kind, ProviderLabel: providerLabelForType(kind)}
}

func (s *NativeService) cachedOfficialConfig(ctx context.Context, now time.Time) map[string]any {
	s.idleMu.Lock()
	if s.idleConfigCache != nil && now.Sub(s.idleConfigAt) < 10*time.Second {
		cached := s.idleConfigCache
		s.idleMu.Unlock()
		return cached
	}
	s.idleMu.Unlock()

	raw, err := s.kap.Request(ctx, http.MethodGet, "/config", nil)
	if err != nil {
		s.idleMu.Lock()
		cached := s.idleConfigCache
		s.idleMu.Unlock()
		return cached
	}
	var parsed map[string]any
	if json.Unmarshal(raw, &parsed) != nil {
		return nil
	}
	s.idleMu.Lock()
	s.idleConfigCache = parsed
	s.idleConfigAt = now
	s.idleMu.Unlock()
	return parsed
}

func (s *NativeService) invalidateOfficialConfigCache() {
	s.idleMu.Lock()
	s.idleConfigCache = nil
	s.idleConfigAt = time.Time{}
	s.idleMu.Unlock()
}

// KAP uses camelCase, but may also pass through the Code usage wire fields.
// Normalize when decoding so the recovery and keepalive guards see the same
// evidence, including unreadable ratios and expired resets.
func (w *managedUsageWindow) UnmarshalJSON(data []byte) error {
	var raw struct {
		UsedRatio *float64 `json:"usedRatio"`
		CodeRatio *float64 `json:"used_ratio"`
		ResetAt   string   `json:"resetAt"`
		ResetTime string   `json:"resetTime"`
		CodeReset string   `json:"reset_time"`
	}
	if err := json.Unmarshal(data, &raw); err != nil {
		return err
	}
	w.UsedRatio = nil
	for _, ratio := range []*float64{raw.UsedRatio, raw.CodeRatio} {
		if ratio == nil {
			continue
		}
		if *ratio < 0 || *ratio > 1 {
			w.UsedRatio = nil
			break
		}
		if w.UsedRatio == nil || *ratio > *w.UsedRatio {
			w.UsedRatio = ratio
		}
	}
	w.ResetAt = firstNonEmpty(raw.ResetAt, raw.ResetTime, raw.CodeReset)
	for _, other := range []string{raw.ResetTime, raw.CodeReset} {
		if strings.TrimSpace(other) != "" && !sameQuotaReset(w.ResetAt, other) {
			w.UsedRatio = nil
		}
	}
	return nil
}

func managedQuotaRemainingPercent(usage managedUsage, now time.Time) (float64, bool) {
	if usage.Kind != "ok" || usage.Quota == nil || len(usage.Quota.Usages) == 0 {
		return 0, false
	}
	known := false
	minRemaining := 100.0
	for _, window := range usage.Quota.Usages {
		if window.UsedRatio == nil || quotaResetExpired(window.ResetAt, now) {
			return 0, false
		}
		known = true
		rem := 100 - *window.UsedRatio*100
		if rem < 0 {
			rem = 0
		}
		if rem > 100 {
			rem = 100
		}
		if rem < minRemaining {
			minRemaining = rem
		}
	}
	return minRemaining, known
}

const quotaFreshnessTTL = 15 * time.Minute

func parseAccountQuotaTimestamp(raw string) (time.Time, bool) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return time.Time{}, false
	}
	t, err := time.Parse(time.RFC3339Nano, trimmed)
	if err != nil {
		t, err = time.Parse(time.RFC3339, trimmed)
	}
	return t, err == nil
}

func sameQuotaReset(a, b string) bool {
	if a == b {
		return true
	}
	first, ok := parseAccountQuotaTimestamp(a)
	second, otherOK := parseAccountQuotaTimestamp(b)
	return ok && otherOK && first.Equal(second)
}

func normalizedOAuthWindows(usages map[string]managedUsageWindow) map[string]managedUsageWindow {
	windows := make(map[string]managedUsageWindow, len(usages))
	for name, window := range usages {
		key := accountQuotaWindowKey(name)
		// Never let map iteration order hide an exhausted or unreadable alias.
		if prev, exists := windows[key]; exists {
			if prev.UsedRatio == nil || window.UsedRatio == nil || !sameQuotaReset(prev.ResetAt, window.ResetAt) {
				window = managedUsageWindow{}
			} else if *prev.UsedRatio > *window.UsedRatio {
				continue
			}
		}
		windows[key] = window
	}
	return windows
}

func (s *NativeService) readCombinedSubscriptionQuota(ctx context.Context, principal PrincipalBinding, now time.Time, forceRefresh bool) (AccountQuotaSummary, bool) {
	nowStr := storage.SortableTime(now)
	var oauthUsage managedUsage
	var oauthErr error
	var oauthWallet *AccountWalletSummary
	var oauthExpired bool
	var oauthAuthRejected bool

	if raw, err := s.kap.Request(ctx, http.MethodGet, "/oauth/usage", nil); err != nil {
		oauthErr = err
		var nativeErr *NativeError
		if errors.As(err, &nativeErr) && (nativeErr.Status == http.StatusUnauthorized || nativeErr.Status == http.StatusForbidden) {
			oauthAuthRejected = true
		}
	} else if parsed, parseErr := parseManagedUsage(raw); parseErr != nil {
		oauthErr = parseErr
	} else {
		oauthUsage = parsed
		oauthWallet = parseManagedUsageWallet(raw, nowStr)
		if parsed.Kind == "error" && (parsed.Status == http.StatusUnauthorized || parsed.Status == http.StatusForbidden) {
			oauthAuthRejected = true
		} else if parsed.Kind == "ok" && parsed.Quota != nil {
			for _, w := range parsed.Quota.Usages {
				if quotaResetExpired(w.ResetAt, now) {
					oauthExpired = true
					break
				}
			}
		}
	}

	if oauthAuthRejected {
		errMsg := oauthUsage.Message
		if errMsg == "" && oauthErr != nil {
			errMsg = oauthErr.Error()
		}
		return AccountQuotaSummary{
			Status:                "auth_rejected",
			Principal:             &principal,
			SevenDayApplicability: QuotaWindowUnknown,
			Windows:               map[string]AccountQuotaWindow{},
			CheckedAt:             nowStr,
			Error:                 firstNonEmpty(errMsg, "当前订阅登录已失效"),
		}, false
	}

	oauthOK := oauthErr == nil && oauthUsage.Kind == "ok" && oauthUsage.Quota != nil && len(oauthUsage.Quota.Usages) > 0

	var codeState quota.CodeUsageState
	var haveCode bool
	var didLiveRefresh bool
	if s.quota != nil {
		// Never serve stale cached CodeUsageState when live /oauth/usage failed or expired.
		refreshCode := forceRefresh || oauthExpired || !oauthOK
		if !refreshCode {
			if st, err := s.quota.balances(ctx, false); err == nil {
				if cs, ok := st.KimiCode.(quota.CodeUsageState); ok {
					codeState = cs
					haveCode = true
					if cs.Status != "ok" || cs.Stale || codeUsageHasExpiredReset(cs, now) {
						refreshCode = true
					} else if cs.ObservedAt != nil {
						if obs, parsed := parseAccountQuotaTimestamp(*cs.ObservedAt); !parsed || !quotaObservationFresh(obs, now) {
							refreshCode = true
						}
					}
				} else {
					refreshCode = true
				}
			} else {
				refreshCode = true
			}
		}
		if refreshCode {
			// balances can return the old state with a read error when
			// /providers fails. Never stamp that cache as a live refresh.
			haveCode = false
			if st, err := s.quota.balances(ctx, true); err == nil && st.ReadError == "" {
				if cs, ok := st.KimiCode.(quota.CodeUsageState); ok {
					codeState = cs
					haveCode = true
					if cs.Status == "ok" && !cs.Stale {
						didLiveRefresh = true
					}
				}
			}
		}
	}

	// Build combined summary.
	summary := AccountQuotaSummary{
		Status:                "unknown",
		Principal:             &principal,
		SevenDayApplicability: QuotaWindowUnknown,
		Windows:               map[string]AccountQuotaWindow{},
		CheckedAt:             nowStr,
	}

	codeOK := haveCode && codeState.Status == "ok" && !codeState.Stale
	if codeOK && len(codeState.Windows) > 0 {
		payload := quota.CodeUsagePayload{
			Windows: codeState.Windows,
			Wallet:  codeState.Wallet,
			Notes:   codeState.Notes,
		}
		codeObserved := nowStr
		if !didLiveRefresh && codeState.ObservedAt != nil && strings.TrimSpace(*codeState.ObservedAt) != "" {
			codeObserved = *codeState.ObservedAt
		}
		summary = buildAccountQuotaSummaryFromCodePayload(payload, &principal, codeObserved)
	} else if oauthOK {
		summary.Status = "ok"
		if codeOK {
			// A wallet-only Code response may still declare unreadable windows.
			summary.addUnreadableWindows(codeState.Notes, nowStr)
			walletObs := nowStr
			if codeState.Wallet != nil && codeState.Wallet.ObservedAt != nil {
				walletObs = *codeState.Wallet.ObservedAt
			} else if codeState.ObservedAt != nil {
				walletObs = *codeState.ObservedAt
			}
			summary.Wallet = accountWalletFromCodeWallet(codeState.Wallet, walletObs)
		} else {
			summary.Wallet = &AccountWalletSummary{Status: "unknown", ObservedAt: nowStr}
		}
	} else {
		if haveCode && (codeState.ErrorReason != nil && (*codeState.ErrorReason == "auth_rejected" || *codeState.ErrorReason == "local_signin_expired")) {
			summary.Status = "auth_rejected"
			summary.Error = *codeState.ErrorReason
		} else if oauthErr == nil && oauthUsage.Kind == "error" && (oauthUsage.Status == http.StatusUnauthorized || oauthUsage.Status == http.StatusForbidden) {
			summary.Status = "auth_rejected"
			summary.Error = oauthUsage.Message
		} else {
			summary.Status = "unknown"
			summary.Error = "额度数据暂不可用"
		}
		return summary, false
	}

	// Apply OAuth once, whether it is the only source or supplements Code.
	// It supersedes cached readings. For two live readings keep the stricter one.
	if oauthOK {
		for key, w := range oauthUsage.Quota.Usages {
			existing, exists := summary.Windows[key]
			if didLiveRefresh && exists {
				// Both live sources declared this window. A valid reading
				// cannot repair a conflicting, expired or unreadable peer.
				if existing.Status != QuotaWindowKnown || existing.UsedRatio == nil || w.UsedRatio == nil ||
					(existing.ResetAt != nil && quotaResetExpired(*existing.ResetAt, now)) || quotaResetExpired(w.ResetAt, now) {
					w.UsedRatio = nil
				} else if *existing.UsedRatio > *w.UsedRatio ||
					(*existing.UsedRatio == *w.UsedRatio && (existing.ResetAt != nil || w.ResetAt == "")) {
					continue
				}
			}
			win := AccountQuotaWindow{Key: key, Label: firstNonEmpty(existing.Label, accountQuotaWindowLabel(key)), Status: QuotaWindowUnknown, ObservedAt: nowStr}
			if w.UsedRatio != nil {
				usedPct := *w.UsedRatio * 100
				remPct := 100 - usedPct
				win.Status = QuotaWindowKnown
				win.UsedRatio, win.UsedPercent, win.RemainingPercent = w.UsedRatio, &usedPct, &remPct
				if w.ResetAt != "" {
					win.ResetAt = &w.ResetAt
				}
			}
			summary.Windows[key] = win
		}
		summary.syncWindowFields()
	}
	// Wallet evidence is independent of which endpoint supplied windows.
	// A live unknown blocks even explicit authorization. Otherwise an
	// enabled wallet from either live source requires authorization.
	if oauthUsage.Kind == "ok" && oauthWallet != nil {
		switch {
		case !didLiveRefresh, summary.Wallet == nil, oauthWallet.Status == "unknown":
			summary.Wallet = oauthWallet
		case summary.Wallet.Status != "unknown" && (oauthWallet.Status == "enabled" || !summary.Wallet.Present):
			summary.Wallet = oauthWallet
		}
	}

	return summary, summary.Status == "ok"
}

func quotaResetExpired(raw string, now time.Time) bool {
	if strings.TrimSpace(raw) == "" {
		return false
	}
	reset, ok := parseAccountQuotaTimestamp(raw)
	return !ok || !now.Before(reset)
}

func codeUsageHasExpiredReset(state quota.CodeUsageState, now time.Time) bool {
	for _, w := range state.Windows {
		if w.ResetAt != nil && quotaResetExpired(*w.ResetAt, now) {
			return true
		}
	}
	return false
}

func parseManagedUsageWallet(raw json.RawMessage, observedAt string) *AccountWalletSummary {
	var doc any
	if json.Unmarshal(raw, &doc) != nil {
		return nil
	}
	root, ok := doc.(map[string]any)
	if !ok {
		return nil
	}
	// Check both root and root["quota"] for boosterWallet / wallet
	var payload quota.CodeUsagePayload
	if parsed, code := quota.ParseCodeUsageReply(root); code == "" && parsed.Wallet != nil {
		payload.Wallet = parsed.Wallet
	} else if qObj, ok := root["quota"].(map[string]any); ok {
		if parsedQ, codeQ := quota.ParseCodeUsageReply(qObj); codeQ == "" && parsedQ.Wallet != nil {
			payload.Wallet = parsedQ.Wallet
		}
	}
	if payload.Wallet == nil {
		return nil
	}
	return accountWalletFromCodeWallet(payload.Wallet, observedAt)
}

func evaluateSubscriptionQuotaAdmission(summary AccountQuotaSummary, allowWallet bool, minQuotaPercent int, now time.Time) (minRemaining float64, ok bool, worstLabel string, reason string) {
	if summary.Status != "ok" {
		return 0, false, "", firstNonEmpty(summary.Error, "额度状态未知，已拒绝自动请求")
	}
	if checked, parsed := parseAccountQuotaTimestamp(summary.CheckedAt); !parsed || !quotaObservationFresh(checked, now) {
		return 0, false, "", "额度读数已过期，需重新刷新"
	}
	if !summary.weeklyWindowResolved() {
		return 0, false, "", "每周额度窗口状态未知，已拒绝自动请求"
	}
	if len(summary.Windows) == 0 {
		return 0, false, "", "未返回可用的额度窗口"
	}
	minRemaining = 100.0
	knownCount := 0
	for _, key := range sortedQuotaWindowKeys(summary.Windows) {
		win := summary.Windows[key]
		if win.Status == QuotaWindowNotApplicable {
			continue
		}
		label := firstNonEmpty(win.Label, accountQuotaWindowLabel(key))
		if win.Status != QuotaWindowKnown {
			return 0, false, "", fmt.Sprintf("额度窗口 %s 状态未知，已拒绝自动请求", label)
		}
		if win.ObservedAt != "" {
			if obs, parsed := parseAccountQuotaTimestamp(win.ObservedAt); !parsed || !quotaObservationFresh(obs, now) {
				return 0, false, "", fmt.Sprintf("额度窗口 %s 观测时间已过期", label)
			}
		}
		if win.ResetAt != nil && quotaResetExpired(*win.ResetAt, now) {
			return 0, false, "", fmt.Sprintf("额度窗口 %s 重置时间已到期，需实时刷新确认", label)
		}
		rem, valid := windowRemainingPercent(win)
		if !valid {
			return 0, false, "", fmt.Sprintf("额度窗口 %s 缺少可用余量", label)
		}
		knownCount++
		if rem < minRemaining || worstLabel == "" {
			minRemaining = rem
			worstLabel = label
		}
	}
	if knownCount == 0 {
		return 0, false, "", "未返回有效的可用额度窗口"
	}
	if summary.Wallet == nil || summary.Wallet.Status == "" || summary.Wallet.Status == "unknown" {
		return 0, false, "", "钱包状态未知，已拒绝自动请求"
	}
	if summary.Wallet.ObservedAt != "" {
		if obs, parsed := parseAccountQuotaTimestamp(summary.Wallet.ObservedAt); !parsed || !quotaObservationFresh(obs, now) {
			return 0, false, "", "钱包观测状态已过期，需重新刷新"
		}
	}
	if summary.Wallet.Status == "enabled" && !allowWallet {
		return 0, false, "", "wallet_unauthorized"
	}
	if summary.Wallet.Status != "disabled" && summary.Wallet.Status != "not_applicable" && !(summary.Wallet.Status == "enabled" && allowWallet) {
		return 0, false, "", "钱包状态未知，已拒绝自动请求"
	}
	if minQuotaPercent > 0 && minRemaining+1e-9 < float64(minQuotaPercent) {
		return minRemaining, false, worstLabel, fmt.Sprintf("%s剩余额度约 %.0f%%，低于阈值 %d%%", worstLabel, minRemaining, minQuotaPercent)
	}
	return minRemaining, true, worstLabel, ""
}

func (s *NativeService) checkIdleQuotaGuardWithOptions(ctx context.Context, settings AutomationSettings, policy ResolvedCachePolicy, principal PrincipalBinding, allowWallet, forceRefresh bool, now time.Time) (blocked bool, remaining float64, detail string) {
	if policy.ProviderType != ProviderTypeSubscription {
		return false, 0, ""
	}
	summary, ok := s.readCombinedSubscriptionQuota(ctx, principal, now, forceRefresh)
	if !ok {
		// Fail closed on network/parse/unavailable quota for subscription probes.
		return true, 0, firstNonEmpty(summary.Error, "订阅额度不可用，已暂停自动保活")
	}
	rem, admitted, label, reason := evaluateSubscriptionQuotaAdmission(summary, allowWallet, settings.IdleKeepAlive.MinQuotaPercent, now)
	if !admitted {
		if reason == "wallet_unauthorized" {
			return true, rem, "已开启按量/加油包钱包且未授权保活使用，已暂停自动保活"
		}
		return true, rem, reason
	}
	if rem <= 0 {
		return true, rem, label + "剩余额度已用尽，已暂停自动保活"
	}
	return false, rem, ""
}

func (s *NativeService) loadSessionKeepAlive(ctx context.Context, id string) (sessionKeepAliveRecord, error) {
	record := sessionKeepAliveRecord{SessionID: id, Mode: IdleModeDefault, TargetCount: 2}
	err := s.db.QueryRowContext(ctx, `SELECT mode,target_count,until_at,used_count,anchor_at,anchor_source,last_request_at,last_keepalive_at,last_keepalive_turn_id,last_prompt,last_result,last_note,stopped_reason,stopped_detail,retry_at,spent_tokens,misses,lease_id,binding_json FROM session_keepalive_state WHERE session_id=?`, id).
		Scan(&record.Mode, &record.TargetCount, &record.UntilAt, &record.UsedCount, &record.AnchorAt, &record.AnchorSource, &record.LastRequestAt, &record.LastKeepAliveAt, &record.LastKeepAliveTurnID, &record.LastPrompt, &record.LastResult, &record.LastNote, &record.StoppedReason, &record.StoppedDetail, &record.RetryAt, &record.SpentTokens, &record.Misses, &record.LeaseID, &record.BindingJSON)
	if errors.Is(err, sql.ErrNoRows) {
		return record, nil
	}
	return normalizeKeepAliveRecord(record), err
}

func normalizeKeepAliveRecord(record sessionKeepAliveRecord) sessionKeepAliveRecord {
	if record.TargetCount < idleKeepAliveMinCount || record.TargetCount > idleKeepAliveMaxCount {
		record.TargetCount = 2
	}
	switch record.Mode {
	case "until":
		record.Mode = IdleModeOff
		record.LeaseID = ""
		record.StoppedReason = "legacy_until_removed"
		record.StoppedDetail = "旧版截止时刻保活已停用，请重新选择保活次数"
	case IdleModeDefault, IdleModeOff, IdleModeCount:
	default:
		record.Mode = IdleModeDefault
	}
	return record
}

func (s *NativeService) saveSessionKeepAlive(ctx context.Context, record sessionKeepAliveRecord, now time.Time) error {
	_, err := s.db.ExecContext(ctx, `INSERT INTO session_keepalive_state(session_id,mode,target_count,until_at,used_count,anchor_at,anchor_source,last_request_at,last_keepalive_at,last_keepalive_turn_id,last_prompt,last_result,last_note,stopped_reason,stopped_detail,retry_at,spent_tokens,misses,lease_id,binding_json,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
		ON CONFLICT(session_id) DO UPDATE SET mode=excluded.mode,target_count=excluded.target_count,until_at=excluded.until_at,used_count=excluded.used_count,anchor_at=excluded.anchor_at,anchor_source=excluded.anchor_source,last_request_at=excluded.last_request_at,last_keepalive_at=excluded.last_keepalive_at,last_keepalive_turn_id=excluded.last_keepalive_turn_id,last_prompt=excluded.last_prompt,last_result=excluded.last_result,last_note=excluded.last_note,stopped_reason=excluded.stopped_reason,stopped_detail=excluded.stopped_detail,retry_at=excluded.retry_at,spent_tokens=excluded.spent_tokens,misses=excluded.misses,lease_id=excluded.lease_id,binding_json=excluded.binding_json,updated_at=excluded.updated_at`,
		record.SessionID, record.Mode, record.TargetCount, record.UntilAt, record.UsedCount, record.AnchorAt, record.AnchorSource, record.LastRequestAt, record.LastKeepAliveAt, record.LastKeepAliveTurnID, record.LastPrompt, record.LastResult, record.LastNote, record.StoppedReason, record.StoppedDetail, record.RetryAt, record.SpentTokens, record.Misses, record.LeaseID, record.BindingJSON, storage.SortableTime(now))
	return err
}

func (s *NativeService) hasActiveManualKeepAliveLease(ctx context.Context) bool {
	if s.db == nil {
		return false
	}
	var one int
	err := s.db.QueryRowContext(ctx, `SELECT 1 FROM session_keepalive_state WHERE mode='count' AND lease_id <> '' AND stopped_reason = '' AND (binding_json = '' OR COALESCE(json_extract(binding_json, '$.leaseSource'), '') NOT IN ('auto_bounded','pinned_auto')) LIMIT 1`).Scan(&one)
	return err == nil
}

func boundedAutoKeepAlivePolicy(settings AutomationSettings) (minContextTokens int64, targetCount int, maxDuration time.Duration, maxSessions int) {
	minContextTokens = int64(settings.IdleKeepAlive.AutoMinContextTokens)
	if minContextTokens < idleKeepAliveAutoMinContextFloor {
		minContextTokens = idleKeepAliveAutoMinContextFloor
	}
	maxAutoCount := settings.IdleKeepAlive.AutoMaxCount
	if maxAutoCount <= 0 {
		maxAutoCount = idleKeepAliveAutoMaxCountCap
	}
	if maxAutoCount > idleKeepAliveAutoMaxCountCap {
		maxAutoCount = idleKeepAliveAutoMaxCountCap
	}
	targetCount = maxAutoCount
	if settings.IdleKeepAlive.DefaultCount > 0 && settings.IdleKeepAlive.DefaultCount < targetCount {
		targetCount = settings.IdleKeepAlive.DefaultCount
	}
	if targetCount < 1 {
		targetCount = 1
	}
	maxDurMins := settings.IdleKeepAlive.AutoMaxDurationMinutes
	if maxDurMins <= 0 {
		maxDurMins = idleKeepAliveAutoMaxDurationCap
	}
	if maxDurMins > idleKeepAliveAutoMaxDurationCap {
		maxDurMins = idleKeepAliveAutoMaxDurationCap
	}
	maxDuration = time.Duration(maxDurMins) * time.Minute
	maxSessions = settings.IdleKeepAlive.AutoMaxSessions
	if maxSessions <= 0 {
		maxSessions = 1
	}
	if maxSessions > idleKeepAliveAutoMaxSessionsCap {
		maxSessions = idleKeepAliveAutoMaxSessionsCap
	}
	return minContextTokens, targetCount, maxDuration, maxSessions
}

func sessionContextTokens(session NativeSession, step cache.Step) int64 {
	ctxTokens := step.InputOther + step.InputCacheRead + step.InputCacheCreation
	if session.Usage != nil && session.Usage.ContextTokens > ctxTokens {
		ctxTokens = session.Usage.ContextTokens
	}
	return ctxTokens
}

func (s *NativeService) activeAutoKeepAliveLeaseIDs(ctx context.Context, now time.Time) map[string]bool {
	active := map[string]bool{}
	if s == nil || s.db == nil {
		return active
	}
	rows, err := s.db.QueryContext(ctx, `SELECT session_id,until_at,used_count,target_count,binding_json FROM session_keepalive_state WHERE mode='count' AND lease_id <> '' AND stopped_reason = ''`)
	if err != nil {
		return active
	}
	defer rows.Close()
	for rows.Next() {
		var sessionID, untilAt, bindingRaw string
		var usedCount, targetCount int
		if rows.Scan(&sessionID, &untilAt, &usedCount, &targetCount, &bindingRaw) != nil {
			continue
		}
		binding, ok := parseKeepAliveLeaseBinding(bindingRaw)
		if !ok || binding.LeaseSource != "auto_bounded" {
			continue
		}
		if targetCount > 0 && usedCount >= targetCount {
			continue
		}
		if untilAt != "" {
			if until := parseSortableOrRFC3339(untilAt); !until.IsZero() && !now.Before(until) {
				continue
			}
		}
		active[sessionID] = true
	}
	return active
}

func isAutoBoundedNormalStop(reason string) bool {
	switch reason {
	case "", "count_exhausted", "until_expired", "expired":
		return true
	default:
		return false
	}
}

func (s *NativeService) idleInFlightInfo(id string) (idleInFlightState, bool) {
	s.idleMu.Lock()
	defer s.idleMu.Unlock()
	info, ok := s.idleInFlight[id]
	return info, ok
}

func (s *NativeService) isIdleKeepAliveInFlight(id string) bool {
	_, active := s.idleInFlightInfo(id)
	return active
}

func (s *NativeService) setIdleInFlight(id string, info idleInFlightState) {
	s.idleMu.Lock()
	defer s.idleMu.Unlock()
	if s.idleInFlight == nil {
		s.idleInFlight = map[string]idleInFlightState{}
	}
	s.idleInFlight[id] = info
}

func (s *NativeService) clearIdleInFlight(id string) {
	s.idleMu.Lock()
	defer s.idleMu.Unlock()
	delete(s.idleInFlight, id)
}

func (s *NativeService) matchInFlightKeepAliveProbe(sessionID, turnID string) *NativeTurnOrigin {
	if sessionID == "" || turnID == "" {
		return nil
	}
	s.idleMu.Lock()
	defer s.idleMu.Unlock()
	info, ok := s.idleInFlight[sessionID]
	if !ok || info.Fork {
		return nil
	}
	if info.TurnID != "" && info.TurnID != turnID {
		return nil
	}
	if info.PreLastTurnID != "" && info.PreLastTurnID == turnID {
		return nil
	}
	info.TurnID = turnID
	s.idleInFlight[sessionID] = info
	return &NativeTurnOrigin{
		Kind:     "keepalive_probe",
		IntentID: info.IntentID,
		LeaseID:  info.LeaseID,
		State:    keepAliveSent,
	}
}

func (s *NativeService) inFlightKeepAliveProbeOrigin(sessionID, turnID string) *NativeTurnOrigin {
	if sessionID == "" || turnID == "" {
		return nil
	}
	s.idleMu.Lock()
	defer s.idleMu.Unlock()
	info, ok := s.idleInFlight[sessionID]
	if !ok || info.Fork {
		return nil
	}
	if info.TurnID == turnID || (info.TurnID == "" && info.PreLastTurnID != "" && info.PreLastTurnID != turnID) {
		return &NativeTurnOrigin{
			Kind:     "keepalive_probe",
			IntentID: info.IntentID,
			LeaseID:  info.LeaseID,
			State:    keepAliveSent,
		}
	}
	return nil
}

type automationTickPrefetch struct {
	records        map[string]sessionKeepAliveRecord
	activeAutoIDs  map[string]bool
	liveBySession  map[string]cache.LiveSignals
	liveLoaded     bool
	lastSteps      map[string]cache.Step
	stepsLoaded    bool
	autoAuthorized bool
}

func (p *automationTickPrefetch) recordFor(ctx context.Context, s *NativeService, id string) (sessionKeepAliveRecord, error) {
	if p != nil && p.records != nil {
		if rec, ok := p.records[id]; ok {
			return rec, nil
		}
		return sessionKeepAliveRecord{SessionID: id, Mode: IdleModeDefault, TargetCount: 2}, nil
	}
	s.idleStateMu.Lock()
	rec, err := s.loadSessionKeepAlive(ctx, id)
	s.idleStateMu.Unlock()
	return rec, err
}

func (p *automationTickPrefetch) liveFor(ctx context.Context, s *NativeService, snapshot automationSnapshot) cache.LiveSignals {
	if p != nil && p.liveLoaded {
		return p.liveBySession[snapshot.session.ID]
	}
	return s.automationLive(ctx, snapshot)
}

func (p *automationTickPrefetch) lastStepFor(ctx context.Context, store *cache.Store, id string) (cache.Step, bool, error) {
	if p != nil && p.stepsLoaded {
		step, ok := p.lastSteps[id]
		return step, ok, nil
	}
	return store.LastMainStep(ctx, id)
}

func (s *NativeService) loadAllSessionKeepAlives(ctx context.Context) (map[string]sessionKeepAliveRecord, error) {
	out := map[string]sessionKeepAliveRecord{}
	if s == nil || s.db == nil {
		return out, nil
	}
	rows, err := s.db.QueryContext(ctx, `SELECT session_id,mode,target_count,until_at,used_count,anchor_at,anchor_source,last_request_at,last_keepalive_at,last_keepalive_turn_id,last_prompt,last_result,last_note,stopped_reason,stopped_detail,retry_at,spent_tokens,misses,lease_id,binding_json FROM session_keepalive_state`)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	for rows.Next() {
		var record sessionKeepAliveRecord
		if err := rows.Scan(&record.SessionID, &record.Mode, &record.TargetCount, &record.UntilAt, &record.UsedCount, &record.AnchorAt, &record.AnchorSource, &record.LastRequestAt, &record.LastKeepAliveAt, &record.LastKeepAliveTurnID, &record.LastPrompt, &record.LastResult, &record.LastNote, &record.StoppedReason, &record.StoppedDetail, &record.RetryAt, &record.SpentTokens, &record.Misses, &record.LeaseID, &record.BindingJSON); err != nil {
			continue
		}
		out[record.SessionID] = normalizeKeepAliveRecord(record)
	}
	return out, rows.Err()
}

func (s *NativeService) prefetchAutomationTick(ctx context.Context, now time.Time) *automationTickPrefetch {
	prefetch := &automationTickPrefetch{}
	s.idleStateMu.Lock()
	records, err := s.loadAllSessionKeepAlives(ctx)
	s.idleStateMu.Unlock()
	if err == nil {
		prefetch.records = records
		activeAuto := map[string]bool{}
		for id, rec := range records {
			if rec.Mode != IdleModeCount || strings.TrimSpace(rec.LeaseID) == "" || strings.TrimSpace(rec.StoppedReason) != "" {
				continue
			}
			binding, ok := parseKeepAliveLeaseBinding(rec.BindingJSON)
			if !ok || binding.LeaseSource != "auto_bounded" {
				continue
			}
			if rec.TargetCount > 0 && rec.UsedCount >= rec.TargetCount {
				continue
			}
			if rec.UntilAt != "" {
				if until := parseSortableOrRFC3339(rec.UntilAt); !until.IsZero() && !now.Before(until) {
					continue
				}
			}
			activeAuto[id] = true
		}
		prefetch.activeAutoIDs = activeAuto
	}
	if store := s.initializedCacheStore(); store != nil {
		if liveMap, lErr := store.LiveAll(ctx); lErr == nil {
			prefetch.liveBySession = liveMap
			prefetch.liveLoaded = true
		}
		if stepsMap, sErr := store.LastMainSteps(ctx); sErr == nil {
			prefetch.lastSteps = stepsMap
			prefetch.stepsLoaded = true
		}
	}
	return prefetch
}

type KeepAliveListItem struct {
	SessionID             string `json:"sessionId"`
	Title                 string `json:"title,omitempty"`
	Mode                  string `json:"mode"`
	Active                bool   `json:"active"`
	Pinned                bool   `json:"pinned,omitempty"`
	PinnedDurationMinutes int    `json:"pinnedDurationMinutes,omitempty"`
	LeaseID               string `json:"leaseId,omitempty"`
	LeaseSource           string `json:"leaseSource,omitempty"`
	UsedCount             int    `json:"usedCount"`
	TargetCount           int    `json:"targetCount"`
	RemainingCount        int    `json:"remainingCount"`
	UntilAt               string `json:"untilAt,omitempty"`
	StoppedReason         string `json:"stoppedReason,omitempty"`
	StoppedDetail         string `json:"stoppedDetail,omitempty"`
	LastResult            string `json:"lastResult,omitempty"`
	InFlight              bool   `json:"inFlight,omitempty"`
}

func (s *NativeService) listSessionKeepAlives(ctx context.Context, now time.Time) (map[string]any, error) {
	s.idleStateMu.Lock()
	records, err := s.loadAllSessionKeepAlives(ctx)
	s.idleStateMu.Unlock()
	if err != nil {
		return nil, err
	}
	settings, err := s.automationSettings(ctx)
	if err != nil {
		return nil, err
	}
	items := make([]KeepAliveListItem, 0, len(records))
	for _, rec := range records {
		leaseID := strings.TrimSpace(rec.LeaseID)
		inFlight := s.isIdleKeepAliveInFlight(rec.SessionID)
		binding, hasBinding := parseKeepAliveLeaseBinding(rec.BindingJSON)
		pinned := hasBinding && binding.Pinned
		if !pinned && leaseID == "" && !inFlight && rec.Mode != IdleModeCount {
			continue
		}
		remaining := rec.TargetCount - rec.UsedCount
		if remaining < 0 {
			remaining = 0
		}
		expired := false
		if rec.UntilAt != "" {
			if until := parseSortableOrRFC3339(rec.UntilAt); !until.IsZero() && !now.Before(until) {
				expired = true
			}
		}
		enabled, _ := effectiveIdleConfig(settings, rec)
		active := inFlight || (enabled && rec.Mode == IdleModeCount && leaseID != "" && strings.TrimSpace(rec.StoppedReason) == "" && !expired && (rec.TargetCount <= 0 || remaining > 0))
		if !active && !pinned {
			continue
		}
		leaseSource := "manual"
		if hasBinding && strings.TrimSpace(binding.LeaseSource) != "" {
			leaseSource = binding.LeaseSource
		}
		pinnedMins := 0
		if pinned {
			pinnedMins = binding.PinnedDurationMinutes
			if pinnedMins <= 0 {
				pinnedMins = 120
			}
		}
		items = append(items, KeepAliveListItem{
			SessionID:             rec.SessionID,
			Title:                 s.cachedTitle(rec.SessionID),
			Mode:                  rec.Mode,
			Active:                active,
			Pinned:                pinned,
			PinnedDurationMinutes: pinnedMins,
			LeaseID:               leaseID,
			LeaseSource:           leaseSource,
			UsedCount:             rec.UsedCount,
			TargetCount:           rec.TargetCount,
			RemainingCount:        remaining,
			UntilAt:               rec.UntilAt,
			StoppedReason:         rec.StoppedReason,
			StoppedDetail:         rec.StoppedDetail,
			LastResult:            rec.LastResult,
			InFlight:              inFlight,
		})
	}
	slices.SortFunc(items, func(a, b KeepAliveListItem) int {
		return strings.Compare(a.SessionID, b.SessionID)
	})
	return map[string]any{"items": items}, nil
}

func (s *NativeService) idleKeepAlivePoll() time.Duration {
	if s.idleVerifyPoll > 0 {
		return s.idleVerifyPoll
	}
	if s.verifyPoll > 0 {
		return s.verifyPoll
	}
	return 1500 * time.Millisecond
}

func parseSortableOrRFC3339(value string) time.Time {
	at, _ := time.Parse(time.RFC3339Nano, strings.TrimSpace(value))
	return at
}

func isCircuitBreakerStop(reason string) bool {
	switch reason {
	case "legacy_until_removed", "tool_call", "output_exceeded", "coverage_low", "unconfirmed", "probe_429", "quota_low", "wallet_unauthorized", "account_switched", "binding_changed":
		return true
	default:
		return false
	}
}

func shouldPublishKeepAliveAlert(reason string) bool {
	switch reason {
	case "tool_call", "output_exceeded", "coverage_low", "probe_429", "unconfirmed", "quota_low", "wallet_unauthorized", "account_switched", "binding_changed", "context_limit", "consecutive_misses":
		return true
	default:
		return false
	}
}

func (record *sessionKeepAliveRecord) resetCycle(at time.Time) {
	record.AnchorAt = storage.SortableTime(at)
	record.AnchorSource = "client_submit"
	if record.Mode == IdleModeCount {
		if strings.TrimSpace(record.LeaseID) != "" {
			// New user message terminates an active manual lease without extending until_at or resetting used_count.
			record.LeaseID = ""
			record.LastRequestAt = storage.SortableTime(at)
			record.StoppedReason = "user_message"
			record.StoppedDetail = "收到新的用户消息，本轮手动保活租约已结束"
		}
		return
	}
	if isCircuitBreakerStop(record.StoppedReason) {
		// Never clear circuit-breaker stops or restore used_count on resetCycle.
		return
	}
	record.UsedCount, record.SpentTokens, record.Misses = 0, 0, 0
	record.LastRequestAt, record.RetryAt = "", ""
	record.StoppedReason, record.StoppedDetail = "", ""
}

func (s *NativeService) noteUserMessage(ctx context.Context, id string, at time.Time) {
	if id == "" || s.db == nil {
		return
	}
	s.idleStateMu.Lock()
	record, err := s.loadSessionKeepAlive(ctx, id)
	anchor := parseSortableOrRFC3339(record.AnchorAt)
	binding, hasBinding := parseKeepAliveLeaseBinding(record.BindingJSON)
	isAutoBounded := hasBinding && (isAutomaticKeepAlive(binding) || binding.Pinned)
	isAutoFinished := isAutoBounded && (strings.TrimSpace(record.LeaseID) == "" || record.StoppedReason == "count_exhausted" || (record.TargetCount > 0 && record.UsedCount >= record.TargetCount))
	changed := err == nil && (at.After(anchor) || (record.Mode == IdleModeCount && strings.TrimSpace(record.LeaseID) != "" && !at.Before(anchor)))
	if err == nil && isAutoFinished && !at.Before(anchor) && binding.PendingUserTurnAt == "" {
		changed = true
	}
	if changed {
		switch {
		case record.Mode == IdleModeOff:
			record.resetCycle(at)
		case record.Mode == IdleModeCount && strings.TrimSpace(record.LeaseID) != "" && !isAutoFinished:
			record.resetCycle(at)
			if isAutoBounded {
				record.StoppedDetail = "收到新的用户消息，本轮自动保活租约已结束"
				binding.PendingUserTurnAt = storage.SortableTime(at)
				if enc, encErr := json.Marshal(binding); encErr == nil {
					record.BindingJSON = string(enc)
				}
			}
		case record.Mode == IdleModeCount && isAutoBounded:
			binding.PendingUserTurnAt = storage.SortableTime(at)
			if enc, encErr := json.Marshal(binding); encErr == nil {
				record.BindingJSON = string(enc)
			}
			if isAutoBoundedNormalStop(record.StoppedReason) {
				record.Mode = IdleModeDefault
				record.LeaseID, record.UntilAt = "", ""
				record.UsedCount, record.SpentTokens, record.Misses = 0, 0, 0
				record.LastPrompt, record.LastRequestAt, record.RetryAt = "", "", ""
				record.StoppedReason, record.StoppedDetail = "", ""
				record.AnchorAt = storage.SortableTime(at)
				record.AnchorSource = "client_submit"
			} else {
				record.AnchorAt = storage.SortableTime(at)
				record.AnchorSource = "client_submit"
			}
		case record.Mode == IdleModeDefault && isCircuitBreakerStop(record.StoppedReason):
			record.AnchorAt = storage.SortableTime(at)
			record.AnchorSource = "client_submit"
			if !hasBinding {
				binding = keepAliveLeaseBinding{LeaseSource: "auto_bounded"}
			}
			binding.PendingUserTurnAt = storage.SortableTime(at)
			if enc, encErr := json.Marshal(binding); encErr == nil {
				record.BindingJSON = string(enc)
			}
		default:
			record.resetCycle(at)
		}
		err = s.saveSessionKeepAlive(ctx, record, at)
	}
	s.idleStateMu.Unlock()
	if changed && err == nil {
		s.publishSessionKeepAliveUpdate(ctx, id, at)
	}
}

func (s *NativeService) noteUserMessageFromFrame(frame NativeFrame) {
	if frame.SessionID == "" || (frame.Type != "turn.started" && frame.Type != "item.started") {
		return
	}
	info, _ := s.idleInFlightInfo(frame.SessionID)
	frameTurnID := firstNonEmpty(frame.TurnID, frame.Turn.TurnID)
	if info.TurnID != "" && frameTurnID == info.TurnID {
		return
	}
	items := frame.Turn.Items
	if frame.Type == "item.started" {
		items = []NativeItem{frame.Item}
	}
	for _, item := range items {
		if item.Type != "user_message" {
			continue
		}
		if info.UserMessageID != "" && item.ItemID == info.UserMessageID {
			continue
		}
		ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
		isProbe := s.isKeepAliveProbeTurn(ctx, frame.SessionID, frameTurnID, item.ItemID, item.Text)
		if !isProbe {
			s.noteUserMessage(ctx, frame.SessionID, time.Now().UTC())
		}
		cancel()
		return
	}
}

func (s *NativeService) initializedCacheStore() *cache.Store {
	s.cacheMu.Lock()
	defer s.cacheMu.Unlock()
	return s.store
}

func (s *NativeService) resolveSessionPolicy(ctx context.Context, snapshot automationSnapshot, lastStep cache.Step, _ *cache.Store, now time.Time) ResolvedCachePolicy {
	model := strings.TrimSpace(snapshot.session.Model)
	if model == "" && lastStep.Model != cache.ModelUnknown {
		model = lastStep.Model
	}
	return applyRetentionPolicy(resolveCachePolicyFromConfig(model, s.cachedOfficialConfig(ctx, now)), nil)
}

func isAutomaticKeepAlive(binding keepAliveLeaseBinding) bool {
	return binding.LeaseSource == "auto_bounded" || binding.LeaseSource == "pinned_auto"
}

func effectiveIdleConfig(settings AutomationSettings, record sessionKeepAliveRecord) (bool, int) {
	binding, _ := parseKeepAliveLeaseBinding(record.BindingJSON)
	autoAllowed := settings.IdleKeepAlive.Enabled && (!settings.IdleKeepAlive.PinnedOnly || binding.Pinned)
	if record.Mode == IdleModeOff {
		return false, 0
	}
	if record.Mode == IdleModeCount {
		// Legacy mode='count' rows with empty lease_id must NEVER auto-activate.
		if strings.TrimSpace(record.LeaseID) == "" {
			return false, 0
		}
		if isAutomaticKeepAlive(binding) && !autoAllowed {
			return false, 0
		}
		return true, record.TargetCount
	}
	if !autoAllowed {
		return false, 0
	}
	_, targetCount, _, _ := boundedAutoKeepAlivePolicy(settings)
	return true, targetCount
}

func parseKeepAliveLeaseBinding(raw string) (keepAliveLeaseBinding, bool) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return keepAliveLeaseBinding{}, false
	}
	var b keepAliveLeaseBinding
	if json.Unmarshal([]byte(trimmed), &b) != nil {
		return keepAliveLeaseBinding{}, false
	}
	return b, true
}

func isKeepAliveTerminalStop(reason string) bool {
	switch reason {
	case "undo_failed", "unconfirmed", "tool_call", "output_exceeded", "coverage_low", "probe_429", "quota_low", "wallet_unauthorized", "account_switched", "binding_changed", "user_message", "until_expired", "expired", "context_limit", "compacted":
		return true
	default:
		return false
	}
}

func isAnomalyStopReason(reason string) bool {
	switch reason {
	case "tool_call", "output_exceeded", "coverage_low", "probe_429", "unconfirmed":
		return true
	default:
		return false
	}
}

func resolveEffectiveModelContextLimit(session NativeSession, cfg map[string]any, modelID string, leaseBinding keepAliveLeaseBinding) int64 {
	if session.Usage != nil && session.Usage.ContextLimit != nil && *session.Usage.ContextLimit > 0 {
		return *session.Usage.ContextLimit
	}
	candidateModel := strings.TrimSpace(modelID)
	if candidateModel == "" {
		candidateModel = strings.TrimSpace(session.Model)
	}
	if candidateModel == "" {
		candidateModel = configuredDefaultModel(cfg)
	}
	if entry, _ := configuredModelEntry(cfg, candidateModel); entry != nil {
		if limit := intField(entry, "max_context_size", "maxContextSize"); limit > 0 {
			return limit
		}
	}
	if leaseBinding.MaxContextTokens > 0 {
		return leaseBinding.MaxContextTokens
	}
	return 0
}

func checkKeepAliveCapacityMargin(session NativeSession, step cache.Step, cfg map[string]any, modelID string, leaseBinding keepAliveLeaseBinding) (ok bool, currentContext int64, limit int64, reason string) {
	currentContext = step.InputOther + step.InputCacheRead + step.InputCacheCreation
	if session.Usage != nil && session.Usage.ContextTokens > currentContext {
		currentContext = session.Usage.ContextTokens
	}
	limit = resolveEffectiveModelContextLimit(session, cfg, modelID, leaseBinding)
	if limit <= 0 {
		return false, currentContext, 0, "模型上下文上限未知，无法确认安全余量"
	}
	if currentContext <= 0 {
		return false, 0, limit, "当前上下文用量未知，无法确认安全余量"
	}
	required := currentContext + keepAliveProbeInputOverhead + keepAliveProbeOutputReserve + keepAliveContextSafetyMargin
	if required > limit {
		return false, currentContext, limit, fmt.Sprintf("当前上下文 %d 接近模型上限 %d（安全余量不足 %d Token），已停止保活", currentContext, limit, keepAliveContextSafetyMargin)
	}
	return true, currentContext, limit, ""
}

func idleKeepAliveBlocked(snapshot automationSnapshot, live cache.LiveSignals) bool {
	return compactionBlocked(snapshot, live) || goalBlocksIdle(snapshot) || (snapshot.goalKnown && goalActiveForIdleKeepAlive(snapshot.goal))
}

// A background candidate may have no UI subscriber. Borrow one ref only
// for the current check, through the last send guard if a job is started.
// Normal cache eviction still applies after we drop this ref.
func (s *NativeService) holdIdleGoal(ctx context.Context, id string, loaded *cachedSession) func() {
	if !loaded.goalEndpointMissing || loaded.goalKnown || sessionIsArchivedOrDone(loaded.session) ||
		s.mainAgentHeld(id) || s.kap.connectionEpoch() == 0 || ctx.Err() != nil {
		return nil
	}
	s.mu.Lock()
	beforeTurns := s.cache[id].turnsRevision
	s.mu.Unlock()
	if err := s.WatchSession(id); err != nil {
		return nil
	}
	release := func() { s.unwatchSessionAgents(id, nil, true) }
	// Desktop 1.8 sends goal, todo and queue before the async turns page.
	// Let that page advance the revision before starting the final read guard.
	wait, cancel := context.WithTimeout(ctx, 500*time.Millisecond)
	defer cancel()
	ticker := time.NewTicker(10 * time.Millisecond)
	defer ticker.Stop()
	for {
		current, ok := s.liveGoalSession(id)
		if ok && (current.turnsRevision != beforeTurns || wait.Err() != nil) && ctx.Err() == nil {
			// Older servers may omit the page. The HTTP history is still
			// checked again before commit, including the last turn ID.
			loaded.goal, loaded.goalEpoch, loaded.goalKnown = cloneGoalRaw(current.goal), current.goalEpoch, true
			return release
		}
		if wait.Err() != nil {
			return release
		}
		select {
		case <-wait.Done():
		case <-ticker.C:
		}
	}
}

func (s *NativeService) liveGoalAllowsIdleKeepAlive(id string, expectedEpoch uint64) bool {
	current, ok := s.liveGoalSession(id)
	if !ok || current.goalEpoch != expectedEpoch || current.queuedInput || current.turnsError != "" {
		return false
	}
	return !goalBlocksAutomation(current.goal) && !goalActiveForIdleKeepAlive(current.goal)
}

type keepAliveDecision struct {
	warm   bool
	due    bool
	reason string
	detail string
}

func decideIdleKeepAlive(record sessionKeepAliveRecord, policy ResolvedCachePolicy, now time.Time, limit int, capacityOK bool, capacityReason string) keepAliveDecision {
	if isKeepAliveTerminalStop(record.StoppedReason) {
		return keepAliveDecision{reason: record.StoppedReason, detail: record.StoppedDetail}
	}
	leaseBinding, hasBinding := parseKeepAliveLeaseBinding(record.BindingJSON)
	if record.Mode == IdleModeCount && record.LeaseID != "" && record.UntilAt != "" {
		until := parseSortableOrRFC3339(record.UntilAt)
		if !until.IsZero() && !now.Before(until) {
			return keepAliveDecision{reason: "until_expired", detail: "已达到本次保活截止时间"}
		}
	}
	lastRequest := parseSortableOrRFC3339(record.LastRequestAt)
	lastKA := parseSortableOrRFC3339(record.LastKeepAliveAt)
	const clockJumpTolerance = 5 * time.Second
	if record.Mode == IdleModeCount && record.LeaseID != "" {
		if (!lastRequest.IsZero() && lastRequest.Sub(now) > clockJumpTolerance) || (!lastKA.IsZero() && lastKA.Sub(now) > clockJumpTolerance) {
			return keepAliveDecision{reason: "expired", detail: "检测到系统时钟回退，本轮保活租约已静默结束"}
		}
		if hasBinding {
			if created := parseSortableOrRFC3339(leaseBinding.CreatedAt); !created.IsZero() && created.Sub(now) > clockJumpTolerance {
				return keepAliveDecision{reason: "expired", detail: "检测到系统时钟回退，本轮保活租约已静默结束"}
			}
		}
	}
	if record.Misses >= 2 {
		return keepAliveDecision{reason: "consecutive_misses", detail: "连续两次保活未命中缓存，等待下一次真实请求"}
	}
	elapsed := now.Sub(lastRequest)
	if policy.IntervalMinutes <= 0 {
		return keepAliveDecision{reason: "low_retention", detail: "短间隔的实测缓存读取比例过低"}
	}
	windowDur := time.Duration(policy.WindowMinutes) * time.Minute
	warm := !lastRequest.IsZero() && elapsed >= 0 && elapsed < windowDur
	if record.UsedCount >= limit {
		return keepAliveDecision{warm: warm && elapsed < time.Duration(policy.IntervalMinutes)*time.Minute && record.LastResult == keepAliveHit, reason: "count_exhausted", detail: "本轮保活次数已用完"}
	}
	if !warm {
		if record.Mode == IdleModeCount && record.LeaseID != "" && !lastRequest.IsZero() {
			created := parseSortableOrRFC3339(leaseBinding.CreatedAt)
			if record.UsedCount > 0 || created.IsZero() || lastRequest.Add(windowDur).After(created) {
				return keepAliveDecision{reason: "expired", detail: "休眠或空闲已超过缓存窗口，本轮保活租约已静默结束"}
			}
		}
		if record.UsedCount > 0 || (!lastRequest.IsZero() && elapsed < 0) {
			return keepAliveDecision{reason: "expired", detail: "当前缓存可能已冷却，等待下一次真实请求"}
		}
		return keepAliveDecision{detail: "等待下一次真实请求激活缓存"}
	}
	if !capacityOK {
		return keepAliveDecision{reason: "context_limit", detail: firstNonEmpty(capacityReason, "模型上下文容量或余量不足，已停止保活")}
	}
	if now.Before(parseSortableOrRFC3339(record.RetryAt)) {
		return keepAliveDecision{warm: true, detail: record.LastNote}
	}
	return keepAliveDecision{warm: true, due: elapsed >= time.Duration(policy.IntervalMinutes)*time.Minute}
}

func derivedStepEndTime(step cache.Step) time.Time {
	if step.At.IsZero() {
		return time.Time{}
	}
	var subMS int64
	if step.FirstTokenMS > 0 {
		subMS += step.FirstTokenMS
	}
	if step.DecodeMS > 0 {
		subMS += step.DecodeMS
	}
	if subMS > 0 && subMS < 2*3600*1000 {
		return step.At.Add(-time.Duration(subMS) * time.Millisecond)
	}
	return step.At
}

func (s *NativeService) resolveStepAnchor(sessionID string, step cache.Step) (time.Time, string) {
	if s != nil && step.TurnID != "" {
		s.mu.Lock()
		cached, ok := s.cache[sessionID]
		var turns []NativeTurn
		if ok {
			turns = cached.turns
		}
		s.mu.Unlock()
		for i := len(turns) - 1; i >= 0; i-- {
			if turns[i].TurnID != step.TurnID {
				continue
			}
			for _, ts := range turns[i].Steps {
				if step.StepIndex > 0 && ts.Index != step.StepIndex {
					continue
				}
				if ts.StartedAt != "" {
					if started, parseErr := time.Parse(time.RFC3339Nano, strings.TrimSpace(ts.StartedAt)); parseErr == nil {
						if !started.After(step.At) && step.At.Sub(started) < 2*time.Hour {
							return started.UTC(), "official_request_start"
						}
					}
				}
			}
			break
		}
	}
	return derivedStepEndTime(step), "derived_step_end"
}

func (s *NativeService) observeRealStep(ctx context.Context, record *sessionKeepAliveRecord, step cache.Step) {
	if step.At.IsZero() {
		return
	}
	if record.StoppedReason == "legacy_until_removed" {
		return
	}
	if step.TurnID != "" && (step.TurnID == record.LastKeepAliveTurnID || s.isKeepAliveProbeTurn(ctx, record.SessionID, step.TurnID, "", "")) {
		return
	}
	anchorAt := parseSortableOrRFC3339(record.AnchorAt)
	lastRequestAt := parseSortableOrRFC3339(record.LastRequestAt)
	leaseBinding, hasBinding := parseKeepAliveLeaseBinding(record.BindingJSON)
	pendingAt := parseSortableOrRFC3339(leaseBinding.PendingUserTurnAt)
	pendingCycleReady := hasBinding && (isAutomaticKeepAlive(leaseBinding) || leaseBinding.Pinned) && strings.TrimSpace(record.LeaseID) == "" &&
		!pendingAt.IsZero() && !step.At.Before(pendingAt) &&
		(step.TurnID == "" || leaseBinding.AnchorTurnID == "" || step.TurnID != leaseBinding.AnchorTurnID)
	if !step.At.After(lastRequestAt) || (!pendingCycleReady && !step.At.After(anchorAt)) {
		return
	}
	if record.Mode == IdleModeCount && record.LeaseID != "" && hasBinding {
		created := parseSortableOrRFC3339(leaseBinding.CreatedAt)
		isSameAnchorTurn := step.TurnID != "" && leaseBinding.AnchorTurnID != "" && leaseBinding.AnchorTurnID == step.TurnID
		isPreLeaseStep := !created.IsZero() && !step.At.After(created)
		if isSameAnchorTurn || isPreLeaseStep {
			resolvedAt, resolvedSource := s.resolveStepAnchor(record.SessionID, step)
			if record.AnchorAt == "" || (record.AnchorSource != "client_submit" && resolvedAt.After(anchorAt)) {
				record.AnchorAt = storage.SortableTime(resolvedAt)
				record.AnchorSource = resolvedSource
			}
			if resolvedAt.After(lastRequestAt) {
				record.LastRequestAt = storage.SortableTime(resolvedAt)
			} else if !anchorAt.IsZero() && lastRequestAt.IsZero() {
				record.LastRequestAt = storage.SortableTime(anchorAt)
			}
			return
		}
	}
	previous, _ := s.keepAliveReceiptForPrompt(ctx, record.SessionID, record.LastPrompt)
	if !previous.ForkProbe && previous.ProbeSessionID == "" && (record.LastPrompt != "" || record.UsedCount > 0) && !step.At.Before(parseSortableOrRFC3339(record.LastKeepAliveAt)) {
		// After a lost ACK or a restart, a timestamp alone cannot distinguish
		// our probe from the user's next request.
		turns, err := s.nativeTurns(ctx, record.SessionID, 20)
		if err != nil || step.TurnID == "" {
			return
		}
		matched := false
		for _, turn := range turns {
			if turn.TurnID == step.TurnID {
				var userMsgID, userText string
				userCount := 0
				for _, item := range turn.Items {
					if item.Type == "user_message" {
						userMsgID = item.ItemID
						userText = item.Text
						userCount++
					}
				}
				if userCount > 0 && !s.isKeepAliveProbeTurn(ctx, record.SessionID, turn.TurnID, userMsgID, userText) {
					matched = true
				}
				break
			}
		}
		if !matched {
			return
		}
	}
	if pendingCycleReady {
		record.Mode = IdleModeDefault
		record.LeaseID, record.UntilAt = "", ""
		record.UsedCount, record.SpentTokens, record.Misses = 0, 0, 0
		record.StoppedReason, record.StoppedDetail = "", ""
		record.RetryAt = ""
		leaseBinding.PendingUserTurnAt = ""
		leaseBinding.AnchorTurnID = ""
		if enc, encErr := json.Marshal(leaseBinding); encErr == nil {
			record.BindingJSON = string(enc)
		}
	}
	resolvedAt, resolvedSource := s.resolveStepAnchor(record.SessionID, step)
	prevAnchorAt := anchorAt
	prevSource := record.AnchorSource
	record.resetCycle(resolvedAt)
	record.LastPrompt = ""
	if prevSource == "client_submit" && !prevAnchorAt.IsZero() && !resolvedAt.After(prevAnchorAt) && !pendingCycleReady {
		record.AnchorAt = storage.SortableTime(prevAnchorAt)
		record.AnchorSource = "client_submit"
		record.LastRequestAt = storage.SortableTime(prevAnchorAt)
	} else {
		record.LastRequestAt = storage.SortableTime(resolvedAt)
		record.AnchorSource = resolvedSource
	}
}

func (s *NativeService) publishSessionKeepAliveUpdate(ctx context.Context, id string, now time.Time) {
	if view, err := s.sessionKeepAliveView(ctx, id, now); err == nil {
		s.bus.Publish("keepalive", map[string]any{"type": "keepalive.session", "sessionId": id, "view": view})
		s.bus.Publish("automation", map[string]any{"type": "keepalive.changed", "sessionId": id})
	}
}

func (s *NativeService) publishKeepAliveAlert(id, reason, detail string) {
	message := detail
	if name := s.cachedTitle(id); name != "" {
		message = fmt.Sprintf("会话「%s」：%s", name, detail)
	}
	s.bus.Publish("keepalive", map[string]any{
		"type": "keepalive.alert", "sessionId": id, "reason": reason,
		"title": "缓存保活已停止", "severity": "warning", "message": message,
	})
}

func (s *NativeService) isIdleKeepAliveProtecting(ctx context.Context, settings AutomationSettings, id string, now time.Time) bool {
	return s.isIdleKeepAliveProtectingWithPrefetch(ctx, settings, id, now, nil)
}

func (s *NativeService) isIdleKeepAliveProtectingWithPrefetch(ctx context.Context, settings AutomationSettings, id string, now time.Time, prefetch *automationTickPrefetch) bool {
	if s.isIdleKeepAliveInFlight(id) {
		return true
	}
	record, err := prefetch.recordFor(ctx, s, id)
	enabled, limit := effectiveIdleConfig(settings, record)
	if err != nil || !enabled {
		return false
	}
	snapshot, ok := s.automationSnapshot(id)
	if !ok || sessionIsArchivedOrDone(snapshot.session) || idleKeepAliveBlocked(snapshot, prefetch.liveFor(ctx, s, snapshot)) {
		return false
	}
	store := s.initializedCacheStore()
	if store == nil {
		return false
	}
	step, _, err := prefetch.lastStepFor(ctx, store, id)
	if err != nil {
		return false
	}
	s.observeRealStep(ctx, &record, step)
	leaseBinding, _ := parseKeepAliveLeaseBinding(record.BindingJSON)
	enabled, limit = effectiveIdleConfig(settings, record)
	if !enabled {
		return false
	}
	if record.Mode == IdleModeDefault {
		minCtx, _, _, maxSessions := boundedAutoKeepAlivePolicy(settings)
		if (!leaseBinding.Pinned && sessionContextTokens(snapshot.session, step) < minCtx) || record.StoppedReason != "" {
			return false
		}
		if isAutomaticKeepAlive(leaseBinding) && leaseBinding.AnchorTurnID != "" &&
			(step.TurnID == "" || step.TurnID == leaseBinding.AnchorTurnID) {
			return false
		}
		var activeAutoCount int
		if prefetch != nil && prefetch.activeAutoIDs != nil {
			activeAutoCount = len(prefetch.activeAutoIDs)
		} else {
			activeAutoCount = len(s.activeAutoKeepAliveLeaseIDs(ctx, now))
		}
		if activeAutoCount >= maxSessions {
			return false
		}
		if leaseBinding.Pinned {
			limit = keepAliveCountForDuration(pinnedKeepAliveMinutes(leaseBinding))
		}
	}
	policy := s.resolveSessionPolicy(ctx, snapshot, step, store, now)
	capacityOK, _, _, capacityReason := checkKeepAliveCapacityMargin(snapshot.session, step, s.cachedOfficialConfig(ctx, now), policy.Model, leaseBinding)
	decision := decideIdleKeepAlive(record, policy, now, limit, capacityOK, capacityReason)
	return record.StoppedReason != "quota_low" && decision.warm
}

const idleKeepAliveRetryDelay = 30 * time.Second

type idleKeepAliveJob struct {
	useFork       bool
	intentID      string
	leaseID       string
	sessionID     string
	preLastTurnID string
	message       string
	userMessageID string
	cwd           string
	priorStep     cache.Step
	before        sessionKeepAliveRecord
	estimate      int64
	actualTokens  int64
	settledUsage  *automationIntentUsage
	sentAt        time.Time
	sendNote      string
	binding       PrincipalBinding
}

func (s *NativeService) hasUnresolvedAutomationIntent(ctx context.Context, sessionID, leaseID, mode string, step cache.Step) bool {
	if s == nil || s.db == nil || strings.TrimSpace(sessionID) == "" {
		return false
	}
	rows, err := s.db.QueryContext(ctx, `SELECT kind,state,result,guard_json,created_at FROM automation_intents WHERE session_id=? AND state IN ('pending','acknowledged','sent','unknown','unconfirmed') ORDER BY created_at DESC,rowid DESC LIMIT 50`, sessionID)
	if err != nil {
		return true // fail closed on DB error
	}
	defer rows.Close()
	for rows.Next() {
		var kind, state, resultRaw, guardRaw, createdAt string
		if rows.Scan(&kind, &state, &resultRaw, &guardRaw, &createdAt) != nil {
			return true
		}
		if state == "pending" || state == "acknowledged" || state == "sent" {
			return true
		}
		if kind != "idle_keepalive" {
			return true
		}
		receipt, _ := parseAutomationIntentReceipt(resultRaw)
		var guard automationIntentGuard
		_ = json.Unmarshal([]byte(guardRaw), &guard)
		if guard.ForkAnchorTurnID != "" && step.TurnID != "" && step.TurnID != guard.ForkAnchorTurnID {
			if created := parseSortableOrRFC3339(createdAt); !created.IsZero() && step.At.After(created) {
				continue
			}
		}
		intentLease := firstNonEmpty(receipt.LeaseID, guard.LeaseID)
		if mode != IdleModeCount || strings.TrimSpace(leaseID) == "" || intentLease == "" || intentLease == leaseID {
			return true
		}
	}
	return rows.Err() != nil
}

func (s *NativeService) authorizeSingleAutoKeepAliveLease(
	ctx context.Context,
	settings AutomationSettings,
	id string,
	snapshot automationSnapshot,
	step cache.Step,
	store *cache.Store,
	now time.Time,
	persistStop bool,
) (sessionKeepAliveRecord, bool) {
	if !settings.IdleKeepAlive.Enabled || s.isSafe() || s.isAutomationPausedForSwitch() || s.isSessionRecoveryOwned(settings, id) || s.sessionAutomationHeld(ctx, id) {
		return sessionKeepAliveRecord{}, false
	}
	s.idleStateMu.Lock()
	record, err := s.loadSessionKeepAlive(ctx, id)
	s.idleStateMu.Unlock()
	if err != nil || record.Mode == IdleModeOff || strings.TrimSpace(record.LeaseID) != "" {
		return record, false
	}
	original := record
	s.observeRealStep(ctx, &record, step)
	prevBinding, hasPrevBinding := parseKeepAliveLeaseBinding(record.BindingJSON)
	isPinned := hasPrevBinding && prevBinding.Pinned
	if settings.IdleKeepAlive.PinnedOnly && !isPinned {
		return record, false
	}
	if record.Mode != IdleModeDefault || strings.TrimSpace(record.LeaseID) != "" || strings.TrimSpace(record.StoppedReason) != "" {
		return record, false
	}
	if hasPrevBinding && isAutomaticKeepAlive(prevBinding) && prevBinding.AnchorTurnID != "" {
		if step.TurnID == "" || step.TurnID == prevBinding.AnchorTurnID {
			return record, false
		}
	}
	minCtx, targetCount, maxDuration, maxSessions := boundedAutoKeepAlivePolicy(settings)
	leaseSource := "auto_bounded"
	if isPinned {
		pinnedMins := pinnedKeepAliveMinutes(prevBinding)
		targetCount = keepAliveCountForDuration(pinnedMins)
		maxDuration = time.Duration(pinnedMins) * time.Minute
		leaseSource = "pinned_auto"
	} else if sessionContextTokens(snapshot.session, step) < minCtx {
		return record, false
	}
	if s.hasUnresolvedAutomationIntent(ctx, id, record.LeaseID, record.Mode, step) {
		return record, false
	}
	if !isPinned && len(s.activeAutoKeepAliveLeaseIDs(ctx, now)) >= maxSessions {
		return record, false
	}
	policy := s.resolveSessionPolicy(ctx, snapshot, step, store, now)
	capacityOK, _, effectiveLimit, capacityReason := checkKeepAliveCapacityMargin(snapshot.session, step, s.cachedOfficialConfig(ctx, now), policy.Model, keepAliveLeaseBinding{})
	decision := decideIdleKeepAlive(record, policy, now, targetCount, capacityOK, capacityReason)
	if !decision.warm || decision.reason != "" {
		if persistStop {
			record.StoppedReason, record.StoppedDetail = decision.reason, decision.detail
			if record != original {
				s.saveKeepAliveChange(ctx, original, record, now)
			}
		}
		return record, false
	}
	loaded, err := s.readSession(ctx, id)
	if err != nil {
		return record, false
	}
	releaseGoal := s.holdIdleGoal(ctx, id, &loaded)
	if releaseGoal != nil {
		defer releaseGoal()
	}
	fresh := snapshotFromCache(loaded)
	if sessionIsArchivedOrDone(fresh.session) || idleKeepAliveBlocked(fresh, s.automationLive(ctx, fresh)) || !fresh.goalKnown || (fresh.goalEpoch != 0 && !s.liveGoalAllowsIdleKeepAlive(id, fresh.goalEpoch)) || len(loaded.turns) == 0 || s.isAutomationPausedForSwitch() || s.sessionAutomationHeld(ctx, id) {
		return record, false
	}
	if snapshot.session.UpdatedAt != fresh.session.UpdatedAt || snapshot.session.Model != fresh.session.Model {
		return record, false
	}
	lastTurn := loaded.turns[len(loaded.turns)-1]
	if lastTurn.Error != nil || fresh.quota ||
		strings.EqualFold(lastTurn.Status, "running") || strings.EqualFold(lastTurn.Status, "in_progress") ||
		strings.EqualFold(lastTurn.Status, "failed") || strings.EqualFold(lastTurn.Status, "error") ||
		strings.EqualFold(fresh.session.LastTurnReason, "failed") {
		return record, false
	}
	freshCapOK, _, freshLimit, freshCapReason := checkKeepAliveCapacityMargin(fresh.session, step, s.cachedOfficialConfig(ctx, now), policy.Model, keepAliveLeaseBinding{})
	if !freshCapOK {
		if persistStop {
			stopped := record
			stopped.StoppedReason = "context_limit"
			stopped.StoppedDetail = freshCapReason
			s.saveKeepAliveChange(ctx, original, stopped, now)
			return stopped, false
		}
		return record, false
	}
	if freshLimit > 0 {
		effectiveLimit = freshLimit
	}
	liveBinding, principalOK, principalErr := s.resolveLivePrincipalBinding(ctx)
	if policy.ProviderType == ProviderTypeSubscription && (principalErr != nil || !principalOK) {
		return record, false
	}
	if low, _, detail := s.checkIdleQuotaGuardWithOptions(ctx, settings, policy, liveBinding, false, true, now); low {
		if persistStop {
			reason := "quota_low"
			if strings.Contains(detail, "钱包") {
				reason = "wallet_unauthorized"
			}
			stopped := record
			stopped.StoppedReason = reason
			stopped.StoppedDetail = detail
			anchorTurnID := firstNonEmpty(step.TurnID, lastTurn.TurnID)
			if encoded, encErr := json.Marshal(keepAliveLeaseBinding{
				Principal:             liveBinding,
				LeaseSource:           leaseSource,
				ModelID:               policy.Model,
				AllowWallet:           false,
				CreatedAt:             storage.SortableTime(now),
				AnchorTurnID:          anchorTurnID,
				AnchorAt:              record.AnchorAt,
				Pinned:                isPinned,
				PinnedDurationMinutes: prevBinding.PinnedDurationMinutes,
			}); encErr == nil {
				stopped.BindingJSON = string(encoded)
			}
			s.saveKeepAliveChange(ctx, original, stopped, now)
			return stopped, false
		}
		return record, false
	}
	if !isPinned && len(s.activeAutoKeepAliveLeaseIDs(ctx, now)) >= maxSessions {
		return record, false
	}
	if (fresh.goalEpoch != 0 && !s.liveGoalAllowsIdleKeepAlive(id, fresh.goalEpoch)) || s.sessionAutomationHeld(ctx, id) {
		return record, false
	}
	anchorTurnID := firstNonEmpty(step.TurnID, lastTurn.TurnID)
	maxCtx := resolveEffectiveModelContextLimit(fresh.session, s.cachedOfficialConfig(ctx, now), policy.Model, keepAliveLeaseBinding{})
	if maxCtx <= 0 {
		maxCtx = effectiveLimit
	}
	encodedBinding, encErr := json.Marshal(keepAliveLeaseBinding{
		Principal:             liveBinding,
		LeaseSource:           leaseSource,
		ModelID:               policy.Model,
		MaxContextTokens:      maxCtx,
		AllowWallet:           false,
		CreatedAt:             storage.SortableTime(now),
		AnchorTurnID:          anchorTurnID,
		AnchorAt:              record.AnchorAt,
		Pinned:                isPinned,
		PinnedDurationMinutes: prevBinding.PinnedDurationMinutes,
	})
	if encErr != nil {
		return record, false
	}
	leased := record
	leased.Mode = IdleModeCount
	leased.TargetCount = targetCount
	leased.LeaseID = "lease_" + security.Random()[:16]
	leased.UntilAt = storage.SortableTime(now.Add(maxDuration))
	leased.BindingJSON = string(encodedBinding)
	leased.UsedCount = 0
	leased.Misses = 0
	leased.SpentTokens = 0
	leased.RetryAt = ""
	leased.LastPrompt = ""
	leased.LastResult = ""
	leased.LastNote = ""
	leased.StoppedReason = ""
	leased.StoppedDetail = ""
	if !s.saveKeepAliveChange(ctx, original, leased, now) {
		return record, false
	}
	return leased, true
}

func (s *NativeService) authorizeBoundedAutoKeepAliveLeasesWithPrefetch(ctx context.Context, settings AutomationSettings, now time.Time, prefetch *automationTickPrefetch) {
	if prefetch != nil {
		prefetch.autoAuthorized = true
	}
	if !settings.IdleKeepAlive.Enabled || s.isSafe() || s.isAutomationPausedForSwitch() {
		return
	}
	store := s.initializedCacheStore()
	if store == nil {
		return
	}
	minCtx, _, _, maxSessions := boundedAutoKeepAlivePolicy(settings)
	var activeAuto map[string]bool
	if prefetch != nil && prefetch.activeAutoIDs != nil {
		activeAuto = prefetch.activeAutoIDs
	} else {
		activeAuto = s.activeAutoKeepAliveLeaseIDs(ctx, now)
	}
	if len(activeAuto) >= maxSessions {
		return
	}
	type autoCandidate struct {
		id           string
		snapshot     automationSnapshot
		step         cache.Step
		ctxTokens    int64
		lastActivity time.Time
	}
	var candidates []autoCandidate
	for _, id := range s.automationSessionIDs() {
		if s.isSessionRecoveryOwned(settings, id) {
			continue
		}
		snapshot, ok := s.automationSnapshot(id)
		if !ok || sessionIsArchivedOrDone(snapshot.session) || idleKeepAliveBlocked(snapshot, prefetch.liveFor(ctx, s, snapshot)) {
			continue
		}
		record, err := prefetch.recordFor(ctx, s, id)
		if err != nil || record.Mode == IdleModeOff || strings.TrimSpace(record.LeaseID) != "" {
			continue
		}
		prevBinding, hasPrevBinding := parseKeepAliveLeaseBinding(record.BindingJSON)
		isPinned := hasPrevBinding && prevBinding.Pinned
		if settings.IdleKeepAlive.PinnedOnly && !isPinned {
			continue
		}
		step, _, stepErr := prefetch.lastStepFor(ctx, store, id)
		if stepErr != nil {
			continue
		}
		ctxTokens := sessionContextTokens(snapshot.session, step)
		if !isPinned && ctxTokens < minCtx {
			continue
		}
		s.observeRealStep(ctx, &record, step)
		if record.Mode != IdleModeDefault || strings.TrimSpace(record.LeaseID) != "" || strings.TrimSpace(record.StoppedReason) != "" {
			continue
		}
		if hasPrevBinding && isAutomaticKeepAlive(prevBinding) && prevBinding.AnchorTurnID != "" {
			if step.TurnID == "" || step.TurnID == prevBinding.AnchorTurnID {
				continue
			}
		}
		policy := s.resolveSessionPolicy(ctx, snapshot, step, store, now)
		lastReq := parseSortableOrRFC3339(record.LastRequestAt)
		elapsed := now.Sub(lastReq)
		if lastReq.IsZero() || elapsed < 0 || elapsed >= time.Duration(policy.WindowMinutes)*time.Minute {
			continue
		}
		candidates = append(candidates, autoCandidate{
			id:           id,
			snapshot:     snapshot,
			step:         step,
			ctxTokens:    ctxTokens,
			lastActivity: maxTime(snapshot.lastActivity, step.At),
		})
	}
	slices.SortFunc(candidates, func(a, b autoCandidate) int {
		if a.ctxTokens != b.ctxTokens {
			if b.ctxTokens > a.ctxTokens {
				return 1
			}
			return -1
		}
		if !a.lastActivity.Equal(b.lastActivity) {
			if b.lastActivity.After(a.lastActivity) {
				return 1
			}
			return -1
		}
		return strings.Compare(a.id, b.id)
	})
	for _, cand := range candidates {
		if len(activeAuto) >= maxSessions {
			break
		}
		if leased, ok := s.authorizeSingleAutoKeepAliveLease(ctx, settings, cand.id, cand.snapshot, cand.step, store, now, true); ok {
			activeAuto[cand.id] = true
			if prefetch != nil && prefetch.records != nil {
				prefetch.records[cand.id] = leased
			}
		}
	}
}

func (s *NativeService) runIdleKeepAliveOnce(ctx context.Context, settings AutomationSettings, id string, now time.Time) (nextAt time.Time) {
	return s.runIdleKeepAliveOnceWithPrefetch(ctx, settings, id, now, nil)
}

func (s *NativeService) runIdleKeepAliveOnceWithPrefetch(ctx context.Context, settings AutomationSettings, id string, now time.Time, prefetch *automationTickPrefetch) (nextAt time.Time) {
	s.idleRunMu.Lock()
	defer s.idleRunMu.Unlock()
	if s.isAutomationPausedForSwitch() || s.isSessionRecoveryOwned(settings, id) {
		return
	}
	if s.isIdleKeepAliveInFlight(id) {
		return now.Add(automationScanInterval)
	}
	record, err := prefetch.recordFor(ctx, s, id)
	enabled, limit := effectiveIdleConfig(settings, record)
	if err != nil || !enabled {
		return
	}
	snapshot, ok := s.automationSnapshot(id)
	if !ok || sessionIsArchivedOrDone(snapshot.session) || idleKeepAliveBlocked(snapshot, prefetch.liveFor(ctx, s, snapshot)) {
		return
	}
	store, err := s.cacheStore()
	if err != nil {
		return
	}
	if prefetch == nil {
		if _, err = store.Scan(ctx, now, false); err != nil {
			return
		}
		s.reconcilePendingProbeUsage(ctx, now)
	}
	step, _, err := prefetch.lastStepFor(ctx, store, id)
	if err != nil {
		return
	}
	if record.Mode == IdleModeDefault {
		if prefetch != nil && prefetch.autoAuthorized {
			return
		}
		if leased, authorized := s.authorizeSingleAutoKeepAliveLease(ctx, settings, id, snapshot, step, store, now, true); authorized {
			record = leased
			limit = leased.TargetCount
		} else {
			return
		}
	}
	original := record
	s.observeRealStep(ctx, &record, step)
	policy := s.resolveSessionPolicy(ctx, snapshot, step, store, now)
	leaseBinding, hasLeaseBinding := parseKeepAliveLeaseBinding(record.BindingJSON)
	capacityOK, _, _, capacityReason := checkKeepAliveCapacityMargin(snapshot.session, step, s.cachedOfficialConfig(ctx, now), policy.Model, leaseBinding)
	decision := decideIdleKeepAlive(record, policy, now, limit, capacityOK, capacityReason)
	if record.StoppedReason == "quota_low" {
		return
	}
	record.StoppedReason, record.StoppedDetail = decision.reason, decision.detail
	if isKeepAliveTerminalStop(decision.reason) && record.Mode == IdleModeCount {
		record.LeaseID = ""
	}
	if record != original && !s.saveKeepAliveChange(ctx, original, record, now) {
		return
	}
	if !decision.due {
		if !decision.warm {
			return
		}
		lastRequest := parseSortableOrRFC3339(record.LastRequestAt)
		intervalAt := lastRequest.Add(time.Duration(policy.IntervalMinutes) * time.Minute)
		expiresAt := lastRequest.Add(time.Duration(policy.WindowMinutes) * time.Minute)
		if retryAt := parseSortableOrRFC3339(record.RetryAt); retryAt.After(intervalAt) && decision.reason != "count_exhausted" {
			intervalAt = retryAt
		}
		if intervalAt.Before(expiresAt) {
			return intervalAt
		}
		return expiresAt
	}
	nextAt = now.Add(automationScanInterval)

	// Prepare phase (NO automationMu, NO automationCommitWG).
	if s.sessionAutomationHeld(ctx, id) || s.hasUnresolvedAutomationIntent(ctx, id, record.LeaseID, record.Mode, step) {
		return
	}
	loaded, err := s.readSession(ctx, id)
	if err != nil {
		s.deferIdleKeepAlive(ctx, record, "暂时无法读取会话，稍后重试", now)
		return now.Add(idleKeepAliveRetryDelay)
	}
	releaseGoal := s.holdIdleGoal(ctx, id, &loaded)
	defer func() {
		if releaseGoal != nil {
			releaseGoal()
		}
	}()
	if releaseGoal != nil && loaded.goalKnown {
		// Subscription snapshots advance the revision. Start the commit guard
		// after those frames, and re-read the session against that revision.
		current, present := s.automationSnapshot(id)
		if !present || current.session.UpdatedAt != snapshot.session.UpdatedAt || current.session.Model != snapshot.session.Model ||
			current.session.CWD != snapshot.session.CWD || idleKeepAliveBlocked(current, s.automationLive(ctx, current)) || len(loaded.turns) == 0 {
			return
		}
		previousTurn := loaded.turns[len(loaded.turns)-1].TurnID
		snapshot = current
		loaded, err = s.readSession(ctx, id)
		if err != nil || len(loaded.turns) == 0 || loaded.turns[len(loaded.turns)-1].TurnID != previousTurn || loaded.session.CWD != snapshot.session.CWD {
			return
		}
	}
	fresh := snapshotFromCache(loaded)
	if sessionIsArchivedOrDone(fresh.session) || idleKeepAliveBlocked(fresh, s.automationLive(ctx, fresh)) || len(loaded.turns) == 0 || s.isAutomationPausedForSwitch() {
		return
	}
	if !fresh.goalKnown || (fresh.goalEpoch != 0 && !s.hasCurrentLiveGoalEpoch(fresh.goalEpoch)) {
		s.deferIdleKeepAlive(ctx, record, "暂时无法确认目标状态，稍后重试", now)
		return now.Add(idleKeepAliveRetryDelay)
	}
	if snapshot.session.UpdatedAt != fresh.session.UpdatedAt || snapshot.session.Model != fresh.session.Model {
		return
	}
	lastTurn := loaded.turns[len(loaded.turns)-1]
	if lastTurn.Error != nil || fresh.quota ||
		strings.EqualFold(lastTurn.Status, "running") || strings.EqualFold(lastTurn.Status, "in_progress") ||
		strings.EqualFold(lastTurn.Status, "failed") || strings.EqualFold(lastTurn.Status, "error") ||
		strings.EqualFold(fresh.session.LastTurnReason, "failed") {
		return
	}
	useFork := policy.Model == flashKeepAliveModel || step.Model == flashKeepAliveModel || fresh.session.Model == flashKeepAliveModel || fresh.sessionModel == flashKeepAliveModel
	forkAnchor := ""
	if useFork {
		if policy.Model != flashKeepAliveModel || policy.Provider != defaultManagedProviderID || step.Model != flashKeepAliveModel || step.TurnID == "" || lastTurn.TurnID == "" || (fresh.session.Model != "" && fresh.session.Model != flashKeepAliveModel) || (fresh.sessionModel != "" && fresh.sessionModel != flashKeepAliveModel) {
			s.deferIdleKeepAlive(ctx, record, "会话模型与最近请求不一致，暂缓保活", now)
			return now.Add(idleKeepAliveRetryDelay)
		}
		forkAnchor = step.TurnID
	}
	freshCapOK, _, _, freshCapReason := checkKeepAliveCapacityMargin(fresh.session, step, s.cachedOfficialConfig(ctx, now), policy.Model, leaseBinding)
	if !freshCapOK {
		stopped := record
		if stopped.Mode == IdleModeCount {
			stopped.LeaseID = ""
		}
		stopped.StoppedReason = "context_limit"
		stopped.StoppedDetail = freshCapReason
		s.saveKeepAliveChange(ctx, record, stopped, now)
		return
	}
	estimate := keepAliveTokenEstimate(fresh.session, step)
	liveBinding, principalOK, principalErr := s.resolveLivePrincipalBinding(ctx)
	if policy.ProviderType == ProviderTypeSubscription && (principalErr != nil || !principalOK) {
		s.deferIdleKeepAlive(ctx, record, "暂时无法核实当前订阅账号身份，稍后重试", now)
		return now.Add(idleKeepAliveRetryDelay)
	}
	if hasLeaseBinding && record.LeaseID != "" && !SameExecutionBinding(leaseBinding.Principal, liveBinding) {
		stopped := record
		stopped.LeaseID = ""
		stopped.StoppedReason = "binding_changed"
		stopped.StoppedDetail = "账号或工作区绑定已变化，原保活租约已失效"
		s.saveKeepAliveChange(ctx, record, stopped, now)
		return
	}
	if low, _, detail := s.checkIdleQuotaGuardWithOptions(ctx, settings, policy, liveBinding, leaseBinding.AllowWallet, false, now); low {
		stopped := record
		if stopped.Mode == IdleModeCount {
			stopped.LeaseID = ""
		}
		reason := "quota_low"
		if strings.Contains(detail, "钱包") {
			reason = "wallet_unauthorized"
		}
		stopped.StoppedReason = reason
		stopped.StoppedDetail = detail
		s.saveKeepAliveChange(ctx, record, stopped, now)
		return
	}
	latest, ok := s.automationSnapshot(id)
	if !ok || latest.revision != snapshot.revision || idleKeepAliveBlocked(latest, s.automationLive(ctx, latest)) {
		return
	}
	if fresh.goalEpoch != 0 && !s.liveGoalAllowsIdleKeepAlive(id, fresh.goalEpoch) {
		s.deferIdleKeepAlive(ctx, record, "暂时无法确认目标状态，稍后重试", now)
		return now.Add(idleKeepAliveRetryDelay)
	}

	if s.sessionAutomationHeld(ctx, id) {
		return
	}

	// Commit phase: enter barrier, acquire per-account consumption lock, reserve under automationMu.
	leaveCommit, entered := s.tryEnterAutomationCommit()
	if !entered {
		return
	}
	releaseConsume, locked := s.acquireAccountConsumeLock(principalKey(liveBinding.UserID, liveBinding.WorkspaceID))
	if !locked {
		leaveCommit()
		return now.Add(automationScanInterval)
	}
	s.automationMu.Lock()
	freshSettings, settingsErr := s.automationSettings(ctx)
	stillEnabled, _ := effectiveIdleConfig(freshSettings, record)
	if settingsErr != nil || !stillEnabled || s.isSafe() || s.isAutomationPausedForSwitch() || s.isSessionRecoveryOwned(freshSettings, id) || s.hasUnresolvedAutomationIntent(ctx, id, record.LeaseID, record.Mode, step) || (fresh.goalEpoch != 0 && !s.liveGoalAllowsIdleKeepAlive(id, fresh.goalEpoch)) {
		s.automationMu.Unlock()
		releaseConsume()
		leaveCommit()
		return
	}
	guardBytes, _ := json.Marshal(automationIntentGuard{
		Principal:        liveBinding,
		ForkAnchorTurnID: forkAnchor,
		LeaseID:          record.LeaseID,
		ExpectedTurnID:   lastTurn.TurnID,
		ExpectedRevision: contextRevision(fresh),
		ProviderID:       policy.Provider,
		AllowWallet:      leaseBinding.AllowWallet,
		OriginKind:       "keepalive_probe",
	})
	intent, inserted, err := s.beginAutomationWithGuard(ctx, "idle_keepalive", id, contextRevision(fresh), string(guardBytes), automationIntentReceipt{
		ForkProbe: useFork,
		LeaseID:   record.LeaseID,
		Origin:    "keepalive_probe",
		State:     "pending",
		Note:      "准备发送保活探针",
		UpdatedAt: storage.SortableTime(now),
	}, now)
	if err != nil || !inserted {
		s.automationMu.Unlock()
		releaseConsume()
		leaveCommit()
		return
	}
	message := idleKeepAlivePrompt + " #" + intent.ID
	before := record
	record.LastPrompt, record.LastResult, record.LastNote = message, keepAliveSent, "请求已提交，正在核对缓存结果"
	record.LastKeepAliveAt, record.RetryAt = storage.SortableTime(now), ""
	record.UsedCount++
	record.SpentTokens += estimate
	if !s.saveKeepAliveChange(ctx, before, record, now) {
		_ = s.updateAutomationReceipt(ctx, intent.ID, "cancelled", automationIntentReceipt{
			State:     "cancelled",
			Note:      "候选已发生变化",
			UpdatedAt: storage.SortableTime(now),
		}, now)
		s.automationMu.Unlock()
		releaseConsume()
		leaveCommit()
		return
	}
	s.automationMu.Unlock()

	s.setIdleInFlight(id, idleInFlightState{
		Fork:          useFork,
		IntentID:      intent.ID,
		LeaseID:       record.LeaseID,
		PreLastTurnID: lastTurn.TurnID,
	})
	job := idleKeepAliveJob{
		useFork:  useFork,
		intentID: intent.ID, leaseID: record.LeaseID, sessionID: id,
		preLastTurnID: lastTurn.TurnID,
		message:       message, cwd: fresh.session.CWD, priorStep: step,
		before: before, estimate: estimate, sentAt: now, binding: liveBinding,
	}
	releaseAfterSend := releaseGoal
	releaseGoal = nil
	s.wg.Add(1)
	go func() {
		defer s.wg.Done()
		if releaseAfterSend != nil {
			defer releaseAfterSend()
		}
		s.sendIdleKeepAlive(job, leaveCommit, releaseConsume)
	}()
	return
}

func (s *NativeService) saveKeepAliveChange(ctx context.Context, before, after sessionKeepAliveRecord, now time.Time) bool {
	s.idleStateMu.Lock()
	current, err := s.loadSessionKeepAlive(ctx, before.SessionID)
	if err == nil && current == before {
		err = s.saveSessionKeepAlive(ctx, after, now)
	} else {
		s.idleStateMu.Unlock()
		return false
	}
	s.idleStateMu.Unlock()
	if err != nil {
		return false
	}
	if after.StoppedReason != before.StoppedReason && shouldPublishKeepAliveAlert(after.StoppedReason) {
		s.publishKeepAliveAlert(after.SessionID, after.StoppedReason, after.StoppedDetail)
	}
	if after.StoppedReason != before.StoppedReason || after.AnchorAt != before.AnchorAt || after.LeaseID != before.LeaseID {
		s.publishSessionKeepAliveUpdate(ctx, after.SessionID, now)
	}
	return true
}

func (s *NativeService) deferIdleKeepAlive(ctx context.Context, record sessionKeepAliveRecord, note string, now time.Time) {
	after := record
	after.RetryAt, after.LastNote = storage.SortableTime(now.Add(idleKeepAliveRetryDelay)), note
	s.saveKeepAliveChange(ctx, record, after, now)
}

func (s *NativeService) sendIdleKeepAlive(job idleKeepAliveJob, leaveCommit, releaseConsume func()) {
	commitDone := false
	releaseCommit := func() {
		if commitDone {
			return
		}
		commitDone = true
		if releaseConsume != nil {
			releaseConsume()
		}
		if leaveCommit != nil {
			leaveCommit()
		}
	}
	defer func() {
		releaseCommit()
		s.clearIdleInFlight(job.sessionID)
		ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
		defer cancel()
		s.publishSessionKeepAliveUpdate(ctx, job.sessionID, time.Now().UTC())
	}()
	ctx, cancel := context.WithTimeout(s.ctx, 10*time.Second)
	settings, err := s.automationSettings(ctx)
	record, recordErr := s.loadSessionKeepAlive(ctx, job.sessionID)
	snapshot, found := s.automationSnapshot(job.sessionID)
	enabled, limit := effectiveIdleConfig(settings, record)
	if err != nil || recordErr != nil || !enabled || record.LeaseID != job.leaseID || record.UsedCount > limit || record.AnchorAt != job.before.AnchorAt || !found || idleKeepAliveBlocked(snapshot, s.automationLive(ctx, snapshot)) || s.isSafe() || s.isAutomationPausedForSwitch() {
		cancel()
		s.finishIdleKeepAlive(job, "", "cancelled", "发送前会话或设置发生变化", "", false, true)
		return
	}
	loaded, err := s.readSession(ctx, job.sessionID)
	latest := snapshotFromCache(loaded)
	if err != nil || !latest.goalKnown || (latest.goalEpoch != 0 && !s.liveGoalAllowsIdleKeepAlive(job.sessionID, latest.goalEpoch)) || sessionIsArchivedOrDone(latest.session) || idleKeepAliveBlocked(latest, s.automationLive(ctx, latest)) ||
		latest.session.CWD != job.cwd || latest.session.Model != snapshot.session.Model || latest.session.UpdatedAt != snapshot.session.UpdatedAt ||
		len(loaded.turns) == 0 || loaded.turns[len(loaded.turns)-1].TurnID != job.preLastTurnID || s.isAutomationPausedForSwitch() {
		cancel()
		s.finishIdleKeepAlive(job, "", "cancelled", "发送前无法确认会话仍处于原空闲回合，稍后重试", "", false, true)
		return
	}
	settings, err = s.automationSettings(ctx)
	record, recordErr = s.loadSessionKeepAlive(ctx, job.sessionID)
	enabled, limit = effectiveIdleConfig(settings, record)
	if err != nil || recordErr != nil || !enabled || record.LeaseID != job.leaseID || record.LastPrompt != job.message ||
		record.UsedCount > limit || record.AnchorAt != job.before.AnchorAt || isKeepAliveTerminalStop(record.StoppedReason) ||
		s.isSafe() || s.isAutomationPausedForSwitch() || s.isSessionRecoveryOwned(settings, job.sessionID) {
		cancel()
		s.finishIdleKeepAlive(job, "", "cancelled", "发送前会话或设置发生变化", "", false, true)
		return
	}
	if record.Mode == IdleModeCount && record.UntilAt != "" && !time.Now().Before(parseSortableOrRFC3339(record.UntilAt)) {
		cancel()
		s.finishIdleKeepAlive(job, "", "cancelled", "已达到本次保活截止时间", "until_expired", false, true)
		return
	}
	if latest.goalEpoch != 0 && !s.liveGoalAllowsIdleKeepAlive(job.sessionID, latest.goalEpoch) {
		cancel()
		s.finishIdleKeepAlive(job, "", "cancelled", "发送前无法确认目标状态，稍后重试", "", false, true)
		return
	}
	releaseSession, err := s.beginSessionAutomation(ctx, job.sessionID)
	if err != nil {
		cancel()
		s.finishIdleKeepAlive(job, "", "cancelled", firstNonEmpty(err.Error(), "会话已暂停自动操作或接管状态不可核实"), "", false, true)
		return
	}
	if job.useFork {
		cancel()
		s.sendForkKeepAlive(job, latest.session.UpdatedAt, func() {
			if releaseSession != nil {
				releaseSession()
			}
			releaseCommit()
		})
		return
	}
	body := map[string]any{"content": []any{map[string]string{"type": "text", "text": job.message}}}
	raw, err := s.kap.Request(ctx, http.MethodPost, "/sessions/"+url.PathEscape(job.sessionID)+"/prompts", body)
	if releaseSession != nil {
		releaseSession()
	}
	cancel()
	if err != nil {
		var transport *kapTransportError
		var native *NativeError
		switch {
		case errors.As(err, &native) && native.Status == http.StatusTooManyRequests:
			s.finishIdleKeepAlive(job, "", "failed", "保活探针触发 429 限流，已停止保活", "probe_429", false, false)
			return
		case errors.As(err, &native) && native.Status >= 400 && native.Status < 500 && native.Status != http.StatusRequestTimeout:
			s.finishIdleKeepAlive(job, "", "failed", "官方暂未接受请求，稍后重试", "", true, true)
			return
		case errors.As(err, &transport) && !transport.sent:
			s.finishIdleKeepAlive(job, "", "failed", "网络连接暂时不可用，稍后重试", "", true, true)
			return
		default:
			job.sendNote = "发送结果暂不可确认"
		}
	} else {
		var response struct {
			UserMessageID string `json:"user_message_id"`
		}
		_ = json.Unmarshal(raw, &response)
		job.userMessageID = response.UserMessageID
	}
	s.setIdleInFlight(job.sessionID, idleInFlightState{
		IntentID:      job.intentID,
		LeaseID:       job.leaseID,
		PreLastTurnID: job.preLastTurnID,
		UserMessageID: job.userMessageID,
	})
	ackCtx, ackCancel := context.WithTimeout(context.Background(), 3*time.Second)
	ackNote := "保活请求已发送，等待核对缓存用量"
	if job.sendNote != "" {
		ackNote = job.sendNote + "，正在查找对应回合"
	}
	ackState := keepAliveSent
	if job.sendNote != "" {
		ackState = keepAliveUnknown
	}
	_ = s.updateAutomationReceipt(ackCtx, job.intentID, ackState, automationIntentReceipt{
		LeaseID:       job.leaseID,
		Origin:        "keepalive_probe",
		UserMessageID: job.userMessageID,
		State:         ackState,
		Note:          ackNote,
		UpdatedAt:     storage.SortableTime(time.Now().UTC()),
	}, time.Now().UTC())
	s.publishAutomationReceipt("idle_keepalive", job.sessionID, ackState, ackNote)
	s.publishSessionKeepAliveUpdate(ackCtx, job.sessionID, job.sentAt)
	ackCancel()
	// Release commit barrier and consumption lock once outbound POST + receipt persistence finished.
	releaseCommit()
	s.completeIdleKeepAlive(job)
}

func isIdleKeepAliveTurn(turn NativeTurn, job idleKeepAliveJob) bool {
	if turn.TurnID == "" || turn.TurnID == job.preLastTurnID {
		return false
	}
	count := 0
	for _, item := range turn.Items {
		if item.Type != "user_message" {
			continue
		}
		if strings.TrimSpace(item.Text) != job.message || (job.userMessageID != "" && item.ItemID != job.userMessageID) {
			return false
		}
		count++
	}
	return count == 1
}

func findIdleKeepAliveTurn(turns []NativeTurn, job idleKeepAliveJob) (NativeTurn, bool) {
	for i := len(turns) - 1; i >= 0; i-- {
		if turns[i].TurnID == job.preLastTurnID {
			break
		}
		if isIdleKeepAliveTurn(turns[i], job) {
			return turns[i], i == len(turns)-1 && i > 0 && turns[i-1].TurnID == job.preLastTurnID
		}
	}
	return NativeTurn{}, false
}

func turnHasToolCall(turn NativeTurn) bool {
	for _, item := range turn.Items {
		if item.Type == "tool_call" {
			return true
		}
	}
	return false
}

func turnHasSettledOutput(turn NativeTurn) bool {
	if turn.Error != nil {
		return true
	}
	for _, item := range turn.Items {
		if item.Type == "assistant_message" {
			return true
		}
	}
	return false
}

func turnReportedOutputTokens(turn NativeTurn) int64 {
	var total int64
	for _, step := range turn.Steps {
		if step.Usage != nil {
			total += step.Usage.Output
		}
	}
	if total == 0 && turn.Usage != nil {
		total = turn.Usage.Output
	}
	return total
}

func (s *NativeService) completeIdleKeepAlive(job idleKeepAliveJob) {
	ctx, cancel := context.WithTimeout(s.ctx, s.keepAliveWindow())
	defer cancel()
	poll := time.NewTicker(s.idleKeepAlivePoll())
	defer poll.Stop()
	var turn NativeTurn
	for {
		select {
		case <-ctx.Done():
			state, note := keepAliveUnknown, "保活回合未在核对窗口内完成，等待下一次真实请求"
			if turn.TurnID != "" {
				settleCtx, settleCancel := context.WithTimeout(context.Background(), 5*time.Second)
				if evidence, evidenceNote := s.settleKeepAliveTurnUsage(settleCtx, &job, turn.TurnID); evidenceNote != "" {
					state, note = evidence, suffixKeepAliveNote(evidenceNote, "保活回合未在核对窗口内完成，等待下一次真实请求")
				}
				settleCancel()
			}
			s.finishIdleKeepAlive(job, turn.TurnID, state, note, "unconfirmed", false, false)
			return
		case <-poll.C:
		}
		loaded, err := s.readSession(ctx, job.sessionID)
		if err != nil {
			continue
		}
		candidate, isLast := findIdleKeepAliveTurn(loaded.turns, job)
		if candidate.TurnID == "" {
			continue
		}
		turn = candidate
		s.setIdleInFlight(job.sessionID, idleInFlightState{
			IntentID:      job.intentID,
			LeaseID:       job.leaseID,
			PreLastTurnID: job.preLastTurnID,
			UserMessageID: job.userMessageID,
			TurnID:        turn.TurnID,
		})
		if !isLast {
			state, evidence := s.settleKeepAliveTurnUsage(ctx, &job, turn.TurnID)
			s.finishIdleKeepAlive(job, turn.TurnID, state, suffixKeepAliveNote(evidence, "保活后已有新回合，保留当前对话"), "", false, false)
			return
		}
		snapshot := snapshotFromCache(loaded)
		if !idleKeepAliveBlocked(snapshot, s.automationLive(ctx, snapshot)) && turnHasSettledOutput(turn) {
			break
		}
	}
	state, evidence := s.settleKeepAliveTurnUsage(ctx, &job, turn.TurnID)
	if turnHasToolCall(turn) {
		s.finishIdleKeepAlive(job, turn.TurnID, state, suffixKeepAliveNote(evidence, "保活回合触发工具，已停止保活"), "tool_call", false, false)
		return
	}
	if turn.Error != nil && turn.Error.StatusCode == http.StatusTooManyRequests {
		s.finishIdleKeepAlive(job, turn.TurnID, state, suffixKeepAliveNote(evidence, "保活探针返回 429 限流，已停止保活"), "probe_429", false, false)
		return
	}
	totalOutput := turnReportedOutputTokens(turn)
	if job.settledUsage != nil {
		totalOutput = job.settledUsage.Output
	}
	if totalOutput > keepAliveMaxProbeOutput {
		s.finishIdleKeepAlive(job, turn.TurnID, state, suffixKeepAliveNote(evidence, "本次探针输出超出保活预算"), "output_exceeded", false, false)
		return
	}
	if job.settledUsage == nil || job.settledUsage.Coverage == nil || state == keepAliveUnknown {
		note := firstNonEmpty(evidence, "保活回合尚无可核实的缓存用量，已停止后续保活")
		s.finishIdleKeepAlive(job, turn.TurnID, state, note, "unconfirmed", false, false)
		return
	}
	if *job.settledUsage.Coverage < keepAliveMinCoverage {
		s.finishIdleKeepAlive(job, turn.TurnID, state, evidence, "coverage_low", false, false)
		return
	}
	if turn.Error != nil {
		s.finishIdleKeepAlive(job, turn.TurnID, state, suffixKeepAliveNote(evidence, "保活回合返回异常状态，已停止保活"), "unconfirmed", false, false)
		return
	}
	note := evidence
	if note == "" {
		note = "保活回合已核对"
	}
	s.finishIdleKeepAlive(job, turn.TurnID, state, note, "", false, false)
}

func formatCoverageEvidence(cov cache.StepCacheCoverage, step cache.Step) (state, note string) {
	if cov.Reported != cache.Reported || cov.Coverage == nil {
		return keepAliveUnknown, "保活请求未提供可核实的缓存用量"
	}
	pct := *cov.Coverage * 100
	if *cov.Coverage < keepAliveMinCoverage {
		if step.InputCacheRead == 0 {
			return keepAliveMiss, fmt.Sprintf("保活请求未读取缓存（观测覆盖率 %.1f%% 低于 50%%），已停止保活", pct)
		}
		return keepAliveMiss, fmt.Sprintf("保活请求缓存覆盖率 %.1f%% 低于 50%%，已停止保活", pct)
	}
	return keepAliveHit, fmt.Sprintf("保活请求读取了缓存（观测覆盖率 %.1f%%）", pct)
}

func (s *NativeService) settleKeepAliveTurnUsage(ctx context.Context, job *idleKeepAliveJob, turnID string) (state, note string) {
	state = keepAliveUnknown
	store := s.initializedCacheStore()
	if store == nil || turnID == "" {
		return state, ""
	}
	_, _ = store.Scan(ctx, time.Now().UTC(), true)
	found, err := store.MainStepsForTurn(ctx, job.sessionID, turnID)
	if err != nil {
		return state, ""
	}
	attributable := make([]cache.Step, 0, len(found))
	for _, step := range found {
		if step.StepUUID != job.priorStep.StepUUID {
			attributable = append(attributable, step)
		}
	}
	if len(attributable) == 0 {
		return state, ""
	}
	reportsCache := job.priorStep.Model == attributable[0].Model && (job.priorStep.InputCacheRead > 0 || job.priorStep.InputCacheCreation > 0)
	cov := cache.EvaluateTurnCacheCoverage(attributable, reportsCache)
	state, note = formatCoverageEvidence(cov, attributable[0])
	usage := &automationIntentUsage{
		InputOther:         attributable[0].InputOther,
		InputCacheRead:     attributable[0].InputCacheRead,
		InputCacheCreation: attributable[0].InputCacheCreation,
		Output:             cov.Output,
		Coverage:           cov.Coverage,
		Model:              attributable[0].Model,
	}
	for _, step := range attributable {
		job.actualTokens += step.InputOther + step.InputCacheRead + step.InputCacheCreation + step.Output
	}
	job.settledUsage = usage
	return state, note
}

func suffixKeepAliveNote(evidence, tail string) string {
	if evidence == "" {
		return tail
	}
	return evidence + "。" + tail
}

func (s *NativeService) finishIdleKeepAlive(job idleKeepAliveJob, turnID, state, note, stopReason string, retry, release bool) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	now := time.Now().UTC()
	var alert string
	s.idleStateMu.Lock()
	record, err := s.loadSessionKeepAlive(ctx, job.sessionID)
	if err == nil && record.LastPrompt == job.message && record.LeaseID == job.leaseID {
		if turnID != "" {
			record.LastKeepAliveTurnID = turnID
		}
		if record.AnchorAt == job.before.AnchorAt {
			if !release {
				record.LastResult, record.LastNote = state, note
			} else {
				record.LastResult, record.LastNote = job.before.LastResult, note
			}
			switch state {
			case keepAliveHit:
				record.Misses = 0
				record.LastRequestAt = storage.SortableTime(job.sentAt)
				record.AnchorSource = "client_submit"
			case keepAliveMiss:
				record.Misses++
				record.LastRequestAt = storage.SortableTime(job.sentAt)
				record.AnchorSource = "client_submit"
				if stopReason == "" {
					stopReason = "coverage_low"
				}
			}
			if release {
				record.UsedCount = job.before.UsedCount
				record.SpentTokens = job.before.SpentTokens
				record.LastPrompt, record.LastKeepAliveAt = job.before.LastPrompt, job.before.LastKeepAliveAt
			} else {
				record.SpentTokens = job.before.SpentTokens + max(job.estimate, job.actualTokens)
			}
			if (retry || release || state == keepAliveUnknown) && !isKeepAliveTerminalStop(stopReason) {
				record.RetryAt = storage.SortableTime(maxTime(now, job.sentAt).Add(idleKeepAliveRetryDelay))
			}
			if stopReason != "" && record.StoppedReason != stopReason {
				record.StoppedReason, record.StoppedDetail = stopReason, note
				if record.Mode == IdleModeCount && isKeepAliveTerminalStop(stopReason) {
					record.LeaseID = ""
				}
				if shouldPublishKeepAliveAlert(stopReason) {
					alert = stopReason
				}
			}
		}
		err = s.saveSessionKeepAlive(ctx, record, now)
	}
	s.idleStateMu.Unlock()
	if err == nil && alert != "" {
		s.publishKeepAliveAlert(job.sessionID, alert, note)
	}
	anomalous := !release && (isAnomalyStopReason(stopReason) || state == keepAliveUnknown)
	_ = s.updateAutomationReceipt(ctx, job.intentID, state, automationIntentReceipt{
		LeaseID:       job.leaseID,
		Origin:        "keepalive_probe",
		UserMessageID: job.userMessageID,
		TurnID:        turnID,
		State:         state,
		Note:          note,
		Usage:         job.settledUsage,
		Anomaly:       anomalous,
		AnomalyReason: stopReason,
		UpdatedAt:     storage.SortableTime(now),
	}, now)
	s.publishAutomationReceipt("idle_keepalive", job.sessionID, state, note)
}

func (s *NativeService) terminateLeaseOnProbe429(sessionID, intentID, leaseID, turnID string) {
	if s == nil || s.db == nil || strings.TrimSpace(sessionID) == "" {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	now := time.Now().UTC()
	note := "保活探针返回 429 限流，已停止保活"
	var stoppedAlert bool
	s.idleStateMu.Lock()
	record, err := s.loadSessionKeepAlive(ctx, sessionID)
	if err == nil {
		sameLease := leaseID == "" || record.LeaseID == leaseID
		if sameLease && (record.LeaseID != "" || record.Mode == IdleModeDefault) && record.StoppedReason != "probe_429" {
			if record.Mode == IdleModeCount {
				record.LeaseID = ""
			}
			record.StoppedReason = "probe_429"
			record.StoppedDetail = note
			record.LastResult = keepAliveUnknown
			record.LastNote = note
			if turnID != "" {
				record.LastKeepAliveTurnID = turnID
			}
			if saveErr := s.saveSessionKeepAlive(ctx, record, now); saveErr == nil {
				stoppedAlert = true
			}
		}
	}
	s.idleStateMu.Unlock()
	if intentID != "" {
		_ = s.updateAutomationReceipt(ctx, intentID, "failed", automationIntentReceipt{
			LeaseID:       leaseID,
			Origin:        "keepalive_probe",
			TurnID:        turnID,
			State:         "failed",
			Note:          note,
			Anomaly:       true,
			AnomalyReason: "probe_429",
			UpdatedAt:     storage.SortableTime(now),
		}, now)
	}
	if stoppedAlert {
		s.publishKeepAliveAlert(sessionID, "probe_429", note)
		s.publishSessionKeepAliveUpdate(ctx, sessionID, now)
	}
}

func (s *NativeService) reconcilePendingProbeUsage(ctx context.Context, now time.Time) {
	if s == nil || s.db == nil {
		return
	}
	store := s.initializedCacheStore()
	if store == nil {
		return
	}
	cutoff := storage.SortableTime(now.Add(-24 * time.Hour))
	rows, err := s.db.QueryContext(ctx, `SELECT id,session_id,state,created_at,result,guard_json FROM automation_intents WHERE kind='idle_keepalive' AND updated_at>=? AND state IN ('unknown','unconfirmed','sent') ORDER BY created_at DESC,rowid DESC LIMIT 50`, cutoff)
	if err != nil {
		return
	}
	type candidate struct {
		id, sessionID, state, createdAt, resultRaw, guardRaw string
	}
	var list []candidate
	for rows.Next() {
		var c candidate
		if rows.Scan(&c.id, &c.sessionID, &c.state, &c.createdAt, &c.resultRaw, &c.guardRaw) == nil {
			list = append(list, c)
		}
	}
	rows.Close()
	for _, c := range list {
		// Do not touch intents currently driven by an active in-flight poller.
		if s.isIdleKeepAliveInFlight(c.sessionID) {
			continue
		}
		receipt, _ := parseAutomationIntentReceipt(c.resultRaw)
		if receipt.Usage != nil {
			continue
		}
		var guard automationIntentGuard
		_ = json.Unmarshal([]byte(c.guardRaw), &guard)
		if guard.ForkAnchorTurnID != "" || receipt.ProbeSessionID != "" {
			if receipt.AnomalyReason == "restart_unconfirmed" {
				s.reconcileRestartedFork(ctx, now, c.sessionID, c.id, guard, receipt)
			}
			continue
		}
		if receipt.TurnID == "" {
			s.mu.Lock()
			cachedTurns := append([]NativeTurn(nil), s.cache[c.sessionID].turns...)
			s.mu.Unlock()
			var matchedTurnID string
			matches := 0
			for _, turn := range cachedTurns {
				if turn.TurnID == "" {
					continue
				}
				for _, item := range turn.Items {
					if item.Type != "user_message" {
						continue
					}
					if (receipt.UserMessageID != "" && item.ItemID == receipt.UserMessageID) ||
						(func() bool { tok, ok := extractKeepAliveIntentToken(item.Text); return ok && tok == c.id }()) {
						matchedTurnID = turn.TurnID
						matches++
						break
					}
				}
			}
			if matches == 1 {
				receipt.TurnID = matchedTurnID
			}
		}
		if receipt.TurnID == "" {
			continue
		}
		steps, stepErr := store.MainStepsForTurn(ctx, c.sessionID, receipt.TurnID)
		if stepErr != nil || len(steps) == 0 {
			continue
		}
		attributable := steps
		reportsCache := false
		if model := strings.TrimSpace(attributable[0].Model); model != "" && model != cache.ModelUnknown {
			var reported int
			if qErr := s.db.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM cache_steps WHERE session_id=? AND agent='main' AND model=? AND turn_id<>? AND (input_cache_read>0 OR input_cache_creation>0))`,
				c.sessionID, model, receipt.TurnID).Scan(&reported); qErr == nil && reported == 1 {
				reportsCache = true
			} else if qErr := s.db.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM cache_steps WHERE model=? AND turn_id<>? AND (input_cache_read>0 OR input_cache_creation>0))`,
				model, receipt.TurnID).Scan(&reported); qErr == nil && reported == 1 {
				reportsCache = true
			}
		}
		cov := cache.EvaluateTurnCacheCoverage(attributable, reportsCache)
		usage := &automationIntentUsage{
			InputOther:         attributable[0].InputOther,
			InputCacheRead:     attributable[0].InputCacheRead,
			InputCacheCreation: attributable[0].InputCacheCreation,
			Output:             cov.Output,
			Coverage:           cov.Coverage,
			Model:              attributable[0].Model,
			LateReconciled:     true,
		}
		anomalous := receipt.Anomaly
		anomalyReason := receipt.AnomalyReason
		nextState := c.state
		nextNote := receipt.Note
		if cov.Output > keepAliveMaxProbeOutput {
			anomalous = true
			if anomalyReason == "" {
				anomalyReason = "output_exceeded"
			}
		} else if cov.Coverage != nil && *cov.Coverage < keepAliveMinCoverage {
			anomalous = true
			if anomalyReason == "" {
				anomalyReason = "coverage_low"
			}
			nextState = keepAliveMiss
		} else if cov.Coverage != nil {
			state, evidence := formatCoverageEvidence(cov, attributable[0])
			if c.state == "sent" {
				nextState = state
			}
			if evidence != "" {
				nextNote = suffixKeepAliveNote(evidence, receipt.Note)
			}
		}
		_ = s.updateAutomationReceipt(ctx, c.id, nextState, automationIntentReceipt{
			LeaseID:       firstNonEmpty(receipt.LeaseID, guard.LeaseID),
			Origin:        "keepalive_probe",
			UserMessageID: receipt.UserMessageID,
			TurnID:        receipt.TurnID,
			State:         nextState,
			Note:          nextNote,
			Usage:         usage,
			Anomaly:       anomalous,
			AnomalyReason: anomalyReason,
			UpdatedAt:     storage.SortableTime(now),
		}, now)
	}
}

func extractKeepAliveIntentToken(text string) (string, bool) {
	trimmed := strings.TrimSpace(text)
	prefix := idleKeepAlivePrompt + " #"
	if !strings.HasPrefix(trimmed, prefix) {
		return "", false
	}
	token := strings.TrimSpace(strings.TrimPrefix(trimmed, prefix))
	if token == "" || strings.ContainsAny(token, " \t\n\r") {
		return "", false
	}
	return token, true
}

func buildTurnOriginFromIntent(id, rowState, resultRaw, guardRaw string, turn *NativeTurn) *NativeTurnOrigin {
	receipt, _ := parseAutomationIntentReceipt(resultRaw)
	var guard automationIntentGuard
	_ = json.Unmarshal([]byte(guardRaw), &guard)
	kind := firstNonEmpty(receipt.Origin, guard.OriginKind)
	if kind == "" {
		kind = "keepalive_probe"
	}
	state := firstNonEmpty(receipt.State, rowState)
	leaseID := firstNonEmpty(receipt.LeaseID, guard.LeaseID)
	anomalous := receipt.Anomaly || receipt.AttributionCertainty == "uncertain_cross_switch" || state == keepAliveUnknown || state == "unconfirmed"
	anomalyReason := receipt.AnomalyReason
	if anomalyReason == "" && receipt.AttributionCertainty == "uncertain_cross_switch" {
		anomalyReason = "uncertain_cross_switch"
	}
	if receipt.Usage != nil {
		if receipt.Usage.Output > keepAliveMaxProbeOutput {
			anomalous = true
			if anomalyReason == "" {
				anomalyReason = "output_exceeded"
			}
		} else if receipt.Usage.Coverage != nil && *receipt.Usage.Coverage < keepAliveMinCoverage {
			anomalous = true
			if anomalyReason == "" {
				anomalyReason = "coverage_low"
			}
		}
	}
	if turn != nil {
		if turnHasToolCall(*turn) {
			anomalous = true
			if anomalyReason == "" {
				anomalyReason = "tool_call"
			}
		}
		if turn.Error != nil {
			anomalous = true
			if anomalyReason == "" {
				if turn.Error.StatusCode == http.StatusTooManyRequests {
					anomalyReason = "probe_429"
				} else {
					anomalyReason = "turn_error"
				}
			}
		}
		if turnReportedOutputTokens(*turn) > keepAliveMaxProbeOutput {
			anomalous = true
			if anomalyReason == "" {
				anomalyReason = "output_exceeded"
			}
		}
	}
	if anomalous && anomalyReason == "" && (state == keepAliveUnknown || state == "unconfirmed") {
		anomalyReason = "unconfirmed"
	}
	return &NativeTurnOrigin{
		Kind:          kind,
		IntentID:      id,
		LeaseID:       leaseID,
		State:         state,
		Anomalous:     anomalous,
		AnomalyReason: anomalyReason,
	}
}

func (s *NativeService) turnOriginForSessionTurn(sessionID, turnID, userMessageID string) *NativeTurnOrigin {
	if s == nil || s.db == nil || strings.TrimSpace(sessionID) == "" {
		return nil
	}
	turnID = strings.TrimSpace(turnID)
	userMessageID = strings.TrimSpace(userMessageID)
	if turnID == "" && userMessageID == "" {
		return nil
	}
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	rows, err := s.db.QueryContext(ctx, `SELECT id,state,result,guard_json FROM automation_intents WHERE kind='idle_keepalive' AND session_id=? ORDER BY created_at DESC,rowid DESC LIMIT 200`, sessionID)
	if err != nil {
		return nil
	}
	defer rows.Close()
	for rows.Next() {
		var id, rowState, resultRaw, guardRaw string
		if rows.Scan(&id, &rowState, &resultRaw, &guardRaw) != nil {
			continue
		}
		receipt, _ := parseAutomationIntentReceipt(resultRaw)
		if receipt.ForkProbe || receipt.ProbeSessionID != "" {
			continue
		}
		if (turnID != "" && strings.TrimSpace(receipt.TurnID) == turnID) ||
			(userMessageID != "" && strings.TrimSpace(receipt.UserMessageID) == userMessageID) {
			return buildTurnOriginFromIntent(id, rowState, resultRaw, guardRaw, nil)
		}
	}
	return nil
}

func (s *NativeService) loadSessionTurnOrigins(sessionID string, turns []NativeTurn) map[string]*NativeTurnOrigin {
	if s == nil || s.db == nil || strings.TrimSpace(sessionID) == "" || len(turns) == 0 {
		return nil
	}
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	rows, err := s.db.QueryContext(ctx, `SELECT id,state,result,guard_json FROM automation_intents WHERE kind='idle_keepalive' AND session_id=? ORDER BY created_at DESC,rowid DESC LIMIT 200`, sessionID)
	if err != nil {
		return nil
	}
	defer rows.Close()
	type intentRow struct {
		id, rowState, resultRaw, guardRaw string
		receipt                           automationIntentReceipt
		guard                             automationIntentGuard
		claimed                           bool
	}
	var intents []*intentRow
	for rows.Next() {
		var r intentRow
		if rows.Scan(&r.id, &r.rowState, &r.resultRaw, &r.guardRaw) != nil {
			continue
		}
		r.receipt, _ = parseAutomationIntentReceipt(r.resultRaw)
		if r.receipt.ForkProbe || r.receipt.ProbeSessionID != "" {
			continue
		}
		_ = json.Unmarshal([]byte(r.guardRaw), &r.guard)
		intents = append(intents, &r)
	}
	if len(intents) == 0 {
		return nil
	}

	origins := make(map[string]*NativeTurnOrigin)
	type turnUserMeta struct {
		turn       NativeTurn
		userMsgID  string
		userText   string
		singleUser bool
	}
	turnMetas := make([]turnUserMeta, len(turns))
	for i, turn := range turns {
		meta := turnUserMeta{turn: turn}
		userCount := 0
		for _, item := range turn.Items {
			if item.Type == "user_message" {
				meta.userMsgID = strings.TrimSpace(item.ItemID)
				meta.userText = item.Text
				userCount++
			}
		}
		meta.singleUser = userCount == 1
		turnMetas[i] = meta
		if turn.TurnID == "" {
			continue
		}
		for _, in := range intents {
			if in.receipt.TurnID != "" && in.receipt.TurnID == turn.TurnID {
				origins[turn.TurnID] = buildTurnOriginFromIntent(in.id, in.rowState, in.resultRaw, in.guardRaw, &turnMetas[i].turn)
				in.claimed = true
				break
			}
			if meta.singleUser && meta.userMsgID != "" && in.receipt.UserMessageID == meta.userMsgID {
				origins[turn.TurnID] = buildTurnOriginFromIntent(in.id, in.rowState, in.resultRaw, in.guardRaw, &turnMetas[i].turn)
				in.claimed = true
				break
			}
		}
	}

	// Pass 2: unique correlated intent.ID fallback when ACK lost (no user_message_id and no turn_id yet).
	for _, in := range intents {
		if in.claimed || in.receipt.UserMessageID != "" || in.receipt.TurnID != "" {
			continue
		}
		var matches []int
		for i, meta := range turnMetas {
			if meta.turn.TurnID == "" || origins[meta.turn.TurnID] != nil || !meta.singleUser {
				continue
			}
			if in.guard.ExpectedTurnID != "" && meta.turn.TurnID == in.guard.ExpectedTurnID {
				continue
			}
			if token, ok := extractKeepAliveIntentToken(meta.userText); ok && token == in.id {
				matches = append(matches, i)
			}
		}
		if len(matches) == 1 {
			idx := matches[0]
			origins[turnMetas[idx].turn.TurnID] = buildTurnOriginFromIntent(in.id, in.rowState, in.resultRaw, in.guardRaw, &turnMetas[idx].turn)
			in.claimed = true
		} else if len(matches) > 1 {
			for _, idx := range matches {
				origins[turnMetas[idx].turn.TurnID] = &NativeTurnOrigin{
					Kind:          "keepalive_probe",
					IntentID:      in.id,
					LeaseID:       firstNonEmpty(in.receipt.LeaseID, in.guard.LeaseID),
					State:         keepAliveUnknown,
					Anomalous:     true,
					AnomalyReason: "ambiguous_attribution",
				}
			}
		}
	}
	return origins
}

func maxTime(a, b time.Time) time.Time {
	if a.After(b) {
		return a
	}
	return b
}

func (s *NativeService) sessionKeepAliveView(ctx context.Context, sessionID string, now time.Time) (SessionKeepAliveView, error) {
	id := strings.TrimSpace(sessionID)
	if id == "" {
		return SessionKeepAliveView{}, errors.New("缺少会话 ID")
	}
	settings, err := s.automationSettings(ctx)
	if err != nil {
		return SessionKeepAliveView{}, err
	}
	record, err := s.loadSessionKeepAlive(ctx, id)
	if err != nil {
		return SessionKeepAliveView{}, err
	}
	snapshot, ok := s.automationSnapshot(id)
	if !ok {
		if raw, getErr := s.kap.Request(ctx, http.MethodGet, "/sessions/"+url.PathEscape(id), nil); getErr == nil {
			snapshot.session, _ = mapNativeSession(raw)
		}
	}
	store := s.initializedCacheStore()
	if store == nil {
		store = cache.OpenMetrics(s.db)
	}
	var step cache.Step
	if store != nil {
		step, _, _ = store.LastMainStep(ctx, id)
	}
	enabled, limit := effectiveIdleConfig(settings, record)
	inFlight := s.isIdleKeepAliveInFlight(id)
	policy := s.resolveSessionPolicy(ctx, snapshot, step, store, now)
	estimate := keepAliveTokenEstimate(snapshot.session, step)
	state, label, tone := KeepAliveStateDisabled, "未启用", "muted"
	var remaining *int
	reason, detail := "", ""
	var contextTokens int64
	var contextLimit *int64
	if snapshot.session.Usage != nil {
		contextTokens = snapshot.session.Usage.ContextTokens
		contextLimit = snapshot.session.Usage.ContextLimit
	}
	leaseBinding, hasBinding := parseKeepAliveLeaseBinding(record.BindingJSON)
	var cfgSnapshot map[string]any
	s.idleMu.Lock()
	cfgSnapshot = s.idleConfigCache
	s.idleMu.Unlock()
	capacityOK, _, effectiveLimit, capacityReason := checkKeepAliveCapacityMargin(snapshot.session, step, cfgSnapshot, policy.Model, leaseBinding)
	if effectiveLimit > 0 && contextLimit == nil {
		effectiveLimitCopy := effectiveLimit
		contextLimit = &effectiveLimitCopy
	}
	if enabled {
		if !inFlight {
			s.observeRealStep(ctx, &record, step)
		}
		count := max(0, limit-record.UsedCount)
		remaining = &count
		state, label, tone = KeepAliveStateActive, "保活中", "ok"
		decision := decideIdleKeepAlive(record, policy, now, limit, capacityOK, capacityReason)
		reason, detail = decision.reason, decision.detail
		if record.StoppedReason == "quota_low" || record.StoppedReason == "wallet_unauthorized" {
			reason, detail = record.StoppedReason, record.StoppedDetail
		}
		if sessionIsArchivedOrDone(snapshot.session) {
			reason, detail = "archived", "会话已归档或完成"
		}
		if inFlight {
			reason, detail = "", "正在核对本次保活请求"
		}
	} else if record.StoppedReason != "" {
		reason, detail = record.StoppedReason, record.StoppedDetail
	}
	if reason != "" {
		state, label, tone = KeepAliveStateStopped, "已停止", "warn"
	}
	var bindingEpoch uint64
	if hasBinding {
		bindingEpoch = leaseBinding.Principal.BindingEpoch
	}

	var lastCoverage *float64
	var lastOutputTokens *int64
	anomaly := isAnomalyStopReason(reason)
	if s.db != nil {
		var latestRaw string
		if qErr := s.db.QueryRowContext(ctx, `SELECT result FROM automation_intents WHERE kind='idle_keepalive' AND session_id=? ORDER BY created_at DESC,rowid DESC LIMIT 1`, id).Scan(&latestRaw); qErr == nil {
			receipt, _ := parseAutomationIntentReceipt(latestRaw)
			if receipt.Usage != nil {
				lastCoverage = receipt.Usage.Coverage
				out := receipt.Usage.Output
				lastOutputTokens = &out
			}
			if receipt.Anomaly && (record.LeaseID == "" || receipt.LeaseID == record.LeaseID) {
				anomaly = true
			}
		}
	}

	walletStatus := ""
	if policy.ProviderType == ProviderTypeSubscription {
		walletStatus = "unknown"
		if s.quota != nil {
			s.quota.mu.Lock()
			code := s.quota.codeUsage
			s.quota.mu.Unlock()
			if code != nil {
				cs := code.State()
				if cs.Status == "ok" && !cs.Stale {
					if ws := accountWalletFromCodeWallet(cs.Wallet, ""); ws != nil && ws.Status != "" {
						walletStatus = ws.Status
					}
				}
			}
		}
	} else if policy.ProviderType != "" {
		walletStatus = "not_applicable"
	}

	return SessionKeepAliveView{
		SessionID: id, State: state, Mode: record.Mode, TargetCount: record.TargetCount,
		EffectiveEnabled: enabled, EffectiveLimit: limit, UsedCount: record.UsedCount, RemainingCount: remaining,
		StatusLabel: label, StatusTone: tone, LastResult: record.LastResult, LastResultLabel: formatKeepAliveResultLabel(record.LastResult),
		LastNote: record.LastNote, LastKeepAliveAt: record.LastKeepAliveAt, StoppedReason: reason, StoppedDetail: detail,
		EstimatedTokens: estimate, BudgetTokens: effectiveLimit, SpentTokens: record.SpentTokens, Policy: policy, InFlight: inFlight,
		GlobalEnabled: settings.IdleKeepAlive.Enabled, GlobalCount: settings.IdleKeepAlive.DefaultCount,
		LeaseID: record.LeaseID, UntilAt: record.UntilAt, LeaseSource: leaseBinding.LeaseSource, AnchorSource: record.AnchorSource,
		BindingEpoch: bindingEpoch, ContextTokens: contextTokens, ContextLimit: contextLimit,
		CompactionHintThreshold: keepAliveCompactionHintLimit, SuggestManualCompaction: contextTokens >= keepAliveCompactionHintLimit,
		LastCoverage: lastCoverage, LastOutputTokens: lastOutputTokens, Anomaly: anomaly, WalletStatus: walletStatus,
		Pinned: leaseBinding.Pinned, PinnedDurationMinutes: leaseBinding.PinnedDurationMinutes,
	}, nil
}

func formatKeepAliveResultLabel(state string) string {
	switch state {
	case keepAliveSent, "acknowledged":
		return "已发送"
	case keepAliveHit, "verified":
		return "命中"
	case keepAliveMiss, "invalid":
		return "未命中"
	case "":
		return "尚未发送"
	default:
		return "未确认"
	}
}

func (s *NativeService) setSessionKeepAlive(ctx context.Context, input map[string]any) (SessionKeepAliveView, error) {
	id, mode := stringInput(input, "id"), stringInput(input, "mode")
	if id == "" {
		return SessionKeepAliveView{}, errors.New("缺少会话 ID")
	}
	if mode != IdleModeDefault && mode != IdleModeOff && mode != IdleModeCount && mode != "pin" {
		return SessionKeepAliveView{}, errors.New("保活模式无效")
	}
	now := time.Now().UTC()
	settings, _ := s.automationSettings(ctx)
	allowWallet, _ := input["allowWallet"].(bool)

	var leaseID string
	var untilAt string
	var newLeaseBinding keepAliveLeaseBinding
	var admissionReason string
	var admissionDetail string
	var derivedCount int
	var durationMinutes int
	pin, hasPin := input["pinned"].(bool)
	if mode == "pin" && !hasPin {
		return SessionKeepAliveView{}, errors.New("缺少常驻标记")
	}

	if mode == IdleModeCount {
		targetCount := intInput(input, "targetCount", 0)
		durationMinutes = intInput(input, "durationMinutes", 0)
		if _, supplied := input["durationMinutes"]; supplied && (durationMinutes <= 0 || durationMinutes > 480) {
			return SessionKeepAliveView{}, errors.New("手动保活持续时长须为 1–480 分钟")
		}
		if targetCount == 0 && durationMinutes > 0 {
			derivedCount = keepAliveCountForDuration(durationMinutes)
		}
		if targetCount != 0 && (targetCount < idleKeepAliveMinCount || targetCount > idleKeepAliveMaxCount) {
			return SessionKeepAliveView{}, errors.New("单会话保活次数须为 1–20 次")
		}
		untilTime := now.Add(2 * time.Hour)
		if rawUntil := stringInput(input, "untilAt"); rawUntil != "" {
			parsed, parseErr := time.Parse(time.RFC3339Nano, rawUntil)
			if parseErr != nil {
				parsed, parseErr = time.Parse(time.RFC3339, rawUntil)
			}
			if parseErr != nil || !parsed.After(now) {
				return SessionKeepAliveView{}, errors.New("手动保活截止时间无效或已过期")
			}
			untilTime = parsed.UTC()
		} else if durationMinutes > 0 {
			untilTime = now.Add(time.Duration(durationMinutes) * time.Minute)
		}
		if untilTime.Sub(now) > 8*time.Hour {
			return SessionKeepAliveView{}, errors.New("手动保活持续时长不能超过 8 小时（480 分钟）")
		}
		untilAt = storage.SortableTime(untilTime)

		snapshot, ok := s.automationSnapshot(id)
		var anchorTurnID string
		if !ok {
			if loaded, readErr := s.readSession(ctx, id); readErr == nil {
				snapshot = snapshotFromCache(loaded)
				if len(loaded.turns) > 0 {
					anchorTurnID = loaded.turns[len(loaded.turns)-1].TurnID
				}
			} else if raw, getErr := s.kap.Request(ctx, http.MethodGet, "/sessions/"+url.PathEscape(id), nil); getErr == nil {
				snapshot.session, _ = mapNativeSession(raw)
			}
		} else {
			s.mu.Lock()
			if cached, exists := s.cache[id]; exists && len(cached.turns) > 0 {
				anchorTurnID = cached.turns[len(cached.turns)-1].TurnID
			}
			s.mu.Unlock()
		}
		store := s.initializedCacheStore()
		var lastStep cache.Step
		if store != nil {
			lastStep, _, _ = store.LastMainStep(ctx, id)
			if anchorTurnID == "" && lastStep.TurnID != "" {
				anchorTurnID = lastStep.TurnID
			}
		}
		policy := s.resolveSessionPolicy(ctx, snapshot, lastStep, store, now)
		liveBinding, principalOK, principalErr := s.resolveLivePrincipalBinding(ctx)
		if policy.ProviderType == ProviderTypeSubscription {
			if principalErr != nil || !principalOK {
				admissionReason = "quota_low"
				admissionDetail = "无法核实当前订阅账号身份绑定，已拒绝开启保活"
			} else {
				blocked, _, detail := s.checkIdleQuotaGuardWithOptions(ctx, settings, policy, liveBinding, allowWallet, true, now)
				if blocked {
					if strings.Contains(detail, "钱包") {
						admissionReason = "wallet_unauthorized"
					} else {
						admissionReason = "quota_low"
					}
					admissionDetail = detail
				}
			}
		}
		if admissionReason == "" {
			leaseID = "lease_" + security.Random()[:16]
			maxCtx := resolveEffectiveModelContextLimit(snapshot.session, s.cachedOfficialConfig(ctx, now), policy.Model, keepAliveLeaseBinding{})
			newLeaseBinding = keepAliveLeaseBinding{
				Principal:        liveBinding,
				LeaseSource:      "manual",
				ModelID:          policy.Model,
				MaxContextTokens: maxCtx,
				AllowWallet:      allowWallet,
				CreatedAt:        storage.SortableTime(now),
				AnchorTurnID:     anchorTurnID,
			}
		}
	}

	s.idleStateMu.Lock()
	record, err := s.loadSessionKeepAlive(ctx, id)
	if err == nil {
		binding, _ := parseKeepAliveLeaseBinding(record.BindingJSON)
		pinned, pinnedDuration := binding.Pinned, binding.PinnedDurationMinutes
		if hasPin {
			pinned = pin
		}
		if mins := intInput(input, "pinnedDurationMinutes", 0); mins > 0 {
			pinnedDuration = clampPinnedDurationMinutes(mins)
		} else if pinned && pinnedDuration <= 0 {
			pinnedDuration = pinnedKeepAliveMinutes(keepAliveLeaseBinding{PinnedDurationMinutes: durationMinutes})
		}
		if !pinned {
			pinnedDuration = 0
		}
		switch mode {
		case "pin":
			if pinned && !binding.Pinned && record.Mode == IdleModeOff {
				record.Mode = IdleModeDefault
			}
			if !pinned && binding.LeaseSource == "pinned_auto" {
				record.Mode = IdleModeDefault
				record.LeaseID, record.UntilAt = "", ""
			}
		case IdleModeCount:
			if derivedCount > 0 {
				record.TargetCount = derivedCount
			} else {
				record.TargetCount = intInput(input, "targetCount", record.TargetCount)
			}
			if record.TargetCount < idleKeepAliveMinCount || record.TargetCount > idleKeepAliveMaxCount {
				s.idleStateMu.Unlock()
				return SessionKeepAliveView{}, errors.New("单会话保活次数须为 1–20 次")
			}
			record.Mode = IdleModeCount
			if admissionReason != "" {
				record.LeaseID = ""
				record.UntilAt = ""
				record.StoppedReason = admissionReason
				record.StoppedDetail = admissionDetail
				binding = keepAliveLeaseBinding{}
			} else {
				record.LeaseID = leaseID
				record.UntilAt = untilAt
				binding = newLeaseBinding
				record.UsedCount = 0
				record.Misses = 0
				record.SpentTokens = 0
				record.RetryAt = ""
				record.LastPrompt = ""
				record.LastResult = ""
				record.LastNote = ""
				record.StoppedReason = ""
				record.StoppedDetail = ""
			}
		default:
			record.Mode = mode
			record.LeaseID = ""
			record.UntilAt = ""
			binding = keepAliveLeaseBinding{}
			if mode == IdleModeOff || record.StoppedReason == "legacy_until_removed" {
				record.StoppedReason, record.StoppedDetail = "", ""
			}
		}
		binding.Pinned, binding.PinnedDurationMinutes = pinned, pinnedDuration
		record.BindingJSON = ""
		if binding != (keepAliveLeaseBinding{}) {
			encoded, _ := json.Marshal(binding)
			record.BindingJSON = string(encoded)
		}
		err = s.saveSessionKeepAlive(ctx, record, now)
	}
	s.idleStateMu.Unlock()
	if err != nil {
		return SessionKeepAliveView{}, err
	}
	s.wakeAutomation()
	view, err := s.sessionKeepAliveView(ctx, id, now)
	if err == nil {
		s.bus.Publish("keepalive", map[string]any{"type": "keepalive.session", "sessionId": id, "view": view})
		s.bus.Publish("automation", map[string]any{"type": "keepalive.changed", "sessionId": id})
	}
	return view, err
}
