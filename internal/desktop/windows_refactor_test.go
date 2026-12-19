package desktop

import (
	"bytes"
	"context"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"reflect"
	"slices"
	"strings"
	"testing"
	"time"
	"unicode/utf16"
)

func TestWindowsRefactorThirteenDefects(t *testing.T) {
	t.Run("01_display_icon_quotes_comma_index_and_environment", func(t *testing.T) {
		t.Setenv("EKD_M6_ROOT", `D:\Apps,Kimi`)
		for input, want := range map[string]string{
			`"D:\Apps,Kimi\Kimi Code.exe",-1`:    `D:\Apps,Kimi\Kimi Code.exe`,
			`D:\Apps\Kimi Code\Kimi Code.exe,-1`: `D:\Apps\Kimi Code\Kimi Code.exe`,
			`D:\Apps\Kimi Code\Kimi Code.exe,+2`: `D:\Apps\Kimi Code\Kimi Code.exe`,
			`"%EKD_M6_ROOT%\Kimi Code.exe",0`:    `D:\Apps,Kimi\Kimi Code.exe`,
			`"D:\Apps\Kimi Code.exe"`:            `D:\Apps\Kimi Code.exe`,
			`D:\Apps\Kimi Code`:                  `D:\Apps\Kimi Code\Kimi Code.exe`,
			`\\NAS\Tools\Kimi Code.exe,0`:        `\\NAS\Tools\Kimi Code.exe`,
			// UNC 目录候选必须保留 \\server\share 根，不能被裁成相对路径。
			`\\NAS\Tools`: `\\NAS\Tools\Kimi Code.exe`,
			// 扩展 UNC（\\?\UNC\...）原样保留并追加 exe。
			`\\?\UNC\server\share\dir`: `\\?\UNC\server\share\dir\Kimi Code.exe`,
		} {
			if got := windowsInstallationCandidate(input); !WindowsPathEqual(got, want) {
				t.Errorf("windowsInstallationCandidate(%q) = %q, want %q", input, got, want)
			}
		}
	})

	t.Run("02_vbs_utf16_bom_environment_and_argument_escaping", func(t *testing.T) {
		args := []string{`D:\工具\enhanced-kimi.exe`, "launch", "--data-dir", `D:\数据,%TEMP%\`, "--kimi-home", `D:\Home\"quoted"`}
		script := renderWindowsVBScript(args, false)
		encoded, err := EncodeWindowsVBScript(script)
		if err != nil {
			t.Fatal(err)
		}
		if len(encoded) < 4 || encoded[0] != 0xff || encoded[1] != 0xfe || len(encoded)%2 != 0 {
			t.Fatalf("launcher script is not UTF-16LE BOM: %x", encoded)
		}
		decoded, err := decodeWindowsVBScript(encoded)
		if err != nil || decoded != script {
			t.Fatalf("UTF-16LE round trip failed: %v", err)
		}
		if strings.Contains(decoded, "shell.ExpandEnvironmentStrings") {
			t.Errorf("launcher script must not double-expand environment variables via ExpandEnvironmentStrings:\n%s", decoded)
		}
		for _, want := range []string{"%EKD_ARG_0%", "%EKD_ARG_5%", `D:\工具\enhanced-kimi.exe`, `D:\数据,%TEMP%\`} {
			if !strings.Contains(decoded, want) {
				t.Errorf("launcher script lost %q:\n%s", want, decoded)
			}
		}
		// P2-2：portable 转义必须与 syscall.EscapeArg 逐字节等价，尤其
		// “无空格末尾反斜杠不翻倍不加引号”和内嵌引号的 CRT 规则。
		for input, want := range map[string]string{
			`D:\Data\`:           `D:\Data\`,
			`D:\Dir with space\`: `"D:\Dir with space\\"`,
			`a"b`:                `a\"b`,
			`a\"b`:               `a\\\"b`,
			`a b`:                `"a b"`,
			`plain`:              `plain`,
		} {
			if got := windowsEscapeArgumentPortable(input); got != want {
				t.Errorf("portable escape %q = %q, want %q", input, got, want)
			}
		}
		if got := windowsEscapeArgument(`D:\Dir with space\`); got != `"D:\Dir with space\\"` {
			t.Errorf("trailing backslash escaping = %q", got)
		}
	})

	t.Run("03_lease_fast_path_skips_powershell_mocked_local_reference", func(t *testing.T) {
		// 本地为照（mock closure，非 Windows 原生实测）：验证分层快路径在有效
		// lease 时不触达慢路径并在失效后恢复；Toolhelp32+PEB 的真实时延必须
		// 在 Windows 实机测量，这里只做结构性预算对照。
		previousFast, previousSlow := windowsFastDiscovery, windowsSlowDiscovery
		t.Cleanup(func() { windowsFastDiscovery, windowsSlowDiscovery = previousFast, previousSlow })
		dir := t.TempDir()
		_, _, configPath, _ := WindowsLauncherPaths(dir)
		if err := os.MkdirAll(filepath.Dir(configPath), 0o700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(configPath, []byte(`{"kimiExecutable":"D:\\Apps\\Kimi Code.exe"}`), 0o600); err != nil {
			t.Fatal(err)
		}
		slowCalls := 0
		windowsFastDiscovery = func(_ context.Context, _ string, _ windowsDiscoveryIntent) (windowsDiscoverPayload, error) {
			cfg, err := ReadWindowsLauncherConfig(dir)
			if err != nil || cfg == nil || cfg.KimiExecutable == "" {
				return windowsDiscoverPayload{}, os.ErrNotExist
			}
			return windowsDiscoverPayload{SID: "S-1-5-21-1", SessionID: 1}, nil
		}
		windowsSlowDiscovery = func(context.Context) (windowsDiscoverPayload, error) {
			slowCalls++
			time.Sleep(120 * time.Millisecond)
			return windowsDiscoverPayload{SID: "slow"}, nil
		}
		// Warm up once before timing so page-cache / -race first-call jitter on
		// slow CI VMs does not distort the structural fast-vs-slow comparison.
		if _, err := windowsDiscoverWithFastPath(context.Background(), dir, windowsDiscoverLeased); err != nil {
			t.Fatalf("fast path warmup failed: %v", err)
		}
		started := time.Now()
		payload, err := windowsDiscoverWithFastPath(context.Background(), dir, windowsDiscoverLeased)
		fastElapsed := time.Since(started)
		if err != nil || payload.SID != "S-1-5-21-1" || slowCalls != 0 {
			t.Fatalf("fast path missed: payload=%+v err=%v slowCalls=%d", payload, err, slowCalls)
		}
		// The 30ms budget is structural: if the fast path ever reached the slow
		// path the 120ms sleep would blow it. The absolute number is a local
		// mock reference, not a Windows-native measurement.
		if fastElapsed >= 30*time.Millisecond {
			t.Fatalf("mocked fast path exceeded the local 30ms structural budget: %s", fastElapsed)
		}
		baseline := 120 * time.Millisecond
		if float64(baseline)/float64(fastElapsed) < 10 {
			t.Fatalf("controlled local baseline/mock ratio below 10x: baseline=%s fast=%s", baseline, fastElapsed)
		}
		t.Logf("本地模拟对照：fast=%s simulated PowerShell baseline=%s ratio=%.1fx（Windows 原生实测待验）", fastElapsed, baseline, float64(baseline)/float64(fastElapsed))
		windowsFastDiscovery = func(context.Context, string, windowsDiscoveryIntent) (windowsDiscoverPayload, error) {
			return windowsDiscoverPayload{}, os.ErrNotExist
		}
		if payload, err := windowsDiscoverWithFastPath(context.Background(), dir, windowsDiscoverLeased); err != nil || payload.SID != "slow" || slowCalls != 1 {
			t.Fatalf("invalid fast path did not recover through slow discovery: payload=%+v err=%v slowCalls=%d", payload, err, slowCalls)
		}
	})

	t.Run("03b_isolated_profile_degrades_lease_to_full_enumeration", func(t *testing.T) {
		// 有效租约只携带日常实例；隔离 profile 选择必然 0 命中，发现层必须
		// 降级为全量枚举（仍不先 PowerShell）而不是报“找到 0 个”。
		previousFast, previousSlow := windowsFastDiscovery, windowsSlowDiscovery
		t.Cleanup(func() { windowsFastDiscovery, windowsSlowDiscovery = previousFast, previousSlow })
		daily := WindowsProcessInfo{
			PID: 100, ParentProcessID: 10, SessionID: 1, OwnerSID: "S-1-5-21-1",
			Executable:  `D:\Apps\Kimi Code\Kimi Code.exe`,
			CommandLine: `"D:\Apps\Kimi Code\Kimi Code.exe" --remote-debugging-port=9222`,
			Started:     "2026-12-09T10:00:00Z",
		}
		isolated := daily
		isolated.PID, isolated.CommandLine = 200,
			`"D:\Apps\Kimi Code\Kimi Code.exe" --remote-debugging-port=9222 --user-data-dir="D:\Profiles\Iso"`
		slowCalls := 0
		windowsFastDiscovery = func(_ context.Context, _ string, intent windowsDiscoveryIntent) (windowsDiscoverPayload, error) {
			switch intent {
			case windowsDiscoverLeased:
				// 有效租约：只返回被租约的日常实例。
				return windowsDiscoverPayload{SID: "S-1-5-21-1", SessionID: 1, Processes: []WindowsProcessInfo{daily}}, nil
			case windowsDiscoverFull:
				return windowsDiscoverPayload{SID: "S-1-5-21-1", SessionID: 1, Processes: []WindowsProcessInfo{daily, isolated}}, nil
			default:
				return windowsDiscoverPayload{}, errors.New("unknown intent")
			}
		}
		windowsSlowDiscovery = func(context.Context) (windowsDiscoverPayload, error) {
			slowCalls++
			return windowsDiscoverPayload{}, errors.New("slow path must not run")
		}
		// 隔离 profile：租约快路径被跳过，直接全量枚举并命中隔离实例。
		_, matches, err := selectWindowsMainProcessesDiscovered(context.Background(), "D:\\Data", `D:\Profiles\Iso`, `D:\Apps\Kimi Code\Kimi Code.exe`)
		if err != nil || len(matches) != 1 || matches[0].PID != 200 || slowCalls != 0 {
			t.Fatalf("isolated profile was truncated by the lease fast path: matches=%+v err=%v slowCalls=%d", matches, err, slowCalls)
		}
		// 日常 profile：租约快路径直接命中日常实例，不降级。
		_, matches, err = selectWindowsMainProcessesDiscovered(context.Background(), "D:\\Data", "", `D:\Apps\Kimi Code\Kimi Code.exe`)
		if err != nil || len(matches) != 1 || matches[0].PID != 100 || slowCalls != 0 {
			t.Fatalf("daily profile lost the leased fast path: matches=%+v err=%v slowCalls=%d", matches, err, slowCalls)
		}
		// 日常 profile 但租约进程无法满足选择（0 命中）：降级全量枚举，仍不先 PowerShell。
		windowsFastDiscovery = func(_ context.Context, _ string, intent windowsDiscoveryIntent) (windowsDiscoverPayload, error) {
			switch intent {
			case windowsDiscoverLeased:
				stale := daily
				stale.Executable = `E:\Gone\Kimi Code.exe`
				stale.CommandLine = `"E:\Gone\Kimi Code.exe" --remote-debugging-port=9222`
				return windowsDiscoverPayload{SID: "S-1-5-21-1", SessionID: 1, Processes: []WindowsProcessInfo{stale}}, nil
			case windowsDiscoverFull:
				return windowsDiscoverPayload{SID: "S-1-5-21-1", SessionID: 1, Processes: []WindowsProcessInfo{isolated}}, nil
			default:
				return windowsDiscoverPayload{}, errors.New("unknown intent")
			}
		}
		_, matches, err = selectWindowsMainProcessesDiscovered(context.Background(), "D:\\Data", "", `D:\Apps\Kimi Code\Kimi Code.exe`)
		if err != nil || len(matches) != 1 || matches[0].PID != 200 || slowCalls != 0 {
			t.Fatalf("empty lease selection did not degrade to full enumeration: matches=%+v err=%v slowCalls=%d", matches, err, slowCalls)
		}
	})

	t.Run("04_launcher_lease_binds_full_process_identity", func(t *testing.T) {
		proc := windowsAttachTestProc(44, "2026-12-09T10:00:00.123456Z")
		proc.SessionID = 2
		lease := &WindowsLauncherState{PID: proc.PID, OwnerSID: proc.OwnerSID, SessionID: proc.SessionID,
			Executable: proc.Executable, Started: "2026-12-09T10:00:00.1234560Z", DebugPort: 9222, LaunchedByUs: true}
		if !windowsLauncherOwnsProcess(lease, proc) {
			t.Fatal("equivalent timestamps must identify the same process")
		}
		for name, mutate := range map[string]func(*WindowsProcessInfo){
			"pid":        func(p *WindowsProcessInfo) { p.PID++ },
			"owner":      func(p *WindowsProcessInfo) { p.OwnerSID = "S-1-5-21-other" },
			"session":    func(p *WindowsProcessInfo) { p.SessionID++ },
			"started":    func(p *WindowsProcessInfo) { p.Started = "2026-12-09T10:00:01Z" },
			"executable": func(p *WindowsProcessInfo) { p.Executable = `E:\Other\Kimi Code.exe` },
		} {
			changed := proc
			mutate(&changed)
			if windowsLauncherOwnsProcess(lease, changed) {
				t.Errorf("lease accepted changed %s", name)
			}
		}
		// P1-1（R2）：租约与运行进程的启动时间可能来自不同序列化来源——
		// PowerShell 'o' 固定 7 位小数 vs 原生 RFC3339Nano 去尾零。等值判定
		// 必须走 hostStartedEqual，否则约 1/10 的有效租约被误判过期后删除，
		// 用户日常实例被当成调试实例拒绝接入。
		if windowsLauncherLeaseExpired(lease, []WindowsProcessInfo{proc}) {
			t.Error("mixed-precision equivalent start time was judged expired")
		}
		reused := proc
		reused.Started = "2026-12-09T10:00:01.0000001Z"
		if !windowsLauncherLeaseExpired(lease, []WindowsProcessInfo{reused}) {
			t.Error("PID reuse with a different start time kept the lease alive")
		}
		if err := VerifyWindowsProcessIdentity(proc, proc); err != nil {
			t.Fatalf("identical process failed identity re-check: %v", err)
		}
		psFormat := proc
		psFormat.Started = "2026-12-09T10:00:00.1234560Z"
		if err := VerifyWindowsProcessIdentity(proc, psFormat); err != nil {
			t.Fatalf("mixed-format start time failed identity re-check: %v", err)
		}
		if err := VerifyWindowsProcessIdentity(proc, reused); err == nil {
			t.Fatal("PID reuse with a different start time passed identity re-check")
		}
	})

	t.Run("05_command_line_parent_and_open_target_filtering", func(t *testing.T) {
		sid := "S-1-5-21-1"
		exe := `D:\Apps\Kimi Code\Kimi Code.exe`
		started := "2026-12-09T10:00:00Z"
		base := WindowsProcessInfo{PID: 100, ParentProcessID: 10, SessionID: 1, OwnerSID: sid, Executable: exe, Started: started}
		for name, tc := range map[string]struct {
			command string
			matched bool
		}{
			"quoted":           {`"` + exe + `" --remote-debugging-port=9222`, true},
			"unquoted spaces":  {exe + ` --remote-debugging-port=9222`, true},
			"flag value path":  {`"` + exe + `" --user-data-dir "D:\Profiles\One"`, true},
			"opened directory": {`"` + exe + `" "D:\Open Me"`, false},
			"opened protocol":  {`"` + exe + `" kimi-code://session/1`, false},
			"internal script":  {`"` + exe + `" ./bin/helper.mjs`, false},
			"electron helper":  {`"` + exe + `" --type=renderer`, false},
		} {
			t.Run(name, func(t *testing.T) {
				proc := base
				proc.CommandLine = tc.command
				matches, err := SelectWindowsMainProcesses(sid, []WindowsProcessInfo{proc}, exe, "")
				if err != nil || (len(matches) == 1) != tc.matched {
					t.Fatalf("matched=%v want=%v err=%v matches=%+v", len(matches) == 1, tc.matched, err, matches)
				}
			})
		}
		child := base
		child.PID, child.ParentProcessID = 101, 100
		child.CommandLine = `"` + exe + `"`
		base.CommandLine = `"` + exe + `" --remote-debugging-port=9222`
		matches, err := SelectWindowsMainProcesses(sid, []WindowsProcessInfo{base, child}, exe, "")
		if err != nil || len(matches) != 1 || matches[0].PID != 100 {
			t.Fatalf("child process was not filtered by ParentProcessId: matches=%+v err=%v", matches, err)
		}
	})

	t.Run("06_path_equivalence_covers_dot_unc_short_names_and_junctions", func(t *testing.T) {
		previous := windowsFinalPathNative
		t.Cleanup(func() { windowsFinalPathNative = previous })
		canonical := map[string]string{
			`D:\Apps\KIMI~1\Kimi Code.exe`: `D:\Apps\Kimi Code\Kimi Code.exe`,
			`D:\Junction\Kimi Code.exe`:    `D:\Apps\Kimi Code\Kimi Code.exe`,
			`D:\Scoop\shims\Kimi Code.exe`: `D:\Apps\Kimi Code\Kimi Code.exe`,
		}
		windowsFinalPathNative = func(candidate string) (string, error) {
			if final, ok := canonical[cleanWindowsPath(candidate)]; ok {
				return final, nil
			}
			return "", os.ErrNotExist
		}
		for _, pair := range [][2]string{
			{`D:\Apps\Kimi Code\Kimi Code.exe`, `D:\Apps\Kimi Code\sub\..\Kimi Code.exe`},
			{`\\NAS\Tools\Kimi Code.exe`, `//nas/tools/kimi code.exe`},
			{`D:\Apps\Kimi Code\Kimi Code.exe`, `D:\Apps\KIMI~1\Kimi Code.exe`},
			{`D:\Apps\Kimi Code\Kimi Code.exe`, `D:\Junction\Kimi Code.exe`},
			{`D:\Apps\Kimi Code\Kimi Code.exe`, `D:\Scoop\shims\Kimi Code.exe`},
		} {
			if !WindowsPathEqual(pair[0], pair[1]) {
				t.Errorf("equivalent paths differ: %q vs %q", pair[0], pair[1])
			}
		}
		if WindowsPathEqual(`D:\Apps\Kimi Code.exe`, `E:\Apps\Kimi Code.exe`) {
			t.Fatal("different volumes compared equal")
		}
		if got, err := WindowsExecutablePath(`D:\Apps\Kimi Code`, false); err != nil || !WindowsPathEqual(got, `D:\Apps\Kimi Code\Kimi Code.exe`) {
			t.Fatalf("omitted exe was not normalized: %q %v", got, err)
		}
		// P2-4：盘符相对根（单前导反斜杠）与扩展 UNC 不能被规范化丢弃。
		if got := cleanWindowsPath(`\Apps\Kimi Code.exe`); got != `\Apps\Kimi Code.exe` {
			t.Errorf("drive-relative rooted path lost its root: %q", got)
		}
		if got := cleanWindowsPath(`\\?\UNC\server\share\dir`); got != `\\?\UNC\server\share\dir` {
			t.Errorf("extended UNC path was not preserved: %q", got)
		}
		// R5 观察项：扩展长度盘符形态按卷元素保留，不再被丢成 \\?\C。
		if got := cleanWindowsPath(`\\?\C:\Apps\Kimi Code.exe`); got != `\\?\C:\Apps\Kimi Code.exe` {
			t.Errorf("extended-length drive path was corrupted: %q", got)
		}
		if got := cleanWindowsPath(`\\?\C:\Apps\Sub\..\Kimi Code.exe`); got != `\\?\C:\Apps\Kimi Code.exe` {
			t.Errorf("extended-length drive path did not resolve ..: %q", got)
		}
		if got := cleanWindowsPath(`\\.\PhysicalDrive0`); got != `\\.\PhysicalDrive0` {
			t.Errorf("device form was rewritten: %q", got)
		}
		if got := joinWindowsPath(`\\NAS\Tools`, `Kimi Code.exe`); got != `\\NAS\Tools\Kimi Code.exe` {
			t.Errorf("UNC directory candidate lost its root: %q", got)
		}
		if got := joinWindowsPath(`D:\Apps`, `Kimi Code.exe`); got != `D:\Apps\Kimi Code.exe` {
			t.Errorf("drive-rooted join broke: %q", got)
		}
	})

	t.Run("07_profile_filter_precedes_expected_executable_and_binary_is_verified", func(t *testing.T) {
		sid := "S-1-5-21-1"
		oldExe, newExe := `D:\Old\Kimi Code.exe`, `E:\New\Kimi Code.exe`
		profileA, profileB := `D:\Profiles\A`, `D:\Profiles\B`
		started := "2026-12-09T10:00:00Z"
		procs := []WindowsProcessInfo{
			{PID: 1, SessionID: 1, OwnerSID: sid, Executable: oldExe, CommandLine: `"` + oldExe + `" --user-data-dir="` + profileA + `"`, Started: started},
			{PID: 2, SessionID: 1, OwnerSID: sid, Executable: newExe, CommandLine: `"` + newExe + `" --user-data-dir="` + profileB + `"`, Started: started},
		}
		matches, err := SelectWindowsMainProcesses(sid, procs, newExe, profileB)
		if err != nil || len(matches) != 1 || matches[0].PID != 2 {
			t.Fatalf("profile/expected executable ordering failed: matches=%+v err=%v", matches, err)
		}
		matches, err = SelectWindowsMainProcesses(sid, procs, oldExe, profileB)
		if err != nil || len(matches) != 0 {
			t.Fatalf("stale expected executable was not filtered: matches=%+v err=%v", matches, err)
		}
		badBinary := filepath.Join(t.TempDir(), WindowsKimiExecutableName)
		if err := os.WriteFile(badBinary, []byte("not a PE"), 0o600); err != nil {
			t.Fatal(err)
		}
		if _, err := VerifyWindowsBinaryFile(badBinary); !errors.Is(err, ErrWindowsInvalidPE) {
			t.Fatalf("unverified binary was accepted: %v", err)
		}
	})

	t.Run("08_missing_vbs_marks_residual_takeover_recoverable", func(t *testing.T) {
		dir := t.TempDir()
		_, scriptPath, _, _ := WindowsLauncherPaths(dir)
		manifest := WindowsShortcutManifest{Version: 1, Enabled: true, LauncherScript: scriptPath,
			Entries: []WindowsShortcutBackup{{OriginalPath: filepath.Join(dir, "Kimi Code.lnk")}}}
		raw, _ := json.Marshal(manifest)
		if err := os.MkdirAll(filepath.Dir(windowsShortcutManifestPath(dir)), 0o700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(windowsShortcutManifestPath(dir), raw, 0o600); err != nil {
			t.Fatal(err)
		}
		state := WindowsLauncherStatus(dir)
		if state.Enabled || !state.NeedsMigration || state.Note == "" {
			t.Fatalf("missing VBS was not reported as residual takeover: %+v", state)
		}
	})

	t.Run("09_restore_never_overwrites_shortcut_repointed_elsewhere", func(t *testing.T) {
		root := t.TempDir()
		t.Setenv("SystemRoot", root)
		wscript := filepath.Join(root, "System32", "wscript.exe")
		if err := os.MkdirAll(filepath.Dir(wscript), 0o700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(wscript, []byte("host"), 0o600); err != nil {
			t.Fatal(err)
		}
		dir := t.TempDir()
		dataDir := filepath.Join(dir, "data")
		lnk := filepath.Join(dir, "Kimi Code.lnk")
		original := []byte("ORIGINAL")
		if err := os.WriteFile(lnk, original, 0o600); err != nil {
			t.Fatal(err)
		}
		backend := &fakeShortcutBackend{shortcuts: []WindowsShortcutInfo{{Path: lnk, TargetPath: `D:\Kimi Code.exe`}}}
		cfg := WindowsLauncherConfig{DataDir: dataDir, Executable: `D:\enhanced-kimi.exe`, KimiExecutable: `D:\Kimi Code.exe`, AllowDailyInstance: true}
		if _, _, err := InstallWindowsLauncherAndShortcuts(cfg, backend); err != nil {
			t.Fatal(err)
		}
		current := []byte("NEW-DISK-SHORTCUT")
		if err := os.WriteFile(lnk, current, 0o600); err != nil {
			t.Fatal(err)
		}
		state, count, err := restoreWindowsShortcuts(dataDir, &managedShortcutBackend{fakeShortcutBackend: backend, managed: false})
		if err != nil || count != 0 || state.Enabled {
			t.Fatalf("unmanaged shortcut restore result: state=%+v count=%d err=%v", state, count, err)
		}
		got, _ := os.ReadFile(lnk)
		if !bytes.Equal(got, current) {
			t.Fatalf("restore overwrote a shortcut moved to another installation: %q", got)
		}
		// 受管快捷方式的逐字恢复：写回已校验的原始备份字节（保留 RunAsUser
		// 位与未知扩展数据块），而不是字段重写。
		managedRestore := &managedShortcutBackend{fakeShortcutBackend: backend, managed: true}
		if _, count, err := restoreWindowsShortcuts(dataDir, managedRestore); err != nil || count != 1 {
			t.Fatalf("managed shortcut restore failed: count=%d err=%v", count, err)
		}
		restoredBytes, err := os.ReadFile(lnk)
		if err != nil || !bytes.Equal(restoredBytes, original) {
			t.Fatalf("restore did not write back the verified backup bytes: %q err=%v", restoredBytes, err)
		}
	})

	t.Run("10_onedrive_allusers_taskbar_and_dynamic_wscript", func(t *testing.T) {
		root := t.TempDir()
		t.Setenv("SystemRoot", root)
		t.Setenv("APPDATA", filepath.Join(root, "AppData"))
		t.Setenv("ProgramData", filepath.Join(root, "ProgramData"))
		t.Setenv("USERPROFILE", filepath.Join(root, "User"))
		t.Setenv("PUBLIC", filepath.Join(root, "Public"))
		t.Setenv("OneDrive", filepath.Join(root, "OneDrive"))
		host := filepath.Join(root, "System32", "wscript.exe")
		if err := os.MkdirAll(filepath.Dir(host), 0o700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(host, []byte("host"), 0o600); err != nil {
			t.Fatal(err)
		}
		if got, err := windowsScriptHostPath(); err != nil || got != host {
			t.Fatalf("dynamic wscript path = %q, %v", got, err)
		}
		// 带空格的 SystemRoot 同样按字面解析，快捷方式参数由调用方加引号。
		spacedRoot := filepath.Join(root, "Windows Dir")
		spacedHost := filepath.Join(spacedRoot, "System32", "wscript.exe")
		if err := os.MkdirAll(filepath.Dir(spacedHost), 0o700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(spacedHost, []byte("host"), 0o600); err != nil {
			t.Fatal(err)
		}
		t.Setenv("SystemRoot", spacedRoot)
		if got, err := windowsScriptHostPath(); err != nil || got != spacedHost {
			t.Fatalf("spaced SystemRoot wscript path = %q, %v", got, err)
		}
		t.Setenv("SystemRoot", root)
		locations := map[string]bool{}
		for _, shortcutRoot := range windowsShortcutSearchRoots() {
			locations[shortcutRoot.Location] = true
		}
		for _, want := range []string{"start_menu", "common_start_menu", "desktop", "common_desktop", "taskbar", "common_taskbar", "onedrive_desktop"} {
			if !locations[want] {
				t.Errorf("shortcut search lost %s", want)
			}
		}
	})

	t.Run("11_registry_and_squirrel_discovery_structural_boundaries", func(t *testing.T) {
		// 静态结构验证（非执行）：从源码中提取 PowerShell 脚本字面量后按
		// 语法结构断言注册表根、投影字段与 try/catch 边界。真实执行仍需
		// Windows 实机。
		source, err := os.ReadFile("cdp_platform_windows.go")
		if err != nil {
			t.Fatal(err)
		}
		installScript := scriptLiteralFromFunction(t, string(source), "func discoverWindowsKimiInstallations")
		processScript := scriptLiteralFromFunction(t, string(source), "func windowsDiscoverRawPowerShell")

		roots := quotedLiterals(installScript)
		for _, want := range []string{
			`HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*`,
			`HKCU:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*`,
			`HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*`,
			`HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*`,
			`HKCU:\Software\Microsoft\Windows\CurrentVersion\App Paths\Kimi Code.exe`,
			`HKCU:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\App Paths\Kimi Code.exe`,
			`HKLM:\Software\Microsoft\Windows\CurrentVersion\App Paths\Kimi Code.exe`,
			`HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\App Paths\Kimi Code.exe`,
			`Squirrel\Kimi Code`,
		} {
			if !slices.Contains(roots, want) {
				t.Errorf("installation discovery lost registry/squirrel literal %q", want)
			}
		}
		if !slices.Contains(roots, `^\s*Kimi\s*Code\s*$`) {
			t.Error("DisplayName filter literal drifted from ^\\s*Kimi\\s*Code\\s*$")
		}

		// 投影字段必须与 WindowsProcessInfo 的 JSON tag 逐项对应，字段改名
		// 会在编译期与测试期同时暴露。PS 投影无法判定提权状态，elevated 由
		// 原生路径填充，此处排除。
		projection := pscustomObjectKeys(processScript)
		wantKeys := jsonFieldNames(WindowsProcessInfo{})
		wantKeys = slices.DeleteFunc(wantKeys, func(key string) bool { return key == "elevated" })
		for _, key := range wantKeys {
			if !slices.Contains(projection, key) {
				t.Errorf("process discovery projection lost %q (json tags: %v)", key, wantKeys)
			}
		}
		for _, key := range projection {
			if !slices.Contains(wantKeys, key) {
				t.Errorf("process discovery projection has unknown field %q", key)
			}
		}
		tokens := scriptTokensWithBraces(processScript)
		if !slices.Contains(tokens, "GetOwnerSid") {
			t.Error("process discovery lost GetOwnerSid")
		}
		if !slices.ContainsFunc(tokens, func(tok string) bool { return strings.HasSuffix(tok, ".ParentProcessId") }) {
			t.Error("process discovery lost the ParentProcessId projection")
		}
		if slices.ContainsFunc(tokens, func(tok string) bool {
			return strings.HasPrefix(tok, ".Split(")
		}) {
			t.Error("discovery script still truncates icon paths at commas")
		}

		// P2-1（R2）：ConvertFrom-Json 的快捷方式根是带 dir/location 的对象，
		// Test-Path/Get-ChildItem 必须使用 $root.dir，禁止把对象当路径用。
		installTokens := scriptTokensWithBraces(installScript)
		if !slices.Contains(installTokens, "$root.dir") {
			t.Error("installation discovery shortcut loop lost $root.dir")
		}
		if slices.Contains(installTokens, "$root)") {
			t.Error("installation discovery still passes the shortcut root object as a path")
		}

		// P2-1（R4）：重定向桌面来源必须在 PS 侧合并 GetFolderPath，空值
		// 跳过并按规范化路径去重；两个消费点都要覆盖。
		listScript := scriptLiteralFromFunction(t, string(source), "func (windowsShortcutPSBackend) ListKimiShortcuts")
		for name, script := range map[string]string{"installation": installScript, "shortcuts": listScript} {
			scriptToks := scriptTokensWithBraces(script)
			for _, want := range []string{"GetFolderPath('Desktop')", "GetFolderPath('CommonDesktopDirectory')", "$seenRoots"} {
				if !slices.ContainsFunc(scriptToks, func(tok string) bool { return strings.Contains(tok, want) }) {
					t.Errorf("%s discovery lost %q", name, want)
				}
			}
		}
		// 接管识别必须绑定本数据目录的 launcher 脚本完整路径，避免跨目录覆盖。
		managedScript := scriptLiteralFromFunction(t, string(source), "func (windowsShortcutPSBackend) ShortcutStillManaged")
		managedTokens := scriptTokensWithBraces(managedScript)
		if !slices.ContainsFunc(managedTokens, func(tok string) bool { return strings.Contains(tok, "$env:EKD_SC_SCRIPT") }) {
			t.Error("managed recognition must compare the current data-dir launcher script path")
		}
		if !slices.ContainsFunc(managedTokens, func(tok string) bool { return strings.Contains(tok, "OrdinalIgnoreCase") }) {
			t.Error("managed recognition must compare script paths case-insensitively")
		}
		if slices.Contains(managedTokens, `'enhanced-kimi-launcher\.vbs'`) {
			t.Error("managed recognition must not match any data-dir launcher")
		}

		// 每个高风险调用必须位于 try 块内（逐进程容错），单行 try/catch 也
		// 必须按花括号配对闭合。
		for _, script := range []string{installScript, processScript} {
			unguarded := riskyCallsOutsideTry(script)
			if len(unguarded) > 0 {
				t.Errorf("script has %d risky calls outside try blocks, e.g. %q", len(unguarded), unguarded[0])
			}
		}
		if !strings.Contains(installScript, "[Environment]::ExpandEnvironmentVariables") {
			t.Error("installation discovery lost [Environment]::ExpandEnvironmentVariables")
		}

		// P2-2（R2）：恢复路径的空 icon/workdir 必须无条件写回。
		retargetScript := scriptLiteralFromFunction(t, string(source), "func (windowsShortcutPSBackend) RetargetShortcut")
		assertUnconditionalAssignment(t, retargetScript, "$sc.WorkingDirectory", "$env:EKD_SC_WORKDIR")
		assertUnconditionalAssignment(t, retargetScript, "$sc.IconLocation", "$env:EKD_SC_ICON")
	})

	t.Run("11b_try_boundary_scanner_brace_pairing", func(t *testing.T) {
		// 单行 try/catch 与跨行 try/catch 混排：块内调用受保护，块外调用被
		// 标记。这是对 riskyCallsOutsideTry 花括号配对的直接回归。
		script := "try { Get-ItemProperty X } catch {}\n" +
			"Get-ChildItem Y\n" +
			"try {\n  Invoke-CimMethod Z\n} catch {}\n" +
			"try { Get-ItemProperty A } catch {}\n" +
			"foreach ($x in $xs) {\n  CreateShortcut W\n}\n"
		unguarded := riskyCallsOutsideTry(script)
		if !slices.Equal(unguarded, []string{"Get-ChildItem", "CreateShortcut"}) {
			t.Fatalf("scanner misjudged try boundaries: %v", unguarded)
		}
	})

	t.Run("12_refresh_failure_and_transient_error_preserve_config_and_consent", func(t *testing.T) {
		opts := WindowsLaunchOptions{Executable: `D:\enhanced-kimi.exe`, DataDir: t.TempDir(), KimiHome: `D:\Home`, DebugPort: 9222}
		if shouldRefreshWindowsLauncher(opts, nil, errors.New("launch failed")) {
			t.Fatal("failed launch would refresh the launcher script")
		}
		if !shouldRefreshWindowsLauncher(opts, &WindowsLaunchResult{}, nil) {
			t.Fatal("successful launch would not refresh the launcher script")
		}
		if _, err := windowsLauncherScriptBytes(WindowsLaunchOptions{DataDir: opts.DataDir}); err == nil {
			t.Fatal("invalid launcher options rendered a script")
		}
		dir := t.TempDir()
		if err := RememberWindowsKimiExecutable(dir, `D:\Apps\Kimi Code.exe`); err != nil {
			t.Fatal(err)
		}
		cfg, _ := ReadWindowsLauncherConfig(dir)
		cfg.KimiHome, cfg.AllowDailyInstance = `D:\Home`, true
		raw, _ := json.Marshal(cfg)
		_, _, configPath, _ := WindowsLauncherPaths(dir)
		if err := os.WriteFile(configPath, raw, 0o600); err != nil {
			t.Fatal(err)
		}
		if err := writeAttachState(dir, map[string]any{"status": "installed", "daily": true}); err != nil {
			t.Fatal(err)
		}
		if err := recordWindowsAttachState(dir, windowsAttachTestProc(9, "now"), "error", errors.New("temporary")); err != nil {
			t.Fatal(err)
		}
		state := ReadAttachState(dir)
		if state["status"] != "error" || !WindowsRecordedDailyConsent(state) {
			t.Fatalf("transient error lost ReattachDaily consent: %+v", state)
		}
	})

	t.Run("13_relative_uninstall_task_name_matches_absolute_path", func(t *testing.T) {
		// 相对目录与绝对目录必须命中同一个计划任务名；CLI 默认值一致性由
		// cmd/enhanced-kimi 的 TestEffectiveCommandKimiHomeMatchesLauncherDefaults 覆盖。
		root := t.TempDir()
		t.Chdir(root)
		relative, err := windowsResidentTaskName("data")
		if err != nil {
			t.Fatal(err)
		}
		absolute, err := windowsResidentTaskName(filepath.Join(root, "data"))
		if err != nil || relative != absolute {
			t.Fatalf("relative uninstall targets another task: relative=%q absolute=%q err=%v", relative, absolute, err)
		}
	})
}

// decodeWindowsVBScript validates the UTF-16LE BOM encoding that wscript.exe
// expects and decodes the script text back; test-only counterpart of
// EncodeWindowsVBScript.
func decodeWindowsVBScript(data []byte) (string, error) {
	if len(data) < 2 || data[0] != 0xff || data[1] != 0xfe {
		return "", errors.New("Windows 启动脚本不是 UTF-16LE BOM 编码")
	}
	if len(data)%2 != 0 {
		return "", errors.New("Windows 启动脚本 UTF-16LE 数据不完整")
	}
	units := make([]uint16, (len(data)-2)/2)
	for i := range units {
		units[i] = binary.LittleEndian.Uint16(data[2+i*2:])
	}
	return string(utf16.Decode(units)), nil
}

func TestWindowsFastPathSurfacesDiagnosticsWhenSlowEmpty(t *testing.T) {
	previousFast, previousSlow := windowsFastDiscovery, windowsSlowDiscovery
	t.Cleanup(func() { windowsFastDiscovery, windowsSlowDiscovery = previousFast, previousSlow })
	fastDiagnostic := fmt.Errorf("检测到 1 个 Kimi Code 进程但无法校验身份：%w", ErrWindowsHostCommandLineUnreadable)
	slowProcesses := func(context.Context) (windowsDiscoverPayload, error) {
		return windowsDiscoverPayload{SID: "slow", Processes: []WindowsProcessInfo{{PID: 1}}}, nil
	}
	slowEmpty := func(context.Context) (windowsDiscoverPayload, error) { return windowsDiscoverPayload{}, nil }
	slowFailure := func(context.Context) (windowsDiscoverPayload, error) {
		return windowsDiscoverPayload{}, errors.New("powershell failed")
	}

	t.Run("slow empty surfaces fast diagnostic", func(t *testing.T) {
		windowsFastDiscovery = func(context.Context, string, windowsDiscoveryIntent) (windowsDiscoverPayload, error) {
			return windowsDiscoverPayload{}, fastDiagnostic
		}
		windowsSlowDiscovery = slowEmpty
		if _, err := windowsDiscoverWithFastPath(context.Background(), "", windowsDiscoverLeased); !errors.Is(err, ErrWindowsHostCommandLineUnreadable) {
			t.Fatalf("fast diagnostic was swallowed by an empty slow result: %v", err)
		}
	})
	t.Run("slow failure surfaces fast diagnostic", func(t *testing.T) {
		windowsFastDiscovery = func(context.Context, string, windowsDiscoveryIntent) (windowsDiscoverPayload, error) {
			return windowsDiscoverPayload{}, fastDiagnostic
		}
		windowsSlowDiscovery = slowFailure
		if _, err := windowsDiscoverWithFastPath(context.Background(), "", windowsDiscoverLeased); !errors.Is(err, ErrWindowsHostCommandLineUnreadable) {
			t.Fatalf("fast diagnostic was swallowed by a slow failure: %v", err)
		}
	})
	t.Run("slow success wins over fast diagnostic", func(t *testing.T) {
		windowsFastDiscovery = func(context.Context, string, windowsDiscoveryIntent) (windowsDiscoverPayload, error) {
			return windowsDiscoverPayload{}, fastDiagnostic
		}
		windowsSlowDiscovery = slowProcesses
		payload, err := windowsDiscoverWithFastPath(context.Background(), "", windowsDiscoverLeased)
		if err != nil || payload.SID != "slow" || len(payload.Processes) != 1 {
			t.Fatalf("successful slow payload was discarded: payload=%+v err=%v", payload, err)
		}
	})
	t.Run("benign fast miss keeps slow semantics", func(t *testing.T) {
		windowsFastDiscovery = func(context.Context, string, windowsDiscoveryIntent) (windowsDiscoverPayload, error) {
			return windowsDiscoverPayload{}, os.ErrNotExist
		}
		windowsSlowDiscovery = slowEmpty
		payload, err := windowsDiscoverWithFastPath(context.Background(), "", windowsDiscoverLeased)
		if err != nil || len(payload.Processes) != 0 {
			t.Fatalf("benign fast miss must keep the empty slow result: payload=%+v err=%v", payload, err)
		}
		windowsSlowDiscovery = slowFailure
		if _, err := windowsDiscoverWithFastPath(context.Background(), "", windowsDiscoverLeased); err == nil || errors.Is(err, ErrWindowsHostCommandLineUnreadable) {
			t.Fatalf("benign fast miss must return the slow error, got %v", err)
		}
	})
}

func TestSelectWindowsMainProcessesUnreadableCommandLine(t *testing.T) {
	sid := "S-1-5-21-1"
	exe := `D:\Apps\Kimi Code\Kimi Code.exe`
	started := "2026-12-09T10:00:00Z"
	elevated := WindowsProcessInfo{PID: 7, SessionID: 1, OwnerSID: sid, Executable: exe, Started: started}
	if _, err := SelectWindowsMainProcesses(sid, []WindowsProcessInfo{elevated}, "", ""); !errors.Is(err, ErrWindowsHostCommandLineUnreadable) {
		t.Fatalf("empty command line with a readable image path must fail explicitly: %v", err)
	}
	// 同快照里的有效主进程优先：提权记录只收集诊断，不短路整批选择。
	normal := WindowsProcessInfo{
		PID: 100, SessionID: 1, OwnerSID: sid, Executable: exe,
		CommandLine: `"` + exe + `" --remote-debugging-port=9222`, Started: started,
	}
	for _, procs := range [][]WindowsProcessInfo{{normal, elevated}, {elevated, normal}} {
		matches, err := SelectWindowsMainProcesses(sid, procs, "", "")
		if err != nil || len(matches) != 1 || matches[0].PID != 100 {
			t.Fatalf("valid process was short-circuited by an unreadable record: matches=%+v err=%v", matches, err)
		}
	}
	blank := elevated
	blank.Executable = ""
	if matches, err := SelectWindowsMainProcesses(sid, []WindowsProcessInfo{blank}, "", ""); err != nil || len(matches) != 0 {
		t.Fatalf("a record without executable or command line must be skipped silently: matches=%+v err=%v", matches, err)
	}
}

func TestResolveWindowsKimiExecutableFallsBackPastUnreadableHost(t *testing.T) {
	root := t.TempDir()
	exe := filepath.Join(root, WindowsKimiExecutableName)
	if err := os.WriteFile(exe, []byte("synthetic"), 0o600); err != nil {
		t.Fatal(err)
	}
	started := "2026-12-09T10:00:00Z"
	procs := []WindowsProcessInfo{
		{PID: 7, SessionID: 1, OwnerSID: "S-1-5-21-1", Executable: `D:\Apps\Kimi Code\Kimi Code.exe`, Started: started},
	}
	saved := &WindowsLauncherConfig{KimiExecutable: exe}
	resolved, err := ResolveWindowsKimiExecutable("", "", saved, WindowsExecutableDiscovery{SID: "S-1-5-21-1", Processes: procs})
	if err != nil || !WindowsPathEqual(resolved, exe) {
		t.Fatalf("unreadable host blocked the saved-candidate fallback: %q err=%v", resolved, err)
	}
}

func TestWindowsElevationDirectionAndLegacyTaskName(t *testing.T) {
	if !windowsElevationRejected(true, false) {
		t.Fatal("host above core must be rejected")
	}
	if windowsElevationRejected(false, true) {
		t.Fatal("elevated core attaching a normal host must be allowed")
	}
	if windowsElevationRejected(false, false) || windowsElevationRejected(true, true) {
		t.Fatal("same-level combinations must not be rejected")
	}
	legacy := windowsLegacyResidentTaskName("data")
	if legacy != windowsLegacyResidentTaskName(filepath.Clean("data")) {
		t.Fatalf("legacy name must hash the raw relative dir: %q", legacy)
	}
	absolutized, err := windowsResidentTaskName("data")
	if err != nil {
		t.Fatal(err)
	}
	if legacy == absolutized {
		t.Fatal("legacy name must differ from the absolutized name for relative dirs")
	}
	abs := t.TempDir()
	legacyForAbs := windowsLegacyResidentTaskName(abs)
	absolute, err := windowsResidentTaskName(abs)
	if err != nil {
		t.Fatal(err)
	}
	if legacyForAbs != absolute {
		t.Fatal("absolute dirs must keep the same task name across versions")
	}
}

func TestWindowsEntrySessionFilter(t *testing.T) {
	previous := windowsProcessSession
	t.Cleanup(func() { windowsProcessSession = previous })
	t.Run("other session filtered", func(t *testing.T) {
		windowsProcessSession = func(uint32) (uint32, error) { return 3, nil }
		if windowsEntrySessionMatches(4242, 1) {
			t.Fatal("another session's instance must be filtered before counting")
		}
	})
	t.Run("same session kept", func(t *testing.T) {
		windowsProcessSession = func(uint32) (uint32, error) { return 1, nil }
		if !windowsEntrySessionMatches(4242, 1) {
			t.Fatal("this session's instance must stay inspectable")
		}
	})
	t.Run("resolution failure marks unresolvable and triggers slow fallback", func(t *testing.T) {
		windowsProcessSession = func(uint32) (uint32, error) { return 0, errors.New("access denied") }
		if windowsEntrySessionMatches(4242, 1) {
			t.Fatal("unresolvable sessions must not be treated as same-session")
		}
		if got := windowsEntrySessionState(4242, 1); got != windowsSessionUnresolvable {
			t.Fatalf("windowsEntrySessionState = %v, want windowsSessionUnresolvable", got)
		}
		if windowsDiscoveryDiagnostic(errWindowsNativeSessionUnresolvable) {
			t.Fatal("session unresolvable fallback sentinel must remain non-diagnostic")
		}
	})
}

func TestWindowsExecutableFromCommandLineBareName(t *testing.T) {
	if got := WindowsExecutableFromCommandLine(`Kimi Code.exe --remote-debugging-port=9222`); got != WindowsKimiExecutableName {
		t.Fatalf("bare unquoted command line = %q, want %q", got, WindowsKimiExecutableName)
	}
	if got := WindowsExecutableFromCommandLine(`kimi code.exe`); got != WindowsKimiExecutableName {
		t.Fatalf("lowercase bare command line = %q, want %q", got, WindowsKimiExecutableName)
	}
}

func TestWindowsShortcutManagedBytesAndSafeRestore(t *testing.T) {
	scriptA := `C:\Users\张三\App Data A\launcher\enhanced-kimi-launcher.vbs`
	scriptB := `C:\Users\张三\App Data B\launcher\enhanced-kimi-launcher.vbs`
	takeoverA := windowsShortcutTakeoverBytesForTest(scriptA)
	takeoverB := windowsShortcutTakeoverBytesForTest(scriptB)

	if windowsShortcutManagedBytes([]byte("ORIGINAL"), scriptA) {
		t.Fatal("plain bytes reported managed")
	}
	if !windowsShortcutManagedBytes(takeoverA, scriptA) {
		t.Fatal("Chinese path with spaces was not recognized as owned by this data directory")
	}
	if !windowsShortcutManagedBytes(windowsShortcutTakeoverBytesForTest(strings.ToUpper(scriptA)), scriptA) {
		t.Fatal("ASCII case differences in the takeover path were not normalized")
	}
	if windowsShortcutManagedBytes(takeoverB, scriptA) {
		t.Fatal("another data directory's takeover was misclassified as owned by this data directory")
	}
	if !windowsShortcutHasLauncherShim(takeoverB) {
		t.Fatal("other data directory's takeover was not recognized for cross-directory refusal")
	}
	if !windowsShortcutManagedBytes(takeoverB, scriptB) {
		t.Fatal("other data directory failed to recognize its own canonical script path")
	}
	// Real Windows .lnk files may store the target in ASCII or UTF-16LE, and
	// may normalize executable casing (WSCRIPT.EXE / WScript.exe).
	asciiTakeover := append([]byte("IDList WSCRIPT.EXE "), []byte(strings.ToUpper(scriptA))...)
	if !windowsShortcutManagedBytes(asciiTakeover, scriptA) {
		t.Fatal("case-insensitive ASCII takeover marker not recognized")
	}
	filenameOnly := append([]byte("wscript.exe "), utf16LEBytesForTest(windowsLauncherScriptName)...)
	if !windowsShortcutHasLauncherShim(filenameOnly) {
		t.Fatal("launcher filename marker was not recognized")
	}
	if windowsShortcutManagedBytes(filenameOnly, scriptA) {
		t.Fatal("filename-only marker without the data-directory path was treated as owned")
	}
	if windowsShortcutManagedBytes(utf16LEBytesForTest(scriptA), scriptA) {
		t.Fatal("arguments-only marker must not be treated as ours without a wscript target")
	}
	if windowsShortcutManagedBytes(nil, scriptA) {
		t.Fatal("empty bytes reported managed")
	}
	if windowsShortcutManagedBytes(takeoverA, "") {
		t.Fatal("empty expected script path reported managed")
	}

	// 无后端的公开恢复入口必须安全：外部改写或其他数据目录接管跳过，
	// 本数据目录接管才恢复为校验过的原始备份字节；快捷方式缺失时允许重建。
	root := t.TempDir()
	t.Setenv("SystemRoot", root)
	wscript := filepath.Join(root, "System32", "wscript.exe")
	if err := os.MkdirAll(filepath.Dir(wscript), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(wscript, []byte("host"), 0o600); err != nil {
		t.Fatal(err)
	}
	dir := t.TempDir()
	dataDir := filepath.Join(dir, "中文 数据 A")
	dataDirB := filepath.Join(dir, "中文 数据 B")
	lnk := filepath.Join(dir, "Kimi Code.lnk")
	original := []byte{'O', 'R', 'I', 'G', 'I', 'N', 'A', 'L', 0x00, 0xff, 'B', 'Y', 'T', 'E', 'S'}
	if err := os.WriteFile(lnk, original, 0o600); err != nil {
		t.Fatal(err)
	}
	backend := &fakeShortcutBackend{shortcuts: []WindowsShortcutInfo{{Path: lnk, TargetPath: `D:\Kimi Code.exe`}}}
	cfg := WindowsLauncherConfig{DataDir: dataDir, Executable: `D:\enhanced-kimi.exe`, KimiExecutable: `D:\Kimi Code.exe`, AllowDailyInstance: true}
	if _, _, err := InstallWindowsLauncherAndShortcuts(cfg, backend); err != nil {
		t.Fatal(err)
	}
	foreign := []byte("FOREIGN-REPOINTED")
	if err := os.WriteFile(lnk, foreign, 0o600); err != nil {
		t.Fatal(err)
	}
	if state, count, err := RestoreWindowsShortcuts(dataDir); err != nil || count != 0 || state.Enabled {
		t.Fatalf("foreign shortcut restore result: state=%+v count=%d err=%v", state, count, err)
	}
	got, _ := os.ReadFile(lnk)
	if !bytes.Equal(got, foreign) {
		t.Fatalf("restore overwrote a foreign shortcut without a backend: %q", got)
	}
	_, scriptPathA, _, _ := WindowsLauncherPaths(dataDir)
	_, scriptPathB, _, _ := WindowsLauncherPaths(dataDirB)
	takeoverB = windowsShortcutTakeoverBytesForTest(scriptPathB)
	if err := os.WriteFile(lnk, takeoverB, 0o600); err != nil {
		t.Fatal(err)
	}
	if state, count, err := RestoreWindowsShortcuts(dataDir); err != nil || count != 0 || state.Enabled {
		t.Fatalf("cross-data-dir restore result: state=%+v count=%d err=%v", state, count, err)
	}
	got, _ = os.ReadFile(lnk)
	if !bytes.Equal(got, takeoverB) {
		t.Fatalf("restore overwrote another data directory's shortcut: %q", got)
	}
	takeoverA = windowsShortcutTakeoverBytesForTest(scriptPathA)
	if err := os.WriteFile(lnk, takeoverA, 0o600); err != nil {
		t.Fatal(err)
	}
	if state, count, err := RestoreWindowsShortcuts(dataDir); err != nil || count != 1 || state.Enabled {
		t.Fatalf("managed shortcut restore result: state=%+v count=%d err=%v", state, count, err)
	}
	got, _ = os.ReadFile(lnk)
	if !bytes.Equal(got, original) {
		t.Fatalf("managed shortcut was not restored from the verified backup bytes: %q", got)
	}
	// lnk 已消失：无后端恢复按重写备份内容处理（文件不存在不构成覆盖风险）。
	if err := os.Remove(lnk); err != nil {
		t.Fatal(err)
	}
	if state, count, err := RestoreWindowsShortcuts(dataDir); err != nil || count != 1 || state.Enabled {
		t.Fatalf("missing-lnk restore result: state=%+v count=%d err=%v", state, count, err)
	}
	got, _ = os.ReadFile(lnk)
	if !bytes.Equal(got, original) {
		t.Fatalf("missing lnk was not recreated from the verified backup bytes: %q", got)
	}
}

func TestWindowsShortcutMultiDataDirIsolation(t *testing.T) {
	root := t.TempDir()
	t.Setenv("SystemRoot", root)
	wscript := filepath.Join(root, "System32", "wscript.exe")
	if err := os.MkdirAll(filepath.Dir(wscript), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(wscript, []byte("host"), 0o600); err != nil {
		t.Fatal(err)
	}

	dir := t.TempDir()
	dataDirA := filepath.Join(dir, "数据 A")
	dataDirB := filepath.Join(dir, "数据 B")
	lnk := filepath.Join(dir, "Kimi Code.lnk")
	original := []byte{'O', 'R', 'I', 'G', 'I', 'N', 'A', 'L', 0x00, 0xfe, 0xff, 'L', 'N', 'K'}
	if err := os.WriteFile(lnk, original, 0o600); err != nil {
		t.Fatal(err)
	}
	shortcuts := []WindowsShortcutInfo{{
		Path:             lnk,
		TargetPath:       `D:\Users\张三\AppData\Local\Programs\Kimi Code\Kimi Code.exe`,
		WorkingDirectory: `D:\Users\张三\AppData\Local\Programs\Kimi Code`,
		Location:         "desktop",
	}}
	cfgA := WindowsLauncherConfig{
		DataDir:            dataDirA,
		Executable:         `D:\Tools\enhanced-kimi.exe`,
		KimiExecutable:     shortcuts[0].TargetPath,
		AllowDailyInstance: true,
	}
	cfgB := cfgA
	cfgB.DataDir = dataDirB
	backendA := &launcherAwareShortcutBackend{fakeShortcutBackend: &fakeShortcutBackend{shortcuts: shortcuts}}
	backendB := &launcherAwareShortcutBackend{fakeShortcutBackend: &fakeShortcutBackend{shortcuts: shortcuts}}

	if _, _, err := InstallWindowsLauncherAndShortcuts(cfgA, backendA); err != nil {
		t.Fatalf("install A failed: %v", err)
	}
	_, scriptPathA, _, _ := WindowsLauncherPaths(dataDirA)
	_, scriptPathB, _, _ := WindowsLauncherPaths(dataDirB)
	managedA, err := os.ReadFile(lnk)
	if err != nil {
		t.Fatal(err)
	}
	if !windowsShortcutManagedBytes(managedA, scriptPathA) {
		t.Fatalf("install A did not write a shortcut owned by data directory A: raw=%q script=%q shim=%v", managedA, scriptPathA, windowsShortcutHasLauncherShim(managedA))
	}
	manifestA, err := ReadWindowsShortcutManifest(dataDirA)
	if err != nil || manifestA == nil || len(manifestA.Entries) != 1 {
		t.Fatalf("read A manifest: manifest=%+v err=%v", manifestA, err)
	}

	// B cannot take over a shortcut already owned by A.
	if _, _, err := InstallWindowsLauncherAndShortcuts(cfgB, backendB); err == nil || !strings.Contains(err.Error(), "其他增强数据目录") {
		t.Fatalf("install B should refuse A's shortcut, got %v", err)
	}
	got, _ := os.ReadFile(lnk)
	if !bytes.Equal(got, managedA) {
		t.Fatal("refused install B modified A's shortcut")
	}
	if manifestB, err := ReadWindowsShortcutManifest(dataDirB); err != nil || manifestB != nil {
		t.Fatalf("refused install B wrote a manifest: manifest=%+v err=%v", manifestB, err)
	}

	// Even if B's takeover bytes appear later, A's re-install and both restore
	// paths must leave B's shortcut untouched.
	takeoverB := windowsShortcutTakeoverBytesForTest(scriptPathB)
	if err := os.WriteFile(lnk, takeoverB, 0o600); err != nil {
		t.Fatal(err)
	}
	if _, _, err := InstallWindowsLauncherAndShortcuts(cfgA, backendA); err == nil || !strings.Contains(err.Error(), "其他增强数据目录") {
		t.Fatalf("re-install A should refuse B's takeover, got %v", err)
	}
	got, _ = os.ReadFile(lnk)
	if !bytes.Equal(got, takeoverB) {
		t.Fatal("A re-install overwrote B's shortcut")
	}
	manifestA, err = ReadWindowsShortcutManifest(dataDirA)
	if err != nil || manifestA == nil || len(manifestA.Entries) != 1 {
		t.Fatalf("A manifest changed after refused re-install: manifest=%+v err=%v", manifestA, err)
	}
	backupBefore, err := os.ReadFile(manifestA.Entries[0].BackupPath)
	if err != nil || !bytes.Equal(backupBefore, original) {
		t.Fatalf("A original backup changed: bytes=%x err=%v", backupBefore, err)
	}

	if state, count, err := RestoreWindowsShortcuts(dataDirA); err != nil || count != 0 || state.Enabled {
		t.Fatalf("public restore over B takeover: state=%+v count=%d err=%v", state, count, err)
	}
	got, _ = os.ReadFile(lnk)
	if !bytes.Equal(got, takeoverB) {
		t.Fatal("public restore A overwrote B's shortcut")
	}
	if err := os.WriteFile(lnk, takeoverB, 0o600); err != nil {
		t.Fatal(err)
	}
	if state, count, err := restoreWindowsShortcuts(dataDirA, backendA); err != nil || count != 0 || state.Enabled {
		t.Fatalf("backend restore over B takeover: state=%+v count=%d err=%v", state, count, err)
	}
	got, _ = os.ReadFile(lnk)
	if !bytes.Equal(got, takeoverB) {
		t.Fatal("backend restore A overwrote B's shortcut")
	}

	// A's own takeover is restored verbatim; missing shortcuts are recreated
	// from the same verified original bytes with or without a backend.
	takeoverA := windowsShortcutTakeoverBytesForTest(scriptPathA)
	if err := os.WriteFile(lnk, takeoverA, 0o600); err != nil {
		t.Fatal(err)
	}
	if state, count, err := restoreWindowsShortcuts(dataDirA, backendA); err != nil || count != 1 || state.Enabled {
		t.Fatalf("backend restore A's own takeover: state=%+v count=%d err=%v", state, count, err)
	}
	got, _ = os.ReadFile(lnk)
	if !bytes.Equal(got, original) {
		t.Fatalf("backend restore did not write back exact original bytes: %x", got)
	}
	if err := os.WriteFile(lnk, takeoverA, 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.Remove(lnk); err != nil {
		t.Fatal(err)
	}
	if state, count, err := restoreWindowsShortcuts(dataDirA, backendA); err != nil || count != 1 || state.Enabled {
		t.Fatalf("backend missing-lnk restore: state=%+v count=%d err=%v", state, count, err)
	}
	got, _ = os.ReadFile(lnk)
	if !bytes.Equal(got, original) {
		t.Fatalf("backend missing-lnk restore did not recreate exact original bytes: %x", got)
	}
	if err := os.WriteFile(lnk, takeoverA, 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.Remove(lnk); err != nil {
		t.Fatal(err)
	}
	if state, count, err := RestoreWindowsShortcuts(dataDirA); err != nil || count != 1 || state.Enabled {
		t.Fatalf("public missing-lnk restore: state=%+v count=%d err=%v", state, count, err)
	}
	got, _ = os.ReadFile(lnk)
	if !bytes.Equal(got, original) {
		t.Fatalf("public missing-lnk restore did not recreate exact original bytes: %x", got)
	}
}

// scriptLiteralFromFunction extracts the first PowerShell `const script = \`...`
// literal declared inside the given function of the platform source file.
func scriptLiteralFromFunction(t *testing.T, source, fnDecl string) string {
	t.Helper()
	at := strings.Index(source, fnDecl)
	if at < 0 {
		t.Fatalf("function %q not found in platform source", fnDecl)
	}
	marker := "const script = `"
	from := strings.Index(source[at:], marker)
	if from < 0 {
		t.Fatalf("no script literal found in %q", fnDecl)
	}
	from = at + from + len(marker)
	end := strings.IndexByte(source[from:], '`')
	if end < 0 {
		t.Fatalf("unterminated script literal in %q", fnDecl)
	}
	return source[from : from+end]
}

// quotedLiterals returns every single-quoted PowerShell string literal.
func quotedLiterals(script string) []string {
	var literals []string
	for i := 0; i < len(script); i++ {
		if script[i] != '\'' {
			continue
		}
		end := strings.IndexByte(script[i+1:], '\'')
		if end < 0 {
			break
		}
		literals = append(literals, script[i+1:i+1+end])
		i += end + 1
	}
	return literals
}

// pscustomObjectKeys extracts the keys of the first [pscustomobject]@{...}
// block, coupling the test to the actual projection rather than raw text.
func pscustomObjectKeys(script string) []string {
	at := strings.Index(script, "[pscustomobject]@{")
	if at < 0 {
		return nil
	}
	body := script[at+len("[pscustomobject]@{"):]
	depth := 1
	var keys []string
	for _, line := range strings.Split(body, "\n") {
		trimmed := strings.TrimSpace(line)
		if trimmed == "" || strings.HasPrefix(trimmed, "#") {
			continue
		}
		for _, ch := range trimmed {
			switch ch {
			case '{':
				depth++
			case '}':
				depth--
			}
		}
		if depth <= 0 {
			break
		}
		if eq := strings.Index(trimmed, "="); eq > 0 {
			keys = append(keys, strings.TrimSpace(strings.TrimSuffix(strings.TrimSpace(trimmed[:eq]), ",")))
		}
	}
	return keys
}

// jsonFieldNames lists the JSON keys of a struct via its tags.
func jsonFieldNames(v any) []string {
	typ := reflect.TypeOf(v)
	var names []string
	for i := 0; i < typ.NumField(); i++ {
		tag := typ.Field(i).Tag.Get("json")
		if tag == "" || tag == "-" {
			continue
		}
		if comma := strings.Index(tag, ","); comma >= 0 {
			tag = tag[:comma]
		}
		names = append(names, tag)
	}
	return names
}

// scriptTokensWithBraces splits a script into word tokens with braces kept
// standalone even when attached to a word (`} catch {}`, `[pscustomobject]@{`),
// so brace pairing can drive the try-boundary check. PS comment lines are
// dropped: they are not code and must not participate in the boundary scan.
func scriptTokensWithBraces(script string) []string {
	var tokens []string
	var word strings.Builder
	flush := func() {
		if word.Len() > 0 {
			tokens = append(tokens, word.String())
			word.Reset()
		}
	}
	for _, line := range strings.Split(script, "\n") {
		if strings.HasPrefix(strings.TrimSpace(line), "#") {
			continue
		}
		for _, r := range line {
			switch r {
			case '{', '}':
				flush()
				tokens = append(tokens, string(r))
			case ' ', '\t', '\r':
				flush()
			default:
				word.WriteRune(r)
			}
		}
		flush()
	}
	return tokens
}

// riskyCallsOutsideTry walks the token stream pairing braces, so single-line
// `try { ... } catch {}` blocks close correctly and calls after them are no
// longer mistaken for guarded code. Every risky cmdlet call must sit inside an
// open try block.
func riskyCallsOutsideTry(script string) []string {
	risky := []string{"Get-ItemProperty", "Get-ChildItem", "Invoke-CimMethod", "CreateShortcut", "Join-Path"}
	var unguarded []string
	depth := 0
	var tryDepths []int
	prevWord := ""
	for _, tok := range scriptTokensWithBraces(script) {
		switch tok {
		case "{":
			depth++
			if prevWord == "try" {
				tryDepths = append(tryDepths, depth)
			}
			prevWord = ""
		case "}":
			if n := len(tryDepths); n > 0 && tryDepths[n-1] == depth {
				tryDepths = tryDepths[:n-1]
			}
			depth--
			prevWord = ""
		default:
			for _, call := range risky {
				if strings.Contains(tok, call) && len(tryDepths) == 0 {
					unguarded = append(unguarded, tok)
					break
				}
			}
			prevWord = strings.Trim(tok, ",;()")
		}
	}
	return unguarded
}

// assertUnconditionalAssignment checks that the script assigns the target
// field unconditionally (`field = env` without a guarding if).
func assertUnconditionalAssignment(t *testing.T, script, field, env string) {
	t.Helper()
	tokens := scriptTokensWithBraces(script)
	for i := 0; i+2 < len(tokens); i++ {
		if tokens[i] == field && tokens[i+1] == "=" && tokens[i+2] == env {
			if i > 0 && tokens[i-1] == "if" {
				t.Fatalf("%s assignment is still guarded by an if: %v", field, tokens[max(0, i-3):i+3])
			}
			return
		}
	}
	t.Fatalf("%s is not assigned from %s in the script", field, env)
}

type managedShortcutBackend struct {
	*fakeShortcutBackend
	managed bool
}

func (b *managedShortcutBackend) ShortcutStillManaged(string, string) (bool, error) {
	return b.managed, nil
}

type launcherAwareShortcutBackend struct {
	*fakeShortcutBackend
}

func (b *launcherAwareShortcutBackend) ShortcutStillManaged(lnkPath, scriptPath string) (bool, error) {
	raw, err := os.ReadFile(lnkPath)
	if errors.Is(err, os.ErrNotExist) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	return windowsShortcutManagedBytes(raw, scriptPath), nil
}

func utf16LEBytesForTest(value string) []byte {
	units := utf16.Encode([]rune(value))
	out := make([]byte, len(units)*2)
	for i, unit := range units {
		binary.LittleEndian.PutUint16(out[i*2:], unit)
	}
	return out
}

func windowsShortcutTakeoverBytesForTest(scriptPath string) []byte {
	raw := append([]byte("takeover "), utf16LEBytesForTest("WScript.exe")...)
	return append(raw, utf16LEBytesForTest(`//B //Nologo "`+scriptPath+`"`)...)
}
