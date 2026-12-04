package plugins

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"sort"
	"strings"
	"time"
)

const (
	workspaceGitTimeout        = 4 * time.Second
	workspaceTotalBudget       = 10 * time.Second
	workspaceMaxWorktrees      = 64
	workspaceMaxStatusFiles    = 200
	workspaceMaxConflictItems  = 64
	workspaceMaxGitStdoutBytes = 512 << 10
	workspaceMaxGitStderrBytes = 16 << 10
	// workspaceMaxExcludeBytes bounds the .git/info/exclude copy. Real exclude
	// files are tiny; the cap keeps a hostile repo from ballooning the shadow
	// build while still copying legitimate rules.
	workspaceMaxExcludeBytes = 64 << 10
)

// workspaceNullPath is the per-invocation global-config and attributes sink.
// A path git treats as "no such file" keeps the sanitized env from adding any
// global attributes file beyond what GIT_ATTR_NOSYSTEM already blocks.
const workspaceNullPath = "/dev/null"

type WorkspaceWorktree struct {
	Path           string   `json:"path"`
	Head           string   `json:"head,omitempty"`
	Branch         string   `json:"branch,omitempty"`
	Detached       bool     `json:"detached,omitempty"`
	Bare           bool     `json:"bare,omitempty"`
	Locked         bool     `json:"locked,omitempty"`
	Prunable       bool     `json:"prunable,omitempty"`
	Missing        bool     `json:"missing,omitempty"`
	DirtyCount     int      `json:"dirtyCount"`
	StagedCount    int      `json:"stagedCount"`
	UnstagedCount  int      `json:"unstagedCount"`
	UntrackedCount int      `json:"untrackedCount"`
	ModifiedFiles  []string `json:"modifiedFiles"`
	Truncated      bool     `json:"truncated,omitempty"`
}

type workspaceSessionInput struct {
	ID    string `json:"id"`
	Title string `json:"title,omitempty"`
	CWD   string `json:"cwd"`
}

type workspaceSessionRef struct {
	ID       string `json:"id"`
	Title    string `json:"title,omitempty"`
	CWD      string `json:"cwd"`
	Worktree string `json:"worktree"`
	Branch   string `json:"branch,omitempty"`
}

type workspaceSharedWorktree struct {
	RepoCommonDir string                `json:"repoCommonDir"`
	Worktree      string                `json:"worktree"`
	Branch        string                `json:"branch,omitempty"`
	Sessions      []workspaceSessionRef `json:"sessions"`
}

type workspaceFileConflict struct {
	RepoCommonDir string                `json:"repoCommonDir"`
	File          string                `json:"file"`
	Worktrees     []string              `json:"worktrees"`
	Sessions      []workspaceSessionRef `json:"sessions"`
}

type limitedBytesBuffer struct {
	buf bytes.Buffer
	max int
}

func (l *limitedBytesBuffer) String() string {
	return l.buf.String()
}

func (l *limitedBytesBuffer) Write(p []byte) (int, error) {
	if l.max > 0 && l.buf.Len() < l.max {
		remain := l.max - l.buf.Len()
		if len(p) > remain {
			_, _ = l.buf.Write(p[:remain])
		} else {
			_, _ = l.buf.Write(p)
		}
	}
	return len(p), nil
}

func sanitizedGitEnv() []string {
	allow := map[string]bool{
		"PATH":       true,
		"HOME":       true,
		"USER":       true,
		"LOGNAME":    true,
		"SYSTEMROOT": true,
		"WINDIR":     true,
		"COMSPEC":    true,
		"TMPDIR":     true,
		"TEMP":       true,
		"TMP":        true,
		"LANG":       true,
		"LC_ALL":     true,
		"LC_CTYPE":   true,
	}
	env := make([]string, 0, len(allow)+6)
	for _, entry := range os.Environ() {
		key, _, ok := strings.Cut(entry, "=")
		if !ok {
			continue
		}
		if allow[strings.ToUpper(key)] {
			env = append(env, entry)
		}
	}
	nullConfig := workspaceNullPath
	if runtime.GOOS == "windows" {
		nullConfig = workspaceWindowsNullPath
	}
	env = append(env,
		"GIT_TERMINAL_PROMPT=0",
		"GIT_CONFIG_NOSYSTEM=1",
		"GIT_CONFIG_GLOBAL="+nullConfig,
		"GIT_OPTIONAL_LOCKS=0",
		"GIT_ALLOW_PROTOCOL=",
		// attributes come from repo .gitattributes and can name external filter
		// programs; the repo copy stays reachable so this switch alone is not
		// enough, which is why the status command also neutralizes the named
		// filters it declares (see gitConfigNeutralizingArgs).
		"GIT_ATTR_NOSYSTEM=1",
	)
	return env
}

