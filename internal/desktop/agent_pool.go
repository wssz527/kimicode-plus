package desktop

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"time"
)

var (
	agentPoolReloadTimeout  = 2500 * time.Millisecond
	agentPoolReloadInterval = 40 * time.Millisecond
)

type agentPoolSnapshot struct {
	PoolVersion     int              `json:"poolVersion"`
	Revision        string           `json:"revision"`
	Entries         []agentPoolEntry `json:"entries"`
	Providers       []string         `json:"providers"`
	FollowMain      bool             `json:"followMain"`
	Rule            string           `json:"rule"`
	DefaultModel    string           `json:"defaultModel"`
	TimeoutMinutes  int              `json:"timeoutMinutes"`
	TimeoutMs       int              `json:"timeoutMs"`
	MaxStepsPerTurn int              `json:"maxStepsPerTurn"`
}

type agentPoolSetResult struct {
	PoolVersion     int              `json:"poolVersion"`
	Revision        string           `json:"revision"`
	Entries         []agentPoolEntry `json:"entries"`
	Providers       []string         `json:"providers"`
	FollowMain      bool             `json:"followMain"`
	Rule            string           `json:"rule"`
	DefaultModel    string           `json:"defaultModel"`
	TimeoutMinutes  int              `json:"timeoutMinutes"`
	TimeoutMs       int              `json:"timeoutMs"`
	MaxStepsPerTurn int              `json:"maxStepsPerTurn"`
	ReadbackMatched bool             `json:"readbackMatched"`
}

type agentRulesSnapshot struct {
	Revision              string           `json:"revision"`
	Rules                 []map[string]any `json:"rules"`
	DangerousCommandGuard bool             `json:"dangerousCommandGuard"`
}

func agentConfigConflict() *NativeError {
	return &NativeError{
		Code:    "AGENT_CONFIG_CONFLICT",
		Message: "配置已被其他人修改，请刷新后重试",
		Status:  http.StatusConflict,
	}
}

func agentPoolRevision(entries []agentPoolEntry, defaultModel string, timeoutMs, maxStepsPerTurn int) string {
	return agentPoolStateRevision(entries, nil, false, "", defaultModel, timeoutMs, maxStepsPerTurn)
}

// readSecondaryModel scans the official /config with a raw token decoder so the
// models map keeps the exact key order the config file holds: that order is the
// subagent pool's drag priority, and any map-based decode would silently
// alphabetise it.
func readSecondaryModel(raw json.RawMessage) (json.RawMessage, error) {
	if !isJSONObject(raw) {
		return nil, errors.New("官方配置响应无效")
	}
	decoder := json.NewDecoder(bytes.NewReader(raw))
	decoder.UseNumber()
	var snakeVal, camelVal json.RawMessage
	hasSnake, hasCamel := false, false
	var scan func() error
	scan = func() error {
		token, err := decoder.Token()
		if err != nil {
			return err
		}
		if token != json.Delim('{') {
			return nil
		}
		for decoder.More() {
			field, err := decoder.Token()
			if err != nil {
				return err
			}
			key := field.(string)
			var value json.RawMessage
			if err := decoder.Decode(&value); err != nil {
				return err
			}
			switch key {
			case "secondary_model":
				snakeVal = value
				hasSnake = true
			case "secondaryModel":
				camelVal = value
				hasCamel = true
			}
		}
		if _, err := decoder.Token(); err != nil {
			return err
		}
		return nil
	}
	if err := scan(); err != nil {
		return nil, err
	}
	if hasSnake && !isJSONNull(snakeVal) {
		return snakeVal, nil
	}
	if hasCamel && !isJSONNull(camelVal) {
		return camelVal, nil
	}
	return json.RawMessage("null"), nil
}
func skipJSONValue(decoder *json.Decoder) error {
	token, err := decoder.Token()
	if err != nil {
		return err
	}
	if token != json.Delim('{') && token != json.Delim('[') {
		return nil
	}
	for decoder.More() {
		if token == json.Delim('{') {
			if _, err := decoder.Token(); err != nil {
				return err
			}
		}
		if err := skipJSONValue(decoder); err != nil {
			return err
		}
	}
	_, err = decoder.Token()
	return err
}

type agentSecondaryModel struct {
	Models       json.RawMessage
	DefaultModel string
	Providers    []string
	FollowMain   bool
	Rule         string
}

type agentConfigState struct {
	root         map[string]json.RawMessage
	secondary    json.RawMessage
	parsed       agentSecondaryModel
	entries      []agentPoolEntry
	timeoutMs    int
	maxSteps     int
	timeoutField agentRawIntField
	stepsField   agentRawIntField
}

func (s *NativeService) readAgentConfigState(ctx context.Context) (agentConfigState, error) {
	raw, err := s.kap.Request(ctx, http.MethodGet, "/config", nil)
	if err != nil {
		return agentConfigState{}, err
	}
	root, err := agentConfigRoot(raw)
	if err != nil {
		return agentConfigState{}, err
	}
	secondary, err := readSecondaryModel(raw)
	if err != nil {
		return agentConfigState{}, err
	}
	parsed := decodeAgentSecondaryModel(secondary)
	return agentConfigState{
		root:         root,
		secondary:    secondary,
		parsed:       parsed,
		entries:      orderedModelEntries(parsed.Models),
		timeoutMs:    readAgentIntConfig(root, "subagent", "timeout_ms", "timeoutMs"),
		maxSteps:     readAgentIntConfig(root, "loop_control", "max_steps_per_turn", "maxStepsPerTurn", "max_steps_per_run"),
		timeoutField: readAgentRawIntField(root, "subagent", "timeout_ms", "timeoutMs"),
		stepsField:   readAgentRawIntField(root, "loop_control", "max_steps_per_turn", "maxStepsPerTurn", "max_steps_per_run"),
	}, nil
}

func decodeAgentSecondaryModel(raw json.RawMessage) agentSecondaryModel {
	result := agentSecondaryModel{
		Providers: []string{},
	}
	if isJSONNull(raw) || !json.Valid(raw) {
		return result
	}
	var fields map[string]json.RawMessage
	if json.Unmarshal(raw, &fields) != nil {
		return result
	}
	if models, ok := fields["models"]; ok && isJSONObject(models) {
		result.Models = models
	}
	for _, key := range []string{"defaultModel", "default_model", "model"} {
		if value, ok := fields[key]; ok {
			var text string
			if json.Unmarshal(value, &text) == nil && strings.TrimSpace(text) != "" {
				result.DefaultModel = strings.TrimSpace(text)
				break
			}
		}
	}
	if rawProviders, ok := fields["providers"]; ok && !isJSONNull(rawProviders) {
		var providers []string
		if json.Unmarshal(rawProviders, &providers) == nil {
			result.Providers = nonNilStrings(providers)
		}
	}
	for _, key := range []string{"follow_main", "followMain"} {
		if rawFollow, ok := fields[key]; ok && !isJSONNull(rawFollow) {
			var follow bool
			if json.Unmarshal(rawFollow, &follow) == nil {
				result.FollowMain = follow
				break
			}
		}
	}
	if rawRule, ok := fields["rule"]; ok && !isJSONNull(rawRule) {
		var rule string
		if json.Unmarshal(rawRule, &rule) == nil {
			result.Rule = rule
		}
	}
	return result
}

