package desktop

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"os"
	"slices"
	"sort"
	"strconv"
	"strings"

	"enhancedkimi/internal/extbridge"
)

const extBridgeKimiCodeUserAgent = "KimiCLI/1.26.0"

type extBridgeTarget struct {
	ModelKey      string
	ProviderID    string
	UpstreamModel string
	Protocol      string
	BaseURL       string
	Secret        string
	CustomHeaders map[string]string
	Model         modelConfig
	IsManagedKimi bool
}

type offlineTOMLConfig struct {
	Snapshot       configSnapshot
	ProviderSecrets map[string]offlineProviderSecret
}

type offlineProviderSecret struct {
	APIKey    string
	APIKeyEnv string
}

// extBridgeCatalogSnapshot reads Kimi Code's configured providers and models.
// Online: reads via KAP /config and caches non-secret metadata in memory.
// Offline (e.g. Kimi Code Desktop closed while enhanced-kimi resident runs):
// falls back strictly read-only to <KimiHome>/config.toml, never writing it.
func (s *NativeService) extBridgeCatalogSnapshot(ctx context.Context) (configSnapshot, bool, error) {
	if s == nil {
		return configSnapshot{}, false, errors.New("native service unavailable")
	}
	if s.kap != nil {
		if snap, err := s.readConfig(ctx); err == nil && (len(snap.Models) > 0 || len(snap.Providers) > 0) {
			s.extBridgeMu.Lock()
			s.extBridgeCachedCatalog = cloneConfigSnapshot(snap)
			s.extBridgeMu.Unlock()
			return snap, true, nil
		}
	}
	if offline, err := s.readOfflineTOMLConfig(); err == nil && (len(offline.Snapshot.Models) > 0 || len(offline.Snapshot.Providers) > 0) {
		return offline.Snapshot, false, nil
	}
	s.extBridgeMu.Lock()
	cached := cloneConfigSnapshot(s.extBridgeCachedCatalog)
	s.extBridgeMu.Unlock()
	if len(cached.Models) > 0 || len(cached.Providers) > 0 {
		return cached, false, nil
	}
	return configSnapshot{}, false, errors.New("未读取到 Kimi Code 模型配置，请先在 Kimi Code 中配置模型或打开客户端")
}

func cloneConfigSnapshot(in configSnapshot) configSnapshot {
	out := configSnapshot{
		Providers: make(map[string]providerConfig, len(in.Providers)),
		Models:    make(map[string]modelConfig, len(in.Models)),
	}
	for k, v := range in.Providers {
		v.CustomHeaders = cloneStringMap(v.CustomHeaders)
		v.Env = cloneStringMap(v.Env)
		out.Providers[k] = v
	}
	for k, v := range in.Models {
		v.Capabilities = append([]string(nil), v.Capabilities...)
		v.SupportEfforts = append([]string(nil), v.SupportEfforts...)
		v.MaxOutputSize = cloneInt64Ptr(v.MaxOutputSize)
		v.AdaptiveThinking = cloneBoolPtr(v.AdaptiveThinking)
		v.CustomHeaders = cloneStringMap(v.CustomHeaders)
		v.Env = cloneStringMap(v.Env)
		out.Models[k] = v
	}
	return out
}

func (s *NativeService) readOfflineTOMLConfig() (offlineTOMLConfig, error) {
	if s == nil || s.kap == nil {
		return offlineTOMLConfig{}, errors.New("kap home unavailable")
	}
	home := strings.TrimSpace(s.kap.Home())
	if home == "" || home == "." {
		return offlineTOMLConfig{}, errors.New("kap home empty")
	}
	root, err := openSafeKimiHomeRoot(home)
	if err != nil {
		return offlineTOMLConfig{}, err
	}
	defer root.Close()
	raw, err := readSafeConfigTOML(root)
	if err != nil {
		return offlineTOMLConfig{}, err
	}
	doc, err := parseTOMLDocument(string(raw))
	if err != nil {
		return offlineTOMLConfig{}, err
	}
	return parseOfflineTOMLDoc(doc), nil
}

