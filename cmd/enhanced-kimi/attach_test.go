package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"enhancedkimi/internal/desktop"

	"github.com/gofrs/flock"
)

func agentConfig() desktop.LaunchAgentConfig {
	return desktop.LaunchAgentConfig{
		DataDir:    "/tmp/ekd",
		KimiHome:   "/tmp/kimi-home",
		Profile:    "/tmp/isolated",
		Executable: "/tmp/ekd/enhanced-kimi",
	}
}

// TestValidateAgentArgumentsAcceptsTheRenderedAgent is the anti-drift guard: the
// exact argument list the plist is rendered from must satisfy the same flag set
// the agent runs with.
func TestValidateAgentArgumentsAcceptsTheRenderedAgent(t *testing.T) {
	for name, config := range map[string]desktop.LaunchAgentConfig{
		"isolated profile": agentConfig(),
		"daily instance": func() desktop.LaunchAgentConfig {
			c := agentConfig()
			c.Profile = ""
			c.AllowDailyInstance = true
			return c
		}(),
		"no kimi home": func() desktop.LaunchAgentConfig {
			c := agentConfig()
			c.KimiHome = ""
			return c
		}(),
	} {
		if err := validateAgentArguments(desktop.AttachArguments(config)); err != nil {
			t.Fatalf("%s: rendered agent does not parse: %v", name, err)
		}
		// The plist must render the same arguments the validator accepted.
		plist, err := desktop.LaunchAgentPlist(config)
		if err != nil {
			t.Fatalf("%s: plist failed: %v", name, err)
		}
		if !strings.Contains(plist, filepath.Join(config.DataDir, "runtime.json")) || strings.Contains(plist, "--pairing-token") {
			t.Fatalf("%s: plist does not use the live runtime file", name)
		}
	}
}

func TestValidateAgentArgumentsRejectsAnAgentThatCannotRun(t *testing.T) {
	cases := map[string][]string{
		"missing core url": {"attach", "--data-dir", "/tmp/ekd", "--pairing-token", strings.Repeat("t", 48)},
		"short token":      {"attach", "--data-dir", "/tmp/ekd", "--core-url", "http://127.0.0.1:8321", "--pairing-token", "short"},
		"missing data dir": {"attach", "--core-url", "http://127.0.0.1:8321", "--pairing-token", strings.Repeat("t", 48)},
		"no subcommand":    {"--data-dir", "/tmp/ekd", "--core-url", "http://127.0.0.1:8321", "--pairing-token", strings.Repeat("t", 48)},
		"empty list":       {},
		"unknown flag":     {"attach", "--data-dir", "/tmp/ekd", "--core-url", "http://127.0.0.1:8321", "--pairing-token", strings.Repeat("t", 48), "--nope"},
	}
	for name, args := range cases {
		if err := validateAgentArguments(args); err == nil {
			t.Fatalf("%s: an unusable agent was accepted: %v", name, args)
		}
	}
}

// TestAttachInstallValidatesBeforeWriting proves --install refuses to install a
// definition that would fail on every wake-up, and that nothing is written when
// it does.
func TestAttachInstallValidatesBeforeWriting(t *testing.T) {
	installs := 0
	previous := installLaunchAgent
	installLaunchAgent = func(config desktop.LaunchAgentConfig) (desktop.LaunchAgentState, error) {
		installs++
		return desktop.LaunchAgentState{Enabled: true}, nil
	}
	t.Cleanup(func() { installLaunchAgent = previous })
	err := runAttach([]string{"--install"})
	// data-dir now defaults like `launch` does, so a bare install fails on the
	// missing daily-instance consent (an isolated install needs profile+home).
	if err == nil || !strings.Contains(err.Error(), "--allow-daily-instance") {
		t.Fatalf("failure does not name the missing input: %v", err)
	}
	if installs != 0 {
		t.Fatalf("install wrote an agent before validating its arguments: %d installs", installs)
	}
	if err = runAttach([]string{"--install", "--allow-daily-instance"}); err != nil || installs != 1 {
		t.Fatalf("daily install with default data dir and home failed: installs=%d, error=%v", installs, err)
	}
	installs = 0
	if err = runAttach([]string{"--install", "--data-dir", t.TempDir(), "--host-profile", t.TempDir(), "--kimi-home", t.TempDir()}); err != nil || installs != 1 {
		t.Fatalf("install without fixed credentials failed: installs=%d, error=%v", installs, err)
	}
}

func TestResolveAttachCredentialsPrefersLiveRuntime(t *testing.T) {
	ctx := context.Background()
	staleToken := strings.Repeat("a", 48)
	liveToken := strings.Repeat("b", 48)
	staleURL := "http://127.0.0.1:1"

	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/enhance/v1/health" && r.Header.Get("Authorization") == "Bearer "+liveToken {
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write([]byte(`{"status":"OK"}`))
			return
		}
		w.WriteHeader(http.StatusUnauthorized)
	}))
	defer server.Close()

	dir := t.TempDir()
	if gotURL, gotToken := resolveAttachCredentials(ctx, dir, staleURL, staleToken); gotURL != staleURL || gotToken != staleToken {
		t.Fatalf("missing runtime.json did not fall back: %s %s", gotURL, gotToken)
	}

	writeRuntime := func(rawURL, token, version string) {
		t.Helper()
		payload, err := json.Marshal(map[string]any{
			"url": rawURL, "pairingToken": token, "version": version, "pid": os.Getpid(),
		})
		if err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(dir, "runtime.json"), payload, 0o600); err != nil {
			t.Fatal(err)
		}
	}

	writeRuntime(server.URL, liveToken, "0.2.7")
	if gotURL, gotToken, gotVersion := resolveAttachRuntime(ctx, dir, staleURL, staleToken); gotURL != server.URL || gotToken != liveToken || gotVersion != "0.2.7" {
		t.Fatalf("live runtime.json was not preferred: got (%s, %s, %s), want (%s, %s, 0.2.7)", gotURL, gotToken, gotVersion, server.URL, liveToken)
	}

	writeRuntime("https://remote.example", liveToken, "0.2.7")
	if gotURL, gotToken := resolveAttachCredentials(ctx, dir, staleURL, staleToken); gotURL != staleURL || gotToken != staleToken {
		t.Fatalf("non-loopback runtime.json was accepted: %s", gotURL)
	}

	writeRuntime(server.URL, strings.Repeat("x", 48), "0.2.7")
	if gotURL, gotToken := resolveAttachCredentials(ctx, dir, staleURL, staleToken); gotURL != staleURL || gotToken != staleToken {
		t.Fatalf("unauthorized runtime.json did not fall back: %s", gotURL)
	}
}

func TestResolveAttachRuntimeAlwaysProbesHealthEvenWhenFallbackMatches(t *testing.T) {
	ctx := context.Background()
	token := strings.Repeat("z", 48)

	var healthHits atomic.Int64
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/enhance/v1/health" && r.Header.Get("Authorization") == "Bearer "+token {
			healthHits.Add(1)
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write([]byte(`{"status":"OK"}`))
			return
		}
		w.WriteHeader(http.StatusUnauthorized)
	}))
	dir := t.TempDir()
	payload, err := json.Marshal(map[string]any{
		"url":          srv.URL,
		"pairingToken": token,
		"version":      "0.2.10",
		"pid":          os.Getpid(),
	})
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "runtime.json"), payload, 0o600); err != nil {
		t.Fatal(err)
	}

	// Even when CLI fallback matches runtime.json exactly, /enhance/v1/health must be probed.
	gotURL, gotToken, gotVersion := resolveAttachRuntime(ctx, dir, srv.URL, token)
	if gotURL != srv.URL || gotToken != token || gotVersion != "0.2.10" {
		t.Fatalf("live matching runtime.json failed: got (%s, %s, %s)", gotURL, gotToken, gotVersion)
	}
	if healthHits.Load() != 1 {
		t.Fatalf("resolveAttachRuntime skipped /enhance/v1/health probe when fallback matched: hits=%d", healthHits.Load())
	}

	// Once the core exits (server closed) leaving stale runtime.json on disk, matching CLI flags must NOT adopt it.
	srv.Close()
	gotURL, gotToken, gotVersion = resolveAttachRuntime(ctx, dir, srv.URL, token)
	if gotURL != srv.URL || gotToken != token || gotVersion != "" {
		t.Fatalf("dead core stale runtime.json was wrongly adopted: got (%s, %s, %q)", gotURL, gotToken, gotVersion)
	}
}

