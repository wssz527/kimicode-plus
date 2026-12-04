package plugins

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"crypto/tls"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"

	"enhancedkimi/internal/credentials"
	"enhancedkimi/internal/redact"
)

// notifier channels are the encrypted delivery targets of the Webhook plugin.
// The URLs, bot tokens and signing secrets stay inside the core's vault: the
// plugin names a channel and an event, and this file signs, addresses and sends
// the request, then returns only a short redacted summary. The renderer never
// needs — and never receives — a channel secret again.

func notifierFirstNonEmpty(values ...string) string {
	for _, value := range values {
		if strings.TrimSpace(value) != "" {
			return value
		}
	}
	return ""
}

const (
	notifierChannelCredential = "notifier-channels"

	// telegramAPIBaseURL is the fixed Telegram endpoint. Only tests override it
	// through the hook variable below; the plugin cannot point a send anywhere
	// else, which keeps bot tokens inside one allowlisted host.
	telegramAPIBaseURL = "https://api.telegram.org"
)

// telegramAPIBaseURLHook lets unit tests point the Telegram sender at an
// httptest server. Unexported so no plugin or host code can widen the target.
var telegramAPIBaseURLHook = telegramAPIBaseURL

var (
	notifierChannelIDPattern = regexp.MustCompile(`^[a-zA-Z0-9._-]{1,64}$`)
	notifierTelegramTokenRe  = regexp.MustCompile(`^\d+:[A-Za-z0-9_-]{20,}$`)
)

// notifierChannelTypes is the closed set the renderer validates too; an unknown
// type here would skip the signature step below and send unsigned.
var notifierChannelTypes = map[string]bool{
	"feishu": true, "dingtalk": true, "telegram": true, "bark": true, "custom": true,
}

// storedChannelSecret is one channel's vault payload. The whole JSON object is
// the value stored under the plugin's notifier-channels credential ref.
type storedChannelSecret struct {
	Type     string `json:"type"`
	URL      string `json:"url,omitempty"`
	BotToken string `json:"botToken,omitempty"`
	Secret   string `json:"secret,omitempty"`
}

// channelSecretSummary is the only shape a plugin ever sees. It carries
// configuration state, never the secret itself.
type channelSecretSummary struct {
	ChannelID string `json:"channelId"`
	Type      string `json:"type"`
	HasURL    bool   `json:"hasUrl"`
	Host      string `json:"host,omitempty"`
	HasBotTok bool   `json:"hasBotToken"`
	HasSecret bool   `json:"hasSecret"`
}

func (s storedChannelSecret) summary(channelID string) channelSecretSummary {
	host := ""
	if parsed, err := url.Parse(s.URL); err == nil {
		host = parsed.Hostname()
	}
	return channelSecretSummary{
		ChannelID: channelID,
		Type:      s.Type,
		HasURL:    strings.TrimSpace(s.URL) != "",
		Host:      host,
		HasBotTok: strings.TrimSpace(s.BotToken) != "",
		HasSecret: strings.TrimSpace(s.Secret) != "",
	}
}

// notifierChannelKey is the vault ref one plugin's channel map lives under. It
// uses a dedicated namespace that deliberately does not share the "plugin/"
// credential prefix: a plugin that can name "notifier-channels" through
// net.fetch must never be able to read the delivery targets the vault holds,
// because that JSON carries every bot token and webhook URL in plaintext.
func notifierChannelKey(item entry) string {
	return "notifier-channel/" + pluginStorageScope(item.source, item.manifest.ID) + "/" + notifierChannelCredential
}

// legacyNotifierChannelKey is the pre-isolation ref the channel map was stored
// under. Existing installs keep working by reading it once, copying the payload
// into the dedicated namespace and deleting the old ref.
func legacyNotifierChannelKey(item entry) string {
	return pluginCredentialKey(item.source, item.manifest.ID, notifierChannelCredential)
}

// loadNotifierChannels reads the channel map from the vault. A locked vault is
// reported distinctly so save/send can answer PLUGIN_CREDENTIAL_LOCKED and
// status can answer unlocked=false. A map stored under the pre-isolation ref is
// migrated to the dedicated namespace on first read: the copy is written to the
// new key before the old one is removed, so a failed write leaves the legacy
// entry untouched.
func (m *Manager) loadNotifierChannels(ctx context.Context, vault *credentials.Vault, item entry) (map[string]storedChannelSecret, bool, error) {
	channels := map[string]storedChannelSecret{}
	if vault == nil {
		return channels, false, apiError(http.StatusServiceUnavailable, "PLUGIN_CREDENTIAL_UNAVAILABLE", "凭据库不可用")
	}
	raw, err := vault.Get(ctx, notifierChannelKey(item))
	if errors.Is(err, credentials.ErrNotFound) {
		return m.migrateLegacyNotifierChannels(ctx, vault, item)
	}
	if errors.Is(err, credentials.ErrLocked) {
		return channels, false, nil
	}
	if err != nil {
		return channels, false, apiError(http.StatusServiceUnavailable, "PLUGIN_CREDENTIAL_UNAVAILABLE", "无法读取通知渠道凭据")
	}
	// The dedicated copy is authoritative: any pre-isolation leftover is swept
	// here on every successful read until it is gone for good.
	m.retryLegacyNotifierChannelRemoval(ctx, vault, item)
	return decodeNotifierChannels(ctx, vault, raw)
}