func agentModelDescription(model map[string]any) (string, string) {
	for _, key := range []string{"desc", "description", "label", "name"} {
		if text, ok := model[key].(string); ok && text != "" {
			return key, text
		}
	}
	return "description", ""
}

// orderedModelEntries returns the pool entries in config key order. Profiles
// verifies an empty pool as an array, including after an explicit clear.
func orderedModelEntries(raw json.RawMessage) []agentPoolEntry {
	entries := []agentPoolEntry{}
	if len(raw) == 0 || string(raw) == "null" {
		return entries
	}
	decoder := json.NewDecoder(bytes.NewReader(raw))
	decoder.UseNumber()
	token, err := decoder.Token()
	if err != nil || token != json.Delim('{') {
		return entries
	}
	for decoder.More() {
		field, err := decoder.Token()
		if err != nil {
			return entries
		}
		key := field.(string)
		var value any
		if err := decoder.Decode(&value); err != nil {
			return entries
		}
		desc := ""
		effort := ""
		switch item := value.(type) {
		case string:
			desc = item
		case map[string]any:
			_, desc = agentModelDescription(item)
			effort = agentModelEffort(item)
		}
		entries = append(entries, agentPoolEntry{Key: key, Desc: desc, Effort: effort})
	}
	return entries
}

type agentRawIntField struct {
	key     string
	value   int64
	present bool
}

func readAgentRawIntField(root map[string]json.RawMessage, outer string, keys ...string) agentRawIntField {
	var outerFields map[string]json.RawMessage
	if raw, ok := root[outer]; ok && isJSONObject(raw) {
		if json.Unmarshal(raw, &outerFields) != nil {
			return agentRawIntField{}
		}
	}
	for _, key := range keys {
		if key == "" {
			continue
		}
		raw, ok := outerFields[key]
		if !ok {
			continue
		}
		trimmed := bytes.TrimSpace(raw)
		if len(trimmed) == 0 || string(trimmed) == "null" {
			continue
		}
		var value json.Number
		if json.Unmarshal(trimmed, &value) == nil {
			if parsed, err := value.Int64(); err == nil {
				return agentRawIntField{key: key, value: parsed, present: true}
			}
		}
	}
	return agentRawIntField{}
}

func readAgentIntConfig(root map[string]json.RawMessage, outer string, keys ...string) int {
	var outerFields map[string]json.RawMessage
	if raw, ok := root[outer]; ok && isJSONObject(raw) {
		if json.Unmarshal(raw, &outerFields) != nil {
			return 0
		}
	}
	if len(keys) == 0 {
		keys = []string{outer}
	}
	for _, key := range keys {
		if key == "" {
			continue
		}
		if raw, ok := outerFields[key]; ok {
			var value json.Number
			if json.Unmarshal(raw, &value) == nil {
				parsed, err := value.Int64()
				if err == nil && parsed > 0 && parsed <= int64(^uint(0)>>1) {
					return int(parsed)
				}
				return 0
			}
		}
	}
	return 0
}

func agentConfigRoot(raw json.RawMessage) (map[string]json.RawMessage, error) {
	if !isJSONObject(raw) {
		return nil, errors.New("官方配置响应无效")
	}
	var root map[string]json.RawMessage
	if json.Unmarshal(raw, &root) != nil {
		return nil, errors.New("官方配置响应无效")
	}
	return root, nil
}

func (s *NativeService) agentsPoolGet(ctx context.Context) (any, error) {
	state, err := s.readAgentConfigState(ctx)
	if err != nil {
		return nil, err
	}
	entries := nonNilAgentPoolEntries(state.entries)
	providers := nonNilStrings(state.parsed.Providers)
	return agentPoolSnapshot{
		PoolVersion:     agentPoolVersionV2,
		Revision:        agentPoolStateRevision(entries, providers, state.parsed.FollowMain, state.parsed.Rule, state.parsed.DefaultModel, state.timeoutMs, state.maxSteps),
		Entries:         entries,
		Providers:       providers,
		FollowMain:      state.parsed.FollowMain,
		Rule:            state.parsed.Rule,
		DefaultModel:    state.parsed.DefaultModel,
		TimeoutMinutes:  state.timeoutMs / 60000,
		TimeoutMs:       state.timeoutMs,
		MaxStepsPerTurn: state.maxSteps,
	}, nil
}

func agentPoolEntriesFromInput(raw any, allowEmpty bool) ([]agentPoolEntry, error) {
	inputs, err := agentPoolEntryInputsFromInput(raw, allowEmpty, false)
	if err != nil {
		return nil, err
	}
	entries := make([]agentPoolEntry, len(inputs))
	for i, item := range inputs {
		entries[i] = item.Entry
	}
	return entries, nil
}

func agentInputInt(raw any, present bool, name string, min, max int) (int, bool, error) {
	if !present || raw == nil {
		return 0, false, nil
	}
	value, err := numberValue(raw)
	if err != nil {
		return 0, false, fmt.Errorf("%s 需要整数", name)
	}
	if value < int64(min) || value > int64(max) {
		return 0, false, fmt.Errorf("%s 需要在 %d 到 %d 之间", name, min, max)
	}
	return int(value), true, nil
}

