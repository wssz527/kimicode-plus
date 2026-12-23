package desktop

import (
	"bytes"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"enhancedkimi/internal/credentials"
	"enhancedkimi/internal/quota"
	"enhancedkimi/internal/storage"
)

type fakeAccountKAP struct {
	home              string
	mu                sync.Mutex
	tokens            map[string]AccountProfile // access_token -> profile
	sessions          []map[string]any
	models            map[string]any
	hasManaged        bool
	oauthKey          string
	baseURL           string
	oauthHost         string
	legacyHost        string
	failModels        bool
	failUser          int
	wrongUID          string
	rejectToken       string
	failConfigRestore bool
	failAfterPatch    bool
	configRestores    int
	rotateNext        map[string]string // access_token -> rotated access_token
	server            *httptest.Server
}

func newFakeAccountKAP(t *testing.T) *fakeAccountKAP {
	t.Helper()
	home := t.TempDir()
	f := &fakeAccountKAP{
		home:       home,
		tokens:     map[string]AccountProfile{},
		hasManaged: true,
		oauthKey:   defaultManagedOAuthKey,
		baseURL:    defaultManagedBaseURL,
		sessions: []map[string]any{
			{"id": "sess-1", "title": "主会话", "updated_at": time.Now().UTC().Format(time.RFC3339Nano), "busy": false, "main_turn_active": false, "pending_interaction": "none"},
			{"id": "sess-2", "title": "辅助会话", "updated_at": time.Now().UTC().Format(time.RFC3339Nano), "busy": false, "main_turn_active": false, "pending_interaction": "none"},
		},
		models: map[string]any{
			"managed:kimi-code/k2.8": map[string]any{"provider": "managed:kimi-code", "model": "k2.8"},
			"managed:kimi-code/k2.5": map[string]any{"provider": "managed:kimi-code", "model": "k2.5"},
		},
		rotateNext: map[string]string{},
	}
	f.server = httptest.NewServer(http.HandlerFunc(f.handle))
	t.Cleanup(f.server.Close)
	// Write official instance discovery metadata so KAPClient.resolve() succeeds
	// even if the background event stream invalidates and re-resolves.
	instDir := filepath.Join(home, "server", "instances")
	if err := os.MkdirAll(instDir, 0o700); err != nil {
		t.Fatal(err)
	}
	hostPort := strings.TrimPrefix(f.server.URL, "http://")
	parts := strings.Split(hostPort, ":")
	port := 0
	if len(parts) == 2 {
		for _, ch := range parts[1] {
			port = port*10 + int(ch-'0')
		}
	}
	instBytes, _ := json.Marshal(map[string]any{"host": "127.0.0.1", "port": port, "heartbeat_at": time.Now().Unix()})
	if err := os.WriteFile(filepath.Join(instDir, "test.json"), instBytes, 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(home, "server.token"), []byte("test-server-token"), 0o600); err != nil {
		t.Fatal(err)
	}
	return f
}

func (f *fakeAccountKAP) credPathLocked() string {
	return f.credPathFor(f.oauthKey)
}

func (f *fakeAccountKAP) credPath() string {
	f.mu.Lock()
	key := f.oauthKey
	f.mu.Unlock()
	return f.credPathFor(key)
}

func (f *fakeAccountKAP) credPathFor(oauthKey string) string {
	return filepath.Join(f.home, "credentials", sanitizeOAuthKey(oauthKey)+".json")
}

func (f *fakeAccountKAP) writeDiskToken(t *testing.T, access, refresh string, expiresAt int64) {
	t.Helper()
	f.mu.Lock()
	key := f.oauthKey
	f.mu.Unlock()
	if err := f.writeDiskTokenFor(key, access, refresh, expiresAt); err != nil {
		t.Fatal(err)
	}
}

func (f *fakeAccountKAP) writeDiskTokenFor(oauthKey, access, refresh string, expiresAt int64) error {
	path := f.credPathFor(oauthKey)
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		return err
	}
	data, err := json.Marshal(map[string]any{
		"access_token":  access,
		"refresh_token": refresh,
		"expires_at":    expiresAt,
		"expires_in":    3600,
		"token_type":    "Bearer",
		"scope":         "kimi-code",
	})
	if err != nil {
		return err
	}
	return os.WriteFile(path, data, 0o600)
}

func (f *fakeAccountKAP) readDiskToken(t *testing.T) rawOAuthTokenFields {
	t.Helper()
	f.mu.Lock()
	key := f.oauthKey
	f.mu.Unlock()
	return f.readDiskTokenFor(t, key)
}

func (f *fakeAccountKAP) readDiskTokenFor(t *testing.T, oauthKey string) rawOAuthTokenFields {
	t.Helper()
	data, err := os.ReadFile(f.credPathFor(oauthKey))
	if err != nil {
		t.Fatalf("read disk token for %s: %v", oauthKey, err)
	}
	var out rawOAuthTokenFields
	if err := json.Unmarshal(data, &out); err != nil {
		t.Fatalf("unmarshal disk token for %s: %v", oauthKey, err)
	}
	return out
}

func (f *fakeAccountKAP) handle(w http.ResponseWriter, r *http.Request) {
	path := strings.TrimPrefix(r.URL.Path, NativeAPI)
	f.mu.Lock()
	defer f.mu.Unlock()

	switch {
	case path == "/config" && r.Method == http.MethodGet:
		if f.failModels {
			w.WriteHeader(http.StatusInternalServerError)
			_ = json.NewEncoder(w).Encode(map[string]any{"code": 500, "msg": "config unavailable"})
			return
		}
		providers := map[string]any{}
		if f.hasManaged {
			oauth := map[string]any{
				"storage": "file",
				"key":     "oauth/" + sanitizeOAuthKey(f.oauthKey),
			}
			if f.oauthHost != "" {
				oauth["oauthHost"] = f.oauthHost
			}
			if f.legacyHost != "" {
				oauth["host"] = f.legacyHost
				oauth["oauth_host"] = f.legacyHost
			}
			providers["managed:kimi-code"] = map[string]any{
				"type":    "kimi",
				"baseUrl": f.baseURL,
				"apiKey":  "",
				"oauth":   oauth,
			}
		}
		writeNativeTestEnvelope(w, map[string]any{
			"providers":     providers,
			"models":        f.models,
			"default_model": "managed:kimi-code/k2.8",
		})
	case path == "/config" && r.Method == http.MethodPost:
		var patch map[string]any
		_ = json.NewDecoder(r.Body).Decode(&patch)
		if providers, ok := patch["providers"].(map[string]any); ok {
			if val, present := providers["managed:kimi-code"]; present {
				if val == nil {
					f.configRestores++
					if f.failConfigRestore {
						w.WriteHeader(http.StatusInternalServerError)
						_ = json.NewEncoder(w).Encode(map[string]any{"code": 500, "msg": "config restore rejected"})
						return
					}
				} else if provider, ok := val.(map[string]any); ok {
					if baseURL, present := provider["baseUrl"].(string); present {
						f.baseURL = baseURL
					}
					if oauth, ok := provider["oauth"].(map[string]any); ok {
						if key, ok := oauth["key"].(string); ok && strings.TrimSpace(key) != "" {
							f.oauthKey = sanitizeOAuthKey(key)
						}
						f.oauthHost, _ = oauth["oauthHost"].(string)
						f.legacyHost, _ = oauth["host"].(string)
						if f.legacyHost == "" {
							f.legacyHost, _ = oauth["oauth_host"].(string)
						}
					}
				}
				f.hasManaged = val != nil
				if val != nil && f.failAfterPatch {
					w.WriteHeader(http.StatusInternalServerError)
					_ = json.NewEncoder(w).Encode(map[string]any{"code": 500, "msg": "config patch applied before error"})
					return
				}
			}
		}
		writeNativeTestEnvelope(w, map[string]any{"ok": true})
	case path == "/sessions" && r.Method == http.MethodGet:
		writeNativeTestEnvelope(w, map[string]any{"items": f.sessions})
	case path == "/oauth/userinfo" && r.Method == http.MethodGet:
		if f.failUser != 0 {
			w.WriteHeader(f.failUser)
			_ = json.NewEncoder(w).Encode(map[string]any{"code": f.failUser, "msg": "unauthorized"})
			return
		}
		if !f.hasManaged {
			writeNativeTestEnvelope(w, map[string]any{"kind": "error", "status": 401, "message": "unauthenticated"})
			return
		}
		raw, err := os.ReadFile(f.credPathLocked())
		if err != nil {
			writeNativeTestEnvelope(w, map[string]any{"kind": "error", "status": 401, "message": "missing token"})
			return
		}
		var tok rawOAuthTokenFields
		if json.Unmarshal(raw, &tok) != nil || tok.AccessToken == "" {
			writeNativeTestEnvelope(w, map[string]any{"kind": "error", "status": 401, "message": "invalid token"})
			return
		}
		if f.rejectToken != "" && tok.AccessToken == f.rejectToken {
			writeNativeTestEnvelope(w, map[string]any{"kind": "error", "status": 401, "message": "token rejected"})
			return
		}
		if rotated, ok := f.rotateNext[tok.AccessToken]; ok {
			delete(f.rotateNext, tok.AccessToken)
			if prof, exists := f.tokens[tok.AccessToken]; exists {
				f.tokens[rotated] = prof
			}
			tok.AccessToken = rotated
			tok.RefreshToken = "refresh-" + rotated
			if encoded, err := json.Marshal(tok); err == nil {
				_ = os.WriteFile(f.credPathLocked(), encoded, 0o600)
			}
		}
		prof, ok := f.tokens[tok.AccessToken]
		if !ok {
			w.WriteHeader(http.StatusUnauthorized)
			_ = json.NewEncoder(w).Encode(map[string]any{"code": 401, "msg": "token rejected"})
			return
		}
		uid := prof.UserID
		if f.wrongUID != "" {
			uid = f.wrongUID
		}
		writeNativeTestEnvelope(w, map[string]any{
			"kind": "ok",
			"userInfo": map[string]any{
				"userId":        uid,
				"nickname":      prof.Nickname,
				"avatar":        prof.Avatar,
				"userLevelName": prof.Plan,
				"region":        prof.Region,
			},
		})
	default:
		w.WriteHeader(http.StatusNotFound)
		_ = json.NewEncoder(w).Encode(map[string]any{"code": 404, "msg": "not found"})
	}
}

type fakeSchedulerPauser struct {
	paused atomic.Int32
	calls  atomic.Int32
}

func (p *fakeSchedulerPauser) SchedulerAction(context.Context, string, string, json.RawMessage) (any, error) {
	return map[string]any{}, nil
}

func (p *fakeSchedulerPauser) Pause() func() {
	p.paused.Add(1)
	p.calls.Add(1)
	var once sync.Once
	return func() {
		once.Do(func() {
			p.paused.Add(-1)
		})
	}
}

