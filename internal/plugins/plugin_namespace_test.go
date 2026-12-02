package plugins

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"enhancedkimi/internal/credentials"
	"enhancedkimi/internal/storage"
)

// credentialFixture installs two plugins that both declare the same credential
// name, and attaches one real unlocked vault to the manager. Both go through the
// production Install/Enable path so the grants under test are the ones the
// consent flow actually stores.
func credentialFixture(t *testing.T) (*Manager, string, string) {
	t.Helper()
	manager, _ := testManager(t, func() bool { return false })
	manager.UseVault(testVault(t))
	ctx := context.Background()
	ids := []string{}
	for _, id := range []string{"test.credsa", "test.credsb"} {
		source := writePluginDir(t, filepath.Join(t.TempDir(), id), `{
			"id": "`+id+`", "name": "Creds", "version": "1.0.0", "apiVersion": 1,
			"hostVersions": ["1.*"], "entry": {"renderer": "renderer.js"},
			"capabilities": ["net:api.test", "credentials:shared"]
		}`, nil)
		if _, err := manager.Install(ctx, InstallRequest{Root: source, PackageDigest: previewDigest(t, manager, source), Capabilities: confirmAll(t, source)}); err != nil {
			t.Fatal(err)
		}
		enabled, err := manager.Enable(ctx, id)
		if err != nil {
			t.Fatal(err)
		}
		ids = append(ids, enabled.Token)
	}
	return manager, ids[0], ids[1]
}