func agentPoolSetPayload(input map[string]any) (agentPoolSetRequest, error) {
	if _, hasVersion := input["poolVersion"]; hasVersion {
		return agentPoolSetPayloadV2(input)
	}
	request := agentPoolSetRequest{}
	allowed := map[string]bool{
		"revision": true, "entries": true, "defaultModel": true,
		"clearPool": true, "timeoutMinutes": true, "timeoutMs": true, "maxStepsPerTurn": true,
		"clearTimeout": true, "clearMaxSteps": true,
	}
	for key := range input {
		if !allowed[key] {
			return request, fmt.Errorf("不接受未知字段 %s", key)
		}
	}
	revision, _ := input["revision"].(string)
	request.Revision = strings.TrimSpace(revision)
	if rawClear, hasClear := input["clearPool"]; hasClear {
		val, ok := rawClear.(bool)
		if !ok {
			return request, errors.New("clearPool 需要布尔值")
		}
		request.ClearPool = val
	}
	rawEntries, hasEntries := input["entries"]
	if hasEntries {
		if rawEntries == nil {
			if !request.ClearPool {
				return request, errors.New("清空模型池请显式传 clearPool: true")
			}
		} else {
			entryInputs, err := agentPoolEntryInputsFromInput(rawEntries, request.ClearPool, false)
			if err != nil {
				return request, err
			}
			if request.ClearPool && len(entryInputs) > 0 {
				return request, errors.New("clearPool 与非空 entries 不能同时提交")
			}
			if len(entryInputs) > 0 {
				request.EntryInputs = entryInputs
				request.Entries = make([]agentPoolEntry, len(entryInputs))
				for i, item := range entryInputs {
					request.Entries[i] = item.Entry
				}
				request.HasEntries = true
			}
		}
	}
	rawDefault, hasDefault := input["defaultModel"]
	if hasDefault {
		if rawDefault == nil {
			request.DefaultModel = ""
			request.HasDefaultModel = true
		} else if text, ok := rawDefault.(string); ok {
			request.DefaultModel = strings.TrimSpace(text)
			request.HasDefaultModel = true
		} else {
			return request, errors.New("defaultModel 需要字符串")
		}
	}
	var err error
	if raw, present := input["timeoutMinutes"]; present {
		request.TimeoutMinutes, request.HasTimeoutMinutes, err = agentInputInt(raw, present, "timeoutMinutes", 1, 120)
		if err != nil {
			return request, err
		}
	}
	if raw, present := input["timeoutMs"]; present {
		request.TimeoutMs, request.HasTimeoutMs, err = agentInputInt(raw, present, "timeoutMs", 1000, 120*60000)
		if err != nil {
			return request, err
		}
	}
	if raw, present := input["maxStepsPerTurn"]; present {
		request.MaxStepsPerTurn, request.HasMaxStepsPerTurn, err = agentInputInt(raw, present, "maxStepsPerTurn", 1, 5000)
		if err != nil {
			return request, err
		}
	}
	if rawClearTimeout, hasClearTimeout := input["clearTimeout"]; hasClearTimeout {
		val, ok := rawClearTimeout.(bool)
		if !ok {
			return request, errors.New("clearTimeout 需要布尔值")
		}
		request.ClearTimeout = val
	}
	if rawClearMaxSteps, hasClearMaxSteps := input["clearMaxSteps"]; hasClearMaxSteps {
		val, ok := rawClearMaxSteps.(bool)
		if !ok {
			return request, errors.New("clearMaxSteps 需要布尔值")
		}
		request.ClearMaxSteps = val
	}
	timeoutModes := 0
	if request.ClearTimeout {
		timeoutModes++
	}
	if request.HasTimeoutMinutes {
		timeoutModes++
	}
	if request.HasTimeoutMs {
		timeoutModes++
	}
	if timeoutModes > 1 {
		return request, errors.New("clearTimeout、timeoutMinutes 与 timeoutMs 不能同时提交")
	}
	if request.HasTimeoutMs {
		request.HasTimeout = true
		request.TargetTimeoutMs = request.TimeoutMs
	} else if request.HasTimeoutMinutes {
		request.HasTimeout = true
		request.TargetTimeoutMs = request.TimeoutMinutes * 60000
	}
	if request.ClearMaxSteps && request.HasMaxStepsPerTurn {
		return request, errors.New("clearMaxSteps 与 maxStepsPerTurn 不能同时提交")
	}
	if !request.ClearPool && !request.HasEntries && !request.HasDefaultModel && !request.HasTimeout && !request.HasMaxStepsPerTurn && !request.ClearTimeout && !request.ClearMaxSteps {
		return request, errors.New("没有需要保存的改动")
	}
	return request, nil
}

type agentPoolSetRequest struct {
	PoolVersion        int
	Revision           string
	Entries            []agentPoolEntry
	EntryInputs        []agentPoolEntryInput
	HasEntries         bool
	Providers          []string
	HasProviders       bool
	FollowMain         bool
	HasFollowMain      bool
	Rule               string
	HasRule            bool
	DefaultModel       string
	HasDefaultModel    bool
	ClearPool          bool
	TimeoutMinutes     int
	HasTimeoutMinutes  bool
	TimeoutMs          int
	HasTimeoutMs       bool
	HasTimeout         bool
	TargetTimeoutMs    int
	ClearTimeout       bool
	MaxStepsPerTurn    int
	HasMaxStepsPerTurn bool
	ClearMaxSteps      bool
}

func normalizeAgentPoolEntries(entries []agentPoolEntry) []agentPoolEntry {
	if len(entries) == 0 {
		return nil
	}
	out := make([]agentPoolEntry, len(entries))
	for i, entry := range entries {
		desc := entry.Desc
		if desc == "" {
			desc = entry.Key
		}
		out[i] = agentPoolEntry{Key: entry.Key, Desc: desc, Effort: entry.Effort}
	}
	return out
}

func needsSecondaryModelReset(currentEntries, targetEntries []agentPoolEntry) bool {
	if len(currentEntries) == 0 {
		return false
	}
	if len(targetEntries) < len(currentEntries) {
		return true
	}
	for i, cur := range currentEntries {
		if targetEntries[i].Key != cur.Key {
			return true
		}
	}
	return false
}

func resolveSecondaryDefaultModel(request agentPoolSetRequest, targetEntries []agentPoolEntry, currentDefault string) string {
	if request.HasDefaultModel {
		return request.DefaultModel
	}
	if currentDefault != "" {
		for _, entry := range targetEntries {
			if entry.Key == currentDefault {
				return currentDefault
			}
		}
	}
	if len(targetEntries) > 0 {
		return targetEntries[0].Key
	}
	return ""
}

func buildAgentPoolPatch(request agentPoolSetRequest, currentSecondary json.RawMessage, currentEntries []agentPoolEntry, currentDefault string) (map[string]json.RawMessage, []agentPoolEntry, string, bool, error) {
	patch := map[string]json.RawMessage{}
	expectedEntries := currentEntries
	expectedDefault := currentDefault
	needsReset := false

	if request.ClearPool {
		patch["secondary_model"] = json.RawMessage("null")
		expectedEntries = nil
		expectedDefault = ""
	} else if request.HasEntries || request.HasDefaultModel {
		targetEntries := currentEntries
		if request.HasEntries {
			mergedEntries := inheritAgentPoolEntriesEffort(request.Entries, request.EntryInputs, currentEntries)
			targetEntries = normalizeAgentPoolEntries(mergedEntries)
		}
		if len(targetEntries) == 0 {
			return nil, nil, "", false, errors.New("当前模型池为空，修改 defaultModel 需同时提供 entries")
		}
		if !request.HasDefaultModel && currentDefault == "" && hasModernSecondaryModelFields(currentSecondary) {
			expectedDefault = ""
		} else {
			expectedDefault = resolveSecondaryDefaultModel(request, targetEntries, currentDefault)
		}
		// Profiles echoes the full list even for a runtime-only difference.
		// KAP deep-merges the patch. Never replay unrelated fields such as
		// providers, followMain or rule from a possibly stale snapshot.
		updates := map[string]json.RawMessage{}
		if !sameAgentEntries(currentEntries, targetEntries) {
			original := decodeAgentSecondaryModel(currentSecondary).Models
			updates["models"] = orderedJSONObject(targetEntries, original)

		}
		if expectedDefault != currentDefault {
			updates["default_model"] = marshalJSONValue(expectedDefault)
		}
		if len(updates) > 0 {
			patch["secondary_model"] = marshalJSONValue(updates)
		}
		expectedEntries = targetEntries
		needsReset = needsSecondaryModelReset(currentEntries, targetEntries)
	}

	if request.HasTimeout {
		patch["subagent"] = marshalJSONValue(map[string]int{"timeout_ms": request.TargetTimeoutMs})
	}
	if request.HasMaxStepsPerTurn {
		patch["loop_control"] = marshalJSONValue(map[string]int{"max_steps_per_turn": request.MaxStepsPerTurn})
	}
	return patch, expectedEntries, expectedDefault, needsReset, nil
}

