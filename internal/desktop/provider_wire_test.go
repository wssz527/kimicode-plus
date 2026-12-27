package desktop

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"reflect"
	"sort"
	"strings"
	"sync"
	"testing"
)

var allowedPutModelKeys = map[string]bool{
	"model":             true,
	"max_context_size":  true,
	"display_name":      true,
	"capabilities":      true,
	"protocol":          true,
	"max_output_size":   true,
	"support_efforts":   true,
	"off_effort":        true,
	"adaptive_thinking": true,
}

type recordedProviderPut struct {
	path       string
	providerID string
	body       map[string]any
	models     []map[string]any
}

type mockOfficialDesktop struct {
	mu                sync.Mutex
	providerItems     []map[string]any
	providers         map[string]map[string]any
	models            map[string]map[string]any
	dropSiblingOnPut  map[string]string
	dropProtocolOnPut map[string]string
	puts              []recordedProviderPut
}

func newMockOfficialDesktop() *mockOfficialDesktop {
	return &mockOfficialDesktop{
		providerItems: []map[string]any{
			{"id": "p", "models": []any{"p/a", "p/b"}},
			{"id": "q", "models": []any{"q/x"}},
		},
		providers: map[string]map[string]any{
			"p": {"type": "openai"},
			"q": {"type": "openai"},
		},
		models: map[string]map[string]any{
			"p/a": {
				"provider":          "p",
				"model":             "a",
				"display_name":      "Alpha",
				"protocol":          "openai_responses",
				"max_context_size":  int64(128000),
				"max_output_size":   int64(4096),
				"capabilities":      []any{"tool_use", "thinking"},
				"support_efforts":   []any{"low", "high"},
				"default_effort":    "low",
				"off_effort":        "none",
				"adaptive_thinking": true,
			},
			"p/b": {
				"provider":          "p",
				"model":             "b",
				"display_name":      "Beta",
				"protocol":          "openai",
				"max_context_size":  int64(64000),
				"max_output_size":   int64(2048),
				"capabilities":      []any{"tool_use"},
				"support_efforts":   []any{"medium"},
				"default_effort":    "medium",
				"off_effort":        "off",
				"adaptive_thinking": false,
			},
			"q/x": {
				"provider":         "q",
				"model":            "x",
				"display_name":     "Other",
				"protocol":         "openai_responses",
				"max_context_size": int64(32000),
				"max_output_size":  int64(1024),
				"capabilities":     []any{"image_in"},
				"default_effort":   "low",
				"off_effort":       "none",
			},
		},
		dropSiblingOnPut:  map[string]string{},
		dropProtocolOnPut: map[string]string{},
	}
}

