package plugins

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"enhancedkimi/internal/credentials"
)

// uninstallFixture releases one bundled plugin with a private storage row, so an
// uninstall has something real to clean up.
func uninstallFixture(t *testing.T) (*Manager, string) {
	t.Helper()
	manager, _ := testManager(t, func() bool { return false })
	bundled := map[string]map[string][]byte{
		"test.sample": {
			"plugin.json": []byte(testManifest),
			"renderer.js": []byte("export function activate(){}\n"),
			"LICENSE":     []byte("MIT\n"),
		},
	}
	if err := manager.ReleaseBundled(context.Background(), bundled); err != nil {
		t.Fatal(err)
	}
	if err := manager.SetPluginStorage(context.Background(), "test.sample", "settings.v1", []byte(`{"a":1}`)); err != nil {
		t.Fatal(err)
	}
	return manager, "test.sample"
}

// blockTombstoneWrites installs the trigger a failed-uninstall test needs: any
// new plugin_installs row aborts, so the durable transaction can be made to fail
// on demand. Drop the returned closure to restore normal writes.
func blockTombstoneWrites(t *testing.T, manager *Manager) func() {
	t.Helper()
	if _, err := manager.db.Exec(`CREATE TRIGGER uninstall_probe_block BEFORE INSERT ON plugin_installs BEGIN SELECT RAISE(ABORT,'synthetic failure'); END`); err != nil {
		t.Fatal(err)
	}
	return func() {
		if _, err := manager.db.Exec(`DROP TRIGGER uninstall_probe_block`); err != nil {
			t.Fatal(err)
		}
	}
}

// TestUninstallLeavesATombstoneInTheSameTransactionAsTheRecord proves the
// durable half of an uninstall is atomic: after a normal uninstall the old
// install row is gone and exactly one tombstone row stands in its place, so the
// next start cannot release the bundled copy again.
func TestUninstallLeavesATombstoneInTheSameTransactionAsTheRecord(t *testing.T) {
	manager, id := uninstallFixture(t)
	if err := manager.UninstallWithOptions(context.Background(), id, true); err != nil {
		t.Fatal(err)
	}
	var count, tombstones int
	if err := manager.db.QueryRow(`SELECT count(*), coalesce(sum(tombstone),0) FROM plugin_installs WHERE id=?`, id).Scan(&count, &tombstones); err != nil {
		t.Fatal(err)
	}
	if count != 1 || tombstones != 1 {
		t.Fatalf("uninstall left %d rows with %d tombstones, want one tombstone", count, tombstones)
	}
	var rows int
	if err := manager.db.QueryRow(`SELECT count(*) FROM plugin_storage WHERE plugin_id=?`, id).Scan(&rows); err != nil {
		t.Fatal(err)
	}
	if rows != 0 {
		t.Fatalf("deleteData left %d storage rows behind", rows)
	}
}

