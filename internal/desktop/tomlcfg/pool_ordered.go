package tomlcfg

import (
	"bytes"
	"errors"
	"fmt"
	"strings"
)

// RewriteOrderedPool performs a lossless pure-byte rewrite of the v2 ordered
// secondary_model pool (models, providers, follow_main, rule) together with any
// requested integer runtime field patches. It drops obsolete fields
// (default_model/defaultModel/model/force/default_effort/defaultEffort), keeps
// unrelated fields, comments, line endings, and nested tables intact, and
// validates the rewritten TOML before returning.
func RewriteOrderedPool(
	original []byte,
	entries []AgentPoolEntry,
	providers []string,
	followMain bool,
	rule string,
	patches []IntFieldPatch,
) ([]byte, error) {
	if err := validateOrderedPoolEntries(entries); err != nil {
		return nil, err
	}

	lineEnding := "\n"
	if bytes.Contains(original, []byte("\r\n")) {
		lineEnding = "\r\n"
	}
	normalized := strings.ReplaceAll(string(original), "\r\n", "\n")

	origDoc, err := ParseTOMLDocument(normalized)
	if err != nil {
		return nil, fmt.Errorf("原 config.toml 无法无损解析：%w", err)
	}
	if err := validateOriginalOrderedPoolDoc(origDoc); err != nil {
		return nil, err
	}

	sections, err := ParseTOMLSectionBlocks(SplitLinesPreserveEmpty(normalized))
	if err != nil {
		return nil, err
	}

	var kept []SectionBlock
	var preservedSecondaryStmts []string
	var preservedSubSections []SectionBlock
	insertAt := -1

	for _, sec := range sections {
		if len(sec.HeaderPath) == 0 {
			cleanedBody, rootPreserved, hadRootSecondary, stripErr := stripRootOrderedSecondary(sec.BodyLines)
			if stripErr != nil {
				return nil, stripErr
			}
			if hadRootSecondary && insertAt < 0 {
				insertAt = len(kept) + 1
			}
			preservedSecondaryStmts = append(preservedSecondaryStmts, rootPreserved...)
			sec.BodyLines = cleanedBody
			kept = append(kept, sec)
			continue
		}
		if !isOrderedSecondarySection(sec.HeaderPath[0]) {
			kept = append(kept, sec)
			continue
		}
		if insertAt < 0 {
			insertAt = len(kept)
		}
		if len(sec.HeaderPath) == 1 || sec.HeaderPath[1] == "models" {
			var scanner tomlScanState
			scanner.advanceLine(sec.RawHeader)
			if scanner.comment != "" {
				preservedSecondaryStmts = append(preservedSecondaryStmts, scanner.comment)
			}
			managed := false
			for _, line := range sec.BodyLines {
				if scanner.atStatementBoundary() {
					keys, ok := ParseTOMLAssignmentKeyPath(line)
					managed = len(sec.HeaderPath) > 1 || (ok && isManagedOrderedSecondaryKey(keys[0]))
				}
				scanner.advanceLine(line)
				if managed && scanner.comment != "" {
					preservedSecondaryStmts = append(preservedSecondaryStmts, scanner.comment)
				}
			}
		}
		if len(sec.HeaderPath) == 1 {
			if sec.IsArray {
				return nil, fmt.Errorf("无法无损处理表数组节 %s", sec.RawHeader)
			}
			preservedSecondaryStmts = append(preservedSecondaryStmts, extractPreservedSectionStatements(sec.BodyLines, isManagedOrderedSecondaryKey)...)
			continue
		}
		if sec.HeaderPath[1] == "models" {
			if sec.IsArray && len(sec.HeaderPath) == 2 {
				return nil, fmt.Errorf("无法无损处理表数组节 %s", sec.RawHeader)
			}
			continue
		}
		if isManagedOrderedSecondaryKey(sec.HeaderPath[1]) {
			return nil, fmt.Errorf("无法无损处理受管字段嵌套表 %s", sec.RawHeader)
		}
		preservedSec, rewriteErr := rewriteSecondaryAliasHeader(sec)
		if rewriteErr != nil {
			return nil, rewriteErr
		}
		preservedSubSections = append(preservedSubSections, preservedSec)
	}

	newBlocks := buildOrderedSecondaryModelTOMLBlocks(
		preservedSecondaryStmts,
		entries,
		providers,
		followMain,
		rule,
		preservedSubSections,
	)
	result := joinSectionBlocks(kept, insertAt, newBlocks)

	for _, patch := range patches {
		if patch.Op == IntFieldKeep {
			continue
		}
		next, patchErr := applyTOMLIntFieldPatch(result, patch)
		if patchErr != nil {
			return nil, patchErr
		}
		result = next
	}

	if err := validateRewrittenOrderedPool(result, entries, providers, followMain, rule, patches); err != nil {
		return nil, err
	}
	if lineEnding == "\r\n" {
		result = strings.ReplaceAll(result, "\n", "\r\n")
	}
	return []byte(result), nil
}