// migrateLegacyNotifierChannels moves a pre-isolation channel map into the
// dedicated namespace. The old ref is deleted only after the new one is
// confirmed written; any other failure keeps both untouched so a retry can run.
func (m *Manager) migrateLegacyNotifierChannels(ctx context.Context, vault *credentials.Vault, item entry) (map[string]storedChannelSecret, bool, error) {
	channels := map[string]storedChannelSecret{}
	legacyRaw, err := vault.Get(ctx, legacyNotifierChannelKey(item))
	if errors.Is(err, credentials.ErrNotFound) {
		return channels, true, nil
	}
	if errors.Is(err, credentials.ErrLocked) {
		return channels, false, nil
	}
	if err != nil {
		return channels, false, apiError(http.StatusServiceUnavailable, "PLUGIN_CREDENTIAL_UNAVAILABLE", "无法读取通知渠道凭据")
	}
	if len(bytes.TrimSpace(legacyRaw)) == 0 {
		if delErr := vault.Delete(ctx, legacyNotifierChannelKey(item)); delErr != nil && !errors.Is(delErr, credentials.ErrNotFound) {
			return channels, false, apiError(http.StatusInternalServerError, "PLUGIN_CREDENTIAL_WRITE", "无法清理通知渠道凭据旧条目")
		}
		return channels, true, nil
	}
	decoded, unlocked, decodeErr := decodeNotifierChannels(ctx, vault, legacyRaw)
	if decodeErr != nil {
		return decoded, unlocked, decodeErr
	}
	encoded, marshalErr := json.Marshal(decoded)
	if marshalErr != nil {
		return channels, false, apiError(http.StatusInternalServerError, "PLUGIN_NOTIFY_CHANNEL_CORRUPT", "通知渠道凭据格式无法识别")
	}
	if putErr := vault.Put(ctx, notifierChannelKey(item), encoded); putErr != nil {
		if errors.Is(putErr, credentials.ErrLocked) {
			return channels, false, nil
		}
		return channels, false, apiError(http.StatusInternalServerError, "PLUGIN_CREDENTIAL_WRITE", "无法写入通知渠道凭据")
	}
	if delErr := vault.Delete(ctx, legacyNotifierChannelKey(item)); delErr != nil && !errors.Is(delErr, credentials.ErrNotFound) {
		return channels, false, apiError(http.StatusInternalServerError, "PLUGIN_CREDENTIAL_WRITE", "无法清理通知渠道凭据旧条目")
	}
	return decoded, true, nil
}

// retryLegacyNotifierChannelRemoval deletes the pre-isolation ref when it still
// exists after a successful read of the dedicated-namespace copy. Every
// loadNotifierChannels call runs this, so a migration whose delete step failed
// once is retried until the old ref is gone instead of lingering forever.
func (m *Manager) retryLegacyNotifierChannelRemoval(ctx context.Context, vault *credentials.Vault, item entry) {
	legacyKey := legacyNotifierChannelKey(item)
	exists, err := vault.Exists(ctx, legacyKey)
	if err != nil || !exists {
		return
	}
	_ = vault.Delete(ctx, legacyKey)
}

func decodeNotifierChannels(ctx context.Context, vault *credentials.Vault, raw []byte) (map[string]storedChannelSecret, bool, error) {
	channels := map[string]storedChannelSecret{}
	if len(bytes.TrimSpace(raw)) == 0 {
		return channels, true, nil
	}
	if err := json.Unmarshal(raw, &channels); err != nil {
		return channels, false, apiError(http.StatusInternalServerError, "PLUGIN_NOTIFY_CHANNEL_CORRUPT", "通知渠道凭据格式无法识别")
	}
	return channels, true, nil
}

func (m *Manager) saveNotifierChannels(ctx context.Context, vault *credentials.Vault, item entry, channels map[string]storedChannelSecret) error {
	encoded, err := json.Marshal(channels)
	if err != nil {
		return err
	}
	if err := vault.Put(ctx, notifierChannelKey(item), encoded); err != nil {
		if errors.Is(err, credentials.ErrLocked) {
			return apiError(http.StatusLocked, "PLUGIN_CREDENTIAL_LOCKED", "凭据库已锁定，请先在凭据页解锁")
		}
		return apiError(http.StatusInternalServerError, "PLUGIN_CREDENTIAL_WRITE", "无法写入通知渠道凭据")
	}
	// A save owns the namespace: any pre-isolation copy left behind is removed so
	// the plugin: ref can never resurface with live channel secrets.
	if legacyErr := vault.Delete(ctx, legacyNotifierChannelKey(item)); legacyErr != nil && !errors.Is(legacyErr, credentials.ErrNotFound) {
		return apiError(http.StatusInternalServerError, "PLUGIN_CREDENTIAL_WRITE", "无法清理通知渠道凭据旧条目")
	}
	return nil
}

// notifyChannelAction is the entry point runAction calls for notify.channel.*.
func (m *Manager) notifyChannelAction(ctx context.Context, item entry, token string, grants Grants, action string, r *http.Request, params json.RawMessage) (any, error) {
	if err := grants.AuthorizeCredential(action, notifierChannelCredential); err != nil {
		return nil, err
	}
	if err := m.verifyPrivilege(item); err != nil {
		return nil, err
	}
	vault := m.vaultValue()
	switch action {
	case "notify.channel.status":
		channels, unlocked, err := m.loadNotifierChannels(ctx, vault, item)
		if err != nil {
			return nil, err
		}
		if !unlocked {
			return map[string]any{"unlocked": false, "channels": map[string]channelSecretSummary{}}, nil
		}
		summaries := map[string]channelSecretSummary{}
		for id, stored := range channels {
			summaries[id] = stored.summary(id)
		}
		return map[string]any{"unlocked": true, "channels": summaries}, nil
	case "notify.channel.save":
		return m.notifyChannelSave(ctx, item, token, grants, vault, r, params)
	case "notify.channel.delete":
		return m.notifyChannelDelete(ctx, item, token, grants, vault, r, params)
	case "notify.channel.send":
		return m.notifyChannelSend(ctx, item, token, grants, vault, r, params)
	}
	return nil, apiError(http.StatusBadRequest, "PLUGIN_ACTION_UNKNOWN", "未知的通知渠道动作")
}

