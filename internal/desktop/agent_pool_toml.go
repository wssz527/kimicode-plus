package desktop

import (
	"bytes"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/gofrs/flock"
)

var (
	agentPoolReloadTimeout           = 2500 * time.Millisecond
	agentPoolReloadInterval          = 40 * time.Millisecond
	errConfigTOMLChangedConcurrently = errors.New("官方配置文件在写入前已被并发修改")
	errAtomicSwapUnsupported         = errors.New("filesystem does not support atomic directory entry swap")
	// atomicSwapFn defaults to the OS atomic directory-entry swap primitive and
	// can be overridden in tests to exercise the non-swap fallback path.
	atomicSwapFn = atomicSwapInDir
	// testBeforeAtomicSwapHook is nil in production; tests use it to inject a
	// concurrent third-party write between the pre-check and the atomic swap/rename.
	testBeforeAtomicSwapHook func()
	// testBeforeSwapBackHook is nil in production; tests use it to inject a fourth-
	// party write between the initial swap and the conflict swap-back.
	testBeforeSwapBackHook func()
)

func lockConfigTOMLDir(dirPath string) (*flock.Flock, error) {
	sum := sha256.Sum256([]byte(filepath.Clean(dirPath)))
	lockPath := filepath.Join(os.TempDir(), "ekd-config-toml-"+hex.EncodeToString(sum[:8])+".lock")
	fl := flock.New(lockPath)
	if err := fl.Lock(); err != nil {
		return nil, err
	}
	return fl, nil
}

type tomlSectionBlock struct {
	headerPath []string
	isArray    bool
	rawHeader  string
	bodyLines  []string
}

func openSafeKimiHomeRoot(kimiHome string) (*os.Root, error) {
	cleaned := filepath.Clean(strings.TrimSpace(kimiHome))
	if cleaned == "" || cleaned == "." {
		return nil, errors.New("无法定位 KIMI_CODE_HOME 配置目录")
	}
	info, err := os.Lstat(cleaned)
	if err != nil {
		return nil, fmt.Errorf("无法访问 KIMI_CODE_HOME 目录：%w", err)
	}
	if info.Mode()&os.ModeSymlink != 0 || !info.IsDir() {
		return nil, errors.New("KIMI_CODE_HOME 必须是普通目录，拒绝跟随符号链接")
	}
	root, err := os.OpenRoot(cleaned)
	if err != nil {
		return nil, fmt.Errorf("无法打开 KIMI_CODE_HOME 目录：%w", err)
	}
	return root, nil
}

func readSafeConfigTOML(root *os.Root) ([]byte, error) {
	info, err := root.Lstat("config.toml")
	if err != nil {
		return nil, err
	}
	if info.Mode()&os.ModeSymlink != 0 || !info.Mode().IsRegular() {
		return nil, errors.New("config.toml 必须是普通文件，拒绝跟随符号链接")
	}
	return root.ReadFile("config.toml")
}

func writeSafeConfigTOMLAtomic(root *os.Root, data []byte) error {
	return writeSafeConfigTOMLAtomicChecked(root, nil, false, data)
}

func writeSafeConfigTOMLAtomicIfUnchanged(root *os.Root, expectedOriginal, data []byte) error {
	return writeSafeConfigTOMLAtomicChecked(root, expectedOriginal, true, data)
}

func writeSafeConfigTOMLAtomicLocked(root *os.Root, data []byte) error {
	if info, err := root.Lstat("config.toml"); err == nil {
		if info.Mode()&os.ModeSymlink != 0 || !info.Mode().IsRegular() {
			return errors.New("config.toml 必须是普通文件，拒绝写入符号链接")
		}
	} else if !errors.Is(err, fs.ErrNotExist) {
		return err
	}
	var rnd [8]byte
	_, _ = rand.Read(rnd[:])
	tmpName := ".config.toml.ekd-" + hex.EncodeToString(rnd[:]) + ".tmp"
	f, err := root.OpenFile(tmpName, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o600)
	if err != nil {
		return err
	}
	cleanup := true
	defer func() {
		if cleanup {
			_ = root.Remove(tmpName)
		}
	}()
	if _, err := f.Write(data); err != nil {
		_ = f.Close()
		return err
	}
	if err := f.Sync(); err != nil {
		_ = f.Close()
		return err
	}
	if err := f.Close(); err != nil {
		return err
	}
	if err := root.Rename(tmpName, "config.toml"); err != nil {
		return err
	}
	cleanup = false
	return nil
}