func isOrderedSecondarySection(name string) bool {
	return name == "secondary_model" || name == "secondaryModel"
}

func isManagedOrderedSecondaryKey(key string) bool {
	switch key {
	case "default_model", "defaultModel",
		"model",
		"models",
		"force",
		"default_effort", "defaultEffort",
		"follow_main", "followMain",
		"providers",
		"rule":
		return true
	default:
		return false
	}
}

func validateOrderedPoolEntries(entries []AgentPoolEntry) error {
	seen := make(map[string]struct{}, len(entries))
	for _, entry := range entries {
		if strings.TrimSpace(entry.Key) == "" {
			return errors.New("模型候选 key 不能为空")
		}
		if _, dup := seen[entry.Key]; dup {
			return fmt.Errorf("模型候选存在重复 key %q", entry.Key)
		}
		seen[entry.Key] = struct{}{}
	}
	return nil
}

func validateOriginalOrderedPoolDoc(doc map[string]any) error {
	for _, secName := range []string{"secondary_model", "secondaryModel"} {
		secVal, exists := doc[secName]
		if !exists {
			continue
		}
		secMap, ok := secVal.(map[string]any)
		if !ok {
			return fmt.Errorf("无法无损处理非表结构的 %s 配置", secName)
		}
		if modelsVal, hasModels := secMap["models"]; hasModels {
			models, ok := modelsVal.(map[string]any)
			for _, model := range models {
				switch x := model.(type) {
				case string:
				case map[string]any:
					for key, val := range x {
						if _, valid := val.(string); !valid || (key != "description" && key != "effort") {
							return errors.New("候选含有无法保留的扩展字段，已取消重排")
						}
					}
				default:
					return errors.New("候选格式无法识别，已取消重排")
				}
			}
			if !ok {
				return fmt.Errorf("无法无损处理非表结构的 %s.models 配置", secName)
			}
		}
		for key, val := range secMap {
			if key == "models" || !isManagedOrderedSecondaryKey(key) {
				continue
			}
			if _, isTable := val.(map[string]any); isTable {
				return fmt.Errorf("无法无损处理表结构的受管字段 %s.%s", secName, key)
			}
			if _, isTableArr := val.([]map[string]any); isTableArr {
				return fmt.Errorf("无法无损处理表数组结构的受管字段 %s.%s", secName, key)
			}
			if arr, isAnyArr := val.([]any); isAnyArr {
				for _, item := range arr {
					if _, isTable := item.(map[string]any); isTable {
						return fmt.Errorf("无法无损处理表数组结构的受管字段 %s.%s", secName, key)
					}
				}
			}
		}
	}
	return nil
}

