package platform

import (
	"context"
	"os/exec"
	"syscall"

	"golang.org/x/sys/windows"
)

// BackgroundCommand runs a helper without creating a console, even when the
// parent is a GUI application or a detached resident. Do not set SW_HIDE here:
// a helper can still present an explicitly requested native file dialog.
func BackgroundCommand(ctx context.Context, name string, args ...string) *exec.Cmd {
	cmd := exec.CommandContext(ctx, name, args...)
	cmd.SysProcAttr = &syscall.SysProcAttr{CreationFlags: windows.CREATE_NO_WINDOW}
	return cmd
}