// TestFailedUninstallStaysRetriable covers the half state the old code lost:
// the entry stays in the manager as a stopped, token-less install with the
// reason on it, the durable record survives the rollback, and a second call —
// after whatever broke the write is fixed — finishes the uninstall instead of
// answering "not installed". Dropping the entry used to strand the record with
// no way to reach it, which let a restart release the bundled copy again.
func TestFailedUninstallStaysRetriable(t *testing.T) {
	manager, id := uninstallFixture(t)
	block := blockTombstoneWrites(t, manager)
	ctx := context.Background()
	err := manager.UninstallWithOptions(ctx, id, true)
	if err == nil {
		t.Fatal("a failed tombstone write reported success")
	}
	var pluginErr *Error
	if !asError(err, &pluginErr) || pluginErr.Code != "PLUGIN_UNINSTALL_FAILED" {
		t.Fatalf("unexpected uninstall error: %v", err)
	}
	items, _, err := loadActivity(ctx, manager.db, id, 0, 0, 50)
	if err != nil {
		t.Fatal(err)
	}
	var recorded bool
	for _, item := range items {
		if item.Kind == ActivityUninstall && strings.Contains(item.Detail, "卸载记录未能写入") {
			recorded = true
		}
	}
	if !recorded {
		t.Fatalf("the failed tombstone write was not recorded: %#v", items)
	}
	// The rolled-back transaction left the previous record and the private
	// storage untouched, so nothing was lost half-way.
	var name string
	if err := manager.db.QueryRow(`SELECT name FROM plugin_installs WHERE id=?`, id).Scan(&name); err != nil {
		t.Fatalf("the original install record was lost with the failed tombstone: %v", err)
	}
	var rows int
	if err := manager.db.QueryRow(`SELECT count(*) FROM plugin_storage WHERE plugin_id=?`, id).Scan(&rows); err != nil {
		t.Fatal(err)
	}
	if rows != 1 {
		t.Fatalf("private storage did not survive the rollback: %d rows", rows)
	}
	// The entry stays in memory but powerless: stopped, no token, and the page
	// can see why a plugin that was uninstalled is still listed.
	still, ok := manager.Get(id)
	if !ok {
		t.Fatal("the entry left the manager, so a retry would answer 404")
	}
	if still.State != StateDisabled || still.Enabled || still.Error == "" {
		t.Fatalf("the failed uninstall left the entry in the wrong shape: %#v", still)
	}
	if manager.Verify(id, "anything") {
		t.Fatal("a failed uninstall left a token behind")
	}
	if _, err := manager.Enable(ctx, id); err == nil {
		t.Fatal("a failed uninstall re-enabled a plugin whose uninstall is pending")
	}

	// The blocker clears; the retry must finish what the first call started —
	// and must not need the files, which the first attempt already removed.
	block()
	if err := manager.UninstallWithOptions(ctx, id, true); err != nil {
		t.Fatalf("the retried uninstall failed: %v", err)
	}
	var tombstones int
	if err := manager.db.QueryRow(`SELECT coalesce(sum(tombstone),0) FROM plugin_installs WHERE id=?`, id).Scan(&tombstones); err != nil {
		t.Fatal(err)
	}
	if tombstones != 1 {
		t.Fatalf("the retry left %d tombstones, want exactly one", tombstones)
	}
	if _, ok := manager.Get(id); ok {
		t.Fatal("the successful retry left the entry in the manager")
	}
}

// TestUninstallWithDeleteDataReportsLockedVault proves a locked vault stops the
// uninstall before the files or the record go: the user gets the 423 with the
// retry message, everything stays in place, and unlocking makes the retry clean
// every credential the plugin owned.
func TestUninstallWithDeleteDataReportsLockedVault(t *testing.T) {
	manager, id := uninstallFixture(t)
	manager.UseVault(testVault(t))
	ctx := context.Background()
	vault := manager.vaultValue()
	if err := vault.Put(ctx, pluginCredentialKey(SourceBundled, id, "settings"), []byte("bundled-secret")); err != nil {
		t.Fatal(err)
	}
	if err := vault.Put(ctx, "provider/kimi", []byte("user-data")); err != nil {
		t.Fatal(err)
	}
	vault.Lock()

	err := manager.UninstallWithOptions(ctx, id, true)
	var pluginErr *Error
	if !asError(err, &pluginErr) || pluginErr.Code != "PLUGIN_CREDENTIAL_LOCKED" || pluginErr.Status != http.StatusLocked {
		t.Fatalf("a locked vault did not stop the uninstall: %v", err)
	}
	// Everything survives for the retry: files, record, storage, credentials —
	// and unrelated vault entries were never touched.
	if _, ok := manager.Get(id); !ok {
		t.Fatal("the locked-vault uninstall dropped the entry")
	}
	if _, err := vault.Get(ctx, pluginCredentialKey(SourceBundled, id, "settings")); !errors.Is(err, credentials.ErrLocked) {
		t.Fatalf("the plugin credential did not survive the stopped uninstall: %v", err)
	}
	var rows int
	if err := manager.db.QueryRow(`SELECT count(*) FROM plugin_storage WHERE plugin_id=?`, id).Scan(&rows); err != nil {
		t.Fatal(err)
	}
	if rows != 1 {
		t.Fatalf("private storage did not survive the stopped uninstall: %d rows", rows)
	}

	if err := vault.Unlock(ctx, "test-unlock-passphrase"); err != nil {
		t.Fatal(err)
	}
	if err := manager.UninstallWithOptions(ctx, id, true); err != nil {
		t.Fatalf("the retry after unlock failed: %v", err)
	}
	if stored, err := vault.Exists(ctx, pluginCredentialKey(SourceBundled, id, "settings")); err != nil || stored {
		t.Fatalf("the retry left the plugin credential behind: %v %v", stored, err)
	}
	if stored, err := vault.Exists(ctx, "provider/kimi"); err != nil || !stored {
		t.Fatalf("the uninstall wiped an unrelated vault entry: %v %v", stored, err)
	}
}

