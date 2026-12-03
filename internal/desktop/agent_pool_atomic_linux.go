//go:build linux

package desktop

import (
	"errors"
	"syscall"

	"golang.org/x/sys/unix"
)

func atomicSwapInDir(dirPath, nameA, nameB string) error {
	dirfd, err := unix.Open(dirPath, unix.O_RDONLY|unix.O_DIRECTORY|unix.O_NOFOLLOW, 0)
	if err != nil {
		return err
	}
	defer unix.Close(dirfd)
	if err := unix.Renameat2(dirfd, nameA, dirfd, nameB, unix.RENAME_EXCHANGE); err != nil {
		if errors.Is(err, syscall.ENOTSUP) || errors.Is(err, syscall.EINVAL) || errors.Is(err, syscall.ENOSYS) {
			return errAtomicSwapUnsupported
		}
		return err
	}
	return nil
}
