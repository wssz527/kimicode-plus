package desktop

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"enhancedkimi/internal/provider"
)

func TestPlannerExplicitEffortUsesModelProtocol(t *testing.T) {
	for _, tc := range []struct{ raw, want string }{{"openai_responses", "responses"}, {"google-genai", "gemini"}, {"openai", "openai"}, {"", "anthropic"}} {
		var model modelConfig
		if err := json.Unmarshal([]byte(`{"protocol":"`+tc.raw+`"}`), &model); err != nil {
			t.Fatal(err)
		}
		if got, err := plannerProtocol(model, "anthropic", "deep"); err != nil || got != tc.want {
			t.Fatalf("%q: got %s, %v", tc.raw, got, err)
		}
		if got, err := plannerProtocol(model, "anthropic", ""); err != nil || got != "anthropic" {
			t.Fatalf("legacy request: %s, %v", got, err)
		}
	}
}

func TestStreamKAPModelStreamsOfficialCatalogModelWithoutPersistingSecret(t *testing.T) {
	var seenAuth, seenModel, seenProvider, seenOverride string
	var seenOptions map[string]any
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		seenAuth = r.Header.Get("Authorization")
		seenProvider = r.Header.Get("X-Provider")
		seenOverride = r.Header.Get("X-Override")
		var body map[string]any
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			t.Errorf("decode body: %v", err)
		}
		seenModel, _ = body["model"].(string)
		seenOptions = body
		w.Header().Set("Content-Type", "text/event-stream")
		_, _ = fmt.Fprint(w, "data: {\"id\":\"1\",\"model\":\"synthetic-fast\",\"choices\":[{\"delta\":{\"role\":\"assistant\",\"content\":\"# 规划摘要\\n- 步骤一\"}}]}\n\n")
		_, _ = fmt.Fprint(w, "data: {\"id\":\"1\",\"model\":\"synthetic-fast\",\"choices\":[{\"delta\":{},\"finish_reason\":\"stop\"}]}\n\n")
		_, _ = fmt.Fprint(w, "data: [DONE]\n\n")
	}))
	defer upstream.Close()

	kapHandler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.Method == http.MethodGet && strings.HasSuffix(r.URL.Path, "/config"):
			writeNativeTestEnvelope(w, map[string]any{
				"providers": map[string]any{
					"synthetic_official": map[string]any{
						"type":           "openai",
						"base_url":       upstream.URL + "/v1",
						"custom_headers": map[string]string{"X-Provider": "provider", "X-Override": "provider"},
					},
				},
				"models": map[string]any{
					"synthetic_official/synthetic-fast": map[string]any{
						"provider":          "synthetic_official",
						"model":             "synthetic-fast",
						"maxContextSize":    262144,
						"maxOutputSize":     16000,
						"adaptive_thinking": true,
						"support_efforts":   []string{"low", "high"},
						"default_effort":    "low",
						"customHeaders":     map[string]string{"x-override": "model"},
					},
				},
			})
		case r.Method == http.MethodGet && strings.HasSuffix(r.URL.Path, "/providers/synthetic_official"):
			writeNativeTestEnvelope(w, map[string]any{"api_key": "sk-ephemeral-test"})
		default:
			http.NotFound(w, r)
		}
	})

	service, _ := newAutomationTestService(t, kapHandler)
	var collected strings.Builder
	handled, err := service.StreamKAPModel(
		context.Background(),
		"synthetic_official/synthetic-fast",
		"",
		[]provider.Message{{Role: "user", Content: "请归纳这段规划对话"}},
		nil,
		func(ev provider.StreamEvent) error {
			collected.WriteString(ev.Text)
			return nil
		},
	)
	if err != nil {
		t.Fatalf("StreamKAPModel: %v", err)
	}
	if !handled {
		t.Fatal("expected KAP model to be handled")
	}
	if seenAuth != "Bearer sk-ephemeral-test" {
		t.Fatalf("unexpected Authorization header: %q", seenAuth)
	}
	if seenModel != "synthetic-fast" {
		t.Fatalf("unexpected upstream model: %q", seenModel)
	}
	if seenProvider != "provider" || seenOverride != "model" || seenOptions["max_tokens"] != float64(16000) || seenOptions["reasoning_effort"] != "low" {
		t.Fatalf("planner ignored model settings: %#v provider=%q override=%q", seenOptions, seenProvider, seenOverride)
	}
	if _, ok := seenOptions["thinking"]; ok {
		t.Fatalf("Kimi-specific thinking leaked to a generic OpenAI endpoint: %#v", seenOptions["thinking"])
	}
	if !strings.Contains(collected.String(), "规划摘要") {
		t.Fatalf("unexpected streamed text: %q", collected.String())
	}

	unknownHandled, unknownErr := service.StreamKAPModel(
		context.Background(),
		"unknown-bare-model",
		"",
		[]provider.Message{{Role: "user", Content: "hi"}},
		nil,
		func(provider.StreamEvent) error { return nil },
	)
	if unknownErr != nil || unknownHandled {
		t.Fatalf("expected unknown bare model to fall through: handled=%v err=%v", unknownHandled, unknownErr)
	}
}