func newAccountTestService(t *testing.T) (*NativeService, *fakeAccountKAP, *credentials.Vault) {
	t.Helper()
	db, err := storage.Open(filepath.Join(t.TempDir(), "state.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = db.Close() })

	vault, err := credentials.NewVault(db)
	if err != nil {
		t.Fatal(err)
	}
	if err := vault.Unlock(context.Background(), "test-passphrase-1234"); err != nil {
		t.Fatal(err)
	}

	fake := newFakeAccountKAP(t)
	kap := NewKAPClient(fake.home)
	kap.base = fake.server.URL
	kap.token = "test-server-token"
	kap.resolved = true

	service, err := NewNativeService(db, kap, t.TempDir(), func() bool { return false })
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(service.Close)
	service.UseVault(vault)
	service.cliDetector = func(context.Context) bool { return false }
	service.hostPIDProvider = func() int { return 4242 }
	return service, fake, vault
}

// Reconnects may discard disk-discovered endpoints. Keep HTTP-only test
// servers injected even when their background WebSocket handshake fails.
func useAccountTestEndpoint(kap *KAPClient, server *httptest.Server) {
	kap.mu.Lock()
	defer kap.mu.Unlock()
	kap.base, kap.token, kap.resolved = server.URL, "test-server-token", false
}

func saveTwoTestAccounts(t *testing.T, service *NativeService, fake *fakeAccountKAP) (AccountSummary, AccountSummary) {
	t.Helper()
	ctx := context.Background()
	exp := time.Now().Add(time.Hour).Unix()

	fake.mu.Lock()
	fake.tokens["tok-acc-a-secret-1"] = AccountProfile{UserID: "uid-a", Nickname: "账号A", Plan: "Moderato", Region: "cn"}
	fake.tokens["tok-acc-b-secret-1"] = AccountProfile{UserID: "uid-b", Nickname: "账号B", Plan: "Free", Region: "cn"}
	fake.mu.Unlock()

	fake.writeDiskToken(t, "tok-acc-a-secret-1", "ref-acc-a-secret-1", exp)
	rawA, err := service.Action(ctx, "accounts.saveCurrent", json.RawMessage(`{"label":"主号A"}`))
	if err != nil {
		t.Fatalf("save A: %v", err)
	}
	accA := rawA.(AccountSummary)

	fake.writeDiskToken(t, "tok-acc-b-secret-1", "ref-acc-b-secret-1", exp)
	rawB, err := service.Action(ctx, "accounts.saveCurrent", json.RawMessage(`{"label":"备号B"}`))
	if err != nil {
		t.Fatalf("save B: %v", err)
	}
	accB := rawB.(AccountSummary)

	// Restore A as currently active on disk.
	fake.writeDiskToken(t, "tok-acc-a-secret-1", "ref-acc-a-secret-1", exp)
	return accA, accB
}

func TestAccountSwitchRejectsWhenBusyAndQueuesWaitUntilIdle(t *testing.T) {
	service, fake, _ := newAccountTestService(t)
	_, accB := saveTwoTestAccounts(t, service, fake)
	ctx := context.Background()

	// Mark sess-1 busy.
	fake.mu.Lock()
	fake.sessions[0]["busy"] = true
	fake.sessions[0]["main_turn_active"] = true
	fake.mu.Unlock()

	payload, _ := json.Marshal(map[string]any{"id": accB.ID})
	_, err := service.Action(ctx, "accounts.switch", payload)
	if err == nil {
		t.Fatal("expected busy rejection")
	}
	var nativeErr *NativeError
	if !errors.As(err, &nativeErr) || nativeErr.Code != "ACCOUNT_SWITCH_BUSY" {
		t.Fatalf("expected ACCOUNT_SWITCH_BUSY, got %v", err)
	}
	if !strings.Contains(err.Error(), "主会话") {
		t.Fatalf("expected busy session title in error, got %q", err.Error())
	}
	if got := fake.readDiskToken(t).AccessToken; got != "tok-acc-a-secret-1" {
		t.Fatalf("disk token changed despite busy rejection: %s", got)
	}

	// Test pending interaction rejection as well.
	fake.mu.Lock()
	fake.sessions[0]["busy"] = false
	fake.sessions[0]["main_turn_active"] = false
	fake.sessions[0]["pending_interaction"] = "approval"
	fake.mu.Unlock()
	if _, err := service.Action(ctx, "accounts.switch", payload); err == nil {
		t.Fatal("expected rejection when pending interaction exists")
	}

	// Queue waitUntilIdle and verify automatic switch once idle.
	queuePayload, _ := json.Marshal(map[string]any{"id": accB.ID, "waitUntilIdle": true})
	rawQueued, err := service.Action(ctx, "accounts.switch", queuePayload)
	if err != nil {
		t.Fatalf("queue waitUntilIdle: %v", err)
	}
	queued := rawQueued.(AccountSwitchResult)
	if !queued.Queued || queued.PendingSwitch == nil || queued.PendingSwitch.TargetID != accB.ID {
		t.Fatalf("unexpected queued result: %+v", queued)
	}

	fake.mu.Lock()
	fake.sessions[0]["pending_interaction"] = "none"
	fake.mu.Unlock()

	deadline := time.Now().Add(5 * time.Second)
	for time.Now().Before(deadline) {
		if fake.readDiskToken(t).AccessToken == "tok-acc-b-secret-1" {
			return
		}
		time.Sleep(100 * time.Millisecond)
	}
	t.Fatalf("queued switch did not execute after session became idle; disk token=%s", fake.readDiskToken(t).AccessToken)
}

func TestAccountSwitchRollsBackOnWriteAndVerificationFailures(t *testing.T) {
	ctx := context.Background()

	t.Run("write failure rolls back", func(t *testing.T) {
		service, fake, _ := newAccountTestService(t)
		_, accB := saveTwoTestAccounts(t, service, fake)
		service.writeAccountFileHook = func(string, []byte) error {
			return errors.New("simulated disk full")
		}
		payload, _ := json.Marshal(map[string]any{"id": accB.ID})
		if _, err := service.Action(ctx, "accounts.switch", payload); err == nil {
			t.Fatal("expected write failure")
		}
		if got := fake.readDiskToken(t).AccessToken; got != "tok-acc-a-secret-1" {
			t.Fatalf("disk token not preserved on write failure: %s", got)
		}
	})

	t.Run("userinfo 401 rolls back and marks relogin_required", func(t *testing.T) {
		service, fake, _ := newAccountTestService(t)
		_, accB := saveTwoTestAccounts(t, service, fake)
		// Remove B from valid server tokens so /oauth/userinfo returns 401 after writing B.
		fake.mu.Lock()
		delete(fake.tokens, "tok-acc-b-secret-1")
		fake.mu.Unlock()

		payload, _ := json.Marshal(map[string]any{"id": accB.ID})
		_, err := service.Action(ctx, "accounts.switch", payload)
		if err == nil {
			t.Fatal("expected verification failure")
		}
		if got := fake.readDiskToken(t).AccessToken; got != "tok-acc-a-secret-1" {
			t.Fatalf("disk token not rolled back after 401: %s", got)
		}
		row, err := service.loadAccountRow(ctx, accB.ID)
		if err != nil {
			t.Fatal(err)
		}
		if row.Status != accountStatusReloginRequired {
			t.Fatalf("expected B marked relogin_required, got %q", row.Status)
		}
	})

	t.Run("models failure rolls back", func(t *testing.T) {
		service, fake, _ := newAccountTestService(t)
		_, accB := saveTwoTestAccounts(t, service, fake)
		service.writeAccountFileHook = func(target string, data []byte) error {
			if err := writeFileAtomic0600(target, data); err != nil {
				return err
			}
			fake.mu.Lock()
			fake.failModels = true
			fake.mu.Unlock()
			return nil
		}
		payload, _ := json.Marshal(map[string]any{"id": accB.ID})
		if _, err := service.Action(ctx, "accounts.switch", payload); err == nil {
			t.Fatal("expected models failure")
		}
		if got := fake.readDiskToken(t).AccessToken; got != "tok-acc-a-secret-1" {
			t.Fatalf("disk token not rolled back after models failure: %s", got)
		}
	})

	t.Run("session loss rolls back", func(t *testing.T) {
		service, fake, _ := newAccountTestService(t)
		_, accB := saveTwoTestAccounts(t, service, fake)
		service.writeAccountFileHook = func(target string, data []byte) error {
			if err := writeFileAtomic0600(target, data); err != nil {
				return err
			}
			fake.mu.Lock()
			fake.sessions = fake.sessions[:1]
			fake.mu.Unlock()
			return nil
		}
		payload, _ := json.Marshal(map[string]any{"id": accB.ID})
		if _, err := service.Action(ctx, "accounts.switch", payload); err == nil {
			t.Fatal("expected session drop rollback")
		}
		if got := fake.readDiskToken(t).AccessToken; got != "tok-acc-a-secret-1" {
			t.Fatalf("disk token not rolled back after session loss: %s", got)
		}
	})

	t.Run("host PID change rolls back", func(t *testing.T) {
		service, fake, _ := newAccountTestService(t)
		_, accB := saveTwoTestAccounts(t, service, fake)
		pidCalls := 0
		service.hostPIDProvider = func() int {
			pidCalls++
			if pidCalls == 1 {
				return 4242
			}
			return 9999
		}
		payload, _ := json.Marshal(map[string]any{"id": accB.ID})
		if _, err := service.Action(ctx, "accounts.switch", payload); err == nil {
			t.Fatal("expected PID change rollback")
		}
		if got := fake.readDiskToken(t).AccessToken; got != "tok-acc-a-secret-1" {
			t.Fatalf("disk token not rolled back after PID change: %s", got)
		}
	})
}

func TestAccountSwitchRollbackBackup(t *testing.T) {
	for _, tc := range []struct {
		name              string
		failCredential    bool
		failConfig        bool
		failAfterPatch    bool
		missingCredential bool
	}{
		{name: "credential restore fails", failCredential: true},
		{name: "config restore fails", failConfig: true},
		{name: "both restores fail", failCredential: true, failConfig: true},
		{name: "credential was absent", failCredential: true, missingCredential: true},
		{name: "both restores succeed"},
		{name: "patch applied before error", failAfterPatch: true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			service, fake, _ := newAccountTestService(t)
			_, target := saveTwoTestAccounts(t, service, fake)
			targetRow := accountRowForTest(t, context.Background(), service, target.UserID)
			credPath := fake.credPathFor(targetRow.OAuthKey)
			backupPath := credPath + ".ekd-bak"
			if tc.missingCredential {
				if err := os.Remove(credPath); err != nil && !errors.Is(err, os.ErrNotExist) {
					t.Fatal(err)
				}
			} else {
				fake.mu.Lock()
				fake.tokens["tok-stale-prev"] = AccountProfile{UserID: "uid-stale-prev", Nickname: "Prev"}
				fake.mu.Unlock()
				if err := fake.writeDiskTokenFor(targetRow.OAuthKey, "tok-stale-prev", "ref-stale-prev", time.Now().Add(time.Hour).Unix()); err != nil {
					t.Fatal(err)
				}
			}
			var original []byte
			if !tc.missingCredential {
				var err error
				original, err = os.ReadFile(credPath)
				if err != nil {
					t.Fatal(err)
				}
			}
			fake.mu.Lock()
			fake.hasManaged = false
			fake.failConfigRestore = tc.failConfig
			fake.failAfterPatch = tc.failAfterPatch
			fake.mu.Unlock()

			service.hostPIDProvider = func() int {
				if tc.failCredential {
					if err := os.Remove(credPath); err != nil {
						t.Fatal(err)
					}
					if err := os.Mkdir(credPath, 0o700); err != nil {
						t.Fatal(err)
					}
					if err := os.WriteFile(filepath.Join(credPath, "block-restore"), nil, 0o600); err != nil {
						t.Fatal(err)
					}
				}
				return 9999
			}
			payload, _ := json.Marshal(map[string]any{"id": target.ID, "expectedPid": 4242})
			_, err := service.Action(context.Background(), "accounts.switch", payload)
			if err == nil {
				t.Fatal("expected switch to fail")
			}
			trigger := "客户端进程号发生变化"
			if tc.failAfterPatch {
				trigger = "config patch applied before error"
			}
			message := err.Error()
			if !strings.Contains(message, trigger) ||
				strings.Contains(message, "恢复凭据文件失败") != tc.failCredential ||
				strings.Contains(message, "恢复官方供应商配置失败") != tc.failConfig {
				t.Fatalf("switch error = %q", message)
			}
			fake.mu.Lock()
			managed, restores := fake.hasManaged, fake.configRestores
			fake.mu.Unlock()
			if managed != tc.failConfig || restores != 1 {
				t.Fatalf("provider present = %t, restore attempts = %d", managed, restores)
			}
			if !tc.failCredential {
				restored, err := os.ReadFile(credPath)
				if err != nil || !bytes.Equal(restored, original) {
					t.Fatalf("original credential was not restored: %v", err)
				}
			}
			backup, backupErr := os.ReadFile(backupPath)
			if !tc.failCredential && !tc.failConfig {
				if !errors.Is(backupErr, os.ErrNotExist) || !strings.Contains(message, "已自动恢复原账号") {
					t.Fatalf("successful rollback error = %q, backup read error = %v", message, backupErr)
				}
				return
			}
			if backupErr != nil || !strings.Contains(message, backupPath) || strings.Contains(message, "已自动恢复原账号") {
				t.Fatalf("incomplete rollback error = %q, backup read error = %v", message, backupErr)
			}
			if tc.missingCredential {
				if !bytes.Contains(backup, []byte("no credential file existed")) {
					t.Fatal("backup does not record the absence of an original credential")
				}
			} else if !bytes.Equal(backup, original) {
				t.Fatal("backup does not contain the original credential")
			}
			if _, err := service.Action(context.Background(), "accounts.switch", payload); err == nil || !strings.Contains(err.Error(), backupPath) {
				t.Fatalf("retry should stop with backup path, got %v", err)
			}
			if afterRetry, err := os.ReadFile(backupPath); err != nil || !bytes.Equal(afterRetry, backup) {
				t.Fatalf("retry altered the retained backup: %v", err)
			}
		})
	}
}

func TestAccountSwitchReportsBackupCleanupFailure(t *testing.T) {
	service, fake, _ := newAccountTestService(t)
	_, target := saveTwoTestAccounts(t, service, fake)
	targetRow := accountRowForTest(t, context.Background(), service, target.UserID)
	backupPath := fake.credPathFor(targetRow.OAuthKey) + ".ekd-bak"
	service.hostPIDProvider = func() int {
		backup, err := os.ReadFile(backupPath)
		if err != nil {
			t.Fatal(err)
		}
		if err := os.Remove(backupPath); err != nil {
			t.Fatal(err)
		}
		if err := os.Mkdir(backupPath, 0o700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(backupPath, "backup"), backup, 0o600); err != nil {
			t.Fatal(err)
		}
		return 4242
	}
	payload, _ := json.Marshal(map[string]any{"id": target.ID, "expectedPid": 4242})
	value, err := service.Action(context.Background(), "accounts.switch", payload)
	if err != nil {
		t.Fatal(err)
	}
	result := value.(AccountSwitchResult)
	if !result.Switched || !strings.Contains(result.BackupCleanupWarning, backupPath) {
		t.Fatalf("switch must succeed with the backup cleanup warning: %+v", result)
	}
}

func TestAccountSwitchResnapshotsRotatedTokenBeforeLeaving(t *testing.T) {
	service, fake, _ := newAccountTestService(t)
	accA, accB := saveTwoTestAccounts(t, service, fake)
	ctx := context.Background()
	exp := time.Now().Add(2 * time.Hour).Unix()

	// Simulate official OAuth background refresh rotating A's tokens on disk.
	fake.mu.Lock()
	fake.tokens["tok-acc-a-rotated-v2"] = AccountProfile{UserID: "uid-a", Nickname: "账号A", Plan: "Moderato", Region: "cn"}
	fake.mu.Unlock()
	fake.writeDiskToken(t, "tok-acc-a-rotated-v2", "ref-acc-a-rotated-v2", exp)

	// Switch A -> B: must re-snapshot A's v2 token before writing B.
	toB, _ := json.Marshal(map[string]any{"id": accB.ID})
	rawRes, err := service.Action(ctx, "accounts.switch", toB)
	if err != nil {
		t.Fatalf("switch A->B: %v", err)
	}
	res := rawRes.(AccountSwitchResult)
	if !res.Switched || res.Account == nil || res.Account.UserID != "uid-b" || res.HostPID != 4242 {
		t.Fatalf("unexpected switch result: %+v", res)
	}
	if got := fake.readDiskToken(t).AccessToken; got != "tok-acc-b-secret-1" {
		t.Fatalf("expected B token on disk, got %s", got)
	}
	if _, err := os.Lstat(fake.credPath() + ".ekd-bak"); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("recovery backup still present after successful switch: %v", err)
	}

	// Switch B -> A: disk must receive A's rotated v2 token (not stale v1!).
	toA, _ := json.Marshal(map[string]any{"id": accA.ID})
	if _, err := service.Action(ctx, "accounts.switch", toA); err != nil {
		t.Fatalf("switch B->A: %v", err)
	}
	gotA := fake.readDiskToken(t)
	if gotA.AccessToken != "tok-acc-a-rotated-v2" || gotA.RefreshToken != "ref-acc-a-rotated-v2" {
		t.Fatalf("expected re-snapshotted v2 token for A, got %+v", gotA)
	}
}

func TestAccountPayloadsNeverLeakTokensAndVaultIsolated(t *testing.T) {
	service, fake, vault := newAccountTestService(t)
	_, accB := saveTwoTestAccounts(t, service, fake)
	ctx := context.Background()

	// Plugin vault HTTP listing and Vault.Get must NOT expose kimi account refs.
	rowBForRef, err := service.loadAccountRow(ctx, accB.ID)
	if err != nil {
		t.Fatalf("loadAccountRow(B): %v", err)
	}
	if _, getErr := vault.Get(ctx, accountVaultRefForVersion(accB.ID, rowBForRef.CredentialVersion)); !errors.Is(getErr, credentials.ErrNotFound) {
		t.Fatalf("plugin vault.Get unexpectedly returned account secret: %v", getErr)
	}
	mux := http.NewServeMux()
	vault.Register(mux)
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/enhance/v1/credentials", nil))
	if strings.Contains(rec.Body.String(), "kimi-code-account") {
		t.Fatalf("GET /enhance/v1/credentials exposed account ref: %s", rec.Body.String())
	}

	// Set up mock codeusage endpoint for both A and B (accountsRefreshQuotas now refreshes current account too).
	usageServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.Header.Get("Authorization") {
		case "Bearer tok-acc-b-secret-1":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"usages": map[string]any{
					"limit_5h": map[string]any{"used_ratio": 0.35},
					"limit_7d": map[string]any{"used_ratio": 0.80},
				},
			})
		case "Bearer tok-acc-a-secret-1":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"usages": map[string]any{
					"limit_5h": map[string]any{"used_ratio": 0.15},
					"limit_7d": map[string]any{"used_ratio": 0.25},
				},
			})
		default:
			w.WriteHeader(http.StatusUnauthorized)
		}
	}))
	t.Cleanup(usageServer.Close)
	service.codeUsageEndpointOverride = usageServer.URL

	secrets := []string{"tok-acc-a-secret-1", "ref-acc-a-secret-1", "tok-acc-b-secret-1", "ref-acc-b-secret-1"}
	checkNoLeak := func(label string, v any) {
		t.Helper()
		raw, err := json.Marshal(v)
		if err != nil {
			t.Fatalf("%s marshal: %v", label, err)
		}
		text := string(raw)
		for _, s := range secrets {
			if strings.Contains(text, s) {
				t.Fatalf("%s leaked secret %q in payload: %s", label, s, text)
			}
		}
	}

	listVal, err := service.Action(ctx, "accounts.list", json.RawMessage(`{"refreshQuota":true}`))
	if err != nil {
		t.Fatalf("accounts.list: %v", err)
	}
	checkNoLeak("accounts.list", listVal)
	state := listVal.(AccountsState)
	if len(state.Accounts) != 2 {
		t.Fatalf("expected 2 accounts, got %d", len(state.Accounts))
	}
	var foundB *AccountSummary
	for i := range state.Accounts {
		if state.Accounts[i].ID == accB.ID {
			foundB = &state.Accounts[i]
		}
	}
	if foundB == nil || foundB.Quota == nil || foundB.Quota.Status != "ok" {
		t.Fatalf("expected B quota ok, got %+v", foundB)
	}
	if foundB.Quota.Limit5hUsed == nil || *foundB.Quota.Limit5hUsed != 35 {
		t.Fatalf("expected B 5h=35, got %+v", foundB.Quota)
	}
	if foundB.Quota.Limit7dUsed == nil || *foundB.Quota.Limit7dUsed != 80 {
		t.Fatalf("expected B 7d=80, got %+v", foundB.Quota)
	}

	prePayload, _ := json.Marshal(map[string]any{"id": accB.ID, "activeModel": "managed:kimi-code/k2.8"})
	preVal, err := service.Action(ctx, "accounts.switchPreflight", prePayload)
	if err != nil {
		t.Fatalf("switchPreflight: %v", err)
	}
	checkNoLeak("accounts.switchPreflight", preVal)

	switchPayload, _ := json.Marshal(map[string]any{"id": accB.ID})
	swVal, err := service.Action(ctx, "accounts.switch", switchPayload)
	if err != nil {
		t.Fatalf("accounts.switch: %v", err)
	}
	checkNoLeak("accounts.switch", swVal)
}

