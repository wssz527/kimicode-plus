package desktop

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestWindowsRefactorThirteenDefects(t *testing.T) {
	t.Run("01_display_icon_quotes_comma_index_and_environment", func(t *testing.T) {
		t.Setenv("EKD_M6_ROOT", `D:\Apps,Kimi`)
		for input, want := range map[string]string{
			`"D:\Apps,Kimi\Kimi Code.exe",-1`: `D:\Apps,Kimi\Kimi Code.exe`,
			`"%EKD_M6_ROOT%\Kimi Code.exe",0`: `D:\Apps,Kimi\Kimi Code.exe`,
			`"D:\Apps\Kimi Code.exe"`:         `D:\Apps\Kimi Code.exe`,
			`D:\Apps\Kimi Code`:               `D:\Apps\Kimi Code\Kimi Code.exe`,
			`\\NAS\Tools\Kimi Code.exe,0`:     `\\NAS\Tools\Kimi Code.exe`,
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
		for _, want := range []string{"shell.ExpandEnvironmentStrings", "%EKD_ARG_0%", "%EKD_ARG_5%", `D:\工具\enhanced-kimi.exe`, `D:\数据,%TEMP%\`} {
			if !strings.Contains(decoded, want) {
				t.Errorf("launcher script lost %q:\n%s", want, decoded)
			}
		}
		if got := windowsEscapeArgument(`D:\Dir with space\`); got != `"D:\Dir with space\\"` {
			t.Errorf("trailing backslash escaping = %q", got)
		}
	})

	t.Run("03_valid_fast_path_skips_powershell_and_recovers", func(t *testing.T) {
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
		windowsFastDiscovery = func(_ context.Context, dataDir string) (windowsDiscoverPayload, error) {
			cfg, err := ReadWindowsLauncherConfig(dataDir)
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
		started := time.Now()
		payload, err := windowsDiscoverWithFastPath(context.Background(), dir)
		fastElapsed := time.Since(started)
		if err != nil || payload.SID != "S-1-5-21-1" || slowCalls != 0 {
			t.Fatalf("fast path missed: payload=%+v err=%v slowCalls=%d", payload, err, slowCalls)
		}
		if fastElapsed >= 30*time.Millisecond {
			t.Fatalf("pure-Go fast path exceeded 30ms: %s", fastElapsed)
		}
		baseline := 120 * time.Millisecond
		if float64(baseline)/float64(fastElapsed) < 100 {
			t.Fatalf("controlled baseline/fast ratio below 100x: baseline=%s fast=%s", baseline, fastElapsed)
		}
		t.Logf("controlled discovery latency: fast=%s simulated PowerShell baseline=%s ratio=%.1fx", fastElapsed, baseline, float64(baseline)/float64(fastElapsed))
		windowsFastDiscovery = func(context.Context, string) (windowsDiscoverPayload, error) {
			return windowsDiscoverPayload{}, os.ErrNotExist
		}
		if payload, err := windowsDiscoverWithFastPath(context.Background(), dir); err != nil || payload.SID != "slow" || slowCalls != 1 {
			t.Fatalf("invalid fast path did not recover through slow discovery: payload=%+v err=%v slowCalls=%d", payload, err, slowCalls)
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

	t.Run("11_registry_and_squirrel_discovery_boundaries", func(t *testing.T) {
		source, err := os.ReadFile("cdp_platform_windows.go")
		if err != nil {
			t.Fatal(err)
		}
		script := string(source)
		for _, want := range []string{
			`HKCU:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*`,
			`DisplayName -match '^\s*Kimi\s*Code\s*$'`,
			`[Environment]::ExpandEnvironmentVariables`,
			`Squirrel\Kimi Code`,
			`ParentProcessId`,
			`GetOwnerSid`,
		} {
			if !strings.Contains(script, want) {
				t.Errorf("installation discovery lost %q", want)
			}
		}
		if strings.Contains(script, `.Split(',')[0]`) {
			t.Fatal("installation discovery still truncates icon paths at commas")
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

	t.Run("13_relative_uninstall_and_cli_defaults_are_consistent", func(t *testing.T) {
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

type managedShortcutBackend struct {
	*fakeShortcutBackend
	managed bool
}

func (b *managedShortcutBackend) ShortcutStillManaged(string, string) (bool, error) {
	return b.managed, nil
}

func (b *managedShortcutBackend) RestoreShortcutFields(lnkPath, target, arguments, workingDir, iconLocation string) error {
	return b.RetargetShortcut(lnkPath, target, arguments, workingDir, iconLocation)
}
