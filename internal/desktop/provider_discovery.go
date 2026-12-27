package desktop

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"slices"
	"sort"
	"strings"
	"time"

	"enhancedkimi/internal/redact"
	"enhancedkimi/internal/registry"
)

const (
	discoverHTTPTimeout   = 15 * time.Second
	discoverMaxPageBytes  = 4 << 20
	discoverMaxPages      = 10
	discoverMaxModels     = 2000
	previewMaxBatchModels = 500
)

type smartPublicModelCatalog interface {
	CatalogStatus(ctx context.Context) registry.SmartCatalogStatus
	RefreshCatalogAll(ctx context.Context) (registry.SmartCatalogStatus, error)
	EnsureCatalogFresh(ctx context.Context)
	ResolveModelMatch(ctx context.Context, providerID, baseURL, protocol, modelID string, upstream *registry.UpstreamModelMeta) *registry.ModelMatchCandidate
	ResolveModelCandidates(ctx context.Context, providerID, baseURL, protocol, modelID string, limit int) []registry.ModelMatchCandidate
}

func (s *NativeService) smartCatalog() smartPublicModelCatalog {
	if s == nil || s.publicModelCatalog == nil {
		return nil
	}
	smart, _ := s.publicModelCatalog.(smartPublicModelCatalog)
	return smart
}

func (s *NativeService) providerCatalogStatus(ctx context.Context, _ map[string]any) (any, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	smart := s.smartCatalog()
	if smart == nil {
		return registry.SmartCatalogStatus{Sources: []registry.CatalogSourceSummary{}}, nil
	}
	smart.EnsureCatalogFresh(ctx)
	return smart.CatalogStatus(ctx), nil
}

func (s *NativeService) providerCatalogRefresh(ctx context.Context, _ map[string]any) (any, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	smart := s.smartCatalog()
	if smart == nil {
		return nil, errors.New("公共模型库服务尚未启用")
	}
	return smart.RefreshCatalogAll(ctx)
}

func (s *NativeService) providerResolveModelPreview(ctx context.Context, input map[string]any) (any, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	providerID := strings.TrimSpace(stringInput(input, "providerId"))
	baseURL := strings.TrimSpace(stringInput(input, "baseUrl"))
	protocol := strings.TrimSpace(stringInput(input, "protocol"))
	if protocol == "" {
		protocol = strings.TrimSpace(stringInput(input, "type"))
	}
	if providerID != "" && !isManagedProvider(providerID) && (baseURL == "" || protocol == "") {
		if cfg, err := s.readConfig(ctx); err == nil {
			if prov, ok := cfg.Providers[providerID]; ok {
				if baseURL == "" {
					baseURL = strings.TrimSpace(prov.BaseURL)
				}
				if protocol == "" {
					protocol = strings.TrimSpace(prov.Type)
				}
			}
		}
	}

	smart := s.smartCatalog()
	var catalogStatus registry.SmartCatalogStatus
	if smart != nil {
		smart.EnsureCatalogFresh(ctx)
		catalogStatus = smart.CatalogStatus(ctx)
	}

	if rawModels, hasBatch := input["models"]; hasBatch && rawModels != nil {
		rawIDs, err := modelEditStrings(rawModels)
		if err != nil {
			return nil, errors.New("models 必须为字符串列表")
		}
		if len(rawIDs) > previewMaxBatchModels {
			rawIDs = rawIDs[:previewMaxBatchModels]
		}
		matches := make(map[string]*registry.ModelMatchCandidate, len(rawIDs))
		seen := make(map[string]bool, len(rawIDs))
		for _, rawID := range rawIDs {
			modelID := strings.TrimSpace(rawID)
			if modelID == "" || seen[modelID] {
				continue
			}
			seen[modelID] = true
			var matched *registry.ModelMatchCandidate
			if smart != nil {
				matched = smart.ResolveModelMatch(ctx, providerID, baseURL, protocol, modelID, nil)
			} else {
				matched = registry.MatchModelHeuristic(modelID)
			}
			if matched != nil {
				matches[modelID] = matched
			}
		}
		return map[string]any{
			"matches":       matches,
			"catalogStatus": catalogStatus,
		}, nil
	}

	modelID := strings.TrimSpace(stringInput(input, "modelId"))
	if modelID == "" {
		modelID = strings.TrimSpace(stringInput(input, "model"))
	}
	if modelID == "" {
		return map[string]any{
			"modelId":       "",
			"match":         nil,
			"candidates":    []registry.ModelMatchCandidate{},
			"catalogStatus": catalogStatus,
		}, nil
	}
	var candidates []registry.ModelMatchCandidate
	if smart != nil {
		candidates = smart.ResolveModelCandidates(ctx, providerID, baseURL, protocol, modelID, 3)
	} else if heur := registry.MatchModelHeuristic(modelID); heur != nil {
		candidates = []registry.ModelMatchCandidate{*heur}
	}
	if candidates == nil {
		candidates = []registry.ModelMatchCandidate{}
	}
	var top *registry.ModelMatchCandidate
	if len(candidates) > 0 {
		copyTop := candidates[0]
		top = &copyTop
	}
	return map[string]any{
		"modelId":       modelID,
		"match":         top,
		"candidates":    candidates,
		"catalogStatus": catalogStatus,
	}, nil
}

