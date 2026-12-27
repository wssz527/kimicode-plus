package desktop

import (
	"encoding/json"
	"errors"
	"fmt"
	"maps"
	"net/http"
	"slices"
	"sort"
	"strings"
)

// ProviderReadbackError reports post-PUT readback failures or mismatches with
// sanitized actual state (never containing credentials or secrets) and without
// attempting a blind rollback.
type ProviderReadbackError struct {
	Native          *NativeError
	ProviderID      string
	ReadbackFailed  bool
	MissingModels   []string
	ExtraModels     []string
	DuplicateModels map[string][]string
	Mismatches      map[string][]string
	ActualProvider  json.RawMessage
	ActualModels    map[string]json.RawMessage
}

func (e *ProviderReadbackError) Error() string {
	if e == nil {
		return ""
	}
	if e.Native != nil && e.Native.Message != "" {
		return e.Native.Message
	}
	return fmt.Sprintf("供应商 %s 保存后回读核验失败", e.ProviderID)
}

func (e *ProviderReadbackError) Unwrap() error {
	if e == nil || e.Native == nil {
		return nil
	}
	return e.Native
}

func newProviderInvalidError(format string, args ...any) error {
	return &NativeError{
		Code:       "PROVIDER_MODEL_INVALID",
		Status:     http.StatusBadRequest,
		NativeCode: 40000,
		Message:    fmt.Sprintf(format, args...),
	}
}

func newProviderConflictError(format string, args ...any) error {
	return &NativeError{
		Code:       "PROVIDER_MODEL_CONFLICT",
		Status:     http.StatusConflict,
		NativeCode: 40900,
		Message:    fmt.Sprintf(format, args...),
	}
}

func newReadbackUnavailableError(providerID string, cause error) error {
	msg := fmt.Sprintf("供应商 %s 的更新已提交，但无法回读核验当前真实状态（未执行回滚）：%v", providerID, cause)
	return &ProviderReadbackError{
		Native: &NativeError{
			Code:       "PROVIDER_MODEL_VERIFY_FAILED",
			Status:     http.StatusBadGateway,
			NativeCode: 50200,
			Message:    msg,
		},
		ProviderID:     providerID,
		ReadbackFailed: true,
	}
}

type officialFormOpeningState struct {
	hasOpening bool
	entries    map[string]*officialFormModelOpening
	knownKeys  map[string]bool
}

func parseOfficialFormOpeningState(raw any) officialFormOpeningState {
	root, ok := raw.(map[string]any)
	if !ok || root == nil {
		return officialFormOpeningState{}
	}
	state := officialFormOpeningState{
		hasOpening: true,
		entries:    parseOfficialFormOpening(raw),
		knownKeys:  make(map[string]bool, len(root)),
	}
	for key := range root {
		if trimmed := strings.TrimSpace(key); trimmed != "" {
			state.knownKeys[trimmed] = true
		}
	}
	return state
}

func (o officialFormOpeningState) hasModel(providerID, storedKey, modelID string) bool {
	if !o.hasOpening {
		return false
	}
	if storedKey != "" && o.knownKeys[storedKey] {
		return true
	}
	if modelID != "" && o.knownKeys[modelID] {
		return true
	}
	if providerID != "" && modelID != "" && o.knownKeys[providerModelKey(providerID, modelID)] {
		return true
	}
	return false
}

func (o officialFormOpeningState) lookupModel(providerID, storedKey, modelID string) *officialFormModelOpening {
	if !o.hasOpening || len(o.entries) == 0 {
		return nil
	}
	if storedKey != "" {
		if entry := o.entries[storedKey]; entry != nil {
			return entry
		}
	}
	if modelID != "" {
		if entry := o.entries[modelID]; entry != nil {
			return entry
		}
	}
	if providerID != "" && modelID != "" {
		if entry := o.entries[providerModelKey(providerID, modelID)]; entry != nil {
			return entry
		}
	}
	return nil
}

type indexedProviderModel struct {
	Key     string
	ModelID string
	Config  modelConfig
}

type providerModelIndex struct {
	providerID string
	byModelID  map[string]indexedProviderModel
	byKey      map[string]indexedProviderModel
	ordered    []indexedProviderModel
}

func indexProviderModels(models map[string]modelConfig, providerID string) (providerModelIndex, error) {
	index := providerModelIndex{
		providerID: providerID,
		byModelID:  map[string]indexedProviderModel{},
		byKey:      map[string]indexedProviderModel{},
	}
	keysByModelID := map[string][]string{}
	sortedKeys := make([]string, 0, len(models))
	for key := range models {
		sortedKeys = append(sortedKeys, key)
	}
	sort.Strings(sortedKeys)

	for _, key := range sortedKeys {
		item := models[key]
		owner, modelID := resolveProviderAndModelID(key, item)
		if owner != providerID {
			continue
		}
		if modelID == "" {
			return providerModelIndex{}, newProviderInvalidError("供应商 %s 存在缺少模型标识的条目 %s，已中止写入", providerID, key)
		}
		keysByModelID[modelID] = append(keysByModelID[modelID], key)
		entry := indexedProviderModel{
			Key:     key,
			ModelID: modelID,
			Config:  item,
		}
		index.byKey[key] = entry
		if _, exists := index.byModelID[modelID]; !exists {
			index.byModelID[modelID] = entry
		}
	}

	duplicateModelIDs := make([]string, 0)
	for modelID, keys := range keysByModelID {
		if len(keys) > 1 {
			duplicateModelIDs = append(duplicateModelIDs, modelID)
		}
	}
	if len(duplicateModelIDs) > 0 {
		sort.Strings(duplicateModelIDs)
		modelID := duplicateModelIDs[0]
		keys := keysByModelID[modelID]
		return providerModelIndex{}, newProviderConflictError(
			"供应商 %s 的模型 %s 存在多个别名条目（%s），无法无歧义覆盖写入",
			providerID, modelID, strings.Join(keys, "、"),
		)
	}

	orderedIDs := make([]string, 0, len(index.byModelID))
	for modelID := range index.byModelID {
		orderedIDs = append(orderedIDs, modelID)
	}
	sort.Strings(orderedIDs)
	index.ordered = make([]indexedProviderModel, 0, len(orderedIDs))
	for _, modelID := range orderedIDs {
		index.ordered = append(index.ordered, index.byModelID[modelID])
	}
	return index, nil
}

