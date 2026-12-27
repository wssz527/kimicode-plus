package desktop

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"reflect"
	"runtime"
	"strings"
	"sync"
	"testing"
	"time"

	"enhancedkimi/internal/desktop/tomlcfg"
	"enhancedkimi/internal/storage"
)

// agentConfigStore is a mutable official /config stand-in. It keeps the state as
// ordered JSON text so every GET replays byte-identical output (Go map encoding
// would alphabetise keys and make the pool's order-preservation contract
// untestable), records the raw POST bodies so tests can assert the patch shape,
// and merges them like the official service would.
type agentConfigStore struct {
	mu                 sync.Mutex
	state              json.RawMessage
	posts              []string
	configPath         string
	lastTOML           []byte
	ignoreReload       bool
	replaceModelValues bool
	kapSubagentDefault bool
	failPostFn         func(body string) bool
	failGetFn          func(getCount int) bool
	onPostFn           func(body string)
	onGetFn            func(getCount int)
	getCount           int
}

func newAgentConfigStoreState(stateJSON string) *agentConfigStore {
	return &agentConfigStore{state: json.RawMessage(stateJSON)}
}

func newAgentConfigStore(state map[string]any) *agentConfigStore {
	encoded, err := json.Marshal(state)
	if err != nil {
		panic(err)
	}
	return &agentConfigStore{state: json.RawMessage(encoded)}
}

func (s *agentConfigStore) bindConfigFile(path string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.configPath = path
	tomlBytes := renderMockConfigTOMLFromState(s.state)
	if err := os.WriteFile(path, tomlBytes, 0o600); err != nil {
		return err
	}
	s.lastTOML = append([]byte(nil), tomlBytes...)
	return nil
}

func (s *agentConfigStore) syncFromDiskLocked() {
	if s.configPath == "" || s.ignoreReload {
		return
	}
	raw, err := os.ReadFile(s.configPath)
	if err != nil || bytes.Equal(raw, s.lastTOML) {
		return
	}
	s.lastTOML = append([]byte(nil), raw...)
	s.state = applyTOMLSecondaryReloadWithOptions(s.state, raw, s.kapSubagentDefault)
}

func (s *agentConfigStore) handler() http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/api/v1/config" {
			http.NotFound(w, r)
			return
		}
		switch r.Method {
		case http.MethodGet:
			s.mu.Lock()
			s.getCount++
			gc := s.getCount
			onGet := s.onGetFn
			failGet := s.failGetFn
			s.mu.Unlock()
			if onGet != nil {
				onGet(gc)
			}
			if failGet != nil && failGet(gc) {
				http.Error(w, "injected get failure", http.StatusInternalServerError)
				return
			}
			s.mu.Lock()
			defer s.mu.Unlock()
			s.syncFromDiskLocked()
			writeNativeTestEnvelope(w, json.RawMessage(s.state))
		case http.MethodPost:
			rawBody, err := io.ReadAll(r.Body)
			if err != nil || !json.Valid(rawBody) {
				http.Error(w, "invalid json", http.StatusBadRequest)
				return
			}
			encoded := bytes.TrimSpace(rawBody)
			s.mu.Lock()
			onPost := s.onPostFn
			s.mu.Unlock()
			if onPost != nil {
				onPost(string(encoded))
			}
			s.mu.Lock()
			defer s.mu.Unlock()
			s.syncFromDiskLocked()
			if s.failPostFn != nil && s.failPostFn(string(encoded)) {
				http.Error(w, "injected post failure", http.StatusInternalServerError)
				return
			}
			s.posts = append(s.posts, string(encoded))
			if s.replaceModelValues {
				s.applyDesktop18Patch(encoded)
			} else {
				s.applyPatch(encoded)
			}
			writeNativeTestEnvelope(w, json.RawMessage(s.state))
		default:
			http.NotFound(w, r)
		}
	})
}

// applyPatch faithfully reproduces real KAP 1.5.1 configPure.ts deepMerge:
// `if (!isPlainObject(base) || !isPlainObject(patch)) return patch ?? base;`
// so null keeps the existing value, and object merges preserve removed keys and
// original key order.
func (s *agentConfigStore) applyPatch(patchJSON []byte) {
	var patch map[string]json.RawMessage
	if json.Unmarshal(patchJSON, &patch) != nil {
		return
	}
	keyOrder := agentPatchKeyOrder(patchJSON)
	decoder := json.NewDecoder(bytes.NewReader(s.state))
	decoder.UseNumber()
	if token, err := decoder.Token(); err != nil || token != json.Delim('{') {
		return
	}
	var out bytes.Buffer
	out.WriteByte('{')
	comma := false
	writeValue := func(key string, value json.RawMessage) {
		if comma {
			out.WriteByte(',')
		}
		comma = true
		encoded, _ := json.Marshal(key)
		out.Write(encoded)
		out.WriteByte(':')
		out.Write(bytes.TrimSpace(value))
	}
	patchedKeys := map[string]bool{}
	for decoder.More() {
		field, err := decoder.Token()
		if err != nil {
			return
		}
		key := field.(string)
		var value json.RawMessage
		if err := decoder.Decode(&value); err != nil {
			return
		}
		next, patched := patch[key]
		if !patched {
			writeValue(key, value)
			continue
		}
		patchedKeys[key] = true
		writeValue(key, agentDeepMerge(value, next))
	}
	for _, key := range keyOrder {
		if patchedKeys[key] {
			continue
		}
		value := patch[key]
		if string(bytes.TrimSpace(value)) == "null" {
			continue
		}
		writeValue(key, value)
	}
	out.WriteByte('}')
	s.state = json.RawMessage(out.Bytes())
}

func renderMockConfigTOMLFromState(state json.RawMessage) []byte {
	var buf strings.Builder
	buf.WriteString("# Kimi Code synthetic config.toml\n")
	var root map[string]json.RawMessage
	if json.Unmarshal(state, &root) != nil {
		return []byte(buf.String())
	}
	if dmRaw, ok := root["default_model"]; ok {
		var dm string
		if json.Unmarshal(dmRaw, &dm) == nil && dm != "" {
			fmt.Fprintf(&buf, "default_model = %s\n", formatTOMLString(dm))
		}
	}
	if secRaw, ok := root["secondary_model"]; ok && string(bytes.TrimSpace(secRaw)) != "null" {
		buf.WriteString("\n[secondary_model]\n")
		parsed := decodeAgentSecondaryModel(secRaw)
		var secMap map[string]json.RawMessage
		if json.Unmarshal(secRaw, &secMap) == nil {
			for _, k := range agentPatchKeyOrder(secRaw) {
				switch k {
				case "models", "default_model", "defaultModel", "model":
					continue
				default:
					var strVal string
					if json.Unmarshal(secMap[k], &strVal) == nil {
						fmt.Fprintf(&buf, "%s = %s\n", k, formatTOMLString(strVal))
					} else {
						fmt.Fprintf(&buf, "%s = %s\n", k, string(bytes.TrimSpace(secMap[k])))
					}
				}
			}
		}
		if parsed.DefaultModel != "" {
			fmt.Fprintf(&buf, "default_model = %s\n", formatTOMLString(parsed.DefaultModel))
		}
		entries := orderedModelEntries(parsed.Models)
		if len(entries) > 0 {
			buf.WriteString("\n[secondary_model.models]\n")
			for _, e := range entries {
				fmt.Fprintf(&buf, "%s = %s\n", formatTOMLKey(e.Key), formatTOMLString(e.Desc))
			}
		}
	}
	if subRaw, ok := root["subagent"]; ok && string(bytes.TrimSpace(subRaw)) != "null" {
		var subMap map[string]json.RawMessage
		if json.Unmarshal(subRaw, &subMap) == nil && len(subMap) > 0 {
			buf.WriteString("\n[subagent]\n")
			for _, k := range agentPatchKeyOrder(subRaw) {
				fmt.Fprintf(&buf, "%s = %s\n", k, string(bytes.TrimSpace(subMap[k])))
			}
		}
	}
	if loopRaw, ok := root["loop_control"]; ok && string(bytes.TrimSpace(loopRaw)) != "null" {
		var loopMap map[string]json.RawMessage
		if json.Unmarshal(loopRaw, &loopMap) == nil && len(loopMap) > 0 {
			buf.WriteString("\n[loop_control]\n")
			for _, k := range agentPatchKeyOrder(loopRaw) {
				fmt.Fprintf(&buf, "%s = %s\n", k, string(bytes.TrimSpace(loopMap[k])))
			}
		}
	}
	buf.WriteString("\n[providers.demo]\ntype = \"openai\"\n")
	return []byte(buf.String())
}

func parseMockTOMLQuotedValue(raw string) (string, bool) {
	trimmed := strings.TrimSpace(raw)
	if idx := strings.IndexByte(trimmed, '"'); idx == 0 {
		val, next, ok := parseTOMLKeySegment(trimmed, 0)
		if ok && strings.TrimSpace(trimmed[next:]) == "" {
			return val, true
		}
	}
	return "", false
}

func applyTOMLSecondaryReload(currentState json.RawMessage, tomlBytes []byte) json.RawMessage {
	return applyTOMLSecondaryReloadWithOptions(currentState, tomlBytes, false)
}

func applyTOMLSecondaryReloadWithOptions(currentState json.RawMessage, tomlBytes []byte, kapSubagentDefault bool) json.RawMessage {
	normalized := strings.ReplaceAll(string(tomlBytes), "\r\n", "\n")
	doc, parseErr := parseTOMLDocument(normalized)
	if parseErr != nil {
		return currentState
	}
	blocks, err := parseTOMLSectionBlocks(splitLinesPreserveEmpty(normalized))
	if err != nil {
		return currentState
	}
	hasSecondary := false
	secondaryFields := []preservedField{}
	modelsEntries := []agentPoolEntry{}
	for _, blk := range blocks {
		if len(blk.HeaderPath) == 0 || blk.HeaderPath[0] != "secondary_model" {
			continue
		}
		hasSecondary = true
		if len(blk.HeaderPath) == 1 {
			for _, line := range blk.BodyLines {
				path, ok := parseTOMLAssignmentKeyPath(line)
				if !ok || len(path) != 1 {
					continue
				}
				eq := strings.IndexByte(line, '=')
				if eq < 0 {
					continue
				}
				valPart := strings.TrimSpace(line[eq+1:])
				if s, ok := parseMockTOMLQuotedValue(valPart); ok {
					secondaryFields = append(secondaryFields, preservedField{Key: path[0], Value: marshalJSONValue(s)})
				} else if json.Valid([]byte(valPart)) {
					secondaryFields = append(secondaryFields, preservedField{Key: path[0], Value: json.RawMessage(valPart)})
				}
			}
		} else if len(blk.HeaderPath) == 2 && blk.HeaderPath[1] == "models" {
			for _, line := range blk.BodyLines {
				path, ok := parseTOMLAssignmentKeyPath(line)
				if !ok || len(path) != 1 {
					continue
				}
				eq := strings.IndexByte(line, '=')
				if eq < 0 {
					continue
				}
				models, _ := doc["secondary_model"].(map[string]any)["models"].(map[string]any)
				switch val := models[path[0]].(type) {
				case string:
					modelsEntries = append(modelsEntries, agentPoolEntry{Key: path[0], Desc: val})
				case map[string]any:
					desc, _ := val["description"].(string)
					effort, _ := val["effort"].(string)
					modelsEntries = append(modelsEntries, agentPoolEntry{Key: path[0], Desc: desc, Effort: effort})
				}
			}
		}
	}

	var rootMap map[string]json.RawMessage
	if json.Unmarshal(currentState, &rootMap) != nil {
		return currentState
	}
	var newSec json.RawMessage
	if hasSecondary {
		var buf bytes.Buffer
		buf.WriteByte('{')
		comma := false
		write := func(k string, v json.RawMessage) {
			if comma {
				buf.WriteByte(',')
			}
			comma = true
			enc, _ := json.Marshal(k)
			buf.Write(enc)
			buf.WriteByte(':')
			buf.Write(v)
		}
		for _, f := range secondaryFields {
			write(f.Key, f.Value)
		}
		if len(modelsEntries) > 0 {
			var raw bytes.Buffer
			raw.WriteByte('{')
			sep := false
			for _, entry := range modelsEntries {
				writeRawJSONField(&raw, &sep, entry.Key, encodeAgentModelEntry(entry, nil, true))
			}
			raw.WriteByte('}')
			write("models", raw.Bytes())
		}
		buf.WriteByte('}')
		newSec = json.RawMessage(buf.Bytes())
	}

	// Sync subagent and loop_control from parsed TOML mirroring real KAP
	// transformPlainObject (later key wins when snake_case and camelCase coexist)
	// and defaultValue semantics (explicit empty [subagent] -> {}; missing -> 7200000).
	var newSub any
	hasSub := false
	if rawSub, ok := doc["subagent"]; ok {
		hasSub = true
		ordered := readDiskTOMLIntEntriesOrdered(tomlBytes, doc, "subagent", []string{"timeout_ms", "timeoutMs"})
		if len(ordered) > 1 {
			// Real KAP transformPlainObject iterates in text order: last alias wins.
			last := ordered[len(ordered)-1]
			newSub = map[string]any{"timeout_ms": last.Value}
		} else {
			newSub = rawSub
		}
	} else if kapSubagentDefault {
		hasSub = true
		newSub = map[string]any{"timeout_ms": int64(7200000)}
	}
	newLoop, hasLoop := doc["loop_control"]

	var out bytes.Buffer
	out.WriteByte('{')
	comma := false
	writeRoot := func(k string, v json.RawMessage) {
		if comma {
			out.WriteByte(',')
		}
		comma = true
		enc, _ := json.Marshal(k)
		out.Write(enc)
		out.WriteByte(':')
		out.Write(bytes.TrimSpace(v))
	}
	wroteSec, wroteSub, wroteLoop := false, false, false
	for _, k := range agentPatchKeyOrder(currentState) {
		switch k {
		case "secondary_model":
			wroteSec = true
			if hasSecondary {
				writeRoot("secondary_model", newSec)
			}
		case "subagent":
			wroteSub = true
			if hasSub {
				writeRoot("subagent", marshalJSONValue(newSub))
			}
		case "loop_control":
			wroteLoop = true
			if hasLoop {
				writeRoot("loop_control", marshalJSONValue(newLoop))
			}
		default:
			writeRoot(k, rootMap[k])
		}
	}
	if !wroteSec && hasSecondary {
		writeRoot("secondary_model", newSec)
	}
	if !wroteSub && hasSub {
		writeRoot("subagent", marshalJSONValue(newSub))
	}
	if !wroteLoop && hasLoop {
		writeRoot("loop_control", marshalJSONValue(newLoop))
	}
	out.WriteByte('}')
	return json.RawMessage(out.Bytes())
}