func (m *mockOfficialDesktop) handler() http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.Method == http.MethodGet && r.URL.Path == "/api/v1/providers":
			m.mu.Lock()
			items := make([]map[string]any, len(m.providerItems))
			for i, item := range m.providerItems {
				items[i] = cloneAnyMap(item)
			}
			m.mu.Unlock()
			writeNativeTestEnvelope(w, map[string]any{"items": items})

		case r.Method == http.MethodGet && r.URL.Path == "/api/v1/config":
			m.mu.Lock()
			providers := cloneNestedMap(m.providers)
			models := cloneNestedMap(m.models)
			m.mu.Unlock()
			writeNativeTestEnvelope(w, map[string]any{
				"providers": providers,
				"models":    models,
			})

		case r.Method == http.MethodPut && strings.HasPrefix(r.URL.Path, "/api/v1/providers/"):
			providerID := strings.TrimPrefix(r.URL.Path, "/api/v1/providers/")
			if providerID == "" || strings.Contains(providerID, "/") {
				http.NotFound(w, r)
				return
			}
			rawBody, err := io.ReadAll(r.Body)
			if err != nil {
				http.Error(w, "invalid body", http.StatusBadRequest)
				return
			}
			body, err := decodeUseNumberObject(rawBody)
			if err != nil {
				http.Error(w, "invalid json", http.StatusBadRequest)
				return
			}
			rawModels, ok := body["models"].([]any)
			if !ok {
				http.Error(w, "missing models", http.StatusBadRequest)
				return
			}
			submitted := make([]map[string]any, 0, len(rawModels))
			for _, elem := range rawModels {
				item, ok := elem.(map[string]any)
				if !ok {
					http.Error(w, "invalid model entry", http.StatusBadRequest)
					return
				}
				submitted = append(submitted, cloneAnyMap(item))
			}

			m.mu.Lock()
			m.puts = append(m.puts, recordedProviderPut{
				path:       r.URL.Path,
				providerID: providerID,
				body:       cloneAnyMap(body),
				models:     submitted,
			})
			if _, exists := m.providers[providerID]; !exists {
				m.mu.Unlock()
				http.NotFound(w, r)
				return
			}

			prevByModelID := map[string]map[string]any{}
			for key, existing := range m.models {
				owner, _ := existing["provider"].(string)
				if owner == providerID {
					if modelID, ok := existing["model"].(string); ok && modelID != "" {
						prevByModelID[modelID] = cloneAnyMap(existing)
					}
					delete(m.models, key)
				}
			}

			dropSibling := m.dropSiblingOnPut[providerID]
			dropProtocol := m.dropProtocolOnPut[providerID]
			newKeys := make([]any, 0, len(submitted))
			for _, item := range submitted {
				modelID, _ := item["model"].(string)
				modelID = strings.TrimSpace(modelID)
				if modelID == "" {
					m.mu.Unlock()
					http.Error(w, "missing model id", http.StatusBadRequest)
					return
				}
				if dropSibling != "" && modelID == dropSibling {
					continue
				}
				maxCtx, ok := jsonInt64(item["max_context_size"])
				if !ok || maxCtx <= 0 {
					m.mu.Unlock()
					http.Error(w, "invalid max_context_size", http.StatusBadRequest)
					return
				}

				prev := prevByModelID[modelID]
				next := map[string]any{
					"provider":         providerID,
					"model":            modelID,
					"max_context_size": maxCtx,
				}
				if name, ok := item["display_name"].(string); ok && strings.TrimSpace(name) != "" {
					next["display_name"] = name
				}
				// Official 1.8 may delete omitted optional fields.
				for _, field := range []string{
					"capabilities",
					"protocol",
					"max_output_size",
					"support_efforts",
					"adaptive_thinking",
				} {
					if val, present := item[field]; present && val != nil {
						next[field] = cloneAnyValue(val)
					}
				}
				if dropProtocol != "" && modelID == dropProtocol {
					delete(next, "protocol")
				}
				// off_effort is writable only when non-empty; omission preserves the previous value.
				if off, ok := item["off_effort"].(string); ok && strings.TrimSpace(off) != "" {
					next["off_effort"] = strings.TrimSpace(off)
				} else if prev != nil {
					if oldOff, ok := prev["off_effort"].(string); ok && strings.TrimSpace(oldOff) != "" {
						next["off_effort"] = oldOff
					}
				}
				// default_effort is not directly writable via PUT; omission preserves the previous value.
				if prev != nil {
					if oldDefault, ok := prev["default_effort"].(string); ok && strings.TrimSpace(oldDefault) != "" {
						next["default_effort"] = oldDefault
					}
				}

				key := providerID + "/" + modelID
				m.models[key] = next
				newKeys = append(newKeys, key)
			}

			for i, entry := range m.providerItems {
				if id, _ := entry["id"].(string); id == providerID {
					m.providerItems[i]["models"] = newKeys
				}
			}
			m.mu.Unlock()

			writeNativeTestEnvelope(w, map[string]any{
				"id":     providerID,
				"models": newKeys,
			})

		default:
			http.NotFound(w, r)
		}
	}
}

func (m *mockOfficialDesktop) putCount() int {
	m.mu.Lock()
	defer m.mu.Unlock()
	return len(m.puts)
}

