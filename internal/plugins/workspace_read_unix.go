//go:build !windows

package plugins

import (
	"os/exec"
	"syscall"
)

// workspaceWindowsNullPath only matters on the windows build; on every other
// platform the cross-platform /dev/null sink is the value.
const workspaceWindowsNullPath = "/dev/null"

// setGitProcessGroup runs git in its own process group so a timeout or
// cancellation can kill git together with any external helper it spawned
// (filters, textconv, fsmonitor daemons).
func setGitProcessGroup(cmd *exec.Cmd) {
	if cmd.SysProcAttr == nil {
		cmd.SysProcAttr = &syscall.SysProcAttr{}
	}
	cmd.SysProcAttr.Setpgid = true
}

// attachGitProcessTreePlatform is a no-op on unix: the process group set above
// already covers the whole tree for the negative-group signal.
func attachGitProcessTreePlatform(cmd *exec.Cmd) func() {
	return func() {}
}

// killGitProcessTree signals the whole negative process group. On the darwin
// build this uses SIGKILL; a plain SIGTERM would give a hostile filter time to
// keep running under a second event loop.
func killGitProcessTree(cmd *exec.Cmd) {
	if cmd == nil || cmd.Process == nil {
		return
	}
	_ = syscall.Kill(-cmd.Process.Pid, syscall.SIGKILL)
}
