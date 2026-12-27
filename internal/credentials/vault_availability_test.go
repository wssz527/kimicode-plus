package credentials

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"
)

type availabilityFakeKeyStore struct {
	mu           sync.Mutex
	secret       string
	found        bool
	available    bool
	backend      string
	loadErr      error
	saveErr      error
	deleteErr    error
	loads        int
	saves        int
	deletes      int
	inFlight     int
	maxInFlight  int
	onLoadBefore func(context.Context)
}

func newAvailabilityFakeKeyStore() *availabilityFakeKeyStore {
	return &availabilityFakeKeyStore{available: true, backend: "TEST_KEYCHAIN"}
}

func (f *availabilityFakeKeyStore) Available() bool {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.available
}

func (f *availabilityFakeKeyStore) BackendName() string {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.backend
}

func (f *availabilityFakeKeyStore) Load(ctx context.Context) (string, bool, error) {
	f.mu.Lock()
	f.loads++
	f.inFlight++
	if f.inFlight > f.maxInFlight {
		f.maxInFlight = f.inFlight
	}
	hook := f.onLoadBefore
	f.mu.Unlock()

	if hook != nil {
		hook(ctx)
	}

	f.mu.Lock()
	defer f.mu.Unlock()
	f.inFlight--
	if f.loadErr != nil {
		return "", false, f.loadErr
	}
	return f.secret, f.found, nil
}

func (f *availabilityFakeKeyStore) Save(_ context.Context, secret string) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.saves++
	if f.saveErr != nil {
		return f.saveErr
	}
	f.secret, f.found = secret, true
	return nil
}

func (f *availabilityFakeKeyStore) Delete(context.Context) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.deletes++
	if f.deleteErr != nil {
		return f.deleteErr
	}
	f.secret, f.found = "", false
	return nil
}

func (f *availabilityFakeKeyStore) setLoadErr(err error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.loadErr = err
}

func (f *availabilityFakeKeyStore) setOnLoadBefore(fn func(context.Context)) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.onLoadBefore = fn
}

func (f *availabilityFakeKeyStore) seed(secret string) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.secret, f.found = secret, true
}

func (f *availabilityFakeKeyStore) storedSecret(t *testing.T) string {
	t.Helper()
	f.mu.Lock()
	defer f.mu.Unlock()
	if !f.found {
		t.Fatal("key store holds no secret")
	}
	return f.secret
}

func (f *availabilityFakeKeyStore) loadCount() int {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.loads
}

func (f *availabilityFakeKeyStore) saveCount() int {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.saves
}

func (f *availabilityFakeKeyStore) peakInFlight() int {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.maxInFlight
}

func getCredentialsStatus(t *testing.T, mux *http.ServeMux) VaultStatus {
	t.Helper()
	r := httptest.NewRequest("GET", "/enhance/v1/credentials", nil)
	w := httptest.NewRecorder()
	mux.ServeHTTP(w, r)
	if w.Code != 200 {
		t.Fatalf("GET /enhance/v1/credentials = %d: %s", w.Code, w.Body.String())
	}
	var status VaultStatus
	if err := json.Unmarshal(w.Body.Bytes(), &status); err != nil {
		t.Fatalf("decode status json: %v", err)
	}
	return status
}

func TestAutoUnlockTemporaryLoadFailureDoesNotReportLegacy(t *testing.T) {
	for _, tc := range []struct {
		name string
		err  error
	}{
		{"locked", errors.New("keychain locked")},
		{"timeout", context.DeadlineExceeded},
	} {
		t.Run(tc.name, func(t *testing.T) {
			ctx := context.Background()
			db := vaultDB(t)
			store := newAvailabilityFakeKeyStore()
			first := keyStoreVault(t, db, store)
			if err := first.AutoUnlock(ctx); err != nil {
				t.Fatal(err)
			}
			if err := first.Put(ctx, "provider/kimi", []byte("synthetic-secret")); err != nil {
				t.Fatal(err)
			}

			store.setLoadErr(tc.err)
			restarted := keyStoreVault(t, db, store)
			if err := restarted.AutoUnlock(ctx); err != nil {
				t.Fatalf("temporary keychain failure broke auto unlock: %v", err)
			}
			if restarted.Unlocked() {
				t.Fatal("vault unlocked despite keychain read error")
			}
			status := restarted.Status(ctx)
			if status.Unlocked || status.OSKeychain || !status.OSKeychainAvailable {
				t.Fatalf("unexpected status during keychain failure: %+v", status)
			}
			if !status.OSKeychainRetryable {
				t.Fatalf("temporary keychain failure not marked retryable: %+v", status)
			}
			if status.LegacyPasswordVault {
				t.Fatalf("temporary keychain failure misreported as legacy vault: %+v", status)
			}

			store.setLoadErr(nil)
			if err := restarted.AutoUnlock(ctx); err != nil {
				t.Fatalf("auto unlock after recovery: %v", err)
			}
			if !restarted.Unlocked() {
				t.Fatal("vault did not unlock after keychain recovered")
			}
			recovered := restarted.Status(ctx)
			if !recovered.Unlocked || !recovered.OSKeychain || recovered.OSKeychainRetryable || recovered.LegacyPasswordVault {
				t.Fatalf("unexpected status after recovery: %+v", recovered)
			}
			got, err := restarted.Get(ctx, "provider/kimi")
			if err != nil || string(got) != "synthetic-secret" {
				t.Fatalf("secret after recovery: %q %v", got, err)
			}
		})
	}
}