func (m *mockOfficialDesktop) snapshotPuts() []recordedProviderPut {
	m.mu.Lock()
	defer m.mu.Unlock()
	out := make([]recordedProviderPut, len(m.puts))
	for i, put := range m.puts {
		models := make([]map[string]any, len(put.models))
		for j, model := range put.models {
			models[j] = cloneAnyMap(model)
		}
		out[i] = recordedProviderPut{
			path:       put.path,
			providerID: put.providerID,
			body:       cloneAnyMap(put.body),
			models:     models,
		}
	}
	return out
}

func (m *mockOfficialDesktop) modelSnapshot(key string) (map[string]any, bool) {
	m.mu.Lock()
	defer m.mu.Unlock()
	model, ok := m.models[key]
	if !ok {
		return nil, false
	}
	return cloneAnyMap(model), true
}

func decodeUseNumberObject(raw []byte) (map[string]any, error) {
	dec := json.NewDecoder(bytes.NewReader(raw))
	dec.UseNumber()
	var out map[string]any
	if err := dec.Decode(&out); err != nil {
		return nil, err
	}
	return out, nil
}

func cloneAnyValue(v any) any {
	switch val := v.(type) {
	case map[string]any:
		return cloneAnyMap(val)
	case []any:
		out := make([]any, len(val))
		for i, elem := range val {
			out[i] = cloneAnyValue(elem)
		}
		return out
	case []string:
		out := make([]string, len(val))
		copy(out, val)
		return out
	default:
		return val
	}
}

func cloneAnyMap(in map[string]any) map[string]any {
	if in == nil {
		return nil
	}
	out := make(map[string]any, len(in))
	for k, v := range in {
		out[k] = cloneAnyValue(v)
	}
	return out
}

func cloneNestedMap(in map[string]map[string]any) map[string]map[string]any {
	out := make(map[string]map[string]any, len(in))
	for k, v := range in {
		out[k] = cloneAnyMap(v)
	}
	return out
}

func jsonInt64(v any) (int64, bool) {
	switch n := v.(type) {
	case int64:
		return n, true
	case int:
		return int64(n), true
	case json.Number:
		i, err := n.Int64()
		return i, err == nil
	case float64:
		if n != float64(int64(n)) {
			return 0, false
		}
		return int64(n), true
	default:
		return 0, false
	}
}

func jsonStrings(v any) ([]string, bool) {
	switch list := v.(type) {
	case []string:
		out := make([]string, len(list))
		copy(out, list)
		return out, true
	case []any:
		out := make([]string, len(list))
		for i, elem := range list {
			s, ok := elem.(string)
			if !ok {
				return nil, false
			}
			out[i] = s
		}
		return out, true
	default:
		return nil, false
	}
}

func assertModelFieldEqual(t *testing.T, modelKey, field string, got, want any) {
	t.Helper()
	if wantInt, ok := jsonInt64(want); ok {
		gotInt, ok := jsonInt64(got)
		if !ok || gotInt != wantInt {
			t.Errorf("%s.%s = %#v, want %d", modelKey, field, got, wantInt)
		}
		return
	}
	if wantSlice, ok := jsonStrings(want); ok {
		gotSlice, ok := jsonStrings(got)
		if !ok || !reflect.DeepEqual(gotSlice, wantSlice) {
			t.Errorf("%s.%s = %#v, want %#v", modelKey, field, got, wantSlice)
		}
		return
	}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("%s.%s = %#v, want %#v", modelKey, field, got, want)
	}
}

func assertFullModelEqual(t *testing.T, modelKey string, got, want map[string]any) {
	t.Helper()
	if len(got) != len(want) {
		t.Errorf("%s fields = %v, want %v", modelKey, sortedKeys(got), sortedKeys(want))
	}
	for field, wantVal := range want {
		gotVal, exists := got[field]
		if !exists {
			t.Errorf("%s missing field %q (want %#v)", modelKey, field, wantVal)
			continue
		}
		assertModelFieldEqual(t, modelKey, field, gotVal, wantVal)
	}
}

