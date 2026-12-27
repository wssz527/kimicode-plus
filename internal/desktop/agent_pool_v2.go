package desktop

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
)

const agentPoolVersionV2 = 2

var errAgentPoolOrderRequiresAtomicReorder = errors.New("当前官方配置接口无法在单次提交中安全调整已有模型顺序或向前插入模型，已拒绝写入")

type agentPoolEntryInput struct {
	Entry     agentPoolEntry
	HasEffort bool
}

type agentPoolPatchV2Plan struct {
	PostPatch          map[string]json.RawMessage
	SecondaryPatch     json.RawMessage
	HasSecondaryPatch  bool
	ExpectedEntries    []agentPoolEntry
	ExpectedProviders  []string
	ExpectedFollowMain bool
	ExpectedRule       string
	ExpectedTimeoutMs  int
	ExpectedSteps      int
	NeedsRuntimeTOML   bool
	Reorder            bool
}

func isJSONNull(raw json.RawMessage) bool {
	trimmed := bytes.TrimSpace(raw)
	return len(trimmed) == 0 || bytes.Equal(trimmed, []byte("null"))
}

func nonNilAgentPoolEntries(entries []agentPoolEntry) []agentPoolEntry {
	if entries == nil {
		return []agentPoolEntry{}
	}
	return entries
}

func nonNilStrings(items []string) []string {
	if items == nil {
		return []string{}
	}
	return items
}

func sameStringSlice(a, b []string) bool {
	if len(a) != len(b) {
		return false
	}
	for i := range a {
		if a[i] != b[i] {
			return false
		}
	}
	return true
}

func agentModelEffort(model map[string]any) string {
	if text, ok := model["effort"].(string); ok {
		return strings.TrimSpace(text)
	}
	return ""
}

func agentPoolStateRevision(
	entries []agentPoolEntry,
	providers []string,
	followMain bool,
	rule string,
	defaultModel string,
	timeoutMs, maxStepsPerTurn int,
) string {
	type revisionEntry struct {
		Key    string `json:"key"`
		Desc   string `json:"desc"`
		Effort string `json:"effort,omitempty"`
	}
	normEntries := make([]revisionEntry, len(entries))
	for i, entry := range entries {
		normEntries[i] = revisionEntry{
			Key:    entry.Key,
			Desc:   entry.Desc,
			Effort: entry.Effort,
		}
	}
	stable := map[string]any{
		"poolVersion":     agentPoolVersionV2,
		"entries":         normEntries,
		"providers":       nonNilStrings(providers),
		"followMain":      followMain,
		"rule":            rule,
		"defaultModel":    defaultModel,
		"timeoutMs":       timeoutMs,
		"maxStepsPerTurn": maxStepsPerTurn,
	}
	encoded, err := json.Marshal(stable)
	if err != nil {
		return ""
	}
	sum := sha256.Sum256(encoded)
	return hex.EncodeToString(sum[:])
}