func (m *Manager) notifyChannelSave(ctx context.Context, item entry, token string, grants Grants, vault *credentials.Vault, r *http.Request, params json.RawMessage) (any, error) {
	if !grants.Has(CapNetHTTPS) && len(grants.Hosts()) == 0 {
		return nil, capabilityDenied("notify.channel.save", CapNetHTTPS)
	}
	var input struct {
		ChannelID   string `json:"channelId"`
		Type        string `json:"type"`
		URL         string `json:"url"`
		BotToken    string `json:"botToken"`
		Secret      string `json:"secret"`
		ClearSecret bool   `json:"clearSecret"`
	}
	if err := decodeInto(ctx, r, params, &input); err != nil {
		return nil, err
	}
	channelID := strings.TrimSpace(input.ChannelID)
	if !notifierChannelIDPattern.MatchString(channelID) {
		return nil, apiError(http.StatusBadRequest, "PLUGIN_NOTIFY_CHANNEL_ID", "渠道 ID 只允许字母、数字、点、下划线和连字符（1-64 位）")
	}
	channelType := strings.TrimSpace(input.Type)
	if !notifierChannelTypes[channelType] {
		return nil, apiError(http.StatusBadRequest, "PLUGIN_NOTIFY_CHANNEL_TYPE", "不支持的通知渠道类型："+channelType)
	}
	channels, unlocked, err := m.loadNotifierChannels(ctx, vault, item)
	if err != nil {
		return nil, err
	}
	if !unlocked {
		return nil, apiError(http.StatusLocked, "PLUGIN_CREDENTIAL_LOCKED", "凭据库已锁定，请先在凭据页解锁")
	}
	existing := channels[channelID]
	next := storedChannelSecret{Type: channelType}
	if existing.Type == channelType {
		next.URL = existing.URL
		next.BotToken = existing.BotToken
		next.Secret = existing.Secret
	}
	if trimmed := strings.TrimSpace(input.URL); trimmed != "" {
		parsed, err := parseProxyURL(trimmed)
		if err != nil {
			return nil, err
		}
		if err := grants.AuthorizeNetURL("notify.channel.save", parsed); err != nil {
			return nil, err
		}
		if !grants.AllowsHost(parsed.Hostname()) && !m.notifierHostAllowedByGrant(grants, parsed) {
			return nil, capabilityDenied("notify.channel.save", capNetPrefix+parsed.Hostname())
		}
		if parsed.Scheme != "https" && !isLoopbackTarget(parsed.Hostname()) {
			return nil, apiError(http.StatusForbidden, "PLUGIN_NET_SCHEME", "通知渠道地址必须是 https")
		}
		next.URL = parsed.String()
	}
	if trimmed := strings.TrimSpace(input.BotToken); trimmed != "" && channelType == "telegram" {
		if !notifierTelegramTokenRe.MatchString(trimmed) {
			return nil, apiError(http.StatusBadRequest, "PLUGIN_NOTIFY_CHANNEL_TOKEN", "Telegram Bot Token 格式无效")
		}
		next.BotToken = trimmed
	}
	if trimmed := strings.TrimSpace(input.Secret); trimmed != "" {
		next.Secret = trimmed
	}
	if input.ClearSecret {
		next.Secret = ""
	}
	if channelType == "telegram" && next.BotToken == "" {
		return nil, apiError(http.StatusBadRequest, "PLUGIN_NOTIFY_CHANNEL_TOKEN", "Telegram 渠道必须配置 Bot Token")
	}
	if channelType != "telegram" && next.URL == "" {
		return nil, apiError(http.StatusBadRequest, "PLUGIN_NOTIFY_CHANNEL_URL", "该渠道类型必须配置 HTTPS 地址")
	}
	channels[channelID] = next
	if err := m.saveNotifierChannels(ctx, vault, item, channels); err != nil {
		return nil, err
	}
	_ = recordActivity(ctx, m.db, item.manifest.ID, ActivityCredential, "插件保存了通知渠道配置（"+channelID+"）", m.now())
	return map[string]any{"saved": true, "unlocked": true, "channel": next.summary(channelID)}, nil
}

// notifierHostAllowedByGrant mirrors AuthorizeNetURL's broad-grant rule so a
// save cannot write a URL the send path would later refuse. net:https admits
// any host over TLS; a specific net:<host> grant admits only that host.
func (m *Manager) notifierHostAllowedByGrant(grants Grants, parsed *url.URL) bool {
	if parsed == nil {
		return false
	}
	if parsed.Scheme == "https" && grants.Has(CapNetHTTPS) {
		return true
	}
	return grants.AllowsHost(parsed.Hostname())
}