func writeSafeConfigTOMLAtomicChecked(root *os.Root, expectedOriginal []byte, checkUnchanged bool, data []byte) error {
	if fl, lockErr := lockConfigTOMLDir(root.Name()); lockErr == nil {
		defer func() { _ = fl.Unlock() }()
	}
	if !checkUnchanged {
		return writeSafeConfigTOMLAtomicLocked(root, data)
	}
	if info, err := root.Lstat("config.toml"); err == nil {
		if info.Mode()&os.ModeSymlink != 0 || !info.Mode().IsRegular() {
			return errors.New("config.toml 必须是普通文件，拒绝写入符号链接")
		}
	} else if !errors.Is(err, fs.ErrNotExist) {
		return err
	}
	var rnd [8]byte
	_, _ = rand.Read(rnd[:])
	tmpName := ".config.toml.ekd-" + hex.EncodeToString(rnd[:]) + ".tmp"
	f, err := root.OpenFile(tmpName, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o600)
	if err != nil {
		return err
	}
	cleanup := true
	defer func() {
		if cleanup {
			_ = root.Remove(tmpName)
		}
	}()
	if _, err := f.Write(data); err != nil {
		_ = f.Close()
		return err
	}
	if err := f.Sync(); err != nil {
		_ = f.Close()
		return err
	}
	if err := f.Close(); err != nil {
		return err
	}
	tmpInfo, tmpStatErr := root.Lstat(tmpName)
	if tmpStatErr != nil {
		return tmpStatErr
	}

	origInfo, lstatErr := root.Lstat("config.toml")
	if lstatErr != nil {
		return errConfigTOMLChangedConcurrently
	}
	if origInfo.Mode()&os.ModeSymlink != 0 || !origInfo.Mode().IsRegular() {
		return errors.New("config.toml 必须是普通文件，拒绝写入符号链接")
	}
	origFile, openErr := root.Open("config.toml")
	if openErr != nil {
		return errConfigTOMLChangedConcurrently
	}
	// Stat the open handle immediately so Windows populates FileIndex/Volume
	// eagerly via GetFileInformationByHandle; root.Lstat populates FileID lazily
	// by path during os.SameFile, which would re-open a concurrently renamed file.
	origFileInfo, origStatErr := origFile.Stat()
	if origStatErr != nil || !origFileInfo.Mode().IsRegular() {
		_ = origFile.Close()
		return errConfigTOMLChangedConcurrently
	}
	current, readErr := io.ReadAll(origFile)
	if readErr != nil || !bytes.Equal(current, expectedOriginal) {
		_ = origFile.Close()
		return errConfigTOMLChangedConcurrently
	}

	if hook := testBeforeAtomicSwapHook; hook != nil {
		hook()
	}

	// Atomically swap tmpName <-> config.toml so whatever exact file occupied
	// config.toml at the instant of the kernel rename lands intact in tmpName.
	// If a third party modified or replaced config.toml between the pre-check
	// and the swap, swapping tmpName right back restores their exact write.
	swapErr := atomicSwapFn(root.Name(), tmpName, "config.toml")
	if swapErr == nil {
		_ = origFile.Close()
		swInfo, stErr := root.Lstat(tmpName)
		if stErr != nil || swInfo.Mode()&os.ModeSymlink != 0 || !swInfo.Mode().IsRegular() {
			_ = atomicSwapFn(root.Name(), tmpName, "config.toml")
			return errors.New("config.toml 在写入窗口内变为非普通文件，已拒绝覆盖")
		}
		swappedOut, swReadErr := root.ReadFile(tmpName)
		if swReadErr == nil && bytes.Equal(swappedOut, expectedOriginal) {
			return nil
		}
		if hook := testBeforeSwapBackHook; hook != nil {
			hook()
		}
		// Concurrent modification detected: swap the third-party version back immediately.
		if backErr := atomicSwapFn(root.Name(), tmpName, "config.toml"); backErr == nil {
			reclaimedInfo, infoErr := root.Lstat(tmpName)
			reclaimed, rErr := root.ReadFile(tmpName)
			sameTemp := infoErr == nil && os.SameFile(tmpInfo, reclaimedInfo) && rErr == nil && bytes.Equal(reclaimed, data)
			if !sameTemp {
				// A fourth writer superseded our temporary write (either modifying it in place
				// or atomically replacing it with a new inode); put that newer file back.
				_ = atomicSwapFn(root.Name(), tmpName, "config.toml")
			}
		} else {
			cleanup = false
		}
		return errConfigTOMLChangedConcurrently
	}
	if !errors.Is(swapErr, errAtomicSwapUnsupported) {
		_ = origFile.Close()
		return swapErr
	}

	// Fallback for platforms/filesystems without atomic directory-entry swap:
	// re-verify the directory entry still points to the same inode right before
	// Rename, then re-read the opened inode to catch and restore in-place appends
	// without re-acquiring flock.
	if afterInfo, stErr := root.Lstat("config.toml"); stErr != nil || afterInfo.Mode()&os.ModeSymlink != 0 || !afterInfo.Mode().IsRegular() || !os.SameFile(origFileInfo, afterInfo) {
		_ = origFile.Close()
		return errConfigTOMLChangedConcurrently
	}
	if err := root.Rename(tmpName, "config.toml"); err != nil {
		_ = origFile.Close()
		return err
	}
	cleanup = false
	_, seekErr := origFile.Seek(0, io.SeekStart)
	var replacedBytes []byte
	var rereadErr error
	if seekErr == nil {
		replacedBytes, rereadErr = io.ReadAll(origFile)
	}
	_ = origFile.Close()
	if seekErr == nil && rereadErr == nil && !bytes.Equal(replacedBytes, expectedOriginal) {
		if live, lErr := readSafeConfigTOML(root); lErr == nil && bytes.Equal(live, data) {
			_ = writeSafeConfigTOMLAtomicLocked(root, replacedBytes)
		}
		return errConfigTOMLChangedConcurrently
	}
	return nil
}

type tomlIntFieldOp uint8

const (
	tomlIntFieldKeep tomlIntFieldOp = iota
	tomlIntFieldSet
	tomlIntFieldRestore
)

type tomlIntEntry struct {
	Key   string
	Value int64
}

type tomlIntFieldPatch struct {
	Section          string
	Canonical        string
	Aliases          []string
	Op               tomlIntFieldOp
	Value            int64
	KeepEmptySection bool
	RestoreEntries   []tomlIntEntry
}

func (p tomlIntFieldPatch) matchesKey(key string) bool {
	if key == p.Canonical {
		return true
	}
	for _, alias := range p.Aliases {
		if key == alias {
			return true
		}
	}
	return false
}

// rewriteAgentPoolConfigTOML performs a lossless replacement of managed pool fields
// (default_model/defaultModel/model/models and [secondary_model.models]) inside Kimi
// Code's config.toml, keeping all comments, unrelated sections, root-level dotted or
// inline non-pool secondary_model fields, and non-pool subsections intact.
func rewriteAgentPoolConfigTOML(original []byte, clearPool bool, entries []agentPoolEntry, defaultModel string) ([]byte, error) {
	return rewriteAgentPoolConfigTOMLWithRuntime(original, clearPool, entries, defaultModel, nil)
}