func agentPatchKeyOrder(patchJSON []byte) []string {
	decoder := json.NewDecoder(bytes.NewReader(patchJSON))
	decoder.UseNumber()
	if token, err := decoder.Token(); err != nil || token != json.Delim('{') {
		return nil
	}
	keys := []string{}
	for decoder.More() {
		field, err := decoder.Token()
		if err != nil {
			return keys
		}
		keys = append(keys, field.(string))
		var value json.RawMessage
		if err := decoder.Decode(&value); err != nil {
			return keys
		}
	}
	return keys
}

func isJSONPlainObject(raw json.RawMessage) bool {
	trimmed := bytes.TrimSpace(raw)
	if len(trimmed) == 0 || trimmed[0] != '{' {
		return false
	}
	var obj map[string]json.RawMessage
	return json.Unmarshal(trimmed, &obj) == nil && obj != nil
}

// agentDeepMerge mirrors KAP 1.5.1 configPure.ts deepMerge line-for-line:
// top-level non-object patch (such as null) falls back to base (`patch ?? base`),
// while inside an object merge any non-plain-object property value (including null)
// is assigned directly (`isPlainObject(bv) && isPlainObject(pv) ? deepMerge(bv, pv) : pv`).
func agentDeepMerge(current, next json.RawMessage) json.RawMessage {
	trimmedNext := bytes.TrimSpace(next)
	if !isJSONPlainObject(current) || !isJSONPlainObject(next) {
		if len(trimmedNext) == 0 || string(trimmedNext) == "null" {
			return current
		}
		return next
	}
	var currentObj map[string]json.RawMessage
	var nextObj map[string]json.RawMessage
	_ = json.Unmarshal(current, &currentObj)
	_ = json.Unmarshal(next, &nextObj)
	var out bytes.Buffer
	out.WriteByte('{')
	comma := false
	write := func(key string, value json.RawMessage) {
		if comma {
			out.WriteByte(',')
		}
		comma = true
		encoded, _ := json.Marshal(key)
		out.Write(encoded)
		out.WriteByte(':')
		out.Write(bytes.TrimSpace(value))
	}
	for _, key := range agentPatchKeyOrder(current) {
		curVal := currentObj[key]
		if nextVal, replaced := nextObj[key]; replaced {
			if isJSONPlainObject(curVal) && isJSONPlainObject(nextVal) {
				write(key, agentDeepMerge(curVal, nextVal))
			} else {
				write(key, nextVal)
			}
			continue
		}
		write(key, curVal)
	}
	for _, key := range agentPatchKeyOrder(next) {
		if _, existed := currentObj[key]; existed {
			continue
		}
		write(key, nextObj[key])
	}
	out.WriteByte('}')
	return json.RawMessage(out.Bytes())
}

func (s *agentConfigStore) snapshot() map[string]any {
	s.mu.Lock()
	defer s.mu.Unlock()
	out := map[string]any{}
	_ = json.Unmarshal(s.state, &out)
	return out
}

func (s *agentConfigStore) recordedPosts() []string {
	s.mu.Lock()
	defer s.mu.Unlock()
	return append([]string(nil), s.posts...)
}

func newAgentPoolTestService(t *testing.T, store *agentConfigStore) *NativeService {
	t.Helper()
	kimiHome := t.TempDir()
	if err := store.bindConfigFile(filepath.Join(kimiHome, "config.toml")); err != nil {
		t.Fatal(err)
	}
	server := httptest.NewServer(store.handler())
	kap := NewKAPClient(kimiHome)
	kap.base, kap.token = server.URL, "synthetic"
	db, err := storage.Open(filepath.Join(t.TempDir(), "agent_pool.db"))
	if err != nil {
		server.Close()
		t.Fatal(err)
	}
	service, err := NewNativeService(db, kap, t.TempDir(), func() bool { return false })
	if err != nil {
		db.Close()
		server.Close()
		t.Fatal(err)
	}
	t.Cleanup(func() {
		service.Close()
		db.Close()
		server.Close()
	})
	return service
}

// agentStateFixtureJSON returns the config in a deliberate non-alphabetical key
// order: the models map order is the subagent pool's drag priority, so the
// fixture must preserve it the way the official config file would.
const agentStateFixtureJSON = `{
  "secondary_model": {
    "models": {"p/zeta": "第一个", "p/alpha": "第二个", "p/mid": "第三个"},
    "defaultModel": "p/zeta"
  },
  "subagent": {"timeout_ms": 600000},
  "loop_control": {"max_steps_per_turn": 100},
  "permission": {
    "rules": [{"decision": "allow", "scope": "user", "pattern": "git status", "reason": "只读"}],
    "dangerous_command_guard": true,
    "tool_policy": {"bash": "ask"}
  }
}`

func agentStateFixture() map[string]any {
	out := map[string]any{}
	_ = json.Unmarshal([]byte(agentStateFixtureJSON), &out)
	return out
}

func mustAction(t *testing.T, s *NativeService, action string, payload string) map[string]any {
	t.Helper()
	value, err := s.Action(context.Background(), action, json.RawMessage(payload))
	if err != nil {
		t.Fatalf("%s failed: %v", action, err)
	}
	// Round-trip through JSON so the assertions see exactly the contract the
	// renderer receives, independent of the concrete Go type behind it.
	encoded, err := json.Marshal(value)
	if err != nil {
		t.Fatalf("%s result not marshalable: %v", action, err)
	}
	result := map[string]any{}
	if err := json.Unmarshal(encoded, &result); err != nil {
		t.Fatalf("%s result not an object: %v", action, err)
	}
	return result
}

func wantNativeFailure(t *testing.T, err error, code string, status int) {
	t.Helper()
	if err == nil {
		t.Fatalf("want error %s/%d, got success", code, status)
	}
	native, ok := err.(*NativeError)
	if !ok {
		t.Fatalf("want *NativeError %s/%d, got %T: %v", code, status, err, err)
	}
	if native.Code != code || native.Status != status {
		t.Fatalf("error = %s/%d, want %s/%d", native.Code, native.Status, code, status)
	}
}

func poolPayload(entries any, revision string) string {
	builder := strings.Builder{}
	builder.WriteString(`{"revision":"` + revision + `"`)
	if entries != nil {
		builder.WriteString(`,"entries":` + fmt.Sprint(entries))
	}
	builder.WriteString(`}`)
	return builder.String()
}

func TestAgentsPoolGetPreservesKeyOrder(t *testing.T) {
	service := newAgentPoolTestService(t, newAgentConfigStoreState(agentStateFixtureJSON))
	result := mustAction(t, service, "agents.pool.get", `{}`)
	entries, ok := result["entries"].([]any)
	if !ok || len(entries) != 3 {
		t.Fatalf("entries = %#v, want 3 in config order", result["entries"])
	}
	wantOrder := []string{"p/zeta", "p/alpha", "p/mid"}
	for index, item := range entries {
		entry := item.(map[string]any)
		if entry["key"] != wantOrder[index] {
			t.Fatalf("entry[%d].key = %v, want %s (order must match config)", index, entry["key"], wantOrder[index])
		}
	}
	if result["defaultModel"] != "p/zeta" {
		t.Fatalf("defaultModel = %v, want p/zeta", result["defaultModel"])
	}
	if result["timeoutMinutes"] != float64(10) {
		t.Fatalf("timeoutMinutes = %v, want 10", result["timeoutMinutes"])
	}
	if result["maxStepsPerTurn"] != float64(100) {
		t.Fatalf("maxStepsPerTurn = %v, want 100", result["maxStepsPerTurn"])
	}
	revision, _ := result["revision"].(string)
	if len(revision) != 64 {
		t.Fatalf("revision = %q, want 64-char hex", revision)
	}
}

func TestAgentsPoolStructuredModelReadAndRuntimePatches(t *testing.T) {
	store := newAgentConfigStoreState(`{
		"secondary_model": {
			"followMain": false, "providers": ["p"], "rule": "route by task",
			"models": {"z": {"description": "Review", "effort": "high", "future": {"x": 1}}, "a": "Quick"}
		},
		"subagent": {"timeout_ms": 60000, "extra": true},
		"loop_control": {"max_steps_per_turn": 10, "future": "keep"},
		"permission": {"rules": [], "dangerous_command_guard": false}
	}`)
	svc := newAgentPoolTestService(t, store)
	before := store.snapshot()
	snap := mustAction(t, svc, "agents.pool.get", `{}`)
	wantEntries := []any{map[string]any{"key": "z", "desc": "Review", "effort": "high"}, map[string]any{"key": "a", "desc": "Quick"}}
	if !reflect.DeepEqual(snap["entries"], wantEntries) || snap["timeoutMs"] != float64(60000) || snap["maxStepsPerTurn"] != float64(10) {
		t.Fatalf("unexpected structured pool snapshot: %#v", snap)
	}
	if rules := mustAction(t, svc, "agents.rules.get", `{}`); rules["dangerousCommandGuard"] != false {
		t.Fatalf("rules unavailable: %#v", rules)
	}
	for _, patch := range []string{`"timeoutMs":1501`, `"maxStepsPerTurn":77`} {
		snap = mustAction(t, svc, "agents.pool.set", fmt.Sprintf(`{"revision":%q,%s}`, snap["revision"], patch))
		if snap["readbackMatched"] != true || !reflect.DeepEqual(snap["entries"], wantEntries) {
			t.Fatalf("runtime patch %s changed pool: %#v", patch, snap)
		}
	}
	if posts := store.recordedPosts(); !reflect.DeepEqual(posts, []string{`{"subagent":{"timeout_ms":1501}}`, `{"loop_control":{"max_steps_per_turn":77}}`}) {
		t.Fatalf("unexpected /config patches: %v", posts)
	}
	before["subagent"].(map[string]any)["timeout_ms"] = float64(1501)
	before["loop_control"].(map[string]any)["max_steps_per_turn"] = float64(77)
	if after := store.snapshot(); !reflect.DeepEqual(after, before) {
		t.Fatalf("runtime patches changed unrelated fields: %#v", after)
	}
}

func TestAgentsPoolProfileKeepsStructuredModel(t *testing.T) {
	store := newAgentConfigStoreState(`{
		"secondary_model": {
			"followMain": false, "providers": ["p"], "rule": "route by task", "default_model": "p/z",
			"models": {"p/z": {"description": "Review", "effort": "high", "future": {"x": 1}}}
		},
		"subagent": {"timeout_ms": 60000}
	}`)
	svc := newAgentPoolTestService(t, store)
	before := store.snapshot()["secondary_model"]
	snap := mustAction(t, svc, "agents.pool.get", `{}`)
	// Profiles submits entries and defaultModel even for a timeout-only difference.
	out := mustAction(t, svc, "agents.pool.set", fmt.Sprintf(`{"revision":%q,"clearPool":false,"entries":[{"key":"p/z","desc":"Review"}],"defaultModel":"p/z","timeoutMs":2500}`, snap["revision"]))
	if after := store.snapshot()["secondary_model"]; !reflect.DeepEqual(before, after) || out["timeoutMs"] != float64(2500) {
		t.Errorf("profile replaced structured model: %#v (readback %v)", after, out["readbackMatched"])
	}
	// A future field cannot be round-tripped by the 1.8 candidate schema.
	// An unrelated timeout edit remains allowed, but stop before replacing it.
	posts := len(store.recordedPosts())
	_, err := svc.Action(context.Background(), "agents.pool.set", json.RawMessage(fmt.Sprintf(`{"revision":%q,"entries":[{"key":"p/z","desc":"Review updated"}],"defaultModel":"p/z"}`, out["revision"])))
	wantNativeFailure(t, err, "AGENT_CONFIG_CONFLICT", 409)
	if !reflect.DeepEqual(before, store.snapshot()["secondary_model"]) || len(store.recordedPosts()) != posts {
		t.Fatal("unsafe replacement reached the controller")
	}
}

func TestAgentsPoolConcurrentGlobalChangeDuringPost(t *testing.T) {
	store := newAgentConfigStoreState(`{"secondary_model":{"models":{"p/z":{"description":"Review","effort":"high"}},"rule":"old"}}`)
	store.replaceModelValues = true
	svc := newAgentPoolTestService(t, store)
	snap := mustAction(t, svc, "agents.pool.get", `{}`)
	store.onPostFn = func(string) {
		store.mu.Lock()
		defer store.mu.Unlock()
		store.applyPatch([]byte(`{"secondary_model":{"rule":"changed","providers":["p","q"]}}`))
	}
	_, err := svc.Action(context.Background(), "agents.pool.set", json.RawMessage(fmt.Sprintf(`{"revision":%q,"poolVersion":2,"entries":[{"key":"p/z","desc":"updated"}]}`, snap["revision"])))
	wantNativeFailure(t, err, "AGENT_CONFIG_CONFLICT", 409)
	got := mustAction(t, svc, "agents.pool.get", `{}`)
	if got["rule"] != "changed" || !reflect.DeepEqual(got["providers"], []any{"p", "q"}) || got["entries"].([]any)[0].(map[string]any)["effort"] != "high" {
		t.Fatal(got)
	}
}

func TestAgentsPoolRejectsLossyProfileReorder(t *testing.T) {
	const objectJSON = `{"description":"Review","effort":"high"}`
	const objectTOML = `{ description = "Review", effort = "high" }`
	for _, tc := range []struct{ name, kap, disk string }{
		{"both", objectJSON, objectTOML},
		{"disk", `"Review"`, objectTOML},
		{"kap", objectJSON, `"Review"`},
	} {
		t.Run(tc.name, func(t *testing.T) {
			store := newAgentConfigStoreState(`{"secondary_model":{"models":{"p/z":` + tc.kap + `,"p/a":"Quick"}}}`)
			svc := newAgentPoolTestService(t, store)
			original := "[secondary_model.models]\n\"p/z\" = " + tc.disk + "\n\"p/a\" = \"Quick\"\n"
			if err := os.WriteFile(store.configPath, []byte(original), 0o600); err != nil {
				t.Fatal(err)
			}
			store.lastTOML = []byte(original)
			snap := mustAction(t, svc, "agents.pool.get", `{}`)
			_, err := svc.Action(context.Background(), "agents.pool.set", json.RawMessage(fmt.Sprintf(
				`{"revision":%q,"entries":[{"key":"p/a","desc":"Quick"},{"key":"p/z","desc":"Review"}],"defaultModel":"p/a"}`, snap["revision"])))
			wantNativeFailure(t, err, "AGENT_CONFIG_CONFLICT", http.StatusConflict)
			if got, err := os.ReadFile(store.configPath); err != nil || string(got) != original || len(store.recordedPosts()) > 0 {
				t.Fatalf("lossy reorder touched config: %v\n%s", err, got)
			}
		})
	}
}

// The legacy mock only replays string descriptions. Reload the complete fixture
// for each GET so object-valued models really round-trip.
func agentPoolServiceFromTOML(t *testing.T, original string) (*NativeService, *agentConfigStore) {
	t.Helper()
	store := newAgentConfigStoreState(`{}`)
	svc := newAgentPoolTestService(t, store)
	if err := os.WriteFile(store.configPath, []byte(original), 0o600); err != nil {
		t.Fatal(err)
	}
	store.ignoreReload = true
	store.onGetFn = func(int) {
		data, err := os.ReadFile(store.configPath)
		if err != nil {
			t.Error(err)
			return
		}
		doc, err := parseTOMLDocument(string(data))
		if err != nil {
			t.Error(err)
			return
		}
		store.mu.Lock()
		store.state = marshalJSONValue(doc)
		store.mu.Unlock()
	}
	return svc, store
}

