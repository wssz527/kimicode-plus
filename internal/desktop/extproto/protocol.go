package extproto

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"net"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"enhancedkimi/internal/extbridge"
)

const ChatTimeout = 5 * time.Minute

// ModelSpec carries the subset of model metadata needed for upstream request
// translation (Anthropic max_tokens and adaptive thinking hints).
type ModelSpec struct {
	MaxOutputSize    *int64
	AdaptiveThinking *bool
}

// Target describes a resolved upstream provider destination for a model key.
type Target struct {
	ModelKey      string
	ProviderID    string
	UpstreamModel string
	Protocol      string
	BaseURL       string
	Secret        string
	CustomHeaders map[string]string
	Model         ModelSpec
	IsManagedKimi bool
}

// Handler translates OpenAI Chat Completions requests from internal/extbridge
// into openai / anthropic / responses / gemini upstream calls and streams or
// buffers OpenAI-compatible responses back to the browser extension.
type Handler struct {
	HTTPClient          func() *http.Client
	ResolveTarget       func(ctx context.Context, modelKey string) (Target, error)
	RefreshManagedToken func(ctx context.Context, currentSecret string) (string, bool)
	MaxBodyBytes        int64
}

// NewHTTPClient creates an HTTP client and transport that respects environment
// proxies while bypassing any proxy pointing back at the local extbridge port.
func NewHTTPClient(listenPort func() int) (*http.Client, *http.Transport) {
	tr := &http.Transport{
		Proxy: func(req *http.Request) (*url.URL, error) {
			u, err := http.ProxyFromEnvironment(req)
			if err != nil || u == nil {
				return u, err
			}
			if listenPort != nil {
				if selfPort := listenPort(); selfPort > 0 && IsSelfProxy(u, selfPort) {
					return nil, nil
				}
			}
			return u, nil
		},
		DialContext: (&net.Dialer{
			Timeout:   15 * time.Second,
			KeepAlive: 30 * time.Second,
		}).DialContext,
		ForceAttemptHTTP2:     true,
		MaxIdleConns:          32,
		IdleConnTimeout:       90 * time.Second,
		TLSHandshakeTimeout:   15 * time.Second,
		ExpectContinueTimeout: 1 * time.Second,
	}
	client := &http.Client{
		Transport: tr,
		Timeout:   ChatTimeout,
		CheckRedirect: func(*http.Request, []*http.Request) error {
			return http.ErrUseLastResponse
		},
	}
	return client, tr
}

// IsSelfProxy reports whether u points to a loopback address on selfPort.
func IsSelfProxy(u *url.URL, selfPort int) bool {
	if u == nil || selfPort <= 0 {
		return false
	}
	p, err := strconv.Atoi(u.Port())
	if err != nil || p != selfPort {
		return false
	}
	h := strings.ToLower(strings.TrimSpace(u.Hostname()))
	if h == "localhost" {
		return true
	}
	ip := net.ParseIP(h)
	return ip != nil && ip.IsLoopback()
}

// ValidateEndpoint restricts upstream provider endpoints to HTTPS or loopback HTTP.
func ValidateEndpoint(rawURL string) error {
	u, err := url.Parse(rawURL)
	if err != nil || u.Hostname() == "" || u.User != nil || u.Fragment != "" {
		return errors.New("供应商接口地址无效")
	}
	if strings.EqualFold(u.Scheme, "https") {
		return nil
	}
	if strings.EqualFold(u.Scheme, "http") {
		h := strings.ToLower(u.Hostname())
		ip := net.ParseIP(h)
		if h == "localhost" || (ip != nil && ip.IsLoopback()) {
			return nil
		}
	}
	return errors.New("供应商接口仅支持 HTTPS 或本机回环 HTTP")
}

func (h Handler) httpClient() *http.Client {
	if h.HTTPClient != nil {
		if c := h.HTTPClient(); c != nil {
			return c
		}
	}
	c, _ := NewHTTPClient(nil)
	return c
}

// ServeChat accepts an OpenAI Chat Completions HTTP request from internal/extbridge
// and forwards it across openai / anthropic / responses / gemini upstreams.
func (h Handler) ServeChat(w http.ResponseWriter, r *http.Request, modelKey string) {
	maxBytes := h.MaxBodyBytes
	if maxBytes <= 0 {
		maxBytes = extbridge.MaxChatBodyBytes
	}
	body, err := io.ReadAll(io.LimitReader(r.Body, maxBytes+1))
	if err != nil {
		writeExtBridgeOpenAIError(w, http.StatusBadRequest, "invalid_request_error", "读取请求内容失败。")
		return
	}
	if int64(len(body)) > maxBytes {
		writeExtBridgeOpenAIError(w, http.StatusRequestEntityTooLarge, "request_too_large", "请求体超过大小限制。")
		return
	}
	var payload map[string]any
	dec := json.NewDecoder(bytes.NewReader(body))
	dec.UseNumber()
	if err := dec.Decode(&payload); err != nil || payload == nil {
		writeExtBridgeOpenAIError(w, http.StatusBadRequest, "invalid_request_error", "请求体不是有效 JSON。")
		return
	}
	if h.ResolveTarget == nil {
		writeExtBridgeOpenAIError(w, http.StatusServiceUnavailable, "ext_bridge_target_error", "模型路由服务不可用。")
		return
	}
	target, err := h.ResolveTarget(r.Context(), modelKey)
	if err != nil {
		writeExtBridgeOpenAIError(w, http.StatusBadGateway, "ext_bridge_target_error", err.Error())
		return
	}
	stream, _ := payload["stream"].(bool)

	switch target.Protocol {
	case "openai":
		h.serveOpenAI(w, r, target, payload, stream)
	case "anthropic":
		h.serveAnthropic(w, r, target, payload, stream)
	case "responses":
		h.serveResponses(w, r, target, payload, stream)
	case "gemini":
		h.serveGemini(w, r, target, payload, stream)
	default:
		writeExtBridgeOpenAIError(w, http.StatusNotImplemented, "unsupported_protocol", "暂不支持该供应商协议："+target.Protocol)
	}
}

func (h Handler) applyHeaders(req *http.Request, target Target, stream bool) {
	req.Header.Set("Content-Type", "application/json")
	if stream {
		req.Header.Set("Accept", "text/event-stream")
	} else {
		req.Header.Set("Accept", "application/json")
	}
	if target.Secret != "" {
		switch target.Protocol {
		case "anthropic":
			req.Header.Set("x-api-key", target.Secret)
		case "gemini":
			req.Header.Set("x-goog-api-key", target.Secret)
		default:
			req.Header.Set("Authorization", "Bearer "+target.Secret)
		}
	}
	if target.Protocol == "anthropic" {
		req.Header.Set("anthropic-version", "2023-06-01")
	}
	for name, value := range target.CustomHeaders {
		switch http.CanonicalHeaderKey(name) {
		case "Host", "Content-Length", "Transfer-Encoding", "Connection", "Proxy-Authorization", "Accept", "Content-Type", "Authorization", "X-Api-Key", "X-Goog-Api-Key":
			continue
		}
		req.Header.Set(name, value)
	}
}

func writeExtBridgeOpenAIError(w http.ResponseWriter, status int, code, msg string) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(map[string]any{
		"error": map[string]any{
			"message": msg,
			"type":    "kimicode_ext_bridge_error",
			"code":    code,
		},
	})
}

func writeSSEChunk(w http.ResponseWriter, flusher http.Flusher, payload any) error {
	raw, err := json.Marshal(payload)
	if err != nil {
		return err
	}
	if _, err := w.Write([]byte("data: ")); err != nil {
		return err
	}
	if _, err := w.Write(raw); err != nil {
		return err
	}
	if _, err := w.Write([]byte("\n\n")); err != nil {
		return err
	}
	if flusher != nil {
		flusher.Flush()
	}
	return nil
}

func writeSSEDone(w http.ResponseWriter, flusher http.Flusher) {
	_, _ = io.WriteString(w, "data: [DONE]\n\n")
	if flusher != nil {
		flusher.Flush()
	}
}