func (m *Manager) notifyChannelDelete(ctx context.Context, item entry, token string, grants Grants, vault *credentials.Vault, r *http.Request, params json.RawMessage) (any, error) {
	var input struct {
		ChannelID string `json:"channelId"`
	}
	if err := decodeInto(ctx, r, params, &input); err != nil {
		return nil, err
	}
	channelID := strings.TrimSpace(input.ChannelID)
	if !notifierChannelIDPattern.MatchString(channelID) {
		return nil, apiError(http.StatusBadRequest, "PLUGIN_NOTIFY_CHANNEL_ID", "渠道 ID 无效")
	}
	channels, unlocked, err := m.loadNotifierChannels(ctx, vault, item)
	if err != nil {
		return nil, err
	}
	if !unlocked {
		return nil, apiError(http.StatusLocked, "PLUGIN_CREDENTIAL_LOCKED", "凭据库已锁定，请先在凭据页解锁")
	}
	if _, exists := channels[channelID]; exists {
		delete(channels, channelID)
		if err := m.saveNotifierChannels(ctx, vault, item, channels); err != nil {
			return nil, err
		}
	}
	_ = clearNotifierChannelDedupe(ctx, m.db, pluginStorageScope(item.source, item.manifest.ID), channelID)
	_ = recordActivity(ctx, m.db, item.manifest.ID, ActivityCredential, "插件删除了通知渠道配置（"+channelID+"）", m.now())
	return map[string]any{"deleted": true, "channelId": channelID}, nil
}

type notifyChannelSendInput struct {
	ChannelID     string `json:"channelId"`
	Type          string `json:"type"`
	Event         string `json:"event"`
	Title         string `json:"title"`
	Summary       string `json:"summary"`
	SessionID     string `json:"sessionId"`
	SessionLabel  string `json:"sessionLabel"`
	TimestampISO  string `json:"timestampIso"`
	FeishuMsgType string `json:"feishuMsgType"`
	ChatID        string `json:"chatId"`
	BarkGroup     string `json:"barkGroup"`
	BarkSound     string `json:"barkSound"`
	BarkLevel     string `json:"barkLevel"`
	DedupeKey     string `json:"dedupeKey"`
}

const notifierDedupeKeyMaxLen = 256

// notifierSendWait is one dedupe key's in-flight send. Result carries the
// first request's final outcome once its HTTP round trip finished; done is
// closed the moment result is written.
type notifierSendWait struct {
	done   chan struct{}
	result notifierDedupeState
	sendOK bool
}

// notifierInFlightKey names one (scope, channel, dedupeKey) slot. The waiting
// slot itself is per caller, so two concurrent senders can both wait without
// colliding.
func notifierInFlightKey(scope, channelID, dedupeKey string) string {
	return scope + "\x00" + channelID + "\x00" + dedupeKey
}

// notifierWaitOn blocks until a captured in-flight waiter resolves, bounded by
// ctx. It reports whether the owner confirmed delivery, or whether ctx expired
// while the owner was still running.
func (m *Manager) notifierWaitOn(ctx context.Context, wait *notifierSendWait) (ok, timedOut bool) {
	if wait == nil {
		return false, false
	}
	select {
	case <-wait.done:
		return wait.sendOK, false
	case <-ctx.Done():
		return false, true
	}
}

// notifierClaimOrJoin atomically serializes the DB claim with the in-memory
// waiter table under notifierSendMu so no concurrent caller can ever observe an
// in_flight DB row without finding the matching waiter, and no old failure can
// remove a newer retry's waiter.
func (m *Manager) notifierClaimOrJoin(ctx context.Context, scope, channelID, dedupeKey, slot string, now time.Time) (state notifierDedupeState, wait *notifierSendWait, err error) {
	m.notifierSendMu.Lock()
	defer m.notifierSendMu.Unlock()
	if existing, ok := m.notifierSendInFlight[slot]; ok && existing != nil {
		return notifierDedupeInFlight, existing, nil
	}
	state, err = claimNotifierDedupe(ctx, m.db, scope, channelID, dedupeKey, now)
	if err != nil {
		return state, nil, err
	}
	if state == notifierDedupeClaimed {
		if m.notifierSendInFlight == nil {
			m.notifierSendInFlight = map[string]*notifierSendWait{}
		}
		m.notifierSendSeq++
		wait = &notifierSendWait{done: make(chan struct{})}
		m.notifierSendInFlight[slot] = wait
	}
	return state, wait, nil
}

// notifierFinishAttempt completes the exact waiter owned by this send under
// notifierSendMu. On failure the DB row is released BEFORE waking waiters and
// removing the slot; pointer comparison ensures an old attempt can never close
// or delete a newer retry's waiter.
func (m *Manager) notifierFinishAttempt(scope, channelID, dedupeKey, slot string, wait *notifierSendWait, sendOK bool) {
	m.notifierSendMu.Lock()
	defer m.notifierSendMu.Unlock()
	if sendOK {
		if markErr := markNotifierDedupeSent(context.Background(), m.db, scope, channelID, dedupeKey, m.now()); markErr == nil && wait != nil {
			wait.result = notifierDedupeAlreadySent
		}
	} else {
		_ = releaseNotifierDedupe(context.Background(), m.db, scope, channelID, dedupeKey)
	}
	if wait != nil && m.notifierSendInFlight[slot] == wait {
		wait.sendOK = sendOK
		close(wait.done)
		delete(m.notifierSendInFlight, slot)
	}
}

// notifierInFlightAnswer is the deduped-caller's answer once the first send
// finished. ok=true only ever accompanies a confirmed first delivery.
func (m *Manager) notifierInFlightAnswer(wait *notifierSendWait) (any, bool) {
	switch wait.result {
	case notifierDedupeAlreadySent:
		return map[string]any{"ok": true, "deduped": true, "attempts": 0, "status": http.StatusOK, "summary": "该通知事件已投递，跳过重复发送"}, true
	default:
		return nil, false
	}
}

