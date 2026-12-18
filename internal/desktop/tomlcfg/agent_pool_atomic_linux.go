//go:build linux

package tomlcfg

import (
	"errors"
	"syscall"

	"golang.org/x/sys/unix"
)

func AtomicSwapInDir(dirPath, nameA, nameB string) error {
	dirfd, err := unix.Open(dirPath, unix.O_RDONLY|unix.O_DIRECTORY|unix.O_NOFOLLOW, 0)
	if err != nil {
		return err
	}
	defer unix.Close(dirfd)
	if err := unix.Renameat2(dirfd, nameA, dirfd, nameB, unix.RENAME_EXCHANGE); err != nil {
		if errors.Is(err, syscall.ENOTSUP) || errors.Is(err, syscall.EINVAL) || errors.Is(err, syscall.ENOSYS) {
			return ErrAtomicSwapUnsupported
		}
		return err
	}
	return nil
}