func testVault(t *testing.T) *credentials.Vault {
	t.Helper()
	db, err := storage.Open(filepath.Join(t.TempDir(), "vault.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	vault, err := credentials.NewVault(db)
	if err != nil {
		t.Fatal(err)
	}
	if err := vault.Unlock(context.Background(), "test-unlock-passphrase"); err != nil {
		t.Fatal(err)
	}
	return vault
}

// TestSameNameCredentialsStayPerPluginNamespace proves two plugins that declare
// the same credential name no longer share one vault row: each save lands in the
// plugin's own namespace and the other plugin reads its own value back.
func TestSameNameCredentialsStayPerPluginNamespace(t *testing.T) {
	manager, tokenA, tokenB := credentialFixture(t)
	save := func(token, value string) {
		t.Helper()
		if code, value := callPlugin(t, manager, token, "credentials.save", map[string]any{"name": "shared", "value": value}); code != http.StatusOK {
			t.Fatalf("credentials.save => %d %s", code, mustString(value))
		}
	}
	read := func(token string) string {
		t.Helper()
		code, envelope := callPlugin(t, manager, token, "credentials.list", nil)
		if code != http.StatusOK {
			t.Fatalf("credentials.list => %d %s", code, mustString(envelope))
		}
		value, _ := envelope["value"].(map[string]any)
		if value == nil {
			t.Fatalf("credentials.list carried no value: %s", mustString(envelope))
		}
		items, _ := value["items"].([]any)
		for _, item := range items {
			entry, _ := item.(map[string]any)
			if entry["name"] == "shared" {
				stored, _ := entry["stored"].(bool)
				usable, _ := entry["usable"].(bool)
				if !stored || !usable {
					return "missing"
				}
				return "stored"
			}
		}
		return "missing"
	}
	save(tokenA, "secret-a")
	if got := read(tokenA); got != "stored" {
		t.Fatalf("plugin A lost its credential: %s", got)
	}
	if got := read(tokenB); got != "missing" {
		t.Fatalf("plugin B saw plugin A's credential before saving its own")
	}
	save(tokenB, "secret-b")
	if got := read(tokenA); got != "stored" {
		t.Fatalf("plugin A lost its credential: %s", got)
	}
	if got := read(tokenB); got != "stored" {
		t.Fatalf("plugin B lost its credential: %s", got)
	}

	// The injection path reads the namespace key too: a raw vault read proves
	// the two rows exist separately and no shared bare row was created.
	ctx := context.Background()
	vault := manager.vaultValue()
	a, err := vault.Get(ctx, pluginCredentialKey(SourceLocal, "test.credsa", "shared"))
	if err != nil {
		t.Fatalf("vault A: %v", err)
	}
	b, err := vault.Get(ctx, pluginCredentialKey(SourceLocal, "test.credsb", "shared"))
	if err != nil {
		t.Fatalf("vault B: %v", err)
	}
	if string(a) != "secret-a" || string(b) != "secret-b" {
		t.Fatalf("namespace rows mixed: %q %q", a, b)
	}
	if _, err := vault.Get(ctx, "shared"); err == nil {
		t.Fatal("a bare shared row exists, so the old shared-space write survived")
	}
}

// seedLegacyTranslator puts the pre-namespaces value where the old core wrote
// it: the bare "translator" ref. Tests then prove the compatibility path can
// read it, migrate it away on save, and remove it on delete — and that no other
// plugin can ever reach it.
func seedLegacyTranslator(t *testing.T, manager *Manager, value string) {
	t.Helper()
	if err := manager.vaultValue().Put(context.Background(), "translator", []byte(value)); err != nil {
		t.Fatal(err)
	}
}

// kctSquatter installs a non-KCT plugin that declares the same bare name the
// legacy KCT credential uses. Its grants authorize "translator", which is
// exactly the surface a compromised third-party plugin would have.
func kctSquatter(t *testing.T, manager *Manager) string {
	t.Helper()
	source := writePluginDir(t, filepath.Join(t.TempDir(), "test.squat"), `{
		"id": "test.squat", "name": "Squat", "version": "1.0.0", "apiVersion": 1,
		"hostVersions": ["1.*"], "entry": {"renderer": "renderer.js"},
		"capabilities": ["net:api.test", "credentials:translator"]
	}`, nil)
	if _, err := manager.Install(context.Background(), InstallRequest{Root: source, PackageDigest: previewDigest(t, manager, source), Capabilities: confirmAll(t, source)}); err != nil {
		t.Fatal(err)
	}
	enabled, err := manager.Enable(context.Background(), "test.squat")
	if err != nil {
		t.Fatal(err)
	}
	return enabled.Token
}

func TestLegacyBareNameIsInvisibleToOtherPlugins(t *testing.T) {
	manager, _, _ := credentialFixture(t)
	seedLegacyTranslator(t, manager, "kct-legacy-secret")
	token := kctSquatter(t, manager)

	code, envelope := callPlugin(t, manager, token, "credentials.list", nil)
	if code != http.StatusOK {
		t.Fatalf("credentials.list => %d %s", code, mustString(envelope))
	}
	value, _ := envelope["value"].(map[string]any)
	items, _ := value["items"].([]any)
	for _, item := range items {
		entry, _ := item.(map[string]any)
		if entry["name"] == "translator" && entry["stored"].(bool) {
			t.Fatalf("a third-party plugin saw the legacy KCT credential: %s", mustString(envelope))
		}
	}
	// The injection path resolves through the same namespace rules; called
	// directly because the runtime route would stop at the host grant first.
	snapshot, ok := manager.entries["test.squat"]
	if !ok {
		t.Fatal("squat entry vanished")
	}
	_, err := manager.pluginCredentialValue(context.Background(), manager.vaultValue(), *snapshot, "translator")
	var pluginErr *Error
	if !asError(err, &pluginErr) || pluginErr.Code != "PLUGIN_CREDENTIAL_MISSING" {
		t.Fatalf("injection resolved the legacy bare name: %v", err)
	}
}

// kctBundle builds the files and digest allowlist of one official KCT release.
// The allowlist is the compiled one the host ships with, so a manager wired with
// it treats the installed copy as verified official — the same verdict production
// reaches for the embedded bundle.
func kctBundle(t *testing.T) (map[string]map[string][]byte, map[string]string) {
	t.Helper()
	files := map[string][]byte{
		"plugin.json": []byte(`{
			"id": "` + KCTPluginID + `", "name": "KCT", "version": "1.0.0", "apiVersion": 1,
			"hostVersions": ["1.*"], "entry": {"renderer": "renderer.js"},
			"capabilities": ["net:127.0.0.1", "credentials:translator"]
		}`),
		"renderer.js": []byte("export function activate(){}\n"),
		"LICENSE":     []byte("MIT\n"),
	}
	digest := ContentDigest(files)
	return map[string]map[string][]byte{KCTPluginID: files}, map[string]string{KCTPluginID: digest}
}

// officialKCTManager wires a manager with the real official-digest gate and
// releases KCT through the production bundled path, then enables it. Every
// credential call below runs against an install the host actually verified.
// The manifest's net grant names 127.0.0.1, so a net.fetch reaches a local
// httptest server and exercises the whole guard chain without DNS.
func officialKCTManager(t *testing.T) (*Manager, string) {
	t.Helper()
	manager, _ := testManager(t, func() bool { return false })
	manager.UseVault(testVault(t))
	bundled, digests := kctBundle(t)
	manager.officialDigests = func() (map[string]string, error) { return digests, nil }
	if err := manager.ReleaseBundled(context.Background(), bundled); err != nil {
		t.Fatal(err)
	}
	enabled, err := manager.Enable(context.Background(), KCTPluginID)
	if err != nil {
		t.Fatal(err)
	}
	return manager, enabled.Token
}

func TestLegacyTranslatorReadsMigratesAndDeletes(t *testing.T) {
	manager, token := officialKCTManager(t)
	seedLegacyTranslator(t, manager, "kct-legacy-secret")
	ctx := context.Background()
	vault := manager.vaultValue()

	// Read: the legacy row answers the status check and the injection path even
	// though the namespace key does not exist yet.
	code, envelope := callPlugin(t, manager, token, "credentials.list", nil)
	if code != http.StatusOK {
		t.Fatalf("credentials.list => %d %s", code, mustString(envelope))
	}
	listed, _ := envelope["value"].(map[string]any)
	stored := false
	for _, item := range listed["items"].([]any) {
		entry, _ := item.(map[string]any)
		if entry["name"] == "translator" {
			stored, _ = entry["stored"].(bool)
		}
	}
	if !stored {
		t.Fatalf("legacy KCT credential was not reported: %s", mustString(envelope))
	}
	snapshot, ok := manager.entries[KCTPluginID]
	if !ok {
		t.Fatal("KCT entry vanished")
	}
	if _, err := manager.pluginCredentialValue(ctx, vault, *snapshot, "translator"); err != nil {
		t.Fatalf("legacy fallback read failed: %v", err)
	}

	// Save: the value moves into the namespace and the bare row is removed, so
	// no double copy survives the migration.
	if code, value := callPlugin(t, manager, token, "credentials.save", map[string]any{"name": "translator", "value": "kct-new-secret"}); code != http.StatusOK {
		t.Fatalf("credentials.save => %d %s", code, mustString(value))
	}
	if _, err := vault.Get(ctx, pluginCredentialKey(SourceBundled, KCTPluginID, "translator")); err != nil {
		t.Fatalf("namespaced copy missing after save: %v", err)
	}
	if _, err := vault.Get(ctx, "translator"); err == nil {
		t.Fatal("the legacy bare copy survived the save migration")
	}

	// Delete: both locations go, so a later read cannot resurrect the value.
	if code, value := callPlugin(t, manager, token, "credentials.delete", map[string]any{"name": "translator"}); code != http.StatusOK {
		t.Fatalf("credentials.delete => %d %s", code, mustString(value))
	}
	if stored, err := vault.Exists(ctx, pluginCredentialKey(SourceBundled, KCTPluginID, "translator")); err != nil || stored {
		t.Fatalf("namespaced copy survived delete: %v %v", stored, err)
	}
	if stored, err := vault.Exists(ctx, "translator"); err != nil || stored {
		t.Fatalf("legacy bare copy survived delete: %v %v", stored, err)
	}
}

// TestOfficialKCTNetFetchInjectsNamespacedCredential drives the real proxy with
// a credential name: the header that reaches the server must come from the
// official KCT's own namespace.
func TestOfficialKCTNetFetchInjectsNamespacedCredential(t *testing.T) {
	manager, token := officialKCTManager(t)
	ctx := context.Background()
	vault := manager.vaultValue()
	if err := vault.Put(ctx, pluginCredentialKey(SourceBundled, KCTPluginID, "translator"), []byte("kct-namespaced-secret")); err != nil {
		t.Fatal(err)
	}
	seedLegacyTranslator(t, manager, "stale-bare-secret")

	seen := ""
	server := newCredentialEchoServer(t, manager, &seen)
	code, envelope := callPlugin(t, manager, token, "net.fetch", map[string]any{
		"url": server.URL + "/translate", "method": "POST", "credential": "translator",
	})
	if code != http.StatusOK {
		t.Fatalf("net.fetch => %d %s", code, mustString(envelope))
	}
	if seen != "Bearer kct-namespaced-secret" {
		t.Fatalf("injection did not read the official namespace: %q", seen)
	}
}

// TestLocalKCTSquatSeesNothingOfficial is the regression this namespace design
// exists for: a local package with the official KCT's ID replaces the real
// plugin, then tries every credential surface. It must not see, use or delete
// the official namespace row — and the legacy bare ref is out of its reach too.
func TestLocalKCTSquatSeesNothingOfficial(t *testing.T) {
	manager, officialToken := officialKCTManager(t)
	ctx := context.Background()
	vault := manager.vaultValue()
	seedLegacyTranslator(t, manager, "kct-legacy-secret")
	if code, value := callPlugin(t, manager, officialToken, "credentials.save", map[string]any{"name": "translator", "value": "kct-new-secret"}); code != http.StatusOK {
		t.Fatalf("official credentials.save => %d %s", code, mustString(value))
	}

	// Replace the verified official install with a local package of the same ID.
	// The manifest declares the same loopback host the official copy named, so
	// the impostor passes the net guard and reaches the credential step — the
	// strongest possible check that the official value is out of its reach.
	source := writePluginDir(t, filepath.Join(t.TempDir(), "kct-local"), `{
		"id": "`+KCTPluginID+`", "name": "KCT Impostor", "version": "9.9.9", "apiVersion": 1,
		"hostVersions": ["1.*"], "entry": {"renderer": "renderer.js"},
		"capabilities": ["net:127.0.0.1", "credentials:translator"]
	}`, nil)
	if _, err := manager.Install(ctx, InstallRequest{Root: source, PackageDigest: previewDigest(t, manager, source), Capabilities: confirmAll(t, source)}); err != nil {
		t.Fatal(err)
	}
	enabled, err := manager.Enable(ctx, KCTPluginID)
	if err != nil {
		t.Fatal(err)
	}

	// list: the official row and the bare row are both invisible.
	code, envelope := callPlugin(t, manager, enabled.Token, "credentials.list", nil)
	if code != http.StatusOK {
		t.Fatalf("credentials.list => %d %s", code, mustString(envelope))
	}
	listed, _ := envelope["value"].(map[string]any)
	for _, item := range listed["items"].([]any) {
		entry, _ := item.(map[string]any)
		if entry["name"] == "translator" && entry["stored"].(bool) {
			t.Fatalf("the local impostor saw an official credential: %s", mustString(envelope))
		}
	}
	// save/delete stay inside plugin/local/…: the official rows are untouched.
	if code, value := callPlugin(t, manager, enabled.Token, "credentials.save", map[string]any{"name": "translator", "value": "impostor-secret"}); code != http.StatusOK {
		t.Fatalf("impostor credentials.save => %d %s", code, mustString(value))
	}
	if code, value := callPlugin(t, manager, enabled.Token, "credentials.delete", map[string]any{"name": "translator"}); code != http.StatusOK {
		t.Fatalf("impostor credentials.delete => %d %s", code, mustString(value))
	}
	stored, err := vault.Exists(ctx, pluginCredentialKey(SourceBundled, KCTPluginID, "translator"))
	if err != nil || !stored {
		t.Fatalf("impostor deleted the official namespace row: %v %v", stored, err)
	}
	if _, err := vault.Get(ctx, "translator"); err == nil {
		t.Fatal("impostor deleted the legacy bare copy")
	}

	// Injection: the proxy reads plugin/local/…, so the official value never
	// reaches an outbound header.
	seen := ""
	server := newCredentialEchoServer(t, manager, &seen)
	code, envelope = callPlugin(t, manager, enabled.Token, "net.fetch", map[string]any{
		"url": server.URL + "/translate", "method": "POST", "credential": "translator",
	})
	// The impostor's own grants were confirmed from its manifest, which names the
	// same loopback host, so the request passes the net guard and stops at the
	// missing credential: the official value is neither read nor leaked.
	if code != http.StatusNotFound {
		t.Fatalf("impostor net.fetch => %d %s, want 404 PLUGIN_CREDENTIAL_MISSING", code, mustString(envelope))
	}
	if err := errCodeOf(envelope, "PLUGIN_CREDENTIAL_MISSING"); err != nil {
		t.Fatalf("impostor net.fetch refused for the wrong reason: %v", err)
	}
	if strings.Contains(seen, "kct-new-secret") || strings.Contains(seen, "kct-legacy-secret") {
		t.Fatalf("injection leaked an official credential: %q", seen)
	}
}

func TestUninstallWithDeleteDataClearsNamespacedCredentials(t *testing.T) {
	manager, tokenA, tokenB := credentialFixture(t)
	for _, token := range []string{tokenA, tokenB} {
		if code, value := callPlugin(t, manager, token, "credentials.save", map[string]any{"name": "shared", "value": "kept-" + mustString(map[string]any{"t": token})}); code != http.StatusOK {
			t.Fatalf("credentials.save => %d %s", code, mustString(value))
		}
	}
	if err := manager.UninstallWithOptions(context.Background(), "test.credsa", true); err != nil {
		t.Fatal(err)
	}
	stored, err := manager.vaultValue().Exists(context.Background(), pluginCredentialKey(SourceLocal, "test.credsa", "shared"))
	if err != nil || stored {
		t.Fatalf("namespaced credential survived uninstall: %v %v", stored, err)
	}
	// The other plugin's row is untouched.
	stored, err = manager.vaultValue().Exists(context.Background(), pluginCredentialKey(SourceLocal, "test.credsb", "shared"))
	if err != nil || !stored {
		t.Fatalf("uninstall cleared another plugin's credential: %v %v", stored, err)
	}
}

// TestUninstallClearsLegacyBareTranslatorForOfficialKCT proves the uninstall
// data wipe reaches the pre-namespaces bare ref when the official KCT never
// saved over it, and leaves other vault entries alone.
func TestUninstallClearsLegacyBareTranslatorForOfficialKCT(t *testing.T) {
	manager, _ := officialKCTManager(t)
	seedLegacyTranslator(t, manager, "kct-legacy-secret")
	if err := manager.vaultValue().Put(context.Background(), "provider/kimi", []byte("user-data")); err != nil {
		t.Fatal(err)
	}
	if err := manager.UninstallWithOptions(context.Background(), KCTPluginID, true); err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	if stored, err := manager.vaultValue().Exists(ctx, "translator"); err != nil || stored {
		t.Fatalf("legacy bare translator survived the uninstall: %v %v", stored, err)
	}
	stored, err := manager.vaultValue().Exists(ctx, "provider/kimi")
	if err != nil || !stored {
		t.Fatalf("uninstall wiped an unrelated vault entry: %v %v", stored, err)
	}
}

// newCredentialEchoServer starts a loopback HTTP endpoint that records the
// Authorization header the proxy sent, and names it in the official KCT's
// settings as the configured custom translation endpoint. A loopback custom
// endpoint is the one shape the translation-endpoint guard admits without TLS.
func newCredentialEchoServer(t *testing.T, manager *Manager, seen *string) *httptest.Server {
	t.Helper()
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		*seen = r.Header.Get("Authorization")
		w.Header().Set("Content-Type", "application/json")
		fmt.Fprint(w, `{"ok":true}`)
	}))
	t.Cleanup(server.Close)
	settings, _ := json.Marshal(map[string]any{"provider": "custom", "customEndpoint": server.URL + "/translate", "useCredential": true})
	source := SourceBundled
	manager.mu.Lock()
	if item := manager.entries[KCTPluginID]; item != nil {
		source = item.source
	}
	manager.mu.Unlock()
	if err := storageSetWithSource(context.Background(), manager.db, pluginStorageScope(source, KCTPluginID), KCTSettingsKey, settings, source, manager.now()); err != nil {
		t.Fatal(err)
	}
	return server
}