type discoveredModelEntry struct {
	ID          string                         `json:"id"`
	DisplayName string                         `json:"displayName"`
	Existing    bool                           `json:"existing"`
	MatchLevel  string                         `json:"matchLevel,omitempty"`
	SourceLabel string                         `json:"sourceLabel,omitempty"`
	Suggestion  registry.ModelSuggestionDetail `json:"suggestion"`
}

type kapProviderDetailPayload struct {
	ID            string            `json:"id"`
	Type          string            `json:"type"`
	BaseURL       string            `json:"base_url"`
	APIKey        string            `json:"api_key"`
	CustomHeaders map[string]string `json:"custom_headers"`
}

func (s *NativeService) readSavedProviderConnection(ctx context.Context, providerID string) (kapProviderDetailPayload, error) {
	if s.kap == nil {
		return kapProviderDetailPayload{}, errors.New("官方服务未连接")
	}
	raw, err := s.kap.Request(ctx, http.MethodGet, "/providers/"+urlPathValue(providerID), nil)
	if err != nil {
		return kapProviderDetailPayload{}, err
	}
	var envelope struct {
		kapProviderDetailPayload
		Provider *kapProviderDetailPayload `json:"provider"`
		Data     *kapProviderDetailPayload `json:"data"`
	}
	if err := json.Unmarshal(raw, &envelope); err != nil {
		return kapProviderDetailPayload{}, errors.New("无法解析供应商连接信息")
	}
	out := envelope.kapProviderDetailPayload
	if envelope.Provider != nil {
		out = mergeProviderDetail(out, *envelope.Provider)
	}
	if envelope.Data != nil {
		out = mergeProviderDetail(out, *envelope.Data)
	}
	return out, nil
}

func mergeProviderDetail(base, extra kapProviderDetailPayload) kapProviderDetailPayload {
	if base.Type == "" {
		base.Type = extra.Type
	}
	if base.BaseURL == "" {
		base.BaseURL = extra.BaseURL
	}
	if base.APIKey == "" {
		base.APIKey = extra.APIKey
	}
	if len(base.CustomHeaders) == 0 && len(extra.CustomHeaders) > 0 {
		base.CustomHeaders = cloneStringMap(extra.CustomHeaders)
	}
	return base
}

func defaultBaseURLForProtocol(protocol string) string {
	switch strings.ToLower(strings.TrimSpace(protocol)) {
	case "openai", "openai_legacy", "openai_responses", "responses":
		return "https://api.openai.com/v1"
	case "anthropic", "anthropic_messages":
		return "https://api.anthropic.com"
	case "gemini", "google", "google_genai":
		return "https://generativelanguage.googleapis.com/v1beta"
	case "kimi", "moonshot", "moonshotai":
		return "https://api.moonshot.cn/v1"
	case "deepseek":
		return "https://api.deepseek.com/v1"
	default:
		return ""
	}
}

func validateDiscoveryBaseURL(raw string) (*url.URL, error) {
	parsed, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || parsed.Hostname() == "" {
		return nil, errors.New("请先填写有效的接口地址（Base URL）")
	}
	if parsed.Scheme != "http" && parsed.Scheme != "https" {
		return nil, errors.New("接口地址仅支持 http 或 https 协议")
	}
	if parsed.User != nil {
		return nil, errors.New("接口地址不能包含内嵌账号密码")
	}
	return parsed, nil
}

