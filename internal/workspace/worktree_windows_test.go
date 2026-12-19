package workspace

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"enhancedkimi/internal/platform"
)

func TestWorktreeRejectsWindowsDeviceAndAliasedNames(t *testing.T) {
	workspace := &Workspace{dispatch: func(func() error) error {
		t.Fatal("invalid worktree reached Git")
		return nil
	}}
	mux := http.NewServeMux()
	workspace.Register(mux)
	for _, name := range []string{"CON", "nul.txt", "LPT1.dev", "branch."} {
		data, _ := json.Marshal(map[string]string{"repository": t.TempDir(), "name": name, "ref": "HEAD"})
		req := httptest.NewRequest(http.MethodPost, "/enhance/v1/workspace/worktrees", strings.NewReader(string(data)))
		req.Header.Set("Content-Type", "application/json")
		out := httptest.NewRecorder()
		mux.ServeHTTP(out, req)
		if out.Code != http.StatusUnprocessableEntity || !strings.Contains(out.Body.String(), "INVALID_WORKTREE") {
			t.Fatalf("%s: %d %s", name, out.Code, out.Body.String())
		}
	}
}

func TestWorktreeCreatesInsideRepositoryWithMissingOrExistingParent(t *testing.T) {
	for _, test := range []struct {
		name           string
		createExisting bool
	}{
		{name: "missing-parent"},
		{name: "existing-parent", createExisting: true},
	} {
		t.Run(test.name, func(t *testing.T) {
			repository := newWorktreeTestRepository(t)
			if test.createExisting {
				if err := os.Mkdir(filepath.Join(repository, worktreesDirectoryName), 0o700); err != nil {
					t.Fatal(err)
				}
			}
			workspace := &Workspace{dispatch: func(run func() error) error { return run() }}
			out := postWorktreeTestRequest(t, workspace, repository, test.name)
			if out.Code != http.StatusCreated {
				t.Fatalf("%d %s", out.Code, out.Body.String())
			}
			var response struct {
				Path string `json:"path"`
			}
			if err := json.Unmarshal(out.Body.Bytes(), &response); err != nil {
				t.Fatal(err)
			}
			target := filepath.Join(repository, worktreesDirectoryName, test.name)
			if filepath.Clean(response.Path) != filepath.Clean(target) {
				t.Fatalf("path = %q, want %q", response.Path, target)
			}
			content, err := os.ReadFile(filepath.Join(target, "README.txt"))
			if err != nil || strings.ReplaceAll(string(content), "\r\n", "\n") != "workspace fixture\n" {
				t.Fatalf("worktree content = %q, %v", content, err)
			}
		})
	}
}

func TestWorktreeRejectsJunctionParentBeforeDispatch(t *testing.T) {
	repository := t.TempDir()
	outside := t.TempDir()
	createWorktreeTestJunction(t, filepath.Join(repository, worktreesDirectoryName), outside)
	calls := 0
	workspace := &Workspace{dispatch: func(run func() error) error {
		calls++
		return run()
	}}
	out := postWorktreeTestRequest(t, workspace, repository, "escaped")
	if out.Code != http.StatusUnprocessableEntity || !strings.Contains(out.Body.String(), "INVALID_WORKTREE") {
		t.Fatalf("%d %s", out.Code, out.Body.String())
	}
	if calls != 0 {
		t.Fatalf("dispatch calls = %d, want 0", calls)
	}
	assertWorktreeTestDirectoryEmpty(t, outside)
}

func TestWorktreeRejectsJunctionTargetBeforeDispatch(t *testing.T) {
	repository := t.TempDir()
	outside := t.TempDir()
	parent := filepath.Join(repository, worktreesDirectoryName)
	if err := os.Mkdir(parent, 0o700); err != nil {
		t.Fatal(err)
	}
	createWorktreeTestJunction(t, filepath.Join(parent, "escaped"), outside)
	calls := 0
	workspace := &Workspace{dispatch: func(run func() error) error {
		calls++
		return run()
	}}
	out := postWorktreeTestRequest(t, workspace, repository, "escaped")
	if out.Code != http.StatusUnprocessableEntity || !strings.Contains(out.Body.String(), "INVALID_WORKTREE") {
		t.Fatalf("%d %s", out.Code, out.Body.String())
	}
	if calls != 0 {
		t.Fatalf("dispatch calls = %d, want 0", calls)
	}
	assertWorktreeTestDirectoryEmpty(t, outside)
}