func checkCrossProviderKeyCollision(models map[string]modelConfig, providerID, modelID string) error {
	qualified := providerModelKey(providerID, modelID)
	existing, exists := models[qualified]
	if !exists {
		return nil
	}
	owner, _ := resolveProviderAndModelID(qualified, existing)
	if owner != "" && owner != providerID {
		return newProviderConflictError("模型键 %s 当前属于其他供应商 %s，无法覆盖写入", qualified, owner)
	}
	return nil
}

func (idx providerModelIndex) resolveTarget(models map[string]modelConfig, inputKey string) (indexedProviderModel, error) {
	inputKey = strings.TrimSpace(inputKey)
	if inputKey == "" {
		return indexedProviderModel{}, errors.New("缺少模型")
	}
	if entry, ok := idx.byKey[inputKey]; ok {
		return entry, nil
	}
	if existing, present := models[inputKey]; present {
		owner, _ := resolveProviderAndModelID(inputKey, existing)
		if owner != "" && owner != idx.providerID {
			return indexedProviderModel{}, fmt.Errorf("模型 %s 不在供应商 %s 的官方配置里，先保存供应商", inputKey, idx.providerID)
		}
	}
	if entry, ok := idx.byModelID[inputKey]; ok {
		qualified := providerModelKey(idx.providerID, inputKey)
		if other, conflict := idx.byKey[qualified]; conflict && other.Key != entry.Key {
			return indexedProviderModel{}, newProviderConflictError(
				"模型标识 %s 在供应商 %s 中存在歧义（匹配条目 %s 与 %s）",
				inputKey, idx.providerID, entry.Key, other.Key,
			)
		}
		return entry, nil
	}
	if owner, modelID := splitModelKey(inputKey); owner == idx.providerID && modelID != "" {
		if entry, ok := idx.byModelID[modelID]; ok {
			return entry, nil
		}
	}
	return indexedProviderModel{}, fmt.Errorf("模型 %s 不在供应商 %s 的官方配置里，先保存供应商", inputKey, idx.providerID)
}

func (idx providerModelIndex) resolveDefaultModelID(rawDefault string) string {
	defaultModelID := strings.TrimSpace(rawDefault)
	if defaultModelID == "" {
		return ""
	}
	if entry, ok := idx.byKey[defaultModelID]; ok {
		return entry.ModelID
	}
	if owner, modelID := splitModelKey(defaultModelID); owner == idx.providerID && modelID != "" {
		if entry, ok := idx.byKey[defaultModelID]; ok {
			return entry.ModelID
		}
		return modelID
	}
	return defaultModelID
}

type directProviderModelsPlan struct {
	Body           map[string]any
	EditedModelIDs []string
	ExpectedModels map[string]modelConfig
}

func extractExpectedRevision(item map[string]any) (string, error) {
	raw, present := item["expectedRevision"]
	if !present {
		raw, present = item["expected_revision"]
	}
	if !present || raw == nil {
		return "", nil
	}
	text, ok := raw.(string)
	if !ok {
		return "", newProviderInvalidError("expectedRevision 需要字符串")
	}
	return strings.TrimSpace(text), nil
}

func hasThinkingCapability(caps []string) bool {
	return slices.Contains(caps, "thinking")
}

func hasAlwaysThinkingCapability(caps []string) bool {
	return slices.Contains(caps, "always_thinking")
}

func hasAnyThinkingCapability(caps []string) bool {
	return hasThinkingCapability(caps) || hasAlwaysThinkingCapability(caps)
}

func validateModelCombination(modelID string, model modelConfig) error {
	if model.MaxContextSize <= 0 {
		return newProviderInvalidError("模型 %s 的上下文长度需要正整数", modelID)
	}
	if model.MaxOutputSize != nil {
		if *model.MaxOutputSize <= 0 {
			return newProviderInvalidError("模型 %s 的最大输出长度需要正整数", modelID)
		}
		if *model.MaxOutputSize > model.MaxContextSize {
			return newProviderInvalidError("模型 %s 的最大输出长度不能超过上下文长度", modelID)
		}
	}
	if hasThinkingCapability(model.Capabilities) && hasAlwaysThinkingCapability(model.Capabilities) {
		return newProviderInvalidError("模型 %s 不能同时启用 thinking 与 always_thinking", modelID)
	}
	if model.AdaptiveThinking != nil && *model.AdaptiveThinking && !hasThinkingCapability(model.Capabilities) {
		return newProviderInvalidError("模型 %s 的 adaptive_thinking 仅支持可切换思考（thinking）模式", modelID)
	}
	if len(model.SupportEfforts) > 0 && !hasAnyThinkingCapability(model.Capabilities) {
		return newProviderInvalidError("模型 %s 未启用思考能力时不能配置 support_efforts", modelID)
	}
	return nil
}

func validateDirectModelEdit(modelID string, base, next modelConfig, edit ModelEdit) error {
	baseDefault := strings.TrimSpace(base.DefaultEffort)
	nextDefault := strings.TrimSpace(next.DefaultEffort)
	if edit.DefaultEffort != nil && strings.TrimSpace(*edit.DefaultEffort) != baseDefault {
		return newProviderInvalidError("模型 %s 的 default_effort 不支持通过官方接口直接写入或修改", modelID)
	}
	if nextDefault != baseDefault {
		return newProviderInvalidError(
			"模型 %s 当前存在 default_effort (%s)，官方接口不支持直接清空，无法完成该思考/强度变更",
			modelID, baseDefault,
		)
	}
	if edit.OffEffort != nil && strings.TrimSpace(*edit.OffEffort) == "" && strings.TrimSpace(base.OffEffort) != "" {
		return newProviderInvalidError("模型 %s 的 off_effort 仅支持非空写入，无法通过官方接口清空", modelID)
	}
	if edit.Capabilities != nil && hasThinkingCapability(edit.Capabilities) && hasAlwaysThinkingCapability(edit.Capabilities) {
		return newProviderInvalidError("模型 %s 不能同时启用 thinking 与 always_thinking", modelID)
	}
	if edit.AdaptiveThinking != nil && *edit.AdaptiveThinking {
		if edit.Thinking == "always" || edit.Thinking == "none" || !hasThinkingCapability(next.Capabilities) || hasAlwaysThinkingCapability(next.Capabilities) {
			return newProviderInvalidError("模型 %s 的 adaptive_thinking 仅支持可切换思考（thinking）模式", modelID)
		}
	}
	if len(edit.SupportEfforts) > 0 {
		if edit.Thinking == "none" || !hasAnyThinkingCapability(next.Capabilities) {
			return newProviderInvalidError("模型 %s 未启用思考能力时不能配置 support_efforts", modelID)
		}
	}
	if next.MaxContextSize <= 0 {
		return newProviderInvalidError("模型 %s 的上下文长度需要正整数", modelID)
	}
	if edit.OutputChanged || edit.MaxContextSize > 0 {
		if next.MaxOutputSize != nil {
			if *next.MaxOutputSize <= 0 {
				return newProviderInvalidError("模型 %s 的最大输出长度需要正整数", modelID)
			}
			if *next.MaxOutputSize > next.MaxContextSize {
				return newProviderInvalidError("模型 %s 的最大输出长度不能超过上下文长度", modelID)
			}
		}
	}
	if hasAnyThinkingCapability(next.Capabilities) != hasAnyThinkingCapability(base.Capabilities) || edit.Thinking != "" || edit.AdaptiveThinking != nil || edit.SupportEfforts != nil {
		if hasThinkingCapability(next.Capabilities) && hasAlwaysThinkingCapability(next.Capabilities) {
			return newProviderInvalidError("模型 %s 不能同时启用 thinking 与 always_thinking", modelID)
		}
		if next.AdaptiveThinking != nil && *next.AdaptiveThinking && !hasThinkingCapability(next.Capabilities) {
			return newProviderInvalidError("模型 %s 的 adaptive_thinking 仅支持可切换思考（thinking）模式", modelID)
		}
		if len(next.SupportEfforts) > 0 && !hasAnyThinkingCapability(next.Capabilities) {
			return newProviderInvalidError("模型 %s 未启用思考能力时不能配置 support_efforts", modelID)
		}
	}
	return nil
}