func newDiscoveryHTTPClient(hasAuth bool) *http.Client {
	return &http.Client{
		Timeout: discoverHTTPTimeout,
		CheckRedirect: func(req *http.Request, via []*http.Request) error {
			if len(via) >= 5 {
				return errors.New("重定向次数过多")
			}
			if hasAuth && len(via) > 0 && (!strings.EqualFold(req.URL.Host, via[0].URL.Host) || req.URL.Scheme != via[0].URL.Scheme) {
				return errors.New("已阻止跨域名重定向以保护 API Key")
			}
			return nil
		},
	}
}

func canonicalDiscoveryProtocol(protocol string) string {
	switch strings.ToLower(strings.TrimSpace(protocol)) {
	case "openai", "openai_legacy", "openai_responses", "responses":
		return "openai"
	case "anthropic", "anthropic_messages":
		return "anthropic"
	case "gemini", "google", "google_genai":
		return "gemini"
	case "kimi", "moonshot", "moonshotai":
		return "kimi"
	case "deepseek":
		return "deepseek"
	default:
		return strings.ToLower(strings.TrimSpace(protocol))
	}
}

type discoveryConnectionKey struct {
	scheme   string
	host     string
	port     string
	path     string
	rawQuery string
	fragment string
	forceQ   bool
}

func discoveryURLKey(raw string) (discoveryConnectionKey, bool) {
	u, err := validateDiscoveryBaseURL(raw)
	if err != nil || u.Opaque != "" {
		return discoveryConnectionKey{}, false
	}
	port := u.Port()
	if port == "" {
		if u.Scheme == "https" {
			port = "443"
		} else {
			port = "80"
		}
	}
	return discoveryConnectionKey{
		scheme:   strings.ToLower(u.Scheme),
		host:     strings.ToLower(u.Hostname()),
		port:     port,
		path:     strings.TrimRight(u.EscapedPath(), "/"),
		rawQuery: u.RawQuery,
		fragment: u.Fragment,
		forceQ:   u.ForceQuery,
	}, true
}

func effectiveDiscoveryBaseURL(protocol, baseURL string) string {
	if trimmed := strings.TrimSpace(baseURL); trimmed != "" {
		return trimmed
	}
	return defaultBaseURLForProtocol(protocol)
}

func sameDiscoveryBaseURL(left, right string) bool {
	lk, lok := discoveryURLKey(left)
	rk, rok := discoveryURLKey(right)
	return lok && rok && lk == rk
}

func isSameDiscoveryConnection(savedProtocol, savedBaseURL, reqProtocol, reqBaseURL string) bool {
	if canonicalDiscoveryProtocol(savedProtocol) != canonicalDiscoveryProtocol(reqProtocol) {
		return false
	}
	return sameDiscoveryBaseURL(
		effectiveDiscoveryBaseURL(savedProtocol, savedBaseURL),
		effectiveDiscoveryBaseURL(reqProtocol, reqBaseURL),
	)
}

func redactDiscoverySecret(msg, secret string) string {
	trimmed := strings.TrimSpace(secret)
	if trimmed == "" {
		return msg
	}
	msg = strings.ReplaceAll(msg, secret, "[REDACTED]")
	if trimmed != secret {
		msg = strings.ReplaceAll(msg, trimmed, "[REDACTED]")
	}
	if escaped := url.QueryEscape(trimmed); escaped != "" && escaped != trimmed {
		msg = strings.ReplaceAll(msg, escaped, "[REDACTED]")
	}
	if escaped := url.PathEscape(trimmed); escaped != "" && escaped != trimmed {
		msg = strings.ReplaceAll(msg, escaped, "[REDACTED]")
	}
	if len(trimmed) > 7 && strings.EqualFold(trimmed[:7], "Bearer ") {
		if token := strings.TrimSpace(trimmed[7:]); len(token) >= 4 {
			msg = strings.ReplaceAll(msg, token, "[REDACTED]")
			if escaped := url.QueryEscape(token); escaped != "" && escaped != token {
				msg = strings.ReplaceAll(msg, escaped, "[REDACTED]")
			}
		}
	}
	return msg
}

func sanitizeDiscoveryError(err error, apiKey string) string {
	return sanitizeDiscoveryErrorWithSecrets(err, []string{apiKey})
}