func TestAutoUnlockUninitializedLoadFailureNeverOverwritesKeyStore(t *testing.T) {
	ctx := context.Background()
	db := vaultDB(t)
	store := newAvailabilityFakeKeyStore()
	existing := "existing-keychain-secret-do-not-overwrite"
	store.seed(existing)
	store.setLoadErr(errors.New("keychain locked"))

	v := keyStoreVault(t, db, store)
	if err := v.AutoUnlock(ctx); err != nil {
		t.Fatalf("uninitialized auto unlock with read failure: %v", err)
	}
	if v.Unlocked() {
		t.Fatal("vault unlocked despite unreadable keychain")
	}
	if store.saveCount() != 0 {
		t.Fatalf("uninitialized read failure overwrote keychain %d times", store.saveCount())
	}
	if got := store.storedSecret(t); got != existing {
		t.Fatalf("existing keychain item changed to %q", got)
	}
	var metaRows int
	if err := db.QueryRow(`SELECT count(*) FROM vault_meta`).Scan(&metaRows); err != nil || metaRows != 0 {
		t.Fatalf("vault_meta rows = %d, err = %v", metaRows, err)
	}
	status := v.Status(ctx)
	if status.Unlocked || status.OSKeychain || !status.OSKeychainAvailable || !status.OSKeychainRetryable || status.LegacyPasswordVault {
		t.Fatalf("status after uninitialized read failure: %+v", status)
	}

	store.setLoadErr(nil)
	if err := v.AutoUnlock(ctx); err != nil {
		t.Fatalf("auto unlock after read recovery: %v", err)
	}
	if !v.Unlocked() {
		t.Fatal("vault did not unlock after keychain became readable")
	}
	if store.saveCount() != 0 {
		t.Fatalf("recovery replaced existing keychain item (%d saves)", store.saveCount())
	}
	if got := store.storedSecret(t); got != existing {
		t.Fatalf("existing keychain item modified on recovery: %q", got)
	}
	recovered := v.Status(ctx)
	if !recovered.Unlocked || !recovered.OSKeychain || recovered.OSKeychainRetryable || recovered.LegacyPasswordVault {
		t.Fatalf("status after uninitialized recovery: %+v", recovered)
	}
}

func TestExistingVaultMissingKeychainEntryAllowsManualRecovery(t *testing.T) {
	ctx := context.Background()
	db := vaultDB(t)
	initial := openVault(t, db, "original-manual-password")
	if err := initial.Put(ctx, "provider/kimi", []byte("synthetic-secret")); err != nil {
		t.Fatal(err)
	}

	store := newAvailabilityFakeKeyStore()
	v := keyStoreVault(t, db, store)
	if err := v.AutoUnlock(ctx); err != nil {
		t.Fatalf("auto unlock with missing keychain entry: %v", err)
	}
	if v.Unlocked() {
		t.Fatal("vault unlocked without a matching keychain entry")
	}
	if store.saveCount() != 0 {
		t.Fatalf("missing keychain entry triggered %d saves", store.saveCount())
	}
	status := v.Status(ctx)
	if status.Unlocked || status.OSKeychain || !status.OSKeychainAvailable || status.OSKeychainRetryable || !status.LegacyPasswordVault {
		t.Fatalf("status with missing keychain entry: %+v", status)
	}

	// Status GET must not keep probing the OS keychain when the entry is absent.
	mux := http.NewServeMux()
	v.Register(mux)
	beforeLoads := store.loadCount()
	_ = getCredentialsStatus(t, mux)
	_ = getCredentialsStatus(t, mux)
	if store.loadCount() != beforeLoads {
		t.Fatalf("status GET retried missing keychain entry: loads %d -> %d", beforeLoads, store.loadCount())
	}

	if err := v.Unlock(ctx, "original-manual-password"); err != nil {
		t.Fatalf("manual recovery unlock failed: %v", err)
	}
	if got := store.storedSecret(t); got != "original-manual-password" {
		t.Fatalf("manual recovery did not persist secret: %q", got)
	}
	recovered := v.Status(ctx)
	if !recovered.Unlocked || !recovered.OSKeychain || recovered.OSKeychainRetryable || recovered.LegacyPasswordVault {
		t.Fatalf("status after manual recovery: %+v", recovered)
	}
	got, err := v.Get(ctx, "provider/kimi")
	if err != nil || string(got) != "synthetic-secret" {
		t.Fatalf("secret after manual recovery: %q %v", got, err)
	}
}

