package quota

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"
)

// CodeUsageEndpoint is the Kimi Code subscription allowance the desktop client
// itself reads. It needs the local sign-in token, not an API key.
const CodeUsageEndpoint = "https://api.kimi.com/coding/v1/usages"

const (
	CodeSourceManual = "manual"
	CodeSourceLocal  = "local"
)

const (
	codeManualRef     = "kimi-code:manual"
	maxCodeWindows    = 8
	maxCodeKeyChars   = 4096
	localCredentialRel = ".kimi-code/credentials/kimi-code.json"
)

const (
	CodeAvailable   = "available"
	CodeMissing     = "missing"
	CodeUnadopted   = "unadopted"
	CodeUnavailable = "unavailable"
)

// CodeUsageWindow is one allowance window. `limit_month_code` is a subset of
// `limit_month_total`, so no window is ever added to another.
type CodeUsageWindow struct {
	Key              string  `json:"key"`
	Label            string  `json:"label"`
	UsedRatio        float64 `json:"usedRatio"`
	UsedPercent      float64 `json:"usedPercent"`
	RemainingPercent float64 `json:"remainingPercent"`
	ResetAt          *string `json:"resetAt"`
	ObservedAt       *string `json:"observedAt,omitempty"`
}

// CodeUsageWallet is the prepaid booster the same reply carries. A field the
// reply did not carry stays nil: a missing balance is not a zero balance.
type CodeUsageWallet struct {
	BalanceCents        *float64 `json:"balanceCents"`
	TotalCents          *float64 `json:"totalCents"`
	Currency            *string  `json:"currency"`
	MonthlyLimitCents   *float64 `json:"monthlyChargeLimitCents"`
	MonthlyUsedCents    *float64 `json:"monthlyUsedCents"`
	MonthlyLimitEnabled *bool    `json:"monthlyChargeLimitEnabled"`
	ObservedAt          *string  `json:"observedAt,omitempty"`
}

// CodeUsagePayload is one parsed reply.
type CodeUsagePayload struct {
	Windows []CodeUsageWindow `json:"windows"`
	Wallet  *CodeUsageWallet  `json:"wallet"`
	// Notes name parts of a reply that could not be read. They are not errors.
	Notes []string `json:"notes"`
}

// CodeSourceView is one credential source and its status.
type CodeSourceView struct {
	ID            string  `json:"id"`
	Label         string  `json:"label"`
	Availability  string  `json:"availability"`
	Adopted       bool    `json:"adopted"`
	Selected      bool    `json:"selected"`
	AccountMasked *string `json:"accountMasked"`
	Detail        *string `json:"detail"`
}

// CodeUsageState is the panel payload. Pure: no request, no resolver call.
type CodeUsageState struct {
	SchemaVersion int               `json:"schemaVersion"`
	Endpoint      string            `json:"endpoint"`
	Status        string            `json:"status"`
	Stale         bool              `json:"stale"`
	ErrorReason   *string           `json:"errorReason"`
	SelectedSource *string          `json:"selectedSource"`
	ReadingSource  *string          `json:"readingSource"`
	AccountMasked  *string          `json:"accountMasked"`
	Sources        []CodeSourceView `json:"sources"`
	Windows        []CodeUsageWindow `json:"windows"`
	Wallet         *CodeUsageWallet  `json:"wallet"`
	Notes          []string          `json:"notes"`
	ObservedAt     *string           `json:"observedAt"`
	LastAttemptAt  *string           `json:"lastAttemptAt"`
	FreshnessMS    int64             `json:"freshnessMs"`
}

// CodeCredentialResolution is the active subscription credential and principal
// identity key returned by an injected CredentialResolver during Refresh.
type CodeCredentialResolution struct {
	Source      string
	Secret      string
	IdentityKey string
}

