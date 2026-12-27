package desktop

import (
	"bytes"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"slices"
	"sort"
	"strings"
	"sync"
	"time"

	"enhancedkimi/internal/credentials"
	"enhancedkimi/internal/platform"
	"enhancedkimi/internal/quota"
	"enhancedkimi/internal/security"
	"enhancedkimi/internal/storage"
)

const (
	accountStatusReady           = "ready"
	accountStatusReloginRequired = "relogin_required"
	defaultManagedProviderID     = "managed:kimi-code"
	defaultManagedOAuthKey       = "kimi-code"
	defaultManagedOAuthHost      = "https://auth.kimi.com"
	defaultManagedBaseURL        = "https://api.kimi.com/coding/v1"
)

type SchedulerPauser interface {
	Pause() func()
}

type QuotaWindowStatus string

const (
	QuotaWindowKnown         QuotaWindowStatus = "known"
	QuotaWindowNotApplicable QuotaWindowStatus = "not_applicable"
	QuotaWindowUnknown       QuotaWindowStatus = "unknown"
)

type AccountQuotaWindow struct {
	Key              string            `json:"key"`
	Label            string            `json:"label,omitempty"`
	Status           QuotaWindowStatus `json:"status"`
	UsedRatio        *float64          `json:"usedRatio,omitempty"`
	UsedPercent      *float64          `json:"usedPercent,omitempty"`
	RemainingPercent *float64          `json:"remainingPercent,omitempty"`
	ResetAt          *string           `json:"resetAt,omitempty"`
	ObservedAt       string            `json:"observedAt,omitempty"`
}

type AccountWalletSummary struct {
	Present             bool     `json:"present"`
	Status              string   `json:"status"` // "disabled" | "enabled" | "unknown" | "not_applicable"
	BalanceCents        *float64 `json:"balanceCents,omitempty"`
	TotalCents          *float64 `json:"totalCents,omitempty"`
	Currency            *string  `json:"currency,omitempty"`
	MonthlyLimitCents   *float64 `json:"monthlyChargeLimitCents,omitempty"`
	MonthlyUsedCents    *float64 `json:"monthlyUsedCents,omitempty"`
	MonthlyLimitEnabled *bool    `json:"monthlyChargeLimitEnabled,omitempty"`
	ObservedAt          string   `json:"observedAt,omitempty"`
}

type AccountQuotaSummary struct {
	Status                string                        `json:"status"` // "ok" | "unknown" | "auth_rejected"
	Principal             *PrincipalBinding             `json:"principal,omitempty"`
	Limit5hUsed           *float64                      `json:"limit5hUsed,omitempty"`
	Limit7dUsed           *float64                      `json:"limit7dUsed,omitempty"`
	Limit5hReset          *string                       `json:"limit5hReset,omitempty"`
	Limit7dReset          *string                       `json:"limit7dReset,omitempty"`
	SevenDayApplicability QuotaWindowStatus             `json:"sevenDayApplicability,omitempty"`
	LimitMonthTotal       *AccountQuotaWindow           `json:"limitMonthTotal,omitempty"`
	LimitMonthCode        *AccountQuotaWindow           `json:"limitMonthCode,omitempty"`
	Windows               map[string]AccountQuotaWindow `json:"windows,omitempty"`
	Wallet                *AccountWalletSummary         `json:"wallet,omitempty"`
	CheckedAt             string                        `json:"checkedAt,omitempty"`
	Error                 string                        `json:"error,omitempty"`
}

type AccountProfile struct {
	UserID      string `json:"userId"`
	WorkspaceID string `json:"workspaceId,omitempty"`
	Nickname    string `json:"nickname"`
	Avatar      string `json:"avatar,omitempty"`
	Plan        string `json:"plan,omitempty"`
	Region      string `json:"region,omitempty"`
	Email       string `json:"email,omitempty"`
}

type AccountSummary struct {
	ID              string               `json:"id"`
	UserID          string               `json:"userId"`
	WorkspaceID     string               `json:"workspaceId,omitempty"`
	Label           string               `json:"label"`
	Nickname        string               `json:"nickname"`
	Avatar          string               `json:"avatar,omitempty"`
	Plan            string               `json:"plan,omitempty"`
	Region          string               `json:"region,omitempty"`
	Current         bool                 `json:"current"`
	Status          string               `json:"status"`
	StatusReason    string               `json:"statusReason,omitempty"`
	Quota           *AccountQuotaSummary `json:"quota,omitempty"`
	CredentialSaved bool                 `json:"credentialSaved"`
	Priority        int                  `json:"priority,omitempty"`
	UpdatedAt       string               `json:"updatedAt"`
}

type AccountBusySession struct {
	ID         string `json:"id"`
	Title      string `json:"title"`
	Reason     string `json:"reason"`
	Affected   bool   `json:"affected"`
	ImpactOnly bool   `json:"impactOnly,omitempty"`
	ProviderID string `json:"providerId,omitempty"`
}

type RelayCandidate struct {
	AccountID              string  `json:"accountId"`
	UserID                 string  `json:"userId"`
	Label                  string  `json:"label"`
	NewActivePenalty       int     `json:"newActivePenalty"`
	UserPriority           int     `json:"userPriority"`
	LongTermPressureBucket int     `json:"longTermPressureBucket"`
	NetExecutableWork      float64 `json:"netExecutableWork"`
	BottleneckRemaining    float64 `json:"bottleneckRemaining"`
	BottleneckWindow       string  `json:"bottleneckWindow,omitempty"`
}

type RelayWaitTarget struct {
	Available      bool   `json:"available"`
	Known          bool   `json:"known"`
	AccountID      string `json:"accountId,omitempty"`
	UserID         string `json:"userId,omitempty"`
	Label          string `json:"label,omitempty"`
	WaitUntil      string `json:"waitUntil,omitempty"`
	BlockingWindow string `json:"blockingWindow,omitempty"`
	Reason         string `json:"reason,omitempty"`
	NeedsRefresh   bool   `json:"needsRefresh,omitempty"`
}

type RelaySelectionResult struct {
	KeepCurrent     bool             `json:"keepCurrent"`
	Trigger         string           `json:"trigger,omitempty"`
	Selected        *RelayCandidate  `json:"selected,omitempty"`
	Candidates      []RelayCandidate `json:"candidates"`
	WaitTarget      *RelayWaitTarget `json:"waitTarget,omitempty"`
	LockedAccountID string           `json:"lockedAccountId,omitempty"`
	ExcludedByEvent []string         `json:"excludedByEvent,omitempty"`
}

type accountRelayState struct {
	Priorities       map[string]int      `json:"priorities,omitempty"`
	BackoffUntil     map[string]string   `json:"backoffUntil,omitempty"`
	LockedAccountID  string              `json:"lockedAccountId,omitempty"`
	LockedReason     string              `json:"lockedReason,omitempty"`
	LockedAt         string              `json:"lockedAt,omitempty"`
	AttemptedByEvent map[string][]string `json:"attemptedByEvent,omitempty"`
}

type relaySelectionRequest struct {
	RequiredModels        []string
	RequiredContextTokens int64
	AllowWallet           bool
	ReservePercent        float64
	NextSegmentPercent    float64
	ColdStartPercent      float64
	LongTermBudgetBand    float64
	Trigger               string
	EventKey              string
	Now                   time.Time
}

type AccountPendingSwitch struct {
	TargetID       string   `json:"targetId"`
	TargetLabel    string   `json:"targetLabel"`
	BusySessionIDs []string `json:"busySessionIds"`
	QueuedAt       string   `json:"queuedAt"`
}

type AccountAddFlow struct {
	Active           bool   `json:"active"`
	Mode             string `json:"mode"` // "add" | "relogin"
	PreviousUserID   string `json:"previousUserId,omitempty"`
	ReloginAccountID string `json:"reloginAccountId,omitempty"`
	StartedAt        string `json:"startedAt,omitempty"`

	reloginUserID    string
	reloginTokenHash string
}

type AccountsState struct {
	VaultUnlocked            bool                  `json:"vaultUnlocked"`
	VaultOSKeychain          bool                  `json:"vaultOsKeychain"`
	VaultOSKeychainAvailable bool                  `json:"vaultOsKeychainAvailable"`
	VaultOSKeychainRetryable bool                  `json:"vaultOsKeychainRetryable,omitempty"`
	VaultOSKeychainBackend   string                `json:"vaultOsKeychainBackend,omitempty"`
	LegacyPasswordVault      bool                  `json:"legacyPasswordVault"`
	SignedIn                 bool                  `json:"signedIn"`
	CurrentAccountID         string                `json:"currentAccountId,omitempty"`
	CurrentProfile           *AccountProfile       `json:"currentProfile,omitempty"`
	Accounts                 []AccountSummary      `json:"accounts"`
	PendingSwitch            *AccountPendingSwitch `json:"pendingSwitch,omitempty"`
	AddFlow                  *AccountAddFlow       `json:"addFlow,omitempty"`
	CLIRunning               bool                  `json:"cliRunning"`
	BindingEpoch             uint64                `json:"bindingEpoch,omitempty"`
	SourcePrincipal          *PrincipalBinding     `json:"sourcePrincipal,omitempty"`
	Relay                    *RelaySelectionResult `json:"relay,omitempty"`
	WaitTarget               *RelayWaitTarget      `json:"waitTarget,omitempty"`
}

type AccountSwitchPreflight struct {
	Target            AccountSummary       `json:"target"`
	VaultUnlocked     bool                 `json:"vaultUnlocked"`
	CanSwitch         bool                 `json:"canSwitch"`
	CanSwitchDirectly bool                 `json:"canSwitchDirectly,omitempty"`
	CanForceSwitch    bool                 `json:"canForceSwitch"`
	RequiresLogin     bool                 `json:"requiresLogin"`
	BusySessions      []AccountBusySession `json:"busySessions"`
	ImpactItems       []AccountBusySession `json:"impactItems"`
	SourcePrincipal   *PrincipalBinding    `json:"sourcePrincipal,omitempty"`
	BindingEpoch      uint64               `json:"bindingEpoch,omitempty"`
	TargetQuota       *AccountQuotaSummary `json:"targetQuota,omitempty"`
	WaitTarget        *RelayWaitTarget     `json:"waitTarget,omitempty"`
	Warnings          []string             `json:"warnings"`
	CLIRunning        bool                 `json:"cliRunning"`
	ActiveModel       string               `json:"activeModel,omitempty"`
	ModelMayDiffer    bool                 `json:"modelMayDiffer"`
}

type AccountSwitchResult struct {
	Switched             bool                  `json:"switched"`
	Queued               bool                  `json:"queued,omitempty"`
	Account              *AccountSummary       `json:"account,omitempty"`
	PendingSwitch        *AccountPendingSwitch `json:"pendingSwitch,omitempty"`
	SessionsCount        int                   `json:"sessionsCount,omitempty"`
	HostPID              int                   `json:"hostPid,omitempty"`
	Warnings             []string              `json:"warnings,omitempty"`
	BackupCleanupWarning string                `json:"backupCleanupWarning,omitempty"`
	RefreshAuth          bool                  `json:"refreshAuth"`
	BindingEpoch         uint64                `json:"bindingEpoch,omitempty"`
	Continued            bool                  `json:"continued,omitempty"`
	ContinueResult       any                   `json:"continueResult,omitempty"`
	ContinueError        string                `json:"continueError,omitempty"`
}

type storedKimiAccountSecret struct {
	RawCredential json.RawMessage `json:"rawCredential"`
	OAuthKey      string          `json:"oauthKey,omitempty"`
	OAuthHost     string          `json:"oauthHost,omitempty"`
	BaseURL       string          `json:"baseUrl,omitempty"`
}

type rawOAuthTokenFields struct {
	AccessToken  string `json:"access_token"`
	RefreshToken string `json:"refresh_token"`
	ExpiresAt    int64  `json:"expires_at"`
	ExpiresIn    int64  `json:"expires_in"`
	TokenType    string `json:"token_type"`
	Scope        string `json:"scope"`
}

type accountRow struct {
	ID                string
	UserID            string
	Label             string
	Nickname          string
	Avatar            string
	Plan              string
	Region            string
	OAuthKey          string
	OAuthHost         string
	BaseURL           string
	Status            string
	StatusReason      string
	QuotaJSON         string
	ModelsJSON        string
	LastSeenAt        string
	CreatedAt         string
	UpdatedAt         string
	CredentialVersion string
}

type pendingSwitchState struct {
	info        AccountPendingSwitch
	seq         uint64
	expectedPID int
	cancel      context.CancelFunc
}

var errAccountSwitchSuperseded = errors.New("账号切换请求已取消或已被新的切换取代")

func (s *NativeService) UseVault(vault *credentials.Vault) {
	s.mu.Lock()
	s.vault = vault
	if vault == nil {
		s.accountVault = nil
	} else {
		s.accountVault = vault.KimiAccountStore()
	}
	s.mu.Unlock()
	if vault != nil {
		vault.UseOnReset(s.resetAccountMetadata)
	}
}

func (s *NativeService) currentVault() *credentials.Vault {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.vault
}

func (s *NativeService) currentAccountVault() *credentials.KimiAccountVault {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.accountVault
}

func (s *NativeService) pauseForAccountSwitch() func() {
	s.commitGateMu.Lock()
	s.switchPauseCount++
	s.automationPausedForSwitch = true
	s.commitGateMu.Unlock()

	s.automationCommitWG.Wait()

	s.mu.Lock()
	sched := s.scheduler
	s.mu.Unlock()

	var resumeSched func()
	if pauser, ok := sched.(SchedulerPauser); ok {
		resumeSched = pauser.Pause()
	}
	var once sync.Once
	return func() {
		once.Do(func() {
			if resumeSched != nil {
				resumeSched()
			}
			s.commitGateMu.Lock()
			if s.switchPauseCount > 0 {
				s.switchPauseCount--
			}
			s.automationPausedForSwitch = s.switchPauseCount > 0
			s.commitGateMu.Unlock()
		})
	}
}

func (s *NativeService) isAutomationPausedForSwitch() bool {
	s.commitGateMu.Lock()
	paused := s.automationPausedForSwitch || s.switchPauseCount > 0
	s.commitGateMu.Unlock()
	return paused
}

var accountVaultRefPattern = regexp.MustCompile(`^[a-zA-Z0-9][a-zA-Z0-9._/-]{0,199}$`)

func accountVaultRefForVersion(id, credentialVersion string) string {
	trimmedID := strings.TrimSpace(id)
	ver := strings.TrimSpace(credentialVersion)
	ref := credentials.KimiAccountRefPrefix + trimmedID
	if ver != "" {
		ref += "/" + ver
	}
	if len(ref) > 200 || !accountVaultRefPattern.MatchString(ref) {
		return credentials.KimiAccountRefPrefix + trimmedID
	}
	return ref
}

func accountVaultRef(id string) string {
	return accountVaultRefForVersion(id, "")
}

func nextCredentialVersion() string {
	return "cv_" + security.Random()[:16]
}

func tokenFieldsDigest(fields rawOAuthTokenFields) string {
	sum := sha256.Sum256([]byte(strings.TrimSpace(fields.AccessToken) + "\x00" + strings.TrimSpace(fields.RefreshToken)))
	return hex.EncodeToString(sum[:])
}

