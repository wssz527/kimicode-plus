package desktop

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"errors"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync/atomic"
	"testing"
	"time"
	"unicode/utf16"

	"github.com/coder/websocket"
)

func syntheticWindowsPE(machine uint16, electron bool, fuses string) []byte {
	var buf bytes.Buffer
	header := make([]byte, 0x100)
	header[0] = 'M'
	header[1] = 'Z'
	binary.LittleEndian.PutUint32(header[0x3c:0x40], 0x80)
	copy(header[0x80:0x84], []byte("PE\x00\x00"))
	binary.LittleEndian.PutUint16(header[0x84:0x86], machine)
	buf.Write(header)
	if electron {
		buf.WriteString("Electron/45.1.0 Chromium/134.0.0.0")
	}
	if fuses != "" {
		buf.WriteString(fuseSentinelPrefix)
		buf.WriteString(fuseSentinelSuffix)
		buf.WriteByte(1)
		buf.WriteByte(byte(len(fuses)))
		buf.WriteString(fuses)
	}
	return buf.Bytes()
}

func TestResolveWindowsKimiExecutableCustomInstallAndUpdates(t *testing.T) {
	const sid = "S-1-5-21-1000-2000-1001"
	const customExe = `D:\Apps\Kimi Code\Kimi Code.exe`
	const movedExe = `E:\Programs\Kimi Code\Kimi Code.exe`
	const started = "2026-12-09T03:00:00.000000Z"
	running := WindowsProcessInfo{PID: 4321, OwnerSID: sid, Executable: customExe, CommandLine: `"` + customExe + `"`, Started: started}

	resolved, err := ResolveWindowsKimiExecutable(`C:\Users\Administrator\AppData\Local`, "", nil, WindowsExecutableDiscovery{SID: sid, Processes: []WindowsProcessInfo{running}})
	if err != nil || !WindowsPathEqual(resolved, customExe) {
		t.Fatalf("running custom installation must not fall back to the C drive: path=%q err=%v", resolved, err)
	}
	if resolved, err := ResolveWindowsKimiExecutable("", customExe, nil, WindowsExecutableDiscovery{}); err != nil || !WindowsPathEqual(resolved, customExe) {
		t.Fatalf("explicit custom path must remain supported: path=%q err=%v", resolved, err)
	}
	const uncExe = `\\NAS\Tools\Kimi Code\Kimi Code.exe`
	if resolved, err := ResolveWindowsKimiExecutable("", uncExe, nil, WindowsExecutableDiscovery{}); err != nil || !WindowsPathEqual(resolved, uncExe) {
		t.Fatalf("explicit UNC installation path must be accepted: path=%q err=%v", resolved, err)
	}
	if candidate := windowsInstallationCandidate(`\\NAS\Tools\Kimi Code\Kimi Code.exe,0`); !WindowsPathEqual(candidate, uncExe) {
		t.Fatalf("UNC icon path lost its installation: %q", candidate)
	}

	other := running
	other.PID = 4322
	other.Executable = movedExe
	other.CommandLine = `"` + movedExe + `"`
	if _, err := ResolveWindowsKimiExecutable("", "", nil, WindowsExecutableDiscovery{SID: sid, Processes: []WindowsProcessInfo{running, other}}); err == nil || !strings.Contains(err.Error(), "--kimi-exe") {
		t.Fatalf("two installations must require a disambiguating path: %v", err)
	}
	other = running
	other.PID = 4323
	if resolved, err := ResolveWindowsKimiExecutable("", "", nil, WindowsExecutableDiscovery{SID: sid, Processes: []WindowsProcessInfo{running, other}}); err != nil || !WindowsPathEqual(resolved, customExe) {
		t.Fatalf("multiple processes from one installation are not multiple install paths: path=%q err=%v", resolved, err)
	}

	dataDir := t.TempDir()
	cfg := &WindowsLauncherConfig{DataDir: dataDir, KimiHome: `D:\Data\.kimi-code`, AllowDailyInstance: true}
	encoded, err := json.Marshal(cfg)
	if err != nil {
		t.Fatal(err)
	}
	_, _, configPath, _ := WindowsLauncherPaths(dataDir)
	if err := os.MkdirAll(filepath.Dir(configPath), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(configPath, encoded, 0o600); err != nil {
		t.Fatal(err)
	}
	if err := RememberWindowsKimiExecutable(dataDir, customExe); err != nil {
		t.Fatal(err)
	}
	saved, err := ReadWindowsLauncherConfig(dataDir)
	if err != nil || saved == nil || !WindowsPathEqual(saved.KimiExecutable, customExe) || saved.KimiHome != cfg.KimiHome || !saved.AllowDailyInstance {
		t.Fatalf("verified path must survive an update without resetting launcher settings: %+v err=%v", saved, err)
	}
	if err := RememberWindowsKimiExecutable(dataDir, customExe); err != nil {
		t.Fatalf("unchanged path must be an idempotent update: %v", err)
	}
	if _, err := ResolveWindowsKimiExecutable(`C:\Users\Administrator\AppData\Local`, "", nil, WindowsExecutableDiscovery{}); err == nil || !strings.Contains(err.Error(), "--kimi-exe") {
		t.Fatalf("missing installation must show a custom-directory example instead of a C-drive open error: %v", err)
	}
}

func TestResolveWindowsKimiExecutableSavedAndInstalledPaths(t *testing.T) {
	// Real per-OS paths exercise the existing-file gate; Windows CI therefore
	// covers a genuine non-default absolute path on its own filesystem.
	for name, tc := range map[string]struct {
		saved        bool
		installed    bool
		localAppData bool
	}{
		"saved across upgrades":       {saved: true},
		"new installation record":     {installed: true},
		"local app data moved from C": {localAppData: true},
	} {
		t.Run(name, func(t *testing.T) {
			root := t.TempDir()
			executableDir := root
			localAppData := ""
			if tc.localAppData {
				localAppData = filepath.Join(root, "Local")
				executableDir = filepath.Join(localAppData, "Programs", "Kimi Code")
			}
			if err := os.MkdirAll(executableDir, 0o700); err != nil {
				t.Fatal(err)
			}
			customExe := filepath.Join(executableDir, WindowsKimiExecutableName)
			if err := os.WriteFile(customExe, []byte("synthetic"), 0o600); err != nil {
				t.Fatal(err)
			}
			var saved *WindowsLauncherConfig
			if tc.saved {
				saved = &WindowsLauncherConfig{KimiExecutable: customExe}
			}
			discovery := WindowsExecutableDiscovery{}
			if tc.installed {
				discovery.Installed = []string{customExe + ",0"}
			}
			resolved, err := ResolveWindowsKimiExecutable(localAppData, "", saved, discovery)
			if err != nil || !WindowsPathEqual(resolved, customExe) {
				t.Fatalf("custom absolute path = %q, want %q, err=%v", resolved, customExe, err)
			}
		})
	}
}

func TestWindowsInstallationCandidate(t *testing.T) {
	for input, expected := range map[string]string{
		`"D:\Apps\Kimi Code\Kimi Code.exe",0`: `D:\Apps\Kimi Code\Kimi Code.exe`,
		`D:\Apps\Kimi Code`:                   `D:\Apps\Kimi Code\Kimi Code.exe`,
		`not-an-installation`:                 "",
	} {
		if actual := windowsInstallationCandidate(input); !WindowsPathEqual(actual, expected) && (actual != "" || expected != "") {
			t.Errorf("windowsInstallationCandidate(%q) = %q, want %q", input, actual, expected)
		}
	}
}

func TestWindowsLauncherScriptDoesNotPinHistoricalHost(t *testing.T) {
	dir := t.TempDir()
	old, err := RenderWindowsLauncherVBS(`D:\Tools\enhanced-kimi.exe`, dir, `D:\Data\.kimi-code`, 0)
	if err != nil {
		t.Fatal(err)
	}
	for _, unwanted := range []string{"--kimi-exe", `D:\Old\Kimi Code`} {
		if strings.Contains(old, unwanted) {
			t.Fatalf("launcher script must not pin historical host %q:\n%s", unwanted, old)
		}
	}
	for _, wanted := range []string{`D:\Tools\enhanced-kimi.exe`, "--allow-daily-instance", `D:\Data\.kimi-code`} {
		if !strings.Contains(old, wanted) {
			t.Fatalf("launcher script lost %q:\n%s", wanted, old)
		}
	}
}

func TestRememberWindowsKimiExecutableRepairsInvalidConfig(t *testing.T) {
	dir := t.TempDir()
	_, _, configPath, _ := WindowsLauncherPaths(dir)
	if err := os.MkdirAll(filepath.Dir(configPath), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(configPath, []byte("{invalid json"), 0o600); err != nil {
		t.Fatal(err)
	}
	const exe = `D:\Moved\Kimi Code\Kimi Code.exe`
	if err := RememberWindowsKimiExecutable(dir, exe); err != nil {
		t.Fatalf("verified host must repair a damaged cache: %v", err)
	}
	cfg, err := ReadWindowsLauncherConfig(dir)
	if err != nil || cfg == nil || !WindowsPathEqual(cfg.KimiExecutable, exe) {
		t.Fatalf("repaired config = %+v, err=%v", cfg, err)
	}
}

func TestVerifyWindowsPEAndFuses(t *testing.T) {
	amd64Bin := syntheticWindowsPE(windowsPEMachineAMD64, true, "101100001")
	info, err := VerifyWindowsPEAndFuses(amd64Bin)
	if err != nil {
		t.Fatalf("valid x64 PE rejected: %v", err)
	}
	if info.Arch != "amd64" || !info.ElectronPresent || !info.InspectorFuseOn {
		t.Fatalf("unexpected PE info: %+v", info)
	}

	arm64Bin := syntheticWindowsPE(windowsPEMachineARM64, true, "101100001")
	info, err = VerifyWindowsPEAndFuses(arm64Bin)
	if err != nil || info.Arch != "arm64" {
		t.Fatalf("valid arm64 PE rejected: info=%+v err=%v", info, err)
	}

	if _, err := VerifyWindowsPEAndFuses(syntheticWindowsPE(0x014c, true, "101100001")); !errors.Is(err, ErrWindowsInvalidPE) {
		t.Fatalf("32-bit x86 PE should be rejected: %v", err)
	}
	if _, err := VerifyWindowsPEAndFuses(syntheticWindowsPE(windowsPEMachineAMD64, false, "101100001")); !errors.Is(err, ErrWindowsNotElectron) {
		t.Fatalf("non-Electron PE should be rejected: %v", err)
	}
	if _, err := VerifyWindowsPEAndFuses(syntheticWindowsPE(windowsPEMachineAMD64, true, "101000001")); !errors.Is(err, ErrInspectorDisabled) {
		t.Fatalf("disabled fuse should be rejected: %v", err)
	}

	// Verify streaming file scan matches in-memory check.
	exePath := filepath.Join(t.TempDir(), "Kimi Code.exe")
	if err := os.WriteFile(exePath, amd64Bin, 0o600); err != nil {
		t.Fatal(err)
	}
	fileInfo, err := VerifyWindowsBinaryFile(exePath)
	if err != nil || fileInfo.Arch != "amd64" || !fileInfo.InspectorFuseOn {
		t.Fatalf("streaming binary check failed: info=%+v err=%v", fileInfo, err)
	}
}

func TestWindowsFuseV1UsesKnownPositions(t *testing.T) {
	for _, tc := range []struct {
		bits          string
		inspect, live bool
	}{
		{"1011", true, true}, {"10110000101r", true, true}, {"00110000101", true, false},
		{"10100000101", false, false}, {"101", false, false},
	} {
		binary := syntheticWindowsPE(windowsPEMachineAMD64, true, tc.bits)
		inMemory, _ := VerifyWindowsPEAndFuses(binary)
		path := filepath.Join(t.TempDir(), WindowsKimiExecutableName)
		if err := os.WriteFile(path, binary, 0o600); err != nil {
			t.Fatal(err)
		}
		streamed, _ := VerifyWindowsBinaryFile(path)
		for _, info := range []WindowsBinaryInfo{inMemory, streamed} {
			if info.supportsInspector() != tc.inspect || info.supportsLiveAttach() != tc.live {
				t.Fatalf("fuses %q gave %+v", tc.bits, info)
			}
		}
	}
}

func TestSelectWindowsMainProcessesAndLauncherDebugExemption(t *testing.T) {
	sid := "S-1-5-21-1000-2000-1001"
	exe := `C:\Users\Alice\AppData\Local\Programs\Kimi Code\Kimi Code.exe`
	started := "2026-11-19T06:00:00.123456Z"
	procs := []WindowsProcessInfo{
		// Different user SID -> ignored
		{PID: 101, OwnerSID: "S-1-5-21-9999-1002", Executable: exe, CommandLine: `"` + exe + `"`, Started: started},
		// Renderer helper -> ignored
		{PID: 102, OwnerSID: sid, Executable: exe, CommandLine: `"` + exe + `" --type=renderer`, Started: started},
		// Internal helper script -> ignored
		{PID: 103, OwnerSID: sid, Executable: exe, CommandLine: `"` + exe + `" ./bin/kimi-datasource.mjs`, Started: started},
		// Real launcher-managed main process -> matched
		{PID: 104, OwnerSID: sid, Executable: exe, CommandLine: `"` + exe + `" --remote-debugging-port=54321 --remote-debugging-address=127.0.0.1`, Started: started},
	}

	selected, err := SelectWindowsMainProcesses(sid, procs, exe, "")
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if len(selected) != 1 || selected[0].PID != 104 {
		t.Fatalf("expected only PID 104, got %+v", selected)
	}

	// Without a matching launcher lease, --remote-debugging-port is treated as a debug instance.
	if !IsWindowsDebugInstance(selected[0], nil) {
		t.Fatal("unleased --remote-debugging-port must be treated as debug instance")
	}

	// With a matching launcher lease (PID + start time + executable + port), it is a daily instance!
	lease := &WindowsLauncherState{
		PID:          104,
		DebugPort:    54321,
		OwnerSID:     sid,
		Executable:   exe,
		Started:      started,
		LaunchedByUs: true,
	}
	if IsWindowsDebugInstance(selected[0], lease) {
		t.Fatal("launcher-owned process with exact matching port must be treated as daily instance")
	}

	// Mismatched port, extra --inspect, or non-loopback address still counts as debug instance!
	for name, cmd := range map[string]string{
		"wrong port":        `"` + exe + `" --remote-debugging-port=9222`,
		"extra inspect":     `"` + exe + `" --remote-debugging-port=54321 --inspect=9229`,
		"all interfaces":    `"` + exe + `" --remote-debugging-port=54321 --remote-debugging-address=0.0.0.0`,
		"alternate profile": `"` + exe + `" --remote-debugging-port=54321 --user-data-dir=C:\tmp\alt`,
	} {
		p := selected[0]
		p.CommandLine = cmd
		if !IsWindowsDebugInstance(p, lease) {
			t.Fatalf("%s: must still be treated as debug instance", name)
		}
	}

	// PID reuse (different start time) invalidates the lease and identity check!
	reused := selected[0]
	reused.Started = "2026-11-19T07:00:00.000000Z"
	if !IsWindowsDebugInstance(reused, lease) {
		t.Fatal("PID reuse with different start time must invalidate launcher lease")
	}
	if err := VerifyWindowsProcessIdentity(selected[0], reused); err == nil {
		t.Fatal("VerifyWindowsProcessIdentity accepted changed start time")
	}
}

func TestWindowsDebugPortOwnerAndForeignClientDetection(t *testing.T) {
	// Reject 0.0.0.0 listener even if PID matches.
	err := VerifyWindowsDebugPortOwner([]WindowsPortListener{
		{PID: 500, LocalAddress: "0.0.0.0", LocalPort: 51234},
	}, 51234, 500)
	if !errors.Is(err, ErrWindowsPortNotLocal) {
		t.Fatalf("expected non-loopback rejection, got %v", err)
	}

	// Reject wrong PID on 127.0.0.1.
	err = VerifyWindowsDebugPortOwner([]WindowsPortListener{
		{PID: 999, LocalAddress: "127.0.0.1", LocalPort: 51234},
	}, 51234, 500)
	if !errors.Is(err, ErrWindowsPortNotOwned) {
		t.Fatalf("expected wrong PID rejection, got %v", err)
	}

	// Accept exact PID on 127.0.0.1.
	if err := VerifyWindowsDebugPortOwner([]WindowsPortListener{
		{PID: 500, LocalAddress: "127.0.0.1", LocalPort: 51234},
	}, 51234, 500); err != nil {
		t.Fatalf("valid loopback listener rejected: %v", err)
	}

	// Detect foreign local client connected to debugging port alongside our own PID.
	conns := []WindowsTCPConnection{
		// Our own connection (selfPID=700 <-> hostPID=500)
		{PID: 500, LocalAddress: "127.0.0.1", LocalPort: 51234, RemoteAddress: "127.0.0.1", RemotePort: 60001, State: "Established"},
		{PID: 700, LocalAddress: "127.0.0.1", LocalPort: 60001, RemoteAddress: "127.0.0.1", RemotePort: 51234, State: "Established"},
		// Foreign process (PID=888 <-> hostPID=500)
		{PID: 500, LocalAddress: "127.0.0.1", LocalPort: 51234, RemoteAddress: "127.0.0.1", RemotePort: 60002, State: "Established"},
		{PID: 888, LocalAddress: "127.0.0.1", LocalPort: 60002, RemoteAddress: "127.0.0.1", RemotePort: 51234, State: "Established"},
	}
	alerts := DetectForeignDebugClients(conns, 51234, 500, 700)
	if len(alerts) != 1 || alerts[0].PeerPID != 888 {
		t.Fatalf("expected 1 foreign alert for PID 888, got %+v", alerts)
	}
	if !strings.Contains(FormatDebugClientAlerts(alerts), "PID 888") {
		t.Fatalf("unexpected alert text: %s", FormatDebugClientAlerts(alerts))
	}
}

type fakeShortcutBackend struct {
	shortcuts  []WindowsShortcutInfo
	failOnPath string
	nonce      string
	retargeted map[string]struct{ target, args, workDir, icon string }
}

func (f *fakeShortcutBackend) ListKimiShortcuts(string) ([]WindowsShortcutInfo, error) {
	return append([]WindowsShortcutInfo(nil), f.shortcuts...), nil
}

func (f *fakeShortcutBackend) RetargetShortcut(lnkPath, targetPath, arguments, workingDir, iconLocation string) error {
	if f.failOnPath != "" && lnkPath == f.failOnPath {
		return errors.New("simulated shortcut write failure")
	}
	if f.retargeted == nil {
		f.retargeted = map[string]struct{ target, args, workDir, icon string }{}
	}
	f.retargeted[lnkPath] = struct{ target, args, workDir, icon string }{targetPath, arguments, workingDir, iconLocation}
	payload := "MODIFIED-LNK:" + targetPath + "|" + arguments
	if f.nonce != "" {
		payload += "|" + f.nonce
	}
	return os.WriteFile(lnkPath, []byte(payload), 0o600)
}

type mutatingFailureShortcutBackend struct {
	*fakeShortcutBackend
	failOnPath  string
	mutatePath  string
	mutateBytes []byte
}

func (b *mutatingFailureShortcutBackend) RetargetShortcut(lnkPath, targetPath, arguments, workingDir, iconLocation string) error {
	if lnkPath == b.failOnPath {
		if err := os.WriteFile(b.mutatePath, b.mutateBytes, 0o600); err != nil {
			return err
		}
		return errors.New("simulated shortcut failure after external change")
	}
	return b.fakeShortcutBackend.RetargetShortcut(lnkPath, targetPath, arguments, workingDir, iconLocation)
}

type windowsShortcutTestSetup struct {
	dataDir   string
	lnks      []string
	originals [][]byte
	cfg       WindowsLauncherConfig
	shortcuts []WindowsShortcutInfo
}

func prepareWindowsShortcutTest(t *testing.T, count int) windowsShortcutTestSetup {
	t.Helper()
	origWriteFile := windowsShortcutWriteFile
	origWriteManifest := windowsShortcutWriteManifest
	origRemoveScript := windowsShortcutRemoveScript
	t.Cleanup(func() {
		windowsShortcutWriteFile = origWriteFile
		windowsShortcutWriteManifest = origWriteManifest
		windowsShortcutRemoveScript = origRemoveScript
	})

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
	setup := windowsShortcutTestSetup{dataDir: filepath.Join(dir, "data 中文")}
	kimiExe := `C:\Users\张三\AppData\Local\Programs\Kimi Code\Kimi Code.exe`
	for i := 0; i < count; i++ {
		lnk := filepath.Join(dir, "Kimi Code "+strconv.Itoa(i+1)+".lnk")
		original := []byte("ORIGINAL-LNK-" + strconv.Itoa(i+1))
		if err := os.WriteFile(lnk, original, 0o600); err != nil {
			t.Fatal(err)
		}
		setup.lnks = append(setup.lnks, lnk)
		setup.originals = append(setup.originals, original)
		setup.shortcuts = append(setup.shortcuts, WindowsShortcutInfo{
			Path:             lnk,
			TargetPath:       kimiExe,
			WorkingDirectory: `C:\Users\张三\AppData\Local\Programs\Kimi Code`,
			Location:         "desktop",
		})
	}
	setup.cfg = WindowsLauncherConfig{
		DataDir:            setup.dataDir,
		Executable:         `C:\Tools\enhanced-kimi.exe`,
		KimiExecutable:     kimiExe,
		AllowDailyInstance: true,
	}
	return setup
}

func TestWindowsShortcutBackupRetargetRollbackAndRestore(t *testing.T) {
	// wscript.exe is resolved dynamically now; any host (including macOS CI)
	// can run this test by provisioning a fake Windows root.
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
	dataDir := filepath.Join(dir, "ekd-data")
	startLnk := filepath.Join(dir, "StartMenu", "Kimi Code.lnk")
	deskLnk := filepath.Join(dir, "Desktop", "Kimi Code.lnk")
	if err := os.MkdirAll(filepath.Dir(startLnk), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(filepath.Dir(deskLnk), 0o755); err != nil {
		t.Fatal(err)
	}
	origStart := []byte("ORIGINAL-START-MENU-LNK-BYTES")
	origDesk := []byte("ORIGINAL-DESKTOP-LNK-BYTES")
	if err := os.WriteFile(startLnk, origStart, 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(deskLnk, origDesk, 0o600); err != nil {
		t.Fatal(err)
	}

	kimiExe := `C:\Users\Alice\AppData\Local\Programs\Kimi Code\Kimi Code.exe`
	baseCfg := WindowsLauncherConfig{
		DataDir:            dataDir,
		Executable:         `C:\Tools\enhanced-kimi.exe`,
		KimiExecutable:     kimiExe,
		AllowDailyInstance: true,
	}
	shortcuts := []WindowsShortcutInfo{
		{Path: startLnk, TargetPath: kimiExe, WorkingDirectory: filepath.Dir(kimiExe), IconLocation: kimiExe + ",0", Location: "start_menu"},
		{Path: deskLnk, TargetPath: kimiExe, WorkingDirectory: filepath.Dir(kimiExe), IconLocation: "", Location: "desktop"},
	}

	// Consent required when AllowDailyInstance is false.
	noConsent := baseCfg
	noConsent.AllowDailyInstance = false
	if _, _, err := InstallWindowsLauncherAndShortcuts(noConsent, &fakeShortcutBackend{shortcuts: shortcuts}); !errors.Is(err, ErrConsentRequired) {
		t.Fatalf("expected ErrConsentRequired, got %v", err)
	}

	// Failure on second shortcut must roll back the first shortcut to exact original bytes!
	failingBackend := &fakeShortcutBackend{shortcuts: shortcuts, failOnPath: deskLnk}
	if _, _, err := InstallWindowsLauncherAndShortcuts(baseCfg, failingBackend); err == nil {
		t.Fatal("expected retarget failure")
	}
	gotStart, _ := os.ReadFile(startLnk)
	if !bytes.Equal(gotStart, origStart) {
		t.Fatalf("first shortcut was not rolled back on mid-way failure: got %q", string(gotStart))
	}

	// Clean install succeeds, backs up both, retargets both, and preserves icon!
	okBackend := &fakeShortcutBackend{shortcuts: shortcuts}
	state, manifest, err := InstallWindowsLauncherAndShortcuts(baseCfg, okBackend)
	if err != nil {
		t.Fatalf("install failed: %v", err)
	}
	if !state.Enabled || state.ShortcutCount != 2 || len(manifest.Entries) != 2 {
		t.Fatalf("unexpected install state: state=%+v manifest=%+v", state, manifest)
	}
	if !WindowsLauncherStatus(dataDir).Enabled {
		t.Fatal("WindowsLauncherStatus should report enabled")
	}
	if okBackend.retargeted[deskLnk].icon != kimiExe+",0" {
		t.Fatalf("desktop shortcut did not preserve Kimi icon: %+v", okBackend.retargeted[deskLnk])
	}
	_, launcherScriptPath, _, _ := WindowsLauncherPaths(dataDir)
	wantArgs := `//B //Nologo "` + launcherScriptPath + `"`
	if okBackend.retargeted[startLnk].args != wantArgs {
		t.Fatalf("shortcut arguments must quote the launcher script path: %q", okBackend.retargeted[startLnk].args)
	}
	if okBackend.retargeted[startLnk].target != wscript {
		t.Fatalf("retarget target must be the resolved wscript host: %q", okBackend.retargeted[startLnk].target)
	}

	// Re-installing after modification must NOT overwrite the original backup bytes!
	if _, _, err := InstallWindowsLauncherAndShortcuts(baseCfg, okBackend); err != nil {
		t.Fatalf("re-install failed: %v", err)
	}

	// One-click restore returns both shortcuts verbatim and marks launcher disabled.
	restoredState, count, err := RestoreWindowsShortcuts(dataDir)
	if err != nil {
		t.Fatalf("restore failed: %v", err)
	}
	if restoredState.Enabled || count != 2 {
		t.Fatalf("unexpected restore state: state=%+v count=%d", restoredState, count)
	}
	gotStart, _ = os.ReadFile(startLnk)
	gotDesk, _ := os.ReadFile(deskLnk)
	if !bytes.Equal(gotStart, origStart) || !bytes.Equal(gotDesk, origDesk) {
		t.Fatalf("restored shortcuts do not match originals verbatim")
	}
	if WindowsLauncherStatus(dataDir).Enabled {
		t.Fatal("WindowsLauncherStatus should report disabled after restore")
	}
}

func TestWindowsShortcutRollbackFailureRecovery(t *testing.T) {
	t.Run("rollback-write-failure-keeps-manifest-for-restore-retry", func(t *testing.T) {
		setup := prepareWindowsShortcutTest(t, 2)
		windowsShortcutWriteFile = func(path string, data []byte) error {
			if cleanWindowsPath(path) == cleanWindowsPath(setup.lnks[0]) {
				return errors.New("simulated rollback sharing violation")
			}
			return writeFileDirect(path, data)
		}

		state, _, err := InstallWindowsLauncherAndShortcuts(
			setup.cfg,
			&fakeShortcutBackend{shortcuts: setup.shortcuts, failOnPath: setup.lnks[1]},
		)
		if err == nil || !strings.Contains(err.Error(), "回滚未完成") || !strings.Contains(err.Error(), "simulated rollback sharing violation") {
			t.Fatalf("expected rollback failure, got %v", err)
		}
		if !state.Enabled || state.Error == "" {
			t.Fatalf("residual takeover state was not reported: %+v", state)
		}
		firstAfterFailure, readErr := os.ReadFile(setup.lnks[0])
		if readErr != nil || bytes.Equal(firstAfterFailure, setup.originals[0]) {
			t.Fatalf("failed rollback unexpectedly restored first shortcut: bytes=%q err=%v", firstAfterFailure, readErr)
		}
		secondAfterFailure, readErr := os.ReadFile(setup.lnks[1])
		if readErr != nil || !bytes.Equal(secondAfterFailure, setup.originals[1]) {
			t.Fatalf("untouched failing shortcut changed: bytes=%q err=%v", secondAfterFailure, readErr)
		}
		manifest, readErr := ReadWindowsShortcutManifest(setup.dataDir)
		if readErr != nil || manifest == nil || !manifest.Enabled {
			t.Fatalf("manifest must stay enabled for recovery: manifest=%+v err=%v", manifest, readErr)
		}
		if !WindowsLauncherStatus(setup.dataDir).Enabled {
			t.Fatal("residual takeover should remain visible until recovery succeeds")
		}

		windowsShortcutWriteFile = writeFileDirect
		restoredState, count, err := RestoreWindowsShortcuts(setup.dataDir)
		if err != nil || restoredState.Enabled || count != 1 {
			t.Fatalf("restore retry failed: state=%+v count=%d err=%v", restoredState, count, err)
		}
		for i, path := range setup.lnks {
			got, readErr := os.ReadFile(path)
			if readErr != nil || !bytes.Equal(got, setup.originals[i]) {
				t.Fatalf("shortcut %d not restored by retry: bytes=%q err=%v", i, got, readErr)
			}
		}

		if _, _, err := InstallWindowsLauncherAndShortcuts(setup.cfg, &fakeShortcutBackend{shortcuts: setup.shortcuts}); err != nil {
			t.Fatalf("repeat install after recovery failed: %v", err)
		}
		restoredState, count, err = RestoreWindowsShortcuts(setup.dataDir)
		if err != nil || restoredState.Enabled || count != 2 {
			t.Fatalf("restore after repeat install failed: state=%+v count=%d err=%v", restoredState, count, err)
		}
		for i, path := range setup.lnks {
			got, readErr := os.ReadFile(path)
			if readErr != nil || !bytes.Equal(got, setup.originals[i]) {
				t.Fatalf("repeat install did not preserve original backup for shortcut %d: bytes=%q err=%v", i, got, readErr)
			}
		}
	})

	t.Run("manifest-disable-failure-keeps-restore-retryable", func(t *testing.T) {
		setup := prepareWindowsShortcutTest(t, 2)
		windowsShortcutWriteManifest = func(dataDir string, manifest *WindowsShortcutManifest) error {
			if !manifest.Enabled {
				return errors.New("simulated manifest sharing violation")
			}
			return writeWindowsShortcutManifest(dataDir, manifest)
		}

		state, _, err := InstallWindowsLauncherAndShortcuts(
			setup.cfg,
			&fakeShortcutBackend{shortcuts: setup.shortcuts, failOnPath: setup.lnks[1]},
		)
		if err == nil || !strings.Contains(err.Error(), "更新备份清单失败") || strings.Contains(err.Error(), "已回滚全部改动") {
			t.Fatalf("expected recoverable manifest commit failure, got %v", err)
		}
		if !state.Enabled || state.Error == "" {
			t.Fatalf("manifest commit failure state = %+v", state)
		}
		for i, path := range setup.lnks {
			got, readErr := os.ReadFile(path)
			if readErr != nil || !bytes.Equal(got, setup.originals[i]) {
				t.Fatalf("shortcut %d was not rolled back before manifest failure: bytes=%q err=%v", i, got, readErr)
			}
		}
		manifest, readErr := ReadWindowsShortcutManifest(setup.dataDir)
		if readErr != nil || manifest == nil || !manifest.Enabled {
			t.Fatalf("on-disk manifest should remain enabled after failed commit: manifest=%+v err=%v", manifest, readErr)
		}

		windowsShortcutWriteManifest = writeWindowsShortcutManifest
		restoredState, count, err := RestoreWindowsShortcuts(setup.dataDir)
		if err != nil || restoredState.Enabled || count != 0 {
			t.Fatalf("restore retry after manifest failure failed: state=%+v count=%d err=%v", restoredState, count, err)
		}
		manifest, readErr = ReadWindowsShortcutManifest(setup.dataDir)
		if readErr != nil || manifest == nil || manifest.Enabled {
			t.Fatalf("manifest was not disabled by retry: manifest=%+v err=%v", manifest, readErr)
		}
		if _, statErr := os.Stat(restoredState.Path); !errors.Is(statErr, os.ErrNotExist) {
			t.Fatalf("launcher script still present after retry: %v", statErr)
		}
	})

	t.Run("repeat-install-rollback-restores-prior-takeover", func(t *testing.T) {
		setup := prepareWindowsShortcutTest(t, 2)
		if _, _, err := InstallWindowsLauncherAndShortcuts(setup.cfg, &fakeShortcutBackend{shortcuts: setup.shortcuts}); err != nil {
			t.Fatalf("initial install failed: %v", err)
		}
		priorManaged := make([][]byte, len(setup.lnks))
		for i, path := range setup.lnks {
			raw, err := os.ReadFile(path)
			if err != nil {
				t.Fatal(err)
			}
			priorManaged[i] = raw
		}

		state, _, err := InstallWindowsLauncherAndShortcuts(
			setup.cfg,
			&fakeShortcutBackend{shortcuts: setup.shortcuts, nonce: "reinstall-attempt", failOnPath: setup.lnks[1]},
		)
		if err == nil || !strings.Contains(err.Error(), "原有快捷方式接管保持启用") {
			t.Fatalf("expected repeat-install rollback, got %v", err)
		}
		if !state.Enabled {
			t.Fatalf("repeat-install failure should keep takeover enabled: %+v", state)
		}
		for i, path := range setup.lnks {
			got, readErr := os.ReadFile(path)
			if readErr != nil || !bytes.Equal(got, priorManaged[i]) {
				t.Fatalf("shortcut %d did not return to its prior managed bytes: got=%q want=%q err=%v", i, got, priorManaged[i], readErr)
			}
		}
		manifest, readErr := ReadWindowsShortcutManifest(setup.dataDir)
		if readErr != nil || manifest == nil || !manifest.Enabled {
			t.Fatalf("manifest changed during failed repeat install: manifest=%+v err=%v", manifest, readErr)
		}
		if !WindowsLauncherStatus(setup.dataDir).Enabled {
			t.Fatal("launcher status should remain enabled after failed repeat install")
		}

		restoredState, count, err := RestoreWindowsShortcuts(setup.dataDir)
		if err != nil || restoredState.Enabled || count != 2 {
			t.Fatalf("restore after repeat-install failure failed: state=%+v count=%d err=%v", restoredState, count, err)
		}
		for i, path := range setup.lnks {
			got, readErr := os.ReadFile(path)
			if readErr != nil || !bytes.Equal(got, setup.originals[i]) {
				t.Fatalf("shortcut %d was not restored from its original backup: got=%q want=%q err=%v", i, got, setup.originals[i], readErr)
			}
		}
	})

	t.Run("rollback-and-retry-preserve-unrelated-shortcut", func(t *testing.T) {
		setup := prepareWindowsShortcutTest(t, 3)
		if _, _, err := InstallWindowsLauncherAndShortcuts(setup.cfg, &fakeShortcutBackend{shortcuts: setup.shortcuts}); err != nil {
			t.Fatalf("initial install failed: %v", err)
		}
		priorManaged := make([][]byte, len(setup.lnks))
		for i, path := range setup.lnks {
			raw, err := os.ReadFile(path)
			if err != nil {
				t.Fatal(err)
			}
			priorManaged[i] = raw
		}
		foreign := []byte("UNRELATED-EXTERNAL-SHORTCUT")
		backend := &mutatingFailureShortcutBackend{
			fakeShortcutBackend: &fakeShortcutBackend{shortcuts: setup.shortcuts, nonce: "repeat-attempt"},
			failOnPath:          setup.lnks[1],
			mutatePath:          setup.lnks[2],
			mutateBytes:         foreign,
		}

		state, _, err := InstallWindowsLauncherAndShortcuts(setup.cfg, backend)
		if err == nil || !state.Enabled {
			t.Fatalf("expected enabled rollback failure state, got state=%+v err=%v", state, err)
		}
		first, err := os.ReadFile(setup.lnks[0])
		if err != nil || !bytes.Equal(first, priorManaged[0]) {
			t.Fatalf("modified shortcut was not rolled back: got=%q want=%q err=%v", first, priorManaged[0], err)
		}
		second, err := os.ReadFile(setup.lnks[1])
		if err != nil || !bytes.Equal(second, priorManaged[1]) {
			t.Fatalf("failing shortcut changed: got=%q want=%q err=%v", second, priorManaged[1], err)
		}
		third, err := os.ReadFile(setup.lnks[2])
		if err != nil || !bytes.Equal(third, foreign) {
			t.Fatalf("unrelated shortcut was overwritten during rollback: got=%q err=%v", third, err)
		}

		restoredState, count, err := RestoreWindowsShortcuts(setup.dataDir)
		if err != nil || restoredState.Enabled || count != 2 {
			t.Fatalf("restore after external change failed: state=%+v count=%d err=%v", restoredState, count, err)
		}
		for i := 0; i < 2; i++ {
			got, readErr := os.ReadFile(setup.lnks[i])
			if readErr != nil || !bytes.Equal(got, setup.originals[i]) {
				t.Fatalf("managed shortcut %d was not restored: got=%q want=%q err=%v", i, got, setup.originals[i], readErr)
			}
		}
		third, err = os.ReadFile(setup.lnks[2])
		if err != nil || !bytes.Equal(third, foreign) {
			t.Fatalf("unrelated shortcut was overwritten during restore: got=%q err=%v", third, err)
		}
	})

	t.Run("restore-cleanup-failures-are-retryable", func(t *testing.T) {
		setup := prepareWindowsShortcutTest(t, 2)
		if _, _, err := InstallWindowsLauncherAndShortcuts(setup.cfg, &fakeShortcutBackend{shortcuts: setup.shortcuts}); err != nil {
			t.Fatalf("initial install failed: %v", err)
		}
		windowsShortcutWriteManifest = func(dataDir string, manifest *WindowsShortcutManifest) error {
			if !manifest.Enabled {
				return errors.New("simulated restore manifest lock")
			}
			return writeWindowsShortcutManifest(dataDir, manifest)
		}

		state, count, err := RestoreWindowsShortcuts(setup.dataDir)
		if err == nil || !strings.Contains(err.Error(), "更新快捷方式备份清单失败") || !state.Enabled {
			t.Fatalf("expected retryable restore manifest failure, got state=%+v count=%d err=%v", state, count, err)
		}
		manifest, readErr := ReadWindowsShortcutManifest(setup.dataDir)
		if readErr != nil || manifest == nil || !manifest.Enabled {
			t.Fatalf("manifest should stay enabled after restore commit failure: manifest=%+v err=%v", manifest, readErr)
		}
		if _, statErr := os.Stat(state.Path); statErr != nil {
			t.Fatalf("launcher script was removed despite manifest commit failure: %v", statErr)
		}
		for i, path := range setup.lnks {
			got, readErr := os.ReadFile(path)
			if readErr != nil || !bytes.Equal(got, setup.originals[i]) {
				t.Fatalf("shortcut %d was not restored before manifest failure: got=%q err=%v", i, got, readErr)
			}
		}

		windowsShortcutWriteManifest = writeWindowsShortcutManifest
		windowsShortcutRemoveScript = func(string) error { return errors.New("simulated launcher script lock") }
		state, count, err = RestoreWindowsShortcuts(setup.dataDir)
		if err == nil || !strings.Contains(err.Error(), "清除启动脚本失败") || state.Enabled {
			t.Fatalf("expected retryable script cleanup failure, got state=%+v count=%d err=%v", state, count, err)
		}
		manifest, readErr = ReadWindowsShortcutManifest(setup.dataDir)
		if readErr != nil || manifest == nil || manifest.Enabled {
			t.Fatalf("manifest should be disabled before script cleanup retry: manifest=%+v err=%v", manifest, readErr)
		}

		windowsShortcutRemoveScript = removeWindowsShortcutScript
		state, count, err = RestoreWindowsShortcuts(setup.dataDir)
		if err != nil || state.Enabled || count != 0 {
			t.Fatalf("restore cleanup retry failed: state=%+v count=%d err=%v", state, count, err)
		}
		if _, statErr := os.Stat(state.Path); !errors.Is(statErr, os.ErrNotExist) {
			t.Fatalf("launcher script still present after cleanup retry: %v", statErr)
		}
	})
}

// windowsShortcutLnkFixture builds a minimal shell-link header with the given
// LinkFlags byte at 0x15 (bit 0x20 = RunAsUser, Explorer 的“以管理员身份运行”）。
func windowsShortcutLnkFixture(flagsByte byte) []byte {
	lnk := []byte{0x4C, 0x00, 0x00, 0x00}
	lnk = append(lnk, windowsShellLinkCLSID...)
	lnk = append(lnk, 0x00, flagsByte, 0x00, 0x00)
	return lnk
}

func TestWindowsShortcutElevatedBytes(t *testing.T) {
	if windowsShortcutElevatedBytes(windowsShortcutLnkFixture(0x00)) {
		t.Fatal("plain shell link reported elevated")
	}
	if !windowsShortcutElevatedBytes(windowsShortcutLnkFixture(0x20)) {
		t.Fatal("RunAsUser flag was not detected from lnk bytes")
	}
	notLnk := []byte("ORIGINAL")
	if windowsShortcutElevatedBytes(notLnk) {
		t.Fatal("non-shell-link bytes reported elevated")
	}
	if windowsShortcutElevatedBytes(windowsShortcutLnkFixture(0x20)[:0x10]) {
		t.Fatal("truncated bytes reported elevated")
	}
	wrongCLSID := windowsShortcutLnkFixture(0x20)
	wrongCLSID[0x04] = 0x99
	if windowsShortcutElevatedBytes(wrongCLSID) {
		t.Fatal("wrong CLSID reported elevated")
	}
}

func TestInstallWindowsShortcutsRejectsElevatedLnk(t *testing.T) {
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
	elevated := windowsShortcutLnkFixture(0x20)
	if err := os.WriteFile(lnk, elevated, 0o600); err != nil {
		t.Fatal(err)
	}
	backend := &fakeShortcutBackend{shortcuts: []WindowsShortcutInfo{{Path: lnk, TargetPath: `D:\Kimi Code.exe`}}}
	cfg := WindowsLauncherConfig{DataDir: dataDir, Executable: `D:\enhanced-kimi.exe`, KimiExecutable: `D:\Kimi Code.exe`, AllowDailyInstance: true}
	if _, _, err := InstallWindowsLauncherAndShortcuts(cfg, backend); err == nil || !strings.Contains(err.Error(), "以管理员身份运行") {
		t.Fatalf("elevated shortcut was taken over: %v", err)
	}
	got, _ := os.ReadFile(lnk)
	if !bytes.Equal(got, elevated) {
		t.Fatal("elevated shortcut was modified before rejection")
	}
	// 同一提权位出现在仍受管的快捷方式上时同样拒绝接管。
	if err := os.WriteFile(lnk, elevated, 0o600); err != nil {
		t.Fatal(err)
	}
	if _, _, err := InstallWindowsLauncherAndShortcuts(cfg, &fakeShortcutBackend{shortcuts: []WindowsShortcutInfo{{Path: lnk, TargetPath: `D:\Kimi Code.exe`, Elevated: true}}}); err == nil || !strings.Contains(err.Error(), "以管理员身份运行") {
		t.Fatalf("backend-reported elevated shortcut was taken over: %v", err)
	}
}

func coreHealthTestRecord(serverURL string, pid int) CoreRuntimeRecord {
	return CoreRuntimeRecord{
		URL:          serverURL,
		PairingToken: strings.Repeat("h", 48),
		PID:          pid,
		Version:      "0.2.32",
	}
}

func coreHealthTestListeners(pid int) func(context.Context, int) ([]WindowsPortListener, error) {
	return func(_ context.Context, port int) ([]WindowsPortListener, error) {
		return []WindowsPortListener{{PID: pid, LocalAddress: "127.0.0.1", LocalPort: port}}, nil
	}
}

func coreHealthTestPort(t *testing.T, rawURL string) int {
	t.Helper()
	parsed, err := url.Parse(rawURL)
	if err != nil {
		t.Fatal(err)
	}
	port, err := strconv.Atoi(parsed.Port())
	if err != nil {
		t.Fatal(err)
	}
	return port
}

func TestDefaultCheckCoreHealthUsesEnhanceEndpointAndProtocol(t *testing.T) {
	t.Run("accepts real enhance health response", func(t *testing.T) {
		var hits atomic.Int64
		var gotAuth atomic.Value
		rec := coreHealthTestRecord("", os.Getpid())
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			hits.Add(1)
			gotAuth.Store(r.Header.Get("Authorization"))
			if r.URL.Path != "/enhance/v1/health" {
				http.NotFound(w, r)
				return
			}
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"status":"OK","version":"0.2.32"}`))
		}))
		t.Cleanup(server.Close)
		rec.URL = server.URL

		seenPort := 0
		healthy := defaultCheckCoreHealth(context.Background(), rec, func(_ context.Context, port int) ([]WindowsPortListener, error) {
			seenPort = port
			return coreHealthTestListeners(rec.PID)(context.Background(), port)
		})
		if !healthy {
			t.Fatal("valid /enhance/v1/health response was rejected")
		}
		if hits.Load() != 1 || gotAuth.Load() != "Bearer "+rec.PairingToken {
			t.Fatalf("health request hits=%d auth=%v", hits.Load(), gotAuth.Load())
		}
		if seenPort != coreHealthTestPort(t, server.URL) {
			t.Fatalf("listener check port=%d, want %d", seenPort, coreHealthTestPort(t, server.URL))
		}
	})

	t.Run("rejects legacy health page and non-JSON responses", func(t *testing.T) {
		var legacyHits atomic.Int64
		var healthHits atomic.Int64
		legacy := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			switch r.URL.Path {
			case "/health":
				legacyHits.Add(1)
				w.WriteHeader(http.StatusOK)
				_, _ = w.Write([]byte(`{"status":"OK"}`))
			case "/enhance/v1/health":
				healthHits.Add(1)
				http.NotFound(w, r)
			default:
				http.NotFound(w, r)
			}
		}))
		t.Cleanup(legacy.Close)
		rec := coreHealthTestRecord(legacy.URL, os.Getpid())
		if defaultCheckCoreHealth(context.Background(), rec, coreHealthTestListeners(rec.PID)) {
			t.Fatal("legacy /health response satisfied /enhance/v1/health")
		}
		if legacyHits.Load() != 0 || healthHits.Load() != 1 {
			t.Fatalf("health probe used wrong endpoint: /health hits=%d /enhance/v1/health hits=%d", legacyHits.Load(), healthHits.Load())
		}

		for name, body := range map[string]string{
			"html":          `<html><body>OK</body></html>`,
			"empty":         ``,
			"missing":       `{"version":"0.2.32"}`,
			"error status":  `{"status":"ERROR"}`,
			"trailing text": `{"status":"OK"} trailing`,
		} {
			t.Run(name, func(t *testing.T) {
				server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
					w.WriteHeader(http.StatusOK)
					_, _ = w.Write([]byte(body))
				}))
				t.Cleanup(server.Close)
				rec := coreHealthTestRecord(server.URL, os.Getpid())
				if defaultCheckCoreHealth(context.Background(), rec, coreHealthTestListeners(rec.PID)) {
					t.Fatalf("invalid health protocol %q was accepted", body)
				}
			})
		}
	})

	t.Run("does not follow redirects with credentials", func(t *testing.T) {
		var redirectedHits atomic.Int64
		target := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			redirectedHits.Add(1)
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"status":"OK"}`))
		}))
		t.Cleanup(target.Close)
		redirector := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			http.Redirect(w, r, target.URL+"/enhance/v1/health", http.StatusTemporaryRedirect)
		}))
		t.Cleanup(redirector.Close)
		rec := coreHealthTestRecord(redirector.URL, os.Getpid())
		if defaultCheckCoreHealth(context.Background(), rec, coreHealthTestListeners(rec.PID)) {
			t.Fatal("redirected health response was accepted")
		}
		if redirectedHits.Load() != 0 {
			t.Fatalf("redirect target received %d request(s)", redirectedHits.Load())
		}
	})
}

