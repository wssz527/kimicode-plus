package desktop

import (
	"bytes"
	"errors"
	"fmt"
	"strings"
	"testing"
)

func TestAttachStatusAcceptsUnsetSafeMode(t *testing.T) {
	service := &NativeService{}
	service.UseAttach(AttachConfig{DataDir: t.TempDir()})
	if service.isSafe() {
		t.Fatal("an unset safe mode callback reported safe mode enabled")
	}
	status := service.attachStatus(t.Context())
	if status["available"] != false {
		t.Fatalf("attach should be unavailable without configuration: %+v", status)
	}
	service.safe = func() bool { return true }
	host := service.attachStatus(t.Context())["host"].(map[string]any)
	if host["canReopen"] != false {
		t.Fatalf("safe mode allowed reopening the host: %+v", host)
	}
}

func fuseBinary(version byte, fuses string) []byte {
	var buffer bytes.Buffer
	buffer.WriteString("prefix-bytes-before-the-sentinel")
	buffer.WriteString(fuseSentinelPrefix)
	buffer.WriteString(fuseSentinelSuffix)
	buffer.WriteByte(version)
	buffer.WriteByte(byte(len(fuses)))
	buffer.WriteString(fuses)
	buffer.WriteString("suffix")
	return buffer.Bytes()
}

func TestInspectorFuseAcceptsEnabledSignal(t *testing.T) {
	// Electron 45 layout observed on this machine: version 1, 9 fuses, and the
	// node inspector signal fuse at index 3 reads '1'.
	if err := InspectorFuse(fuseBinary(1, "101100001")); err != nil {
		t.Fatalf("enabled fuse rejected: %v", err)
	}
}

func TestInspectorFuseRejectsDisabledSignal(t *testing.T) {
	err := InspectorFuse(fuseBinary(1, "101000001"))
	if !errors.Is(err, ErrInspectorDisabled) {
		t.Fatalf("disabled signal fuse was accepted: %v", err)
	}
}

func TestInspectorFuseRejectsUnknownLayout(t *testing.T) {
	cases := map[string][]byte{
		"no sentinel":     []byte("nothing here"),
		"wrong version":   fuseBinary(2, "101100001"),
		"truncated block": fuseBinary(1, "101"),
		"non-ascii fuse":  fuseBinary(1, "101\x00\0000001"),
		"empty binary":    {},
	}
	for name, binary := range cases {
		if err := InspectorFuse(binary); !errors.Is(err, ErrUnknownFuseLayout) {
			t.Fatalf("%s: expected unknown layout, got %v", name, err)
		}
	}
}

func TestIsDebugInstanceSkipsTestLaunches(t *testing.T) {
	executable := KimiExecutable
	for _, command := range []string{
		executable + " --user-data-dir=/tmp/isolated",
		executable + " --remote-debugging-port=9222",
		executable + " --inspect=9229",
		executable + " --no-sandbox --user-data-dir=/tmp/other --foo",
	} {
		if !IsDebugInstance(command) {
			t.Fatalf("debug instance accepted: %s", command)
		}
	}
	for _, command := range []string{
		executable,
		executable + " --no-first-run",
		executable + " --lang=zh-Hans",
	} {
		if IsDebugInstance(command) {
			t.Fatalf("normal instance rejected: %s", command)
		}
	}
}

func TestParseMainPIDAcceptsDockLaunchWithoutProfile(t *testing.T) {
	executable := KimiExecutable
	output := []byte(" 201 1 " + executable + "\n 202 201 " + executable + " --type=renderer\n")
	pid, err := parseMainPID(output, executable, "")
	if err != nil || pid != 201 {
		t.Fatalf("dock launch not discovered: pid=%d err=%v", pid, err)
	}
	// A profile filter still narrows the match to the isolated instance.
	output = []byte(" 201 1 " + executable + "\n 203 1 " + executable + " --user-data-dir=/tmp/isolated\n")
	pid, err = parseMainPID(output, executable, "/tmp/isolated")
	if err != nil || pid != 203 {
		t.Fatalf("profile filter failed: pid=%d err=%v", pid, err)
	}
	if _, err = parseMainPID(output, executable, "/tmp/absent"); err == nil {
		t.Fatal("absent profile matched an instance")
	}
}

func TestParseMainPIDRefusesAmbiguousHosts(t *testing.T) {
	executable := KimiExecutable
	output := []byte(" 301 1 " + executable + "\n 302 1 " + executable + "\n")
	if _, err := parseMainPID(output, executable, ""); err == nil || !strings.Contains(err.Error(), "2") {
		t.Fatalf("two main processes were accepted: %v", err)
	}
}