// CodeUsageOptions wires one reader. A resolver returns only a key: the masked
// account shown to a person is a hash of the key that actually answered, so the
// card can never claim an account the reading did not come from.
type CodeUsageOptions struct {
	// KimiHome is the Kimi Code home directory itself (for example ~/.kimi-code
	// or an isolated KIMI_CODE_HOME); the local sign-in is read directly from
	// <KimiHome>/credentials/kimi-code.json.
	KimiHome string
	// HomeDir is the user's home; kept for callers/tests that pass a parent home
	// directory containing .kimi-code/credentials/kimi-code.json.
	HomeDir string
	// ManualKey, when set, is offered as a second source. The host does not set
	// it today; the reader supports it so the panel never has to invent a second
	// code path.
	ManualKey func() string
	// CredentialResolver, when set, resolves the active subscription credential
	// during Refresh (outside CodeUsage's state lock). State() never invokes it.
	CredentialResolver func(ctx context.Context) (CodeCredentialResolution, bool)
	HTTPClient         *http.Client
	Now                func() int64
	TimeoutMS          int64
	FreshnessMS        int64
	ThrottleMS         int64
}

type codeIdentity struct {
	source      string
	account     string
	identityKey string
}

type codeReading struct {
	codeIdentity
	windows []CodeUsageWindow
	wallet  *CodeUsageWallet
	notes   []string
	at      int64
}

// CodeUsage is the Kimi Code subscription reader.
type CodeUsage struct {
	mu                 sync.Mutex
	refreshMu          sync.Mutex
	kimiHome           string
	homeDir            string
	manualKey          func() string
	credentialResolver func(ctx context.Context) (CodeCredentialResolution, bool)
	client             *http.Client
	now                func() int64
	timeoutMS          int64
	freshnessMS        int64
	throttleMS         int64

	availability      map[string]string
	accounts          map[string]string
	reading           *codeReading
	lastResolved      *codeIdentity
	lastAttempt       *int64
	lastError         string
	lastStatus        string
	invalidatedReason string
	epoch             uint64
}

// NewCodeUsage builds the reader.
func NewCodeUsage(options CodeUsageOptions) *CodeUsage {
	reader := &CodeUsage{
		kimiHome:           options.KimiHome,
		homeDir:            options.HomeDir,
		manualKey:          options.ManualKey,
		credentialResolver: options.CredentialResolver,
		client:             options.HTTPClient,
		now:                options.Now,
		timeoutMS:          options.TimeoutMS,
		freshnessMS:        options.FreshnessMS,
		throttleMS:         options.ThrottleMS,
		availability:       map[string]string{},
		accounts:           map[string]string{},
	}
	if reader.credentialResolver != nil {
		reader.availability[CodeSourceManual] = CodeUnavailable
		reader.availability[CodeSourceLocal] = CodeAvailable
		if reader.manualKey != nil {
			reader.availability[CodeSourceManual] = CodeMissing
		}
	}
	if reader.now == nil {
		reader.now = func() int64 { return time.Now().UnixMilli() }
	}
	if reader.freshnessMS <= 0 {
		reader.freshnessMS = defaultFreshnessMS
	}
	if reader.timeoutMS <= 0 {
		reader.timeoutMS = defaultTimeoutMS
	}
	return reader
}

func readSecret(key string) (string, bool) {
	trimmed := strings.TrimSpace(key)
	if trimmed == "" || len(trimmed) > maxCodeKeyChars || isControl(trimmed) {
		return "", false
	}
	for _, character := range trimmed {
		if character <= 0x20 {
			return "", false
		}
	}
	return trimmed, true
}

// localCredential reads this machine's Kimi Code sign-in. The token is used for
// one request and is never returned, logged or stored by this package.
func (c *CodeUsage) localCredential() (string, bool) {
	var credPath string
	switch {
	case strings.TrimSpace(c.kimiHome) != "":
		credPath = filepath.Join(strings.TrimSpace(c.kimiHome), "credentials", "kimi-code.json")
	case strings.TrimSpace(c.homeDir) != "":
		credPath = filepath.Join(strings.TrimSpace(c.homeDir), filepath.FromSlash(localCredentialRel))
	default:
		return "", false
	}
	raw, err := os.ReadFile(credPath)
	if err != nil {
		return "", false
	}
	var document struct {
		AccessToken string `json:"access_token"`
		ExpiresAt   int64  `json:"expires_at"`
	}
	if json.Unmarshal(raw, &document) != nil {
		return "", false
	}
	return readSecret(document.AccessToken)
}

