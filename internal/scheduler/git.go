package scheduler

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"time"

	"enhancedkimi/internal/platform"
)

const (
	schedulerMaxGitlinks            = 1024
	schedulerMaxGitlinkBytes        = 256 << 10
	schedulerMaxGitIndexRecordBytes = 64 << 10
)

// gitExecutables lists the places git is installed when PATH does not carry it.
// A launchd or GUI-launched core often has a minimal PATH, and treating "git not
// found" as "not a repository" would let an unattended yolo task run against a
// dirty worktree.
var gitExecutables = []string{"git", "/opt/homebrew/bin/git", "/usr/local/bin/git", "/usr/bin/git"}

// executablePath is the test seam for LookPath and the executable-bit check.
var executablePath = func(name string) (string, error) { return exec.LookPath(name) }

func init() {
	if runtime.GOOS == "windows" {
		gitExecutables = []string{"git.exe"}
	}
}

// resolveGitExecutable returns the first usable git binary. A bare command name
// must be resolved through PATH before it is accepted; without that, the first
// entry would always win and every absolute fallback below it would be dead
// code, so a GUI-launched core with a minimal PATH would never find git.
func isExecutableFile(path string, info os.FileInfo) bool {
	if !info.Mode().IsRegular() {
		return false
	}
	if runtime.GOOS == "windows" {
		switch strings.ToLower(filepath.Ext(path)) {
		case ".exe":
			return true
		default:
			return false
		}
	}
	return info.Mode().Perm()&0o111 != 0
}

func resolveGitExecutable() (string, error) {
	for _, binary := range gitExecutables {
		if runtime.GOOS == "windows" && binary == "git.exe" {
			binary = platform.GitExecutable()
			if binary == "" {
				continue
			}
		}
		if strings.ContainsRune(binary, filepath.Separator) {
			info, err := os.Stat(binary)
			if err != nil || !isExecutableFile(binary, info) {
				continue
			}
			return binary, nil
		}
		resolved, err := executablePath(binary)
		if err != nil || resolved == "" {
			continue
		}
		return resolved, nil
	}
	return "", errors.New("git executable not found")
}

func gitCommand(ctx context.Context, args ...string) (*exec.Cmd, error) {
	binary, err := resolveGitExecutable()
	if err != nil {
		return nil, err
	}
	return platform.GitReadCommand(ctx, binary, args...), nil
}

// hasGitMarker walks up from dir looking for a .git directory or file. It decides
// whether a failure to run git must be treated as an unknown repository state.
func hasGitMarker(dir string) bool {
	current := filepath.Clean(dir)
	for {
		if _, err := os.Lstat(filepath.Join(current, ".git")); err == nil {
			return true
		}
		parent := filepath.Dir(current)
		if parent == current {
			return false
		}
		current = parent
	}
}

// CheckGitWorktree is fail-closed. When a .git marker exists but git cannot be
// run, times out, or reports an error other than "not a git repository", the
// worktree is reported as an unclean repository so preflight blocks an
// unattended task instead of assuming it is safe.
func CheckGitWorktree(ctx context.Context, cwd string) GitWorktreeStatus {
	cleaned := strings.TrimSpace(cwd)
	if cleaned == "" || !filepath.IsAbs(cleaned) {
		return GitWorktreeStatus{Clean: true}
	}
	info, err := os.Stat(cleaned)
	if err != nil || !info.IsDir() {
		return GitWorktreeStatus{Clean: true, Error: "目录不存在或无法访问"}
	}
	checkCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()

	repoPresent := hasGitMarker(cleaned)
	revCmd, cmdErr := gitCommand(checkCtx, "-C", cleaned, "rev-parse", "--is-inside-work-tree")
	if cmdErr != nil {
		if repoPresent {
			return GitWorktreeStatus{IsGitRepo: true, Clean: false, Error: "无法运行 git，无法确认工作区是否干净"}
		}
		return GitWorktreeStatus{IsGitRepo: false, Clean: true}
	}
	var revOut, revErr bytes.Buffer
	revCmd.Stdout = &revOut
	revCmd.Stderr = &revErr
	if err := platform.RunGit(revCmd); err != nil {
		if isNotARepository(revErr.String()) {
			return GitWorktreeStatus{IsGitRepo: false, Clean: true}
		}
		if repoPresent {
			return GitWorktreeStatus{IsGitRepo: true, Clean: false, Error: "无法读取 Git 工作区状态"}
		}
		return GitWorktreeStatus{IsGitRepo: false, Clean: true}
	}
	if strings.TrimSpace(revOut.String()) != "true" {
		return GitWorktreeStatus{IsGitRepo: false, Clean: true}
	}

	args, cmdErr := platform.GitWorktreeReadArgs(checkCtx, revCmd.Path, cleaned)
	if cmdErr != nil {
		return GitWorktreeStatus{IsGitRepo: true, Clean: false, Error: cmdErr.Error()}
	}
	// Never let the parent status descend into submodule worktrees. Clean repos
	// are checked separately so submodule filters cannot run during preflight.
	statusCmd := platform.GitReadCommand(checkCtx, revCmd.Path, append(args, "-C", cleaned, "status", "--porcelain", "--ignore-submodules=dirty", "--untracked-files=normal")...)
	var statusOut, statusErr bytes.Buffer
	statusCmd.Stdout = &statusOut
	statusCmd.Stderr = &statusErr
	if err := platform.RunGit(statusCmd); err != nil {
		return GitWorktreeStatus{IsGitRepo: true, Clean: false, Error: "无法读取 Git 工作区状态"}
	}
	dirtyCount, sample := schedulerStatusEntries(statusOut.String(), "")
	if dirtyCount == 0 {
		var subErr error
		dirtyCount, sample, subErr = checkSchedulerSubmodules(checkCtx, revCmd.Path, cleaned)
		if subErr != nil {
			return GitWorktreeStatus{IsGitRepo: true, Clean: false, Error: subErr.Error()}
		}
	}
	return GitWorktreeStatus{
		IsGitRepo:  true,
		Clean:      dirtyCount == 0,
		DirtyCount: dirtyCount,
		Sample:     sample,
	}
}