// gitBaseSafetyArgs are the switches every git invocation gets, whatever it
// reads. They close the machine-wide and repo-reachable external-program hooks
// that do not depend on the repo config: fsmonitor daemons, hook scripts,
// diff.external, pager/editor/askpass helpers and the attributes file lookup.
// Repo-config-declared filters and textconv drivers are unreachable in a
// different way: the shadow-dir status run below never reads the real config
// at all.
func gitBaseSafetyArgs(nullPath string) []string {
	return []string{
		"-c", "core.fsmonitor=false",
		"-c", "core.untrackedCache=false",
		"-c", "core.hooksPath=",
		"-c", "core.pager=cat",
		"-c", "core.sshCommand=false",
		"-c", "core.editor=false",
		"-c", "core.askPass=",
		"-c", "diff.external=",
		"-c", "diff.noprefix=true",
		"-c", "status.submoduleSummary=false",
		"-c", "status.showUntrackedFiles=normal",
		"-c", "credential.helper=",
		"-c", "core.attributesFile=" + nullPath,
	}
}

func workspaceNullDevice() string {
	if runtime.GOOS == "windows" {
		return workspaceWindowsNullPath
	}
	return workspaceNullPath
}

// startProcessGroup marks the command to run in its own process group so a
// timeout can kill git and every helper it spawned. Platform files supply the
// actual kill.
func startProcessGroup(cmd *exec.Cmd) {
	setGitProcessGroup(cmd)
}

// killProcessGroup terminates the whole group. The windows file attaches the
// child to a kill-on-close Job Object so grandchildren die with it; the unix
// file signals the negative process group.
func killProcessGroup(cmd *exec.Cmd) {
	killGitProcessTree(cmd)
}

// attachGitProcessTree binds a started process to its platform process tree
// reclamation mechanism. The returned cleanup releases the platform handle; on
// unix it is a no-op. It must be called right after cmd.Start().
func attachGitProcessTree(cmd *exec.Cmd) func() {
	return attachGitProcessTreePlatform(cmd)
}

type gitCommandError struct {
	err    error
	stderr string
}

func (e *gitCommandError) Error() string {
	if e == nil || e.err == nil {
		return ""
	}
	return e.err.Error()
}

func (e *gitCommandError) Unwrap() error {
	if e == nil {
		return nil
	}
	return e.err
}

func isNotAGitRepoError(err error) bool {
	var gErr *gitCommandError
	if !errors.As(err, &gErr) {
		return false
	}
	var exitErr *exec.ExitError
	if !errors.As(gErr.err, &exitErr) || exitErr.ExitCode() != 128 {
		return false
	}
	return strings.Contains(strings.ToLower(gErr.stderr), "not a git repository")
}

func runGitCommandBounded(callCtx context.Context, cancel context.CancelFunc, cmd *exec.Cmd, maxStdout int) (string, bool, error) {
	stderr := &limitedBytesBuffer{max: workspaceMaxGitStderrBytes}
	cmd.Stderr = stderr
	stdoutPipe, err := cmd.StdoutPipe()
	if err != nil {
		return "", false, err
	}
	if err := cmd.Start(); err != nil {
		return "", false, err
	}
	jobCleanup := attachGitProcessTree(cmd)
	finished := false
	defer func() {
		if !finished {
			killProcessGroup(cmd)
		}
		jobCleanup()
	}()
	if maxStdout <= 0 {
		maxStdout = workspaceMaxGitStdoutBytes
	}
	type pipeReadResult struct {
		out       string
		truncated bool
		err       error
	}
	readCh := make(chan pipeReadResult, 1)
	go func() {
		var out bytes.Buffer
		buf := make([]byte, 16<<10)
		truncated := false
		var readErr error
		for {
			n, rErr := stdoutPipe.Read(buf)
			if n > 0 {
				remain := maxStdout - out.Len()
				if n > remain {
					if remain > 0 {
						_, _ = out.Write(buf[:remain])
					}
					truncated = true
					cancel()
					_ = stdoutPipe.Close()
					break
				}
				_, _ = out.Write(buf[:n])
			}
			if rErr != nil {
				if rErr != io.EOF {
					readErr = rErr
				}
				break
			}
		}
		readCh <- pipeReadResult{out: out.String(), truncated: truncated, err: readErr}
	}()

	var res pipeReadResult
	select {
	case res = <-readCh:
	case <-callCtx.Done():
		killProcessGroup(cmd)
		jobCleanup()
		_ = stdoutPipe.Close()
		select {
		case res = <-readCh:
		case <-time.After(cmd.WaitDelay + 200*time.Millisecond):
			return "", false, callCtx.Err()
		}
	}
	waitErr := cmd.Wait()
	finished = true
	if res.truncated {
		return res.out, true, nil
	}
	if res.err != nil {
		return "", false, res.err
	}
	if waitErr != nil {
		return "", false, &gitCommandError{err: waitErr, stderr: stderr.String()}
	}
	return res.out, false, nil
}

