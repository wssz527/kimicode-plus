//go:build darwin

package updater

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"syscall"
	"testing"
	"time"

	"enhancedkimi/internal/platform"
)

type fakeLaunchdHandover struct {
	t          *testing.T
	dataDir    string
	executable string
	port       int
	nextPID    int

	mu            sync.Mutex
	activePID     int
	loaded        bool
	server        *http.Server
	instance      *platform.Instance
	kickstarts    int
	bootstraps    int
	bootouts      int
	acquireErrs   []error
	acquireSuperv []bool
	onStart       func(attempt int, binaryContent string) (version string, modules []map[string]any, mutateDB bool)
	onHealthOK    func(version string)
}

func (f *fakeLaunchdHandover) spawnCoreProcess() {
	f.mu.Lock()
	f.nextPID++
	pid := f.nextPID
	attempt := f.bootstraps + f.kickstarts
	f.mu.Unlock()

	go func() {
		instance, supervised, err := AcquireCore(f.dataDir)
		f.mu.Lock()
		f.acquireErrs = append(f.acquireErrs, err)
		f.acquireSuperv = append(f.acquireSuperv, supervised)
		f.mu.Unlock()
		if err != nil {
			return
		}
		binBytes, _ := os.ReadFile(f.executable)
		version, modules, mutateDB := f.onStart(attempt, string(binBytes))
		if mutateDB {
			_ = os.WriteFile(filepath.Join(f.dataDir, "enhancement.db"), []byte("candidate-v99-schema"), 0o600)
			_ = os.WriteFile(filepath.Join(f.dataDir, "enhancement.db-wal"), []byte("candidate-wal"), 0o600)
		}
		ln, err := net.Listen("tcp4", fmt.Sprintf("127.0.0.1:%d", f.port))
		if err != nil {
			_ = instance.Close()
			return
		}
		mux := http.NewServeMux()
		mux.HandleFunc("/enhance/v1/health", func(w http.ResponseWriter, r *http.Request) {
			if r.Header.Get("Authorization") != "Bearer launchd-test-token" {
				w.WriteHeader(http.StatusForbidden)
				return
			}
			allReady := true
			for _, m := range modules {
				if m["state"] != "READY" {
					allReady = false
				}
			}
			if allReady && f.onHealthOK != nil {
				f.onHealthOK(version)
			}
			_ = json.NewEncoder(w).Encode(map[string]any{
				"status":  "OK",
				"version": version,
				"modules": modules,
			})
		})
		srv := &http.Server{Handler: mux}
		f.mu.Lock()
		f.activePID = pid
		f.loaded = true
		f.server = srv
		f.instance = instance
		f.mu.Unlock()

		runtimePath := filepath.Join(f.dataDir, "runtime.json")
		_ = writeUpdateJSON(runtimePath, map[string]any{
			"pid":          pid,
			"url":          fmt.Sprintf("http://127.0.0.1:%d", f.port),
			"version":      version,
			"pairingToken": "launchd-test-token",
		})
		_ = srv.Serve(ln)
	}()
}

func (f *fakeLaunchdHandover) kickstart(_ context.Context, _ string) error {
	f.mu.Lock()
	f.kickstarts++
	f.mu.Unlock()
	f.spawnCoreProcess()
	return nil
}

func (f *fakeLaunchdHandover) bootstrap(_ context.Context, _ string) error {
	f.mu.Lock()
	f.bootstraps++
	f.loaded = true
	f.mu.Unlock()
	f.spawnCoreProcess()
	return nil
}

func (f *fakeLaunchdHandover) bootout(_ context.Context, _ string) error {
	f.mu.Lock()
	f.bootouts++
	srv := f.server
	inst := f.instance
	f.server = nil
	f.instance = nil
	f.activePID = 0
	f.loaded = false
	f.mu.Unlock()
	if srv != nil {
		_ = srv.Close()
	}
	if inst != nil {
		_ = inst.Close()
	}
	return nil
}

func (f *fakeLaunchdHandover) kill(_ context.Context, _, _ string) error { return nil }

func (f *fakeLaunchdHandover) jobStatus(_ context.Context, _ string) (launchdJobStatus, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	if !f.loaded {
		return launchdJobStatus{State: launchdStateUnloaded}, nil
	}
	args := []string{f.executable, "--resident", "--data-dir", f.dataDir}
	if f.activePID > 0 {
		return launchdJobStatus{State: launchdStateRunning, PID: f.activePID, Program: f.executable, Arguments: args, HasArgs: true}, nil
	}
	return launchdJobStatus{State: launchdStateLoadedIdle, Program: f.executable, Arguments: args, HasArgs: true}, nil
}

func (f *fakeLaunchdHandover) cleanup() {
	_ = f.bootout(context.Background(), "")
}

func reserveFreePort(t *testing.T) int {
	t.Helper()
	ln, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	port := ln.Addr().(*net.TCPAddr).Port
	_ = ln.Close()
	return port
}

func renderRealManagedPlist(label, executable, dataDir string) string {
	args := fmt.Sprintf("<string>%s</string><string>--resident</string><string>--data-dir</string><string>%s</string>", executable, dataDir)
	return fmt.Sprintf(`<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>Label</key><string>%s</string>
<key>ProgramArguments</key><array>%s</array>
<key>RunAtLoad</key><true/>
<key>WorkingDirectory</key><string>%s</string>
</dict></plist>`, label, args, dataDir)
}

func fileInode(t *testing.T, path string) uint64 {
	t.Helper()
	st, err := os.Stat(path)
	if err != nil {
		t.Fatal(err)
	}
	sys, ok := st.Sys().(*syscall.Stat_t)
	if !ok {
		t.Fatal("missing unix stat_t")
	}
	return sys.Ino
}

func setupFastLaunchdTestTimers(t *testing.T) {
	t.Helper()
	prevDelay := launchdReloadDelay
	prevUnload := launchdUnloadTimeout
	prevRunWait := launchdRunAtLoadWait
	prevStop := launchdStopTimeout
	launchdReloadDelay = 10 * time.Millisecond
	launchdUnloadTimeout = 250 * time.Millisecond
	launchdRunAtLoadWait = 400 * time.Millisecond
	launchdStopTimeout = 400 * time.Millisecond
	t.Cleanup(func() {
		launchdReloadDelay = prevDelay
		launchdUnloadTimeout = prevUnload
		launchdRunAtLoadWait = prevRunWait
		launchdStopTimeout = prevStop
	})
}