func startSSEHeaders(w http.ResponseWriter) http.Flusher {
	w.Header().Set("Content-Type", "text/event-stream; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Connection", "keep-alive")
	w.WriteHeader(http.StatusOK)
	flusher, _ := w.(http.Flusher)
	if flusher != nil {
		flusher.Flush()
	}
	return flusher
}

func firstNonEmpty(values ...string) string {
	for _, v := range values {
		if s := strings.TrimSpace(v); s != "" {
			return s
		}
	}
	return ""
}

// ---------- 1. OpenAI / Kimi native byte-streaming passthrough ----------

func (h Handler) serveOpenAI(w http.ResponseWriter, r *http.Request, target Target, payload map[string]any, stream bool) {
	endpoint := target.BaseURL
	if !strings.HasSuffix(endpoint, "/chat/completions") {
		endpoint += "/chat/completions"
	}
	if err := ValidateEndpoint(endpoint); err != nil {
		writeExtBridgeOpenAIError(w, http.StatusBadGateway, "invalid_endpoint", err.Error())
		return
	}
	payload["model"] = target.UpstreamModel
	encoded, err := json.Marshal(payload)
	if err != nil {
		writeExtBridgeOpenAIError(w, http.StatusInternalServerError, "encode_error", "构造上游请求失败。")
		return
	}

	client := h.httpClient()
	doOnce := func(t Target) (*http.Response, error) {
		upReq, err := http.NewRequestWithContext(r.Context(), http.MethodPost, endpoint, bytes.NewReader(encoded))
		if err != nil {
			return nil, err
		}
		upReq.ContentLength = int64(len(encoded))
		h.applyHeaders(upReq, t, stream)
		return client.Do(upReq)
	}

	resp, err := doOnce(target)
	if err != nil {
		writeExtBridgeOpenAIError(w, http.StatusBadGateway, "upstream_unreachable", "连接上游模型服务失败："+err.Error())
		return
	}

	// Managed Kimi Code 401 guard: NEVER refresh refresh_token directly.
	// If KAP is online, ask official Kimi Code via readOfficialUserInfo once so
	// official client handles token freshness, then re-read access_token and retry once.
	if resp.StatusCode == http.StatusUnauthorized && target.IsManagedKimi {
		_ = resp.Body.Close()
		if h.RefreshManagedToken != nil {
			if refreshed, ok := h.RefreshManagedToken(r.Context(), target.Secret); ok && strings.TrimSpace(refreshed) != "" && strings.TrimSpace(refreshed) != target.Secret {
				target.Secret = strings.TrimSpace(refreshed)
				resp, err = doOnce(target)
				if err != nil {
					writeExtBridgeOpenAIError(w, http.StatusBadGateway, "upstream_unreachable", "连接上游模型服务失败："+err.Error())
					return
				}
			} else {
				writeExtBridgeOpenAIError(w, http.StatusUnauthorized, "kimi_code_auth_expired", "Kimi Code 登录态已过期，请打开 Kimi Code 客户端刷新登录态或改选第三方 API Key 模型。")
				return
			}
		} else {
			writeExtBridgeOpenAIError(w, http.StatusUnauthorized, "kimi_code_auth_expired", "Kimi Code 登录态已过期，请打开 Kimi Code 客户端刷新登录态或改选第三方 API Key 模型。")
			return
		}
	}
	defer resp.Body.Close()

	ct := resp.Header.Get("Content-Type")
	if ct == "" {
		if stream && resp.StatusCode == http.StatusOK {
			ct = "text/event-stream; charset=utf-8"
		} else {
			ct = "application/json; charset=utf-8"
		}
	}
	w.Header().Set("Content-Type", ct)
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(resp.StatusCode)

	flusher, canFlush := w.(http.Flusher)
	isEventStream := strings.Contains(strings.ToLower(ct), "text/event-stream")
	if !isEventStream || !canFlush {
		_, _ = io.Copy(w, resp.Body)
		return
	}
	buf := make([]byte, 4096)
	for {
		n, readErr := resp.Body.Read(buf)
		if n > 0 {
			if _, writeErr := w.Write(buf[:n]); writeErr != nil {
				return
			}
			flusher.Flush()
		}
		if readErr != nil {
			return
		}
	}
}

// ---------- 2. Anthropic Messages ⇄ OpenAI Chat Completions ----------

func anthropicMessagesEndpoint(baseURL string) string {
	trimmed := strings.TrimRight(strings.TrimSpace(baseURL), "/")
	if strings.HasSuffix(trimmed, "/v1") {
		return trimmed + "/messages"
	}
	if strings.HasSuffix(trimmed, "/messages") {
		return trimmed
	}
	return trimmed + "/v1/messages"
}

func (h Handler) serveAnthropic(w http.ResponseWriter, r *http.Request, target Target, payload map[string]any, stream bool) {
	endpoint := anthropicMessagesEndpoint(target.BaseURL)
	if err := ValidateEndpoint(endpoint); err != nil {
		writeExtBridgeOpenAIError(w, http.StatusBadGateway, "invalid_endpoint", err.Error())
		return
	}
	anthBody, err := toAnthropicChatRequest(payload, target.UpstreamModel, target.Model, stream)
	if err != nil {
		writeExtBridgeOpenAIError(w, http.StatusBadRequest, "invalid_request_error", err.Error())
		return
	}
	encoded, err := json.Marshal(anthBody)
	if err != nil {
		writeExtBridgeOpenAIError(w, http.StatusInternalServerError, "encode_error", "构造 Anthropic 请求失败。")
		return
	}
	upReq, err := http.NewRequestWithContext(r.Context(), http.MethodPost, endpoint, bytes.NewReader(encoded))
	if err != nil {
		writeExtBridgeOpenAIError(w, http.StatusInternalServerError, "encode_error", "构造 Anthropic 请求失败。")
		return
	}
	upReq.ContentLength = int64(len(encoded))
	h.applyHeaders(upReq, target, stream)

	resp, err := h.httpClient().Do(upReq)
	if err != nil {
		writeExtBridgeOpenAIError(w, http.StatusBadGateway, "upstream_unreachable", "连接 Anthropic 上游失败："+err.Error())
		return
	}
	defer resp.Body.Close()

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		rawErr, _ := io.ReadAll(io.LimitReader(resp.Body, 512<<10))
		msg := extractUpstreamErrorMessage(rawErr, fmt.Sprintf("Anthropic 上游返回 HTTP %d", resp.StatusCode))
		writeExtBridgeOpenAIError(w, resp.StatusCode, "upstream_error", msg)
		return
	}

	if !stream {
		raw, err := io.ReadAll(io.LimitReader(resp.Body, 16<<20))
		if err != nil {
			writeExtBridgeOpenAIError(w, http.StatusBadGateway, "upstream_read_error", "读取 Anthropic 响应失败。")
			return
		}
		out, err := fromAnthropicChatResponse(raw, target.ModelKey)
		if err != nil {
			writeExtBridgeOpenAIError(w, http.StatusBadGateway, "upstream_invalid_json", err.Error())
			return
		}
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		w.Header().Set("Cache-Control", "no-store")
		w.WriteHeader(http.StatusOK)
		_ = json.NewEncoder(w).Encode(out)
		return
	}

	streamAnthropicAsOpenAI(w, resp.Body, target.ModelKey)
}