func TestDefaultCheckCoreHealthValidatesPIDAndPortBeforeCredentials(t *testing.T) {
	newHealthServer := func(t *testing.T) (*httptest.Server, *atomic.Int64, *atomic.Value) {
		t.Helper()
		var hits atomic.Int64
		var gotAuth atomic.Value
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			hits.Add(1)
			gotAuth.Store(r.Header.Get("Authorization"))
			if r.URL.Path != "/enhance/v1/health" {
				http.NotFound(w, r)
				return
			}
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"status":"OK"}`))
		}))
		t.Cleanup(server.Close)
		return server, &hits, &gotAuth
	}

	t.Run("missing zero or negative pid is rejected before credentials", func(t *testing.T) {
		server, hits, gotAuth := newHealthServer(t)
		previous := coreProcessAlive
		aliveCalls := 0
		coreProcessAlive = func(context.Context, int) bool {
			aliveCalls++
			return true
		}
		t.Cleanup(func() { coreProcessAlive = previous })
		missingPID := CoreRuntimeRecord{URL: server.URL, PairingToken: strings.Repeat("h", 48)}
		for name, rec := range map[string]CoreRuntimeRecord{
			"missing":  missingPID,
			"zero":     coreHealthTestRecord(server.URL, 0),
			"negative": coreHealthTestRecord(server.URL, -1),
		} {
			listCalls := 0
			healthy := defaultCheckCoreHealth(context.Background(), rec, func(context.Context, int) ([]WindowsPortListener, error) {
				listCalls++
				return nil, nil
			})
			if healthy || aliveCalls != 0 || listCalls != 0 || hits.Load() != 0 {
				t.Fatalf("%s PID healthy=%v aliveCalls=%d listCalls=%d hits=%d", name, healthy, aliveCalls, listCalls, hits.Load())
			}
		}
		if gotAuth.Load() != nil {
			t.Fatalf("missing PID sent Authorization header %v", gotAuth.Load())
		}
	})

	t.Run("dead pid is rejected before credentials", func(t *testing.T) {
		server, hits, _ := newHealthServer(t)
		rec := coreHealthTestRecord(server.URL, os.Getpid())
		previous := coreProcessAlive
		coreProcessAlive = func(context.Context, int) bool { return false }
		t.Cleanup(func() { coreProcessAlive = previous })
		listCalls := 0
		healthy := defaultCheckCoreHealth(context.Background(), rec, func(context.Context, int) ([]WindowsPortListener, error) {
			listCalls++
			return nil, nil
		})
		if healthy || listCalls != 0 || hits.Load() != 0 {
			t.Fatalf("dead PID healthy=%v listCalls=%d hits=%d", healthy, listCalls, hits.Load())
		}
	})

	t.Run("wrong port owner is rejected before credentials", func(t *testing.T) {
		server, hits, _ := newHealthServer(t)
		rec := coreHealthTestRecord(server.URL, os.Getpid())
		healthy := defaultCheckCoreHealth(context.Background(), rec, coreHealthTestListeners(rec.PID+1))
		if healthy || hits.Load() != 0 {
			t.Fatalf("foreign port owner healthy=%v hits=%d", healthy, hits.Load())
		}
	})

	t.Run("listener lookup failure is rejected before credentials", func(t *testing.T) {
		server, hits, _ := newHealthServer(t)
		rec := coreHealthTestRecord(server.URL, os.Getpid())
		healthy := defaultCheckCoreHealth(context.Background(), rec, func(context.Context, int) ([]WindowsPortListener, error) {
			return nil, errors.New("listener lookup failed")
		})
		if healthy || hits.Load() != 0 {
			t.Fatalf("listener lookup failure healthy=%v hits=%d", healthy, hits.Load())
		}
	})
}

func TestWindowsLauncherRejectsOldCoreBeforeTouchingHost(t *testing.T) {
	dir := t.TempDir()
	rec := coreHealthTestRecord("http://127.0.0.1:8321", os.Getpid())
	raw, err := json.Marshal(rec)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "runtime.json"), raw, 0o600); err != nil {
		t.Fatal(err)
	}
	_, err = RunWindowsLauncher(t.Context(), WindowsLaunchOptions{DataDir: dir, KimiExecutable: "Kimi Code.exe", Profile: dir}, WindowsLauncherDeps{
		VerifyBinary:    func(string) (WindowsBinaryInfo, error) { return WindowsBinaryInfo{}, nil },
		CheckCoreHealth: func(context.Context, CoreRuntimeRecord) bool { return true },
		CurrentSID:      func(context.Context) (string, error) { t.Fatal("reached host discovery"); return "", nil },
		ListProcesses:   func(context.Context) ([]WindowsProcessInfo, error) { return nil, nil },
		ListListeners:   coreHealthTestListeners(rec.PID),
		SpawnDetached:   func(string, []string) (int, error) { t.Fatal("spawned process"); return 0, nil },
	})
	if err == nil || !strings.Contains(err.Error(), "0.2.37") {
		t.Fatalf("launcher accepted old core: %v", err)
	}
}

func TestAttachWindowsCDPAndRunWindowsLauncherEndToEnd(t *testing.T) {
	// 1. Mock Core server handling /enhance/v1/health, /enhance/v1/pair, /enhance/v1/desktop/bridge-session.
	pairToken := strings.Repeat("p", 48)
	coreMux := http.NewServeMux()
	coreMux.HandleFunc("GET /enhance/v1/health", func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer "+pairToken {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"status":"OK","version":"0.2.37"}`))
	})
	coreMux.HandleFunc("POST /enhance/v1/pair", func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewEncoder(w).Encode(map[string]any{"sessionToken": "sess-token-123"})
	})
	coreMux.HandleFunc("POST /enhance/v1/desktop/bridge-session", func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer sess-token-123" {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		_ = json.NewEncoder(w).Encode(map[string]any{"bridgeKey": strings.Repeat("b", 48)})
	})
	coreSrv := httptest.NewServer(coreMux)
	defer coreSrv.Close()
	parsedCore, _ := url.Parse(coreSrv.URL)
	corePort, _ := strconv.Atoi(parsedCore.Port())

	// 2. Mock Chromium CDP server serving /json/version, /json/list, and page WS.
	var cdpPort int
	var gotMethods []string
	var cdpSrv *httptest.Server
	cdpSrv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/json/version":
			_ = json.NewEncoder(w).Encode(WindowsCDPVersion{
				Browser:   "Chrome/134.0.0.0",
				UserAgent: "Mozilla/5.0 KimiCode/1.3.7 Electron/45.1.0 Safari/537.36",
			})
		case "/json/list":
			wsURL := "ws://127.0.0.1:" + strconv.Itoa(cdpPort) + "/devtools/page/main-1"
			_ = json.NewEncoder(w).Encode([]WindowsCDPTarget{
				{ID: "overlay", Type: "page", URL: "app://renderer/browser-overlay", WebSocketDebuggerURL: "ws://127.0.0.1:" + strconv.Itoa(cdpPort) + "/devtools/page/ov"},
				{ID: "main-1", Type: "page", URL: "app://renderer/sessions/s1", WebSocketDebuggerURL: wsURL},
			})
		case "/devtools/page/main-1":
			if r.Header.Get("Origin") != "" {
				http.Error(w, "browser origin rejected", http.StatusForbidden)
				return
			}
			conn, err := websocket.Accept(w, r, nil)
			if err != nil {
				return
			}
			conn.SetReadLimit(32 << 20)
			defer conn.Close(websocket.StatusNormalClosure, "")
			for {
				_, raw, err := conn.Read(r.Context())
				if err != nil {
					return
				}
				var msg struct {
					ID     int    `json:"id"`
					Method string `json:"method"`
				}
				if json.Unmarshal(raw, &msg) != nil {
					return
				}
				gotMethods = append(gotMethods, msg.Method)
				var resp any
				if msg.Method == "Runtime.evaluate" {
					resp = map[string]any{
						"id": msg.ID,
						"result": map[string]any{
							"result": map[string]any{
								"value": map[string]any{
									"status":        "installed",
									"userAgent":     "Mozilla/5.0 KimiCode/1.3.7 Electron/45.1.0",
									"serverVersion": "1.3.7",
								},
							},
						},
					}
				} else {
					resp = map[string]any{"id": msg.ID, "result": map[string]any{}}
				}
				out, _ := json.Marshal(resp)
				_ = conn.Write(r.Context(), websocket.MessageText, out)
			}
		}
	}))
	defer cdpSrv.Close()
	parsedCDP, _ := url.Parse(cdpSrv.URL)
	cdpPort, _ = strconv.Atoi(parsedCDP.Port())

	// 3. Prepare dataDir with existing running core runtime.json so launcher reuses it!
	dataDir := t.TempDir()
	runtimeJSON, _ := json.Marshal(CoreRuntimeRecord{
		URL:          coreSrv.URL,
		PairingToken: pairToken,
		PID:          os.Getpid(),
		Version:      "0.2.37",
	})
	if err := os.WriteFile(filepath.Join(dataDir, "runtime.json"), runtimeJSON, 0o600); err != nil {
		t.Fatal(err)
	}

	sid := "S-1-5-21-1000-2000-1001"
	kimiExe := `C:\Users\Alice\AppData\Local\Programs\Kimi Code\Kimi Code.exe`
	started := time.Now().UTC().Format(time.RFC3339Nano)
	spawnedKimi := false

	res, err := RunWindowsLauncher(context.Background(), WindowsLaunchOptions{
		DataDir:            dataDir,
		KimiExecutable:     kimiExe,
		Executable:         `C:\Tools\enhanced-kimi.exe`,
		AllowDailyInstance: true,
	}, WindowsLauncherDeps{
		CurrentSID: func(context.Context) (string, error) { return sid, nil },
		VerifyBinary: func(string) (WindowsBinaryInfo, error) {
			return WindowsBinaryInfo{Arch: "amd64", ElectronPresent: true, FuseVersion: 1, FuseCount: 9, InspectorFuseOn: true}, nil
		},
		PickPort: func() (int, error) { return cdpPort, nil },
		SpawnDetached: func(exe string, args []string) (int, error) {
			if exe != kimiExe {
				t.Fatalf("core should be reused, not spawned: %s %v", exe, args)
			}
			spawnedKimi = true
			return 4444, nil
		},
		ListProcesses: func(context.Context) ([]WindowsProcessInfo, error) {
			if !spawnedKimi {
				return nil, nil
			}
			return []WindowsProcessInfo{{
				PID:         4444,
				OwnerSID:    sid,
				Executable:  kimiExe,
				CommandLine: `"` + kimiExe + `" --remote-debugging-port=` + strconv.Itoa(cdpPort) + ` --remote-debugging-address=127.0.0.1`,
				Started:     started,
			}}, nil
		},
		ListListeners: func(_ context.Context, port int) ([]WindowsPortListener, error) {
			if port == corePort {
				return []WindowsPortListener{{PID: os.Getpid(), LocalAddress: "127.0.0.1", LocalPort: port}}, nil
			}
			return []WindowsPortListener{{PID: 4444, LocalAddress: "127.0.0.1", LocalPort: cdpPort}}, nil
		},
		ListConnections: func(context.Context, int) ([]WindowsTCPConnection, error) {
			// Simulate one foreign debug client PID 9876 to prove diagnostics alert is populated.
			return []WindowsTCPConnection{
				{PID: 4444, LocalAddress: "127.0.0.1", LocalPort: cdpPort, RemoteAddress: "127.0.0.1", RemotePort: 61111, State: "Established"},
				{PID: 9876, LocalAddress: "127.0.0.1", LocalPort: 61111, RemoteAddress: "127.0.0.1", RemotePort: cdpPort, State: "Established"},
			}, nil
		},
		SelfPID:      func() int { return 1234 },
		PollInterval: 10 * time.Millisecond,
	})
	if err != nil {
		t.Fatalf("RunWindowsLauncher failed: %v", err)
	}
	if !res.CoreReused || res.KimiReused || res.KimiPID != 4444 || res.DebugPort != cdpPort {
		t.Fatalf("unexpected launcher result: %+v", res)
	}
	if res.Attach == nil || res.Attach.Status != "installed" || res.Attach.Transport != "windows-cdp-loopback" || !res.Attach.Verified {
		t.Fatalf("unexpected attach result: %+v", res.Attach)
	}
	if !strings.Contains(res.Attach.DebugPortWarning, "PID 9876") {
		t.Fatalf("expected foreign debug client alert, got %q", res.Attach.DebugPortWarning)
	}
	if lease := ReadWindowsLauncherState(dataDir); lease == nil || lease.PID != 4444 || lease.DebugPort != cdpPort {
		t.Fatalf("launcher lease was not saved: %+v", lease)
	}
	if state := ReadAttachState(dataDir); state == nil || state["debugPortWarning"] == "" {
		t.Fatalf("attach-state.json missing debugPortWarning: %+v", state)
	}
	wantMethods := "Runtime.enable,Page.enable,Runtime.evaluate,Page.addScriptToEvaluateOnNewDocument"
	if strings.Join(gotMethods, ",") != wantMethods {
		t.Fatalf("unexpected CDP call sequence: got %v, want %s", gotMethods, wantMethods)
	}
}