func schedulerStatusEntries(raw, prefix string) (int, []string) {
	raw = strings.TrimRight(raw, "\r\n")
	if raw == "" {
		return 0, nil
	}
	sample := make([]string, 0, 5)
	dirtyCount := 0
	lines := strings.Split(raw, "\n")
	for _, line := range lines {
		trimmed := strings.TrimRight(line, "\r")
		if strings.TrimSpace(trimmed) == "" {
			continue
		}
		dirtyCount++
		if len(sample) < 5 {
			sample = append(sample, prefix+strings.TrimSpace(trimmed))
		}
	}
	return dirtyCount, sample
}

func runSchedulerGitRead(ctx context.Context, binary string, args ...string) (string, error) {
	cmd := platform.GitReadCommand(ctx, binary, args...)
	var stdout bytes.Buffer
	cmd.Stdout = &stdout
	if err := platform.RunGit(cmd); err != nil {
		return "", err
	}
	return stdout.String(), nil
}

func checkSchedulerSubmodules(ctx context.Context, binary, dir string) (int, []string, error) {
	rootOut, err := runSchedulerGitRead(ctx, binary, "-C", dir, "rev-parse", "--show-toplevel")
	if err != nil {
		return 0, nil, errors.New("无法确认仓库根目录，无法安全检查子模块")
	}
	root := strings.TrimSuffix(strings.TrimSuffix(rootOut, "\n"), "\r")
	if root == "" || !filepath.IsAbs(root) {
		return 0, nil, errors.New("无法确认仓库根目录，无法安全检查子模块")
	}
	root = filepath.Clean(root)
	return checkSchedulerSubmoduleTree(ctx, binary, root, "", 0)
}

func checkSchedulerSubmoduleTree(ctx context.Context, binary, root, prefix string, depth int) (int, []string, error) {
	if depth > 16 {
		return 0, nil, errors.New("子模块嵌套层级过深，无法确认工作区是否干净")
	}
	// Index gitlinks are authoritative. Avoid the git-submodule shell script so
	// the 5s context remains the single budget for every read.
	links, err := schedulerGitlinks(ctx, binary, root)
	if err != nil {
		return 0, nil, fmt.Errorf("无法确认 Git 子模块状态：%w", err)
	}
	for _, rel := range links {
		display := rel
		if prefix != "" {
			display = prefix + "/" + rel
		}
		full := filepath.Join(root, filepath.FromSlash(rel))
		info, statErr := os.Lstat(full)
		if errors.Is(statErr, os.ErrNotExist) {
			return 1, []string{" D " + display}, nil
		}
		if statErr != nil {
			return 0, nil, fmt.Errorf("无法读取子模块 %s 的工作区状态", display)
		}
		if !info.IsDir() {
			return 0, nil, fmt.Errorf("子模块 %s 不是可读取的目录，无法确认工作区是否干净", display)
		}
		if !hasDirectGitMarker(full) {
			entries, readErr := os.ReadDir(full)
			if readErr != nil {
				return 0, nil, fmt.Errorf("无法读取子模块 %s 的工作区状态", display)
			}
			if len(entries) > 0 {
				return 1, []string{" ? " + display}, nil
			}
			continue
		}
		lineArgs, readErr := schedulerSubmoduleReadArgs(ctx, binary, full)
		if readErr != nil {
			return 0, nil, fmt.Errorf("子模块 %s：%w", display, readErr)
		}
		subStatus, statusErr := runSchedulerGitRead(ctx, binary,
			append(lineArgs, "-C", full, "status", "--porcelain", "--ignore-submodules=dirty", "--untracked-files=normal")...)
		if statusErr != nil {
			return 0, nil, fmt.Errorf("无法读取子模块 %s 的工作区状态", display)
		}
		dirty, sample := schedulerStatusEntries(subStatus, display+"/")
		if dirty > 0 {
			return dirty, sample, nil
		}
		nested, nestedSample, nestedErr := checkSchedulerSubmoduleTree(ctx, binary, full, display, depth+1)
		if nestedErr != nil || nested > 0 {
			return nested, nestedSample, nestedErr
		}
	}
	return 0, nil, nil
}