func psLines(lines ...string) []byte {
	return []byte(strings.Join(lines, "\n"))
}

func TestParseMainPIDsIgnorePluginNodeChildren(t *testing.T) {
	executable := KimiExecutable
	main := 401
	output := psLines(
		fmt.Sprintf(" %d 1 "+executable, main),
		fmt.Sprintf(" 402 %d "+executable+" ./bin/kimi-datasource.mjs", main),
		fmt.Sprintf(" 403 %d "+executable+" ./bin/kimi-datasource.mjs", main),
		fmt.Sprintf(" 404 %d "+executable+" --type=utility --utility-sub-type=node.mojom.NodeService", main),
	)
	pid, err := parseMainPID(output, executable, "")
	if err != nil || pid != main {
		t.Fatalf("plugin node children were counted as hosts: pid=%d err=%v", pid, err)
	}
}

func TestParseMainPIDsIgnoreOrphanScriptChild(t *testing.T) {
	executable := KimiExecutable
	output := psLines(
		" 501 1 "+executable,
		" 502 1 "+executable+" ./bin/kimi-datasource.mjs",
	)
	pid, err := parseMainPID(output, executable, "")
	if err != nil || pid != 501 {
		t.Fatalf("orphan script child rejected the main host: pid=%d err=%v", pid, err)
	}
}

func TestParseMainPIDsIgnoreNodeArgumentLaunches(t *testing.T) {
	executable := KimiExecutable
	output := psLines(
		" 601 1 "+executable,
		" 602 1 "+executable+" --no-warnings ./bin/kimi-datasource.mjs",
		" 603 1 "+executable+" --max-old-space-size=4096 ./bin/foo.mjs",
		" 604 1 "+executable+" -e console.log(1)",
		" 605 1 "+executable+" --eval=1",
		" 606 601 "+executable+" --frozen-intrinsics",
		" 607 1 "+executable+" --require=/tmp/hook.js",
	)
	pid, err := parseMainPID(output, executable, "")
	if err != nil || pid != 601 {
		t.Fatalf("node-style children were counted as hosts: pid=%d err=%v", pid, err)
	}
}

func TestParseMainPIDAcceptsMacOSLaunchArguments(t *testing.T) {
	executable := KimiExecutable
	for _, rest := range []string{
		"-psn_0_123456",
		"--no-first-run",
		"--lang=zh-Hans",
		"--no-first-run --lang=zh-Hans",
	} {
		output := []byte(" 701 1 " + executable + " " + rest + "\n")
		if pid, err := parseMainPID(output, executable, ""); err != nil || pid != 701 {
			t.Fatalf("normal launch args rejected (%s): pid=%d err=%v", rest, pid, err)
		}
	}
}

func TestParseMainPIDMatchesSpacedProfilePaths(t *testing.T) {
	executable := KimiExecutable
	spaced := "/Users/alice/Application Support/kimi isolated"
	output := psLines(
		" 801 1 "+executable+" --user-data-dir="+spaced+" --no-first-run",
		" 802 1 "+executable+" --user-data-dir "+spaced,
	)
	if pid, err := parseMainPID(output, executable, spaced); err == nil || pid != 0 {
		t.Fatalf("two spaced-profile hosts must stay ambiguous: pid=%d err=%v", pid, err)
	}
	output = psLines(
		" 801 1 " + executable + " --user-data-dir=" + spaced + " --no-first-run",
	)
	if pid, err := parseMainPID(output, executable, spaced); err != nil || pid != 801 {
		t.Fatalf("spaced inline profile not matched: pid=%d err=%v", pid, err)
	}
	output = psLines(
		" 802 1 " + executable + " --user-data-dir " + spaced,
	)
	if pid, err := parseMainPID(output, executable, spaced); err != nil || pid != 802 {
		t.Fatalf("spaced two-token profile not matched: pid=%d err=%v", pid, err)
	}
	output = psLines(
		" 803 1 "+executable+" --user-data-dir=/tmp/isolated",
		" 804 1 "+executable+" --user-data-dir=/tmp/space prefix -psn_0_123456",
		" 805 1 "+executable+" --foo--user-data-dir=/tmp/isolated",
	)
	if pid, err := parseMainPID(output, executable, "/tmp/iso"); err == nil {
		t.Fatalf("partial profile path matched: pid=%d", pid)
	}
	if pid, err := parseMainPID(output, executable, "/tmp/space"); err == nil {
		t.Fatalf("space-split profile prefix matched: pid=%d", pid)
	}
	if pid, err := parseMainPID(output, executable, "/tmp/space prefix"); err != nil || pid != 804 {
		t.Fatalf("spaced profile before single-dash flag not matched: pid=%d err=%v", pid, err)
	}
	if pid, err := parseMainPID(output, executable, "/tmp/isolated"); err != nil || pid != 803 {
		t.Fatalf("exact profile not matched: pid=%d err=%v", pid, err)
	}
}

