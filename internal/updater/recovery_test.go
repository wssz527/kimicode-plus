package updater

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestInterruptedTransactionRejectsChangedSnapshotBeforeRollback(t *testing.T) {
	for _, change := range []string{"missing WAL", "same-size database corruption", "extra database", "unexpected file in empty snapshot"} {
		t.Run(change, func(t *testing.T) {
			dataDir := t.TempDir()
			executable := filepath.Join(t.TempDir(), "enhanced-kimi")
			tx := newTestTransaction(t, dataDir, executable)
			writeTestFile(t, tx.BackupPath, "previous", 0o755)
			db := filepath.Join(dataDir, "history.db")
			if change != "unexpected file in empty snapshot" {
				writeTestFile(t, db, "old", 0o600)
				writeTestFile(t, db+"-wal", "old WAL", 0o600)
			}
			if err := tx.backupDatabases(dataDir); err != nil {
				t.Fatal(err)
			}
			if err := tx.setPhase(phaseReplaced); err != nil {
				t.Fatal(err)
			}
			writeTestFile(t, executable, "target", 0o755)
			writeTestFile(t, db, "new", 0o600)
			writeTestFile(t, db+"-wal", "new WAL", 0o600)
			backup := filepath.Join(tx.DBBackupDir, "history.db")
			switch change {
			case "missing WAL":
				if err := os.Rename(backup+"-wal", backup+"-wal.hold"); err != nil {
					t.Fatal(err)
				}
			case "same-size database corruption":
				writeTestFile(t, backup, "bad", 0o600)
			default:
				writeTestFile(t, filepath.Join(tx.DBBackupDir, "extra.db"), "foreign", 0o600)
			}
			if _, err := recoverInterruptedTransaction(dataDir); err == nil {
				t.Error("accepted a changed database snapshot")
			}
			for path, want := range map[string]string{executable: "target", db: "new", db + "-wal": "new WAL"} {
				if got, err := os.ReadFile(path); err != nil || string(got) != want {
					t.Errorf("rollback changed %s: %q, %v", filepath.Base(path), got, err)
				}
			}
			if readActiveTransaction(dataDir) == nil {
				t.Fatal("lost recovery record")
			}
			if change == "missing WAL" {
				if err := os.Rename(backup+"-wal.hold", backup+"-wal"); err != nil {
					t.Fatal(err)
				}
				if _, err := recoverInterruptedTransaction(dataDir); err != nil {
					t.Fatal(err)
				}
				if got, err := os.ReadFile(db + "-wal"); err != nil || string(got) != "old WAL" {
					t.Fatalf("repaired backup did not recover WAL: %q, %v", got, err)
				}
			}
		})
	}
}