// manualCredential reads the key a person saved for this source.
func (c *CodeUsage) manualCredential() (string, bool) {
	if c.manualKey == nil {
		return "", false
	}
	return readSecret(c.manualKey())
}

// detectLocked re-reads which sources hold a credential. Detection never adopts a
// sign-in silently: the local sign-in is this machine's, and using it is the
// person's decision, which the host records by asking for it.
func (c *CodeUsage) detectLocked() {
	for _, source := range []string{CodeSourceManual, CodeSourceLocal} {
		c.availability[source] = CodeMissing
		c.accounts[source] = ""
	}
	if c.manualKey == nil {
		c.availability[CodeSourceManual] = CodeUnavailable
	} else if secret, ok := c.manualCredential(); ok {
		c.availability[CodeSourceManual] = CodeAvailable
		c.accounts[CodeSourceManual] = AccountTag(secret)
	}
	if secret, ok := c.localCredential(); ok {
		c.accounts[CodeSourceLocal] = AccountTag(secret)
		c.availability[CodeSourceLocal] = CodeAvailable
	} else {
		c.availability[CodeSourceLocal] = CodeMissing
	}
}

// resolveLocked returns the source a refresh should use and its credential.
func (c *CodeUsage) resolveLocked() (string, string) {
	if secret, ok := c.manualCredential(); ok {
		return CodeSourceManual, secret
	}
	if secret, ok := c.localCredential(); ok {
		return CodeSourceLocal, secret
	}
	return "", ""
}

// ParseCodeUsageReply reads the documented reply. A window whose ratio is outside
// the documented 0..1 range is reported rather than clamped into a number the
// vendor never sent.
func ParseCodeUsageReply(document any) (CodeUsagePayload, string) {
	root, ok := document.(map[string]any)
	if !ok {
		return CodeUsagePayload{}, "invalid_response"
	}
	hasExplicitUsages := false
	usages, ok := root["usages"].(map[string]any)
	if ok {
		hasExplicitUsages = true
	} else if data, present := root["data"].(map[string]any); present {
		usages, ok = data["usages"].(map[string]any)
		if ok {
			hasExplicitUsages = true
		}
	}
	if !ok {
		usages = root
	}
	payload := CodeUsagePayload{Windows: []CodeUsageWindow{}, Notes: []string{}}
	seen := map[string]bool{}
	for _, entry := range []struct {
		key   string
		alias string
		label string
	}{
		{"limit_5h", "limit5h", "5 小时窗口"},
		{"limit_7d", "limit7d", "每周窗口"},
		{"limit_month_total", "monthTotal", "月度总额"},
		{"limit_month_code", "monthCode", "月度（Kimi Code 部分）"},
	} {
		seen[entry.key] = true
		seen[entry.alias] = true
		raw, present := usages[entry.key]
		if !present || raw == nil {
			raw, present = usages[entry.alias]
		}
		if !present || raw == nil {
			continue
		}
		window, code := parseCodeWindow(entry.key, entry.label, raw)
		if code != "" {
			payload.Notes = append(payload.Notes, code+":"+entry.key)
			continue
		}
		payload.Windows = append(payload.Windows, window)
		if len(payload.Windows) >= maxCodeWindows {
			break
		}
	}
	if len(payload.Windows) < maxCodeWindows {
		extraKeys := make([]string, 0, len(usages))
		for key := range usages {
			if seen[key] {
				continue
			}
			if !hasExplicitUsages {
				switch key {
				case "boosterWallet", "booster_wallet", "wallet", "data":
					continue
				}
			}
			extraKeys = append(extraKeys, key)
		}
		sort.Strings(extraKeys)
		for _, key := range extraKeys {
			if len(payload.Windows) >= maxCodeWindows {
				break
			}
			raw := usages[key]
			if raw == nil {
				continue
			}
			window, code := parseCodeWindow(key, key, raw)
			if code != "" {
				payload.Notes = append(payload.Notes, code+":"+key)
				continue
			}
			payload.Windows = append(payload.Windows, window)
		}
	}
	payload.Wallet = parseCodeWallet(root)
	if payload.Wallet == nil {
		if data, present := root["data"].(map[string]any); present {
			payload.Wallet = parseCodeWallet(data)
		}
	}
	if len(payload.Windows) == 0 && payload.Wallet == nil {
		return CodeUsagePayload{}, "invalid_response"
	}
	return payload, ""
}