func toAnthropicChatRequest(payload map[string]any, upstreamModel string, mc ModelSpec, stream bool) (map[string]any, error) {
	rawMsgs, _ := payload["messages"].([]any)
	if len(rawMsgs) == 0 {
		return nil, errors.New("messages 不能为空")
	}
	var systemParts []string
	var outMsgs []map[string]any
	var pendingToolResults []map[string]any

	flushToolResults := func() {
		if len(pendingToolResults) == 0 {
			return
		}
		blocks := make([]any, len(pendingToolResults))
		for i, b := range pendingToolResults {
			blocks[i] = b
		}
		outMsgs = append(outMsgs, map[string]any{"role": "user", "content": blocks})
		pendingToolResults = nil
	}

	appendMsg := func(role string, blocks []any) {
		if len(blocks) == 0 {
			return
		}
		if len(outMsgs) > 0 && outMsgs[len(outMsgs)-1]["role"] == role {
			if prev, ok := outMsgs[len(outMsgs)-1]["content"].([]any); ok {
				outMsgs[len(outMsgs)-1]["content"] = append(prev, blocks...)
				return
			}
		}
		outMsgs = append(outMsgs, map[string]any{"role": role, "content": blocks})
	}

	for _, raw := range rawMsgs {
		msg, _ := raw.(map[string]any)
		if msg == nil {
			continue
		}
		role, _ := msg["role"].(string)
		switch role {
		case "system", "developer":
			if t := extractChatContentText(msg["content"]); t != "" {
				systemParts = append(systemParts, t)
			}
		case "tool":
			callID, _ := msg["tool_call_id"].(string)
			if callID == "" {
				callID = "tool_call"
			}
			pendingToolResults = append(pendingToolResults, map[string]any{
				"type":        "tool_result",
				"tool_use_id": callID,
				"content":     extractChatContentText(msg["content"]),
			})
		case "user":
			flushToolResults()
			blocks := chatContentToAnthropicBlocks(msg["content"])
			if len(blocks) == 0 {
				blocks = []any{map[string]any{"type": "text", "text": ""}}
			}
			appendMsg("user", blocks)
		case "assistant":
			flushToolResults()
			blocks := chatContentToAnthropicBlocks(msg["content"])
			if tcs, ok := msg["tool_calls"].([]any); ok {
				for idx, rawTC := range tcs {
					tc, _ := rawTC.(map[string]any)
					if tc == nil {
						continue
					}
					fn, _ := tc["function"].(map[string]any)
					name, _ := fn["name"].(string)
					if name == "" {
						continue
					}
					id, _ := tc["id"].(string)
					if id == "" {
						id = fmt.Sprintf("toolu_%d", idx)
					}
					argsStr, _ := fn["arguments"].(string)
					inputObj := map[string]any{}
					if strings.TrimSpace(argsStr) != "" {
						_ = json.Unmarshal([]byte(argsStr), &inputObj)
					}
					blocks = append(blocks, map[string]any{
						"type":  "tool_use",
						"id":    id,
						"name":  name,
						"input": inputObj,
					})
				}
			}
			if len(blocks) > 0 {
				appendMsg("assistant", blocks)
			}
		}
	}
	flushToolResults()
	if len(outMsgs) == 0 {
		return nil, errors.New("未包含可转发的对话消息")
	}

	maxTokens := int64(8192)
	if mc.MaxOutputSize != nil && *mc.MaxOutputSize > 0 {
		maxTokens = *mc.MaxOutputSize
	}
	if n, ok := jsonNumberInt64(payload["max_completion_tokens"]); ok && n > 0 {
		maxTokens = n
	} else if n, ok := jsonNumberInt64(payload["max_tokens"]); ok && n > 0 {
		maxTokens = n
	}

	body := map[string]any{
		"model":      upstreamModel,
		"max_tokens": maxTokens,
		"messages":   outMsgs,
	}
	if stream {
		body["stream"] = true
	}
	if len(systemParts) > 0 {
		body["system"] = strings.Join(systemParts, "\n\n")
	}
	if tools := openaiToolsToAnthropic(payload["tools"]); len(tools) > 0 {
		body["tools"] = tools
		if choice := openaiToolChoiceToAnthropic(payload["tool_choice"]); choice != nil {
			body["tool_choice"] = choice
		}
	}
	if stops := openaiStopToStrings(payload["stop"]); len(stops) > 0 {
		body["stop_sequences"] = stops
	}
	if temp, ok := jsonNumberFloat(payload["temperature"]); ok {
		body["temperature"] = math.Min(1, math.Max(0, temp))
	}
	if topP, ok := jsonNumberFloat(payload["top_p"]); ok {
		body["top_p"] = math.Min(1, math.Max(0, topP))
	}
	if effort := strings.ToLower(strings.TrimSpace(stringVal(payload["reasoning_effort"]))); effort != "" && effort != "none" && effort != "off" {
		if mc.AdaptiveThinking != nil && *mc.AdaptiveThinking {
			body["thinking"] = map[string]any{"type": "adaptive"}
			switch effort {
			case "low", "medium", "high", "xhigh", "max":
				body["output_config"] = map[string]any{"effort": effort}
			}
		} else {
			budget := int64(4096)
			switch effort {
			case "low", "minimal":
				budget = 2048
			case "medium":
				budget = 4096
			case "high":
				budget = 8192
			case "xhigh", "max":
				budget = 16384
			}
			if maxTokens <= budget {
				maxTokens = budget + 4096
				body["max_tokens"] = maxTokens
			}
			body["thinking"] = map[string]any{"type": "enabled", "budget_tokens": budget}
		}
		delete(body, "temperature")
		delete(body, "top_p")
	}
	return body, nil
}

func chatContentToAnthropicBlocks(content any) []any {
	switch v := content.(type) {
	case string:
		if v == "" {
			return nil
		}
		return []any{map[string]any{"type": "text", "text": v}}
	case []any:
		var out []any
		for _, item := range v {
			part, _ := item.(map[string]any)
			if part == nil {
				continue
			}
			typ, _ := part["type"].(string)
			switch typ {
			case "text", "input_text":
				if txt, _ := part["text"].(string); txt != "" {
					out = append(out, map[string]any{"type": "text", "text": txt})
				}
			case "image_url", "input_image":
				u := extractImageURL(part)
				if u == "" {
					continue
				}
				if mime, b64, ok := parseDataURL(u); ok {
					out = append(out, map[string]any{
						"type": "image",
						"source": map[string]any{
							"type":       "base64",
							"media_type": mime,
							"data":       b64,
						},
					})
				} else if strings.HasPrefix(u, "https://") || strings.HasPrefix(u, "http://") {
					out = append(out, map[string]any{
						"type":   "image",
						"source": map[string]any{"type": "url", "url": u},
					})
				}
			}
		}
		return out
	default:
		return nil
	}
}

func openaiToolsToAnthropic(raw any) []any {
	arr, ok := raw.([]any)
	if !ok || len(arr) == 0 {
		return nil
	}
	out := make([]any, 0, len(arr))
	for _, item := range arr {
		tool, _ := item.(map[string]any)
		if tool == nil {
			continue
		}
		fn, _ := tool["function"].(map[string]any)
		if fn == nil {
			continue
		}
		name, _ := fn["name"].(string)
		if name == "" {
			continue
		}
		schema, _ := fn["parameters"].(map[string]any)
		if schema == nil {
			schema = map[string]any{"type": "object", "properties": map[string]any{}}
		}
		entry := map[string]any{
			"name":         name,
			"input_schema": schema,
		}
		if desc, _ := fn["description"].(string); desc != "" {
			entry["description"] = desc
		}
		out = append(out, entry)
	}
	return out
}

func openaiToolChoiceToAnthropic(raw any) any {
	switch v := raw.(type) {
	case string:
		switch v {
		case "auto":
			return map[string]any{"type": "auto"}
		case "required":
			return map[string]any{"type": "any"}
		case "none":
			return map[string]any{"type": "none"}
		}
	case map[string]any:
		if fn, ok := v["function"].(map[string]any); ok {
			if name, _ := fn["name"].(string); name != "" {
				return map[string]any{"type": "tool", "name": name}
			}
		}
	}
	return nil
}

func mapAnthropicStopReason(reason string) string {
	switch reason {
	case "end_turn", "stop_sequence", "pause_turn":
		return "stop"
	case "max_tokens":
		return "length"
	case "tool_use":
		return "tool_calls"
	case "refusal":
		return "content_filter"
	default:
		if reason == "" {
			return "stop"
		}
		return reason
	}
}