func TestAccountSwitchPausesSchedulerAndDetectsCLIAndUnknownQuota(t *testing.T) {
	service, fake, _ := newAccountTestService(t)
	_, accB := saveTwoTestAccounts(t, service, fake)
	ctx := context.Background()

	pauser := &fakeSchedulerPauser{}
	service.UseScheduler(pauser)
	service.cliDetector = func(context.Context) bool { return true }

	// Upstream quota error must report "unknown", never 0%.
	errServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusBadGateway)
	}))
	t.Cleanup(errServer.Close)
	service.codeUsageEndpointOverride = errServer.URL

	quotasRaw, err := service.Action(ctx, "accounts.refreshQuotas", nil)
	if err != nil {
		t.Fatalf("refreshQuotas: %v", err)
	}
	quotas := quotasRaw.(map[string]AccountQuotaSummary)
	if q := quotas[accB.ID]; q.Status != "unknown" || q.Limit5hUsed != nil || q.Limit7dUsed != nil {
		t.Fatalf("expected unknown quota without fabricated 0, got %+v", q)
	}

	// Preflight should warn about cache miss and running kimi CLI.
	prePayload, _ := json.Marshal(map[string]any{"id": accB.ID})
	preRaw, err := service.Action(ctx, "accounts.switchPreflight", prePayload)
	if err != nil {
		t.Fatalf("switchPreflight: %v", err)
	}
	pre := preRaw.(AccountSwitchPreflight)
	if !pre.CLIRunning || len(pre.Warnings) < 2 {
		t.Fatalf("expected CLI warning in preflight, got %+v", pre)
	}

	// Verify scheduler + automation paused during credential write and resumed after.
	pausedDuringWrite := false
	autoPausedDuringWrite := false
	service.writeAccountFileHook = func(target string, data []byte) error {
		pausedDuringWrite = pauser.paused.Load() > 0
		autoPausedDuringWrite = service.isAutomationPausedForSwitch()
		return writeFileAtomic0600(target, data)
	}
	swPayload, _ := json.Marshal(map[string]any{"id": accB.ID})
	if _, err := service.Action(ctx, "accounts.switch", swPayload); err != nil {
		t.Fatalf("switch: %v", err)
	}
	if !pausedDuringWrite || !autoPausedDuringWrite {
		t.Fatalf("expected scheduler and automation paused during switch (sched=%v, auto=%v)", pausedDuringWrite, autoPausedDuringWrite)
	}
	if pauser.paused.Load() != 0 || service.isAutomationPausedForSwitch() {
		t.Fatalf("expected scheduler and automation resumed after switch")
	}
}

func savedAccountSecret(t *testing.T, ctx context.Context, service *NativeService, vault *credentials.Vault, accountID string) []byte {
	t.Helper()
	row, err := service.loadAccountRow(ctx, accountID)
	if err != nil {
		t.Fatalf("load account row for %s: %v", accountID, err)
	}
	raw, err := vault.KimiAccountStore().Get(ctx, accountVaultRefForVersion(row.ID, row.CredentialVersion))
	if err != nil {
		t.Fatalf("read saved secret for %s: %v", accountID, err)
	}
	return raw
}

func accountRowForTest(t *testing.T, ctx context.Context, service *NativeService, userID string) accountRow {
	t.Helper()
	row, err := service.loadAccountRowByUserID(ctx, userID)
	if err != nil {
		t.Fatalf("load account row for %s: %v", userID, err)
	}
	return row
}

// saveAccountUnderOAuthKey stores one account while the official provider points
// at oauthKey, so the saved record and its credential file carry that key.
func saveAccountUnderOAuthKey(t *testing.T, service *NativeService, fake *fakeAccountKAP, oauthKey, accessToken, refreshToken, label string) AccountSummary {
	t.Helper()
	ctx := context.Background()
	fake.mu.Lock()
	fake.oauthKey = oauthKey
	fake.tokens[accessToken] = AccountProfile{UserID: "uid-" + oauthKey, Nickname: label, Plan: "Free", Region: "cn"}
	fake.mu.Unlock()
	if err := fake.writeDiskTokenFor(oauthKey, accessToken, refreshToken, time.Now().Add(time.Hour).Unix()); err != nil {
		t.Fatal(err)
	}
	payload, _ := json.Marshal(map[string]string{"label": label})
	raw, err := service.Action(ctx, "accounts.saveCurrent", payload)
	if err != nil {
		t.Fatalf("save account for %s: %v", oauthKey, err)
	}
	return raw.(AccountSummary)
}

func TestAccountSwitchKeepsOAuthKeysIsolated(t *testing.T) {
	ctx := context.Background()
	staleToken := "tok-stale-target"

	for _, tc := range []struct {
		name       string
		rollback   bool
		wantErrKey string
	}{
		{name: "switches to a different OAuth key"},
		{name: "rolls back a different OAuth key switch", rollback: true, wantErrKey: "客户端进程号发生变化"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			service, fake, vault := newAccountTestService(t)
			accA := saveAccountUnderOAuthKey(t, service, fake, "account-a", "tok-a-v1", "ref-a-v1", "主号A")
			accB := saveAccountUnderOAuthKey(t, service, fake, "account-b", "tok-b-v1", "ref-b-v1", "备号B")
			if _, err := service.db.Exec(`UPDATE kimi_accounts SET base_url=?,oauth_host=? WHERE id=?`, "https://old.example/v1", "https://old-oauth.example", accA.ID); err != nil {
				t.Fatal(err)
			}
			if _, err := service.db.Exec(`UPDATE kimi_accounts SET base_url=?,oauth_host='' WHERE id=?`, "https://target.example/v1", accB.ID); err != nil {
				t.Fatal(err)
			}
			var targetSecret storedKimiAccountSecret
			if err := json.Unmarshal(savedAccountSecret(t, ctx, service, vault, accB.ID), &targetSecret); err != nil {
				t.Fatal(err)
			}
			targetSecret.BaseURL = "https://target.example/v1"
			targetSecret.OAuthHost = ""
			targetSecretJSON, err := json.Marshal(targetSecret)
			if err != nil {
				t.Fatal(err)
			}
			rowB, err := service.loadAccountRow(ctx, accB.ID)
			if err != nil {
				t.Fatal(err)
			}
			if err := vault.KimiAccountStore().Put(ctx, accountVaultRefForVersion(rowB.ID, rowB.CredentialVersion), targetSecretJSON); err != nil {
				t.Fatal(err)
			}
			fake.mu.Lock()
			fake.baseURL = "https://old.example/v1"
			fake.oauthHost = "https://old-oauth.example"
			fake.legacyHost = "https://old-oauth.example"
			fake.mu.Unlock()

			// The target path already holds a resolvable token for another account.
			fake.mu.Lock()
			fake.tokens[staleToken] = AccountProfile{UserID: "uid-stale", Nickname: "旧账号"}
			fake.mu.Unlock()
			if err := fake.writeDiskTokenFor("account-b", staleToken, "ref-stale", time.Now().Add(time.Hour).Unix()); err != nil {
				t.Fatal(err)
			}
			// Restore A as the account the official client currently uses, with a token
			// rotated after A was saved: a re-snapshot may update A's record, and a
			// rollback must put the stored record back exactly.
			fake.mu.Lock()
			fake.oauthKey = "account-a"
			fake.tokens["tok-a-v2"] = AccountProfile{UserID: "uid-account-a", Nickname: "主号A", Plan: "Free", Region: "cn"}
			fake.mu.Unlock()
			if err := fake.writeDiskTokenFor("account-a", "tok-a-v2", "ref-a-v2", time.Now().Add(time.Hour).Unix()); err != nil {
				t.Fatal(err)
			}
			targetBytes, err := os.ReadFile(fake.credPathFor("account-b"))
			if err != nil {
				t.Fatal(err)
			}
			currentBytes, err := os.ReadFile(fake.credPathFor("account-a"))
			if err != nil {
				t.Fatal(err)
			}
			secretBefore := savedAccountSecret(t, ctx, service, vault, accA.ID)
			if !bytes.Contains(secretBefore, []byte("tok-a-v1")) {
				t.Fatalf("saved account A record does not start from the pre-rotation token: %s", secretBefore)
			}
			rowBefore := accountRowForTest(t, ctx, service, accA.UserID)

			if tc.rollback {
				service.hostPIDProvider = func() int { return 9999 }
			}
			warmAt := time.Now().UTC()
			if err := service.saveSessionKeepAlive(ctx, sessionKeepAliveRecord{
				SessionID: "pinned-session", Mode: IdleModeDefault, TargetCount: 2, LastKeepAliveAt: warmAt.Format(time.RFC3339Nano),
				BindingJSON: `{"pinned":true,"pinnedDurationMinutes":240}`,
			}, warmAt); err != nil {
				t.Fatal(err)
			}
			payload, _ := json.Marshal(map[string]any{"id": accB.ID, "expectedPid": 4242})
			_, switchErr := service.Action(ctx, "accounts.switch", payload)
			if tc.rollback {
				if switchErr == nil || !strings.Contains(switchErr.Error(), tc.wantErrKey) || !strings.Contains(switchErr.Error(), "已自动恢复原账号") {
					t.Fatalf("switch error = %v", switchErr)
				}
				if after := savedAccountSecret(t, ctx, service, vault, accA.ID); !bytes.Equal(after, secretBefore) {
					t.Fatalf("outgoing account record was not restored:\nbefore=%s\nafter=%s", secretBefore, after)
				}
				if after := accountRowForTest(t, ctx, service, accA.UserID); after != rowBefore {
					t.Fatalf("outgoing account row was not restored:\nbefore=%+v\nafter=%+v", rowBefore, after)
				}
				if after, err := os.ReadFile(fake.credPathFor("account-b")); err != nil || !bytes.Equal(after, targetBytes) {
					t.Fatalf("target credential file was not restored: %v", err)
				}
				if after, err := os.ReadFile(fake.credPathFor("account-a")); err != nil || !bytes.Equal(after, currentBytes) {
					t.Fatalf("current credential file changed during rollback: %v", err)
				}
				if key, host, baseURL, exists, cfgErr := service.readManagedProviderConfig(ctx); cfgErr != nil || !exists || key != "account-a" || host != "https://old-oauth.example" || baseURL != "https://old.example/v1" {
					t.Fatalf("provider config after rollback = key %q host %q base %q (exists=%t, err=%v)", key, host, baseURL, exists, cfgErr)
				}
				if _, err := os.Lstat(fake.credPathFor("account-b") + ".ekd-bak"); !errors.Is(err, os.ErrNotExist) {
					t.Fatalf("recovery backup still present after complete rollback: %v", err)
				}
				return
			}
			if switchErr != nil {
				t.Fatalf("switch: %v", switchErr)
			}
			rec, err := service.loadSessionKeepAlive(ctx, "pinned-session")
			pin, _ := parseKeepAliveLeaseBinding(rec.BindingJSON)
			if err != nil || rec.LastKeepAliveAt != "" || !pin.Pinned || pin.PinnedDurationMinutes != 240 {
				t.Fatalf("account switch must clear cached warmth and preserve the pin: %+v, %v", rec, err)
			}
			// The stale token that lived at account-b.json must never reach A's record,
			// and A's rotated disk token must reach it only through A's own record.
			if after := savedAccountSecret(t, ctx, service, vault, accA.ID); bytes.Contains(after, []byte(staleToken)) {
				t.Fatalf("outgoing account record received the target path's stale token")
			}
			if after := savedAccountSecret(t, ctx, service, vault, accA.ID); !bytes.Contains(after, []byte("tok-a-v2")) {
				t.Fatalf("outgoing account record was not re-snapshotted from its own credential file: %s", after)
			}
			if after, err := os.ReadFile(fake.credPathFor("account-a")); err != nil || !bytes.Equal(after, currentBytes) {
				t.Fatalf("current credential file changed: %v", err)
			}
			if got := fake.readDiskTokenFor(t, "account-b").AccessToken; got != "tok-b-v1" {
				t.Fatalf("target file token = %q, want tok-b-v1", got)
			}
			if key, host, baseURL, exists, cfgErr := service.readManagedProviderConfig(ctx); cfgErr != nil || !exists || key != "account-b" || host != "" || baseURL != "https://target.example/v1" {
				t.Fatalf("provider config after switch = key %q host %q base %q (exists=%t, err=%v)", key, host, baseURL, exists, cfgErr)
			}
			if fake.legacyHost != "" {
				t.Fatalf("legacy OAuth host survived the switch: %q", fake.legacyHost)
			}
			if _, err := os.Lstat(fake.credPathFor("account-b") + ".ekd-bak"); !errors.Is(err, os.ErrNotExist) {
				t.Fatalf("recovery backup still present after successful switch: %v", err)
			}
		})
	}
}

func TestDirectVaultResetClearsAccountRecordsAndPendingFlows(t *testing.T) {
	service, fake, vault := newAccountTestService(t)
	saveTwoTestAccounts(t, service, fake)
	service.accountMu.Lock()
	service.addFlow = &AccountAddFlow{Active: true}
	service.pendingSwitch = &pendingSwitchState{cancel: func() {}}
	service.accountMu.Unlock()
	if err := vault.Reset(context.Background()); err != nil {
		t.Fatal(err)
	}
	state, err := service.accountsList(context.Background(), nil)
	if err != nil {
		t.Fatal(err)
	}
	if len(state.Accounts) != 0 || state.PendingSwitch != nil || state.AddFlow != nil {
		t.Fatalf("direct vault reset left stale account state: %+v", state)
	}
	var count int
	if err := service.db.QueryRow(`SELECT COUNT(*) FROM kimi_accounts`).Scan(&count); err != nil || count != 0 {
		t.Fatalf("account metadata count=%d err=%v", count, err)
	}
}

func TestAccountSwitchRollsBackDatabaseOnSameOAuthKey(t *testing.T) {
	ctx := context.Background()
	service, fake, vault := newAccountTestService(t)
	accA, accB := saveTwoTestAccounts(t, service, fake)

	// The official client rotated A's token while the user was still signed in.
	if err := fake.writeDiskTokenFor(defaultManagedOAuthKey, "tok-a-v2", "ref-a-v2", time.Now().Add(time.Hour).Unix()); err != nil {
		t.Fatal(err)
	}
	fake.mu.Lock()
	fake.tokens["tok-a-v2"] = AccountProfile{UserID: "uid-a", Nickname: "账号A", Plan: "Moderato", Region: "cn"}
	fake.mu.Unlock()
	diskBefore, err := os.ReadFile(fake.credPath())
	if err != nil {
		t.Fatal(err)
	}
	storedABefore := savedAccountSecret(t, ctx, service, vault, accA.ID)
	storedBBefore := savedAccountSecret(t, ctx, service, vault, accB.ID)
	rowABefore := accountRowForTest(t, ctx, service, accA.UserID)
	rowBBefore := accountRowForTest(t, ctx, service, accB.UserID)

	service.hostPIDProvider = func() int { return 9999 }
	payload, _ := json.Marshal(map[string]any{"id": accB.ID, "expectedPid": 4242})
	if _, err := service.Action(ctx, "accounts.switch", payload); err == nil || !strings.Contains(err.Error(), "已自动恢复原账号") {
		t.Fatalf("switch error = %v", err)
	}

	if after := savedAccountSecret(t, ctx, service, vault, accA.ID); !bytes.Equal(after, storedABefore) {
		t.Fatalf("account A record was not restored after rollback:\nbefore=%s\nafter=%s", storedABefore, after)
	}
	if after := savedAccountSecret(t, ctx, service, vault, accB.ID); !bytes.Equal(after, storedBBefore) {
		t.Fatalf("account B record changed during rollback")
	}
	if after := accountRowForTest(t, ctx, service, accA.UserID); after != rowABefore {
		t.Fatalf("account A row was not restored:\nbefore=%+v\nafter=%+v", rowABefore, after)
	}
	if after := accountRowForTest(t, ctx, service, accB.UserID); after != rowBBefore {
		t.Fatalf("account B row was not restored:\nbefore=%+v\nafter=%+v", rowBBefore, after)
	}
	if after, err := os.ReadFile(fake.credPath()); err != nil || !bytes.Equal(after, diskBefore) {
		t.Fatalf("credential file was not restored: %v", err)
	}
	if _, err := os.Lstat(fake.credPath() + ".ekd-bak"); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("recovery backup still present after complete rollback: %v", err)
	}
}