func TestInterruptedTransactionRestoresDatabasesAndBinary(t *testing.T) {
	dataDir := t.TempDir()
	executable := filepath.Join(t.TempDir(), "enhanced-kimi")
	writeTestFile(t, executable, "previous", 0o755)
	writeTestFile(t, filepath.Join(dataDir, "enhancement.db"), "old schema", 0o600)
	writeTestFile(t, filepath.Join(dataDir, "updates", "result.json"), `{"state":"restarting"}`, 0o600)

	tx := newTestTransaction(t, dataDir, executable)
	if err := updateFile(executable, tx.BackupPath, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := tx.backupDatabases(dataDir); err != nil {
		t.Fatal(err)
	}
	// The supervisor replaced both files and then died before verifying.
	writeTestFile(t, executable, "candidate", 0o755)
	writeTestFile(t, filepath.Join(dataDir, "enhancement.db"), "candidate schema", 0o600)
	writeTestFile(t, filepath.Join(dataDir, "enhancement.db-wal"), "wal", 0o600)
	if err := tx.setPhase(phaseReplaced); err != nil {
		t.Fatal(err)
	}
	recovery, err := recoverInterruptedTransaction(dataDir)
	if err != nil {
		t.Fatal(err)
	}
	if recovery.runningImageReplaced {
		t.Fatal("the recovered process is not the candidate image")
	}
	if data, err := os.ReadFile(executable); err != nil || string(data) != "previous" {
		t.Fatalf("binary was not restored: %q, %v", data, err)
	}
	if data, err := os.ReadFile(filepath.Join(dataDir, "enhancement.db")); err != nil || string(data) != "old schema" {
		t.Fatalf("database was not restored: %q, %v", data, err)
	}
	if _, err := os.Stat(filepath.Join(dataDir, "enhancement.db-wal")); !os.IsNotExist(err) {
		t.Fatal("candidate journal survived the recovery")
	}
	if !strings.Contains(recovery.detail, phaseReplaced) || strings.Contains(recovery.detail, "rolled_back 阶段") {
		t.Fatalf("recovery reported the rewritten phase instead of the interrupted phase: %q", recovery.detail)
	}
	if active := readActiveTransaction(dataDir); active != nil {
		t.Fatalf("recovered transaction still blocks new updates: %+v", active)
	}
	// The backup stays in its own directory: a later update must not reuse it.
	if _, err := os.Stat(tx.dir); err != nil {
		t.Fatalf("independent backup directory was removed: %v", err)
	}
}

func TestInterruptedTransactionBeforeReplacementKeepsFiles(t *testing.T) {
	dataDir := t.TempDir()
	executable := filepath.Join(t.TempDir(), "enhanced-kimi")
	writeTestFile(t, executable, "previous", 0o755)
	writeTestFile(t, filepath.Join(dataDir, "enhancement.db"), "schema", 0o600)
	tx := newTestTransaction(t, dataDir, executable)
	if err := tx.setPhase(phasePrepared); err != nil {
		t.Fatal(err)
	}
	recovery, err := recoverInterruptedTransaction(dataDir)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(recovery.detail, "未替换任何文件") {
		t.Fatalf("detail = %q", recovery.detail)
	}
	if data, err := os.ReadFile(filepath.Join(dataDir, "enhancement.db")); err != nil || string(data) != "schema" {
		t.Fatalf("database changed before any replacement: %q, %v", data, err)
	}
}

func TestBackupDigestMustMatchBeforeRestoring(t *testing.T) {
	path := filepath.Join(t.TempDir(), "binary.bak")
	writeTestFile(t, path, "previous", 0o755)
	if !backupMatches(path, digestOf(t, "previous")) {
		t.Fatal("matching backup was rejected")
	}
	if backupMatches(path, digestOf(t, "candidate")) {
		t.Fatal("tampered backup was accepted")
	}
	if backupMatches(filepath.Join(t.TempDir(), "absent"), digestOf(t, "previous")) {
		t.Fatal("missing backup was accepted")
	}
}

// The candidate must be recognised before its file is replaced, otherwise the
// check would compare the restored binary with the target digest and always
// report the older release.
func TestInterruptedRecoveryDetectsTheRunningCandidate(t *testing.T) {
	executable, err := os.Executable()
	if err != nil {
		t.Skip("no executable path in this environment")
	}
	if resolved, err := filepath.EvalSymlinks(executable); err == nil {
		executable = resolved
	}
	sum, err := executableDigest(executable)
	if err != nil {
		t.Fatal(err)
	}
	if !runningImageIs(fmt.Sprintf("%x", sum)) {
		t.Fatal("the running binary was not recognised by its digest")
	}
	if runningImageIs(strings.Repeat("0", 64)) {
		t.Fatal("an unrelated digest matched the running binary")
	}
}

func TestInterruptedCommittedTransactionReportsUpdated(t *testing.T) {
	dataDir := filepath.Join(t.TempDir(), "core")
	if err := os.MkdirAll(dataDir, 0o700); err != nil {
		t.Fatal(err)
	}
	executable := filepath.Join(t.TempDir(), "enhanced-kimi")
	writeTestFile(t, executable, "candidate", 0o755)
	writeTestFile(t, filepath.Join(dataDir, "enhancement.db"), "candidate schema", 0o600)
	writeTestFile(t, filepath.Join(dataDir, "updates", "result.json"), `{"state":"restarting","targetVersion":"0.2.1","previousVersion":"0.2.0"}`, 0o600)
	writeTestFile(t, filepath.Join(dataDir, "updates", "restart.lock"), "", 0o600)

	tx := newTestTransaction(t, dataDir, executable)
	if err := tx.setPhase(phaseCommitted); err != nil {
		t.Fatal(err)
	}
	instance, supervised, err := AcquireCore(dataDir)
	if err != nil || supervised {
		t.Fatalf("AcquireCore = (%v, %v, %v)", instance, supervised, err)
	}
	defer instance.Close()
	result := readResult(dataDir)
	if result.State != Updated || result.Error != "" {
		t.Fatalf("committed transaction was not finalized as Updated: %+v", result.UpdateResult)
	}
	if active := readActiveTransaction(dataDir); active != nil {
		t.Fatalf("committed active transaction was not cleared: %+v", active)
	}
	if data, err := os.ReadFile(executable); err != nil || string(data) != "candidate" {
		t.Fatalf("committed candidate binary was altered: %q, %v", data, err)
	}
}

func TestInterruptedTransactionWithMissingDatabaseBackupDoesNotLoop(t *testing.T) {
	dataDir := filepath.Join(t.TempDir(), "core")
	if err := os.MkdirAll(dataDir, 0o700); err != nil {
		t.Fatal(err)
	}
	executable := filepath.Join(t.TempDir(), "enhanced-kimi")
	writeTestFile(t, executable, "previous", 0o755)
	writeTestFile(t, filepath.Join(dataDir, "enhancement.db"), "candidate schema", 0o600)
	writeTestFile(t, filepath.Join(dataDir, "updates", "restart.lock"), "", 0o600)
	tx := newTestTransaction(t, dataDir, executable)
	if err := updateFile(executable, tx.BackupPath, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.RemoveAll(tx.DBBackupDir); err != nil {
		t.Fatal(err)
	}
	writeTestFile(t, executable, "candidate", 0o755)
	if err := tx.setPhase(phaseReplaced); err != nil {
		t.Fatal(err)
	}
	_, err := recoverInterruptedTransaction(dataDir)
	if err == nil || !strings.Contains(err.Error(), "数据库备份目录不存在") {
		t.Fatalf("missing backup was not reported as error: %v", err)
	}
	if active := readActiveTransaction(dataDir); active == nil || !hasRecoverableActiveTransaction(dataDir) {
		t.Fatalf("missing backup cleared recovery state: %+v", active)
	}
	if data, err := os.ReadFile(executable); err != nil || string(data) != "candidate" {
		t.Fatalf("binary was half-restored without database backup: %q, %v", data, err)
	}
	if data, err := os.ReadFile(filepath.Join(dataDir, "enhancement.db")); err != nil || string(data) != "candidate schema" {
		t.Fatalf("database changed while backup was missing: %q, %v", data, err)
	}
	if instance, supervised, err := AcquireCore(dataDir); err == nil || instance != nil || supervised {
		if instance != nil {
			_ = instance.Close()
		}
		t.Fatalf("AcquireCore allowed normal startup with missing database backup: (%v, %v, %v)", instance, supervised, err)
	}
}

func TestInterruptedBackupFailureDoesNotReplayPartialSnapshot(t *testing.T) {
	dataDir := t.TempDir()
	executable := filepath.Join(t.TempDir(), "enhanced-kimi")
	writeTestFile(t, executable, "previous", 0o755)
	tx := newTestTransaction(t, dataDir, executable)
	if err := tx.setPhase(phaseBackedUp); err != nil {
		t.Fatal(err)
	}
	writeTestFile(t, filepath.Join(tx.DBBackupDir, "history.db"), "snapshot", 0o600)
	job := supervisorJob{DataDir: dataDir, Executable: executable}
	if err := job.failBeforeReplacement(updateReceipt{Ticket: tx.Ticket}, fmt.Errorf("backup interrupted")); err != nil {
		t.Fatal(err)
	}
	// Simulate the active pointer surviving the failure. No swap occurred,
	// and the old core may already have resumed writing.
	if err := writeActiveTransaction(dataDir, tx); err != nil {
		t.Fatal(err)
	}
	wal := filepath.Join(dataDir, "history.db-wal")
	writeTestFile(t, wal, "new writes", 0o600)
	if _, err := recoverInterruptedTransaction(dataDir); err != nil {
		t.Fatal(err)
	}
	if got, err := os.ReadFile(wal); err != nil || string(got) != "new writes" {
		t.Fatalf("pre-swap failure discarded live writes: %q, %v", got, err)
	}
	if _, err := os.Stat(filepath.Join(dataDir, "history.db")); !os.IsNotExist(err) {
		t.Fatalf("unexpected replay of partial snapshot: %v", err)
	}
}

func TestPreservedFailedTransactionAutoRecoversOnNextAcquire(t *testing.T) {
	dataDir := filepath.Join(t.TempDir(), "core")
	if err := os.MkdirAll(dataDir, 0o700); err != nil {
		t.Fatal(err)
	}
	executable := filepath.Join(t.TempDir(), "enhanced-kimi")
	writeTestFile(t, executable, "previous", 0o755)
	writeTestFile(t, filepath.Join(dataDir, "enhancement.db"), "old schema", 0o600)
	writeTestFile(t, filepath.Join(dataDir, "updates", "restart.lock"), "", 0o600)

	tx := newTestTransaction(t, dataDir, executable)
	if err := updateFile(executable, tx.BackupPath, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := tx.backupDatabases(dataDir); err != nil {
		t.Fatal(err)
	}
	writeTestFile(t, executable, "candidate", 0o755)
	writeTestFile(t, filepath.Join(dataDir, "enhancement.db"), "candidate schema", 0o600)

	receipt := updateReceipt{UpdateResult: UpdateResult{State: Restarting, TargetVersion: "0.2.1", PreviousVersion: "0.2.0"}, Ticket: tx.Ticket}
	job := supervisorJob{DataDir: dataDir, Executable: executable}
	if err := job.failPreservingRecovery(tx, receipt, fmt.Errorf("无法重新锁定核心更新")); err != nil {
		t.Fatal(err)
	}
	if active := readActiveTransaction(dataDir); active == nil || active.Phase != phaseFailed {
		t.Fatalf("active-tx was not preserved after post-replacement failure: %+v", active)
	}
	if res := readResult(dataDir); res.State != Failed || !strings.Contains(res.Error, tx.dir) {
		t.Fatalf("failure receipt missing backup dir: %+v", res.UpdateResult)
	}

	instance, supervised, err := AcquireCore(dataDir)
	if err != nil || supervised {
		t.Fatalf("AcquireCore = (%v, %v, %v)", instance, supervised, err)
	}
	defer instance.Close()
	if data, err := os.ReadFile(executable); err != nil || string(data) != "previous" {
		t.Fatalf("binary was not auto-recovered on next start: %q, %v", data, err)
	}
	if data, err := os.ReadFile(filepath.Join(dataDir, "enhancement.db")); err != nil || string(data) != "old schema" {
		t.Fatalf("database was not auto-recovered on next start: %q, %v", data, err)
	}
	if active := readActiveTransaction(dataDir); active != nil {
		t.Fatalf("active-tx was not cleared after auto-recovery: %+v", active)
	}
}

func TestFilesRestoredFailureNeverRestoresDatabaseAgain(t *testing.T) {
	dataDir := t.TempDir()
	executable := filepath.Join(t.TempDir(), "enhanced-kimi")
	writeTestFile(t, executable, "previous", 0o755)
	writeTestFile(t, filepath.Join(dataDir, "enhancement.db"), "new user data", 0o600)
	tx := newTestTransaction(t, dataDir, executable)
	if err := tx.setPhase(phaseFilesRestored); err != nil {
		t.Fatal(err)
	}
	if hasRecoverableActiveTransaction(dataDir) {
		t.Fatal("a completed file rollback remained recoverable")
	}
	recovery, err := recoverInterruptedTransaction(dataDir)
	if err != nil || recovery.state != Failed {
		t.Fatalf("files-restored recovery = %+v, %v", recovery, err)
	}
	if data, err := os.ReadFile(filepath.Join(dataDir, "enhancement.db")); err != nil || string(data) != "new user data" {
		t.Fatalf("new user data was overwritten: %q, %v", data, err)
	}
}

func TestInterruptedReplacementIntentReconcilesExecutableDigest(t *testing.T) {
	for _, tc := range []struct {
		name, phase, image, wantDB string
		wantError, missingDBBackup bool
	}{
		{"before swap", phaseReplacing, "previous", "unmodified schema", false, false},
		{"after swap", phaseReplacing, "target", "old schema", false, false},
		{"legacy phase after swap", phaseBackedUp, "target", "old schema", false, false},
		{"unrecognized image", phaseReplacing, "unknown", "unmodified schema", true, false},
		{"missing database backup", phaseReplacing, "target", "unmodified schema", true, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			dataDir := t.TempDir()
			executable := filepath.Join(t.TempDir(), "enhanced-kimi")
			database := filepath.Join(dataDir, "enhancement.db")
			writeTestFile(t, executable, "previous", 0o755)
			writeTestFile(t, database, "old schema", 0o600)
			tx := newTestTransaction(t, dataDir, executable)
			if err := updateFile(executable, tx.BackupPath, 0o755); err != nil {
				t.Fatal(err)
			}
			if err := tx.backupDatabases(dataDir); err != nil {
				t.Fatal(err)
			}
			if tc.phase == phaseBackedUp {
				tx.DBBackupDigests = nil // Older supervisors wrote no file list.
			}
			if tc.missingDBBackup {
				if err := os.RemoveAll(tx.DBBackupDir); err != nil {
					t.Fatal(err)
				}
			}
			if err := tx.setPhase(tc.phase); err != nil {
				t.Fatal(err)
			}
			writeTestFile(t, executable, tc.image, 0o755)
			writeTestFile(t, database, "unmodified schema", 0o600)
			if !hasRecoverableActiveTransaction(dataDir) {
				t.Fatal("startup did not recognize the recorded replacement phase")
			}
			recovery, err := recoverInterruptedTransaction(dataDir)
			if (err != nil) != tc.wantError || (!tc.wantError && recovery.state != Failed) {
				t.Fatalf("recovery = %+v, %v", recovery, err)
			}
			if active := readActiveTransaction(dataDir); (active != nil) != tc.wantError {
				t.Fatalf("unexpected active transaction after recovery: %+v", active)
			}
			wantImage := "previous"
			if tc.wantError {
				wantImage = tc.image
			}
			if data, err := os.ReadFile(executable); err != nil || string(data) != wantImage {
				t.Fatalf("executable = %q, %v; want %q", data, err, wantImage)
			}
			if data, err := os.ReadFile(database); err != nil || string(data) != tc.wantDB {
				t.Fatalf("database = %q, %v; want %q", data, err, tc.wantDB)
			}
		})
	}
}

func TestPartialRollbackBlockedBinaryDoesNotStartOrReplayDatabase(t *testing.T) {
	dataDir := filepath.Join(t.TempDir(), "core")
	if err := os.MkdirAll(dataDir, 0o700); err != nil {
		t.Fatal(err)
	}
	binDir := filepath.Join(t.TempDir(), "bin")
	if err := os.MkdirAll(binDir, 0o700); err != nil {
		t.Fatal(err)
	}
	executable := filepath.Join(binDir, "enhanced-kimi")
	database := filepath.Join(dataDir, "enhancement.db")
	wal := filepath.Join(dataDir, "enhancement.db-wal")

	writeTestFile(t, executable, "previous", 0o755)
	writeTestFile(t, database, "old schema", 0o600)
	writeTestFile(t, filepath.Join(dataDir, "updates", "result.json"), `{"state":"restarting","targetVersion":"0.2.1","previousVersion":"0.2.0"}`, 0o600)
	writeTestFile(t, filepath.Join(dataDir, "updates", "restart.lock"), "", 0o600)

	tx := newTestTransaction(t, dataDir, executable)
	if err := updateFile(executable, tx.BackupPath, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := tx.backupDatabases(dataDir); err != nil {
		t.Fatal(err)
	}
	writeTestFile(t, executable, "candidate", 0o755)
	writeTestFile(t, database, "candidate schema", 0o600)
	writeTestFile(t, wal, "wal", 0o600)
	if err := tx.setPhase(phaseReplaced); err != nil {
		t.Fatal(err)
	}

	// Block binary restoration while keeping database restoration writable.
	useChmod := !runtimeIsWindows() && os.Geteuid() != 0
	if useChmod {
		if err := os.Chmod(binDir, 0o500); err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { _ = os.Chmod(binDir, 0o700) })
	} else {
		if err := os.RemoveAll(binDir); err != nil {
			t.Fatal(err)
		}
	}

	instance, supervised, err := AcquireCore(dataDir)
	if err == nil || instance != nil || supervised {
		if instance != nil {
			_ = instance.Close()
		}
		t.Fatalf("AcquireCore succeeded while binary rollback was blocked: (%v, %v, %v)", instance, supervised, err)
	}
	if !strings.Contains(err.Error(), "核心文件还原失败") {
		t.Fatalf("unexpected error: %v", err)
	}
	if data, err := os.ReadFile(database); err != nil || string(data) != "candidate schema" {
		t.Fatalf("database was replayed before binary was safely restored: %q, %v", data, err)
	}
	if _, err := os.Stat(wal); err != nil {
		t.Fatalf("database journal was removed before binary was safely restored: %v", err)
	}
	if useChmod {
		if data, err := os.ReadFile(executable); err != nil || string(data) != "candidate" {
			t.Fatalf("executable changed while blocked: %q, %v", data, err)
		}
	}
	if active := readActiveTransaction(dataDir); active == nil || !hasRecoverableActiveTransaction(dataDir) {
		t.Fatalf("recovery pointer was lost after blocked binary rollback: %+v", active)
	}
	backupDir, err := filepath.EvalSymlinks(tx.dir)
	if err != nil {
		t.Fatal(err)
	}
	if res := readResult(dataDir); res.State != Failed || !strings.Contains(res.Error, backupDir) {
		t.Fatalf("failure receipt did not preserve backup dir %q: %+v", backupDir, res.UpdateResult)
	}

	// Retry while still blocked: directory lock must have been released, and startup stays blocked.
	if retryInst, retrySup, retryErr := AcquireCore(dataDir); retryErr == nil || retryInst != nil || retrySup {
		if retryInst != nil {
			_ = retryInst.Close()
		}
		t.Fatalf("retry AcquireCore succeeded while still blocked: (%v, %v, %v)", retryInst, retrySup, retryErr)
	} else if !strings.Contains(retryErr.Error(), "核心文件还原失败") {
		t.Fatalf("retry failed for unexpected reason (lock leaked?): %v", retryErr)
	}

	// Unblock binary directory: next AcquireCore completes rollback and starts cleanly.
	if useChmod {
		if err := os.Chmod(binDir, 0o700); err != nil {
			t.Fatal(err)
		}
	} else {
		if err := os.MkdirAll(binDir, 0o700); err != nil {
			t.Fatal(err)
		}
		writeTestFile(t, executable, "candidate", 0o755)
	}

	instance, supervised, err = AcquireCore(dataDir)
	if err != nil || instance == nil || supervised {
		t.Fatalf("AcquireCore after unblocking = (%v, %v, %v)", instance, supervised, err)
	}
	if data, err := os.ReadFile(executable); err != nil || string(data) != "previous" {
		_ = instance.Close()
		t.Fatalf("binary was not restored after unblocking: %q, %v", data, err)
	}
	if data, err := os.ReadFile(database); err != nil || string(data) != "old schema" {
		_ = instance.Close()
		t.Fatalf("database was not restored after unblocking: %q, %v", data, err)
	}
	if _, err := os.Stat(wal); !os.IsNotExist(err) {
		_ = instance.Close()
		t.Fatalf("candidate journal survived completed rollback: %v", err)
	}
	if active := readActiveTransaction(dataDir); active != nil || hasRecoverableActiveTransaction(dataDir) {
		_ = instance.Close()
		t.Fatalf("active-tx was not cleared after completed rollback: %+v", active)
	}

	// Subsequent normal writes must never be overwritten on later restarts.
	writeTestFile(t, database, "new user data", 0o600)
	if err := instance.Close(); err != nil {
		t.Fatal(err)
	}
	nextInstance, supervised, err := AcquireCore(dataDir)
	if err != nil || nextInstance == nil || supervised {
		t.Fatalf("subsequent AcquireCore = (%v, %v, %v)", nextInstance, supervised, err)
	}
	defer nextInstance.Close()
	if data, err := os.ReadFile(database); err != nil || string(data) != "new user data" {
		t.Fatalf("new user data was overwritten on restart: %q, %v", data, err)
	}
}

func TestCorruptOrEscapingActiveTransactionBlocksStartupAndAllowsManualRepair(t *testing.T) {
	for _, tc := range []struct {
		name  string
		setup func(t *testing.T, dataDir, executable string)
	}{
		{
			name: "corrupt pointer json",
			setup: func(t *testing.T, dataDir, _ string) {
				writeTestFile(t, filepath.Join(dataDir, "updates", activeTransactionName), "{corrupt", 0o600)
			},
		},
		{
			name: "escaping pointer",
			setup: func(t *testing.T, dataDir, _ string) {
				outside := filepath.Join(t.TempDir(), transactionName)
				writeTestFile(t, outside, `{"ticket":"t","phase":"replaced","executable":"/tmp/x"}`, 0o600)
				if err := writeUpdateJSON(filepath.Join(dataDir, "updates", activeTransactionName), activeTransaction{Path: outside}); err != nil {
					t.Fatal(err)
				}
			},
		},
		{
			name: "unknown phase",
			setup: func(t *testing.T, dataDir, executable string) {
				tx := newTestTransaction(t, dataDir, executable)
				if err := tx.setPhase("unexpected_phase"); err != nil {
					t.Fatal(err)
				}
			},
		},
		{
			name: "corrupt binary backup",
			setup: func(t *testing.T, dataDir, executable string) {
				tx := newTestTransaction(t, dataDir, executable)
				writeTestFile(t, tx.BackupPath, "tampered", 0o755)
				if err := tx.backupDatabases(dataDir); err != nil {
					t.Fatal(err)
				}
				writeTestFile(t, executable, "candidate", 0o755)
				writeTestFile(t, filepath.Join(dataDir, "enhancement.db"), "candidate schema", 0o600)
				if err := tx.setPhase(phaseReplaced); err != nil {
					t.Fatal(err)
				}
			},
		},
	} {
		t.Run(tc.name, func(t *testing.T) {
			dataDir := filepath.Join(t.TempDir(), "core")
			if err := os.MkdirAll(dataDir, 0o700); err != nil {
				t.Fatal(err)
			}
			executable := filepath.Join(t.TempDir(), "enhanced-kimi")
			database := filepath.Join(dataDir, "enhancement.db")
			writeTestFile(t, executable, "previous", 0o755)
			writeTestFile(t, database, "live data", 0o600)
			writeTestFile(t, filepath.Join(dataDir, "updates", "restart.lock"), "", 0o600)

			tc.setup(t, dataDir, executable)
			beforeDB, err := os.ReadFile(database)
			if err != nil {
				t.Fatal(err)
			}

			if !hasRecoverableActiveTransaction(dataDir) {
				t.Fatal("damaged or unrecoverable active transaction was ignored")
			}
			if instance, supervised, err := AcquireCore(dataDir); err == nil || instance != nil || supervised {
				if instance != nil {
					_ = instance.Close()
				}
				t.Fatalf("AcquireCore allowed startup with damaged transaction: (%v, %v, %v)", instance, supervised, err)
			}
			if _, err := os.Stat(filepath.Join(dataDir, "updates", activeTransactionName)); err != nil {
				t.Fatalf("active-tx.json was deleted on failure: %v", err)
			}
			if afterDB, err := os.ReadFile(database); err != nil || string(afterDB) != string(beforeDB) {
				t.Fatalf("database changed during failed recovery: got %q, want %q (%v)", afterDB, beforeDB, err)
			}

			// Manual repair clears active-tx.json; directory lock must be free for the next start.
			if err := clearActiveTransaction(dataDir); err != nil {
				t.Fatal(err)
			}
			instance, supervised, err := AcquireCore(dataDir)
			if err != nil || instance == nil || supervised {
				t.Fatalf("AcquireCore after manual repair = (%v, %v, %v)", instance, supervised, err)
			}
			defer instance.Close()
		})
	}
}

func TestCrashRetryAndCompletedRollbackStatesAreConsistent(t *testing.T) {
	t.Run("crash retry after binary restored finishes database rollback", func(t *testing.T) {
		dataDir := filepath.Join(t.TempDir(), "core")
		if err := os.MkdirAll(dataDir, 0o700); err != nil {
			t.Fatal(err)
		}
		executable := filepath.Join(t.TempDir(), "enhanced-kimi")
		database := filepath.Join(dataDir, "enhancement.db")
		writeTestFile(t, executable, "previous", 0o755)
		writeTestFile(t, database, "old schema", 0o600)
		writeTestFile(t, filepath.Join(dataDir, "updates", "restart.lock"), "", 0o600)

		tx := newTestTransaction(t, dataDir, executable)
		if err := tx.backupDatabases(dataDir); err != nil {
			t.Fatal(err)
		}
		// Binary is already restored to previous (even without binary.bak), while DB still needs rollback.
		writeTestFile(t, database, "candidate schema", 0o600)
		if err := tx.setPhase(phaseRollingBack); err != nil {
			t.Fatal(err)
		}

		instance, supervised, err := AcquireCore(dataDir)
		if err != nil || instance == nil || supervised {
			t.Fatalf("AcquireCore = (%v, %v, %v)", instance, supervised, err)
		}
		defer instance.Close()
		if data, err := os.ReadFile(database); err != nil || string(data) != "old schema" {
			t.Fatalf("database was not restored on crash retry: %q, %v", data, err)
		}
		if active := readActiveTransaction(dataDir); active != nil {
			t.Fatalf("active-tx was not cleared: %+v", active)
		}
	})

	t.Run("rolled back phase with leftover pointer never overwrites new data", func(t *testing.T) {
		dataDir := filepath.Join(t.TempDir(), "core")
		if err := os.MkdirAll(dataDir, 0o700); err != nil {
			t.Fatal(err)
		}
		executable := filepath.Join(t.TempDir(), "enhanced-kimi")
		database := filepath.Join(dataDir, "enhancement.db")
		writeTestFile(t, executable, "previous", 0o755)
		writeTestFile(t, database, "old schema", 0o600)
		writeTestFile(t, filepath.Join(dataDir, "updates", "result.json"), `{"state":"rolled_back","targetVersion":"0.2.1","previousVersion":"0.2.0"}`, 0o600)
		writeTestFile(t, filepath.Join(dataDir, "updates", "restart.lock"), "", 0o600)

		tx := newTestTransaction(t, dataDir, executable)
		if err := tx.backupDatabases(dataDir); err != nil {
			t.Fatal(err)
		}
		if err := tx.setPhase(phaseRolledBack); err != nil {
			t.Fatal(err)
		}
		writeTestFile(t, database, "new user data", 0o600)

		if hasRecoverableActiveTransaction(dataDir) {
			t.Fatal("completed rolled_back transaction remained recoverable")
		}
		instance, supervised, err := AcquireCore(dataDir)
		if err != nil || instance == nil || supervised {
			t.Fatalf("AcquireCore = (%v, %v, %v)", instance, supervised, err)
		}
		defer instance.Close()
		if data, err := os.ReadFile(database); err != nil || string(data) != "new user data" {
			t.Fatalf("new user data was overwritten: %q, %v", data, err)
		}
		if active := readActiveTransaction(dataDir); active != nil {
			t.Fatalf("leftover rolled_back active-tx was not cleared: %+v", active)
		}
		if res := readResult(dataDir); res.State != RolledBack {
			t.Fatalf("rolled_back receipt was overwritten: %+v", res.UpdateResult)
		}
	})
}