func parseCodeWindow(key, label string, raw any) (CodeUsageWindow, string) {
	object, ok := raw.(map[string]any)
	if !ok {
		return CodeUsageWindow{}, "window_unreadable"
	}
	ratio := ToAmount(object["used_ratio"])
	if ratio == nil {
		ratio = ToAmount(object["usedRatio"])
	}
	if ratio == nil {
		ratio = ToAmount(object["ratio"])
	}
	if ratio == nil {
		return CodeUsageWindow{}, "window_unreadable"
	}
	if *ratio < 0 || *ratio > 1 {
		return CodeUsageWindow{}, "window_ratio_out_of_range"
	}
	window := CodeUsageWindow{Key: key, Label: label, UsedRatio: *ratio,
		UsedPercent: round6(*ratio * 100)}
	window.RemainingPercent = round6(100 - window.UsedPercent)
	if window.RemainingPercent < 0 {
		window.RemainingPercent = 0
	}
	for _, name := range []string{"reset_time", "resetTime", "resetAt"} {
		if stamp := ToTimestamp(object[name]); stamp != nil {
			window.ResetAt = optISO(stamp)
			break
		}
	}
	return window, ""
}

// microToCents converts millionths of a cent into exact decimal cents without
// integer rounding.
func microToCents(value float64) float64 {
	return round6(value / 1e6)
}

func parseCodeWallet(root map[string]any) *CodeUsageWallet {
	var wallet map[string]any
	for _, name := range []string{"boosterWallet", "booster_wallet", "wallet"} {
		if object, ok := root[name].(map[string]any); ok {
			wallet = object
			break
		}
	}
	if wallet == nil {
		return nil
	}
	result := &CodeUsageWallet{}
	hasBoosterPositive := false
	if balance, ok := wallet["balance"].(map[string]any); ok {
		if kind, _ := balance["type"].(string); kind == "BOOSTER" {
			if total := ToAmount(balance["amount"]); total != nil && *total > 0 {
				hasBoosterPositive = true
				totalCents := microToCents(*total)
				result.TotalCents = &totalCents
				left := ToAmount(balance["amountLeft"])
				if left == nil {
					left = ToAmount(balance["amount_left"])
				}
				if left != nil {
					balanceCents := microToCents(*left)
					result.BalanceCents = &balanceCents
				}
			}
		}
	}
	limitVal := wallet["monthlyChargeLimit"]
	if limitVal == nil {
		limitVal = wallet["monthly_charge_limit"]
	}
	if limit := parseCodeMoney(limitVal); limit != nil {
		result.MonthlyLimitCents = &limit.cents
		if limit.currency != "" {
			result.Currency = optString(limit.currency)
		}
	}
	usedVal := wallet["monthlyUsed"]
	if usedVal == nil {
		usedVal = wallet["monthly_used"]
	}
	if used := parseCodeMoney(usedVal); used != nil {
		result.MonthlyUsedCents = &used.cents
		if result.Currency == nil && used.currency != "" {
			result.Currency = optString(used.currency)
		}
	}
	if enabled, ok := wallet["monthlyChargeLimitEnabled"].(bool); ok {
		result.MonthlyLimitEnabled = &enabled
	} else if enabled, ok := wallet["monthly_charge_limit_enabled"].(bool); ok {
		result.MonthlyLimitEnabled = &enabled
	}
	if !hasBoosterPositive && result.MonthlyLimitCents == nil && result.MonthlyUsedCents == nil && result.MonthlyLimitEnabled == nil {
		return nil
	}
	return result
}