// TestUninstallWithDeleteDataReportsLockedLegacyTranslator is the KCT-shaped
// variant: the only credential is the pre-namespaces bare "translator" ref, and
// its locked delete must stop the uninstall just the same, then the retry must
// remove it.
func TestUninstallWithDeleteDataReportsLockedLegacyTranslator(t *testing.T) {
	manager, _ := officialKCTManager(t)
	seedLegacyTranslator(t, manager, "kct-legacy-secret")
	ctx := context.Background()
	manager.vaultValue().Lock()

	err := manager.UninstallWithOptions(ctx, KCTPluginID, true)
	var pluginErr *Error
	if !asError(err, &pluginErr) || pluginErr.Code != "PLUGIN_CREDENTIAL_LOCKED" {
		t.Fatalf("a locked bare ref did not stop the uninstall: %v", err)
	}
	if stored, err := manager.vaultValue().Exists(ctx, "translator"); err != nil || !stored {
		t.Fatalf("the bare ref did not survive the stopped uninstall: %v %v", stored, err)
	}
	if err := manager.vaultValue().Unlock(ctx, "test-unlock-passphrase"); err != nil {
		t.Fatal(err)
	}
	if err := manager.UninstallWithOptions(ctx, KCTPluginID, true); err != nil {
		t.Fatalf("the retry after unlock failed: %v", err)
	}
	if stored, err := manager.vaultValue().Exists(ctx, "translator"); err != nil || stored {
		t.Fatalf("the retry left the bare ref behind: %v %v", stored, err)
	}
}