func runGitReadOnlyBounded(ctx context.Context, dir string, maxStdout int, args ...string) (string, bool, error) {
	callCtx, cancel := context.WithTimeout(ctx, workspaceGitTimeout)
	defer cancel()
	fullArgs := gitBaseSafetyArgs(workspaceNullDevice())
	fullArgs = append(fullArgs,
		"--no-optional-locks",
		"--literal-pathspecs",
		"-C", dir,
	)
	fullArgs = append(fullArgs, args...)
	cmd := exec.CommandContext(callCtx, "git", fullArgs...)
	cmd.WaitDelay = 500 * time.Millisecond
	cmd.Env = sanitizedGitEnv()
	startProcessGroup(cmd)
	cmd.Cancel = func() error {
		killProcessGroup(cmd)
		return nil
	}
	return runGitCommandBounded(callCtx, cancel, cmd, maxStdout)
}

func runGitReadOnly(ctx context.Context, dir string, args ...string) (string, error) {
	out, _, err := runGitReadOnlyBounded(ctx, dir, workspaceMaxGitStdoutBytes, args...)
	return out, err
}

func resolveExistingDir(raw string) (string, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" || len(trimmed) > 2000 || strings.ContainsRune(trimmed, 0) {
		return "", apiError(http.StatusBadRequest, "WORKSPACE_PATH_INVALID", "工作区路径无效")
	}
	cleaned := filepath.Clean(trimmed)
	if !filepath.IsAbs(cleaned) {
		return "", apiError(http.StatusBadRequest, "WORKSPACE_PATH_INVALID", "工作区路径必须是绝对路径")
	}
	info, err := os.Stat(cleaned)
	if err != nil {
		return "", apiError(http.StatusNotFound, "WORKSPACE_PATH_NOT_FOUND", "工作区目录不存在")
	}
	if !info.IsDir() {
		return "", apiError(http.StatusBadRequest, "WORKSPACE_PATH_INVALID", "工作区路径不是目录")
	}
	if resolved, err := filepath.EvalSymlinks(cleaned); err == nil {
		return resolved, nil
	}
	return cleaned, nil
}

// parseWorktreePorcelain returns the worktrees as parsed, uncapped; the caller
// applies workspaceMaxWorktrees so the truncation is visible where the answer
// is assembled.
func parseWorktreePorcelain(raw string) []WorkspaceWorktree {
	var out []WorkspaceWorktree
	var current *WorkspaceWorktree
	flush := func() {
		if current != nil && current.Path != "" {
			if current.ModifiedFiles == nil {
				current.ModifiedFiles = []string{}
			}
			out = append(out, *current)
		}
		current = nil
	}
	for _, line := range strings.Split(raw, "\n") {
		line = strings.TrimRight(line, "\r")
		if line == "" {
			flush()
			continue
		}
		key, val, hasVal := strings.Cut(line, " ")
		if key == "worktree" {
			flush()
			p := filepath.Clean(strings.TrimSpace(val))
			if resolved, err := filepath.EvalSymlinks(p); err == nil {
				p = resolved
			}
			current = &WorkspaceWorktree{Path: p, ModifiedFiles: []string{}}
			continue
		}
		if current == nil {
			continue
		}
		switch key {
		case "HEAD":
			if hasVal {
				current.Head = strings.TrimSpace(val)
			}
		case "branch":
			if hasVal {
				current.Branch = strings.TrimPrefix(strings.TrimSpace(val), "refs/heads/")
			}
		case "detached":
			current.Detached = true
		case "bare":
			current.Bare = true
		case "locked":
			current.Locked = true
		case "prunable":
			current.Prunable = true
		}
	}
	flush()
	return out
}