func TestAgentsPoolRuntimeClearPreservesSecondaryModel(t *testing.T) {
	for _, tc := range []struct{ name, config string }{
		{"object", `[secondary_model]
followMain = false
providers = ["p"]
rule = "route by task"
[secondary_model.models]
# Keep the official model metadata.
z = { description = "Review", effort = "high", future = { x = 1 } }
a = "Quick"
`},
		{"inline", `secondary_model = { followMain = true, models = { z = { description = "Review", effort = "high" } } }
`},
		{"absent", ""},
	} {
		t.Run(tc.name, func(t *testing.T) {
			original := tc.config + "[subagent]\ntimeout_ms = 60000\nextra = true\n[loop_control]\nmax_steps_per_turn = 10\n"
			svc, store := agentPoolServiceFromTOML(t, original)
			snap := mustAction(t, svc, "agents.pool.get", `{}`)
			out := mustAction(t, svc, "agents.pool.set", fmt.Sprintf(`{"revision":%q,"clearTimeout":true}`, snap["revision"]))
			if out["timeoutMs"] != float64(0) || out["readbackMatched"] != true {
				t.Fatalf("timeout clear failed: %#v", out)
			}
			got, err := os.ReadFile(store.configPath)
			if err != nil {
				t.Fatal(err)
			}
			if !sameManagedTOMLState([]byte(original), got, nil) || !strings.Contains(string(got), "extra = true") {
				t.Fatalf("clearTimeout rewrote unrelated config despite successful readback:\n%s", got)
			}
		})
	}
}

func TestAgentsPoolRuntimeClearMergedRollback(t *testing.T) {
	const original = `subagent = { timeout_ms = 60000, extra = { text = "a # b" } } # limit note
[secondary_model.models]
z = { description = "Review", effort = "high", future = { x = 1 } }
`
	const concurrent = "\n[providers.other]\nname = \"Other\"\n"
	svc, store := agentPoolServiceFromTOML(t, original)
	snap := mustAction(t, svc, "agents.pool.get", `{}`)
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	store.failGetFn = func(gc int) bool {
		if gc != 3 {
			return false
		}
		data, err := os.ReadFile(store.configPath)
		if err != nil || bytes.Contains(data, []byte("timeout_ms")) {
			t.Errorf("clear did not reach disk: %v\n%s", err, data)
		} else if err := os.WriteFile(store.configPath, append(data, concurrent...), 0o600); err != nil {
			t.Error(err)
		}
		cancel()
		return true
	}
	_, err := svc.Action(ctx, "agents.pool.set", json.RawMessage(fmt.Sprintf(`{"revision":%q,"clearTimeout":true}`, snap["revision"])))
	if err != context.Canceled {
		t.Fatalf("expected successful rollback on cancellation, got %v", err)
	}
	got, err := os.ReadFile(store.configPath)
	if err != nil {
		t.Fatal(err)
	}
	want, err := parseTOMLDocument(original + concurrent)
	if err != nil {
		t.Fatal(err)
	}
	after, err := parseTOMLDocument(string(got))
	if err != nil || !reflect.DeepEqual(after, want) || !strings.Contains(string(got), "# limit note") {
		t.Fatalf("rollback lost model metadata, runtime settings or concurrent update: %v\n%s", err, got)
	}
}

func TestAgentsPoolRuntimeRootFieldsKeepScopeAndComments(t *testing.T) {
	for _, tc := range []struct{ name, runtime string }{
		{"dotted", "subagent.timeout_ms = 60000 # keep limit note\nsubagent.extra = { text = \"a # b\" }\n"},
		{"inline", "subagent = { timeout_ms = 60000, extra = { text = \"a # b\" } } # keep limit note\n"},
		{"same comment", "subagent.timeout_ms = 60000 # keep limit note\nsubagent.extra = \"x\" # keep limit note\n"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			original := `# root comment
example = """
subagent.timeout_ms = 888
[providers.not_a_table]
"""
secondary_model.models.z = { description = "Review", effort = "high" } # keep model note
` + tc.runtime + `# keep unrelated fields
root_note = "root"
[providers.demo]
name = "demo"
[loop_control]
max_steps_per_turn = 10
`
			before, err := parseTOMLDocument(original)
			if err != nil {
				t.Fatal(err)
			}
			svc, store := agentPoolServiceFromTOML(t, original)
			snap := mustAction(t, svc, "agents.pool.get", `{}`)
			mustAction(t, svc, "agents.pool.set", fmt.Sprintf(`{"revision":%q,"clearTimeout":true}`, snap["revision"]))
			updated, err := os.ReadFile(store.configPath)
			if err != nil {
				t.Fatal(err)
			}
			delete(before["subagent"].(map[string]any), "timeout_ms")
			after, err := parseTOMLDocument(string(updated))
			if err != nil || !reflect.DeepEqual(before, after) {
				t.Fatalf("runtime fields changed scope: %v\n%s", err, updated)
			}
			for _, comment := range []string{"# root comment", "# keep model note", "# keep limit note", "# keep unrelated fields"} {
				if strings.Count(string(updated), comment) != strings.Count(original, comment) {
					t.Fatalf("lost or duplicated %q:\n%s", comment, updated)
				}
			}
		})
	}
}

func TestAgentsPoolGetDefaultsWhenUnset(t *testing.T) {
	service := newAgentPoolTestService(t, newAgentConfigStore(map[string]any{}))
	result := mustAction(t, service, "agents.pool.get", `{}`)
	if entries, ok := result["entries"].([]any); !ok || len(entries) != 0 {
		t.Fatalf("entries = %#v, want empty", result["entries"])
	}
	if result["timeoutMinutes"] != float64(0) || result["maxStepsPerTurn"] != float64(0) {
		t.Fatalf("unset timers = %v/%v, want 0/0", result["timeoutMinutes"], result["maxStepsPerTurn"])
	}
}

func TestAgentsPoolSetWritesOrderedPatchAndReadsBack(t *testing.T) {
	store := newAgentConfigStoreState(agentStateFixtureJSON)
	service := newAgentPoolTestService(t, store)
	first := mustAction(t, service, "agents.pool.get", `{}`)
	revision, _ := first["revision"].(string)

	payload := `{"revision":"` + revision + `","entries":[{"key":"p/new","desc":"新的第一优先"},{"key":"p/zeta","desc":"第二个"}],"defaultModel":"p/zeta","timeoutMinutes":20,"maxStepsPerTurn":250}`
	result := mustAction(t, service, "agents.pool.set", payload)
	if result["readbackMatched"] != true {
		t.Fatalf("readbackMatched = %v", result["readbackMatched"])
	}
	entries := result["entries"].([]any)
	if len(entries) != 2 || entries[0].(map[string]any)["key"] != "p/new" {
		t.Fatalf("entries = %#v, want p/new first", entries)
	}
	if result["timeoutMinutes"] != float64(20) || result["maxStepsPerTurn"] != float64(250) {
		t.Fatalf("timers = %v/%v, want 20/250", result["timeoutMinutes"], result["maxStepsPerTurn"])
	}

	posts := store.recordedPosts()
	if len(posts) != 0 {
		t.Fatalf("POST /config count = %d, want 0 (pool + subagent + loop_control written in a single atomic config.toml replace): %v", len(posts), posts)
	}
	diskTOML, err := os.ReadFile(store.configPath)
	if err != nil {
		t.Fatal(err)
	}
	diskDoc, err := parseTOMLDocument(string(diskTOML))
	if err != nil {
		t.Fatalf("rewritten config.toml failed TOML 1.0 parse: %v\n%s", err, diskTOML)
	}
	if sub, ok := diskDoc["subagent"].(map[string]any); !ok || sub["timeout_ms"] != int64(1200000) {
		t.Fatalf("disk config.toml subagent.timeout_ms mismatch: %#v", diskDoc["subagent"])
	}
	if loop, ok := diskDoc["loop_control"].(map[string]any); !ok || loop["max_steps_per_turn"] != int64(250) {
		t.Fatalf("disk config.toml loop_control.max_steps_per_turn mismatch: %#v", diskDoc["loop_control"])
	}
	state := store.snapshot()
	secondary := state["secondary_model"].(map[string]any)
	models := secondary["models"].(map[string]any)
	if _, has := models["p/alpha"]; has {
		t.Fatalf("removed model p/alpha still in models: %#v", models)
	}
	if secondary["default_model"] != "p/zeta" {
		t.Fatalf("default_model = %v, want p/zeta", secondary["default_model"])
	}
	if state["subagent"].(map[string]any)["timeout_ms"] != float64(1200000) {
		t.Fatalf("timeout_ms = %v, want 1200000", state["subagent"])
	}
	if state["loop_control"].(map[string]any)["max_steps_per_turn"] != float64(250) {
		t.Fatalf("max_steps_per_turn = %v, want 250", state["loop_control"])
	}
}

func TestAgentsPoolSetPartialKeepsOtherSecondaryFields(t *testing.T) {
	state := agentStateFixture()
	state["secondary_model"].(map[string]any)["note"] = "user remark"
	store := newAgentConfigStore(state)
	service := newAgentPoolTestService(t, store)
	first := mustAction(t, service, "agents.pool.get", `{}`)
	revision, _ := first["revision"].(string)

	payload := `{"revision":"` + revision + `","entries":[{"key":"p/zeta","desc":"第一个"}],"timeoutMinutes":15}`
	result := mustAction(t, service, "agents.pool.set", payload)
	if result["readbackMatched"] != true {
		t.Fatalf("readbackMatched = %v", result["readbackMatched"])
	}
	state = store.snapshot()
	secondary := state["secondary_model"].(map[string]any)
	if secondary["note"] != "user remark" {
		t.Fatalf("secondary_model.note lost: %#v", secondary)
	}
	// The official merge keeps unknown keys like the legacy "defaultModel" form,
	// but the canonical default_model must carry the requested default.
	if secondary["default_model"] != "p/zeta" {
		t.Fatalf("default_model = %v, want p/zeta (previous default preserved)", secondary["default_model"])
	}
}

func TestAgentsPoolSetClearPool(t *testing.T) {
	store := newAgentConfigStoreState(agentStateFixtureJSON)
	service := newAgentPoolTestService(t, store)
	first := mustAction(t, service, "agents.pool.get", `{}`)
	revision, _ := first["revision"].(string)

	result := mustAction(t, service, "agents.pool.set", `{"revision":"`+revision+`","clearPool":true}`)
	if result["readbackMatched"] != true {
		t.Fatalf("readbackMatched = %v", result["readbackMatched"])
	}
	state := store.snapshot()
	if _, has := state["secondary_model"]; has {
		t.Fatalf("secondary_model should be removed after clearPool: %#v", state["secondary_model"])
	}
	second := mustAction(t, service, "agents.pool.get", `{}`)
	if entries, ok := second["entries"].([]any); !ok || len(entries) != 0 {
		t.Fatalf("entries after clear = %#v, want empty", second["entries"])
	}
}

func TestAgentsPoolSetRevisionConflict(t *testing.T) {
	store := newAgentConfigStoreState(agentStateFixtureJSON)
	service := newAgentPoolTestService(t, store)
	_, err := service.Action(context.Background(), "agents.pool.set", json.RawMessage(`{"revision":"deadbeef","entries":[{"key":"p/zeta","desc":""}]}`))
	wantNativeFailure(t, err, "AGENT_CONFIG_CONFLICT", http.StatusConflict)
	_, err = service.Action(context.Background(), "agents.pool.set", json.RawMessage(`{"entries":[{"key":"p/zeta","desc":""}]}`))
	wantNativeFailure(t, err, "AGENT_CONFIG_CONFLICT", http.StatusConflict)
	if posts := store.recordedPosts(); len(posts) != 0 {
		t.Fatalf("conflict must not write, posts = %v", posts)
	}
}

func TestAgentsPoolSetRejectsUnknownFieldsAndBadRanges(t *testing.T) {
	store := newAgentConfigStoreState(agentStateFixtureJSON)
	service := newAgentPoolTestService(t, store)
	first := mustAction(t, service, "agents.pool.get", `{}`)
	revision, _ := first["revision"].(string)

	cases := []string{
		`{"revision":"` + revision + `","entries":[{"key":"p/a","desc":""}],"intruder":1}`,
		`{"revision":"` + revision + `","entries":[{"key":"p/a","desc":""}],"timeoutMinutes":0}`,
		`{"revision":"` + revision + `","entries":[{"key":"p/a","desc":""}],"timeoutMinutes":121}`,
		`{"revision":"` + revision + `","entries":[{"key":"p/a","desc":""}],"maxStepsPerTurn":0}`,
		`{"revision":"` + revision + `","entries":[{"key":"p/a","desc":""}],"maxStepsPerTurn":5001}`,
		`{"revision":"` + revision + `","entries":[{"key":"","desc":""}]}`,
		`{"revision":"` + revision + `","entries":[{"key":"p/a","desc":""},{"key":"p/a","desc":""}]}`,
		`{"revision":"` + revision + `","entries":[{"key":"p/a","desc":""}],"defaultModel":"p/missing"}`,
	}
	for index, payload := range cases {
		_, err := service.Action(context.Background(), "agents.pool.set", json.RawMessage(payload))
		if err == nil {
			t.Fatalf("case %d accepted payload %s", index, payload)
		}
		native, ok := err.(*NativeError)
		if !ok || native.Status != http.StatusBadRequest {
			t.Fatalf("case %d error = %v, want 400", index, err)
		}
	}
	if posts := store.recordedPosts(); len(posts) != 0 {
		t.Fatalf("invalid payloads must not write, posts = %v", posts)
	}
}

func TestAgentsRulesGetDefaultsGuardTrue(t *testing.T) {
	service := newAgentPoolTestService(t, newAgentConfigStore(map[string]any{}))
	result := mustAction(t, service, "agents.rules.get", `{}`)
	if result["dangerousCommandGuard"] != true {
		t.Fatalf("dangerousCommandGuard = %v, want true by default", result["dangerousCommandGuard"])
	}
	if rules, ok := result["rules"].([]any); ok && len(rules) != 0 {
		t.Fatalf("rules = %#v, want empty", result["rules"])
	}
}

func TestAgentsRulesGetReadsPermissionSection(t *testing.T) {
	service := newAgentPoolTestService(t, newAgentConfigStoreState(agentStateFixtureJSON))
	result := mustAction(t, service, "agents.rules.get", `{}`)
	if result["dangerousCommandGuard"] != true {
		t.Fatalf("dangerousCommandGuard = %v, want true", result["dangerousCommandGuard"])
	}
	rules := result["rules"].([]any)
	if len(rules) != 1 {
		t.Fatalf("rules = %#v, want 1", rules)
	}
	rule := rules[0].(map[string]any)
	if rule["decision"] != "allow" || rule["scope"] != "user" || rule["pattern"] != "git status" {
		t.Fatalf("rule = %#v", rule)
	}
}