func sortedKeys(m map[string]any) []string {
	keys := make([]string, 0, len(m))
	for k := range m {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	return keys
}

func TestProviderWire_ReadOnlyProvidersNeverWrite(t *testing.T) {
	t.Run("registry", func(t *testing.T) {
		mock := newMockOfficialDesktop()
		mock.providerItems[0]["registry"] = map[string]any{"id": "test"}
		before, _ := mock.modelSnapshot("p/a")

		svc, _ := newAutomationTestService(t, mock.handler())
		payload := `{"providerId":"p","model":"p/a","edit":{"max_output_size":8192}}`
		_, err := svc.Action(context.Background(), "providers.updateModel", json.RawMessage(payload))
		if err == nil {
			t.Fatalf("expected error updating registry provider model, got nil")
		}
		if got := mock.putCount(); got != 0 {
			t.Fatalf("expected 0 PUT requests for registry provider, got %d", got)
		}
		after, ok := mock.modelSnapshot("p/a")
		if !ok {
			t.Fatalf("expected p/a to remain present")
		}
		assertFullModelEqual(t, "p/a", after, before)
	})

	t.Run("managed", func(t *testing.T) {
		mock := newMockOfficialDesktop()
		mock.providerItems = append(mock.providerItems, map[string]any{
			"id":     "managed:test",
			"models": []any{"managed:test/a"},
		})
		mock.providers["managed:test"] = map[string]any{"type": "openai"}
		mock.models["managed:test/a"] = map[string]any{
			"provider":         "managed:test",
			"model":            "a",
			"max_context_size": int64(64000),
			"max_output_size":  int64(4096),
			"default_effort":   "low",
			"off_effort":       "none",
		}
		before, _ := mock.modelSnapshot("managed:test/a")

		svc, _ := newAutomationTestService(t, mock.handler())
		payload := `{"providerId":"managed:test","model":"managed:test/a","edit":{"max_output_size":8192}}`
		_, err := svc.Action(context.Background(), "providers.updateModel", json.RawMessage(payload))
		if err == nil {
			t.Fatalf("expected error updating managed provider model, got nil")
		}
		if got := mock.putCount(); got != 0 {
			t.Fatalf("expected 0 PUT requests for managed provider, got %d", got)
		}
		after, ok := mock.modelSnapshot("managed:test/a")
		if !ok {
			t.Fatalf("expected managed:test/a to remain present")
		}
		assertFullModelEqual(t, "managed:test/a", after, before)
	})
}

func TestProviderWire_StaleExpectedRevisionConflictsWithoutWrite(t *testing.T) {
	mock := newMockOfficialDesktop()
	before, _ := mock.modelSnapshot("p/a")

	svc, _ := newAutomationTestService(t, mock.handler())
	payload := `{"providerId":"p","model":"p/a","expectedRevision":"stale","edit":{"max_output_size":8192}}`
	_, err := svc.Action(context.Background(), "providers.updateModel", json.RawMessage(payload))
	if err == nil {
		t.Fatalf("expected conflict error for stale expectedRevision, got nil")
	}
	if got := mock.putCount(); got != 0 {
		t.Fatalf("expected 0 PUT requests on stale expectedRevision, got %d", got)
	}
	after, ok := mock.modelSnapshot("p/a")
	if !ok {
		t.Fatalf("expected p/a to remain present")
	}
	assertFullModelEqual(t, "p/a", after, before)
}

func TestProviderWire_UneditedSiblingDroppedFailsReadback(t *testing.T) {
	mock := newMockOfficialDesktop()
	mock.dropSiblingOnPut["p"] = "b"

	svc, _ := newAutomationTestService(t, mock.handler())
	payload := `{"providerId":"p","model":"p/a","edit":{"max_output_size":8192}}`
	_, err := svc.Action(context.Background(), "providers.updateModel", json.RawMessage(payload))
	if err == nil {
		t.Fatalf("expected readback error when unedited sibling p/b is dropped, got nil")
	}
	if _, ok := mock.modelSnapshot("p/b"); ok {
		t.Fatalf("test setup error: expected mock to drop sibling p/b")
	}
}

func TestProviderWire_DefaultEffortAndClearOffNeverWrite(t *testing.T) {
	cases := []struct {
		name    string
		payload string
	}{
		{
			name:    "change_default_effort_with_output",
			payload: `{"providerId":"p","model":"p/a","edit":{"default_effort":"high","max_output_size":8192}}`,
		},
		{
			name:    "clear_default_effort_with_output",
			payload: `{"providerId":"p","model":"p/a","edit":{"default_effort":"","max_output_size":8192}}`,
		},
		{
			name:    "clear_off_effort_empty_with_output",
			payload: `{"providerId":"p","model":"p/a","edit":{"off_effort":"","max_output_size":8192}}`,
		},
		{
			name:    "clear_off_effort_null_with_output",
			payload: `{"providerId":"p","model":"p/a","edit":{"off_effort":null,"max_output_size":8192}}`,
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			mock := newMockOfficialDesktop()
			beforeA, _ := mock.modelSnapshot("p/a")
			beforeB, _ := mock.modelSnapshot("p/b")
			beforeQ, _ := mock.modelSnapshot("q/x")

			svc, _ := newAutomationTestService(t, mock.handler())
			_, err := svc.Action(context.Background(), "providers.updateModel", json.RawMessage(tc.payload))
			if err == nil {
				t.Fatalf("expected error for %s, got nil", tc.name)
			}
			if got := mock.putCount(); got != 0 {
				t.Fatalf("expected 0 PUT requests for %s, got %d", tc.name, got)
			}
			afterA, _ := mock.modelSnapshot("p/a")
			afterB, _ := mock.modelSnapshot("p/b")
			afterQ, _ := mock.modelSnapshot("q/x")
			assertFullModelEqual(t, "p/a", afterA, beforeA)
			assertFullModelEqual(t, "p/b", afterB, beforeB)
			assertFullModelEqual(t, "q/x", afterQ, beforeQ)
		})
	}
}