func sanitizeOAuthKey(key string) string {
	trimmed := strings.TrimSpace(key)
	trimmed = strings.TrimPrefix(trimmed, "oauth/")
	trimmed = strings.TrimSuffix(trimmed, ".json")
	if trimmed == "" || trimmed == "." || trimmed == ".." || strings.ContainsAny(trimmed, `/\`) {
		return defaultManagedOAuthKey
	}
	base := strings.TrimSuffix(filepath.Base(trimmed), ".json")
	if base == "" || base == "." || base == ".." || strings.HasPrefix(base, ".") {
		return defaultManagedOAuthKey
	}
	return base
}

func isSyntheticAccountOAuthKey(key string) bool {
	return strings.HasPrefix(sanitizeOAuthKey(key), "kimi-code-acc_")
}

// canonicalManagedOAuthKey matches Kimi Code 1.7.0 / CLI 2.10.0 runtime key resolution:
// default CN endpoint maps to "kimi-code"; any custom oauthHost/baseURL maps to
// "kimi-code-env-" + sha256({"oauthHost":host,"baseUrl":base})[:16].
func canonicalManagedOAuthKey(oauthHost, baseURL string) string {
	host := strings.TrimRight(strings.TrimSpace(oauthHost), "/")
	if host == "" {
		host = defaultManagedOAuthHost
	}
	base := strings.TrimRight(strings.TrimSpace(baseURL), "/")
	if base == "" {
		base = defaultManagedBaseURL
	}
	if host == defaultManagedOAuthHost && base == defaultManagedBaseURL {
		return defaultManagedOAuthKey
	}
	payload, _ := json.Marshal(struct {
		OAuthHost string `json:"oauthHost"`
		BaseURL   string `json:"baseUrl"`
	}{
		OAuthHost: host,
		BaseURL:   base,
	})
	sum := sha256.Sum256(payload)
	return "kimi-code-env-" + hex.EncodeToString(sum[:])[:16]
}

// resolveManagedRuntimeOAuthKey maps legacy synthetic kimi-code-acc_<id> keys
// (created by v0.2.25-v0.2.29 and ignored by Kimi Code 1.7.0) back to the
// canonical key Kimi Code actually reads on disk, while preserving explicit
// non-synthetic keys ("kimi-code", "kimi-code-env-*", or custom keys).
func resolveManagedRuntimeOAuthKey(configuredKey, oauthHost, baseURL string) string {
	san := sanitizeOAuthKey(configuredKey)
	if isSyntheticAccountOAuthKey(san) {
		return canonicalManagedOAuthKey(oauthHost, baseURL)
	}
	return san
}

func (s *NativeService) kimiCredentialPath(oauthKey string) (string, error) {
	if s.kap == nil || strings.TrimSpace(s.kap.Home()) == "" {
		return "", errors.New("未配置 Kimi Code 数据目录")
	}
	key := sanitizeOAuthKey(oauthKey)
	return filepath.Join(s.kap.Home(), "credentials", key+".json"), nil
}

func (s *NativeService) kimiOAuthLockDir(oauthKey string) string {
	if s.kap == nil || strings.TrimSpace(s.kap.Home()) == "" {
		return ""
	}
	key := sanitizeOAuthKey(oauthKey)
	return filepath.Join(s.kap.Home(), "oauth", key+".lock")
}

// acquireOAuthRefreshLock takes a short-lived directory lock compatible with
// Kimi Code's proper-lockfile (~/.kimi-code/oauth/<key>.lock, stale=5s).
// It fails closed on timeout, cancellation, or filesystem errors so callers
// never race an active official refresh-token rotation.
// Callers MUST release it before making any KAP HTTP call (e.g. /oauth/userinfo)
// so official token refresh cannot deadlock against our lock.
func (s *NativeService) acquireOAuthRefreshLock(ctx context.Context, oauthKey string) (func(), error) {
	lockDir := s.kimiOAuthLockDir(oauthKey)
	if lockDir == "" {
		return nil, errors.New("未配置 Kimi Code 数据目录，无法获取 OAuth 刷新锁")
	}
	if err := os.MkdirAll(filepath.Dir(lockDir), 0o700); err != nil {
		return nil, fmt.Errorf("创建 OAuth 锁目录失败：%w", err)
	}
	timeout := s.oauthLockTimeout
	if timeout <= 0 {
		timeout = 3 * time.Second
	}
	deadline := time.Now().Add(timeout)
	busyErr := &NativeError{
		Code:    "OAUTH_LOCK_BUSY",
		Status:  http.StatusConflict,
		Message: "官方客户端正在刷新登录令牌，请稍后重试",
	}
	for {
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		err := os.Mkdir(lockDir, 0o700)
		if err == nil {
			var once sync.Once
			return func() {
				once.Do(func() {
					_ = os.Remove(lockDir)
				})
			}, nil
		}
		if !errors.Is(err, os.ErrExist) {
			return nil, fmt.Errorf("获取 OAuth 刷新锁失败：%w", err)
		}
		info, statErr := os.Stat(lockDir)
		if statErr != nil {
			if errors.Is(statErr, os.ErrNotExist) {
				if time.Now().Before(deadline) {
					continue
				}
				return nil, busyErr
			}
			return nil, fmt.Errorf("检查 OAuth 刷新锁失败：%w", statErr)
		}
		if time.Since(info.ModTime()) > 5*time.Second {
			_ = os.Remove(lockDir)
			if err := os.Mkdir(lockDir, 0o700); err == nil {
				var once sync.Once
				return func() {
					once.Do(func() {
						_ = os.Remove(lockDir)
					})
				}, nil
			}
			if time.Now().Before(deadline) {
				continue
			}
			return nil, busyErr
		}
		if !time.Now().Before(deadline) {
			return nil, busyErr
		}
		wait := 100 * time.Millisecond
		if remaining := time.Until(deadline); remaining < wait {
			wait = remaining
		}
		select {
		case <-ctx.Done():
			return nil, ctx.Err()
		case <-time.After(wait):
		}
	}
}

func writeFileAtomic0600(target string, data []byte) error {
	dir := filepath.Dir(target)
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return err
	}
	return platform.AtomicPrivateFile(target, data)
}

func writeAccountSwitchBackup(path string, data []byte) error {
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		return err
	}
	file, err := os.OpenFile(path, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o600)
	if err != nil {
		return err
	}
	_, writeErr := file.Write(data)
	if err := errors.Join(writeErr, file.Sync(), file.Close()); err != nil {
		return errors.Join(err, os.Remove(path))
	}
	return nil
}

func (s *NativeService) writeCredentialFile(target string, data []byte) error {
	if s.writeAccountFileHook != nil {
		return s.writeAccountFileHook(target, data)
	}
	return writeFileAtomic0600(target, data)
}

func (s *NativeService) readManagedProviderConfig(ctx context.Context) (oauthKey, oauthHost, baseURL string, exists bool, err error) {
	oauthKey = defaultManagedOAuthKey
	baseURL = defaultManagedBaseURL
	raw, err := s.kap.Request(ctx, http.MethodGet, "/config", nil)
	if err != nil {
		return oauthKey, oauthHost, baseURL, false, err
	}
	var cfg map[string]any
	if err := json.Unmarshal(raw, &cfg); err != nil {
		return oauthKey, oauthHost, baseURL, false, err
	}
	if cfg == nil {
		return oauthKey, oauthHost, baseURL, false, errors.New("官方供应商配置为空")
	}
	providers, ok := cfg["providers"].(map[string]any)
	if !ok && cfg["providers"] != nil {
		return oauthKey, oauthHost, baseURL, false, errors.New("官方供应商配置格式无效")
	}
	managed, ok := providers[defaultManagedProviderID].(map[string]any)
	if !ok && providers[defaultManagedProviderID] != nil {
		return oauthKey, oauthHost, baseURL, false, errors.New("官方账号供应商配置格式无效")
	}
	if managed == nil {
		return oauthKey, oauthHost, baseURL, false, nil
	}
	exists = true
	if u, _ := managed["baseUrl"].(string); strings.TrimSpace(u) != "" {
		baseURL = strings.TrimRight(strings.TrimSpace(u), "/")
	} else if u, _ := managed["base_url"].(string); strings.TrimSpace(u) != "" {
		baseURL = strings.TrimRight(strings.TrimSpace(u), "/")
	}
	if oauth, _ := managed["oauth"].(map[string]any); oauth != nil {
		if k, _ := oauth["key"].(string); strings.TrimSpace(k) != "" {
			oauthKey = sanitizeOAuthKey(k)
		}
		if h, _ := oauth["oauthHost"].(string); strings.TrimSpace(h) != "" {
			oauthHost = strings.TrimRight(strings.TrimSpace(h), "/")
		} else if h, _ := oauth["oauth_host"].(string); strings.TrimSpace(h) != "" {
			oauthHost = strings.TrimRight(strings.TrimSpace(h), "/")
		}
	}
	return oauthKey, oauthHost, baseURL, exists, nil
}

func (s *NativeService) readOfficialUserInfo(ctx context.Context) (*AccountProfile, int, string) {
	raw, err := s.kap.Request(ctx, http.MethodGet, "/oauth/userinfo", nil)
	if err != nil {
		var native *NativeError
		if errors.As(err, &native) {
			return nil, native.Status, native.Message
		}
		return nil, 0, err.Error()
	}
	var reply struct {
		Kind     string `json:"kind"`
		Status   int    `json:"status"`
		Message  string `json:"message"`
		UserInfo *struct {
			UserID        string `json:"userId"`
			UserIDSnake   string `json:"user_id"`
			WorkspaceID   string `json:"workspaceId"`
			WorkspaceSnk  string `json:"workspace_id"`
			TenantID      string `json:"tenantId"`
			TenantSnk     string `json:"tenant_id"`
			OrgID         string `json:"orgId"`
			OrgSnk        string `json:"organizationId"`
			Nickname      string `json:"nickname"`
			Avatar        string `json:"avatar"`
			Region        string `json:"region"`
			UserLevelName string `json:"userLevelName"`
			UserLevelSnk  string `json:"user_level_name"`
			Email         string `json:"email"`
		} `json:"userInfo"`
		UserID        string `json:"userId"`
		UserIDSnake   string `json:"user_id"`
		WorkspaceID   string `json:"workspaceId"`
		WorkspaceSnk  string `json:"workspace_id"`
		TenantID      string `json:"tenantId"`
		TenantSnk     string `json:"tenant_id"`
		OrgID         string `json:"orgId"`
		OrgSnk        string `json:"organizationId"`
		Nickname      string `json:"nickname"`
		Avatar        string `json:"avatar"`
		Region        string `json:"region"`
		UserLevelName string `json:"userLevelName"`
		UserLevelSnk  string `json:"user_level_name"`
		Email         string `json:"email"`
	}
	if json.Unmarshal(raw, &reply) != nil {
		return nil, 0, "官方用户信息格式无法识别"
	}
	if reply.Kind == "error" {
		return nil, reply.Status, firstNonEmpty(reply.Message, "未登录或令牌无效")
	}
	if reply.UserInfo != nil {
		uid := firstNonEmpty(reply.UserInfo.UserID, reply.UserInfo.UserIDSnake)
		if uid == "" {
			return nil, 0, "官方用户信息缺少账号标识"
		}
		wid := firstNonEmpty(reply.UserInfo.WorkspaceID, reply.UserInfo.WorkspaceSnk, reply.UserInfo.TenantID, reply.UserInfo.TenantSnk, reply.UserInfo.OrgID, reply.UserInfo.OrgSnk)
		return &AccountProfile{
			UserID:      uid,
			WorkspaceID: wid,
			Nickname:    firstNonEmpty(reply.UserInfo.Nickname, uid),
			Avatar:      strings.TrimSpace(reply.UserInfo.Avatar),
			Plan:        firstNonEmpty(reply.UserInfo.UserLevelName, reply.UserInfo.UserLevelSnk),
			Region:      strings.TrimSpace(reply.UserInfo.Region),
			Email:       strings.TrimSpace(reply.UserInfo.Email),
		}, http.StatusOK, ""
	}
	uid := firstNonEmpty(reply.UserID, reply.UserIDSnake)
	if uid == "" {
		return nil, 0, "当前未登录 Kimi Code 账号"
	}
	wid := firstNonEmpty(reply.WorkspaceID, reply.WorkspaceSnk, reply.TenantID, reply.TenantSnk, reply.OrgID, reply.OrgSnk)
	return &AccountProfile{
		UserID:      uid,
		WorkspaceID: wid,
		Nickname:    firstNonEmpty(reply.Nickname, uid),
		Avatar:      strings.TrimSpace(reply.Avatar),
		Plan:        firstNonEmpty(reply.UserLevelName, reply.UserLevelSnk),
		Region:      strings.TrimSpace(reply.Region),
		Email:       strings.TrimSpace(reply.Email),
	}, http.StatusOK, ""
}

func parseRawTokenFields(raw []byte) (rawOAuthTokenFields, error) {
	var fields rawOAuthTokenFields
	if len(raw) == 0 {
		return fields, errors.New("凭据文件为空")
	}
	if err := json.Unmarshal(raw, &fields); err != nil {
		return fields, errors.New("凭据文件格式无效")
	}
	return fields, nil
}

func tokenIsRevokedOrEmpty(fields rawOAuthTokenFields) bool {
	return strings.TrimSpace(fields.AccessToken) == "" || strings.TrimSpace(fields.RefreshToken) == ""
}

func (s *NativeService) loadAccountRows(ctx context.Context) ([]accountRow, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT id,user_id,label,nickname,avatar,plan,region,oauth_key,oauth_host,base_url,status,status_reason,quota_json,models_json,last_seen_at,created_at,updated_at,credential_version FROM kimi_accounts ORDER BY created_at ASC, id ASC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []accountRow{}
	for rows.Next() {
		var row accountRow
		if err = rows.Scan(&row.ID, &row.UserID, &row.Label, &row.Nickname, &row.Avatar, &row.Plan, &row.Region, &row.OAuthKey, &row.OAuthHost, &row.BaseURL, &row.Status, &row.StatusReason, &row.QuotaJSON, &row.ModelsJSON, &row.LastSeenAt, &row.CreatedAt, &row.UpdatedAt, &row.CredentialVersion); err != nil {
			return nil, err
		}
		out = append(out, row)
	}
	return out, rows.Err()
}

func (s *NativeService) loadAccountRow(ctx context.Context, id string) (accountRow, error) {
	var row accountRow
	err := s.db.QueryRowContext(ctx, `SELECT id,user_id,label,nickname,avatar,plan,region,oauth_key,oauth_host,base_url,status,status_reason,quota_json,models_json,last_seen_at,created_at,updated_at,credential_version FROM kimi_accounts WHERE id=?`, id).
		Scan(&row.ID, &row.UserID, &row.Label, &row.Nickname, &row.Avatar, &row.Plan, &row.Region, &row.OAuthKey, &row.OAuthHost, &row.BaseURL, &row.Status, &row.StatusReason, &row.QuotaJSON, &row.ModelsJSON, &row.LastSeenAt, &row.CreatedAt, &row.UpdatedAt, &row.CredentialVersion)
	return row, err
}

func (s *NativeService) loadAccountRowByUserID(ctx context.Context, userID string) (accountRow, error) {
	var row accountRow
	err := s.db.QueryRowContext(ctx, `SELECT id,user_id,label,nickname,avatar,plan,region,oauth_key,oauth_host,base_url,status,status_reason,quota_json,models_json,last_seen_at,created_at,updated_at,credential_version FROM kimi_accounts WHERE user_id=?`, userID).
		Scan(&row.ID, &row.UserID, &row.Label, &row.Nickname, &row.Avatar, &row.Plan, &row.Region, &row.OAuthKey, &row.OAuthHost, &row.BaseURL, &row.Status, &row.StatusReason, &row.QuotaJSON, &row.ModelsJSON, &row.LastSeenAt, &row.CreatedAt, &row.UpdatedAt, &row.CredentialVersion)
	return row, err
}

// accountRecordSnapshot is the exact pre-switch state of one saved account
// record. The credential secret and the row metadata are captured together so a
// failed switch can put the database back the way it was instead of leaving the
// outgoing account's rotated token behind.
type accountRecordSnapshot struct {
	row       accountRow
	secret    []byte
	hadSecret bool
}

func (s *NativeService) snapshotAccountRecord(ctx context.Context, userID string) (*accountRecordSnapshot, error) {
	row, err := s.loadAccountRowByUserID(ctx, userID)
	if err != nil {
		return nil, err
	}
	vault := s.currentAccountVault()
	if vault == nil {
		return nil, errors.New("加密凭据库不可用")
	}
	snapshot := &accountRecordSnapshot{row: row}
	ref := accountVaultRefForVersion(row.ID, row.CredentialVersion)
	secret, err := vault.Get(ctx, ref)
	if errors.Is(err, credentials.ErrNotFound) && row.CredentialVersion != "" {
		secret, err = vault.Get(ctx, accountVaultRef(row.ID))
	}
	if errors.Is(err, credentials.ErrNotFound) {
		return snapshot, nil
	}
	if err != nil {
		return nil, err
	}
	snapshot.secret = secret
	snapshot.hadSecret = true
	return snapshot, nil
}

func (s *NativeService) restoreAccountRecord(ctx context.Context, snapshot *accountRecordSnapshot) error {
	if snapshot == nil {
		return nil
	}
	vault := s.currentAccountVault()
	if vault == nil {
		return errors.New("加密凭据库不可用")
	}
	var currentVersion string
	if liveRow, err := s.loadAccountRow(ctx, snapshot.row.ID); err == nil {
		currentVersion = liveRow.CredentialVersion
	}
	var restoreErrs []error
	targetRef := accountVaultRefForVersion(snapshot.row.ID, snapshot.row.CredentialVersion)
	if snapshot.hadSecret {
		restoreErrs = append(restoreErrs, vault.Put(ctx, targetRef, snapshot.secret))
	} else if err := vault.Delete(ctx, targetRef); err != nil && !errors.Is(err, credentials.ErrNotFound) {
		restoreErrs = append(restoreErrs, err)
	}
	row := snapshot.row
	_, err := s.db.ExecContext(ctx, `UPDATE kimi_accounts SET user_id=?,label=?,nickname=?,avatar=?,plan=?,region=?,oauth_key=?,oauth_host=?,base_url=?,status=?,status_reason=?,quota_json=?,models_json=?,last_seen_at=?,created_at=?,updated_at=?,credential_version=? WHERE id=?`,
		row.UserID, row.Label, row.Nickname, row.Avatar, row.Plan, row.Region, row.OAuthKey, row.OAuthHost, row.BaseURL, row.Status, row.StatusReason, row.QuotaJSON, row.ModelsJSON, row.LastSeenAt, row.CreatedAt, row.UpdatedAt, row.CredentialVersion, row.ID)
	restoreErrs = append(restoreErrs, err)
	if err == nil && currentVersion != "" && currentVersion != row.CredentialVersion {
		_ = vault.Delete(ctx, accountVaultRefForVersion(row.ID, currentVersion))
	}
	return errors.Join(restoreErrs...)
}

// deleteAccountRecord removes one saved account. The vault ciphertext goes first
// and its failure aborts the whole operation: deleting the metadata row while the
// encrypted secret survives would leave an orphaned ciphertext that no UI or
// delete path can reach any more.
func (s *NativeService) deleteAccountRecord(ctx context.Context, id string) error {
	vault := s.currentAccountVault()
	if vault == nil {
		return errors.New("加密凭据库不可用")
	}
	row, rowErr := s.loadAccountRow(ctx, id)
	if rowErr != nil && !errors.Is(rowErr, sql.ErrNoRows) {
		return rowErr
	}
	ref := accountVaultRefForVersion(id, row.CredentialVersion)
	if err := vault.Delete(ctx, ref); err != nil && !errors.Is(err, credentials.ErrNotFound) {
		return fmt.Errorf("删除账号凭据失败：%w", err)
	}
	if row.CredentialVersion != "" {
		if err := vault.Delete(ctx, accountVaultRef(id)); err != nil && !errors.Is(err, credentials.ErrNotFound) {
			return fmt.Errorf("删除旧版账号凭据失败：%w", err)
		}
	}
	_, err := s.db.ExecContext(ctx, `DELETE FROM kimi_accounts WHERE id=?`, id)
	return err
}

// readManagedProviderObject reads the raw managed:kimi-code provider object so a
// switch can change only the OAuth key and restore the complete object on
// rollback without dropping fields this service does not model.
func (s *NativeService) readManagedProviderObject(ctx context.Context) (map[string]any, bool, error) {
	raw, err := s.kap.Request(ctx, http.MethodGet, "/config", nil)
	if err != nil {
		return nil, false, err
	}
	var cfg map[string]any
	if err := json.Unmarshal(raw, &cfg); err != nil {
		return nil, false, err
	}
	providers, ok := cfg["providers"].(map[string]any)
	if !ok {
		return nil, false, nil
	}
	managed, ok := providers[defaultManagedProviderID].(map[string]any)
	if !ok || managed == nil {
		return nil, false, nil
	}
	return managed, true, nil
}

func (s *NativeService) accountRowToSummary(ctx context.Context, row accountRow, currentUserID string) AccountSummary {
	var quotaSummary *AccountQuotaSummary
	if strings.TrimSpace(row.QuotaJSON) != "" {
		var parsed AccountQuotaSummary
		if json.Unmarshal([]byte(row.QuotaJSON), &parsed) == nil && parsed.Status != "" {
			quotaSummary = &parsed
		}
	}
	saved := false
	if vault := s.currentAccountVault(); vault != nil {
		if ok, err := vault.Exists(ctx, accountVaultRefForVersion(row.ID, row.CredentialVersion)); err == nil && ok {
			saved = true
		} else if row.CredentialVersion != "" {
			if ok, err := vault.Exists(ctx, accountVaultRef(row.ID)); err == nil {
				saved = ok
			}
		}
	}
	status := row.Status
	if status == "" {
		status = accountStatusReady
	}
	workspaceID := ""
	if quotaSummary != nil && quotaSummary.Principal != nil {
		workspaceID = strings.TrimSpace(quotaSummary.Principal.WorkspaceID)
	}
	return AccountSummary{
		ID:              row.ID,
		UserID:          row.UserID,
		WorkspaceID:     workspaceID,
		Label:           firstNonEmpty(row.Label, row.Nickname, row.UserID),
		Nickname:        firstNonEmpty(row.Nickname, row.UserID),
		Avatar:          row.Avatar,
		Plan:            row.Plan,
		Region:          row.Region,
		Current:         currentUserID != "" && row.UserID == currentUserID,
		Status:          status,
		StatusReason:    row.StatusReason,
		Quota:           quotaSummary,
		CredentialSaved: saved,
		UpdatedAt:       row.UpdatedAt,
	}
}

func (s *NativeService) sharedQuotaHTTPClient() *http.Client {
	if s.quota != nil && s.quota.httpClient != nil {
		return s.quota.httpClient
	}
	s.quotaHTTPOnce.Do(func() {
		s.quotaHTTPClient = &http.Client{
			Timeout: 12 * time.Second,
			Transport: &http.Transport{
				MaxIdleConns:        16,
				MaxIdleConnsPerHost: 8,
				IdleConnTimeout:     60 * time.Second,
			},
		}
	})
	return s.quotaHTTPClient
}

func (s *NativeService) detectRunningKimiCLI(ctx context.Context) bool {
	return s.detectRunningKimiCLIWithOptions(ctx, false)
}

func (s *NativeService) detectRunningKimiCLIWithOptions(ctx context.Context, forceFresh bool) bool {
	if s.cliDetector != nil {
		return s.cliDetector(ctx)
	}
	if runtime.GOOS == "windows" {
		return false
	}
	if !forceFresh {
		s.cliDetectMu.Lock()
		if !s.cliDetectAt.IsZero() && time.Since(s.cliDetectAt) < 2*time.Second {
			cached := s.cliDetectRunning
			s.cliDetectMu.Unlock()
			return cached
		}
		s.cliDetectMu.Unlock()
	}
	cmdCtx, cancel := context.WithTimeout(ctx, 1500*time.Millisecond)
	defer cancel()
	out, err := exec.CommandContext(cmdCtx, "ps", "-eo", "pid=,comm=,args=").Output()
	running := false
	if err == nil {
		selfPID := fmt.Sprintf("%d", os.Getpid())
		for _, line := range strings.Split(string(out), "\n") {
			trimmed := strings.TrimSpace(line)
			if trimmed == "" {
				continue
			}
			fields := strings.Fields(trimmed)
			if len(fields) < 2 {
				continue
			}
			if fields[0] == selfPID {
				continue
			}
			comm := filepath.Base(fields[1])
			args := strings.Join(fields[2:], " ")
			if comm == "kimi" || (len(fields) >= 3 && (strings.HasSuffix(fields[2], "/kimi") || fields[2] == "kimi")) {
				if strings.Contains(args, "Kimi Code.app") || strings.Contains(args, "enhanced-kimi") {
					continue
				}
				running = true
				break
			}
		}
	}
	s.cliDetectMu.Lock()
	s.cliDetectAt = time.Now()
	s.cliDetectRunning = running
	s.cliDetectMu.Unlock()
	return running
}

func (s *NativeService) accountsList(ctx context.Context, input map[string]any) (AccountsState, error) {
	vault := s.currentAccountVault()
	unlocked := vault != nil && vault.Unlocked()

	profile, _, _ := s.readOfficialUserInfo(ctx)
	currentUserID := ""
	if profile != nil {
		currentUserID = profile.UserID
	}

	if refreshQuota, _ := input["refreshQuota"].(bool); refreshQuota && unlocked {
		_, _ = s.accountsRefreshQuotasWithProfile(ctx, currentUserID, profile)
	}

	rows, err := s.loadAccountRows(ctx)
	if err != nil {
		return AccountsState{}, err
	}
	relayState := s.loadAccountRelayState(ctx)
	accounts := make([]AccountSummary, 0, len(rows))
	rowsByID := make(map[string]accountRow, len(rows))
	currentAccountID := ""
	for _, row := range rows {
		summary := s.accountRowToSummary(ctx, row, currentUserID)
		summary.Priority = relayState.Priorities[summary.ID]
		if summary.Current {
			currentAccountID = summary.ID
			if profile != nil && summary.WorkspaceID == "" {
				summary.WorkspaceID = strings.TrimSpace(profile.WorkspaceID)
			}
		}
		accounts = append(accounts, summary)
		rowsByID[row.ID] = row
	}

	var bindingPtr *PrincipalBinding
	var bindingEpoch uint64
	if s.db != nil {
		if liveBinding, _, bErr := s.resolveLivePrincipalBinding(ctx); bErr == nil {
			bindingEpoch = liveBinding.BindingEpoch
			copied := liveBinding
			bindingPtr = &copied
		}
	}

	var relayPtr *RelaySelectionResult
	var waitPtr *RelayWaitTarget
	if len(accounts) > 0 {
		selReq := relaySelectionRequest{
			Now:            time.Now().UTC(),
			Trigger:        stringInput(input, "trigger"),
			EventKey:       stringInput(input, "eventKey"),
			AllowWallet:    boolInput(input, "allowWallet"),
			ReservePercent: floatInput(input, "reservePercent", 0),
		}
		if m := stringInput(input, "activeModel"); m != "" {
			selReq.RequiredModels = []string{m}
		}
		sel := s.selectRelayAccount(ctx, accounts, rowsByID, selReq)
		relayPtr = &sel
		waitPtr = sel.WaitTarget
	}

	s.accountMu.Lock()
	var pending *AccountPendingSwitch
	if s.pendingSwitch != nil {
		copied := s.pendingSwitch.info
		pending = &copied
	}
	var addFlow *AccountAddFlow
	if s.addFlow != nil && s.addFlow.Active {
		copied := *s.addFlow
		addFlow = &copied
	}
	s.accountMu.Unlock()

	rawVault := s.currentVault()
	var vaultStatus credentials.VaultStatus
	if rawVault != nil {
		vaultStatus = rawVault.Status(ctx)
	}

	return AccountsState{
		VaultUnlocked:            unlocked,
		VaultOSKeychain:          vaultStatus.OSKeychain,
		VaultOSKeychainAvailable: vaultStatus.OSKeychainAvailable,
		VaultOSKeychainRetryable: vaultStatus.OSKeychainRetryable,
		VaultOSKeychainBackend:   vaultStatus.OSKeychainBackend,
		LegacyPasswordVault:      vaultStatus.LegacyPasswordVault,
		SignedIn:                 profile != nil,
		CurrentAccountID:         currentAccountID,
		CurrentProfile:           profile,
		Accounts:                 accounts,
		PendingSwitch:            pending,
		AddFlow:                  addFlow,
		CLIRunning:               s.detectRunningKimiCLI(ctx),
		BindingEpoch:             bindingEpoch,
		SourcePrincipal:          bindingPtr,
		Relay:                    relayPtr,
		WaitTarget:               waitPtr,
	}, nil
}

func (s *NativeService) resetAccountMetadata(ctx context.Context) error {
	s.accountsCancelPending()
	s.accountMu.Lock()
	s.addFlow = nil
	s.accountMu.Unlock()
	if _, err := s.db.ExecContext(ctx, `DELETE FROM kimi_accounts`); err != nil {
		return err
	}
	s.bus.Publish("accounts", map[string]any{"type": "vault.reset"})
	return nil
}

func (s *NativeService) accountsResetVault(ctx context.Context, input map[string]any) (AccountsState, error) {
	confirm, _ := input["confirm"].(bool)
	if !confirm {
		return AccountsState{}, errors.New("重置凭据库需要明确确认")
	}
	rawVault := s.currentVault()
	if rawVault == nil {
		return AccountsState{}, errors.New("加密凭据库不可用")
	}
	if err := rawVault.Reset(ctx); err != nil {
		return AccountsState{}, err
	}
	return s.accountsList(ctx, nil)
}

func (s *NativeService) saveCurrentAccountLocked(ctx context.Context, labelOverride string) (AccountSummary, error) {
	vault := s.currentAccountVault()
	if vault == nil {
		return AccountSummary{}, errors.New("加密凭据库不可用")
	}
	if !vault.Unlocked() {
		return AccountSummary{}, errors.New("请先解锁加密凭据库后再保存账号")
	}
	rawOAuthKey, oauthHost, baseURL, exists, cfgErr := s.readManagedProviderConfig(ctx)
	if cfgErr != nil {
		return AccountSummary{}, fmt.Errorf("无法读取官方供应商配置：%w", cfgErr)
	}
	if !exists {
		return AccountSummary{}, errors.New("无法读取官方供应商配置（缺少 managed:kimi-code）")
	}
	oauthKey := resolveManagedRuntimeOAuthKey(rawOAuthKey, oauthHost, baseURL)
	profile, status, msg := s.readOfficialUserInfo(ctx)
	if profile == nil {
		if status == http.StatusUnauthorized || status == http.StatusForbidden {
			return AccountSummary{}, errors.New("当前账号登录已失效，请先在官方界面重新登录")
		}
		return AccountSummary{}, errors.New(firstNonEmpty(msg, "当前未登录 Kimi Code 订阅账号，请先登录"))
	}
	credPath, err := s.kimiCredentialPath(oauthKey)
	if err != nil {
		return AccountSummary{}, err
	}
	releaseLock, lockErr := s.acquireOAuthRefreshLock(ctx, oauthKey)
	if lockErr != nil {
		return AccountSummary{}, lockErr
	}
	rawCred, err := os.ReadFile(credPath)
	releaseLock()
	if err != nil {
		return AccountSummary{}, errors.New("未读取到当前 Kimi Code 登录凭据文件，请确认已登录")
	}
	fields, err := parseRawTokenFields(rawCred)
	if err != nil {
		return AccountSummary{}, err
	}
	if tokenIsRevokedOrEmpty(fields) {
		return AccountSummary{}, errors.New("当前账号的登录令牌为空或已撤销，请先重新登录")
	}
	return s.upsertAccountWithSecret(ctx, profile, rawCred, oauthKey, oauthHost, baseURL, labelOverride)
}

func (s *NativeService) upsertAccountWithSecret(ctx context.Context, profile *AccountProfile, rawCred []byte, oauthKey, oauthHost, baseURL, labelOverride string) (AccountSummary, error) {
	vault := s.currentAccountVault()
	if vault == nil || !vault.Unlocked() {
		return AccountSummary{}, errors.New("请先解锁加密凭据库")
	}
	now := storage.SortableTime(time.Now().UTC())
	existing, lookupErr := s.loadAccountRowByUserID(ctx, profile.UserID)
	isNew := errors.Is(lookupErr, sql.ErrNoRows)
	id := existing.ID
	label := existing.Label
	createdAt := existing.CreatedAt
	if isNew {
		id = "acc_" + security.Random()[:16]
		createdAt = now
	} else if lookupErr != nil {
		return AccountSummary{}, lookupErr
	}
	if trimmed := strings.TrimSpace(labelOverride); trimmed != "" {
		label = trimmed
	}
	if label == "" {
		label = firstNonEmpty(profile.Nickname, profile.UserID)
	}
	nextVersion := nextCredentialVersion()
	newRef := accountVaultRefForVersion(id, nextVersion)
	oldRef := accountVaultRefForVersion(id, existing.CredentialVersion)
	cleanOAuthKey := resolveManagedRuntimeOAuthKey(oauthKey, oauthHost, baseURL)
	secretPayload, err := json.Marshal(storedKimiAccountSecret{
		RawCredential: json.RawMessage(rawCred),
		OAuthKey:      cleanOAuthKey,
		OAuthHost:     strings.TrimSpace(oauthHost),
		BaseURL:       strings.TrimRight(strings.TrimSpace(baseURL), "/"),
	})
	if err != nil {
		return AccountSummary{}, err
	}
	if err := vault.Put(ctx, newRef, secretPayload); err != nil {
		return AccountSummary{}, errors.New("加密保存账号凭据失败")
	}
	// On CAS failure or SQL error, delete ONLY the newly written ref; never delete the old committed ref.
	cleanupNewRef := func() {
		cleanupCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_ = vault.Delete(cleanupCtx, newRef)
	}
	modelsJSON := existing.ModelsJSON
	if managedModels := s.snapshotManagedModels(ctx); len(managedModels) > 0 {
		if encoded, encErr := json.Marshal(managedModels); encErr == nil {
			modelsJSON = string(encoded)
		}
	}
	cleanOAuthHost := strings.TrimSpace(oauthHost)
	cleanBaseURL := strings.TrimRight(strings.TrimSpace(baseURL), "/")
	if isNew {
		_, err = s.db.ExecContext(ctx, `INSERT INTO kimi_accounts(id,user_id,label,nickname,avatar,plan,region,oauth_key,oauth_host,base_url,status,status_reason,quota_json,models_json,last_seen_at,created_at,updated_at,credential_version)
			VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
			id, profile.UserID, label, profile.Nickname, profile.Avatar, profile.Plan, profile.Region,
			cleanOAuthKey, cleanOAuthHost, cleanBaseURL,
			accountStatusReady, "", existing.QuotaJSON, modelsJSON, now, createdAt, now, nextVersion,
		)
	} else {
		var res sql.Result
		res, err = s.db.ExecContext(ctx, `UPDATE kimi_accounts SET
			label=?,
			nickname=?,
			avatar=?,
			plan=?,
			region=?,
			oauth_key=?,
			oauth_host=?,
			base_url=?,
			status=?,
			status_reason='',
			models_json=CASE WHEN ? != '' THEN ? ELSE models_json END,
			last_seen_at=?,
			updated_at=?,
			credential_version=?
			WHERE id=? AND credential_version=?`,
			label, profile.Nickname, profile.Avatar, profile.Plan, profile.Region,
			cleanOAuthKey, cleanOAuthHost, cleanBaseURL,
			accountStatusReady,
			modelsJSON, modelsJSON,
			now, now, nextVersion,
			id, existing.CredentialVersion,
		)
		if err == nil {
			affected, affErr := res.RowsAffected()
			if affErr != nil {
				err = affErr
			} else if affected != 1 {
				err = errors.New("账号凭据发生并发更新，请重试")
			}
		}
	}
	if err != nil {
		cleanupNewRef()
		return AccountSummary{}, err
	}
	if !isNew && oldRef != newRef {
		cleanupCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		_ = vault.Delete(cleanupCtx, oldRef)
		cancel()
	}
	row, err := s.loadAccountRow(ctx, id)
	if err != nil {
		// The row exists now; a failed read-back must not look like a failed save,
		// or the caller cannot roll back the record it just created.
		row = accountRow{
			ID: id, UserID: profile.UserID, Label: label, Nickname: profile.Nickname,
			Avatar: profile.Avatar, Plan: profile.Plan, Region: profile.Region,
			OAuthKey: cleanOAuthKey, OAuthHost: cleanOAuthHost,
			BaseURL: cleanBaseURL, Status: accountStatusReady,
			QuotaJSON: existing.QuotaJSON, ModelsJSON: modelsJSON,
			LastSeenAt: now, CreatedAt: createdAt, UpdatedAt: now,
			CredentialVersion: nextVersion,
		}
	}
	summary := s.accountRowToSummary(ctx, row, profile.UserID)
	s.bus.Publish("accounts", map[string]any{"type": "account.saved", "accountId": summary.ID})
	return summary, nil
}

