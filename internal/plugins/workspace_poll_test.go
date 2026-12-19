package plugins

import (
	"encoding/json"
	"os"
	"os/exec"
	"path/filepath"
	"testing"
	"time"

	"enhancedkimi/internal/platform"
)

func TestWorkspaceWorktreesStatusBarPolling(t *testing.T) {
	git, err := exec.LookPath(platform.GitExecutable())
	if err != nil {
		t.Skip("Git is required")
	}
	base := t.TempDir()
	repo := filepath.Join(base, "项目 空格")
	init := platform.BackgroundCommand(t.Context(), git, "init", "-q", "-b", "main", repo)
	init.Env = sanitizedGitEnv()
	if out, err := init.CombinedOutput(); err != nil {
		t.Fatalf("git init: %v %s", err, out)
	}
	const filename = "新的 文件.txt"
	if err := os.WriteFile(filepath.Join(repo, filename), []byte("new"), 0600); err != nil {
		t.Fatal(err)
	}
	t.Setenv("LANGUAGE", "zh_CN")
	t.Setenv("GIT_DIR", filepath.Join(repo, ".git"))
	for _, tc := range []struct {
		path   string
		status bool
	}{{base, false}, {repo, false}, {repo, true}, {base, false}, {repo, false}} {
		payload, _ := json.Marshal(map[string]any{"path": tc.path, "includeStatus": tc.status})
		got, err := new(Manager).workspaceWorktrees(t.Context(), payload)
		if err != nil {
			t.Fatal(err)
		}
		resp := got.(map[string]any)
		if resp["isGitRepo"] != (tc.path == repo) || resp["truncated"] != false {
			t.Fatalf("poll %+v: %+v", tc, resp)
		}
		if tc.path != repo {
			continue
		}
		trees := resp["worktrees"].([]WorkspaceWorktree)
		if len(trees) != 1 || trees[0].Branch != "main" || trees[0].Missing {
			t.Fatalf("branch: %+v", trees)
		}
		tree := trees[0]
		if tc.status {
			if tree.UntrackedCount != 1 || len(tree.ModifiedFiles) != 1 || tree.ModifiedFiles[0] != filename {
				t.Fatalf("status: %+v", tree)
			}
		} else if tree.DirtyCount != 0 || len(tree.ModifiedFiles) != 0 {
			t.Fatalf("unexpected status when includeStatus=false: %+v", tree)
		}
	}
}

func TestWorkspaceStatusPreservesCRLFSettings(t *testing.T) {
	git, err := exec.LookPath(platform.GitExecutable())
	if err != nil {
		t.Skip("Git unavailable")
	}
	home := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("XDG_CONFIG_HOME", home)
	if err := os.WriteFile(filepath.Join(home, ".gitconfig"), []byte("[core]\n autocrlf = false\n autocrlf = on\n eol = crlf\n"), 0600); err != nil {
		t.Fatal(err)
	}
	repo := t.TempDir()
	run := func(args ...string) {
		t.Helper()
		cmd := platform.BackgroundCommand(t.Context(), git, append([]string{"-C", repo}, args...)...)
		cmd.Env = platform.GitEnvironment()
		if out, err := cmd.CombinedOutput(); err != nil {
			t.Fatalf("%v: %v %s", args, err, out)
		}
	}
	run("init", "-q")
	file := filepath.Join(repo, "lines.txt")
	write := func(text string) {
		t.Helper()
		if err := os.WriteFile(file, []byte(text), 0600); err != nil {
			t.Fatal(err)
		}
	}
	write("a\r\nb\r\n")
	run("add", "lines.txt")
	run("-c", "user.name=Test", "-c", "user.email=test@example.invalid", "-c", "commit.gpgsign=false", "-c", "core.hooksPath=", "commit", "-qm", "init")
	// Force Git to compare bytes even when the original timestamp is cached.
	write("a\r\nb\r\n")
	stamp := time.Now().Add(-time.Hour)
	if err := os.Chtimes(file, stamp, stamp); err != nil {
		t.Fatal(err)
	}
	if got := inspectWorktreeStatus(t.Context(), repo); got.truncated || got.dirtyCount != 0 {
		t.Fatalf("CRLF-only false positive: %+v", got)
	}
	write("changed\r\nb\r\n")
	if got := inspectWorktreeStatus(t.Context(), repo); got.truncated || got.unstagedCount != 1 {
		t.Fatalf("real change missing: %+v", got)
	}
}
