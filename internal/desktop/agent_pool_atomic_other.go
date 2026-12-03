//go:build !darwin && !linux

package desktop

func atomicSwapInDir(dirPath, nameA, nameB string) error {
	return errAtomicSwapUnsupported
}
