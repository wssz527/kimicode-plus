package plugins

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strings"

	"enhancedkimi/internal/credentials"
)

// A plugin cannot read a credential value, and the core never returns one. What
// a plugin needs to build a working settings page is smaller than that: which of
// the credential names it declared exist in the vault, and whether the vault is
// unlocked right now. Everything else stays behind the Go boundary.
//
// `credentials.save` writes one value into the vault on the user's behalf. The
// plaintext travels from the plugin's settings form to this function and into
// the encrypted vault; it is never echoed in a result, an activity row or an
// error message. The plugin can only write a name its manifest declared, so a
// compromised plugin cannot plant a secret another plugin is allowed to use.

// credentialStatus is the whole credential surface a plugin may observe.
type credentialStatus struct {
	Name     string `json:"name"`
	Stored   bool   `json:"stored"`
	Unlocked bool   `json:"unlocked"`
	// Usable means a request with this credential would be able to inject a
	// value now: the vault is unlocked and the entry exists.
	Usable bool `json:"usable"`
}

// reservedPluginCredentialNames are vault names a plugin must never address
// through the generic credential or injection surface. "notifier-channels" is
// delivered only through the dedicated notify.channel.* channel: its JSON
// carries every bot token and webhook URL in plaintext, so a generic read —
// including one against a pre-isolation record that migration has not yet
// moved — must be refused outright.
var reservedPluginCredentialNames = map[string]bool{
	"notifier-channels": true,
}

// isReservedPluginCredentialName reports whether a credential name is reserved
// for a core-managed dedicated channel.
func isReservedPluginCredentialName(name string) bool {
	return reservedPluginCredentialNames[strings.TrimSpace(name)]
}

func reservedCredentialError() error {
	return apiError(http.StatusForbidden, "PLUGIN_CREDENTIAL_RESERVED", "通知渠道凭据由专用通道管理，不允许通过通用网络代理或凭据接口访问")
}

// pluginCredentialNamespace is the vault prefix one plugin's credentials live
// under. The install source is part of the key: a local package that takes an
// official plugin's ID must not inherit the credentials the official copy
// saved, because the ID is what the plugin supplies and the source is what the
// host verified.
func pluginCredentialNamespace(source, pluginID string) (string, bool) {
	switch source {
	case SourceBundled:
		return "plugin/official/" + pluginID + "/", true
	case SourceLocal:
		return "plugin/local/" + pluginID + "/", true
	}
	return "", false
}

// pluginCredentialKey is the vault ref one plugin's credential lives under. The
// separator must satisfy the vault's ref grammar, which allows `/` but not
// `:`, so the namespace can never collide with a bare name.
func pluginCredentialKey(source, pluginID, name string) string {
	prefix, _ := pluginCredentialNamespace(source, pluginID)
	return prefix + name
}

// legacyCredentialKey names the one bare vault ref the official bundled plugin
// may already have written before credentials were namespaced. Every bundled
// manifest was checked: only KCTPluginID ever declared a credential, and only
// the translator one, so only that pair is ever read from the shared space —
// and only while the installed copy is still the verified official one. A
// local package reusing the ID, or a bundled copy whose files no longer match
// the allowlist, never falls back to the shared name.
func (m *Manager) legacyCredentialKey(item entry, name string) (string, bool) {
	if item.manifest.ID == KCTPluginID && name == "translator" &&
		item.source == SourceBundled && m.officialForEntry(item, nil) {
		return name, true
	}
	return "", false
}

// credentialNamespaced reports whether this install may address its own
// credential namespace. The verdict comes from the bytes on disk: a copy whose
// files no longer match what was installed has lost the privilege to read or
// write its namespace, exactly as it has lost every other v2 surface.
func (m *Manager) credentialNamespaced(item entry) bool {
	if _, ok := pluginCredentialNamespace(item.source, item.manifest.ID); !ok {
		return false
	}
	return m.privilegeIntact(item)
}

