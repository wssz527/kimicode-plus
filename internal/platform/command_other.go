//go:build !windows

package platform

import (
	"context"
	"os/exec"
)

// BackgroundCommand preserves the normal process and terminal semantics on Unix.
func BackgroundCommand(ctx context.Context, name string, args ...string) *exec.Cmd {
	return exec.CommandContext(ctx, name, args...)
}