type worktreeStatusSummary struct {
	dirtyCount     int
	stagedCount    int
	unstagedCount  int
	untrackedCount int
	files          []string
	truncated      bool
}

// shadowRepoMeta is the real repository identity the shadow dir is built from.
type shadowRepoMeta struct {
	gitDir    string
	commonDir string
	headOID   string
	// wtPath is the symlink-resolved worktree root the status run points at.
	wtPath string
}

// readShadowRepoMeta resolves the real git dir, common dir and HEAD OID with
// pure read-only rev-parse calls. Nothing here reads repo config values into
// the caller: only paths and one hexadecimal OID come back, so no config value
// can influence the shadow build.
func readShadowRepoMeta(ctx context.Context, wtPath string) (shadowRepoMeta, error) {
	raw, _, err := runGitReadOnlyBounded(ctx, wtPath, workspaceMaxGitStdoutBytes,
		"rev-parse", "--absolute-git-dir", "--git-common-dir")
	if err != nil {
		return shadowRepoMeta{}, err
	}
	lines := strings.Split(strings.TrimSpace(raw), "\n")
	if len(lines) < 2 {
		return shadowRepoMeta{}, errors.New("rev-parse 未返回完整的 git 目录信息")
	}
	gitDir := strings.TrimSpace(lines[0])
	commonDir := strings.TrimSpace(lines[1])
	if gitDir == "" || commonDir == "" || !filepath.IsAbs(gitDir) {
		return shadowRepoMeta{}, errors.New("git 目录解析结果无效")
	}
	// `--git-common-dir` is relative to the worktree root, not to the git dir.
	if !filepath.IsAbs(commonDir) {
		commonDir = filepath.Join(wtPath, commonDir)
	}
	gitDir = filepath.Clean(gitDir)
	commonDir = filepath.Clean(commonDir)
	// macOS /tmp is a symlink to /private/tmp: git resolves GIT_DIR strictly, so
	// the shadow path must be fully resolved before it is handed over.
	if resolved, resolveErr := filepath.EvalSymlinks(gitDir); resolveErr == nil {
		gitDir = resolved
	}
	if resolved, resolveErr := filepath.EvalSymlinks(commonDir); resolveErr == nil {
		commonDir = resolved
	}
	if resolvedWT, resolveErr := filepath.EvalSymlinks(wtPath); resolveErr == nil {
		wtPath = resolvedWT
	}
	headOID := ""
	if headRaw, _, headErr := runGitReadOnlyBounded(ctx, wtPath, workspaceMaxGitStdoutBytes,
		"rev-parse", "--verify", "HEAD"); headErr == nil {
		oid := strings.TrimSpace(headRaw)
		if oid != "" && workspaceOIDPattern.MatchString(oid) {
			headOID = oid
		}
		// An unreadable or malformed HEAD leaves headOID empty; the shadow dir
		// then starts from an unborn branch instead of guessing an OID.
	}
	return shadowRepoMeta{gitDir: gitDir, commonDir: commonDir, headOID: headOID, wtPath: wtPath}, nil
}

// workspaceOIDPattern accepts only bare lowercase/uppercase hexadecimal OIDs of
// SHA-1 or SHA-256 length, so nothing else can ever be written into the shadow
// HEAD file.
var workspaceOIDPattern = regexp.MustCompile(`^[0-9a-fA-F]{40}$|^[0-9a-fA-F]{64}$`)

// buildShadowGitDir creates a 0700 temp directory holding a minimal, fully
// whitelisted git dir. It carries only: an empty refs/ and info/ layout, the
// plain ignore rules from the real info/exclude (a plain regular file, capped),
// the HEAD (the resolved OID or an unborn ref) and a hand-built config limited
// to the fixed safe keys read from the real config through `git config --get`
// with strict value enumerations. Nothing else — no filter, diff, merge,
// alias, include or credential subsection — ever enters the shadow config.
func buildShadowGitDir(ctx context.Context, meta shadowRepoMeta, wtPath string) (string, error) {
	shadow, err := os.MkdirTemp("", "ekd-git-shadow-*")
	if err != nil {
		return "", err
	}
	keep := false
	defer func() {
		if !keep {
			_ = os.RemoveAll(shadow)
		}
	}()
	if err := os.Mkdir(filepath.Join(shadow, "refs"), 0o700); err != nil {
		return "", err
	}
	if err := os.Mkdir(filepath.Join(shadow, "info"), 0o700); err != nil {
		return "", err
	}
	if err := copyExcludeFile(filepath.Join(meta.commonDir, "info", "exclude"), filepath.Join(shadow, "info", "exclude")); err != nil {
		return "", err
	}
	headName := "ref: refs/heads/unborn\n"
	if meta.headOID != "" {
		headName = meta.headOID + "\n"
	}
	if err := os.WriteFile(filepath.Join(shadow, "HEAD"), []byte(headName), 0o600); err != nil {
		return "", err
	}
	if err := os.WriteFile(filepath.Join(shadow, "config"), []byte(shadowGitConfig(ctx, meta, wtPath)), 0o600); err != nil {
		return "", err
	}
	keep = true
	return shadow, nil
}