const notifierDedupeWaitLimit = 30 * time.Second

var notifierRetryBackoffs = []time.Duration{400 * time.Millisecond, 1200 * time.Millisecond}

// notifyChannelSend holds the dedupe claim through all HTTP attempts and only
// records delivery after the provider confirms success.
func (m *Manager) notifyChannelSend(ctx context.Context, item entry, token string, grants Grants, vault *credentials.Vault, r *http.Request, params json.RawMessage) (any, error) {
	var input notifyChannelSendInput
	if err := decodeInto(ctx, r, params, &input); err != nil {
		return nil, err
	}
	channelID := strings.TrimSpace(input.ChannelID)
	if !notifierChannelIDPattern.MatchString(channelID) {
		return nil, apiError(http.StatusBadRequest, "PLUGIN_NOTIFY_CHANNEL_ID", "渠道 ID 无效")
	}
	dedupeKey := strings.TrimSpace(input.DedupeKey)
	if len(dedupeKey) > notifierDedupeKeyMaxLen {
		return nil, apiError(http.StatusBadRequest, "PLUGIN_NOTIFY_DEDUPE_KEY", "通知去重键长度超出限制")
	}
	channels, unlocked, err := m.loadNotifierChannels(ctx, vault, item)
	if err != nil {
		return nil, err
	}
	if !unlocked {
		return nil, apiError(http.StatusLocked, "PLUGIN_CREDENTIAL_LOCKED", "凭据库已锁定，请先在凭据页解锁")
	}
	stored, exists := channels[channelID]
	if !exists {
		return nil, apiError(http.StatusNotFound, "PLUGIN_NOTIFY_CHANNEL_NOT_FOUND", "通知渠道不存在或尚未保存")
	}
	channelType := strings.TrimSpace(input.Type)
	if channelType == "" {
		channelType = stored.Type
	}
	if stored.Type != channelType {
		return nil, apiError(http.StatusConflict, "PLUGIN_NOTIFY_CHANNEL_MISMATCH", "请求的渠道类型与保存的配置不一致")
	}

	now := m.now()
	target, payload := m.buildNotifierRequest(stored, channelType, input, now)
	parsed, err := parseProxyURL(target)
	if err != nil {
		return nil, err
	}
	target = parsed.String()
	if err := grants.AuthorizeNetURL("notify.channel.send", parsed); err != nil {
		return nil, err
	}

	ctx, cancelDelivery := context.WithTimeout(ctx, notifierDedupeInFlightTTL-time.Second)
	defer cancelDelivery()
	dedupeScope := pluginStorageScope(item.source, item.manifest.ID)
	dedupeClaimed := false
	dedupeCommitted := false
	var firstSlot string
	var wait *notifierSendWait
	if dedupeKey != "" && m.db != nil {
		firstSlot = notifierInFlightKey(dedupeScope, channelID, dedupeKey)
		state, existingOrOwn, claimErr := m.notifierClaimOrJoin(ctx, dedupeScope, channelID, dedupeKey, firstSlot, now)
		if claimErr != nil {
			return nil, apiError(http.StatusInternalServerError, "PLUGIN_NOTIFY_DEDUPE_FAILED", "无法登记通知去重状态")
		}
		switch state {
		case notifierDedupeAlreadySent:
			return map[string]any{"ok": true, "deduped": true, "attempts": 0, "status": http.StatusOK, "summary": "该通知事件已投递，跳过重复发送"}, nil
		case notifierDedupeInFlight:
			if existingOrOwn == nil {
				return map[string]any{
					"ok":        false,
					"inFlight":  true,
					"retryable": true,
					"status":    http.StatusConflict,
					"summary":   "通知正在其他进程发送中，请稍后重试",
				}, nil
			}
			waitCtx, cancelWait := context.WithTimeout(ctx, notifierDedupeWaitLimit)
			defer cancelWait()
			firstOK, timedOut := m.notifierWaitOn(waitCtx, existingOrOwn)
			if firstOK {
				return map[string]any{"ok": true, "deduped": true, "attempts": 0, "status": http.StatusOK, "summary": "该通知事件已由并发请求投递成功"}, nil
			}
			if timedOut {
				return map[string]any{
					"ok":        false,
					"inFlight":  true,
					"retryable": true,
					"status":    http.StatusConflict,
					"summary":   "通知仍在发送中，请稍后重试",
				}, nil
			}
			return map[string]any{
				"ok":        false,
				"inFlight":  true,
				"retryable": true,
				"status":    http.StatusConflict,
				"summary":   "前序通知发送失败，可重试",
			}, nil
		default:
			dedupeClaimed = true
			wait = existingOrOwn
			defer func() {
				if !dedupeCommitted {
					m.notifierFinishAttempt(dedupeScope, channelID, dedupeKey, firstSlot, wait, false)
				}
			}()
		}
	}

	var client *http.Client
	for attempt := 0; ; attempt++ {
		if attempt > 0 {
			timer := time.NewTimer(notifierRetryBackoffs[attempt-1])
			select {
			case <-ctx.Done():
				timer.Stop()
				return nil, ctx.Err()
			case <-timer.C:
			}
			target, payload = m.buildNotifierRequest(stored, channelType, input, m.now())
		}
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		canRetry := attempt < len(notifierRetryBackoffs)
		if client == nil {
			client, err = m.buildProxyHTTPClient(ctx, grants, parsed)
			if err != nil {
				if canRetry && isDNSFailure(err) {
					continue
				}
				return nil, err
			}
		}
		outbound, err := http.NewRequestWithContext(ctx, http.MethodPost, target, bytes.NewReader(payload))
		if err != nil {
			return nil, apiError(http.StatusBadRequest, "PLUGIN_NET_REQUEST", "无法构建通知请求")
		}
		outbound.Header.Set("Content-Type", "application/json; charset=utf-8")
		response, sendErr := client.Do(outbound)
		if sendErr != nil {
			if canRetry && notifierRetryableTransportError(sendErr) {
				continue
			}
			return nil, apiError(http.StatusBadGateway, "PLUGIN_NET_FAILED", notifierSendFailureMessage(sendErr))
		}
		status := response.StatusCode
		var body []byte
		if status >= 200 && status < 300 {
			body, err = io.ReadAll(io.LimitReader(response.Body, proxyResponseLimit))
		}
		response.Body.Close()
		if err != nil {
			if canRetry && notifierRetryableTransportError(err) {
				continue
			}
			return nil, apiError(http.StatusBadGateway, "PLUGIN_NET_FAILED", "读取通知响应失败")
		}
		retryable := status == http.StatusTooManyRequests || status >= http.StatusInternalServerError
		if canRetry && retryable {
			continue
		}
		ok, summary := notifierValidateResponse(channelType, status, body)
		if ok && dedupeClaimed {
			dedupeCommitted = true
			m.notifierFinishAttempt(dedupeScope, channelID, dedupeKey, firstSlot, wait, true)
		}
		result := map[string]any{"ok": ok, "status": status, "summary": notifierShortSummaryForChannel(summary, stored, target), "attempts": attempt + 1}
		if !ok {
			result["retryable"] = retryable
		}
		return result, nil
	}
}

