//go:build !windows

package platform

import (
	"os"
	"os/exec"
	"syscall"
)

// GitExecutable uses PATH on Unix.
func GitExecutable() string { return "git" }

// StartGit puts the command and any helpers in an independent process group.
// The caller must Wait and release the returned resources.
func StartGit(cmd *exec.Cmd) (func(), error) {
	if cmd.SysProcAttr == nil {
		cmd.SysProcAttr = &syscall.SysProcAttr{}
	}
	cmd.SysProcAttr.Setpgid = true
	cmd.Cancel = func() error {
		err := syscall.Kill(-cmd.Process.Pid, syscall.SIGKILL)
		if err == syscall.ESRCH {
			return os.ErrProcessDone
		}
		return err
	}
	if err := cmd.Start(); err != nil {
		return nil, err
	}
	return func() {}, nil
}