func TestAgentsRulesSetWritesAndPreservesPermissionFields(t *testing.T) {
	store := newAgentConfigStoreState(agentStateFixtureJSON)
	service := newAgentPoolTestService(t, store)
	first := mustAction(t, service, "agents.rules.get", `{}`)
	revision, _ := first["revision"].(string)

	payload := `{"revision":"` + revision + `","rules":[{"decision":"deny","scope":"project","pattern":"rm -rf (force)","reason":"危险"},{"decision":"ask","scope":"user","pattern":"bash *"}],"dangerousCommandGuard":false}`
	result := mustAction(t, service, "agents.rules.set", payload)
	if result["readbackMatched"] != true {
		t.Fatalf("readbackMatched = %v", result["readbackMatched"])
	}
	if result["dangerousCommandGuard"] != false {
		t.Fatalf("guard = %v, want false", result["dangerousCommandGuard"])
	}
	if len(result["rules"].([]any)) != 2 {
		t.Fatalf("rules = %#v, want 2", result["rules"])
	}
	state := store.snapshot()
	permission := state["permission"].(map[string]any)
	if _, has := permission["tool_policy"]; !has {
		t.Fatalf("permission.tool_policy lost: %#v", permission)
	}
	if permission["dangerous_command_guard"] != false {
		t.Fatalf("dangerous_command_guard = %v, want false", permission["dangerous_command_guard"])
	}
	if extra := permission["extra_kept"]; extra != nil {
		t.Fatalf("unexpected field: %v", extra)
	}
}

func TestAgentsRulesSetValidationAndConflict(t *testing.T) {
	store := newAgentConfigStoreState(agentStateFixtureJSON)
	service := newAgentPoolTestService(t, store)
	first := mustAction(t, service, "agents.rules.get", `{}`)
	revision, _ := first["revision"].(string)

	cases := []string{
		`{"revision":"` + revision + `","rules":[{"decision":"maybe","scope":"user","pattern":"git"}]}`,
		`{"revision":"` + revision + `","rules":[{"decision":"allow","scope":"global","pattern":"git"}]}`,
		`{"revision":"` + revision + `","rules":[{"decision":"allow","scope":"user","pattern":"  "}]}`,
		`{"revision":"` + revision + `","rules":[{"decision":"allow","scope":"user","pattern":"tool (open"}]}`,
		`{"revision":"` + revision + `","rules":[{"decision":"allow","scope":"user","pattern":"(open)"}]}`,
		`{"revision":"stale","rules":[{"decision":"allow","scope":"user","pattern":"git"}]}`,
		`{"revision":"` + revision + `","rules":[{"decision":"allow","scope":"user","pattern":"git"}],"unknown":1}`,
	}
	for index, payload := range cases {
		_, err := service.Action(context.Background(), "agents.rules.set", json.RawMessage(payload))
		if err == nil {
			t.Fatalf("case %d accepted %s", index, payload)
		}
		native, ok := err.(*NativeError)
		if !ok {
			t.Fatalf("case %d error = %T, want *NativeError", index, err)
		}
		if native.Code == "AGENT_CONFIG_CONFLICT" && native.Status != http.StatusConflict {
			t.Fatalf("case %d conflict status = %d", index, native.Status)
		}
		if native.Code != "AGENT_CONFIG_CONFLICT" && native.Status != http.StatusBadRequest {
			t.Fatalf("case %d error = %s/%d, want validation 400 or conflict 409", index, native.Code, native.Status)
		}
	}
	if posts := store.recordedPosts(); len(posts) != 0 {
		t.Fatalf("rejected payloads must not write, posts = %v", posts)
	}
}

func TestAgentsPoolDeleteAndReorderUnderRealDeepMerge(t *testing.T) {
	store := newAgentConfigStoreState(`{
		"default_model": "main/primary",
		"secondary_model": {
			"default_model": "prov/a",
			"models": {
				"prov/a": "Alpha",
				"prov/b": "Beta"
			},
			"note": "keep-me"
		},
		"subagent": {"timeout_ms": 180000},
		"loop_control": {"max_steps_per_turn": 50}
	}`)
	service := newAgentPoolTestService(t, store)

	snap1 := mustAction(t, service, "agents.pool.get", `{}`)
	rev1 := snap1["revision"].(string)

	// Reorder B before A under true recursive deepMerge mock.
	resReorder := mustAction(t, service, "agents.pool.set", `{
		"revision": "`+rev1+`",
		"clearPool": false,
		"entries": [{"key":"prov/b","desc":"Beta"},{"key":"prov/a","desc":"Alpha"}],
		"defaultModel": "prov/b"
	}`)
	if resReorder["readbackMatched"] != true {
		t.Fatalf("reorder readbackMatched = %v", resReorder["readbackMatched"])
	}
	gotEntries := resReorder["entries"].([]any)
	if len(gotEntries) != 2 || gotEntries[0].(map[string]any)["key"] != "prov/b" || gotEntries[1].(map[string]any)["key"] != "prov/a" {
		t.Fatalf("reordered entries = %#v, want [prov/b, prov/a]", gotEntries)
	}
	if top := store.snapshot()["default_model"]; top != "main/primary" {
		t.Fatalf("top-level default_model clobbered: %v", top)
	}

	// Delete prov/a leaving only prov/b.
	rev2 := resReorder["revision"].(string)
	resDelete := mustAction(t, service, "agents.pool.set", `{
		"revision": "`+rev2+`",
		"clearPool": false,
		"entries": [{"key":"prov/b","desc":"Beta"}],
		"defaultModel": "prov/b"
	}`)
	gotAfterDel := resDelete["entries"].([]any)
	if len(gotAfterDel) != 1 || gotAfterDel[0].(map[string]any)["key"] != "prov/b" {
		t.Fatalf("deleted entries = %#v, want [prov/b]", gotAfterDel)
	}
	sec := store.snapshot()["secondary_model"].(map[string]any)
	if sec["note"] != "keep-me" {
		t.Fatalf("preserved note lost: %#v", sec)
	}
}

func TestAgentsPoolClearAndStandaloneTimeoutAndMaxSteps(t *testing.T) {
	store := newAgentConfigStoreState(`{
		"secondary_model": {
			"default_model": "prov/a",
			"models": {"prov/a": "Alpha"}
		},
		"subagent": {"timeout_ms": 120000},
		"loop_control": {"max_steps_per_turn": 40}
	}`)
	service := newAgentPoolTestService(t, store)

	// 1. Standalone timeout update while pool exists must NOT clear pool.
	snap1 := mustAction(t, service, "agents.pool.get", `{}`)
	res1 := mustAction(t, service, "agents.pool.set", `{"revision":"`+snap1["revision"].(string)+`","timeoutMinutes":15}`)
	if len(res1["entries"].([]any)) != 1 {
		t.Fatalf("standalone timeout must keep pool intact, got %#v", res1["entries"])
	}
	if res1["timeoutMinutes"].(float64) != 15 {
		t.Fatalf("timeoutMinutes = %v, want 15", res1["timeoutMinutes"])
	}

	// 2. Explicit clearPool with entries: [] must succeed.
	res2 := mustAction(t, service, "agents.pool.set", `{"revision":"`+res1["revision"].(string)+`","clearPool":true,"entries":[]}`)
	if entries, ok := res2["entries"].([]any); !ok || len(entries) != 0 {
		t.Fatalf("clearPool entries = %#v, want empty", entries)
	}

	// 3. Standalone timeout update when pool is empty must write timeoutMinutes.
	res3 := mustAction(t, service, "agents.pool.set", `{"revision":"`+res2["revision"].(string)+`","timeoutMinutes":25}`)
	if res3["timeoutMinutes"].(float64) != 25 {
		t.Fatalf("empty-pool timeoutMinutes = %v, want 25", res3["timeoutMinutes"])
	}

	// 4. Standalone maxStepsPerTurn update when pool is empty must write maxStepsPerTurn.
	res4 := mustAction(t, service, "agents.pool.set", `{"revision":"`+res3["revision"].(string)+`","maxStepsPerTurn":99}`)
	if res4["maxStepsPerTurn"].(float64) != 99 {
		t.Fatalf("empty-pool maxStepsPerTurn = %v, want 99", res4["maxStepsPerTurn"])
	}
	if res4["timeoutMinutes"].(float64) != 25 {
		t.Fatalf("timeoutMinutes drifted = %v, want 25", res4["timeoutMinutes"])
	}
}

func TestAgentsRulesFirstSaveWhenEmpty(t *testing.T) {
	store := newAgentConfigStoreState(`{}`)
	service := newAgentPoolTestService(t, store)

	snap := mustAction(t, service, "agents.rules.get", `{}`)
	rev := snap["revision"].(string)
	if rev == "" {
		t.Fatal("expected non-empty revision for empty config")
	}
	res := mustAction(t, service, "agents.rules.set", `{
		"revision": "`+rev+`",
		"rules": [{"decision":"allow","scope":"user","pattern":"git status"}],
		"dangerousCommandGuard": false
	}`)
	if res["readbackMatched"] != true {
		t.Fatalf("readbackMatched = %v", res["readbackMatched"])
	}
	if res["dangerousCommandGuard"] != false {
		t.Fatalf("dangerousCommandGuard = %v, want false", res["dangerousCommandGuard"])
	}
	if len(res["rules"].([]any)) != 1 {
		t.Fatalf("rules = %#v, want 1", res["rules"])
	}
}

func TestAgentsPoolRealKAPDeepMergeCannotDeleteViaPost(t *testing.T) {
	store := newAgentConfigStoreState(`{
		"secondary_model": {
			"default_model": "prov/a",
			"models": {"prov/a": "Alpha", "prov/b": "Beta"}
		}
	}`)
	// Direct POST with null or subset must leave old keys and order intact,
	// matching real KAP 1.5.1 configPure.ts deepMerge.
	store.applyPatch([]byte(`{"secondary_model":null}`))
	if _, ok := store.snapshot()["secondary_model"]; !ok {
		t.Fatal("real KAP deepMerge must keep secondary_model on null patch")
	}
	store.applyPatch([]byte(`{"secondary_model":{"default_model":"prov/b","models":{"prov/b":"Beta"}}}`))
	sec, _ := readSecondaryModel(store.state)
	entries := orderedModelEntries(decodeAgentSecondaryModel(sec).Models)
	if len(entries) != 2 || entries[0].Key != "prov/a" || entries[1].Key != "prov/b" {
		t.Fatalf("real KAP deepMerge should preserve prov/a before prov/b, got %+v", entries)
	}
}

func TestAgentsPoolConfigTomlRollbackOnReloadMismatchOrSecondStepFailure(t *testing.T) {
	origTimeout, origInterval := agentPoolReloadTimeout, agentPoolReloadInterval
	agentPoolReloadTimeout = 120 * time.Millisecond
	agentPoolReloadInterval = 20 * time.Millisecond
	t.Cleanup(func() {
		agentPoolReloadTimeout = origTimeout
		agentPoolReloadInterval = origInterval
	})

	// Case 1: Reload does not reflect disk change (e.g. env overlay) -> restore config.toml, never POST subagent.
	store1 := newAgentConfigStoreState(`{
		"default_model": "main/primary",
		"secondary_model": {
			"default_model": "prov/a",
			"models": {"prov/a": "Alpha", "prov/b": "Beta"}
		},
		"subagent": {"timeout_ms": 60000}
	}`)
	store1.ignoreReload = true
	svc1 := newAgentPoolTestService(t, store1)
	before1, err := os.ReadFile(store1.configPath)
	if err != nil {
		t.Fatal(err)
	}
	snap1 := mustAction(t, svc1, "agents.pool.get", `{}`)
	_, err = svc1.Action(context.Background(), "agents.pool.set", json.RawMessage(`{
		"revision": "`+snap1["revision"].(string)+`",
		"entries": [{"key":"prov/b","desc":"Beta"}],
		"defaultModel": "prov/b",
		"timeoutMinutes": 30
	}`))
	wantNativeFailure(t, err, "AGENT_CONFIG_CONFLICT", http.StatusConflict)
	if posts := store1.recordedPosts(); len(posts) != 0 {
		t.Fatalf("must not POST subagent when config.toml reload fails: %v", posts)
	}
	after1, err := os.ReadFile(store1.configPath)
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(before1, after1) {
		t.Fatalf("config.toml was not restored byte-for-byte after reload mismatch:\nwant:\n%s\ngot:\n%s", before1, after1)
	}

	// Case 2: Originally missing loop_control.max_steps_per_turn -> reload fails ->
	// atomic rollback restores original config.toml with zero POST /config calls,
	// leaving neither disk nor host with max_steps_per_turn.
	store2 := newAgentConfigStoreState(`{
		"default_model": "main/primary",
		"secondary_model": {
			"default_model": "prov/a",
			"models": {"prov/a": "Alpha", "prov/b": "Beta"}
		}
	}`)
	svc2 := newAgentPoolTestService(t, store2)
	before2, err := os.ReadFile(store2.configPath)
	if err != nil {
		t.Fatal(err)
	}
	snap2 := mustAction(t, svc2, "agents.pool.get", `{}`)
	// Fail reload GETs while the rewritten config.toml is on disk so reload times out
	// and triggers rollback; once rollback restores config.toml, verification GETs succeed.
	store2.failGetFn = func(gc int) bool {
		if gc < 3 {
			return false
		}
		cur, readErr := os.ReadFile(store2.configPath)
		return readErr == nil && strings.Contains(string(cur), "max_steps_per_turn = 200")
	}
	_, err = svc2.Action(context.Background(), "agents.pool.set", json.RawMessage(`{
		"revision": "`+snap2["revision"].(string)+`",
		"entries": [{"key":"prov/b","desc":"Beta"}],
		"defaultModel": "prov/b",
		"maxStepsPerTurn": 200
	}`))
	if err == nil {
		t.Fatal("expected error when reload GET fails after atomic TOML write")
	}
	if posts := store2.recordedPosts(); len(posts) != 0 {
		t.Fatalf("atomic TOML path must issue zero POST /config calls: %v", posts)
	}
	after2, err := os.ReadFile(store2.configPath)
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(before2, after2) {
		t.Fatalf("config.toml was not restored byte-for-byte when original max_steps_per_turn was absent:\nwant:\n%s\ngot:\n%s", before2, after2)
	}
	if _, hasLoop := store2.snapshot()["loop_control"]; hasLoop {
		t.Fatalf("host state still contains loop_control after rollback: %#v", store2.snapshot()["loop_control"])
	}
}

