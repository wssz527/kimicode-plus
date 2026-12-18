package registry

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"slices"
	"sort"
	"strings"
	"sync"
	"time"
)

const (
	OpenRouterCatalogURL        = "https://openrouter.ai/api/v1/models"
	DefaultCatalogFreshTTL      = 12 * time.Hour
	catalogRefreshRetryCooldown = 5 * time.Minute
	openRouterSourceID          = "openrouter"
)

type CatalogSourceSummary struct {
	ID          string `json:"id"`
	RetrievedAt string `json:"retrievedAt,omitempty"`
	CheckedAt   string `json:"checkedAt,omitempty"`
	ModelCount  int    `json:"modelCount"`
	State       string `json:"state"` // "ready", "empty", "error"
	LastError   string `json:"lastError,omitempty"`
}

type SmartCatalogStatus struct {
	RetrievedAt string                 `json:"retrievedAt,omitempty"`
	CheckedAt   string                 `json:"checkedAt,omitempty"`
	ModelCount  int                    `json:"modelCount"`
	Stale       bool                   `json:"stale"`
	Refreshing  bool                   `json:"refreshing"`
	LastError   string                 `json:"lastError,omitempty"`
	Sources     []CatalogSourceSummary `json:"sources"`
}

type UpstreamModelMeta struct {
	ID               string
	DisplayName      string
	MaxContextSize   int64
	MaxOutputSize    int64
	ImageIn          *bool
	VideoIn          *bool
	ToolUse          *bool
	Thinking         string // "", "none", "toggle", "always"
	AdaptiveThinking *bool
	SupportEfforts   []string
	DefaultEffort    string
}

type ModelSuggestionDetail struct {
	ImageIn          *bool    `json:"image_in,omitempty"`
	VideoIn          *bool    `json:"video_in,omitempty"`
	ToolUse          *bool    `json:"tool_use,omitempty"`
	Thinking         string   `json:"thinking,omitempty"`
	AdaptiveThinking *bool    `json:"adaptive_thinking,omitempty"`
	SupportEfforts   []string `json:"support_efforts,omitempty"`
	DefaultEffort    string   `json:"default_effort,omitempty"`
	MaxContextSize   int64    `json:"max_context_size,omitempty"`
	MaxOutputSize    int64    `json:"max_output_size,omitempty"`
}

type ModelMatchCandidate struct {
	CanonicalID string                `json:"canonicalId"`
	DisplayName string                `json:"displayName"`
	Vendor      string                `json:"vendor,omitempty"`
	MatchLevel  string                `json:"matchLevel"`  // "L1_upstream", "L2_official_exact", "L3_name_match", "L4_family_heuristic"
	SourceLabel string                `json:"sourceLabel"` // "厂商直出", "官方精确", "按名称匹配", "规则推测"
	Confidence  float64               `json:"confidence"`
	Suggestion  ModelSuggestionDetail `json:"suggestion"`
}

type openRouterCatalogResponse struct {
	Data []openRouterModel `json:"data"`
}

type openRouterModel struct {
	ID            string `json:"id"`
	CanonicalSlug string `json:"canonical_slug"`
	Name          string `json:"name"`
	ContextLength int64  `json:"context_length"`
	Architecture  struct {
		InputModalities  []string `json:"input_modalities"`
		OutputModalities []string `json:"output_modalities"`
	} `json:"architecture"`
	TopProvider struct {
		ContextLength       int64 `json:"context_length"`
		MaxCompletionTokens int64 `json:"max_completion_tokens"`
	} `json:"top_provider"`
	SupportedParameters []string `json:"supported_parameters"`
}

type cachedSourceRow struct {
	SourceID     string
	SourceURL    string
	Raw          []byte
	RetrievedAt  string
	CheckedAt    string
	ETag         string
	LastModified string
	SHA256       string
	ModelCount   int
	LastError    string
}

type indexedCatalogModel struct {
	Source      string // "models.dev" or "openrouter"
	Vendor      string
	RawID       string
	CanonicalID string
	DisplayName string
	PrimaryKey  string
	RelaxedKey  string
	Authority   int
	Suggestion  ModelSuggestionDetail
}

type smartCatalogIndex struct {
	modelsDevSHA    string
	openRouterSHA   string
	modelsDevCount  int
	openRouterCount int
	byVendorExact   map[string]map[string]*indexedCatalogModel
	byVendorNorm    map[string]map[string]*indexedCatalogModel
	byPrimary       map[string][]*indexedCatalogModel
	byRelaxed       map[string][]*indexedCatalogModel
	canonicalList   []*indexedCatalogModel
	vendorByURL     map[string]string
}

func catalogSourceHTTPClient(allowedHost string) *http.Client {
	allowedHost = strings.ToLower(strings.TrimSpace(allowedHost))
	transport := &http.Transport{
		TLSHandshakeTimeout:   5 * time.Second,
		ResponseHeaderTimeout: 10 * time.Second,
		MaxIdleConns:          2,
		IdleConnTimeout:       15 * time.Second,
	}
	transport.DialContext = catalogDialContext(allowedHost)
	return &http.Client{
		Timeout:   15 * time.Second,
		Transport: transport,
		CheckRedirect: func(*http.Request, []*http.Request) error {
			return fmt.Errorf("catalog redirects denied")
		},
	}
}

func (s *Service) cachedCatalogSource(ctx context.Context, sourceID string) (cachedSourceRow, error) {
	row := cachedSourceRow{SourceID: sourceID}
	err := s.db.QueryRowContext(ctx,
		`SELECT source_url, raw, retrieved_at, checked_at, etag, last_modified, sha256, model_count, last_error FROM registry_catalog_sources WHERE source_id=?`,
		sourceID,
	).Scan(&row.SourceURL, &row.Raw, &row.RetrievedAt, &row.CheckedAt, &row.ETag, &row.LastModified, &row.SHA256, &row.ModelCount, &row.LastError)
	if err == sql.ErrNoRows {
		return row, nil
	}
	return row, err
}