func sanitizeDiscoveryErrorWithSecrets(err error, secrets []string, headers ...map[string]string) string {
	if err == nil {
		return ""
	}
	msg := err.Error()
	for _, secret := range secrets {
		msg = redactDiscoverySecret(msg, secret)
	}
	for _, h := range headers {
		for _, v := range h {
			if len(strings.TrimSpace(v)) >= 4 {
				msg = redactDiscoverySecret(msg, v)
			}
		}
	}
	return redact.Text(msg)
}

func (s *NativeService) providerDiscoverModels(ctx context.Context, input map[string]any) (any, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	providerID := strings.TrimSpace(stringInput(input, "providerId"))
	if providerID != "" && isManagedProvider(providerID) {
		return nil, errors.New("Kimi 订阅内置供应商不支持拉取自定义模型")
	}

	reqProtocol := strings.TrimSpace(stringInput(input, "type"))
	if reqProtocol == "" {
		reqProtocol = strings.TrimSpace(stringInput(input, "protocol"))
	}
	reqBaseURL := strings.TrimSpace(stringInput(input, "baseUrl"))
	apiKey := strings.TrimSpace(stringInput(input, "apiKey"))
	customHeaders := map[string]string{}
	if rawHeaders, ok := input["customHeaders"].(map[string]any); ok {
		for k, v := range rawHeaders {
			if s, ok := v.(string); ok && strings.TrimSpace(k) != "" {
				customHeaders[strings.TrimSpace(k)] = s
			}
		}
	}

	protocol := reqProtocol
	baseURL := reqBaseURL
	savedAPIKey := ""
	var savedCustomHeaders map[string]string

	existingSet := map[string]bool{}
	if providerID != "" {
		var savedDetail kapProviderDetailPayload
		hasSavedDetail := false
		if detail, err := s.readSavedProviderConnection(ctx, providerID); err == nil {
			savedDetail = detail
			hasSavedDetail = true
			savedAPIKey = strings.TrimSpace(detail.APIKey)
			if len(detail.CustomHeaders) > 0 {
				savedCustomHeaders = detail.CustomHeaders
			}
		}

		savedProtocol := strings.TrimSpace(savedDetail.Type)
		savedBaseURL := strings.TrimSpace(savedDetail.BaseURL)
		cfgHasMismatch := false
		if cfg, cfgErr := s.readConfig(ctx); cfgErr == nil {
			if prov, ok := cfg.Providers[providerID]; ok {
				cfgProtocol := strings.TrimSpace(prov.Type)
				cfgBaseURL := strings.TrimSpace(prov.BaseURL)
				if savedProtocol == "" {
					savedProtocol = cfgProtocol
				} else if cfgProtocol != "" && canonicalDiscoveryProtocol(savedProtocol) != canonicalDiscoveryProtocol(cfgProtocol) {
					cfgHasMismatch = true
				}
				if savedBaseURL == "" {
					savedBaseURL = cfgBaseURL
				} else if cfgBaseURL != "" && !sameDiscoveryBaseURL(savedBaseURL, cfgBaseURL) {
					cfgHasMismatch = true
				}
			}
			for key, model := range cfg.Models {
				owner, modelID := resolveProviderAndModelID(key, model)
				if owner == providerID && modelID != "" {
					existingSet[modelID] = true
				}
			}
		}

		if protocol == "" {
			protocol = savedProtocol
		}
		if baseURL == "" && (reqProtocol == "" || canonicalDiscoveryProtocol(reqProtocol) == canonicalDiscoveryProtocol(savedProtocol)) {
			baseURL = savedBaseURL
		}

		if hasSavedDetail && !cfgHasMismatch && isSameDiscoveryConnection(savedProtocol, savedBaseURL, protocol, baseURL) {
			if apiKey == "" {
				apiKey = savedAPIKey
			}
			if len(customHeaders) == 0 && len(savedCustomHeaders) > 0 {
				customHeaders = cloneStringMap(savedCustomHeaders)
			}
		}
	}

	if baseURL == "" {
		baseURL = defaultBaseURLForProtocol(protocol)
	}
	parsedBase, err := validateDiscoveryBaseURL(baseURL)
	if err != nil {
		return nil, err
	}

	client := newDiscoveryHTTPClient(apiKey != "" || len(customHeaders) > 0)
	defer client.CloseIdleConnections()

	upstreamModels, truncated, err := fetchUpstreamModels(ctx, client, protocol, parsedBase, apiKey, customHeaders)
	if err != nil {
		return nil, errors.New(sanitizeDiscoveryErrorWithSecrets(err, []string{apiKey, savedAPIKey}, customHeaders, savedCustomHeaders))
	}

	smart := s.smartCatalog()
	var catalogStatus registry.SmartCatalogStatus
	if smart != nil {
		smart.EnsureCatalogFresh(ctx)
		catalogStatus = smart.CatalogStatus(ctx)
	}

	entries := make([]discoveredModelEntry, 0, len(upstreamModels))
	for i := range upstreamModels {
		um := &upstreamModels[i]
		var matched *registry.ModelMatchCandidate
		if smart != nil {
			matched = smart.ResolveModelMatch(ctx, providerID, baseURL, protocol, um.ID, um)
		} else {
			matched = registry.MatchModelHeuristic(um.ID)
		}
		entry := discoveredModelEntry{
			ID:          um.ID,
			DisplayName: strings.TrimSpace(um.DisplayName),
			Existing:    existingSet[um.ID],
		}
		if matched != nil {
			entry.MatchLevel = matched.MatchLevel
			entry.SourceLabel = matched.SourceLabel
			entry.Suggestion = matched.Suggestion
			if entry.DisplayName == "" {
				entry.DisplayName = matched.DisplayName
			}
		}
		if entry.DisplayName == "" {
			entry.DisplayName = um.ID
		}
		entries = append(entries, entry)
	}

	sort.Slice(entries, func(i, j int) bool {
		if entries[i].Existing != entries[j].Existing {
			return entries[i].Existing
		}
		return entries[i].ID < entries[j].ID
	})

	return map[string]any{
		"providerId":    providerID,
		"protocol":      protocol,
		"baseUrl":       baseURL,
		"total":         len(entries),
		"truncated":     truncated,
		"models":        entries,
		"catalogStatus": catalogStatus,
	}, nil
}