func preservedKeyOrder(raw json.RawMessage, preserved map[string]bool) []preservedField {
	if len(raw) == 0 || string(raw) == "null" || !json.Valid(raw) {
		return nil
	}
	decoder := json.NewDecoder(bytes.NewReader(raw))
	decoder.UseNumber()
	if token, err := decoder.Token(); err != nil || token != json.Delim('{') {
		return nil
	}
	fields := []preservedField{}
	for decoder.More() {
		field, err := decoder.Token()
		if err != nil {
			return fields
		}
		key := field.(string)
		var value json.RawMessage
		if err := decoder.Decode(&value); err != nil {
			return fields
		}
		if preserved != nil && !preserved[key] {
			continue
		}
		fields = append(fields, preservedField{Key: key, Value: value})
	}
	return fields
}

type preservedField struct {
	Key   string
	Value json.RawMessage
}

func writeRawJSONField(out *bytes.Buffer, comma *bool, key string, value json.RawMessage) {
	if *comma {
		out.WriteByte(',')
	}
	*comma = true
	encoded, _ := json.Marshal(key)
	out.Write(encoded)
	out.WriteByte(':')
	out.Write(value)
}

func marshalJSONValue(value any) json.RawMessage {
	encoded, err := json.Marshal(value)
	if err != nil {
		return json.RawMessage("null")
	}
	return json.RawMessage(encoded)
}

func orderedJSONObject(entries []agentPoolEntry, current json.RawMessage) json.RawMessage {
	rawModels := rawJSONObjectFields(current)
	var out bytes.Buffer
	out.WriteByte('{')
	for index, entry := range entries {
		if index > 0 {
			out.WriteByte(',')
		}
		encodedKey, _ := json.Marshal(entry.Key)
		out.Write(encodedKey)
		out.WriteByte(':')
		normalized := entry
		if normalized.Desc == "" {
			// The official config stores one entry per pool model; reuse the key as
			// the value when the client sent no description so the write stays lossless.
			normalized.Desc = normalized.Key
		}
		// Official 1.8 replaces the entire per-model object on write, so always
		// preserve effort and any unknown extension fields when updating description.
		out.Write(encodeAgentModelEntry(normalized, rawModels[entry.Key], false))
	}
	out.WriteByte('}')
	return json.RawMessage(out.Bytes())
}

// The pool writer serializes entries as strings. Feed it only the requested
// runtime sections so a clear or merged rollback cannot rebuild secondary_model
// from the lossy key/description view exposed by agents.pool.get.
func rewriteAgentRuntimeTOML(original []byte, patches []tomlIntFieldPatch) ([]byte, error) {
	lineEnding := "\n"
	if bytes.Contains(original, []byte("\r\n")) {
		lineEnding = "\r\n"
	}
	blocks, err := parseTOMLSectionBlocks(splitLinesPreserveEmpty(strings.ReplaceAll(string(original), "\r\n", "\n")))
	if err != nil {
		return nil, err
	}
	target := make(map[string]bool, len(patches))
	for _, patch := range patches {
		target[patch.Section] = true
	}
	// Split only at boundaries recognized by tomlcfg. A multiline string
	// can contain lines that look just like dotted assignments or headers.
	var root, runtime, other []string
	lines := blocks[0].BodyLines
	start, inRuntime := 0, false
	for i, line := range lines {
		path, ok := parseTOMLAssignmentKeyPath(line)
		if !ok || target[path[0]] == inRuntime {
			continue
		}
		if _, err := parseTOMLSectionBlocks(lines[start:i]); err != nil {
			continue
		}
		if inRuntime {
			runtime = append(runtime, lines[start:i]...)
		} else {
			root = append(root, lines[start:i]...)
		}
		start, inRuntime = i, target[path[0]]
	}
	if inRuntime {
		runtime = append(runtime, lines[start:]...)
	} else {
		root = append(root, lines[start:]...)
	}
	for _, block := range blocks[1:] {
		dst := &other
		if len(block.HeaderPath) == 1 && target[block.HeaderPath[0]] {
			dst = &runtime
		}
		*dst = append(*dst, block.RawHeader)
		*dst = append(*dst, block.BodyLines...)
	}
	runtimeText := strings.Join(runtime, "\n") + "\n"
	updated, err := rewriteAgentPoolConfigTOMLWithRuntime([]byte(runtimeText), true, nil, "", patches)
	if err != nil {
		return nil, err
	}
	// tomlcfg drops trailing comments on removed assignments and expanded
	// inline tables. A '#' starts such a comment only after a complete value.
	// Identical notes can occur on both a removed and a retained field.
	recovered := make(map[string]int)
	for i, line := range runtime {
		if strings.HasPrefix(strings.TrimSpace(line), "#") || !strings.Contains(line, "#") {
			continue
		}
		for at, ch := range line {
			if ch != '#' {
				continue
			}
			suffix := line[at:] + "\n"
			if strings.Count(runtimeText, suffix) <= bytes.Count(updated, []byte(suffix))+recovered[suffix] {
				break
			}
			if _, err := parseTOMLDocument(strings.Join(runtime[:i], "\n") + "\n" + line[:at]); err == nil {
				root = append(root, line[at:])
				recovered[suffix]++
				break
			}
		}
	}
	// Keep the entire root before any table header, including when tomlcfg
	// expands dotted or inline runtime settings into an explicit table.
	resultLines := append(root, splitLinesPreserveEmpty(string(updated))...)
	result := []byte(strings.Join(append(resultLines, other...), lineEnding) + lineEnding)
	// Revalidate the combined document and the original pool, including its
	// order and non-API fields, before allowing the atomic replacement.
	if !sameManagedTOMLState(original, result, nil) {
		return nil, errors.New("无法在保留原有子代理模型配置的同时修改运行上限，已拒绝写入")
	}
	return result, nil
}