func fromAnthropicChatResponse(raw []byte, modelKey string) (map[string]any, error) {
	var doc map[string]any
	dec := json.NewDecoder(bytes.NewReader(raw))
	dec.UseNumber()
	if err := dec.Decode(&doc); err != nil || doc == nil {
		return nil, errors.New("Anthropic 返回了无效 JSON")
	}
	id := stringVal(doc["id"])
	if id == "" {
		id = fmt.Sprintf("chatcmpl-anth-%d", time.Now().UnixNano())
	}
	var text strings.Builder
	var reasoning strings.Builder
	var toolCalls []any
	if blocks, ok := doc["content"].([]any); ok {
		for idx, rawBlock := range blocks {
			b, _ := rawBlock.(map[string]any)
			if b == nil {
				continue
			}
			switch stringVal(b["type"]) {
			case "text":
				text.WriteString(stringVal(b["text"]))
			case "thinking":
				reasoning.WriteString(stringVal(b["thinking"]))
			case "tool_use":
				callID := stringVal(b["id"])
				if callID == "" {
					callID = fmt.Sprintf("call_%d", idx)
				}
				argsBytes, _ := json.Marshal(b["input"])
				toolCalls = append(toolCalls, map[string]any{
					"id":   callID,
					"type": "function",
					"function": map[string]any{
						"name":      stringVal(b["name"]),
						"arguments": string(argsBytes),
					},
				})
			}
		}
	}
	msg := map[string]any{
		"role":    "assistant",
		"content": text.String(),
	}
	if reasoning.Len() > 0 {
		msg["reasoning_content"] = reasoning.String()
	}
	if len(toolCalls) > 0 {
		msg["tool_calls"] = toolCalls
	}
	out := map[string]any{
		"id":      id,
		"object":  "chat.completion",
		"created": time.Now().Unix(),
		"model":   modelKey,
		"choices": []any{
			map[string]any{
				"index":         0,
				"message":       msg,
				"finish_reason": mapAnthropicStopReason(stringVal(doc["stop_reason"])),
			},
		},
	}
	if usage := anthropicUsageToOpenAI(doc["usage"]); usage != nil {
		out["usage"] = usage
	}
	return out, nil
}

func anthropicUsageToOpenAI(raw any) map[string]any {
	u, ok := raw.(map[string]any)
	if !ok || u == nil {
		return nil
	}
	inTok, _ := jsonNumberInt64(u["input_tokens"])
	cacheRead, _ := jsonNumberInt64(u["cache_read_input_tokens"])
	cacheCreate, _ := jsonNumberInt64(u["cache_creation_input_tokens"])
	outTok, _ := jsonNumberInt64(u["output_tokens"])
	prompt := inTok + cacheRead + cacheCreate
	return map[string]any{
		"prompt_tokens":     prompt,
		"completion_tokens": outTok,
		"total_tokens":      prompt + outTok,
	}
}

func streamAnthropicAsOpenAI(w http.ResponseWriter, body io.Reader, modelKey string) {
	flusher := startSSEHeaders(w)
	created := time.Now().Unix()
	msgID := fmt.Sprintf("chatcmpl-anth-%d", time.Now().UnixNano())
	finishReason := "stop"
	sentRole := false
	toolIndexByBlock := map[int]int{}
	toolCount := 0
	usageMap := map[string]any{}

	emitDelta := func(delta map[string]any, finish any) {
		if !sentRole {
			delta["role"] = "assistant"
			sentRole = true
		}
		_ = writeSSEChunk(w, flusher, map[string]any{
			"id":      msgID,
			"object":  "chat.completion.chunk",
			"created": created,
			"model":   modelKey,
			"choices": []any{
				map[string]any{
					"index":         0,
					"delta":         delta,
					"finish_reason": finish,
				},
			},
		})
	}

	readSSEEvents(body, func(eventName, data string) bool {
		if data == "" || data == "[DONE]" {
			return true
		}
		var doc map[string]any
		dec := json.NewDecoder(strings.NewReader(data))
		dec.UseNumber()
		if err := dec.Decode(&doc); err != nil || doc == nil {
			return true
		}
		typ := eventName
		if typ == "" {
			typ = stringVal(doc["type"])
		}
		switch typ {
		case "message_start":
			if msg, ok := doc["message"].(map[string]any); ok {
				if id := stringVal(msg["id"]); id != "" {
					msgID = id
				}
				if u, ok := msg["usage"].(map[string]any); ok {
					for k, v := range u {
						usageMap[k] = v
					}
				}
			}
		case "content_block_start":
			idx, _ := jsonNumberInt64(doc["index"])
			block, _ := doc["content_block"].(map[string]any)
			if block == nil {
				return true
			}
			switch stringVal(block["type"]) {
			case "tool_use":
				tIdx := toolCount
				toolCount++
				toolIndexByBlock[int(idx)] = tIdx
				callID := stringVal(block["id"])
				if callID == "" {
					callID = fmt.Sprintf("call_%d", tIdx)
				}
				argsStr := ""
				if inp, ok := block["input"].(map[string]any); ok && len(inp) > 0 {
					if b, err := json.Marshal(inp); err == nil {
						argsStr = string(b)
					}
				}
				emitDelta(map[string]any{
					"tool_calls": []any{
						map[string]any{
							"index": tIdx,
							"id":    callID,
							"type":  "function",
							"function": map[string]any{
								"name":      stringVal(block["name"]),
								"arguments": argsStr,
							},
						},
					},
				}, nil)
			case "text":
				if txt := stringVal(block["text"]); txt != "" {
					emitDelta(map[string]any{"content": txt}, nil)
				}
			case "thinking":
				if th := stringVal(block["thinking"]); th != "" {
					emitDelta(map[string]any{"reasoning_content": th}, nil)
				}
			}
		case "content_block_delta":
			idx, _ := jsonNumberInt64(doc["index"])
			delta, _ := doc["delta"].(map[string]any)
			if delta == nil {
				return true
			}
			switch stringVal(delta["type"]) {
			case "text_delta":
				if txt := stringVal(delta["text"]); txt != "" {
					emitDelta(map[string]any{"content": txt}, nil)
				}
			case "thinking_delta":
				if th := stringVal(delta["thinking"]); th != "" {
					emitDelta(map[string]any{"reasoning_content": th}, nil)
				}
			case "input_json_delta":
				if partial := stringVal(delta["partial_json"]); partial != "" {
					tIdx := toolIndexByBlock[int(idx)]
					emitDelta(map[string]any{
						"tool_calls": []any{
							map[string]any{
								"index": tIdx,
								"function": map[string]any{
									"arguments": partial,
								},
							},
						},
					}, nil)
				}
			}
		case "message_delta":
			if d, ok := doc["delta"].(map[string]any); ok {
				if sr := stringVal(d["stop_reason"]); sr != "" {
					finishReason = mapAnthropicStopReason(sr)
				}
			}
			if u, ok := doc["usage"].(map[string]any); ok {
				for k, v := range u {
					usageMap[k] = v
				}
			}
		case "message_stop":
			return false
		}
		return true
	})

	finalChunk := map[string]any{
		"id":      msgID,
		"object":  "chat.completion.chunk",
		"created": created,
		"model":   modelKey,
		"choices": []any{
			map[string]any{
				"index":         0,
				"delta":         map[string]any{},
				"finish_reason": finishReason,
			},
		},
	}
	if len(usageMap) > 0 {
		if u := anthropicUsageToOpenAI(usageMap); u != nil {
			finalChunk["usage"] = u
		}
	}
	_ = writeSSEChunk(w, flusher, finalChunk)
	writeSSEDone(w, flusher)
}

// ---------- 3. OpenAI Responses API ⇄ OpenAI Chat Completions ----------