func (s *Service) refreshOpenRouterCatalog(ctx context.Context, client *http.Client, sourceURL string) (summary CatalogSourceSummary, resultErr error) {
	s.catalogMu.Lock()
	defer s.catalogMu.Unlock()

	cached, err := s.cachedCatalogSource(ctx, openRouterSourceID)
	if err != nil {
		return CatalogSourceSummary{ID: openRouterSourceID, State: "error", LastError: err.Error()}, err
	}
	checked := s.now().UTC().Format(time.RFC3339Nano)
	defer func() {
		if resultErr != nil {
			recordCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), time.Second)
			defer cancel()
			errMsg := "REFRESH_FAILED_OLD_SNAPSHOT_RETAINED"
			if len(cached.Raw) > 0 {
				_, _ = s.db.ExecContext(recordCtx, `UPDATE registry_catalog_sources SET checked_at=?, last_error=? WHERE source_id=?`, checked, errMsg, openRouterSourceID)
				summary = CatalogSourceSummary{
					ID:          openRouterSourceID,
					RetrievedAt: cached.RetrievedAt,
					CheckedAt:   checked,
					ModelCount:  cached.ModelCount,
					State:       "ready",
					LastError:   errMsg,
				}
			} else {
				_, _ = s.db.ExecContext(recordCtx,
					`INSERT INTO registry_catalog_sources(source_id,source_url,raw,retrieved_at,checked_at,etag,last_modified,sha256,model_count,last_error) VALUES(?,?,x'','',?,'','','',0,?) ON CONFLICT(source_id) DO UPDATE SET checked_at=excluded.checked_at,last_error=excluded.last_error`,
					openRouterSourceID, sourceURL, checked, errMsg,
				)
				summary = CatalogSourceSummary{
					ID:        openRouterSourceID,
					CheckedAt: checked,
					State:     "error",
					LastError: errMsg,
				}
			}
		}
	}()

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, sourceURL, nil)
	if err != nil {
		return summary, err
	}
	req.Header.Set("Accept", "application/json")
	req.Header.Set("User-Agent", "KimiCodePlus/0.2 (public metadata only)")
	if cached.ETag != "" {
		req.Header.Set("If-None-Match", cached.ETag)
	}
	if cached.LastModified != "" {
		req.Header.Set("If-Modified-Since", cached.LastModified)
	}
	resp, err := client.Do(req)
	if err != nil {
		return summary, fmt.Errorf("openrouter catalog fetch failed: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode == http.StatusNotModified && len(cached.Raw) > 0 {
		if _, err := s.db.ExecContext(ctx, `UPDATE registry_catalog_sources SET checked_at=?, last_error='' WHERE source_id=?`, checked, openRouterSourceID); err != nil {
			return summary, err
		}
		return CatalogSourceSummary{
			ID:          openRouterSourceID,
			RetrievedAt: cached.RetrievedAt,
			CheckedAt:   checked,
			ModelCount:  cached.ModelCount,
			State:       "ready",
		}, nil
	}
	if resp.StatusCode != http.StatusOK {
		return summary, fmt.Errorf("openrouter catalog HTTP %d", resp.StatusCode)
	}
	raw, err := io.ReadAll(io.LimitReader(resp.Body, catalogLimit+1))
	if err != nil {
		return summary, err
	}
	if len(raw) > catalogLimit {
		return summary, fmt.Errorf("openrouter catalog exceeds size limit")
	}
	var parsed openRouterCatalogResponse
	if err := json.Unmarshal(raw, &parsed); err != nil || len(parsed.Data) == 0 {
		return summary, fmt.Errorf("openrouter catalog invalid or empty")
	}
	validCount := 0
	for _, item := range parsed.Data {
		if strings.TrimSpace(item.ID) != "" {
			validCount++
		}
	}
	if validCount == 0 {
		return summary, fmt.Errorf("openrouter catalog contains no models")
	}
	sum := sha256.Sum256(raw)
	shaHex := hex.EncodeToString(sum[:])
	_, err = s.db.ExecContext(ctx,
		`INSERT INTO registry_catalog_sources(source_id,source_url,raw,retrieved_at,checked_at,etag,last_modified,sha256,model_count,last_error)
		 VALUES(?,?,?,?,?,?,?,?,?,'')
		 ON CONFLICT(source_id) DO UPDATE SET source_url=excluded.source_url,raw=excluded.raw,retrieved_at=excluded.retrieved_at,checked_at=excluded.checked_at,etag=excluded.etag,last_modified=excluded.last_modified,sha256=excluded.sha256,model_count=excluded.model_count,last_error=''`,
		openRouterSourceID, sourceURL, raw, checked, checked, resp.Header.Get("ETag"), resp.Header.Get("Last-Modified"), shaHex, validCount,
	)
	if err != nil {
		return summary, err
	}
	s.invalidateSmartIndex()
	return CatalogSourceSummary{
		ID:          openRouterSourceID,
		RetrievedAt: checked,
		CheckedAt:   checked,
		ModelCount:  validCount,
		State:       "ready",
	}, nil
}

func (s *Service) invalidateSmartIndex() {
	s.smartMu.Lock()
	s.smartIdx = nil
	s.smartMu.Unlock()
}

func (s *Service) CatalogStatus(ctx context.Context) SmartCatalogStatus {
	if ctx == nil {
		ctx = context.Background()
	}
	status := SmartCatalogStatus{
		Sources: make([]CatalogSourceSummary, 0, 2),
	}

	var newestRetrieved, newestChecked time.Time
	var newestRetrievedStr, newestCheckedStr string
	considerTime := func(raw string, cur *time.Time, curStr *string) {
		if raw == "" {
			return
		}
		if parsed, err := time.Parse(time.RFC3339Nano, raw); err == nil {
			if cur.IsZero() || parsed.After(*cur) {
				*cur = parsed
				*curStr = raw
			}
		} else if *curStr == "" {
			*curStr = raw
		}
	}

	mdSum := CatalogSourceSummary{ID: "models.dev", State: "empty"}
	if cached, err := s.cachedCatalog(ctx); err == nil {
		mdSum.RetrievedAt = cached.status.RetrievedAt
		mdSum.CheckedAt = cached.status.CheckedAt
		mdSum.LastError = cached.status.LastError
		for _, p := range cached.status.Providers {
			mdSum.ModelCount += p.Models
		}
		if len(cached.raw) > 0 {
			mdSum.State = "ready"
		} else if mdSum.LastError != "" {
			mdSum.State = "error"
		}
		considerTime(mdSum.RetrievedAt, &newestRetrieved, &newestRetrievedStr)
		considerTime(mdSum.CheckedAt, &newestChecked, &newestCheckedStr)
	}
	status.Sources = append(status.Sources, mdSum)

	orSum := CatalogSourceSummary{ID: openRouterSourceID, State: "empty"}
	if row, err := s.cachedCatalogSource(ctx, openRouterSourceID); err == nil {
		orSum.RetrievedAt = row.RetrievedAt
		orSum.CheckedAt = row.CheckedAt
		orSum.ModelCount = row.ModelCount
		orSum.LastError = row.LastError
		if len(row.Raw) > 0 {
			orSum.State = "ready"
		} else if orSum.LastError != "" {
			orSum.State = "error"
		}
		considerTime(orSum.RetrievedAt, &newestRetrieved, &newestRetrievedStr)
		considerTime(orSum.CheckedAt, &newestChecked, &newestCheckedStr)
	}
	status.Sources = append(status.Sources, orSum)

	idx := s.loadSmartCatalogIndex(ctx)
	if idx != nil && len(idx.canonicalList) > 0 {
		status.ModelCount = len(idx.canonicalList)
	} else {
		status.ModelCount = max(mdSum.ModelCount, orSum.ModelCount)
	}
	status.RetrievedAt = newestRetrievedStr
	status.CheckedAt = newestCheckedStr

	now := s.now().UTC()
	if newestChecked.IsZero() || (mdSum.State != "ready" && orSum.State != "ready") {
		status.Stale = true
	} else if now.Sub(newestChecked) > DefaultCatalogFreshTTL {
		status.Stale = true
	}

	s.refreshMu.Lock()
	status.Refreshing = s.refreshing
	if s.lastRefreshError != "" && status.LastError == "" {
		status.LastError = s.lastRefreshError
	}
	s.refreshMu.Unlock()
	if status.LastError == "" {
		if mdSum.LastError != "" && orSum.LastError != "" {
			status.LastError = mdSum.LastError
		}
	}
	return status
}

func (s *Service) RefreshCatalogAll(ctx context.Context) (SmartCatalogStatus, error) {
	if s.refreshAllHook != nil {
		return s.refreshAllHook(ctx)
	}
	mdClient := catalogHTTPClient()
	defer mdClient.CloseIdleConnections()
	orClient := catalogSourceHTTPClient("openrouter.ai")
	defer orClient.CloseIdleConnections()
	return s.refreshAllWithClients(ctx, mdClient, PublicCatalogURL, orClient, OpenRouterCatalogURL)
}

func (s *Service) refreshAllWithClients(ctx context.Context, mdClient *http.Client, mdURL string, orClient *http.Client, orURL string) (SmartCatalogStatus, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	var wg sync.WaitGroup
	var mdErr, orErr error

	wg.Add(2)
	go func() {
		defer wg.Done()
		_, mdErr = s.refreshCatalog(ctx, mdClient, mdURL)
	}()
	go func() {
		defer wg.Done()
		_, orErr = s.refreshOpenRouterCatalog(ctx, orClient, orURL)
	}()
	wg.Wait()

	s.invalidateSmartIndex()

	s.refreshMu.Lock()
	if mdErr != nil && orErr != nil {
		s.lastRefreshError = fmt.Sprintf("models.dev: %v; openrouter: %v", mdErr, orErr)
	} else {
		s.lastRefreshError = ""
	}
	s.refreshMu.Unlock()

	status := s.CatalogStatus(ctx)
	if mdErr != nil && orErr != nil {
		return status, fmt.Errorf("公共模型库更新失败（models.dev: %v; openrouter: %v）", mdErr, orErr)
	}
	return status, nil
}

func (s *Service) EnsureCatalogFresh(ctx context.Context) {
	status := s.CatalogStatus(ctx)
	if !status.Stale {
		return
	}
	now := s.now().UTC()
	s.refreshMu.Lock()
	if s.refreshing || (!s.lastRefreshAttempt.IsZero() && now.Sub(s.lastRefreshAttempt) < catalogRefreshRetryCooldown) {
		s.refreshMu.Unlock()
		return
	}
	s.refreshing = true
	s.lastRefreshAttempt = now
	s.refreshMu.Unlock()

	go func() {
		bgCtx, cancel := context.WithTimeout(context.Background(), 25*time.Second)
		defer cancel()
		defer func() {
			s.refreshMu.Lock()
			s.refreshing = false
			s.refreshMu.Unlock()
		}()
		_, _ = s.RefreshCatalogAll(bgCtx)
	}()
}