func planDirectProviderModelsWrite(
	providerID string,
	before configSnapshot,
	items []any,
	revisionFn func(modelConfig) string,
) (directProviderModelsPlan, error) {
	if len(items) == 0 {
		return directProviderModelsPlan{}, errors.New("请至少选择一个模型")
	}
	provider, ok := before.Providers[providerID]
	if !ok {
		return directProviderModelsPlan{}, fmt.Errorf("供应商 %s 不在官方配置里", providerID)
	}
	index, err := indexProviderModels(before.Models, providerID)
	if err != nil {
		return directProviderModelsPlan{}, err
	}
	for _, entry := range index.ordered {
		if err := checkCrossProviderKeyCollision(before.Models, providerID, entry.ModelID); err != nil {
			return directProviderModelsPlan{}, err
		}
	}

	editedModelIDs := make([]string, 0, len(items))
	edited := make(map[string]modelConfig, len(items))
	for _, raw := range items {
		item, ok := raw.(map[string]any)
		if !ok || item == nil {
			return directProviderModelsPlan{}, errors.New("缺少模型")
		}
		entry, err := index.resolveTarget(before.Models, stringInput(item, "model"))
		if err != nil {
			return directProviderModelsPlan{}, err
		}
		modelID := entry.ModelID
		if _, duplicate := edited[modelID]; duplicate {
			return directProviderModelsPlan{}, fmt.Errorf("模型 %s 重复", modelID)
		}
		expectedRev, err := extractExpectedRevision(item)
		if err != nil {
			return directProviderModelsPlan{}, fmt.Errorf("模型 %s：%w", modelID, err)
		}
		if expectedRev != "" {
			if revisionFn == nil {
				return directProviderModelsPlan{}, newProviderConflictError("模型 %s 无法校验版本修订号", modelID)
			}
			actualRev := strings.TrimSpace(revisionFn(before.Models[entry.Key]))
			if expectedRev != actualRev {
				return directProviderModelsPlan{}, newProviderConflictError("模型 %s 已被其他操作修改，请刷新后重试", modelID)
			}
		}
		edit, err := decodeModelEdit(item["edit"])
		if err != nil {
			return directProviderModelsPlan{}, fmt.Errorf("模型 %s：%w", modelID, err)
		}
		if expected, ok := item["expectedLimits"].(map[string]any); ok {
			if err := checkDialogLimits(modelID, expected, entry.Config, edit); err != nil {
				return directProviderModelsPlan{}, err
			}
		}
		next := mergeModel(entry.Config, edit)
		next.Provider = providerID
		next.Model = modelID
		if err := validateDirectModelEdit(modelID, entry.Config, next, edit); err != nil {
			return directProviderModelsPlan{}, err
		}
		editedModelIDs = append(editedModelIDs, modelID)
		edited[modelID] = next
	}

	wireModels := make([]any, 0, len(index.ordered))
	includedModels := make(map[string]bool, len(index.ordered))
	expectedModels := make(map[string]modelConfig, len(index.ordered))
	for _, entry := range index.ordered {
		model, changed := edited[entry.ModelID]
		if !changed {
			model = entry.Config
			model.Provider = providerID
			model.Model = entry.ModelID
		}
		if err := validateProviderModelProtocol(model); err != nil {
			return directProviderModelsPlan{}, err
		}
		includedModels[entry.ModelID] = true
		expectedModels[entry.ModelID] = model
		wireModels = append(wireModels, modelBody(model))
	}

	providerCopy := provider
	if providerCopy.DefaultModel != "" {
		resolvedDefault := index.resolveDefaultModelID(providerCopy.DefaultModel)
		if resolvedDefault != "" {
			providerCopy.DefaultModel = resolvedDefault
		}
	}
	body := providerBody(providerID, providerCopy, wireModels, includedModels)
	return directProviderModelsPlan{
		Body:           body,
		EditedModelIDs: editedModelIDs,
		ExpectedModels: expectedModels,
	}, nil
}

type officialProviderFormPlan struct {
	Payload         map[string]any
	ExpectedModels  map[string]modelConfig
	DeletedModelIDs []string
	MergedModels    map[string]wireCapabilitySnapshot
}

func validateWireStringSliceField(item map[string]any, modelID, snake, camel string) (bool, error) {
	raw, present := item[snake]
	if !present {
		raw, present = item[camel]
	}
	if !present || raw == nil {
		return present, nil
	}
	switch vals := raw.(type) {
	case []string:
		return true, nil
	case []any:
		for _, elem := range vals {
			if _, ok := elem.(string); !ok {
				return true, newProviderInvalidError("模型 %s 的 %s 需要字符串列表", modelID, snake)
			}
		}
		return true, nil
	default:
		return true, newProviderInvalidError("模型 %s 的 %s 需要字符串列表", modelID, snake)
	}
}