func (h Handler) serveResponses(w http.ResponseWriter, r *http.Request, target Target, payload map[string]any, stream bool) {
	endpoint := target.BaseURL
	if !strings.HasSuffix(endpoint, "/responses") {
		endpoint += "/responses"
	}
	if err := ValidateEndpoint(endpoint); err != nil {
		writeExtBridgeOpenAIError(w, http.StatusBadGateway, "invalid_endpoint", err.Error())
		return
	}
	respBody, err := toResponsesChatRequest(payload, target.UpstreamModel, stream)
	if err != nil {
		writeExtBridgeOpenAIError(w, http.StatusBadRequest, "invalid_request_error", err.Error())
		return
	}
	encoded, err := json.Marshal(respBody)
	if err != nil {
		writeExtBridgeOpenAIError(w, http.StatusInternalServerError, "encode_error", "构造 Responses 请求失败。")
		return
	}
	upReq, err := http.NewRequestWithContext(r.Context(), http.MethodPost, endpoint, bytes.NewReader(encoded))
	if err != nil {
		writeExtBridgeOpenAIError(w, http.StatusInternalServerError, "encode_error", "构造 Responses 请求失败。")
		return
	}
	upReq.ContentLength = int64(len(encoded))
	h.applyHeaders(upReq, target, stream)

	resp, err := h.httpClient().Do(upReq)
	if err != nil {
		writeExtBridgeOpenAIError(w, http.StatusBadGateway, "upstream_unreachable", "连接 Responses 上游失败："+err.Error())
		return
	}
	defer resp.Body.Close()

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		rawErr, _ := io.ReadAll(io.LimitReader(resp.Body, 512<<10))
		msg := extractUpstreamErrorMessage(rawErr, fmt.Sprintf("Responses 上游返回 HTTP %d", resp.StatusCode))
		writeExtBridgeOpenAIError(w, resp.StatusCode, "upstream_error", msg)
		return
	}

	if !stream {
		raw, err := io.ReadAll(io.LimitReader(resp.Body, 16<<20))
		if err != nil {
			writeExtBridgeOpenAIError(w, http.StatusBadGateway, "upstream_read_error", "读取 Responses 响应失败。")
			return
		}
		out, err := fromResponsesChatResponse(raw, target.ModelKey)
		if err != nil {
			writeExtBridgeOpenAIError(w, http.StatusBadGateway, "upstream_invalid_json", err.Error())
			return
		}
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		w.Header().Set("Cache-Control", "no-store")
		w.WriteHeader(http.StatusOK)
		_ = json.NewEncoder(w).Encode(out)
		return
	}

	streamResponsesAsOpenAI(w, resp.Body, target.ModelKey)
}

func toResponsesChatRequest(payload map[string]any, upstreamModel string, stream bool) (map[string]any, error) {
	rawMsgs, _ := payload["messages"].([]any)
	if len(rawMsgs) == 0 {
		return nil, errors.New("messages 不能为空")
	}
	var instructions []string
	var inputItems []any
	for _, raw := range rawMsgs {
		msg, _ := raw.(map[string]any)
		if msg == nil {
			continue
		}
		role := stringVal(msg["role"])
		switch role {
		case "system", "developer":
			if txt := extractChatContentText(msg["content"]); txt != "" {
				instructions = append(instructions, txt)
			}
		case "user":
			parts := chatContentToResponsesParts(msg["content"], true)
			if len(parts) == 0 {
				parts = []any{map[string]any{"type": "input_text", "text": ""}}
			}
			inputItems = append(inputItems, map[string]any{
				"type":    "message",
				"role":    "user",
				"content": parts,
			})
		case "assistant":
			if parts := chatContentToResponsesParts(msg["content"], false); len(parts) > 0 {
				inputItems = append(inputItems, map[string]any{
					"type":    "message",
					"role":    "assistant",
					"content": parts,
				})
			}
			if tcs, ok := msg["tool_calls"].([]any); ok {
				for idx, rawTC := range tcs {
					tc, _ := rawTC.(map[string]any)
					if tc == nil {
						continue
					}
					fn, _ := tc["function"].(map[string]any)
					name := stringVal(fn["name"])
					if name == "" {
						continue
					}
					callID := stringVal(tc["id"])
					if callID == "" {
						callID = fmt.Sprintf("call_%d", idx)
					}
					args := stringVal(fn["arguments"])
					if args == "" {
						args = "{}"
					}
					inputItems = append(inputItems, map[string]any{
						"type":      "function_call",
						"call_id":   callID,
						"name":      name,
						"arguments": args,
					})
				}
			}
		case "tool":
			callID := stringVal(msg["tool_call_id"])
			if callID == "" {
				callID = "call_0"
			}
			inputItems = append(inputItems, map[string]any{
				"type":    "function_call_output",
				"call_id": callID,
				"output":  extractChatContentText(msg["content"]),
			})
		}
	}

	body := map[string]any{
		"model":  upstreamModel,
		"input":  inputItems,
		"store":  false,
		"stream": stream,
	}
	if len(instructions) > 0 {
		body["instructions"] = strings.Join(instructions, "\n\n")
	}
	if n, ok := jsonNumberInt64(payload["max_completion_tokens"]); ok && n > 0 {
		body["max_output_tokens"] = n
	} else if n, ok := jsonNumberInt64(payload["max_tokens"]); ok && n > 0 {
		body["max_output_tokens"] = n
	}
	if temp, ok := jsonNumberFloat(payload["temperature"]); ok {
		body["temperature"] = temp
	}
	if topP, ok := jsonNumberFloat(payload["top_p"]); ok {
		body["top_p"] = topP
	}
	if effort := strings.ToLower(strings.TrimSpace(stringVal(payload["reasoning_effort"]))); effort != "" && effort != "none" && effort != "off" {
		body["reasoning"] = map[string]any{"effort": effort, "summary": "auto"}
	}
	if rawTools, ok := payload["tools"].([]any); ok && len(rawTools) > 0 {
		var tools []any
		for _, item := range rawTools {
			t, _ := item.(map[string]any)
			fn, _ := t["function"].(map[string]any)
			if fn == nil || stringVal(fn["name"]) == "" {
				continue
			}
			entry := map[string]any{
				"type": "function",
				"name": stringVal(fn["name"]),
			}
			if desc := stringVal(fn["description"]); desc != "" {
				entry["description"] = desc
			}
			if params, ok := fn["parameters"].(map[string]any); ok {
				entry["parameters"] = params
			}
			tools = append(tools, entry)
		}
		if len(tools) > 0 {
			body["tools"] = tools
		}
	}
	if tc, exists := payload["tool_choice"]; exists && tc != nil {
		switch v := tc.(type) {
		case string:
			body["tool_choice"] = v
		case map[string]any:
			if fn, ok := v["function"].(map[string]any); ok && stringVal(fn["name"]) != "" {
				body["tool_choice"] = map[string]any{"type": "function", "name": stringVal(fn["name"])}
			}
		}
	}
	return body, nil
}

func chatContentToResponsesParts(content any, isUser bool) []any {
	textType := "output_text"
	if isUser {
		textType = "input_text"
	}
	switch v := content.(type) {
	case string:
		if v == "" {
			return nil
		}
		return []any{map[string]any{"type": textType, "text": v}}
	case []any:
		var out []any
		for _, item := range v {
			part, _ := item.(map[string]any)
			if part == nil {
				continue
			}
			switch stringVal(part["type"]) {
			case "text", "input_text", "output_text":
				if txt := stringVal(part["text"]); txt != "" {
					out = append(out, map[string]any{"type": textType, "text": txt})
				}
			case "image_url", "input_image":
				if u := extractImageURL(part); u != "" && isUser {
					out = append(out, map[string]any{"type": "input_image", "image_url": u})
				}
			}
		}
		return out
	default:
		return nil
	}
}

func fromResponsesChatResponse(raw []byte, modelKey string) (map[string]any, error) {
	var doc map[string]any
	dec := json.NewDecoder(bytes.NewReader(raw))
	dec.UseNumber()
	if err := dec.Decode(&doc); err != nil || doc == nil {
		return nil, errors.New("Responses 上游返回了无效 JSON")
	}
	id := stringVal(doc["id"])
	if id == "" {
		id = fmt.Sprintf("chatcmpl-resp-%d", time.Now().UnixNano())
	}
	var text strings.Builder
	var reasoning strings.Builder
	var toolCalls []any
	if outputs, ok := doc["output"].([]any); ok {
		for idx, rawItem := range outputs {
			item, _ := rawItem.(map[string]any)
			if item == nil {
				continue
			}
			switch stringVal(item["type"]) {
			case "message":
				if parts, ok := item["content"].([]any); ok {
					for _, rawPart := range parts {
						p, _ := rawPart.(map[string]any)
						if p == nil {
							continue
						}
						if t := stringVal(p["text"]); t != "" {
							text.WriteString(t)
						}
					}
				}
			case "reasoning":
				if summaries, ok := item["summary"].([]any); ok {
					for _, s := range summaries {
						if sm, ok := s.(map[string]any); ok {
							if t := stringVal(sm["text"]); t != "" {
								reasoning.WriteString(t)
							}
						}
					}
				}
			case "function_call":
				callID := firstNonEmpty(stringVal(item["call_id"]), stringVal(item["id"]), fmt.Sprintf("call_%d", idx))
				toolCalls = append(toolCalls, map[string]any{
					"id":   callID,
					"type": "function",
					"function": map[string]any{
						"name":      stringVal(item["name"]),
						"arguments": stringVal(item["arguments"]),
					},
				})
			}
		}
	}
	if text.Len() == 0 {
		if ot := stringVal(doc["output_text"]); ot != "" {
			text.WriteString(ot)
		}
	}
	finish := "stop"
	if len(toolCalls) > 0 {
		finish = "tool_calls"
	} else if stringVal(doc["status"]) == "incomplete" {
		finish = "length"
	}
	msg := map[string]any{"role": "assistant", "content": text.String()}
	if reasoning.Len() > 0 {
		msg["reasoning_content"] = reasoning.String()
	}
	if len(toolCalls) > 0 {
		msg["tool_calls"] = toolCalls
	}
	out := map[string]any{
		"id":      id,
		"object":  "chat.completion",
		"created": time.Now().Unix(),
		"model":   modelKey,
		"choices": []any{
			map[string]any{"index": 0, "message": msg, "finish_reason": finish},
		},
	}
	if u := responsesUsageToOpenAI(doc["usage"]); u != nil {
		out["usage"] = u
	}
	return out, nil
}