func parseOfflineTOMLDoc(doc map[string]any) offlineTOMLConfig {
	out := offlineTOMLConfig{
		Snapshot: configSnapshot{
			Providers: map[string]providerConfig{},
			Models:    map[string]modelConfig{},
		},
		ProviderSecrets: map[string]offlineProviderSecret{},
	}
	if rawProviders, ok := doc["providers"].(map[string]any); ok {
		for id, raw := range rawProviders {
			tbl, ok := raw.(map[string]any)
			if !ok {
				continue
			}
			prov := providerConfig{
				Type:          tomlStr(tbl, "type"),
				BaseURL:       tomlStr(tbl, "base_url", "baseUrl"),
				DefaultModel:  tomlStr(tbl, "default_model", "defaultModel"),
				CustomHeaders: tomlStrMap(tbl, "custom_headers", "customHeaders"),
				Env:           tomlStrMap(tbl, "env"),
			}
			out.Snapshot.Providers[id] = prov
			out.ProviderSecrets[id] = offlineProviderSecret{
				APIKey:    tomlStr(tbl, "api_key", "apiKey"),
				APIKeyEnv: tomlStr(tbl, "api_key_env", "apiKeyEnv"),
			}
		}
	}
	if rawModels, ok := doc["models"].(map[string]any); ok {
		for key, raw := range rawModels {
			tbl, ok := raw.(map[string]any)
			if !ok {
				continue
			}
			mc := modelConfig{
				Provider:       tomlStr(tbl, "provider"),
				Model:          tomlStr(tbl, "model"),
				DisplayName:    tomlStr(tbl, "display_name", "displayName"),
				MaxContextSize: tomlInt64(tbl, "max_context_size", "maxContextSize"),
				Capabilities:   tomlStrSlice(tbl, "capabilities"),
				SupportEfforts: tomlStrSlice(tbl, "support_efforts", "supportEfforts"),
				DefaultEffort:  tomlStr(tbl, "default_effort", "defaultEffort"),
				OffEffort:      tomlStr(tbl, "off_effort", "offEffort"),
				CustomHeaders:  tomlStrMap(tbl, "custom_headers", "customHeaders"),
				Env:            tomlStrMap(tbl, "env"),
			}
			if maxOut := tomlInt64(tbl, "max_output_size", "maxOutputSize"); maxOut > 0 {
				mc.MaxOutputSize = &maxOut
			}
			if adapt, ok := tomlBool(tbl, "adaptive_thinking", "adaptiveThinking"); ok {
				mc.AdaptiveThinking = &adapt
			}
			out.Snapshot.Models[key] = mc
		}
	}
	return out
}

func tomlStr(m map[string]any, keys ...string) string {
	for _, k := range keys {
		if v, ok := m[k].(string); ok && strings.TrimSpace(v) != "" {
			return strings.TrimSpace(v)
		}
	}
	return ""
}

func tomlInt64(m map[string]any, keys ...string) int64 {
	for _, k := range keys {
		switch v := m[k].(type) {
		case int64:
			return v
		case int:
			return int64(v)
		case float64:
			return int64(v)
		case string:
			if n, err := strconv.ParseInt(strings.TrimSpace(v), 10, 64); err == nil {
				return n
			}
		}
	}
	return 0
}

func tomlBool(m map[string]any, keys ...string) (bool, bool) {
	for _, k := range keys {
		if v, ok := m[k].(bool); ok {
			return v, true
		}
	}
	return false, false
}

func tomlStrSlice(m map[string]any, keys ...string) []string {
	for _, k := range keys {
		arr, ok := m[k].([]any)
		if !ok {
			continue
		}
		out := make([]string, 0, len(arr))
		for _, item := range arr {
			if s, ok := item.(string); ok && strings.TrimSpace(s) != "" {
				out = append(out, strings.TrimSpace(s))
			}
		}
		return out
	}
	return nil
}