func TestResolveAttachRuntimeRejectsInvalidHealthProtocol(t *testing.T) {
	ctx := context.Background()
	token := strings.Repeat("h", 48)
	staleURL, staleToken := "http://127.0.0.1:1", strings.Repeat("s", 48)

	for name, body := range map[string]string{
		"empty":         "",
		"html":          `<html><body>OK</body></html>`,
		"missing":       `{"version":"0.2.7"}`,
		"error status":  `{"status":"ERROR"}`,
		"trailing text": `{"status":"OK"} trailing`,
	} {
		t.Run(name, func(t *testing.T) {
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				w.WriteHeader(http.StatusOK)
				_, _ = w.Write([]byte(body))
			}))
			t.Cleanup(server.Close)
			dir := t.TempDir()
			payload, _ := json.Marshal(map[string]any{
				"url": server.URL, "pairingToken": token, "version": "0.2.7", "pid": os.Getpid(),
			})
			if err := os.WriteFile(filepath.Join(dir, "runtime.json"), payload, 0o600); err != nil {
				t.Fatal(err)
			}
			gotURL, gotToken, gotVersion := resolveAttachRuntime(ctx, dir, staleURL, staleToken)
			if gotURL != staleURL || gotToken != staleToken || gotVersion != "" {
				t.Fatalf("invalid health %q was adopted: (%s, %s, %q)", body, gotURL, gotToken, gotVersion)
			}
		})
	}
}