// --- Normalization & Vendor Authority ---

var officialHostVendors = map[string]string{
	"api.openai.com":                    "openai",
	"api.anthropic.com":                 "anthropic",
	"generativelanguage.googleapis.com": "google",
	"api.deepseek.com":                  "deepseek",
	"api.moonshot.cn":                   "moonshotai",
	"api.moonshot.ai":                   "moonshotai",
	"api.kimi.com":                      "moonshotai",
	"open.bigmodel.cn":                  "zhipuai",
	"api.z.ai":                          "zhipuai",
	"api.minimaxi.com":                  "minimax",
	"api.minimax.io":                    "minimax",
	"api.minimax.chat":                  "minimax",
	"dashscope.aliyuncs.com":            "alibaba",
	"dashscope-intl.aliyuncs.com":       "alibaba",
	"api.x.ai":                          "xai",
	"openrouter.ai":                     "openrouter",
	"api.groq.com":                      "groq",
	"api.mistral.ai":                    "mistral",
	"api.siliconflow.cn":                "siliconflow",
	"api.siliconflow.com":               "siliconflow",
	"ark.cn-beijing.volces.com":         "volcengine",
	"ark.ap-southeast.bytepluses.com":   "volcengine",
	"api.together.xyz":                  "togetherai",
	"api.fireworks.ai":                  "fireworks-ai",
	"api.perplexity.ai":                 "perplexity",
	"api.cohere.com":                    "cohere",
	"api.cohere.ai":                     "cohere",
}

var vendorAliasMap = map[string]string{
	"openai":         "openai",
	"anthropic":      "anthropic",
	"claude":         "anthropic",
	"google":         "google",
	"gemini":         "google",
	"deepseek":       "deepseek",
	"deepseek-ai":    "deepseek",
	"moonshot":       "moonshotai",
	"moonshotai":     "moonshotai",
	"moonshotai-cn":  "moonshotai",
	"kimi":           "moonshotai",
	"zhipu":          "zhipuai",
	"zhipuai":        "zhipuai",
	"z-ai":           "zhipuai",
	"zai":            "zhipuai",
	"bigmodel":       "zhipuai",
	"minimax":        "minimax",
	"minimaxi":       "minimax",
	"alibaba":        "alibaba",
	"alibaba-cn":     "alibaba",
	"qwen":           "alibaba",
	"dashscope":      "alibaba",
	"xai":            "xai",
	"x-ai":           "xai",
	"openrouter":     "openrouter",
	"groq":           "groq",
	"mistral":        "mistral",
	"mistralai":      "mistral",
	"meta-llama":     "meta",
	"meta":           "meta",
	"cohere":         "cohere",
	"perplexity":     "perplexity",
	"siliconflow":    "siliconflow",
	"volcengine":     "volcengine",
	"bytedance":      "volcengine",
	"bytedance-seed": "volcengine",
	"togetherai":     "togetherai",
	"fireworks-ai":   "fireworks-ai",
}

func canonicalVendor(raw string) string {
	key := strings.ToLower(strings.TrimSpace(raw))
	if mapped, ok := vendorAliasMap[key]; ok {
		return mapped
	}
	return key
}

func vendorAuthorityScore(vendor, source string) int {
	v := canonicalVendor(vendor)
	base := 10
	switch v {
	case "anthropic", "openai", "google", "deepseek", "moonshotai", "zhipuai", "minimax", "alibaba", "xai", "mistral", "cohere", "perplexity", "meta":
		base = 100
	case "openrouter":
		base = 60
	case "volcengine", "groq", "togetherai", "fireworks-ai", "siliconflow":
		base = 40
	}
	if source == "models.dev" {
		base += 5
	}
	return base
}

func normalizeBaseURLForVendor(raw string) (host string, normalized string) {
	u, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || u.Hostname() == "" {
		return "", ""
	}
	host = strings.ToLower(u.Hostname())
	path := strings.TrimRight(strings.ToLower(u.Path), "/")
	for _, suffix := range []string{
		"/compatible-mode/v1",
		"/api/coding/paas/v4",
		"/api/paas/v4",
		"/openai/v1",
		"/v1beta",
		"/v1alpha",
		"/anthropic",
		"/openai",
		"/v1",
	} {
		if strings.HasSuffix(path, suffix) {
			path = strings.TrimRight(strings.TrimSuffix(path, suffix), "/")
			break
		}
	}
	return host, host + path
}

func ResolveVendorKey(providerID, baseURL, protocol string, endpointVendors map[string]string) string {
	if host, norm := normalizeBaseURLForVendor(baseURL); host != "" {
		if vendor, ok := officialHostVendors[host]; ok {
			return vendor
		}
		if endpointVendors != nil {
			if vendor, ok := endpointVendors[norm]; ok {
				return vendor
			}
			if vendor, ok := endpointVendors[host]; ok {
				return vendor
			}
		}
		// Local or custom relay domain: do not force a vendor from providerID.
		return ""
	}
	if pid := canonicalVendor(providerID); pid != "" {
		switch pid {
		case "openai", "anthropic", "google", "deepseek", "moonshotai", "zhipuai", "minimax", "alibaba", "xai", "openrouter", "groq", "mistral", "cohere", "perplexity":
			return pid
		}
	}
	return ""
}

var gatewayPrefixes = []string{
	"openai/", "anthropic/", "google/", "deepseek/", "deepseek-ai/",
	"moonshotai/", "moonshot/", "z-ai/", "zhipuai/", "zhipu/", "minimax/",
	"qwen/", "alibaba/", "x-ai/", "xai/", "meta-llama/", "mistralai/",
	"cohere/", "perplexity/", "nvidia/", "bytedance/", "bytedance-seed/",
	"volcengine/", "bedrock/", "vertex/", "azure/", "openrouter/",
	"models/", "group/", "auto/", "pro/", "free/", "magpie/", "kimi-code/",
}

var (
	reDateISO     = regexp.MustCompile(`-20\d{2}-\d{2}-\d{2}$`)
	reDateCompact = regexp.MustCompile(`-20\d{6}$`)
	reDateMMDD    = regexp.MustCompile(`-(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])$`)
	reVersionDash = regexp.MustCompile(`(^|-)([a-z]*\d)-(\d)(?:-|$)`)
)

func normalizeVersionDashes(s string) string {
	// Convert version hyphens like claude-3-7-sonnet -> claude-3.7-sonnet, claude-sonnet-4-5 -> claude-sonnet-4.5,
	// gemini-2-5-pro -> gemini-2.5-pro, glm-4-5 -> glm-4.5, kimi-k2-5 -> kimi-k2.5, gpt-5-2 -> gpt-5.2.
	out := s
	for i := 0; i < 3; i++ {
		next := reVersionDash.ReplaceAllStringFunc(out, func(m string) string {
			sub := reVersionDash.FindStringSubmatch(m)
			if len(sub) != 4 {
				return m
			}
			// Guard against collapsing things like llama-3-8b (8b has trailing b so regex wouldn't match anyway).
			prefix, left, right := sub[1], sub[2], sub[3]
			trailing := ""
			if strings.HasSuffix(m, "-") {
				trailing = "-"
			}
			return prefix + left + "." + right + trailing
		})
		if next == out {
			break
		}
		out = next
	}
	return out
}