// rewriteAgentPoolConfigTOMLWithRuntime atomically updates [secondary_model] together
// with any requested integer runtime fields (such as subagent.timeout_ms and
// loop_control.max_steps_per_turn) in a single TOML rewrite validated by a full
// TOML 1.0 parser before returning.
func rewriteAgentPoolConfigTOMLWithRuntime(
	original []byte,
	clearPool bool,
	entries []agentPoolEntry,
	defaultModel string,
	runtimePatches []tomlIntFieldPatch,
) ([]byte, error) {
	lineEnding := "\n"
	if bytes.Contains(original, []byte("\r\n")) {
		lineEnding = "\r\n"
	}
	normalized := strings.ReplaceAll(string(original), "\r\n", "\n")
	rawLines := splitLinesPreserveEmpty(normalized)

	sections, err := parseTOMLSectionBlocks(rawLines)
	if err != nil {
		return nil, err
	}

	var kept []tomlSectionBlock
	var preservedSecondaryStmts []string
	var preservedSubSections []tomlSectionBlock
	insertAt := -1

	for _, sec := range sections {
		if len(sec.headerPath) == 0 {
			cleanedBody, rootPreserved, hadRootSecondary, stripErr := stripRootSecondaryModel(sec.bodyLines)
			if stripErr != nil {
				return nil, stripErr
			}
			if hadRootSecondary && insertAt < 0 {
				insertAt = len(kept) + 1
			}
			preservedSecondaryStmts = append(preservedSecondaryStmts, rootPreserved...)
			sec.bodyLines = cleanedBody
			kept = append(kept, sec)
			continue
		}
		if sec.headerPath[0] != "secondary_model" {
			kept = append(kept, sec)
			continue
		}
		if insertAt < 0 {
			insertAt = len(kept)
		}
		if len(sec.headerPath) == 1 && !sec.isArray {
			preservedSecondaryStmts = append(preservedSecondaryStmts, extractPreservedSecondaryStatements(sec.bodyLines)...)
			continue
		}
		if len(sec.headerPath) >= 2 && sec.headerPath[1] == "models" {
			continue
		}
		preservedSubSections = append(preservedSubSections, sec)
	}

	var outLines []string
	appendBlock := func(block tomlSectionBlock) {
		if block.rawHeader != "" {
			outLines = append(outLines, block.rawHeader)
		}
		outLines = append(outLines, block.bodyLines...)
	}

	newBlocks := buildSecondaryModelTOMLBlocks(clearPool, preservedSecondaryStmts, entries, defaultModel, preservedSubSections)
	if insertAt < 0 || insertAt > len(kept) {
		insertAt = len(kept)
	}

	for i, block := range kept {
		if i == insertAt && len(newBlocks) > 0 {
			ensureBlankSeparator(&outLines)
			for _, nb := range newBlocks {
				appendBlock(nb)
			}
		}
		appendBlock(block)
	}
	if insertAt == len(kept) && len(newBlocks) > 0 {
		ensureBlankSeparator(&outLines)
		for _, nb := range newBlocks {
			appendBlock(nb)
		}
	}

	result := strings.Join(outLines, "\n")
	result = strings.TrimRight(result, "\n")
	if result != "" {
		result += "\n"
	}

	for _, patch := range runtimePatches {
		if patch.Op == tomlIntFieldKeep {
			continue
		}
		next, patchErr := applyTOMLIntFieldPatch(result, patch)
		if patchErr != nil {
			return nil, patchErr
		}
		result = next
	}

	if err := validateRewrittenAgentPoolTOMLWithRuntime(result, clearPool, entries, defaultModel, runtimePatches); err != nil {
		return nil, err
	}
	if lineEnding == "\r\n" {
		result = strings.ReplaceAll(result, "\n", "\r\n")
	}
	return []byte(result), nil
}

func applyTOMLIntFieldPatch(normalized string, patch tomlIntFieldPatch) (string, error) {
	sections, err := parseTOMLSectionBlocks(splitLinesPreserveEmpty(normalized))
	if err != nil {
		return "", err
	}

	var kept []tomlSectionBlock
	var preservedStmts []string
	insertAt := -1
	hadSection := false

	for _, sec := range sections {
		if len(sec.headerPath) == 0 {
			cleanedBody, rootPreserved, hadRoot, stripErr := stripRootSectionFields(sec.bodyLines, patch.Section, patch.matchesKey)
			if stripErr != nil {
				return "", stripErr
			}
			if hadRoot {
				hadSection = true
				if insertAt < 0 {
					insertAt = len(kept) + 1
				}
			}
			preservedStmts = append(preservedStmts, rootPreserved...)
			sec.bodyLines = cleanedBody
			kept = append(kept, sec)
			continue
		}
		if len(sec.headerPath) == 1 && !sec.isArray && sec.headerPath[0] == patch.Section {
			hadSection = true
			if insertAt < 0 {
				insertAt = len(kept)
			}
			preservedStmts = append(preservedStmts, extractPreservedSectionStatements(sec.bodyLines, patch.matchesKey)...)
			continue
		}
		kept = append(kept, sec)
	}

	if !hadSection && patch.Op == tomlIntFieldRestore && len(patch.RestoreEntries) == 0 && !patch.KeepEmptySection {
		return normalized, nil
	}

	var newBlocks []tomlSectionBlock
	switch patch.Op {
	case tomlIntFieldSet:
		body := make([]string, 0, len(preservedStmts)+2)
		for _, stmt := range preservedStmts {
			body = append(body, strings.Split(stmt, "\n")...)
		}
		body = append(body, fmt.Sprintf("%s = %d", patch.Canonical, patch.Value))
		body = append(body, "")
		newBlocks = append(newBlocks, tomlSectionBlock{
			headerPath: []string{patch.Section},
			rawHeader:  "[" + patch.Section + "]",
			bodyLines:  body,
		})
	case tomlIntFieldRestore:
		if hasPreservedTOMLAssignment(preservedStmts) || len(patch.RestoreEntries) > 0 || patch.KeepEmptySection {
			body := make([]string, 0, len(preservedStmts)+len(patch.RestoreEntries)+1)
			for _, stmt := range preservedStmts {
				body = append(body, strings.Split(stmt, "\n")...)
			}
			for _, entry := range patch.RestoreEntries {
				body = append(body, fmt.Sprintf("%s = %d", entry.Key, entry.Value))
			}
			body = append(body, "")
			newBlocks = append(newBlocks, tomlSectionBlock{
				headerPath: []string{patch.Section},
				rawHeader:  "[" + patch.Section + "]",
				bodyLines:  body,
			})
		} else if comments := preservedTOMLCommentLines(preservedStmts); len(comments) > 0 {
			newBlocks = append(newBlocks, tomlSectionBlock{
				bodyLines: append(comments, ""),
			})
		}
	}

	var outLines []string
	appendBlock := func(block tomlSectionBlock) {
		if block.rawHeader != "" {
			outLines = append(outLines, block.rawHeader)
		}
		outLines = append(outLines, block.bodyLines...)
	}
	if insertAt < 0 || insertAt > len(kept) {
		insertAt = len(kept)
	}
	for i, block := range kept {
		if i == insertAt && len(newBlocks) > 0 {
			ensureBlankSeparator(&outLines)
			for _, nb := range newBlocks {
				appendBlock(nb)
			}
		}
		appendBlock(block)
	}
	if insertAt == len(kept) && len(newBlocks) > 0 {
		ensureBlankSeparator(&outLines)
		for _, nb := range newBlocks {
			appendBlock(nb)
		}
	}

	result := strings.Join(outLines, "\n")
	result = strings.TrimRight(result, "\n")
	if result != "" {
		result += "\n"
	}
	return result, nil
}

func ensureBlankSeparator(lines *[]string) {
	if len(*lines) == 0 {
		return
	}
	if strings.TrimSpace((*lines)[len(*lines)-1]) != "" {
		*lines = append(*lines, "")
	}
}

func hasPreservedTOMLAssignment(stmts []string) bool {
	for _, stmt := range stmts {
		trimmed := strings.TrimSpace(stmt)
		if trimmed == "" || strings.HasPrefix(trimmed, "#") {
			continue
		}
		return true
	}
	return false
}

func preservedTOMLCommentLines(stmts []string) []string {
	var comments []string
	for _, stmt := range stmts {
		for _, line := range strings.Split(stmt, "\n") {
			if strings.HasPrefix(strings.TrimSpace(line), "#") {
				comments = append(comments, line)
			}
		}
	}
	return comments
}