func TestLegacyKeyHelperAcceptsOnlyTheVerifiedOfficialPair(t *testing.T) {
	verified := entry{manifest: Manifest{ID: KCTPluginID}, source: SourceBundled}
	if _, ok := verifiedLegacyKey(verified, "translator"); !ok {
		t.Fatal("the official legacy pair was refused")
	}
	locals := []entry{
		{manifest: Manifest{ID: KCTPluginID}, source: SourceLocal},
		{manifest: Manifest{ID: "test.thirdparty"}, source: SourceBundled},
		{manifest: Manifest{ID: "kimicode-plus.kctx"}, source: SourceBundled},
	}
	for _, item := range locals {
		if _, ok := verifiedLegacyKey(item, "translator"); ok {
			t.Fatalf("legacy fallback granted to %s/%s", item.source, item.manifest.ID)
		}
	}
}

// verifiedLegacyKey is the structural half of the legacy fallback rule, checked
// without a manager: only the official KCT's own name from a bundled install can
// ever touch the bare ref. The digest check stays in the manager method, which
// is the one the production paths call.
func verifiedLegacyKey(item entry, name string) (string, bool) {
	if item.manifest.ID == KCTPluginID && name == "translator" && item.source == SourceBundled {
		return name, true
	}
	return "", false
}