func TestWorktreeRechecksParentInsideDispatch(t *testing.T) {
	repository := newWorktreeTestRepository(t)
	outside := t.TempDir()
	parent := filepath.Join(repository, worktreesDirectoryName)
	workspace := &Workspace{dispatch: func(run func() error) error {
		createWorktreeTestJunction(t, parent, outside)
		return run()
	}}
	out := postWorktreeTestRequest(t, workspace, repository, "escaped")
	if out.Code != http.StatusUnprocessableEntity || !strings.Contains(out.Body.String(), "INVALID_WORKTREE") {
		t.Fatalf("%d %s", out.Code, out.Body.String())
	}
	assertWorktreeTestDirectoryEmpty(t, outside)
}

func TestWorktreeGuardDetectsTargetReplacementAfterPreparation(t *testing.T) {
	repository := t.TempDir()
	outside := t.TempDir()
	parent := filepath.Join(repository, worktreesDirectoryName)
	guard, err := prepareWorktreeLocation(repository, "escaped")
	if err != nil {
		t.Fatal(err)
	}
	defer guard.close()
	target := filepath.Join(parent, "escaped")
	if err := os.Mkdir(target, 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.Remove(target); err != nil {
		t.Fatal(err)
	}
	createWorktreeTestJunction(t, target, outside)
	if err := guard.verify(); !errors.Is(err, errUnsafeWorktreeLocation) {
		t.Fatalf("verify error = %v, want unsafe worktree location", err)
	}
	assertWorktreeTestDirectoryEmpty(t, outside)
}

func postWorktreeTestRequest(t *testing.T, workspace *Workspace, repository, name string) *httptest.ResponseRecorder {
	t.Helper()
	mux := http.NewServeMux()
	workspace.Register(mux)
	data, err := json.Marshal(map[string]string{"repository": repository, "name": name, "ref": "HEAD"})
	if err != nil {
		t.Fatal(err)
	}
	req := httptest.NewRequest(http.MethodPost, "/enhance/v1/workspace/worktrees", strings.NewReader(string(data)))
	req.Header.Set("Content-Type", "application/json")
	out := httptest.NewRecorder()
	mux.ServeHTTP(out, req)
	return out
}

func newWorktreeTestRepository(t *testing.T) string {
	t.Helper()
	repository := t.TempDir()
	runWorktreeTestGit(t, "-C", repository, "init", "-q")
	if err := os.WriteFile(filepath.Join(repository, "README.txt"), []byte("workspace fixture\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	runWorktreeTestGit(t, "-C", repository, "add", "README.txt")
	runWorktreeTestGit(t, "-C", repository,
		"-c", "user.name=Workspace Test", "-c", "user.email=workspace@example.invalid",
		"commit", "--no-gpg-sign", "-qm", "init")
	return repository
}

func runWorktreeTestGit(t *testing.T, args ...string) {
	t.Helper()
	git := platform.GitExecutable()
	if git == "" {
		t.Skip("Git executable not found")
	}
	command := platform.BackgroundCommand(context.Background(), git, args...)
	command.Env = append(platform.GitEnvironment(),
		"GIT_CONFIG_GLOBAL="+os.DevNull,
		"GIT_CONFIG_NOSYSTEM=1",
		"GIT_ATTR_NOSYSTEM=1",
	)
	var output bytes.Buffer
	command.Stdout = &output
	command.Stderr = &output
	if err := platform.RunGit(command); err != nil {
		t.Fatalf("git %v: %v\n%s", args, err, output.String())
	}
}

func createWorktreeTestJunction(t *testing.T, link, target string) {
	t.Helper()
	shell := os.Getenv("ComSpec")
	if shell == "" {
		shell = "cmd.exe"
	}
	command := platform.BackgroundCommand(context.Background(), shell, "/d", "/c", "mklink", "/J", link, target)
	var output bytes.Buffer
	command.Stdout = &output
	command.Stderr = &output
	if err := command.Run(); err != nil {
		t.Fatalf("create junction %s -> %s: %v\n%s", link, target, err, output.String())
	}
}

func assertWorktreeTestDirectoryEmpty(t *testing.T, directory string) {
	t.Helper()
	entries, err := os.ReadDir(directory)
	if err != nil {
		t.Fatal(err)
	}
	if len(entries) != 0 {
		t.Fatalf("%s contains unexpected entry %q", directory, entries[0].Name())
	}
}
