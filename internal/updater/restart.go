package updater

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"

	"enhancedkimi/internal/platform"

	"github.com/gofrs/flock"
)

const (
	SupervisorCommand = "__ekd_apply_update"
	childTicketEnv    = "EKD_UPDATE_CHILD_TICKET"
	restartName       = "update-restart.json"
)

type RestartState struct {
	Port          int  `json:"port"`
	Reattach      bool `json:"reattach"`
	ReattachDaily bool `json:"reattachDaily"`
}

func ReadRestartState(dir string) RestartState {
	var state RestartState
	data, err := os.ReadFile(filepath.Join(dir, restartName))
	if err != nil || json.Unmarshal(data, &state) != nil || state.Port < 1 || state.Port > 65535 {
		return RestartState{}
	}
	return state
}

func WriteRestartState(dir string, state RestartState) error {
	if dir == "" {
		return errors.New("缺少数据目录，无法写入交接状态")
	}
	if state.Port < 1 || state.Port > 65535 {
		return errors.New("交接端口无效")
	}
	raw, err := json.Marshal(state)
	if err != nil {
		return err
	}
	return platform.AtomicPrivateFile(filepath.Join(dir, restartName), raw)
}

func ClearRestartState(dir string) {
	_ = os.Remove(filepath.Join(dir, restartName))
}

type UpdateResult struct {
	State           string `json:"state"`
	TargetVersion   string `json:"targetVersion"`
	PreviousVersion string `json:"previousVersion"`
	CompletedAt     string `json:"completedAt,omitempty"`
	Error           string `json:"error,omitempty"`
}

type updateReceipt struct {
	UpdateResult
	Ticket string `json:"ticket,omitempty"`
}

func readResult(dir string) updateReceipt {
	if dir == "" {
		return updateReceipt{}
	}
	var result updateReceipt
	data, err := os.ReadFile(filepath.Join(dir, "updates", "result.json"))
	if err != nil || json.Unmarshal(data, &result) != nil {
		return updateReceipt{}
	}
	return result
}

// WaitForStartupResult gates changes outside the supervisor's database snapshot.
// Even a committed transaction can still roll back if the final receipt fails.
func WaitForStartupResult(ctx context.Context, dir, version string) error {
	ticker := time.NewTicker(50 * time.Millisecond)
	defer ticker.Stop()
	version = strings.TrimPrefix(version, "v")
	for {
		if err := ctx.Err(); err != nil {
			return err
		}
		r := readResult(dir)
		if r.State == Updated && strings.TrimPrefix(r.TargetVersion, "v") == version ||
			r.State == RolledBack && strings.TrimPrefix(r.PreviousVersion, "v") == version {
			return nil
		}
		if r.State != Restarting && r.State != "" {
			return fmt.Errorf("监督进程未确认核心 %s 启动成功，更新状态为 %s", version, r.State)
		}
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-ticker.C:
		}
	}
}

func (r updateReceipt) write(dir string) error {
	return writeUpdateJSON(filepath.Join(dir, "updates", "result.json"), r)
}

func (r updateReceipt) finish(dir, state, reason string) error {
	r.State, r.Error, r.Ticket = state, reason, ""
	r.CompletedAt = time.Now().UTC().Format(time.RFC3339)
	return r.write(dir)
}

func writeUpdateJSON(path string, value any) error {
	data, err := json.Marshal(value)
	if err != nil {
		return err
	}
	return platform.AtomicPrivateFile(path, data)
}

func startupLockPath(dir string) string {
	return filepath.Join(dir, "updates", "restart.lock")
}

func supervisorLockPath(dir string) string {
	return filepath.Join(dir, "updates", "supervisor.lock")
}

// supervisorLockHeld reports whether an active update supervisor currently owns
// supervisor.lock. Unlike restart.lock (which the supervisor drops during a
// launchd handover so the candidate can acquire the core), supervisor.lock stays
// held until the supervisor exits or crashes.
func supervisorLockHeld(dir string) (bool, error) {
	path := supervisorLockPath(dir)
	if _, err := os.Stat(path); errors.Is(err, os.ErrNotExist) {
		return false, nil
	} else if err != nil {
		return false, err
	}
	lock := flock.New(path)
	defer lock.Close()
	unlocked, err := lock.TryRLock()
	if err != nil {
		return false, err
	}
	return !unlocked, nil
}

func hasRecoverableActiveTransaction(dataDir string) bool {
	tx, err := loadActiveTransaction(dataDir)
	if err != nil {
		return true
	}
	if tx == nil {
		return false
	}
	switch tx.Phase {
	case phasePrepared, phaseFilesRestored, phaseRolledBack:
		return false
	default:
		return true
	}
}

