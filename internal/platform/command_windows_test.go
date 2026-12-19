package platform

import (
	"bufio"
	"bytes"
	"context"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"

	"golang.org/x/sys/windows"
)

func testCommandExecutable(t *testing.T) string {
	t.Helper()
	exe, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	return exe
}

// The test binary is itself a console program, just like git.exe. Exercise
// CreateProcess for real, including argument quoting and pipe inheritance.
func TestWindowsCommandHelper(t *testing.T) {
	switch os.Getenv("KCP_TEST_COMMAND") {
	case "console":
		hwnd, _, _ := windows.NewLazySystemDLL("kernel32.dll").NewProc("GetConsoleWindow").Call()
		fmt.Printf("%d:%s", hwnd, os.Args[len(os.Args)-1])
		fmt.Fprint(os.Stderr, "stderr")
		os.Exit(0)
	case "parent":
		cmd := exec.Command(testCommandExecutable(t), "-test.run=^TestWindowsCommandHelper$")
		cmd.Env = append(os.Environ(), "KCP_TEST_COMMAND=descendant")
		cmd.Stdout, cmd.Stderr = os.Stdout, os.Stderr
		if err := cmd.Run(); err != nil {
			t.Fatal(err)
		}
	case "descendant":
		fmt.Println(os.Getpid())
		time.Sleep(30 * time.Second)
	}
}

func TestBackgroundCommandNoConsole(t *testing.T) {
	const arg = `C:\中文 空格\%TEMP%\`
	for _, git := range []bool{false, true} {
		ctx, cancel := context.WithTimeout(t.Context(), 15*time.Second)
		defer cancel()
		cmd := BackgroundCommand(ctx, testCommandExecutable(t), "-test.run=^TestWindowsCommandHelper$", "--", arg)
		cmd.Env = append(os.Environ(), "KCP_TEST_COMMAND=console")
		var stdout, stderr bytes.Buffer
		cmd.Stdout, cmd.Stderr = &stdout, &stderr
		run := cmd.Run
		if git {
			run = func() error { return RunGit(cmd) }
		}
		if err := run(); err != nil || stdout.String() != "0:"+arg || stderr.String() != "stderr" {
			t.Fatalf("git=%v: stdout=%q stderr=%q err=%v", git, stdout.String(), stderr.String(), err)
		}
	}
}

func TestGitCancellationReapsDescendant(t *testing.T) {
	ctx, cancel := context.WithTimeout(t.Context(), 15*time.Second)
	defer cancel()
	cmd := BackgroundCommand(ctx, testCommandExecutable(t), "-test.run=^TestWindowsCommandHelper$")
	cmd.Env = append(os.Environ(), "KCP_TEST_COMMAND=parent")
	out, err := cmd.StdoutPipe()
	if err != nil {
		t.Fatal(err)
	}
	closeJob, err := StartGit(cmd)
	if err != nil {
		t.Fatal(err)
	}
	defer closeJob()
	line, err := bufio.NewReader(out).ReadString('\n')
	if err != nil {
		t.Fatal(err)
	}
	pid, err := strconv.ParseUint(strings.TrimSpace(line), 10, 32)
	if err != nil {
		t.Fatal(err)
	}
	handle, err := windows.OpenProcess(windows.SYNCHRONIZE, false, uint32(pid))
	if err != nil {
		t.Fatal(err)
	}
	defer windows.CloseHandle(handle)
	cancel()
	if err := cmd.Wait(); err == nil {
		t.Fatal("cancelled process unexpectedly succeeded")
	}
	if result, err := windows.WaitForSingleObject(handle, 3000); err != nil || result != windows.WAIT_OBJECT_0 {
		t.Fatalf("descendant still running: wait=%v err=%v", result, err)
	}
}

func TestGitExecutableNativeFallback(t *testing.T) {
	root := t.TempDir()
	for _, key := range []string{"ProgramFiles", "ProgramW6432", "ProgramFiles(x86)", "LOCALAPPDATA"} {
		t.Setenv(key, root)
	}
	t.Setenv("PATH", root)
	t.Chdir(t.TempDir())
	t.Setenv("GODEBUG", "execerrdot=0")
	if err := os.WriteFile("git.exe", nil, 0600); err != nil {
		t.Fatal(err)
	}
	if got := GitExecutable(); got != "" {
		t.Fatalf("resolved git in working directory: %q", got)
	}
	native := filepath.Join(root, "Git", "cmd", "git.exe")
	if err := os.MkdirAll(filepath.Dir(native), 0700); err != nil {
		t.Fatal(err)
	}
	for _, path := range []string{filepath.Join(root, "git.cmd"), native} {
		if err := os.WriteFile(path, nil, 0600); err != nil {
			t.Fatal(err)
		}
	}
	if got := GitExecutable(); got != native {
		t.Fatalf("native fallback = %q, want %q", got, native)
	}
	preferred := filepath.Join(root, "git.exe")
	if err := os.WriteFile(preferred, nil, 0600); err != nil {
		t.Fatal(err)
	}
	if got := GitExecutable(); got != preferred {
		t.Fatalf("PATH native executable = %q, want %q", got, preferred)
	}
}