// TestUninstallDamagedOfficialKCTStillClearsLegacyTranslator proves that
// uninstalling a bundled official KCT whose files on disk were tampered or
// damaged still removes both its namespaced credentials and the legacy bare
// "translator" entry, so restoring the official copy cannot resurrect them.
func TestUninstallDamagedOfficialKCTStillClearsLegacyTranslator(t *testing.T) {
	manager, _ := officialKCTManager(t)
	ctx := context.Background()
	vault := manager.vaultValue()
	if err := vault.Put(ctx, pluginCredentialKey(SourceBundled, KCTPluginID, "translator"), []byte("kct-namespaced")); err != nil {
		t.Fatal(err)
	}
	seedLegacyTranslator(t, manager, "kct-legacy")
	if err := os.WriteFile(filepath.Join(manager.DataDir(), "plugins", KCTPluginID, "renderer.js"), []byte("export function activate(){ /* damaged */ }\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := manager.UninstallWithOptions(ctx, KCTPluginID, true); err != nil {
		t.Fatalf("uninstall damaged official KCT: %v", err)
	}
	if stored, err := vault.Exists(ctx, pluginCredentialKey(SourceBundled, KCTPluginID, "translator")); err != nil || stored {
		t.Fatalf("namespaced credential survived damaged KCT uninstall: %v %v", stored, err)
	}
	if stored, err := vault.Exists(ctx, "translator"); err != nil || stored {
		t.Fatalf("legacy bare translator survived damaged KCT uninstall: %v %v", stored, err)
	}

	bundled, _ := kctBundle(t)
	if _, err := manager.RestoreBundled(ctx, KCTPluginID, bundled[KCTPluginID]); err != nil {
		t.Fatalf("restore official KCT: %v", err)
	}
	enabled, err := manager.Enable(ctx, KCTPluginID)
	if err != nil {
		t.Fatalf("re-enable restored KCT: %v", err)
	}
	code, envelope := callPlugin(t, manager, enabled.Token, "credentials.list", nil)
	if code != http.StatusOK {
		t.Fatalf("credentials.list => %d %s", code, mustString(envelope))
	}
	listed, _ := envelope["value"].(map[string]any)
	for _, raw := range listed["items"].([]any) {
		item, _ := raw.(map[string]any)
		if item["name"] == "translator" && item["stored"].(bool) {
			t.Fatalf("restored official KCT still saw old credential: %s", mustString(envelope))
		}
	}
}

// TestFailedUninstallSurvivesRestartAndPreventsBundledReplay proves that a
// failed tombstone write persists its pending-uninstall state across a restart:
// ReleaseBundled does not replay the bundled copy, Enable stays refused, and
// retrying uninstall in the new process finishes cleanly.
func TestFailedUninstallSurvivesRestartAndPreventsBundledReplay(t *testing.T) {
	manager, id := uninstallFixture(t)
	block := blockTombstoneWrites(t, manager)
	ctx := context.Background()
	if err := manager.UninstallWithOptions(ctx, id, true); err == nil {
		t.Fatal("a failed tombstone write reported success")
	}

	bundled := map[string]map[string][]byte{
		id: {
			"plugin.json": []byte(testManifest),
			"renderer.js": []byte("export function activate(){}\n"),
			"LICENSE":     []byte("MIT\n"),
		},
	}
	restarted, err := New(manager.db, func() bool { return false }, WithDataDir(manager.DataDir()))
	if err != nil {
		t.Fatalf("reopen manager: %v", err)
	}
	t.Cleanup(func() { restarted.Close() })
	if err := restarted.ReleaseBundled(ctx, bundled); err != nil {
		t.Fatalf("ReleaseBundled after restart: %v", err)
	}
	pluginDir := filepath.Join(manager.DataDir(), "plugins", id)
	if _, err := os.Stat(pluginDir); !os.IsNotExist(err) {
		t.Fatalf("ReleaseBundled replayed bundled files while uninstall was pending: stat err=%v", err)
	}
	if _, err := os.Stat(uninstallPendingDir(pluginDir)); err != nil {
		t.Fatalf("pending uninstall dir missing after restart: %v", err)
	}
	got, ok := restarted.Get(id)
	if !ok || got.State != StateDisabled || got.Error != uninstallPendingMessage {
		t.Fatalf("restarted plugin state = %+v (ok=%v), want DISABLED with pending uninstall reason", got, ok)
	}
	if _, err := restarted.Enable(ctx, id); err == nil {
		t.Fatal("restarted manager enabled a plugin whose uninstall is pending")
	}

	block()
	if err := restarted.UninstallWithOptions(ctx, id, true); err != nil {
		t.Fatalf("retried uninstall after restart failed: %v", err)
	}
	if _, err := os.Stat(uninstallPendingDir(pluginDir)); !os.IsNotExist(err) {
		t.Fatalf("pending uninstall dir survived successful retry: %v", err)
	}
	var count, tombstones int
	if err := manager.db.QueryRow(`SELECT count(*), coalesce(sum(tombstone),0) FROM plugin_installs WHERE id=?`, id).Scan(&count, &tombstones); err != nil {
		t.Fatal(err)
	}
	if count != 1 || tombstones != 1 {
		t.Fatalf("retry left %d rows with %d tombstones, want 1 tombstone", count, tombstones)
	}
}

// TestSetStateDoesNotOverwriteTombstone ensures a stale setState call cannot
// turn a committed tombstone row back into ENABLED/DISABLED and hide it from
// the restorable list.
func TestSetStateDoesNotOverwriteTombstone(t *testing.T) {
	manager, id := uninstallFixture(t)
	ctx := context.Background()
	bundled := map[string]map[string][]byte{
		id: {
			"plugin.json": []byte(testManifest),
			"renderer.js": []byte("export function activate(){}\n"),
			"LICENSE":     []byte("MIT\n"),
		},
	}
	manager.bundled = func() (map[string]map[string][]byte, error) { return bundled, nil }
	if err := manager.UninstallWithOptions(ctx, id, true); err != nil {
		t.Fatal(err)
	}
	if err := setState(ctx, manager.db, id, StateEnabled, true, "", manager.now()); err != nil {
		t.Fatal(err)
	}
	var state string
	var tombstone int
	if err := manager.db.QueryRow(`SELECT state, tombstone FROM plugin_installs WHERE id=?`, id).Scan(&state, &tombstone); err != nil {
		t.Fatal(err)
	}
	if tombstone != 1 || state != StateUninstall {
		t.Fatalf("setState corrupted tombstone row: state=%q tombstone=%d", state, tombstone)
	}
	foundRestorable := false
	for _, p := range manager.List() {
		if p.ID == id && p.Restorable && p.State == StateUninstall {
			foundRestorable = true
		}
	}
	if !foundRestorable {
		t.Fatalf("restorable entry vanished after stale setState: %+v", manager.List())
	}
}

type barrierReader struct {
	data    []byte
	pos     int
	entered chan struct{}
	release chan struct{}
	once    bool
}

func (b *barrierReader) Read(p []byte) (int, error) {
	if !b.once {
		b.once = true
		close(b.entered)
		<-b.release
	}
	if b.pos >= len(b.data) {
		return 0, io.EOF
	}
	n := copy(p, b.data[b.pos:])
	b.pos += n
	return n, nil
}

// TestInFlightStorageSetCannotResurrectAfterUninstall pauses an already
// authenticated storage.set inside decodeInto while UninstallWithOptions(true)
// completes, then releases the reader and proves the stale write is rejected
// without recreating any storage rows.
func TestInFlightStorageSetCannotResurrectAfterUninstall(t *testing.T) {
	ctx := context.Background()
	manager, _ := testManager(t, func() bool { return false })
	source := writePluginDir(t, filepath.Join(t.TempDir(), "inflight-storage"), `{
		"id": "test.inflightstorage", "name": "Inflight", "version": "1.0.0", "apiVersion": 1,
		"hostVersions": ["1.*"], "entry": {"renderer": "renderer.js"},
		"capabilities": ["storage"]
	}`, nil)
	if _, err := manager.Install(ctx, InstallRequest{
		Root: source, PackageDigest: previewDigest(t, manager, source), Capabilities: confirmAll(t, source),
	}); err != nil {
		t.Fatal(err)
	}
	enabled, err := manager.Enable(ctx, "test.inflightstorage")
	if err != nil {
		t.Fatal(err)
	}
	payload, _ := json.Marshal(map[string]any{
		"params": map[string]any{"key": "late", "value": map[string]any{"resurrected": true}},
	})
	reader := &barrierReader{data: payload, entered: make(chan struct{}), release: make(chan struct{})}
	req := httptest.NewRequest(http.MethodPost, "/enhance/v1/plugins/test.inflightstorage/actions/storage.set", reader)
	req.Header.Set("Content-Type", "application/json")

	errCh := make(chan error, 1)
	go func() {
		_, callErr := manager.Call(ctx, "test.inflightstorage", "storage.set", enabled.Token, req)
		errCh <- callErr
	}()
	<-reader.entered
	if err := manager.UninstallWithOptions(ctx, "test.inflightstorage", true); err != nil {
		t.Fatal(err)
	}
	close(reader.release)
	if callErr := <-errCh; callErr == nil {
		t.Fatal("in-flight storage.set succeeded after uninstall committed")
	}
	var rows int
	if err := manager.db.QueryRow(`SELECT count(*) FROM plugin_storage WHERE plugin_id IN (?, ?)`,
		"test.inflightstorage", pluginStorageScope(SourceLocal, "test.inflightstorage")).Scan(&rows); err != nil {
		t.Fatal(err)
	}
	if rows != 0 {
		t.Fatalf("in-flight storage.set resurrected %d storage rows after deleteData uninstall", rows)
	}
}

// TestInFlightCredentialSaveCannotResurrectAfterUninstall pauses an already
// authenticated credentials.save inside decodeInto while UninstallWithOptions
// deletes the plugin's vault namespace, then releases the reader and proves the
// vault stays empty.
func TestInFlightCredentialSaveCannotResurrectAfterUninstall(t *testing.T) {
	ctx := context.Background()
	manager, _ := testManager(t, func() bool { return false })
	vault := testVault(t)
	manager.UseVault(vault)
	source := writePluginDir(t, filepath.Join(t.TempDir(), "inflight-cred"), `{
		"id": "test.inflightcred", "name": "Inflight Cred", "version": "1.0.0", "apiVersion": 1,
		"hostVersions": ["1.*"], "entry": {"renderer": "renderer.js"},
		"capabilities": ["credentials:api"]
	}`, nil)
	if _, err := manager.Install(ctx, InstallRequest{
		Root: source, PackageDigest: previewDigest(t, manager, source), Capabilities: confirmAll(t, source),
	}); err != nil {
		t.Fatal(err)
	}
	enabled, err := manager.Enable(ctx, "test.inflightcred")
	if err != nil {
		t.Fatal(err)
	}
	payload, _ := json.Marshal(map[string]any{
		"params": map[string]any{"name": "api", "value": "late-secret"},
	})
	reader := &barrierReader{data: payload, entered: make(chan struct{}), release: make(chan struct{})}
	req := httptest.NewRequest(http.MethodPost, "/enhance/v1/plugins/test.inflightcred/actions/credentials.save", reader)
	req.Header.Set("Content-Type", "application/json")

	errCh := make(chan error, 1)
	go func() {
		_, callErr := manager.Call(ctx, "test.inflightcred", "credentials.save", enabled.Token, req)
		errCh <- callErr
	}()
	<-reader.entered
	if err := manager.UninstallWithOptions(ctx, "test.inflightcred", true); err != nil {
		t.Fatal(err)
	}
	close(reader.release)
	if callErr := <-errCh; callErr == nil {
		t.Fatal("in-flight credentials.save succeeded after uninstall committed")
	}
	prefix, _ := pluginCredentialNamespace(SourceLocal, "test.inflightcred")
	refs, err := vault.ListWithPrefix(ctx, prefix)
	if err != nil {
		t.Fatal(err)
	}
	if len(refs) != 0 {
		t.Fatalf("in-flight credentials.save resurrected vault refs: %v", refs)
	}
}

// TestLocalReinstallRefusesPendingUninstallAndPreservesMarker ensures a failed
// local reinstall attempt over a pending-uninstall entry does not delete the
// `.removing-<id>` marker that restart recovery relies on.
func TestLocalReinstallRefusesPendingUninstallAndPreservesMarker(t *testing.T) {
	ctx := context.Background()
	manager, dataDir := testManager(t, func() bool { return false })
	bundled := map[string]map[string][]byte{
		"test.sample": {
			"plugin.json": []byte(testManifest),
			"renderer.js": []byte("export function activate(){}\n"),
			"LICENSE":     []byte("MIT\n"),
		},
	}
	if err := manager.ReleaseBundled(ctx, bundled); err != nil {
		t.Fatal(err)
	}
	block := blockTombstoneWrites(t, manager)
	if err := manager.UninstallWithOptions(ctx, "test.sample", true); err == nil {
		t.Fatal("expected uninstall tombstone failure")
	}

	localSource := writePluginDir(t, filepath.Join(t.TempDir(), "local-reinstall"), testManifest, nil)
	_, err := manager.Install(ctx, InstallRequest{
		Root: localSource, PackageDigest: previewDigest(t, manager, localSource), Capabilities: confirmAll(t, localSource),
	})
	var pluginErr *Error
	if !asError(err, &pluginErr) || pluginErr.Code != "PLUGIN_UNINSTALL_PENDING" {
		t.Fatalf("local reinstall over pending uninstall = %v, want PLUGIN_UNINSTALL_PENDING", err)
	}
	pendingDir := uninstallPendingDir(filepath.Join(dataDir, "plugins", "test.sample"))
	if _, statErr := os.Stat(pendingDir); statErr != nil {
		t.Fatalf("pending uninstall marker vanished after refused local install: %v", statErr)
	}

	restarted, err := New(manager.db, func() bool { return false }, WithDataDir(dataDir))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = restarted.Close() })
	if err := restarted.ReleaseBundled(ctx, bundled); err != nil {
		t.Fatal(err)
	}
	got, ok := restarted.Get("test.sample")
	if !ok || got.Error != uninstallPendingMessage || !restarted.entries["test.sample"].uninstallFailed {
		t.Fatalf("pending uninstall state lost across restart: ok=%v got=%+v", ok, got)
	}
	block()
	if err := restarted.UninstallWithOptions(ctx, "test.sample", true); err != nil {
		t.Fatalf("retry uninstall failed: %v", err)
	}
}