func hasDirectGitMarker(dir string) bool {
	// Do not walk parents: an uninitialized submodule must not resolve to the
	// superproject repository above it.
	_, err := os.Lstat(filepath.Join(dir, ".git"))
	return err == nil
}

// schedulerGitlinkCollector parses NUL-delimited ls-files --stage output
// incrementally, retaining only gitlinks under fixed memory limits.
type schedulerGitlinkCollector struct {
	pending   []byte
	paths     []string
	pathBytes int
}

func (c *schedulerGitlinkCollector) Write(p []byte) (int, error) {
	written := len(p)
	for len(p) > 0 {
		if len(c.pending) == 0 {
			if idx := bytes.IndexByte(p, 0); idx >= 0 {
				if err := c.addRecord(p[:idx]); err != nil {
					return 0, err
				}
				p = p[idx+1:]
				continue
			}
			if len(p) > schedulerMaxGitIndexRecordBytes {
				return 0, errors.New("Git 子模块索引记录超过上限")
			}
			c.pending = append(c.pending[:0], p...)
			break
		}
		idx := bytes.IndexByte(p, 0)
		if idx < 0 {
			if len(c.pending)+len(p) > schedulerMaxGitIndexRecordBytes {
				return 0, errors.New("Git 子模块索引记录超过上限")
			}
			c.pending = append(c.pending, p...)
			break
		}
		if len(c.pending)+idx > schedulerMaxGitIndexRecordBytes {
			return 0, errors.New("Git 子模块索引记录超过上限")
		}
		c.pending = append(c.pending, p[:idx]...)
		err := c.addRecord(c.pending)
		c.pending = c.pending[:0]
		if err != nil {
			return 0, err
		}
		p = p[idx+1:]
	}
	return written, nil
}

func (c *schedulerGitlinkCollector) addRecord(record []byte) error {
	if !bytes.HasPrefix(record, []byte("160000 ")) {
		return nil
	}
	tab := bytes.IndexByte(record, '\t')
	if tab < 0 {
		return errors.New("Git 子模块索引格式无效")
	}
	rel := string(record[tab+1:])
	if rel == "" {
		return nil
	}
	if len(c.paths) >= schedulerMaxGitlinks || c.pathBytes+len(rel) > schedulerMaxGitlinkBytes {
		return errors.New("Git 子模块索引超过上限")
	}
	c.paths = append(c.paths, rel)
	c.pathBytes += len(rel)
	return nil
}

func (c *schedulerGitlinkCollector) result() ([]string, error) {
	if len(c.pending) > 0 {
		return nil, errors.New("Git 子模块索引格式无效")
	}
	return c.paths, nil
}

func schedulerGitlinks(ctx context.Context, binary, root string) ([]string, error) {
	cmd := platform.GitReadCommand(ctx, binary, "-C", root, "ls-files", "--stage", "-z")
	collector := &schedulerGitlinkCollector{}
	cmd.Stdout = collector
	if err := platform.RunGit(cmd); err != nil {
		return nil, err
	}
	return collector.result()
}

func schedulerSubmoduleReadArgs(ctx context.Context, binary, dir string) ([]string, error) {
	keys, err := runSchedulerGitRead(ctx, binary, "-C", dir, "config", "--null", "--name-only", "--list")
	if err != nil {
		return nil, errors.New("无法确认 Git 配置")
	}
	for key := range strings.SplitSeq(keys, "\x00") {
		key = strings.ToLower(key)
		if strings.HasPrefix(key, "filter.") && (strings.HasSuffix(key, ".clean") || strings.HasSuffix(key, ".process")) {
			return nil, errors.New("设置了可执行 Git 过滤器，请手动核对 Git 状态")
		}
	}
	// Standard submodules carry core.worktree pointing at their own worktree.
	// Allow it only when Git resolves the worktree back to this exact directory.
	topOut, err := runSchedulerGitRead(ctx, binary, "-C", dir, "rev-parse", "--show-toplevel")
	if err != nil {
		return nil, errors.New("工作目录无法确认，请手动核对 Git 状态")
	}
	top := strings.TrimSuffix(strings.TrimSuffix(topOut, "\n"), "\r")
	if top == "" || !filepath.IsAbs(top) {
		return nil, errors.New("工作目录无法确认，请手动核对 Git 状态")
	}
	wantInfo, wantErr := os.Stat(dir)
	gotInfo, gotErr := os.Stat(top)
	if wantErr != nil || gotErr != nil || !os.SameFile(wantInfo, gotInfo) {
		return nil, errors.New("工作目录被重定向，请手动核对 Git 状态")
	}
	return platform.GitLineEndingArgs(ctx, binary, dir), nil
}

func isNotARepository(stderr string) bool {
	lower := strings.ToLower(stderr)
	return strings.Contains(lower, "not a git repository") || strings.Contains(lower, "不是 git 仓库")
}
