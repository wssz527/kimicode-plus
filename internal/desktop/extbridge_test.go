package desktop

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"enhancedkimi/internal/extbridge"
	"enhancedkimi/internal/storage"
)

func newTestExtBridgeService(t *testing.T, kimiHome string) *NativeService {
	t.Helper()
	dbPath := filepath.Join(t.TempDir(), "test.db")
	db, err := storage.Open(dbPath)
	if err != nil {
		t.Fatalf("storage.Open: %v", err)
	}
	t.Cleanup(func() { _ = db.Close() })

	kap := NewKAPClient(kimiHome)
	svc, err := NewNativeService(db, kap, t.TempDir(), func() bool { return false })
	if err != nil {
		t.Fatalf("NewNativeService: %v", err)
	}
	t.Cleanup(func() { svc.Close() })
	return svc
}

func TestExtBridgeOfflineConfigTOMLReadOnlyFallback(t *testing.T) {
	kimiHome := t.TempDir()
	tomlContent := `[providers."my-openai"]
type = "openai"
base_url = "http://127.0.0.1:9999/v1"
api_key = "sk-offline-openai-secret"

[providers."my-anth"]
type = "anthropic"
base_url = "http://127.0.0.1:9998"
api_key = "sk-offline-anth-secret"

[models."my-openai/gpt-4o"]
provider = "my-openai"
model = "gpt-4o"
display_name = "GPT-4o"
max_context_size = 128000
capabilities = ["image_in", "tool_use"]

[models."my-anth/claude-sonnet"]
provider = "my-anth"
model = "claude-sonnet-4-5"
display_name = "Claude Sonnet"
max_context_size = 200000
support_efforts = ["low", "high"]
default_effort = "high"
`
	cfgPath := filepath.Join(kimiHome, "config.toml")
	if err := os.WriteFile(cfgPath, []byte(tomlContent), 0o600); err != nil {
		t.Fatalf("write config.toml: %v", err)
	}
	beforeInfo, err := os.Stat(cfgPath)
	if err != nil {
		t.Fatalf("stat config.toml: %v", err)
	}

	svc := newTestExtBridgeService(t, kimiHome)
	models := svc.extBridgeModels(context.Background())
	if len(models) != 2 {
		t.Fatalf("expected 2 offline models, got %d: %+v", len(models), models)
	}

	target, err := svc.extBridgeResolveTarget(context.Background(), "my-anth/claude-sonnet")
	if err != nil {
		t.Fatalf("extBridgeResolveTarget: %v", err)
	}
	if target.Protocol != "anthropic" || target.Secret != "sk-offline-anth-secret" || target.UpstreamModel != "claude-sonnet-4-5" {
		t.Fatalf("unexpected resolved target: %+v", target)
	}

	afterBytes, _ := os.ReadFile(cfgPath)
	afterInfo, _ := os.Stat(cfgPath)
	if string(afterBytes) != tomlContent || !afterInfo.ModTime().Equal(beforeInfo.ModTime()) {
		t.Fatalf("config.toml was unexpectedly modified during offline read")
	}
}