// TestUninstallDeleteDataHookFailureBlocksTombstoneAndAllowsRetry verifies that
// external cleanup failures (such as scheduler task deletion) during deleteData
// uninstall do not write a tombstone and leave the plugin retriable.
func TestUninstallDeleteDataHookFailureBlocksTombstoneAndAllowsRetry(t *testing.T) {
	ctx := context.Background()
	failHook := true
	hookCalls := 0
	manager, _ := testManager(t, func() bool { return false })
	manager.onUninstall = func(ctx context.Context, id string, deleteData bool) error {
		hookCalls++
		if failHook && deleteData {
			return errors.New("synthetic external cleanup failure")
		}
		return nil
	}
	bundled := map[string]map[string][]byte{
		"test.sample": {
			"plugin.json": []byte(testManifest),
			"renderer.js": []byte("export function activate(){}\n"),
			"LICENSE":     []byte("MIT\n"),
		},
	}
	if err := manager.ReleaseBundled(ctx, bundled); err != nil {
		t.Fatal(err)
	}
	err := manager.UninstallWithOptions(ctx, "test.sample", true)
	var pluginErr *Error
	if !asError(err, &pluginErr) || pluginErr.Code != "PLUGIN_UNINSTALL_FAILED" {
		t.Fatalf("deleteData hook failure = %v, want PLUGIN_UNINSTALL_FAILED", err)
	}
	if _, ok := manager.Get("test.sample"); !ok {
		t.Fatal("plugin vanished from manager despite deleteData hook failure")
	}
	var tombstones int
	if err := manager.db.QueryRow(`SELECT coalesce(sum(tombstone),0) FROM plugin_installs WHERE id=?`, "test.sample").Scan(&tombstones); err != nil {
		t.Fatal(err)
	}
	if tombstones != 0 {
		t.Fatalf("tombstone committed despite deleteData hook failure: %d", tombstones)
	}

	failHook = false
	if err := manager.UninstallWithOptions(ctx, "test.sample", true); err != nil {
		t.Fatalf("retry after hook recovery failed: %v", err)
	}
	if hookCalls != 2 {
		t.Fatalf("hookCalls = %d, want 2", hookCalls)
	}
	if _, ok := manager.Get("test.sample"); ok {
		t.Fatal("plugin still present after successful retry")
	}
}