func buildSecondaryModelTOMLBlocks(
	clearPool bool,
	preservedStmts []string,
	entries []agentPoolEntry,
	defaultModel string,
	preservedSubSections []tomlSectionBlock,
) []tomlSectionBlock {
	if clearPool {
		hasAssign := hasPreservedTOMLAssignment(preservedStmts)
		var blocks []tomlSectionBlock
		if hasAssign {
			body := make([]string, 0, len(preservedStmts)+1)
			for _, stmt := range preservedStmts {
				body = append(body, strings.Split(stmt, "\n")...)
			}
			body = append(body, "")
			blocks = append(blocks, tomlSectionBlock{
				headerPath: []string{"secondary_model"},
				rawHeader:  "[secondary_model]",
				bodyLines:  body,
			})
		} else if comments := preservedTOMLCommentLines(preservedStmts); len(comments) > 0 {
			body := append(comments, "")
			blocks = append(blocks, tomlSectionBlock{
				bodyLines: body,
			})
		}
		blocks = append(blocks, preservedSubSections...)
		if len(blocks) == 0 {
			return nil
		}
		return blocks
	}
	var blocks []tomlSectionBlock
	body := make([]string, 0, len(preservedStmts)+2)
	for _, stmt := range preservedStmts {
		body = append(body, strings.Split(stmt, "\n")...)
	}
	if defaultModel != "" {
		body = append(body, fmt.Sprintf("default_model = %s", formatTOMLString(defaultModel)))
	}
	body = append(body, "")
	blocks = append(blocks, tomlSectionBlock{
		headerPath: []string{"secondary_model"},
		rawHeader:  "[secondary_model]",
		bodyLines:  body,
	})
	if len(entries) > 0 {
		modelBody := make([]string, 0, len(entries)+1)
		for _, entry := range entries {
			desc := entry.Desc
			if desc == "" {
				desc = entry.Key
			}
			modelBody = append(modelBody, fmt.Sprintf("%s = %s", formatTOMLKey(entry.Key), formatTOMLString(desc)))
		}
		modelBody = append(modelBody, "")
		blocks = append(blocks, tomlSectionBlock{
			headerPath: []string{"secondary_model", "models"},
			rawHeader:  "[secondary_model.models]",
			bodyLines:  modelBody,
		})
	}
	blocks = append(blocks, preservedSubSections...)
	return blocks
}

func splitLinesPreserveEmpty(s string) []string {
	if s == "" {
		return nil
	}
	s = strings.TrimSuffix(s, "\n")
	return strings.Split(s, "\n")
}

type tomlScanState struct {
	inMultilineBasic   bool
	inMultilineLiteral bool
	bracketDepth       int
	braceDepth         int
	syntaxErr          error
}

func (st *tomlScanState) atStatementBoundary() bool {
	return !st.inMultilineBasic && !st.inMultilineLiteral && st.bracketDepth == 0 && st.braceDepth == 0
}

func (st *tomlScanState) advanceLine(line string) {
	if st.syntaxErr != nil {
		return
	}
	i := 0
	n := len(line)
	for i < n {
		if st.inMultilineBasic {
			if line[i] == '\\' {
				if i+1 < n {
					i += 2
				} else {
					i++
				}
				continue
			}
			if line[i] == '"' {
				count := 0
				for i+count < n && line[i+count] == '"' {
					count++
				}
				if count < 3 {
					i += count
					continue
				}
				if count <= 5 {
					st.inMultilineBasic = false
					i += count
					continue
				}
				st.syntaxErr = fmt.Errorf("多行基本字符串包含非法连续引号（%d 个）", count)
				return
			}
			i++
			continue
		}
		if st.inMultilineLiteral {
			if line[i] == '\'' {
				count := 0
				for i+count < n && line[i+count] == '\'' {
					count++
				}
				if count < 3 {
					i += count
					continue
				}
				if count <= 5 {
					st.inMultilineLiteral = false
					i += count
					continue
				}
				st.syntaxErr = fmt.Errorf("多行字面字符串包含非法连续引号（%d 个）", count)
				return
			}
			i++
			continue
		}
		ch := line[i]
		if ch == '#' {
			return
		}
		if strings.HasPrefix(line[i:], `"""`) {
			st.inMultilineBasic = true
			i += 3
			continue
		}
		if strings.HasPrefix(line[i:], `'''`) {
			st.inMultilineLiteral = true
			i += 3
			continue
		}
		if ch == '"' {
			i++
			closed := false
			for i < n {
				if line[i] == '\\' {
					if i+1 < n {
						i += 2
						continue
					}
					break
				}
				if line[i] == '"' {
					i++
					closed = true
					break
				}
				i++
			}
			if !closed {
				st.syntaxErr = errors.New("存在未闭合的基本字符串引号")
				return
			}
			continue
		}
		if ch == '\'' {
			i++
			closed := false
			for i < n {
				if line[i] == '\'' {
					i++
					closed = true
					break
				}
				i++
			}
			if !closed {
				st.syntaxErr = errors.New("存在未闭合的字面字符串引号")
				return
			}
			continue
		}
		switch ch {
		case '[':
			st.bracketDepth++
		case ']':
			if st.bracketDepth == 0 {
				st.syntaxErr = errors.New("存在多余的闭合方括号 ]")
				return
			}
			st.bracketDepth--
		case '{':
			st.braceDepth++
		case '}':
			if st.braceDepth == 0 {
				st.syntaxErr = errors.New("存在多余的闭合花括号 }")
				return
			}
			st.braceDepth--
		}
		i++
	}
}

func parseTOMLSectionBlocks(lines []string) ([]tomlSectionBlock, error) {
	blocks := []tomlSectionBlock{{}}
	var st tomlScanState
	for _, line := range lines {
		if st.atStatementBoundary() {
			if path, isArray, ok := parseTOMLTableHeader(line); ok {
				blocks = append(blocks, tomlSectionBlock{
					headerPath: path,
					isArray:    isArray,
					rawHeader:  line,
				})
				continue
			}
		}
		blocks[len(blocks)-1].bodyLines = append(blocks[len(blocks)-1].bodyLines, line)
		st.advanceLine(line)
		if st.syntaxErr != nil {
			return nil, st.syntaxErr
		}
	}
	if !st.atStatementBoundary() {
		return nil, errors.New("config.toml 存在未闭合的多行字符串或括号结构")
	}
	return blocks, nil
}