func TestExtBridgeMultiProtocolStreamingTranslation(t *testing.T) {
	// 1. OpenAI mock upstream (checks multimodal image_url + tools + SSE passthrough)
	var openaiSawImage, openaiSawTool bool
	openaiSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/v1/chat/completions" {
			http.NotFound(w, r)
			return
		}
		if r.Header.Get("Authorization") != "Bearer sk-openai" {
			http.Error(w, "unauthorized", http.StatusUnauthorized)
			return
		}
		var req map[string]any
		_ = json.NewDecoder(r.Body).Decode(&req)
		raw, _ := json.Marshal(req)
		openaiSawImage = strings.Contains(string(raw), "data:image/png;base64,AAAA")
		openaiSawTool = strings.Contains(string(raw), `"get_weather"`)
		w.Header().Set("Content-Type", "text/event-stream")
		_, _ = fmt.Fprint(w, "data: {\"id\":\"o1\",\"choices\":[{\"index\":0,\"delta\":{\"role\":\"assistant\",\"content\":\"hello \"},\"finish_reason\":null}]}\n\n")
		_, _ = fmt.Fprint(w, "data: {\"id\":\"o1\",\"choices\":[{\"index\":0,\"delta\":{\"content\":\"openai\"},\"finish_reason\":\"stop\"}]}\n\n")
		_, _ = fmt.Fprint(w, "data: [DONE]\n\n")
	}))
	defer openaiSrv.Close()

	// 2. Anthropic mock upstream (thinking_delta + text_delta + tool_use input_json_delta + image)
	var anthSawBase64Image bool
	anthSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/v1/messages" {
			http.NotFound(w, r)
			return
		}
		if r.Header.Get("x-api-key") != "sk-anth" || r.Header.Get("anthropic-version") == "" {
			http.Error(w, "unauthorized", http.StatusUnauthorized)
			return
		}
		var req map[string]any
		_ = json.NewDecoder(r.Body).Decode(&req)
		raw, _ := json.Marshal(req)
		anthSawBase64Image = strings.Contains(string(raw), `"type":"base64"`) && strings.Contains(string(raw), `"media_type":"image/png"`)
		w.Header().Set("Content-Type", "text/event-stream")
		_, _ = fmt.Fprint(w, "event: message_start\ndata: {\"type\":\"message_start\",\"message\":{\"id\":\"msg_1\",\"usage\":{\"input_tokens\":10}}}\n\n")
		_, _ = fmt.Fprint(w, "event: content_block_start\ndata: {\"type\":\"content_block_start\",\"index\":0,\"content_block\":{\"type\":\"thinking\",\"thinking\":\"\"}}\n\n")
		_, _ = fmt.Fprint(w, "event: content_block_delta\ndata: {\"type\":\"content_block_delta\",\"index\":0,\"delta\":{\"type\":\"thinking_delta\",\"thinking\":\"plan\"}}\n\n")
		_, _ = fmt.Fprint(w, "event: content_block_start\ndata: {\"type\":\"content_block_start\",\"index\":1,\"content_block\":{\"type\":\"text\",\"text\":\"\"}}\n\n")
		_, _ = fmt.Fprint(w, "event: content_block_delta\ndata: {\"type\":\"content_block_delta\",\"index\":1,\"delta\":{\"type\":\"text_delta\",\"text\":\"claude-ok\"}}\n\n")
		_, _ = fmt.Fprint(w, "event: content_block_start\ndata: {\"type\":\"content_block_start\",\"index\":2,\"content_block\":{\"type\":\"tool_use\",\"id\":\"toolu_1\",\"name\":\"search\",\"input\":{}}}\n\n")
		_, _ = fmt.Fprint(w, "event: content_block_delta\ndata: {\"type\":\"content_block_delta\",\"index\":2,\"delta\":{\"type\":\"input_json_delta\",\"partial_json\":\"{\\\"q\\\":\\\"hi\\\"}\"}}\n\n")
		_, _ = fmt.Fprint(w, "event: message_delta\ndata: {\"type\":\"message_delta\",\"delta\":{\"stop_reason\":\"tool_use\"},\"usage\":{\"output_tokens\":7}}\n\n")
		_, _ = fmt.Fprint(w, "event: message_stop\ndata: {\"type\":\"message_stop\"}\n\n")
	}))
	defer anthSrv.Close()

	// 3. OpenAI Responses mock upstream (reasoning + text + function_call)
	respSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/v1/responses" {
			http.NotFound(w, r)
			return
		}
		if r.Header.Get("Authorization") != "Bearer sk-resp" {
			http.Error(w, "unauthorized", http.StatusUnauthorized)
			return
		}
		w.Header().Set("Content-Type", "text/event-stream")
		_, _ = fmt.Fprint(w, "event: response.created\ndata: {\"type\":\"response.created\",\"response\":{\"id\":\"resp_1\"}}\n\n")
		_, _ = fmt.Fprint(w, "event: response.reasoning_summary_text.delta\ndata: {\"type\":\"response.reasoning_summary_text.delta\",\"delta\":\"think-r\"}\n\n")
		_, _ = fmt.Fprint(w, "event: response.output_text.delta\ndata: {\"type\":\"response.output_text.delta\",\"delta\":\"resp-ok\"}\n\n")
		_, _ = fmt.Fprint(w, "event: response.output_item.added\ndata: {\"type\":\"response.output_item.added\",\"item\":{\"id\":\"fc_1\",\"call_id\":\"call_r1\",\"type\":\"function_call\",\"name\":\"lookup\",\"arguments\":\"\"}}\n\n")
		_, _ = fmt.Fprint(w, "event: response.function_call_arguments.delta\ndata: {\"type\":\"response.function_call_arguments.delta\",\"item_id\":\"fc_1\",\"delta\":\"{\\\"k\\\":1}\"}\n\n")
		_, _ = fmt.Fprint(w, "event: response.completed\ndata: {\"type\":\"response.completed\",\"response\":{\"id\":\"resp_1\",\"usage\":{\"input_tokens\":5,\"output_tokens\":9,\"total_tokens\":14}}}\n\n")
	}))
	defer respSrv.Close()

	// 4. Gemini mock upstream (thought + text + functionCall)
	gemSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !strings.Contains(r.URL.Path, "/models/gemini-2.5-pro:streamGenerateContent") {
			http.NotFound(w, r)
			return
		}
		if r.Header.Get("x-goog-api-key") != "sk-gem" {
			http.Error(w, "unauthorized", http.StatusUnauthorized)
			return
		}
		w.Header().Set("Content-Type", "text/event-stream")
		_, _ = fmt.Fprint(w, "data: {\"candidates\":[{\"content\":{\"parts\":[{\"text\":\"gem-think\",\"thought\":true},{\"text\":\"gem-ok\"},{\"functionCall\":{\"name\":\"calc\",\"args\":{\"x\":2}}}]},\"finishReason\":\"STOP\"}],\"usageMetadata\":{\"promptTokenCount\":4,\"candidatesTokenCount\":6,\"totalTokenCount\":10}}\n\n")
	}))
	defer gemSrv.Close()

	kimiHome := t.TempDir()
	tomlCfg := fmt.Sprintf(`[providers."p-openai"]
type = "openai"
base_url = %q
api_key = "sk-openai"

[providers."p-anth"]
type = "anthropic"
base_url = %q
api_key = "sk-anth"

[providers."p-resp"]
type = "openai_responses"
base_url = %q
api_key = "sk-resp"

[providers."p-gem"]
type = "gemini"
base_url = %q
api_key = "sk-gem"

[models."p-openai/m1"]
provider = "p-openai"
model = "m1"

[models."p-anth/m2"]
provider = "p-anth"
model = "m2"

[models."p-resp/m3"]
provider = "p-resp"
model = "m3"

[models."p-gem/gemini-2.5-pro"]
provider = "p-gem"
model = "gemini-2.5-pro"
`, openaiSrv.URL+"/v1", anthSrv.URL, respSrv.URL+"/v1", gemSrv.URL+"/v1beta")
	if err := os.WriteFile(filepath.Join(kimiHome, "config.toml"), []byte(tomlCfg), 0o600); err != nil {
		t.Fatalf("write config.toml: %v", err)
	}

	svc := newTestExtBridgeService(t, kimiHome)
	chatReqBody := `{"model":"placeholder","stream":true,"reasoning_effort":"high","messages":[{"role":"system","content":"be brief"},{"role":"user","content":[{"type":"text","text":"look"},{"type":"image_url","image_url":{"url":"data:image/png;base64,AAAA"}}]}],"tools":[{"type":"function","function":{"name":"get_weather","parameters":{"type":"object"}}}]}`

	runChat := func(modelKey string) string {
		t.Helper()
		rec := httptest.NewRecorder()
		req := httptest.NewRequest(http.MethodPost, "/v1/chat/completions", bytes.NewBufferString(chatReqBody))
		svc.serveExtBridgeChat(rec, req, modelKey)
		if rec.Code != http.StatusOK {
			t.Fatalf("%s returned HTTP %d: %s", modelKey, rec.Code, rec.Body.String())
		}
		return rec.Body.String()
	}

	outOpenAI := runChat("p-openai/m1")
	if !openaiSawImage || !openaiSawTool || !strings.Contains(outOpenAI, "openai") || !strings.Contains(outOpenAI, "[DONE]") {
		t.Fatalf("openai stream mismatch: img=%v tool=%v out=%s", openaiSawImage, openaiSawTool, outOpenAI)
	}

	outAnth := runChat("p-anth/m2")
	if !anthSawBase64Image || !strings.Contains(outAnth, `"reasoning_content":"plan"`) || !strings.Contains(outAnth, `"content":"claude-ok"`) || !strings.Contains(outAnth, `"name":"search"`) || !strings.Contains(outAnth, "[DONE]") {
		t.Fatalf("anthropic stream mismatch: img=%v out=%s", anthSawBase64Image, outAnth)
	}

	outResp := runChat("p-resp/m3")
	if !strings.Contains(outResp, `"reasoning_content":"think-r"`) || !strings.Contains(outResp, `"content":"resp-ok"`) || !strings.Contains(outResp, `"name":"lookup"`) || !strings.Contains(outResp, "[DONE]") {
		t.Fatalf("responses stream mismatch: out=%s", outResp)
	}

	outGem := runChat("p-gem/gemini-2.5-pro")
	if !strings.Contains(outGem, `"reasoning_content":"gem-think"`) || !strings.Contains(outGem, `"content":"gem-ok"`) || !strings.Contains(outGem, `"name":"calc"`) || !strings.Contains(outGem, "[DONE]") {
		t.Fatalf("gemini stream mismatch: out=%s", outGem)
	}
}