func TestStreamKAPModelRoutesAliasedKeyToExplicitProvider(t *testing.T) {
	var seenModel string
	var seenRoute string
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		seenRoute = r.URL.Path
		var body map[string]any
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			t.Errorf("decode body: %v", err)
		}
		seenModel, _ = body["model"].(string)
		w.Header().Set("Content-Type", "text/event-stream")
		_, _ = fmt.Fprint(w, "data: {\"id\":\"1\",\"model\":\"group/glm-5-3-flash\",\"choices\":[{\"delta\":{\"role\":\"assistant\",\"content\":\"ok\"}}]}\n\n")
		_, _ = fmt.Fprint(w, "data: {\"id\":\"1\",\"model\":\"group/glm-5-3-flash\",\"choices\":[{\"delta\":{},\"finish_reason\":\"stop\"}]}\n\n")
		_, _ = fmt.Fprint(w, "data: [DONE]\n\n")
	}))
	defer upstream.Close()

	kapHandler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.Method == http.MethodGet && strings.HasSuffix(r.URL.Path, "/config"):
			writeNativeTestEnvelope(w, map[string]any{
				"providers": map[string]any{
					"magpie":            map[string]any{"type": "kimi", "base_url": "http://127.0.0.1:1/unused"},
					"magpie-route-chat": map[string]any{"type": "openai", "base_url": upstream.URL + "/v1"},
				},
				"models": map[string]any{
					"magpie/group/glm-5-3-flash": map[string]any{
						"provider":       "magpie-route-chat",
						"model":          "group/glm-5-3-flash",
						"maxContextSize": 500000,
					},
				},
			})
		case r.Method == http.MethodGet && strings.HasSuffix(r.URL.Path, "/providers/magpie-route-chat"):
			writeNativeTestEnvelope(w, map[string]any{"api_key": "sk-ephemeral-test"})
		default:
			http.NotFound(w, r)
		}
	})

	service, _ := newAutomationTestService(t, kapHandler)
	handled, err := service.StreamKAPModel(
		context.Background(),
		"magpie/group/glm-5-3-flash",
		"",
		[]provider.Message{{Role: "user", Content: "ping"}},
		nil,
		func(provider.StreamEvent) error { return nil },
	)
	if err != nil || !handled {
		t.Fatalf("StreamKAPModel aliased key failed: handled=%v err=%v", handled, err)
	}
	if seenModel != "group/glm-5-3-flash" || !strings.HasSuffix(seenRoute, "/chat/completions") {
		t.Fatalf("unexpected upstream route/model: route=%q model=%q", seenRoute, seenModel)
	}
}