func (m *Manager) credentialsAction(ctx context.Context, item entry, token string, grants Grants, action string, r *http.Request, params json.RawMessage) (any, error) {
	switch action {
	case "credentials.list":
		return m.listCredentials(ctx, item, grants)
	case "credentials.save":
		return m.saveCredential(ctx, item, token, grants, r, params)
	case "credentials.delete":
		return m.deleteCredential(ctx, item, token, grants, r, params)
	}
	return nil, apiError(http.StatusBadRequest, "PLUGIN_ACTION_UNKNOWN", "未知的凭据动作")
}

func (m *Manager) listCredentials(ctx context.Context, item entry, grants Grants) (any, error) {
	id := item.manifest.ID
	names := grants.Credentials()
	if len(names) == 0 {
		return nil, capabilityDenied("credentials.list", capCredentialPre+"<name>")
	}
	vault := m.vaultValue()
	unlocked := vault != nil && vault.Unlocked()
	out := make([]credentialStatus, 0, len(names))
	namespaced := m.credentialNamespaced(item)
	for _, name := range names {
		status := credentialStatus{Name: name, Unlocked: unlocked}
		if vault != nil && namespaced {
			stored, err := vault.Exists(ctx, pluginCredentialKey(item.source, id, name))
			if err != nil {
				return nil, apiError(http.StatusInternalServerError, "PLUGIN_CREDENTIAL_UNAVAILABLE", "无法读取凭据状态")
			}
			if !stored {
				if legacy, ok := m.legacyCredentialKey(item, name); ok {
					stored, err = vault.Exists(ctx, legacy)
					if err != nil {
						return nil, apiError(http.StatusInternalServerError, "PLUGIN_CREDENTIAL_UNAVAILABLE", "无法读取凭据状态")
					}
				}
			}
			status.Stored = stored
		}
		status.Usable = status.Stored && unlocked
		out = append(out, status)
	}
	return map[string]any{"items": out, "unlocked": unlocked}, nil
}

func (m *Manager) saveCredential(ctx context.Context, item entry, token string, grants Grants, r *http.Request, params json.RawMessage) (any, error) {
	id := item.manifest.ID
	var input struct {
		Name  string `json:"name"`
		Value string `json:"value"`
	}
	if err := decodeInto(ctx, r, params, &input); err != nil {
		return nil, err
	}
	name := strings.TrimSpace(input.Name)
	if name == "" {
		return nil, apiError(http.StatusBadRequest, "PLUGIN_CREDENTIAL_NAME", "缺少凭据名")
	}
	if isReservedPluginCredentialName(name) {
		return nil, reservedCredentialError()
	}
	if err := grants.AuthorizeCredential("credentials.save", name); err != nil {
		return nil, err
	}
	value := []byte(input.Value)
	if len(value) == 0 {
		return nil, apiError(http.StatusBadRequest, "PLUGIN_CREDENTIAL_VALUE", "凭据值不能为空")
	}
	if len(value) > 32768 {
		return nil, apiError(http.StatusRequestEntityTooLarge, "PLUGIN_CREDENTIAL_VALUE", "凭据值超过 32KiB")
	}
	m.dataMu.RLock()
	defer m.dataMu.RUnlock()
	if err := m.ensureActiveWrite(id, token, item.source, item.installDigest); err != nil {
		return nil, err
	}
	// The namespace the value lands in is chosen from what the files on disk can
	// prove, so a modified copy of an official plugin cannot write where the
	// official copy reads.
	if err := m.verifyPrivilege(item); err != nil {
		return nil, err
	}
	vault := m.vaultValue()
	if vault == nil {
		return nil, apiError(http.StatusServiceUnavailable, "PLUGIN_CREDENTIAL_UNAVAILABLE", "凭据库不可用")
	}
	key := pluginCredentialKey(item.source, id, name)
	var legacyRefs []string
	if legacy, ok := m.legacyCredentialKey(item, name); ok {
		legacyRefs = append(legacyRefs, legacy)
	}
	if err := vault.PutAndDelete(ctx, key, value, legacyRefs...); err != nil {
		if errors.Is(err, credentials.ErrLocked) {
			return nil, apiError(http.StatusLocked, "PLUGIN_CREDENTIAL_LOCKED", "凭据库已锁定，请先在凭据页解锁")
		}
		return nil, apiError(http.StatusInternalServerError, "PLUGIN_CREDENTIAL_WRITE", "无法写入凭据库")
	}
	_ = recordActivity(ctx, m.db, id, ActivityCredential, "插件保存了凭据 "+name, m.now())
	// The answer deliberately carries no value and no length: the settings page
	// only needs to know the entry is there now.
	return map[string]any{"saved": true, "name": name}, nil
}