func TestExtBridgeManagedKimiCodeCredentialFollowsDiskNeverRefreshesToken(t *testing.T) {
	kimiHome := t.TempDir()
	credDir := filepath.Join(kimiHome, "credentials")
	if err := os.MkdirAll(credDir, 0o700); err != nil {
		t.Fatalf("mkdir credentials: %v", err)
	}
	origCred := `{"access_token":"tok-active-1","refresh_token":"rt-never-touch"}`
	credPath := filepath.Join(credDir, "kimi-code.json")
	if err := os.WriteFile(credPath, []byte(origCred), 0o600); err != nil {
		t.Fatalf("write kimi-code.json: %v", err)
	}

	var gotAuth, gotUA string
	kimiSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotAuth = r.Header.Get("Authorization")
		gotUA = r.Header.Get("User-Agent")
		if gotAuth == "Bearer tok-expired" {
			http.Error(w, `{"error":{"message":"expired"}}`, http.StatusUnauthorized)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"id":"kc1","choices":[{"message":{"role":"assistant","content":"kimi-ok"}}]}`))
	}))
	defer kimiSrv.Close()

	tomlCfg := fmt.Sprintf(`[providers."managed:kimi-code"]
type = "kimi"
base_url = %q

[models."managed:kimi-code/kimi-for-coding"]
provider = "managed:kimi-code"
model = "kimi-for-coding"
`, kimiSrv.URL)
	if err := os.WriteFile(filepath.Join(kimiHome, "config.toml"), []byte(tomlCfg), 0o600); err != nil {
		t.Fatalf("write config.toml: %v", err)
	}

	svc := newTestExtBridgeService(t, kimiHome)
	rec := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodPost, "/v1/chat/completions", bytes.NewBufferString(`{"model":"managed:kimi-code/kimi-for-coding","messages":[{"role":"user","content":"hi"}]}`))
	svc.serveExtBridgeChat(rec, req, "managed:kimi-code/kimi-for-coding")
	if rec.Code != http.StatusOK || gotAuth != "Bearer tok-active-1" || gotUA != extBridgeKimiCodeUserAgent {
		t.Fatalf("managed kimi-code failed: code=%d auth=%q ua=%q body=%s", rec.Code, gotAuth, gotUA, rec.Body.String())
	}

	// Simulate expired token while KAP is offline: must return 401 cleanly and NEVER modify kimi-code.json.
	expiredCred := `{"access_token":"tok-expired","refresh_token":"rt-never-touch"}`
	_ = os.WriteFile(credPath, []byte(expiredCred), 0o600)
	rec2 := httptest.NewRecorder()
	req2 := httptest.NewRequest(http.MethodPost, "/v1/chat/completions", bytes.NewBufferString(`{"model":"managed:kimi-code/kimi-for-coding","messages":[{"role":"user","content":"hi"}]}`))
	svc.serveExtBridgeChat(rec2, req2, "managed:kimi-code/kimi-for-coding")
	if rec2.Code != http.StatusUnauthorized || !strings.Contains(rec2.Body.String(), "kimi_code_auth_expired") {
		t.Fatalf("expected clean 401 on expired managed token, got %d: %s", rec2.Code, rec2.Body.String())
	}
	afterCred, _ := os.ReadFile(credPath)
	if string(afterCred) != expiredCred {
		t.Fatalf("kimi-code.json was unexpectedly modified: %s", string(afterCred))
	}
}

func TestNeverConnectedPluginStopDoesNotProbeOrRestoreAnotherPAC(t *testing.T) {
	svc := newTestExtBridgeService(t, t.TempDir())
	dir := t.TempDir()
	silent := true
	mgr := extbridge.NewManager(extbridge.Options{
		StateDir:        dir,
		SharedLeasePath: filepath.Join(dir, "lease.json"),
		SilentSysProxy:  &silent,
		InspectSysProxy: func(context.Context, int) extbridge.SystemProxyStatus {
			t.Error("a module without proxy consent inspected system services")
			return extbridge.SystemProxyStatus{Supported: true, ConfiguredURL: "http://127.0.0.1:28867/kcp-extbridge.pac"}
		},
		RestoreSysProxy: func(context.Context, string, int) error {
			t.Error("unexpected system change")
			return nil
		},
	})
	svc.UseExtBridge(mgr)
	for _, deleteData := range []bool{false, true} {
		if err := svc.ExtBridgeStopForPlugin(context.Background(), deleteData); err != nil {
			t.Fatal(err)
		}
	}
	svc.ExtBridgePauseForSafeMode(t.Context())
}

func TestExtBridgePersistenceAndPluginStopCleanup(t *testing.T) {
	kimiHome := t.TempDir()
	svc := newTestExtBridgeService(t, kimiHome)

	dir := t.TempDir()
	silent := true
	restoreCalled := 0
	livePAC := ""
	mgr := extbridge.NewManager(extbridge.Options{
		StateDir:        dir,
		SharedLeasePath: filepath.Join(dir, "lease.json"),
		SilentSysProxy:  &silent,
		VerifyTrust:     func(context.Context, string, []byte, string) (bool, error) { return true, nil },
		InspectSysProxy: func(context.Context, int) extbridge.SystemProxyStatus {
			return extbridge.SystemProxyStatus{Supported: true, ConfiguredURL: livePAC}
		},
		ApplySysProxy: func(_ context.Context, _ string, pacURL string) error {
			livePAC = pacURL
			return nil
		},
		RestoreSysProxy: func(context.Context, string, int) error {
			restoreCalled++
			livePAC = ""
			return nil
		},
	})
	svc.UseExtBridge(mgr)

	// Takeover via NativeService.Action
	val, err := svc.Action(context.Background(), "extbridge.takeover", json.RawMessage(`{"enabled":true,"port":28867,"injectModels":true,"autoSystemProxy":true}`))
	if err != nil {
		t.Fatalf("extbridge.takeover: %v", err)
	}
	m, _ := val.(map[string]any)
	if m["ok"] != true || !extbridge.IsOurPACURL(livePAC, 28867) {
		t.Fatalf("unexpected takeover result: %+v livePAC=%q", m, livePAC)
	}

	// Verify persisted config in SQLite
	persisted := svc.readExtBridgeConfig(context.Background())
	if !persisted.Enabled || persisted.Port != 28867 {
		t.Fatalf("unexpected persisted config: %+v", persisted)
	}

	// Stopping for plugin disable must restore self PAC and mark enabled=false.
	svc.ExtBridgeStopForPlugin(context.Background(), false)
	if restoreCalled != 1 || livePAC != "" {
		t.Fatalf("expected plugin stop to restore self PAC: calls=%d livePAC=%q", restoreCalled, livePAC)
	}
	if svc.readExtBridgeConfig(context.Background()).Enabled {
		t.Fatalf("expected persisted enabled=false after plugin disable")
	}
}

func TestExtBridgeListenPortAvoidsSystemProbes(t *testing.T) {
	kimiHome := t.TempDir()
	svc := newTestExtBridgeService(t, kimiHome)

	trustCalls := 0
	sysProxyCalls := 0
	mgr := extbridge.NewManager(extbridge.Options{
		StateDir: t.TempDir(),
		VerifyTrust: func(context.Context, string, []byte, string) (bool, error) {
			trustCalls++
			return true, nil
		},
		InspectSysProxy: func(context.Context, int) extbridge.SystemProxyStatus {
			sysProxyCalls++
			return extbridge.SystemProxyStatus{Supported: true}
		},
	})
	svc.UseExtBridge(mgr)

	if got := svc.extBridgeListenPort(); got != 0 {
		t.Fatalf("stopped extBridgeListenPort = %d, want 0", got)
	}
	if err := mgr.Configure(extbridge.Config{Enabled: true, Port: 28869}); err != nil {
		t.Fatalf("Configure: %v", err)
	}
	if got := svc.extBridgeListenPort(); got != 28869 {
		t.Fatalf("running extBridgeListenPort = %d, want 28869", got)
	}
	if trustCalls != 0 || sysProxyCalls != 0 {
		t.Fatalf("extBridgeListenPort triggered OS probes: trust=%d sysProxy=%d", trustCalls, sysProxyCalls)
	}
}

func TestExtBridgeSafeModePauseAndResume(t *testing.T) {
	kimiHome := t.TempDir()
	svc := newTestExtBridgeService(t, kimiHome)

	dir := t.TempDir()
	silent := true
	livePAC := ""
	mgr := extbridge.NewManager(extbridge.Options{
		StateDir:        dir,
		SharedLeasePath: filepath.Join(dir, "lease.json"),
		SilentSysProxy:  &silent,
		VerifyTrust:     func(context.Context, string, []byte, string) (bool, error) { return true, nil },
		InspectSysProxy: func(context.Context, int) extbridge.SystemProxyStatus {
			return extbridge.SystemProxyStatus{Supported: true, ConfiguredURL: livePAC}
		},
		ApplySysProxy: func(_ context.Context, _ string, pacURL string) error {
			livePAC = pacURL
			return nil
		},
		RestoreSysProxy: func(context.Context, string, int) error {
			livePAC = ""
			return nil
		},
	})
	svc.UseExtBridge(mgr)

	if _, err := svc.Action(context.Background(), "extbridge.takeover", json.RawMessage(`{"enabled":true,"port":28871,"autoSystemProxy":true}`)); err != nil {
		t.Fatalf("takeover: %v", err)
	}
	if svc.extBridgeListenPort() != 28871 || !extbridge.IsOurPACURL(livePAC, 28871) {
		t.Fatalf("expected active listener & PAC before safe mode: port=%d pac=%q", svc.extBridgeListenPort(), livePAC)
	}

	svc.ExtBridgePauseForSafeMode(context.Background())
	if svc.extBridgeListenPort() != 0 || livePAC != "" {
		t.Fatalf("expected pause to stop listener & restore silent PAC: port=%d pac=%q", svc.extBridgeListenPort(), livePAC)
	}
	if !svc.readExtBridgeConfig(context.Background()).Enabled {
		t.Fatalf("expected persisted enabled=true to survive safe mode pause")
	}

	// Resume when plugin is disabled stays stopped.
	svc.ExtBridgeResumeFromSafeMode(context.Background(), false)
	if svc.extBridgeListenPort() != 0 {
		t.Fatalf("expected relay to remain stopped when plugin is disabled, got port=%d", svc.extBridgeListenPort())
	}

	// Resume when plugin is enabled restarts listener and re-applies silent PAC.
	svc.ExtBridgeResumeFromSafeMode(context.Background(), true)
	if svc.extBridgeListenPort() != 28871 || !extbridge.IsOurPACURL(livePAC, 28871) {
		t.Fatalf("expected resume to restart listener & re-apply silent PAC: port=%d pac=%q", svc.extBridgeListenPort(), livePAC)
	}
}

func TestShortExtBridgeErrPreservesNonCodeColons(t *testing.T) {
	cases := []struct {
		in   string
		want string
	}{
		{"cert_install_failed: security: SecTrustSettingsSetTrustSettings: denied", "cert_install_failed"},
		{"sysproxy_apply_failed: networksetup exit 1", "sysproxy_apply_failed"},
		{"ext_bridge_port_in_use", "ext_bridge_port_in_use"},
		{"listen tcp 127.0.0.1:18080: bind: address already in use", "listen tcp 127.0.0.1:18080: bind: address already in use"},
		{"open /tmp/x: permission denied", "open /tmp/x: permission denied"},
		{"https://example.com:8443: dial timeout", "https://example.com:8443: dial timeout"},
	}
	for _, tc := range cases {
		if got := shortExtBridgeErr(fmt.Errorf("%s", tc.in)); got != tc.want {
			t.Errorf("shortExtBridgeErr(%q) = %q, want %q", tc.in, got, tc.want)
		}
	}
}