func TestEncodeWindowsPowerShellCommandRoundTrip(t *testing.T) {
	script := "$ErrorActionPreference = 'Stop'\n" +
		"$procs = @(Get-CimInstance Win32_Process -Filter \"Name = 'Kimi Code.exe'\")\n" +
		"Write-Output '中文路径测试'"
	encoded := EncodeWindowsPowerShellCommand(script)
	raw, err := base64.StdEncoding.DecodeString(encoded)
	if err != nil {
		t.Fatalf("base64 decode failed: %v", err)
	}
	if len(raw)%2 != 0 {
		t.Fatalf("UTF-16LE payload must have even length, got %d", len(raw))
	}
	units := make([]uint16, len(raw)/2)
	for i := range units {
		units[i] = binary.LittleEndian.Uint16(raw[i*2:])
	}
	decoded := string(utf16.Decode(units))
	if decoded != script {
		t.Fatalf("decoded script mismatch:\ngot:  %q\nwant: %q", decoded, script)
	}
}

func TestWindowsNodeTargetMustMatchLoopbackPortAndNodeIdentity(t *testing.T) {
	const valid = "ws://127.0.0.1:12345/00000000-0000-4000-a000-000000000001"
	for _, test := range []struct {
		targets []WindowsCDPTarget
		want    bool
	}{
		{[]WindowsCDPTarget{{Type: "node", WebSocketDebuggerURL: valid}}, true},
		{[]WindowsCDPTarget{{Type: "page", WebSocketDebuggerURL: valid}}, false},
		{[]WindowsCDPTarget{{Type: "node", WebSocketDebuggerURL: valid + "?extra"}}, false},
		{[]WindowsCDPTarget{{Type: "node", WebSocketDebuggerURL: strings.Replace(valid, "12345", "12346", 1)}}, false},
		{[]WindowsCDPTarget{{Type: "node", WebSocketDebuggerURL: strings.Replace(valid, "127.0.0.1", "localhost", 1)}}, false},
		{[]WindowsCDPTarget{{Type: "node", WebSocketDebuggerURL: valid}, {Type: "page"}}, false},
	} {
		endpoint, err := windowsNodeTarget(test.targets, 12345)
		if (err == nil) != test.want || (test.want && endpoint != valid) {
			t.Errorf("targets %+v: got %q (%v)", test.targets, endpoint, err)
		}
	}
}