func (s *NativeService) agentsPoolSet(ctx context.Context, input map[string]any) (any, error) {
	request, err := agentPoolSetPayload(input)
	if err != nil {
		return nil, &NativeError{Code: "AGENT_CONFIG_INVALID", Message: err.Error(), Status: http.StatusBadRequest}
	}
	unlock, err := s.acquireProviderModelsLock(ctx)
	if err != nil {
		return nil, err
	}
	defer unlock()

	s.invalidateOfficialConfigCache()
	state, err := s.readAgentConfigState(ctx)
	if err != nil {
		return nil, err
	}
	secondary := state.secondary
	entries := state.entries
	origTimeoutField := state.timeoutField
	origStepsField := state.stepsField
	timeoutMs := state.timeoutMs
	maxStepsPerTurn := state.maxSteps
	live := agentPoolStateRevision(entries, state.parsed.Providers, state.parsed.FollowMain, state.parsed.Rule, state.parsed.DefaultModel, timeoutMs, maxStepsPerTurn)
	if request.Revision == "" || request.Revision != live {
		return nil, agentConfigConflict()
	}
	modern := request.PoolVersion == agentPoolVersionV2

	validateDefault := func(list []agentPoolEntry, defaultModel string) error {
		if defaultModel == "" {
			return nil
		}
		for _, entry := range list {
			if entry.Key == defaultModel {
				return nil
			}
		}
		return fmt.Errorf("defaultModel %s 不在 entries 中", defaultModel)
	}
	targetForDefaultCheck := entries
	if request.HasEntries {
		targetForDefaultCheck = request.Entries
	}
	if !request.ClearPool && request.HasDefaultModel {
		if request.DefaultModel == "" && !request.HasEntries {
			return nil, &NativeError{Code: "AGENT_CONFIG_INVALID", Message: "清空 defaultModel 需要同时 clearPool 或提供 entries", Status: http.StatusBadRequest}
		}
		if err := validateDefault(targetForDefaultCheck, request.DefaultModel); err != nil {
			return nil, &NativeError{Code: "AGENT_CONFIG_INVALID", Message: err.Error(), Status: http.StatusBadRequest}
		}
	}

	var patch map[string]json.RawMessage
	var expectedEntries []agentPoolEntry
	var expectedDefault, expectedRule string
	var expectedProviders []string
	var expectedFollowMain, needsTOMLReplace bool
	var expectedTimeoutMs, expectedSteps int
	var v2 agentPoolPatchV2Plan
	hasExistingSecondary := !isJSONNull(secondary)
	if modern {
		v2, err = buildAgentPoolPatchV2(request, state)
		if err != nil {
			return nil, &NativeError{Code: "AGENT_CONFIG_INVALID", Message: err.Error(), Status: http.StatusBadRequest}
		}
		patch = v2.PostPatch
		needsTOMLReplace = v2.Reorder || v2.NeedsRuntimeTOML
		expectedEntries, expectedProviders, expectedFollowMain, expectedRule = v2.ExpectedEntries, v2.ExpectedProviders, v2.ExpectedFollowMain, v2.ExpectedRule
		expectedTimeoutMs, expectedSteps = v2.ExpectedTimeoutMs, v2.ExpectedSteps
		if !v2.HasSecondaryPatch && !v2.Reorder {
			expectedDefault = state.parsed.DefaultModel
		}
	} else {
		var needsReset bool
		patch, expectedEntries, expectedDefault, needsReset, err = buildAgentPoolPatch(request, secondary, entries, state.parsed.DefaultModel)
		if err != nil {
			return nil, &NativeError{Code: "AGENT_CONFIG_INVALID", Message: err.Error(), Status: http.StatusBadRequest}
		}

		needsTOMLReplace = needsReset || (request.ClearPool && hasExistingSecondary) || (request.ClearTimeout && origTimeoutField.present) || (request.ClearMaxSteps && origStepsField.present)

		expectedProviders = nonNilStrings(state.parsed.Providers)
		expectedFollowMain = state.parsed.FollowMain
		expectedRule = state.parsed.Rule
		if request.ClearPool {
			expectedProviders = []string{}
			expectedFollowMain = false
			expectedRule = ""
		}
		expectedTimeoutMs = timeoutMs
		if request.ClearTimeout {
			expectedTimeoutMs = 0
		} else if request.HasTimeout {
			expectedTimeoutMs = request.TargetTimeoutMs
		}
		expectedSteps = maxStepsPerTurn
		if request.ClearMaxSteps {
			expectedSteps = 0
		} else if request.HasMaxStepsPerTurn {
			expectedSteps = request.MaxStepsPerTurn
		}

	}
	readBackStateCtx := func(rctx context.Context) (agentConfigState, error) {
		s.invalidateOfficialConfigCache()
		return s.readAgentConfigState(rctx)
	}

	var afterState agentConfigState

	if needsTOMLReplace {
		// A modern patch can delete individual aliases but cannot reorder old
		// ones. Runtime resets also require removal of the actual TOML keys.
		// Use one atomic transaction for the entire operation in both cases.
		homeRoot, openErr := openSafeKimiHomeRoot(s.kap.Home())
		if openErr != nil {
			return nil, &NativeError{Code: "AGENT_CONFIG_UNAVAILABLE", Message: openErr.Error(), Status: http.StatusConflict}
		}
		defer homeRoot.Close()

		originalTOML, readErr := readSafeConfigTOML(homeRoot)
		if readErr != nil {
			return nil, &NativeError{
				Code:    "AGENT_CONFIG_CONFLICT",
				Message: fmt.Sprintf("无法读取官方配置文件以替换模型池：%v", readErr),
				Status:  http.StatusConflict,
			}
		}
		origDoc, parseErr := parseTOMLDocument(string(originalTOML))
		if parseErr != nil {
			return nil, &NativeError{
				Code:    "AGENT_CONFIG_INVALID",
				Message: fmt.Sprintf("官方 config.toml 语法无效，已拒绝覆盖：%v", parseErr),
				Status:  http.StatusBadRequest,
			}
		}

		targetTimeoutMs := int64(request.TargetTimeoutMs)
		targetMaxSteps := int64(request.MaxStepsPerTurn)
		var runtimePatches []tomlIntFieldPatch
		var rollbackRuntimePatches []tomlIntFieldPatch
		if request.HasTimeout || request.ClearTimeout {
			aliases := []string{"timeout_ms", "timeoutMs"}
			if request.ClearTimeout {
				runtimePatches = append(runtimePatches, tomlIntFieldPatch{
					Section:          "subagent",
					Canonical:        "timeout_ms",
					Aliases:          aliases,
					Op:               tomlIntFieldRestore,
					KeepEmptySection: true,
					RestoreEntries:   nil,
				})
			} else {
				runtimePatches = append(runtimePatches, tomlIntFieldPatch{
					Section:   "subagent",
					Canonical: "timeout_ms",
					Aliases:   aliases,
					Op:        tomlIntFieldSet,
					Value:     targetTimeoutMs,
				})
			}
			_, hadSubagentSection := origDoc["subagent"]
			origSubEntries := readDiskTOMLIntEntriesOrdered(originalTOML, origDoc, "subagent", aliases)
			rollbackRuntimePatches = append(rollbackRuntimePatches, tomlIntFieldPatch{
				Section:          "subagent",
				Canonical:        "timeout_ms",
				Aliases:          aliases,
				Op:               tomlIntFieldRestore,
				KeepEmptySection: hadSubagentSection,
				RestoreEntries:   origSubEntries,
			})
		}
		if request.HasMaxStepsPerTurn || request.ClearMaxSteps {
			aliases := []string{"max_steps_per_turn", "maxStepsPerTurn", "max_steps_per_run"}
			if request.ClearMaxSteps {
				runtimePatches = append(runtimePatches, tomlIntFieldPatch{
					Section:          "loop_control",
					Canonical:        "max_steps_per_turn",
					Aliases:          aliases,
					Op:               tomlIntFieldRestore,
					KeepEmptySection: false,
					RestoreEntries:   nil,
				})
			} else {
				runtimePatches = append(runtimePatches, tomlIntFieldPatch{
					Section:   "loop_control",
					Canonical: "max_steps_per_turn",
					Aliases:   aliases,
					Op:        tomlIntFieldSet,
					Value:     targetMaxSteps,
				})
			}
			_, hadLoopSection := origDoc["loop_control"]
			origLoopEntries := readDiskTOMLIntEntriesOrdered(originalTOML, origDoc, "loop_control", aliases)
			rollbackRuntimePatches = append(rollbackRuntimePatches, tomlIntFieldPatch{
				Section:          "loop_control",
				Canonical:        "max_steps_per_turn",
				Aliases:          aliases,
				Op:               tomlIntFieldRestore,
				KeepEmptySection: hadLoopSection,
				RestoreEntries:   origLoopEntries,
			})
		}

		_, writesPool := patch["secondary_model"]
		writesPool = writesPool || v2.Reorder
		if modern && writesPool && !diskPoolMatchesSnapshot(originalTOML, origDoc, state) {
			return nil, agentConfigConflict()
		}
		for _, f := range rollbackRuntimePatches {
			actual := state.timeoutField
			if f.Section == "loop_control" {
				actual = state.stepsField
			}
			disk := f.RestoreEntries
			if len(disk) > 0 && (!actual.present || disk[len(disk)-1].Value != actual.value) {
				return nil, agentConfigConflict()
			}
			if modern && len(disk) == 0 && actual.present && !(f.Section == "subagent" && actual.value == 7200000) {
				return nil, agentConfigConflict()
			}
		}
		origHasModernData := hasModernSecondaryModelData(secondary, origDoc, entries)
		if !modern && writesPool && !request.ClearPool && hasModernSecondaryModelData(secondary, origDoc, expectedEntries) {
			// The legacy TOML pool writer can only emit string models and default_model.
			// Refuse before writing so modern fields (effort, providers, follow_main,
			// rule, or unknown extensions) are never silently destroyed.
			return nil, &NativeError{Code: "AGENT_CONFIG_CONFLICT", Status: http.StatusConflict,
				Message: "此次替换会丢失子代理模型池的思考等级、全局配置或扩展字段，已取消写入。请使用新版接口或在官方智能体设置中修改模型池。"}
		}
		rewrite := func(src []byte, clear bool, pool []agentPoolEntry, def string, fields []tomlIntFieldPatch) ([]byte, error) {
			if !writesPool {
				return rewriteAgentRuntimeTOML(src, fields)
			}
			if modern {
				return rewriteOrderedPool(src, pool, expectedProviders, expectedFollowMain, expectedRule, fields)
			}
			return rewriteAgentPoolConfigTOMLWithRuntime(src, clear, pool, def, fields)
		}
		rewrittenTOML, rewriteErr := rewrite(originalTOML, request.ClearPool, expectedEntries, expectedDefault, runtimePatches)
		if rewriteErr != nil {
			return nil, &NativeError{Code: "AGENT_CONFIG_INVALID", Message: rewriteErr.Error(), Status: http.StatusBadRequest}
		}

		restoreTOML := func() error {
			rbCtx, rbCancel := context.WithTimeout(context.WithoutCancel(ctx), agentPoolReloadTimeout)
			defer rbCancel()

			var writeErr error
			for attempt := 0; attempt < 5; attempt++ {
				currentDisk, curReadErr := readSafeConfigTOML(homeRoot)
				if curReadErr != nil {
					return fmt.Errorf("回滚前读取配置文件失败：%w", curReadErr)
				}
				var targetTOML []byte
				if bytes.Equal(currentDisk, rewrittenTOML) {
					targetTOML = originalTOML
				} else if sameManagedTOMLState(currentDisk, rewrittenTOML, runtimePatches) {
					if writesPool && (modern || origHasModernData) {
						return errors.New("原始配置包含现代模型池字段且文件已被并发修改，拒绝有损合并回滚以保护原配置")
					}
					merged, mergeErr := rewrite(currentDisk, !hasExistingSecondary, entries, state.parsed.DefaultModel, rollbackRuntimePatches)
					if mergeErr != nil {
						return fmt.Errorf("合并恢复原配置失败：%w", mergeErr)
					}
					targetTOML = merged
				} else {
					return errors.New("配置文件中的受管节已被并发修改，跳过覆盖以保护其他改动")
				}

				writeErr = writeSafeConfigTOMLAtomicIfUnchanged(homeRoot, currentDisk, targetTOML)
				if writeErr == nil {
					break
				}
				if !errors.Is(writeErr, errConfigTOMLChangedConcurrently) {
					return fmt.Errorf("原子写回原配置失败：%w", writeErr)
				}
			}
			if writeErr != nil {
				return fmt.Errorf("原子写回原配置因持续并发修改失败：%w", writeErr)
			}
			s.invalidateOfficialConfigCache()

			rbDeadline := time.Now().Add(agentPoolReloadTimeout)
			var lastVerifyErr error
			for {
				curState, verifyErr := readBackStateCtx(rbCtx)
				if verifyErr != nil {
					lastVerifyErr = verifyErr
				} else {
					poolOK := sameAgentEntries(entries, curState.entries) &&
						state.parsed.DefaultModel == curState.parsed.DefaultModel &&
						sameStringSlice(state.parsed.Providers, curState.parsed.Providers) &&
						state.parsed.FollowMain == curState.parsed.FollowMain &&
						state.parsed.Rule == curState.parsed.Rule
					timeoutOK := !(request.HasTimeout || request.ClearTimeout) || (curState.timeoutField.present == origTimeoutField.present && (!origTimeoutField.present || curState.timeoutField.value == origTimeoutField.value))
					stepsOK := !(request.HasMaxStepsPerTurn || request.ClearMaxSteps) || (curState.stepsField.present == origStepsField.present && (!origStepsField.present || curState.stepsField.value == origStepsField.value))
					if poolOK && timeoutOK && stepsOK {
						return nil
					}
					if !poolOK {
						lastVerifyErr = errors.New("宿主尚未重载回原始模型池状态")
					} else if !timeoutOK {
						lastVerifyErr = errors.New("宿主尚未恢复原始子代理超时参数")
					} else {
						lastVerifyErr = errors.New("宿主尚未恢复原始单轮最大步数参数")
					}
				}
				if !time.Now().Before(rbDeadline) {
					break
				}
				wait := agentPoolReloadInterval
				if remaining := time.Until(rbDeadline); remaining < wait {
					wait = remaining
				}
				timer := time.NewTimer(wait)
				select {
				case <-rbCtx.Done():
					timer.Stop()
					if lastVerifyErr == nil {
						lastVerifyErr = rbCtx.Err()
					}
					return fmt.Errorf("核验配置文件恢复结果超时：%w", lastVerifyErr)
				case <-timer.C:
				}
			}
			if lastVerifyErr == nil {
				lastVerifyErr = errors.New("宿主未重载回原始配置状态")
			}
			return fmt.Errorf("核验配置文件恢复结果失败：%w", lastVerifyErr)
		}

		if writeErr := writeSafeConfigTOMLAtomicIfUnchanged(homeRoot, originalTOML, rewrittenTOML); writeErr != nil {
			if errors.Is(writeErr, errConfigTOMLChangedConcurrently) {
				return nil, agentConfigConflict()
			}
			return nil, fmt.Errorf("原子写入官方配置文件失败：%w", writeErr)
		}

		deadline := time.Now().Add(agentPoolReloadTimeout)
		allReloaded := false
		var lastReadErr error
		for {
			curState, rbErr := readBackStateCtx(ctx)
			if rbErr != nil {
				lastReadErr = rbErr
			} else {
				afterState = curState
				poolMatched := sameAgentEntries(expectedEntries, afterState.entries) &&
					expectedDefault == afterState.parsed.DefaultModel &&
					sameStringSlice(expectedProviders, afterState.parsed.Providers) &&
					expectedFollowMain == afterState.parsed.FollowMain &&
					expectedRule == afterState.parsed.Rule
				timeoutMatched := true
				if request.ClearTimeout {
					timeoutMatched = !afterState.timeoutField.present && afterState.timeoutMs == 0
				} else if request.HasTimeout {
					timeoutMatched = afterState.timeoutField.present && afterState.timeoutField.value == targetTimeoutMs && expectedTimeoutMs == afterState.timeoutMs
				}
				stepsMatched := true
				if request.ClearMaxSteps {
					stepsMatched = !afterState.stepsField.present && afterState.maxSteps == 0
				} else if request.HasMaxStepsPerTurn {
					stepsMatched = afterState.stepsField.present && afterState.stepsField.value == targetMaxSteps && expectedSteps == afterState.maxSteps
				}
				if modern {
					poolMatched = sameAgentPoolStateV2(request, v2, afterState)
				}
				if poolMatched && timeoutMatched && stepsMatched {
					allReloaded = true
					break
				}
			}
			if !time.Now().Before(deadline) {
				break
			}
			wait := agentPoolReloadInterval
			if remaining := time.Until(deadline); remaining < wait {
				wait = remaining
			}
			timer := time.NewTimer(wait)
			select {
			case <-ctx.Done():
				timer.Stop()
				if rbErr := restoreTOML(); rbErr != nil {
					return nil, fmt.Errorf("等待配置重载已取消（%w），且恢复原配置文件失败：%v", ctx.Err(), rbErr)
				}
				return nil, ctx.Err()
			case <-timer.C:
			}
		}
		if !allReloaded {
			if rbErr := restoreTOML(); rbErr != nil {
				return nil, fmt.Errorf("配置变更未在宿主生效（最后错误：%v），且恢复原配置文件失败：%v", lastReadErr, rbErr)
			}
			return nil, &NativeError{
				Code:    "AGENT_CONFIG_CONFLICT",
				Message: "模型池与运行参数配置未能在宿主重载生效（可能受环境变量覆盖或并发修改），已恢复原配置文件，请刷新后重试",
				Status:  http.StatusConflict,
			}
		}
	} else {
		postPatch := map[string]json.RawMessage{}
		for key, value := range patch {
			if key == "secondary_model" && request.ClearPool && !hasExistingSecondary {
				continue
			}
			postPatch[key] = value
		}
		// A controller may strip unrecognised fields when it replaces an entire
		// entry. Only a runtime-only patch is safe in that case.
		if _, changesPool := postPatch["secondary_model"]; changesPool && !request.ClearPool {
			for _, raw := range rawJSONObjectFields(state.parsed.Models) {
				for key := range rawJSONObjectFields(raw) {
					if key != "description" && key != "effort" {
						return nil, &NativeError{Code: "AGENT_CONFIG_CONFLICT", Status: http.StatusConflict, Message: "模型池含有当前版本无法保留的候选字段，未修改配置。"}
					}
				}
			}
		}
		if len(postPatch) > 0 {
			if _, postErr := s.kap.Request(ctx, http.MethodPost, "/config", postPatch); postErr != nil {
				return nil, postErr
			}
		}
		var rbErr error
		afterState, rbErr = readBackStateCtx(ctx)
		if rbErr != nil {
			return nil, fmt.Errorf("已提交，无法读回核对：%w", rbErr)
		}
		matched := sameAgentEntries(expectedEntries, afterState.entries) &&
			expectedDefault == afterState.parsed.DefaultModel &&
			sameStringSlice(expectedProviders, afterState.parsed.Providers) &&
			expectedFollowMain == afterState.parsed.FollowMain &&
			expectedRule == afterState.parsed.Rule &&
			expectedTimeoutMs == afterState.timeoutMs &&
			expectedSteps == afterState.maxSteps
		if modern {
			matched = sameAgentPoolStateV2(request, v2, afterState)
		}
		if !matched {
			return nil, &NativeError{
				Code:    "AGENT_CONFIG_CONFLICT",
				Message: "配置已提交，但读回结果与预期不一致（可能与官方设置并发修改或合并未生效），请刷新后重试",
				Status:  http.StatusConflict,
			}
		}
	}

	afterEntries := nonNilAgentPoolEntries(afterState.entries)
	afterProviders := nonNilStrings(afterState.parsed.Providers)
	return agentPoolSetResult{
		PoolVersion:     agentPoolVersionV2,
		Revision:        agentPoolStateRevision(afterEntries, afterProviders, afterState.parsed.FollowMain, afterState.parsed.Rule, afterState.parsed.DefaultModel, afterState.timeoutMs, afterState.maxSteps),
		Entries:         afterEntries,
		Providers:       afterProviders,
		FollowMain:      afterState.parsed.FollowMain,
		Rule:            afterState.parsed.Rule,
		DefaultModel:    afterState.parsed.DefaultModel,
		TimeoutMinutes:  afterState.timeoutMs / 60000,
		TimeoutMs:       afterState.timeoutMs,
		MaxStepsPerTurn: afterState.maxSteps,
		ReadbackMatched: true,
	}, nil
}