// deleteCredential removes a value the plugin itself saved. A missing entry is
// not an error: the settings page asks for removal because its user wants the
// reference gone, and it already is. The legacy bare copy is removed with the
// namespaced one in one transaction so a later read cannot resurrect what the
// user deleted.
func (m *Manager) deleteCredential(ctx context.Context, item entry, token string, grants Grants, r *http.Request, params json.RawMessage) (any, error) {
	id := item.manifest.ID
	var input struct {
		Name string `json:"name"`
	}
	if err := decodeInto(ctx, r, params, &input); err != nil {
		return nil, err
	}
	name := strings.TrimSpace(input.Name)
	if name == "" {
		return nil, apiError(http.StatusBadRequest, "PLUGIN_CREDENTIAL_NAME", "缺少凭据名")
	}
	if isReservedPluginCredentialName(name) {
		return nil, reservedCredentialError()
	}
	if err := grants.AuthorizeCredential("credentials.delete", name); err != nil {
		return nil, err
	}
	m.dataMu.RLock()
	defer m.dataMu.RUnlock()
	if err := m.ensureActiveWrite(id, token, item.source, item.installDigest); err != nil {
		return nil, err
	}
	if err := m.verifyPrivilege(item); err != nil {
		return nil, err
	}
	vault := m.vaultValue()
	if vault == nil {
		return nil, apiError(http.StatusServiceUnavailable, "PLUGIN_CREDENTIAL_UNAVAILABLE", "凭据库不可用")
	}
	refs := []string{pluginCredentialKey(item.source, id, name)}
	if legacy, ok := m.legacyCredentialKey(item, name); ok {
		refs = append(refs, legacy)
	}
	if err := vault.DeleteMany(ctx, refs...); err != nil {
		if errors.Is(err, credentials.ErrLocked) {
			return nil, apiError(http.StatusLocked, "PLUGIN_CREDENTIAL_LOCKED", "凭据库已锁定，请先在凭据页解锁")
		}
		return nil, apiError(http.StatusInternalServerError, "PLUGIN_CREDENTIAL_DELETE", "无法删除凭据")
	}
	_ = recordActivity(ctx, m.db, id, ActivityCredential, "插件删除了凭据 "+name, m.now())
	return map[string]any{"deleted": true, "name": name}, nil
}

// clearPluginCredentials removes every vault entry the plugin's namespace can
// reach, plus the one bare ref a bundled KCT install may still hold from before
// credentials were namespaced and the dedicated notifier-channel map. Ownership
// comes from the established install source rather than live file verification
// so uninstalling a damaged official copy still clears its legacy secret while
// a local package with the same ID never touches it.
func (m *Manager) clearPluginCredentials(ctx context.Context, item entry) error {
	vault := m.vaultValue()
	if vault == nil {
		return nil
	}
	prefix, ok := pluginCredentialNamespace(item.source, item.manifest.ID)
	if !ok {
		return fmt.Errorf("插件来源 %s 没有可清理的凭据命名空间", item.source)
	}
	refs, err := vault.ListWithPrefix(ctx, prefix)
	if err != nil {
		return err
	}
	if item.source == SourceBundled && item.manifest.ID == KCTPluginID {
		exists, err := vault.Exists(ctx, "translator")
		if err != nil {
			return err
		}
		if exists {
			refs = append(refs, "translator")
		}
	}
	// The dedicated notifier-channel namespace does not share the plugin/
	// prefix, so it must be cleared explicitly: a channel map that outlived the
	// uninstall would resurface when the same source+ID reinstalls.
	channelExists, err := vault.Exists(ctx, notifierChannelKey(item))
	if err != nil {
		return err
	}
	if channelExists {
		refs = append(refs, notifierChannelKey(item))
	}
	return vault.DeleteMany(ctx, refs...)
}

func (m *Manager) vaultValue() *credentials.Vault {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.vault
}