func TestAccountSwitchRollsBackOnResnapshotFailure(t *testing.T) {
	ctx := context.Background()
	service, fake, vault := newAccountTestService(t)
	accA, accB := saveTwoTestAccounts(t, service, fake)

	if err := fake.writeDiskTokenFor(defaultManagedOAuthKey, "tok-a-v2", "ref-a-v2", time.Now().Add(time.Hour).Unix()); err != nil {
		t.Fatal(err)
	}
	fake.mu.Lock()
	fake.tokens["tok-a-v2"] = AccountProfile{UserID: "uid-a", Nickname: "账号A", Plan: "Moderato", Region: "cn"}
	fake.mu.Unlock()
	diskBefore, err := os.ReadFile(fake.credPath())
	if err != nil {
		t.Fatal(err)
	}
	storedABefore := savedAccountSecret(t, ctx, service, vault, accA.ID)
	rowABefore := accountRowForTest(t, ctx, service, accA.UserID)

	// Fail CAS UPDATE (used by upsertAccountWithSecret when credential_version rotates) while allowing restoreAccountRecord (same credential_version).
	if _, err := service.db.ExecContext(ctx, `CREATE TRIGGER fail_kimi_accounts_insert BEFORE UPDATE ON kimi_accounts WHEN NEW.credential_version <> OLD.credential_version AND NEW.credential_version <> '' BEGIN SELECT RAISE(ABORT, 'injected upsert failure'); END;`); err != nil {
		t.Fatal(err)
	}

	payload, _ := json.Marshal(map[string]any{"id": accB.ID, "expectedPid": 4242})
	_, switchErr := service.Action(ctx, "accounts.switch", payload)
	if switchErr == nil || !strings.Contains(switchErr.Error(), "切换前更新当前账号凭据快照失败") || !strings.Contains(switchErr.Error(), "已自动恢复原账号") {
		t.Fatalf("switch error = %v", switchErr)
	}
	if after := savedAccountSecret(t, ctx, service, vault, accA.ID); !bytes.Equal(after, storedABefore) {
		t.Fatalf("account A vault secret was not restored after resnapshot failure:\nbefore=%s\nafter=%s", storedABefore, after)
	}
	if after := accountRowForTest(t, ctx, service, accA.UserID); after != rowABefore {
		t.Fatalf("account A row was not restored after resnapshot failure:\nbefore=%+v\nafter=%+v", rowABefore, after)
	}
	if after, err := os.ReadFile(fake.credPath()); err != nil || !bytes.Equal(after, diskBefore) {
		t.Fatalf("credential file changed after pre-write rollback: %v", err)
	}
	if _, err := os.Lstat(fake.credPath() + ".ekd-bak"); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("recovery backup still present after resnapshot rollback: %v", err)
	}
}

func TestAccountSwitchIgnoresStaleOpenBackgroundWhenKAPReportsIdle(t *testing.T) {
	ctx := context.Background()
	service, fake, _ := newAccountTestService(t)
	_, accB := saveTwoTestAccounts(t, service, fake)

	store, err := service.cacheStore()
	if err != nil {
		t.Fatalf("cacheStore: %v", err)
	}
	if _, err := service.db.ExecContext(ctx, `INSERT INTO cache_live(session_id,open_background,blocked,last_user_prompt,updated_at) VALUES('sess-1',2,0,'',?) ON CONFLICT(session_id) DO UPDATE SET open_background=2`, time.Now().UTC().Format(time.RFC3339Nano)); err != nil {
		t.Fatalf("seed stale cache_live: %v", err)
	}
	_ = store

	// Modern KAP explicitly reports activity="idle": stale open_background on disk must not block switching.
	fake.mu.Lock()
	fake.sessions[0]["activity"] = "idle"
	fake.sessions[0]["busy"] = false
	fake.sessions[0]["main_turn_active"] = false
	fake.sessions[0]["pending_interaction"] = "none"
	fake.mu.Unlock()

	prePayload, _ := json.Marshal(map[string]any{"id": accB.ID})
	preRaw, err := service.Action(ctx, "accounts.switchPreflight", prePayload)
	if err != nil {
		t.Fatalf("switchPreflight(idle): %v", err)
	}
	pre := preRaw.(AccountSwitchPreflight)
	if len(pre.BusySessions) != 0 || !pre.CanSwitch || !pre.CanForceSwitch {
		t.Fatalf("expected idle session to ignore stale open_background, got %+v", pre)
	}

	// When KAP explicitly reports activity="background", preflight should report background subagent running.
	fake.mu.Lock()
	fake.sessions[0]["activity"] = "background"
	fake.mu.Unlock()
	preRaw, err = service.Action(ctx, "accounts.switchPreflight", prePayload)
	if err != nil {
		t.Fatalf("switchPreflight(background): %v", err)
	}
	pre = preRaw.(AccountSwitchPreflight)
	if len(pre.BusySessions) != 1 || pre.BusySessions[0].Reason != "有后台子代理正在运行" || pre.CanSwitch || !pre.CanForceSwitch {
		t.Fatalf("unexpected preflight for background activity: %+v", pre)
	}

	// Switch succeeds cleanly once KAP reports idle again without needing force.
	fake.mu.Lock()
	fake.sessions[0]["activity"] = "idle"
	fake.mu.Unlock()
	swPayload, _ := json.Marshal(map[string]any{"id": accB.ID})
	swRaw, err := service.Action(ctx, "accounts.switch", swPayload)
	if err != nil {
		t.Fatalf("accounts.switch when idle with stale cache_live: %v", err)
	}
	sw := swRaw.(AccountSwitchResult)
	if !sw.Switched || fake.readDiskToken(t).AccessToken != "tok-acc-b-secret-1" {
		t.Fatalf("expected clean switch to B, got %+v", sw)
	}
}

func TestAccountSwitchSavesUnsavedCurrentAccountBeforeOverwriting(t *testing.T) {
	ctx := context.Background()
	service, fake, _ := newAccountTestService(t)
	accA, accB := saveTwoTestAccounts(t, service, fake)

	fake.mu.Lock()
	fake.tokens["{{SECRET_n3wunsaved}}"] = AccountProfile{UserID: "uid-new", Nickname: "新登录账号", Email: "new@example.com", Plan: "Moderato"}
	fake.mu.Unlock()
	if err := fake.writeDiskTokenFor(fake.oauthKey, "{{SECRET_n3wunsaved}}", "ref-new-unsaved", time.Now().Add(time.Hour).Unix()); err != nil {
		t.Fatal(err)
	}

	payload, _ := json.Marshal(map[string]any{"id": accB.ID})
	raw, err := service.Action(ctx, "accounts.switch", payload)
	if err != nil {
		t.Fatalf("accounts.switch: %v", err)
	}
	if sw := raw.(AccountSwitchResult); !sw.Switched {
		t.Fatalf("expected switch to succeed: %+v", sw)
	}

	saved, err := service.loadAccountRowByUserID(ctx, "uid-new")
	if err != nil {
		t.Fatalf("unsaved current account was not persisted: %v", err)
	}
	if saved.Label != "新登录账号" {
		t.Fatalf("expected nickname fallback label, got %q", saved.Label)
	}
	vault := service.currentAccountVault()
	secret, err := vault.Get(ctx, accountVaultRefForVersion(saved.ID, saved.CredentialVersion))
	if err != nil {
		t.Fatalf("read saved secret: %v", err)
	}
	var stored storedKimiAccountSecret
	if err := json.Unmarshal(secret, &stored); err != nil {
		t.Fatal(err)
	}
	fields, err := parseRawTokenFields(stored.RawCredential)
	if err != nil || fields.AccessToken != "{{SECRET_n3wunsaved}}" {
		t.Fatalf("unsaved account token was not preserved: %+v %v", fields, err)
	}
	if saved.ID == accA.ID || saved.ID == accB.ID {
		t.Fatalf("unexpected id reuse: %s", saved.ID)
	}
}

func TestAccountSwitchRollbackRemovesAutoSavedCurrentAccount(t *testing.T) {
	ctx := context.Background()
	service, fake, _ := newAccountTestService(t)
	_, accB := saveTwoTestAccounts(t, service, fake)

	fake.mu.Lock()
	fake.tokens["{{SECRET_n3wunsaved}}"] = AccountProfile{UserID: "uid-new", Nickname: "新登录账号", Plan: "Moderato"}
	fake.mu.Unlock()
	if err := fake.writeDiskTokenFor(fake.oauthKey, "{{SECRET_n3wunsaved}}", "ref-new-unsaved", time.Now().Add(time.Hour).Unix()); err != nil {
		t.Fatal(err)
	}
	service.writeAccountFileHook = func(string, []byte) error { return errors.New("simulated disk full") }

	payload, _ := json.Marshal(map[string]any{"id": accB.ID})
	if _, err := service.Action(ctx, "accounts.switch", payload); err == nil {
		t.Fatal("expected write failure")
	}
	if _, err := service.loadAccountRowByUserID(ctx, "uid-new"); !errors.Is(err, sql.ErrNoRows) {
		t.Fatalf("auto-saved account survived rollback: %v", err)
	}
}

func TestQueuedAccountSwitchCancelledBeforeRunDoesNotSwitch(t *testing.T) {
	ctx := context.Background()
	service, fake, _ := newAccountTestService(t)
	_, accB := saveTwoTestAccounts(t, service, fake)

	fake.mu.Lock()
	fake.sessions[0]["activity"] = "turn"
	fake.sessions[0]["busy"] = true
	fake.sessions[0]["main_turn_active"] = true
	fake.mu.Unlock()

	queuePayload, _ := json.Marshal(map[string]any{"id": accB.ID, "waitUntilIdle": true})
	rawQueued, err := service.Action(ctx, "accounts.switch", queuePayload)
	if err != nil {
		t.Fatalf("queue: %v", err)
	}
	if queued := rawQueued.(AccountSwitchResult); !queued.Queued {
		t.Fatalf("expected queued result: %+v", queued)
	}
	if _, err := service.Action(ctx, "accounts.cancelPending", nil); err != nil {
		t.Fatalf("cancelPending: %v", err)
	}
	fake.mu.Lock()
	fake.sessions[0]["activity"] = "idle"
	fake.sessions[0]["busy"] = false
	fake.sessions[0]["main_turn_active"] = false
	fake.mu.Unlock()

	deadline := time.Now().Add(3 * time.Second)
	for time.Now().Before(deadline) {
		if got := fake.readDiskToken(t).AccessToken; got != "tok-acc-a-secret-1" {
			t.Fatalf("cancelled queued switch still switched accounts: %s", got)
		}
		time.Sleep(100 * time.Millisecond)
	}
}

func TestAccountSwitchForceWhileBusySucceedsAndCancelsPending(t *testing.T) {
	ctx := context.Background()
	service, fake, _ := newAccountTestService(t)
	_, accB := saveTwoTestAccounts(t, service, fake)

	fake.mu.Lock()
	fake.sessions[0]["activity"] = "turn"
	fake.sessions[0]["busy"] = true
	fake.sessions[0]["main_turn_active"] = true
	fake.mu.Unlock()

	prePayload, _ := json.Marshal(map[string]any{"id": accB.ID})
	preRaw, err := service.Action(ctx, "accounts.switchPreflight", prePayload)
	if err != nil {
		t.Fatalf("switchPreflight: %v", err)
	}
	pre := preRaw.(AccountSwitchPreflight)
	if pre.CanSwitch || !pre.CanForceSwitch || len(pre.BusySessions) != 1 {
		t.Fatalf("expected CanSwitch=false CanForceSwitch=true BusySessions=1, got %+v", pre)
	}

	// Default switch without force still pauses with ACCOUNT_SWITCH_BUSY.
	defaultPayload, _ := json.Marshal(map[string]any{"id": accB.ID})
	_, err = service.Action(ctx, "accounts.switch", defaultPayload)
	var nativeErr *NativeError
	if !errors.As(err, &nativeErr) || nativeErr.Code != "ACCOUNT_SWITCH_BUSY" {
		t.Fatalf("expected ACCOUNT_SWITCH_BUSY without force, got %v", err)
	}

	// Force without confirmForce when busy must reject with CONFIRMATION_STALE (HTTP 409).
	unconfirmedForcePayload, _ := json.Marshal(map[string]any{"id": accB.ID, "force": true})
	_, unconfirmedErr := service.Action(ctx, "accounts.switch", unconfirmedForcePayload)
	var staleErr *NativeError
	if !errors.As(unconfirmedErr, &staleErr) || staleErr.Code != "CONFIRMATION_STALE" || staleErr.Status != http.StatusConflict {
		t.Fatalf("expected 409 CONFIRMATION_STALE for force without confirmForce, got %v", unconfirmedErr)
	}

	// Queue a pending switch, then force-switch with confirmForce: true and ensure the queue is cleared.
	queuePayload, _ := json.Marshal(map[string]any{"id": accB.ID, "waitUntilIdle": true})
	if _, err := service.Action(ctx, "accounts.switch", queuePayload); err != nil {
		t.Fatalf("queue waitUntilIdle: %v", err)
	}
	forcePayload, _ := json.Marshal(map[string]any{"id": accB.ID, "force": true, "confirmForce": true})
	swRaw, err := service.Action(ctx, "accounts.switch", forcePayload)
	if err != nil {
		t.Fatalf("force switch while busy: %v", err)
	}
	sw := swRaw.(AccountSwitchResult)
	if !sw.Switched || sw.Queued {
		t.Fatalf("expected immediate switched result, got %+v", sw)
	}
	if got := fake.readDiskToken(t).AccessToken; got != "tok-acc-b-secret-1" {
		t.Fatalf("expected disk token switched to B, got %s", got)
	}
	foundForceWarning := false
	for _, w := range sw.Warnings {
		if strings.Contains(w, "强制切换") {
			foundForceWarning = true
			break
		}
	}
	if !foundForceWarning {
		t.Fatalf("expected forced switch warning in %+v", sw.Warnings)
	}
	stateRaw, err := service.Action(ctx, "accounts.list", nil)
	if err != nil {
		t.Fatalf("accounts.list: %v", err)
	}
	if state := stateRaw.(AccountsState); state.PendingSwitch != nil {
		t.Fatalf("expected pendingSwitch cleared after force switch, got %+v", state.PendingSwitch)
	}
}

func TestKeepAliveIgnoresStaleOpenBackgroundWhenKAPReportsIdle(t *testing.T) {
	ctx := context.Background()
	service, fake, _ := newAccountTestService(t)
	if _, err := service.cacheStore(); err != nil {
		t.Fatalf("cacheStore: %v", err)
	}

	if _, err := service.db.ExecContext(ctx, `INSERT INTO cache_live(session_id,open_background,blocked,last_user_prompt,updated_at) VALUES('sess-1',2,1,'',?) ON CONFLICT(session_id) DO UPDATE SET open_background=2,blocked=1`, time.Now().UTC().Format(time.RFC3339Nano)); err != nil {
		t.Fatalf("seed stale cache_live: %v", err)
	}

	fake.mu.Lock()
	fake.sessions[0]["activity"] = "idle"
	fake.sessions[0]["busy"] = false
	fake.sessions[0]["main_turn_active"] = false
	fake.sessions[0]["pending_interaction"] = "none"
	fake.mu.Unlock()

	if err := service.syncAutomationSessions(ctx, time.Now().UTC()); err != nil {
		t.Fatalf("sync automation sessions: %v", err)
	}
	snapshot, ok := service.automationSnapshot("sess-1")
	if !ok {
		t.Fatal("missing native session snapshot")
	}
	live := service.automationLive(ctx, snapshot)
	if idleKeepAliveBlocked(snapshot, live) {
		t.Fatalf("stale cache_live blocked an officially idle session: %+v", live)
	}
}

// A queued switch that sees a session become busy again must keep waiting in the
// same queue entry instead of silently dropping the request. The window is
// reproduced directly: the queue is set up, then the switch runs while busy.
func TestQueuedAccountSwitchRetriesAfterBecomingBusyAgain(t *testing.T) {
	service, fake, _ := newAccountTestService(t)
	_, accB := saveTwoTestAccounts(t, service, fake)

	fake.mu.Lock()
	fake.sessions[0]["activity"] = "turn"
	fake.sessions[0]["busy"] = true
	fake.sessions[0]["main_turn_active"] = true
	fake.mu.Unlock()

	watchCtx, cancelWatch := context.WithCancel(service.ctx)
	defer cancelWatch()
	service.accountMu.Lock()
	service.switchSeq = 41
	seq := service.switchSeq
	service.pendingSwitch = &pendingSwitchState{
		info:   AccountPendingSwitch{TargetID: accB.ID},
		seq:    seq,
		cancel: cancelWatch,
	}
	service.accountMu.Unlock()

	// A busy attempt must not consume the queue entry or cancel its watch context.
	attemptCtx, attemptCancel := context.WithTimeout(watchCtx, 5*time.Second)
	_, err := service.executeAccountSwitch(attemptCtx, accB.ID, false, false, 0, seq)
	attemptCancel()
	var native *NativeError
	if !errors.As(err, &native) || native.Code != "ACCOUNT_SWITCH_BUSY" {
		t.Fatalf("expected ACCOUNT_SWITCH_BUSY, got %v", err)
	}
	if watchCtx.Err() != nil {
		t.Fatal("a busy retry cancelled the queue watch context")
	}
	service.accountMu.Lock()
	pendingIntact := service.pendingSwitch != nil && service.pendingSwitch.seq == seq
	service.accountMu.Unlock()
	if !pendingIntact {
		t.Fatal("a busy retry consumed the pending switch")
	}

	// Once idle, the same queue entry can still perform the switch.
	fake.mu.Lock()
	fake.sessions[0]["activity"] = "idle"
	fake.sessions[0]["busy"] = false
	fake.sessions[0]["main_turn_active"] = false
	fake.mu.Unlock()

	retryCtx, retryCancel := context.WithTimeout(watchCtx, 10*time.Second)
	result, err := service.executeAccountSwitch(retryCtx, accB.ID, false, false, 0, seq)
	retryCancel()
	if err != nil {
		t.Fatalf("retry after idle: %v", err)
	}
	if !result.Switched {
		t.Fatalf("retry did not switch: %+v", result)
	}
	if got := fake.readDiskToken(t).AccessToken; got != "tok-acc-b-secret-1" {
		t.Fatalf("disk token after retry = %s", got)
	}
	service.accountMu.Lock()
	cleared := service.pendingSwitch == nil
	service.accountMu.Unlock()
	if !cleared {
		t.Fatal("successful switch did not clear the pending slot")
	}
}