func responsesUsageToOpenAI(raw any) map[string]any {
	u, ok := raw.(map[string]any)
	if !ok || u == nil {
		return nil
	}
	inTok, _ := jsonNumberInt64(u["input_tokens"])
	outTok, _ := jsonNumberInt64(u["output_tokens"])
	total, ok := jsonNumberInt64(u["total_tokens"])
	if !ok || total == 0 {
		total = inTok + outTok
	}
	return map[string]any{
		"prompt_tokens":     inTok,
		"completion_tokens": outTok,
		"total_tokens":      total,
	}
}

func streamResponsesAsOpenAI(w http.ResponseWriter, body io.Reader, modelKey string) {
	flusher := startSSEHeaders(w)
	created := time.Now().Unix()
	respID := fmt.Sprintf("chatcmpl-resp-%d", time.Now().UnixNano())
	sentRole := false
	finishReason := "stop"
	toolCount := 0
	toolIndexByItem := map[string]int{}
	var finalUsage map[string]any

	emitDelta := func(delta map[string]any) {
		if !sentRole {
			delta["role"] = "assistant"
			sentRole = true
		}
		_ = writeSSEChunk(w, flusher, map[string]any{
			"id":      respID,
			"object":  "chat.completion.chunk",
			"created": created,
			"model":   modelKey,
			"choices": []any{
				map[string]any{"index": 0, "delta": delta, "finish_reason": nil},
			},
		})
	}

	readSSEEvents(body, func(eventName, data string) bool {
		if data == "" || data == "[DONE]" {
			return true
		}
		var doc map[string]any
		dec := json.NewDecoder(strings.NewReader(data))
		dec.UseNumber()
		if err := dec.Decode(&doc); err != nil || doc == nil {
			return true
		}
		typ := eventName
		if typ == "" {
			typ = stringVal(doc["type"])
		}
		switch typ {
		case "response.created":
			if resp, ok := doc["response"].(map[string]any); ok {
				if id := stringVal(resp["id"]); id != "" {
					respID = id
				}
			}
		case "response.output_item.added":
			if item, ok := doc["item"].(map[string]any); ok && stringVal(item["type"]) == "function_call" {
				itemID := firstNonEmpty(stringVal(item["id"]), stringVal(item["call_id"]))
				callID := firstNonEmpty(stringVal(item["call_id"]), itemID, fmt.Sprintf("call_%d", toolCount))
				tIdx := toolCount
				toolCount++
				if itemID != "" {
					toolIndexByItem[itemID] = tIdx
				}
				finishReason = "tool_calls"
				emitDelta(map[string]any{
					"tool_calls": []any{
						map[string]any{
							"index": tIdx,
							"id":    callID,
							"type":  "function",
							"function": map[string]any{
								"name":      stringVal(item["name"]),
								"arguments": stringVal(item["arguments"]),
							},
						},
					},
				})
			}
		case "response.output_text.delta":
			if d := stringVal(doc["delta"]); d != "" {
				emitDelta(map[string]any{"content": d})
			}
		case "response.reasoning_summary_text.delta", "response.reasoning_text.delta":
			if d := stringVal(doc["delta"]); d != "" {
				emitDelta(map[string]any{"reasoning_content": d})
			}
		case "response.function_call_arguments.delta":
			if d := stringVal(doc["delta"]); d != "" {
				itemID := stringVal(doc["item_id"])
				tIdx, ok := toolIndexByItem[itemID]
				if !ok && toolCount > 0 {
					tIdx = toolCount - 1
				}
				emitDelta(map[string]any{
					"tool_calls": []any{
						map[string]any{
							"index":    tIdx,
							"function": map[string]any{"arguments": d},
						},
					},
				})
			}
		case "response.completed", "response.incomplete":
			if resp, ok := doc["response"].(map[string]any); ok {
				if u := responsesUsageToOpenAI(resp["usage"]); u != nil {
					finalUsage = u
				}
				if typ == "response.incomplete" && finishReason != "tool_calls" {
					finishReason = "length"
				}
			}
			return false
		case "response.failed":
			return false
		}
		return true
	})

	finalChunk := map[string]any{
		"id":      respID,
		"object":  "chat.completion.chunk",
		"created": created,
		"model":   modelKey,
		"choices": []any{
			map[string]any{"index": 0, "delta": map[string]any{}, "finish_reason": finishReason},
		},
	}
	if finalUsage != nil {
		finalChunk["usage"] = finalUsage
	}
	_ = writeSSEChunk(w, flusher, finalChunk)
	writeSSEDone(w, flusher)
}

// ---------- 4. Gemini API ⇄ OpenAI Chat Completions ----------

func geminiEndpoint(baseURL, upstreamModel string, stream bool) string {
	trimmed := strings.TrimRight(strings.TrimSpace(baseURL), "/")
	model := strings.TrimPrefix(strings.TrimSpace(upstreamModel), "models/")
	if stream {
		return trimmed + "/models/" + url.PathEscape(model) + ":streamGenerateContent?alt=sse"
	}
	return trimmed + "/models/" + url.PathEscape(model) + ":generateContent"
}

func (h Handler) serveGemini(w http.ResponseWriter, r *http.Request, target Target, payload map[string]any, stream bool) {
	endpoint := geminiEndpoint(target.BaseURL, target.UpstreamModel, stream)
	if err := ValidateEndpoint(endpoint); err != nil {
		writeExtBridgeOpenAIError(w, http.StatusBadGateway, "invalid_endpoint", err.Error())
		return
	}
	gemBody, err := toGeminiChatRequest(payload)
	if err != nil {
		writeExtBridgeOpenAIError(w, http.StatusBadRequest, "invalid_request_error", err.Error())
		return
	}
	encoded, err := json.Marshal(gemBody)
	if err != nil {
		writeExtBridgeOpenAIError(w, http.StatusInternalServerError, "encode_error", "构造 Gemini 请求失败。")
		return
	}
	upReq, err := http.NewRequestWithContext(r.Context(), http.MethodPost, endpoint, bytes.NewReader(encoded))
	if err != nil {
		writeExtBridgeOpenAIError(w, http.StatusInternalServerError, "encode_error", "构造 Gemini 请求失败。")
		return
	}
	upReq.ContentLength = int64(len(encoded))
	h.applyHeaders(upReq, target, stream)

	resp, err := h.httpClient().Do(upReq)
	if err != nil {
		writeExtBridgeOpenAIError(w, http.StatusBadGateway, "upstream_unreachable", "连接 Gemini 上游失败："+err.Error())
		return
	}
	defer resp.Body.Close()

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		rawErr, _ := io.ReadAll(io.LimitReader(resp.Body, 512<<10))
		msg := extractUpstreamErrorMessage(rawErr, fmt.Sprintf("Gemini 上游返回 HTTP %d", resp.StatusCode))
		writeExtBridgeOpenAIError(w, resp.StatusCode, "upstream_error", msg)
		return
	}

	if !stream {
		raw, err := io.ReadAll(io.LimitReader(resp.Body, 16<<20))
		if err != nil {
			writeExtBridgeOpenAIError(w, http.StatusBadGateway, "upstream_read_error", "读取 Gemini 响应失败。")
			return
		}
		out, err := fromGeminiChatResponse(raw, target.ModelKey)
		if err != nil {
			writeExtBridgeOpenAIError(w, http.StatusBadGateway, "upstream_invalid_json", err.Error())
			return
		}
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		w.Header().Set("Cache-Control", "no-store")
		w.WriteHeader(http.StatusOK)
		_ = json.NewEncoder(w).Encode(out)
		return
	}

	streamGeminiAsOpenAI(w, resp.Body, target.ModelKey)
}