func fetchUpstreamModels(ctx context.Context, client *http.Client, protocol string, base *url.URL, apiKey string, customHeaders map[string]string) ([]registry.UpstreamModelMeta, bool, error) {
	proto := strings.ToLower(strings.TrimSpace(protocol))
	switch {
	case strings.Contains(proto, "anthropic"):
		return fetchAnthropicUpstreamModels(ctx, client, base, apiKey, customHeaders)
	case strings.Contains(proto, "gemini") || strings.Contains(proto, "google"):
		return fetchGeminiUpstreamModels(ctx, client, base, apiKey, customHeaders)
	default:
		return fetchOpenAIUpstreamModels(ctx, client, base, apiKey, customHeaders)
	}
}

func formatDiscoveryHTTPError(status int) error {
	switch status {
	case http.StatusUnauthorized, http.StatusForbidden:
		return fmt.Errorf("上游鉴权失败（HTTP %d）：API Key 无效或无权限访问模型列表", status)
	case http.StatusNotFound:
		return errors.New("该接口不支持自动拉取模型列表（HTTP 404），可在下方手动输入模型名获得自动匹配推荐")
	default:
		return fmt.Errorf("上游模型列表接口返回 HTTP %d", status)
	}
}

func doDiscoveryGET(ctx context.Context, client *http.Client, targetURL string, headers map[string]string) ([]byte, int, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, targetURL, nil)
	if err != nil {
		return nil, 0, err
	}
	req.Header.Set("Accept", "application/json")
	for k, v := range headers {
		if strings.TrimSpace(k) != "" && v != "" {
			req.Header.Set(k, v)
		}
	}
	resp, err := client.Do(req)
	if err != nil {
		if errors.Is(err, context.DeadlineExceeded) {
			return nil, 0, errors.New("拉取模型列表超时，请检查接口地址或网络连接")
		}
		return nil, 0, fmt.Errorf("拉取模型列表失败：%w", err)
	}
	defer resp.Body.Close()
	body, err := io.ReadAll(io.LimitReader(resp.Body, discoverMaxPageBytes+1))
	if err != nil {
		return nil, resp.StatusCode, err
	}
	if len(body) > discoverMaxPageBytes {
		return nil, resp.StatusCode, errors.New("上游模型列表响应体积超过限制")
	}
	return body, resp.StatusCode, nil
}