func TestStatusAPIRetriesTemporaryFailureAndRecovers(t *testing.T) {
	ctx := context.Background()
	db := vaultDB(t)
	store := newAvailabilityFakeKeyStore()
	first := keyStoreVault(t, db, store)
	if err := first.AutoUnlock(ctx); err != nil {
		t.Fatal(err)
	}
	if err := first.Put(ctx, "provider/kimi", []byte("synthetic-secret")); err != nil {
		t.Fatal(err)
	}

	store.setLoadErr(context.DeadlineExceeded)
	v := keyStoreVault(t, db, store)
	if err := v.AutoUnlock(ctx); err != nil {
		t.Fatal(err)
	}
	mux := http.NewServeMux()
	v.Register(mux)

	loadsAfterStart := store.loadCount()
	// First status GET retries while failure is still active.
	st1 := getCredentialsStatus(t, mux)
	if st1.Unlocked || !st1.OSKeychainRetryable || st1.LegacyPasswordVault {
		t.Fatalf("status on failed retry: %+v", st1)
	}
	if store.loadCount() != loadsAfterStart+1 {
		t.Fatalf("loads after first status retry = %d, want %d", store.loadCount(), loadsAfterStart+1)
	}

	// Second status GET succeeds once keychain recovers.
	store.setLoadErr(nil)
	st2 := getCredentialsStatus(t, mux)
	if !st2.Unlocked || !st2.OSKeychain || st2.OSKeychainRetryable || st2.LegacyPasswordVault {
		t.Fatalf("status on recovered retry: %+v", st2)
	}
	if store.loadCount() != loadsAfterStart+2 {
		t.Fatalf("loads after recovery = %d, want %d", store.loadCount(), loadsAfterStart+2)
	}

	// Further status GET calls do not touch the keychain once unlocked.
	_ = getCredentialsStatus(t, mux)
	if store.loadCount() != loadsAfterStart+2 {
		t.Fatalf("unlocked status GET touched keychain: loads = %d", store.loadCount())
	}
	got, err := v.Get(ctx, "provider/kimi")
	if err != nil || string(got) != "synthetic-secret" {
		t.Fatalf("secret after status GET recovery: %q %v", got, err)
	}
}

func TestStatusAPILimitsRetriesOnPersistentFailure(t *testing.T) {
	ctx := context.Background()
	db := vaultDB(t)
	store := newAvailabilityFakeKeyStore()
	first := keyStoreVault(t, db, store)
	if err := first.AutoUnlock(ctx); err != nil {
		t.Fatal(err)
	}

	store.setLoadErr(errors.New("keychain locked"))
	v := keyStoreVault(t, db, store)
	if err := v.AutoUnlock(ctx); err != nil {
		t.Fatal(err)
	}
	mux := http.NewServeMux()
	v.Register(mux)

	loadsAfterStart := store.loadCount()
	for i := 0; i < 6; i++ {
		st := getCredentialsStatus(t, mux)
		if st.Unlocked || !st.OSKeychainRetryable || st.LegacyPasswordVault {
			t.Fatalf("status %d under persistent failure: %+v", i, st)
		}
	}
	wantLoads := loadsAfterStart + maxStatusAutoUnlockRetries
	if store.loadCount() != wantLoads {
		t.Fatalf("persistent failure loads = %d, want %d", store.loadCount(), wantLoads)
	}
	store.setLoadErr(nil)
	w := httptest.NewRecorder()
	mux.ServeHTTP(w, httptest.NewRequest("POST", "/enhance/v1/credentials/retry", nil))
	if w.Code != http.StatusOK || !v.Unlocked() || store.loadCount() != wantLoads+1 {
		t.Fatal("manual retry did not recover after automatic retries stopped")
	}
}