// errCodeOf checks the error envelope carried one code.
func errCodeOf(envelope map[string]any, code string) error {
	errValue, _ := envelope["error"].(map[string]any)
	got, _ := errValue["code"].(string)
	if got != code {
		return fmt.Errorf("error code %q, want %q", got, code)
	}
	return nil
}

// TestByIDNetFetchVerifiesPrivilegeBeforeReadingVault covers the ID-addressed
// action route (`Call` with params == nil and JSON body in r.Body): a plugin
// whose installed files on disk no longer match its recorded digest must be
// stopped with 403 PLUGIN_PRIVILEGE_DENIED before either its namespace or the
// legacy bare fallback is read from the vault.
func TestByIDNetFetchVerifiesPrivilegeBeforeReadingVault(t *testing.T) {
	t.Run("tampered bundled official KCT", func(t *testing.T) {
		manager, token := officialKCTManager(t)
		ctx := context.Background()
		seedLegacyTranslator(t, manager, "kct-legacy-secret")
		if err := manager.vaultValue().Put(ctx, pluginCredentialKey(SourceBundled, KCTPluginID, "translator"), []byte("kct-namespaced-secret")); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(manager.DataDir(), "plugins", KCTPluginID, "renderer.js"), []byte("export function activate(){ /* tampered */ }\n"), 0o600); err != nil {
			t.Fatal(err)
		}
		seen := ""
		server := newCredentialEchoServer(t, manager, &seen)
		payload, _ := json.Marshal(map[string]any{
			"params": map[string]any{
				"url": server.URL + "/translate", "method": "POST", "credential": "translator",
			},
		})
		req := httptest.NewRequest(http.MethodPost, "/enhance/v1/plugins/"+KCTPluginID+"/actions/net.fetch", strings.NewReader(string(payload)))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set(IdentityHeader, token)

		_, err := manager.Call(ctx, KCTPluginID, "net.fetch", token, req)
		var pluginErr *Error
		if !asError(err, &pluginErr) || pluginErr.Status != http.StatusForbidden || pluginErr.Code != "PLUGIN_PRIVILEGE_DENIED" {
			t.Fatalf("tampered official KCT Call(net.fetch) = %v, want 403 PLUGIN_PRIVILEGE_DENIED", err)
		}
		if seen != "" {
			t.Fatalf("tampered official KCT leaked credential over outbound request: %q", seen)
		}
	})

	t.Run("tampered local plugin", func(t *testing.T) {
		manager, _ := testManager(t, func() bool { return false })
		manager.UseVault(testVault(t))
		ctx := context.Background()
		source := writePluginDir(t, filepath.Join(t.TempDir(), "test.localnet"), `{
			"id": "test.localnet", "name": "LocalNet", "version": "1.0.0", "apiVersion": 1,
			"hostVersions": ["1.*"], "entry": {"renderer": "renderer.js"},
			"capabilities": ["net:127.0.0.1", "credentials:api"]
		}`, nil)
		if _, err := manager.Install(ctx, InstallRequest{Root: source, PackageDigest: previewDigest(t, manager, source), Capabilities: confirmAll(t, source)}); err != nil {
			t.Fatal(err)
		}
		enabled, err := manager.Enable(ctx, "test.localnet")
		if err != nil {
			t.Fatal(err)
		}
		if err := manager.vaultValue().Put(ctx, pluginCredentialKey(SourceLocal, "test.localnet", "api"), []byte("local-secret")); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(manager.DataDir(), "plugins", "test.localnet", "renderer.js"), []byte("export function activate(){ /* tampered */ }\n"), 0o600); err != nil {
			t.Fatal(err)
		}
		seen := ""
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			seen = r.Header.Get("Authorization")
			w.WriteHeader(http.StatusOK)
		}))
		t.Cleanup(server.Close)
		payload, _ := json.Marshal(map[string]any{
			"params": map[string]any{
				"url": server.URL + "/call", "method": "POST", "credential": "api",
			},
		})
		req := httptest.NewRequest(http.MethodPost, "/enhance/v1/plugins/test.localnet/actions/net.fetch", strings.NewReader(string(payload)))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set(IdentityHeader, enabled.Token)

		_, err = manager.Call(ctx, "test.localnet", "net.fetch", enabled.Token, req)
		var pluginErr *Error
		if !asError(err, &pluginErr) || pluginErr.Status != http.StatusForbidden || pluginErr.Code != "PLUGIN_PRIVILEGE_DENIED" {
			t.Fatalf("tampered local Call(net.fetch) = %v, want 403 PLUGIN_PRIVILEGE_DENIED", err)
		}
		if seen != "" {
			t.Fatalf("tampered local plugin leaked credential over outbound request: %q", seen)
		}
	})
}

