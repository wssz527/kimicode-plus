package platform

import (
	"os"
	"path/filepath"
)

// GitExecutable prefers the user's native Git. A resident started by a GUI can
// have a stale PATH after Git for Windows is installed. Never launch a batch
// shim via cmd.exe or search relative to the current workspace.
func GitExecutable() string {
	for _, dir := range filepath.SplitList(os.Getenv("PATH")) {
		if !filepath.IsAbs(dir) {
			continue
		}
		path := filepath.Join(dir, "git.exe")
		if info, err := os.Stat(path); err == nil && info.Mode().IsRegular() {
			return path
		}
	}
	for _, location := range []struct{ root, subdir string }{
		{"ProgramFiles", "Git"},
		{"ProgramW6432", "Git"},
		{"ProgramFiles(x86)", "Git"},
		{"LOCALAPPDATA", `Programs\Git`},
	} {
		root := os.Getenv(location.root)
		if !filepath.IsAbs(root) {
			continue
		}
		path := filepath.Join(root, location.subdir, "cmd", "git.exe")
		if info, err := os.Stat(path); err == nil && info.Mode().IsRegular() {
			return path
		}
	}
	// An empty name fails closed even when GODEBUG=execerrdot=0.
	return ""
}