func TestPendingSwitchMatchingIsScopedToSeq(t *testing.T) {
	service, _, _ := newAccountTestService(t)
	_, cancelFirst := context.WithCancel(service.ctx)
	defer cancelFirst()
	_, cancelSecond := context.WithCancel(service.ctx)
	defer cancelSecond()

	service.accountMu.Lock()
	service.switchSeq = 7
	service.pendingSwitch = &pendingSwitchState{
		info:   AccountPendingSwitch{TargetID: "acc_target"},
		seq:    7,
		cancel: cancelSecond,
	}
	service.accountMu.Unlock()

	// A stale watcher for the same target must not touch the newer request.
	service.cancelPendingSwitchIfSeq(6)
	service.accountMu.Lock()
	stillPending := service.pendingSwitch != nil && service.pendingSwitch.seq == 7
	service.accountMu.Unlock()
	if !stillPending {
		t.Fatal("a stale sequence cancelled a newer request for the same target")
	}

	// A stale read-only validation must be rejected without consuming the slot.
	if err := service.validateQueuedSwitch(context.Background(), 6, "acc_target"); !errors.Is(err, errAccountSwitchSuperseded) {
		t.Fatalf("stale validation error = %v", err)
	}
	service.accountMu.Lock()
	stillPending = service.pendingSwitch != nil && service.pendingSwitch.seq == 7
	service.accountMu.Unlock()
	if !stillPending {
		t.Fatal("a rejected validation consumed the pending slot")
	}

	// A cancelled watch context must not be able to start the switch.
	cancelFirst()
	supersededCtx, supersededCancel := context.WithCancel(service.ctx)
	supersededCancel()
	if err := service.validateQueuedSwitch(supersededCtx, 7, "acc_target"); !errors.Is(err, errAccountSwitchSuperseded) {
		t.Fatalf("cancelled watch error = %v", err)
	}

	// Owning sequence consumes exactly its own entry.
	if _, err := service.consumeQueuedSwitch(context.Background(), 7, "acc_target"); err != nil {
		t.Fatalf("consume own sequence: %v", err)
	}
	service.accountMu.Lock()
	cleared := service.pendingSwitch == nil
	service.accountMu.Unlock()
	if !cleared {
		t.Fatal("owning sequence did not clear the pending slot")
	}
}

// Rollback must not delete the metadata row when the ciphertext could not be
// removed, or the secret becomes an orphan nothing can reach.
func TestDeleteAccountRecordKeepsRowWhenVaultDeleteFails(t *testing.T) {
	ctx := context.Background()
	service, fake, vault := newAccountTestService(t)
	accA, _ := saveTwoTestAccounts(t, service, fake)

	vault.Lock()
	err := service.deleteAccountRecord(ctx, accA.ID)
	if err == nil {
		t.Fatal("delete succeeded while the vault was locked")
	}
	if _, rowErr := service.loadAccountRow(ctx, accA.ID); rowErr != nil {
		t.Fatalf("metadata row was deleted without removing the secret: %v", rowErr)
	}

	if unlockErr := vault.Unlock(ctx, "test-passphrase-1234"); unlockErr != nil {
		t.Fatal(unlockErr)
	}
	rowABeforeDelete, err := service.loadAccountRow(ctx, accA.ID)
	if err != nil {
		t.Fatalf("load row A: %v", err)
	}
	if err := service.deleteAccountRecord(ctx, accA.ID); err != nil {
		t.Fatalf("delete after unlock: %v", err)
	}
	if _, rowErr := service.loadAccountRow(ctx, accA.ID); !errors.Is(rowErr, sql.ErrNoRows) {
		t.Fatalf("metadata row survived a successful delete: %v", rowErr)
	}
	if exists, existsErr := vault.KimiAccountStore().Exists(ctx, accountVaultRefForVersion(accA.ID, rowABeforeDelete.CredentialVersion)); existsErr != nil || exists {
		t.Fatalf("ciphertext survived delete: exists=%v err=%v", exists, existsErr)
	}
}

func TestUpsertAccountWithSecretCASPreservesOldSecretOnFailure(t *testing.T) {
	ctx := context.Background()
	service, fake, vault := newAccountTestService(t)
	accA, _ := saveTwoTestAccounts(t, service, fake)
	rowBefore, err := service.loadAccountRow(ctx, accA.ID)
	if err != nil {
		t.Fatal(err)
	}
	oldSecretBefore := savedAccountSecret(t, ctx, service, vault, accA.ID)

	if _, err := service.db.ExecContext(ctx, `CREATE TRIGGER fail_cas_update BEFORE UPDATE ON kimi_accounts WHEN NEW.credential_version <> OLD.credential_version BEGIN SELECT RAISE(ABORT, 'injected cas failure'); END;`); err != nil {
		t.Fatal(err)
	}
	rotatedRaw, _ := json.Marshal(map[string]any{
		"access_token":  "tok-acc-a-rotated-cas-fail",
		"refresh_token": "ref-acc-a-rotated-cas-fail",
		"expires_at":    time.Now().Add(2 * time.Hour).Unix(),
		"token_type":    "Bearer",
	})
	_, upsertErr := service.upsertAccountWithSecret(ctx, &AccountProfile{UserID: accA.UserID, Nickname: "账号A"}, rotatedRaw, defaultManagedOAuthKey, "", defaultManagedBaseURL, accA.Label)
	if upsertErr == nil {
		t.Fatal("expected CAS update to fail")
	}

	rowAfter, err := service.loadAccountRow(ctx, accA.ID)
	if err != nil {
		t.Fatal(err)
	}
	if rowAfter.CredentialVersion != rowBefore.CredentialVersion {
		t.Fatalf("credential_version changed on failed CAS: %q -> %q", rowBefore.CredentialVersion, rowAfter.CredentialVersion)
	}
	oldSecretAfter := savedAccountSecret(t, ctx, service, vault, accA.ID)
	if !bytes.Equal(oldSecretBefore, oldSecretAfter) {
		t.Fatalf("old committed vault secret was modified or deleted on failed CAS")
	}
	// Verify no orphaned rotated ref leaked in vault.
	var orphanCount int
	if err := service.db.QueryRowContext(ctx, `SELECT COUNT(*) FROM vault_kimi_accounts WHERE ref LIKE ? AND ref <> ?`,
		accountVaultRef(accA.ID)+"/%", accountVaultRefForVersion(accA.ID, rowBefore.CredentialVersion)).Scan(&orphanCount); err != nil {
		t.Fatal(err)
	}
	if orphanCount != 0 {
		t.Fatalf("orphaned failed CAS ref remained in vault: count=%d", orphanCount)
	}
}

func TestSaveCurrentAccountRejectsMissingManagedConfig(t *testing.T) {
	ctx := context.Background()
	service, fake, _ := newAccountTestService(t)
	fake.mu.Lock()
	fake.tokens["tok-missing-cfg"] = AccountProfile{UserID: "uid-missing-cfg", Nickname: "NoCfg"}
	fake.hasManaged = false
	fake.mu.Unlock()
	fake.writeDiskToken(t, "tok-missing-cfg", "ref-missing-cfg", time.Now().Add(time.Hour).Unix())

	if _, err := service.Action(ctx, "accounts.saveCurrent", json.RawMessage(`{"label":"NoCfg"}`)); err == nil {
		t.Fatal("expected saveCurrent to reject missing managed:kimi-code config instead of falling back to kimi-code.json")
	}
}

func TestAccountsRefreshQuotasRefreshesCurrentAccountAndSummaryWindows(t *testing.T) {
	ctx := context.Background()
	service, fake, _ := newAccountTestService(t)
	accA, accB := saveTwoTestAccounts(t, service, fake)

	usageServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.Header.Get("Authorization") {
		case "Bearer tok-acc-a-secret-1":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"usages": map[string]any{
					"limit_5h":          map[string]any{"used_ratio": 0.2},
					"limit_month_total": map[string]any{"used_ratio": 0.4},
					"limit_month_code":  map[string]any{"used_ratio": 0.1},
				},
				"wallet": map[string]any{"monthlyChargeLimitEnabled": false},
			})
		case "Bearer tok-acc-b-secret-1":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"usages": map[string]any{
					"limit_5h": map[string]any{"used_ratio": 0.5},
					"limit_7d": map[string]any{"used_ratio": 0.7},
				},
				"wallet": map[string]any{"monthlyChargeLimitEnabled": true},
			})
		default:
			w.WriteHeader(http.StatusUnauthorized)
		}
	}))
	t.Cleanup(usageServer.Close)
	service.codeUsageEndpointOverride = usageServer.URL

	raw, err := service.Action(ctx, "accounts.refreshQuotas", nil)
	if err != nil {
		t.Fatalf("accounts.refreshQuotas: %v", err)
	}
	byID := raw.(map[string]AccountQuotaSummary)
	sumA, okA := byID[accA.ID]
	if !okA || sumA.Status != "ok" || sumA.SevenDayApplicability != QuotaWindowNotApplicable || sumA.LimitMonthTotal == nil || sumA.LimitMonthCode == nil || sumA.Wallet == nil || sumA.Wallet.Status != "disabled" {
		t.Fatalf("unexpected current account A quota summary (present=%v): %+v", okA, sumA)
	}
	sumB, okB := byID[accB.ID]
	if !okB || sumB.Status != "ok" || sumB.SevenDayApplicability != QuotaWindowKnown || sumB.Wallet == nil || sumB.Wallet.Status != "enabled" {
		t.Fatalf("unexpected account B quota summary (present=%v): %+v", okB, sumB)
	}
	listRaw, err := service.Action(ctx, "accounts.list", nil)
	if err != nil {
		t.Fatalf("accounts.list: %v", err)
	}
	listState := listRaw.(AccountsState)
	var foundACurrent bool
	for _, a := range listState.Accounts {
		if a.ID == accA.ID {
			foundACurrent = a.Current && a.Quota != nil && a.Quota.SevenDayApplicability == QuotaWindowNotApplicable
		}
	}
	if !foundACurrent {
		t.Fatalf("accounts.list did not surface refreshed QuotaSummary for current account A: %+v", listState.Accounts)
	}
}

func TestAccountSwitchRollbackPreservesRefreshedTargetAndToleratesArchivedSessions(t *testing.T) {
	ctx := context.Background()
	service, fake, vault := newAccountTestService(t)
	_ = saveAccountUnderOAuthKey(t, service, fake, "oauth-a", "tok-a-1", "ref-a-1", "A")
	accB := saveAccountUnderOAuthKey(t, service, fake, "oauth-b", "tok-b-1", "ref-b-1", "B")
	fake.mu.Lock()
	fake.oauthKey = "oauth-a"
	fake.rotateNext["tok-b-1"] = "tok-b-refreshed-2"
	fake.tokens["tok-b-refreshed-2"] = AccountProfile{UserID: accB.UserID, Nickname: "B", Plan: "Moderato", Region: "cn"}
	fake.mu.Unlock()
	if err := fake.writeDiskTokenFor("oauth-b", "tok-stale-old", "ref-stale", time.Now().Add(time.Hour).Unix()); err != nil {
		t.Fatal(err)
	}

	service.hostPIDProvider = func() int { return 9999 }
	_, switchErr := service.Action(ctx, "accounts.switch", json.RawMessage(fmt.Sprintf(`{"id":%q,"expectedPid":4242}`, accB.ID)))
	if switchErr == nil || !strings.Contains(switchErr.Error(), "已自动恢复原账号") {
		t.Fatalf("expected rollback error, got %v", switchErr)
	}
	if diskB := fake.readDiskTokenFor(t, "oauth-b"); diskB.AccessToken != "tok-b-refreshed-2" {
		t.Fatalf("target disk token was overwritten with stale backup instead of preserving refreshed token: %+v", diskB)
	}
	if secretB := savedAccountSecret(t, ctx, service, vault, accB.ID); !bytes.Contains(secretB, []byte("tok-b-refreshed-2")) {
		t.Fatalf("target vault record did not preserve refreshed token: %s", secretB)
	}

	// Explicitly archived/deleted sessions must not trigger rollback, while unexplained loss must.
	service.markSessionExplicitlyRemoved("sess-archived")
	before := []NativeSession{{ID: "sess-1"}, {ID: "sess-archived"}}
	afterTolerated := []NativeSession{{ID: "sess-1"}}
	if !sessionsPreservedWithRemoved(before, afterTolerated, service.explicitlyRemovedSessionsSnapshot(time.Now().UTC())) {
		t.Fatal("explicitly removed session triggered false rollback")
	}
	if sessionsPreservedWithRemoved([]NativeSession{{ID: "sess-1"}, {ID: "sess-unexplained"}}, []NativeSession{{ID: "sess-1"}}, service.explicitlyRemovedSessionsSnapshot(time.Now().UTC())) {
		t.Fatal("unexplained missing session was not detected by sessionsPreserved")
	}
}

func TestAccountsReloginVerifiesUserIDAndTokenChange(t *testing.T) {
	ctx := context.Background()
	service, fake, _ := newAccountTestService(t)
	accA, _ := saveTwoTestAccounts(t, service, fake)

	beginRaw, err := service.Action(ctx, "accounts.beginAdd", json.RawMessage(fmt.Sprintf(`{"reloginAccountId":%q}`, accA.ID)))
	if err != nil {
		t.Fatalf("beginAdd relogin: %v", err)
	}
	beginMap := beginRaw.(map[string]any)
	flow := beginMap["addFlow"].(*AccountAddFlow)
	if !flow.Active || flow.Mode != "relogin" || flow.ReloginAccountID != accA.ID {
		t.Fatalf("unexpected addFlow: %+v", flow)
	}

	// Unchanged token must be rejected.
	resUnchanged, err := service.Action(ctx, "accounts.completeAdd", json.RawMessage(`{}`))
	if err != nil {
		t.Fatalf("completeAdd unchanged unexpected err: %v", err)
	}
	if m, _ := resUnchanged.(map[string]any); m["completed"] != false {
		t.Fatalf("expected relogin with unchanged token not to complete, got %+v", resUnchanged)
	}

	// Wrong user_id must be rejected.
	fake.mu.Lock()
	fake.tokens["tok-wrong-user"] = AccountProfile{UserID: "uid-someone-else", Nickname: "Other"}
	fake.mu.Unlock()
	fake.writeDiskToken(t, "tok-wrong-user", "ref-wrong-user", time.Now().Add(time.Hour).Unix())
	resWrongUser, err := service.Action(ctx, "accounts.completeAdd", json.RawMessage(`{}`))
	if err != nil {
		t.Fatalf("completeAdd wrong user unexpected err: %v", err)
	}
	if m, _ := resWrongUser.(map[string]any); m["completed"] != false {
		t.Fatalf("expected relogin with mismatched user_id not to complete, got %+v", resWrongUser)
	}

	// Matching user_id + rotated token succeeds and rotates credential_version.
	rowBefore, _ := service.loadAccountRow(ctx, accA.ID)
	fake.mu.Lock()
	fake.tokens["tok-acc-a-relogin-v2"] = AccountProfile{UserID: accA.UserID, Nickname: "账号A", Plan: "Allegretto", Region: "cn"}
	fake.mu.Unlock()
	fake.writeDiskToken(t, "tok-acc-a-relogin-v2", "ref-acc-a-relogin-v2", time.Now().Add(time.Hour).Unix())
	resOK, err := service.Action(ctx, "accounts.completeAdd", json.RawMessage(`{}`))
	if err != nil {
		t.Fatalf("expected valid relogin to succeed, got %v", err)
	}
	if m, _ := resOK.(map[string]any); m["completed"] != true {
		t.Fatalf("expected valid relogin completed=true, got %+v", resOK)
	}
	rowAfter, _ := service.loadAccountRow(ctx, accA.ID)
	if rowAfter.CredentialVersion == rowBefore.CredentialVersion {
		t.Fatalf("expected credential_version rotation after relogin, stayed %q", rowAfter.CredentialVersion)
	}
}

