//go:build windows

package plugins

import (
	"os/exec"
	"sync"
	"syscall"
	"unsafe"
)

// workspaceWindowsNullPath is the NUL device, git's per-invocation sink for the
// global config and attributes file on Windows.
const workspaceWindowsNullPath = "NUL"

// setGitProcessGroup has no per-process-group notion to set on Windows: the
// kill-on-close Job Object attached after Start is the tree reclamation
// mechanism here.
func setGitProcessGroup(cmd *exec.Cmd) {}

var (
	kernel32DLL          = syscall.NewLazyDLL("kernel32.dll")
	procCreateJobObjectW = kernel32DLL.NewProc("CreateJobObjectW")
	procSetInfoJobObject = kernel32DLL.NewProc("SetInformationJobObject")
	procAssignProcToJob  = kernel32DLL.NewProc("AssignProcessToJobObject")
	procOpenProcess      = kernel32DLL.NewProc("OpenProcess")
	procCloseHandle      = kernel32DLL.NewProc("CloseHandle")
	procTerminateJob     = kernel32DLL.NewProc("TerminateJobObject")
)

const (
	jobObjectExtendedLimitInformationClass = 9 // JobObjectExtendedLimitInformation
	jobObjectLimitKillOnJobClose           = 0x2000
	processSetQuota                        = 0x0100
	processTerminate                       = 0x0001
	invalidHandleValue                     = ^uintptr(0)
)

// jobObjectBasicLimitInfo mirrors JOBOBJECTBASICLIMITINFORMATION. The uintptr
// fields keep the 64-bit pointer-sized layout the C struct has on both amd64
// and arm64.
type jobObjectBasicLimitInfo struct {
	PerProcessUserTimeLimit  int64
	PerJobUserTimeLimit      int64
	LimitFlags               uint32
	MinimumWorkingSetSize    uintptr
	MaximumWorkingSetSize    uintptr
	ActiveProcessLimit       uint32
	Affinity                 uintptr
	PriorityClass            uint32
	UILimits                 uint32
}

// ioCounters mirrors JOBOBJECT_IO_COUNTERS.
type ioCounters struct {
	ReadOperationCount  uint64
	WriteOperationCount uint64
	OtherOperationCount uint64
	ReadTransferCount   uint64
	WriteTransferCount  uint64
	OtherTransferCount  uint64
}

// jobObjectExtendedLimitInfo mirrors JOBOBJECTEXTENDED_LIMITINFORMATION.
type jobObjectExtendedLimitInfo struct {
	BasicLimitInformation jobObjectBasicLimitInfo
	IoInfo                ioCounters
	ProcessMemoryLimit    uintptr
	JobMemoryLimit        uintptr
	PeakProcessMemoryUsed uintptr
	PeakJobMemoryUsed     uintptr
}

// gitJobHandle owns one kill-on-close Job Object bound to a running bounded
// git command. terminate() is idempotent and safe to call from cmd.Cancel,
// from the post-Wait cleanup, and from both at once.
type gitJobHandle struct {
	mu         sync.Mutex
	job        uintptr
	terminated bool
}

// terminate kills every process in the job and closes the job handle. Closing
// the handle is what makes the kill stick even if a spawned grandchild keeps
// running under a second event loop.
func (h *gitJobHandle) terminate() {
	if h == nil {
		return
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.terminated {
		return
	}
	h.terminated = true
	if h.job != 0 {
		procTerminateJob.Call(h.job, 1)
		procCloseHandle.Call(h.job)
		h.job = 0
	}
}

// gitJobRegistry records the Job Object each started bounded git command is
// bound to, so cmd.Cancel and the timeout path can terminate the whole tree
// the moment cancellation fires instead of waiting for the post-Wait cleanup
// that only runs after the stdout pipe reaches EOF.
var gitJobRegistry sync.Map

// attachGitProcessTreePlatform binds the freshly started git process to a
// kill-on-close Job Object, so terminating the job (or closing its handle)
// reclaims the direct child together with any helper it spawned. The returned
// cleanup terminates the job and releases the handle; it must be idempotent.
func attachGitProcessTreePlatform(cmd *exec.Cmd) func() {
	if cmd == nil || cmd.Process == nil {
		return func() {}
	}
	job, _, _ := procCreateJobObjectW.Call(0, 0)
	if job == 0 || job == invalidHandleValue {
		return func() {}
	}
	var limits jobObjectExtendedLimitInfo
	limits.BasicLimitInformation.LimitFlags = jobObjectLimitKillOnJobClose
	if r1, _, _ := procSetInfoJobObject.Call(
		job,
		uintptr(jobObjectExtendedLimitInformationClass),
		uintptr(unsafe.Pointer(&limits)),
		unsafe.Sizeof(limits),
	); r1 == 0 {
		procCloseHandle.Call(job)
		return func() {}
	}
	handle, _, openErr := procOpenProcess.Call(processSetQuota|processTerminate, 0, uintptr(cmd.Process.Pid))
	if handle == 0 || openErr != nil && openErr != syscall.Errno(0) {
		procCloseHandle.Call(job)
		return func() {}
	}
	if r1, _, _ := procAssignProcToJob.Call(job, handle); r1 == 0 {
		procCloseHandle.Call(handle)
		procCloseHandle.Call(job)
		return func() {}
	}
	procCloseHandle.Call(handle)
	bound := &gitJobHandle{job: job}
	gitJobRegistry.Store(cmd, bound)
	return func() {
		gitJobRegistry.Delete(cmd)
		bound.terminate()
	}
}

// killGitProcessTree terminates the job the bounded runner attached to — and
// with it the whole spawned process tree — immediately, then kills the direct
// child as a belt-and-braces fallback for the case where the job attach did
// not take.
func killGitProcessTree(cmd *exec.Cmd) {
	if cmd == nil {
		return
	}
	if stored, ok := gitJobRegistry.Load(cmd); ok {
		gitJobRegistry.Delete(cmd)
		stored.(*gitJobHandle).terminate()
	}
	if cmd.Process != nil {
		_ = cmd.Process.Kill()
	}
}