type codeMoney struct {
	cents    float64
	currency string
}

func parseCodeMoney(value any) *codeMoney {
	object, ok := value.(map[string]any)
	if !ok {
		return nil
	}
	cents := ToAmount(object["priceInCents"])
	if cents == nil {
		cents = ToAmount(object["price_in_cents"])
	}
	if cents == nil {
		return nil
	}
	currency, _ := object["currency"].(string)
	return &codeMoney{cents: *cents, currency: strings.ToUpper(strings.TrimSpace(currency))}
}

func (c *CodeUsage) request(ctx context.Context, key string) (any, string, *int) {
	return requestCodeUsage(ctx, c.client, c.timeoutMS, CodeUsageEndpoint, key)
}

// FetchCodeUsageWithToken fetches and parses Kimi Code subscription usage for
// one explicit access token without caching or logging the token.
func FetchCodeUsageWithToken(ctx context.Context, client *http.Client, endpoint string, token string) (CodeUsagePayload, string, *int) {
	secret, ok := readSecret(token)
	if !ok {
		return CodeUsagePayload{}, "credential_missing", nil
	}
	target := strings.TrimSpace(endpoint)
	if target == "" {
		target = CodeUsageEndpoint
	}
	document, code, status := requestCodeUsage(ctx, client, defaultTimeoutMS, target, secret)
	if code != "" {
		return CodeUsagePayload{}, code, status
	}
	parsed, parseCode := ParseCodeUsageReply(document)
	if parseCode != "" {
		return CodeUsagePayload{}, parseCode, status
	}
	return parsed, "", status
}

func requestCodeUsage(ctx context.Context, client *http.Client, timeoutMS int64, endpoint string, key string) (any, string, *int) {
	if client == nil {
		return nil, "network_error", nil
	}
	activeClient := client
	if activeClient.Timeout == 0 {
		copied := *activeClient
		if timeoutMS <= 0 {
			timeoutMS = defaultTimeoutMS
		}
		copied.Timeout = time.Duration(timeoutMS) * time.Millisecond
		activeClient = &copied
	}
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return nil, "network_error", nil
	}
	request.Header.Set("Accept", "application/json")
	request.Header.Set("Authorization", "Bearer "+key)
	reply, err := activeClient.Do(request)
	if err != nil {
		if ctx.Err() != nil {
			return nil, "timeout", nil
		}
		return nil, "network_error", nil
	}
	defer func() { _ = reply.Body.Close() }()
	if reply.StatusCode < 200 || reply.StatusCode >= 300 {
		_, _ = io.Copy(io.Discard, io.LimitReader(reply.Body, maxErrorBodyBytes))
		status := reply.StatusCode
		switch {
		case status == 401 || status == 403:
			return nil, "auth_rejected", &status
		case status == 429:
			return nil, "rate_limited", &status
		default:
			return nil, "upstream_error", &status
		}
	}
	raw, err := io.ReadAll(io.LimitReader(reply.Body, maxResponseBytes+1))
	if err != nil {
		return nil, "network_error", nil
	}
	if len(raw) > maxResponseBytes {
		return nil, "response_too_large", nil
	}
	var document any
	if json.Unmarshal(raw, &document) != nil {
		return nil, "invalid_response", nil
	}
	return document, "", nil
}

// Invalidate clears any cached reading and taints the active identity until a
// subsequent Refresh resolves and succeeds for the current principal.
func (c *CodeUsage) Invalidate(reason string) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.epoch++
	c.reading = nil
	c.lastResolved = nil
	c.lastError = ""
	c.lastStatus = ""
	for source := range c.accounts {
		c.accounts[source] = ""
	}
	trimmed := strings.TrimSpace(reason)
	if trimmed == "" {
		trimmed = "identity_changed"
	}
	c.invalidatedReason = trimmed
}