func appendQueryParam(rawURL, key, value string) string {
	u, err := url.Parse(rawURL)
	if err != nil {
		return rawURL
	}
	q := u.Query()
	q.Set(key, value)
	u.RawQuery = q.Encode()
	return u.String()
}

func joinModelsPath(base *url.URL, preferV1 bool) string {
	u := *base
	path := strings.TrimRight(u.Path, "/")
	switch {
	case strings.HasSuffix(path, "/models"):
		u.Path = path
	case preferV1 && !strings.HasSuffix(path, "/v1") && !strings.HasSuffix(path, "/v1beta") && !strings.HasSuffix(path, "/v1alpha"):
		u.Path = path + "/v1/models"
	default:
		u.Path = path + "/models"
	}
	return u.String()
}

func fetchAnthropicUpstreamModels(ctx context.Context, client *http.Client, base *url.URL, apiKey string, customHeaders map[string]string) ([]registry.UpstreamModelMeta, bool, error) {
	headers := cloneStringMap(customHeaders)
	if headers == nil {
		headers = map[string]string{}
	}
	if apiKey != "" {
		headers["x-api-key"] = apiKey
	}
	if headers["anthropic-version"] == "" && headers["Anthropic-Version"] == "" {
		headers["anthropic-version"] = "2023-06-01"
	}
	baseEndpoint := joinModelsPath(base, true)
	seen := map[string]bool{}
	var out []registry.UpstreamModelMeta
	afterID := ""
	truncated := false

	for page := 0; page < discoverMaxPages; page++ {
		target := baseEndpoint
		if afterID != "" {
			target = appendQueryParam(target, "after_id", afterID)
		}
		raw, status, err := doDiscoveryGET(ctx, client, target, headers)
		if err != nil {
			return nil, false, err
		}
		if status != http.StatusOK {
			return nil, false, formatDiscoveryHTTPError(status)
		}
		var payload struct {
			Data    []map[string]any `json:"data"`
			HasMore bool             `json:"has_more"`
			LastID  string           `json:"last_id"`
		}
		if err := json.Unmarshal(raw, &payload); err != nil {
			return nil, false, errors.New("无法解析 Anthropic 模型列表响应")
		}
		for _, item := range payload.Data {
			meta, ok := parseGenericUpstreamModel(item)
			if !ok || seen[meta.ID] {
				continue
			}
			seen[meta.ID] = true
			out = append(out, meta)
			if len(out) >= discoverMaxModels {
				truncated = true
				return out, truncated, nil
			}
		}
		if !payload.HasMore || payload.LastID == "" || payload.LastID == afterID {
			break
		}
		afterID = payload.LastID
		if page == discoverMaxPages-1 {
			truncated = true
		}
	}
	return out, truncated, nil
}

func fetchGeminiUpstreamModels(ctx context.Context, client *http.Client, base *url.URL, apiKey string, customHeaders map[string]string) ([]registry.UpstreamModelMeta, bool, error) {
	headers := cloneStringMap(customHeaders)
	if headers == nil {
		headers = map[string]string{}
	}
	if apiKey != "" {
		headers["x-goog-api-key"] = apiKey
	}
	baseEndpoint := joinModelsPath(base, false)
	seen := map[string]bool{}
	var out []registry.UpstreamModelMeta
	pageToken := ""
	truncated := false

	for page := 0; page < discoverMaxPages; page++ {
		target := baseEndpoint
		if pageToken != "" {
			target = appendQueryParam(target, "pageToken", pageToken)
		}
		raw, status, err := doDiscoveryGET(ctx, client, target, headers)
		if err != nil {
			return nil, false, err
		}
		if status != http.StatusOK {
			return nil, false, formatDiscoveryHTTPError(status)
		}
		var payload struct {
			Models        []map[string]any `json:"models"`
			NextPageToken string           `json:"nextPageToken"`
		}
		if err := json.Unmarshal(raw, &payload); err != nil {
			return nil, false, errors.New("无法解析 Gemini 模型列表响应")
		}
		for _, item := range payload.Models {
			// Skip embedding-only models when supportedGenerationMethods is present and omits generateContent.
			if methods, ok := item["supportedGenerationMethods"].([]any); ok && len(methods) > 0 {
				supportsGen := false
				for _, m := range methods {
					if s, ok := m.(string); ok && strings.Contains(strings.ToLower(s), "generatecontent") {
						supportsGen = true
						break
					}
				}
				if !supportsGen {
					continue
				}
			}
			meta, ok := parseGenericUpstreamModel(item)
			if !ok || seen[meta.ID] {
				continue
			}
			seen[meta.ID] = true
			out = append(out, meta)
			if len(out) >= discoverMaxModels {
				truncated = true
				return out, truncated, nil
			}
		}
		if payload.NextPageToken == "" || payload.NextPageToken == pageToken {
			break
		}
		pageToken = payload.NextPageToken
		if page == discoverMaxPages-1 {
			truncated = true
		}
	}
	return out, truncated, nil
}