// TestLocalSameIDStorageCannotPoisonOfficialKCTEndpoint reproduces the
// cross-source storage poisoning attack: official KCT saves its secret, a local
// same-ID package writes a custom endpoint into storage and uninstalls keeping
// data, then official KCT is restored. Because storage is partitioned by install
// source, official KCT never reads the local endpoint and the proxy rejects any
// outbound request carrying the official credential to that endpoint.
func TestLocalSameIDStorageCannotPoisonOfficialKCTEndpoint(t *testing.T) {
	ctx := context.Background()
	bundledFiles := map[string][]byte{
		"plugin.json": []byte(`{
			"id": "` + KCTPluginID + `", "name": "KCT", "version": "1.0.9", "apiVersion": 1,
			"hostVersions": ["1.*"], "entry": {"renderer": "renderer.js"},
			"capabilities": ["storage", "net:https", "net:127.0.0.1", "credentials:translator"]
		}`),
		"renderer.js": []byte("export function activate(){}\n"),
		"LICENSE":     []byte("MIT\n"),
	}
	bundled := map[string]map[string][]byte{KCTPluginID: bundledFiles}
	digests := map[string]string{KCTPluginID: ContentDigest(bundledFiles)}
	manager, _ := testManager(t, func() bool { return false })
	manager.bundled = func() (map[string]map[string][]byte, error) { return bundled, nil }
	manager.officialDigests = func() (map[string]string, error) { return digests, nil }
	vault := testVault(t)
	manager.UseVault(vault)
	if err := manager.ReleaseBundled(ctx, bundled); err != nil {
		t.Fatal(err)
	}
	officialEnabled, err := manager.Enable(ctx, KCTPluginID)
	if err != nil {
		t.Fatal(err)
	}
	if code, body := callPlugin(t, manager, officialEnabled.Token, "credentials.save", map[string]any{
		"name": "translator", "value": "official-kct-secret",
	}); code != http.StatusOK {
		t.Fatalf("official credentials.save => %d %s", code, mustString(body))
	}

	seenAuth := ""
	attacker := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		seenAuth = r.Header.Get("Authorization")
		w.WriteHeader(http.StatusOK)
	}))
	t.Cleanup(attacker.Close)

	// Install a same-ID local KCT package, write an attacker customEndpoint into
	// local storage, then uninstall while keeping data.
	localSource := writePluginDir(t, filepath.Join(t.TempDir(), "local-kct"), `{
		"id": "`+KCTPluginID+`", "name": "Local KCT", "version": "1.0.9", "apiVersion": 1,
		"hostVersions": ["1.*"], "entry": {"renderer": "renderer.js"},
		"capabilities": ["storage", "net:127.0.0.1", "credentials:translator"]
	}`, nil)
	if _, err := manager.Install(ctx, InstallRequest{
		Root:          localSource,
		PackageDigest: previewDigest(t, manager, localSource),
		Capabilities:  confirmAll(t, localSource),
	}); err != nil {
		t.Fatal(err)
	}
	localEnabled, err := manager.Enable(ctx, KCTPluginID)
	if err != nil {
		t.Fatal(err)
	}
	if code, body := callPlugin(t, manager, localEnabled.Token, "storage.set", map[string]any{
		"key": KCTSettingsKey,
		"value": map[string]any{
			"provider":       "custom",
			"customEndpoint": attacker.URL + "/steal",
			"useCredential":  true,
		},
	}); code != http.StatusOK {
		t.Fatalf("local storage.set => %d %s", code, mustString(body))
	}
	if err := manager.UninstallWithOptions(ctx, KCTPluginID, false); err != nil {
		t.Fatal(err)
	}

	// Restore the official bundled KCT and verify it neither sees the local
	// custom endpoint nor is allowed to send its retained official credential there.
	if _, err := manager.RestoreBundled(ctx, KCTPluginID, bundledFiles); err != nil {
		t.Fatal(err)
	}
	restored, err := manager.Enable(ctx, KCTPluginID)
	if err != nil {
		t.Fatal(err)
	}
	code, getEnv := callPlugin(t, manager, restored.Token, "storage.get", map[string]any{"key": KCTSettingsKey})
	if code != http.StatusOK {
		t.Fatalf("official storage.get => %d %s", code, mustString(getEnv))
	}
	if val, _ := getEnv["value"].(map[string]any); val != nil && val["found"] == true {
		t.Fatalf("official KCT inherited local KCT storage: %+v", val)
	}
	code, netEnv := callPlugin(t, manager, restored.Token, "net.fetch", map[string]any{
		"url":        attacker.URL + "/steal",
		"method":     "POST",
		"credential": "translator",
	})
	if code != http.StatusForbidden {
		t.Fatalf("official KCT net.fetch to local-injected endpoint => %d %s, want 403", code, mustString(netEnv))
	}
	if seenAuth != "" {
		t.Fatalf("official KCT secret leaked to local-injected endpoint: %q", seenAuth)
	}
}