func TestParseMainPIDsHandleLongUnrelatedPSLine(t *testing.T) {
	executable := KimiExecutable
	longLine := " 999 1 /usr/bin/java " + strings.Repeat("a", 80*1024)
	output := psLines(
		longLine,
		" 1010 1 "+executable,
	)
	if pid, err := parseMainPID(output, executable, ""); err != nil || pid != 1010 {
		t.Fatalf("long unrelated ps line truncated scan: pid=%d err=%v", pid, err)
	}
}

func TestParseMainPIDsTerminalLaunchedIsolatedHostCountsAsMain(t *testing.T) {
	executable := KimiExecutable
	output := psLines(
		" 901 1 "+executable,
		" 902 9000 "+executable+" --user-data-dir=/tmp/isolated",
	)
	if _, err := parseMainPID(output, executable, ""); err == nil || !strings.Contains(err.Error(), "2") {
		t.Fatalf("terminal-launched isolated host must keep two mains: %v", err)
	}
	if pid, err := parseMainPID(output, executable, "/tmp/isolated"); err != nil || pid != 902 {
		t.Fatalf("isolated profile did not select its host: pid=%d err=%v", pid, err)
	}
}

func TestParseMainPIDsSkipMalformedLines(t *testing.T) {
	executable := KimiExecutable
	output := psLines(
		" 1001 1 "+executable,
		" 1002 "+executable,
		" not-a-pid 1 "+executable,
		" 1004 not-a-ppid "+executable,
		" 0 1 "+executable,
		" 1006 -1 "+executable,
		"",
		"   ",
		" 1007 1",
	)
	pid, err := parseMainPID(output, executable, "")
	if err != nil || pid != 1001 {
		t.Fatalf("malformed lines broke discovery: pid=%d err=%v", pid, err)
	}
}

func TestParseProcessIdentityReadsStartTimeAndOwner(t *testing.T) {
	line := []byte("  512  501 Sun Nov 16 10:11:12 2026 /Applications/Kimi Code.app/Contents/MacOS/Kimi Code\n")
	info, err := parseProcessIdentity(line)
	if err != nil {
		t.Fatal(err)
	}
	if info.PID != 512 || info.UID != 501 {
		t.Fatalf("identity misread: %+v", info)
	}
	if info.Started != "Sun Nov 16 10:11:12 2026" {
		t.Fatalf("start time lost: %q", info.Started)
	}
	// The executable contains spaces, so it must be reassembled from the tail.
	if info.Executable != KimiExecutable {
		t.Fatalf("executable misread: %q", info.Executable)
	}
	if _, err = parseProcessIdentity([]byte("")); err == nil {
		t.Fatal("empty identity accepted")
	}
	if _, err = parseProcessIdentity([]byte("not-a-pid 501 Sun Nov 16 10:11:12 2026 /x")); err == nil {
		t.Fatal("garbage identity accepted")
	}
}

func TestInspectorDeadlineExpressionGuardsProcessAndCloses(t *testing.T) {
	expression := inspectorDeadlineExpression(4242)
	if !strings.Contains(expression, "process.pid!==4242") {
		t.Fatal("deadline expression does not pin the process")
	}
	if !strings.Contains(expression, "12000") {
		t.Fatal("deadline window is not the 12s budget")
	}
	if !strings.Contains(expression, "inspector.close()") && !strings.Contains(expression, "inspector.close") {
		t.Fatal("deadline expression does not close the inspector")
	}
	// The deadline must be armed before any identity read returns.
	if !strings.HasPrefix(expression, "(()=>{if(process.pid!==") {
		t.Fatalf("identity guard does not run first: %s", expression)
	}
	closeExpression := closeInspectorExpression(4242)
	if !strings.Contains(closeExpression, "process.pid===4242") {
		t.Fatal("close expression is not pinned to the host")
	}
	if !strings.Contains(closeExpression, "clearTimeout") {
		t.Fatal("close expression leaves the deadline armed")
	}
}

func TestConsentIsRequiredForTheDailyInstance(t *testing.T) {
	if ErrConsentRequired == nil {
		t.Fatal("missing consent error")
	}
	// The consent text must say what will happen, not just that access is denied.
	message := ErrConsentRequired.Error()
	for _, fragment := range []string{"日常客户端", "界面", "授权"} {
		if !strings.Contains(message, fragment) {
			t.Fatalf("consent message missing %q: %s", fragment, message)
		}
	}
}