// copyExcludeFile copies a plain, non-symlink, regular info/exclude file (pure
// ignore rules) into the shadow dir, capped at workspaceMaxExcludeBytes.
func copyExcludeFile(src, dst string) error {
	info, err := os.Lstat(src)
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	if info.Mode()&os.ModeSymlink != 0 || !info.Mode().IsRegular() {
		// A symlinked or special exclude file is skipped, never followed.
		return nil
	}
	f, err := os.Open(src)
	if err != nil {
		return err
	}
	defer f.Close()
	data := make([]byte, workspaceMaxExcludeBytes)
	n, err := io.ReadFull(f, data)
	if err != nil && !errors.Is(err, io.ErrUnexpectedEOF) && !errors.Is(err, io.EOF) {
		return err
	}
	return os.WriteFile(dst, data[:n], 0o600)
}

// shadowConfigKey is one fixed key the shadow config may carry, with the strict
// enumeration its real value must satisfy to be copied.
type shadowConfigKey struct {
	section string
	key     string
	allowed func(value string) bool
}

// shadowConfigKeys is the entire whitelist. Only these seven keys are ever
// read from the real config, each through a dedicated read-only `git config
// --get` call with the sanitized env, and each value is re-checked against a
// strict enumeration before it is written into the shadow config.
var shadowConfigKeys = []shadowConfigKey{
	{section: "core", key: "filemode", allowed: func(v string) bool { return v == "true" || v == "false" }},
	{section: "core", key: "ignorecase", allowed: func(v string) bool { return v == "true" || v == "false" }},
	{section: "core", key: "precomposeunicode", allowed: func(v string) bool { return v == "true" || v == "false" }},
	{section: "extensions", key: "objectformat", allowed: func(v string) bool { return v == "sha1" || v == "sha256" }},
	{section: "extensions", key: "refstorage", allowed: func(v string) bool { return v == "files" || v == "reftable" }},
}

func shadowGitConfig(ctx context.Context, meta shadowRepoMeta, wtPath string) string {
	var b strings.Builder
	b.WriteString("[core]\n\trepositoryformatversion = 0\n\tbare = false\n")
	// Optional strict keys from the real config. Only whitelisted enumerations
	// are ever copied; everything else in the real config is invisible to the
	// status run by construction.
	for _, item := range shadowConfigKeys {
		out, _, err := runGitReadOnlyBounded(ctx, wtPath, 512,
			"config", "--get", item.section+"."+item.key)
		if err != nil {
			continue
		}
		value := strings.TrimSpace(out)
		if value == "" || !item.allowed(value) {
			continue
		}
		if item.section == "core" {
			fmt.Fprintf(&b, "\t%s = %s\n", item.key, value)
		} else {
			fmt.Fprintf(&b, "[%s]\n\t%s = %s\n", item.section, item.key, value)
		}
	}
	return b.String()
}