func fetchOpenAIUpstreamModels(ctx context.Context, client *http.Client, base *url.URL, apiKey string, customHeaders map[string]string) ([]registry.UpstreamModelMeta, bool, error) {
	headers := cloneStringMap(customHeaders)
	if headers == nil {
		headers = map[string]string{}
	}
	if apiKey != "" && headers["Authorization"] == "" && headers["authorization"] == "" {
		headers["Authorization"] = "Bearer " + apiKey
	}

	target := joinModelsPath(base, false)
	raw, status, err := doDiscoveryGET(ctx, client, target, headers)
	if err != nil {
		return nil, false, err
	}
	if status == http.StatusNotFound {
		fallback := joinModelsPath(base, true)
		if fallback != target {
			raw2, status2, err2 := doDiscoveryGET(ctx, client, fallback, headers)
			if err2 == nil && status2 == http.StatusOK {
				raw, status = raw2, status2
			}
		}
	}
	if status != http.StatusOK {
		return nil, false, formatDiscoveryHTTPError(status)
	}

	var envelope struct {
		Data   []map[string]any `json:"data"`
		Models []map[string]any `json:"models"`
	}
	if err := json.Unmarshal(raw, &envelope); err != nil {
		// Also accept a top-level array of model objects from custom proxies.
		var arr []map[string]any
		if arrErr := json.Unmarshal(raw, &arr); arrErr != nil {
			return nil, false, errors.New("无法解析上游模型列表响应（非标准 JSON 结构）")
		}
		envelope.Data = arr
	}
	items := envelope.Data
	if len(items) == 0 {
		items = envelope.Models
	}
	seen := map[string]bool{}
	out := make([]registry.UpstreamModelMeta, 0, len(items))
	truncated := false
	for _, item := range items {
		meta, ok := parseGenericUpstreamModel(item)
		if !ok || seen[meta.ID] {
			continue
		}
		seen[meta.ID] = true
		out = append(out, meta)
		if len(out) >= discoverMaxModels {
			truncated = true
			break
		}
	}
	return out, truncated, nil
}

