package platform

import (
	"fmt"
	"os/exec"
	"sync"
	"syscall"
	"unsafe"

	"golang.org/x/sys/windows"
)

// StartGit binds Git to a private kill-on-close job before its first instruction.
// In particular, a Git for Windows launcher may immediately start another exe.
// The caller must Wait and release the returned resources.
func StartGit(cmd *exec.Cmd) (func(), error) {
	job, err := windows.CreateJobObject(nil, nil)
	if err != nil {
		return nil, err
	}
	closeTree := sync.OnceFunc(func() { _ = windows.CloseHandle(job) })
	var limits windows.JOBOBJECT_EXTENDED_LIMIT_INFORMATION
	limits.BasicLimitInformation.LimitFlags = windows.JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
	if _, err := windows.SetInformationJobObject(job, windows.JobObjectExtendedLimitInformation,
		uintptr(unsafe.Pointer(&limits)), uint32(unsafe.Sizeof(limits))); err != nil {
		closeTree()
		return nil, err
	}
	if cmd.SysProcAttr == nil {
		cmd.SysProcAttr = &syscall.SysProcAttr{}
	}
	cmd.SysProcAttr.CreationFlags |= windows.CREATE_NO_WINDOW | windows.CREATE_SUSPENDED
	// A context cancellation during Start cannot close the job while we bind it.
	ready := make(chan struct{})
	cmd.Cancel = func() error {
		<-ready
		closeTree()
		return nil
	}
	if err := cmd.Start(); err != nil {
		close(ready)
		closeTree()
		return nil, err
	}
	var bindErr error
	err = cmd.Process.WithHandle(func(h uintptr) {
		bindErr = windows.AssignProcessToJobObject(job, windows.Handle(h))
	})
	if err == nil {
		err = bindErr
	}
	if err == nil {
		err = resumeGitThread(uint32(cmd.Process.Pid))
	}
	close(ready)
	if err != nil {
		// Never leave an unbound, suspended process behind.
		_ = cmd.Process.Kill()
		closeTree()
		_ = cmd.Wait()
		return nil, fmt.Errorf("start Git process tree: %w", err)
	}
	return closeTree, nil
}

// os/exec closes the initial thread handle. While the child is suspended its
// sole thread can be opened by ID. Check ownership again on the open handle.
func resumeGitThread(pid uint32) error {
	snapshot, err := windows.CreateToolhelp32Snapshot(windows.TH32CS_SNAPTHREAD, 0)
	if err != nil {
		return err
	}
	defer windows.CloseHandle(snapshot)
	var thread windows.ThreadEntry32
	thread.Size = uint32(unsafe.Sizeof(thread))
	for err := windows.Thread32First(snapshot, &thread); ; err = windows.Thread32Next(snapshot, &thread) {
		if err != nil {
			return err
		}
		if thread.OwnerProcessID != pid {
			continue
		}
		handle, err := windows.OpenThread(windows.THREAD_SUSPEND_RESUME|windows.THREAD_QUERY_LIMITED_INFORMATION, false, thread.ThreadID)
		if err != nil {
			return err
		}
		defer windows.CloseHandle(handle)
		owner, _, _ := getProcessIDOfThread.Call(uintptr(handle))
		if uint32(owner) != pid {
			return fmt.Errorf("Git thread owner changed")
		}
		_, err = windows.ResumeThread(handle)
		return err
	}
}

var getProcessIDOfThread = windows.NewLazySystemDLL("kernel32.dll").NewProc("GetProcessIdOfThread")