func agentPoolEntryInputsFromInput(raw any, allowEmpty bool, v2 bool) ([]agentPoolEntryInput, error) {
	items, ok := raw.([]any)
	if !ok {
		return nil, errors.New("entries 需要列表")
	}
	if len(items) == 0 {
		if allowEmpty {
			return []agentPoolEntryInput{}, nil
		}
		return nil, errors.New("entries 需要非空列表，清空模型池请传 clearPool: true")
	}
	inputs := make([]agentPoolEntryInput, 0, len(items))
	seen := make(map[string]bool, len(items))
	for _, item := range items {
		object, ok := item.(map[string]any)
		if !ok {
			return nil, errors.New("entries 每一项必须是对象")
		}
		if v2 {
			for k := range object {
				if k != "key" && k != "desc" && k != "effort" {
					return nil, fmt.Errorf("entries 项不接受未知字段 %s", k)
				}
			}
		}
		key, _ := object["key"].(string)
		key = strings.TrimSpace(key)
		if key == "" {
			return nil, errors.New("entries 不允许空 key")
		}
		if seen[key] {
			return nil, fmt.Errorf("entries 中模型 %s 重复", key)
		}
		seen[key] = true

		desc := ""
		if rawDesc, hasDesc := object["desc"]; hasDesc && rawDesc != nil {
			text, isStr := rawDesc.(string)
			if !isStr {
				return nil, errors.New("entries.desc 需要字符串")
			}
			desc = strings.TrimSpace(text)
		}

		effort := ""
		hasEffort := false
		if rawEffort, present := object["effort"]; present && rawEffort != nil {
			text, isStr := rawEffort.(string)
			if !isStr {
				return nil, errors.New("entries.effort 需要字符串")
			}
			effort = strings.TrimSpace(text)
			hasEffort = true
		}

		inputs = append(inputs, agentPoolEntryInput{
			Entry: agentPoolEntry{
				Key:    key,
				Desc:   desc,
				Effort: effort,
			},
			HasEffort: hasEffort,
		})
	}
	return inputs, nil
}

func agentPoolProvidersFromInput(raw any) ([]string, error) {
	items, ok := raw.([]any)
	if !ok {
		return nil, errors.New("providers 需要字符串列表")
	}
	providers := make([]string, 0, len(items))
	seen := make(map[string]bool, len(items))
	for _, item := range items {
		text, isStr := item.(string)
		if !isStr {
			return nil, errors.New("providers 每一项必须是字符串")
		}
		value := strings.TrimSpace(text)
		if value == "" {
			return nil, errors.New("providers 不允许空项")
		}
		if seen[value] {
			return nil, fmt.Errorf("providers 中 %s 重复", value)
		}
		seen[value] = true
		providers = append(providers, value)
	}
	return providers, nil
}