func (s *NativeService) accountsSaveCurrent(ctx context.Context, input map[string]any) (AccountSummary, error) {
	s.switchMu.Lock()
	defer s.switchMu.Unlock()
	return s.saveCurrentAccountLocked(ctx, stringInput(input, "label"))
}

func (s *NativeService) accountsBeginAdd(ctx context.Context, input map[string]any) (map[string]any, error) {
	s.switchMu.Lock()
	defer s.switchMu.Unlock()
	vault := s.currentAccountVault()
	if vault == nil || !vault.Unlocked() {
		return nil, errors.New("请先解锁加密凭据库")
	}
	reloginID := stringInput(input, "reloginAccountId")
	mode := "add"
	var reloginUserID, reloginTokenHash string
	if reloginID != "" {
		mode = "relogin"
		targetRow, err := s.loadAccountRow(ctx, reloginID)
		if err != nil {
			if errors.Is(err, sql.ErrNoRows) {
				return nil, errors.New("未找到待重新登录的目标账号")
			}
			return nil, err
		}
		reloginUserID = targetRow.UserID
		if rawSec, getErr := s.getAccountSecretBytes(ctx, vault, targetRow); getErr == nil {
			var sec storedKimiAccountSecret
			if json.Unmarshal(rawSec, &sec) == nil {
				if f, parseErr := parseRawTokenFields(sec.RawCredential); parseErr == nil && !tokenIsRevokedOrEmpty(f) {
					reloginTokenHash = tokenFieldsDigest(f)
				}
			}
		}
	}
	var savedCurrent *AccountSummary
	previousUserID := ""
	if profile, _, _ := s.readOfficialUserInfo(ctx); profile != nil {
		previousUserID = profile.UserID
		if saved, err := s.saveCurrentAccountLocked(ctx, ""); err == nil {
			savedCurrent = &saved
		}
	}
	flow := &AccountAddFlow{
		Active:           true,
		Mode:             mode,
		PreviousUserID:   previousUserID,
		ReloginAccountID: reloginID,
		StartedAt:        storage.SortableTime(time.Now().UTC()),
		reloginUserID:    reloginUserID,
		reloginTokenHash: reloginTokenHash,
	}
	s.accountMu.Lock()
	s.addFlow = flow
	s.accountMu.Unlock()
	s.bus.Publish("accounts", map[string]any{"type": "account.add_started", "mode": mode})
	return map[string]any{
		"addFlow":      flow,
		"savedCurrent": savedCurrent,
	}, nil
}

func (s *NativeService) accountsCompleteAdd(ctx context.Context, input map[string]any) (map[string]any, error) {
	s.switchMu.Lock()
	defer s.switchMu.Unlock()
	if cancel, _ := input["cancel"].(bool); cancel {
		s.accountMu.Lock()
		s.addFlow = nil
		s.accountMu.Unlock()
		return map[string]any{"completed": false, "cancelled": true}, nil
	}
	profile, _, _ := s.readOfficialUserInfo(ctx)
	if profile == nil {
		return map[string]any{"completed": false, "reason": "尚未检测到新的已登录账号"}, nil
	}
	s.accountMu.Lock()
	flow := s.addFlow
	s.accountMu.Unlock()
	if flow != nil && flow.Active && flow.Mode == "add" && flow.PreviousUserID != "" && profile.UserID == flow.PreviousUserID {
		return map[string]any{"completed": false, "reason": "当前仍是原账号，请先在下方退出并登录另一个账号"}, nil
	}
	if flow != nil && flow.Active && flow.Mode == "relogin" {
		expectedUserID := flow.reloginUserID
		if expectedUserID == "" && flow.ReloginAccountID != "" {
			if row, err := s.loadAccountRow(ctx, flow.ReloginAccountID); err == nil {
				expectedUserID = row.UserID
			} else {
				return nil, errors.New("未找到待重新登录的目标账号")
			}
		}
		if expectedUserID != "" && profile.UserID != expectedUserID {
			return map[string]any{"completed": false, "reason": "当前登录账号与待重新登录的目标账号不一致，请使用原账号登录"}, nil
		}
		if flow.reloginTokenHash != "" {
			rawOAuthKey, oauthHost, baseURL, exists, cfgErr := s.readManagedProviderConfig(ctx)
			if cfgErr != nil || !exists {
				return map[string]any{"completed": false, "reason": "无法读取官方账号配置"}, nil
			}
			oauthKey := resolveManagedRuntimeOAuthKey(rawOAuthKey, oauthHost, baseURL)
			credPath, err := s.kimiCredentialPath(oauthKey)
			if err != nil {
				return nil, err
			}
			releaseLock, lockErr := s.acquireOAuthRefreshLock(ctx, oauthKey)
			if lockErr != nil {
				return nil, lockErr
			}
			rawCred, readErr := os.ReadFile(credPath)
			releaseLock()
			if readErr == nil {
				if fields, parseErr := parseRawTokenFields(rawCred); parseErr == nil && !tokenIsRevokedOrEmpty(fields) {
					if tokenFieldsDigest(fields) == flow.reloginTokenHash {
						return map[string]any{"completed": false, "reason": "当前凭据令牌尚未更新，请先完成重新登录"}, nil
					}
				}
			}
		}
	}
	saved, err := s.saveCurrentAccountLocked(ctx, stringInput(input, "label"))
	if err != nil {
		return nil, err
	}
	s.accountMu.Lock()
	s.addFlow = nil
	s.accountMu.Unlock()
	return map[string]any{"completed": true, "account": saved}, nil
}

func (s *NativeService) accountsRename(ctx context.Context, input map[string]any) (AccountSummary, error) {
	id := stringInput(input, "id")
	label := strings.TrimSpace(stringInput(input, "label"))
	if id == "" || label == "" {
		return AccountSummary{}, errors.New("账号 ID 和新名称不能为空")
	}
	if len(label) > 80 {
		return AccountSummary{}, errors.New("账号名称不能超过 80 个字符")
	}
	now := storage.SortableTime(time.Now().UTC())
	res, err := s.db.ExecContext(ctx, `UPDATE kimi_accounts SET label=?, updated_at=? WHERE id=?`, label, now, id)
	if err != nil {
		return AccountSummary{}, err
	}
	if affected, _ := res.RowsAffected(); affected == 0 {
		return AccountSummary{}, errors.New("未找到该账号")
	}
	row, err := s.loadAccountRow(ctx, id)
	if err != nil {
		return AccountSummary{}, err
	}
	profile, _, _ := s.readOfficialUserInfo(ctx)
	uid := ""
	if profile != nil {
		uid = profile.UserID
	}
	summary := s.accountRowToSummary(ctx, row, uid)
	s.bus.Publish("accounts", map[string]any{"type": "account.renamed", "accountId": id})
	return summary, nil
}

func (s *NativeService) getAccountSecretBytes(ctx context.Context, vault *credentials.KimiAccountVault, row accountRow) ([]byte, error) {
	rawSecret, err := vault.Get(ctx, accountVaultRefForVersion(row.ID, row.CredentialVersion))
	if errors.Is(err, credentials.ErrNotFound) && row.CredentialVersion != "" {
		rawSecret, err = vault.Get(ctx, accountVaultRef(row.ID))
	}
	return rawSecret, err
}

func (s *NativeService) accountsDelete(ctx context.Context, input map[string]any) (map[string]any, error) {
	s.switchMu.Lock()
	defer s.switchMu.Unlock()
	id := stringInput(input, "id")
	if id == "" {
		return nil, errors.New("缺少账号 ID")
	}
	vault := s.currentAccountVault()
	if vault == nil || !vault.Unlocked() {
		return nil, errors.New("请先解锁加密凭据库后再删除账号")
	}
	row, err := s.loadAccountRow(ctx, id)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, errors.New("未找到该账号")
		}
		return nil, err
	}
	if err := vault.Delete(ctx, accountVaultRefForVersion(row.ID, row.CredentialVersion)); err != nil && !errors.Is(err, credentials.ErrNotFound) {
		return nil, err
	}
	if row.CredentialVersion != "" {
		if err := vault.Delete(ctx, accountVaultRef(row.ID)); err != nil && !errors.Is(err, credentials.ErrNotFound) {
			return nil, err
		}
	}
	if _, err := s.db.ExecContext(ctx, `DELETE FROM kimi_accounts WHERE id=?`, id); err != nil {
		return nil, err
	}
	s.cancelPendingSwitchIfTarget(id)
	s.bus.Publish("accounts", map[string]any{"type": "account.deleted", "accountId": id})
	return map[string]any{"deleted": true, "id": id}, nil
}

func (s *NativeService) markAccountStatusIfVersion(ctx context.Context, id, expectedVersion, status, reason string) {
	now := storage.SortableTime(time.Now().UTC())
	_, _ = s.db.ExecContext(ctx, `UPDATE kimi_accounts SET status=?, status_reason=?, updated_at=? WHERE id=? AND credential_version=?`, status, reason, now, id, expectedVersion)
}

func (s *NativeService) saveAccountQuota(ctx context.Context, id string, summary AccountQuotaSummary) {
	encoded, err := json.Marshal(summary)
	if err != nil {
		return
	}
	now := storage.SortableTime(time.Now().UTC())
	_, _ = s.db.ExecContext(ctx, `UPDATE kimi_accounts SET quota_json=?, updated_at=? WHERE id=?`, string(encoded), now, id)
}

func (s *NativeService) saveAccountQuotaIfVersion(ctx context.Context, id, expectedVersion string, summary AccountQuotaSummary) {
	encoded, err := json.Marshal(summary)
	if err != nil {
		return
	}
	now := storage.SortableTime(time.Now().UTC())
	_, _ = s.db.ExecContext(ctx, `UPDATE kimi_accounts SET quota_json=?, updated_at=? WHERE id=? AND credential_version=?`, string(encoded), now, id, expectedVersion)
}

func accountWalletFromCodeWallet(w *quota.CodeUsageWallet, observedAt string) *AccountWalletSummary {
	if w == nil {
		return &AccountWalletSummary{
			Present:    false,
			Status:     "not_applicable",
			ObservedAt: observedAt,
		}
	}
	status := "disabled"
	if w.MonthlyLimitEnabled != nil && *w.MonthlyLimitEnabled {
		status = "enabled"
	} else if w.BalanceCents != nil && *w.BalanceCents > 0 {
		status = "enabled"
	} else if w.TotalCents != nil && *w.TotalCents > 0 && w.BalanceCents == nil {
		status = "unknown"
	}
	return &AccountWalletSummary{
		Present:             true,
		Status:              status,
		BalanceCents:        w.BalanceCents,
		TotalCents:          w.TotalCents,
		Currency:            w.Currency,
		MonthlyLimitCents:   w.MonthlyLimitCents,
		MonthlyUsedCents:    w.MonthlyUsedCents,
		MonthlyLimitEnabled: w.MonthlyLimitEnabled,
		ObservedAt:          observedAt,
	}
}

func accountQuotaWindowKey(key string) string {
	switch key {
	case "limit5h":
		return "limit_5h"
	case "weekly", "limit7d":
		return "limit_7d"
	case "monthTotal", "limitMonthTotal":
		return "limit_month_total"
	case "monthCode", "limitMonthCode":
		return "limit_month_code"
	default:
		return key
	}
}

func accountQuotaWindowLabel(key string) string {
	switch key {
	case "limit_5h":
		return "5 小时窗口"
	case "limit_7d":
		return "每周窗口"
	case "limit_month_total":
		return "月度总额"
	case "limit_month_code":
		return "月度（Kimi Code 部分）"
	default:
		return key
	}
}

// Derive the compatibility fields from the final windows, including live
// overrides that invalidate a cached reading. A missing week is different
// from a reported week whose ratio could not be read.
func (q *AccountQuotaSummary) syncWindowFields() {
	short := q.Windows["limit_5h"]
	week, hasWeek := q.Windows["limit_7d"]
	q.Limit5hUsed, q.Limit5hReset = short.UsedPercent, short.ResetAt
	q.Limit7dUsed, q.Limit7dReset = week.UsedPercent, week.ResetAt
	switch {
	case hasWeek:
		q.SevenDayApplicability = week.Status
	case short.Status == QuotaWindowKnown:
		q.SevenDayApplicability = QuotaWindowNotApplicable
	default:
		q.SevenDayApplicability = QuotaWindowUnknown
	}
	q.LimitMonthTotal, q.LimitMonthCode = nil, nil
	if total := q.Windows["limit_month_total"]; total.Status == QuotaWindowKnown {
		q.LimitMonthTotal = &total
	}
	if code := q.Windows["limit_month_code"]; code.Status == QuotaWindowKnown {
		q.LimitMonthCode = &code
	}
}