func parseTOMLTableHeader(line string) ([]string, bool, bool) {
	trimmed := strings.TrimSpace(line)
	if !strings.HasPrefix(trimmed, "[") {
		return nil, false, false
	}
	isArray := strings.HasPrefix(trimmed, "[[")
	pos := 1
	if isArray {
		pos = 2
	}
	var segments []string
	for {
		for pos < len(trimmed) && (trimmed[pos] == ' ' || trimmed[pos] == '\t') {
			pos++
		}
		if pos >= len(trimmed) {
			return nil, false, false
		}
		seg, nextPos, ok := parseTOMLKeySegment(trimmed, pos)
		if !ok {
			return nil, false, false
		}
		segments = append(segments, seg)
		pos = nextPos
		for pos < len(trimmed) && (trimmed[pos] == ' ' || trimmed[pos] == '\t') {
			pos++
		}
		if pos < len(trimmed) && trimmed[pos] == '.' {
			pos++
			continue
		}
		break
	}
	if isArray {
		if !strings.HasPrefix(trimmed[pos:], "]]") {
			return nil, false, false
		}
		pos += 2
	} else {
		if pos >= len(trimmed) || trimmed[pos] != ']' {
			return nil, false, false
		}
		pos++
	}
	rest := strings.TrimSpace(trimmed[pos:])
	if rest != "" && !strings.HasPrefix(rest, "#") {
		return nil, false, false
	}
	return segments, isArray, len(segments) > 0
}

func parseTOMLKeySegment(s string, pos int) (string, int, bool) {
	if pos >= len(s) {
		return "", pos, false
	}
	switch s[pos] {
	case '"':
		var buf strings.Builder
		pos++
		for pos < len(s) {
			if s[pos] == '\\' {
				if pos+1 >= len(s) {
					return "", pos, false
				}
				next := s[pos+1]
				switch next {
				case '"', '\\':
					buf.WriteByte(next)
					pos += 2
				case 'b':
					buf.WriteByte('\b')
					pos += 2
				case 'f':
					buf.WriteByte('\f')
					pos += 2
				case 'n':
					buf.WriteByte('\n')
					pos += 2
				case 't':
					buf.WriteByte('\t')
					pos += 2
				case 'r':
					buf.WriteByte('\r')
					pos += 2
				case 'u':
					if pos+6 > len(s) {
						return "", pos, false
					}
					cp, err := strconv.ParseUint(s[pos+2:pos+6], 16, 32)
					if err != nil || !utf8.ValidRune(rune(cp)) {
						return "", pos, false
					}
					buf.WriteRune(rune(cp))
					pos += 6
				case 'U':
					if pos+10 > len(s) {
						return "", pos, false
					}
					cp, err := strconv.ParseUint(s[pos+2:pos+10], 16, 32)
					if err != nil || !utf8.ValidRune(rune(cp)) {
						return "", pos, false
					}
					buf.WriteRune(rune(cp))
					pos += 10
				default:
					return "", pos, false
				}
				continue
			}
			if s[pos] == '"' {
				return buf.String(), pos + 1, true
			}
			buf.WriteByte(s[pos])
			pos++
		}
		return "", pos, false
	case '\'':
		start := pos + 1
		end := strings.IndexByte(s[start:], '\'')
		if end < 0 {
			return "", pos, false
		}
		return s[start : start+end], start + end + 1, true
	default:
		start := pos
		for pos < len(s) && isTOMLBareKeyChar(s[pos]) {
			pos++
		}
		if pos == start {
			return "", pos, false
		}
		return s[start:pos], pos, true
	}
}

func isTOMLBareKeyChar(b byte) bool {
	return (b >= 'a' && b <= 'z') || (b >= 'A' && b <= 'Z') || (b >= '0' && b <= '9') || b == '_' || b == '-'
}

func isManagedSecondaryKey(key string) bool {
	switch key {
	case "default_model", "defaultModel", "model", "models":
		return true
	default:
		return false
	}
}

func parseTOMLAssignmentKeyPath(line string) ([]string, bool) {
	segments, _, _, ok := parseTOMLAssignmentKeyPathPos(line)
	return segments, ok
}

func parseTOMLAssignmentKeyPathPos(line string) (segments []string, afterFirstDot int, eqPos int, ok bool) {
	pos := 0
	for pos < len(line) && (line[pos] == ' ' || line[pos] == '\t') {
		pos++
	}
	if pos >= len(line) || line[pos] == '#' {
		return nil, 0, 0, false
	}
	for {
		for pos < len(line) && (line[pos] == ' ' || line[pos] == '\t') {
			pos++
		}
		seg, nextPos, segOK := parseTOMLKeySegment(line, pos)
		if !segOK {
			return nil, 0, 0, false
		}
		segments = append(segments, seg)
		pos = nextPos
		for pos < len(line) && (line[pos] == ' ' || line[pos] == '\t') {
			pos++
		}
		if pos < len(line) && line[pos] == '.' {
			pos++
			for pos < len(line) && (line[pos] == ' ' || line[pos] == '\t') {
				pos++
			}
			if len(segments) == 1 {
				afterFirstDot = pos
			}
			continue
		}
		break
	}
	if pos >= len(line) || line[pos] != '=' {
		return nil, 0, 0, false
	}
	return segments, afterFirstDot, pos, len(segments) > 0
}