func parseGenericUpstreamModel(item map[string]any) (registry.UpstreamModelMeta, bool) {
	if item == nil {
		return registry.UpstreamModelMeta{}, false
	}
	id := strings.TrimSpace(stringInput(item, "id"))
	if id == "" {
		if name := strings.TrimSpace(stringInput(item, "name")); name != "" {
			id = strings.TrimPrefix(name, "models/")
		}
	}
	if id == "" {
		return registry.UpstreamModelMeta{}, false
	}
	id = strings.TrimPrefix(id, "models/")

	meta := registry.UpstreamModelMeta{ID: id}
	if dn := strings.TrimSpace(firstNonEmptyString(item, "display_name", "displayName", "name")); dn != "" && dn != "models/"+id {
		meta.DisplayName = dn
	}

	// Context length
	meta.MaxContextSize = firstPositiveInt64(item, "context_length", "max_context_size", "context_window", "max_input_tokens", "inputTokenLimit", "input_token_limit")
	// Output length
	meta.MaxOutputSize = firstPositiveInt64(item, "max_output_tokens", "max_completion_tokens", "max_output_size", "max_tokens", "outputTokenLimit", "output_token_limit")

	if topProv, ok := item["top_provider"].(map[string]any); ok {
		if meta.MaxContextSize <= 0 {
			meta.MaxContextSize = firstPositiveInt64(topProv, "context_length")
		}
		if meta.MaxOutputSize <= 0 {
			meta.MaxOutputSize = firstPositiveInt64(topProv, "max_completion_tokens", "max_output_tokens")
		}
	}
	if limitObj, ok := item["limit"].(map[string]any); ok {
		if meta.MaxContextSize <= 0 {
			meta.MaxContextSize = firstPositiveInt64(limitObj, "context", "input")
		}
		if meta.MaxOutputSize <= 0 {
			meta.MaxOutputSize = firstPositiveInt64(limitObj, "output")
		}
	}

	// Input modalities (OpenRouter / models.dev / LiteLLM)
	if arch, ok := item["architecture"].(map[string]any); ok {
		applyModalities(&meta, arch["input_modalities"])
	}
	if mods, ok := item["modalities"].(map[string]any); ok {
		applyModalities(&meta, mods["input"])
	}

	// Supported parameters (OpenRouter)
	if params := cleanWireStringList(item["supported_parameters"]); len(params) > 0 {
		hasTools, hasReasoning := false, false
		for _, p := range params {
			switch strings.ToLower(p) {
			case "tools", "tool_choice":
				hasTools = true
			case "reasoning", "include_reasoning":
				hasReasoning = true
			}
		}
		meta.ToolUse = boolPtr(hasTools)
		if hasReasoning && meta.Thinking == "" {
			meta.Thinking = "toggle"
		}
	}

	// Direct boolean / string capabilities (Kimi/Magpie/Anthropic/Ollama/New API)
	switch caps := item["capabilities"].(type) {
	case []any:
		for _, tok := range cleanWireStringList(caps) {
			switch strings.ToLower(tok) {
			case "image_in", "vision":
				meta.ImageIn = boolPtr(true)
			case "video_in", "video":
				meta.VideoIn = boolPtr(true)
			case "tool_use", "tools":
				meta.ToolUse = boolPtr(true)
			case "always_thinking":
				meta.Thinking = "always"
			case "thinking", "reasoning":
				if meta.Thinking == "" {
					meta.Thinking = "toggle"
				}
			}
		}
	case map[string]any:
		if v, ok := firstBool(caps, "image_in", "vision", "image_input"); ok {
			meta.ImageIn = boolPtr(v)
		}
		if v, ok := firstBool(caps, "video_in", "video"); ok {
			meta.VideoIn = boolPtr(v)
		}
		if v, ok := firstBool(caps, "tool_use", "tools", "function_calling"); ok {
			meta.ToolUse = boolPtr(v)
		}
		if v, ok := firstBool(caps, "thinking", "reasoning"); ok && meta.Thinking == "" {
			if v {
				meta.Thinking = "toggle"
			} else {
				meta.Thinking = "none"
			}
		}
	}

	if v, ok := item["thinking"].(bool); ok && meta.Thinking == "" {
		if v {
			meta.Thinking = "toggle"
		} else {
			meta.Thinking = "none"
		}
	}
	if efforts := uniqueWireEfforts(cleanWireStringList(item["support_efforts"])); len(efforts) > 0 {
		meta.SupportEfforts = slices.Clone(efforts)
	}
	if def := strings.TrimSpace(stringInput(item, "default_effort")); def != "" {
		meta.DefaultEffort = def
	}

	return meta, true
}

func applyModalities(meta *registry.UpstreamModelMeta, raw any) {
	list := cleanWireStringList(raw)
	if len(list) == 0 {
		return
	}
	hasImage, hasVideo := false, false
	for _, m := range list {
		switch strings.ToLower(m) {
		case "image":
			hasImage = true
		case "video":
			hasVideo = true
		}
	}
	meta.ImageIn = boolPtr(hasImage)
	meta.VideoIn = boolPtr(hasVideo)
}

func firstNonEmptyString(m map[string]any, keys ...string) string {
	for _, k := range keys {
		if s := strings.TrimSpace(stringInput(m, k)); s != "" {
			return s
		}
	}
	return ""
}

func firstPositiveInt64(m map[string]any, keys ...string) int64 {
	for _, k := range keys {
		if raw, ok := m[k]; ok && raw != nil {
			if n, err := numberValue(raw); err == nil && n > 0 {
				return n
			}
		}
	}
	return 0
}

func firstBool(m map[string]any, keys ...string) (bool, bool) {
	for _, k := range keys {
		if raw, ok := m[k]; ok {
			if flag, isBool := raw.(bool); isBool {
				return flag, true
			}
			if sub, isMap := raw.(map[string]any); isMap {
				if supported, ok := sub["supported"].(bool); ok {
					return supported, true
				}
			}
		}
	}
	return false, false
}