func toGeminiChatRequest(payload map[string]any) (map[string]any, error) {
	rawMsgs, _ := payload["messages"].([]any)
	if len(rawMsgs) == 0 {
		return nil, errors.New("messages 不能为空")
	}
	var sysParts []string
	var contents []any
	callNameByID := map[string]string{}

	for _, raw := range rawMsgs {
		msg, _ := raw.(map[string]any)
		if msg == nil {
			continue
		}
		role := stringVal(msg["role"])
		switch role {
		case "system", "developer":
			if txt := extractChatContentText(msg["content"]); txt != "" {
				sysParts = append(sysParts, txt)
			}
		case "user":
			parts := chatContentToGeminiParts(msg["content"])
			if len(parts) == 0 {
				parts = []any{map[string]any{"text": ""}}
			}
			contents = append(contents, map[string]any{"role": "user", "parts": parts})
		case "assistant":
			parts := chatContentToGeminiParts(msg["content"])
			if tcs, ok := msg["tool_calls"].([]any); ok {
				for _, rawTC := range tcs {
					tc, _ := rawTC.(map[string]any)
					fn, _ := tc["function"].(map[string]any)
					name := stringVal(fn["name"])
					if name == "" {
						continue
					}
					if id := stringVal(tc["id"]); id != "" {
						callNameByID[id] = name
					}
					argsObj := map[string]any{}
					if argsStr := stringVal(fn["arguments"]); strings.TrimSpace(argsStr) != "" {
						_ = json.Unmarshal([]byte(argsStr), &argsObj)
					}
					parts = append(parts, map[string]any{
						"functionCall": map[string]any{
							"name": name,
							"args": argsObj,
						},
					})
				}
			}
			if len(parts) > 0 {
				contents = append(contents, map[string]any{"role": "model", "parts": parts})
			}
		case "tool":
			callID := stringVal(msg["tool_call_id"])
			name := firstNonEmpty(stringVal(msg["name"]), callNameByID[callID], "tool")
			contents = append(contents, map[string]any{
				"role": "user",
				"parts": []any{
					map[string]any{
						"functionResponse": map[string]any{
							"name":     name,
							"response": map[string]any{"result": extractChatContentText(msg["content"])},
						},
					},
				},
			})
		}
	}

	body := map[string]any{"contents": contents}
	if len(sysParts) > 0 {
		body["systemInstruction"] = map[string]any{
			"parts": []any{map[string]any{"text": strings.Join(sysParts, "\n\n")}},
		}
	}
	genCfg := map[string]any{}
	if n, ok := jsonNumberInt64(payload["max_completion_tokens"]); ok && n > 0 {
		genCfg["maxOutputTokens"] = n
	} else if n, ok := jsonNumberInt64(payload["max_tokens"]); ok && n > 0 {
		genCfg["maxOutputTokens"] = n
	}
	if temp, ok := jsonNumberFloat(payload["temperature"]); ok {
		genCfg["temperature"] = temp
	}
	if topP, ok := jsonNumberFloat(payload["top_p"]); ok {
		genCfg["topP"] = topP
	}
	if stops := openaiStopToStrings(payload["stop"]); len(stops) > 0 {
		genCfg["stopSequences"] = stops
	}
	if effort := strings.ToLower(strings.TrimSpace(stringVal(payload["reasoning_effort"]))); effort != "" && effort != "none" && effort != "off" {
		genCfg["thinkingConfig"] = map[string]any{"includeThoughts": true}
	}
	if len(genCfg) > 0 {
		body["generationConfig"] = genCfg
	}
	if rawTools, ok := payload["tools"].([]any); ok && len(rawTools) > 0 {
		var decls []any
		for _, item := range rawTools {
			t, _ := item.(map[string]any)
			fn, _ := t["function"].(map[string]any)
			if fn == nil || stringVal(fn["name"]) == "" {
				continue
			}
			decl := map[string]any{"name": stringVal(fn["name"])}
			if desc := stringVal(fn["description"]); desc != "" {
				decl["description"] = desc
			}
			if params, ok := fn["parameters"].(map[string]any); ok {
				decl["parameters"] = params
			}
			decls = append(decls, decl)
		}
		if len(decls) > 0 {
			body["tools"] = []any{map[string]any{"functionDeclarations": decls}}
		}
	}
	return body, nil
}

func chatContentToGeminiParts(content any) []any {
	switch v := content.(type) {
	case string:
		if v == "" {
			return nil
		}
		return []any{map[string]any{"text": v}}
	case []any:
		var out []any
		for _, item := range v {
			part, _ := item.(map[string]any)
			if part == nil {
				continue
			}
			switch stringVal(part["type"]) {
			case "text", "input_text":
				if txt := stringVal(part["text"]); txt != "" {
					out = append(out, map[string]any{"text": txt})
				}
			case "image_url", "input_image":
				if u := extractImageURL(part); u != "" {
					if mime, b64, ok := parseDataURL(u); ok {
						out = append(out, map[string]any{
							"inlineData": map[string]any{
								"mimeType": mime,
								"data":     b64,
							},
						})
					}
				}
			}
		}
		return out
	default:
		return nil
	}
}

func fromGeminiChatResponse(raw []byte, modelKey string) (map[string]any, error) {
	var doc map[string]any
	dec := json.NewDecoder(bytes.NewReader(raw))
	dec.UseNumber()
	if err := dec.Decode(&doc); err != nil || doc == nil {
		return nil, errors.New("Gemini 返回了无效 JSON")
	}
	var text strings.Builder
	var reasoning strings.Builder
	var toolCalls []any
	finish := "stop"
	if cands, ok := doc["candidates"].([]any); ok && len(cands) > 0 {
		cand, _ := cands[0].(map[string]any)
		if content, ok := cand["content"].(map[string]any); ok {
			if parts, ok := content["parts"].([]any); ok {
				for idx, rawPart := range parts {
					p, _ := rawPart.(map[string]any)
					if p == nil {
						continue
					}
					if fc, ok := p["functionCall"].(map[string]any); ok {
						argsBytes, _ := json.Marshal(fc["args"])
						toolCalls = append(toolCalls, map[string]any{
							"id":   fmt.Sprintf("call_gem_%d", idx),
							"type": "function",
							"function": map[string]any{
								"name":      stringVal(fc["name"]),
								"arguments": string(argsBytes),
							},
						})
						continue
					}
					if txt := stringVal(p["text"]); txt != "" {
						if thought, _ := p["thought"].(bool); thought {
							reasoning.WriteString(txt)
						} else {
							text.WriteString(txt)
						}
					}
				}
			}
		}
		if len(toolCalls) > 0 {
			finish = "tool_calls"
		} else if stringVal(cand["finishReason"]) == "MAX_TOKENS" {
			finish = "length"
		}
	}
	msg := map[string]any{"role": "assistant", "content": text.String()}
	if reasoning.Len() > 0 {
		msg["reasoning_content"] = reasoning.String()
	}
	if len(toolCalls) > 0 {
		msg["tool_calls"] = toolCalls
	}
	out := map[string]any{
		"id":      fmt.Sprintf("chatcmpl-gem-%d", time.Now().UnixNano()),
		"object":  "chat.completion",
		"created": time.Now().Unix(),
		"model":   modelKey,
		"choices": []any{
			map[string]any{"index": 0, "message": msg, "finish_reason": finish},
		},
	}
	if u := geminiUsageToOpenAI(doc["usageMetadata"]); u != nil {
		out["usage"] = u
	}
	return out, nil
}