func tomlStrMap(m map[string]any, keys ...string) map[string]string {
	for _, k := range keys {
		tbl, ok := m[k].(map[string]any)
		if !ok || len(tbl) == 0 {
			continue
		}
		out := make(map[string]string, len(tbl))
		for mk, mv := range tbl {
			if s, ok := mv.(string); ok {
				out[mk] = s
			}
		}
		if len(out) > 0 {
			return out
		}
	}
	return nil
}

// extBridgeModels converts Kimi Code's configured models into GatewayModels
// exposed under the kcp/ prefix in the Chrome/Edge extension dropdown.
func (s *NativeService) extBridgeModels(ctx context.Context) []extbridge.GatewayModel {
	snap, _, err := s.extBridgeCatalogSnapshot(ctx)
	if err != nil || len(snap.Models) == 0 {
		return []extbridge.GatewayModel{}
	}
	keys := make([]string, 0, len(snap.Models))
	for k := range snap.Models {
		if strings.TrimSpace(k) != "" {
			keys = append(keys, k)
		}
	}
	sort.Strings(keys)

	out := make([]extbridge.GatewayModel, 0, len(keys))
	for _, key := range keys {
		mc := snap.Models[key]
		providerID, modelID := resolveProviderAndModelID(key, mc)
		if providerID == "" || modelID == "" {
			continue
		}
		provCfg := snap.Providers[providerID]
		protocol, protoErr := mapKAPProtocol(provCfg.Type)
		if protoErr != nil {
			continue
		}
		isKimiCode := isManagedProvider(providerID) ||
			strings.Contains(strings.ToLower(provCfg.BaseURL), "api.kimi.com/coding") ||
			strings.Contains(strings.ToLower(provCfg.BaseURL), "api.moonshot.ai/coding")
		providerLabel := providerID
		if isManagedProvider(providerID) {
			providerLabel = "Kimi Code"
		}
		displayName := strings.TrimSpace(mc.DisplayName)
		if displayName == "" {
			displayName = strings.TrimPrefix(modelID, providerID+"/")
		}
		if displayName == "" {
			displayName = key
		}
		ctxWin := int(mc.MaxContextSize)
		if ctxWin <= 0 {
			ctxWin = 131072
		}
		reasoning := slices.Contains(mc.Capabilities, "thinking") ||
			slices.Contains(mc.Capabilities, "always_thinking") ||
			(mc.AdaptiveThinking != nil && *mc.AdaptiveThinking) ||
			len(mc.SupportEfforts) > 0
		out = append(out, extbridge.GatewayModel{
			ID:               key,
			DisplayName:      displayName,
			ProviderLabel:    providerLabel,
			Protocol:         protocol,
			ContextWindow:    ctxWin,
			SupportedEfforts: append([]string(nil), mc.SupportEfforts...),
			DefaultEffort:    strings.TrimSpace(mc.DefaultEffort),
			Reasoning:        reasoning,
			IsKimiCode:       isKimiCode,
		})
	}
	return out
}

func recommendedExtBridgeModelID(models []extbridge.GatewayModel) string {
	for _, m := range models {
		if !m.IsKimiCode && strings.TrimSpace(m.ID) != "" {
			return m.ID
		}
	}
	if len(models) > 0 {
		return models[0].ID
	}
	return ""
}