func extractPreservedInlineTableEntriesFor(section string, rhs string, dropKey func(string) bool) ([]string, error) {
	trimmed := strings.TrimSpace(rhs)
	if !strings.HasPrefix(trimmed, "{") {
		return nil, fmt.Errorf("无法无损解析根级 %s 赋值，请先检查 config.toml", section)
	}
	var rawEntries []string
	i := 1
	n := len(trimmed)
	braceDepth := 1
	bracketDepth := 0
	entryStart := 1
	closedAt := -1

	for i < n {
		if strings.HasPrefix(trimmed[i:], `"""`) {
			i += 3
			closed := false
			for i < n {
				if trimmed[i] == '\\' {
					if i+1 < n {
						i += 2
					} else {
						i++
					}
					continue
				}
				if trimmed[i] == '"' {
					count := 0
					for i+count < n && trimmed[i+count] == '"' {
						count++
					}
					if count < 3 {
						i += count
						continue
					}
					if count <= 5 {
						i += count
						closed = true
						break
					}
					return nil, fmt.Errorf("根级 %s 内联表包含非法连续引号（%d 个）", section, count)
				}
				i++
			}
			if !closed {
				return nil, fmt.Errorf("根级 %s 内联表包含未闭合的多行基本字符串", section)
			}
			continue
		}
		if strings.HasPrefix(trimmed[i:], `'''`) {
			i += 3
			closed := false
			for i < n {
				if trimmed[i] == '\'' {
					count := 0
					for i+count < n && trimmed[i+count] == '\'' {
						count++
					}
					if count < 3 {
						i += count
						continue
					}
					if count <= 5 {
						i += count
						closed = true
						break
					}
					return nil, fmt.Errorf("根级 %s 内联表包含非法连续单引号（%d 个）", section, count)
				}
				i++
			}
			if !closed {
				return nil, fmt.Errorf("根级 %s 内联表包含未闭合的多行字面字符串", section)
			}
			continue
		}
		ch := trimmed[i]
		if ch == '#' {
			for i < n && trimmed[i] != '\n' {
				i++
			}
			continue
		}
		if ch == '"' {
			i++
			closed := false
			for i < n {
				if trimmed[i] == '\\' {
					if i+1 < n {
						i += 2
						continue
					}
					break
				}
				if trimmed[i] == '"' {
					i++
					closed = true
					break
				}
				i++
			}
			if !closed {
				return nil, fmt.Errorf("根级 %s 内联表包含未闭合的基本字符串", section)
			}
			continue
		}
		if ch == '\'' {
			i++
			closed := false
			for i < n {
				if trimmed[i] == '\'' {
					i++
					closed = true
					break
				}
				i++
			}
			if !closed {
				return nil, fmt.Errorf("根级 %s 内联表包含未闭合的字面字符串", section)
			}
			continue
		}
		switch ch {
		case '{':
			braceDepth++
		case '}':
			braceDepth--
			if braceDepth == 0 {
				rawEntries = append(rawEntries, trimmed[entryStart:i])
				closedAt = i
			}
		case '[':
			bracketDepth++
		case ']':
			if bracketDepth > 0 {
				bracketDepth--
			}
		case ',':
			if braceDepth == 1 && bracketDepth == 0 {
				rawEntries = append(rawEntries, trimmed[entryStart:i])
				entryStart = i + 1
			}
		}
		i++
		if closedAt >= 0 {
			break
		}
	}
	if closedAt < 0 {
		return nil, fmt.Errorf("无法无损解析未闭合的根级 %s 内联表", section)
	}
	trailing := strings.TrimSpace(trimmed[closedAt+1:])
	if trailing != "" && !strings.HasPrefix(trailing, "#") {
		return nil, fmt.Errorf("根级 %s 内联表包含无法解析的尾随内容", section)
	}

	var preserved []string
	for _, rawEntry := range rawEntries {
		entry := strings.TrimSpace(rawEntry)
		if entry == "" {
			continue
		}
		entryPath, _, _, ok := parseTOMLAssignmentKeyPathPos(entry)
		if !ok {
			return nil, fmt.Errorf("无法无损解析 %s 内联表字段：%s", section, entry)
		}
		if dropKey(entryPath[0]) {
			continue
		}
		preserved = append(preserved, entry)
	}
	return preserved, nil
}

func stripRootSecondaryModel(lines []string) (kept []string, preservedStmts []string, hadSecondary bool, err error) {
	return stripRootSectionFields(lines, "secondary_model", isManagedSecondaryKey)
}

func stripRootSectionFields(lines []string, section string, dropKey func(string) bool) (kept []string, preservedStmts []string, hadSection bool, err error) {
	var st tomlScanState
	var current []string
	var curPath []string
	var curAfterDot, curEqPos int
	curMatches := false

	flush := func() error {
		if len(current) == 0 {
			return nil
		}
		stmtLines := current
		path := curPath
		afterDot := curAfterDot
		eqPos := curEqPos
		matches := curMatches
		current = nil
		curPath = nil
		curAfterDot = 0
		curEqPos = 0
		curMatches = false

		if !matches {
			kept = append(kept, stmtLines...)
			return nil
		}
		hadSection = true
		if len(path) >= 2 {
			if dropKey(path[1]) {
				return nil
			}
			firstRest := strings.TrimLeft(stmtLines[0][afterDot:], " \t")
			if len(stmtLines) == 1 {
				preservedStmts = append(preservedStmts, firstRest)
			} else {
				rebuilt := make([]string, 0, len(stmtLines))
				rebuilt = append(rebuilt, firstRest)
				rebuilt = append(rebuilt, stmtLines[1:]...)
				preservedStmts = append(preservedStmts, strings.Join(rebuilt, "\n"))
			}
			return nil
		}
		joined := strings.Join(stmtLines, "\n")
		entries, parseErr := extractPreservedInlineTableEntriesFor(section, joined[eqPos+1:], dropKey)
		if parseErr != nil {
			return parseErr
		}
		preservedStmts = append(preservedStmts, entries...)
		return nil
	}

	for _, line := range lines {
		if len(current) == 0 {
			if path, afterDot, eqPos, ok := parseTOMLAssignmentKeyPathPos(line); ok && path[0] == section {
				curMatches = true
				curPath = path
				curAfterDot = afterDot
				curEqPos = eqPos
			} else {
				curMatches = false
			}
			current = append(current, line)
			st.advanceLine(line)
			if st.syntaxErr != nil {
				return nil, nil, false, st.syntaxErr
			}
			if st.atStatementBoundary() {
				if ferr := flush(); ferr != nil {
					return nil, nil, false, ferr
				}
			}
			continue
		}
		current = append(current, line)
		st.advanceLine(line)
		if st.syntaxErr != nil {
			return nil, nil, false, st.syntaxErr
		}
		if st.atStatementBoundary() {
			if ferr := flush(); ferr != nil {
				return nil, nil, false, ferr
			}
		}
	}
	if ferr := flush(); ferr != nil {
		return nil, nil, false, ferr
	}
	return kept, preservedStmts, hadSection, nil
}

func extractPreservedSecondaryStatements(lines []string) []string {
	return extractPreservedSectionStatements(lines, isManagedSecondaryKey)
}

func extractPreservedSectionStatements(lines []string, dropKey func(string) bool) []string {
	var preserved []string
	var st tomlScanState
	var current []string
	currentDropped := false
	flush := func() {
		if len(current) == 0 {
			return
		}
		if !currentDropped {
			preserved = append(preserved, strings.Join(current, "\n"))
		}
		current = nil
		currentDropped = false
	}
	for _, line := range lines {
		if len(current) == 0 {
			trimmed := strings.TrimSpace(line)
			if trimmed == "" {
				continue
			}
			if strings.HasPrefix(trimmed, "#") {
				preserved = append(preserved, line)
				continue
			}
			if path, ok := parseTOMLAssignmentKeyPath(line); ok && dropKey(path[0]) {
				currentDropped = true
			} else {
				currentDropped = false
			}
			current = append(current, line)
			st.advanceLine(line)
			if st.atStatementBoundary() {
				flush()
			}
			continue
		}
		current = append(current, line)
		st.advanceLine(line)
		if st.atStatementBoundary() {
			flush()
		}
	}
	flush()
	return preserved
}