func stripRootOrderedSecondary(lines []string) (kept []string, preserved []string, hadRoot bool, err error) {
	kept, preservedPrimary, hadPrimary, err := stripRootSectionFields(lines, "secondary_model", isManagedOrderedSecondaryKey)
	if err != nil {
		return nil, nil, false, err
	}
	kept, preservedAlias, hadAlias, err := stripRootSectionFields(kept, "secondaryModel", isManagedOrderedSecondaryKey)
	if err != nil {
		return nil, nil, false, err
	}
	preserved = append(preservedPrimary, preservedAlias...)
	return kept, preserved, hadPrimary || hadAlias, nil
}

func rewriteSecondaryAliasHeader(sec SectionBlock) (SectionBlock, error) {
	if len(sec.HeaderPath) == 0 || sec.HeaderPath[0] != "secondaryModel" {
		return sec, nil
	}
	line := sec.RawHeader
	pos := 0
	for pos < len(line) && (line[pos] == ' ' || line[pos] == '\t') {
		pos++
	}
	if sec.IsArray {
		if !strings.HasPrefix(line[pos:], "[[") {
			return SectionBlock{}, fmt.Errorf("无法无损重写节头：%s", line)
		}
		pos += 2
	} else {
		if pos >= len(line) || line[pos] != '[' {
			return SectionBlock{}, fmt.Errorf("无法无损重写节头：%s", line)
		}
		pos++
	}
	for pos < len(line) && (line[pos] == ' ' || line[pos] == '\t') {
		pos++
	}
	segStart := pos
	seg, segEnd, ok := ParseTOMLKeySegment(line, segStart)
	if !ok || seg != "secondaryModel" {
		return SectionBlock{}, fmt.Errorf("无法无损重写节头：%s", line)
	}
	updatedPath := append([]string(nil), sec.HeaderPath...)
	updatedPath[0] = "secondary_model"
	sec.HeaderPath = updatedPath
	sec.RawHeader = line[:segStart] + "secondary_model" + line[segEnd:]
	return sec, nil
}

func buildOrderedSecondaryModelTOMLBlocks(
	preservedStmts []string,
	entries []AgentPoolEntry,
	providers []string,
	followMain bool,
	rule string,
	preservedSubSections []SectionBlock,
) []SectionBlock {
	hasAssign := hasPreservedTOMLAssignment(preservedStmts)
	hasManagedHeader := followMain || len(providers) > 0 || rule != ""
	comments := preservedTOMLCommentLines(preservedStmts)

	var blocks []SectionBlock
	if hasAssign || hasManagedHeader || (len(comments) > 0 && len(entries) > 0) {
		body := make([]string, 0, len(preservedStmts)+4)
		for _, stmt := range preservedStmts {
			body = append(body, strings.Split(stmt, "\n")...)
		}
		if followMain {
			body = append(body, "follow_main = true")
		}
		if len(providers) > 0 {
			body = append(body, fmt.Sprintf("providers = %s", formatTOMLStringArray(providers)))
		}
		if rule != "" {
			body = append(body, fmt.Sprintf("rule = %s", FormatTOMLString(rule)))
		}
		body = append(body, "")
		blocks = append(blocks, SectionBlock{
			HeaderPath: []string{"secondary_model"},
			RawHeader:  "[secondary_model]",
			BodyLines:  body,
		})
	} else if len(comments) > 0 {
		blocks = append(blocks, SectionBlock{
			BodyLines: append(comments, ""),
		})
	}

	if len(entries) > 0 {
		modelBody := make([]string, 0, len(entries)+1)
		for _, entry := range entries {
			modelBody = append(modelBody, fmt.Sprintf("%s = %s", FormatTOMLKey(entry.Key), formatOrderedModelValue(entry)))
		}
		modelBody = append(modelBody, "")
		blocks = append(blocks, SectionBlock{
			HeaderPath: []string{"secondary_model", "models"},
			RawHeader:  "[secondary_model.models]",
			BodyLines:  modelBody,
		})
	}

	blocks = append(blocks, preservedSubSections...)
	if len(blocks) == 0 {
		return nil
	}
	return blocks
}