func TestAgentsPoolConfigTomlRefusesSymlink(t *testing.T) {
	store := newAgentConfigStoreState(`{
		"secondary_model": {
			"default_model": "prov/a",
			"models": {"prov/a": "Alpha", "prov/b": "Beta"}
		}
	}`)
	svc := newAgentPoolTestService(t, store)
	snap := mustAction(t, svc, "agents.pool.get", `{}`)
	outside := filepath.Join(t.TempDir(), "outside.toml")
	outsideContent := "# outside\n[secondary_model]\ndefault_model = \"prov/a\"\n\n[secondary_model.models]\n\"prov/a\" = \"Alpha\"\n\"prov/b\" = \"Beta\"\n"
	if err := os.WriteFile(outside, []byte(outsideContent), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.Remove(store.configPath); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(outside, store.configPath); err != nil {
		t.Skipf("symlink unsupported: %v", err)
	}
	_, err := svc.Action(context.Background(), "agents.pool.set", json.RawMessage(`{
		"revision": "`+snap["revision"].(string)+`",
		"clearPool": true
	}`))
	if err == nil {
		t.Fatal("expected symlink config.toml to be refused")
	}
	got, _ := os.ReadFile(outside)
	if string(got) != outsideContent {
		t.Fatalf("outside symlink target was modified: %q", string(got))
	}
}

func TestAgentsPoolDeepMergeMatchesRealKAPNullSemantics(t *testing.T) {
	store := newAgentConfigStoreState(`{
		"secondary_model": {
			"default_model": "prov/a",
			"note": "keep-or-null",
			"models": {"prov/a": "Alpha", "prov/b": "Beta"}
		}
	}`)
	// Top-level null returns existing section (patch ?? base).
	store.applyPatch([]byte(`{"secondary_model":null}`))
	if _, ok := store.snapshot()["secondary_model"]; !ok {
		t.Fatal("top-level null must keep existing section")
	}
	// Nested property null inside an object assigns null directly (configPure.ts:26).
	store.applyPatch([]byte(`{"secondary_model":{"note":null}}`))
	sec := store.snapshot()["secondary_model"].(map[string]any)
	val, exists := sec["note"]
	if !exists || val != nil {
		t.Fatalf("nested null property must assign null, got exists=%v val=%#v", exists, val)
	}
}

func TestAgentsPoolRollbackOnFinalReadbackFailureAndConcurrentEditProtection(t *testing.T) {
	origTimeout, origInterval := agentPoolReloadTimeout, agentPoolReloadInterval
	agentPoolReloadTimeout = 400 * time.Millisecond
	agentPoolReloadInterval = 20 * time.Millisecond
	t.Cleanup(func() {
		agentPoolReloadTimeout = origTimeout
		agentPoolReloadInterval = origInterval
	})

	// Case A: Originally absent loop_control.max_steps_per_turn + concurrent unrelated
	// [providers.other] edit lands before rollback -> merged rollback deletes the newly
	// added max_steps_per_turn key from TOML (never POSTing null to KAP) while preserving
	// [providers.other] and restoring [secondary_model].
	storeA := newAgentConfigStoreState(`{
		"default_model": "main/primary",
		"secondary_model": {
			"default_model": "prov/a",
			"models": {"prov/a": "Alpha", "prov/b": "Beta"}
		}
	}`)
	svcA := newAgentPoolTestService(t, storeA)
	snapA := mustAction(t, svcA, "agents.pool.get", `{}`)
	ctxA, cancelA := context.WithCancel(context.Background())
	concurrentSectionA := "\n[providers.other]\ntype = \"anthropic\"\nbase_url = \"https://api.example.com\"\n"
	injectedA := false
	storeA.onGetFn = func(gc int) {
		if gc == 3 && !injectedA {
			injectedA = true
			if cur, readErr := os.ReadFile(storeA.configPath); readErr == nil {
				_ = os.WriteFile(storeA.configPath, append(cur, []byte(concurrentSectionA)...), 0o600)
			}
			cancelA()
		}
	}
	storeA.failGetFn = func(gc int) bool { return gc == 3 }
	_, err := svcA.Action(ctxA, "agents.pool.set", json.RawMessage(`{
		"revision": "`+snapA["revision"].(string)+`",
		"entries": [{"key":"prov/b","desc":"Beta"}],
		"defaultModel": "prov/b",
		"maxStepsPerTurn": 200
	}`))
	if err == nil {
		t.Fatal("expected error when caller ctx cancelled in Case A")
	}
	if posts := storeA.recordedPosts(); len(posts) != 0 {
		t.Fatalf("atomic TOML write must issue zero POSTs in Case A: %v", posts)
	}
	afterA, err := os.ReadFile(storeA.configPath)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(afterA), "[providers.other]") || !strings.Contains(string(afterA), "https://api.example.com") {
		t.Fatalf("merged rollback dropped concurrent [providers.other]:\n%s", afterA)
	}
	if strings.Contains(string(afterA), "max_steps_per_turn") || strings.Contains(string(afterA), "[loop_control]") {
		t.Fatalf("merged rollback left newly added max_steps_per_turn behind:\n%s", afterA)
	}
	if _, hasLoop := storeA.snapshot()["loop_control"]; hasLoop {
		t.Fatalf("host state still has loop_control after rollback: %#v", storeA.snapshot()["loop_control"])
	}
	if snapAAfter := mustAction(t, svcA, "agents.pool.get", `{}`); snapAAfter["defaultModel"] != "prov/a" {
		t.Fatalf("pool defaultModel not restored in Case A: %#v", snapAAfter)
	}

	// Case B: Caller ctx cancelled during reload poll -> byte-identical rollback still
	// completes AND issues verification GETs in context.WithoutCancel(ctx) to prove
	// the host reloaded back to the original state, with zero POSTs.
	storeB := newAgentConfigStoreState(`{
		"default_model": "main/primary",
		"secondary_model": {
			"default_model": "prov/a",
			"models": {"prov/a": "Alpha", "prov/b": "Beta"}
		},
		"subagent": {"timeout_ms": 60000}
	}`)
	svcB := newAgentPoolTestService(t, storeB)
	beforeB, err := os.ReadFile(storeB.configPath)
	if err != nil {
		t.Fatal(err)
	}
	snapB := mustAction(t, svcB, "agents.pool.get", `{}`)
	callCtx, cancelCall := context.WithCancel(context.Background())
	cancelledGet := false
	getCountAtCancel := 0
	storeB.onGetFn = func(gc int) {
		if gc == 3 && !cancelledGet {
			cancelledGet = true
			// Load the rewritten config into the mock host before failing this GET, so
			// host memory genuinely holds the mutated state and only a real post-rollback
			// verification GET can observe and confirm host recovery.
			storeB.mu.Lock()
			storeB.syncFromDiskLocked()
			getCountAtCancel = gc
			storeB.mu.Unlock()
			cancelCall()
		}
	}
	storeB.failGetFn = func(gc int) bool { return gc == 3 }
	_, err = svcB.Action(callCtx, "agents.pool.set", json.RawMessage(`{
		"revision": "`+snapB["revision"].(string)+`",
		"entries": [{"key":"prov/b","desc":"Beta"}],
		"defaultModel": "prov/b",
		"timeoutMinutes": 30
	}`))
	if err == nil {
		t.Fatal("expected error when caller ctx is cancelled during reload poll")
	}
	if posts := storeB.recordedPosts(); len(posts) != 0 {
		t.Fatalf("atomic TOML write must issue zero POSTs in Case B: %v", posts)
	}
	storeB.mu.Lock()
	getCountAfterAction := storeB.getCount
	storeB.mu.Unlock()
	if getCountAfterAction <= getCountAtCancel {
		t.Fatalf("expected rollback verification GET after cancel (atCancel=%d, afterAction=%d)", getCountAtCancel, getCountAfterAction)
	}
	afterB, err := os.ReadFile(storeB.configPath)
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(beforeB, afterB) {
		t.Fatalf("config.toml was not rolled back byte-for-byte after caller cancellation:\nwant:\n%s\ngot:\n%s", beforeB, afterB)
	}
	// Assert host state BEFORE making any extra agents.pool.get call, proving
	// rollback itself drove host verification.
	snapBHost := storeB.snapshot()
	if snapBHost["secondary_model"].(map[string]any)["default_model"] != "prov/a" ||
		snapBHost["subagent"].(map[string]any)["timeout_ms"] != float64(60000) {
		t.Fatalf("host state was not verified back to original during rollback: %#v", snapBHost)
	}

	// Case C: Concurrent official settings edit to [providers.other] lands on disk
	// before rollback -> merged rollback restores [secondary_model] and subagent
	// timeout_ms=60000 while preserving [providers.other] intact.
	storeC := newAgentConfigStoreState(`{
		"default_model": "main/primary",
		"secondary_model": {
			"default_model": "prov/a",
			"models": {"prov/a": "Alpha", "prov/b": "Beta"}
		},
		"subagent": {"timeout_ms": 60000}
	}`)
	svcC := newAgentPoolTestService(t, storeC)
	snapC := mustAction(t, svcC, "agents.pool.get", `{}`)
	ctxC, cancelC := context.WithCancel(context.Background())
	concurrentSection := "\n[providers.other]\ntype = \"anthropic\"\nbase_url = \"https://api.example.com\"\n"
	injectedC := false
	storeC.onGetFn = func(gc int) {
		if gc == 3 && !injectedC {
			injectedC = true
			if cur, readErr := os.ReadFile(storeC.configPath); readErr == nil {
				_ = os.WriteFile(storeC.configPath, append(cur, []byte(concurrentSection)...), 0o600)
			}
			cancelC()
		}
	}
	storeC.failGetFn = func(gc int) bool { return gc == 3 }
	_, err = svcC.Action(ctxC, "agents.pool.set", json.RawMessage(`{
		"revision": "`+snapC["revision"].(string)+`",
		"entries": [{"key":"prov/b","desc":"Beta"}],
		"defaultModel": "prov/b",
		"timeoutMinutes": 30
	}`))
	if err == nil {
		t.Fatal("expected error when caller ctx cancelled in Case C")
	}
	afterC, err := os.ReadFile(storeC.configPath)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(afterC), "[providers.other]") || !strings.Contains(string(afterC), "https://api.example.com") {
		t.Fatalf("rollback overwrote concurrent [providers.other] edit:\n%s", afterC)
	}
	if got := storeC.snapshot()["subagent"].(map[string]any)["timeout_ms"]; got != float64(60000) {
		t.Fatalf("rollback failed to restore original timeout_ms=60000: %#v", got)
	}
	snapCAfter := mustAction(t, svcC, "agents.pool.get", `{}`)
	if snapCAfter["defaultModel"] != "prov/a" {
		t.Fatalf("rollback failed to restore original defaultModel: %#v", snapCAfter)
	}

	// Case D: Original timeout_ms=0 and max_steps_per_turn=0 + concurrent [providers.other] ->
	// merged rollback must restore exact 0 values (not skip them) and verify them.
	storeD := newAgentConfigStoreState(`{
		"default_model": "main/primary",
		"secondary_model": {
			"default_model": "prov/a",
			"models": {"prov/a": "Alpha", "prov/b": "Beta"}
		},
		"subagent": {"timeout_ms": 0},
		"loop_control": {"max_steps_per_turn": 0}
	}`)
	svcD := newAgentPoolTestService(t, storeD)
	snapD := mustAction(t, svcD, "agents.pool.get", `{}`)
	ctxD, cancelD := context.WithCancel(context.Background())
	injectedD := false
	storeD.onGetFn = func(gc int) {
		if gc == 3 && !injectedD {
			injectedD = true
			if cur, readErr := os.ReadFile(storeD.configPath); readErr == nil {
				_ = os.WriteFile(storeD.configPath, append(cur, []byte(concurrentSection)...), 0o600)
			}
			cancelD()
		}
	}
	storeD.failGetFn = func(gc int) bool { return gc == 3 }
	_, err = svcD.Action(ctxD, "agents.pool.set", json.RawMessage(`{
		"revision": "`+snapD["revision"].(string)+`",
		"entries": [{"key":"prov/b","desc":"Beta"}],
		"defaultModel": "prov/b",
		"timeoutMinutes": 30,
		"maxStepsPerTurn": 200
	}`))
	if err == nil {
		t.Fatal("expected error on rollback in Case D")
	}
	snapDMap := storeD.snapshot()
	if snapDMap["subagent"].(map[string]any)["timeout_ms"] != float64(0) {
		t.Fatalf("timeout_ms=0 was not restored on rollback: %#v", snapDMap["subagent"])
	}
	if snapDMap["loop_control"].(map[string]any)["max_steps_per_turn"] != float64(0) {
		t.Fatalf("max_steps_per_turn=0 was not restored on rollback: %#v", snapDMap["loop_control"])
	}

	// Case E: Original timeout_ms=90000 (sub-minute precision) + concurrent [providers.other] ->
	// merged rollback must restore exact 90000ms without minute truncation.
	storeE := newAgentConfigStoreState(`{
		"default_model": "main/primary",
		"secondary_model": {
			"default_model": "prov/a",
			"models": {"prov/a": "Alpha", "prov/b": "Beta"}
		},
		"subagent": {"timeout_ms": 90000}
	}`)
	svcE := newAgentPoolTestService(t, storeE)
	snapE := mustAction(t, svcE, "agents.pool.get", `{}`)
	ctxE, cancelE := context.WithCancel(context.Background())
	injectedE := false
	storeE.onGetFn = func(gc int) {
		if gc == 3 && !injectedE {
			injectedE = true
			if cur, readErr := os.ReadFile(storeE.configPath); readErr == nil {
				_ = os.WriteFile(storeE.configPath, append(cur, []byte(concurrentSection)...), 0o600)
			}
			cancelE()
		}
	}
	storeE.failGetFn = func(gc int) bool { return gc == 3 }
	_, err = svcE.Action(ctxE, "agents.pool.set", json.RawMessage(`{
		"revision": "`+snapE["revision"].(string)+`",
		"entries": [{"key":"prov/b","desc":"Beta"}],
		"defaultModel": "prov/b",
		"timeoutMinutes": 30
	}`))
	if err == nil {
		t.Fatal("expected error on rollback in Case E")
	}
	if got := storeE.snapshot()["subagent"].(map[string]any)["timeout_ms"]; got != float64(90000) {
		t.Fatalf("expected exact 90000ms restored after merged rollback, got %#v", got)
	}
}