func AcquireCore(dir string) (*platform.Instance, bool, error) {
	ticket := os.Getenv(childTicketEnv)
	_ = os.Unsetenv(childTicketEnv)
	lockPath := startupLockPath(dir)
	locked := true
	supervised := false
	if _, err := os.Stat(lockPath); err == nil {
		gate := flock.New(lockPath)
		defer gate.Close()
		locked, err = gate.TryRLock()
		if err != nil {
			return nil, false, err
		}
		result := readResult(dir)
		supervised = !locked && result.State == Restarting && ticket != "" && ticket == result.Ticket
		if !locked && !supervised {
			return nil, false, ErrBusy
		}
	} else if !errors.Is(err, os.ErrNotExist) {
		return nil, false, err
	}
	instance, err := platform.Acquire(dir)
	if err != nil {
		return nil, false, err
	}
	if locked {
		supervisorAlive, err := supervisorLockHeld(instance.Dir)
		if err != nil {
			_ = instance.Close()
			return nil, false, err
		}
		result := readResult(instance.Dir)
		if supervisorAlive {
			// A live supervisor released restart.lock intentionally to hand off
			// startup to launchd; do not mistake the handover for a supervisor crash.
			if result.State == Restarting {
				return instance, true, nil
			}
			return instance, false, nil
		}
		if result.State == Restarting || hasRecoverableActiveTransaction(instance.Dir) {
			recovery, err := recoverInterruptedTransaction(instance.Dir)
			if err != nil {
				receiptErr := result.finish(instance.Dir, Failed, err.Error())
				_ = instance.Close()
				return nil, false, errors.Join(err, receiptErr)
			}
			finalState := recovery.state
			if finalState == "" {
				finalState = Failed
			}
			if err = result.finish(instance.Dir, finalState, recovery.detail); err != nil {
				_ = instance.Close()
				return nil, false, fmt.Errorf("无法记录中断的更新：%w", err)
			}
			if recovery.runningImageReplaced {
				// This process is the candidate that was just rolled back. It cannot
				// keep serving a database restored under it; stepping down lets the
				// restored binary start instead of migrating the schema again.
				_ = instance.Close()
				return nil, false, errors.New(recovery.detail)
			}
		} else if tx, err := loadActiveTransaction(instance.Dir); err != nil {
			receiptErr := result.finish(instance.Dir, Failed, err.Error())
			_ = instance.Close()
			return nil, false, errors.Join(err, receiptErr)
		} else if tx != nil {
			runningCandidate := (tx.Phase == phaseRolledBack || tx.Phase == phaseFilesRestored) && runningImageIs(tx.TargetDigest)
			if err := clearActiveTransaction(instance.Dir); err != nil {
				_ = instance.Close()
				return nil, false, fmt.Errorf("无法清理已结束的更新事务标记：%w", err)
			}
			if runningCandidate {
				_ = instance.Close()
				return nil, false, errors.New("当前进程是已回滚的新版核心，即将退出以便旧版启动")
			}
		}
	}
	return instance, supervised, nil
}

type interruptedRecovery struct {
	state                string
	detail               string
	runningImageReplaced bool
}