func formatOrderedModelValue(entry AgentPoolEntry) string {
	if entry.Effort == "" {
		return FormatTOMLString(entry.Desc)
	}
	if entry.Desc == "" {
		return fmt.Sprintf("{ effort = %s }", FormatTOMLString(entry.Effort))
	}
	return fmt.Sprintf("{ description = %s, effort = %s }", FormatTOMLString(entry.Desc), FormatTOMLString(entry.Effort))
}

func formatTOMLStringArray(items []string) string {
	var buf strings.Builder
	buf.WriteByte('[')
	for i, item := range items {
		if i > 0 {
			buf.WriteString(", ")
		}
		buf.WriteString(FormatTOMLString(item))
	}
	buf.WriteByte(']')
	return buf.String()
}

func tomlStringSlice(raw any) ([]string, bool) {
	switch v := raw.(type) {
	case []string:
		return v, true
	case []any:
		out := make([]string, len(v))
		for i, item := range v {
			s, ok := item.(string)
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

func validateRewrittenOrderedPool(
	normalized string,
	entries []AgentPoolEntry,
	providers []string,
	followMain bool,
	rule string,
	patches []IntFieldPatch,
) error {
	doc, err := ParseTOMLDocument(normalized)
	if err != nil {
		return fmt.Errorf("重写后的 config.toml 未通过 TOML 1.0 语法校验，已拒绝写入：%w", err)
	}
	if _, exists := doc["secondaryModel"]; exists {
		return errors.New("重写后的 config.toml 仍残留 secondaryModel 别名表，已拒绝写入")
	}

	needSecondary := len(entries) > 0 || len(providers) > 0 || followMain || rule != ""
	secVal, hasSec := doc["secondary_model"]
	if needSecondary && !hasSec {
		return errors.New("重写后的 config.toml 缺少 secondary_model 节，已拒绝写入")
	}
	if hasSec {
		secMap, ok := secVal.(map[string]any)
		if !ok {
			return errors.New("重写后的 secondary_model 不是有效的表结构，已拒绝写入")
		}
		for _, obsolete := range []string{"default_model", "defaultModel", "model", "force", "default_effort", "defaultEffort", "followMain"} {
			if _, exists := secMap[obsolete]; exists {
				return fmt.Errorf("重写后的 secondary_model 仍残留过时或别名键 %s，已拒绝写入", obsolete)
			}
		}

		if followMain {
			gotFollow, ok := secMap["follow_main"].(bool)
			if !ok || !gotFollow {
				return errors.New("重写后的 secondary_model.follow_main 校验不一致，已拒绝写入")
			}
		} else if _, exists := secMap["follow_main"]; exists {
			return errors.New("follow_main 为 false 时不应写入 secondary_model.follow_main，已拒绝写入")
		}

		if rule != "" {
			gotRule, ok := secMap["rule"].(string)
			if !ok || gotRule != rule {
				return fmt.Errorf("重写后的 secondary_model.rule 校验不一致（%q != %q），已拒绝写入", gotRule, rule)
			}
		} else if _, exists := secMap["rule"]; exists {
			return errors.New("rule 为空时不应写入 secondary_model.rule，已拒绝写入")
		}

		if len(providers) > 0 {
			gotProviders, ok := tomlStringSlice(secMap["providers"])
			if !ok || len(gotProviders) != len(providers) {
				return errors.New("重写后的 secondary_model.providers 校验不一致，已拒绝写入")
			}
			for i, want := range providers {
				if gotProviders[i] != want {
					return errors.New("重写后的 secondary_model.providers 顺序或内容校验不一致，已拒绝写入")
				}
			}
		} else if _, exists := secMap["providers"]; exists {
			return errors.New("providers 为空时不应写入 secondary_model.providers，已拒绝写入")
		}

		if len(entries) == 0 {
			if _, exists := secMap["models"]; exists {
				return errors.New("空模型池重写后不应包含 secondary_model.models，已拒绝写入")
			}
		} else {
			modelsVal, ok := secMap["models"]
			if !ok {
				return errors.New("重写后的 config.toml 缺少 secondary_model.models，已拒绝写入")
			}
			modelsMap, ok := modelsVal.(map[string]any)
			if !ok || len(modelsMap) != len(entries) {
				return errors.New("重写后的模型条目数量校验不一致，已拒绝写入")
			}
			for _, entry := range entries {
				rawVal, exists := modelsMap[entry.Key]
				if !exists {
					return fmt.Errorf("重写后的模型条目 %q 缺失，已拒绝写入", entry.Key)
				}
				if entry.Effort == "" {
					gotDesc, ok := rawVal.(string)
					if !ok || gotDesc != entry.Desc {
						return fmt.Errorf("重写后的模型条目 %q 描述校验不一致，已拒绝写入", entry.Key)
					}
					continue
				}
				entryMap, ok := rawVal.(map[string]any)
				if !ok {
					return fmt.Errorf("重写后的模型条目 %q 应为行内对象，已拒绝写入", entry.Key)
				}
				gotEffort, ok := entryMap["effort"].(string)
				if !ok || gotEffort != entry.Effort {
					return fmt.Errorf("重写后的模型条目 %q 思考档位校验不一致，已拒绝写入", entry.Key)
				}
				if entry.Desc == "" {
					if len(entryMap) != 1 {
						return fmt.Errorf("重写后的仅档位模型条目 %q 包含多余字段，已拒绝写入", entry.Key)
					}
				} else {
					gotDesc, ok := entryMap["description"].(string)
					if !ok || gotDesc != entry.Desc || len(entryMap) != 2 {
						return fmt.Errorf("重写后的模型条目 %q 对象字段校验不一致，已拒绝写入", entry.Key)
					}
				}
			}
		}
	}

	sections, err := ParseTOMLSectionBlocks(SplitLinesPreserveEmpty(normalized))
	if err != nil {
		return fmt.Errorf("重写后的 config.toml 结构校验失败：%w", err)
	}
	var parsedModels []string
	for _, sec := range sections {
		if len(sec.HeaderPath) == 0 {
			var scan tomlScanState
			for _, line := range sec.BodyLines {
				if scan.atStatementBoundary() {
					if path, ok := ParseTOMLAssignmentKeyPath(line); ok && isOrderedSecondarySection(path[0]) {
						return errors.New("重写后的 config.toml 仍残留根级 secondary_model 键，已拒绝写入")
					}
				}
				scan.advanceLine(line)
			}
			continue
		}
		if sec.HeaderPath[0] == "secondaryModel" {
			return errors.New("重写后的 config.toml 仍残留 secondaryModel 节，已拒绝写入")
		}
		if len(sec.HeaderPath) >= 2 && sec.HeaderPath[0] == "secondary_model" && sec.HeaderPath[1] == "models" {
			if len(sec.HeaderPath) != 2 || sec.IsArray {
				return errors.New("重写后的 config.toml 包含意外的 secondary_model.models 子节，已拒绝写入")
			}
			var scan tomlScanState
			for _, line := range sec.BodyLines {
				if scan.atStatementBoundary() {
					if path, ok := ParseTOMLAssignmentKeyPath(line); ok && len(path) == 1 {
						parsedModels = append(parsedModels, path[0])
					}
				}
				scan.advanceLine(line)
			}
		}
	}
	if len(parsedModels) != len(entries) {
		return fmt.Errorf("重写后的模型条目数量校验不一致（%d != %d），已拒绝写入", len(parsedModels), len(entries))
	}
	for i, entry := range entries {
		if parsedModels[i] != entry.Key {
			return errors.New("重写后的模型条目顺序校验不一致，已拒绝写入")
		}
	}

	return validateTOMLRuntimeIntPatches(normalized, doc, patches)
}