// extBridgeResolveTarget resolves provider protocol, endpoint, headers, and an
// ephemeral credential for one outbound extension chat request.
func (s *NativeService) extBridgeResolveTarget(ctx context.Context, modelKey string) (extBridgeTarget, error) {
	snap, online, err := s.extBridgeCatalogSnapshot(ctx)
	if err != nil {
		return extBridgeTarget{}, err
	}

	var providerID, upstreamModel string
	var mc modelConfig
	if item, ok := snap.Models[modelKey]; ok {
		owner, target := resolveProviderAndModelID(modelKey, item)
		if owner == "" || target == "" {
			return extBridgeTarget{}, fmt.Errorf("模型 %s 配置不完整", modelKey)
		}
		providerID = owner
		upstreamModel = strings.TrimPrefix(target, owner+"/")
		mc = item
	} else if owner, target := splitModelKey(modelKey); owner != "" {
		item, _, ok := lookupProviderModel(snap.Models, owner, target)
		if !ok {
			return extBridgeTarget{}, fmt.Errorf("未找到模型 %s", modelKey)
		}
		providerID = owner
		upstreamModel = strings.TrimPrefix(firstNonEmpty(item.Model, target), owner+"/")
		mc = item
	} else {
		return extBridgeTarget{}, fmt.Errorf("未找到模型 %s", modelKey)
	}

	provCfg, hasProv := snap.Providers[providerID]
	managed := isManagedProvider(providerID)
	if !hasProv && !managed {
		return extBridgeTarget{}, fmt.Errorf("供应商 %s 不在配置里", providerID)
	}

	protocol, err := mapKAPProtocol(provCfg.Type)
	if err != nil {
		return extBridgeTarget{}, err
	}

	baseURL := strings.TrimSpace(provCfg.BaseURL)
	if managed && baseURL == "" {
		baseURL = managedKimiCodeBaseURL
	}
	if baseURL == "" {
		return extBridgeTarget{}, fmt.Errorf("供应商 %s 未配置接口地址", providerID)
	}

	secret, err := s.extBridgeCredential(ctx, providerID, online)
	if err != nil {
		return extBridgeTarget{}, err
	}

	headers := map[string]string{}
	for _, configured := range []map[string]string{provCfg.CustomHeaders, mc.CustomHeaders} {
		for name, value := range configured {
			headers[http.CanonicalHeaderKey(name)] = value
		}
	}
	if managed {
		if _, hasUA := headers["User-Agent"]; !hasUA {
			headers["User-Agent"] = extBridgeKimiCodeUserAgent
		}
	}

	return extBridgeTarget{
		ModelKey:      modelKey,
		ProviderID:    providerID,
		UpstreamModel: upstreamModel,
		Protocol:      protocol,
		BaseURL:       strings.TrimRight(baseURL, "/"),
		Secret:        secret,
		CustomHeaders: headers,
		Model:         mc,
		IsManagedKimi: managed,
	}, nil
}

// extBridgeCredential resolves one ephemeral credential for a single request.
// Managed Kimi Code uses resolveCodeUsageCredential (automatically following
// multi-account switches) and NEVER touches refresh_token directly.
func (s *NativeService) extBridgeCredential(ctx context.Context, providerID string, kapOnline bool) (string, error) {
	if isManagedProvider(providerID) {
		if cred, ok := s.resolveCodeUsageCredential(ctx); ok && strings.TrimSpace(cred.Secret) != "" {
			return strings.TrimSpace(cred.Secret), nil
		}
		return "", errors.New("未读取到 Kimi Code 登录凭据，请先在 Kimi Code 客户端登录或改选第三方模型")
	}
	if kapOnline && s.quota != nil {
		if secret, err := s.quota.credential(ctx, providerID); err == nil {
			if trimmed := strings.TrimSpace(secret); trimmed != "" {
				return trimmed, nil
			}
		}
	}
	// Read-only fallback to config.toml when KAP is offline or returned empty.
	if offline, err := s.readOfflineTOMLConfig(); err == nil {
		if sec, ok := offline.ProviderSecrets[providerID]; ok {
			if strings.TrimSpace(sec.APIKey) != "" {
				return strings.TrimSpace(sec.APIKey), nil
			}
			if envName := strings.TrimSpace(sec.APIKeyEnv); envName != "" {
				if envVal := strings.TrimSpace(os.Getenv(envName)); envVal != "" {
					return envVal, nil
				}
			}
		}
	}
	return "", nil
}
