package registry

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"
	"time"
)

func TestOpenRouterCatalogRefresh304AndFailureRetention(t *testing.T) {
	const orFixture = `{
		"data": [
			{
				"id": "anthropic/claude-sonnet-4.5",
				"name": "Anthropic: Claude Sonnet 4.5",
				"context_length": 200000,
				"architecture": {"input_modalities": ["text", "image"]},
				"top_provider": {"context_length": 200000, "max_completion_tokens": 64000},
				"supported_parameters": ["tools", "reasoning"]
			},
			{
				"id": "deepseek/deepseek-r1-0528:free",
				"name": "DeepSeek: DeepSeek R1 0528 (free)",
				"context_length": 163840,
				"architecture": {"input_modalities": ["text"]},
				"top_provider": {"max_completion_tokens": 65536},
				"supported_parameters": ["tools", "reasoning"]
			}
		]
	}`
	mode := "ok"
	sawETag := false
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch mode {
		case "fail":
			w.WriteHeader(http.StatusBadGateway)
			return
		case "empty":
			w.Write([]byte(`{"data":[]}`))
			return
		}
		if r.Header.Get("If-None-Match") == `"or-etag-1"` {
			sawETag = true
			w.WriteHeader(http.StatusNotModified)
			return
		}
		w.Header().Set("ETag", `"or-etag-1"`)
		w.Write([]byte(orFixture))
	}))
	defer srv.Close()

	s, _ := newTestService(t)
	ctx := context.Background()
	client := &http.Client{Timeout: time.Second, CheckRedirect: catalogSourceHTTPClient("openrouter.ai").CheckRedirect}

	first, err := s.refreshOpenRouterCatalog(ctx, client, srv.URL)
	if err != nil {
		t.Fatal(err)
	}
	if first.State != "ready" || first.ModelCount != 2 {
		t.Fatalf("first = %+v", first)
	}

	second, err := s.refreshOpenRouterCatalog(ctx, client, srv.URL)
	if err != nil || !sawETag || second.RetrievedAt != first.RetrievedAt {
		t.Fatalf("304 check failed: second=%+v sawETag=%v err=%v", second, sawETag, err)
	}

	for _, m := range []string{"fail", "empty"} {
		mode = m
		if _, err := s.refreshOpenRouterCatalog(ctx, client, srv.URL); err == nil {
			t.Fatalf("expected error for mode %s", m)
		}
		row, err := s.cachedCatalogSource(ctx, openRouterSourceID)
		if err != nil || len(row.Raw) == 0 || row.ModelCount != 2 {
			t.Fatalf("old snapshot lost on %s: %+v %v", m, row, err)
		}
	}

	// Verify SSRF redirect denial.
	redirTargetHit := false
	target := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { redirTargetHit = true }))
	defer target.Close()
	redirHost := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.Redirect(w, r, target.URL, http.StatusFound)
	}))
	defer redirHost.Close()
	if _, err := s.refreshOpenRouterCatalog(ctx, client, redirHost.URL); err == nil || redirTargetHit {
		t.Fatal("openrouter client followed redirect")
	}
}

