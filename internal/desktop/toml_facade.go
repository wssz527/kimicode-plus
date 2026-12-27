package desktop

import (
	"os"

	"enhancedkimi/internal/desktop/tomlcfg"
)

type (
	agentPoolEntry    = tomlcfg.AgentPoolEntry
	tomlSectionBlock  = tomlcfg.SectionBlock
	tomlIntFieldOp    = tomlcfg.IntFieldOp
	tomlIntEntry      = tomlcfg.IntEntry
	tomlIntFieldPatch = tomlcfg.IntFieldPatch
)

const (
	tomlIntFieldKeep    = tomlcfg.IntFieldKeep
	tomlIntFieldSet     = tomlcfg.IntFieldSet
	tomlIntFieldRestore = tomlcfg.IntFieldRestore
)

var (
	errConfigTOMLChangedConcurrently = tomlcfg.ErrConfigTOMLChangedConcurrently
	errAtomicSwapUnsupported         = tomlcfg.ErrAtomicSwapUnsupported
)

func openSafeKimiHomeRoot(kimiHome string) (*os.Root, error) {
	return tomlcfg.OpenSafeKimiHomeRoot(kimiHome)
}

func readSafeConfigTOML(root *os.Root) ([]byte, error) {
	return tomlcfg.ReadSafeConfigTOML(root)
}

func writeSafeConfigTOMLAtomicIfUnchanged(root *os.Root, expectedOriginal, data []byte) error {
	return tomlcfg.WriteSafeConfigTOMLAtomicIfUnchanged(root, expectedOriginal, data)
}

func parseTOMLDocument(src string) (map[string]any, error) {
	return tomlcfg.ParseTOMLDocument(src)
}

func rewriteOrderedPool(original []byte, entries []agentPoolEntry, providers []string, followMain bool, rule string, fields []tomlIntFieldPatch) ([]byte, error) {
	return tomlcfg.RewriteOrderedPool(original, entries, providers, followMain, rule, fields)
}

func rewriteAgentPoolConfigTOML(original []byte, clearPool bool, entries []agentPoolEntry, defaultModel string) ([]byte, error) {
	return tomlcfg.RewriteAgentPoolConfigTOML(original, clearPool, entries, defaultModel)
}

func rewriteAgentPoolConfigTOMLWithRuntime(original []byte, clearPool bool, entries []agentPoolEntry, defaultModel string, runtimePatches []tomlIntFieldPatch) ([]byte, error) {
	return tomlcfg.RewriteAgentPoolConfigTOMLWithRuntime(original, clearPool, entries, defaultModel, runtimePatches)
}

func validateRewrittenAgentPoolTOML(normalized string, clearPool bool, entries []agentPoolEntry, defaultModel string) error {
	return tomlcfg.ValidateRewrittenAgentPoolTOML(normalized, clearPool, entries, defaultModel)
}

func validateRewrittenAgentPoolTOMLWithRuntime(normalized string, clearPool bool, entries []agentPoolEntry, defaultModel string, runtimePatches []tomlIntFieldPatch) error {
	return tomlcfg.ValidateRewrittenAgentPoolTOMLWithRuntime(normalized, clearPool, entries, defaultModel, runtimePatches)
}

func readDiskTOMLIntEntriesOrdered(original []byte, doc map[string]any, section string, aliases []string) []tomlIntEntry {
	return tomlcfg.ReadDiskTOMLIntEntriesOrdered(original, doc, section, aliases)
}

func sameManagedTOMLState(a, b []byte, runtimePatches []tomlIntFieldPatch) bool {
	return tomlcfg.SameManagedTOMLState(a, b, runtimePatches)
}

func parseTOMLKeySegment(s string, pos int) (string, int, bool) {
	return tomlcfg.ParseTOMLKeySegment(s, pos)
}

func parseTOMLSectionBlocks(lines []string) ([]tomlSectionBlock, error) {
	return tomlcfg.ParseTOMLSectionBlocks(lines)
}

func splitLinesPreserveEmpty(s string) []string {
	return tomlcfg.SplitLinesPreserveEmpty(s)
}

func parseTOMLAssignmentKeyPath(line string) ([]string, bool) {
	return tomlcfg.ParseTOMLAssignmentKeyPath(line)
}

func formatTOMLString(value string) string {
	return tomlcfg.FormatTOMLString(value)
}

func formatTOMLKey(key string) string {
	return tomlcfg.FormatTOMLKey(key)
}