// recoverInterruptedTransaction undoes what a supervisor that died mid-update
// left behind. It never touches an older backup: it reads only the transaction
// the crashed run pointed at, and it restores files only when the recorded
// digests still match.
func recoverInterruptedTransaction(dataDir string) (interruptedRecovery, error) {
	tx, err := loadActiveTransaction(dataDir)
	if err != nil {
		return interruptedRecovery{}, err
	}
	if tx == nil {
		return interruptedRecovery{state: Failed, detail: "更新监督进程已退出，无法确认更新结果"}, nil
	}
	interruptedPhase := tx.Phase
	switch tx.Phase {
	case phaseCommitted:
		if err := clearActiveTransaction(dataDir); err != nil {
			return interruptedRecovery{}, fmt.Errorf("更新已提交，但无法清理更新事务标记：%w", err)
		}
		return interruptedRecovery{state: Updated}, nil
	case phaseFilesRestored:
		runningCandidate := runningImageIs(tx.TargetDigest)
		if err := clearActiveTransaction(dataDir); err != nil {
			return interruptedRecovery{}, fmt.Errorf("更新回滚已还原文件，但无法清理更新事务标记：%w", err)
		}
		detail := "更新回滚已还原数据库与核心文件，但旧核心未恢复健康；不会重复还原旧备份"
		if runningCandidate {
			detail += "；当前进程是已回滚的新版核心，即将退出以便旧版启动"
		}
		return interruptedRecovery{state: Failed, detail: detail, runningImageReplaced: runningCandidate}, nil
	case phaseRolledBack:
		runningCandidate := runningImageIs(tx.TargetDigest)
		if err := clearActiveTransaction(dataDir); err != nil {
			return interruptedRecovery{}, fmt.Errorf("更新回滚已完成，但无法清理更新事务标记：%w", err)
		}
		detail := "更新回滚已完成，已还原数据库与核心文件；不会重复还原旧备份"
		if runningCandidate {
			detail += "；当前进程是已回滚的新版核心，即将退出以便旧版启动"
		}
		return interruptedRecovery{state: Failed, detail: detail, runningImageReplaced: runningCandidate}, nil
	case phasePrepared:
		if err := clearActiveTransaction(dataDir); err != nil {
			return interruptedRecovery{}, fmt.Errorf("无法清理未开始替换的更新事务标记：%w", err)
		}
		return interruptedRecovery{state: Failed, detail: fmt.Sprintf("更新监督进程在 %s 阶段退出，未替换任何文件，备份保留在 %s", tx.Phase, tx.dir)}, nil
	case phaseBackedUp, phaseReplacing:
		// Older supervisors could swap the executable while still at backed_up.
		sum, err := executableDigest(tx.Executable)
		if err != nil {
			return interruptedRecovery{}, fmt.Errorf("无法核对中断更新的核心摘要（%s）：%w", tx.Phase, err)
		}
		switch fmt.Sprintf("%x", sum) {
		case tx.PreviousDigest:
			if err := clearActiveTransaction(dataDir); err != nil {
				return interruptedRecovery{}, err
			}
			return interruptedRecovery{state: Failed, detail: fmt.Sprintf("更新监督进程在 %s 阶段退出，未替换核心文件，备份保留在 %s", tx.Phase, tx.dir)}, nil
		case tx.TargetDigest:
			if !backupMatches(tx.BackupPath, tx.PreviousDigest) {
				return interruptedRecovery{}, fmt.Errorf("中断的更新已替换核心，但旧核心备份缺失或已损坏：%s", tx.dir)
			}
		default:
			return interruptedRecovery{}, fmt.Errorf("中断的更新无法识别当前核心摘要，已保留事务与备份：%s", tx.dir)
		}
	case phaseReplaced, phaseVerifying, phaseRollingBack, phaseFailed:
		// The common restore path verifies both backups before touching live files.
	default:
		return interruptedRecovery{}, fmt.Errorf("中断的更新事务阶段无效（%q），已保留事务与备份：%s", tx.Phase, tx.dir)
	}
	// A new update must never reuse this run's backup, so it stays in its own
	// directory even when recovery succeeds.
	// The running image is measured before the binary is restored: afterwards the
	// file on disk is the previous release and the answer would always be false.
	runningCandidate := runningImageIs(tx.TargetDigest)
	if err := tx.restoreFiles(dataDir); err != nil {
		return interruptedRecovery{}, fmt.Errorf("更新在 %s 阶段中断（正在运行的核心为%s版本），%w。备份保留在 %s", interruptedPhase, runningLabel(runningCandidate), err, tx.dir)
	}
	if err := tx.setPhase(phaseRolledBack); err != nil {
		return interruptedRecovery{}, fmt.Errorf("已还原数据库与核心文件，但无法记录回滚完成状态：%w", err)
	}
	if err := clearActiveTransaction(dataDir); err != nil {
		return interruptedRecovery{}, fmt.Errorf("已还原数据库与核心文件，但无法清理更新事务标记：%w", err)
	}
	detail := fmt.Sprintf("更新在 %s 阶段被中断，已还原数据库与核心文件", interruptedPhase)
	if runningCandidate {
		detail += "；当前进程是已回滚的新版核心，即将退出以便旧版启动"
	}
	return interruptedRecovery{state: Failed, detail: detail, runningImageReplaced: runningCandidate}, nil
}

// runningImageIs reports whether this process is the candidate binary. On a
// successful rollback it must step down instead of keeping the new image alive
// against a restored database.
func runningImageIs(targetDigest string) bool {
	if targetDigest == "" {
		return false
	}
	executable, err := os.Executable()
	if err != nil {
		return false
	}
	if resolved, err := filepath.EvalSymlinks(executable); err == nil {
		executable = resolved
	}
	sum, err := executableDigest(executable)
	if err != nil {
		return false
	}
	raw := fmt.Sprintf("%x", sum)
	return raw == targetDigest
}

func runningLabel(candidate bool) string {
	if candidate {
		return "新版"
	}
	return "旧版"
}