func TestResolveAttachRuntimeValidatesPIDAndPortBeforeCredentials(t *testing.T) {
	ctx := context.Background()
	token := strings.Repeat("p", 48)
	staleURL, staleToken := "http://127.0.0.1:1", strings.Repeat("s", 48)

	t.Run("missing zero and negative pid", func(t *testing.T) {
		var hits atomic.Int64
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			hits.Add(1)
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"status":"OK"}`))
		}))
		t.Cleanup(server.Close)

		for name, pid := range map[string]any{"missing": nil, "zero": 0, "negative": -1} {
			t.Run(name, func(t *testing.T) {
				dir := t.TempDir()
				payload := map[string]any{"url": server.URL, "pairingToken": token, "version": "0.2.7"}
				if pid != nil {
					payload["pid"] = pid
				}
				raw, _ := json.Marshal(payload)
				if err := os.WriteFile(filepath.Join(dir, "runtime.json"), raw, 0o600); err != nil {
					t.Fatal(err)
				}
				gotURL, gotToken, gotVersion := resolveAttachRuntime(ctx, dir, staleURL, staleToken)
				if gotURL != staleURL || gotToken != staleToken || gotVersion != "" {
					t.Fatalf("invalid PID %v was adopted: (%s, %s, %q)", pid, gotURL, gotToken, gotVersion)
				}
			})
		}
		if hits.Load() != 0 {
			t.Fatalf("invalid PID sent %d health request(s) with credentials", hits.Load())
		}
	})

	t.Run("dead pid", func(t *testing.T) {
		var hits atomic.Int64
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			hits.Add(1)
			_, _ = w.Write([]byte(`{"status":"OK"}`))
		}))
		t.Cleanup(server.Close)
		if runtime.GOOS != "windows" {
			t.Skip("native PID checks are specific to Windows attach")
		}
		const deadPID = 2147483647
		dir := t.TempDir()
		raw, _ := json.Marshal(map[string]any{
			"url": server.URL, "pairingToken": token, "version": "0.2.7", "pid": deadPID,
		})
		if err := os.WriteFile(filepath.Join(dir, "runtime.json"), raw, 0o600); err != nil {
			t.Fatal(err)
		}
		gotURL, gotToken, gotVersion := resolveAttachRuntime(ctx, dir, staleURL, staleToken)
		if gotURL != staleURL || gotToken != staleToken || gotVersion != "" {
			t.Fatalf("dead PID was adopted: (%s, %s, %q)", gotURL, gotToken, gotVersion)
		}
		if hits.Load() != 0 {
			t.Fatalf("dead PID sent %d health request(s) with credentials", hits.Load())
		}
	})

	t.Run("foreign port owner", func(t *testing.T) {
		if runtime.GOOS != "windows" {
			t.Skip("native port owner checks are specific to Windows attach")
		}
		var hits atomic.Int64
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			hits.Add(1)
			_, _ = w.Write([]byte(`{"status":"OK"}`))
		}))
		t.Cleanup(server.Close)

		dir := t.TempDir()
		raw, _ := json.Marshal(map[string]any{
			"url": server.URL, "pairingToken": token, "version": "0.2.7", "pid": os.Getppid(),
		})
		if err := os.WriteFile(filepath.Join(dir, "runtime.json"), raw, 0o600); err != nil {
			t.Fatal(err)
		}
		gotURL, gotToken, gotVersion := resolveAttachRuntime(ctx, dir, staleURL, staleToken)
		if gotURL != staleURL || gotToken != staleToken || gotVersion != "" {
			t.Fatalf("foreign port owner was adopted: (%s, %s, %q)", gotURL, gotToken, gotVersion)
		}
		if hits.Load() != 0 {
			t.Fatalf("foreign port owner received %d health request(s)", hits.Load())
		}
	})

	t.Run("redirect is not followed", func(t *testing.T) {
		var targetHits atomic.Int64
		target := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			targetHits.Add(1)
			_, _ = w.Write([]byte(`{"status":"OK"}`))
		}))
		t.Cleanup(target.Close)
		redirector := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			http.Redirect(w, r, target.URL+"/enhance/v1/health", http.StatusTemporaryRedirect)
		}))
		t.Cleanup(redirector.Close)

		dir := t.TempDir()
		raw, _ := json.Marshal(map[string]any{
			"url": redirector.URL, "pairingToken": token, "version": "0.2.7", "pid": os.Getpid(),
		})
		if err := os.WriteFile(filepath.Join(dir, "runtime.json"), raw, 0o600); err != nil {
			t.Fatal(err)
		}
		gotURL, gotToken, gotVersion := resolveAttachRuntime(ctx, dir, staleURL, staleToken)
		if gotURL != staleURL || gotToken != staleToken || gotVersion != "" {
			t.Fatalf("redirected health response was adopted: (%s, %s, %q)", gotURL, gotToken, gotVersion)
		}
		if targetHits.Load() != 0 {
			t.Fatalf("redirect target received %d request(s)", targetHits.Load())
		}
	})
}

func TestRunAttachPersistFailedDoesNotReRecordOutOfLock(t *testing.T) {
	dir := t.TempDir()
	token := strings.Repeat("p", 48)
	initialRaw, err := json.Marshal(map[string]any{
		"status":    "installed",
		"hostPid":   9001,
		"attachKey": "untouched-state",
	})
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "attach-state.json"), initialRaw, 0o600); err != nil {
		t.Fatal(err)
	}

	prevAttach := attachOnce
	prevStdout := attachStdout
	attachStdout = io.Discard
	attachOnce = func(_ context.Context, _ desktop.AttachOptions) (*desktop.AttachResult, error) {
		return nil, desktop.MarkAttachPersistFailed(errors.New("写入接入状态文件失败：rename blocked"))
	}
	t.Cleanup(func() {
		attachOnce = prevAttach
		attachStdout = prevStdout
	})

	err = runAttach([]string{"--data-dir", dir, "--core-url", "http://127.0.0.1:8321", "--pairing-token", token})
	if err == nil || !desktop.IsAttachPersistFailed(err) {
		t.Fatalf("expected persist-failed error from runAttach, got: %v", err)
	}
	if desktop.IsAttachStateRecorded(err) {
		t.Fatalf("persist-failed error must not be marked stateRecorded: %v", err)
	}
	state := desktop.ReadAttachState(dir)
	if state["status"] != "installed" || state["attachKey"] != "untouched-state" {
		t.Fatalf("runAttach performed out-of-lock RecordAttach despite persist-failed marker: %+v", state)
	}
}

// A recorded, successful attach is replayed with the exact consent it was
// recorded with. A Windows launcher lease must not widen that consent.
func TestRestartStateReplaysRecordedAttach(t *testing.T) {
	dir := t.TempDir()
	payload, err := json.Marshal(map[string]any{"status": "installed", "daily": false})
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "attach-state.json"), payload, 0o600); err != nil {
		t.Fatal(err)
	}
	state := restartStateForCore(dir, 41234, "", false)
	if state.Port != 41234 || !state.Reattach || state.ReattachDaily {
		t.Fatalf("recorded attach was not replayed: %+v", state)
	}
	payload, err = json.Marshal(map[string]any{"status": "installed", "daily": true})
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "attach-state.json"), payload, 0o600); err != nil {
		t.Fatal(err)
	}
	state = restartStateForCore(dir, 41234, "", false)
	if !state.Reattach || !state.ReattachDaily {
		t.Fatalf("daily consent recorded by the user was dropped: %+v", state)
	}
}

// A failed reattach has to be visible: the old installed record would otherwise
// keep claiming the interface is attached after a restart.
func TestRestartStateIgnoresFailedAttachRecord(t *testing.T) {
	dir := t.TempDir()
	payload, err := json.Marshal(map[string]any{"status": "error", "error": "宿主已退出", "daily": true})
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "attach-state.json"), payload, 0o600); err != nil {
		t.Fatal(err)
	}
	if state := restartStateForCore(dir, 41000, "", false); state.Reattach || state.ReattachDaily {
		t.Fatalf("a failed attach record asked for a reattach: %+v", state)
	}
}

func TestRestartStateIgnoresExpiredWindowsLease(t *testing.T) {
	dir := t.TempDir()
	if state := restartStateForCore(dir, 41000, "", true); state.Reattach || state.ReattachDaily {
		t.Fatalf("a missing lease asked for a reattach: %+v", state)
	}
}

func TestRunAttachDefaultsSkipCurrentAndEchoesStateWhenSkipped(t *testing.T) {
	dir := t.TempDir()
	token := strings.Repeat("c", 48)
	existingPayload := map[string]any{
		"status":      "installed",
		"hostPid":     float64(9001),
		"appVersion":  "1.4.3",
		"attachKey":   "stable-key",
		"hostStarted": "Thu Nov 26 10:00:00 2026",
	}
	rawState, err := json.Marshal(existingPayload)
	if err != nil {
		t.Fatal(err)
	}
	statePath := filepath.Join(dir, "attach-state.json")
	if err := os.WriteFile(statePath, rawState, 0o600); err != nil {
		t.Fatal(err)
	}

	var gotOpts []desktop.AttachOptions
	prevAttach := attachOnce
	prevStdout := attachStdout
	attachOnce = func(_ context.Context, opts desktop.AttachOptions) (*desktop.AttachResult, error) {
		gotOpts = append(gotOpts, opts)
		if opts.SkipCurrent {
			return nil, nil
		}
		return &desktop.AttachResult{Status: "installed", HostPID: 9001, AppVersion: "1.4.3"}, nil
	}
	t.Cleanup(func() {
		attachOnce = prevAttach
		attachStdout = prevStdout
	})

	// Foreground without --force: SkipCurrent=true, outputs existing state JSON, does not overwrite file.
	var fgOut bytes.Buffer
	attachStdout = &fgOut
	if err := runAttach([]string{"--data-dir", dir, "--core-url", "http://127.0.0.1:8321", "--pairing-token", token}); err != nil {
		t.Fatalf("foreground skipped attach: %v", err)
	}
	if len(gotOpts) != 1 || !gotOpts[0].SkipCurrent {
		t.Fatalf("foreground attach did not default SkipCurrent=true: %+v", gotOpts)
	}
	var decoded map[string]any
	if err := json.Unmarshal(fgOut.Bytes(), &decoded); err != nil {
		t.Fatalf("foreground skipped stdout not valid JSON (%q): %v", fgOut.String(), err)
	}
	if decoded["status"] != "installed" || decoded["attachKey"] != "stable-key" {
		t.Fatalf("foreground skipped stdout = %+v", decoded)
	}
	afterSkip, err := os.ReadFile(statePath)
	if err != nil || string(afterSkip) != string(rawState) {
		t.Fatalf("attach-state.json changed on skip: got %q, want %q", afterSkip, rawState)
	}

	// Background without --force: SkipCurrent=true, silent stdout.
	var bgOut bytes.Buffer
	attachStdout = &bgOut
	if err := runAttach([]string{"--background", "--data-dir", dir, "--core-url", "http://127.0.0.1:8321", "--pairing-token", token}); err != nil {
		t.Fatalf("background skipped attach: %v", err)
	}
	if len(gotOpts) != 2 || !gotOpts[1].SkipCurrent {
		t.Fatalf("background attach did not set SkipCurrent=true: %+v", gotOpts)
	}
	if bgOut.Len() != 0 {
		t.Fatalf("background skipped attach wrote to stdout: %q", bgOut.String())
	}

	// Explicit --force: SkipCurrent=false, performs fresh attach.
	var forceOut bytes.Buffer
	attachStdout = &forceOut
	if err := runAttach([]string{"--force", "--data-dir", dir, "--core-url", "http://127.0.0.1:8321", "--pairing-token", token}); err != nil {
		t.Fatalf("forced attach: %v", err)
	}
	if len(gotOpts) != 3 || gotOpts[2].SkipCurrent {
		t.Fatalf("--force did not set SkipCurrent=false: %+v", gotOpts)
	}
	decoded = nil
	if err := json.Unmarshal(forceOut.Bytes(), &decoded); err != nil || decoded["status"] != "installed" {
		t.Fatalf("forced attach stdout = %q, err=%v", forceOut.String(), err)
	}
}

func TestRunAttachForceBridgeTornDownUpdatesErrorAndNextAttachReinjects(t *testing.T) {
	dir := t.TempDir()
	token := strings.Repeat("d", 48)
	selfPID := os.Getpid()
	hostStarted := "Thu Nov 26 10:00:00 2026"
	canVerifyLiveProcess := false
	if runtime.GOOS == "darwin" {
		if info, err := desktop.ProcessIdentity(context.Background(), selfPID); err == nil && info.Started != "" {
			hostStarted = info.Started
			canVerifyLiveProcess = true
		}
	}
	runtimeRaw, err := json.Marshal(map[string]any{"pid": selfPID})
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "runtime.json"), runtimeRaw, 0o600); err != nil {
		t.Fatal(err)
	}
	initialState := map[string]any{
		"status":      "installed",
		"corePid":     selfPID,
		"hostPid":     selfPID,
		"hostStarted": hostStarted,
		"appVersion":  "1.4.2",
		"attachKey":   "stable-key",
	}
	rawInitial, err := json.Marshal(initialState)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "attach-state.json"), rawInitial, 0o600); err != nil {
		t.Fatal(err)
	}

	prevAttach := attachOnce
	prevStdout := attachStdout
	t.Cleanup(func() {
		attachOnce = prevAttach
		attachStdout = prevStdout
	})

	// 1. Pre-touch lock/precheck error (not marked torn-down) preserves healthy installed state.
	attachOnce = func(_ context.Context, _ desktop.AttachOptions) (*desktop.AttachResult, error) {
		return nil, errors.New("等待其他 KimiCode+ 接入流程完成超时")
	}
	var out bytes.Buffer
	attachStdout = &out
	if err := runAttach([]string{"--force", "--data-dir", dir, "--core-url", "http://127.0.0.1:8321", "--pairing-token", token}); err == nil {
		t.Fatal("expected precheck error from --force attach")
	}
	if canVerifyLiveProcess {
		state := desktop.ReadAttachState(dir)
		if state["status"] != "installed" || state["attachKey"] != "stable-key" {
			t.Fatalf("pre-touch failure overwrote healthy installed state: %+v", state)
		}
	}

	// 2. --force fails after tearing down the old bridge: attach-state.json must become error and drop attachKey.
	attachOnce = func(_ context.Context, opts desktop.AttachOptions) (*desktop.AttachResult, error) {
		if opts.SkipCurrent {
			t.Fatal("--force unexpectedly set SkipCurrent=true")
		}
		return nil, desktop.MarkBridgeTornDown(errors.New("宿主没有确认正式 RPC 已挂载"))
	}
	if err := runAttach([]string{"--force", "--data-dir", dir, "--core-url", "http://127.0.0.1:8321", "--pairing-token", token}); err == nil {
		t.Fatal("expected torn-down error from --force attach")
	}
	state := desktop.ReadAttachState(dir)
	if state["status"] != "error" || state["attachKey"] != nil {
		t.Fatalf("--force teardown failure did not update attach-state.json to error: %+v", state)
	}

	// 3. Subsequent ordinary attach (SkipCurrent=true) must not skip because attach-state.json is now error.
	reinjected := 0
	attachOnce = func(_ context.Context, opts desktop.AttachOptions) (*desktop.AttachResult, error) {
		if !opts.SkipCurrent {
			t.Fatal("ordinary attach did not set SkipCurrent=true")
		}
		if existing := desktop.ReadAttachState(opts.DataDir); existing["status"] == "installed" && existing["attachKey"] == "stable-key" {
			return nil, nil
		}
		reinjected++
		return &desktop.AttachResult{Status: "installed", HostPID: selfPID, AppVersion: "1.4.2"}, nil
	}
	out.Reset()
	if err := runAttach([]string{"--data-dir", dir, "--core-url", "http://127.0.0.1:8321", "--pairing-token", token}); err != nil {
		t.Fatalf("ordinary recovery attach failed: %v", err)
	}
	if reinjected != 1 {
		t.Fatalf("ordinary attach after torn-down failure skipped reinjection: reinjected=%d", reinjected)
	}
	state = desktop.ReadAttachState(dir)
	if state["status"] != "installed" {
		t.Fatalf("ordinary recovery attach did not restore installed state: %+v", state)
	}
}

func TestRunAttachInterleavingNeverOverwritesOutOfLock(t *testing.T) {
	token := strings.Repeat("e", 48)
	selfPID := os.Getpid()

	t.Run("A torn-down error in lock then B installed in lock: A return must not overwrite B", func(t *testing.T) {
		dir := t.TempDir()
		runtimeRaw, err := json.Marshal(map[string]any{"pid": selfPID})
		if err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(dir, "runtime.json"), runtimeRaw, 0o600); err != nil {
			t.Fatal(err)
		}

		aCommitted := make(chan struct{})
		bCommitted := make(chan struct{})
		prevAttach := attachOnce
		prevStdout := attachStdout
		attachStdout = io.Discard
		attachOnce = func(_ context.Context, opts desktop.AttachOptions) (*desktop.AttachResult, error) {
			if !opts.SkipCurrent {
				// Process A (--force): records torn-down error inside lock, releases lock, then pauses before returning to CLI.
				errA := desktop.MarkBridgeTornDown(errors.New("A tore down old bridge"))
				if recErr := desktop.RecordAttach(opts.DataDir, errA); recErr != nil {
					return nil, recErr
				}
				recordedErrA := desktop.MarkAttachStateRecorded(errA)
				close(aCommitted)
				<-bCommitted
				return nil, recordedErrA
			}
			// Process B: waits for A to commit & release lock, then records installed inside lock.
			<-aCommitted
			resB := &desktop.AttachResult{Status: "installed", HostPID: selfPID, AppVersion: "1.4.2", Transport: "main-loopback-rpc"}
			if recErr := desktop.RecordAttach(opts.DataDir, resB); recErr != nil {
				return nil, recErr
			}
			desktop.MarkAttachStateRecordedResult(resB)
			close(bCommitted)
			return resB, nil
		}
		t.Cleanup(func() {
			attachOnce = prevAttach
			attachStdout = prevStdout
		})

		errChA := make(chan error, 1)
		errChB := make(chan error, 1)
		go func() {
			errChA <- runAttach([]string{"--force", "--data-dir", dir, "--core-url", "http://127.0.0.1:8321", "--pairing-token", token})
		}()
		go func() {
			errChB <- runAttach([]string{"--data-dir", dir, "--core-url", "http://127.0.0.1:8321", "--pairing-token", token})
		}()

		errA := <-errChA
		errB := <-errChB
		if errA == nil || !desktop.IsBridgeTornDown(errA) {
			t.Fatalf("expected torn-down error from A, got: %v", errA)
		}
		if errB != nil {
			t.Fatalf("expected B to succeed, got: %v", errB)
		}
		state := desktop.ReadAttachState(dir)
		if state["status"] != "installed" || state["hostPid"] != float64(selfPID) {
			t.Fatalf("A returning to CLI overwrote B's installed state: %+v", state)
		}
	})

	t.Run("B installed in lock then A torn-down error in lock: B return must not restore installed", func(t *testing.T) {
		dir := t.TempDir()
		runtimeRaw, err := json.Marshal(map[string]any{"pid": selfPID})
		if err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(dir, "runtime.json"), runtimeRaw, 0o600); err != nil {
			t.Fatal(err)
		}

		bCommitted := make(chan struct{})
		aCommitted := make(chan struct{})
		prevAttach := attachOnce
		prevStdout := attachStdout
		attachStdout = io.Discard
		attachOnce = func(_ context.Context, opts desktop.AttachOptions) (*desktop.AttachResult, error) {
			if opts.SkipCurrent {
				// Process B: records installed inside lock, releases lock, then pauses before returning to CLI.
				resB := &desktop.AttachResult{Status: "installed", HostPID: selfPID, AppVersion: "1.4.2", Transport: "main-loopback-rpc"}
				if recErr := desktop.RecordAttach(opts.DataDir, resB); recErr != nil {
					return nil, recErr
				}
				desktop.MarkAttachStateRecordedResult(resB)
				close(bCommitted)
				<-aCommitted
				return resB, nil
			}
			// Process A (--force): waits for B to commit & release lock, then tears down and records error inside lock.
			<-bCommitted
			errA := desktop.MarkBridgeTornDown(errors.New("A force teardown failed"))
			if recErr := desktop.RecordAttach(opts.DataDir, errA); recErr != nil {
				return nil, recErr
			}
			recordedErrA := desktop.MarkAttachStateRecorded(errA)
			close(aCommitted)
			return nil, recordedErrA
		}
		t.Cleanup(func() {
			attachOnce = prevAttach
			attachStdout = prevStdout
		})

		errChB := make(chan error, 1)
		errChA := make(chan error, 1)
		go func() {
			errChB <- runAttach([]string{"--data-dir", dir, "--core-url", "http://127.0.0.1:8321", "--pairing-token", token})
		}()
		go func() {
			errChA <- runAttach([]string{"--force", "--data-dir", dir, "--core-url", "http://127.0.0.1:8321", "--pairing-token", token})
		}()

		errB := <-errChB
		errA := <-errChA
		if errB != nil {
			t.Fatalf("expected B to succeed, got: %v", errB)
		}
		if errA == nil || !desktop.IsBridgeTornDown(errA) {
			t.Fatalf("expected torn-down error from A, got: %v", errA)
		}
		state := desktop.ReadAttachState(dir)
		if state["status"] != "error" || state["attachKey"] != nil {
			t.Fatalf("B returning to CLI overwrote A's error state back to installed: %+v", state)
		}
	})
}

func TestRunAttachReusesFirstHealthProbeAndThrottlesBackground(t *testing.T) {
	t.Run("passes VerifiedCorePID from resolveAttachRuntime into attachOnce", func(t *testing.T) {
		dir := t.TempDir()
		token := strings.Repeat("r", 48)
		var healthHits atomic.Int64
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.URL.Path == "/enhance/v1/health" && r.Header.Get("Authorization") == "Bearer "+token {
				healthHits.Add(1)
				w.Header().Set("Content-Type", "application/json")
				_, _ = w.Write([]byte(`{"status":"OK"}`))
				return
			}
			w.WriteHeader(http.StatusUnauthorized)
		}))
		defer srv.Close()

		raw, _ := json.Marshal(map[string]any{
			"url": srv.URL, "pairingToken": token, "version": "0.2.34", "pid": os.Getpid(),
		})
		if err := os.WriteFile(filepath.Join(dir, "runtime.json"), raw, 0o600); err != nil {
			t.Fatal(err)
		}

		var gotOpts desktop.AttachOptions
		prevAttach, prevStdout := attachOnce, attachStdout
		attachStdout = io.Discard
		attachOnce = func(_ context.Context, opts desktop.AttachOptions) (*desktop.AttachResult, error) {
			gotOpts = opts
			return nil, nil
		}
		t.Cleanup(func() {
			attachOnce = prevAttach
			attachStdout = prevStdout
		})

		if err := runAttach([]string{"--data-dir", dir}); err != nil {
			t.Fatalf("runAttach failed: %v", err)
		}
		if healthHits.Load() != 1 {
			t.Fatalf("expected exactly 1 health probe, got %d", healthHits.Load())
		}
		if gotOpts.VerifiedCorePID != os.Getpid() || gotOpts.VerifiedCoreAt.IsZero() {
			t.Fatalf("attachOnce did not receive verified core context: %+v", gotOpts)
		}
	})

	t.Run("background throttle skips unchanged files, bypasses on mtime change, backs off on error, never throttles force", func(t *testing.T) {
		dir := t.TempDir()
		kimiHome := t.TempDir()
		token := strings.Repeat("b", 48)
		var healthHits atomic.Int64
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			healthHits.Add(1)
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"status":"OK"}`))
		}))
		defer srv.Close()

		runtimePath := filepath.Join(dir, "runtime.json")
		serverTokenPath := filepath.Join(kimiHome, "server.token")
		writeRT := func() {
			raw, _ := json.Marshal(map[string]any{
				"url": srv.URL, "pairingToken": token, "version": "0.2.34", "pid": os.Getpid(),
			})
			if err := os.WriteFile(runtimePath, raw, 0o600); err != nil {
				t.Fatal(err)
			}
		}
		writeRT()
		if err := os.WriteFile(serverTokenPath, []byte("tok1"), 0o600); err != nil {
			t.Fatal(err)
		}
		if err := desktop.RecordAttach(dir, &desktop.AttachResult{Status: "installed", HostPID: 1234}); err != nil {
			t.Fatal(err)
		}

		now := time.Date(2026, 12, 25, 10, 0, 0, 0, time.UTC)
		prevNow, prevAttach, prevStdout := attachNow, attachOnce, attachStdout
		attachNow = func() time.Time { return now }
		attachStdout = io.Discard
		var attachCalls int
		var nextErr error
		attachOnce = func(_ context.Context, opts desktop.AttachOptions) (*desktop.AttachResult, error) {
			attachCalls++
			if nextErr != nil {
				return nil, nextErr
			}
			return nil, nil
		}
		t.Cleanup(func() {
			attachNow = prevNow
			attachOnce = prevAttach
			attachStdout = prevStdout
		})

		args := []string{"--background", "--data-dir", dir, "--kimi-home", kimiHome}
		// 1. First background run executes normally.
		if err := runAttach(args); err != nil {
			t.Fatalf("first bg run: %v", err)
		}
		if attachCalls != 1 || healthHits.Load() != 1 {
			t.Fatalf("after first run: attachCalls=%d healthHits=%d", attachCalls, healthHits.Load())
		}

		// 2. 15s later with unchanged mtimes -> throttled in O(1), 0 health probes, 0 attachOnce calls.
		now = now.Add(15 * time.Second)
		if err := runAttach(args); err != nil {
			t.Fatalf("throttled bg run: %v", err)
		}
		if attachCalls != 1 || healthHits.Load() != 1 {
			t.Fatalf("15s bg run was not throttled: attachCalls=%d healthHits=%d", attachCalls, healthHits.Load())
		}

		// 3. runtime.json mtime changes -> bypasses throttle immediately.
		future := now.Add(2 * time.Second)
		if err := os.Chtimes(runtimePath, future, future); err != nil {
			t.Fatal(err)
		}
		if err := runAttach(args); err != nil {
			t.Fatalf("runtime mtime change bg run: %v", err)
		}
		if attachCalls != 2 {
			t.Fatalf("runtime.json mtime change did not bypass throttle: attachCalls=%d", attachCalls)
		}

		// 4. server.token mtime changes (official client launch) -> bypasses throttle immediately.
		future2 := future.Add(2 * time.Second)
		if err := os.Chtimes(serverTokenPath, future2, future2); err != nil {
			t.Fatal(err)
		}
		if err := runAttach(args); err != nil {
			t.Fatalf("server.token mtime change bg run: %v", err)
		}
		if attachCalls != 3 {
			t.Fatalf("server.token mtime change did not bypass throttle: attachCalls=%d", attachCalls)
		}

		// 5. After healthy window expires and attach fails -> backoff skips within 30s.
		now = now.Add(50 * time.Second)
		nextErr = errors.New("transient host failure")
		if err := runAttach(args); err == nil {
			t.Fatal("expected error from failing bg attach")
		}
		if attachCalls != 4 {
			t.Fatalf("expected 4th attach call, got %d", attachCalls)
		}
		now = now.Add(15 * time.Second)
		if err := runAttach(args); err != nil {
			t.Fatalf("backoff bg run should return nil silently, got %v", err)
		}
		if attachCalls != 4 {
			t.Fatalf("backoff did not skip 15s after failure: attachCalls=%d", attachCalls)
		}

		// 6. --force and foreground are NEVER throttled even during backoff.
		nextErr = nil
		if err := runAttach([]string{"--force", "--data-dir", dir, "--kimi-home", kimiHome}); err != nil {
			t.Fatalf("forced attach during backoff failed: %v", err)
		}
		if attachCalls != 5 {
			t.Fatalf("--force was wrongly throttled: attachCalls=%d", attachCalls)
		}
		if err := runAttach([]string{"--data-dir", dir, "--kimi-home", kimiHome}); err != nil {
			t.Fatalf("foreground attach during backoff failed: %v", err)
		}
		if attachCalls != 6 {
			t.Fatalf("foreground attach was wrongly throttled: attachCalls=%d", attachCalls)
		}

		// 7. P2-03: Corrupt far-future NextAllowedUnixNano and negative ConsecutiveFailures must not lock out or panic.
		corruptRaw, _ := json.Marshal(bgAttachThrottleState{
			CheckedAtUnixNano:    now.UnixNano(),
			NextAllowedUnixNano:  now.Add(2 * time.Hour).UnixNano(),
			ConsecutiveFailures:  -5,
			Outcome:              bgOutcomeError,
			RuntimeMtimeUnixNano: statMtimeUnixNano(runtimePath),
			AttachStateMtimeNano: statMtimeUnixNano(filepath.Join(dir, "attach-state.json")),
			ServerTokenMtimeNano: statMtimeUnixNano(serverTokenPath),
		})
		if err := os.WriteFile(filepath.Join(dir, bgAttachThrottleFile), corruptRaw, 0o600); err != nil {
			t.Fatal(err)
		}
		if err := runAttach(args); err != nil {
			t.Fatalf("corrupt far-future bg state failed: %v", err)
		}
		if attachCalls != 7 {
			t.Fatalf("corrupt far-future NextAllowedUnixNano wrongly locked out background attach: attachCalls=%d", attachCalls)
		}

		// 8. P2-03: In-flight runtime.json mtime change during attachOnce must NOT stamp the new mtime as processed.
		now = now.Add(50 * time.Second)
		attachOnce = func(_ context.Context, opts desktop.AttachOptions) (*desktop.AttachResult, error) {
			attachCalls++
			if attachCalls == 8 {
				newer := now.Add(3 * time.Second)
				if err := os.Chtimes(runtimePath, newer, newer); err != nil {
					t.Errorf("chtimes during attachOnce failed: %v", err)
				}
			}
			return nil, nil
		}
		if err := runAttach(args); err != nil {
			t.Fatalf("in-flight mtime run failed: %v", err)
		}
		if attachCalls != 8 {
			t.Fatalf("expected 8th attach call, got %d", attachCalls)
		}
		// Immediately rerun 1s later: must NOT be throttled because runtime.json changed mid-flight.
		now = now.Add(1 * time.Second)
		if err := runAttach(args); err != nil {
			t.Fatalf("post-inflight-change run failed: %v", err)
		}
		if attachCalls != 9 {
			t.Fatalf("in-flight runtime.json update was wrongly suppressed by throttle: attachCalls=%d", attachCalls)
		}
	})

	t.Run("R2-P2-04: concurrent background attach workers deduplicate via atomic in-flight reservation", func(t *testing.T) {
		dir := t.TempDir()
		kimiHome := t.TempDir()
		token := strings.Repeat("q", 48)
		var healthHits atomic.Int64
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			healthHits.Add(1)
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"status":"OK"}`))
		}))
		defer srv.Close()

		raw, _ := json.Marshal(map[string]any{
			"url": srv.URL, "pairingToken": token, "version": "0.2.34", "pid": os.Getpid(),
		})
		if err := os.WriteFile(filepath.Join(dir, "runtime.json"), raw, 0o600); err != nil {
			t.Fatal(err)
		}

		entered := make(chan struct{})
		release := make(chan struct{})
		var attachCalls atomic.Int64
		prevAttach, prevStdout := attachOnce, attachStdout
		attachStdout = io.Discard
		attachOnce = func(_ context.Context, _ desktop.AttachOptions) (*desktop.AttachResult, error) {
			if attachCalls.Add(1) == 1 {
				close(entered)
				<-release
			}
			return nil, nil
		}
		t.Cleanup(func() {
			attachOnce = prevAttach
			attachStdout = prevStdout
		})

		args := []string{"--background", "--data-dir", dir, "--kimi-home", kimiHome}
		errCh1 := make(chan error, 1)
		go func() { errCh1 <- runAttach(args) }()
		<-entered

		// Second concurrent background worker arrives while worker 1 is in-flight:
		// must silently skip with 0 health probes and 0 attachOnce calls!
		if err := runAttach(args); err != nil {
			t.Fatalf("second concurrent bg worker failed: %v", err)
		}
		close(release)
		if err := <-errCh1; err != nil {
			t.Fatalf("first bg worker failed: %v", err)
		}
		if attachCalls.Load() != 1 || healthHits.Load() != 1 {
			t.Fatalf("concurrent bg workers did not deduplicate: attachCalls=%d healthHits=%d", attachCalls.Load(), healthHits.Load())
		}
	})

	t.Run("R2-P1-04: background deferred skip performs one bounded in-process retry", func(t *testing.T) {
		dir := t.TempDir()
		kimiHome := t.TempDir()
		token := strings.Repeat("s", 48)
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"status":"OK"}`))
		}))
		defer srv.Close()

		raw, _ := json.Marshal(map[string]any{
			"url": srv.URL, "pairingToken": token, "version": "0.2.34", "pid": os.Getpid(),
		})
		if err := os.WriteFile(filepath.Join(dir, "runtime.json"), raw, 0o600); err != nil {
			t.Fatal(err)
		}

		prevRetryWait := bgDeferredRetryWait
		bgDeferredRetryWait = 15 * time.Millisecond
		prevAttach, prevStdout := attachOnce, attachStdout
		attachStdout = io.Discard
		var calls atomic.Int64
		attachOnce = func(_ context.Context, _ desktop.AttachOptions) (*desktop.AttachResult, error) {
			if calls.Add(1) == 1 {
				return &desktop.AttachResult{Status: "skipped", SkipReason: "core-health-rate-limited"}, nil
			}
			return nil, nil
		}
		t.Cleanup(func() {
			bgDeferredRetryWait = prevRetryWait
			attachOnce = prevAttach
			attachStdout = prevStdout
		})

		if err := runAttach([]string{"--background", "--data-dir", dir, "--kimi-home", kimiHome}); err != nil {
			t.Fatalf("bg deferred retry failed: %v", err)
		}
		if calls.Load() != 2 {
			t.Fatalf("expected exactly 2 calls (1 deferred + 1 in-process retry), got %d", calls.Load())
		}
	})
}