// Refresh is the only method that makes a request.
func (c *CodeUsage) Refresh(ctx context.Context) CodeUsageState {
	c.refreshMu.Lock()
	defer c.refreshMu.Unlock()

	c.mu.Lock()
	entryEpoch := c.epoch
	resolver := c.credentialResolver
	c.mu.Unlock()

	var (
		extResolved CodeCredentialResolution
		extOK       bool
	)
	if resolver != nil {
		// Resolve outside c.mu so State() never blocks on KAP/keychain I/O.
		extResolved, extOK = resolver(ctx)
	}

	c.mu.Lock()
	if c.epoch != entryEpoch {
		c.mu.Unlock()
		return c.State()
	}
	var (
		source      string
		secret      string
		identityKey string
	)
	if resolver != nil {
		for _, src := range []string{CodeSourceManual, CodeSourceLocal} {
			c.availability[src] = CodeMissing
			c.accounts[src] = ""
		}
		if c.manualKey == nil {
			c.availability[CodeSourceManual] = CodeUnavailable
		}
		if extOK {
			if validSecret, ok := readSecret(extResolved.Secret); ok {
				secret = validSecret
				source = strings.TrimSpace(extResolved.Source)
				if source == "" {
					source = CodeSourceLocal
				}
				identityKey = strings.TrimSpace(extResolved.IdentityKey)
			}
		}
	} else {
		c.detectLocked()
		source, secret = c.resolveLocked()
	}

	attemptedAt := c.now()
	c.lastAttempt = &attemptedAt
	if secret == "" {
		c.reading = nil
		c.lastResolved = nil
		c.invalidatedReason = ""
		c.lastStatus = "not_configured"
		c.lastError = "credential_missing"
		c.mu.Unlock()
		return c.State()
	}

	tag := AccountTag(secret)
	if c.credentialResolver != nil {
		c.availability[source] = CodeAvailable
		c.accounts[source] = tag
		c.lastResolved = &codeIdentity{source: source, account: tag, identityKey: identityKey}
	}
	if c.reading != nil && (c.reading.source != source || c.reading.account != tag || c.reading.identityKey != identityKey) {
		// A different sign-in or identity key is a different principal: clear
		// c.reading immediately so a failed refresh never leaks A's figures as "stale" for B.
		c.reading = nil
		c.lastStatus = ""
		c.lastError = ""
	}
	c.invalidatedReason = ""
	previous := c.reading
	startEpoch := c.epoch
	c.mu.Unlock()

	document, code, _ := c.request(ctx, secret)
	if code != "" {
		c.mu.Lock()
		if c.epoch != startEpoch {
			c.mu.Unlock()
			return c.State()
		}
		c.lastStatus = "error"
		c.lastError = code
		if source == CodeSourceLocal && code == "auth_rejected" {
			c.lastError = "local_signin_expired"
		}
		if previous != nil && c.reading == previous {
			c.lastStatus = "stale"
		}
		c.mu.Unlock()
		return c.State()
	}
	parsed, code := ParseCodeUsageReply(document)
	if code != "" {
		c.mu.Lock()
		if c.epoch != startEpoch {
			c.mu.Unlock()
			return c.State()
		}
		c.lastStatus = "error"
		c.lastError = code
		if previous != nil && c.reading == previous {
			c.lastStatus = "stale"
		}
		c.mu.Unlock()
		return c.State()
	}

	observedAt := optISO(&attemptedAt)
	for i := range parsed.Windows {
		parsed.Windows[i].ObservedAt = observedAt
	}
	if parsed.Wallet != nil {
		parsed.Wallet.ObservedAt = observedAt
	}

	c.mu.Lock()
	if c.epoch != startEpoch {
		c.mu.Unlock()
		return c.State()
	}
	c.reading = &codeReading{
		codeIdentity: codeIdentity{source: source, account: tag, identityKey: identityKey},
		windows:      parsed.Windows,
		wallet:       parsed.Wallet,
		notes:        parsed.Notes,
		at:           attemptedAt,
	}
	c.lastStatus = "ok"
	c.lastError = ""
	c.invalidatedReason = ""
	c.mu.Unlock()
	return c.State()
}