func makeStep3QuotaSummary(userID string, now time.Time, rem5h float64, reset5h *string, rem7d *float64, reset7d *string, walletStatus string) AccountQuotaSummary {
	u5 := 100 - rem5h
	w := map[string]AccountQuotaWindow{
		"limit_5h": {
			Key:              "limit_5h",
			Label:            "5小时窗口",
			Status:           QuotaWindowKnown,
			UsedPercent:      &u5,
			RemainingPercent: &rem5h,
			ResetAt:          reset5h,
			ObservedAt:       storage.SortableTime(now),
		},
	}
	app := QuotaWindowNotApplicable
	var u7Ptr *float64
	if rem7d != nil {
		app = QuotaWindowKnown
		u7 := 100 - *rem7d
		u7Ptr = &u7
		w["limit_7d"] = AccountQuotaWindow{
			Key:              "limit_7d",
			Label:            "每周窗口",
			Status:           QuotaWindowKnown,
			UsedPercent:      &u7,
			RemainingPercent: rem7d,
			ResetAt:          reset7d,
			ObservedAt:       storage.SortableTime(now),
		}
	} else {
		w["limit_7d"] = AccountQuotaWindow{
			Key:        "limit_7d",
			Label:      "每周窗口",
			Status:     QuotaWindowNotApplicable,
			ObservedAt: storage.SortableTime(now),
		}
	}
	return AccountQuotaSummary{
		Status:                "ok",
		Principal:             &PrincipalBinding{UserID: userID, ProviderID: defaultManagedProviderID},
		Limit5hUsed:           &u5,
		Limit5hReset:          reset5h,
		Limit7dUsed:           u7Ptr,
		Limit7dReset:          reset7d,
		SevenDayApplicability: app,
		Windows:               w,
		Wallet:                &AccountWalletSummary{Present: walletStatus != "not_applicable", Status: walletStatus, ObservedAt: storage.SortableTime(now)},
		CheckedAt:             storage.SortableTime(now),
	}
}

func TestAccountRelayMonthlyWindows(t *testing.T) {
	now := time.Now().UTC().Truncate(time.Second)
	shortReset, monthReset := now.Add(time.Hour), now.Add(24*time.Hour)
	for _, tc := range []struct {
		name                 string
		short, total, coding float64
		bottleneck           string
		wait                 time.Time
	}{
		{"monthly subset is the bottleneck", 0.25, 0.5, 0.75, "limit_month_code", time.Time{}},
		{"5h exhausted", 1, 0.5, 0.25, "limit_5h", shortReset},
		{"month exhausted", 0.25, 1, 0.25, "limit_month_total", monthReset},
		{"both exhausted", 1, 0.5, 1, "limit_month_code", monthReset},
	} {
		t.Run(tc.name, func(t *testing.T) {
			payload, code := quota.ParseCodeUsageReply(map[string]any{"usages": map[string]any{
				"limit_5h":          map[string]any{"used_ratio": tc.short, "reset_time": shortReset.Format(time.RFC3339)},
				"limit_month_total": map[string]any{"used_ratio": tc.total, "reset_time": monthReset.Format(time.RFC3339)},
				"limit_month_code":  map[string]any{"used_ratio": tc.coding, "reset_time": monthReset.Format(time.RFC3339)},
			}})
			if code != "" {
				t.Fatal(code)
			}
			q := buildAccountQuotaSummaryFromCodePayload(payload, nil, storage.SortableTime(now))
			wantLabel := q.Windows[tc.bottleneck].Label
			acc := AccountSummary{ID: "monthly", CredentialSaved: true, Status: accountStatusReady, Quota: &q}
			selectAccount := func() RelaySelectionResult {
				return (&NativeService{}).selectRelayAccount(context.Background(), []AccountSummary{acc}, nil, relaySelectionRequest{Now: now})
			}
			for _, legacy := range []bool{false, true} {
				if legacy {
					q.Windows["limit_7d"] = AccountQuotaWindow{Key: "limit_7d", Status: QuotaWindowNotApplicable}
				} else {
					delete(q.Windows, "limit_7d")
				}
				got := selectAccount()
				if tc.wait.IsZero() {
					if got.Selected == nil || got.Selected.BottleneckRemaining != 25 ||
						got.Selected.BottleneckWindow != wantLabel || got.Selected.LongTermPressureBucket != 2 {
						t.Fatalf("legacy=%v expected monthly bottleneck, got %+v", legacy, got.Selected)
					}
				} else if got.Selected != nil || got.WaitTarget == nil || !got.WaitTarget.Known ||
					got.WaitTarget.WaitUntil != storage.SortableTime(tc.wait) || got.WaitTarget.BlockingWindow != wantLabel {
					t.Fatalf("legacy=%v unexpected wait target %+v", legacy, got.WaitTarget)
				}
			}

			// Unknown applicability is not authoritative evidence that the week is absent.
			delete(q.Windows, "limit_7d")
			q.SevenDayApplicability = QuotaWindowUnknown
			if _, admitted, _, _ := evaluateSubscriptionQuotaAdmission(q, false, 1, now); admitted {
				t.Fatal("unknown weekly status admitted an automated request")
			}
			if got := selectAccount(); got.Selected != nil || got.WaitTarget == nil || got.WaitTarget.Known {
				t.Fatalf("unknown weekly status promised a relay or reset: %+v, %+v", got.Selected, got.WaitTarget)
			}
		})
	}
}

func TestAccountRelayWaitRequiresValidEvidence(t *testing.T) {
	now := time.Now().UTC().Truncate(time.Second)
	stale := storage.SortableTime(now.Add(-quotaFreshnessTTL - time.Minute))
	reset := storage.SortableTime(now.Add(time.Hour))
	for _, tc := range []struct {
		name   string
		change func(*AccountQuotaSummary)
	}{
		{"stale check", func(q *AccountQuotaSummary) { q.CheckedAt = stale }},
		{"stale wallet", func(q *AccountQuotaSummary) { q.Wallet.ObservedAt = stale }},
		{"invalid wallet", func(q *AccountQuotaSummary) { q.Wallet.Status = "" }},
		{"other principal", func(q *AccountQuotaSummary) { q.Principal.UserID = "other" }},
		{"stale window", func(q *AccountQuotaSummary) {
			w := q.Windows["limit_5h"]
			w.ObservedAt = stale
			q.Windows[w.Key] = w
		}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			q := makeStep3QuotaSummary("user", now, 0, &reset, nil, nil, "disabled")
			tc.change(&q)
			acc := AccountSummary{ID: "monthly", UserID: "user", CredentialSaved: true, Status: accountStatusReady, Quota: &q}
			got := (&NativeService{}).selectRelayAccount(context.Background(), []AccountSummary{acc}, nil, relaySelectionRequest{Now: now})
			if got.Selected != nil || got.WaitTarget == nil || got.WaitTarget.Known {
				t.Fatalf("invalid evidence returned a reset target: %+v", got.WaitTarget)
			}
		})
	}
}

func TestAccountRelayUnreadableWeekAlias(t *testing.T) {
	payload, code := quota.ParseCodeUsageReply(map[string]any{"usages": map[string]any{
		"limit_5h": map[string]any{"used_ratio": 0.1},
		"limit_7d": map[string]any{"used_ratio": 0.2},
		"weekly":   map[string]any{},
	}})
	if code != "" {
		t.Fatal(code)
	}
	q := buildAccountQuotaSummaryFromCodePayload(payload, nil, storage.SortableTime(time.Now().UTC()))
	if q.SevenDayApplicability != QuotaWindowUnknown || q.Limit7dUsed != nil {
		t.Fatalf("unreadable week alias was hidden: %+v", q)
	}
}

func TestAccountRelayInvalidWindowReading(t *testing.T) {
	now := time.Now().UTC().Truncate(time.Second)
	invalid := -0.1
	for _, win := range []AccountQuotaWindow{
		{UsedRatio: &invalid}, {UsedPercent: &invalid}, {RemainingPercent: &invalid},
	} {
		q := makeStep3QuotaSummary("user", now, 80, nil, nil, nil, "disabled")
		reset := storage.SortableTime(now.Add(time.Hour))
		win.Key, win.Status, win.ResetAt = "limit_month_code", QuotaWindowKnown, &reset
		q.Windows[win.Key] = win
		acc := AccountSummary{ID: "monthly", UserID: "user", CredentialSaved: true, Status: accountStatusReady, Quota: &q}
		got := (&NativeService{}).selectRelayAccount(context.Background(), []AccountSummary{acc}, nil, relaySelectionRequest{Now: now})
		if got.Selected != nil || got.WaitTarget == nil || got.WaitTarget.Known {
			t.Errorf("invalid monthly reading yielded candidate=%+v wait=%+v", got.Selected, got.WaitTarget)
		}
	}
}

func TestAccountRelayConflictingWeekAliasResets(t *testing.T) {
	now := time.Now().UTC().Truncate(time.Second)
	payload, code := quota.ParseCodeUsageReply(map[string]any{"usages": map[string]any{
		"limit_5h": map[string]any{"used_ratio": 0.1},
		"limit_7d": map[string]any{"used_ratio": 0.2, "reset_time": now.Add(time.Hour).Format(time.RFC3339)},
		"weekly":   map[string]any{"usedRatio": 0.1, "resetAt": now.Add(-time.Hour).Format(time.RFC3339)},
	}})
	if code != "" {
		t.Fatal(code)
	}
	q := buildAccountQuotaSummaryFromCodePayload(payload, nil, storage.SortableTime(now))
	if _, admitted, _, _ := evaluateSubscriptionQuotaAdmission(q, false, 1, now); admitted {
		t.Fatal("an expired week alias was masked by a higher reading")
	}
}

func TestStep3LexicographicSelectionAndWaitTarget(t *testing.T) {
	ctx := context.Background()
	now := time.Now().UTC().Truncate(time.Second)
	future := now.Add(2 * time.Hour).Format(time.RFC3339)

	t.Run("N=1 keeps current when feasible and computes wait target when exhausted", func(t *testing.T) {
		service, fake, _ := newAccountTestService(t)
		fake.mu.Lock()
		fake.tokens["tok-only-1"] = AccountProfile{UserID: "uid-only-1", Nickname: "Only1", Plan: "Moderato"}
		fake.mu.Unlock()
		fake.writeDiskToken(t, "tok-only-1", "ref-only-1", time.Now().Add(time.Hour).Unix())
		raw, err := service.Action(ctx, "accounts.saveCurrent", json.RawMessage(`{"label":"Only1"}`))
		if err != nil {
			t.Fatal(err)
		}
		acc := raw.(AccountSummary)
		service.saveAccountQuota(ctx, acc.ID, makeStep3QuotaSummary(acc.UserID, now, 70, &future, nil, nil, "disabled"))

		listRaw, err := service.Action(ctx, "accounts.list", nil)
		if err != nil {
			t.Fatal(err)
		}
		st := listRaw.(AccountsState)
		if st.Relay == nil || !st.Relay.KeepCurrent || st.Relay.Selected == nil || st.Relay.Selected.AccountID != acc.ID {
			t.Fatalf("N=1 healthy must keep current, got %+v", st.Relay)
		}

		// Exhaust N=1 and verify wait target.
		service.saveAccountQuota(ctx, acc.ID, makeStep3QuotaSummary(acc.UserID, now, 0, &future, nil, nil, "disabled"))
		listRaw2, err := service.Action(ctx, "accounts.list", json.RawMessage(`{"trigger":"quota_exhausted"}`))
		if err != nil {
			t.Fatal(err)
		}
		st2 := listRaw2.(AccountsState)
		if st2.Relay == nil || st2.Relay.Selected != nil || st2.WaitTarget == nil || !st2.WaitTarget.Known || st2.WaitTarget.AccountID != acc.ID {
			t.Fatalf("N=1 exhausted expected WaitTarget for %s, got %+v", acc.ID, st2.WaitTarget)
		}
	})

	t.Run("N=3+ enforces lexicographic tuple priority -> pressureBucket -> -netWork -> accountID", func(t *testing.T) {
		service, fake, _ := newAccountTestService(t)
		exp := time.Now().Add(time.Hour).Unix()
		saveNamed := func(tok, uid, label string) AccountSummary {
			fake.mu.Lock()
			fake.tokens[tok] = AccountProfile{UserID: uid, Nickname: label, Plan: "Moderato"}
			fake.mu.Unlock()
			fake.writeDiskToken(t, tok, "ref-"+uid, exp)
			raw, err := service.Action(ctx, "accounts.saveCurrent", json.RawMessage(fmt.Sprintf(`{"label":%q}`, label)))
			if err != nil {
				t.Fatal(err)
			}
			return raw.(AccountSummary)
		}
		accA := saveNamed("tok-a", "uid-a", "A")
		accB := saveNamed("tok-b", "uid-b", "B")
		accC := saveNamed("tok-c", "uid-c", "C")
		accD := saveNamed("tok-d", "uid-d", "D")
		fake.writeDiskToken(t, "tok-a", "ref-uid-a", exp)

		rem80 := 80.0
		rem20 := 20.0 // 80% used -> longTermPressureBucket 2
		rem75 := 75.0 // 25% used -> longTermPressureBucket 0
		service.saveAccountQuota(ctx, accA.ID, makeStep3QuotaSummary(accA.UserID, now, 0, &future, &rem80, &future, "disabled"))
		// B has high long-term pressure (bucket 2), C has low pressure (bucket 0) but lower 5h than D? No, D has lower 5h (50) vs C (80), same bucket 0.
		service.saveAccountQuota(ctx, accB.ID, makeStep3QuotaSummary(accB.UserID, now, 95, &future, &rem20, &future, "disabled"))
		service.saveAccountQuota(ctx, accC.ID, makeStep3QuotaSummary(accC.UserID, now, 80, &future, &rem75, &future, "disabled"))
		service.saveAccountQuota(ctx, accD.ID, makeStep3QuotaSummary(accD.UserID, now, 50, &future, &rem75, &future, "disabled"))

		// Without explicit priority override, C beats B (bucket 0 < bucket 2) and C beats D (netWork 79.5 > 49.5).
		stRaw, err := service.Action(ctx, "accounts.list", json.RawMessage(`{"trigger":"quota_exhausted"}`))
		if err != nil {
			t.Fatal(err)
		}
		st := stRaw.(AccountsState)
		if st.Relay == nil || st.Relay.Selected == nil || st.Relay.Selected.AccountID != accC.ID {
			t.Fatalf("expected C to win on (pressureBucket, -netWork), got %+v", st.Relay)
		}

		// Explicit userPriority=-1 on D overrides pressureBucket & netWork.
		if err := service.setAccountPriority(ctx, accD.ID, -1); err != nil {
			t.Fatal(err)
		}
		stRaw2, err := service.Action(ctx, "accounts.list", json.RawMessage(`{"trigger":"quota_exhausted"}`))
		if err != nil {
			t.Fatal(err)
		}
		st2 := stRaw2.(AccountsState)
		if st2.Relay == nil || st2.Relay.Selected == nil || st2.Relay.Selected.AccountID != accD.ID {
			t.Fatalf("expected userPriority=-1 on D to win, got %+v", st2.Relay)
		}

		// Wallet enabled without authorization excludes candidate, and per-event dedup prevents repeat attempt.
		if err := service.setAccountPriority(ctx, accD.ID, 0); err != nil {
			t.Fatal(err)
		}
		service.saveAccountQuota(ctx, accC.ID, makeStep3QuotaSummary(accC.UserID, now, 80, &future, &rem75, &future, "enabled"))
		if err := service.recordRecoveryEventAttempt(ctx, "evt-1", accD.ID); err != nil {
			t.Fatal(err)
		}
		stRaw3, err := service.Action(ctx, "accounts.list", json.RawMessage(`{"trigger":"quota_exhausted","eventKey":"evt-1"}`))
		if err != nil {
			t.Fatal(err)
		}
		st3 := stRaw3.(AccountsState)
		if st3.Relay == nil || st3.Relay.Selected == nil || st3.Relay.Selected.AccountID != accB.ID {
			t.Fatalf("expected B to win when C is wallet-blocked and D already attempted in evt-1, got %+v", st3.Relay)
		}
	})

	t.Run("all-unavailable computes min_i max_w t_{i,w} and ignores missing ResetAt or auth_rejected", func(t *testing.T) {
		service, fake, _ := newAccountTestService(t)
		exp := time.Now().Add(time.Hour).Unix()
		saveNamed := func(tok, uid, label string) AccountSummary {
			fake.mu.Lock()
			fake.tokens[tok] = AccountProfile{UserID: uid, Nickname: label, Plan: "Moderato"}
			fake.mu.Unlock()
			fake.writeDiskToken(t, tok, "ref-"+uid, exp)
			raw, _ := service.Action(ctx, "accounts.saveCurrent", json.RawMessage(fmt.Sprintf(`{"label":%q}`, label)))
			return raw.(AccountSummary)
		}
		acc1 := saveNamed("tok-w1", "uid-w1", "W1")
		acc2 := saveNamed("tok-w2", "uid-w2", "W2")
		acc3 := saveNamed("tok-w3", "uid-w3", "W3")
		acc4 := saveNamed("tok-w4", "uid-w4", "W4")

		r1h := now.Add(1 * time.Hour).Format(time.RFC3339)
		r2h := now.Add(2 * time.Hour).Format(time.RFC3339)
		r24h := now.Add(24 * time.Hour).Format(time.RFC3339)
		rem0 := 0.0
		rem60 := 60.0

		// acc1: 5h blocked (+1h) AND 7d blocked (+24h) -> t_1 = max = +24h.
		service.saveAccountQuota(ctx, acc1.ID, makeStep3QuotaSummary(acc1.UserID, now, 0, &r1h, &rem0, &r24h, "disabled"))
		// acc2: 5h blocked (+2h) AND 7d healthy (60% > demand) -> t_2 = +2h (WINNER!).
		service.saveAccountQuota(ctx, acc2.ID, makeStep3QuotaSummary(acc2.UserID, now, 0, &r2h, &rem60, &r24h, "disabled"))
		// acc3: 5h blocked with MISSING ResetAt -> not promised!
		service.saveAccountQuota(ctx, acc3.ID, makeStep3QuotaSummary(acc3.UserID, now, 0, nil, nil, nil, "disabled"))
		// acc4: auth_rejected -> not promised!
		service.saveAccountQuota(ctx, acc4.ID, AccountQuotaSummary{Status: "auth_rejected", CheckedAt: storage.SortableTime(now)})

		stRaw, err := service.Action(ctx, "accounts.list", json.RawMessage(`{"trigger":"quota_exhausted"}`))
		if err != nil {
			t.Fatal(err)
		}
		st := stRaw.(AccountsState)
		if st.WaitTarget == nil || !st.WaitTarget.Known || st.WaitTarget.AccountID != acc2.ID || !st.WaitTarget.NeedsRefresh {
			t.Fatalf("expected WaitTarget=acc2 (+2h), got %+v", st.WaitTarget)
		}
		gotWait, ok := parseQuotaResetTime(st.WaitTarget.WaitUntil)
		if !ok || !gotWait.Equal(now.Add(2*time.Hour)) {
			t.Fatalf("WaitUntil = %q, want %s", st.WaitTarget.WaitUntil, now.Add(2*time.Hour).Format(time.RFC3339))
		}
	})
}

