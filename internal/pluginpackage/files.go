package pluginpackage

import (
	"path"
	"strings"
)

func IsRuntimeFile(name string) bool {
	switch path.Base(name) {
	case "AGENTS.md", "README.md", "RELEASE_NOTES.md", ".DS_Store":
		return false
	}
	return !strings.HasSuffix(name, ".map")
}