func TestExplicitLockWinsOverPendingRecovery(t *testing.T) {
	ctx := context.Background()
	store := newAvailabilityFakeKeyStore()
	store.setLoadErr(errors.New("temporarily unavailable"))
	v := keyStoreVault(t, vaultDB(t), store)
	if err := v.AutoUnlock(ctx); err != nil {
		t.Fatal(err)
	}
	store.setLoadErr(nil)
	started, release, finished := make(chan struct{}), make(chan struct{}), make(chan struct{})
	store.setOnLoadBefore(func(context.Context) { close(started); <-release })
	go func() { defer close(finished); v.tryStatusAutoUnlock(ctx, false) }()
	<-started
	locked := make(chan struct{})
	go func() { defer close(locked); v.Lock() }()
	close(release)
	<-finished
	<-locked
	store.setOnLoadBefore(nil)
	loads := store.loadCount()
	v.tryStatusAutoUnlock(ctx, true)
	if v.Unlocked() || store.loadCount() != loads {
		t.Fatal("stale recovery reopened a locked vault")
	}
}

func TestStatusAPIRetryIsNonConcurrentAndNonBlocking(t *testing.T) {
	ctx := context.Background()
	db := vaultDB(t)
	store := newAvailabilityFakeKeyStore()
	first := keyStoreVault(t, db, store)
	if err := first.AutoUnlock(ctx); err != nil {
		t.Fatal(err)
	}

	store.setLoadErr(errors.New("keychain locked"))
	v := keyStoreVault(t, db, store)
	if err := v.AutoUnlock(ctx); err != nil {
		t.Fatal(err)
	}
	loadsAfterStart := store.loadCount()

	entered := make(chan struct{})
	release := make(chan struct{})
	var once sync.Once
	store.setLoadErr(nil)
	store.setOnLoadBefore(func(context.Context) {
		once.Do(func() { close(entered) })
		<-release
	})

	mux := http.NewServeMux()
	v.Register(mux)

	type apiResult struct {
		code int
		body []byte
	}
	firstDone := make(chan apiResult, 1)
	go func() {
		r := httptest.NewRequest("GET", "/enhance/v1/credentials", nil)
		w := httptest.NewRecorder()
		mux.ServeHTTP(w, r)
		firstDone <- apiResult{code: w.Code, body: w.Body.Bytes()}
	}()

	<-entered

	// Unlocked, Status, and concurrent status GET calls must not block on the
	// in-flight keychain call or trigger a second concurrent Load.
	if v.Unlocked() {
		t.Fatal("vault reported unlocked before Load completed")
	}
	directStatus := v.Status(ctx)
	if directStatus.Unlocked || !directStatus.OSKeychainRetryable || directStatus.LegacyPasswordVault {
		t.Fatalf("direct Status during in-flight retry: %+v", directStatus)
	}
	concurrentStatus := getCredentialsStatus(t, mux)
	if concurrentStatus.Unlocked || !concurrentStatus.OSKeychainRetryable || concurrentStatus.LegacyPasswordVault {
		t.Fatalf("concurrent GET during in-flight retry: %+v", concurrentStatus)
	}

	close(release)
	res := <-firstDone
	if res.code != 200 {
		t.Fatalf("GET /enhance/v1/credentials = %d: %s", res.code, string(res.body))
	}
	var finalStatus VaultStatus
	if err := json.Unmarshal(res.body, &finalStatus); err != nil {
		t.Fatalf("decode final status json: %v", err)
	}
	if !finalStatus.Unlocked || !finalStatus.OSKeychain || finalStatus.OSKeychainRetryable || finalStatus.LegacyPasswordVault {
		t.Fatalf("status after in-flight retry completed: %+v", finalStatus)
	}
	if store.peakInFlight() != 1 {
		t.Fatalf("concurrent Load calls observed: peak %d", store.peakInFlight())
	}
	if store.loadCount() != loadsAfterStart+1 {
		t.Fatalf("loads = %d, want %d", store.loadCount(), loadsAfterStart+1)
	}
}