// shadowGitStatus runs `git status --porcelain=v1 -z -uall` with the shadow git
// dir. The real .git/config and .git/info/attributes are never read by this
// invocation, so repo-declared filters, textconv drivers, fsmonitor helpers and
// includeIf conditionals cannot execute anything, whatever they name. The
// object store, the index and the worktree stay the real ones, so the answer
// describes the actual repository state.
func shadowGitStatus(ctx context.Context, wtPath string) (string, bool, error) {
	meta, err := readShadowRepoMeta(ctx, wtPath)
	if err != nil {
		return "", false, err
	}
	if _, statErr := os.Stat(filepath.Join(meta.commonDir, "objects")); statErr != nil {
		return "", false, statErr
	}
	shadow, err := buildShadowGitDir(ctx, meta, meta.wtPath)
	if err != nil {
		return "", false, err
	}
	defer os.RemoveAll(shadow)

	callCtx, cancel := context.WithTimeout(ctx, workspaceGitTimeout)
	defer cancel()
	args := gitBaseSafetyArgs(workspaceNullDevice())
	args = append(args,
		"--no-optional-locks",
		"--literal-pathspecs",
		"status", "--porcelain=v1", "-z", "-uall", "--ignore-submodules=all",
	)
	cmd := exec.CommandContext(callCtx, "git", args...)
	cmd.Dir = meta.wtPath
	cmd.WaitDelay = 500 * time.Millisecond
	env := sanitizedGitEnv()
	env = append(env,
		"GIT_DIR="+shadow,
		"GIT_WORK_TREE="+meta.wtPath,
		"GIT_INDEX_FILE="+filepath.Join(meta.gitDir, "index"),
		"GIT_OBJECT_DIRECTORY="+filepath.Join(meta.commonDir, "objects"),
	)
	cmd.Env = env
	startProcessGroup(cmd)
	cmd.Cancel = func() error {
		killProcessGroup(cmd)
		return nil
	}
	return runGitCommandBounded(callCtx, cancel, cmd, workspaceMaxGitStdoutBytes)
}

func inspectWorktreeStatus(ctx context.Context, wtPath string) worktreeStatusSummary {
	summary := worktreeStatusSummary{files: []string{}}
	out, outputTruncated, err := shadowGitStatus(ctx, wtPath)
	if err != nil {
		summary.truncated = true
		return summary
	}
	if outputTruncated {
		summary.truncated = true
		if lastNul := strings.LastIndexByte(out, 0); lastNul >= 0 {
			out = out[:lastNul]
		} else {
			return summary
		}
	}
	parts := strings.Split(out, "\x00")
	seen := map[string]bool{}
	for i := 0; i < len(parts); i++ {
		entry := parts[i]
		if len(entry) < 4 {
			continue
		}
		x := entry[0]
		y := entry[1]
		filePath := entry[3:]
		if x == 'R' || x == 'C' || y == 'R' || y == 'C' {
			// -z emits original path as the next NUL-separated record for renames/copies.
			i++
		}
		if filePath == "" {
			continue
		}
		summary.dirtyCount++
		if x == '?' && y == '?' {
			summary.untrackedCount++
		} else {
			if x != ' ' && x != '?' {
				summary.stagedCount++
			}
			if y != ' ' && y != '?' {
				summary.unstagedCount++
			}
		}
		norm := filepath.ToSlash(filePath)
		if !seen[norm] {
			seen[norm] = true
			if len(summary.files) < workspaceMaxStatusFiles {
				summary.files = append(summary.files, norm)
			} else {
				summary.truncated = true
			}
		}
	}
	sort.Strings(summary.files)
	return summary
}

func (m *Manager) workspaceWorktrees(ctx context.Context, payload json.RawMessage) (any, error) {
	var input struct {
		Path          string `json:"path"`
		IncludeStatus *bool  `json:"includeStatus"`
	}
	if len(payload) > 0 && string(payload) != "null" {
		if err := json.Unmarshal(payload, &input); err != nil {
			return nil, apiError(http.StatusBadRequest, "PLUGIN_PARAMS_INVALID", "动作参数格式无效")
		}
	}
	dir, err := resolveExistingDir(input.Path)
	if err != nil {
		return nil, err
	}
	includeStatus := true
	if input.IncludeStatus != nil {
		includeStatus = *input.IncludeStatus
	}

	budgetCtx, cancel := context.WithTimeout(ctx, workspaceTotalBudget)
	defer cancel()

	topRaw, err := runGitReadOnly(budgetCtx, dir, "rev-parse", "--show-toplevel")
	if err != nil {
		probeFailed := !isNotAGitRepoError(err)
		return map[string]any{
			"isGitRepo": false,
			"repoRoot":  dir,
			"worktrees": []WorkspaceWorktree{},
			"truncated": probeFailed,
		}, nil
	}
	repoRoot := filepath.Clean(strings.TrimSpace(topRaw))
	if resolved, err := filepath.EvalSymlinks(repoRoot); err == nil {
		repoRoot = resolved
	}

	porcelain, listTruncated, err := runGitReadOnlyBounded(budgetCtx, repoRoot, workspaceMaxGitStdoutBytes, "worktree", "list", "--porcelain")
	if err != nil {
		return nil, apiError(http.StatusInternalServerError, "WORKSPACE_GIT_FAILED", "无法读取 Git worktree 列表")
	}
	worktrees := parseWorktreePorcelain(porcelain)
	// A worktree list over the byte or count cap is a truncation the plugin must
	// see: the dropped tail can hold the worktree it is asking about.
	topTruncated := listTruncated
	if len(worktrees) > workspaceMaxWorktrees {
		worktrees = worktrees[:workspaceMaxWorktrees]
		topTruncated = true
	}
	for i := range worktrees {
		info, statErr := os.Stat(worktrees[i].Path)
		if statErr != nil || !info.IsDir() {
			worktrees[i].Missing = true
			continue
		}
		if budgetCtx.Err() != nil && includeStatus && !worktrees[i].Bare {
			// The scan budget ran out before this worktree could be inspected:
			// its status is incomplete and the whole answer is incomplete too.
			worktrees[i].Truncated = true
			topTruncated = true
			continue
		}
		if includeStatus && !worktrees[i].Bare && budgetCtx.Err() == nil {
			st := inspectWorktreeStatus(budgetCtx, worktrees[i].Path)
			worktrees[i].DirtyCount = st.dirtyCount
			worktrees[i].StagedCount = st.stagedCount
			worktrees[i].UnstagedCount = st.unstagedCount
			worktrees[i].UntrackedCount = st.untrackedCount
			worktrees[i].ModifiedFiles = st.files
			worktrees[i].Truncated = st.truncated
			if st.truncated {
				topTruncated = true
			}
		}
	}
	return map[string]any{
		"isGitRepo": true,
		"repoRoot":  repoRoot,
		"worktrees": worktrees,
		"truncated": topTruncated,
	}, nil
}