func TestStep3BusySessionProviderFilteringAndApprovalGating(t *testing.T) {
	ctx := context.Background()
	service, fake, _ := newAccountTestService(t)
	_, accB := saveTwoTestAccounts(t, service, fake)

	// Add non-kimi provider/model to fake config.
	fake.mu.Lock()
	fake.models = map[string]any{
		"managed:kimi-code/k2.8": map[string]any{"provider": "managed:kimi-code", "model": "k2.8"},
		"moonshot/kimi-k2":       map[string]any{"provider": "moonshot", "model": "kimi-k2"},
	}
	fake.sessions = []map[string]any{
		// Unrelated busy non-kimi session (main turn + non-kimi subagent).
		{"id": "sess-nonkimi", "title": "外部会话", "model": "moonshot/kimi-k2", "busy": true, "main_turn_active": true, "pending_interaction": "none"},
		// Idle kimi session.
		{"id": "sess-kimi-idle", "title": "闲置Kimi", "model": "managed:kimi-code/k2.8", "busy": false, "main_turn_active": false, "pending_interaction": "none"},
	}
	fake.mu.Unlock()
	// Override /config to include moonshot provider.
	customSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.TrimPrefix(r.URL.Path, NativeAPI) == "/config" && r.Method == http.MethodGet {
			fake.mu.Lock()
			oauthKey := fake.oauthKey
			baseURL := fake.baseURL
			hasManaged := fake.hasManaged
			models := fake.models
			fake.mu.Unlock()
			providers := map[string]any{
				"moonshot": map[string]any{"type": "openai_legacy", "baseUrl": "https://api.moonshot.cn/v1"},
			}
			if hasManaged {
				providers["managed:kimi-code"] = map[string]any{"type": "kimi", "baseUrl": baseURL, "oauth": map[string]any{"storage": "file", "key": "oauth/" + sanitizeOAuthKey(oauthKey)}}
			}
			writeNativeTestEnvelope(w, map[string]any{"providers": providers, "models": models, "default_model": "managed:kimi-code/k2.8"})
			return
		}
		fake.handle(w, r)
	}))
	t.Cleanup(customSrv.Close)
	useAccountTestEndpoint(service.kap, customSrv)

	// Seed non-kimi subagent task on sess-nonkimi -> confirmed unrelated, so CanSwitch == true!
	service.mu.Lock()
	service.cache["sess-nonkimi"] = cachedSession{
		session: NativeSession{ID: "sess-nonkimi", Model: "moonshot/kimi-k2"},
		tasks:   map[string]NativeTask{"t1": {TaskID: "t1", Kind: "subagent", ChildAgentID: "sub-1", Status: "running", Model: "moonshot/kimi-k2"}},
	}
	service.mu.Unlock()

	preRaw, err := service.Action(ctx, "accounts.switchPreflight", json.RawMessage(fmt.Sprintf(`{"id":%q}`, accB.ID)))
	if err != nil {
		t.Fatal(err)
	}
	pre := preRaw.(AccountSwitchPreflight)
	if !pre.CanSwitch || len(pre.BusySessions) != 0 || len(pre.ImpactItems) != 0 {
		t.Fatalf("unrelated non-kimi session must be excluded from busySessions/impactItems: %+v", pre)
	}

	// Non-kimi main session with active KIMI subagent MUST stay busy!
	service.mu.Lock()
	service.cache["sess-nonkimi"] = cachedSession{
		session: NativeSession{ID: "sess-nonkimi", Model: "moonshot/kimi-k2"},
		tasks:   map[string]NativeTask{"t1": {TaskID: "t1", Kind: "subagent", ChildAgentID: "sub-1", Status: "running", Model: "managed:kimi-code/k2.8"}},
	}
	service.mu.Unlock()
	preRaw2, _ := service.Action(ctx, "accounts.switchPreflight", json.RawMessage(fmt.Sprintf(`{"id":%q}`, accB.ID)))
	if pre2 := preRaw2.(AccountSwitchPreflight); pre2.CanSwitch || len(pre2.BusySessions) != 1 || pre2.BusySessions[0].ID != "sess-nonkimi" {
		t.Fatalf("non-kimi session with kimi subagent must remain busy: %+v", pre2)
	}

	// Unknown model session MUST stay busy!
	service.mu.Lock()
	delete(service.cache, "sess-nonkimi")
	service.mu.Unlock()
	fake.mu.Lock()
	fake.sessions[0]["model"] = ""
	fake.mu.Unlock()
	preRaw3, _ := service.Action(ctx, "accounts.switchPreflight", json.RawMessage(fmt.Sprintf(`{"id":%q}`, accB.ID)))
	if pre3 := preRaw3.(AccountSwitchPreflight); pre3.CanSwitch || len(pre3.BusySessions) != 1 {
		t.Fatalf("unknown model busy session must remain busy: %+v", pre3)
	}

	// Stationary approval gating:
	// (a) Official Electron UI attached (hostPID=4242) -> stays in BusySessions + ImpactItems (confirmation-gated).
	fake.mu.Lock()
	fake.sessions = []map[string]any{
		{"id": "sess-ap", "title": "审批会话", "model": "managed:kimi-code/k2.8", "busy": false, "main_turn_active": false, "pending_interaction": "approval"},
	}
	fake.mu.Unlock()
	preRaw4, _ := service.Action(ctx, "accounts.switchPreflight", json.RawMessage(fmt.Sprintf(`{"id":%q}`, accB.ID)))
	pre4 := preRaw4.(AccountSwitchPreflight)
	if pre4.CanSwitch || !pre4.CanForceSwitch || len(pre4.BusySessions) != 1 || len(pre4.ImpactItems) != 1 || pre4.ImpactItems[0].ImpactOnly {
		t.Fatalf("official-UI-reachable approval must remain confirmation-gated in BusySessions: %+v", pre4)
	}

	// (b) Exclusively covered KimiCode+ approval (hostPID=0, cliRunning=false) -> stationary approval downgraded to ImpactItems (ImpactOnly=true), CanSwitch=true!
	service.hostPIDProvider = func() int { return 0 }
	service.cliDetector = func(context.Context) bool { return false }
	preRaw5, _ := service.Action(ctx, "accounts.switchPreflight", json.RawMessage(fmt.Sprintf(`{"id":%q}`, accB.ID)))
	pre5 := preRaw5.(AccountSwitchPreflight)
	if !pre5.CanSwitch || len(pre5.BusySessions) != 0 || len(pre5.ImpactItems) != 1 || !pre5.ImpactItems[0].ImpactOnly || !pre5.ImpactItems[0].Affected {
		t.Fatalf("covered-only stationary approval should downgrade to ImpactItems only: %+v", pre5)
	}
}

func TestStep3ConfirmBoundForceSwitchAndSingleTurnContinue(t *testing.T) {
	ctx := context.Background()
	var continueCalls atomic.Int32
	service, fake, _ := newAccountTestService(t)
	accA, accB := saveTwoTestAccounts(t, service, fake)

	turns := []NativeTurn{{
		TurnID: "turn-429-biz",
		Items:  []NativeItem{{ItemID: "msg-u1", Type: "user_message", Text: "run task"}},
		Error:  &NativeTurnError{StatusCode: http.StatusTooManyRequests, Message: "429"},
	}}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		p := strings.TrimPrefix(r.URL.Path, NativeAPI)
		switch {
		case p == "/sessions/sess-1":
			fake.mu.Lock()
			s := map[string]any{
				"id": "sess-1", "title": "主会话", "updated_at": "2026-12-10T10:00:00Z",
				"busy": true, "main_turn_active": true, "pending_interaction": "none",
				"agent_config": map[string]any{"model": "managed:kimi-code/k2.8"},
			}
			fake.mu.Unlock()
			writeNativeTestEnvelope(w, s)
		case p == "/sessions/sess-1/agents/main/turns":
			writeNativeTestEnvelope(w, map[string]any{"turns": turns})
		case p == "/sessions/sess-1/goal":
			writeNativeTestEnvelope(w, map[string]any{"status": "active"})
		case p == "/sessions/sess-1:continue":
			continueCalls.Add(1)
			writeNativeTestEnvelope(w, map[string]any{"continued": true})
		default:
			fake.handle(w, r)
		}
	}))
	t.Cleanup(srv.Close)
	useAccountTestEndpoint(service.kap, srv)

	fake.mu.Lock()
	fake.sessions[0]["busy"] = true
	fake.sessions[0]["main_turn_active"] = true
	fake.sessions[0]["updated_at"] = "2026-12-10T10:00:00Z"
	fake.mu.Unlock()

	binding, _, err := service.resolveLivePrincipalBinding(ctx)
	if err != nil {
		t.Fatal(err)
	}

	// Stale expectedBindingEpoch rejected with 409 CONFIRMATION_STALE without mutating credentials.
	stalePayload, _ := json.Marshal(map[string]any{
		"id":                      accB.ID,
		"force":                   true,
		"confirmForce":            true,
		"expectedSourceUserId":    accA.UserID,
		"expectedTargetId":        accB.ID,
		"expectedTargetUserId":    accB.UserID,
		"expectedSessionId":       "sess-1",
		"expectedContextRevision": "2026-12-10T10:00:00Z",
		"expectedTurnId":          "turn-429-biz",
		"expectedBindingEpoch":    binding.BindingEpoch + 99,
		"continueTurnId":          "turn-429-biz",
	})
	_, staleErr := service.Action(ctx, "accounts.switch", stalePayload)
	var ne *NativeError
	if !errors.As(staleErr, &ne) || ne.Code != "CONFIRMATION_STALE" || ne.Status != http.StatusConflict {
		t.Fatalf("expected 409 CONFIRMATION_STALE on stale bindingEpoch, got %v", staleErr)
	}
	if fake.readDiskToken(t).AccessToken != "tok-acc-a-secret-1" || continueCalls.Load() != 0 {
		t.Fatalf("stale confirm switch mutated state or continued")
	}

	// Missing/unknown quota on target account must fail closed when continueTurnId is set.
	unavailQuotaSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusBadGateway)
	}))
	t.Cleanup(unavailQuotaSrv.Close)
	service.codeUsageEndpointOverride = unavailQuotaSrv.URL

	missingQuotaPayload, _ := json.Marshal(map[string]any{
		"id":                      accB.ID,
		"force":                   true,
		"confirmForce":            true,
		"expectedSourceUserId":    accA.UserID,
		"expectedTargetId":        accB.ID,
		"expectedTargetUserId":    accB.UserID,
		"expectedSessionId":       "sess-1",
		"expectedContextRevision": "2026-12-10T10:00:00Z",
		"expectedTurnId":          "turn-429-biz",
		"expectedBindingEpoch":    binding.BindingEpoch,
		"continueTurnId":          "turn-429-biz",
	})
	_, missingQuotaErr := service.Action(ctx, "accounts.switch", missingQuotaPayload)
	if !errors.As(missingQuotaErr, &ne) || ne.Code != "QUOTA_UNKNOWN" || ne.Status != http.StatusConflict {
		t.Fatalf("expected 409 QUOTA_UNKNOWN when target quota is missing/unknown, got %v", missingQuotaErr)
	}
	if fake.readDiskToken(t).AccessToken != "tok-acc-a-secret-1" || continueCalls.Load() != 0 {
		t.Fatalf("missing quota switch mutated state or continued")
	}

	// Seed valid fresh quota on B, then verify confirm-bound force switch switches to B and continues ONLY turn-429-biz once.
	now := time.Now().UTC()
	future := now.Add(2 * time.Hour).Format(time.RFC3339)
	service.saveAccountQuota(ctx, accB.ID, makeStep3QuotaSummary(accB.UserID, now, 80, &future, nil, nil, "disabled"))

	validPayload, _ := json.Marshal(map[string]any{
		"id":                      accB.ID,
		"force":                   true,
		"confirmForce":            true,
		"expectedSourceUserId":    accA.UserID,
		"expectedTargetId":        accB.ID,
		"expectedTargetUserId":    accB.UserID,
		"expectedSessionId":       "sess-1",
		"expectedContextRevision": "2026-12-10T10:00:00Z",
		"expectedTurnId":          "turn-429-biz",
		"expectedBindingEpoch":    binding.BindingEpoch,
		"continueTurnId":          "turn-429-biz",
	})
	swRaw, err := service.Action(ctx, "accounts.switch", validPayload)
	if err != nil {
		t.Fatalf("valid confirm-bound force switch failed: %v", err)
	}
	sw := swRaw.(AccountSwitchResult)
	if !sw.Switched || !sw.Continued || sw.BindingEpoch <= binding.BindingEpoch || continueCalls.Load() != 1 {
		t.Fatalf("expected Switched=true Continued=true bumped epoch and 1 continue, got %+v (continues=%d)", sw, continueCalls.Load())
	}
}