func validateWireStringField(item map[string]any, modelID, snake, camel string) (bool, string, error) {
	raw, present := item[snake]
	if !present {
		raw, present = item[camel]
	}
	if !present || raw == nil {
		return present, "", nil
	}
	text, ok := raw.(string)
	if !ok {
		return true, "", newProviderInvalidError("模型 %s 的 %s 需要字符串", modelID, snake)
	}
	return true, strings.TrimSpace(text), nil
}

func validateWireBoolField(item map[string]any, modelID, snake, camel string) (bool, *bool, error) {
	raw, present := item[snake]
	if !present {
		raw, present = item[camel]
	}
	if !present || raw == nil {
		return present, nil, nil
	}
	flag, ok := raw.(bool)
	if !ok {
		return true, nil, newProviderInvalidError("模型 %s 的 %s 需要布尔值", modelID, snake)
	}
	return true, boolPtr(flag), nil
}

func validateUnwritableModelMapField(item map[string]any, modelID, snake, camel string, stored map[string]string) error {
	raw, present := item[snake]
	if !present {
		raw, present = item[camel]
	}
	if !present || raw == nil {
		return nil
	}
	incoming := map[string]string{}
	switch typed := raw.(type) {
	case map[string]string:
		incoming = typed
	case map[string]any:
		for k, v := range typed {
			if text, ok := v.(string); ok {
				incoming[k] = text
			} else {
				return newProviderInvalidError("模型 %s 的 %s 不支持通过官方接口直接写入", modelID, snake)
			}
		}
	default:
		return newProviderInvalidError("模型 %s 的 %s 不支持通过官方接口直接写入", modelID, snake)
	}
	if len(incoming) == 0 && len(stored) == 0 {
		return nil
	}
	if maps.Equal(incoming, stored) {
		return nil
	}
	return newProviderInvalidError("模型 %s 的 %s 不支持通过官方接口直接写入", modelID, snake)
}

func extractOverridesDisplayName(raw any) (string, bool) {
	switch typed := raw.(type) {
	case map[string]any:
		for _, key := range []string{"displayName", "display_name"} {
			if val, ok := typed[key].(string); ok {
				if trimmed := strings.TrimSpace(val); trimmed != "" {
					return trimmed, true
				}
			}
		}
	case map[string]string:
		for _, key := range []string{"displayName", "display_name"} {
			if trimmed := strings.TrimSpace(typed[key]); trimmed != "" {
				return trimmed, true
			}
		}
	}
	return "", false
}

func effectiveModelDisplayName(model modelConfig) string {
	if model.Extra != nil {
		if name, ok := extractOverridesDisplayName(model.Extra["overrides"]); ok {
			return name
		}
	}
	return strings.TrimSpace(model.DisplayName)
}

func snapshotFromModelConfig(model modelConfig) wireCapabilitySnapshot {
	caps := make([]string, len(model.Capabilities))
	copy(caps, model.Capabilities)
	efforts := make([]string, len(model.SupportEfforts))
	copy(efforts, model.SupportEfforts)
	var contextPtr *int64
	if model.MaxContextSize > 0 {
		v := model.MaxContextSize
		contextPtr = &v
	}
	displayName := effectiveModelDisplayName(model)
	return wireCapabilitySnapshot{
		Capabilities:        caps,
		SupportEfforts:      efforts,
		AdaptiveThinking:    cloneBoolPtr(model.AdaptiveThinking),
		DefaultEffort:       strings.TrimSpace(model.DefaultEffort),
		OffEffort:           strings.TrimSpace(model.OffEffort),
		MaxContextSize:      contextPtr,
		MaxOutputSize:       cloneInt64Ptr(model.MaxOutputSize),
		Protocol:            strings.TrimSpace(model.Protocol),
		DisplayName:         displayName,
		hasContextSize:      contextPtr != nil,
		hasOutputSize:       model.MaxOutputSize != nil,
		hasCapabilities:     len(caps) > 0,
		hasSupportEfforts:   len(efforts) > 0,
		hasAdaptiveThinking: model.AdaptiveThinking != nil,
		hasDefaultEffort:    strings.TrimSpace(model.DefaultEffort) != "",
		hasOffEffort:        strings.TrimSpace(model.OffEffort) != "",
		hasProtocol:         strings.TrimSpace(model.Protocol) != "",
		hasDisplayName:      displayName != "",
	}
}

func openingBaseline(opening *officialFormModelOpening) (wireCapabilitySnapshot, bool) {
	if opening == nil {
		return wireCapabilitySnapshot{}, false
	}
	if opening.Merged != nil {
		return *opening.Merged, true
	}
	return opening.Raw, true
}

func formFieldConflict(modelID, field string) error {
	return newProviderConflictError("模型 %s 的 %s 已在表单打开后被修改，请重新打开表单后保存", modelID, field)
}

func sameWireEfforts(left, right []string) bool {
	return sameStrings(left, right) || sameStrings(uniqueWireEfforts(left), uniqueWireEfforts(right))
}