func TestAgentsPoolConfigTomlLosslessPreservationWithIndependentParser(t *testing.T) {
	fixtures := []struct {
		name string
		toml string
	}{
		{
			name: "root dotted non-pool fields and pool fields",
			toml: "# top comment\ndefault_model = \"main/primary\"\nsecondary_model.default_effort = \"high\"\nsecondary_model.custom.flag = true\nsecondary_model.default_model = \"prov/a\"\nsecondary_model.models.\"prov/a\" = \"Alpha\"\nsecondary_model.models.\"prov/b\" = \"Beta\"\n\n[providers.demo]\ntype = \"openai\"\n",
		},
		{
			name: "root inline secondary_model table",
			toml: "default_model = \"main/primary\"\nsecondary_model = { default_effort = \"high\", note = \"keep me\", nested = { retries = 3, tags = [\"a\", \"b\"] }, default_model = \"prov/a\", models = { \"prov/a\" = \"Alpha\", \"prov/b\" = \"Beta\" } }\n\n[providers.demo]\ntype = \"openai\"\n",
		},
		{
			name: "explicit section with standalone comments and custom subtable",
			toml: "default_model = \"main/primary\"\n\n[secondary_model]\n# user comment that must survive reorder\ndefault_effort = \"medium\"\n# second comment\ndefault_model = \"prov/a\"\n\n[secondary_model.models]\n\"prov/a\" = \"Alpha\"\n\"prov/b\" = \"Beta\"\n\n[secondary_model.extra]\nkeep = \"yes\"\n\n[providers.demo]\ntype = \"openai\"\n",
		},
		{
			name: "unicode-escaped root key secondary\\u005fmodel mixed with bare key",
			toml: "default_model = \"main/primary\"\n\"secondary\\u005fmodel\".default_effort = \"high\"\n\"secondary\\u005fmodel\".models.\"prov/a\" = \"Alpha\"\nsecondary_model.models.\"prov/b\" = \"Beta\"\nsecondary_model.default_model = \"prov/a\"\n\n[providers.demo]\ntype = \"openai\"\n",
		},
	}

	reordered := []agentPoolEntry{
		{Key: "prov/b", Desc: "Beta"},
		{Key: "prov/a", Desc: "Alpha"},
	}
	pythonPath, _ := exec.LookPath("python3")

	for _, fx := range fixtures {
		t.Run(fx.name, func(t *testing.T) {
			out, err := rewriteAgentPoolConfigTOML([]byte(fx.toml), false, reordered, "prov/b")
			if err != nil {
				t.Fatalf("rewriteAgentPoolConfigTOML failed: %v", err)
			}
			text := string(out)
			if !strings.Contains(text, `default_effort = `) {
				t.Fatalf("non-pool default_effort lost:\n%s", text)
			}
			if !strings.Contains(text, `[providers.demo]`) {
				t.Fatalf("unrelated [providers.demo] lost:\n%s", text)
			}
			if strings.Contains(fx.toml, "# user comment that must survive reorder") && !strings.Contains(text, "# user comment that must survive reorder") {
				t.Fatalf("standalone comment in [secondary_model] lost:\n%s", text)
			}
			if strings.Contains(fx.toml, "# second comment") && !strings.Contains(text, "# second comment") {
				t.Fatalf("second standalone comment in [secondary_model] lost:\n%s", text)
			}

			// Verify with Python 3's spec-compliant tomllib independent parser when available.
			if pythonPath != "" {
				pyScript := `
import json, sys, tomllib
orig = tomllib.loads(sys.argv[1])
rew = tomllib.loads(sys.argv[2])
for k, v in orig.items():
    if k != "secondary_model":
        assert rew.get(k) == v, f"unrelated key {k} mismatch: {rew.get(k)!r} != {v!r}"
orig_sec = orig.get("secondary_model", {})
rew_sec = rew.get("secondary_model", {})
for k, v in orig_sec.items():
    if k not in ("default_model", "defaultModel", "model", "models"):
        assert rew_sec.get(k) == v, f"non-pool secondary_model.{k} lost: {rew_sec.get(k)!r} != {v!r}"
assert rew_sec.get("default_model") == "prov/b", f"default_model mismatch: {rew_sec!r}"
assert list(rew_sec.get("models", {}).items()) == [("prov/b", "Beta"), ("prov/a", "Alpha")], f"models order mismatch: {rew_sec!r}"
`
				cmd := exec.Command(pythonPath, "-c", pyScript, fx.toml, text)
				if pyOut, pyErr := cmd.CombinedOutput(); pyErr != nil {
					if !strings.Contains(string(pyOut), "No module named 'tomllib'") {
						t.Fatalf("independent tomllib verification failed: %v\noutput:\n%s\nrewritten:\n%s", pyErr, pyOut, text)
					}
				}
			}

			// Also verify clearPool preserves non-pool fields while clearing default_model and models.
			cleared, err := rewriteAgentPoolConfigTOML([]byte(fx.toml), true, nil, "")
			if err != nil {
				t.Fatalf("rewriteAgentPoolConfigTOML(clearPool=true) failed: %v", err)
			}
			clearedText := string(cleared)
			if !strings.Contains(clearedText, `default_effort = `) {
				t.Fatalf("clearPool dropped non-pool default_effort:\n%s", clearedText)
			}
			if strings.Contains(clearedText, `[secondary_model.models]`) || strings.Contains(clearedText, `default_model = "prov/`) {
				t.Fatalf("clearPool left managed pool fields behind:\n%s", clearedText)
			}
		})
	}

	// Comment-only [secondary_model] table cleared via clearPool must retain standalone comments
	// and remain valid TOML with no secondary_model table left behind.
	commentOnly := "default_model = \"main/primary\"\n\n[secondary_model]\n# keep this note even when cleared\ndefault_model = \"prov/a\"\n\n[secondary_model.models]\n\"prov/a\" = \"Alpha\"\n\n[providers.demo]\ntype = \"openai\"\n"
	clearedCommentOnly, err := rewriteAgentPoolConfigTOML([]byte(commentOnly), true, nil, "")
	if err != nil {
		t.Fatalf("clearPool on comment-only table failed: %v", err)
	}
	clearedStr := string(clearedCommentOnly)
	if !strings.Contains(clearedStr, "# keep this note even when cleared") {
		t.Fatalf("clearPool dropped standalone comment from emptied [secondary_model]:\n%s", clearedStr)
	}
	if strings.Contains(clearedStr, "[secondary_model]") || strings.Contains(clearedStr, "[secondary_model.models]") {
		t.Fatalf("clearPool left empty secondary_model table header behind:\n%s", clearedStr)
	}
	if pythonPath != "" {
		pyCheck := `import sys, tomllib; d = tomllib.loads(sys.argv[1]); assert "secondary_model" not in d and d["providers"]["demo"]["type"] == "openai"`
		cmd := exec.Command(pythonPath, "-c", pyCheck, clearedStr)
		if pyOut, pyErr := cmd.CombinedOutput(); pyErr != nil && !strings.Contains(string(pyOut), "No module named 'tomllib'") {
			t.Fatalf("cleared comment-only TOML failed tomllib parse: %v\n%s\n%s", pyErr, pyOut, clearedStr)
		}
	}
}

func TestAgentsPoolTOMLMultilineQuotesAndFullValidatorCrossCheck(t *testing.T) {
	// Reproduces GPT #2 & #4: 4-quote and 5-quote multiline basic/literal strings
	// and RFC 3339 / local TOML dates & times before [secondary_model] must be
	// accepted and preserved losslessly on pool deletion.
	src := "default_model = \"main/primary\"\n" +
		"extra_skill_dirs = [\"\"\"workspace\"\"\"\"]\n" +
		"five_basic = \"\"\"hello\"\"\"\"\"\n" +
		"four_lit = '''raw''''\n" +
		"five_lit = '''raw'''''\n" +
		"stamp = 1979-05-27T07:32:00Z\n" +
		"space_dt = 1979-05-27 07:32:00+08:00\n" +
		"local_dt = 1979-05-27T07:32:00.999999\n" +
		"local_date = 1979-05-27\n" +
		"local_time = 07:32:00.123\n\n" +
		"[secondary_model]\n" +
		"default_model = \"prov/a\"\n\n" +
		"[secondary_model.models]\n" +
		"\"prov/a\" = \"Alpha\"\n" +
		"\"prov/b\" = \"Beta\"\n\n" +
		"[providers.demo]\n" +
		"type = \"openai\"\n"

	kept := []agentPoolEntry{{Key: "prov/b", Desc: "Beta"}}
	rewritten, err := rewriteAgentPoolConfigTOML([]byte(src), false, kept, "prov/b")
	if err != nil {
		t.Fatalf("rewriteAgentPoolConfigTOML rejected valid 4/5-quote or datetime TOML: %v", err)
	}
	doc, err := parseTOMLDocument(string(rewritten))
	if err != nil {
		t.Fatalf("parseTOMLDocument rejected rewritten valid TOML: %v\n%s", err, rewritten)
	}
	dirs, ok := doc["extra_skill_dirs"].([]any)
	if !ok || len(dirs) != 1 || dirs[0] != `workspace"` {
		t.Fatalf("extra_skill_dirs decoded as %#v, want [\"workspace\\\"\"]", doc["extra_skill_dirs"])
	}
	if doc["five_basic"] != `hello""` {
		t.Fatalf("five_basic = %#v, want hello\"\"", doc["five_basic"])
	}
	if doc["four_lit"] != `raw'` {
		t.Fatalf("four_lit = %#v, want raw'", doc["four_lit"])
	}
	if doc["five_lit"] != `raw''` {
		t.Fatalf("five_lit = %#v, want raw''", doc["five_lit"])
	}
	if doc["stamp"] != "1979-05-27T07:32:00Z" || doc["space_dt"] != "1979-05-27 07:32:00+08:00" ||
		doc["local_dt"] != "1979-05-27T07:32:00.999999" || doc["local_date"] != "1979-05-27" || doc["local_time"] != "07:32:00.123" {
		t.Fatalf("datetime fields mismatch: stamp=%v space_dt=%v local_dt=%v local_date=%v local_time=%v",
			doc["stamp"], doc["space_dt"], doc["local_dt"], doc["local_date"], doc["local_time"])
	}

	// Malformed TOML samples MUST be rejected by both parseTOMLDocument and validateRewrittenAgentPoolTOML.
	invalidSamples := []struct {
		name string
		toml string
	}{
		{name: "unterminated basic string", toml: "broken = \"unterminated\n"},
		{name: "unterminated literal string", toml: "broken = 'unterminated\n"},
		{name: "six consecutive double quotes in multiline basic", toml: "bad = \"\"\"a\"\"\"\"\"\"\n"},
		{name: "six consecutive single quotes in multiline literal", toml: "bad = '''a''''''\n"},
		{name: "unterminated multiline basic string", toml: "bad = \"\"\"unterminated\n"},
		{name: "unterminated array", toml: "arr = [1, 2\n"},
		{name: "duplicate key", toml: "a = 1\na = 2\n"},
		{name: "duplicate table header", toml: "[sec]\na = 1\n[sec]\nb = 2\n"},
		{name: "reopen dotted table as explicit table", toml: "a.b = 1\n[a]\nc = 2\n"},
		{name: "extend frozen inline table", toml: "a = { b = 1 }\n[a.c]\nd = 2\n"},
		{name: "trailing comma in inline table", toml: "a = { b = 1, }\n"},
		{name: "leading zero integer", toml: "n = 01\n"},
		{name: "invalid escape sequence", toml: "s = \"\\q\"\n"},
		{name: "bare value without quotes", toml: "s = hello\n"},
	}
	for _, tc := range invalidSamples {
		t.Run("invalid/"+tc.name, func(t *testing.T) {
			if _, err := parseTOMLDocument(tc.toml); err == nil {
				t.Fatalf("parseTOMLDocument accepted malformed TOML %q", tc.toml)
			}
			if err := validateRewrittenAgentPoolTOML(tc.toml, true, nil, ""); err == nil {
				t.Fatalf("validateRewrittenAgentPoolTOML accepted malformed TOML %q", tc.toml)
			}
		})
	}

	// Cross-check both valid and invalid samples against Python 3.12 tomllib when available.
	pythonPath, _ := exec.LookPath("python3")
	if pythonPath == "" {
		return
	}
	pyCheck := `
import datetime, sys, tomllib
doc = tomllib.loads(sys.argv[1])
assert doc["extra_skill_dirs"] == ['workspace"'], doc["extra_skill_dirs"]
assert doc["five_basic"] == 'hello""', doc["five_basic"]
assert doc["four_lit"] == "raw'", doc["four_lit"]
assert doc["five_lit"] == "raw''", doc["five_lit"]
assert isinstance(doc["stamp"], datetime.datetime), doc["stamp"]
assert isinstance(doc["space_dt"], datetime.datetime), doc["space_dt"]
assert isinstance(doc["local_dt"], datetime.datetime), doc["local_dt"]
assert isinstance(doc["local_date"], datetime.date), doc["local_date"]
assert isinstance(doc["local_time"], datetime.time), doc["local_time"]
assert doc["secondary_model"]["default_model"] == "prov/b"
assert list(doc["secondary_model"]["models"].items()) == [("prov/b", "Beta")]
`
	cmd := exec.Command(pythonPath, "-c", pyCheck, string(rewritten))
	if out, pyErr := cmd.CombinedOutput(); pyErr != nil && !strings.Contains(string(out), "No module named 'tomllib'") {
		t.Fatalf("tomllib cross-check on 4/5-quote + datetime rewritten TOML failed: %v\n%s\n%s", pyErr, out, rewritten)
	}
	for _, tc := range invalidSamples {
		cmdInv := exec.Command(pythonPath, "-c", "import sys, tomllib; tomllib.loads(sys.argv[1])", tc.toml)
		if out, pyErr := cmdInv.CombinedOutput(); pyErr == nil {
			t.Fatalf("test fixture %q was unexpectedly accepted by Python tomllib", tc.name)
		} else if strings.Contains(string(out), "No module named 'tomllib'") {
			break
		}
	}
}