func NormalizeModelName(raw string) (primary string, relaxed string, thinkingHint bool) {
	s := strings.ToLower(strings.TrimSpace(raw))
	if s == "" {
		return "", "", false
	}
	if colon := strings.IndexByte(s, ':'); colon > 0 {
		tag := s[colon+1:]
		if strings.Contains(tag, "thinking") || strings.Contains(tag, "reason") {
			thinkingHint = true
		}
		s = s[:colon]
	}
	// Iteratively strip gateway/provider prefixes.
	for i := 0; i < 4; i++ {
		trimmed := s
		for _, prefix := range gatewayPrefixes {
			if strings.HasPrefix(trimmed, prefix) && len(trimmed) > len(prefix) {
				trimmed = trimmed[len(prefix):]
				break
			}
		}
		if trimmed == s {
			break
		}
		s = trimmed
	}
	s = strings.TrimSpace(s)
	if strings.Contains(s, "thinking") || strings.Contains(s, "reasoner") {
		thinkingHint = true
	}
	primary = normalizeVersionDashes(s)

	rel := primary
	for i := 0; i < 3; i++ {
		prev := rel
		rel = reDateISO.ReplaceAllString(rel, "")
		rel = reDateCompact.ReplaceAllString(rel, "")
		rel = reDateMMDD.ReplaceAllString(rel, "")
		for _, suffix := range []string{"-turbo-preview", "-preview", "-highspeed", "-latest", "-thinking", "-exp"} {
			if strings.HasSuffix(rel, suffix) && len(rel) > len(suffix)+2 {
				if suffix == "-thinking" {
					thinkingHint = true
				}
				rel = strings.TrimSuffix(rel, suffix)
			}
		}
		rel = normalizeVersionDashes(strings.TrimRight(rel, "-"))
		if rel == prev {
			break
		}
	}
	return primary, rel, thinkingHint
}

func cleanDisplayName(name, fallbackID string) string {
	name = strings.TrimSpace(name)
	if name == "" {
		return fallbackID
	}
	if idx := strings.Index(name, ": "); idx > 0 && idx < 32 {
		rest := strings.TrimSpace(name[idx+2:])
		if rest != "" {
			name = rest
		}
	}
	// Strip trailing "(free)" tag from OpenRouter names.
	name = strings.TrimSpace(strings.TrimSuffix(name, "(free)"))
	return name
}

func boolValPtr(v bool) *bool {
	b := v
	return &b
}

func (s *Service) loadSmartCatalogIndex(ctx context.Context) *smartCatalogIndex {
	mdCached, _ := s.cachedCatalog(ctx)
	orRow, _ := s.cachedCatalogSource(ctx, openRouterSourceID)

	s.smartMu.RLock()
	if s.smartIdx != nil && s.smartIdx.modelsDevSHA == mdCached.status.SHA256 && s.smartIdx.openRouterSHA == orRow.SHA256 {
		idx := s.smartIdx
		s.smartMu.RUnlock()
		return idx
	}
	s.smartMu.RUnlock()

	idx := &smartCatalogIndex{
		modelsDevSHA:  mdCached.status.SHA256,
		openRouterSHA: orRow.SHA256,
		byVendorExact: map[string]map[string]*indexedCatalogModel{},
		byVendorNorm:  map[string]map[string]*indexedCatalogModel{},
		byPrimary:     map[string][]*indexedCatalogModel{},
		byRelaxed:     map[string][]*indexedCatalogModel{},
		vendorByURL:   map[string]string{},
	}

	addEntry := func(entry *indexedCatalogModel) {
		if entry.PrimaryKey == "" {
			return
		}
		if entry.Vendor != "" {
			if idx.byVendorExact[entry.Vendor] == nil {
				idx.byVendorExact[entry.Vendor] = map[string]*indexedCatalogModel{}
			}
			rawLower := strings.ToLower(entry.RawID)
			if existing := idx.byVendorExact[entry.Vendor][rawLower]; existing == nil || entry.Authority > existing.Authority {
				idx.byVendorExact[entry.Vendor][rawLower] = entry
			}
			if idx.byVendorNorm[entry.Vendor] == nil {
				idx.byVendorNorm[entry.Vendor] = map[string]*indexedCatalogModel{}
			}
			if existing := idx.byVendorNorm[entry.Vendor][entry.PrimaryKey]; existing == nil || entry.Authority > existing.Authority {
				idx.byVendorNorm[entry.Vendor][entry.PrimaryKey] = entry
			}
		}
		idx.byPrimary[entry.PrimaryKey] = append(idx.byPrimary[entry.PrimaryKey], entry)
		if entry.RelaxedKey != "" {
			idx.byRelaxed[entry.RelaxedKey] = append(idx.byRelaxed[entry.RelaxedKey], entry)
		}
	}

	// 1. Index models.dev
	for provID, prov := range mdCached.providers {
		vendor := canonicalVendor(provID)
		if prov.API != "" {
			if host, norm := normalizeBaseURLForVendor(prov.API); host != "" {
				if _, exists := idx.vendorByURL[norm]; !exists {
					idx.vendorByURL[norm] = vendor
				}
				if _, exists := idx.vendorByURL[host]; !exists {
					idx.vendorByURL[host] = vendor
				}
			}
		}
		for key, m := range prov.Models {
			modelID := strings.TrimSpace(m.ID)
			if modelID == "" {
				modelID = strings.TrimSpace(key)
			}
			if modelID == "" {
				continue
			}
			primary, relaxed, _ := NormalizeModelName(modelID)
			sug := suggestionFromModelsDev(m)
			entry := &indexedCatalogModel{
				Source:      "models.dev",
				Vendor:      vendor,
				RawID:       modelID,
				CanonicalID: modelID,
				DisplayName: cleanDisplayName(m.Name, modelID),
				PrimaryKey:  primary,
				RelaxedKey:  relaxed,
				Authority:   vendorAuthorityScore(vendor, "models.dev"),
				Suggestion:  sug,
			}
			addEntry(entry)
			idx.modelsDevCount++
		}
	}

	// 2. Index OpenRouter
	if len(orRow.Raw) > 0 {
		var parsed openRouterCatalogResponse
		if json.Unmarshal(orRow.Raw, &parsed) == nil {
			for _, m := range parsed.Data {
				modelID := strings.TrimSpace(m.ID)
				if modelID == "" {
					continue
				}
				vendor := "openrouter"
				shortID := modelID
				if slash := strings.IndexByte(modelID, '/'); slash > 0 && slash < len(modelID)-1 {
					vendor = canonicalVendor(modelID[:slash])
					shortID = modelID[slash+1:]
				}
				primary, relaxed, _ := NormalizeModelName(modelID)
				sug := suggestionFromOpenRouter(m)
				// Register under openrouter vendor (exact full ID) and origin vendor (short ID).
				orEntry := &indexedCatalogModel{
					Source:      openRouterSourceID,
					Vendor:      "openrouter",
					RawID:       modelID,
					CanonicalID: shortID,
					DisplayName: cleanDisplayName(m.Name, shortID),
					PrimaryKey:  primary,
					RelaxedKey:  relaxed,
					Authority:   vendorAuthorityScore("openrouter", openRouterSourceID),
					Suggestion:  sug,
				}
				addEntry(orEntry)
				if vendor != "openrouter" {
					originEntry := &indexedCatalogModel{
						Source:      openRouterSourceID,
						Vendor:      vendor,
						RawID:       shortID,
						CanonicalID: shortID,
						DisplayName: cleanDisplayName(m.Name, shortID),
						PrimaryKey:  primary,
						RelaxedKey:  relaxed,
						Authority:   vendorAuthorityScore(vendor, openRouterSourceID) - 2,
						Suggestion:  sug,
					}
					addEntry(originEntry)
				}
				idx.openRouterCount++
			}
		}
	}

	sortEntries := func(list []*indexedCatalogModel) {
		sort.Slice(list, func(i, j int) bool {
			if list[i].Authority != list[j].Authority {
				return list[i].Authority > list[j].Authority
			}
			// Prefer richer metadata when authority ties.
			li := suggestionRichness(list[i].Suggestion)
			lj := suggestionRichness(list[j].Suggestion)
			if li != lj {
				return li > lj
			}
			return list[i].RawID < list[j].RawID
		})
	}
	for k, list := range idx.byPrimary {
		sortEntries(list)
		idx.byPrimary[k] = list
		idx.canonicalList = append(idx.canonicalList, list[0])
	}
	for k, list := range idx.byRelaxed {
		sortEntries(list)
		idx.byRelaxed[k] = list
	}
	sort.Slice(idx.canonicalList, func(i, j int) bool {
		if idx.canonicalList[i].Authority != idx.canonicalList[j].Authority {
			return idx.canonicalList[i].Authority > idx.canonicalList[j].Authority
		}
		return idx.canonicalList[i].PrimaryKey < idx.canonicalList[j].PrimaryKey
	})

	s.smartMu.Lock()
	s.smartIdx = idx
	s.smartMu.Unlock()
	return idx
}