func TestParseUserAgentVersionsAndWindowsVersionForwarding(t *testing.T) {
	cases := []struct {
		ua           string
		wantApp      string
		wantElectron string
	}{
		{
			ua:           "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) kimi-code-app/1.3.2 Chrome/156.0.8078.49 Electron/45.1.0 Safari/537.36",
			wantApp:      "1.3.2",
			wantElectron: "45.1.0",
		},
		{
			ua:           "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) kimi-code-app/1.3.7 Chrome/156.0.8078.49 Electron/45.1.0 Safari/537.36",
			wantApp:      "1.3.7",
			wantElectron: "45.1.0",
		},
		{
			ua:           "Mozilla/5.0 KimiCode/1.3.7 Electron/45.1.0 Safari/537.36",
			wantApp:      "1.3.7",
			wantElectron: "45.1.0",
		},
		{
			ua:           "Mozilla/5.0 Kimi Code/1.9.9-beta.1 Electron/45.1.0 Safari/537.36",
			wantApp:      "1.9.9-beta.1",
			wantElectron: "45.1.0",
		},
	}
	for _, tc := range cases {
		gotApp, gotElec := ParseUserAgentVersions(tc.ua)
		if gotApp != tc.wantApp || gotElec != tc.wantElectron {
			t.Fatalf("ParseUserAgentVersions(%q) = (%q, %q), want (%q, %q)", tc.ua, gotApp, gotElec, tc.wantApp, tc.wantElectron)
		}
	}

	pairToken := strings.Repeat("p", 48)
	coreMux := http.NewServeMux()
	coreMux.HandleFunc("POST /enhance/v1/pair", func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewEncoder(w).Encode(map[string]any{"sessionToken": "sess-token-123"})
	})
	coreMux.HandleFunc("POST /enhance/v1/desktop/bridge-session", func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewEncoder(w).Encode(map[string]any{"bridgeKey": strings.Repeat("b", 48)})
	})
	coreSrv := httptest.NewServer(coreMux)
	defer coreSrv.Close()

	var cdpPort int
	var evaluatedExpr string
	cdpSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/json/version":
			_ = json.NewEncoder(w).Encode(WindowsCDPVersion{
				Browser:   "Chrome/156.0.8078.49",
				UserAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) kimi-code-app/1.3.7 Chrome/156.0.8078.49 Electron/45.1.0 Safari/537.36",
			})
		case "/json/list":
			wsURL := "ws://127.0.0.1:" + strconv.Itoa(cdpPort) + "/devtools/page/main-1"
			_ = json.NewEncoder(w).Encode([]WindowsCDPTarget{
				{ID: "main-1", Type: "page", URL: "app://renderer/sessions/s1", WebSocketDebuggerURL: wsURL},
			})
		case "/devtools/page/main-1":
			if r.Header.Get("Origin") != "" {
				http.Error(w, "browser origin rejected", http.StatusForbidden)
				return
			}
			conn, err := websocket.Accept(w, r, nil)
			if err != nil {
				return
			}
			conn.SetReadLimit(32 << 20)
			defer conn.Close(websocket.StatusNormalClosure, "")
			for {
				_, raw, err := conn.Read(r.Context())
				if err != nil {
					return
				}
				var msg struct {
					ID     int             `json:"id"`
					Method string          `json:"method"`
					Params json.RawMessage `json:"params"`
				}
				if json.Unmarshal(raw, &msg) != nil {
					return
				}
				var resp any
				if msg.Method == "Runtime.evaluate" {
					var p struct {
						Expression string `json:"expression"`
					}
					_ = json.Unmarshal(msg.Params, &p)
					evaluatedExpr = p.Expression
					resp = map[string]any{
						"id": msg.ID,
						"result": map[string]any{
							"result": map[string]any{
								"value": map[string]any{
									"status":    "installed",
									"userAgent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) kimi-code-app/1.3.7 Chrome/156.0.8078.49 Electron/45.1.0 Safari/537.36",
								},
							},
						},
					}
				} else {
					resp = map[string]any{"id": msg.ID, "result": map[string]any{}}
				}
				out, _ := json.Marshal(resp)
				_ = conn.Write(r.Context(), websocket.MessageText, out)
			}
		}
	}))
	defer cdpSrv.Close()
	parsedCDP, _ := url.Parse(cdpSrv.URL)
	cdpPort, _ = strconv.Atoi(parsedCDP.Port())

	res137, err := AttachWindowsCDP(context.Background(), WindowsCDPAttachOptions{
		DebugPort:    cdpPort,
		HostPID:      5001,
		CoreURL:      coreSrv.URL,
		PairingToken: pairToken,
		Profile:      `C:\Temp\iso-profile`,
	})
	if err != nil {
		t.Fatalf("AttachWindowsCDP 1.3.7 failed: %v", err)
	}
	if res137.AppVersion != "1.3.7" || res137.Electron != "45.1.0" || !res137.Verified || res137.VersionNote != "" {
		t.Fatalf("unexpected 1.3.7 result: %+v", res137)
	}
	if !strings.Contains(evaluatedExpr, `"appVersion":"1.3.7"`) || !strings.Contains(evaluatedExpr, `"electron":"45.1.0"`) {
		t.Fatalf("renderer config missing forwarded appVersion/electron")
	}

	res199, err := AttachWindowsCDP(context.Background(), WindowsCDPAttachOptions{
		DebugPort:          cdpPort,
		HostPID:            5002,
		CoreURL:            coreSrv.URL,
		PairingToken:       pairToken,
		Profile:            `C:\Temp\iso-profile`,
		AppVersionOverride: "1.9.9",
	})
	if err != nil {
		t.Fatalf("AttachWindowsCDP 1.9.9 override failed: %v", err)
	}
	if res199.AppVersion != "1.9.9" || res199.Verified || res199.VersionNote != UnverifiedVersionNote {
		t.Fatalf("unexpected 1.9.9 override result: %+v", res199)
	}
	if !strings.Contains(evaluatedExpr, `"appVersion":"1.9.9"`) {
		t.Fatalf("renderer config missing overridden appVersion 1.9.9")
	}
}