func TestAgentsPoolAtomicSwapProtectsConcurrentWriteBeforeRename(t *testing.T) {
	origTimeout, origInterval := agentPoolReloadTimeout, agentPoolReloadInterval
	agentPoolReloadTimeout = 400 * time.Millisecond
	agentPoolReloadInterval = 20 * time.Millisecond
	t.Cleanup(func() {
		agentPoolReloadTimeout = origTimeout
		agentPoolReloadInterval = origInterval
		tomlcfg.TestBeforeAtomicSwapHook = nil
	})

	concurrentAppend := "\n[providers.other]\ntype = \"anthropic\"\nbase_url = \"https://api.example.com\"\n"

	// Subtest 1: Save path, third party appends [providers.other] in-place after the
	// pre-check passes and right before Rename/Swap -> must fail with conflict and
	// preserve [providers.other] intact.
	t.Run("save/in-place-append-before-swap", func(t *testing.T) {
		store := newAgentConfigStoreState(`{
			"default_model": "main/primary",
			"secondary_model": {
				"default_model": "prov/a",
				"models": {"prov/a": "Alpha", "prov/b": "Beta"}
			}
		}`)
		svc := newAgentPoolTestService(t, store)
		snap := mustAction(t, svc, "agents.pool.get", `{}`)
		fired := false
		tomlcfg.TestBeforeAtomicSwapHook = func() {
			if !fired {
				fired = true
				cur, rErr := os.ReadFile(store.configPath)
				if rErr == nil {
					_ = os.WriteFile(store.configPath, append(cur, []byte(concurrentAppend)...), 0o600)
				}
			}
		}
		defer func() { tomlcfg.TestBeforeAtomicSwapHook = nil }()

		_, err := svc.Action(context.Background(), "agents.pool.set", json.RawMessage(`{
			"revision": "`+snap["revision"].(string)+`",
			"entries": [{"key":"prov/b","desc":"Beta"}],
			"defaultModel": "prov/b"
		}`))
		wantNativeFailure(t, err, "AGENT_CONFIG_CONFLICT", http.StatusConflict)
		if !fired {
			t.Fatal("expected tomlcfg.TestBeforeAtomicSwapHook to fire")
		}
		got, err := os.ReadFile(store.configPath)
		if err != nil {
			t.Fatal(err)
		}
		if !strings.Contains(string(got), "[providers.other]") || !strings.Contains(string(got), "https://api.example.com") {
			t.Fatalf("concurrent in-place append lost during save swap:\n%s", got)
		}
		if !strings.Contains(string(got), `"prov/a"`) {
			t.Fatalf("original secondary_model lost after save conflict:\n%s", got)
		}
	})

	// Subtest 2: Save path, third party atomically replaces config.toml via os.Rename
	// (like real KAP atomicDocumentStore) after the pre-check passes and right before Swap.
	t.Run("save/atomic-rename-before-swap", func(t *testing.T) {
		store := newAgentConfigStoreState(`{
			"default_model": "main/primary",
			"secondary_model": {
				"default_model": "prov/a",
				"models": {"prov/a": "Alpha", "prov/b": "Beta"}
			}
		}`)
		svc := newAgentPoolTestService(t, store)
		snap := mustAction(t, svc, "agents.pool.get", `{}`)
		fired := false
		var renameErr error
		tomlcfg.TestBeforeAtomicSwapHook = func() {
			if !fired {
				fired = true
				cur, rErr := os.ReadFile(store.configPath)
				if rErr == nil {
					otherTmp := store.configPath + ".thirdparty.tmp"
					if wErr := os.WriteFile(otherTmp, append(cur, []byte(concurrentAppend)...), 0o600); wErr == nil {
						if otherRoot, oErr := os.OpenRoot(filepath.Dir(store.configPath)); oErr == nil {
							renameErr = otherRoot.Rename(filepath.Base(otherTmp), filepath.Base(store.configPath))
							_ = otherRoot.Close()
						} else {
							renameErr = os.Rename(otherTmp, store.configPath)
						}
						if renameErr != nil {
							_ = os.Remove(otherTmp)
						}
					}
				}
			}
		}
		defer func() { tomlcfg.TestBeforeAtomicSwapHook = nil }()

		_, err := svc.Action(context.Background(), "agents.pool.set", json.RawMessage(`{
			"revision": "`+snap["revision"].(string)+`",
			"entries": [{"key":"prov/b","desc":"Beta"}],
			"defaultModel": "prov/b"
		}`))
		if renameErr != nil {
			t.Skipf("OS refused concurrent atomic rename while config.toml handle is open (target already protected): %v", renameErr)
		}
		wantNativeFailure(t, err, "AGENT_CONFIG_CONFLICT", http.StatusConflict)
		got, err := os.ReadFile(store.configPath)
		if err != nil {
			t.Fatal(err)
		}
		if !strings.Contains(string(got), "[providers.other]") || !strings.Contains(string(got), "https://api.example.com") {
			t.Fatalf("concurrent atomic-rename write lost during save swap:\n%s", got)
		}
	})

	// Subtest 3: Rollback path, third party appends [providers.other] right before
	// rollback's Rename/Swap -> rollback catches the concurrent write, retries merge,
	// preserves [providers.other], AND restores the original pool & runtime params.
	t.Run("rollback/concurrent-append-before-swap", func(t *testing.T) {
		store := newAgentConfigStoreState(`{
			"default_model": "main/primary",
			"secondary_model": {
				"default_model": "prov/a",
				"models": {"prov/a": "Alpha", "prov/b": "Beta"}
			},
			"subagent": {"timeout_ms": 60000}
		}`)
		svc := newAgentPoolTestService(t, store)
		snap := mustAction(t, svc, "agents.pool.get", `{}`)
		ctx, cancel := context.WithCancel(context.Background())
		swapCount := 0
		tomlcfg.TestBeforeAtomicSwapHook = func() {
			swapCount++
			if swapCount == 2 {
				// Second swap is the first rollback attempt: inject concurrent third-party write.
				cur, rErr := os.ReadFile(store.configPath)
				if rErr == nil {
					_ = os.WriteFile(store.configPath, append(cur, []byte(concurrentAppend)...), 0o600)
				}
			}
		}
		defer func() { tomlcfg.TestBeforeAtomicSwapHook = nil }()

		cancelled := false
		store.onGetFn = func(gc int) {
			if gc == 3 && !cancelled {
				cancelled = true
				store.mu.Lock()
				store.syncFromDiskLocked()
				store.mu.Unlock()
				cancel()
			}
		}
		store.failGetFn = func(gc int) bool { return gc == 3 }

		_, err := svc.Action(ctx, "agents.pool.set", json.RawMessage(`{
			"revision": "`+snap["revision"].(string)+`",
			"entries": [{"key":"prov/b","desc":"Beta"}],
			"defaultModel": "prov/b",
			"timeoutMinutes": 30
		}`))
		if err == nil {
			t.Fatal("expected cancellation error")
		}
		if swapCount < 3 {
			t.Fatalf("expected rollback retry after swap conflict (swapCount=%d, want >=3)", swapCount)
		}
		got, err := os.ReadFile(store.configPath)
		if err != nil {
			t.Fatal(err)
		}
		if !strings.Contains(string(got), "[providers.other]") || !strings.Contains(string(got), "https://api.example.com") {
			t.Fatalf("concurrent append lost during rollback swap:\n%s", got)
		}
		hostSnap := store.snapshot()
		if hostSnap["secondary_model"].(map[string]any)["default_model"] != "prov/a" ||
			hostSnap["subagent"].(map[string]any)["timeout_ms"] != float64(60000) {
			t.Fatalf("rollback failed to restore managed sections after retry: %#v", hostSnap)
		}
	})
}

func TestAgentsPoolRollbackPreservesEmptySectionAndCoexistingAliases(t *testing.T) {
	origTimeout, origInterval := agentPoolReloadTimeout, agentPoolReloadInterval
	agentPoolReloadTimeout = 400 * time.Millisecond
	agentPoolReloadInterval = 20 * time.Millisecond
	t.Cleanup(func() {
		agentPoolReloadTimeout = origTimeout
		agentPoolReloadInterval = origInterval
	})

	concurrentAppend := "\n[providers.other]\ntype = \"anthropic\"\nbase_url = \"https://api.example.com\"\n"

	// Subtest 1 (GPT #2): Original config has explicit empty [subagent] table.
	// Real KAP treats explicit empty [subagent] as {} (no timeoutMs), whereas a
	// missing [subagent] table gets defaultValue { timeoutMs: 7200000 }.
	// Merged rollback must delete the newly added timeout_ms while keeping [subagent].
	t.Run("preserve-original-empty-subagent-table", func(t *testing.T) {
		store := newAgentConfigStoreState(`{
			"default_model": "main/primary",
			"secondary_model": {
				"default_model": "prov/a",
				"models": {"prov/a": "Alpha", "prov/b": "Beta"}
			},
			"subagent": {}
		}`)
		store.kapSubagentDefault = true
		svc := newAgentPoolTestService(t, store)

		// Write an explicit empty [subagent] table to config.toml.
		initialTOML := "default_model = \"main/primary\"\n\n[secondary_model]\ndefault_model = \"prov/a\"\n\n[secondary_model.models]\n\"prov/a\" = \"Alpha\"\n\"prov/b\" = \"Beta\"\n\n[subagent]\n\n[providers.demo]\ntype = \"openai\"\n"
		if err := os.WriteFile(store.configPath, []byte(initialTOML), 0o600); err != nil {
			t.Fatal(err)
		}
		store.mu.Lock()
		store.lastTOML = []byte(initialTOML)
		store.mu.Unlock()

		snap := mustAction(t, svc, "agents.pool.get", `{}`)
		ctx, cancel := context.WithCancel(context.Background())
		injected := false
		store.onGetFn = func(gc int) {
			if gc == 3 && !injected {
				injected = true
				store.mu.Lock()
				store.syncFromDiskLocked()
				store.mu.Unlock()
				if cur, rErr := os.ReadFile(store.configPath); rErr == nil {
					_ = os.WriteFile(store.configPath, append(cur, []byte(concurrentAppend)...), 0o600)
				}
				cancel()
			}
		}
		store.failGetFn = func(gc int) bool { return gc == 3 }

		_, err := svc.Action(ctx, "agents.pool.set", json.RawMessage(`{
			"revision": "`+snap["revision"].(string)+`",
			"entries": [{"key":"prov/b","desc":"Beta"}],
			"defaultModel": "prov/b",
			"timeoutMinutes": 30
		}`))
		if !errors.Is(err, context.Canceled) {
			t.Fatalf("expected clean context.Canceled rollback error (not verification failure), got: %v", err)
		}
		got, err := os.ReadFile(store.configPath)
		if err != nil {
			t.Fatal(err)
		}
		if !strings.Contains(string(got), "[subagent]") {
			t.Fatalf("merged rollback dropped original empty [subagent] table:\n%s", got)
		}
		if strings.Contains(string(got), "timeout_ms") {
			t.Fatalf("merged rollback left added timeout_ms behind:\n%s", got)
		}
		if !strings.Contains(string(got), "[providers.other]") {
			t.Fatalf("merged rollback lost concurrent [providers.other]:\n%s", got)
		}
		subAfter := store.snapshot()["subagent"].(map[string]any)
		if len(subAfter) != 0 {
			t.Fatalf("host subagent should remain empty {} (not default 7200000), got %#v", subAfter)
		}
	})

	// Subtest 2 (GPT #3): Canonical key timeout_ms=60000 and legacy alias
	// timeoutMs=90000 coexist in [subagent]. Real KAP transformPlainObject applies
	// keys in text order so effective timeoutMs is 90000. Merged rollback must
	// restore BOTH keys in original order so effective value stays 90000.
	t.Run("preserve-coexisting-canonical-and-alias-order", func(t *testing.T) {
		store := newAgentConfigStoreState(`{
			"default_model": "main/primary",
			"secondary_model": {
				"default_model": "prov/a",
				"models": {"prov/a": "Alpha", "prov/b": "Beta"}
			},
			"subagent": {"timeout_ms": 90000}
		}`)
		svc := newAgentPoolTestService(t, store)

		initialTOML := "default_model = \"main/primary\"\n\n[secondary_model]\ndefault_model = \"prov/a\"\n\n[secondary_model.models]\n\"prov/a\" = \"Alpha\"\n\"prov/b\" = \"Beta\"\n\n[subagent]\ntimeout_ms = 60000\ntimeoutMs = 90000\n\n[providers.demo]\ntype = \"openai\"\n"
		if err := os.WriteFile(store.configPath, []byte(initialTOML), 0o600); err != nil {
			t.Fatal(err)
		}
		store.mu.Lock()
		store.lastTOML = []byte(initialTOML)
		store.mu.Unlock()

		snap := mustAction(t, svc, "agents.pool.get", `{}`)
		ctx, cancel := context.WithCancel(context.Background())
		injected := false
		store.onGetFn = func(gc int) {
			if gc == 3 && !injected {
				injected = true
				store.mu.Lock()
				store.syncFromDiskLocked()
				store.mu.Unlock()
				if cur, rErr := os.ReadFile(store.configPath); rErr == nil {
					_ = os.WriteFile(store.configPath, append(cur, []byte(concurrentAppend)...), 0o600)
				}
				cancel()
			}
		}
		store.failGetFn = func(gc int) bool { return gc == 3 }

		_, err := svc.Action(ctx, "agents.pool.set", json.RawMessage(`{
			"revision": "`+snap["revision"].(string)+`",
			"entries": [{"key":"prov/b","desc":"Beta"}],
			"defaultModel": "prov/b",
			"timeoutMinutes": 30
		}`))
		if !errors.Is(err, context.Canceled) {
			t.Fatalf("expected clean context.Canceled rollback error, got: %v", err)
		}
		got, err := os.ReadFile(store.configPath)
		if err != nil {
			t.Fatal(err)
		}
		gotStr := string(got)
		idxSnake := strings.Index(gotStr, "timeout_ms = 60000")
		idxCamel := strings.Index(gotStr, "timeoutMs = 90000")
		if idxSnake < 0 || idxCamel < 0 || idxSnake >= idxCamel {
			t.Fatalf("merged rollback did not preserve timeout_ms=60000 followed by timeoutMs=90000:\n%s", gotStr)
		}
		if !strings.Contains(gotStr, "[providers.other]") {
			t.Fatalf("merged rollback lost concurrent [providers.other]:\n%s", gotStr)
		}
		if gotTimeout := store.snapshot()["subagent"].(map[string]any)["timeout_ms"]; gotTimeout != float64(90000) {
			t.Fatalf("effective host timeout_ms after rollback = %#v, want 90000", gotTimeout)
		}
	})
}