func suggestionRichness(s ModelSuggestionDetail) int {
	score := 0
	if s.MaxContextSize > 0 {
		score += 2
	}
	if s.MaxOutputSize > 0 {
		score += 2
	}
	if s.ImageIn != nil {
		score++
	}
	if s.ToolUse != nil {
		score++
	}
	if s.Thinking != "" {
		score++
	}
	return score
}

func suggestionFromModelsDev(m modelsDevModel) ModelSuggestionDetail {
	var out ModelSuggestionDetail
	if m.Modalities != nil {
		hasImage, hasVideo := false, false
		for _, mod := range m.Modalities.Input {
			switch strings.ToLower(strings.TrimSpace(mod)) {
			case "image":
				hasImage = true
			case "video":
				hasVideo = true
			}
		}
		out.ImageIn = boolValPtr(hasImage)
		out.VideoIn = boolValPtr(hasVideo)
	}
	if m.ToolCall != nil {
		out.ToolUse = boolValPtr(*m.ToolCall)
	}
	if m.Reasoning != nil {
		if *m.Reasoning {
			out.Thinking = "toggle"
		} else {
			out.Thinking = "none"
		}
	}
	if m.Limit != nil {
		ctxLimit := m.Limit.Context
		if ctxLimit <= 0 {
			ctxLimit = m.Limit.Input
		}
		if ctxLimit > 0 {
			out.MaxContextSize = int64(ctxLimit)
		}
		if m.Limit.Output > 0 {
			out.MaxOutputSize = int64(m.Limit.Output)
		}
	}
	return out
}

func suggestionFromOpenRouter(m openRouterModel) ModelSuggestionDetail {
	var out ModelSuggestionDetail
	if len(m.Architecture.InputModalities) > 0 {
		hasImage, hasVideo := false, false
		for _, mod := range m.Architecture.InputModalities {
			switch strings.ToLower(strings.TrimSpace(mod)) {
			case "image":
				hasImage = true
			case "video":
				hasVideo = true
			}
		}
		out.ImageIn = boolValPtr(hasImage)
		out.VideoIn = boolValPtr(hasVideo)
	}
	if len(m.SupportedParameters) > 0 {
		hasTools, hasReasoning := false, false
		for _, param := range m.SupportedParameters {
			switch strings.ToLower(strings.TrimSpace(param)) {
			case "tools", "tool_choice":
				hasTools = true
			case "reasoning", "include_reasoning":
				hasReasoning = true
			}
		}
		out.ToolUse = boolValPtr(hasTools)
		if hasReasoning {
			out.Thinking = "toggle"
		} else {
			out.Thinking = "none"
		}
	}
	ctxLimit := m.ContextLength
	if ctxLimit <= 0 {
		ctxLimit = m.TopProvider.ContextLength
	}
	if ctxLimit > 0 {
		out.MaxContextSize = ctxLimit
	}
	if m.TopProvider.MaxCompletionTokens > 0 {
		out.MaxOutputSize = m.TopProvider.MaxCompletionTokens
	}
	return out
}

// --- L4 Family Heuristics & Thinking/Effort Enrichment ---

type familyRule struct {
	match            func(norm string) bool
	canonicalID      string
	displayName      string
	vendor           string
	imageIn          *bool
	videoIn          *bool
	toolUse          *bool
	thinking         string
	adaptiveThinking *bool
	efforts          []string
	defaultEffort    string
	contextSize      int64
	outputSize       int64
}