func notifierRetryableTransportError(err error) bool {
	// Unwrap the URL before checking the actual transport failure. url.Error
	// itself implements net.Error even for policy denials.
	var urlErr *url.Error
	if errors.As(err, &urlErr) {
		err = urlErr.Err
	}
	var policyErr *Error
	var verifyErr *tls.CertificateVerificationError
	if errors.Is(err, context.Canceled) || errors.As(err, &policyErr) || errors.As(err, &verifyErr) {
		return false
	}
	var networkErr net.Error
	return errors.As(err, &networkErr) || errors.Is(err, io.EOF) || errors.Is(err, io.ErrUnexpectedEOF)
}

// buildNotifierRequest constructs the destination URL strictly from the vault
// record and the signed JSON payload for one channel type. It returns the
// target URL and the request body.
func (m *Manager) buildNotifierRequest(stored storedChannelSecret, channelType string, input notifyChannelSendInput, now time.Time) (string, []byte) {
	title := strings.TrimSpace(input.Title)
	if title == "" {
		title = "KimiCode+ 通知"
	}
	summary := strings.TrimSpace(input.Summary)
	sessionLabel := strings.TrimSpace(input.SessionLabel)
	if sessionLabel == "" {
		sessionLabel = strings.TrimSpace(input.SessionID)
	}
	if sessionLabel == "" {
		sessionLabel = "全局"
	}
	event := strings.TrimSpace(input.Event)
	if event == "" {
		event = "test"
	}
	timestampISO := strings.TrimSpace(input.TimestampISO)
	if timestampISO == "" {
		timestampISO = now.UTC().Format(time.RFC3339)
	}

	switch channelType {
	case "feishu":
		payload := map[string]any{}
		if strings.TrimSpace(input.FeishuMsgType) == "text" {
			payload["msg_type"] = "text"
			payload["content"] = map[string]any{
				"text": fmt.Sprintf("[KimiCode+] %s\n事件：%s\n会话：%s\n摘要：%s\n时间：%s", title, event, sessionLabel, notifierFirstNonEmpty(summary, "无"), timestampISO),
			}
		} else {
			payload["msg_type"] = "interactive"
			payload["card"] = map[string]any{
				"config": map[string]any{"wide_screen_mode": true},
				"header": map[string]any{
					"template": "blue",
					"title":    map[string]any{"tag": "plain_text", "content": "[KimiCode+] " + title},
				},
				"elements": []any{
					map[string]any{
						"tag":     "markdown",
						"content": fmt.Sprintf("**事件类型**：%s\n**目标会话**：%s\n**通知摘要**：%s", event, sessionLabel, notifierFirstNonEmpty(summary, "无")),
					},
					map[string]any{
						"tag": "note",
						"elements": []any{
							map[string]any{"tag": "plain_text", "content": "来源：KimiCode+ · " + timestampISO},
						},
					},
				},
			}
		}
		if stored.Secret != "" {
			tsSec := strconv.FormatInt(now.Unix(), 10)
			mac := hmac.New(sha256.New, []byte(tsSec+"\n"+stored.Secret))
			payload["timestamp"] = tsSec
			payload["sign"] = base64.StdEncoding.EncodeToString(mac.Sum(nil))
		}
		return stored.URL, mustJSON(payload)
	case "dingtalk":
		target := stored.URL
		if stored.Secret != "" {
			tsMs := strconv.FormatInt(now.UnixMilli(), 10)
			mac := hmac.New(sha256.New, []byte(stored.Secret))
			mac.Write([]byte(tsMs + "\n" + stored.Secret))
			sign := base64.StdEncoding.EncodeToString(mac.Sum(nil))
			sep := "?"
			if strings.Contains(target, "?") {
				sep = "&"
			}
			target = fmt.Sprintf("%s%stimestamp=%s&sign=%s", target, sep, url.QueryEscape(tsMs), url.QueryEscape(sign))
		}
		payload := map[string]any{
			"msgtype": "markdown",
			"markdown": map[string]any{
				"title": "[KimiCode+] " + title,
				"text": fmt.Sprintf("### [KimiCode+] %s\n\n- **事件**：%s\n- **会话**：%s\n- **详情**：%s\n- **时间**：%s",
					title, event, sessionLabel, notifierFirstNonEmpty(summary, "无"), timestampISO),
			},
		}
		return target, mustJSON(payload)
	case "telegram":
		base := telegramAPIBaseURLHook
		target := strings.TrimRight(base, "/") + "/bot" + stored.BotToken + "/sendMessage"
		text := fmt.Sprintf("[KimiCode+] %s\n事件：%s\n会话：%s", title, event, sessionLabel)
		if summary != "" {
			text += "\n摘要：" + summary
		}
		text += "\n时间：" + timestampISO
		payload := map[string]any{
			"chat_id":                  notifierFirstNonEmpty(strings.TrimSpace(input.ChatID), stored.Secret),
			"text":                     text,
			"disable_web_page_preview": true,
		}
		return target, mustJSON(payload)
	case "bark":
		payload := map[string]any{
			"title": "[KimiCode+] " + title,
			"body":  fmt.Sprintf("%s · %s", event, sessionLabel),
			"group": notifierFirstNonEmpty(strings.TrimSpace(input.BarkGroup), "KimiCode+"),
		}
		if summary != "" {
			payload["body"] = fmt.Sprintf("%v\n%s", payload["body"], summary)
		}
		if sound := strings.TrimSpace(input.BarkSound); sound != "" {
			payload["sound"] = sound
		}
		if level := strings.TrimSpace(input.BarkLevel); level != "" {
			payload["level"] = level
		}
		return stored.URL, mustJSON(payload)
	default:
		payload := map[string]any{
			"source":    "kimicode-plus",
			"event":     event,
			"title":     title,
			"summary":   summary,
			"sessionId": strings.TrimSpace(input.SessionID),
			"timestamp": timestampISO,
		}
		return stored.URL, mustJSON(payload)
	}
}

