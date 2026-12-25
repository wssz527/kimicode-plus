package platform

import (
	"os"
	"path/filepath"
	"testing"
)

func TestParseLaunchctlPrintIgnoresNestedBlocksAndPreservesSpaces(t *testing.T) {
	sample := `gui/501/com.user.enhanced-kimi.core-managed = {
	active count = 1
	path = /Users/tester/Library/LaunchAgents/com.user.enhanced-kimi.core-managed.plist
	type = LaunchAgent
	state = running

	program = /Users/tester/Library/Application Support/EnhancedKimiDesktop/resident/enhanced-kimi
	arguments = {
		/Users/tester/Library/Application Support/EnhancedKimiDesktop/resident/enhanced-kimi
		--resident
		--data-dir
		/Users/tester/Library/Application Support/EnhancedKimiDesktop
	}

	environment = {
		PATH => /usr/bin:/bin
		pid = 99999
		program = /evil/nested/bin
	}

	subdomain = {
		pid = 88888
		program = /other/bin
		arguments = {
			/other/bin
			--data-dir
			/tmp/other
		}
	}

	pid = 49842
}`

	parsed := ParseLaunchctlPrint(sample)
	if parsed.PID != 49842 {
		t.Fatalf("parsed.PID = %d, want 49842 (nested pid must be ignored)", parsed.PID)
	}
	wantExe := "/Users/tester/Library/Application Support/EnhancedKimiDesktop/resident/enhanced-kimi"
	wantDataDir := "/Users/tester/Library/Application Support/EnhancedKimiDesktop"
	if parsed.Program != wantExe {
		t.Fatalf("parsed.Program = %q, want %q", parsed.Program, wantExe)
	}
	if !parsed.HasArguments || len(parsed.Arguments) != 4 {
		t.Fatalf("unexpected parsed.Arguments: has=%v args=%#v", parsed.HasArguments, parsed.Arguments)
	}
	if parsed.Arguments[3] != wantDataDir {
		t.Fatalf("argument with spaces corrupted: got %q, want %q", parsed.Arguments[3], wantDataDir)
	}
	if err := VerifyLoadedLaunchdCore(parsed, wantDataDir, wantExe); err != nil {
		t.Fatalf("VerifyLoadedLaunchdCore rejected valid parsed output: %v", err)
	}
	if err := VerifyLoadedLaunchdCore(parsed, "/tmp/other-instance", wantExe); err == nil {
		t.Fatal("VerifyLoadedLaunchdCore accepted mismatched --data-dir")
	}
	missingArgs := parsed
	missingArgs.HasArguments = false
	missingArgs.Arguments = nil
	if err := VerifyLoadedLaunchdCore(missingArgs, wantDataDir, wantExe); err == nil {
		t.Fatal("VerifyLoadedLaunchdCore accepted missing arguments")
	}
	missingProgram := parsed
	missingProgram.Program = ""
	if err := VerifyLoadedLaunchdCore(missingProgram, wantDataDir, wantExe); err == nil {
		t.Fatal("VerifyLoadedLaunchdCore accepted empty program")
	}
}

func TestVerifyLaunchdCorePlistRejectsProgramConflict(t *testing.T) {
	dir := t.TempDir()
	dataDir := filepath.Join(dir, "Application Support", "EnhancedKimiDesktop")
	exe := filepath.Join(dataDir, "resident", "enhanced-kimi")
	otherExe := filepath.Join(dir, "other", "enhanced-kimi")
	plistPath := filepath.Join(dir, "core.plist")

	conflict := `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>Label</key><string>com.user.enhanced-kimi.core-managed</string>
<key>Program</key><string>` + otherExe + `</string>
<key>ProgramArguments</key><array>
  <string>` + exe + `</string>
  <string>--resident</string>
  <string>--data-dir=` + dataDir + `</string>
</array>
</dict></plist>`
	if err := os.WriteFile(plistPath, []byte(conflict), 0o600); err != nil {
		t.Fatal(err)
	}
	if _, err := VerifyLaunchdCorePlist(plistPath, "com.user.enhanced-kimi.core-managed", dataDir, exe); err == nil {
		t.Fatal("expected VerifyLaunchdCorePlist to reject conflicting Program vs ProgramArguments[0]")
	}
}