var familyRules = []familyRule{
	// Claude 4.6
	{
		match: func(n string) bool {
			return strings.Contains(n, "claude") && strings.Contains(n, "4.6") && strings.Contains(n, "opus")
		},
		canonicalID: "claude-opus-4-6", displayName: "Claude Opus 4.6", vendor: "anthropic",
		imageIn: boolValPtr(true), videoIn: boolValPtr(false), toolUse: boolValPtr(true),
		thinking: "toggle", adaptiveThinking: boolValPtr(true), efforts: []string{"low", "medium", "high", "max"}, defaultEffort: "high",
		contextSize: 200000, outputSize: 128000,
	},
	{
		match: func(n string) bool {
			return strings.Contains(n, "claude") && strings.Contains(n, "4.6") && strings.Contains(n, "sonnet")
		},
		canonicalID: "claude-sonnet-4-6", displayName: "Claude Sonnet 4.6", vendor: "anthropic",
		imageIn: boolValPtr(true), videoIn: boolValPtr(false), toolUse: boolValPtr(true),
		thinking: "toggle", adaptiveThinking: boolValPtr(true), efforts: []string{"low", "medium", "high", "max"}, defaultEffort: "high",
		contextSize: 200000, outputSize: 64000,
	},
	// Claude 4.5
	{
		match: func(n string) bool {
			return strings.Contains(n, "claude") && strings.Contains(n, "4.5") && strings.Contains(n, "opus")
		},
		canonicalID: "claude-opus-4-5", displayName: "Claude Opus 4.5", vendor: "anthropic",
		imageIn: boolValPtr(true), videoIn: boolValPtr(false), toolUse: boolValPtr(true),
		thinking: "toggle", adaptiveThinking: boolValPtr(true), efforts: []string{"low", "medium", "high"}, defaultEffort: "high",
		contextSize: 200000, outputSize: 64000,
	},
	{
		match: func(n string) bool {
			return strings.Contains(n, "claude") && strings.Contains(n, "4.5") && strings.Contains(n, "sonnet")
		},
		canonicalID: "claude-sonnet-4-5", displayName: "Claude Sonnet 4.5", vendor: "anthropic",
		imageIn: boolValPtr(true), videoIn: boolValPtr(false), toolUse: boolValPtr(true),
		thinking: "toggle", adaptiveThinking: boolValPtr(true), efforts: []string{"low", "medium", "high"}, defaultEffort: "high",
		contextSize: 200000, outputSize: 64000,
	},
	{
		match: func(n string) bool {
			return strings.Contains(n, "claude") && strings.Contains(n, "4.5") && strings.Contains(n, "haiku")
		},
		canonicalID: "claude-haiku-4-5", displayName: "Claude Haiku 4.5", vendor: "anthropic",
		imageIn: boolValPtr(true), videoIn: boolValPtr(false), toolUse: boolValPtr(true),
		thinking: "toggle", efforts: []string{"low", "medium", "high"},
		contextSize: 200000, outputSize: 64000,
	},
	// Claude 4 & 3.7
	{
		match: func(n string) bool {
			return strings.Contains(n, "claude") && (strings.Contains(n, "sonnet-4") || strings.Contains(n, "4-sonnet") || strings.Contains(n, "opus-4") || strings.Contains(n, "4-opus") || strings.Contains(n, "3.7"))
		},
		canonicalID: "claude-sonnet-4", displayName: "Claude 4 / 3.7", vendor: "anthropic",
		imageIn: boolValPtr(true), videoIn: boolValPtr(false), toolUse: boolValPtr(true),
		thinking: "toggle", efforts: []string{"low", "medium", "high"},
		contextSize: 200000, outputSize: 64000,
	},
	// Claude 3.5
	{
		match:       func(n string) bool { return strings.Contains(n, "claude") && strings.Contains(n, "3.5") },
		canonicalID: "claude-3.5-sonnet", displayName: "Claude 3.5", vendor: "anthropic",
		imageIn: boolValPtr(true), videoIn: boolValPtr(false), toolUse: boolValPtr(true),
		thinking:    "none",
		contextSize: 200000, outputSize: 8192,
	},
	// OpenAI GPT-5.2 / 5.4 / Codex
	{
		match: func(n string) bool {
			return strings.HasPrefix(n, "gpt-5.2") || strings.HasPrefix(n, "gpt-5.3") || strings.HasPrefix(n, "gpt-5.4") || (strings.HasPrefix(n, "gpt-5") && strings.Contains(n, "codex"))
		},
		canonicalID: "gpt-5.2", displayName: "GPT-5 Series", vendor: "openai",
		imageIn: boolValPtr(true), videoIn: boolValPtr(false), toolUse: boolValPtr(true),
		thinking: "toggle", efforts: []string{"low", "medium", "high", "xhigh"}, defaultEffort: "medium",
		contextSize: 400000, outputSize: 128000,
	},
	// OpenAI GPT-5 / 5.1 / 6
	{
		match:       func(n string) bool { return strings.HasPrefix(n, "gpt-5") || strings.HasPrefix(n, "gpt-6") },
		canonicalID: "gpt-5", displayName: "GPT-5", vendor: "openai",
		imageIn: boolValPtr(true), videoIn: boolValPtr(false), toolUse: boolValPtr(true),
		thinking: "toggle", efforts: []string{"low", "medium", "high"}, defaultEffort: "medium",
		contextSize: 400000, outputSize: 128000,
	},
	// OpenAI o1 / o3 / o4
	{
		match: func(n string) bool {
			return strings.HasPrefix(n, "o1") || strings.HasPrefix(n, "o3") || strings.HasPrefix(n, "o4")
		},
		canonicalID: "o3", displayName: "OpenAI o-series", vendor: "openai",
		imageIn: boolValPtr(true), videoIn: boolValPtr(false), toolUse: boolValPtr(true),
		thinking: "always", efforts: []string{"low", "medium", "high"}, defaultEffort: "medium",
		contextSize: 200000, outputSize: 100000,
	},
	// OpenAI GPT-4.1
	{
		match:       func(n string) bool { return strings.HasPrefix(n, "gpt-4.1") },
		canonicalID: "gpt-4.1", displayName: "GPT-4.1", vendor: "openai",
		imageIn: boolValPtr(true), videoIn: boolValPtr(false), toolUse: boolValPtr(true),
		thinking:    "none",
		contextSize: 1047576, outputSize: 32768,
	},
	// OpenAI GPT-4o
	{
		match:       func(n string) bool { return strings.HasPrefix(n, "gpt-4o") },
		canonicalID: "gpt-4o", displayName: "GPT-4o", vendor: "openai",
		imageIn: boolValPtr(true), videoIn: boolValPtr(false), toolUse: boolValPtr(true),
		thinking:    "none",
		contextSize: 128000, outputSize: 16384,
	},
	// Gemini 3
	{
		match:       func(n string) bool { return strings.HasPrefix(n, "gemini-3") },
		canonicalID: "gemini-3-pro", displayName: "Gemini 3", vendor: "google",
		imageIn: boolValPtr(true), videoIn: boolValPtr(true), toolUse: boolValPtr(true),
		thinking: "toggle", efforts: []string{"low", "medium", "high"}, defaultEffort: "high",
		contextSize: 1048576, outputSize: 65536,
	},
	// Gemini 2.5 Pro
	{
		match:       func(n string) bool { return strings.HasPrefix(n, "gemini-2.5-pro") },
		canonicalID: "gemini-2.5-pro", displayName: "Gemini 2.5 Pro", vendor: "google",
		imageIn: boolValPtr(true), videoIn: boolValPtr(true), toolUse: boolValPtr(true),
		thinking: "always", efforts: []string{"low", "medium", "high"},
		contextSize: 1048576, outputSize: 65536,
	},
	// Gemini 2.5 Flash
	{
		match:       func(n string) bool { return strings.HasPrefix(n, "gemini-2.5-flash") },
		canonicalID: "gemini-2.5-flash", displayName: "Gemini 2.5 Flash", vendor: "google",
		imageIn: boolValPtr(true), videoIn: boolValPtr(true), toolUse: boolValPtr(true),
		thinking: "toggle", efforts: []string{"low", "medium", "high"},
		contextSize: 1048576, outputSize: 65536,
	},
	// Gemini 2.0
	{
		match:       func(n string) bool { return strings.HasPrefix(n, "gemini-2.0") },
		canonicalID: "gemini-2.0-flash", displayName: "Gemini 2.0 Flash", vendor: "google",
		imageIn: boolValPtr(true), videoIn: boolValPtr(true), toolUse: boolValPtr(true),
		thinking:    "none",
		contextSize: 1048576, outputSize: 8192,
	},
	// Kimi K3 / K3.1
	{
		match: func(n string) bool {
			return strings.HasPrefix(n, "kimi-k3") || strings.HasPrefix(n, "k3.1") || n == "k3"
		},
		canonicalID: "kimi-k3.1", displayName: "Kimi K3.1", vendor: "moonshotai",
		imageIn: boolValPtr(true), videoIn: boolValPtr(true), toolUse: boolValPtr(true),
		thinking: "toggle", efforts: []string{"low", "medium", "high", "max"}, defaultEffort: "high",
		contextSize: 1048576, outputSize: 65536,
	},
	// Kimi K2.5
	{
		match: func(n string) bool {
			return strings.HasPrefix(n, "kimi-k2.5") || strings.HasPrefix(n, "k2.5") || strings.Contains(n, "kimi-for-coding")
		},
		canonicalID: "kimi-k2.5", displayName: "Kimi K2.5", vendor: "moonshotai",
		imageIn: boolValPtr(true), videoIn: boolValPtr(true), toolUse: boolValPtr(true),
		thinking: "toggle", efforts: []string{"low", "medium", "high"},
		contextSize: 262144, outputSize: 32768,
	},
	// Kimi K2 Thinking
	{
		match:       func(n string) bool { return strings.Contains(n, "kimi-k2") && strings.Contains(n, "thinking") },
		canonicalID: "kimi-k2-thinking", displayName: "Kimi K2 Thinking", vendor: "moonshotai",
		imageIn: boolValPtr(false), videoIn: boolValPtr(false), toolUse: boolValPtr(true),
		thinking:    "always",
		contextSize: 262144, outputSize: 32768,
	},
	// Kimi K2
	{
		match:       func(n string) bool { return strings.HasPrefix(n, "kimi-k2") },
		canonicalID: "kimi-k2", displayName: "Kimi K2", vendor: "moonshotai",
		imageIn: boolValPtr(false), videoIn: boolValPtr(false), toolUse: boolValPtr(true),
		thinking:    "none",
		contextSize: 262144, outputSize: 32768,
	},
	// DeepSeek R1 / Reasoner
	{
		match: func(n string) bool {
			return strings.HasPrefix(n, "deepseek-r1") || strings.HasPrefix(n, "deepseek-reasoner")
		},
		canonicalID: "deepseek-r1", displayName: "DeepSeek R1", vendor: "deepseek",
		imageIn: boolValPtr(false), videoIn: boolValPtr(false), toolUse: boolValPtr(true),
		thinking:    "always",
		contextSize: 131072, outputSize: 65536,
	},
	// DeepSeek V3.1 / V3.2 / V4
	{
		match: func(n string) bool {
			return strings.HasPrefix(n, "deepseek-v3.1") || strings.HasPrefix(n, "deepseek-v3.2") || strings.HasPrefix(n, "deepseek-v4")
		},
		canonicalID: "deepseek-v3.2", displayName: "DeepSeek V3.2", vendor: "deepseek",
		imageIn: boolValPtr(false), videoIn: boolValPtr(false), toolUse: boolValPtr(true),
		thinking:    "toggle",
		contextSize: 131072, outputSize: 65536,
	},
	// DeepSeek V3 / Chat
	{
		match: func(n string) bool {
			return strings.HasPrefix(n, "deepseek-v3") || strings.HasPrefix(n, "deepseek-chat")
		},
		canonicalID: "deepseek-chat", displayName: "DeepSeek V3", vendor: "deepseek",
		imageIn: boolValPtr(false), videoIn: boolValPtr(false), toolUse: boolValPtr(true),
		thinking:    "none",
		contextSize: 131072, outputSize: 8192,
	},
	// GLM-4.5 / 4.6 / 4.7 / 5 Vision
	{
		match: func(n string) bool {
			return (strings.HasPrefix(n, "glm-4.5") || strings.HasPrefix(n, "glm-4.6") || strings.HasPrefix(n, "glm-4.7") || strings.HasPrefix(n, "glm-5")) && (strings.HasSuffix(n, "v") || strings.Contains(n, "-v-") || strings.Contains(n, "vision"))
		},
		canonicalID: "glm-4.5v", displayName: "GLM-4.5V", vendor: "zhipuai",
		imageIn: boolValPtr(true), videoIn: boolValPtr(true), toolUse: boolValPtr(true),
		thinking:    "toggle",
		contextSize: 131072, outputSize: 65536,
	},
	// GLM-4.5 / 4.6 / 4.7 / 5
	{
		match: func(n string) bool {
			return strings.HasPrefix(n, "glm-4.5") || strings.HasPrefix(n, "glm-4.6") || strings.HasPrefix(n, "glm-4.7") || strings.HasPrefix(n, "glm-5")
		},
		canonicalID: "glm-4.6", displayName: "GLM-4.6", vendor: "zhipuai",
		imageIn: boolValPtr(false), videoIn: boolValPtr(false), toolUse: boolValPtr(true),
		thinking:    "toggle",
		contextSize: 200000, outputSize: 65536,
	},
	// MiniMax M4
	{
		match:       func(n string) bool { return strings.Contains(n, "minimax-m4") || n == "m4" },
		canonicalID: "minimax-m4", displayName: "MiniMax M4", vendor: "minimax",
		imageIn: boolValPtr(true), videoIn: boolValPtr(false), toolUse: boolValPtr(true),
		thinking: "toggle", efforts: []string{"low", "medium", "high", "max"}, defaultEffort: "high",
		contextSize: 1000000, outputSize: 65536,
	},
	// MiniMax M2 / M2.5
	{
		match:       func(n string) bool { return strings.Contains(n, "minimax-m2") },
		canonicalID: "minimax-m2.5", displayName: "MiniMax M2.5", vendor: "minimax",
		imageIn: boolValPtr(false), videoIn: boolValPtr(false), toolUse: boolValPtr(true),
		thinking:    "toggle",
		contextSize: 204800, outputSize: 65536,
	},
	// MiniMax M1
	{
		match:       func(n string) bool { return strings.Contains(n, "minimax-m1") },
		canonicalID: "minimax-m1", displayName: "MiniMax M1", vendor: "minimax",
		imageIn: boolValPtr(false), videoIn: boolValPtr(false), toolUse: boolValPtr(true),
		thinking:    "always",
		contextSize: 1000000, outputSize: 40000,
	},
	// Qwen3 VL
	{
		match: func(n string) bool {
			return (strings.HasPrefix(n, "qwen3") || strings.HasPrefix(n, "qwen-3") || strings.HasPrefix(n, "qwen2.5-vl")) && strings.Contains(n, "vl")
		},
		canonicalID: "qwen3-vl", displayName: "Qwen3 VL", vendor: "alibaba",
		imageIn: boolValPtr(true), videoIn: boolValPtr(true), toolUse: boolValPtr(true),
		thinking:    "toggle",
		contextSize: 131072, outputSize: 32768,
	},
	// QwQ
	{
		match:       func(n string) bool { return strings.HasPrefix(n, "qwq") },
		canonicalID: "qwq-32b", displayName: "QwQ", vendor: "alibaba",
		imageIn: boolValPtr(false), videoIn: boolValPtr(false), toolUse: boolValPtr(true),
		thinking:    "always",
		contextSize: 131072, outputSize: 32768,
	},
	// Qwen3
	{
		match:       func(n string) bool { return strings.HasPrefix(n, "qwen3") || strings.HasPrefix(n, "qwen-3") },
		canonicalID: "qwen3", displayName: "Qwen3", vendor: "alibaba",
		imageIn: boolValPtr(false), videoIn: boolValPtr(false), toolUse: boolValPtr(true),
		thinking:    "toggle",
		contextSize: 262144, outputSize: 32768,
	},
	// Grok 3 / 4
	{
		match:       func(n string) bool { return strings.HasPrefix(n, "grok-4") },
		canonicalID: "grok-4", displayName: "Grok 4", vendor: "xai",
		imageIn: boolValPtr(true), videoIn: boolValPtr(false), toolUse: boolValPtr(true),
		thinking:    "toggle",
		contextSize: 256000, outputSize: 65536,
	},
	{
		match:       func(n string) bool { return strings.HasPrefix(n, "grok-3") },
		canonicalID: "grok-3", displayName: "Grok 3", vendor: "xai",
		imageIn: boolValPtr(false), videoIn: boolValPtr(false), toolUse: boolValPtr(true),
		thinking:    "toggle",
		contextSize: 131072, outputSize: 32768,
	},
}