// notifierValidateResponse applies each provider's business-level success rule.
// An HTTP 2xx alone is never enough: feishu and dingtalk report errors inside a
// 200 body, telegram answers ok:false in JSON, and a 200 HTML page is not a
// delivery receipt for any provider. The summary never quotes upstream text —
// a provider error body can echo the signing secret or the bot token back —
// only the fixed Chinese category plus the bounded numeric business code.
func notifierValidateResponse(channelType string, status int, body []byte) (bool, string) {
	httpOK := status >= 200 && status < 300
	trimmed := bytes.TrimSpace(body)
	var parsed map[string]any
	isJSON := len(trimmed) > 0 && trimmed[0] == '{' && json.Unmarshal(trimmed, &parsed) == nil && parsed != nil
	if !httpOK {
		return false, fmt.Sprintf("通知服务返回 HTTP %d", status)
	}
	switch channelType {
	case "feishu":
		if !isJSON {
			return false, "飞书响应不是 JSON"
		}
		code, hasCode := jsonNumber(parsed["code"])
		if hasCode && code != 0 {
			return false, fmt.Sprintf("飞书返回错误码 %s", formatJSONNumber(code))
		}
		statusCode, hasStatusCode := jsonNumber(parsed["StatusCode"])
		if !hasCode && hasStatusCode && statusCode != 0 {
			return false, fmt.Sprintf("飞书返回错误码 %s", formatJSONNumber(statusCode))
		}
		if !hasCode && !hasStatusCode {
			return false, "飞书响应缺少业务码"
		}
		return true, "已送达"
	case "dingtalk":
		if !isJSON {
			return false, "钉钉响应不是 JSON"
		}
		errcode, hasCode := jsonNumber(parsed["errcode"])
		if !hasCode || errcode != 0 {
			return false, fmt.Sprintf("钉钉返回错误码 %s", formatJSONNumber(errcode))
		}
		return true, "已送达"
	case "telegram":
		if !isJSON {
			return false, "Telegram 响应不是 JSON"
		}
		if okFlag, isBool := parsed["ok"].(bool); !isBool || !okFlag {
			if code, hasCode := jsonNumber(parsed["error_code"]); hasCode {
				return false, fmt.Sprintf("Telegram 返回错误 %s", formatJSONNumber(code))
			}
			return false, fmt.Sprintf("Telegram 返回错误 %d", status)
		}
		return true, "已送达"
	case "bark":
		if !isJSON {
			return false, "Bark 响应不是 JSON"
		}
		code, hasCode := jsonNumber(parsed["code"])
		if !hasCode || code != 200 {
			return false, fmt.Sprintf("Bark 返回错误 %d", status)
		}
		return true, "已送达"
	default:
		return true, "已送达"
	}
}

// notifierSendFailureMessage maps a transport failure to a fixed safe category.
// The raw error text of a failed send carries the full target URL — a Telegram
// token sits in the path, webhook signing secrets in the query — so neither it
// nor any derived string ever reaches the plugin.
func notifierSendFailureMessage(sendErr error) string {
	if sendErr == nil {
		return "通知发送失败"
	}
	var urlErr *url.Error
	if errors.As(sendErr, &urlErr) {
		if urlErr.Timeout() {
			return "通知请求超时"
		}
		var netErr net.Error
		if errors.As(sendErr, &netErr) && netErr.Timeout() {
			return "通知请求超时"
		}
		if strings.Contains(strings.ToLower(urlErr.Error()), "connection refused") {
			return "无法连接到通知服务"
		}
		if strings.Contains(strings.ToLower(urlErr.Error()), "certificate") ||
			strings.Contains(strings.ToLower(urlErr.Error()), "x509") ||
			strings.Contains(strings.ToLower(urlErr.Error()), "tls") {
			return "通知服务 TLS 校验失败"
		}
		if isNoRouteOrForbidden(urlErr) {
			return "无法连接到通知服务"
		}
	}
	return "通知发送失败"
}