func TestStatusAPIRetryTransitionsToManualRecoveryWhenItemMissing(t *testing.T) {
	ctx := context.Background()
	db := vaultDB(t)
	openVault(t, db, "original-manual-password")

	store := newAvailabilityFakeKeyStore()
	store.setLoadErr(errors.New("keychain locked"))
	v := keyStoreVault(t, db, store)
	if err := v.AutoUnlock(ctx); err != nil {
		t.Fatal(err)
	}
	if st := v.Status(ctx); !st.OSKeychainRetryable || st.LegacyPasswordVault {
		t.Fatalf("status during temporary read failure: %+v", st)
	}

	// Keychain unlocks, revealing the item is genuinely absent.
	store.setLoadErr(nil)
	mux := http.NewServeMux()
	v.Register(mux)
	st := getCredentialsStatus(t, mux)
	if st.Unlocked || st.OSKeychainRetryable || !st.LegacyPasswordVault {
		t.Fatalf("status after missing item confirmed: %+v", st)
	}
	loadsAfterConfirm := store.loadCount()
	_ = getCredentialsStatus(t, mux)
	if store.loadCount() != loadsAfterConfirm {
		t.Fatalf("confirmed missing item still retried: loads %d -> %d", loadsAfterConfirm, store.loadCount())
	}
	if err := v.Unlock(ctx, "original-manual-password"); err != nil {
		t.Fatalf("manual unlock after missing item confirmed: %v", err)
	}
}

func TestStatusAPIDoesNotRetryUserLockedOrUnavailableVault(t *testing.T) {
	ctx := context.Background()

	t.Run("user locked", func(t *testing.T) {
		store := newAvailabilityFakeKeyStore()
		v := keyStoreVault(t, vaultDB(t), store)
		if err := v.AutoUnlock(ctx); err != nil {
			t.Fatal(err)
		}
		v.Lock()
		loadsBefore := store.loadCount()
		mux := http.NewServeMux()
		v.Register(mux)
		st := getCredentialsStatus(t, mux)
		if st.Unlocked || st.OSKeychainRetryable || st.LegacyPasswordVault {
			t.Fatalf("status after explicit Lock: %+v", st)
		}
		if store.loadCount() != loadsBefore {
			t.Fatalf("explicitly locked vault retried keychain: loads %d -> %d", loadsBefore, store.loadCount())
		}
	})

	t.Run("unavailable store", func(t *testing.T) {
		store := &availabilityFakeKeyStore{available: false, backend: "NONE"}
		v := keyStoreVault(t, vaultDB(t), store)
		if err := v.AutoUnlock(ctx); err != nil {
			t.Fatal(err)
		}
		mux := http.NewServeMux()
		v.Register(mux)
		st := getCredentialsStatus(t, mux)
		if st.Unlocked || st.OSKeychainAvailable || st.OSKeychainRetryable || st.LegacyPasswordVault {
			t.Fatalf("status with unavailable store: %+v", st)
		}
		if store.loadCount() != 0 {
			t.Fatalf("unavailable store was loaded %d times", store.loadCount())
		}
	})
}

func TestResetClearsRetryableStateAndRebuildsVault(t *testing.T) {
	ctx := context.Background()
	db := vaultDB(t)
	store := newAvailabilityFakeKeyStore()
	first := keyStoreVault(t, db, store)
	if err := first.AutoUnlock(ctx); err != nil {
		t.Fatal(err)
	}
	if err := first.Put(ctx, "provider/kimi", []byte("synthetic-secret")); err != nil {
		t.Fatal(err)
	}

	store.setLoadErr(errors.New("keychain locked"))
	v := keyStoreVault(t, db, store)
	if err := v.AutoUnlock(ctx); err != nil {
		t.Fatal(err)
	}
	if !v.Status(ctx).OSKeychainRetryable {
		t.Fatal("expected retryable status before reset")
	}

	store.setLoadErr(nil)
	if err := v.Reset(ctx); err != nil {
		t.Fatalf("reset after temporary failure: %v", err)
	}
	st := v.Status(ctx)
	if !st.Unlocked || !st.OSKeychain || st.OSKeychainRetryable || st.LegacyPasswordVault || len(st.Refs) != 0 {
		t.Fatalf("status after reset: %+v", st)
	}
	if _, err := v.Get(ctx, "provider/kimi"); !errors.Is(err, ErrNotFound) {
		t.Fatalf("old entry survived reset: %v", err)
	}
}