func MatchModelHeuristic(rawModelID string) *ModelMatchCandidate {
	primary, relaxed, thinkingHint := NormalizeModelName(rawModelID)
	if primary == "" {
		return nil
	}
	for _, rule := range familyRules {
		if rule.match(primary) || (relaxed != "" && relaxed != primary && rule.match(relaxed)) {
			thinking := rule.thinking
			if thinkingHint && thinking == "none" {
				thinking = "toggle"
			}
			sug := ModelSuggestionDetail{
				ImageIn:          rule.imageIn,
				VideoIn:          rule.videoIn,
				ToolUse:          rule.toolUse,
				Thinking:         thinking,
				AdaptiveThinking: rule.adaptiveThinking,
				SupportEfforts:   slices.Clone(rule.efforts),
				DefaultEffort:    rule.defaultEffort,
				MaxContextSize:   rule.contextSize,
				MaxOutputSize:    rule.outputSize,
			}
			return &ModelMatchCandidate{
				CanonicalID: rule.canonicalID,
				DisplayName: rule.displayName,
				Vendor:      rule.vendor,
				MatchLevel:  "L4_family_heuristic",
				SourceLabel: "规则推测",
				Confidence:  0.65,
				Suggestion:  sug,
			}
		}
	}
	return nil
}

func enrichThinkingFromFamily(modelID string, sug ModelSuggestionDetail, thinkingHint bool) ModelSuggestionDetail {
	if thinkingHint && (sug.Thinking == "" || sug.Thinking == "none") {
		sug.Thinking = "toggle"
	}
	heur := MatchModelHeuristic(modelID)
	if heur == nil {
		return sug
	}
	hs := heur.Suggestion
	if sug.Thinking == "" {
		sug.Thinking = hs.Thinking
	} else if sug.Thinking == "toggle" && hs.Thinking == "always" {
		// models.dev/OpenRouter only encode boolean reasoning; refine always-thinking models.
		sug.Thinking = "always"
	}
	if sug.Thinking != "none" && sug.Thinking != "" {
		if len(sug.SupportEfforts) == 0 && len(hs.SupportEfforts) > 0 {
			sug.SupportEfforts = slices.Clone(hs.SupportEfforts)
		}
		if sug.AdaptiveThinking == nil && hs.AdaptiveThinking != nil && sug.Thinking == "toggle" {
			sug.AdaptiveThinking = boolValPtr(*hs.AdaptiveThinking)
		}
		if sug.DefaultEffort == "" && hs.DefaultEffort != "" {
			sug.DefaultEffort = hs.DefaultEffort
		}
	}
	return sug
}

func mergeSuggestionMissing(primary, fallback ModelSuggestionDetail) ModelSuggestionDetail {
	out := primary
	if out.ImageIn == nil {
		out.ImageIn = fallback.ImageIn
	}
	if out.VideoIn == nil {
		out.VideoIn = fallback.VideoIn
	}
	if out.ToolUse == nil {
		out.ToolUse = fallback.ToolUse
	}
	if out.Thinking == "" {
		out.Thinking = fallback.Thinking
	}
	if out.AdaptiveThinking == nil && out.Thinking == "toggle" {
		out.AdaptiveThinking = fallback.AdaptiveThinking
	}
	if len(out.SupportEfforts) == 0 && len(fallback.SupportEfforts) > 0 && out.Thinking != "none" {
		out.SupportEfforts = slices.Clone(fallback.SupportEfforts)
	}
	if out.DefaultEffort == "" && out.Thinking != "none" {
		out.DefaultEffort = fallback.DefaultEffort
	}
	if out.MaxContextSize <= 0 {
		out.MaxContextSize = fallback.MaxContextSize
	}
	if out.MaxOutputSize <= 0 {
		out.MaxOutputSize = fallback.MaxOutputSize
	}
	return out
}

func upstreamHasMetadata(u *UpstreamModelMeta) bool {
	if u == nil {
		return false
	}
	return u.MaxContextSize > 0 || u.MaxOutputSize > 0 || u.ImageIn != nil || u.VideoIn != nil ||
		u.ToolUse != nil || u.Thinking != "" || u.AdaptiveThinking != nil || len(u.SupportEfforts) > 0
}

func suggestionFromUpstream(u *UpstreamModelMeta) ModelSuggestionDetail {
	if u == nil {
		return ModelSuggestionDetail{}
	}
	return ModelSuggestionDetail{
		ImageIn:          u.ImageIn,
		VideoIn:          u.VideoIn,
		ToolUse:          u.ToolUse,
		Thinking:         u.Thinking,
		AdaptiveThinking: u.AdaptiveThinking,
		SupportEfforts:   slices.Clone(u.SupportEfforts),
		DefaultEffort:    u.DefaultEffort,
		MaxContextSize:   u.MaxContextSize,
		MaxOutputSize:    u.MaxOutputSize,
	}
}