func geminiUsageToOpenAI(raw any) map[string]any {
	u, ok := raw.(map[string]any)
	if !ok || u == nil {
		return nil
	}
	inTok, _ := jsonNumberInt64(u["promptTokenCount"])
	outTok, _ := jsonNumberInt64(u["candidatesTokenCount"])
	total, ok := jsonNumberInt64(u["totalTokenCount"])
	if !ok || total == 0 {
		total = inTok + outTok
	}
	return map[string]any{
		"prompt_tokens":     inTok,
		"completion_tokens": outTok,
		"total_tokens":      total,
	}
}

func streamGeminiAsOpenAI(w http.ResponseWriter, body io.Reader, modelKey string) {
	flusher := startSSEHeaders(w)
	created := time.Now().Unix()
	msgID := fmt.Sprintf("chatcmpl-gem-%d", time.Now().UnixNano())
	sentRole := false
	finishReason := "stop"
	toolCount := 0
	var finalUsage map[string]any

	emitDelta := func(delta map[string]any) {
		if !sentRole {
			delta["role"] = "assistant"
			sentRole = true
		}
		_ = writeSSEChunk(w, flusher, map[string]any{
			"id":      msgID,
			"object":  "chat.completion.chunk",
			"created": created,
			"model":   modelKey,
			"choices": []any{
				map[string]any{"index": 0, "delta": delta, "finish_reason": nil},
			},
		})
	}

	readSSEEvents(body, func(_ string, data string) bool {
		if data == "" || data == "[DONE]" {
			return true
		}
		var doc map[string]any
		dec := json.NewDecoder(strings.NewReader(data))
		dec.UseNumber()
		if err := dec.Decode(&doc); err != nil || doc == nil {
			return true
		}
		if u := geminiUsageToOpenAI(doc["usageMetadata"]); u != nil {
			finalUsage = u
		}
		cands, ok := doc["candidates"].([]any)
		if !ok || len(cands) == 0 {
			return true
		}
		cand, _ := cands[0].(map[string]any)
		if content, ok := cand["content"].(map[string]any); ok {
			if parts, ok := content["parts"].([]any); ok {
				for _, rawPart := range parts {
					p, _ := rawPart.(map[string]any)
					if p == nil {
						continue
					}
					if fc, ok := p["functionCall"].(map[string]any); ok {
						argsBytes, _ := json.Marshal(fc["args"])
						tIdx := toolCount
						toolCount++
						finishReason = "tool_calls"
						emitDelta(map[string]any{
							"tool_calls": []any{
								map[string]any{
									"index": tIdx,
									"id":    fmt.Sprintf("call_gem_%d", tIdx),
									"type":  "function",
									"function": map[string]any{
										"name":      stringVal(fc["name"]),
										"arguments": string(argsBytes),
									},
								},
							},
						})
						continue
					}
					if txt := stringVal(p["text"]); txt != "" {
						if thought, _ := p["thought"].(bool); thought {
							emitDelta(map[string]any{"reasoning_content": txt})
						} else {
							emitDelta(map[string]any{"content": txt})
						}
					}
				}
			}
		}
		if stringVal(cand["finishReason"]) == "MAX_TOKENS" && finishReason != "tool_calls" {
			finishReason = "length"
		}
		return true
	})

	finalChunk := map[string]any{
		"id":      msgID,
		"object":  "chat.completion.chunk",
		"created": created,
		"model":   modelKey,
		"choices": []any{
			map[string]any{"index": 0, "delta": map[string]any{}, "finish_reason": finishReason},
		},
	}
	if finalUsage != nil {
		finalChunk["usage"] = finalUsage
	}
	_ = writeSSEChunk(w, flusher, finalChunk)
	writeSSEDone(w, flusher)
}

// ---------- Shared SSE & JSON helpers ----------

func readSSEEvents(r io.Reader, handle func(eventName, data string) bool) {
	scanner := bufio.NewScanner(r)
	scanner.Buffer(make([]byte, 0, 64*1024), 4<<20)
	var eventName string
	var dataBuf strings.Builder
	flush := func() bool {
		if dataBuf.Len() == 0 {
			eventName = ""
			return true
		}
		ev := eventName
		payload := dataBuf.String()
		eventName = ""
		dataBuf.Reset()
		return handle(ev, payload)
	}
	for scanner.Scan() {
		line := strings.TrimSuffix(scanner.Text(), "\r")
		if line == "" {
			if !flush() {
				return
			}
			continue
		}
		if strings.HasPrefix(line, ":") {
			continue
		}
		if strings.HasPrefix(line, "event:") {
			eventName = strings.TrimSpace(strings.TrimPrefix(line, "event:"))
			continue
		}
		if strings.HasPrefix(line, "data:") {
			val := strings.TrimPrefix(line, "data:")
			val = strings.TrimPrefix(val, " ")
			if dataBuf.Len() > 0 {
				dataBuf.WriteByte('\n')
			}
			dataBuf.WriteString(val)
		}
	}
	_ = flush()
}

func stringVal(v any) string {
	s, _ := v.(string)
	return s
}

func jsonNumberInt64(v any) (int64, bool) {
	switch n := v.(type) {
	case json.Number:
		if i, err := n.Int64(); err == nil {
			return i, true
		}
		if f, err := n.Float64(); err == nil {
			return int64(f), true
		}
	case float64:
		return int64(n), true
	case int64:
		return n, true
	case int:
		return int64(n), true
	}
	return 0, false
}

func jsonNumberFloat(v any) (float64, bool) {
	switch n := v.(type) {
	case json.Number:
		if f, err := n.Float64(); err == nil && !math.IsNaN(f) && !math.IsInf(f, 0) {
			return f, true
		}
	case float64:
		if !math.IsNaN(n) && !math.IsInf(n, 0) {
			return n, true
		}
	case int64:
		return float64(n), true
	case int:
		return float64(n), true
	}
	return 0, false
}

func extractChatContentText(content any) string {
	switch v := content.(type) {
	case string:
		return v
	case []any:
		var b strings.Builder
		for _, item := range v {
			part, _ := item.(map[string]any)
			if part == nil {
				continue
			}
			if t := stringVal(part["text"]); t != "" {
				b.WriteString(t)
			}
		}
		return b.String()
	default:
		return ""
	}
}

func extractImageURL(part map[string]any) string {
	if raw, ok := part["image_url"]; ok {
		switch v := raw.(type) {
		case string:
			return strings.TrimSpace(v)
		case map[string]any:
			return strings.TrimSpace(stringVal(v["url"]))
		}
	}
	if u := stringVal(part["url"]); u != "" {
		return strings.TrimSpace(u)
	}
	return ""
}

func parseDataURL(raw string) (mimeType, base64Data string, ok bool) {
	if !strings.HasPrefix(raw, "data:") {
		return "", "", false
	}
	rest := strings.TrimPrefix(raw, "data:")
	meta, data, found := strings.Cut(rest, ",")
	if !found || !strings.Contains(strings.ToLower(meta), ";base64") {
		return "", "", false
	}
	mime := strings.TrimSpace(strings.Split(meta, ";")[0])
	if mime == "" {
		mime = "image/png"
	}
	return mime, strings.TrimSpace(data), true
}

func openaiStopToStrings(raw any) []string {
	switch v := raw.(type) {
	case string:
		if v != "" {
			return []string{v}
		}
	case []any:
		out := make([]string, 0, len(v))
		for _, item := range v {
			if s, ok := item.(string); ok && s != "" {
				out = append(out, s)
			}
		}
		return out
	}
	return nil
}

func extractUpstreamErrorMessage(raw []byte, fallback string) string {
	var doc map[string]any
	if json.Unmarshal(raw, &doc) == nil && doc != nil {
		if errObj, ok := doc["error"].(map[string]any); ok {
			if msg := strings.TrimSpace(stringVal(errObj["message"])); msg != "" {
				return msg
			}
		}
		if msg := strings.TrimSpace(stringVal(doc["message"])); msg != "" {
			return msg
		}
	}
	return fallback
}