// State builds the payload without making a request or calling CredentialResolver.
func (c *CodeUsage) State() CodeUsageState {
	c.mu.Lock()
	defer c.mu.Unlock()

	hasCredential := true
	if c.credentialResolver == nil {
		// Detection reads this machine's sign-in file and never makes a request, so a
		// pure payload can still report which source would answer.
		c.detectLocked()
		source, secret := c.resolveLocked()
		if secret == "" {
			hasCredential = false
			if c.reading != nil {
				c.reading = nil
			}
			c.invalidatedReason = ""
		} else if c.reading != nil && (c.reading.source != source || c.reading.account != AccountTag(secret)) {
			c.reading = nil
			c.lastError = ""
			c.lastStatus = ""
			c.invalidatedReason = "identity_changed"
		}
	} else {
		if c.reading != nil && c.lastResolved != nil &&
			(c.reading.source != c.lastResolved.source || c.reading.account != c.lastResolved.account || c.reading.identityKey != c.lastResolved.identityKey) {
			c.reading = nil
			c.lastError = ""
			c.lastStatus = ""
			c.invalidatedReason = "identity_changed"
		}
		if c.lastStatus == "not_configured" {
			hasCredential = false
		}
	}

	state := CodeUsageState{SchemaVersion: 1, Endpoint: CodeUsageEndpoint,
		Status: "not_read", Windows: []CodeUsageWindow{}, Notes: []string{},
		Sources: []CodeSourceView{}, FreshnessMS: c.freshnessMS,
		LastAttemptAt: optISO(c.lastAttempt)}
	for _, entry := range []struct{ id, label, detail string }{
		{CodeSourceManual, "手动密钥", "在插件里保存一枚 Kimi Code 访问令牌"},
		{CodeSourceLocal, "本机 Kimi Code 登录", "读取本机官方客户端的登录凭据，只用于这一次请求"},
	} {
		view := CodeSourceView{ID: entry.id, Label: entry.label,
			Availability: c.availability[entry.id], AccountMasked: optString(c.accounts[entry.id]),
			Detail: optString(entry.detail)}
		view.Adopted = view.Availability == CodeAvailable
		state.Sources = append(state.Sources, view)
	}
	if c.reading != nil {
		state.ReadingSource = optString(c.reading.source)
		state.AccountMasked = optString(c.reading.account)
		state.Windows = append([]CodeUsageWindow(nil), c.reading.windows...)
		if c.reading.wallet != nil {
			walletCopy := *c.reading.wallet
			state.Wallet = &walletCopy
		}
		if len(c.reading.notes) > 0 {
			state.Notes = append([]string(nil), c.reading.notes...)
		}
		state.ObservedAt = optISO(&c.reading.at)
		age := c.now() - c.reading.at
		state.Stale = age > c.freshnessMS
		state.Status = "ok"
		if state.Stale {
			state.Status = "stale"
		}
	}
	if c.lastError != "" {
		state.ErrorReason = optString(c.lastError)
		switch {
		case c.reading != nil:
			// Either the last attempt failed or an older reading is being shown;
			// both are a stale figure with a stated reason.
			state.Status = "stale"
			state.Stale = true
		default:
			state.Status = "error"
		}
	} else if c.reading == nil && c.invalidatedReason != "" {
		state.Status = "not_read"
		state.ErrorReason = optString(c.invalidatedReason)
		state.Windows = []CodeUsageWindow{}
		state.Wallet = nil
	}
	if !hasCredential {
		state.Status = "not_configured"
		state.ErrorReason = optString("credential_missing")
		state.Windows = []CodeUsageWindow{}
		state.Wallet = nil
	}
	return state
}

// CredentialPresent reports whether any Kimi Code source can answer. The host
// uses it to decide whether the module is worth a request at all.
func (c *CodeUsage) CredentialPresent() bool {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.credentialResolver != nil {
		return c.lastStatus != "not_configured"
	}
	_, secret := c.resolveLocked()
	return secret != ""
}