func TestAgentsPoolFallbackNonSwapFourthWriterLeapSecondAndKeyOrderValidation(t *testing.T) {
	t.Cleanup(func() {
		tomlcfg.AtomicSwapFn = tomlcfg.AtomicSwapInDir
		tomlcfg.TestBeforeAtomicSwapHook = nil
		tomlcfg.TestBeforeSwapBackHook = nil
	})

	// 1. RFC 3339 leap second (TOML 1.0 ABNF & RFC 3339 §5.8) must be accepted.
	t.Run("leap-second-datetime", func(t *testing.T) {
		leapSrc := "stamp = 1990-12-31T23:59:60Z\n\n[secondary_model]\ndefault_model = \"prov/a\"\n\n[secondary_model.models]\n\"prov/a\" = \"Alpha\"\n\"prov/b\" = \"Beta\"\n"
		out, err := rewriteAgentPoolConfigTOML([]byte(leapSrc), false, []agentPoolEntry{{Key: "prov/b", Desc: "Beta"}}, "prov/b")
		if err != nil {
			t.Fatalf("rewriteAgentPoolConfigTOML rejected valid RFC 3339 leap second: %v", err)
		}
		doc, err := parseTOMLDocument(string(out))
		if err != nil || doc["stamp"] != "1990-12-31T23:59:60Z" {
			t.Fatalf("leap second parse mismatch: doc=%#v err=%v", doc, err)
		}
	})

	// 2. Pre-write validator must reject reversed RestoreEntries key order.
	t.Run("validator-rejects-reversed-restore-key-order", func(t *testing.T) {
		reversed := "[secondary_model]\ndefault_model = \"prov/a\"\n\n[secondary_model.models]\n\"prov/a\" = \"Alpha\"\n\n[subagent]\ntimeoutMs = 90000\ntimeout_ms = 60000\n"
		patch := tomlIntFieldPatch{
			Section:          "subagent",
			Canonical:        "timeout_ms",
			Aliases:          []string{"timeout_ms", "timeoutMs"},
			Op:               tomlIntFieldRestore,
			KeepEmptySection: true,
			RestoreEntries: []tomlIntEntry{
				{Key: "timeout_ms", Value: 60000},
				{Key: "timeoutMs", Value: 90000},
			},
		}
		err := validateRewrittenAgentPoolTOMLWithRuntime(reversed, false, []agentPoolEntry{{Key: "prov/a", Desc: "Alpha"}}, "prov/a", []tomlIntFieldPatch{patch})
		if err == nil {
			t.Fatal("expected pre-write validator to reject reversed alias key order")
		}
	})

	// 3. Fallback non-swap path (Windows / unsupported FS): in-place concurrent append
	// must NOT self-deadlock on flock, must return conflict, and must preserve appended bytes.
	t.Run("fallback-non-swap/in-place-append-no-deadlock", func(t *testing.T) {
		dir := t.TempDir()
		cfgPath := filepath.Join(dir, "config.toml")
		orig := []byte("default_model = \"main/primary\"\n")
		if err := os.WriteFile(cfgPath, orig, 0o600); err != nil {
			t.Fatal(err)
		}
		root, err := openSafeKimiHomeRoot(dir)
		if err != nil {
			t.Fatal(err)
		}
		defer root.Close()

		tomlcfg.AtomicSwapFn = func(string, string, string) error { return errAtomicSwapUnsupported }
		appended := "\n[providers.other]\ntype = \"anthropic\"\n"
		tomlcfg.TestBeforeAtomicSwapHook = func() {
			cur, rErr := os.ReadFile(cfgPath)
			if rErr == nil {
				_ = os.WriteFile(cfgPath, append(cur, []byte(appended)...), 0o600)
			}
		}
		defer func() {
			tomlcfg.AtomicSwapFn = tomlcfg.AtomicSwapInDir
			tomlcfg.TestBeforeAtomicSwapHook = nil
		}()

		err = writeSafeConfigTOMLAtomicIfUnchanged(root, orig, []byte("default_model = \"changed\"\n"))
		if !errors.Is(err, errConfigTOMLChangedConcurrently) {
			t.Fatalf("fallback in-place append err = %v, want errConfigTOMLChangedConcurrently", err)
		}
		got, err := os.ReadFile(cfgPath)
		if err != nil {
			t.Fatal(err)
		}
		if !strings.Contains(string(got), "[providers.other]") {
			t.Fatalf("fallback path lost concurrent in-place append:\n%s", got)
		}
	})

	// 4. Fallback non-swap path: third-party atomic rename between pre-check and Rename
	// is caught by SameFile check right before Rename.
	t.Run("fallback-non-swap/atomic-rename-caught-by-samefile", func(t *testing.T) {
		dir := t.TempDir()
		cfgPath := filepath.Join(dir, "config.toml")
		orig := []byte("default_model = \"main/primary\"\n")
		if err := os.WriteFile(cfgPath, orig, 0o600); err != nil {
			t.Fatal(err)
		}
		root, err := openSafeKimiHomeRoot(dir)
		if err != nil {
			t.Fatal(err)
		}
		defer root.Close()

		tomlcfg.AtomicSwapFn = func(string, string, string) error { return errAtomicSwapUnsupported }
		replacement := append(append([]byte(nil), orig...), []byte("\n[providers.atomic]\ntype = \"openai\"\n")...)
		var renameErr error
		tomlcfg.TestBeforeAtomicSwapHook = func() {
			other := filepath.Join(dir, "thirdparty.tmp")
			if wErr := os.WriteFile(other, replacement, 0o600); wErr == nil {
				if otherRoot, oErr := os.OpenRoot(dir); oErr == nil {
					renameErr = otherRoot.Rename("thirdparty.tmp", "config.toml")
					_ = otherRoot.Close()
				} else {
					renameErr = os.Rename(other, cfgPath)
				}
				if renameErr != nil {
					_ = os.Remove(other)
				}
			}
		}
		defer func() {
			tomlcfg.AtomicSwapFn = tomlcfg.AtomicSwapInDir
			tomlcfg.TestBeforeAtomicSwapHook = nil
		}()

		err = writeSafeConfigTOMLAtomicIfUnchanged(root, orig, []byte("default_model = \"changed\"\n"))
		if renameErr != nil {
			t.Skipf("OS refused concurrent atomic rename while config.toml handle is open (target already protected): %v", renameErr)
		}
		if !errors.Is(err, errConfigTOMLChangedConcurrently) {
			t.Fatalf("fallback atomic-rename err = %v, want errConfigTOMLChangedConcurrently", err)
		}
		got, err := os.ReadFile(cfgPath)
		if err != nil {
			t.Fatal(err)
		}
		if !bytes.Equal(got, replacement) {
			t.Fatalf("fallback path overwrote concurrent atomic rename:\nwant:\n%s\ngot:\n%s", replacement, got)
		}
	})

	// 5. Fourth writer arrives between initial swap and conflict swap-back -> newer
	// fourth-party file (whether distinct bytes or same-bytes atomic replace with a new
	// inode) is preserved instead of being overwritten by stale data.
	t.Run("swap-conflict/fourth-writer-preserved", func(t *testing.T) {
		if runtime.GOOS != "darwin" && runtime.GOOS != "linux" {
			t.Skip("atomic directory-entry swap is only supported on Darwin and Linux")
		}
		dir := t.TempDir()
		cfgPath := filepath.Join(dir, "config.toml")
		orig := []byte("default_model = \"main/primary\"\n")
		if err := os.WriteFile(cfgPath, orig, 0o600); err != nil {
			t.Fatal(err)
		}
		root, err := openSafeKimiHomeRoot(dir)
		if err != nil {
			t.Fatal(err)
		}
		defer root.Close()

		data := []byte("default_model = \"changed\"\n")
		thirdParty := append(append([]byte(nil), orig...), []byte("\n[providers.third]\ntype = \"openai\"\n")...)
		var fourthInfo os.FileInfo
		tomlcfg.TestBeforeAtomicSwapHook = func() {
			_ = os.WriteFile(cfgPath, thirdParty, 0o600)
		}
		tomlcfg.TestBeforeSwapBackHook = func() {
			// Fourth party atomically replaces config.toml with the exact same bytes as
			// `data` (new inode); SameFile must detect the new inode and keep it.
			other := filepath.Join(dir, "fourth.tmp")
			if wErr := os.WriteFile(other, data, 0o600); wErr == nil {
				fourthInfo, _ = os.Lstat(other)
				_ = os.Rename(other, cfgPath)
			}
		}
		defer func() {
			tomlcfg.TestBeforeAtomicSwapHook = nil
			tomlcfg.TestBeforeSwapBackHook = nil
		}()

		err = writeSafeConfigTOMLAtomicIfUnchanged(root, orig, data)
		if !errors.Is(err, errConfigTOMLChangedConcurrently) {
			t.Fatalf("fourth-writer swap err = %v, want errConfigTOMLChangedConcurrently", err)
		}
		got, err := os.ReadFile(cfgPath)
		if err != nil {
			t.Fatal(err)
		}
		if !bytes.Equal(got, data) {
			t.Fatalf("fourth-party same-bytes atomic replacement lost during conflict swap-back:\nwant:\n%s\ngot:\n%s", data, got)
		}
		liveInfo, err := os.Lstat(cfgPath)
		if err != nil || fourthInfo == nil || !os.SameFile(fourthInfo, liveInfo) {
			t.Fatalf("expected config.toml to keep the fourth-party inode, got err=%v", err)
		}
	})
}

// Desktop 1.8 merges aliases in insertion order and replaces each value as a unit.
// Use a separate controller fixture so a recursive merge cannot hide a lost effort.
func (s *agentConfigStore) applyDesktop18Patch(raw json.RawMessage) {
	var root, patch, sec, delta, models, changes map[string]json.RawMessage
	json.Unmarshal(s.state, &root)
	json.Unmarshal(raw, &patch)
	change, ok := patch["secondary_model"]
	delete(patch, "secondary_model")
	if ok && string(change) == "null" {
		delete(root, "secondary_model")
	} else if ok {
		json.Unmarshal(root["secondary_model"], &sec)
		if sec == nil {
			sec = map[string]json.RawMessage{}
		}
		json.Unmarshal(change, &delta)
		if edits, ok := delta["models"]; ok && string(edits) != "null" {
			json.Unmarshal(sec["models"], &models)
			json.Unmarshal(edits, &changes)
			var buf bytes.Buffer
			buf.WriteByte('{')
			comma := false
			seen := map[string]bool{}
			for _, id := range append(agentPatchKeyOrder(sec["models"]), agentPatchKeyOrder(edits)...) {
				if seen[id] {
					continue
				}
				seen[id] = true
				v, ok := changes[id]
				if !ok {
					v = models[id]
				}
				if string(v) == "null" {
					continue
				}
				writeRawJSONField(&buf, &comma, id, v)
			}
			buf.WriteByte('}')
			delta["models"] = buf.Bytes()
		}
		for k, v := range delta {
			if k == "follow_main" {
				k = "followMain"
			}
			if string(v) == "null" || string(v) == "[]" || string(v) == "false" {
				delete(sec, k)
			} else {
				sec[k] = v
			}
		}
		delete(sec, "default_model")
		delete(sec, "defaultModel")
		root["secondary_model"] = marshalJSONValue(sec)
	}
	s.state = marshalJSONValue(root)
	if len(patch) > 0 {
		s.applyPatch(marshalJSONValue(patch))
	}
}

func TestAgentsPoolDesktop18RoundTrip(t *testing.T) {
	store := newAgentConfigStoreState(`{"secondary_model":{"models":{"p/z_1":{"description":"old","effort":"high"},"p/group/a":"A"},"providers":["p"],"followMain":true,"rule":"route"}}`)
	store.replaceModelValues = true
	svc := newAgentPoolTestService(t, store)
	snap := mustAction(t, svc, "agents.pool.get", `{}`)
	apply := func(fields string) map[string]any {
		t.Helper()
		out := mustAction(t, svc, "agents.pool.set", fmt.Sprintf(`{"revision":%q,"poolVersion":2,%s}`, snap["revision"], fields))
		snap = mustAction(t, svc, "agents.pool.get", `{}`)
		if out["readbackMatched"] != true || out["revision"] != snap["revision"] || snap["poolVersion"] != float64(2) {
			t.Fatal(out, snap)
		}
		return snap
	}
	got := apply(`"entries":[{"key":"p/z_1","desc":"new"},{"key":"p/group/b","desc":"","effort":"medium"}],"timeoutMs":1501`)
	if got["timeoutMs"] != float64(1501) || got["followMain"] != true || got["rule"] != "route" || !reflect.DeepEqual(got["providers"], []any{"p"}) {
		t.Fatal(got)
	}
	got = apply(`"entries":[{"key":"p/z_1","desc":"new","effort":""},{"key":"p/group/b","desc":""}],"providers":["q","p"],"rule":"custom","followMain":false`)
	if got["entries"].([]any)[0].(map[string]any)["effort"] != nil || got["entries"].([]any)[1].(map[string]any)["effort"] != "medium" {
		t.Fatal(got)
	}
	got = apply(`"entries":[]`)
	if len(got["entries"].([]any)) != 0 || got["rule"] != "custom" {
		t.Fatal(got)
	}
	got = apply(`"clearPool":true`)
	if store.snapshot()["secondary_model"] != nil || got["timeoutMs"] != float64(1501) {
		t.Fatal(got)
	}
}

func TestAgentsPoolDesktop18MixedLegacyDefault(t *testing.T) {
	store := newAgentConfigStoreState(`{"secondary_model":{"default_model":"p/z","models":{"p/z":{"description":"old","effort":"high"}}}}`)
	store.replaceModelValues = true
	svc := newAgentPoolTestService(t, store)
	snap := mustAction(t, svc, "agents.pool.get", `{}`)
	_, err := svc.Action(context.Background(), "agents.pool.set", json.RawMessage(fmt.Sprintf(`{"revision":%q,"entries":[{"key":"p/z","desc":"new"}],"defaultModel":"p/z"}`, snap["revision"])))
	if err != nil {
		wantNativeFailure(t, err, "AGENT_CONFIG_CONFLICT", 409)
	}
	got := mustAction(t, svc, "agents.pool.get", `{}`)
	if got["entries"].([]any)[0].(map[string]any)["effort"] != "high" {
		t.Fatal("legacy default caused effort loss", got)
	}
}

func TestAgentsPoolDesktop18AtomicOrderAndRuntime(t *testing.T) {
	const original = `# preserved
[secondary_model]
providers = ["p"]
follow_main = true
rule = "route"
[secondary_model.models]
"p/z" = { description = "review", effort = "high" } # keep this
"p/a" = "other"
[subagent]
timeout_ms = 1501
[loop_control]
max_steps_per_turn = 55
`
	for _, mode := range []string{"success", "stale disk", "no reload", "concurrent save"} {
		t.Run(mode, func(t *testing.T) {
			store := newAgentConfigStoreState(`{}`)
			svc := newAgentPoolTestService(t, store)
			if err := os.WriteFile(store.configPath, []byte(original), 0600); err != nil {
				t.Fatal(err)
			}
			snap := mustAction(t, svc, "agents.pool.get", `{}`)
			if snap["rule"] != "route" || snap["timeoutMs"] != float64(1501) {
				t.Fatal(snap)
			}
			want := original
			if mode != "success" {
				store.ignoreReload = true
			}
			if mode == "stale disk" {
				want = strings.Replace(original, "review", "changed", 1)
				if err := os.WriteFile(store.configPath, []byte(want), 0600); err != nil {
					t.Fatal(err)
				}
			}
			if mode == "concurrent save" {
				want = strings.Replace(original, "other", "concurrent", 1)
				store.onGetFn = func(n int) {
					if n == 3 {
						if err := os.WriteFile(store.configPath, []byte(want), 0600); err != nil {
							t.Error(err)
						}
					}
				}
			}
			req := fmt.Sprintf(`{"revision":%q,"poolVersion":2,"entries":[{"key":"p/a","desc":"other"},{"key":"p/z","desc":"review"}],"clearTimeout":true,"clearMaxSteps":true}`, snap["revision"])
			_, err := svc.Action(context.Background(), "agents.pool.set", json.RawMessage(req))
			data, e := os.ReadFile(store.configPath)
			if e != nil || len(store.recordedPosts()) != 0 {
				t.Fatal("atomic change must not POST", e)
			}
			if mode != "success" {
				if err == nil || string(data) != want {
					t.Fatalf("%v, disk %s", err, data)
				}
				if mode == "stale disk" {
					wantNativeFailure(t, err, "AGENT_CONFIG_CONFLICT", 409)
				}
				return
			}
			if err != nil {
				t.Fatal(err)
			}
			got := mustAction(t, svc, "agents.pool.get", `{}`)
			rows := got["entries"].([]any)
			if rows[0].(map[string]any)["key"] != "p/a" || rows[1].(map[string]any)["effort"] != "high" || got["timeoutMs"] != float64(0) || got["maxStepsPerTurn"] != float64(0) || !bytes.Contains(data, []byte("# keep this")) {
				t.Fatal(got, string(data))
			}
		})
	}
}
