package platform

import (
	"context"
	"os"
	"os/exec"
	"runtime"
	"strings"
	"time"
)

var gitReadArgs = []string{
	"--no-optional-locks",
	"--literal-pathspecs",
	"-c", "core.fsmonitor=false",
	"-c", "core.untrackedCache=false",
	"-c", "core.hooksPath=",
	"-c", "core.pager=cat",
	"-c", "core.sshCommand=false",
	"-c", "core.editor=false",
	"-c", "core.askPass=",
	"-c", "credential.helper=",
	"-c", "diff.external=",
}

// GitEnvironment prevents an inherited GIT_DIR, GIT_WORK_TREE or inline
// configuration from redirecting a command away from the requested repository.
// Plugin workspace reads apply a stricter allowlist of their own.
func GitEnvironment() []string {
	environ := os.Environ()
	env := make([]string, 0, len(environ)+5)
	for _, entry := range environ {
		key, _, ok := strings.Cut(entry, "=")
		if !ok {
			continue
		}
		upper := strings.ToUpper(key)
		if strings.HasPrefix(upper, "GIT_") || upper == "LC_ALL" || upper == "LANG" || upper == "LANGUAGE" {
			continue
		}
		env = append(env, entry)
	}
	return append(env,
		"GIT_TERMINAL_PROMPT=0",
		"GIT_OPTIONAL_LOCKS=0",
		"GIT_PAGER=cat",
		"LC_ALL=C",
		"LANG=C",
	)
}

// GitReadCommand is the common non-interactive launcher for session diffs
// and scheduler preflight. Plugin workspace reads use an isolated shadow index.
func GitReadCommand(ctx context.Context, binary string, args ...string) *exec.Cmd {
	fullArgs := make([]string, 0, len(gitReadArgs)+len(args))
	fullArgs = append(fullArgs, gitReadArgs...)
	if runtime.GOOS == "windows" {
		fullArgs = append(fullArgs, "-c", "core.longpaths=true")
	}
	fullArgs = append(fullArgs, args...)
	cmd := BackgroundCommand(ctx, binary, fullArgs...)
	cmd.WaitDelay = 500 * time.Millisecond
	cmd.Env = append(GitEnvironment(), "GIT_CONFIG_NOSYSTEM=1", "GIT_CONFIG_GLOBAL="+os.DevNull, "GIT_ATTR_NOSYSTEM=1")
	return cmd
}

// RunGit bounds the lifetime of helper processes as well as Git itself.
// The caller configures arguments, environment and output before calling it.
func RunGit(cmd *exec.Cmd) error {
	if cmd.WaitDelay == 0 {
		cmd.WaitDelay = 500 * time.Millisecond
	}
	closeTree, err := StartGit(cmd)
	if err != nil {
		return err
	}
	defer closeTree()
	return cmd.Wait()
}