func mergeOfficialFormExistingModel(
	providerID, modelID string,
	itemMap map[string]any,
	stored modelConfig,
	modelOpening *officialFormModelOpening,
	preserveCatalogImport bool,
) (modelConfig, error) {
	if hasProvider, sentProvider, err := validateWireStringField(itemMap, modelID, "provider", "provider"); err != nil {
		return modelConfig{}, err
	} else if hasProvider && sentProvider != "" && sentProvider != providerID {
		return modelConfig{}, newProviderInvalidError("模型 %s 的供应商标识 %s 与当前供应商 %s 不一致", modelID, sentProvider, providerID)
	}
	if err := validateUnwritableModelMapField(itemMap, modelID, "custom_headers", "customHeaders", stored.CustomHeaders); err != nil {
		return modelConfig{}, err
	}
	if err := validateUnwritableModelMapField(itemMap, modelID, "env", "env", stored.Env); err != nil {
		return modelConfig{}, err
	}
	hasCaps, err := validateWireStringSliceField(itemMap, modelID, "capabilities", "capabilities")
	if err != nil {
		return modelConfig{}, err
	}
	hasEfforts, err := validateWireStringSliceField(itemMap, modelID, "support_efforts", "supportEfforts")
	if err != nil {
		return modelConfig{}, err
	}
	hasAdaptive, sentAdaptive, err := validateWireBoolField(itemMap, modelID, "adaptive_thinking", "adaptiveThinking")
	if err != nil {
		return modelConfig{}, err
	}
	hasDefault, sentDefault, err := validateWireStringField(itemMap, modelID, "default_effort", "defaultEffort")
	if err != nil {
		return modelConfig{}, err
	}
	hasOff, sentOff, err := validateWireStringField(itemMap, modelID, "off_effort", "offEffort")
	if err != nil {
		return modelConfig{}, err
	}
	hasProtocol, sentProtocol, err := validateWireStringField(itemMap, modelID, "protocol", "protocol")
	if err != nil {
		return modelConfig{}, err
	}
	hasDisplayName, sentDisplayName, err := validateWireStringField(itemMap, modelID, "display_name", "displayName")
	if err != nil {
		return modelConfig{}, err
	}

	rawSnap := extractWireCapabilitySnapshot(itemMap)
	baseline, hasBaseline := openingBaseline(modelOpening)

	// 1. Limits (existing 409 conflict & preservation semantics).
	if err := mergeOfficialFormLimits(itemMap, modelID, rawSnap, modelOpening, stored); err != nil {
		return modelConfig{}, err
	}
	contextSize, hasContext := wireFormLimit(itemMap, "max_context_size", "maxContextSize")
	if !hasContext || contextSize == nil || *contextSize <= 0 {
		return modelConfig{}, newProviderInvalidError("模型 %s 的 max_context_size 需要正整数", modelID)
	}
	outputSize, _ := wireFormLimit(itemMap, "max_output_size", "maxOutputSize")
	if outputSize != nil && *outputSize <= 0 {
		return modelConfig{}, newProviderInvalidError("模型 %s 的 max_output_size 需要正整数", modelID)
	}
	if outputSize != nil && *outputSize > *contextSize {
		return modelConfig{}, newProviderInvalidError("模型 %s 的最大输出长度不能超过上下文长度", modelID)
	}

	// 2. Capabilities (3-way merge when opening exists; preserve when omitted or opening missing).
	caps := slices.Clone(stored.Capabilities)
	if hasCaps {
		if hasThinkingCapability(rawSnap.Capabilities) && hasAlwaysThinkingCapability(rawSnap.Capabilities) {
			return modelConfig{}, newProviderInvalidError("模型 %s 不能同时启用 thinking 与 always_thinking", modelID)
		}
		if preserveCatalogImport || modelOpening == nil {
			caps = slices.Clone(stored.Capabilities)
		} else {
			caps = mergeOfficialFormCapabilities(modelOpening, rawSnap, stored.Capabilities)
		}
	}
	if hasThinkingCapability(caps) && hasAlwaysThinkingCapability(caps) {
		return modelConfig{}, newProviderInvalidError("模型 %s 不能同时启用 thinking 与 always_thinking", modelID)
	}

	// 3. Protocol (preserve when omitted, opening missing, or unchanged from opening).
	protocol := strings.TrimSpace(stored.Protocol)
	if hasProtocol && !preserveCatalogImport && modelOpening != nil {
		if !isUnchangedFromOpening(modelOpening, "protocol", rawSnap) {
			if hasBaseline && baseline.hasProtocol && protocol != baseline.Protocol && protocol != sentProtocol {
				return modelConfig{}, formFieldConflict(modelID, "protocol")
			}
			protocol = sentProtocol
		}
	}

	// 4. DisplayName (preserve when omitted, opening missing, or unchanged from opening).
	displayName := effectiveModelDisplayName(stored)
	if hasDisplayName && preserveCatalogImport {
		displayName = sentDisplayName
	} else if hasDisplayName && modelOpening != nil {
		if !isUnchangedFromOpening(modelOpening, "display_name", rawSnap) {
			displayName = sentDisplayName
		}
	}

	// 5. SupportEfforts (preserve when omitted, opening missing, or unchanged from opening).
	efforts := slices.Clone(stored.SupportEfforts)
	effortsChanged := false
	if hasEfforts && !preserveCatalogImport && modelOpening != nil {
		if !isUnchangedFromOpening(modelOpening, "support_efforts", rawSnap) {
			cleaned := uniqueWireEfforts(rawSnap.SupportEfforts)
			if hasBaseline && baseline.hasSupportEfforts && !sameWireEfforts(stored.SupportEfforts, baseline.SupportEfforts) && !sameWireEfforts(stored.SupportEfforts, cleaned) {
				return modelConfig{}, formFieldConflict(modelID, "support_efforts")
			}
			efforts = cleaned
			effortsChanged = true
		}
	}

	// 6. AdaptiveThinking (preserve when omitted, opening missing, or unchanged from opening).
	adaptive := cloneBoolPtr(stored.AdaptiveThinking)
	adaptiveChanged := false
	if hasAdaptive && !preserveCatalogImport && modelOpening != nil {
		if !isUnchangedFromOpening(modelOpening, "adaptive_thinking", rawSnap) {
			if hasBaseline && baseline.hasAdaptiveThinking && !sameOptionalBool(stored.AdaptiveThinking, baseline.AdaptiveThinking) && !sameOptionalBool(stored.AdaptiveThinking, sentAdaptive) {
				return modelConfig{}, formFieldConflict(modelID, "adaptive_thinking")
			}
			adaptive = cloneBoolPtr(sentAdaptive)
			adaptiveChanged = true
		}
	}

	// If the form explicitly turned off thinking without touching adaptive/efforts,
	// reconcile dependent fields (or reject if default_effort blocks clearing).
	thinkingChanged := hasThinkingCapability(caps) != hasThinkingCapability(stored.Capabilities) || hasAlwaysThinkingCapability(caps) != hasAlwaysThinkingCapability(stored.Capabilities)
	if thinkingChanged && !hasAnyThinkingCapability(caps) {
		if effortsChanged && len(efforts) > 0 {
			return modelConfig{}, newProviderInvalidError("模型 %s 未启用思考能力时不能配置 support_efforts", modelID)
		}
		if adaptiveChanged && adaptive != nil && *adaptive {
			return modelConfig{}, newProviderInvalidError("模型 %s 的 adaptive_thinking 仅支持可切换思考（thinking）模式", modelID)
		}
		efforts = nil
		if adaptive != nil && *adaptive {
			adaptive = nil
		}
	} else if thinkingChanged && !hasThinkingCapability(caps) {
		if adaptiveChanged && adaptive != nil && *adaptive {
			return modelConfig{}, newProviderInvalidError("模型 %s 的 adaptive_thinking 仅支持可切换思考（thinking）模式", modelID)
		}
		if adaptive != nil && *adaptive {
			adaptive = nil
		}
	}

	// 7. DefaultEffort (completely unwritable via 1.8 PUT).
	storedDefault := strings.TrimSpace(stored.DefaultEffort)
	if hasDefault && !preserveCatalogImport {
		unchanged := sentDefault == storedDefault || (modelOpening != nil && isUnchangedFromOpening(modelOpening, "default_effort", rawSnap))
		if !unchanged {
			return modelConfig{}, newProviderInvalidError("模型 %s 的 default_effort 不支持通过官方接口直接写入或修改", modelID)
		}
	}
	if storedDefault != "" && (thinkingChanged || effortsChanged) {
		if !hasAnyThinkingCapability(caps) || !slices.Contains(efforts, storedDefault) {
			return modelConfig{}, newProviderInvalidError(
				"模型 %s 当前存在 default_effort (%s)，官方接口不支持直接清空，无法完成该思考/强度变更",
				modelID, storedDefault,
			)
		}
	}

	// 8. OffEffort (only non-empty writable; omitting preserves).
	offEffort := strings.TrimSpace(stored.OffEffort)
	if hasOff && !preserveCatalogImport {
		if modelOpening == nil {
			if sentOff == "" && offEffort != "" {
				return modelConfig{}, newProviderInvalidError("模型 %s 的 off_effort 仅支持非空写入，无法通过官方接口清空", modelID)
			}
		} else if !isUnchangedFromOpening(modelOpening, "off_effort", rawSnap) {
			if sentOff == "" {
				if offEffort != "" {
					return modelConfig{}, newProviderInvalidError("模型 %s 的 off_effort 仅支持非空写入，无法通过官方接口清空", modelID)
				}
			} else {
				if hasBaseline && baseline.hasOffEffort && offEffort != baseline.OffEffort && offEffort != sentOff {
					return modelConfig{}, formFieldConflict(modelID, "off_effort")
				}
				offEffort = sentOff
			}
		}
	}

	result := modelConfig{
		Provider:         providerID,
		Model:            modelID,
		Protocol:         protocol,
		MaxContextSize:   *contextSize,
		MaxOutputSize:    cloneInt64Ptr(outputSize),
		Capabilities:     caps,
		DisplayName:      displayName,
		AdaptiveThinking: adaptive,
		SupportEfforts:   efforts,
		DefaultEffort:    storedDefault,
		OffEffort:        offEffort,
	}
	if thinkingChanged || effortsChanged || adaptiveChanged {
		if err := validateModelCombination(modelID, result); err != nil {
			return modelConfig{}, err
		}
	}
	return result, nil
}