func (q *AccountQuotaSummary) addUnreadableWindows(notes []string, observedAt string) {
	for _, note := range notes {
		_, raw, ok := strings.Cut(note, ":")
		key := accountQuotaWindowKey(strings.TrimSpace(raw))
		if !ok || key == "" {
			continue
		}
		// A second spelling with a failed read must not be silently discarded.
		q.Windows[key] = AccountQuotaWindow{Key: key, Label: accountQuotaWindowLabel(key), Status: QuotaWindowUnknown, ObservedAt: observedAt}
	}
}

func buildAccountQuotaSummaryFromCodePayload(payload quota.CodeUsagePayload, principal *PrincipalBinding, nowStr string) AccountQuotaSummary {
	summary := AccountQuotaSummary{
		Status:    "ok",
		Principal: principal,
		Windows:   map[string]AccountQuotaWindow{},
		Wallet:    accountWalletFromCodeWallet(payload.Wallet, nowStr),
		CheckedAt: nowStr,
	}
	for _, w := range payload.Windows {
		key := accountQuotaWindowKey(w.Key)
		ratio := w.UsedRatio
		if existing, exists := summary.Windows[key]; exists {
			if existing.UsedRatio == nil {
				continue
			}
			// The Code parser can also return an older weekly alias alongside
			// limit_7d. Only compare ratios for the same reset period.
			if (existing.ResetAt == nil) != (w.ResetAt == nil) ||
				(w.ResetAt != nil && !sameQuotaReset(*existing.ResetAt, *w.ResetAt)) {
				summary.Windows[key] = AccountQuotaWindow{Key: key, Label: existing.Label, Status: QuotaWindowUnknown, ObservedAt: nowStr}
				continue
			}
			if *existing.UsedRatio >= ratio {
				continue
			}
		}
		usedPct := w.UsedPercent
		remPct := w.RemainingPercent
		label := w.Label
		if label == "" || label == w.Key {
			label = accountQuotaWindowLabel(key)
		}
		summary.Windows[key] = AccountQuotaWindow{
			Key:              key,
			Label:            label,
			Status:           QuotaWindowKnown,
			UsedRatio:        &ratio,
			UsedPercent:      &usedPct,
			RemainingPercent: &remPct,
			ResetAt:          w.ResetAt,
			ObservedAt:       nowStr,
		}
	}
	summary.addUnreadableWindows(payload.Notes, nowStr)
	summary.syncWindowFields()
	if len(payload.Windows) == 0 {
		summary.Status = "unknown"
		summary.Error = "未返回可用的订阅额度窗口"
	}
	return summary
}

func (s *NativeService) resolveCodeUsageCredential(ctx context.Context) (quota.CodeCredentialResolution, bool) {
	if s == nil || s.kap == nil {
		return quota.CodeCredentialResolution{}, false
	}
	home := strings.TrimSpace(s.kap.Home())
	if home == "" || home == "." {
		return quota.CodeCredentialResolution{}, false
	}
	oauthKey := defaultManagedOAuthKey
	var userID, workspaceID, credVersion string
	if key, host, baseURL, exists, err := s.readManagedProviderConfig(ctx); err == nil && exists {
		oauthKey = resolveManagedRuntimeOAuthKey(key, host, baseURL)
	}
	credPath, err := s.kimiCredentialPath(oauthKey)
	if err != nil {
		return quota.CodeCredentialResolution{}, false
	}
	raw, err := os.ReadFile(credPath)
	if err != nil {
		return quota.CodeCredentialResolution{}, false
	}
	fields, err := parseRawTokenFields(raw)
	if err != nil || strings.TrimSpace(fields.AccessToken) == "" {
		return quota.CodeCredentialResolution{}, false
	}
	if profile, _, _ := s.readOfficialUserInfo(ctx); profile != nil {
		userID = strings.TrimSpace(profile.UserID)
		workspaceID = strings.TrimSpace(profile.WorkspaceID)
		if s.db != nil && userID != "" {
			if row, rowErr := s.loadAccountRowByUserID(ctx, userID); rowErr == nil {
				credVersion = row.CredentialVersion
			}
		}
	}
	idKey := fmt.Sprintf("%s:%s:%s:%s", sanitizeOAuthKey(oauthKey), userID, workspaceID, credVersion)
	return quota.CodeCredentialResolution{
		Source:      quota.CodeSourceLocal,
		Secret:      fields.AccessToken,
		IdentityKey: idKey,
	}, true
}

func (s *NativeService) accountsRefreshQuotas(ctx context.Context, currentUserID string) (map[string]AccountQuotaSummary, error) {
	return s.accountsRefreshQuotasWithProfile(ctx, currentUserID, nil)
}

func (s *NativeService) accountsRefreshQuotasWithProfile(ctx context.Context, currentUserID string, preloadedProfile *AccountProfile) (map[string]AccountQuotaSummary, error) {
	vault := s.currentAccountVault()
	if vault == nil || !vault.Unlocked() {
		return nil, errors.New("请先解锁加密凭据库")
	}
	currentProfile := preloadedProfile
	if currentProfile == nil {
		if profile, _, _ := s.readOfficialUserInfo(ctx); profile != nil {
			currentProfile = profile
		}
	}
	if currentProfile != nil && currentUserID == "" {
		currentUserID = currentProfile.UserID
	}
	rows, err := s.loadAccountRows(ctx)
	if err != nil {
		return nil, err
	}
	client := s.sharedQuotaHTTPClient()
	now := time.Now().UTC()
	nowStr := storage.SortableTime(now)
	scopeID := s.configScopeID()

	// Pre-read live disk credential once for the currently active account if needed.
	var liveActiveCred []byte
	if currentUserID != "" {
		if key, host, baseURL, exists, cfgErr := s.readManagedProviderConfig(ctx); cfgErr == nil && exists {
			runtimeKey := resolveManagedRuntimeOAuthKey(key, host, baseURL)
			if credPath, pathErr := s.kimiCredentialPath(runtimeKey); pathErr == nil {
				if diskBytes, readErr := os.ReadFile(credPath); readErr == nil {
					if f, parseErr := parseRawTokenFields(diskBytes); parseErr == nil && !tokenIsRevokedOrEmpty(f) {
						liveActiveCred = diskBytes
					}
				}
			}
		}
	}

	type quotaRefreshOutcome struct {
		rowID           string
		expectedVersion string
		summary         AccountQuotaSummary
		setStatus       string
		statusReason    string
	}
	outcomes := make([]quotaRefreshOutcome, len(rows))
	workerCap := 4
	if len(rows) < workerCap {
		workerCap = len(rows)
	}
	if workerCap < 1 {
		workerCap = 1
	}
	sem := make(chan struct{}, workerCap)
	var wg sync.WaitGroup
	for idx, row := range rows {
		wg.Add(1)
		sem <- struct{}{}
		go func(i int, r accountRow) {
			defer wg.Done()
			defer func() { <-sem }()
			out := quotaRefreshOutcome{rowID: r.ID, expectedVersion: r.CredentialVersion}
			var rawCredential []byte
			var secret storedKimiAccountSecret
			var haveSecret bool
			if rawSecret, getErr := s.getAccountSecretBytes(ctx, vault, r); getErr == nil {
				if json.Unmarshal(rawSecret, &secret) == nil {
					rawCredential = secret.RawCredential
					haveSecret = true
				}
			}
			if currentUserID != "" && r.UserID == currentUserID && len(liveActiveCred) > 0 {
				rawCredential = liveActiveCred
				haveSecret = true
			}
			if !haveSecret {
				out.summary = AccountQuotaSummary{Status: "unknown", SevenDayApplicability: QuotaWindowUnknown, CheckedAt: nowStr, Error: "凭据缺失或格式无法识别"}
				outcomes[i] = out
				return
			}
			fields, parseErr := parseRawTokenFields(rawCredential)
			if parseErr != nil || tokenIsRevokedOrEmpty(fields) {
				out.setStatus = accountStatusReloginRequired
				out.statusReason = "令牌已失效，需要重新登录"
				out.summary = AccountQuotaSummary{Status: "auth_rejected", SevenDayApplicability: QuotaWindowUnknown, CheckedAt: nowStr, Error: "需要重新登录"}
				outcomes[i] = out
				return
			}
			if fields.ExpiresAt > 0 && now.Unix() >= fields.ExpiresAt-60 {
				out.summary = AccountQuotaSummary{Status: "unknown", SevenDayApplicability: QuotaWindowUnknown, CheckedAt: nowStr, Error: "令牌已过期，切过去后自动刷新"}
				outcomes[i] = out
				return
			}
			base := firstNonEmpty(secret.BaseURL, r.BaseURL, defaultManagedBaseURL)
			endpoint := strings.TrimSpace(s.codeUsageEndpointOverride)
			if endpoint == "" {
				endpoint = strings.TrimRight(base, "/") + "/usages"
			}
			reqCtx, reqCancel := context.WithTimeout(ctx, 6*time.Second)
			payload, code, _ := quota.FetchCodeUsageWithToken(reqCtx, client, endpoint, fields.AccessToken)
			reqCancel()
			if code == "auth_rejected" {
				out.setStatus = accountStatusReloginRequired
				out.statusReason = "上游拒绝了该账号令牌，需要重新登录"
				out.summary = AccountQuotaSummary{Status: "auth_rejected", SevenDayApplicability: QuotaWindowUnknown, CheckedAt: nowStr, Error: "需要重新登录"}
				outcomes[i] = out
				return
			}
			if code != "" {
				out.summary = AccountQuotaSummary{Status: "unknown", SevenDayApplicability: QuotaWindowUnknown, CheckedAt: nowStr, Error: "读取失败（" + code + "）"}
				outcomes[i] = out
				return
			}
			wsID := ""
			if currentProfile != nil && currentProfile.UserID == r.UserID {
				wsID = currentProfile.WorkspaceID
			}
			principal := &PrincipalBinding{
				UserID:            r.UserID,
				WorkspaceID:       wsID,
				ProviderID:        defaultManagedProviderID,
				BaseURL:           normalizeBindingBaseURL(base),
				ConfigScopeID:     scopeID,
				CredentialVersion: r.CredentialVersion,
			}
			summary := buildAccountQuotaSummaryFromCodePayload(payload, principal, nowStr)
			if summary.Status == "ok" && r.Status == accountStatusReloginRequired {
				out.setStatus = accountStatusReady
				out.statusReason = ""
			}
			out.summary = summary
			outcomes[i] = out
		}(idx, row)
	}
	wg.Wait()

	results := make(map[string]AccountQuotaSummary, len(outcomes))
	for _, out := range outcomes {
		if out.setStatus != "" {
			s.markAccountStatusIfVersion(ctx, out.rowID, out.expectedVersion, out.setStatus, out.statusReason)
		}
		s.saveAccountQuotaIfVersion(ctx, out.rowID, out.expectedVersion, out.summary)
		results[out.rowID] = out.summary
	}
	return results, nil
}

func boolInput(input map[string]any, key string) bool {
	if input == nil {
		return false
	}
	v, _ := input[key].(bool)
	return v
}

func floatInput(input map[string]any, key string, fallback float64) float64 {
	if input == nil {
		return fallback
	}
	if v, ok := input[key].(float64); ok && !math.IsNaN(v) && !math.IsInf(v, 0) {
		return v
	}
	return fallback
}

const accountRelayStateKey = "account_relay_state"

func (s *NativeService) loadAccountRelayState(ctx context.Context) accountRelayState {
	state := accountRelayState{
		Priorities:       map[string]int{},
		BackoffUntil:     map[string]string{},
		AttemptedByEvent: map[string][]string{},
	}
	if s == nil || s.db == nil {
		return state
	}
	var raw string
	if err := s.db.QueryRowContext(ctx, `SELECT data FROM native_state WHERE key=?`, accountRelayStateKey).Scan(&raw); err != nil {
		return state
	}
	_ = json.Unmarshal([]byte(raw), &state)
	if state.Priorities == nil {
		state.Priorities = map[string]int{}
	}
	if state.BackoffUntil == nil {
		state.BackoffUntil = map[string]string{}
	}
	if state.AttemptedByEvent == nil {
		state.AttemptedByEvent = map[string][]string{}
	}
	return state
}

func (s *NativeService) saveAccountRelayState(ctx context.Context, state accountRelayState) error {
	if s == nil || s.db == nil {
		return nil
	}
	if len(state.AttemptedByEvent) > 64 {
		keys := make([]string, 0, len(state.AttemptedByEvent))
		for k := range state.AttemptedByEvent {
			keys = append(keys, k)
		}
		sort.Strings(keys)
		for _, k := range keys[:len(keys)-64] {
			delete(state.AttemptedByEvent, k)
		}
	}
	encoded, err := json.Marshal(state)
	if err != nil {
		return err
	}
	_, err = s.db.ExecContext(ctx, `INSERT INTO native_state(key,data) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET data=excluded.data`, accountRelayStateKey, string(encoded))
	return err
}

func (s *NativeService) setAccountPriority(ctx context.Context, accountID string, priority int) error {
	s.accountMu.Lock()
	defer s.accountMu.Unlock()
	state := s.loadAccountRelayState(ctx)
	state.Priorities[accountID] = priority
	return s.saveAccountRelayState(ctx, state)
}

func (s *NativeService) lockRelayAccount(ctx context.Context, accountID, reason string, now time.Time) error {
	s.accountMu.Lock()
	defer s.accountMu.Unlock()
	state := s.loadAccountRelayState(ctx)
	state.LockedAccountID = accountID
	state.LockedReason = reason
	state.LockedAt = storage.SortableTime(now.UTC())
	return s.saveAccountRelayState(ctx, state)
}

func (s *NativeService) recordRecoveryEventAttempt(ctx context.Context, eventKey, accountID string) error {
	if strings.TrimSpace(eventKey) == "" || strings.TrimSpace(accountID) == "" {
		return nil
	}
	s.accountMu.Lock()
	defer s.accountMu.Unlock()
	state := s.loadAccountRelayState(ctx)
	if !slices.Contains(state.AttemptedByEvent[eventKey], accountID) {
		state.AttemptedByEvent[eventKey] = append(state.AttemptedByEvent[eventKey], accountID)
	}
	return s.saveAccountRelayState(ctx, state)
}

func parseQuotaResetTime(raw string) (time.Time, bool) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return time.Time{}, false
	}
	if t, err := time.Parse(time.RFC3339Nano, trimmed); err == nil {
		return t, true
	}
	if t, err := time.Parse(time.RFC3339, trimmed); err == nil {
		return t, true
	}
	return time.Time{}, false
}

func windowRemainingPercent(win AccountQuotaWindow) (float64, bool) {
	if win.Status != QuotaWindowKnown {
		return 0, false
	}
	var rem float64
	switch {
	case win.RemainingPercent != nil:
		rem = *win.RemainingPercent
	case win.UsedPercent != nil:
		rem = 100.0 - *win.UsedPercent
	case win.UsedRatio != nil:
		rem = 100 - *win.UsedRatio*100
	default:
		return 0, false
	}
	if math.IsNaN(rem) || rem < 0 || rem > 100 {
		return 0, false
	}
	return rem, true
}

// Old summaries may have an explicit not_applicable placeholder. Unknown
// applicability or a missing declared window cannot prove a safe relay time.
func (q *AccountQuotaSummary) weeklyWindowResolved() bool {
	week, exists := q.Windows["limit_7d"]
	switch q.SevenDayApplicability {
	case QuotaWindowKnown:
		return exists && week.Status == QuotaWindowKnown
	case QuotaWindowNotApplicable:
		return !exists || week.Status == QuotaWindowNotApplicable
	default:
		return false
	}
}

func (q *AccountQuotaSummary) matchesAccount(userID string) bool {
	return q.Principal == nil || strings.TrimSpace(q.Principal.UserID) == "" || strings.TrimSpace(q.Principal.UserID) == userID
}

func longTermPressureBucket(summary *AccountQuotaSummary) int {
	maxUsed, _ := maxLongTermUsedPercent(summary)
	switch {
	case maxUsed >= 90:
		return 3
	case maxUsed >= 75:
		return 2
	case maxUsed >= 50:
		return 1
	default:
		return 0
	}
}

func maxLongTermUsedPercent(summary *AccountQuotaSummary) (float64, bool) {
	if summary == nil || len(summary.Windows) == 0 {
		return 0, false
	}
	maxUsed := 0.0
	found := false
	for _, key := range []string{"limit_7d", "limit_month_total", "limit_month_code"} {
		win, ok := summary.Windows[key]
		if !ok || win.Status != QuotaWindowKnown {
			continue
		}
		rem, hasRem := windowRemainingPercent(win)
		if !hasRem {
			continue
		}
		found = true
		used := 100.0 - rem
		if used > maxUsed {
			maxUsed = used
		}
	}
	return maxUsed, found
}

func sortedQuotaWindowKeys(windows map[string]AccountQuotaWindow) []string {
	keys := make([]string, 0, len(windows))
	for key := range windows {
		keys = append(keys, key)
	}
	sort.Strings(keys)
	return keys
}

func relayRequestWork(req relaySelectionRequest, current bool) float64 {
	next := req.NextSegmentPercent
	if next <= 0 {
		next = 1.0
	}
	coldStart := req.ColdStartPercent
	if req.NextSegmentPercent <= 0 && coldStart <= 0 && !current {
		coldStart = 0.5
	}
	if !current {
		next += coldStart
	}
	return next
}

func accountSupportsRequiredModels(modelsJSON string, required []string) bool {
	knownModels := parseStoredModelList(modelsJSON)
	if len(knownModels) == 0 {
		return true
	}
	for _, model := range required {
		if model != "" && isManagedKimiModel(model) && !modelListContains(knownModels, model) {
			return false
		}
	}
	return true
}

func accountSupportsModel(modelsJSON, model string) bool {
	if model == "" || !isManagedKimiModel(model) {
		return true
	}
	knownModels := parseStoredModelList(modelsJSON)
	return len(knownModels) == 0 || modelListContains(knownModels, model)
}

type accountFeasibility struct {
	feasible            bool
	bottleneckRemaining float64
	bottleneckWindow    string
	blockingWindows     []AccountQuotaWindow
	walletBlocked       bool
	modelIncompatible   bool
	authRejected        bool
}

func (s *NativeService) evaluateAccountFeasibility(ctx context.Context, acc AccountSummary, row accountRow, relayState accountRelayState, req relaySelectionRequest) accountFeasibility {
	now := req.Now
	if now.IsZero() {
		now = time.Now().UTC()
	}
	if acc.Status != accountStatusReady || !acc.CredentialSaved {
		return accountFeasibility{authRejected: acc.Status == accountStatusReloginRequired}
	}
	if acc.Quota == nil || acc.Quota.Status == "auth_rejected" {
		return accountFeasibility{authRejected: acc.Quota != nil && acc.Quota.Status == "auth_rejected"}
	}
	if acc.Quota.Status != "ok" {
		return accountFeasibility{}
	}
	// Check credential revocation/absence if vault is unlocked.
	if vault := s.currentAccountVault(); vault != nil && vault.Unlocked() {
		rawSecret, err := s.getAccountSecretBytes(ctx, vault, row)
		if err != nil {
			return accountFeasibility{authRejected: true}
		}
		var secret storedKimiAccountSecret
		if json.Unmarshal(rawSecret, &secret) != nil {
			return accountFeasibility{authRejected: true}
		}
		if fields, parseErr := parseRawTokenFields(secret.RawCredential); parseErr != nil || tokenIsRevokedOrEmpty(fields) {
			return accountFeasibility{authRejected: true}
		}
	}
	// Model compatibility check against affected session model(s).
	if !accountSupportsRequiredModels(row.ModelsJSON, req.RequiredModels) {
		return accountFeasibility{modelIncompatible: true}
	}
	// Freshness TTL & Principal ownership check.
	if !acc.Quota.matchesAccount(acc.UserID) {
		return accountFeasibility{}
	}
	checkedAt, parsed := parseAccountQuotaTimestamp(acc.Quota.CheckedAt)
	if !parsed || !quotaObservationFresh(checkedAt, now) {
		return accountFeasibility{}
	}
	if !acc.Quota.weeklyWindowResolved() {
		return accountFeasibility{}
	}
	if len(acc.Quota.Windows) == 0 {
		return accountFeasibility{}
	}
	// Wallet boundary check.
	if acc.Quota.Wallet == nil || acc.Quota.Wallet.Status == "" || acc.Quota.Wallet.Status == "unknown" {
		return accountFeasibility{walletBlocked: true}
	}
	if acc.Quota.Wallet.ObservedAt != "" {
		if obs, ok := parseAccountQuotaTimestamp(acc.Quota.Wallet.ObservedAt); !ok || !quotaObservationFresh(obs, now) {
			return accountFeasibility{walletBlocked: true}
		}
	}
	if acc.Quota.Wallet.Status == "enabled" && !req.AllowWallet {
		return accountFeasibility{walletBlocked: true}
	}
	if acc.Quota.Wallet.Status != "disabled" && acc.Quota.Wallet.Status != "not_applicable" && !(acc.Quota.Wallet.Status == "enabled" && req.AllowWallet) {
		return accountFeasibility{walletBlocked: true}
	}
	// Backoff check.
	if bStr := relayState.BackoffUntil[acc.ID]; bStr != "" {
		if bAt, ok := parseAccountQuotaTimestamp(bStr); ok && now.Before(bAt) {
			return accountFeasibility{}
		}
	}

	reqTotal := relayRequestWork(req, acc.Current)

	minNet := math.MaxFloat64
	worstWin := ""
	knownWindows := 0
	var blocking []AccountQuotaWindow
	hasUnknownOrExpired := false

	// Deterministic window iteration order.
	for _, k := range sortedQuotaWindowKeys(acc.Quota.Windows) {
		win := acc.Quota.Windows[k]
		if win.Status == QuotaWindowNotApplicable {
			continue
		}
		if win.Status != QuotaWindowKnown {
			hasUnknownOrExpired = true
			blocking = append(blocking, win)
			continue
		}
		if win.ObservedAt != "" {
			if obs, ok := parseAccountQuotaTimestamp(win.ObservedAt); !ok || !quotaObservationFresh(obs, now) {
				hasUnknownOrExpired = true
				blocking = append(blocking, AccountQuotaWindow{Key: win.Key, Label: win.Label, Status: QuotaWindowUnknown})
				continue
			}
		}
		if win.ResetAt != nil && strings.TrimSpace(*win.ResetAt) != "" {
			if reset, ok := parseQuotaResetTime(*win.ResetAt); !ok || !now.Before(reset) {
				hasUnknownOrExpired = true
				blocking = append(blocking, AccountQuotaWindow{Key: win.Key, Label: win.Label, Status: QuotaWindowUnknown})
				continue
			}
		}
		rem, hasRem := windowRemainingPercent(win)
		if !hasRem {
			hasUnknownOrExpired = true
			blocking = append(blocking, AccountQuotaWindow{Key: win.Key, Label: win.Label, Status: QuotaWindowUnknown})
			continue
		}
		knownWindows++
		net := rem - req.ReservePercent
		if net+1e-9 < reqTotal {
			blocking = append(blocking, win)
		}
		if net < minNet {
			minNet = net
			worstWin = firstNonEmpty(win.Label, win.Key)
		}
	}
	if knownWindows == 0 {
		return accountFeasibility{}
	}
	if hasUnknownOrExpired || len(blocking) > 0 {
		return accountFeasibility{
			feasible:            false,
			bottleneckRemaining: minNet,
			bottleneckWindow:    worstWin,
			blockingWindows:     blocking,
		}
	}
	return accountFeasibility{
		feasible:            true,
		bottleneckRemaining: minNet,
		bottleneckWindow:    worstWin,
	}
}