func TestStep3IndependentOAuthKeyPointerMoveAndCrossBoundaryAttribution(t *testing.T) {
	ctx := context.Background()

	t.Run("canonical kimi-code cross-boundary attribution and config drift conflict", func(t *testing.T) {
		service, fake, _ := newAccountTestService(t)
		accA, accB := saveTwoTestAccounts(t, service, fake)
		rowA := accountRowForTest(t, ctx, service, accA.UserID)
		rowB := accountRowForTest(t, ctx, service, accB.UserID)

		if rowA.OAuthKey != defaultManagedOAuthKey {
			t.Fatalf("account A expected canonical %q, got %q", defaultManagedOAuthKey, rowA.OAuthKey)
		}
		if rowB.OAuthKey != defaultManagedOAuthKey {
			t.Fatalf("account B expected canonical %q, got %q", defaultManagedOAuthKey, rowB.OAuthKey)
		}

		// Seed an unresolved in-flight intent & warm keepalive anchor under A before switch.
		nowStr := storage.SortableTime(time.Now().UTC())
		if _, err := service.db.ExecContext(ctx, `INSERT INTO session_keepalive_state(session_id,mode,target_count,until_at,lease_id,anchor_at,anchor_source,last_request_at) VALUES('sess-1','count',2,'2026-12-10T20:00:00Z','lease-a',?,'client_submit',?)`, nowStr, nowStr); err != nil {
			t.Fatal(err)
		}
		if _, err := service.db.ExecContext(ctx, `INSERT INTO automation_intents(id,kind,host_id,session_id,model_id,context_revision,state,created_at,updated_at,result,guard_json) VALUES('ka-inflight-1','idle_keepalive','native','sess-1','','r1','sent',?,?,?,?)`,
			nowStr, nowStr, `{"leaseId":"lease-a","origin":"keepalive_probe","state":"sent"}`, `{"principal":{"userId":"uid-a","bindingEpoch":1}}`); err != nil {
			t.Fatal(err)
		}

		swRaw, err := service.Action(ctx, "accounts.switch", json.RawMessage(fmt.Sprintf(`{"id":%q}`, accB.ID)))
		if err != nil {
			t.Fatalf("switch to B: %v", err)
		}
		if sw := swRaw.(AccountSwitchResult); !sw.Switched {
			t.Fatalf("expected Switched=true, got %+v", sw)
		}

		// Cross-boundary in-flight receipt must record uncertain_cross_switch and clear B's warm anchor.
		var resRaw string
		if err := service.db.QueryRowContext(ctx, `SELECT result FROM automation_intents WHERE id='ka-inflight-1'`).Scan(&resRaw); err != nil {
			t.Fatal(err)
		}
		rec, _ := parseAutomationIntentReceipt(resRaw)
		if rec.AttributionCertainty != "uncertain_cross_switch" || !rec.Anomaly {
			t.Fatalf("expected uncertain_cross_switch + anomaly on cross-boundary intent, got %+v", rec)
		}
		var leaseID, anchorAt, lastReq string
		if err := service.db.QueryRowContext(ctx, `SELECT lease_id,anchor_at,last_request_at FROM session_keepalive_state WHERE session_id='sess-1'`).Scan(&leaseID, &anchorAt, &lastReq); err != nil {
			t.Fatal(err)
		}
		if leaseID != "" || anchorAt != "" || lastReq != "" {
			t.Fatalf("cross-switch did not clear B's warm anchor/lease: lease=%q anchor=%q lastReq=%q", leaseID, anchorAt, lastReq)
		}

		// External /config modification mid-switch must be rejected with CONFIG_CONFLICT.
		// Inject the drift right when writeCredentialFile runs (between Step 3 snapshot and configSaveMu recheck).
		service.writeAccountFileHook = func(target string, data []byte) error {
			fake.mu.Lock()
			fake.oauthHost = "https://external-drift.example"
			fake.mu.Unlock()
			return writeFileAtomic0600(target, data)
		}
		_, conflictErr := service.Action(ctx, "accounts.switch", json.RawMessage(fmt.Sprintf(`{"id":%q}`, accA.ID)))
		var ne *NativeError
		if !errors.As(conflictErr, &ne) || ne.Code != "CONFIG_CONFLICT" {
			t.Fatalf("expected CONFIG_CONFLICT on external /config drift, got %v", conflictErr)
		}
	})

	t.Run("distinct non-synthetic env keys move pointer without overwriting fresh disk token", func(t *testing.T) {
		service, fake, _ := newAccountTestService(t)
		keyA := "kimi-code-env-1111111111111111"
		keyB := "kimi-code-env-2222222222222222"
		_ = saveAccountUnderOAuthKey(t, service, fake, keyA, "tok-env-a", "ref-env-a", "区A")
		accB := saveAccountUnderOAuthKey(t, service, fake, keyB, "tok-env-b", "ref-env-b", "区B")
		// Restore A as active on /config.
		fake.mu.Lock()
		fake.oauthKey = keyA
		fake.tokens["tok-b-already-fresh"] = AccountProfile{UserID: accB.UserID, Nickname: "区B", Plan: "Free", Region: "global"}
		fake.mu.Unlock()
		if err := fake.writeDiskTokenFor(keyB, "tok-b-already-fresh", "ref-b-fresh", time.Now().Add(2*time.Hour).Unix()); err != nil {
			t.Fatal(err)
		}
		writeCalls := 0
		service.writeAccountFileHook = func(target string, data []byte) error {
			writeCalls++
			return writeFileAtomic0600(target, data)
		}

		swRaw, err := service.Action(ctx, "accounts.switch", json.RawMessage(fmt.Sprintf(`{"id":%q}`, accB.ID)))
		if err != nil {
			t.Fatalf("switch to B: %v", err)
		}
		if sw := swRaw.(AccountSwitchResult); !sw.Switched {
			t.Fatalf("expected Switched=true, got %+v", sw)
		}
		if writeCalls != 0 {
			t.Fatalf("expected 0 disk overwrites when B's file already held valid credentials for B, got %d", writeCalls)
		}
		if disk := fake.readDiskTokenFor(t, keyB); disk.AccessToken != "tok-b-already-fresh" {
			t.Fatalf("B's fresh disk token was overwritten: %+v", disk)
		}
	})
}

func TestCanonicalManagedOAuthKey(t *testing.T) {
	if got := canonicalManagedOAuthKey("", ""); got != defaultManagedOAuthKey {
		t.Fatalf("empty host/base = %q, want %q", got, defaultManagedOAuthKey)
	}
	if got := canonicalManagedOAuthKey("https://auth.kimi.com/", "https://api.kimi.com/coding/v1/"); got != defaultManagedOAuthKey {
		t.Fatalf("default CN host/base = %q, want %q", got, defaultManagedOAuthKey)
	}
	wantGlobalPayload := `{"oauthHost":"https://auth.kimi.ai","baseUrl":"https://api.kimi.ai/coding/v1"}`
	wantGlobalSum := sha256.Sum256([]byte(wantGlobalPayload))
	wantGlobalKey := "kimi-code-env-" + hex.EncodeToString(wantGlobalSum[:])[:16]
	if got := canonicalManagedOAuthKey("https://auth.kimi.ai/", "https://api.kimi.ai/coding/v1/"); got != wantGlobalKey {
		t.Fatalf("global host/base = %q, want %q", got, wantGlobalKey)
	}
	if got := resolveManagedRuntimeOAuthKey("oauth/kimi-code-acc_aeec124c21c5617f", "", defaultManagedBaseURL); got != defaultManagedOAuthKey {
		t.Fatalf("legacy synthetic CN key = %q, want %q", got, defaultManagedOAuthKey)
	}
	if got := resolveManagedRuntimeOAuthKey("kimi-code-acc_deadbeef", "https://auth.kimi.ai", "https://api.kimi.ai/coding/v1"); got != wantGlobalKey {
		t.Fatalf("legacy synthetic global key = %q, want %q", got, wantGlobalKey)
	}
	for _, keep := range []string{"kimi-code", "kimi-code-env-0123456789abcdef", "account-a"} {
		if got := resolveManagedRuntimeOAuthKey(keep, "", defaultManagedBaseURL); got != keep {
			t.Fatalf("non-synthetic key %q was rewritten to %q", keep, got)
		}
	}
}

func TestAccountSwitchKimiCode170CanonicalKeyAndLegacyMigration(t *testing.T) {
	ctx := context.Background()
	service, fake, vault := newAccountTestService(t)
	accA, accB := saveTwoTestAccounts(t, service, fake)
	rowA := accountRowForTest(t, ctx, service, accA.UserID)
	rowB := accountRowForTest(t, ctx, service, accB.UserID)

	// Simulate legacy v0.2.25-v0.2.29 state: both DB rows, vault secrets, and /config
	// carry synthetic kimi-code-acc_<id> keys, while Kimi Code 1.7.0 ALWAYS reads
	// credentials/kimi-code.json for the default CN endpoint regardless of config.toml.
	legacyKeyA := "kimi-code-" + rowA.ID
	legacyKeyB := "kimi-code-" + rowB.ID
	rewriteLegacy := func(row accountRow, legacyKey string) {
		rawSec, err := service.getAccountSecretBytes(ctx, vault.KimiAccountStore(), row)
		if err != nil {
			t.Fatal(err)
		}
		var sec storedKimiAccountSecret
		if err := json.Unmarshal(rawSec, &sec); err != nil {
			t.Fatal(err)
		}
		sec.OAuthKey = legacyKey
		encoded, err := json.Marshal(sec)
		if err != nil {
			t.Fatal(err)
		}
		if err := vault.KimiAccountStore().Put(ctx, accountVaultRefForVersion(row.ID, row.CredentialVersion), encoded); err != nil {
			t.Fatal(err)
		}
		if _, err := service.db.ExecContext(ctx, `UPDATE kimi_accounts SET oauth_key=? WHERE id=?`, legacyKey, row.ID); err != nil {
			t.Fatal(err)
		}
	}
	rewriteLegacy(rowA, legacyKeyA)
	rewriteLegacy(rowB, legacyKeyB)
	fake.mu.Lock()
	fake.oauthKey = legacyKeyA
	fake.mu.Unlock()

	// Wrap fake KAP so /oauth/userinfo strictly mirrors Kimi Code 1.7.0 kt():
	// for default CN endpoint it ALWAYS reads credentials/kimi-code.json, ignoring oauth/kimi-code-acc_*.
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		p := strings.TrimPrefix(r.URL.Path, NativeAPI)
		if p == "/oauth/userinfo" && r.Method == http.MethodGet {
			data, err := os.ReadFile(fake.credPathFor(defaultManagedOAuthKey))
			if err != nil {
				writeNativeTestEnvelope(w, map[string]any{"kind": "error", "status": 401, "message": "not logged in"})
				return
			}
			var fields rawOAuthTokenFields
			_ = json.Unmarshal(data, &fields)
			fake.mu.Lock()
			profile, ok := fake.tokens[fields.AccessToken]
			fake.mu.Unlock()
			if !ok {
				writeNativeTestEnvelope(w, map[string]any{"kind": "error", "status": 401, "message": "invalid token"})
				return
			}
			writeNativeTestEnvelope(w, map[string]any{
				"kind": "ok",
				"userInfo": map[string]any{
					"userId":        profile.UserID,
					"nickname":      profile.Nickname,
					"userLevelName": profile.Plan,
					"region":        profile.Region,
				},
			})
			return
		}
		fake.handle(w, r)
	}))
	defer srv.Close()
	useAccountTestEndpoint(service.kap, srv)

	// 1. resolveCodeUsageCredential & accounts.saveCurrent succeed despite stale oauth/kimi-code-acc_* in /config.
	if cred, ok := service.resolveCodeUsageCredential(ctx); !ok || cred.Secret != "tok-acc-a-secret-1" {
		t.Fatalf("resolveCodeUsageCredential failed under stale synthetic config key: ok=%t secret=%q", ok, cred.Secret)
	}
	if _, err := service.Action(ctx, "accounts.saveCurrent", json.RawMessage(`{"label":"主号A"}`)); err != nil {
		t.Fatalf("saveCurrent failed under stale synthetic config key: %v", err)
	}

	// 2. Switch A -> B succeeds, heals /config back to oauth/kimi-code, and migrates rows to kimi-code.
	swRaw, err := service.Action(ctx, "accounts.switch", json.RawMessage(fmt.Sprintf(`{"id":%q}`, accB.ID)))
	if err != nil {
		t.Fatalf("switch A -> B under Kimi Code 1.7.0 semantics failed: %v", err)
	}
	if sw := swRaw.(AccountSwitchResult); !sw.Switched {
		t.Fatalf("expected Switched=true, got %+v", sw)
	}
	if got := fake.readDiskTokenFor(t, defaultManagedOAuthKey).AccessToken; got != "tok-acc-b-secret-1" {
		t.Fatalf("kimi-code.json token after A->B = %q, want tok-acc-b-secret-1", got)
	}
	if cfgKey, _, _, exists, cfgErr := service.readManagedProviderConfig(ctx); cfgErr != nil || !exists || cfgKey != defaultManagedOAuthKey {
		t.Fatalf("expected /config oauth.key healed to %q, got %q (exists=%t, err=%v)", defaultManagedOAuthKey, cfgKey, exists, cfgErr)
	}
	if gotA := accountRowForTest(t, ctx, service, accA.UserID); gotA.OAuthKey != defaultManagedOAuthKey {
		t.Fatalf("account A oauth_key not migrated: %q", gotA.OAuthKey)
	}
	if gotB := accountRowForTest(t, ctx, service, accB.UserID); gotB.OAuthKey != defaultManagedOAuthKey {
		t.Fatalf("account B oauth_key not migrated: %q", gotB.OAuthKey)
	}

	// 3. Switch B -> A also succeeds cleanly.
	if _, err := service.Action(ctx, "accounts.switch", json.RawMessage(fmt.Sprintf(`{"id":%q}`, accA.ID))); err != nil {
		t.Fatalf("switch B -> A failed: %v", err)
	}
	if got := fake.readDiskTokenFor(t, defaultManagedOAuthKey).AccessToken; got != "tok-acc-a-secret-1" {
		t.Fatalf("kimi-code.json token after B->A = %q, want tok-acc-a-secret-1", got)
	}

	// 4. Write failure on A -> B must roll back cleanly and NEVER contaminate B's vault with A's token.
	secretBBefore := savedAccountSecret(t, ctx, service, vault, accB.ID)
	service.writeAccountFileHook = func(target string, data []byte) error {
		return errors.New("injected write failure before disk overwrite")
	}
	if _, err := service.Action(ctx, "accounts.switch", json.RawMessage(fmt.Sprintf(`{"id":%q}`, accB.ID))); err == nil {
		t.Fatal("expected write failure to abort switch")
	}
	if after := savedAccountSecret(t, ctx, service, vault, accB.ID); !bytes.Equal(after, secretBBefore) {
		t.Fatalf("write failure rollback contaminated B's vault secret:\nbefore=%s\nafter=%s", secretBBefore, after)
	}
	if got := fake.readDiskTokenFor(t, defaultManagedOAuthKey).AccessToken; got != "tok-acc-a-secret-1" {
		t.Fatalf("kimi-code.json altered after write failure rollback: %q", got)
	}
}

func TestAcquireOAuthRefreshLockFailsClosedAndReclaimsStale(t *testing.T) {
	ctx := context.Background()
	service, fake, _ := newAccountTestService(t)
	service.oauthLockTimeout = 120 * time.Millisecond

	lockDir := service.kimiOAuthLockDir(defaultManagedOAuthKey)
	if err := os.MkdirAll(lockDir, 0o700); err != nil {
		t.Fatalf("mkdir fresh lock: %v", err)
	}

	// 1. Fresh lock held by official client must fail closed with OAUTH_LOCK_BUSY.
	release, err := service.acquireOAuthRefreshLock(ctx, defaultManagedOAuthKey)
	if err == nil {
		release()
		t.Fatal("expected acquireOAuthRefreshLock to fail closed when fresh lock is held")
	}
	var nativeErr *NativeError
	if !errors.As(err, &nativeErr) || nativeErr.Code != "OAUTH_LOCK_BUSY" {
		t.Fatalf("expected OAUTH_LOCK_BUSY error, got %v", err)
	}

	// 2. saveCurrentAccount must fail closed rather than reading unlocked while lock is held.
	fake.tokens["tok-busy"] = AccountProfile{UserID: "u-busy", Nickname: "Busy"}
	fake.writeDiskToken(t, "tok-busy", "rt-busy", time.Now().Add(time.Hour).Unix())
	if _, err := service.Action(ctx, "accounts.saveCurrent", json.RawMessage(`{"label":"Busy"}`)); err == nil {
		t.Fatal("expected accounts.saveCurrent to fail closed while OAuth refresh lock is held")
	}

	// 3. Cancelled context returns immediately.
	cctx, cancel := context.WithCancel(ctx)
	cancel()
	if rel, err := service.acquireOAuthRefreshLock(cctx, defaultManagedOAuthKey); !errors.Is(err, context.Canceled) {
		if rel != nil {
			rel()
		}
		t.Fatalf("expected context.Canceled, got %v", err)
	}

	// 4. Stale lock (>5s old) is reclaimed cleanly and removed on release.
	staleAt := time.Now().Add(-10 * time.Second)
	if err := os.Chtimes(lockDir, staleAt, staleAt); err != nil {
		t.Fatalf("chtimes stale lock: %v", err)
	}
	release, err = service.acquireOAuthRefreshLock(ctx, defaultManagedOAuthKey)
	if err != nil {
		t.Fatalf("expected stale lock reclaim to succeed, got %v", err)
	}
	release()
	if _, statErr := os.Stat(lockDir); !errors.Is(statErr, os.ErrNotExist) {
		t.Fatalf("expected lock dir removed on release, stat err=%v", statErr)
	}
}
