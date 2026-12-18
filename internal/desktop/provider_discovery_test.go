package desktop

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"

	"enhancedkimi/internal/registry"
	"enhancedkimi/internal/storage"
)

type noBgRefreshCatalog struct {
	*registry.Service
}

func (noBgRefreshCatalog) EnsureCatalogFresh(context.Context) {}

func TestProviderDiscoverModelsSavedProviderAndKeyNeverExposed(t *testing.T) {
	const secretKey = "sk-super-secret-do-not-leak-98765"
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/v1/models" {
			http.NotFound(w, r)
			return
		}
		if r.Header.Get("Authorization") != "Bearer "+secretKey {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		if r.Header.Get("X-Custom-Tenant") != "team-a" {
			w.WriteHeader(http.StatusForbidden)
			return
		}
		w.Write([]byte(`{
			"data": [
				{
					"id": "claude-sonnet-4-5-20250929",
					"display_name": "Claude Sonnet 4.5",
					"context_length": 200000,
					"max_output_tokens": 64000,
					"architecture": {"input_modalities": ["text", "image"]},
					"supported_parameters": ["tools", "reasoning"]
				},
				{
					"id": "group/kimi-k2.5"
				}
			]
		}`))
	}))
	defer upstream.Close()

	kapSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.Method == http.MethodGet && r.URL.Path == "/api/v1/providers/my-relay":
			writeNativeTestEnvelope(w, map[string]any{
				"id":             "my-relay",
				"type":           "openai",
				"base_url":       upstream.URL + "/v1",
				"api_key":        secretKey,
				"custom_headers": map[string]string{"X-Custom-Tenant": "team-a"},
			})
		case r.Method == http.MethodGet && r.URL.Path == "/api/v1/config":
			writeNativeTestEnvelope(w, map[string]any{
				"providers": map[string]any{
					"my-relay": map[string]any{
						"type":     "openai",
						"base_url": upstream.URL + "/v1",
					},
				},
				"models": map[string]any{
					"my-relay/group/kimi-k2.5": map[string]any{
						"provider":         "my-relay",
						"model":            "group/kimi-k2.5",
						"max_context_size": 262144,
					},
				},
			})
		default:
			http.NotFound(w, r)
		}
	}))
	defer kapSrv.Close()

	db, err := storage.Open(filepath.Join(t.TempDir(), "discover.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	reg, err := registry.New(db)
	if err != nil {
		t.Fatal(err)
	}
	kap := NewKAPClient("")
	kap.base, kap.token = kapSrv.URL, "synthetic"
	service, err := NewNativeService(db, kap, t.TempDir(), func() bool { return false })
	if err != nil {
		t.Fatal(err)
	}
	defer service.Close()
	service.UsePublicModelCatalog(noBgRefreshCatalog{reg})

	res, err := service.Action(context.Background(), "providers.discoverModels", json.RawMessage(`{"providerId":"my-relay"}`))
	if err != nil {
		t.Fatal(err)
	}
	raw, _ := json.Marshal(res)
	if strings.Contains(string(raw), secretKey) || strings.Contains(string(raw), "team-a") {
		t.Fatalf("discoverModels leaked secrets: %s", raw)
	}
	var parsed struct {
		Total  int `json:"total"`
		Models []struct {
			ID          string                         `json:"id"`
			DisplayName string                         `json:"displayName"`
			Existing    bool                           `json:"existing"`
			MatchLevel  string                         `json:"matchLevel"`
			SourceLabel string                         `json:"sourceLabel"`
			Suggestion  registry.ModelSuggestionDetail `json:"suggestion"`
		} `json:"models"`
	}
	if err := json.Unmarshal(raw, &parsed); err != nil {
		t.Fatal(err)
	}
	if parsed.Total != 2 || len(parsed.Models) != 2 {
		t.Fatalf("unexpected discover result: %s", raw)
	}
	// Existing models sort first.
	if !parsed.Models[0].Existing || parsed.Models[0].ID != "group/kimi-k2.5" {
		t.Fatalf("expected existing kimi-k2.5 first: %+v", parsed.Models)
	}
	if parsed.Models[1].ID != "claude-sonnet-4-5-20250929" || parsed.Models[1].MatchLevel != "L1_upstream" || parsed.Models[1].Suggestion.MaxContextSize != 200000 {
		t.Fatalf("expected L1 upstream metadata on claude: %+v", parsed.Models[1])
	}
}

func TestProviderDiscoverModelsAnthropicAndGeminiPaginationAndUnsavedForm(t *testing.T) {
	anthropicSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("x-api-key") != "ant-key" || r.Header.Get("anthropic-version") == "" {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		if r.URL.Query().Get("after_id") == "" {
			w.Write([]byte(`{"data":[{"id":"claude-opus-4-6","display_name":"Claude Opus 4.6"}],"has_more":true,"last_id":"claude-opus-4-6"}`))
			return
		}
		w.Write([]byte(`{"data":[{"id":"claude-sonnet-4-6","display_name":"Claude Sonnet 4.6"}],"has_more":false}`))
	}))
	defer anthropicSrv.Close()

	geminiSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("x-goog-api-key") != "gem-key" {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		w.Write([]byte(`{
			"models": [
				{
					"name": "models/gemini-2.5-pro",
					"displayName": "Gemini 2.5 Pro",
					"inputTokenLimit": 1048576,
					"outputTokenLimit": 65536,
					"supportedGenerationMethods": ["generateContent"]
				},
				{
					"name": "models/text-embedding-004",
					"displayName": "Embedding",
					"supportedGenerationMethods": ["embedContent"]
				}
			]
		}`))
	}))
	defer geminiSrv.Close()

	db, err := storage.Open(filepath.Join(t.TempDir(), "discover-proto.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	reg, _ := registry.New(db)
	service, err := NewNativeService(db, NewKAPClient(""), t.TempDir(), func() bool { return false })
	if err != nil {
		t.Fatal(err)
	}
	defer service.Close()
	service.UsePublicModelCatalog(noBgRefreshCatalog{reg})

	antRes, err := service.Action(context.Background(), "providers.discoverModels", json.RawMessage(`{
		"type": "anthropic",
		"baseUrl": "`+anthropicSrv.URL+`",
		"apiKey": "ant-key"
	}`))
	if err != nil {
		t.Fatal(err)
	}
	antMap := antRes.(map[string]any)
	if antMap["total"].(int) != 2 {
		t.Fatalf("anthropic paginated total = %v, want 2", antMap["total"])
	}

	gemRes, err := service.Action(context.Background(), "providers.discoverModels", json.RawMessage(`{
		"type": "gemini",
		"baseUrl": "`+geminiSrv.URL+`/v1beta",
		"apiKey": "gem-key"
	}`))
	if err != nil {
		t.Fatal(err)
	}
	rawGem, _ := json.Marshal(gemRes)
	if strings.Contains(string(rawGem), "text-embedding-004") || !strings.Contains(string(rawGem), "gemini-2.5-pro") || !strings.Contains(string(rawGem), "1048576") {
		t.Fatalf("gemini discovery mismatch: %s", rawGem)
	}
}

func TestProviderResolveModelPreviewSingleAndBatch(t *testing.T) {
	db, err := storage.Open(filepath.Join(t.TempDir(), "preview.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	reg, _ := registry.New(db)
	service, err := NewNativeService(db, NewKAPClient(""), t.TempDir(), func() bool { return false })
	if err != nil {
		t.Fatal(err)
	}
	defer service.Close()
	service.UsePublicModelCatalog(noBgRefreshCatalog{reg})

	single, err := service.Action(context.Background(), "providers.resolveModelPreview", json.RawMessage(`{
		"baseUrl": "https://relay.example.com/v1",
		"modelId": "anthropic/claude-sonnet-4-6"
	}`))
	if err != nil {
		t.Fatal(err)
	}
	rawSingle, _ := json.Marshal(single)
	if !strings.Contains(string(rawSingle), "Claude Sonnet 4.6") || !strings.Contains(string(rawSingle), "L4_family_heuristic") {
		t.Fatalf("single preview mismatch: %s", rawSingle)
	}

	batch, err := service.Action(context.Background(), "providers.resolveModelPreview", json.RawMessage(`{
		"models": ["deepseek-r1", "kimi-k2.5"]
	}`))
	if err != nil {
		t.Fatal(err)
	}
	rawBatch, _ := json.Marshal(batch)
	if !strings.Contains(string(rawBatch), "deepseek-r1") || !strings.Contains(string(rawBatch), "kimi-k2.5") {
		t.Fatalf("batch preview mismatch: %s", rawBatch)
	}
}