func sameAgentEntries(expected, actual []agentPoolEntry) bool {
	if len(expected) != len(actual) {
		return false
	}
	for index := range expected {
		if expected[index].Key != actual[index].Key ||
			expected[index].Desc != actual[index].Desc ||
			expected[index].Effort != actual[index].Effort {
			return false
		}
	}
	return true
}

type agentRulesSnapshotJSON struct {
	Revision              string           `json:"revision"`
	Rules                 []map[string]any `json:"rules"`
	DangerousCommandGuard bool             `json:"dangerousCommandGuard"`
	ReadbackMatched       bool             `json:"readbackMatched"`
}

func normalizeAgentRules(rules []map[string]any) []map[string]any {
	if rules == nil {
		return []map[string]any{}
	}
	return rules
}

func agentRulesRevision(rules []map[string]any, guard bool) string {
	stable := map[string]any{"rules": normalizeAgentRules(rules), "dangerousCommandGuard": guard}
	encoded, err := json.Marshal(stable)
	if err != nil {
		return ""
	}
	sum := sha256.Sum256(encoded)
	return hex.EncodeToString(sum[:])
}

func agentPermissionFields(root map[string]json.RawMessage) (json.RawMessage, bool) {
	raw, ok := root["permission"]
	if !ok {
		raw, ok = root["permissions"]
	}
	if !ok {
		return nil, false
	}
	return raw, isJSONObject(raw)
}