func (s *NativeService) computeRelayWaitTarget(accounts []AccountSummary, rowsByID map[string]accountRow, relayState accountRelayState, req relaySelectionRequest) *RelayWaitTarget {
	now := req.Now
	if now.IsZero() {
		now = time.Now().UTC()
	}
	var bestAcc *AccountSummary
	var bestTime time.Time
	var bestWindow string

	for i := range accounts {
		acc := &accounts[i]
		if acc.Status != accountStatusReady || !acc.CredentialSaved || acc.Quota == nil || !acc.Quota.matchesAccount(acc.UserID) {
			continue
		}
		// A zero reserve checks all timestamps and the wallet but allows
		// exhausted windows so we can calculate their joint reset below.
		if _, ok, _, _ := evaluateSubscriptionQuotaAdmission(*acc.Quota, req.AllowWallet, 0, now); !ok {
			continue
		}
		if !accountSupportsRequiredModels(rowsByID[acc.ID].ModelsJSON, req.RequiredModels) {
			continue
		}

		// Compute t_i = max_{w in blockingWindows(i)} t_{i,w}
		var maxReset time.Time
		var maxWindow string
		definite := true

		if bStr := relayState.BackoffUntil[acc.ID]; bStr != "" {
			if bAt, ok := parseAccountQuotaTimestamp(bStr); ok && now.Before(bAt) {
				maxReset = bAt
				maxWindow = "backoff"
			}
		}

		reqTotal := relayRequestWork(req, acc.Current)
		for _, k := range sortedQuotaWindowKeys(acc.Quota.Windows) {
			win := acc.Quota.Windows[k]
			if win.Status == QuotaWindowNotApplicable {
				continue
			}
			rem, _ := windowRemainingPercent(win) // validated by evaluateSubscriptionQuotaAdmission
			if rem-req.ReservePercent+1e-9 >= reqTotal {
				continue
			}
			// Even one blocking window without a reset rules out an estimate.
			if win.ResetAt == nil {
				definite = false
				break
			}
			reset, ok := parseQuotaResetTime(*win.ResetAt)
			if !ok || !now.Before(reset) {
				definite = false
				break
			}
			if reset.After(maxReset) {
				maxReset = reset
				maxWindow = firstNonEmpty(win.Label, accountQuotaWindowLabel(k))
			}
		}
		if !definite || maxReset.IsZero() {
			continue
		}
		if bestAcc == nil || maxReset.Before(bestTime) || (maxReset.Equal(bestTime) && acc.ID < bestAcc.ID) {
			bestAcc = acc
			bestTime = maxReset
			bestWindow = maxWindow
		}
	}

	if bestAcc == nil {
		return &RelayWaitTarget{
			Available: false,
			Known:     false,
			Reason:    "所有账号均不可用且缺少明确的重置时间（或需要重新登录）",
		}
	}
	return &RelayWaitTarget{
		Available:      true,
		Known:          true,
		AccountID:      bestAcc.ID,
		UserID:         bestAcc.UserID,
		Label:          bestAcc.Label,
		WaitUntil:      storage.SortableTime(bestTime.UTC()),
		BlockingWindow: bestWindow,
		NeedsRefresh:   true,
	}
}

func (s *NativeService) selectRelayAccount(ctx context.Context, accounts []AccountSummary, rowsByID map[string]accountRow, req relaySelectionRequest) RelaySelectionResult {
	now := req.Now
	if now.IsZero() {
		now = time.Now().UTC()
		req.Now = now
	}
	relayState := s.loadAccountRelayState(ctx)
	excludedSet := map[string]bool{}
	var excludedList []string
	if req.EventKey != "" {
		for _, id := range relayState.AttemptedByEvent[req.EventKey] {
			excludedSet[id] = true
			excludedList = append(excludedList, id)
		}
	}

	var currentAcc *AccountSummary
	for i := range accounts {
		if accounts[i].Current {
			currentAcc = &accounts[i]
			break
		}
	}

	trigger := strings.TrimSpace(req.Trigger)
	if currentAcc != nil && trigger == "" && req.LongTermBudgetBand > 0 {
		if maxLT, ok := maxLongTermUsedPercent(currentAcc.Quota); ok && maxLT >= req.LongTermBudgetBand {
			trigger = "long_term_budget"
		}
	}

	var candidates []RelayCandidate
	var currentCandidate *RelayCandidate
	for i := range accounts {
		acc := accounts[i]
		if excludedSet[acc.ID] {
			continue
		}
		row := rowsByID[acc.ID]
		feas := s.evaluateAccountFeasibility(ctx, acc, row, relayState, req)
		if !feas.feasible {
			continue
		}
		newPenalty := 1
		if acc.Current {
			newPenalty = 0
		}
		coldStart := relayRequestWork(req, acc.Current) - relayRequestWork(req, true)
		netWork := feas.bottleneckRemaining
		if !acc.Current {
			netWork -= coldStart
		}
		cand := RelayCandidate{
			AccountID:              acc.ID,
			UserID:                 acc.UserID,
			Label:                  acc.Label,
			NewActivePenalty:       newPenalty,
			UserPriority:           relayState.Priorities[acc.ID],
			LongTermPressureBucket: longTermPressureBucket(acc.Quota),
			NetExecutableWork:      netWork,
			BottleneckRemaining:    feas.bottleneckRemaining,
			BottleneckWindow:       feas.bottleneckWindow,
		}
		if acc.Current {
			copied := cand
			currentCandidate = &copied
		}
		// On explicit trigger against current (auth_failure / quota_exhausted / cannot_fit / user_initiated),
		// do not pick current again unless long_term_budget only suggests switching if an alternate is better.
		if acc.Current && (trigger == "auth_failure" || trigger == "quota_exhausted" || trigger == "cannot_fit" || trigger == "user_initiated") {
			continue
		}
		candidates = append(candidates, cand)
	}

	// Keep current account if no explicit switch trigger and current is feasible (or locked without trigger).
	if currentCandidate != nil && trigger == "" {
		return RelaySelectionResult{
			KeepCurrent:     true,
			Selected:        currentCandidate,
			Candidates:      append([]RelayCandidate{*currentCandidate}, filterNonCurrentCandidates(candidates)...),
			LockedAccountID: relayState.LockedAccountID,
			ExcludedByEvent: excludedList,
		}
	}

	// Stable lexicographic sort:
	// (newActivePenalty_i, userPriority_i, longTermPressureBucket_i, -netExecutableWork_i, account.ID)
	sort.Slice(candidates, func(i, j int) bool {
		a, b := candidates[i], candidates[j]
		if a.NewActivePenalty != b.NewActivePenalty {
			return a.NewActivePenalty < b.NewActivePenalty
		}
		if a.UserPriority != b.UserPriority {
			return a.UserPriority < b.UserPriority
		}
		if a.LongTermPressureBucket != b.LongTermPressureBucket {
			return a.LongTermPressureBucket < b.LongTermPressureBucket
		}
		if math.Abs(a.NetExecutableWork-b.NetExecutableWork) > 1e-6 {
			return a.NetExecutableWork > b.NetExecutableWork
		}
		return a.AccountID < b.AccountID
	})

	if len(candidates) > 0 {
		best := candidates[0]
		return RelaySelectionResult{
			KeepCurrent:     best.NewActivePenalty == 0,
			Trigger:         trigger,
			Selected:        &best,
			Candidates:      candidates,
			LockedAccountID: relayState.LockedAccountID,
			ExcludedByEvent: excludedList,
		}
	}

	waitTarget := s.computeRelayWaitTarget(accounts, rowsByID, relayState, req)
	return RelaySelectionResult{
		KeepCurrent:     false,
		Trigger:         trigger,
		Candidates:      []RelayCandidate{},
		WaitTarget:      waitTarget,
		LockedAccountID: relayState.LockedAccountID,
		ExcludedByEvent: excludedList,
	}
}

func filterNonCurrentCandidates(items []RelayCandidate) []RelayCandidate {
	out := make([]RelayCandidate, 0, len(items))
	for _, item := range items {
		if item.NewActivePenalty != 0 {
			out = append(out, item)
		}
	}
	return out
}

func (s *NativeService) officialApprovalEntryReachable(ctx context.Context) bool {
	if s.currentHostPID() > 0 {
		return true
	}
	return s.detectRunningKimiCLI(ctx)
}

func (s *NativeService) providerDependsOnManagedSwitch(cfg map[string]any, providerID, currentOAuthKey, targetOAuthKey string) bool {
	if cfg == nil || strings.TrimSpace(providerID) == "" {
		return true
	}
	pid := strings.TrimSpace(providerID)
	if pid == defaultManagedProviderID || pid == "kimi-code" {
		return true
	}
	providers, ok := cfg["providers"].(map[string]any)
	if !ok {
		return true
	}
	providerCfg, ok := providers[pid].(map[string]any)
	if !ok || providerCfg == nil {
		return true
	}
	if classifyProvider(pid, providerCfg) == ProviderTypeSubscription {
		return true
	}
	if oauth, _ := providerCfg["oauth"].(map[string]any); oauth != nil {
		if k, _ := oauth["key"].(string); strings.TrimSpace(k) != "" {
			san := sanitizeOAuthKey(k)
			if san == defaultManagedOAuthKey ||
				(currentOAuthKey != "" && san == sanitizeOAuthKey(currentOAuthKey)) ||
				(targetOAuthKey != "" && san == sanitizeOAuthKey(targetOAuthKey)) {
				return true
			}
		}
	}
	return false
}

func (s *NativeService) sessionDependsOnManagedSwitch(ctx context.Context, session NativeSession, cfg map[string]any, currentOAuthKey, targetOAuthKey string) (bool, string) {
	if cfg == nil {
		return true, ""
	}
	var cachedAgentModel string
	var tasks map[string]NativeTask
	var subagentTurns map[string]string
	var hasCache bool
	s.mu.Lock()
	if c, ok := s.cache[session.ID]; ok {
		hasCache = true
		if c.agent != nil {
			cachedAgentModel = strings.TrimSpace(c.agent.Model)
		}
		if len(c.tasks) > 0 {
			tasks = make(map[string]NativeTask, len(c.tasks))
			for k, v := range c.tasks {
				tasks[k] = v
			}
		}
		if len(c.subagentTurns) > 0 {
			subagentTurns = make(map[string]string, len(c.subagentTurns))
			for k, v := range c.subagentTurns {
				subagentTurns[k] = v
			}
		}
	}
	s.mu.Unlock()

	model := strings.TrimSpace(session.Model)
	if session.AgentConfig != nil && strings.TrimSpace(session.AgentConfig.Model) != "" {
		model = strings.TrimSpace(session.AgentConfig.Model)
	}
	if cachedAgentModel != "" {
		model = cachedAgentModel
	}
	if model == "" {
		return true, ""
	}
	policy := resolveCachePolicyFromConfig(model, cfg)
	if s.providerDependsOnManagedSwitch(cfg, policy.Provider, currentOAuthKey, targetOAuthKey) {
		return true, policy.Provider
	}

	status := strings.ToLower(strings.TrimSpace(session.Status))
	openBG := 0
	if status != "idle" && status != "background" {
		openBG = s.openBackground(ctx, session.ID)
	}
	if (status == "background" || openBG > 0) && (!hasCache || len(tasks) == 0) {
		return true, policy.Provider
	}
	for _, task := range tasks {
		if !activeTask(task) {
			continue
		}
		if task.Kind == "subagent" || task.ChildAgentID != "" || task.Kind == "" {
			if strings.TrimSpace(task.Model) == "" {
				return true, policy.Provider
			}
			subPolicy := resolveCachePolicyFromConfig(task.Model, cfg)
			if s.providerDependsOnManagedSwitch(cfg, subPolicy.Provider, currentOAuthKey, targetOAuthKey) {
				return true, subPolicy.Provider
			}
		} else if strings.TrimSpace(task.Model) != "" {
			taskPolicy := resolveCachePolicyFromConfig(task.Model, cfg)
			if s.providerDependsOnManagedSwitch(cfg, taskPolicy.Provider, currentOAuthKey, targetOAuthKey) {
				return true, taskPolicy.Provider
			}
		}
	}
	for aid := range subagentTurns {
		confirmedNonKimi := false
		for _, task := range tasks {
			if (task.ChildAgentID == aid || task.AgentID == aid) && strings.TrimSpace(task.Model) != "" {
				subPolicy := resolveCachePolicyFromConfig(task.Model, cfg)
				if !s.providerDependsOnManagedSwitch(cfg, subPolicy.Provider, currentOAuthKey, targetOAuthKey) {
					confirmedNonKimi = true
					break
				}
			}
		}
		if !confirmedNonKimi {
			return true, policy.Provider
		}
	}
	return false, policy.Provider
}

func (s *NativeService) findBusySessions(ctx context.Context) ([]AccountBusySession, []NativeSession, error) {
	busy, _, sessions, err := s.findBusySessionsWithImpact(ctx, "")
	return busy, sessions, err
}

func (s *NativeService) findBusySessionsWithImpact(ctx context.Context, targetOAuthKey string) ([]AccountBusySession, []AccountBusySession, []NativeSession, error) {
	sessions, err := s.kap.Sessions(ctx)
	if err != nil {
		return nil, nil, nil, err
	}
	cfg := s.cachedOfficialConfig(ctx, time.Now().UTC())
	rawCurrentOAuthKey, currentOAuthHost, currentBaseURL, _, _ := s.readManagedProviderConfig(ctx)
	currentOAuthKey := resolveManagedRuntimeOAuthKey(rawCurrentOAuthKey, currentOAuthHost, currentBaseURL)
	officialChecked := false
	officialReachable := false
	isOfficialReachable := func() bool {
		if !officialChecked {
			officialChecked = true
			officialReachable = s.officialApprovalEntryReachable(ctx)
		}
		return officialReachable
	}

	busy := []AccountBusySession{}
	impact := []AccountBusySession{}
	for _, session := range sessions {
		activeReasons := []string{}
		approvalReasons := []string{}
		status := strings.ToLower(strings.TrimSpace(session.Status))
		if session.MainTurnActive {
			activeReasons = append(activeReasons, "正在运行回合")
		} else if status == "background" {
			activeReasons = append(activeReasons, "有后台子代理正在运行")
		} else if session.Busy {
			activeReasons = append(activeReasons, "正在运行回合")
		}
		if session.PendingInteraction != "" && session.PendingInteraction != "none" {
			approvalReasons = append(approvalReasons, "有待批准或待回答操作")
		}
		if snap, ok := s.automationSnapshot(session.ID); ok && snap.approvals > 0 {
			approvalReasons = append(approvalReasons, "有待批准操作")
		}
		// Trust an explicit live "idle" activity from the official server over the
		// offline wire.jsonl counter: after a client exit or restart, a lost
		// background task may not have a task.terminated record on disk yet.
		if status != "idle" && status != "background" && s.openBackground(ctx, session.ID) > 0 {
			activeReasons = append(activeReasons, "有后台子代理尚未返回")
		}
		if len(activeReasons) == 0 && len(approvalReasons) == 0 {
			continue
		}
		affected, providerID := s.sessionDependsOnManagedSwitch(ctx, session, cfg, currentOAuthKey, targetOAuthKey)
		if !affected {
			continue
		}
		allReasons := append(append([]string{}, activeReasons...), approvalReasons...)
		reasonText := strings.Join(uniqueStrings(allReasons), "、")
		title := firstNonEmpty(session.Title, session.ID)
		if len(activeReasons) > 0 || isOfficialReachable() {
			entry := AccountBusySession{
				ID:         session.ID,
				Title:      title,
				Reason:     reasonText,
				Affected:   true,
				ImpactOnly: false,
				ProviderID: providerID,
			}
			busy = append(busy, entry)
			impact = append(impact, entry)
		} else {
			// Stationary pending approval exclusively controlled via covered KimiCode+ path:
			// downgrade from hard busy blocker into ImpactItems only (switch never approves tool).
			impact = append(impact, AccountBusySession{
				ID:         session.ID,
				Title:      title,
				Reason:     reasonText,
				Affected:   true,
				ImpactOnly: true,
				ProviderID: providerID,
			})
		}
	}
	return busy, impact, sessions, nil
}

func uniqueStrings(items []string) []string {
	seen := map[string]bool{}
	out := make([]string, 0, len(items))
	for _, item := range items {
		if !seen[item] {
			seen[item] = true
			out = append(out, item)
		}
	}
	return out
}

func (s *NativeService) readActiveManagedModel(ctx context.Context, requestedModel string) string {
	if trimmed := strings.TrimSpace(requestedModel); trimmed != "" {
		return trimmed
	}
	raw, err := s.kap.Request(ctx, http.MethodGet, "/config", nil)
	if err != nil {
		return ""
	}
	var cfg map[string]any
	if json.Unmarshal(raw, &cfg) != nil {
		return ""
	}
	if model, _ := cfg["defaultModel"].(string); strings.TrimSpace(model) != "" {
		return strings.TrimSpace(model)
	}
	if model, _ := cfg["default_model"].(string); strings.TrimSpace(model) != "" {
		return strings.TrimSpace(model)
	}
	return ""
}

func isManagedKimiModel(modelID string) bool {
	trimmed := strings.TrimSpace(modelID)
	return strings.HasPrefix(trimmed, "kimi-code/") || strings.HasPrefix(trimmed, defaultManagedProviderID+"/")
}

func normalizeManagedModelKey(modelID string) string {
	trimmed := strings.TrimSpace(modelID)
	trimmed = strings.TrimPrefix(trimmed, defaultManagedProviderID+"/")
	trimmed = strings.TrimPrefix(trimmed, "kimi-code/")
	return trimmed
}

func (s *NativeService) snapshotManagedModels(ctx context.Context) []string {
	if s.kap == nil {
		return nil
	}
	models, err := s.kap.Models(ctx)
	if err != nil || len(models) == 0 {
		return nil
	}
	out := make([]string, 0, len(models))
	seen := map[string]bool{}
	for _, m := range models {
		if m.Provider == defaultManagedProviderID || m.Provider == "kimi-code" || isManagedKimiModel(m.ID) {
			key := normalizeManagedModelKey(m.ID)
			if key != "" && !seen[key] {
				seen[key] = true
				out = append(out, key)
			}
		}
	}
	return out
}

func parseStoredModelList(raw string) []string {
	if strings.TrimSpace(raw) == "" {
		return nil
	}
	var out []string
	if json.Unmarshal([]byte(raw), &out) != nil {
		return nil
	}
	return out
}

func modelListContains(models []string, activeModel string) bool {
	want := normalizeManagedModelKey(activeModel)
	if want == "" {
		return true
	}
	for _, m := range models {
		if strings.EqualFold(normalizeManagedModelKey(m), want) {
			return true
		}
	}
	return false
}