func TestProviderWire_UpdateOutputOnlySucceedsAndProtectsOtherModels(t *testing.T) {
	mock := newMockOfficialDesktop()
	wantA, _ := mock.modelSnapshot("p/a")
	wantA["max_output_size"] = int64(8192)
	wantB, _ := mock.modelSnapshot("p/b")
	wantQ, _ := mock.modelSnapshot("q/x")

	svc, _ := newAutomationTestService(t, mock.handler())
	payload := `{"providerId":"p","model":"p/a","edit":{"max_output_size":8192}}`
	_, err := svc.Action(context.Background(), "providers.updateModel", json.RawMessage(payload))
	if err != nil {
		t.Fatalf("expected output-only update to succeed, got error: %v", err)
	}

	puts := mock.snapshotPuts()
	if len(puts) != 1 {
		t.Fatalf("expected 1 PUT request, got %d", len(puts))
	}
	if puts[0].path != "/api/v1/providers/p" {
		t.Fatalf("PUT path = %q, want %q", puts[0].path, "/api/v1/providers/p")
	}

	sentModels := map[string]map[string]any{}
	for _, model := range puts[0].models {
		id, _ := model["model"].(string)
		sentModels[id] = model
		for key := range model {
			if !allowedPutModelKeys[key] {
				t.Errorf("PUT model %q sent unsupported schema key %q", id, key)
			}
		}
	}
	if _, ok := sentModels["a"]; !ok {
		t.Fatalf("PUT payload missing edited model a")
	}
	if _, ok := sentModels["b"]; !ok {
		t.Fatalf("PUT payload missing sibling model b")
	}

	afterA, ok := mock.modelSnapshot("p/a")
	if !ok {
		t.Fatalf("missing stored model p/a after PUT")
	}
	afterB, ok := mock.modelSnapshot("p/b")
	if !ok {
		t.Fatalf("missing stored sibling model p/b after PUT")
	}
	afterQ, ok := mock.modelSnapshot("q/x")
	if !ok {
		t.Fatalf("missing unrelated model q/x after PUT")
	}
	assertFullModelEqual(t, "p/a", afterA, wantA)
	assertFullModelEqual(t, "p/b", afterB, wantB)
	assertFullModelEqual(t, "q/x", afterQ, wantQ)
}