func decodeAgentRules(raw json.RawMessage) ([]map[string]any, bool, error) {
	var fields map[string]json.RawMessage
	if len(raw) == 0 || string(raw) == "null" {
		return []map[string]any{}, true, nil
	}
	if json.Unmarshal(raw, &fields) != nil {
		return []map[string]any{}, true, errors.New("官方配置的 permission 段无效")
	}
	guard := true
	if rawGuard, ok := fields["dangerous_command_guard"]; ok {
		var value bool
		if json.Unmarshal(rawGuard, &value) == nil {
			guard = value
		}
	} else if rawGuard, ok := fields["dangerousCommandGuard"]; ok {
		var value bool
		if json.Unmarshal(rawGuard, &value) == nil {
			guard = value
		}
	}
	rawRules, ok := fields["rules"]
	if !ok {
		return []map[string]any{}, guard, nil
	}
	var rules []map[string]any
	if json.Unmarshal(rawRules, &rules) != nil {
		return []map[string]any{}, guard, errors.New("官方配置的 permission.rules 列表无效")
	}
	return normalizeAgentRules(rules), guard, nil
}

func (s *NativeService) agentsRulesGet(ctx context.Context) (any, error) {
	raw, err := s.kap.Request(ctx, http.MethodGet, "/config", nil)
	if err != nil {
		return nil, err
	}
	root, err := agentConfigRoot(raw)
	if err != nil {
		return nil, err
	}
	permission, _ := agentPermissionFields(root)
	rules, guard, err := decodeAgentRules(permission)
	if err != nil {
		return nil, err
	}
	if rules == nil {
		rules = []map[string]any{}
	}
	return agentRulesSnapshotJSON{
		Revision:              agentRulesRevision(rules, guard),
		Rules:                 rules,
		DangerousCommandGuard: guard,
	}, nil
}