func (s *NativeService) accountsSwitchPreflight(ctx context.Context, input map[string]any) (AccountSwitchPreflight, error) {
	targetID := stringInput(input, "id")
	if targetID == "" {
		return AccountSwitchPreflight{}, errors.New("缺少目标账号 ID")
	}
	row, err := s.loadAccountRow(ctx, targetID)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return AccountSwitchPreflight{}, errors.New("未找到目标账号")
		}
		return AccountSwitchPreflight{}, err
	}
	vault := s.currentAccountVault()
	unlocked := vault != nil && vault.Unlocked()

	profile, _, _ := s.readOfficialUserInfo(ctx)
	currentUserID := ""
	if profile != nil {
		currentUserID = profile.UserID
	}

	requiresLogin := row.Status == accountStatusReloginRequired
	if unlocked && !requiresLogin {
		rawSecret, getErr := s.getAccountSecretBytes(ctx, vault, row)
		if getErr != nil {
			requiresLogin = true
		} else {
			var secret storedKimiAccountSecret
			if json.Unmarshal(rawSecret, &secret) != nil {
				requiresLogin = true
			} else if fields, parseErr := parseRawTokenFields(secret.RawCredential); parseErr != nil || tokenIsRevokedOrEmpty(fields) {
				requiresLogin = true
				s.markAccountStatusIfVersion(ctx, row.ID, row.CredentialVersion, accountStatusReloginRequired, "令牌已失效，需要重新登录")
				row.Status = accountStatusReloginRequired
				row.StatusReason = "令牌已失效，需要重新登录"
			}
		}
	}

	targetOAuthKey := resolveManagedRuntimeOAuthKey(row.OAuthKey, row.OAuthHost, firstNonEmpty(row.BaseURL, defaultManagedBaseURL))
	busySessions, impactItems, _, err := s.findBusySessionsWithImpact(ctx, targetOAuthKey)
	if err != nil {
		return AccountSwitchPreflight{}, err
	}

	warnings := []string{
		"切换后各会话的第一次请求不会命中提示词缓存（缓存按账号计算）。",
	}
	cliRunning := s.detectRunningKimiCLI(ctx)
	if cliRunning {
		warnings = append(warnings, "检测到本机有正在运行的 kimi 命令行进程，切换后它也会跟着切到新账号。")
	}

	activeModel := s.readActiveManagedModel(ctx, stringInput(input, "activeModel"))
	modelMayDiffer := false
	modelExplicitlyIncompatible := false
	if activeModel != "" && isManagedKimiModel(activeModel) {
		knownModels := parseStoredModelList(row.ModelsJSON)
		if len(knownModels) > 0 {
			if !modelListContains(knownModels, activeModel) {
				modelMayDiffer = true
				modelExplicitlyIncompatible = true
				warnings = append(warnings, fmt.Sprintf("当前会话使用的模型（%s）不在目标账号已记录的可用模型列表中，切换前请确认。", activeModel))
			}
		} else {
			currentPlan := ""
			if profile != nil {
				currentPlan = strings.TrimSpace(profile.Plan)
			}
			targetPlan := strings.TrimSpace(row.Plan)
			if targetPlan != "" && currentPlan != "" && !strings.EqualFold(targetPlan, currentPlan) {
				modelMayDiffer = true
				warnings = append(warnings, fmt.Sprintf("当前会话使用的模型（%s）可能不在目标账号套餐（%s）的可用范围内，切换前请确认。", activeModel, targetPlan))
			} else if strings.Contains(strings.ToLower(targetPlan), "free") || strings.Contains(targetPlan, "免费") {
				modelMayDiffer = true
				warnings = append(warnings, fmt.Sprintf("目标账号当前套餐为「%s」，当前模型（%s）可能不可用，切换前请确认。", targetPlan, activeModel))
			}
		}
	}

	var sourcePrincipal *PrincipalBinding
	var bindingEpoch uint64
	if s.db != nil {
		if liveBinding, _, bErr := s.resolveLivePrincipalBinding(ctx); bErr == nil {
			copied := liveBinding
			sourcePrincipal = &copied
			bindingEpoch = liveBinding.BindingEpoch
		}
	}

	summary := s.accountRowToSummary(ctx, row, currentUserID)
	canForceSwitch := unlocked && !requiresLogin && !summary.Current && !modelExplicitlyIncompatible
	canSwitch := canForceSwitch && len(busySessions) == 0

	var waitTarget *RelayWaitTarget
	if rows, rowsErr := s.loadAccountRows(ctx); rowsErr == nil && len(rows) > 0 {
		allAccounts := make([]AccountSummary, 0, len(rows))
		rowsByID := make(map[string]accountRow, len(rows))
		for _, r := range rows {
			allAccounts = append(allAccounts, s.accountRowToSummary(ctx, r, currentUserID))
			rowsByID[r.ID] = r
		}
		sel := s.selectRelayAccount(ctx, allAccounts, rowsByID, relaySelectionRequest{
			RequiredModels: []string{activeModel},
			Trigger:        "user_initiated",
			Now:            time.Now().UTC(),
		})
		waitTarget = sel.WaitTarget
	}

	return AccountSwitchPreflight{
		Target:            summary,
		VaultUnlocked:     unlocked,
		CanSwitch:         canSwitch,
		CanSwitchDirectly: canSwitch && len(impactItems) == 0 && !cliRunning && !modelMayDiffer && bindingEpoch > 0 && sourcePrincipal != nil && summary.CredentialSaved,
		CanForceSwitch:    canForceSwitch,
		RequiresLogin:     requiresLogin,
		BusySessions:      busySessions,
		ImpactItems:       impactItems,
		SourcePrincipal:   sourcePrincipal,
		BindingEpoch:      bindingEpoch,
		TargetQuota:       summary.Quota,
		WaitTarget:        waitTarget,
		Warnings:          warnings,
		CLIRunning:        cliRunning,
		ActiveModel:       activeModel,
		ModelMayDiffer:    modelMayDiffer,
	}, nil
}

func (s *NativeService) currentHostPID() int {
	if s.hostPIDProvider != nil {
		return s.hostPIDProvider()
	}
	if !hostPlatformSupported {
		return 0
	}
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	status := s.attachStatus(ctx)
	host, _ := status["host"].(map[string]any)
	switch v := host["pid"].(type) {
	case int:
		return v
	case int64:
		return int(v)
	case float64:
		return int(v)
	default:
		return 0
	}
}

type accountSwitchOptions struct {
	TargetID                  string
	WaitUntilIdle             bool
	Force                     bool
	ConfirmForce              bool
	ExpectedPID               int
	QueuedSeq                 uint64
	ExpectedSourceUserID      string
	ExpectedSourceWorkspaceID string
	ExpectedTargetID          string
	ExpectedTargetUserID      string
	ExpectedTargetWorkspaceID string
	ExpectedSessionID         string
	ExpectedContextRevision   string
	ExpectedTurnID            string
	ExpectedBindingEpoch      uint64
	ContinueTurnID            string
	ActiveModel               string
	AllowWallet               bool
	HasExpectedSourceWS       bool
	HasExpectedTargetWS       bool
}

func (s *NativeService) accountsSwitch(ctx context.Context, input map[string]any) (AccountSwitchResult, error) {
	targetID := stringInput(input, "id")
	if targetID == "" {
		return AccountSwitchResult{}, errors.New("缺少目标账号 ID")
	}
	waitUntilIdle, _ := input["waitUntilIdle"].(bool)
	force, _ := input["force"].(bool)
	confirmForce, _ := input["confirmForce"].(bool)
	expectedPID := intInput(input, "expectedPid", 0)
	if expectedPID <= 0 {
		expectedPID = s.currentHostPID()
	}
	expectedEpoch := intInput(input, "expectedBindingEpoch", 0)
	if expectedEpoch < 0 {
		expectedEpoch = 0
	}
	_, hasSourceWS := input["expectedSourceWorkspaceId"]
	_, hasTargetWS := input["expectedTargetWorkspaceId"]
	return s.executeAccountSwitchWithOptions(ctx, accountSwitchOptions{
		TargetID:                  targetID,
		WaitUntilIdle:             waitUntilIdle,
		Force:                     force,
		ConfirmForce:              confirmForce,
		ExpectedPID:               expectedPID,
		ExpectedSourceUserID:      stringInput(input, "expectedSourceUserId"),
		ExpectedSourceWorkspaceID: stringInput(input, "expectedSourceWorkspaceId"),
		ExpectedTargetID:          stringInput(input, "expectedTargetId"),
		ExpectedTargetUserID:      stringInput(input, "expectedTargetUserId"),
		ExpectedTargetWorkspaceID: stringInput(input, "expectedTargetWorkspaceId"),
		ExpectedSessionID:         stringInput(input, "expectedSessionId"),
		ExpectedContextRevision:   stringInput(input, "expectedContextRevision"),
		ExpectedTurnID:            stringInput(input, "expectedTurnId"),
		ExpectedBindingEpoch:      uint64(expectedEpoch),
		ContinueTurnID:            stringInput(input, "continueTurnId"),
		ActiveModel:               stringInput(input, "activeModel"),
		AllowWallet:               boolInput(input, "allowWallet"),
		HasExpectedSourceWS:       hasSourceWS,
		HasExpectedTargetWS:       hasTargetWS,
	})
}

func (s *NativeService) executeAccountSwitch(ctx context.Context, targetID string, waitUntilIdle, force bool, expectedPID int, queuedSeq uint64) (AccountSwitchResult, error) {
	return s.executeAccountSwitchWithOptions(ctx, accountSwitchOptions{
		TargetID:      targetID,
		WaitUntilIdle: waitUntilIdle,
		Force:         force,
		ConfirmForce:  force, // internal queued / programmatic legacy helper
		ExpectedPID:   expectedPID,
		QueuedSeq:     queuedSeq,
	})
}