func (s *Service) resolveCatalogMatch(idx *smartCatalogIndex, providerID, baseURL, protocol, modelID string) *ModelMatchCandidate {
	rawLower := strings.ToLower(strings.TrimSpace(modelID))
	primary, relaxed, thinkingHint := NormalizeModelName(modelID)
	if rawLower == "" || primary == "" {
		return nil
	}
	var vendorKey string
	if idx != nil {
		vendorKey = ResolveVendorKey(providerID, baseURL, protocol, idx.vendorByURL)
	} else {
		vendorKey = ResolveVendorKey(providerID, baseURL, protocol, nil)
	}

	// L2: Official provider exact match.
	if idx != nil && vendorKey != "" {
		var entry *indexedCatalogModel
		if vm := idx.byVendorExact[vendorKey]; vm != nil {
			entry = vm[rawLower]
			if entry == nil {
				if slash := strings.IndexByte(rawLower, '/'); slash > 0 {
					entry = vm[rawLower[slash+1:]]
				}
			}
		}
		if entry == nil {
			if vm := idx.byVendorNorm[vendorKey]; vm != nil {
				entry = vm[primary]
				if entry == nil && relaxed != "" {
					entry = vm[relaxed]
				}
			}
		}
		if entry != nil {
			sug := enrichThinkingFromFamily(modelID, entry.Suggestion, thinkingHint)
			return &ModelMatchCandidate{
				CanonicalID: entry.CanonicalID,
				DisplayName: entry.DisplayName,
				Vendor:      entry.Vendor,
				MatchLevel:  "L2_official_exact",
				SourceLabel: "官方精确",
				Confidence:  0.95,
				Suggestion:  sug,
			}
		}
	}

	// L3: Cross-provider normalized model-name match.
	if idx != nil {
		var entry *indexedCatalogModel
		if list := idx.byPrimary[primary]; len(list) > 0 {
			entry = list[0]
		} else if relaxed != "" {
			if list := idx.byPrimary[relaxed]; len(list) > 0 {
				entry = list[0]
			} else if list := idx.byRelaxed[relaxed]; len(list) > 0 {
				entry = list[0]
			}
		}
		if entry != nil {
			sug := enrichThinkingFromFamily(modelID, entry.Suggestion, thinkingHint)
			return &ModelMatchCandidate{
				CanonicalID: entry.CanonicalID,
				DisplayName: entry.DisplayName,
				Vendor:      entry.Vendor,
				MatchLevel:  "L3_name_match",
				SourceLabel: "按名称匹配",
				Confidence:  0.85,
				Suggestion:  sug,
			}
		}
	}

	// L4: Model-family heuristic fallback.
	return MatchModelHeuristic(modelID)
}

func (s *Service) ResolveModelMatch(ctx context.Context, providerID, baseURL, protocol, modelID string, upstream *UpstreamModelMeta) *ModelMatchCandidate {
	modelID = strings.TrimSpace(modelID)
	if modelID == "" {
		return nil
	}
	idx := s.loadSmartCatalogIndex(ctx)
	catalogMatch := s.resolveCatalogMatch(idx, providerID, baseURL, protocol, modelID)

	if upstreamHasMetadata(upstream) {
		_, _, thinkingHint := NormalizeModelName(modelID)
		sug := suggestionFromUpstream(upstream)
		displayName := strings.TrimSpace(upstream.DisplayName)
		canonicalID := modelID
		vendor := ""
		if catalogMatch != nil {
			sug = mergeSuggestionMissing(sug, catalogMatch.Suggestion)
			if displayName == "" {
				displayName = catalogMatch.DisplayName
			}
			canonicalID = catalogMatch.CanonicalID
			vendor = catalogMatch.Vendor
		}
		sug = enrichThinkingFromFamily(modelID, sug, thinkingHint)
		if displayName == "" {
			displayName = modelID
		}
		return &ModelMatchCandidate{
			CanonicalID: canonicalID,
			DisplayName: displayName,
			Vendor:      vendor,
			MatchLevel:  "L1_upstream",
			SourceLabel: "厂商直出",
			Confidence:  1.0,
			Suggestion:  sug,
		}
	}
	return catalogMatch
}

func tokenizeModelQuery(s string) []string {
	parts := strings.FieldsFunc(strings.ToLower(s), func(r rune) bool {
		return !(r >= 'a' && r <= 'z' || r >= '0' && r <= '9' || r == '.')
	})
	out := make([]string, 0, len(parts))
	for _, p := range parts {
		if p != "" {
			out = append(out, p)
		}
	}
	return out
}

func (s *Service) ResolveModelCandidates(ctx context.Context, providerID, baseURL, protocol, modelID string, limit int) []ModelMatchCandidate {
	modelID = strings.TrimSpace(modelID)
	if len(modelID) < 2 {
		return nil
	}
	if limit <= 0 {
		limit = 3
	}
	idx := s.loadSmartCatalogIndex(ctx)
	primary, relaxed, thinkingHint := NormalizeModelName(modelID)
	if primary == "" {
		return nil
	}

	results := make([]ModelMatchCandidate, 0, limit)
	seen := map[string]bool{}

	if exact := s.resolveCatalogMatch(idx, providerID, baseURL, protocol, modelID); exact != nil {
		// If it came from L2 or L3, put it first; hold L4 until after fuzzy catalog check.
		if exact.MatchLevel != "L4_family_heuristic" {
			results = append(results, *exact)
			seen[strings.ToLower(exact.CanonicalID)] = true
			pKey, _, _ := NormalizeModelName(exact.CanonicalID)
			seen[pKey] = true
		}
	}

	if idx != nil && len(idx.canonicalList) > 0 && len(results) < limit {
		queryTokens := tokenizeModelQuery(primary)
		type scored struct {
			entry *indexedCatalogModel
			score float64
		}
		var matches []scored
		for _, entry := range idx.canonicalList {
			if seen[entry.PrimaryKey] || seen[strings.ToLower(entry.CanonicalID)] {
				continue
			}
			var score float64
			switch {
			case strings.HasPrefix(entry.PrimaryKey, primary):
				score = 0.82 - float64(len(entry.PrimaryKey)-len(primary))*0.005
			case relaxed != "" && strings.HasPrefix(entry.PrimaryKey, relaxed):
				score = 0.78 - float64(len(entry.PrimaryKey)-len(relaxed))*0.005
			case strings.Contains(entry.PrimaryKey, primary):
				score = 0.72
			case len(queryTokens) >= 2:
				matched := 0
				for _, tok := range queryTokens {
					if strings.Contains(entry.PrimaryKey, tok) || strings.Contains(strings.ToLower(entry.DisplayName), tok) {
						matched++
					}
				}
				if matched == len(queryTokens) {
					score = 0.70
				}
			}
			if score <= 0 {
				continue
			}
			// Slight boost for authoritative vendors & richer metadata.
			score += float64(entry.Authority) * 0.0005
			matches = append(matches, scored{entry: entry, score: score})
		}
		sort.Slice(matches, func(i, j int) bool {
			if matches[i].score != matches[j].score {
				return matches[i].score > matches[j].score
			}
			return matches[i].entry.PrimaryKey < matches[j].entry.PrimaryKey
		})
		for _, m := range matches {
			if len(results) >= limit {
				break
			}
			if seen[m.entry.PrimaryKey] {
				continue
			}
			seen[m.entry.PrimaryKey] = true
			sug := enrichThinkingFromFamily(m.entry.CanonicalID, m.entry.Suggestion, thinkingHint)
			results = append(results, ModelMatchCandidate{
				CanonicalID: m.entry.CanonicalID,
				DisplayName: m.entry.DisplayName,
				Vendor:      m.entry.Vendor,
				MatchLevel:  "L3_name_match",
				SourceLabel: "按名称匹配",
				Confidence:  0.75,
				Suggestion:  sug,
			})
		}
	}

	// Fallback to L4 heuristic when catalog has no candidates.
	if len(results) == 0 {
		if heur := MatchModelHeuristic(modelID); heur != nil {
			results = append(results, *heur)
		}
	}
	return results
}