// isNoRouteOrForbidden classifies network-unreachable style dial failures that
// carry no secret but deserve a clearer message than the generic fallback.
func isNoRouteOrForbidden(urlErr *url.Error) bool {
	text := strings.ToLower(urlErr.Error())
	for _, marker := range []string{"no route to host", "network is unreachable", "host unreachable", "permission denied", "broken pipe"} {
		if strings.Contains(text, marker) {
			return true
		}
	}
	return false
}

// notifierShortSummary keeps the summary short and redacted: raw bodies never
// reach the plugin, only bounded text the redaction layer already passed. Any
// bot-style path token and URL credential is masked before the clamp.
func notifierShortSummary(summary string) string {
	return notifierShortSummaryForChannel(summary, storedChannelSecret{}, "")
}

var notifierBenignPathSegments = map[string]bool{
	"open-apis": true, "bot": true, "v1": true, "v2": true, "hook": true, "hooks": true,
	"robot": true, "send": true, "sendmessage": true, "push": true, "notify": true,
	"webhook": true, "webhooks": true, "message": true, "messages": true, "api": true,
}

func notifierShortSummaryForChannel(summary string, stored storedChannelSecret, targetURL string) string {
	summary = scrubChannelSecretLiterals(summary, stored, targetURL)
	summary = redactNotifierSecrets(summary)
	summary = strings.TrimSpace(redact.Text(summary))
	runes := []rune(summary)
	if len(runes) > 140 {
		summary = string(runes[:140])
	}
	if summary == "" {
		return "已送达"
	}
	return summary
}

func scrubChannelSecretLiterals(text string, stored storedChannelSecret, targetURL string) string {
	if strings.TrimSpace(text) == "" {
		return text
	}
	seen := map[string]struct{}{}
	add := func(candidate string) {
		c := strings.TrimSpace(candidate)
		// No minimum length: a short signing secret is still a secret, and a
		// 1-3 byte literal echoed by a hostile provider must be scrubbed too.
		if c == "" {
			return
		}
		seen[c] = struct{}{}
	}
	add(stored.URL)
	add(targetURL)
	add(stored.BotToken)
	add(stored.Secret)
	if stored.BotToken != "" {
		add("bot" + stored.BotToken)
		add(url.PathEscape(stored.BotToken))
		add(url.QueryEscape(stored.BotToken))
	}
	if stored.Secret != "" {
		add(url.PathEscape(stored.Secret))
		add(url.QueryEscape(stored.Secret))
	}
	for _, rawURL := range []string{stored.URL, targetURL} {
		parsed, err := url.Parse(strings.TrimSpace(rawURL))
		if err != nil || parsed == nil {
			continue
		}
		if parsed.User != nil {
			if pass, ok := parsed.User.Password(); ok {
				add(pass)
			}
		}
		for _, values := range parsed.Query() {
			for _, value := range values {
				add(value)
			}
		}
		for _, seg := range strings.Split(strings.Trim(parsed.Path, "/"), "/") {
			seg = strings.TrimSpace(seg)
			if seg == "" {
				continue
			}
			if unescaped, err := url.PathUnescape(seg); err == nil && unescaped != "" {
				if stored.Type == "bark" || (len(unescaped) >= 8 && !notifierBenignPathSegments[strings.ToLower(unescaped)]) {
					add(unescaped)
				}
			}
			if stored.Type == "bark" || (len(seg) >= 8 && !notifierBenignPathSegments[strings.ToLower(seg)]) {
				add(seg)
			}
		}
	}
	if len(seen) == 0 {
		return text
	}
	literals := make([]string, 0, len(seen))
	for literal := range seen {
		literals = append(literals, literal)
	}
	sort.Slice(literals, func(i, j int) bool {
		if len(literals[i]) != len(literals[j]) {
			return len(literals[i]) > len(literals[j])
		}
		return literals[i] < literals[j]
	})
	for _, literal := range literals {
		text = strings.ReplaceAll(text, literal, mcpRedactedPlaceholder)
	}
	return text
}

var (
	notifierBotPathTokenRe  = regexp.MustCompile(`/bot[0-9]{6,}:[A-Za-z0-9_-]{10,}`)
	notifierURLCredentialRe = regexp.MustCompile(`(?i)https?://[^\s/@:]+:[^\s/@]+@`)
)

// redactNotifierSecrets masks bot-path tokens and userinfo credentials inside
// provider text before the generic redaction pass runs.
func redactNotifierSecrets(text string) string {
	text = notifierBotPathTokenRe.ReplaceAllString(text, "/bot"+mcpRedactedPlaceholder)
	return notifierURLCredentialRe.ReplaceAllString(text, "https://"+mcpRedactedPlaceholder+"@")
}

func jsonString(value any) string {
	text, _ := value.(string)
	return strings.TrimSpace(text)
}

func jsonNumber(value any) (float64, bool) {
	switch n := value.(type) {
	case float64:
		return n, true
	case int:
		return float64(n), true
	case int64:
		return float64(n), true
	}
	return 0, false
}

func formatJSONNumber(value float64) string {
	if value == float64(int64(value)) {
		return strconv.FormatInt(int64(value), 10)
	}
	return strconv.FormatFloat(value, 'f', -1, 64)
}