func (s *NativeService) executeAccountSwitchWithOptions(ctx context.Context, opts accountSwitchOptions) (AccountSwitchResult, error) {
	targetID := opts.TargetID
	waitUntilIdle := opts.WaitUntilIdle
	force := opts.Force
	confirmForce := opts.ConfirmForce
	expectedPID := opts.ExpectedPID
	queuedSeq := opts.QueuedSeq

	s.switchMu.Lock()
	defer s.switchMu.Unlock()

	// A queued switch must survive an ACCOUNT_SWITCH_BUSY retry: validate the
	// slot without consuming it here, and only take ownership once Step 1 has
	// confirmed the switch can really run.
	if err := s.validateQueuedSwitch(ctx, queuedSeq, targetID); err != nil {
		return AccountSwitchResult{}, err
	}

	vault := s.currentAccountVault()
	if vault == nil {
		return AccountSwitchResult{}, errors.New("加密凭据库不可用")
	}
	if !vault.Unlocked() {
		return AccountSwitchResult{}, errors.New("请先解锁加密凭据库后再切换账号")
	}

	if opts.ExpectedTargetID != "" && opts.ExpectedTargetID != targetID {
		return AccountSwitchResult{}, &NativeError{Code: "CONFIRMATION_STALE", Status: http.StatusConflict, Message: "目标账号已变化，请重新确认后再切换"}
	}

	targetRow, err := s.loadAccountRow(ctx, targetID)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return AccountSwitchResult{}, errors.New("未找到目标账号")
		}
		return AccountSwitchResult{}, err
	}
	if opts.ExpectedTargetUserID != "" && opts.ExpectedTargetUserID != targetRow.UserID {
		return AccountSwitchResult{}, &NativeError{Code: "CONFIRMATION_STALE", Status: http.StatusConflict, Message: "目标账号身份已变化，请重新确认后再切换"}
	}
	if opts.HasExpectedTargetWS {
		targetSum := s.accountRowToSummary(ctx, targetRow, "")
		targetWS := strings.TrimSpace(targetSum.WorkspaceID)
		if opts.ExpectedTargetWorkspaceID != targetWS {
			return AccountSwitchResult{}, &NativeError{Code: "CONFIRMATION_STALE", Status: http.StatusConflict, Message: "目标账号工作区已变化，请重新确认后再切换"}
		}
	}
	if targetRow.Status == accountStatusReloginRequired {
		return AccountSwitchResult{}, &NativeError{Code: "ACCOUNT_RELOGIN_REQUIRED", Message: "目标账号的令牌已失效，请先重新登录"}
	}
	rawTargetSecret, err := s.getAccountSecretBytes(ctx, vault, targetRow)
	if err != nil {
		s.markAccountStatusIfVersion(ctx, targetRow.ID, targetRow.CredentialVersion, accountStatusReloginRequired, "未找到该账号的加密凭据，需要重新登录")
		return AccountSwitchResult{}, &NativeError{Code: "ACCOUNT_RELOGIN_REQUIRED", Message: "未找到目标账号凭据，请先重新登录"}
	}
	var targetSecret storedKimiAccountSecret
	if err := json.Unmarshal(rawTargetSecret, &targetSecret); err != nil {
		return AccountSwitchResult{}, errors.New("目标账号凭据格式损坏")
	}
	targetFields, err := parseRawTokenFields(targetSecret.RawCredential)
	if err != nil || tokenIsRevokedOrEmpty(targetFields) {
		s.markAccountStatusIfVersion(ctx, targetRow.ID, targetRow.CredentialVersion, accountStatusReloginRequired, "目标账号令牌已失效，需要重新登录")
		return AccountSwitchResult{}, &NativeError{Code: "ACCOUNT_RELOGIN_REQUIRED", Message: "目标账号令牌已失效，请先重新登录"}
	}

	// Confirm-bound source identity & bindingEpoch checks (force NEVER bypasses commit guards).
	var preSwitchBinding PrincipalBinding
	if s.db != nil {
		if scopeState, scopeOK, _ := s.loadBindingScopeState(ctx, s.configScopeID()); scopeOK {
			preSwitchBinding = scopeState.Principal
		}
	}
	if s.db != nil && (opts.ExpectedBindingEpoch > 0 || opts.ExpectedSourceUserID != "" || opts.HasExpectedSourceWS) {
		liveBinding, _, bErr := s.resolveLivePrincipalBinding(ctx)
		if bErr != nil {
			return AccountSwitchResult{}, &NativeError{Code: "CONFIRMATION_STALE", Status: http.StatusConflict, Message: "无法核实当前账号绑定状态，请重新确认"}
		}
		preSwitchBinding = liveBinding
		if opts.ExpectedBindingEpoch > 0 && liveBinding.BindingEpoch != opts.ExpectedBindingEpoch {
			return AccountSwitchResult{}, &NativeError{Code: "CONFIRMATION_STALE", Status: http.StatusConflict, Message: "账号绑定周期已变化，请刷新后再试"}
		}
		if opts.ExpectedSourceUserID != "" && strings.TrimSpace(liveBinding.UserID) != opts.ExpectedSourceUserID {
			return AccountSwitchResult{}, &NativeError{Code: "CONFIRMATION_STALE", Status: http.StatusConflict, Message: "当前登录账号已变化，请重新确认后再切换"}
		}
		if opts.HasExpectedSourceWS && strings.TrimSpace(liveBinding.WorkspaceID) != opts.ExpectedSourceWorkspaceID {
			return AccountSwitchResult{}, &NativeError{Code: "CONFIRMATION_STALE", Status: http.StatusConflict, Message: "当前工作区已变化，请重新确认后再切换"}
		}
	}

	// Model compatibility + context limit + session version + Goal + intent dedup guards (never bypassed by force).
	checkModel := s.readActiveManagedModel(ctx, opts.ActiveModel)
	if !accountSupportsModel(targetRow.ModelsJSON, checkModel) {
		return AccountSwitchResult{}, errors.New("目标账号不支持当前会话所用的模型（" + checkModel + "）")
	}

	hasSessionGuard := opts.ExpectedSessionID != "" || opts.ExpectedContextRevision != "" || opts.ExpectedTurnID != "" || opts.ContinueTurnID != ""
	var continueSessionModel string
	var continueRevision string
	if hasSessionGuard {
		if opts.ExpectedSessionID == "" {
			return AccountSwitchResult{}, &NativeError{Code: "CONFIRMATION_STALE", Status: http.StatusConflict, Message: "缺少会话版本绑定标识，请刷新后再试"}
		}
		now := time.Now().UTC()
		snap, exists, snapErr := s.refreshAutomationSnapshot(ctx, opts.ExpectedSessionID, now)
		if snapErr != nil {
			return AccountSwitchResult{}, snapErr
		}
		if !exists {
			if _, viewErr := s.sessionView(ctx, opts.ExpectedSessionID); viewErr == nil {
				snap, exists = s.automationSnapshot(opts.ExpectedSessionID)
			}
		}
		if !exists || snap.session.Archived {
			return AccountSwitchResult{}, &NativeError{Code: "CONFIRMATION_STALE", Status: http.StatusConflict, Message: "目标会话不存在或已归档，请刷新后再试"}
		}
		if !snap.goalKnown {
			if _, viewErr := s.sessionView(ctx, opts.ExpectedSessionID); viewErr == nil {
				if refreshed, ok := s.automationSnapshot(opts.ExpectedSessionID); ok {
					snap = refreshed
				}
			}
		}
		if goalAutomationBlocked(snap) {
			if !snap.goalKnown {
				return AccountSwitchResult{}, errors.New("Goal 状态不可用，无法确认硬预算，已拒绝切换与续跑")
			}
			return AccountSwitchResult{}, errors.New("Goal 已停止或达到硬预算，已拒绝切换与续跑")
		}
		continueRevision = contextRevision(snap)
		if opts.ExpectedContextRevision != "" && continueRevision != opts.ExpectedContextRevision {
			return AccountSwitchResult{}, &NativeError{Code: "CONFIRMATION_STALE", Status: http.StatusConflict, Message: "会话上下文版本已变化，请刷新后再确认"}
		}
		s.mu.Lock()
		var tailTurns []NativeTurn
		if c, ok := s.cache[opts.ExpectedSessionID]; ok {
			tailTurns = slices.Clone(c.turns)
		}
		s.mu.Unlock()
		tailTurnID := ""
		var tailTurn NativeTurn
		if len(tailTurns) > 0 {
			tailTurn = tailTurns[len(tailTurns)-1]
			tailTurnID = strings.TrimSpace(tailTurn.TurnID)
		}
		if opts.ExpectedTurnID != "" && tailTurnID != opts.ExpectedTurnID {
			return AccountSwitchResult{}, &NativeError{Code: "CONFIRMATION_STALE", Status: http.StatusConflict, Message: "会话当前回合已变化，请刷新后再确认"}
		}
		if opts.ContinueTurnID != "" && opts.ExpectedTurnID != "" && opts.ContinueTurnID != opts.ExpectedTurnID {
			return AccountSwitchResult{}, &NativeError{Code: "CONFIRMATION_STALE", Status: http.StatusConflict, Message: "续跑回合与确认回合不一致，请刷新后再确认"}
		}
		if opts.ContinueTurnID != "" {
			if tailTurnID != opts.ContinueTurnID || tailTurn.Error == nil || tailTurn.Error.StatusCode != http.StatusTooManyRequests {
				return AccountSwitchResult{}, &NativeError{Code: "CONFIRMATION_STALE", Status: http.StatusConflict, Message: "目标回合不再是失败的 429 业务回合，无法自动续跑"}
			}
			var uMsgID, uText string
			for _, item := range tailTurn.Items {
				if item.Type == "user" || item.Type == "user_message" {
					uMsgID = strings.TrimSpace(item.ItemID)
					uText = firstNonEmpty(strings.TrimSpace(item.Text), strings.TrimSpace(item.InputText))
					break
				}
			}
			if s.isKeepAliveProbeTurn(ctx, opts.ExpectedSessionID, tailTurnID, uMsgID, uText) {
				return AccountSwitchResult{}, errors.New("保活探针触发的 429 禁止接力续跑")
			}
			var intentRev, intentState string
			_ = s.db.QueryRowContext(ctx, `SELECT context_revision,state FROM automation_intents WHERE id=?`, recoveryIntentID("session", opts.ExpectedSessionID)).Scan(&intentRev, &intentState)
			if intentRev == continueRevision && (intentState == "completed" || intentState == "pending" || intentState == "unknown") {
				return AccountSwitchResult{}, &NativeError{Code: "CONFIRMATION_STALE", Status: http.StatusConflict, Message: "该回合续跑请求已提交或已完成，已阻止重复续跑"}
			}
			// Quota/wallet check for relay continuation target (fail-closed even when cached QuotaJSON is empty).
			targetSummary := s.accountRowToSummary(ctx, targetRow, "")
			relayState := s.loadAccountRelayState(ctx)
			feas := s.evaluateAccountFeasibility(ctx, targetSummary, targetRow, relayState, relaySelectionRequest{
				RequiredModels: []string{snap.sessionModel},
				AllowWallet:    opts.AllowWallet,
				Trigger:        "quota_exhausted",
				Now:            now,
			})
			if !feas.feasible && !feas.modelIncompatible && !feas.authRejected &&
				(targetSummary.Quota == nil || targetSummary.Quota.Status != "ok" || s.quotaNeedRefresh(targetSummary.Quota, now)) {
				if refreshed, refOK := s.refreshAccountQuotaForSwitch(ctx, targetRow, targetSecret, targetFields, now); refOK {
					targetSummary.Quota = &refreshed
					feas = s.evaluateAccountFeasibility(ctx, targetSummary, targetRow, relayState, relaySelectionRequest{
						RequiredModels: []string{snap.sessionModel},
						AllowWallet:    opts.AllowWallet,
						Trigger:        "quota_exhausted",
						Now:            now,
					})
				}
			}
			if !feas.feasible {
				if feas.authRejected {
					return AccountSwitchResult{}, &NativeError{Code: "ACCOUNT_RELOGIN_REQUIRED", Message: "目标账号令牌已失效，请重新登录"}
				}
				if feas.walletBlocked {
					return AccountSwitchResult{}, &NativeError{Code: "WALLET_UNAUTHORIZED", Status: http.StatusForbidden, Message: "目标账号钱包设置不允许自动继续，请先确认"}
				}
				if feas.modelIncompatible {
					return AccountSwitchResult{}, errors.New("目标账号不支持该会话使用的模型（" + snap.sessionModel + "）")
				}
				return AccountSwitchResult{}, &NativeError{Code: "QUOTA_UNKNOWN", Status: http.StatusConflict, Message: "目标账号当前额度未知或不足，无法接力继续"}
			}
		}
		continueSessionModel = snap.sessionModel
		if !accountSupportsModel(targetRow.ModelsJSON, continueSessionModel) {
			return AccountSwitchResult{}, errors.New("目标账号不支持该会话使用的模型（" + continueSessionModel + "）")
		}
	}

	// Step 1: Busy check across affected sessions (running turn, background subagents, official-reachable approvals).
	targetExpectedOAuthHost := firstNonEmpty(targetSecret.OAuthHost, targetRow.OAuthHost)
	targetExpectedBaseURL := firstNonEmpty(targetSecret.BaseURL, targetRow.BaseURL, defaultManagedBaseURL)
	targetOAuthPreview := resolveManagedRuntimeOAuthKey(firstNonEmpty(targetSecret.OAuthKey, targetRow.OAuthKey, defaultManagedOAuthKey), targetExpectedOAuthHost, targetExpectedBaseURL)
	busySessions, _, sessionsBefore, err := s.findBusySessionsWithImpact(ctx, targetOAuthPreview)
	if err != nil {
		return AccountSwitchResult{}, fmt.Errorf("切换前检查会话状态失败：%w", err)
	}
	forcedWhileBusy := false
	if len(busySessions) > 0 {
		if force {
			if !confirmForce {
				return AccountSwitchResult{}, &NativeError{
					Code:    "CONFIRMATION_STALE",
					Status:  http.StatusConflict,
					Message: "存在运行中或需确认的会话，强制切换必须经二次确认（confirmForce=true）",
				}
			}
			forcedWhileBusy = true
		} else {
			names := make([]string, 0, len(busySessions))
			ids := make([]string, 0, len(busySessions))
			for _, item := range busySessions {
				names = append(names, fmt.Sprintf("「%s」（%s）", item.Title, item.Reason))
				ids = append(ids, item.ID)
			}
			if waitUntilIdle {
				queued := s.queuePendingAccountSwitch(targetRow, ids, expectedPID)
				return AccountSwitchResult{
					Switched:      false,
					Queued:        true,
					PendingSwitch: &queued,
					RefreshAuth:   false,
				}, nil
			}
			return AccountSwitchResult{}, &NativeError{
				Code:    "ACCOUNT_SWITCH_BUSY",
				Message: "以下会话仍在运行，默认已暂停切换（可选择等待空闲或强制立即切换）：" + strings.Join(names, "、"),
			}
		}
	}

	// The switch is now certain to proceed: atomically consume the queued slot so
	// no second invocation can run it, and release its watch context when this
	// switch finishes. A manual switch still clears any stale pending entry.
	queuedCancel, err := s.consumeQueuedSwitch(ctx, queuedSeq, targetID)
	if err != nil {
		return AccountSwitchResult{}, err
	}
	if queuedCancel != nil {
		defer queuedCancel()
	}
	if queuedSeq == 0 {
		s.cancelPendingSwitchLocked()
	}

	// Step 2: Pause keepalive (N4) and scheduler (N5) during the switch.
	resumeAutomation := s.pauseForAccountSwitch()
	defer resumeAutomation()

	// Step 3: Re-snapshot outgoing current account's latest kimi-code.json (tokens may have rotated).
	rawCurrentOAuthKey, currentOAuthHost, currentBaseURL, providerExists, configErr := s.readManagedProviderConfig(ctx)
	currentOAuthKey := resolveManagedRuntimeOAuthKey(rawCurrentOAuthKey, currentOAuthHost, currentBaseURL)
	targetOAuthKey := resolveManagedRuntimeOAuthKey(firstNonEmpty(targetSecret.OAuthKey, targetRow.OAuthKey, currentOAuthKey, defaultManagedOAuthKey), targetExpectedOAuthHost, targetExpectedBaseURL)
	targetCredPath, err := s.kimiCredentialPath(targetOAuthKey)
	if err != nil {
		return AccountSwitchResult{}, err
	}
	backupPath := targetCredPath + ".ekd-bak"
	backupExistsErr := fmt.Errorf("切换已停止，请先处理留存的恢复备份：%s", backupPath)
	if _, err := os.Lstat(backupPath); err == nil {
		return AccountSwitchResult{}, backupExistsErr
	} else if !errors.Is(err, os.ErrNotExist) {
		return AccountSwitchResult{}, fmt.Errorf("无法检查恢复备份 %s：%w", backupPath, err)
	}
	if configErr != nil {
		return AccountSwitchResult{}, fmt.Errorf("切换前无法读取官方供应商配置：%w", configErr)
	}
	currentProfile, _, _ := s.readOfficialUserInfo(ctx)

	// Each OAuth key owns a separate credential file. The outgoing account must be
	// re-snapshotted from its own file; the target path can already hold a stale
	// token for a different account and must never be written into currentProfile.
	keysDiffer := sanitizeOAuthKey(currentOAuthKey) != sanitizeOAuthKey(targetOAuthKey)
	configNeedsPatch := sanitizeOAuthKey(rawCurrentOAuthKey) != sanitizeOAuthKey(targetOAuthKey) ||
		currentOAuthHost != targetExpectedOAuthHost ||
		normalizeBindingBaseURL(currentBaseURL) != normalizeBindingBaseURL(targetExpectedBaseURL)
	resnapshotCurrent := providerExists && strings.TrimSpace(currentOAuthKey) != ""
	var currentCredPath string
	if resnapshotCurrent {
		currentCredPath, err = s.kimiCredentialPath(currentOAuthKey)
		if err != nil {
			return AccountSwitchResult{}, err
		}
	}

	releaseTargetReadLock, lockErr := s.acquireOAuthRefreshLock(ctx, targetOAuthKey)
	if lockErr != nil {
		return AccountSwitchResult{}, lockErr
	}
	targetBackupBytes, readErr := os.ReadFile(targetCredPath)
	releaseTargetReadLock()
	hadTargetCredential := readErr == nil
	if readErr != nil && !errors.Is(readErr, os.ErrNotExist) {
		return AccountSwitchResult{}, fmt.Errorf("无法读取目标凭据文件：%w", readErr)
	}

	// Step 4: Reserve the recovery backup before changing credentials or configuration.
	backupData := targetBackupBytes
	if !hadTargetCredential {
		backupData = []byte("EKD: no credential file existed before the switch\n")
	}
	if err := writeAccountSwitchBackup(backupPath, backupData); err != nil {
		if errors.Is(err, os.ErrExist) {
			return AccountSwitchResult{}, backupExistsErr
		}
		return AccountSwitchResult{}, fmt.Errorf("写入恢复备份 %s 失败：%w", backupPath, err)
	}
	removeBackup := func() error {
		if err := os.Remove(backupPath); err != nil && !errors.Is(err, os.ErrNotExist) {
			return fmt.Errorf("无法删除恢复备份 %s：%w", backupPath, err)
		}
		return nil
	}
	var currentRecordSnapshot *accountRecordSnapshot
	autoSavedCurrentID := ""
	targetCredentialWritten := false
	targetWriteSucceeded := false
	configPatchAttempted := false
	var previousProvider map[string]any
	skipInitialTargetWrite := false
	writeTargetCredential := func() error {
		releaseLock, lockErr := s.acquireOAuthRefreshLock(ctx, targetOAuthKey)
		if lockErr != nil {
			return fmt.Errorf("写入目标账号凭据前等待令牌锁失败：%w", lockErr)
		}
		targetCredentialWritten = true
		writeErr := s.writeCredentialFile(targetCredPath, targetSecret.RawCredential)
		releaseLock()
		if writeErr != nil {
			return fmt.Errorf("写入目标账号凭据失败：%w", writeErr)
		}
		targetWriteSucceeded = true
		return nil
	}
	applyManagedProviderPatch := func(patch map[string]any) error {
		configPatchAttempted = true
		_, patchErr := s.kap.Request(ctx, http.MethodPost, "/config", patch)
		s.invalidateOfficialConfigCache()
		return patchErr
	}
	managedProviderMatches := func(key, host, base string, exists bool) bool {
		return exists && key == sanitizeOAuthKey(targetOAuthKey) && host == targetExpectedOAuthHost && normalizeBindingBaseURL(base) == normalizeBindingBaseURL(targetExpectedBaseURL)
	}
	readBackManagedProvider := func() error {
		rbKey, rbHost, rbBase, rbExists, rbErr := s.readManagedProviderConfig(ctx)
		if rbErr != nil || !managedProviderMatches(rbKey, rbHost, rbBase, rbExists) {
			return errors.New("官方供应商配置回读校验未通过")
		}
		return nil
	}
	rollback := func(cause error) (AccountSwitchResult, error) {
		var credentialErr, recordErr, configErr error
		bRefreshed := false
		var refreshedToSave []byte
		if targetCredentialWritten || (keysDiffer && skipInitialTargetWrite) {
			releaseRbLock, rbLockErr := s.acquireOAuthRefreshLock(context.Background(), targetOAuthKey)
			if rbLockErr != nil {
				credentialErr = fmt.Errorf("恢复凭据文件时等待令牌锁失败：%w", rbLockErr)
			} else {
				if targetWriteSucceeded || (keysDiffer && skipInitialTargetWrite) {
					if refreshedBytes, readErr := os.ReadFile(targetCredPath); readErr == nil &&
						!bytes.Equal(bytes.TrimSpace(refreshedBytes), bytes.TrimSpace(targetSecret.RawCredential)) &&
						!bytes.Equal(bytes.TrimSpace(refreshedBytes), bytes.TrimSpace(targetBackupBytes)) {
						if f, parseErr := parseRawTokenFields(refreshedBytes); parseErr == nil && !tokenIsRevokedOrEmpty(f) {
							bRefreshed = true
							refreshedToSave = refreshedBytes
						}
					}
				}
				// Never overwrite targetCredPath with stale targetBackupBytes when keys differ and B's token was refreshed.
				if targetCredentialWritten && !(bRefreshed && keysDiffer) {
					if hadTargetCredential {
						credentialErr = writeFileAtomic0600(targetCredPath, targetBackupBytes)
					} else if err := os.Remove(targetCredPath); !errors.Is(err, os.ErrNotExist) {
						credentialErr = err
					}
					if credentialErr != nil {
						credentialErr = fmt.Errorf("恢复凭据文件失败：%w", credentialErr)
					}
				}
				releaseRbLock()
			}
		}
		// The Windows credential rename may retry for five seconds. Give database
		// and provider restoration their own budgets even if the rename fails.
		rbCtx, rbCancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer rbCancel()
		if bRefreshed && len(refreshedToSave) > 0 {
			bProfile := &AccountProfile{
				UserID:   targetRow.UserID,
				Nickname: targetRow.Nickname,
				Avatar:   targetRow.Avatar,
				Plan:     targetRow.Plan,
				Region:   targetRow.Region,
			}
			if _, upsertErr := s.upsertAccountWithSecret(rbCtx, bProfile, refreshedToSave, targetOAuthKey, targetExpectedOAuthHost, targetExpectedBaseURL, targetRow.Label); upsertErr != nil {
				recordErr = errors.Join(recordErr, fmt.Errorf("保留目标账号刷新令牌失败：%w", upsertErr))
			}
		}
		if err := s.restoreAccountRecord(rbCtx, currentRecordSnapshot); err != nil {
			recordErr = errors.Join(recordErr, fmt.Errorf("恢复当前账号凭据库记录失败：%w", err))
		}
		if autoSavedCurrentID != "" {
			if err := s.deleteAccountRecord(rbCtx, autoSavedCurrentID); err != nil {
				recordErr = errors.Join(recordErr, fmt.Errorf("清理切换前临时保存的当前账号失败：%w", err))
			}
		}
		if configPatchAttempted {
			s.configSaveMu.Lock()
			configCtx, configCancel := context.WithTimeout(context.Background(), 5*time.Second)
			defer configCancel()
			var restoreProvider any
			if previousProvider != nil {
				latestProvider, existsNow, readCfgErr := s.readManagedProviderObject(configCtx)
				if readCfgErr == nil && existsNow && latestProvider != nil {
					patched := make(map[string]any, len(latestProvider))
					for k, v := range latestProvider {
						patched[k] = v
					}
					if prevBase, ok := previousProvider["baseUrl"]; ok {
						patched["baseUrl"] = prevBase
					} else if prevBase, ok := previousProvider["base_url"]; ok {
						patched["baseUrl"] = prevBase
					}
					delete(patched, "base_url")
					oauthMap := map[string]any{}
					if curOAuth, ok := latestProvider["oauth"].(map[string]any); ok {
						for k, v := range curOAuth {
							oauthMap[k] = v
						}
					}
					if prevOAuth, ok := previousProvider["oauth"].(map[string]any); ok {
						if k, ok := prevOAuth["key"]; ok {
							oauthMap["key"] = k
						}
						if h, ok := prevOAuth["oauthHost"]; ok {
							oauthMap["oauthHost"] = h
						} else if h, ok := prevOAuth["oauth_host"]; ok {
							oauthMap["oauthHost"] = h
						} else {
							delete(oauthMap, "oauthHost")
						}
					}
					delete(oauthMap, "host")
					delete(oauthMap, "oauth_host")
					patched["oauth"] = oauthMap
					restoreProvider = patched
				} else {
					restoreProvider = previousProvider
				}
			}
			_, configErr = s.kap.Request(configCtx, http.MethodPost, "/config", map[string]any{
				"providers": map[string]any{defaultManagedProviderID: restoreProvider},
			})
			s.invalidateOfficialConfigCache()
			s.configSaveMu.Unlock()
			if configErr != nil {
				configErr = fmt.Errorf("恢复官方供应商配置失败：%w", configErr)
			}
		}
		if err := errors.Join(credentialErr, recordErr, configErr); err != nil {
			return AccountSwitchResult{}, fmt.Errorf("切换失败，且未能完全恢复原账号，备份保留在 %s：%w", backupPath, errors.Join(cause, err))
		}
		return AccountSwitchResult{}, errors.Join(fmt.Errorf("%w，已自动恢复原账号", cause), removeBackup())
	}

	if resnapshotCurrent && currentProfile != nil {
		releaseCurrentLock, lockErr := s.acquireOAuthRefreshLock(ctx, currentOAuthKey)
		if lockErr != nil {
			return AccountSwitchResult{}, errors.Join(fmt.Errorf("切换前读取当前账号凭据等待令牌锁失败：%w", lockErr), removeBackup())
		}
		currentBytes, currentReadErr := os.ReadFile(currentCredPath)
		releaseCurrentLock()
		if currentReadErr != nil && !errors.Is(currentReadErr, os.ErrNotExist) {
			return AccountSwitchResult{}, errors.Join(fmt.Errorf("无法读取当前账号凭据文件：%w", currentReadErr), removeBackup())
		}
		if currentReadErr == nil {
			if fields, parseErr := parseRawTokenFields(currentBytes); parseErr == nil && !tokenIsRevokedOrEmpty(fields) {
				existingRow, findErr := s.loadAccountRowByUserID(ctx, currentProfile.UserID)
				if findErr != nil && !errors.Is(findErr, sql.ErrNoRows) {
					return AccountSwitchResult{}, errors.Join(fmt.Errorf("切换前查询当前账号记录失败：%w", findErr), removeBackup())
				}
				if findErr == nil {
					snapshot, snapErr := s.snapshotAccountRecord(ctx, currentProfile.UserID)
					if snapErr != nil {
						return AccountSwitchResult{}, errors.Join(fmt.Errorf("切换前无法保存当前账号凭据快照：%w", snapErr), removeBackup())
					}
					currentRecordSnapshot = snapshot
					if _, upsertErr := s.upsertAccountWithSecret(ctx, currentProfile, currentBytes, currentOAuthKey, currentOAuthHost, currentBaseURL, existingRow.Label); upsertErr != nil {
						return rollback(fmt.Errorf("切换前更新当前账号凭据快照失败：%w", upsertErr))
					}
				} else {
					// The user signed in to a new account but never pressed save.
					// Overwriting the target credential path would silently lose
					// this account's OAuth token, so persist it first; rollback
					// removes the record when the switch fails.
					label := firstNonEmpty(strings.TrimSpace(currentProfile.Nickname), strings.TrimSpace(currentProfile.Email), currentProfile.UserID)
					summary, upsertErr := s.upsertAccountWithSecret(ctx, currentProfile, currentBytes, currentOAuthKey, currentOAuthHost, currentBaseURL, label)
					if upsertErr != nil {
						return rollback(fmt.Errorf("切换前保存当前未保存账号失败：%w", upsertErr))
					}
					autoSavedCurrentID = summary.ID
				}
			}
		}
	}

	// For independent oauth_key (keysDiffer), if targetCredPath already holds
	// non-revoked tokens on disk, move the /config pointer first WITHOUT overwriting
	// targetCredPath; only overwrite from vault if /oauth/userinfo rejects or mismatches.
	if keysDiffer && hadTargetCredential {
		if diskFields, parseErr := parseRawTokenFields(targetBackupBytes); parseErr == nil && !tokenIsRevokedOrEmpty(diskFields) {
			if diskFields.ExpiresAt == 0 || time.Now().Unix() < diskFields.ExpiresAt-60 {
				skipInitialTargetWrite = true
			}
		}
	}
	if !skipInitialTargetWrite {
		if err := writeTargetCredential(); err != nil {
			return rollback(err)
		}
	}

	// If managed:kimi-code provider was absent (signed-out state), provision it so /auth and /oauth/userinfo recognize the credential.
	// When it exists but points at another OAuth key, move that pointer to the
	// target file; otherwise the client would keep reading the outgoing account.
	switch {
	case !providerExists:
		s.configSaveMu.Lock()
		_, _, _, existsNow, recheckErr := s.readManagedProviderConfig(ctx)
		if recheckErr != nil {
			s.configSaveMu.Unlock()
			return rollback(fmt.Errorf("写入前复核官方供应商配置失败：%w", recheckErr))
		}
		if existsNow {
			s.configSaveMu.Unlock()
			return rollback(&NativeError{Code: "CONFIG_CONFLICT", Status: http.StatusConflict, Message: "切换期间官方供应商配置已被其他操作创建，已中止切换"})
		}
		oauthObj := map[string]any{
			"storage": "file",
			"key":     "oauth/" + sanitizeOAuthKey(targetOAuthKey),
		}
		if targetExpectedOAuthHost != "" {
			oauthObj["oauthHost"] = targetExpectedOAuthHost
		}
		patch := map[string]any{
			"providers": map[string]any{
				defaultManagedProviderID: map[string]any{
					"type":    "kimi",
					"baseUrl": targetExpectedBaseURL,
					"apiKey":  "",
					"oauth":   oauthObj,
				},
			},
		}
		// An error response can arrive after the configuration change was applied.
		if patchErr := applyManagedProviderPatch(patch); patchErr != nil {
			s.configSaveMu.Unlock()
			return rollback(fmt.Errorf("补回官方账号供应商配置失败：%w", patchErr))
		}
		readBackErr := readBackManagedProvider()
		s.configSaveMu.Unlock()
		if readBackErr != nil {
			return rollback(readBackErr)
		}
	case configNeedsPatch:
		s.configSaveMu.Lock()
		curKey, curHost, curBase, curExists, recheckErr := s.readManagedProviderConfig(ctx)
		if recheckErr != nil {
			s.configSaveMu.Unlock()
			return rollback(fmt.Errorf("读取官方供应商配置失败：%w", recheckErr))
		}
		if !curExists || curKey != rawCurrentOAuthKey || curHost != currentOAuthHost || normalizeBindingBaseURL(curBase) != normalizeBindingBaseURL(currentBaseURL) {
			s.configSaveMu.Unlock()
			return rollback(&NativeError{Code: "CONFIG_CONFLICT", Status: http.StatusConflict, Message: "切换期间官方供应商配置被外部修改，已中止切换"})
		}
		currentProvider, ok, err := s.readManagedProviderObject(ctx)
		if err != nil {
			s.configSaveMu.Unlock()
			return rollback(fmt.Errorf("读取官方供应商配置失败：%w", err))
		}
		if !ok {
			s.configSaveMu.Unlock()
			return rollback(errors.New("切换期间官方供应商配置发生变化"))
		}
		previousProvider = currentProvider
		updatedProvider := make(map[string]any, len(currentProvider))
		for key, value := range currentProvider {
			updatedProvider[key] = value
		}
		oauthObj := map[string]any{}
		if existing, ok := currentProvider["oauth"].(map[string]any); ok {
			for key, value := range existing {
				oauthObj[key] = value
			}
		}
		updatedProvider["baseUrl"] = targetExpectedBaseURL
		delete(updatedProvider, "base_url")
		oauthObj["key"] = "oauth/" + sanitizeOAuthKey(targetOAuthKey)
		if _, ok := oauthObj["storage"]; !ok {
			oauthObj["storage"] = "file"
		}
		delete(oauthObj, "host")
		delete(oauthObj, "oauth_host")
		if targetExpectedOAuthHost != "" {
			oauthObj["oauthHost"] = targetExpectedOAuthHost
		} else {
			delete(oauthObj, "oauthHost")
		}
		updatedProvider["oauth"] = oauthObj
		// An error response can arrive after the configuration change was applied.
		if patchErr := applyManagedProviderPatch(map[string]any{
			"providers": map[string]any{defaultManagedProviderID: updatedProvider},
		}); patchErr != nil {
			s.configSaveMu.Unlock()
			return rollback(fmt.Errorf("同步官方账号凭据路径失败：%w", patchErr))
		}
		readBackErr := readBackManagedProvider()
		s.configSaveMu.Unlock()
		if readBackErr != nil {
			return rollback(readBackErr)
		}
	default:
		s.configSaveMu.Lock()
		curKey, curHost, curBase, curExists, recheckErr := s.readManagedProviderConfig(ctx)
		s.configSaveMu.Unlock()
		if recheckErr != nil {
			return rollback(fmt.Errorf("读取官方供应商配置失败：%w", recheckErr))
		}
		if !curExists || curKey != rawCurrentOAuthKey || curHost != currentOAuthHost || normalizeBindingBaseURL(curBase) != normalizeBindingBaseURL(currentBaseURL) {
			return rollback(&NativeError{Code: "CONFIG_CONFLICT", Status: http.StatusConflict, Message: "切换期间官方供应商配置被外部修改，已中止切换"})
		}
	}

	// Step 5: Verify /oauth/userinfo matches target, models readable, host PID unchanged, sessions intact.
	verifiedProfile, verifyStatus, verifyMsg := s.readOfficialUserInfo(ctx)
	if skipInitialTargetWrite && (verifiedProfile == nil || verifiedProfile.UserID != targetRow.UserID) {
		// Existing disk file on targetOAuthKey did not hold valid credentials for targetRow.UserID
		// (e.g., stale file belonging to another user or revoked token). Materialize vault secret now.
		if err := writeTargetCredential(); err != nil {
			return rollback(err)
		}
		verifiedProfile, verifyStatus, verifyMsg = s.readOfficialUserInfo(ctx)
	}
	if verifiedProfile == nil {
		if verifyStatus == http.StatusUnauthorized || verifyStatus == http.StatusForbidden {
			result, err := rollback(&NativeError{Code: "ACCOUNT_RELOGIN_REQUIRED", Message: "目标账号令牌已失效，请重新登录目标账号"})
			s.markAccountStatusIfVersion(ctx, targetRow.ID, targetRow.CredentialVersion, accountStatusReloginRequired, "目标账号令牌已被官方拒绝，需要重新登录")
			return result, err
		}
		return rollback(fmt.Errorf("切换后身份校验失败（%s）", firstNonEmpty(verifyMsg, "无法读取用户信息")))
	}
	if verifiedProfile.UserID != targetRow.UserID {
		return rollback(fmt.Errorf("切换后身份不匹配（返回 %s，期望 %s）", verifiedProfile.UserID, targetRow.UserID))
	}
	if _, err := s.kap.Models(ctx); err != nil {
		return rollback(fmt.Errorf("切换后读取模型列表失败：%w", err))
	}
	sessionsAfter, err := s.kap.Sessions(ctx)
	if err != nil {
		return rollback(fmt.Errorf("切换后读取会话列表失败：%w", err))
	}
	if !sessionsPreservedWithRemoved(sessionsBefore, sessionsAfter, s.explicitlyRemovedSessionsSnapshot(time.Now().UTC())) {
		return rollback(errors.New("切换后会话列表数量或条目发生异常变化"))
	}
	afterPID := expectedPID
	if expectedPID > 0 {
		if measured := s.currentHostPID(); measured > 0 {
			afterPID = measured
			if measured != expectedPID {
				return rollback(fmt.Errorf("客户端进程号发生变化（%d -> %d）", expectedPID, measured))
			}
		}
	}

	warnings := []string{"切换后各会话的第一次请求不会命中提示词缓存（缓存按账号计算）。"}
	if forcedWhileBusy {
		warnings = append(warnings, fmt.Sprintf("本次在 %d 个会话运行期间强制切换了账号，这些会话的后续请求将改用新账号。", len(busySessions)))
	}
	// Capture refreshed disk token if official Ee.ensureFresh() rotated it during /oauth/userinfo.
	releaseFinalReadLock, finalLockErr := s.acquireOAuthRefreshLock(ctx, targetOAuthKey)
	if finalLockErr != nil {
		warnings = append(warnings, fmt.Sprintf("切换已生效，但同步目标账号最新令牌到凭据库失败：%v", finalLockErr))
	} else {
		refreshedBytes, readErr := os.ReadFile(targetCredPath)
		releaseFinalReadLock()
		if readErr == nil {
			if fields, parseErr := parseRawTokenFields(refreshedBytes); parseErr == nil && !tokenIsRevokedOrEmpty(fields) {
				if _, upsertErr := s.upsertAccountWithSecret(ctx, verifiedProfile, refreshedBytes, targetOAuthKey, firstNonEmpty(targetSecret.OAuthHost, targetRow.OAuthHost), firstNonEmpty(targetSecret.BaseURL, targetRow.BaseURL, defaultManagedBaseURL), targetRow.Label); upsertErr != nil {
					warnings = append(warnings, fmt.Sprintf("切换已生效，但同步目标账号最新令牌到凭据库失败：%v", upsertErr))
				}
			}
		}
	}

	updatedRow, err := s.loadAccountRow(ctx, targetRow.ID)
	if err != nil {
		updatedRow = targetRow
	}
	if s.quota != nil {
		s.quota.invalidateCodeUsage("account_switched")
	}
	s.invalidateOfficialConfigCache()

	newBinding, _ := s.bumpBindingEpoch(ctx, PrincipalBinding{
		UserID:            verifiedProfile.UserID,
		WorkspaceID:       verifiedProfile.WorkspaceID,
		ProviderID:        defaultManagedProviderID,
		BaseURL:           normalizeBindingBaseURL(targetExpectedBaseURL),
		ConfigScopeID:     s.configScopeID(),
		CredentialVersion: updatedRow.CredentialVersion,
	})
	nowSwitch := time.Now().UTC()
	if s.db != nil {
		nowText := storage.SortableTime(nowSwitch)
		// Clear warm anchors and active leases on account switch so B's cache is never
		// falsely treated as warm from A's prior activity.
		s.idleStateMu.Lock()
		_, _ = s.db.ExecContext(ctx, `UPDATE session_keepalive_state SET lease_id='', anchor_at='', anchor_source='', last_request_at='', last_keepalive_at='', stopped_reason=CASE WHEN lease_id <> '' THEN 'account_switched' ELSE stopped_reason END, stopped_detail=CASE WHEN lease_id <> '' THEN '已切换账号，原保活租约已失效' ELSE stopped_detail END, updated_at=? WHERE lease_id <> '' OR anchor_at <> '' OR last_request_at <> '' OR last_keepalive_at <> ''`, nowText)
		s.idleStateMu.Unlock()
		s.bus.Publish("keepalive", map[string]any{"type": "keepalive.reset", "reason": "account_switched"})
		s.bus.Publish("automation", map[string]any{"type": "keepalive.reset", "reason": "account_switched"})
		busySet := map[string]bool{}
		for _, bs := range busySessions {
			busySet[bs.ID] = true
		}
		s.markCrossBoundaryUncertainReceipts(ctx, preSwitchBinding, newBinding, busySet, nowSwitch)
	}
	_ = s.lockRelayAccount(ctx, updatedRow.ID, "switched", nowSwitch)
	summary := s.accountRowToSummary(ctx, updatedRow, verifiedProfile.UserID)
	var backupCleanupWarning string
	if err := removeBackup(); err != nil {
		backupCleanupWarning = err.Error()
		warnings = append(warnings, backupCleanupWarning)
	}
	if s.detectRunningKimiCLIWithOptions(ctx, true) {
		warnings = append(warnings, "检测到本机有正在运行的 kimi 命令行进程，已同步切到新账号。")
	}

	// Resume automation pause now that config/credential commit and epoch bump are complete
	// (we still hold switchMu so no concurrent switch can interleave with continueSessionLocked).
	resumeAutomation()

	var continued bool
	var continueResult any
	var continueErrText string
	if opts.ContinueTurnID != "" && opts.ExpectedSessionID != "" {
		contRes, contErr := s.continueSessionLocked(ctx, map[string]any{
			"id":                      opts.ExpectedSessionID,
			"expectedAccountId":       summary.ID,
			"expectedAccountUserId":   summary.UserID,
			"expectedContextRevision": continueRevision,
			"expectedTurnId":          opts.ContinueTurnID,
			"expectedBindingEpoch":    int(newBinding.BindingEpoch),
		})
		if contErr != nil {
			continueErrText = contErr.Error()
			warnings = append(warnings, "切号已生效，但自动续跑未完成："+continueErrText)
		} else {
			continueResult = contRes
			if m, ok := contRes.(map[string]any); ok {
				if adv, hasAdv := m["alreadyAdvanced"].(bool); hasAdv && adv {
					continued = false
				} else {
					continued = true
				}
			} else {
				continued = true
			}
		}
	}

	s.bus.Publish("accounts", map[string]any{
		"type":                 "account.switched",
		"accountId":            summary.ID,
		"userId":               summary.UserID,
		"bindingEpoch":         newBinding.BindingEpoch,
		"refreshAuth":          true,
		"backupCleanupWarning": backupCleanupWarning,
	})
	return AccountSwitchResult{
		Switched:             true,
		Account:              &summary,
		SessionsCount:        len(sessionsAfter),
		HostPID:              afterPID,
		Warnings:             warnings,
		BackupCleanupWarning: backupCleanupWarning,
		RefreshAuth:          true,
		BindingEpoch:         newBinding.BindingEpoch,
		Continued:            continued,
		ContinueResult:       continueResult,
		ContinueError:        continueErrText,
	}, nil
}