func buildOfficialFormNewModel(providerID, modelID string, itemMap map[string]any) (modelConfig, error) {
	if hasProvider, sentProvider, err := validateWireStringField(itemMap, modelID, "provider", "provider"); err != nil {
		return modelConfig{}, err
	} else if hasProvider && sentProvider != "" && sentProvider != providerID {
		return modelConfig{}, newProviderInvalidError("模型 %s 的供应商标识 %s 与当前供应商 %s 不一致", modelID, sentProvider, providerID)
	}
	if err := validateUnwritableModelMapField(itemMap, modelID, "custom_headers", "customHeaders", nil); err != nil {
		return modelConfig{}, err
	}
	if err := validateUnwritableModelMapField(itemMap, modelID, "env", "env", nil); err != nil {
		return modelConfig{}, err
	}
	if _, err := validateWireStringSliceField(itemMap, modelID, "capabilities", "capabilities"); err != nil {
		return modelConfig{}, err
	}
	if _, err := validateWireStringSliceField(itemMap, modelID, "support_efforts", "supportEfforts"); err != nil {
		return modelConfig{}, err
	}
	_, sentAdaptive, err := validateWireBoolField(itemMap, modelID, "adaptive_thinking", "adaptiveThinking")
	if err != nil {
		return modelConfig{}, err
	}
	_, sentDefault, err := validateWireStringField(itemMap, modelID, "default_effort", "defaultEffort")
	if err != nil {
		return modelConfig{}, err
	}
	if sentDefault != "" {
		return modelConfig{}, newProviderInvalidError("模型 %s 的 default_effort 不支持通过官方接口直接写入", modelID)
	}
	_, sentOff, err := validateWireStringField(itemMap, modelID, "off_effort", "offEffort")
	if err != nil {
		return modelConfig{}, err
	}
	_, sentProtocol, err := validateWireStringField(itemMap, modelID, "protocol", "protocol")
	if err != nil {
		return modelConfig{}, err
	}
	_, sentDisplayName, err := validateWireStringField(itemMap, modelID, "display_name", "displayName")
	if err != nil {
		return modelConfig{}, err
	}

	if hasAnyMapKey(itemMap, "max_context_size", "maxContextSize") {
		if _, valid := wireFormLimit(itemMap, "max_context_size", "maxContextSize"); !valid {
			return modelConfig{}, newProviderInvalidError("模型 %s 的 max_context_size 需要整数", modelID)
		}
	}
	if hasAnyMapKey(itemMap, "max_output_size", "maxOutputSize") {
		if _, valid := wireFormLimit(itemMap, "max_output_size", "maxOutputSize"); !valid {
			return modelConfig{}, newProviderInvalidError("模型 %s 的 max_output_size 需要整数", modelID)
		}
	}
	contextSize, hasContext := wireFormLimit(itemMap, "max_context_size", "maxContextSize")
	if !hasContext || contextSize == nil || *contextSize <= 0 {
		return modelConfig{}, newProviderInvalidError("模型 %s 的 max_context_size 需要正整数", modelID)
	}
	outputSize, _ := wireFormLimit(itemMap, "max_output_size", "maxOutputSize")

	rawSnap := extractWireCapabilitySnapshot(itemMap)
	model := modelConfig{
		Provider:         providerID,
		Model:            modelID,
		Protocol:         sentProtocol,
		MaxContextSize:   *contextSize,
		MaxOutputSize:    cloneInt64Ptr(outputSize),
		Capabilities:     slices.Clone(rawSnap.Capabilities),
		DisplayName:      sentDisplayName,
		AdaptiveThinking: cloneBoolPtr(sentAdaptive),
		SupportEfforts:   uniqueWireEfforts(rawSnap.SupportEfforts),
		OffEffort:        sentOff,
	}
	if err := validateModelCombination(modelID, model); err != nil {
		return modelConfig{}, err
	}
	return model, nil
}