func TestRunAttachBackgroundMacOSFastRelaunch(t *testing.T) {
	setup := func(t *testing.T, goos string) (dir, kimiHome string, args []string, healthHits *atomic.Int64) {
		t.Helper()
		dir = t.TempDir()
		kimiHome = t.TempDir()
		token := strings.Repeat("m", 48)
		healthHits = &atomic.Int64{}
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.URL.Path == "/enhance/v1/health" && r.Header.Get("Authorization") == "Bearer "+token {
				healthHits.Add(1)
				w.Header().Set("Content-Type", "application/json")
				_, _ = w.Write([]byte(`{"status":"OK"}`))
				return
			}
			w.WriteHeader(http.StatusUnauthorized)
		}))
		t.Cleanup(srv.Close)

		rtRaw, err := json.Marshal(map[string]any{
			"url": srv.URL, "pairingToken": token, "version": "0.2.34", "pid": os.Getpid(),
		})
		if err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(dir, "runtime.json"), rtRaw, 0o600); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(kimiHome, "server.token"), []byte("tok1"), 0o600); err != nil {
			t.Fatal(err)
		}

		prevGOOS := bgAttachGOOS
		prevProcID := bgProcessIdentity
		prevFindPID := bgFindMainPID
		prevNow := attachNow
		prevAttach := attachOnce
		prevStdout := attachStdout
		bgAttachGOOS = goos
		attachStdout = io.Discard
		t.Cleanup(func() {
			bgAttachGOOS = prevGOOS
			bgProcessIdentity = prevProcID
			bgFindMainPID = prevFindPID
			attachNow = prevNow
			attachOnce = prevAttach
			attachStdout = prevStdout
		})

		args = []string{"--background", "--data-dir", dir, "--kimi-home", kimiHome, "--allow-daily-instance"}
		return dir, kimiHome, args, healthHits
	}

	writeInstalledState := func(t *testing.T, dir string, pid int, started string, modTime time.Time) {
		t.Helper()
		raw, err := json.Marshal(map[string]any{
			"status":      "installed",
			"corePid":     os.Getpid(),
			"hostPid":     pid,
			"hostStarted": started,
			"attachKey":   "stable-key",
		})
		if err != nil {
			t.Fatal(err)
		}
		path := filepath.Join(dir, "attach-state.json")
		if err := os.WriteFile(path, raw, 0o600); err != nil {
			t.Fatal(err)
		}
		if !modTime.IsZero() {
			if err := os.Chtimes(path, modTime, modTime); err != nil {
				t.Fatal(err)
			}
		}
	}

	t.Run("same host stays throttled with single-PID probe; new PID or reused PID with new start time retries immediately without force", func(t *testing.T) {
		dir, _, args, healthHits := setup(t, "darwin")
		t0 := time.Date(2026, 12, 26, 10, 0, 0, 0, time.UTC)
		now := t0
		attachNow = func() time.Time { return now }

		curPID := 1001
		curStarted := "Sat Dec 26 10:00:00 2026"
		writeInstalledState(t, dir, curPID, curStarted, t0)

		var pidProbeCalls, findPIDCalls atomic.Int64
		bgProcessIdentity = func(_ context.Context, pid int) (desktop.ProcessInfo, error) {
			pidProbeCalls.Add(1)
			if pid != curPID {
				return desktop.ProcessInfo{}, errors.New("宿主进程不存在")
			}
			return desktop.ProcessInfo{PID: curPID, Started: curStarted, Executable: desktop.KimiExecutable}, nil
		}
		bgFindMainPID = func(_ context.Context, _ string) (int, error) {
			findPIDCalls.Add(1)
			return curPID, nil
		}

		var gotOpts []desktop.AttachOptions
		attachOnce = func(_ context.Context, opts desktop.AttachOptions) (*desktop.AttachResult, error) {
			gotOpts = append(gotOpts, opts)
			return nil, nil
		}

		// 1. Initial background run records healthy throttle window anchored to (1001, S1).
		if err := runAttach(args); err != nil {
			t.Fatalf("initial bg run: %v", err)
		}
		if len(gotOpts) != 1 || healthHits.Load() != 1 {
			t.Fatalf("after initial run: calls=%d healthHits=%d", len(gotOpts), healthHits.Load())
		}
		if pidProbeCalls.Load() != 0 || findPIDCalls.Load() != 0 {
			t.Fatalf("initial run with complete attach-state.json should do 0 host probes, got pid=%d find=%d", pidProbeCalls.Load(), findPIDCalls.Load())
		}

		// 2. 15s later with unchanged mtimes and unchanged host -> throttled via single-PID check (0 FindMainPID scans).
		now = now.Add(15 * time.Second)
		if err := runAttach(args); err != nil {
			t.Fatalf("same-host throttled run: %v", err)
		}
		if len(gotOpts) != 1 || healthHits.Load() != 1 {
			t.Fatalf("unchanged host was not throttled: calls=%d healthHits=%d", len(gotOpts), healthHits.Load())
		}
		if pidProbeCalls.Load() != 1 || findPIDCalls.Load() != 0 {
			t.Fatalf("unchanged host should use single-PID fast path only: pid=%d find=%d", pidProbeCalls.Load(), findPIDCalls.Load())
		}

		// 3. 20s later (still inside 45s window): host relaunches with new PID, all 3 file mtimes unchanged -> retries immediately with SkipCurrent=true.
		now = now.Add(5 * time.Second)
		curPID = 2002
		curStarted = "Sat Dec 26 10:00:20 2026"
		if err := runAttach(args); err != nil {
			t.Fatalf("fast relaunch new-PID run: %v", err)
		}
		if len(gotOpts) != 2 || !gotOpts[1].SkipCurrent {
			t.Fatalf("fast relaunch new PID did not retry with SkipCurrent=true: %+v", gotOpts)
		}

		// 4. 5s later with new host 2002 still alive -> throttled again.
		now = now.Add(5 * time.Second)
		findBefore := findPIDCalls.Load()
		if err := runAttach(args); err != nil {
			t.Fatalf("post-relaunch same-host run: %v", err)
		}
		if len(gotOpts) != 2 || findPIDCalls.Load() != findBefore {
			t.Fatalf("post-relaunch unchanged host was not throttled via fast path: calls=%d findDelta=%d", len(gotOpts), findPIDCalls.Load()-findBefore)
		}

		// 5. 5s later (still inside 45s window): same PID 2002 reused with new birth time, mtimes unchanged -> retries immediately.
		now = now.Add(5 * time.Second)
		curStarted = "Sat Dec 26 10:00:30 2026"
		if err := runAttach(args); err != nil {
			t.Fatalf("reused-PID new-start run: %v", err)
		}
		if len(gotOpts) != 3 || !gotOpts[2].SkipCurrent {
			t.Fatalf("PID reuse with changed start time did not retry with SkipCurrent=true: %+v", gotOpts)
		}
	})

	t.Run("same failure after fast relaunch keeps bounded backoff while another relaunch retries immediately", func(t *testing.T) {
		dir, _, args, _ := setup(t, "darwin")
		t0 := time.Date(2026, 12, 26, 10, 0, 0, 0, time.UTC)
		now := t0
		attachNow = func() time.Time { return now }

		curPID := 1001
		curStarted := "Sat Dec 26 10:00:00 2026"
		writeInstalledState(t, dir, curPID, curStarted, t0)

		bgProcessIdentity = func(_ context.Context, pid int) (desktop.ProcessInfo, error) {
			if pid != curPID {
				return desktop.ProcessInfo{}, errors.New("宿主进程不存在")
			}
			return desktop.ProcessInfo{PID: curPID, Started: curStarted, Executable: desktop.KimiExecutable}, nil
		}
		bgFindMainPID = func(_ context.Context, _ string) (int, error) { return curPID, nil }

		var calls int
		var nextErr error
		attachOnce = func(_ context.Context, opts desktop.AttachOptions) (*desktop.AttachResult, error) {
			calls++
			if !opts.SkipCurrent {
				t.Errorf("background attach must preserve SkipCurrent=true")
			}
			if nextErr != nil {
				return nil, nextErr
			}
			return nil, nil
		}

		// Initial healthy attach on host 1001.
		if err := runAttach(args); err != nil {
			t.Fatalf("initial run: %v", err)
		}
		if calls != 1 {
			t.Fatalf("expected 1 call, got %d", calls)
		}

		// Fast relaunch to host 2002 within 45s -> retries immediately, fails with transient error.
		now = now.Add(10 * time.Second)
		curPID = 2002
		curStarted = "Sat Dec 26 10:00:10 2026"
		nextErr = errors.New("transient host failure")
		if err := runAttach(args); err == nil {
			t.Fatal("expected error from failing fast-relaunch attach")
		}
		if calls != 2 {
			t.Fatalf("fast relaunch did not retry immediately: calls=%d", calls)
		}

		// 10s later, still host 2002 (same failure) -> bounded 30s backoff skips.
		now = now.Add(10 * time.Second)
		if err := runAttach(args); err != nil {
			t.Fatalf("backoff run should return nil silently, got %v", err)
		}
		if calls != 2 {
			t.Fatalf("same failing host bypassed 30s backoff: calls=%d", calls)
		}

		// 25s later (35s after first failure) -> backoff expired, retries and fails again -> 60s backoff.
		now = now.Add(25 * time.Second)
		if err := runAttach(args); err == nil {
			t.Fatal("expected second failure")
		}
		if calls != 3 {
			t.Fatalf("expected retry after 30s backoff, got calls=%d", calls)
		}

		// 40s later (inside 60s second-stage backoff), still host 2002 -> skipped.
		now = now.Add(40 * time.Second)
		if err := runAttach(args); err != nil {
			t.Fatalf("second-stage backoff run should return nil, got %v", err)
		}
		if calls != 3 {
			t.Fatalf("same failing host bypassed 60s backoff: calls=%d", calls)
		}

		// 5s later (still inside 60s backoff), user relaunches again to host 3003 -> retries immediately and recovers.
		now = now.Add(5 * time.Second)
		curPID = 3003
		curStarted = "Sat Dec 26 10:01:30 2026"
		nextErr = nil
		if err := runAttach(args); err != nil {
			t.Fatalf("new host 3003 recovery run failed: %v", err)
		}
		if calls != 4 {
			t.Fatalf("new host 3003 did not bypass stale backoff: calls=%d", calls)
		}
	})

	t.Run("transient probe unreachable does not bypass throttle or trigger forced reinject", func(t *testing.T) {
		dir, _, args, healthHits := setup(t, "darwin")
		t0 := time.Date(2026, 12, 26, 10, 0, 0, 0, time.UTC)
		now := t0
		attachNow = func() time.Time { return now }
		writeInstalledState(t, dir, 1001, "Sat Dec 26 10:00:00 2026", t0)

		probeErr := errors.New("ps temporarily unavailable")
		bgProcessIdentity = func(_ context.Context, _ int) (desktop.ProcessInfo, error) {
			return desktop.ProcessInfo{}, probeErr
		}
		bgFindMainPID = func(_ context.Context, _ string) (int, error) {
			return 0, probeErr
		}

		var calls int
		attachOnce = func(_ context.Context, _ desktop.AttachOptions) (*desktop.AttachResult, error) {
			calls++
			return nil, nil
		}

		if err := runAttach(args); err != nil {
			t.Fatalf("initial run: %v", err)
		}
		now = now.Add(15 * time.Second)
		if err := runAttach(args); err != nil {
			t.Fatalf("unreachable-probe run: %v", err)
		}
		if calls != 1 || healthHits.Load() != 1 {
			t.Fatalf("transient probe failure wrongly bypassed healthy throttle: calls=%d healthHits=%d", calls, healthHits.Load())
		}
	})

	t.Run("non-macOS preserves original throttle without host process probes", func(t *testing.T) {
		dir, _, args, healthHits := setup(t, "linux")
		t0 := time.Date(2026, 12, 26, 10, 0, 0, 0, time.UTC)
		now := t0
		attachNow = func() time.Time { return now }
		writeInstalledState(t, dir, 1001, "Sat Dec 26 10:00:00 2026", t0)

		var probeCalls atomic.Int64
		bgProcessIdentity = func(_ context.Context, _ int) (desktop.ProcessInfo, error) {
			probeCalls.Add(1)
			return desktop.ProcessInfo{PID: 2002, Started: "Sat Dec 26 10:00:15 2026"}, nil
		}
		bgFindMainPID = func(_ context.Context, _ string) (int, error) {
			probeCalls.Add(1)
			return 2002, nil
		}

		var calls int
		attachOnce = func(_ context.Context, _ desktop.AttachOptions) (*desktop.AttachResult, error) {
			calls++
			return nil, nil
		}

		if err := runAttach(args); err != nil {
			t.Fatalf("initial non-mac run: %v", err)
		}
		now = now.Add(15 * time.Second)
		if err := runAttach(args); err != nil {
			t.Fatalf("throttled non-mac run: %v", err)
		}
		if calls != 1 || healthHits.Load() != 1 || probeCalls.Load() != 0 {
			t.Fatalf("non-macOS did not preserve original throttle: calls=%d healthHits=%d probeCalls=%d", calls, healthHits.Load(), probeCalls.Load())
		}
	})

	t.Run("legacy throttle file without host fields falls back to attach-state.json and deduplicates concurrent relaunch workers", func(t *testing.T) {
		dir, kimiHome, args, _ := setup(t, "darwin")
		t0 := time.Date(2026, 12, 26, 10, 0, 0, 0, time.UTC)
		now := t0.Add(10 * time.Second)
		attachNow = func() time.Time { return now }
		writeInstalledState(t, dir, 1001, "Sat Dec 26 10:00:00 2026", t0)

		// Seed a legacy attach-bg-state.json without hostPid/hostStarted.
		legacyRaw, err := json.Marshal(bgAttachThrottleState{
			CheckedAtUnixNano:    t0.UnixNano(),
			RuntimeMtimeUnixNano: statMtimeUnixNano(filepath.Join(dir, "runtime.json")),
			AttachStateMtimeNano: statMtimeUnixNano(filepath.Join(dir, "attach-state.json")),
			ServerTokenMtimeNano: statMtimeUnixNano(filepath.Join(kimiHome, "server.token")),
			AttachStatus:         "installed",
			Outcome:              bgOutcomeOK,
			NextAllowedUnixNano:  t0.Add(bgAttachHealthyWindow).UnixNano(),
		})
		if err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(dir, bgAttachThrottleFile), legacyRaw, 0o600); err != nil {
			t.Fatal(err)
		}

		bgProcessIdentity = func(_ context.Context, pid int) (desktop.ProcessInfo, error) {
			if pid == 2002 {
				return desktop.ProcessInfo{PID: 2002, Started: "Sat Dec 26 10:00:10 2026", Executable: desktop.KimiExecutable}, nil
			}
			return desktop.ProcessInfo{}, errors.New("宿主进程不存在")
		}
		bgFindMainPID = func(_ context.Context, _ string) (int, error) { return 2002, nil }

		entered := make(chan struct{})
		release := make(chan struct{})
		var calls atomic.Int64
		attachOnce = func(_ context.Context, _ desktop.AttachOptions) (*desktop.AttachResult, error) {
			if calls.Add(1) == 1 {
				close(entered)
				<-release
			}
			return nil, nil
		}

		errCh := make(chan error, 1)
		go func() { errCh <- runAttach(args) }()
		<-entered

		// Second concurrent worker arriving during in-flight relaunch must deduplicate.
		if err := runAttach(args); err != nil {
			t.Fatalf("second concurrent worker failed: %v", err)
		}
		close(release)
		if err := <-errCh; err != nil {
			t.Fatalf("first worker failed: %v", err)
		}
		if calls.Load() != 1 {
			t.Fatalf("concurrent fast-relaunch workers did not deduplicate: calls=%d", calls.Load())
		}
	})

	t.Run("first background attempt fails after mid-attempt host relaunch without inheriting backoff and probes run unlocked", func(t *testing.T) {
		dir, _, args, _ := setup(t, "darwin")
		t0 := time.Date(2026, 12, 26, 10, 0, 0, 0, time.UTC)
		now := t0
		attachNow = func() time.Time { return now }

		curPID := 1001
		curStarted := "Sat Dec 26 10:00:00 2026"
		assertThrottleUnlocked := func() {
			probeLock := flock.New(filepath.Join(dir, bgAttachThrottleLockFile))
			locked, err := probeLock.TryLock()
			if err != nil {
				t.Errorf("probe TryLock error: %v", err)
				_ = probeLock.Close()
				return
			}
			if !locked {
				t.Errorf("host process probe ran while holding %s", bgAttachThrottleLockFile)
				_ = probeLock.Close()
				return
			}
			_ = probeLock.Close()
		}
		bgProcessIdentity = func(_ context.Context, pid int) (desktop.ProcessInfo, error) {
			assertThrottleUnlocked()
			if pid != curPID {
				return desktop.ProcessInfo{}, errors.New("宿主进程不存在")
			}
			return desktop.ProcessInfo{PID: curPID, Started: curStarted, Executable: desktop.KimiExecutable}, nil
		}
		bgFindMainPID = func(_ context.Context, _ string) (int, error) {
			assertThrottleUnlocked()
			return curPID, nil
		}

		var gotOpts []desktop.AttachOptions
		attachOnce = func(_ context.Context, opts desktop.AttachOptions) (*desktop.AttachResult, error) {
			gotOpts = append(gotOpts, opts)
			if len(gotOpts) == 1 {
				// Host restarts mid-attempt while the first background attempt for old PID 1001 fails.
				// MarkAttachStateRecorded keeps all 3 tracked files' mtimes unchanged.
				curPID = 2002
				curStarted = "Sat Dec 26 10:00:05 2026"
				return nil, desktop.MarkAttachStateRecorded(errors.New("old host 1001 exited mid-attach"))
			}
			// Second attempt targets new host 2002 and also fails transiently to verify same-host backoff.
			return nil, desktop.MarkAttachStateRecorded(errors.New("new host 2002 transient failure"))
		}

		// 1. First background attempt (no prior attach-state.json / attach-bg-state.json) fails after relaunch.
		if err := runAttach(args); err == nil {
			t.Fatal("expected first attempt to fail")
		}
		if len(gotOpts) != 1 {
			t.Fatalf("expected 1 attempt, got %d", len(gotOpts))
		}
		state, ok := readBGAttachThrottleState(dir)
		if !ok {
			t.Fatal("expected attach-bg-state.json to be written")
		}
		if state.HostPID != 1001 || state.HostStarted != "Sat Dec 26 10:00:00 2026" {
			t.Fatalf("failed attempt recorded post-relaunch host instead of attempt-start host: %+v", state)
		}

		// 2. 5s later (inside 30s error backoff), all 3 file mtimes unchanged -> new host 2002 must retry immediately.
		now = now.Add(5 * time.Second)
		if err := runAttach(args); err == nil {
			t.Fatal("expected second attempt to return its transient error")
		}
		if len(gotOpts) != 2 || !gotOpts[1].SkipCurrent {
			t.Fatalf("new host 2002 inherited old host backoff or lost SkipCurrent=true: %+v", gotOpts)
		}
		state, ok = readBGAttachThrottleState(dir)
		if !ok || state.HostPID != 2002 || state.HostStarted != "Sat Dec 26 10:00:05 2026" {
			t.Fatalf("second failure did not anchor backoff to host 2002: %+v", state)
		}

		// 3. 10s later (inside backoff), still failing host 2002 with unchanged mtimes -> same-failure backoff skips.
		now = now.Add(10 * time.Second)
		if err := runAttach(args); err != nil {
			t.Fatalf("same-host backoff run should return nil silently, got %v", err)
		}
		if len(gotOpts) != 2 {
			t.Fatalf("same failing host 2002 bypassed backoff: calls=%d", len(gotOpts))
		}
	})

	t.Run("first background attempt starting with no live host does not stamp late-starting host as failed", func(t *testing.T) {
		dir, _, args, _ := setup(t, "darwin")
		t0 := time.Date(2026, 12, 26, 10, 0, 0, 0, time.UTC)
		now := t0
		attachNow = func() time.Time { return now }

		curPID := 0
		curStarted := ""
		bgProcessIdentity = func(_ context.Context, pid int) (desktop.ProcessInfo, error) {
			if curPID == 0 || pid != curPID {
				return desktop.ProcessInfo{}, errors.New("宿主进程不存在")
			}
			return desktop.ProcessInfo{PID: curPID, Started: curStarted, Executable: desktop.KimiExecutable}, nil
		}
		bgFindMainPID = func(_ context.Context, _ string) (int, error) {
			if curPID == 0 {
				return 0, errors.New("需要且只能找到一个 Kimi Code 主进程，实际找到 0 个")
			}
			return curPID, nil
		}

		var calls int
		attachOnce = func(_ context.Context, opts desktop.AttachOptions) (*desktop.AttachResult, error) {
			calls++
			if !opts.SkipCurrent {
				t.Errorf("background attach must preserve SkipCurrent=true")
			}
			if calls == 1 {
				// Host launches mid-attempt while the initial no-host attempt fails.
				curPID = 2002
				curStarted = "Sat Dec 26 10:00:05 2026"
				return nil, desktop.MarkAttachStateRecorded(errors.New("no host running"))
			}
			return nil, nil
		}

		if err := runAttach(args); err == nil {
			t.Fatal("expected initial no-host attempt to fail")
		}
		state, ok := readBGAttachThrottleState(dir)
		if !ok || state.HostPID != 0 || state.HostStarted != "" {
			t.Fatalf("late-starting host was wrongly stamped onto initial failure: %+v", state)
		}

		// 5s later (inside 30s backoff), all 3 file mtimes unchanged -> newly launched host 2002 retries immediately.
		now = now.Add(5 * time.Second)
		if err := runAttach(args); err != nil {
			t.Fatalf("retry for newly started host 2002 failed: %v", err)
		}
		if calls != 2 {
			t.Fatalf("newly started host 2002 inherited no-host failure backoff: calls=%d", calls)
		}
	})
}