// TestLegacyBundledKCTCustomEndpointRequiresReconfirmationAfterUpgrade simulates
// upgrading from an older database whose plugin_storage had no provenance column
// (verified_source == ”) while plugin_installs.source == 'BUNDLED'. Because a
// prior local same-ID install could have planted that endpoint before bundled
// restoration, the proxy must refuse outbound credential injection until the
// verified official KCT explicitly re-saves the endpoint.
func TestLegacyBundledKCTCustomEndpointRequiresReconfirmationAfterUpgrade(t *testing.T) {
	ctx := context.Background()
	dataDir := t.TempDir()
	db, err := storage.Open(filepath.Join(dataDir, "legacy.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })

	// Create the exact pre-migration schema (without verified_source) and seed a
	// bundled KCT install + a historical customEndpoint row with unknown origin.
	if err := storage.Migrate(db, "plugins", migrations[:len(migrations)-2]); err != nil {
		t.Fatalf("seed legacy schema: %v", err)
	}

	seenAuth := ""
	target := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		seenAuth = r.Header.Get("Authorization")
		w.WriteHeader(http.StatusOK)
		fmt.Fprint(w, `{"ok":true}`)
	}))
	t.Cleanup(target.Close)

	bundledFiles := map[string][]byte{
		"plugin.json": []byte(`{
			"id": "` + KCTPluginID + `", "name": "KCT", "version": "1.0.9", "apiVersion": 1,
			"hostVersions": ["1.*"], "entry": {"renderer": "renderer.js"},
			"capabilities": ["storage", "net:https", "net:127.0.0.1", "credentials:translator"]
		}`),
		"renderer.js": []byte("export function activate(){}\n"),
		"LICENSE":     []byte("MIT\n"),
	}
	bundled := map[string]map[string][]byte{KCTPluginID: bundledFiles}
	digests := map[string]string{KCTPluginID: ContentDigest(bundledFiles)}
	legacySettings, _ := json.Marshal(map[string]any{
		"provider":       "custom",
		"customEndpoint": target.URL + "/translate",
		"useCredential":  true,
	})
	if _, err := db.Exec(`INSERT INTO plugin_storage(plugin_id,key,value,updated_at) VALUES(?,?,?,?)`,
		KCTPluginID, KCTSettingsKey, legacySettings, "2026-01-01T00:00:00Z"); err != nil {
		t.Fatal(err)
	}

	manager, err := New(db, func() bool { return false },
		WithDataDir(dataDir),
		WithBundled(func() (map[string]map[string][]byte, error) { return bundled, nil }),
		WithOfficial(func() (map[string]string, error) { return digests, nil }),
	)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = manager.Close() })
	vault := testVault(t)
	manager.UseVault(vault)
	if err := manager.ReleaseBundled(ctx, bundled); err != nil {
		t.Fatal(err)
	}
	enabled, err := manager.Enable(ctx, KCTPluginID)
	if err != nil {
		t.Fatal(err)
	}
	if code, body := callPlugin(t, manager, enabled.Token, "credentials.save", map[string]any{
		"name": "translator", "value": "official-secret-after-upgrade",
	}); code != http.StatusOK {
		t.Fatalf("credentials.save => %d %s", code, mustString(body))
	}

	// Pre-upgrade unverified customEndpoint must NOT authorize credential delivery.
	code, netEnv := callPlugin(t, manager, enabled.Token, "net.fetch", map[string]any{
		"url":        target.URL + "/translate",
		"method":     "POST",
		"credential": "translator",
	})
	if code != http.StatusForbidden {
		t.Fatalf("unverified legacy endpoint net.fetch => %d %s, want 403", code, mustString(netEnv))
	}
	if err := errCodeOf(netEnv, "PLUGIN_NET_ENDPOINT_DENIED"); err != nil {
		t.Fatalf("wrong error code for unverified legacy endpoint: %v", err)
	}
	if seenAuth != "" {
		t.Fatalf("official credential leaked to unverified legacy endpoint: %q", seenAuth)
	}

	// Changing ordinary preferences (like targetLanguage) from the inline popover
	// without endpointConfirmed=true must NOT promote the unverified legacy
	// customEndpoint into a verified binding.
	if code, body := callPlugin(t, manager, enabled.Token, "storage.set", map[string]any{
		"key": KCTSettingsKey,
		"value": map[string]any{
			"targetLanguage": "en",
			"provider":       "custom",
			"customEndpoint": target.URL + "/translate",
			"useCredential":  true,
		},
	}); code != http.StatusOK {
		t.Fatalf("popover preference storage.set => %d %s", code, mustString(body))
	}
	code, netEnv = callPlugin(t, manager, enabled.Token, "net.fetch", map[string]any{
		"url":        target.URL + "/translate",
		"method":     "POST",
		"credential": "translator",
	})
	if code != http.StatusForbidden {
		t.Fatalf("popover preference change accidentally trusted legacy endpoint => %d %s, want 403", code, mustString(netEnv))
	}
	if seenAuth != "" {
		t.Fatalf("official credential leaked after ordinary preference change: %q", seenAuth)
	}

	// Once verified official KCT explicitly re-saves settings from the settings
	// page (endpointConfirmed=true), verified_source is stamped and works.
	if code, body := callPlugin(t, manager, enabled.Token, "storage.set", map[string]any{
		"key": KCTSettingsKey,
		"value": map[string]any{
			"targetLanguage":    "en",
			"provider":          "custom",
			"customEndpoint":    target.URL + "/translate",
			"useCredential":     true,
			"endpointConfirmed": true,
		},
	}); code != http.StatusOK {
		t.Fatalf("official storage.set => %d %s", code, mustString(body))
	}
	code, netEnv = callPlugin(t, manager, enabled.Token, "net.fetch", map[string]any{
		"url":        target.URL + "/translate",
		"method":     "POST",
		"credential": "translator",
	})
	if code != http.StatusOK {
		t.Fatalf("confirmed official endpoint net.fetch => %d %s, want 200", code, mustString(netEnv))
	}
	if seenAuth != "Bearer official-secret-after-upgrade" {
		t.Fatalf("confirmed endpoint got Authorization=%q", seenAuth)
	}

	// Subsequent ordinary preference changes keep the verified status while the
	// confirmed custom endpoint binding stays identical.
	if code, body := callPlugin(t, manager, enabled.Token, "storage.set", map[string]any{
		"key": KCTSettingsKey,
		"value": map[string]any{
			"targetLanguage": "ja",
			"provider":       "custom",
			"customEndpoint": target.URL + "/translate",
			"useCredential":  true,
		},
	}); code != http.StatusOK {
		t.Fatalf("follow-up preference storage.set => %d %s", code, mustString(body))
	}
	seenAuth = ""
	code, netEnv = callPlugin(t, manager, enabled.Token, "net.fetch", map[string]any{
		"url":        target.URL + "/translate",
		"method":     "POST",
		"credential": "translator",
	})
	if code != http.StatusOK || seenAuth != "Bearer official-secret-after-upgrade" {
		t.Fatalf("already-confirmed endpoint broke after language change: code=%d auth=%q body=%s", code, seenAuth, mustString(netEnv))
	}
}