func agentPoolSetPayloadV2(input map[string]any) (agentPoolSetRequest, error) {
	request := agentPoolSetRequest{}
	rawVersion := input["poolVersion"]
	versionVal, err := numberValue(rawVersion)
	if err != nil || versionVal != agentPoolVersionV2 {
		return request, fmt.Errorf("不支持的 poolVersion，仅支持 %d", agentPoolVersionV2)
	}
	request.PoolVersion = agentPoolVersionV2

	if _, hasDefault := input["defaultModel"]; hasDefault {
		return request, errors.New("poolVersion 2 不再接受 defaultModel")
	}
	allowed := map[string]bool{
		"poolVersion": true, "revision": true, "entries": true,
		"providers": true, "followMain": true, "rule": true,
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

	if rawEntries, hasEntries := input["entries"]; hasEntries {
		if rawEntries == nil {
			if !request.ClearPool {
				return request, errors.New("清空显式候选请传 entries: []，清空整个模型池请传 clearPool: true")
			}
		} else {
			entryInputs, parseErr := agentPoolEntryInputsFromInput(rawEntries, true, true)
			if parseErr != nil {
				return request, parseErr
			}
			if request.ClearPool && len(entryInputs) > 0 {
				return request, errors.New("clearPool 与非空 entries 不能同时提交")
			}
			if !request.ClearPool {
				request.EntryInputs = entryInputs
				request.Entries = make([]agentPoolEntry, len(entryInputs))
				for i, item := range entryInputs {
					request.Entries[i] = item.Entry
				}
				request.HasEntries = true
			}
		}
	}

	if rawProviders, hasProviders := input["providers"]; hasProviders {
		providers, parseErr := agentPoolProvidersFromInput(rawProviders)
		if parseErr != nil {
			return request, parseErr
		}
		if request.ClearPool && len(providers) > 0 {
			return request, errors.New("clearPool 与非空 providers 不能同时提交")
		}
		if !request.ClearPool {
			request.Providers = providers
			request.HasProviders = true
		}
	}

	if rawFollow, hasFollow := input["followMain"]; hasFollow {
		val, ok := rawFollow.(bool)
		if !ok {
			return request, errors.New("followMain 需要布尔值")
		}
		if request.ClearPool && val {
			return request, errors.New("clearPool 与 followMain: true 不能同时提交")
		}
		if !request.ClearPool {
			request.FollowMain = val
			request.HasFollowMain = true
		}
	}

	if rawRule, hasRule := input["rule"]; hasRule {
		text, ok := rawRule.(string)
		if !ok {
			return request, errors.New("rule 需要字符串")
		}
		if request.ClearPool && text != "" {
			return request, errors.New("clearPool 与非空 rule 不能同时提交")
		}
		if !request.ClearPool {
			request.Rule = text
			request.HasRule = true
		}
	}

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
	if !request.ClearPool &&
		!request.HasEntries &&
		!request.HasProviders &&
		!request.HasFollowMain &&
		!request.HasRule &&
		!request.HasTimeout &&
		!request.HasMaxStepsPerTurn &&
		!request.ClearTimeout &&
		!request.ClearMaxSteps {
		return request, errors.New("没有需要保存的改动")
	}
	return request, nil
}

func resolveAgentPoolEntriesV2(inputs []agentPoolEntryInput, current []agentPoolEntry) []agentPoolEntry {
	if len(inputs) == 0 {
		return []agentPoolEntry{}
	}
	currentEffort := make(map[string]string, len(current))
	for _, cur := range current {
		currentEffort[cur.Key] = cur.Effort
	}
	out := make([]agentPoolEntry, len(inputs))
	for i, item := range inputs {
		effort := item.Entry.Effort
		if !item.HasEffort {
			effort = currentEffort[item.Entry.Key]
		}
		out[i] = agentPoolEntry{
			Key:    item.Entry.Key,
			Desc:   item.Entry.Desc,
			Effort: effort,
		}
	}
	return out
}

func inheritAgentPoolEntriesEffort(entries []agentPoolEntry, inputs []agentPoolEntryInput, current []agentPoolEntry) []agentPoolEntry {
	if len(entries) == 0 {
		return nil
	}
	currentEffort := make(map[string]string, len(current))
	for _, cur := range current {
		currentEffort[cur.Key] = cur.Effort
	}
	out := make([]agentPoolEntry, len(entries))
	for i, entry := range entries {
		effort := entry.Effort
		hasExplicit := false
		if i < len(inputs) && inputs[i].Entry.Key == entry.Key {
			hasExplicit = inputs[i].HasEffort
		}
		if !hasExplicit && effort == "" {
			effort = currentEffort[entry.Key]
		}
		out[i] = agentPoolEntry{
			Key:    entry.Key,
			Desc:   entry.Desc,
			Effort: effort,
		}
	}
	return out
}

func rawJSONObjectFields(raw json.RawMessage) map[string]json.RawMessage {
	fields := map[string]json.RawMessage{}
	if !isJSONObject(raw) {
		return fields
	}
	for _, field := range preservedKeyOrder(raw, nil) {
		fields[field.Key] = field.Value
	}
	return fields
}

func isAgentModelDescriptionKey(key string) bool {
	return key == "description" || key == "desc" || key == "label" || key == "name"
}

// encodeAgentModelEntry builds the replacement JSON value for one models[key]
// entry. Official 1.8 replaces the entire entry object on write, so any unknown
// extension fields (and effort when retained) must be carried forward intact.
func encodeAgentModelEntry(entry agentPoolEntry, existingRaw json.RawMessage, v2 bool) json.RawMessage {
	var existingFields []preservedField
	hasExistingObject := isJSONObject(existingRaw)
	hasExtra := false
	existingDescKey := ""
	if hasExistingObject {
		existingFields = preservedKeyOrder(existingRaw, nil)
		for _, field := range existingFields {
			if isAgentModelDescriptionKey(field.Key) {
				if existingDescKey == "" || field.Key == "description" {
					existingDescKey = field.Key
				}
				continue
			}
			if field.Key == "effort" {
				continue
			}
			hasExtra = true
		}
	}

	targetDescKey := "description"
	if !v2 && existingDescKey != "" {
		targetDescKey = existingDescKey
	}

	if !hasExtra {
		if entry.Effort == "" {
			if !v2 && hasExistingObject {
				var out bytes.Buffer
				out.WriteByte('{')
				comma := false
				writeRawJSONField(&out, &comma, targetDescKey, marshalJSONValue(entry.Desc))
				out.WriteByte('}')
				return json.RawMessage(out.Bytes())
			}
			return marshalJSONValue(entry.Desc)
		}
		var out bytes.Buffer
		out.WriteByte('{')
		comma := false
		if entry.Desc != "" {
			writeRawJSONField(&out, &comma, targetDescKey, marshalJSONValue(entry.Desc))
		}
		writeRawJSONField(&out, &comma, "effort", marshalJSONValue(entry.Effort))
		out.WriteByte('}')
		return json.RawMessage(out.Bytes())
	}

	var out bytes.Buffer
	out.WriteByte('{')
	comma := false
	wroteDesc := false
	wroteEffort := false
	for _, field := range existingFields {
		if isAgentModelDescriptionKey(field.Key) {
			if !wroteDesc && entry.Desc != "" {
				writeRawJSONField(&out, &comma, targetDescKey, marshalJSONValue(entry.Desc))
				wroteDesc = true
			}
			continue
		}
		if field.Key == "effort" {
			if !wroteEffort && entry.Effort != "" {
				writeRawJSONField(&out, &comma, "effort", marshalJSONValue(entry.Effort))
				wroteEffort = true
			}
			continue
		}
		writeRawJSONField(&out, &comma, field.Key, field.Value)
	}
	if !wroteDesc && entry.Desc != "" {
		writeRawJSONField(&out, &comma, targetDescKey, marshalJSONValue(entry.Desc))
	}
	if !wroteEffort && entry.Effort != "" {
		writeRawJSONField(&out, &comma, "effort", marshalJSONValue(entry.Effort))
	}
	out.WriteByte('}')
	return json.RawMessage(out.Bytes())
}

func hasModernSecondaryModelFields(secondary json.RawMessage) bool {
	if isJSONNull(secondary) || !isJSONObject(secondary) {
		return false
	}
	parsed := decodeAgentSecondaryModel(secondary)
	if len(parsed.Providers) > 0 || parsed.FollowMain || parsed.Rule != "" {
		return true
	}
	for _, rawModel := range rawJSONObjectFields(parsed.Models) {
		if isJSONObject(rawModel) {
			return true
		}
	}
	return false
}

func diskPoolHasModernFields(pool map[string]any) bool {
	if len(pool) == 0 {
		return false
	}
	if rawProviders, ok := pool["providers"]; ok {
		if items, isSlice := rawProviders.([]any); isSlice && len(items) > 0 {
			return true
		}
		if items, isSlice := rawProviders.([]string); isSlice && len(items) > 0 {
			return true
		}
	}
	for _, key := range []string{"follow_main", "followMain"} {
		if follow, ok := pool[key].(bool); ok && follow {
			return true
		}
	}
	if rule, ok := pool["rule"].(string); ok && rule != "" {
		return true
	}
	return false
}

// hasModernSecondaryModelData reports whether rewriting [secondary_model] with
// the legacy string-only TOML writer would destroy modern 1.8 fields or any
// retained structured model entry.
func hasModernSecondaryModelData(secondary json.RawMessage, origDoc map[string]any, retainedEntries []agentPoolEntry) bool {
	if hasModernSecondaryModelFields(secondary) {
		return true
	}
	var diskPool map[string]any
	if pool, ok := origDoc["secondary_model"].(map[string]any); ok {
		diskPool = pool
	} else if pool, ok := origDoc["secondaryModel"].(map[string]any); ok {
		diskPool = pool
	}
	if diskPoolHasModernFields(diskPool) {
		return true
	}
	diskModels, _ := diskPool["models"].(map[string]any)
	liveModels := rawJSONObjectFields(decodeAgentSecondaryModel(secondary).Models)
	for _, entry := range retainedEntries {
		if entry.Effort != "" {
			return true
		}
		if _, structured := diskModels[entry.Key].(map[string]any); structured {
			return true
		}
		if isJSONObject(liveModels[entry.Key]) {
			return true
		}
	}
	return false
}

// canExpressAgentPoolOrderInSinglePost checks whether targetEntries' key order
// can be produced deterministically by a single POST /config patch without a
// destructive clear-then-write window.
//
// In official 1.8 POST /config:
//   - empty target -> models: null
//   - empty current -> fresh ordered object
//   - otherwise, deleted keys are removed with null, retained keys keep their
//     existing relative order, and newly added keys are appended after all
//     retained keys in payload order.
func canExpressAgentPoolOrderInSinglePost(currentEntries, targetEntries []agentPoolEntry) bool {
	if len(targetEntries) == 0 || len(currentEntries) == 0 {
		return true
	}
	targetSet := make(map[string]bool, len(targetEntries))
	for _, entry := range targetEntries {
		targetSet[entry.Key] = true
	}
	currentSet := make(map[string]bool, len(currentEntries))
	retainedOrder := make([]string, 0, len(currentEntries))
	for _, entry := range currentEntries {
		currentSet[entry.Key] = true
		if targetSet[entry.Key] {
			retainedOrder = append(retainedOrder, entry.Key)
		}
	}
	if len(retainedOrder) == 0 {
		// Disjoint replacement: removing every old key with null and inserting
		// all new keys in the same models patch produces the exact target order.
		return true
	}
	retainedIdx := 0
	seenNew := false
	for _, entry := range targetEntries {
		if currentSet[entry.Key] {
			if seenNew {
				return false
			}
			if retainedIdx >= len(retainedOrder) || retainedOrder[retainedIdx] != entry.Key {
				return false
			}
			retainedIdx++
		} else {
			seenNew = true
		}
	}
	return retainedIdx == len(retainedOrder)
}

func buildModelsPatchV2(currentEntries, targetEntries []agentPoolEntry, currentModelsRaw json.RawMessage) (json.RawMessage, bool, error) {
	if len(targetEntries) == 0 {
		if len(currentEntries) == 0 && isJSONNull(currentModelsRaw) {
			return nil, false, nil
		}
		return json.RawMessage("null"), true, nil
	}
	if !canExpressAgentPoolOrderInSinglePost(currentEntries, targetEntries) {
		return nil, false, errAgentPoolOrderRequiresAtomicReorder
	}

	currentByKey := make(map[string]agentPoolEntry, len(currentEntries))
	for _, entry := range currentEntries {
		currentByKey[entry.Key] = entry
	}
	targetByKey := make(map[string]agentPoolEntry, len(targetEntries))
	for _, entry := range targetEntries {
		targetByKey[entry.Key] = entry
	}
	rawModels := rawJSONObjectFields(currentModelsRaw)

	var out bytes.Buffer
	out.WriteByte('{')
	comma := false

	for _, cur := range currentEntries {
		if _, kept := targetByKey[cur.Key]; !kept {
			writeRawJSONField(&out, &comma, cur.Key, json.RawMessage("null"))
		}
	}
	for _, target := range targetEntries {
		cur, existed := currentByKey[target.Key]
		if !existed {
			continue
		}
		if cur.Desc == target.Desc && cur.Effort == target.Effort {
			continue
		}
		writeRawJSONField(&out, &comma, target.Key, encodeAgentModelEntry(target, rawModels[target.Key], true))
	}
	for _, target := range targetEntries {
		if _, existed := currentByKey[target.Key]; existed {
			continue
		}
		writeRawJSONField(&out, &comma, target.Key, encodeAgentModelEntry(target, nil, true))
	}

	if !comma {
		return nil, false, nil
	}
	out.WriteByte('}')
	return json.RawMessage(out.Bytes()), true, nil
}

func buildAgentPoolPatchV2(request agentPoolSetRequest, state agentConfigState) (agentPoolPatchV2Plan, error) {
	plan := agentPoolPatchV2Plan{
		PostPatch:          map[string]json.RawMessage{},
		ExpectedEntries:    nonNilAgentPoolEntries(state.entries),
		ExpectedProviders:  nonNilStrings(state.parsed.Providers),
		ExpectedFollowMain: state.parsed.FollowMain,
		ExpectedRule:       state.parsed.Rule,
		ExpectedTimeoutMs:  state.timeoutMs,
		ExpectedSteps:      state.maxSteps,
	}

	hasExistingSecondary := !isJSONNull(state.secondary)

	if request.ClearPool {
		plan.ExpectedEntries = []agentPoolEntry{}
		plan.ExpectedProviders = []string{}
		plan.ExpectedFollowMain = false
		plan.ExpectedRule = ""
		if hasExistingSecondary {
			plan.SecondaryPatch = json.RawMessage("null")
			plan.HasSecondaryPatch = true
		}
	} else {
		var secBuf bytes.Buffer
		secBuf.WriteByte('{')
		comma := false

		if request.HasEntries {
			targetEntries := resolveAgentPoolEntriesV2(request.EntryInputs, state.entries)
			modelsPatch, changed, err := buildModelsPatchV2(state.entries, targetEntries, state.parsed.Models)
			if errors.Is(err, errAgentPoolOrderRequiresAtomicReorder) {
				plan.Reorder = true
			} else if err != nil {
				return agentPoolPatchV2Plan{}, err
			}
			plan.ExpectedEntries = nonNilAgentPoolEntries(targetEntries)
			if changed {
				writeRawJSONField(&secBuf, &comma, "models", modelsPatch)
			}
		}

		if request.HasProviders {
			targetProviders := nonNilStrings(request.Providers)
			plan.ExpectedProviders = targetProviders
			if !sameStringSlice(state.parsed.Providers, targetProviders) {
				writeRawJSONField(&secBuf, &comma, "providers", marshalJSONValue(targetProviders))
			}
		}

		if request.HasFollowMain {
			plan.ExpectedFollowMain = request.FollowMain
			if state.parsed.FollowMain != request.FollowMain {
				writeRawJSONField(&secBuf, &comma, "follow_main", marshalJSONValue(request.FollowMain))
			}
		}

		if request.HasRule {
			plan.ExpectedRule = request.Rule
			if state.parsed.Rule != request.Rule {
				if request.Rule == "" {
					writeRawJSONField(&secBuf, &comma, "rule", json.RawMessage("null"))
				} else {
					writeRawJSONField(&secBuf, &comma, "rule", marshalJSONValue(request.Rule))
				}
			}
		}

		if comma {
			secBuf.WriteByte('}')
			plan.SecondaryPatch = json.RawMessage(secBuf.Bytes())
			plan.HasSecondaryPatch = true
		}
	}

	if plan.HasSecondaryPatch {
		plan.PostPatch["secondary_model"] = plan.SecondaryPatch
	}

	if request.ClearTimeout {
		plan.ExpectedTimeoutMs = 0
		if state.timeoutField.present {
			plan.NeedsRuntimeTOML = true
		}
	} else if request.HasTimeout {
		plan.ExpectedTimeoutMs = request.TargetTimeoutMs
	}

	if request.ClearMaxSteps {
		plan.ExpectedSteps = 0
		if state.stepsField.present {
			plan.NeedsRuntimeTOML = true
		}
	} else if request.HasMaxStepsPerTurn {
		plan.ExpectedSteps = request.MaxStepsPerTurn
	}

	if !plan.NeedsRuntimeTOML {
		if request.HasTimeout {
			plan.PostPatch["subagent"] = marshalJSONValue(map[string]int{"timeout_ms": request.TargetTimeoutMs})
		}
		if request.HasMaxStepsPerTurn {
			plan.PostPatch["loop_control"] = marshalJSONValue(map[string]int{"max_steps_per_turn": request.MaxStepsPerTurn})
		}
	}

	return plan, nil
}

func sameAgentPoolStateV2(request agentPoolSetRequest, plan agentPoolPatchV2Plan, after agentConfigState) bool {
	if !sameAgentEntries(plan.ExpectedEntries, after.entries) {
		return false
	}
	if !sameStringSlice(plan.ExpectedProviders, after.parsed.Providers) {
		return false
	}
	if plan.ExpectedFollowMain != after.parsed.FollowMain {
		return false
	}
	if plan.ExpectedRule != after.parsed.Rule {
		return false
	}
	if request.ClearPool && after.parsed.DefaultModel != "" {
		return false
	}
	if request.ClearTimeout {
		if after.timeoutField.present || after.timeoutMs != 0 {
			return false
		}
	} else if request.HasTimeout {
		if !after.timeoutField.present || after.timeoutField.value != int64(plan.ExpectedTimeoutMs) || after.timeoutMs != plan.ExpectedTimeoutMs {
			return false
		}
	} else if after.timeoutMs != plan.ExpectedTimeoutMs {
		return false
	}
	if request.ClearMaxSteps {
		if after.stepsField.present || after.maxSteps != 0 {
			return false
		}
	} else if request.HasMaxStepsPerTurn {
		if !after.stepsField.present || after.stepsField.value != int64(plan.ExpectedSteps) || after.maxSteps != plan.ExpectedSteps {
			return false
		}
	} else if after.maxSteps != plan.ExpectedSteps {
		return false
	}
	return true
}

// The watcher may not have observed an external save yet. Check both the
// values and the order on disk before using a byte-level compare-and-swap.
func diskPoolMatchesSnapshot(src []byte, doc map[string]any, state agentConfigState) bool {
	pool, ok := doc["secondary_model"].(map[string]any)
	if alt, exists := doc["secondaryModel"]; exists {
		if ok {
			return false
		}
		pool, _ = alt.(map[string]any)
	}
	disk := decodeAgentSecondaryModel(marshalJSONValue(pool))
	if !sameStringSlice(disk.Providers, state.parsed.Providers) || disk.FollowMain != state.parsed.FollowMain || disk.Rule != state.parsed.Rule || disk.DefaultModel != state.parsed.DefaultModel {
		return false
	}
	models := orderedModelEntries(disk.Models)
	if len(models) != len(state.entries) {
		return false
	}
	values := map[string]agentPoolEntry{}
	for _, e := range models {
		values[e.Key] = e
	}
	for _, e := range state.entries {
		if values[e.Key] != e {
			return false
		}
	}
	if len(models) < 2 {
		return true
	}
	sections, err := parseTOMLSectionBlocks(splitLinesPreserveEmpty(strings.ReplaceAll(string(src), "\r\n", "\n")))
	if err != nil {
		return false
	}
	count := 0
	for _, sec := range sections {
		path := sec.HeaderPath
		if len(path) != 2 || (path[0] != "secondary_model" && path[0] != "secondaryModel") || path[1] != "models" {
			continue
		}
		for _, line := range sec.BodyLines {
			keys, ok := parseTOMLAssignmentKeyPath(line)
			if !ok {
				continue
			}
			if len(keys) != 1 || count >= len(models) || keys[0] != state.entries[count].Key {
				return false
			}
			count++
		}
	}
	return count == len(models)
}