// The Windows main bridge injects through the host's own Electron webContents,
// so it is the only caller that sets windowsMainBridge. It must also hand over
// the runtime record: that is what lets the host renew a session instead of
// failing once the twelve hours are up.
func TestAttachWindowsMainCarriesRuntimePathAndMainBridgeFlag(t *testing.T) {
	listener := newLocalListener(t)
	port := listener.Addr().(*net.TCPAddr).Port
	var evaluatedExpr string
	var srv *httptest.Server
	srv = &httptest.Server{
		Listener: listener,
		Config: &http.Server{Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			switch r.URL.Path {
			case "/json/list":
				_ = json.NewEncoder(w).Encode([]WindowsCDPTarget{{Type: "node", WebSocketDebuggerURL: "ws://127.0.0.1:" + strconv.Itoa(port) + "/00000000-0000-4000-a000-000000000003"}})
				return
			case "/00000000-0000-4000-a000-000000000003":
				conn, err := websocket.Accept(w, r, nil)
				if err != nil {
					return
				}
				// The injected bootstrap source is larger than the library default.
				conn.SetReadLimit(32 << 20)
				defer conn.Close(websocket.StatusNormalClosure, "")
				for {
					_, raw, err := conn.Read(r.Context())
					if err != nil {
						return
					}
					var msg struct {
						ID     int             `json:"id"`
						Method string          `json:"method"`
						Params json.RawMessage `json:"params"`
					}
					if json.Unmarshal(raw, &msg) != nil {
						return
					}
					var resp any
					if msg.Method == "Runtime.evaluate" {
						var p struct {
							Expression string `json:"expression"`
						}
						_ = json.Unmarshal(msg.Params, &p)
						value := any(map[string]any{})
						switch {
						case strings.Contains(p.Expression, "clearTimeout(globalThis.__ekdDeadline)"):
							// The host closed its inspector: stop accepting so the
							// port really becomes unavailable, as a closed one is.
							value = true
							go srv.Listener.Close()
						case strings.Contains(p.Expression, "__ekdDeadline=setTimeout"):
							value = map[string]any{"pid": 6001, "type": "browser", "electron": "45.1.0"}
						case strings.Contains(p.Expression, "appVersion:app.getVersion()"):
							value = map[string]any{"appVersion": "1.3.7", "electron": "45.1.0", "ready": true}
						default:
							evaluatedExpr = p.Expression
							value = map[string]any{"status": "installed", "transport": "main-loopback-rpc", "protocol": 1}
						}
						resp = map[string]any{"id": msg.ID, "result": map[string]any{"result": map[string]any{"value": value}}}
					} else {
						resp = map[string]any{"id": msg.ID, "result": map[string]any{}}
					}
					out, _ := json.Marshal(resp)
					_ = conn.Write(r.Context(), websocket.MessageText, out)
				}
			}
		})},
	}
	srv.Start()
	defer srv.Close()

	dataDir := t.TempDir()
	attached, err := attachWindowsMain(context.Background(), WindowsCDPAttachOptions{
		HostPID: 6001, CoreURL: "http://127.0.0.1:9", PairingToken: strings.Repeat("p", 48), CoreVersion: "0.2.7",
	}, dataDir, port, func(context.Context) error { return nil })
	if err != nil {
		t.Fatalf("attachWindowsMain: %v", err)
	}
	if attached == nil || attached.Status != "installed" {
		t.Fatalf("unexpected attach result: %+v", attached)
	}
	wantRuntime, _ := filepath.Abs(filepath.Join(dataDir, "runtime.json"))
	wantRuntimeJSON, _ := json.Marshal(wantRuntime)
	if !strings.Contains(evaluatedExpr, `"runtimePath":`+string(wantRuntimeJSON)) {
		t.Fatalf("runtime.json path missing from the injected config: %s", evaluatedExpr)
	}
	if !strings.Contains(evaluatedExpr, `"windowsMainBridge":true`) {
		t.Fatalf("windowsMainBridge missing from the injected config: %s", evaluatedExpr)
	}
	if !strings.Contains(evaluatedExpr, `"coreVersion":"0.2.7"`) {
		t.Fatalf("coreVersion missing from the injected config: %s", evaluatedExpr)
	}
}