func TestFourTierSmartCatalogMatchingAndCandidates(t *testing.T) {
	const mdFixture = `{
		"moonshotai": {
			"api": "https://api.moonshot.ai/v1",
			"models": {
				"kimi-k2.5": {
					"id": "kimi-k2.5",
					"name": "Kimi K2.5",
					"tool_call": true,
					"reasoning": true,
					"modalities": {"input": ["text", "image", "video"]},
					"limit": {"context": 262144, "output": 32768}
				}
			}
		},
		"openai": {
			"api": "https://api.openai.com/v1",
			"models": {
				"gpt-4o": {
					"id": "gpt-4o",
					"name": "GPT-4o",
					"tool_call": true,
					"reasoning": false,
					"modalities": {"input": ["text", "image"]},
					"limit": {"context": 128000, "output": 16384}
				}
			}
		}
	}`
	const orFixture = `{
		"data": [
			{
				"id": "anthropic/claude-sonnet-4.5",
				"name": "Anthropic: Claude Sonnet 4.5",
				"context_length": 200000,
				"architecture": {"input_modalities": ["text", "image"]},
				"top_provider": {"context_length": 200000, "max_completion_tokens": 64000},
				"supported_parameters": ["tools", "reasoning"]
			},
			{
				"id": "deepseek/deepseek-r1",
				"name": "DeepSeek: DeepSeek R1",
				"context_length": 163840,
				"architecture": {"input_modalities": ["text"]},
				"top_provider": {"max_completion_tokens": 65536},
				"supported_parameters": ["tools", "reasoning"]
			}
		]
	}`
	mdSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { w.Write([]byte(mdFixture)) }))
	defer mdSrv.Close()
	orSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { w.Write([]byte(orFixture)) }))
	defer orSrv.Close()

	s, _ := newTestService(t)
	ctx := context.Background()
	status, err := s.refreshAllWithClients(ctx, mdSrv.Client(), mdSrv.URL, orSrv.Client(), orSrv.URL)
	if err != nil {
		t.Fatal(err)
	}
	if status.ModelCount < 4 || status.Stale {
		t.Fatalf("unexpected catalog status: %+v", status)
	}

	// L2: Domestic/international domain alias (api.moonshot.cn -> moonshotai) + exact ID.
	l2 := s.ResolveModelMatch(ctx, "my-kimi", "https://api.moonshot.cn/v1", "openai", "kimi-k2.5", nil)
	if l2 == nil || l2.MatchLevel != "L2_official_exact" || l2.SourceLabel != "官方精确" {
		t.Fatalf("L2 match failed: %+v", l2)
	}
	if l2.Suggestion.MaxContextSize != 262144 || l2.Suggestion.ImageIn == nil || !*l2.Suggestion.ImageIn || l2.Suggestion.VideoIn == nil || !*l2.Suggestion.VideoIn {
		t.Fatalf("L2 capabilities wrong: %+v", l2.Suggestion)
	}
	if !slices.Contains(l2.Suggestion.SupportEfforts, "high") {
		t.Fatalf("L2 should enrich efforts from family rules: %+v", l2.Suggestion)
	}

	// L3: Relay/aggregator with gateway prefix + date suffix + variant tag.
	l3 := s.ResolveModelMatch(ctx, "my-relay", "https://relay.example.com/v1", "openai", "anthropic/claude-sonnet-4-5-20250929:thinking", nil)
	if l3 == nil || l3.MatchLevel != "L3_name_match" || l3.SourceLabel != "按名称匹配" {
		t.Fatalf("L3 claude match failed: %+v", l3)
	}
	if l3.DisplayName != "Claude Sonnet 4.5" || l3.Suggestion.MaxContextSize != 200000 || l3.Suggestion.MaxOutputSize != 64000 {
		t.Fatalf("L3 claude metadata wrong: %+v", l3)
	}
	if l3.Suggestion.Thinking != "toggle" || len(l3.Suggestion.SupportEfforts) == 0 {
		t.Fatalf("L3 claude thinking enrichment missing: %+v", l3.Suggestion)
	}

	// L3: DeepSeek R1 with prefix + date -> refines reasoning boolean to always thinking!
	r1 := s.ResolveModelMatch(ctx, "relay", "http://127.0.0.1:8080/v1", "openai", "deepseek-ai/DeepSeek-R1-0528", nil)
	if r1 == nil || r1.MatchLevel != "L3_name_match" || r1.Suggestion.Thinking != "always" {
		t.Fatalf("L3 deepseek-r1 match failed: %+v", r1)
	}

	// L1: Upstream metadata takes precedence and fills missing fields from L2/L3/L4.
	l1 := s.ResolveModelMatch(ctx, "relay", "https://relay.example.com/v1", "openai", "claude-sonnet-4.5", &UpstreamModelMeta{
		ID:             "claude-sonnet-4.5",
		DisplayName:    "Custom Sonnet 4.5",
		MaxContextSize: 1000000,
	})
	if l1 == nil || l1.MatchLevel != "L1_upstream" || l1.SourceLabel != "厂商直出" {
		t.Fatalf("L1 match failed: %+v", l1)
	}
	if l1.Suggestion.MaxContextSize != 1000000 || l1.Suggestion.MaxOutputSize != 64000 || l1.Suggestion.ImageIn == nil || !*l1.Suggestion.ImageIn {
		t.Fatalf("L1 merge failed: %+v", l1.Suggestion)
	}

	// L4: New model not in catalog falls back cleanly to heuristic rules.
	l4 := s.ResolveModelMatch(ctx, "relay", "https://relay.example.com/v1", "openai", "magpie/group/minimax-m4", nil)
	if l4 == nil || l4.MatchLevel != "L4_family_heuristic" || l4.SourceLabel != "规则推测" {
		t.Fatalf("L4 match failed: %+v", l4)
	}
	if l4.Suggestion.MaxContextSize != 1000000 || !slices.Contains(l4.Suggestion.SupportEfforts, "max") {
		t.Fatalf("L4 minimax-m4 heuristic wrong: %+v", l4.Suggestion)
	}

	// Fuzzy candidates for partial manual typing.
	cands := s.ResolveModelCandidates(ctx, "", "", "", "claude-sonnet", 3)
	if len(cands) == 0 || cands[0].DisplayName != "Claude Sonnet 4.5" {
		t.Fatalf("fuzzy candidates failed: %+v", cands)
	}
}

func TestThinkingRecommendationsDoNotChooseAProtocol(t *testing.T) {
	for _, id := range []string{"claude-opus-4-5", "claude-sonnet-4-5", "claude-opus-4-6", "claude-sonnet-4-6"} {
		match := MatchModelHeuristic(id)
		if match == nil || match.Suggestion.Thinking != "toggle" || !slices.Contains(match.Suggestion.SupportEfforts, "high") {
			t.Fatalf("missing ordinary thinking settings for %s: %+v", id, match)
		}
		data, err := json.Marshal(match.Suggestion)
		if err != nil || strings.Contains(string(data), `"adaptive_thinking"`) {
			t.Errorf("unexpected suggestion for %s: %s (%v)", id, data, err)
		}
	}
}

func TestEnsureCatalogFreshRespectsTTLAndNonBlocking(t *testing.T) {
	s, _ := newTestService(t)
	ctx := context.Background()
	called := make(chan struct{}, 2)
	s.refreshAllHook = func(ctx context.Context) (SmartCatalogStatus, error) {
		called <- struct{}{}
		return SmartCatalogStatus{ModelCount: 10}, nil
	}
	s.EnsureCatalogFresh(ctx)
	select {
	case <-called:
	case <-time.After(2 * time.Second):
		t.Fatal("EnsureCatalogFresh did not trigger background refresh when stale")
	}
	// Second immediate call must respect retry cooldown.
	s.EnsureCatalogFresh(ctx)
	select {
	case <-called:
		t.Fatal("EnsureCatalogFresh ignored cooldown")
	case <-time.After(50 * time.Millisecond):
	}
}