func (s *NativeService) markCrossBoundaryUncertainReceipts(ctx context.Context, oldBinding, newBinding PrincipalBinding, busySessionIDs map[string]bool, now time.Time) {
	if s == nil || s.db == nil {
		return
	}
	rows, err := s.db.QueryContext(ctx, `SELECT id,session_id,state,result,guard_json FROM automation_intents WHERE state IN ('pending','acknowledged','sent','unknown','unconfirmed')`)
	if err != nil {
		return
	}
	type pendingRow struct {
		id, sessionID, state, resultRaw, guardRaw string
	}
	var list []pendingRow
	for rows.Next() {
		var item pendingRow
		if rows.Scan(&item.id, &item.sessionID, &item.state, &item.resultRaw, &item.guardRaw) == nil {
			list = append(list, item)
		}
	}
	rows.Close()
	nowText := storage.SortableTime(now.UTC())
	for _, item := range list {
		var guard automationIntentGuard
		hasGuard := strings.TrimSpace(item.guardRaw) != "" && json.Unmarshal([]byte(item.guardRaw), &guard) == nil
		spansBoundary := busySessionIDs[item.sessionID] || !hasGuard || guard.Principal.BindingEpoch < newBinding.BindingEpoch || guard.Principal.UserID != newBinding.UserID
		if !spansBoundary {
			continue
		}
		merged := mergeAutomationReceipt(item.resultRaw, automationIntentReceipt{
			AttributionCertainty: "uncertain_cross_switch",
			Anomaly:              true,
			AnomalyReason:        "uncertain_cross_switch",
			UpdatedAt:            nowText,
		})
		_, _ = s.db.ExecContext(ctx, `UPDATE automation_intents SET result=?, updated_at=? WHERE id=?`, merged, nowText, item.id)
	}
	if oldBinding.UserID != "" || newBinding.UserID != "" {
		payload, _ := json.Marshal(map[string]any{
			"switchedAt":   nowText,
			"fromUserId":   oldBinding.UserID,
			"toUserId":     newBinding.UserID,
			"bindingEpoch": newBinding.BindingEpoch,
		})
		_, _ = s.db.ExecContext(ctx, `INSERT INTO native_state(key,data) VALUES('last_account_switch',?) ON CONFLICT(key) DO UPDATE SET data=excluded.data`, string(payload))
	}
}

func sessionsPreserved(before, after []NativeSession) bool {
	return sessionsPreservedWithRemoved(before, after, nil)
}

func sessionsPreservedWithRemoved(before, after []NativeSession, explicitlyRemoved map[string]bool) bool {
	present := make(map[string]bool, len(after))
	for _, item := range after {
		present[item.ID] = true
	}
	for _, item := range before {
		if !present[item.ID] {
			if explicitlyRemoved[item.ID] || item.Archived {
				continue
			}
			return false
		}
	}
	return true
}

func (s *NativeService) queuePendingAccountSwitch(target accountRow, busyIDs []string, expectedPID int) AccountPendingSwitch {
	s.cancelPendingSwitchLocked()
	watchCtx, cancel := context.WithCancel(s.ctx)
	info := AccountPendingSwitch{
		TargetID:       target.ID,
		TargetLabel:    firstNonEmpty(target.Label, target.Nickname, target.UserID),
		BusySessionIDs: busyIDs,
		QueuedAt:       storage.SortableTime(time.Now().UTC()),
	}
	s.accountMu.Lock()
	s.switchSeq++
	seq := s.switchSeq
	s.pendingSwitch = &pendingSwitchState{info: info, seq: seq, expectedPID: expectedPID, cancel: cancel}
	s.accountMu.Unlock()
	s.bus.Publish("accounts", map[string]any{"type": "account.switch_queued", "pendingSwitch": info})

	s.wg.Add(1)
	go func() {
		defer s.wg.Done()
		ticker := time.NewTicker(1500 * time.Millisecond)
		defer ticker.Stop()
		for {
			select {
			case <-watchCtx.Done():
				return
			case <-ticker.C:
				checkCtx, checkCancel := context.WithTimeout(watchCtx, 15*time.Second)
				busy, _, err := s.findBusySessions(checkCtx)
				if err != nil {
					checkCancel()
					continue
				}
				if len(busy) > 0 {
					ids := make([]string, 0, len(busy))
					for _, b := range busy {
						ids = append(ids, b.ID)
					}
					s.updatePendingSwitchBusy(seq, ids)
					checkCancel()
					continue
				}
				checkCancel()
				execCtx, execCancel := context.WithTimeout(watchCtx, 20*time.Second)
				result, switchErr := s.executeAccountSwitch(execCtx, target.ID, false, false, expectedPID, seq)
				execCancel()
				if switchErr != nil {
					if errors.Is(switchErr, errAccountSwitchSuperseded) {
						return
					}
					var native *NativeError
					if errors.As(switchErr, &native) && native.Code == "ACCOUNT_SWITCH_BUSY" {
						// A session became busy again between the idle poll and the
						// switch itself. The pending slot is still owned by this
						// watcher, so keep waiting instead of dropping the switch.
						s.bus.Publish("accounts", map[string]any{
							"type":      "account.switch_waiting",
							"accountId": target.ID,
							"error":     switchErr.Error(),
						})
						continue
					}
					s.cancelPendingSwitchIfSeq(seq)
					s.bus.Publish("accounts", map[string]any{
						"type":      "account.switch_failed",
						"accountId": target.ID,
						"error":     switchErr.Error(),
					})
					return
				}
				if result.Switched {
					return
				}
			}
		}
	}()
	return info
}

func (s *NativeService) cancelPendingSwitchLocked() {
	s.accountMu.Lock()
	defer s.accountMu.Unlock()
	if s.pendingSwitch != nil {
		s.pendingSwitch.cancel()
		s.pendingSwitch = nil
	}
}

// queuedSwitchMatches reports whether seq still names the live pending switch for
// targetID and the watcher has not been cancelled. Callers must hold accountMu.
func (s *NativeService) queuedSwitchMatchesLocked(ctx context.Context, seq uint64, targetID string) bool {
	return seq != 0 && s.pendingSwitch != nil && s.pendingSwitch.seq == seq &&
		s.pendingSwitch.info.TargetID == targetID && ctx.Err() == nil
}

// validateQueuedSwitch is the read-only entry check for a queued switch. It must
// not consume the pending slot: a run that ends in ACCOUNT_SWITCH_BUSY has to
// leave the slot and its watch context intact so the watcher can retry.
func (s *NativeService) validateQueuedSwitch(ctx context.Context, seq uint64, targetID string) error {
	if seq == 0 {
		return nil
	}
	s.accountMu.Lock()
	defer s.accountMu.Unlock()
	if !s.queuedSwitchMatchesLocked(ctx, seq, targetID) {
		return errAccountSwitchSuperseded
	}
	return nil
}

// consumeQueuedSwitch takes ownership of a queued switch after the busy check has
// passed. It clears the slot atomically and returns that request's cancel func,
// which the caller defers so the watch context ends with the switch itself.
func (s *NativeService) consumeQueuedSwitch(ctx context.Context, seq uint64, targetID string) (context.CancelFunc, error) {
	if seq == 0 {
		return nil, nil
	}
	s.accountMu.Lock()
	defer s.accountMu.Unlock()
	if !s.queuedSwitchMatchesLocked(ctx, seq, targetID) {
		if s.pendingSwitch != nil && s.pendingSwitch.seq == seq && s.pendingSwitch.info.TargetID == targetID {
			s.pendingSwitch.cancel()
			s.pendingSwitch = nil
		}
		return nil, errAccountSwitchSuperseded
	}
	cancel := s.pendingSwitch.cancel
	s.pendingSwitch = nil
	return cancel, nil
}

// updatePendingSwitchBusy refreshes the reported busy sessions of the queued
// switch identified by seq. Matching on seq keeps a stale watcher from writing
// into a newer request for the same account.
func (s *NativeService) updatePendingSwitchBusy(seq uint64, ids []string) {
	s.accountMu.Lock()
	defer s.accountMu.Unlock()
	if s.pendingSwitch != nil && s.pendingSwitch.seq == seq {
		s.pendingSwitch.info.BusySessionIDs = ids
	}
}

// cancelPendingSwitchIfSeq cancels the pending switch only when it is still the
// request that owns seq, so an old watcher cannot cancel a newer request for the
// same target.
func (s *NativeService) cancelPendingSwitchIfSeq(seq uint64) {
	s.accountMu.Lock()
	defer s.accountMu.Unlock()
	if s.pendingSwitch != nil && s.pendingSwitch.seq == seq {
		s.pendingSwitch.cancel()
		s.pendingSwitch = nil
	}
}

func (s *NativeService) cancelPendingSwitchIfTarget(targetID string) {
	s.accountMu.Lock()
	defer s.accountMu.Unlock()
	if s.pendingSwitch != nil && (targetID == "" || s.pendingSwitch.info.TargetID == targetID) {
		s.pendingSwitch.cancel()
		s.pendingSwitch = nil
	}
}

// Observations come from a local wall clock. A clock correction or an
// inconsistent response must not make a future sample usable for hours.
func quotaObservationFresh(observed, now time.Time) bool {
	age := now.Sub(observed)
	return age >= -5*time.Second && age <= quotaFreshnessTTL
}

func (s *NativeService) quotaNeedRefresh(summary *AccountQuotaSummary, now time.Time) bool {
	if summary == nil || summary.Status != "ok" || !summary.weeklyWindowResolved() {
		return true
	}
	checked, ok := parseAccountQuotaTimestamp(summary.CheckedAt)
	if !ok || !quotaObservationFresh(checked, now) || len(summary.Windows) == 0 || summary.Wallet == nil {
		return true
	}
	if raw := summary.Wallet.ObservedAt; raw != "" {
		if observed, ok := parseAccountQuotaTimestamp(raw); !ok || !quotaObservationFresh(observed, now) {
			return true
		}
	}
	for _, win := range summary.Windows {
		if win.Status == QuotaWindowNotApplicable {
			continue
		}
		if win.ObservedAt != "" {
			if observed, ok := parseAccountQuotaTimestamp(win.ObservedAt); !ok || !quotaObservationFresh(observed, now) {
				return true
			}
		}
		if _, valid := windowRemainingPercent(win); !valid {
			return true
		}
		if win.ResetAt != nil && strings.TrimSpace(*win.ResetAt) != "" {
			if reset, ok := parseQuotaResetTime(*win.ResetAt); !ok || !now.Before(reset) {
				return true
			}
		}
	}
	return false
}

func (s *NativeService) refreshAccountQuotaForSwitch(ctx context.Context, row accountRow, secret storedKimiAccountSecret, fields rawOAuthTokenFields, now time.Time) (AccountQuotaSummary, bool) {
	if tokenIsRevokedOrEmpty(fields) || (fields.ExpiresAt > 0 && now.Unix() >= fields.ExpiresAt-60) {
		return AccountQuotaSummary{}, false
	}
	base := firstNonEmpty(secret.BaseURL, row.BaseURL, defaultManagedBaseURL)
	endpoint := strings.TrimSpace(s.codeUsageEndpointOverride)
	if endpoint == "" {
		endpoint = strings.TrimRight(base, "/") + "/usages"
	}
	client := &http.Client{Timeout: 5 * time.Second}
	if s.quota != nil && s.quota.httpClient != nil {
		client = s.quota.httpClient
	}
	reqCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	payload, code, _ := quota.FetchCodeUsageWithToken(reqCtx, client, endpoint, fields.AccessToken)
	nowStr := storage.SortableTime(now)
	if code == "auth_rejected" {
		s.markAccountStatusIfVersion(ctx, row.ID, row.CredentialVersion, accountStatusReloginRequired, "上游拒绝了该账号令牌，需要重新登录")
		summary := AccountQuotaSummary{Status: "auth_rejected", SevenDayApplicability: QuotaWindowUnknown, CheckedAt: nowStr, Error: "需要重新登录"}
		s.saveAccountQuotaIfVersion(ctx, row.ID, row.CredentialVersion, summary)
		return summary, false
	}
	if code != "" {
		return AccountQuotaSummary{}, false
	}
	principal := &PrincipalBinding{
		UserID:            row.UserID,
		ProviderID:        defaultManagedProviderID,
		BaseURL:           normalizeBindingBaseURL(base),
		ConfigScopeID:     s.configScopeID(),
		CredentialVersion: row.CredentialVersion,
	}
	summary := buildAccountQuotaSummaryFromCodePayload(payload, principal, nowStr)
	s.saveAccountQuotaIfVersion(ctx, row.ID, row.CredentialVersion, summary)
	return summary, summary.Status == "ok"
}

func (s *NativeService) accountsCancelPending() map[string]any {
	s.cancelPendingSwitchLocked()
	s.bus.Publish("accounts", map[string]any{"type": "account.switch_cancelled"})
	return map[string]any{"cancelled": true}
}