// A main-bridge attach that fails before its WebSocket handshake must close the
// temporary debugging port it opened. Otherwise 9229 stays listening on the
// client with nothing left to close it.
func TestAttachWindowsMainClosesPortWhenHandshakeFails(t *testing.T) {
	listener := newLocalListener(t)
	port := listener.Addr().(*net.TCPAddr).Port
	closed := make(chan struct{})
	srv := &httptest.Server{
		Listener: listener,
		Config: &http.Server{Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			switch r.URL.Path {
			case "/json/list":
				// A node target whose WebSocket URL points at this same port, so
				// the dial succeeds only if the test server accepts the upgrade.
				_ = json.NewEncoder(w).Encode([]WindowsCDPTarget{{Type: "node", WebSocketDebuggerURL: "ws://127.0.0.1:" + strconv.Itoa(port) + "/00000000-0000-4000-a000-000000000002"}})
			case "/00000000-0000-4000-a000-000000000002":
				// Refuse the upgrade: the handshake is the step that fails here.
				http.Error(w, "no upgrade", http.StatusBadRequest)
			}
		})},
	}
	srv.Start()
	defer func() {
		srv.Close()
		select {
		case <-closed:
		default:
		}
	}()
	if err := ensureWindowsInspectorClosed(port, 6002, func(context.Context) error { return nil }); err == nil {
		t.Fatal("cleanup claimed success while a refusing endpoint still listened")
	}
	// The port is still open because the endpoint refused the handshake, which is
	// exactly the case that has to be reported rather than hidden.
	if windowsInspectorClosed(port) {
		t.Fatal("test server did not stay open")
	}
	close(closed)
}

// newLocalListener binds an ephemeral loopback port for a test server.
func newLocalListener(t *testing.T) net.Listener {
	t.Helper()
	listener, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	return listener
}