func extractSecondaryModelFingerprint(raw []byte) (string, error) {
	normalized := strings.ReplaceAll(string(raw), "\r\n", "\n")
	sections, err := parseTOMLSectionBlocks(splitLinesPreserveEmpty(normalized))
	if err != nil {
		return "", err
	}
	var parts []string
	for _, sec := range sections {
		if len(sec.headerPath) == 0 {
			var st tomlScanState
			var current []string
			curSec := false
			flush := func() {
				if len(current) > 0 && curSec {
					parts = append(parts, "ROOT:"+strings.TrimSpace(strings.Join(current, "\n")))
				}
				current = nil
				curSec = false
			}
			for _, line := range sec.bodyLines {
				if len(current) == 0 {
					if path, ok := parseTOMLAssignmentKeyPath(line); ok && path[0] == "secondary_model" {
						curSec = true
					}
				}
				current = append(current, line)
				st.advanceLine(line)
				if st.atStatementBoundary() {
					flush()
				}
			}
			flush()
			continue
		}
		if sec.headerPath[0] != "secondary_model" {
			continue
		}
		parts = append(parts, "HDR:"+strings.TrimSpace(sec.rawHeader))
		for _, line := range sec.bodyLines {
			trimmed := strings.TrimSpace(line)
			if trimmed == "" {
				continue
			}
			parts = append(parts, "LN:"+trimmed)
		}
	}
	return strings.Join(parts, "\n"), nil
}

func sameSecondaryModelSection(a, b []byte) bool {
	fpA, errA := extractSecondaryModelFingerprint(a)
	if errA != nil {
		return false
	}
	fpB, errB := extractSecondaryModelFingerprint(b)
	if errB != nil {
		return false
	}
	return fpA == fpB
}

func readDiskTOMLIntEntriesOrdered(original []byte, doc map[string]any, section string, aliases []string) []tomlIntEntry {
	if doc == nil {
		return nil
	}
	secVal, ok := doc[section]
	if !ok {
		return nil
	}
	secMap, ok := secVal.(map[string]any)
	if !ok {
		return nil
	}
	isAlias := func(k string) bool {
		for _, a := range aliases {
			if k == a {
				return true
			}
		}
		return false
	}

	normalized := strings.ReplaceAll(string(original), "\r\n", "\n")
	sections, err := parseTOMLSectionBlocks(splitLinesPreserveEmpty(normalized))
	if err != nil {
		return nil
	}

	var orderedKeys []string
	seen := map[string]bool{}
	addKey := func(k string) {
		if !isAlias(k) || seen[k] {
			return
		}
		seen[k] = true
		orderedKeys = append(orderedKeys, k)
	}

	for _, sec := range sections {
		if len(sec.headerPath) == 0 {
			var st tomlScanState
			var current []string
			var curPath []string
			var curEqPos int
			flush := func() {
				if len(current) == 0 {
					return
				}
				if len(curPath) == 2 && curPath[0] == section {
					addKey(curPath[1])
				} else if len(curPath) == 1 && curPath[0] == section {
					joined := strings.Join(current, "\n")
					if items, pErr := extractPreservedInlineTableEntriesFor(section, joined[curEqPos+1:], func(string) bool { return false }); pErr == nil {
						for _, item := range items {
							if ep, _, _, epOK := parseTOMLAssignmentKeyPathPos(item); epOK && len(ep) == 1 {
								addKey(ep[0])
							}
						}
					}
				}
				current = nil
				curPath = nil
				curEqPos = 0
			}
			for _, line := range sec.bodyLines {
				if len(current) == 0 {
					if path, _, eqPos, pathOK := parseTOMLAssignmentKeyPathPos(line); pathOK && path[0] == section {
						curPath = path
						curEqPos = eqPos
					}
				}
				current = append(current, line)
				st.advanceLine(line)
				if st.atStatementBoundary() {
					flush()
				}
			}
			flush()
			continue
		}
		if len(sec.headerPath) == 1 && !sec.isArray && sec.headerPath[0] == section {
			var st tomlScanState
			for _, line := range sec.bodyLines {
				if st.atStatementBoundary() {
					if path, pathOK := parseTOMLAssignmentKeyPath(line); pathOK && len(path) == 1 {
						addKey(path[0])
					}
				}
				st.advanceLine(line)
			}
		}
	}

	var entries []tomlIntEntry
	for _, key := range orderedKeys {
		raw, exists := secMap[key]
		if !exists {
			continue
		}
		switch tv := raw.(type) {
		case int64:
			entries = append(entries, tomlIntEntry{Key: key, Value: tv})
		case float64:
			entries = append(entries, tomlIntEntry{Key: key, Value: int64(tv)})
		}
	}
	return entries
}