var agentRuleDecisions = map[string]bool{"allow": true, "ask": true, "deny": true}
var agentRuleScopes = map[string]bool{"user": true, "project": true}

func validateAgentRule(rule map[string]any) error {
	decision, _ := rule["decision"].(string)
	if !agentRuleDecisions[decision] {
		return errors.New("规则 decision 只能是 allow、ask 或 deny")
	}
	scope, _ := rule["scope"].(string)
	if !agentRuleScopes[scope] {
		return errors.New("规则 scope 只能是 user 或 project")
	}
	pattern, _ := rule["pattern"].(string)
	pattern = strings.TrimSpace(pattern)
	if pattern == "" {
		return errors.New("规则 pattern 不能为空")
	}
	if strings.Contains(pattern, "(") {
		if !strings.HasSuffix(pattern, ")") {
			return errors.New("规则 pattern 括号不闭合")
		}
		open := strings.Index(pattern, "(")
		if strings.TrimSpace(pattern[:open]) == "" {
			return errors.New("规则 pattern 括号前必须有工具名")
		}
	}
	return nil
}

func agentRulesSetPayload(input map[string]any) (agentRulesSetRequest, error) {
	request := agentRulesSetRequest{}
	allowed := map[string]bool{"revision": true, "rules": true, "dangerousCommandGuard": true}
	for key := range input {
		if !allowed[key] {
			return request, fmt.Errorf("不接受未知字段 %s", key)
		}
	}
	revision, _ := input["revision"].(string)
	request.Revision = strings.TrimSpace(revision)
	rawRules, ok := input["rules"].([]any)
	if !ok {
		return request, errors.New("rules 需要列表")
	}
	request.Rules = make([]map[string]any, 0, len(rawRules))
	for _, item := range rawRules {
		rule, ok := item.(map[string]any)
		if !ok {
			return request, errors.New("rules 每一项必须是对象")
		}
		if err := validateAgentRule(rule); err != nil {
			return request, err
		}
		request.Rules = append(request.Rules, rule)
	}
	if raw, ok := input["dangerousCommandGuard"]; ok {
		value, isBool := raw.(bool)
		if !isBool {
			return request, errors.New("dangerousCommandGuard 需要布尔值")
		}
		request.HasGuard = true
		request.Guard = value
	}
	return request, nil
}

type agentRulesSetRequest struct {
	Revision string
	Rules    []map[string]any
	HasGuard bool
	Guard    bool
}

func buildAgentRulesPatch(request agentRulesSetRequest, currentPermission json.RawMessage) map[string]json.RawMessage {
	// Preserve the permission section's other fields (matcher tables, tool
	// switches the core added later) so the patch carries only what this call owns.
	updates := map[string]json.RawMessage{"rules": marshalJSONValue(request.Rules)}
	if request.HasGuard {
		updates["dangerous_command_guard"] = marshalJSONValue(request.Guard)
	}
	permission := orderedJSONObjectRaw(preservedKeyOrder(currentPermission, nil), updates)
	return map[string]json.RawMessage{"permission": permission}
}

func orderedJSONObjectRaw(order []preservedField, updates map[string]json.RawMessage) json.RawMessage {
	var out bytes.Buffer
	out.WriteByte('{')
	comma := false
	for _, field := range order {
		if _, updated := updates[field.Key]; updated {
			continue
		}
		if field.Value != nil {
			writeRawJSONField(&out, &comma, field.Key, field.Value)
		}
	}
	for _, key := range []string{"rules", "dangerous_command_guard"} {
		if value, ok := updates[key]; ok && value != nil {
			writeRawJSONField(&out, &comma, key, value)
		}
	}
	out.WriteByte('}')
	return json.RawMessage(out.Bytes())
}

func (s *NativeService) agentsRulesSet(ctx context.Context, input map[string]any) (any, error) {
	request, err := agentRulesSetPayload(input)
	if err != nil {
		return nil, &NativeError{Code: "AGENT_CONFIG_INVALID", Message: err.Error(), Status: http.StatusBadRequest}
	}
	unlock, err := s.acquireProviderModelsLock(ctx)
	if err != nil {
		return nil, err
	}
	defer unlock()

	s.invalidateOfficialConfigCache()
	raw, err := s.kap.Request(ctx, http.MethodGet, "/config", nil)
	if err != nil {
		return nil, err
	}
	root, err := agentConfigRoot(raw)
	if err != nil {
		return nil, err
	}
	permission, _ := agentPermissionFields(root)
	rules, guard, err := decodeAgentRules(permission)
	if err != nil {
		return nil, err
	}
	live := agentRulesRevision(rules, guard)
	if request.Revision == "" || request.Revision != live {
		return nil, agentConfigConflict()
	}

	patch := buildAgentRulesPatch(request, permission)
	if _, err := s.kap.Request(ctx, http.MethodPost, "/config", patch); err != nil {
		return nil, err
	}
	s.invalidateOfficialConfigCache()

	after, err := s.kap.Request(ctx, http.MethodGet, "/config", nil)
	if err != nil {
		return nil, fmt.Errorf("已提交，无法读回核对：%w", err)
	}
	afterRoot, err := agentConfigRoot(after)
	if err != nil {
		return nil, fmt.Errorf("已提交，无法读回核对：%w", err)
	}
	afterPermission, _ := agentPermissionFields(afterRoot)
	afterRules, afterGuard, err := decodeAgentRules(afterPermission)
	if err != nil {
		return nil, fmt.Errorf("已提交，无法读回核对：%w", err)
	}
	if afterRules == nil {
		afterRules = []map[string]any{}
	}
	expectedGuard := guard
	if request.HasGuard {
		expectedGuard = request.Guard
	}
	matched := agentRulesRevision(afterRules, afterGuard) == agentRulesRevision(request.Rules, expectedGuard)
	if afterGuard != expectedGuard {
		matched = false
	}
	return agentRulesSnapshotJSON{
		Revision:              agentRulesRevision(afterRules, afterGuard),
		Rules:                 afterRules,
		DangerousCommandGuard: afterGuard,
		ReadbackMatched:       matched,
	}, nil
}