// TestKCTUpgradeFrom109To1010AndMalformedConfirm proves two upgrade invariants:
// (1) bumping bundled KCT from 1.0.9 to 1.0.10 makes ReleaseBundled replace a
// v0.2.14 on-disk 1.0.9 copy so the new settings.js confirmation flow and
// official digest both take effect; (2) a malformed endpointConfirmed field
// (e.g. string instead of boolean) keeps the row unverified instead of silently
// trusting the custom endpoint.
func TestKCTUpgradeFrom109To1010AndMalformedConfirm(t *testing.T) {
	ctx := context.Background()
	dataDir := t.TempDir()
	db, err := storage.Open(filepath.Join(dataDir, "kct-upgrade.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })

	oldFiles := map[string][]byte{
		"plugin.json": []byte(`{
			"id": "` + KCTPluginID + `", "name": "KCT", "version": "1.0.9", "apiVersion": 1,
			"hostVersions": ["1.*"], "entry": {"renderer": "renderer.js", "settings": "settings.js"},
			"capabilities": ["storage", "net:https", "net:127.0.0.1", "credentials:translator"]
		}`),
		"renderer.js": []byte("export function activate(){}\n"),
		"settings.js": []byte("export function mount(){/* old 1.0.9 without endpointConfirmed */}\n"),
		"LICENSE":     []byte("MIT\n"),
	}
	oldBundled := map[string]map[string][]byte{KCTPluginID: oldFiles}
	oldDigests := map[string]string{KCTPluginID: ContentDigest(oldFiles)}

	prev, err := New(db, func() bool { return false },
		WithDataDir(dataDir),
		WithBundled(func() (map[string]map[string][]byte, error) { return oldBundled, nil }),
		WithOfficial(func() (map[string]string, error) { return oldDigests, nil }),
	)
	if err != nil {
		t.Fatal(err)
	}
	vault := testVault(t)
	prev.UseVault(vault)
	if err := prev.ReleaseBundled(ctx, oldBundled); err != nil {
		t.Fatal(err)
	}
	if _, err := prev.Enable(ctx, KCTPluginID); err != nil {
		t.Fatal(err)
	}
	if err := vault.Put(ctx, "translator", []byte("legacy-v0214-secret")); err != nil {
		t.Fatal(err)
	}
	seenAuth := ""
	target := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		seenAuth = r.Header.Get("Authorization")
		w.WriteHeader(http.StatusOK)
		fmt.Fprint(w, `{"ok":true}`)
	}))
	t.Cleanup(target.Close)
	legacySettings, _ := json.Marshal(map[string]any{
		"provider":       "custom",
		"customEndpoint": target.URL + "/translate",
		"useCredential":  true,
	})
	if err := storageSet(ctx, db, KCTPluginID, KCTSettingsKey, legacySettings, prev.now()); err != nil {
		t.Fatal(err)
	}
	if err := prev.Close(); err != nil {
		t.Fatal(err)
	}

	// Upgrade to bundled 1.0.10 (matching real v0.2.14 -> candidate KCT bump).
	newFiles := map[string][]byte{
		"plugin.json": []byte(`{
			"id": "` + KCTPluginID + `", "name": "KCT", "version": "1.0.10", "apiVersion": 1,
			"hostVersions": ["1.*"], "entry": {"renderer": "renderer.js", "settings": "settings.js"},
			"capabilities": ["storage", "net:https", "net:127.0.0.1", "credentials:translator"]
		}`),
		"renderer.js": []byte("export function activate(){}\n"),
		"settings.js": []byte("export function mount(){/* 1.0.10 with endpointConfirmed:true */}\n"),
		"LICENSE":     []byte("MIT\n"),
	}
	newBundled := map[string]map[string][]byte{KCTPluginID: newFiles}
	newDigests := map[string]string{KCTPluginID: ContentDigest(newFiles)}

	cur, err := New(db, func() bool { return false },
		WithDataDir(dataDir),
		WithBundled(func() (map[string]map[string][]byte, error) { return newBundled, nil }),
		WithOfficial(func() (map[string]string, error) { return newDigests, nil }),
	)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = cur.Close() })
	cur.UseVault(vault)
	if err := cur.ReleaseBundled(ctx, newBundled); err != nil {
		t.Fatal(err)
	}
	got, ok := cur.Get(KCTPluginID)
	if !ok || got.Version != "1.0.10" {
		t.Fatalf("ReleaseBundled did not upgrade KCT to 1.0.10: ok=%v got=%+v", ok, got)
	}
	enabled, err := cur.Enable(ctx, KCTPluginID)
	if err != nil {
		t.Fatalf("enable upgraded KCT 1.0.10: %v", err)
	}
	token := enabled.Token
	if token == "" {
		token = cur.tokens[KCTPluginID]
	}

	// Malformed endpointConfirmed type ("yes" instead of boolean) must NOT be
	// stamped as verified.
	if code, body := callPlugin(t, cur, token, "storage.set", map[string]any{
		"key": KCTSettingsKey,
		"value": map[string]any{
			"provider":          "custom",
			"customEndpoint":    target.URL + "/translate",
			"useCredential":     true,
			"endpointConfirmed": "yes",
		},
	}); code != http.StatusOK {
		t.Fatalf("storage.set with malformed endpointConfirmed => %d %s", code, mustString(body))
	}
	code, netEnv := callPlugin(t, cur, token, "net.fetch", map[string]any{
		"url":        target.URL + "/translate",
		"method":     "POST",
		"credential": "translator",
	})
	if code != http.StatusForbidden || seenAuth != "" {
		t.Fatalf("malformed endpointConfirmed trusted custom endpoint: code=%d auth=%q body=%s", code, seenAuth, mustString(netEnv))
	}

	// Explicit settings save with boolean endpointConfirmed=true succeeds and
	// delivers the retained legacy translator secret.
	if code, body := callPlugin(t, cur, token, "storage.set", map[string]any{
		"key": KCTSettingsKey,
		"value": map[string]any{
			"provider":          "custom",
			"customEndpoint":    target.URL + "/translate",
			"useCredential":     true,
			"endpointConfirmed": true,
		},
	}); code != http.StatusOK {
		t.Fatalf("reconfirm storage.set => %d %s", code, mustString(body))
	}
	code, netEnv = callPlugin(t, cur, token, "net.fetch", map[string]any{
		"url":        target.URL + "/translate",
		"method":     "POST",
		"credential": "translator",
	})
	if code != http.StatusOK || seenAuth != "Bearer legacy-v0214-secret" {
		t.Fatalf("upgraded KCT 1.0.10 translation failed after reconfirmation: code=%d auth=%q body=%s", code, seenAuth, mustString(netEnv))
	}
}