func sameTOMLIntEntries(a, b []tomlIntEntry) bool {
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

func sameManagedTOMLState(a, b []byte, runtimePatches []tomlIntFieldPatch) bool {
	if !sameSecondaryModelSection(a, b) {
		return false
	}
	docA, errA := parseTOMLDocument(string(a))
	if errA != nil {
		return false
	}
	docB, errB := parseTOMLDocument(string(b))
	if errB != nil {
		return false
	}
	for _, patch := range runtimePatches {
		if patch.Op == tomlIntFieldKeep {
			continue
		}
		keys := append([]string{patch.Canonical}, patch.Aliases...)
		entriesA := readDiskTOMLIntEntriesOrdered(a, docA, patch.Section, keys)
		entriesB := readDiskTOMLIntEntriesOrdered(b, docB, patch.Section, keys)
		if !sameTOMLIntEntries(entriesA, entriesB) {
			return false
		}
	}
	return true
}

func validateRewrittenAgentPoolTOML(normalized string, clearPool bool, entries []agentPoolEntry, defaultModel string) error {
	return validateRewrittenAgentPoolTOMLWithRuntime(normalized, clearPool, entries, defaultModel, nil)
}

func validateRewrittenAgentPoolTOMLWithRuntime(
	normalized string,
	clearPool bool,
	entries []agentPoolEntry,
	defaultModel string,
	runtimePatches []tomlIntFieldPatch,
) error {
	doc, err := parseTOMLDocument(normalized)
	if err != nil {
		return fmt.Errorf("重写后的 config.toml 未通过 TOML 1.0 语法校验，已拒绝写入：%w", err)
	}
	if clearPool {
		if secVal, ok := doc["secondary_model"]; ok {
			if secMap, ok := secVal.(map[string]any); ok {
				for _, managed := range []string{"default_model", "defaultModel", "model", "models"} {
					if _, exists := secMap[managed]; exists {
						return fmt.Errorf("清空模型池后仍残留受管键 %s，已拒绝写入", managed)
					}
				}
			}
		}
	} else {
		secVal, ok := doc["secondary_model"]
		if !ok {
			return errors.New("重写后的 config.toml 缺少 secondary_model 节，已拒绝写入")
		}
		secMap, ok := secVal.(map[string]any)
		if !ok {
			return errors.New("重写后的 secondary_model 不是有效的表结构，已拒绝写入")
		}
		gotDefault, _ := secMap["default_model"].(string)
		if gotDefault != defaultModel {
			return fmt.Errorf("重写后的 default_model 校验不一致（%q != %q），已拒绝写入", gotDefault, defaultModel)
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
				expectedDesc := entry.Desc
				if expectedDesc == "" {
					expectedDesc = entry.Key
				}
				gotDesc, ok := modelsMap[entry.Key].(string)
				if !ok || gotDesc != expectedDesc {
					return fmt.Errorf("重写后的模型条目 %q 校验不一致，已拒绝写入", entry.Key)
				}
			}
		}
	}

	// Verify key order inside [secondary_model.models] and ensure no root-level secondary_model residue.
	lines := splitLinesPreserveEmpty(normalized)
	sections, err := parseTOMLSectionBlocks(lines)
	if err != nil {
		return fmt.Errorf("重写后的 config.toml 结构校验失败：%w", err)
	}
	var parsedModels []string
	for _, sec := range sections {
		if len(sec.headerPath) == 0 {
			var scan tomlScanState
			for _, line := range sec.bodyLines {
				if scan.atStatementBoundary() {
					if path, ok := parseTOMLAssignmentKeyPath(line); ok && path[0] == "secondary_model" {
						return errors.New("重写后的 config.toml 仍残留根级 secondary_model 键，已拒绝写入")
					}
				}
				scan.advanceLine(line)
			}
			continue
		}
		if len(sec.headerPath) >= 2 && sec.headerPath[0] == "secondary_model" && sec.headerPath[1] == "models" {
			var scan tomlScanState
			for _, line := range sec.bodyLines {
				if scan.atStatementBoundary() {
					if path, ok := parseTOMLAssignmentKeyPath(line); ok && len(path) == 1 {
						parsedModels = append(parsedModels, path[0])
					}
				}
				scan.advanceLine(line)
			}
		}
	}
	if !clearPool {
		if len(parsedModels) != len(entries) {
			return fmt.Errorf("重写后的模型条目数量校验不一致（%d != %d），已拒绝写入", len(parsedModels), len(entries))
		}
		for i, entry := range entries {
			if parsedModels[i] != entry.Key {
				return errors.New("重写后的模型条目顺序校验不一致，已拒绝写入")
			}
		}
	}

	for _, patch := range runtimePatches {
		if patch.Op == tomlIntFieldKeep {
			continue
		}
		switch patch.Op {
		case tomlIntFieldSet:
			secVal, ok := doc[patch.Section]
			if !ok {
				return fmt.Errorf("重写后的 config.toml 缺少 [%s] 节，已拒绝写入", patch.Section)
			}
			secMap, ok := secVal.(map[string]any)
			if !ok {
				return fmt.Errorf("重写后的 [%s] 不是有效表结构，已拒绝写入", patch.Section)
			}
			got, ok := secMap[patch.Canonical].(int64)
			if !ok || got != patch.Value {
				return fmt.Errorf("重写后的 %s.%s 校验不一致，已拒绝写入", patch.Section, patch.Canonical)
			}
			for _, alias := range patch.Aliases {
				if alias != patch.Canonical {
					if _, exists := secMap[alias]; exists {
						return fmt.Errorf("重写后的 [%s] 仍残留旧别名键 %s，已拒绝写入", patch.Section, alias)
					}
				}
			}
		case tomlIntFieldRestore:
			secVal, exists := doc[patch.Section]
			if len(patch.RestoreEntries) > 0 {
				if !exists {
					return fmt.Errorf("回滚恢复后的 config.toml 缺少 [%s] 节，已拒绝写入", patch.Section)
				}
				secMap, ok := secVal.(map[string]any)
				if !ok {
					return fmt.Errorf("回滚恢复后的 [%s] 不是有效表结构，已拒绝写入", patch.Section)
				}
				expectedKeys := make(map[string]int64, len(patch.RestoreEntries))
				for _, entry := range patch.RestoreEntries {
					expectedKeys[entry.Key] = entry.Value
					got, ok := secMap[entry.Key].(int64)
					if !ok || got != entry.Value {
						return fmt.Errorf("回滚恢复后的 %s.%s 校验不一致，已拒绝写入", patch.Section, entry.Key)
					}
				}
				for _, alias := range patch.Aliases {
					if _, want := expectedKeys[alias]; !want {
						if _, present := secMap[alias]; present {
							return fmt.Errorf("回滚恢复后的 [%s] 存在多余别名键 %s，已拒绝写入", patch.Section, alias)
						}
					}
				}
				gotOrdered := readDiskTOMLIntEntriesOrdered([]byte(normalized), doc, patch.Section, append([]string{patch.Canonical}, patch.Aliases...))
				if !sameTOMLIntEntries(gotOrdered, patch.RestoreEntries) {
					return fmt.Errorf("回滚恢复后的 [%s] 键顺序校验不一致，已拒绝写入", patch.Section)
				}
			} else {
				if patch.KeepEmptySection {
					if !exists {
						return fmt.Errorf("回滚后丢失原有的 [%s] 表，已拒绝写入", patch.Section)
					}
					if _, ok := secVal.(map[string]any); !ok {
						return fmt.Errorf("回滚后的 [%s] 不是有效表结构，已拒绝写入", patch.Section)
					}
				}
				if exists {
					if secMap, ok := secVal.(map[string]any); ok {
						if _, present := secMap[patch.Canonical]; present {
							return fmt.Errorf("回滚删除 %s.%s 后仍残留该键，已拒绝写入", patch.Section, patch.Canonical)
						}
						for _, alias := range patch.Aliases {
							if _, present := secMap[alias]; present {
								return fmt.Errorf("回滚删除 %s.%s 后仍残留别名键 %s，已拒绝写入", patch.Section, patch.Canonical, alias)
							}
						}
					}
				}
			}
		}
	}

	return nil
}

func formatTOMLString(value string) string {
	var buf strings.Builder
	buf.Grow(len(value) + 2)
	buf.WriteByte('"')
	for _, r := range value {
		switch r {
		case '\\':
			buf.WriteString(`\\`)
		case '"':
			buf.WriteString(`\"`)
		case '\b':
			buf.WriteString(`\b`)
		case '\t':
			buf.WriteString(`\t`)
		case '\n':
			buf.WriteString(`\n`)
		case '\f':
			buf.WriteString(`\f`)
		case '\r':
			buf.WriteString(`\r`)
		default:
			if r < 0x20 || r == 0x7f {
				fmt.Fprintf(&buf, `\u%04X`, r)
			} else {
				buf.WriteRune(r)
			}
		}
	}
	buf.WriteByte('"')
	return buf.String()
}

func formatTOMLKey(key string) string {
	return formatTOMLString(key)
}
