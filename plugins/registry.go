package plugins

import (
	"io/fs"
	"strings"

	"enhancedkimi/internal/pluginpackage"
)

func BundledPlugins() (map[string]map[string][]byte, error) {
	entries, err := bundledFS.ReadDir(".")
	if err != nil {
		return nil, err
	}
	out := make(map[string]map[string][]byte, len(entries))
	for _, entry := range entries {
		dir := entry.Name()
		files := map[string][]byte{}
		if err := fs.WalkDir(bundledFS, dir, func(name string, item fs.DirEntry, err error) error {
			if err != nil || item.IsDir() || !pluginpackage.IsRuntimeFile(name) {
				return err
			}
			data, err := bundledFS.ReadFile(name)
			if err != nil {
				return err
			}
			files[strings.TrimPrefix(name, dir+"/")] = data
			return nil
		}); err != nil {
			return nil, err
		}
		out["kimicode-plus."+dir] = files
	}
	return out, nil
}
