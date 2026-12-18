package extproto

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
)

func TestValidateEndpointAndIsSelfProxy(t *testing.T) {
	for _, valid := range []string{
		"https://api.example.com/v1/chat/completions",
		"http://127.0.0.1:8080/v1/messages",
		"http://localhost:11434/v1/chat/completions",
	} {
		if err := ValidateEndpoint(valid); err != nil {
			t.Fatalf("ValidateEndpoint(%q) unexpectedly failed: %v", valid, err)
		}
	}
	for _, invalid := range []string{
		"http://api.example.com/v1/chat/completions",
		"https://user:pass@api.example.com/v1",
		"ftp://api.example.com/v1",
	} {
		if err := ValidateEndpoint(invalid); err == nil {
			t.Fatalf("ValidateEndpoint(%q) unexpectedly succeeded", invalid)
		}
	}

	selfURL, _ := url.Parse("http://127.0.0.1:28767")
	if !IsSelfProxy(selfURL, 28767) {
		t.Fatalf("expected loopback matching port to be self proxy")
	}
	if IsSelfProxy(selfURL, 28766) {
		t.Fatalf("different port must not be self proxy")
	}
}

func TestHandlerTranslatesAnthropicNonStreamingRoundTrip(t *testing.T) {
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/v1/messages" || r.Header.Get("x-api-key") != "sk-anth" {
			t.Errorf("unexpected upstream request: path=%s key=%q", r.URL.Path, r.Header.Get("x-api-key"))
			http.Error(w, "bad", http.StatusBadRequest)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"id":"msg_1","type":"message","role":"assistant","content":[{"type":"text","text":"hello-from-anthropic"}],"stop_reason":"end_turn","usage":{"input_tokens":5,"output_tokens":3}}`))
	}))
	defer upstream.Close()

	h := Handler{
		HTTPClient: func() *http.Client { return upstream.Client() },
		ResolveTarget: func(context.Context, string) (Target, error) {
			return Target{
				ModelKey:      "anth/claude",
				UpstreamModel: "claude-sonnet",
				Protocol:      "anthropic",
				BaseURL:       upstream.URL,
				Secret:        "sk-anth",
			}, nil
		},
	}

	req := httptest.NewRequest(http.MethodPost, "http://127.0.0.1/v1/chat/completions",
		bytes.NewBufferString(`{"model":"anth/claude","messages":[{"role":"user","content":"hi"}]}`))
	rec := httptest.NewRecorder()
	h.ServeChat(rec, req, "anth/claude")
	if rec.Code != http.StatusOK {
		t.Fatalf("status=%d body=%s", rec.Code, rec.Body.String())
	}
	var out map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
		t.Fatalf("decode response: %v", err)
	}
	if !strings.Contains(rec.Body.String(), "hello-from-anthropic") {
		t.Fatalf("missing translated content: %s", rec.Body.String())
	}
}