type fakeScheduleCore struct {
	mu    chan struct{}
	saved []string
}

func (f *fakeScheduleCore) Action(_ context.Context, action string, params json.RawMessage) (any, error) {
	if action == "schedule.save" {
		f.mu <- struct{}{}
		f.saved = append(f.saved, string(params))
		<-f.mu
	}
	return map[string]any{"ok": true}, nil
}

func (f *fakeScheduleCore) Events() EventSource { return nil }

// TestInFlightScheduleSaveCannotResurrectAfterUninstall pauses an already
// authenticated schedule.save inside resolveParams while UninstallWithOptions
// deletes scheduler data, then releases the reader and proves schedule.save is
// rejected without writing any task back.
func TestInFlightScheduleSaveCannotResurrectAfterUninstall(t *testing.T) {
	ctx := context.Background()
	manager, _ := testManager(t, func() bool { return false })
	core := &fakeScheduleCore{mu: make(chan struct{}, 1)}
	manager.UseCore(core)
	manager.onUninstall = func(_ context.Context, id string, deleteData bool) error {
		if deleteData {
			core.mu <- struct{}{}
			core.saved = nil
			<-core.mu
		}
		return nil
	}
	source := writePluginDir(t, filepath.Join(t.TempDir(), "inflight-sched"), `{
		"id": "test.inflightsched", "name": "Inflight Sched", "version": "1.0.0", "apiVersion": 2,
		"hostVersions": ["1.*"], "entry": {"renderer": "renderer.js"},
		"capabilities": ["schedule:manage"]
	}`, nil)
	if _, err := manager.Install(ctx, InstallRequest{
		Root:              source,
		PackageDigest:     previewDigest(t, manager, source),
		Capabilities:      confirmAll(t, source),
		ConfirmPrivileged: true,
	}); err != nil {
		t.Fatal(err)
	}
	enabled, err := manager.Enable(ctx, "test.inflightsched")
	if err != nil {
		t.Fatal(err)
	}
	payload, _ := json.Marshal(map[string]any{
		"params": map[string]any{"id": "job-1", "name": "late-job"},
	})
	reader := &barrierReader{data: payload, entered: make(chan struct{}), release: make(chan struct{})}
	req := httptest.NewRequest(http.MethodPost, "/enhance/v1/plugins/test.inflightsched/actions/schedule.save", reader)
	req.Header.Set("Content-Type", "application/json")

	errCh := make(chan error, 1)
	go func() {
		_, callErr := manager.Call(ctx, "test.inflightsched", "schedule.save", enabled.Token, req)
		errCh <- callErr
	}()
	<-reader.entered
	if err := manager.UninstallWithOptions(ctx, "test.inflightsched", true); err != nil {
		t.Fatal(err)
	}
	close(reader.release)
	if callErr := <-errCh; callErr == nil {
		t.Fatal("in-flight schedule.save succeeded after uninstall committed")
	}
	core.mu <- struct{}{}
	remaining := len(core.saved)
	<-core.mu
	if remaining != 0 {
		t.Fatalf("in-flight schedule.save resurrected %d scheduler tasks after deleteData uninstall", remaining)
	}
}