// Versions travel outside the native payload. A rename guards the original
// record, while the destination must still be free under the same write lock.
func checkOfficialFormVersions(providerID string, before configSnapshot, payload map[string]any, raw any) error {
	items, ok := raw.([]any)
	if !ok {
		return newProviderInvalidError("模型版本列表无效")
	}
	index, err := indexProviderModels(before.Models, providerID)
	if err != nil {
		return err
	}
	submitted := map[string]bool{}
	for _, elem := range payload["models"].([]any) {
		row, _ := elem.(map[string]any)
		submitted[strings.TrimSpace(stringInput(row, "model"))] = true
	}
	seen := map[string]bool{}
	for _, elem := range items {
		row, _ := elem.(map[string]any)
		original := strings.TrimSpace(stringInput(row, "originalModelId"))
		target := strings.TrimSpace(stringInput(row, "modelId"))
		revision, err := extractExpectedRevision(row)
		if err != nil || revision == "" || original == "" || target == "" || seen[target] || !submitted[target] {
			return newProviderInvalidError("模型版本与提交的表单不匹配，请重新打开表单。")
		}
		seen[target] = true
		base, exists := index.byModelID[original]
		if !exists || modelRevision(base.Config) != revision {
			return newProviderConflictError("模型 %s 已变更，请重新打开表单后再保存。", original)
		}
		if _, exists := index.byModelID[target]; target != original && exists {
			return newProviderConflictError("模型 %s 已存在，无法覆盖。", target)
		}
	}
	return nil
}

func validateProviderModelProtocol(model modelConfig) error {
	switch model.Protocol {
	case "", "openai", "openai_responses", "anthropic":
		return nil
	default:
		return newProviderInvalidError("模型 %s 的协议不受当前官方接口支持，未保存。", model.Model)
	}
}

func planOfficialProviderFormWrite(
	providerID string,
	before configSnapshot,
	rawPayload map[string]any,
	opening officialFormOpeningState,
	preserveCatalogImport bool,
) (officialProviderFormPlan, error) {
	if rawPayload == nil {
		return officialProviderFormPlan{}, errors.New("缺少供应商表单数据")
	}
	rawModels, ok := rawPayload["models"].([]any)
	if !ok {
		return officialProviderFormPlan{}, errors.New("供应商表单缺少模型列表")
	}
	index, err := indexProviderModels(before.Models, providerID)
	if err != nil {
		return officialProviderFormPlan{}, err
	}

	payload := maps.Clone(rawPayload)
	wireModels := make([]any, 0, len(rawModels))
	expectedModels := make(map[string]modelConfig, len(rawModels))
	mergedModels := make(map[string]wireCapabilitySnapshot, len(rawModels))
	submittedIDs := make(map[string]bool, len(rawModels))

	for _, elem := range rawModels {
		itemMap, ok := elem.(map[string]any)
		if !ok || itemMap == nil {
			return officialProviderFormPlan{}, newProviderInvalidError("供应商表单包含无效的模型条目")
		}
		modelID := strings.TrimSpace(stringInput(itemMap, "model"))
		if modelID == "" {
			return officialProviderFormPlan{}, newProviderInvalidError("供应商表单包含缺少 model 标识的条目")
		}
		if submittedIDs[modelID] {
			return officialProviderFormPlan{}, newProviderInvalidError("模型 %s 在表单中重复", modelID)
		}
		if err := checkCrossProviderKeyCollision(before.Models, providerID, modelID); err != nil {
			return officialProviderFormPlan{}, err
		}
		submittedIDs[modelID] = true

		clonedItem := maps.Clone(itemMap)
		var expected modelConfig
		if storedEntry, hasStored := index.byModelID[modelID]; hasStored {
			var modelOpening *officialFormModelOpening
			if !preserveCatalogImport {
				modelOpening = opening.lookupModel(providerID, storedEntry.Key, modelID)
			}
			expected, err = mergeOfficialFormExistingModel(providerID, modelID, clonedItem, storedEntry.Config, modelOpening, preserveCatalogImport)
			if err != nil {
				return officialProviderFormPlan{}, err
			}
		} else {
			expected, err = buildOfficialFormNewModel(providerID, modelID, clonedItem)
			if err != nil {
				return officialProviderFormPlan{}, err
			}
		}

		expectedModels[modelID] = expected
		mergedModels[modelID] = snapshotFromModelConfig(expected)
		wireModels = append(wireModels, modelBody(expected))
	}

	deletedModelIDs := make([]string, 0)
	for _, entry := range index.ordered {
		if submittedIDs[entry.ModelID] {
			continue
		}
		if err := checkCrossProviderKeyCollision(before.Models, providerID, entry.ModelID); err != nil {
			return officialProviderFormPlan{}, err
		}
		// Keep explicit deletions when the old window knew about the model at
		// opening time. Preserve concurrently added models never seen by the
		// old window (and existing models during catalog imports).
		if preserveCatalogImport || (opening.hasOpening && !opening.hasModel(providerID, entry.Key, entry.ModelID)) {
			preserved := entry.Config
			preserved.Provider = providerID
			preserved.Model = entry.ModelID
			expectedModels[entry.ModelID] = preserved
			mergedModels[entry.ModelID] = snapshotFromModelConfig(preserved)
			wireModels = append(wireModels, modelBody(preserved))
		} else {
			deletedModelIDs = append(deletedModelIDs, entry.ModelID)
		}
	}

	if preserveCatalogImport {
		if storedProvider, hasProvider := before.Providers[providerID]; hasProvider {
			if !hasAnyMapKey(payload, "base_url", "baseUrl") && storedProvider.BaseURL != "" {
				payload["base_url"] = storedProvider.BaseURL
			}
			if !hasAnyMapKey(payload, "default_model", "defaultModel") && storedProvider.DefaultModel != "" {
				defaultModelID := index.resolveDefaultModelID(storedProvider.DefaultModel)
				if _, exists := expectedModels[defaultModelID]; defaultModelID != "" && exists {
					payload["default_model"] = defaultModelID
				}
			}
		}
	}

	for _, model := range expectedModels {
		if err := validateProviderModelProtocol(model); err != nil {
			return officialProviderFormPlan{}, err
		}
	}
	payload["models"] = wireModels
	return officialProviderFormPlan{
		Payload:         payload,
		ExpectedModels:  expectedModels,
		DeletedModelIDs: deletedModelIDs,
		MergedModels:    mergedModels,
	}, nil
}