func resolveGitCommonDir(ctx context.Context, wtRoot string) (string, bool) {
	raw, err := runGitReadOnly(ctx, wtRoot, "rev-parse", "--git-common-dir")
	if err != nil {
		return "", false
	}
	common := strings.TrimSpace(raw)
	if common == "" {
		return "", false
	}
	if !filepath.IsAbs(common) {
		common = filepath.Join(wtRoot, common)
	}
	common = filepath.Clean(common)
	resolved, err := filepath.EvalSymlinks(common)
	if err != nil {
		return "", false
	}
	return resolved, true
}

func resolveGitBranch(ctx context.Context, wtRoot string) string {
	raw, err := runGitReadOnly(ctx, wtRoot, "rev-parse", "--abbrev-ref", "HEAD")
	if err != nil {
		return ""
	}
	return strings.TrimSpace(raw)
}

func (m *Manager) workspaceConflicts(ctx context.Context, payload json.RawMessage) (any, error) {
	var input struct {
		Sessions []workspaceSessionInput `json:"sessions"`
	}
	if len(payload) > 0 && string(payload) != "null" {
		if err := json.Unmarshal(payload, &input); err != nil {
			return nil, apiError(http.StatusBadRequest, "PLUGIN_PARAMS_INVALID", "动作参数格式无效")
		}
	}
	sessionInputTruncated := false
	if len(input.Sessions) > workspaceMaxConflictItems {
		input.Sessions = input.Sessions[:workspaceMaxConflictItems]
		sessionInputTruncated = true
	}

	budgetCtx, cancel := context.WithTimeout(ctx, workspaceTotalBudget)
	defer cancel()

	type wtCacheEntry struct {
		isGit             bool
		wtRoot            string
		commonDir         string
		commonDirResolved bool
		branch            string
		status            worktreeStatusSummary
	}
	cwdCache := map[string]*wtCacheEntry{}
	wtMeta := map[string]*wtCacheEntry{}
	wtSessions := map[string][]workspaceSessionRef{}
	// budgetHit / probeLimited record scans that could not inspect every session
	// cleanly: dropped or unresolvable directories and non-"not a git repo"
	// rev-parse failures mark the whole answer partial.
	budgetHit := false
	probeLimited := false

	for _, s := range input.Sessions {
		cwd := strings.TrimSpace(s.CWD)
		if cwd == "" {
			continue
		}
		if !filepath.IsAbs(cwd) {
			probeLimited = true
			continue
		}
		dir, err := resolveExistingDir(cwd)
		if err != nil {
			probeLimited = true
			continue
		}
		cached, ok := cwdCache[dir]
		if !ok {
			if budgetCtx.Err() != nil {
				budgetHit = true
				break
			}
			topRaw, topErr := runGitReadOnly(budgetCtx, dir, "rev-parse", "--show-toplevel")
			if topErr != nil {
				if budgetCtx.Err() != nil {
					budgetHit = true
					break
				}
				if !isNotAGitRepoError(topErr) {
					probeLimited = true
				}
				cached = &wtCacheEntry{isGit: false}
			} else {
				wtRoot := filepath.Clean(strings.TrimSpace(topRaw))
				if resolved, err := filepath.EvalSymlinks(wtRoot); err == nil {
					wtRoot = resolved
				}
				if existing, exists := wtMeta[wtRoot]; exists {
					cached = existing
				} else {
					commonDir, commonOK := resolveGitCommonDir(budgetCtx, wtRoot)
					if !commonOK {
						probeLimited = true
					}
					branch := resolveGitBranch(budgetCtx, wtRoot)
					status := inspectWorktreeStatus(budgetCtx, wtRoot)
					cached = &wtCacheEntry{
						isGit:             true,
						wtRoot:            wtRoot,
						commonDir:         commonDir,
						commonDirResolved: commonOK,
						branch:            branch,
						status:            status,
					}
					wtMeta[wtRoot] = cached
				}
			}
			cwdCache[dir] = cached
		}
		if !cached.isGit {
			continue
		}
		ref := workspaceSessionRef{
			ID:       strings.TrimSpace(s.ID),
			Title:    strings.TrimSpace(s.Title),
			CWD:      dir,
			Worktree: cached.wtRoot,
			Branch:   cached.branch,
		}
		wtSessions[cached.wtRoot] = append(wtSessions[cached.wtRoot], ref)
	}

	sharedWorktrees := []workspaceSharedWorktree{}
	for wtRoot, refs := range wtSessions {
		if len(refs) >= 2 {
			meta := wtMeta[wtRoot]
			sharedWorktrees = append(sharedWorktrees, workspaceSharedWorktree{
				RepoCommonDir: meta.commonDir,
				Worktree:      wtRoot,
				Branch:        meta.branch,
				Sessions:      refs,
			})
		}
	}
	sort.Slice(sharedWorktrees, func(i, j int) bool {
		return sharedWorktrees[i].Worktree < sharedWorktrees[j].Worktree
	})

	// Group active worktrees by repo common dir and find relative files modified
	// across 2+ distinct worktrees of the same Git repository.
	type repoFileKey struct {
		commonDir string
		file      string
	}
	fileWorktrees := map[repoFileKey][]string{}
	for wtRoot, meta := range wtMeta {
		if !meta.commonDirResolved || meta.commonDir == "" {
			continue
		}
		for _, f := range meta.status.files {
			key := repoFileKey{commonDir: meta.commonDir, file: f}
			fileWorktrees[key] = append(fileWorktrees[key], wtRoot)
		}
	}

	fileConflicts := []workspaceFileConflict{}
	for key, wts := range fileWorktrees {
		if len(wts) < 2 {
			continue
		}
		sort.Strings(wts)
		var refs []workspaceSessionRef
		for _, wt := range wts {
			refs = append(refs, wtSessions[wt]...)
		}
		fileConflicts = append(fileConflicts, workspaceFileConflict{
			RepoCommonDir: key.commonDir,
			File:          key.file,
			Worktrees:     wts,
			Sessions:      refs,
		})
	}
	sort.Slice(fileConflicts, func(i, j int) bool {
		if fileConflicts[i].RepoCommonDir != fileConflicts[j].RepoCommonDir {
			return fileConflicts[i].RepoCommonDir < fileConflicts[j].RepoCommonDir
		}
		return fileConflicts[i].File < fileConflicts[j].File
	})

	repoSummary := make([]map[string]any, 0, len(wtMeta))
	wtKeys := make([]string, 0, len(wtMeta))
	for k := range wtMeta {
		wtKeys = append(wtKeys, k)
	}
	sort.Strings(wtKeys)
	anyTruncated := sessionInputTruncated || budgetHit || probeLimited
	for _, wtRoot := range wtKeys {
		meta := wtMeta[wtRoot]
		if meta.status.truncated {
			anyTruncated = true
		}
		repoSummary = append(repoSummary, map[string]any{
			"repoCommonDir": meta.commonDir,
			"worktree":      meta.wtRoot,
			"branch":        meta.branch,
			"dirtyCount":    meta.status.dirtyCount,
			"modifiedFiles": meta.status.files,
			"truncated":     meta.status.truncated,
			"sessions":      wtSessions[wtRoot],
		})
	}

	return map[string]any{
		"worktrees":       repoSummary,
		"sharedWorktrees": sharedWorktrees,
		"fileConflicts":   fileConflicts,
		"truncated":       anyTruncated,
	}, nil
}
