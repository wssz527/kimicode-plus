//go:build !windows

package tomlcfg

import "os"

func replaceConfigEntry(root *os.Root, name string, _, _ configVersion) error {
	return root.Rename(name, "config.toml")
}