func modelFieldMismatches(expected, actual modelConfig) []string {
	mismatched := []string{}
	if !sameCapabilitySet(expected.Capabilities, actual.Capabilities) {
		mismatched = append(mismatched, "capabilities")
	}
	if strings.TrimSpace(expected.Protocol) != strings.TrimSpace(actual.Protocol) {
		mismatched = append(mismatched, "protocol")
	}
	if effectiveModelDisplayName(expected) != effectiveModelDisplayName(actual) {
		mismatched = append(mismatched, "display_name")
	}
	if !sameOptionalBool(expected.AdaptiveThinking, actual.AdaptiveThinking) {
		mismatched = append(mismatched, "adaptive_thinking")
	}
	if expected.MaxContextSize != actual.MaxContextSize {
		mismatched = append(mismatched, "max_context_size")
	}
	if !sameOptionalInt(expected.MaxOutputSize, actual.MaxOutputSize) {
		mismatched = append(mismatched, "max_output_size")
	}
	if !sameStrings(expected.SupportEfforts, actual.SupportEfforts) {
		mismatched = append(mismatched, "support_efforts")
	}
	if strings.TrimSpace(expected.DefaultEffort) != strings.TrimSpace(actual.DefaultEffort) {
		mismatched = append(mismatched, "default_effort")
	}
	if strings.TrimSpace(expected.OffEffort) != strings.TrimSpace(actual.OffEffort) {
		mismatched = append(mismatched, "off_effort")
	}
	return mismatched
}

func sanitizeActualProviderState(providerID string, after configSnapshot) (json.RawMessage, map[string]json.RawMessage) {
	var actualProvider json.RawMessage
	if provider, ok := after.Providers[providerID]; ok {
		if encoded, err := json.Marshal(provider); err == nil {
			if visible, err := visibleConfig(encoded); err == nil {
				actualProvider = visible
			}
		}
	}
	actualModels := map[string]json.RawMessage{}
	sortedKeys := make([]string, 0, len(after.Models))
	for key := range after.Models {
		sortedKeys = append(sortedKeys, key)
	}
	sort.Strings(sortedKeys)
	for _, key := range sortedKeys {
		item := after.Models[key]
		owner, _ := resolveProviderAndModelID(key, item)
		if owner != providerID {
			continue
		}
		if encoded, err := json.Marshal(item); err == nil {
			if visible, err := visibleConfig(encoded); err == nil {
				actualModels[key] = visible
			}
		}
	}
	return actualProvider, actualModels
}

func verifyProviderModelsReadback(
	providerID string,
	expected map[string]modelConfig,
	deleted []string,
	after configSnapshot,
) error {
	keysByModelID := map[string][]string{}
	sortedKeys := make([]string, 0, len(after.Models))
	for key := range after.Models {
		sortedKeys = append(sortedKeys, key)
	}
	sort.Strings(sortedKeys)
	for _, key := range sortedKeys {
		item := after.Models[key]
		owner, modelID := resolveProviderAndModelID(key, item)
		if owner != providerID {
			continue
		}
		keysByModelID[modelID] = append(keysByModelID[modelID], key)
	}

	duplicateModels := map[string][]string{}
	for modelID, keys := range keysByModelID {
		if len(keys) > 1 {
			duplicateModels[modelID] = slices.Clone(keys)
		}
	}

	expectedIDs := make([]string, 0, len(expected))
	for modelID := range expected {
		expectedIDs = append(expectedIDs, modelID)
	}
	sort.Strings(expectedIDs)

	missingModels := []string{}
	mismatches := map[string][]string{}
	for _, modelID := range expectedIDs {
		keys := keysByModelID[modelID]
		if len(keys) == 0 {
			missingModels = append(missingModels, modelID)
			continue
		}
		actual := after.Models[keys[0]]
		if fields := modelFieldMismatches(expected[modelID], actual); len(fields) > 0 {
			mismatches[modelID] = fields
		}
	}

	deletedSet := make(map[string]bool, len(deleted))
	for _, modelID := range deleted {
		deletedSet[modelID] = true
	}
	extraModels := []string{}
	for modelID := range keysByModelID {
		if _, ok := expected[modelID]; !ok {
			extraModels = append(extraModels, modelID)
		} else if deletedSet[modelID] {
			extraModels = append(extraModels, modelID)
		}
	}
	sort.Strings(extraModels)

	if len(missingModels) == 0 && len(extraModels) == 0 && len(duplicateModels) == 0 && len(mismatches) == 0 {
		return nil
	}

	parts := []string{}
	if len(missingModels) > 0 {
		parts = append(parts, fmt.Sprintf("缺失模型：%s", strings.Join(missingModels, "、")))
	}
	if len(extraModels) > 0 {
		parts = append(parts, fmt.Sprintf("多余或未删除模型：%s", strings.Join(extraModels, "、")))
	}
	if len(duplicateModels) > 0 {
		dupIDs := make([]string, 0, len(duplicateModels))
		for modelID := range duplicateModels {
			dupIDs = append(dupIDs, modelID)
		}
		sort.Strings(dupIDs)
		dupDescs := make([]string, 0, len(dupIDs))
		for _, modelID := range dupIDs {
			dupDescs = append(dupDescs, fmt.Sprintf("%s(%s)", modelID, strings.Join(duplicateModels[modelID], "/")))
		}
		parts = append(parts, fmt.Sprintf("重复别名：%s", strings.Join(dupDescs, "、")))
	}
	if len(mismatches) > 0 {
		mismatchIDs := make([]string, 0, len(mismatches))
		for modelID := range mismatches {
			mismatchIDs = append(mismatchIDs, modelID)
		}
		sort.Strings(mismatchIDs)
		mismatchDescs := make([]string, 0, len(mismatchIDs))
		for _, modelID := range mismatchIDs {
			mismatchDescs = append(mismatchDescs, fmt.Sprintf("%s(%s)", modelID, strings.Join(mismatches[modelID], "、")))
		}
		parts = append(parts, fmt.Sprintf("字段不一致：%s", strings.Join(mismatchDescs, "；")))
	}

	actualProvider, actualModels := sanitizeActualProviderState(providerID, after)
	actualKeys := make([]string, 0, len(actualModels))
	for key := range actualModels {
		actualKeys = append(actualKeys, key)
	}
	sort.Strings(actualKeys)
	msg := fmt.Sprintf(
		"供应商 %s 保存后回读核验失败（未执行回滚）：%s；当前实际模型：[%s]",
		providerID, strings.Join(parts, "；"), strings.Join(actualKeys, ", "),
	)

	return &ProviderReadbackError{
		Native: &NativeError{
			Code:       "PROVIDER_MODEL_VERIFY_FAILED",
			Status:     http.StatusBadGateway,
			NativeCode: 50200,
			Message:    msg,
		},
		ProviderID:      providerID,
		MissingModels:   missingModels,
		ExtraModels:     extraModels,
		DuplicateModels: duplicateModels,
		Mismatches:      mismatches,
		ActualProvider:  actualProvider,
		ActualModels:    actualModels,
	}
}
