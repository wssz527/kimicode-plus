//go:build !darwin && !linux

package tomlcfg

func AtomicSwapInDir(dirPath, nameA, nameB string) error {
	return ErrAtomicSwapUnsupported
}