func TestLaunchdHandoverHealthyUpdateDoesNotSelfRollback(t *testing.T) {
	setupFastLaunchdTestTimers(t)
	prevRunner := launchdRunner
	prevPlistPath := launchdPlistPath
	prevTimeout := coreTimeout
	coreTimeout = 5 * time.Second
	t.Cleanup(func() {
		launchdRunner = prevRunner
		launchdPlistPath = prevPlistPath
		coreTimeout = prevTimeout
	})

	root := t.TempDir()
	dataDir := filepath.Join(root, "core")
	plistDir := filepath.Join(root, "LaunchAgents")
	if err := os.MkdirAll(dataDir, 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(plistDir, 0o700); err != nil {
		t.Fatal(err)
	}
	launchdPlistPath = func(label string) (string, error) {
		return filepath.Join(plistDir, label+".plist"), nil
	}

	executable := filepath.Join(dataDir, "resident", "enhanced-kimi")
	stage := filepath.Join(dataDir, "updates", "downloads", "stage-ok")
	writeTestFile(t, executable, "old-binary-v0.2.0", 0o755)
	writeTestFile(t, filepath.Join(dataDir, "enhancement.db"), "old-schema", 0o600)
	writeTestFile(t, filepath.Join(stage, "binary"), "new-binary-v0.2.1", 0o755)
	writeTestFile(t, filepath.Join(plistDir, launchdDefaultLabel+".plist"), renderRealManagedPlist(launchdDefaultLabel, executable, dataDir), 0o600)

	port := reserveFreePort(t)
	fake := &fakeLaunchdHandover{
		t: t, dataDir: dataDir, executable: executable, port: port, nextPID: 9000, loaded: true, activePID: 8000,
		onStart: func(_ int, bin string) (string, []map[string]any, bool) {
			if bin == "new-binary-v0.2.1" {
				return "0.2.1", []map[string]any{
					{"id": "registry", "state": "READY"},
					{"id": "plugins", "state": "READY"},
				}, false
			}
			return "0.2.0", []map[string]any{
				{"id": "registry", "state": "READY"},
				{"id": "plugins", "state": "READY"},
			}, false
		},
	}
	t.Cleanup(fake.cleanup)
	launchdRunner = fake

	gate, err := openStartupGate(dataDir, executable)
	if err != nil {
		t.Fatal(err)
	}
	defer gate.Close()

	prevSum := sha256.Sum256([]byte("old-binary-v0.2.0"))
	nextSum := sha256.Sum256([]byte("new-binary-v0.2.1"))
	ticket := strings.Repeat("b", 32)
	receipt := updateReceipt{
		UpdateResult: UpdateResult{State: Restarting, PreviousVersion: "0.2.0", TargetVersion: "0.2.1"},
		Ticket:       ticket,
	}
	if err := receipt.write(dataDir); err != nil {
		t.Fatal(err)
	}
	job := supervisorJob{
		Executable:      executable,
		DataDir:         dataDir,
		OldPID:          8000,
		Ticket:          ticket,
		PreviousVersion: "0.2.0",
		TargetVersion:   "0.2.1",
		PreviousDigest:  hex.EncodeToString(prevSum[:]),
		TargetDigest:    hex.EncodeToString(nextSum[:]),
		Restart:         RestartState{Port: port},
		LaunchdLabel:    launchdDefaultLabel,
		ExpectedModules: []string{"registry", "plugins"},
	}

	if err := job.replaceAndRestart(stage, gate, receipt); err != nil {
		t.Fatalf("replaceAndRestart failed: %v", err)
	}
	res := readResult(dataDir)
	if res.State != Updated || res.Error != "" {
		t.Fatalf("healthy launchd handover did not finish Updated: %+v", res.UpdateResult)
	}
	if bin, err := os.ReadFile(executable); err != nil || string(bin) != "new-binary-v0.2.1" {
		t.Fatalf("binary after healthy launchd handover = %q, err=%v", bin, err)
	}
	if active := readActiveTransaction(dataDir); active != nil {
		t.Fatalf("active-tx remained after healthy launchd handover: %+v", active)
	}
	fake.mu.Lock()
	defer fake.mu.Unlock()
	if fake.bootstraps != 1 || fake.kickstarts != 0 || fake.bootouts != 1 {
		t.Fatalf("bootstraps=%d kickstarts=%d bootouts=%d, want 1/0/1", fake.bootstraps, fake.kickstarts, fake.bootouts)
	}
	if len(fake.acquireErrs) != 1 || fake.acquireErrs[0] != nil || !fake.acquireSuperv[0] {
		t.Fatalf("AcquireCore during launchd handover: errs=%v supervised=%v", fake.acquireErrs, fake.acquireSuperv)
	}
}

func TestStopLaunchdCoreWaitsForCapturedProcessExit(t *testing.T) {
	setupFastLaunchdTestTimers(t)
	previousRunner, previousAlive := launchdRunner, launchdProcessAlive
	t.Cleanup(func() {
		launchdRunner, launchdProcessAlive = previousRunner, previousAlive
	})
	dir := t.TempDir()
	exe := filepath.Join(dir, "resident", "enhanced-kimi")
	fake := &fakeLaunchdHandover{activePID: 4321, loaded: true, dataDir: dir, executable: exe}
	launchdRunner = fake
	released := make(chan struct{})
	observed := make(chan struct{}, 1)
	launchdProcessAlive = func(pid int) bool {
		if pid != 4321 {
			t.Fatalf("unexpected pid: %d", pid)
		}
		select {
		case observed <- struct{}{}:
		default:
		}
		select {
		case <-released:
			return false
		default:
			return true
		}
	}
	done := make(chan error, 1)
	go func() {
		outcome, err := (supervisorJob{LaunchdLabel: launchdDefaultLabel, DataDir: dir, Executable: exe}).stopAndConfirmLaunchdUnloaded(nil)
		if err == nil && outcome != launchdStopUnloaded {
			err = fmt.Errorf("unexpected outcome=%d", outcome)
		}
		done <- err
	}()
	select {
	case <-observed:
	case <-time.After(2 * time.Second):
		t.Fatal("stop did not check the captured process")
	}
	select {
	case err := <-done:
		t.Fatalf("stop returned while the captured process was alive: %v", err)
	default:
	}
	close(released)
	select {
	case err := <-done:
		if err != nil {
			t.Fatal(err)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("stop did not finish after process exit")
	}
}

func TestLaunchdHandoverUnhealthyCandidateRollsBackBinaryAndDB(t *testing.T) {
	testLaunchdHandoverRollback(t, true)
}

func TestLaunchdRollbackWithUnhealthyRestoredCoreDoesNotPreserveActiveTransaction(t *testing.T) {
	testLaunchdHandoverRollback(t, false)
}

func testLaunchdHandoverRollback(t *testing.T, restoredHealthy bool) {
	setupFastLaunchdTestTimers(t)
	prevRunner := launchdRunner
	prevPlistPath := launchdPlistPath
	prevTimeout := coreTimeout
	coreTimeout = 1500 * time.Millisecond
	t.Cleanup(func() {
		launchdRunner = prevRunner
		launchdPlistPath = prevPlistPath
		coreTimeout = prevTimeout
	})

	root := t.TempDir()
	dataDir := filepath.Join(root, "core")
	plistDir := filepath.Join(root, "LaunchAgents")
	if err := os.MkdirAll(dataDir, 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(plistDir, 0o700); err != nil {
		t.Fatal(err)
	}
	launchdPlistPath = func(label string) (string, error) {
		return filepath.Join(plistDir, label+".plist"), nil
	}

	executable := filepath.Join(dataDir, "resident", "enhanced-kimi")
	stage := filepath.Join(dataDir, "updates", "downloads", "stage-bad")
	writeTestFile(t, executable, "old-binary-v0.2.0", 0o755)
	writeTestFile(t, filepath.Join(dataDir, "enhancement.db"), "old-schema", 0o600)
	writeTestFile(t, filepath.Join(stage, "binary"), "broken-binary-v0.2.1", 0o755)
	writeTestFile(t, filepath.Join(plistDir, launchdDefaultLabel+".plist"), renderRealManagedPlist(launchdDefaultLabel, executable, dataDir), 0o600)

	port := reserveFreePort(t)
	fake := &fakeLaunchdHandover{
		t: t, dataDir: dataDir, executable: executable, port: port, nextPID: 9500, loaded: true, activePID: 8500,
		onStart: func(_ int, bin string) (string, []map[string]any, bool) {
			if bin == "broken-binary-v0.2.1" {
				return "0.2.1", []map[string]any{
					{"id": "registry", "state": "READY"},
					{"id": "plugins", "state": "FAULTED", "message": "schema migration failed"},
				}, true
			}
			oldModules := []map[string]any{
				{"id": "registry", "state": "READY"},
				{"id": "plugins", "state": "READY"},
			}
			if !restoredHealthy {
				oldModules[1]["state"] = "FAULTED"
				oldModules[1]["message"] = "old core health check failed"
			}
			return "0.2.0", oldModules, false
		},
	}
	t.Cleanup(fake.cleanup)
	launchdRunner = fake

	gate, err := openStartupGate(dataDir, executable)
	if err != nil {
		t.Fatal(err)
	}
	defer gate.Close()

	prevSum := sha256.Sum256([]byte("old-binary-v0.2.0"))
	nextSum := sha256.Sum256([]byte("broken-binary-v0.2.1"))
	ticket := strings.Repeat("c", 32)
	receipt := updateReceipt{
		UpdateResult: UpdateResult{State: Restarting, PreviousVersion: "0.2.0", TargetVersion: "0.2.1"},
		Ticket:       ticket,
	}
	if err := receipt.write(dataDir); err != nil {
		t.Fatal(err)
	}
	job := supervisorJob{
		Executable:      executable,
		DataDir:         dataDir,
		OldPID:          8500,
		Ticket:          ticket,
		PreviousVersion: "0.2.0",
		TargetVersion:   "0.2.1",
		PreviousDigest:  hex.EncodeToString(prevSum[:]),
		TargetDigest:    hex.EncodeToString(nextSum[:]),
		Restart:         RestartState{Port: port},
		LaunchdLabel:    launchdDefaultLabel,
		ExpectedModules: []string{"registry", "plugins"},
	}

	if err := job.replaceAndRestart(stage, gate, receipt); err != nil {
		t.Fatalf("replaceAndRestart failed: %v", err)
	}
	res := readResult(dataDir)
	wantState, wantBootouts := RolledBack, 2 // 1 pre-swap unload + 1 candidate stop
	if !restoredHealthy {
		wantState, wantBootouts = Failed, 3 // + 1 unhealthy restored old-core stop
	}
	if res.State != wantState {
		t.Fatalf("launchd rollback state = %+v, want %s (restoredHealthy=%t)", res.UpdateResult, wantState, restoredHealthy)
	}
	if bin, err := os.ReadFile(executable); err != nil || string(bin) != "old-binary-v0.2.0" {
		t.Fatalf("binary was not restored after launchd rollback: %q, %v", bin, err)
	}
	if db, err := os.ReadFile(filepath.Join(dataDir, "enhancement.db")); err != nil || string(db) != "old-schema" {
		t.Fatalf("database was not restored after launchd rollback: %q, %v", db, err)
	}
	if _, err := os.Stat(filepath.Join(dataDir, "enhancement.db-wal")); !os.IsNotExist(err) {
		t.Fatalf("candidate wal survived launchd rollback: %v", err)
	}
	if active := readActiveTransaction(dataDir); active != nil {
		t.Fatalf("active-tx remained after launchd rollback: %+v", active)
	}
	fake.mu.Lock()
	defer fake.mu.Unlock()
	if fake.bootstraps != 2 || fake.kickstarts != 0 || fake.bootouts != wantBootouts {
		t.Fatalf("bootstraps=%d kickstarts=%d bootouts=%d, want 2/0/%d", fake.bootstraps, fake.kickstarts, fake.bootouts, wantBootouts)
	}
	// When restored old core is unhealthy and stopped, defer must NOT silently re-bootstrap it.
	if !restoredHealthy && fake.loaded {
		t.Fatal("unhealthy restored old core was silently re-bootstrapped after explicit stop")
	}
}

type statefulLaunchdJob struct {
	loaded    bool
	pid       int
	program   string
	arguments []string
	hasArgs   bool
	plist     string
	runAtLoad bool
}

type statefulLaunchdFake struct {
	fakeLaunchdHandover
	jobs              map[string]*statefulLaunchdJob
	events            []string
	bootoutErrs       map[string]error
	bootoutStayLoaded map[string]bool
	bootoutAsyncDelay time.Duration
	statusErrs        map[string]error
	bootstrapHook     func(label, binaryContent string, attemptForBinary int) error
	bootstrapAttempts map[string]int
}

func newStatefulLaunchdFake(t *testing.T, dataDir, executable string, port int, onStart func(int, string) (string, []map[string]any, bool)) *statefulLaunchdFake {
	f := &statefulLaunchdFake{
		fakeLaunchdHandover: fakeLaunchdHandover{
			t: t, dataDir: dataDir, executable: executable, port: port, nextPID: 9100,
			onStart: onStart,
		},
		jobs:              map[string]*statefulLaunchdJob{},
		bootoutErrs:       map[string]error{},
		bootoutStayLoaded: map[string]bool{},
		statusErrs:        map[string]error{},
		bootstrapAttempts: map[string]int{},
	}
	f.fakeLaunchdHandover.onHealthOK = func(version string) {
		f.recordEvent("health-ok:" + version)
	}
	return f
}

func (f *statefulLaunchdFake) seedJob(label, plist, program string, args []string, loaded bool, pid int, runAtLoad bool) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.jobs[label] = &statefulLaunchdJob{
		loaded:    loaded,
		pid:       pid,
		program:   program,
		arguments: append([]string(nil), args...),
		hasArgs:   len(args) > 0,
		plist:     plist,
		runAtLoad: runAtLoad,
	}
}

func (f *statefulLaunchdFake) recordEvent(ev string) {
	f.mu.Lock()
	if len(f.events) == 0 || f.events[len(f.events)-1] != ev {
		f.events = append(f.events, ev)
	}
	f.mu.Unlock()
}

func (f *statefulLaunchdFake) jobStatus(_ context.Context, label string) (launchdJobStatus, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	if err := f.statusErrs[label]; err != nil {
		return launchdJobStatus{}, err
	}
	job := f.jobs[label]
	if job == nil || !job.loaded {
		return launchdJobStatus{State: launchdStateUnloaded}, nil
	}
	pid := job.pid
	if label == launchdDefaultLabel && f.activePID > 0 {
		pid = f.activePID
	}
	if pid > 0 {
		return launchdJobStatus{
			State: launchdStateRunning, PID: pid, Program: job.program,
			Arguments: append([]string(nil), job.arguments...), HasArgs: job.hasArgs,
		}, nil
	}
	return launchdJobStatus{
		State: launchdStateLoadedIdle, Program: job.program,
		Arguments: append([]string(nil), job.arguments...), HasArgs: job.hasArgs,
	}, nil
}

func (f *statefulLaunchdFake) bootout(ctx context.Context, label string) error {
	f.mu.Lock()
	f.events = append(f.events, "bootout:"+label)
	if err := f.bootoutErrs[label]; err != nil {
		f.mu.Unlock()
		return err
	}
	stayLoaded := f.bootoutStayLoaded[label]
	delay := f.bootoutAsyncDelay
	job := f.jobs[label]
	f.mu.Unlock()

	if label == launchdDefaultLabel {
		_ = f.fakeLaunchdHandover.bootout(ctx, label)
	}
	if stayLoaded || job == nil {
		return nil
	}
	clearLoaded := func() {
		f.mu.Lock()
		if j := f.jobs[label]; j != nil {
			j.loaded = false
			j.pid = 0
		}
		f.mu.Unlock()
	}
	if delay > 0 {
		time.AfterFunc(delay, clearLoaded)
	} else {
		clearLoaded()
	}
	return nil
}

func (f *statefulLaunchdFake) bootstrap(ctx context.Context, plist string) error {
	raw, err := os.ReadFile(plist)
	if err != nil {
		return err
	}
	parsed, err := platform.ParseLaunchdPlist(raw)
	if err != nil || parsed.Label == "" {
		return errors.New("invalid plist")
	}
	label := parsed.Label
	binBytes, _ := os.ReadFile(f.executable)
	binContent := string(binBytes)

	f.mu.Lock()
	f.bootstrapAttempts[binContent]++
	attemptForBin := f.bootstrapAttempts[binContent]
	f.events = append(f.events, fmt.Sprintf("bootstrap:%s:%s#%d", label, binContent, attemptForBin))
	hook := f.bootstrapHook
	if hook != nil {
		f.mu.Unlock()
		if hookErr := hook(label, binContent, attemptForBin); hookErr != nil {
			return hookErr
		}
		f.mu.Lock()
	}
	if existing := f.jobs[label]; existing != nil && existing.loaded {
		f.mu.Unlock()
		return errors.New("service already bootstrapped")
	}
	runAtLoad := true
	if existing := f.jobs[label]; existing != nil {
		runAtLoad = existing.runAtLoad
	}
	prog := ""
	if len(parsed.ProgramArguments) > 0 {
		prog = parsed.ProgramArguments[0]
	}
	f.jobs[label] = &statefulLaunchdJob{
		loaded: true, plist: plist, program: prog,
		arguments: append([]string(nil), parsed.ProgramArguments...),
		hasArgs:   len(parsed.ProgramArguments) > 0,
		runAtLoad: runAtLoad,
	}
	f.mu.Unlock()

	if label == launchdDefaultLabel && runAtLoad {
		if err := f.fakeLaunchdHandover.bootstrap(ctx, plist); err != nil {
			return err
		}
		go func() {
			deadline := time.Now().Add(2 * time.Second)
			for time.Now().Before(deadline) {
				f.mu.Lock()
				pid := f.activePID
				if pid > 0 && f.jobs[label] != nil && f.jobs[label].loaded {
					f.jobs[label].pid = pid
					f.mu.Unlock()
					return
				}
				f.mu.Unlock()
				time.Sleep(5 * time.Millisecond)
			}
		}()
	}
	return nil
}

func (f *statefulLaunchdFake) kickstart(ctx context.Context, label string) error {
	f.mu.Lock()
	f.events = append(f.events, "kickstart:"+label)
	f.mu.Unlock()
	if err := f.fakeLaunchdHandover.kickstart(ctx, label); err != nil {
		return err
	}
	go func() {
		deadline := time.Now().Add(2 * time.Second)
		for time.Now().Before(deadline) {
			f.mu.Lock()
			pid := f.activePID
			if pid > 0 && f.jobs[label] != nil && f.jobs[label].loaded {
				f.jobs[label].pid = pid
				f.mu.Unlock()
				return
			}
			f.mu.Unlock()
			time.Sleep(5 * time.Millisecond)
		}
	}()
	return nil
}

func TestLaunchdSwapUnloadsAndRebootstrapsCoreOnlyInStrictOrder(t *testing.T) {
	setupFastLaunchdTestTimers(t)
	prevRunner := launchdRunner
	prevPlistPath := launchdPlistPath
	prevTimeout := coreTimeout
	prevHook := updateExecutableHook
	coreTimeout = 5 * time.Second
	t.Cleanup(func() {
		launchdRunner = prevRunner
		launchdPlistPath = prevPlistPath
		coreTimeout = prevTimeout
		updateExecutableHook = prevHook
	})

	root := t.TempDir()
	dataDir := filepath.Join(root, "core")
	plistDir := filepath.Join(root, "LaunchAgents")
	if err := os.MkdirAll(dataDir, 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(plistDir, 0o700); err != nil {
		t.Fatal(err)
	}
	launchdPlistPath = func(label string) (string, error) {
		return filepath.Join(plistDir, label+".plist"), nil
	}

	executable := filepath.Join(dataDir, "resident", "enhanced-kimi")
	stage := filepath.Join(dataDir, "updates", "downloads", "stage-order")
	writeTestFile(t, executable, "old-binary-v0.2.34", 0o755)
	oldInode := fileInode(t, executable)
	writeTestFile(t, filepath.Join(dataDir, "enhancement.db"), "custom-config=keep-me", 0o600)
	writeTestFile(t, filepath.Join(stage, "binary"), "new-binary-v0.2.35", 0o755)

	corePlist := filepath.Join(plistDir, launchdDefaultLabel+".plist")
	attachLabel := "com.user.enhanced-kimi.attach"
	attachPlist := filepath.Join(plistDir, attachLabel+".plist")
	writeTestFile(t, corePlist, renderRealManagedPlist(launchdDefaultLabel, executable, dataDir), 0o600)
	writeTestFile(t, attachPlist, fmt.Sprintf(`<plist><dict><key>Label</key><string>%s</string><key>ProgramArguments</key><array><string>%s</string><string>attach</string><string>--data-dir</string><string>%s</string></array></dict></plist>`, attachLabel, executable, dataDir), 0o600)

	port := reserveFreePort(t)
	var fake *statefulLaunchdFake
	fake = newStatefulLaunchdFake(t, dataDir, executable, port, func(_ int, bin string) (string, []map[string]any, bool) {
		fake.recordEvent("core-start:" + bin)
		return "0.2.35", []map[string]any{{"id": "registry", "state": "READY"}}, false
	})
	fake.bootoutAsyncDelay = 30 * time.Millisecond
	coreArgs := []string{executable, "--resident", "--data-dir", dataDir}
	attachArgs := []string{executable, "attach", "--data-dir", dataDir}
	fake.seedJob(launchdDefaultLabel, corePlist, executable, coreArgs, true, 8800, true)
	fake.seedJob(attachLabel, attachPlist, executable, attachArgs, true, 0, false)
	t.Cleanup(fake.cleanup)
	launchdRunner = fake
	updateExecutableHook = func(dst string) {
		if dst == executable {
			fake.recordEvent("swap-executable")
		}
	}

	gate, err := openStartupGate(dataDir, executable)
	if err != nil {
		t.Fatal(err)
	}
	defer gate.Close()

	prevSum := sha256.Sum256([]byte("old-binary-v0.2.34"))
	nextSum := sha256.Sum256([]byte("new-binary-v0.2.35"))
	ticket := strings.Repeat("d", 32)
	receipt := updateReceipt{
		UpdateResult: UpdateResult{State: Restarting, PreviousVersion: "0.2.34", TargetVersion: "0.2.35"},
		Ticket:       ticket,
	}
	if err := receipt.write(dataDir); err != nil {
		t.Fatal(err)
	}
	job := supervisorJob{
		Executable:      executable,
		DataDir:         dataDir,
		OldPID:          8800,
		Ticket:          ticket,
		PreviousVersion: "0.2.34",
		TargetVersion:   "0.2.35",
		PreviousDigest:  hex.EncodeToString(prevSum[:]),
		TargetDigest:    hex.EncodeToString(nextSum[:]),
		Restart:         RestartState{Port: port},
		LaunchdLabel:    launchdDefaultLabel,
		ExpectedModules: []string{"registry"},
	}

	if err := job.replaceAndRestart(stage, gate, receipt); err != nil {
		t.Fatalf("replaceAndRestart failed: %v", err)
	}
	if newInode := fileInode(t, executable); newInode == oldInode {
		t.Fatalf("executable inode did not change on atomic rename replacement (%d == %d)", newInode, oldInode)
	}
	res := readResult(dataDir)
	if res.State != Updated || res.Error != "" {
		t.Fatalf("expected clean Updated receipt, got %+v", res.UpdateResult)
	}

	fake.mu.Lock()
	events := append([]string(nil), fake.events...)
	fake.mu.Unlock()

	// Strict order: bootout(core) -> swap -> bootstrap(core) -> core-start -> health-ok.
	// Attach must NEVER be booted out or bootstrapped by the updater!
	for _, ev := range events {
		if strings.Contains(ev, attachLabel) {
			t.Fatalf("updater must NEVER touch attach label, saw %q in events=%v", ev, events)
		}
		if strings.HasPrefix(ev, "kickstart:") {
			t.Fatalf("RunAtLoad healthy startup must not invoke kickstart: events=%v", events)
		}
	}
	idxOf := func(sub string) int {
		for i, e := range events {
			if strings.Contains(e, sub) {
				return i
			}
		}
		return -1
	}
	iBootout := idxOf("bootout:" + launchdDefaultLabel)
	iSwap := idxOf("swap-executable")
	iBootstrap := idxOf("bootstrap:" + launchdDefaultLabel + ":new-binary-v0.2.35#1")
	iStart := idxOf("core-start:new-binary-v0.2.35")
	iHealth := idxOf("health-ok:0.2.35")
	if !(iBootout >= 0 && iBootout < iSwap && iSwap < iBootstrap && iBootstrap < iStart && iStart < iHealth) {
		t.Fatalf("unexpected event order: %v", events)
	}
}

func TestLaunchdSwapSecurityAndFaultInjection(t *testing.T) {
	setupFastLaunchdTestTimers(t)

	setupEnv := func(t *testing.T) (string, string, string, string, int, func()) {
		t.Helper()
		prevRunner := launchdRunner
		prevPlistPath := launchdPlistPath
		prevTimeout := coreTimeout
		coreTimeout = 1500 * time.Millisecond
		root := t.TempDir()
		dataDir := filepath.Join(root, "core")
		plistDir := filepath.Join(root, "LaunchAgents")
		if err := os.MkdirAll(dataDir, 0o700); err != nil {
			t.Fatal(err)
		}
		if err := os.MkdirAll(plistDir, 0o700); err != nil {
			t.Fatal(err)
		}
		launchdPlistPath = func(label string) (string, error) {
			return filepath.Join(plistDir, label+".plist"), nil
		}
		exe := filepath.Join(dataDir, "resident", "enhanced-kimi")
		stage := filepath.Join(dataDir, "updates", "downloads", "stage")
		writeTestFile(t, exe, "old-v1", 0o755)
		writeTestFile(t, filepath.Join(dataDir, "enhancement.db"), "db-v1", 0o600)
		writeTestFile(t, filepath.Join(stage, "binary"), "new-v2", 0o755)
		writeTestFile(t, filepath.Join(plistDir, launchdDefaultLabel+".plist"), renderRealManagedPlist(launchdDefaultLabel, exe, dataDir), 0o600)
		port := reserveFreePort(t)
		cleanup := func() {
			launchdRunner = prevRunner
			launchdPlistPath = prevPlistPath
			coreTimeout = prevTimeout
		}
		t.Cleanup(cleanup)
		return dataDir, plistDir, exe, stage, port, cleanup
	}

	makeJob := func(t *testing.T, dataDir, exe string, port int) (supervisorJob, updateReceipt) {
		t.Helper()
		prevSum := sha256.Sum256([]byte("old-v1"))
		nextSum := sha256.Sum256([]byte("new-v2"))
		ticket := strings.Repeat("f", 32)
		receipt := updateReceipt{
			UpdateResult: UpdateResult{State: Restarting, PreviousVersion: "1.0.0", TargetVersion: "2.0.0"},
			Ticket:       ticket,
		}
		if err := receipt.write(dataDir); err != nil {
			t.Fatal(err)
		}
		return supervisorJob{
			Executable: exe, DataDir: dataDir, OldPID: 7777, Ticket: ticket,
			PreviousVersion: "1.0.0", TargetVersion: "2.0.0",
			PreviousDigest: hex.EncodeToString(prevSum[:]), TargetDigest: hex.EncodeToString(nextSum[:]),
			Restart: RestartState{Port: port}, LaunchdLabel: launchdDefaultLabel,
			ExpectedModules: []string{"registry"},
		}, receipt
	}

	t.Run("1. late bootout completing after prepare timeout still restores core service", func(t *testing.T) {
		dataDir, plistDir, exe, stage, port, _ := setupEnv(t)
		fake := newStatefulLaunchdFake(t, dataDir, exe, port, func(_ int, _ string) (string, []map[string]any, bool) {
			return "1.0.0", []map[string]any{{"id": "registry", "state": "READY"}}, false
		})
		// Bootout finishes AFTER launchdUnloadTimeout (250ms), at 290ms!
		fake.bootoutAsyncDelay = 290 * time.Millisecond
		coreArgs := []string{exe, "--resident", "--data-dir", dataDir}
		fake.seedJob(launchdDefaultLabel, filepath.Join(plistDir, launchdDefaultLabel+".plist"), exe, coreArgs, true, 7777, true)
		t.Cleanup(fake.cleanup)
		launchdRunner = fake

		gate, _ := openStartupGate(dataDir, exe)
		defer gate.Close()
		job, receipt := makeJob(t, dataDir, exe, port)

		err := job.replaceAndRestart(stage, gate, receipt)
		if err == nil {
			t.Fatal("expected prepare timeout error")
		}
		if bin, _ := os.ReadFile(exe); string(bin) != "old-v1" {
			t.Fatalf("binary must remain untouched on prepare timeout, got %q", bin)
		}
		// Because restorePending tracks unloadRequested and catches late bootout,
		// the core service MUST be re-bootstrapped and running!
		st, stErr := fake.jobStatus(context.Background(), launchdDefaultLabel)
		if stErr != nil || st.State != launchdStateRunning || st.PID <= 0 {
			t.Fatalf("core service was lost after late bootout! status=%+v err=%v events=%v", st, stErr, fake.events)
		}
	})

	t.Run("2. rollback jobStatus loaded-idle blocks DB restoration and preserves active transaction", func(t *testing.T) {
		dataDir, plistDir, exe, stage, port, _ := setupEnv(t)
		var fake *statefulLaunchdFake
		fake = newStatefulLaunchdFake(t, dataDir, exe, port, func(_ int, bin string) (string, []map[string]any, bool) {
			if bin == "new-v2" {
				// Candidate mutates DB and fails health; then keep job loaded-idle on rollback bootout!
				fake.mu.Lock()
				fake.bootoutStayLoaded[launchdDefaultLabel] = true
				fake.mu.Unlock()
				return "2.0.0", []map[string]any{{"id": "registry", "state": "FAULTED"}}, true
			}
			return "1.0.0", []map[string]any{{"id": "registry", "state": "READY"}}, false
		})
		coreArgs := []string{exe, "--resident", "--data-dir", dataDir}
		fake.seedJob(launchdDefaultLabel, filepath.Join(plistDir, launchdDefaultLabel+".plist"), exe, coreArgs, true, 7777, true)
		t.Cleanup(fake.cleanup)
		launchdRunner = fake

		gate, _ := openStartupGate(dataDir, exe)
		defer gate.Close()
		job, receipt := makeJob(t, dataDir, exe, port)

		_ = job.replaceAndRestart(stage, gate, receipt)
		// DB MUST NOT have been overwritten while launchd job remained loaded-idle!
		if db, _ := os.ReadFile(filepath.Join(dataDir, "enhancement.db")); string(db) != "candidate-v99-schema" {
			t.Fatalf("rollback wrongly restored DB while job remained loaded-idle! db=%q", db)
		}
		if active := readActiveTransaction(dataDir); active == nil {
			t.Fatal("active transaction must be preserved when candidate unload cannot be confirmed")
		}
		res := readResult(dataDir)
		if res.State != Failed || !strings.Contains(res.Error, "卸载") {
			t.Fatalf("expected Failed receipt explaining unload block, got %+v", res.UpdateResult)
		}
	})

	t.Run("3. rollback jobStatus query failure (unknown) blocks DB restoration with clear receipt", func(t *testing.T) {
		dataDir, plistDir, exe, stage, port, _ := setupEnv(t)
		var fake *statefulLaunchdFake
		fake = newStatefulLaunchdFake(t, dataDir, exe, port, func(_ int, bin string) (string, []map[string]any, bool) {
			if bin == "new-v2" {
				fake.mu.Lock()
				fake.statusErrs[launchdDefaultLabel] = errors.New("launchctl print timed out")
				fake.mu.Unlock()
				return "2.0.0", []map[string]any{{"id": "registry", "state": "FAULTED"}}, true
			}
			return "1.0.0", []map[string]any{{"id": "registry", "state": "READY"}}, false
		})
		coreArgs := []string{exe, "--resident", "--data-dir", dataDir}
		fake.seedJob(launchdDefaultLabel, filepath.Join(plistDir, launchdDefaultLabel+".plist"), exe, coreArgs, true, 7777, true)
		t.Cleanup(fake.cleanup)
		launchdRunner = fake

		gate, _ := openStartupGate(dataDir, exe)
		defer gate.Close()
		job, receipt := makeJob(t, dataDir, exe, port)

		_ = job.replaceAndRestart(stage, gate, receipt)
		if db, _ := os.ReadFile(filepath.Join(dataDir, "enhancement.db")); string(db) != "candidate-v99-schema" {
			t.Fatalf("rollback wrongly restored DB on unknown jobStatus! db=%q", db)
		}
		if active := readActiveTransaction(dataDir); active == nil {
			t.Fatal("active transaction must be preserved on unknown stop outcome")
		}
		res := readResult(dataDir)
		if res.State != Failed || !strings.Contains(res.Error, "launchctl print timed out") {
			t.Fatalf("expected Failed receipt with query error, got %+v", res.UpdateResult)
		}
	})

	t.Run("4. rollback bootstrap conflict hits specifically old-v1 attempt #1 and succeeds on #2 (R2-P1-05)", func(t *testing.T) {
		dataDir, plistDir, exe, stage, port, _ := setupEnv(t)
		fake := newStatefulLaunchdFake(t, dataDir, exe, port, func(_ int, bin string) (string, []map[string]any, bool) {
			if bin == "new-v2" {
				return "2.0.0", []map[string]any{{"id": "registry", "state": "FAULTED"}}, true
			}
			return "1.0.0", []map[string]any{{"id": "registry", "state": "READY"}}, false
		})
		// Stage-specific fault injection: candidate new-v2 succeeds on #1,
		// rollback old-v1 fails on #1 and succeeds on #2!
		fake.bootstrapHook = func(_ string, binContent string, attempt int) error {
			if binContent == "old-v1" && attempt == 1 {
				return errors.New("rollback transient bootstrap conflict")
			}
			return nil
		}
		coreArgs := []string{exe, "--resident", "--data-dir", dataDir}
		fake.seedJob(launchdDefaultLabel, filepath.Join(plistDir, launchdDefaultLabel+".plist"), exe, coreArgs, true, 7777, true)
		t.Cleanup(fake.cleanup)
		launchdRunner = fake

		gate, _ := openStartupGate(dataDir, exe)
		defer gate.Close()
		job, receipt := makeJob(t, dataDir, exe, port)

		if err := job.replaceAndRestart(stage, gate, receipt); err != nil {
			t.Fatalf("rollback should recover after transient old-v1 conflict: %v", err)
		}
		res := readResult(dataDir)
		if res.State != RolledBack {
			t.Fatalf("expected RolledBack, got %+v", res.UpdateResult)
		}
		fake.mu.Lock()
		events := append([]string(nil), fake.events...)
		oldAttempts := fake.bootstrapAttempts["old-v1"]
		newAttempts := fake.bootstrapAttempts["new-v2"]
		fake.mu.Unlock()
		if newAttempts != 1 || oldAttempts != 2 {
			t.Fatalf("expected new-v2 attempts=1 and old-v1 rollback attempts=2, got new=%d old=%d events=%v", newAttempts, oldAttempts, events)
		}
		if !slices.Contains(events, "bootstrap:"+launchdDefaultLabel+":old-v1#1") || !slices.Contains(events, "bootstrap:"+launchdDefaultLabel+":old-v1#2") {
			t.Fatalf("expected both rollback old-v1 #1 and #2 in events: %v", events)
		}
	})

	t.Run("5. live launchctl print arguments pointing to foreign --data-dir rejects bootout and never calls kickstart", func(t *testing.T) {
		dataDir, plistDir, exe, stage, port, _ := setupEnv(t)
		foreignDataDir := filepath.Join(t.TempDir(), "foreign-instance")
		fake := newStatefulLaunchdFake(t, dataDir, exe, port, func(_ int, _ string) (string, []map[string]any, bool) {
			return "2.0.0", []map[string]any{{"id": "registry", "state": "READY"}}, false
		})
		// Disk plist points to dataDir, but live loaded launchd job runs SAME exe with foreign --data-dir!
		foreignArgs := []string{exe, "--resident", "--data-dir", foreignDataDir}
		fake.seedJob(launchdDefaultLabel, filepath.Join(plistDir, launchdDefaultLabel+".plist"), exe, foreignArgs, true, 7777, true)
		t.Cleanup(fake.cleanup)
		launchdRunner = fake

		gate, _ := openStartupGate(dataDir, exe)
		defer gate.Close()
		job, receipt := makeJob(t, dataDir, exe, port)

		if err := job.replaceAndRestart(stage, gate, receipt); err == nil {
			t.Fatal("expected foreign live --data-dir to abort launchd replacement")
		}
		if len(fake.events) != 0 {
			t.Fatalf("foreign live instance must never be booted out, bootstrapped, or kickstarted: events=%v", fake.events)
		}
		if bin, _ := os.ReadFile(exe); string(bin) != "old-v1" {
			t.Fatalf("binary must remain untouched when live ownership fails: %q", bin)
		}
	})

	t.Run("6. missing or mismatched core plist aborts without bootout or kickstart", func(t *testing.T) {
		dataDir, plistDir, exe, stage, port, _ := setupEnv(t)
		_ = os.Remove(filepath.Join(plistDir, launchdDefaultLabel+".plist"))
		fake := newStatefulLaunchdFake(t, dataDir, exe, port, func(_ int, _ string) (string, []map[string]any, bool) {
			return "2.0.0", []map[string]any{{"id": "registry", "state": "READY"}}, false
		})
		coreArgs := []string{exe, "--resident", "--data-dir", dataDir}
		fake.seedJob(launchdDefaultLabel, filepath.Join(plistDir, launchdDefaultLabel+".plist"), exe, coreArgs, true, 7777, true)
		t.Cleanup(fake.cleanup)
		launchdRunner = fake

		gate, _ := openStartupGate(dataDir, exe)
		defer gate.Close()
		job, receipt := makeJob(t, dataDir, exe, port)

		if err := job.replaceAndRestart(stage, gate, receipt); err == nil {
			t.Fatal("expected missing core plist to abort launchd replacement")
		}
		if len(fake.events) != 0 {
			t.Fatalf("missing plist must never invoke bootout/bootstrap/kickstart: events=%v", fake.events)
		}
	})

	t.Run("7. unloaded core login item is never re-enabled during update", func(t *testing.T) {
		dataDir, plistDir, exe, stage, port, _ := setupEnv(t)
		fake := newStatefulLaunchdFake(t, dataDir, exe, port, func(_ int, _ string) (string, []map[string]any, bool) {
			return "2.0.0", []map[string]any{{"id": "registry", "state": "READY"}}, false
		})
		coreArgs := []string{exe, "--resident", "--data-dir", dataDir}
		fake.seedJob(launchdDefaultLabel, filepath.Join(plistDir, launchdDefaultLabel+".plist"), exe, coreArgs, false, 0, true)
		t.Cleanup(fake.cleanup)
		launchdRunner = fake

		gate, _ := openStartupGate(dataDir, exe)
		defer gate.Close()
		job, receipt := makeJob(t, dataDir, exe, port)

		if err := job.replaceAndRestart(stage, gate, receipt); err == nil {
			t.Fatal("expected unloaded core login item to abort launchd handover")
		}
		if len(fake.events) != 0 {
			t.Fatalf("unloaded core must never be bootstrapped or kickstarted: events=%v", fake.events)
		}
	})
}

func TestLaunchdTwoHopUpdatePreservesBuildProgressionAndCustomData(t *testing.T) {
	setupFastLaunchdTestTimers(t)
	prevRunner := launchdRunner
	prevPlistPath := launchdPlistPath
	prevTimeout := coreTimeout
	coreTimeout = 5 * time.Second
	t.Cleanup(func() {
		launchdRunner = prevRunner
		launchdPlistPath = prevPlistPath
		coreTimeout = prevTimeout
	})

	root := t.TempDir()
	dataDir := filepath.Join(root, "core")
	plistDir := filepath.Join(root, "LaunchAgents")
	if err := os.MkdirAll(dataDir, 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(plistDir, 0o700); err != nil {
		t.Fatal(err)
	}
	launchdPlistPath = func(label string) (string, error) {
		return filepath.Join(plistDir, label+".plist"), nil
	}

	executable := filepath.Join(dataDir, "resident", "enhanced-kimi")
	writeTestFile(t, executable, "build-A-0.2.34", 0o755)
	writeTestFile(t, filepath.Join(dataDir, "enhancement.db"), "custom-setting=alpha;plugin-enabled=monitor", 0o600)
	corePlist := filepath.Join(plistDir, launchdDefaultLabel+".plist")
	writeTestFile(t, corePlist, renderRealManagedPlist(launchdDefaultLabel, executable, dataDir), 0o600)

	port := reserveFreePort(t)
	fake := newStatefulLaunchdFake(t, dataDir, executable, port, func(_ int, bin string) (string, []map[string]any, bool) {
		switch bin {
		case "build-B-0.2.35":
			return "0.2.35", []map[string]any{{"id": "registry", "state": "READY"}, {"id": "plugins", "state": "READY"}}, false
		case "build-C-0.2.36":
			return "0.2.36", []map[string]any{{"id": "registry", "state": "READY"}, {"id": "plugins", "state": "READY"}}, false
		default:
			return "0.2.34", []map[string]any{{"id": "registry", "state": "READY"}, {"id": "plugins", "state": "READY"}}, false
		}
	})
	coreArgs := []string{executable, "--resident", "--data-dir", dataDir}
	fake.seedJob(launchdDefaultLabel, corePlist, executable, coreArgs, true, 8100, true)
	t.Cleanup(fake.cleanup)
	launchdRunner = fake

	runHop := func(stageName, prevVer, prevBin, nextVer, nextBin string, oldPID int) int {
		stage := filepath.Join(dataDir, "updates", "downloads", stageName)
		writeTestFile(t, filepath.Join(stage, "binary"), nextBin, 0o755)
		prevSum := sha256.Sum256([]byte(prevBin))
		nextSum := sha256.Sum256([]byte(nextBin))
		ticket := strings.Repeat(stageName[:1], 32)
		receipt := updateReceipt{
			UpdateResult: UpdateResult{State: Restarting, PreviousVersion: prevVer, TargetVersion: nextVer},
			Ticket:       ticket,
		}
		if err := receipt.write(dataDir); err != nil {
			t.Fatal(err)
		}
		gate, err := openStartupGate(dataDir, executable)
		if err != nil {
			t.Fatal(err)
		}
		defer gate.Close()
		job := supervisorJob{
			Executable: executable, DataDir: dataDir, OldPID: oldPID, Ticket: ticket,
			PreviousVersion: prevVer, TargetVersion: nextVer,
			PreviousDigest: hex.EncodeToString(prevSum[:]), TargetDigest: hex.EncodeToString(nextSum[:]),
			Restart: RestartState{Port: port}, LaunchdLabel: launchdDefaultLabel,
			ExpectedModules: []string{"registry", "plugins"},
		}
		if err := job.replaceAndRestart(stage, gate, receipt); err != nil {
			t.Fatalf("hop %s->%s failed: %v", prevVer, nextVer, err)
		}
		res := readResult(dataDir)
		if res.State != Updated || res.TargetVersion != nextVer {
			t.Fatalf("hop %s->%s receipt = %+v", prevVer, nextVer, res.UpdateResult)
		}
		if bin, _ := os.ReadFile(executable); string(bin) != nextBin {
			t.Fatalf("hop %s->%s binary = %q, want %q", prevVer, nextVer, bin, nextBin)
		}
		if db, _ := os.ReadFile(filepath.Join(dataDir, "enhancement.db")); string(db) != "custom-setting=alpha;plugin-enabled=monitor" {
			t.Fatalf("hop %s->%s custom data lost: %q", prevVer, nextVer, db)
		}
		fake.mu.Lock()
		pid := fake.activePID
		fake.mu.Unlock()
		return pid
	}

	pidB := runHop("hop1", "0.2.34", "build-A-0.2.34", "0.2.35", "build-B-0.2.35", 8100)
	pidC := runHop("hop2", "0.2.35", "build-B-0.2.35", "0.2.36", "build-C-0.2.36", pidB)
	if pidB <= 0 || pidC <= 0 || pidB == pidC {
		t.Fatalf("expected distinct live PIDs across hops, got B=%d C=%d", pidB, pidC)
	}
}