func TestProviderWire_OmittedProtocolDropsAndFailsReadback(t *testing.T) {
	mock := newMockOfficialDesktop()
	mock.dropProtocolOnPut["p"] = "a"

	svc, _ := newAutomationTestService(t, mock.handler())
	payload := `{"providerId":"p","model":"p/a","edit":{"max_output_size":8192}}`
	_, err := svc.Action(context.Background(), "providers.updateModel", json.RawMessage(payload))

	afterA, ok := mock.modelSnapshot("p/a")
	if !ok {
		t.Fatalf("missing stored model p/a after PUT")
	}
	if _, hasProtocol := afterA["protocol"]; hasProtocol {
		t.Fatalf("test setup error: expected mock to drop protocol on p/a")
	}
	if err == nil {
		t.Fatalf("expected readback error when protocol is dropped, got nil")
	}
}

func TestProviderWire_OfficialFormGuards(t *testing.T) {
	for _, tc := range []struct {
		name                            string
		registry                        bool
		revision, model, protocol, code string
		status                          int
	}{
		{"valid", false, "current", "a", "openai_responses", "", 0},
		{"stale", false, "old", "a", "openai_responses", "PROVIDER_MODEL_CONFLICT", 409},
		{"stale rename", false, "old", "group/new", "openai_responses", "PROVIDER_MODEL_CONFLICT", 409},
		{"rename collision", false, "current", "b", "openai_responses", "PROVIDER_MODEL_CONFLICT", 409},
		{"unsupported protocol", false, "current", "a", "unsupported", "PROVIDER_MODEL_INVALID", 400},
		{"registry connection", true, "current", "a", "openai_responses", "", 0},
		{"registry change", true, "current", "a", "anthropic", "PROVIDER_REGISTRY_READONLY", 403},
	} {
		t.Run(tc.name, func(t *testing.T) {
			mock := newMockOfficialDesktop()
			if tc.registry {
				mock.providerItems[0]["registry"] = map[string]any{"id": "source"}
			}
			svc, _ := newAutomationTestService(t, mock.handler())
			list, err := svc.editableModels(context.Background())
			if err != nil {
				t.Fatal(err)
			}
			revision := ""
			for _, m := range list {
				if m.ID == "p/a" {
					revision = m.Revision
					if m.Readonly != tc.registry {
						t.Fatalf("readonly=%v", m.Readonly)
					}
				}
			}
			if revision == "" {
				t.Fatal("missing catalog revision")
			}
			if tc.revision != "current" {
				revision = tc.revision
			}
			input := map[string]any{"providerId": "p", "expectedOrigin": svc.kap.base,
				"expectedModels": []any{map[string]any{"modelId": tc.model, "originalModelId": "a", "expectedRevision": revision}},
				"opening":        map[string]any{"a": map[string]any{"raw": map[string]any{"max_context_size": 128000, "protocol": "openai_responses"}}},
				"payload":        map[string]any{"type": "openai", "display_name": "Team", "default_model": "a", "models": []any{map[string]any{"model": tc.model, "max_context_size": 128000, "protocol": tc.protocol}}}}
			_, err = svc.Action(context.Background(), "providers.saveOfficialForm", marshalJSONValue(input))
			if tc.status != 0 {
				if mock.putCount() != 0 {
					t.Fatalf("unexpected PUT before validation: %v", err)
				}
				wantNativeFailure(t, err, tc.code, tc.status)
				return
			}
			if err != nil {
				t.Fatal(err)
			}
			puts := mock.snapshotPuts()
			if len(puts) != 1 || len(puts[0].models) != 2 || puts[0].body["display_name"] != "Team" || puts[0].body["default_model"] != "a" || puts[0].body["expectedModels"] != nil {
				t.Fatalf("invalid form write: %+v", puts)
			}
		})
	}
}
