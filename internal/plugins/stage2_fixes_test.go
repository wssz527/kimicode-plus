package plugins

import (
	"context"
	"crypto/ed25519"
	"crypto/rand"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"enhancedkimi/internal/storage"
)

type selectiveEnableGate struct {
	mu           sync.Mutex
	calls        int
	refuseOnCall int
}

func (g *selectiveEnableGate) CheckEnable(context.Context, string) (string, string) {
	g.mu.Lock()
	defer g.mu.Unlock()
	g.calls++
	if g.calls == g.refuseOnCall {
		return "TEST_GATE_REFUSE_V2", "测试门禁拒绝 v2 启用"
	}
	return "", ""
}

type blockingWaitCore struct {
	mu        sync.Mutex
	lastInput map[string]any
	started   chan struct{}
	canceled  chan struct{}
	blockWait bool
}

func (c *blockingWaitCore) Action(ctx context.Context, action string, payload json.RawMessage) (any, error) {
	body := map[string]any{}
	if len(payload) > 0 {
		_ = json.Unmarshal(payload, &body)
	}
	c.mu.Lock()
	c.lastInput = body
	block := c.blockWait && action == "sessions.wait"
	c.mu.Unlock()
	if block {
		close(c.started)
		<-ctx.Done()
		close(c.canceled)
		return nil, ctx.Err()
	}
	return map[string]any{"ok": true, "action": action, "payload": body}, nil
}

func (c *blockingWaitCore) Events() EventSource { return nil }

func TestDeclarativePluginWithoutSettingsSchemaDoesNotPanicAndPreRegistersCommands(t *testing.T) {
	ctx := context.Background()
	m, root := testManager(t, func() bool { return false })
	rawManifest := `{
		"id": "test.declarative-cmd",
		"name": "Declarative Cmd",
		"version": "1.0.0",
		"apiVersion": 2,
		"hostVersions": ["1.*"],
		"entry": {"renderer": "renderer.js"},
		"capabilities": ["commands"],
		"activationEvents": ["onCommand:test.declarative-cmd.ping"],
		"contributes": {
			"commands": [{"id": "test.declarative-cmd.ping", "title": "Ping"}]
		}
	}`
	src := writePluginDir(t, filepath.Join(root, "src"), rawManifest, nil)
	caps := []string{"commands"}
	installed, err := m.Install(ctx, InstallRequest{
		Root:              src,
		PackageDigest:     previewDigest(t, m, src),
		Capabilities:      &caps,
		ConfirmPrivileged: true,
	})
	if err != nil {
		t.Fatalf("install failed: %v", err)
	}
	if installed.Contributes == nil || installed.Contributes.SettingsSchema != nil {
		t.Fatalf("unexpected contributes on install: %+v", installed.Contributes)
	}
	if list := m.List(); len(list) != 1 {
		t.Fatalf("List() failed after declarative install: %+v", list)
	}
	enabled, err := m.Enable(ctx, "test.declarative-cmd")
	if err != nil {
		t.Fatalf("Enable failed: %v", err)
	}
	if enabled.Revision <= 0 {
		t.Fatalf("expected positive Revision on enabled plugin, got %d", enabled.Revision)
	}
	tok, err := m.Token("test.declarative-cmd")
	if err != nil {
		t.Fatalf("Token failed: %v", err)
	}
	rawCmds, err := m.runAction(ctx, "test.declarative-cmd", tok, "commands.list", nil, nil)
	if err != nil {
		t.Fatalf("commands.list failed: %v", err)
	}
	encodedCmds, _ := json.Marshal(rawCmds)
	if !strings.Contains(string(encodedCmds), "test.declarative-cmd.ping") {
		t.Fatalf("expected static contributed command pre-registered on Enable, got %s", encodedCmds)
	}
}

func TestSettingsSchemaFullSDKFieldsRoundTrip(t *testing.T) {
	raw := []byte(`{
		"id": "test.schema-full",
		"name": "Schema Full",
		"version": "1.0.0",
		"apiVersion": 1,
		"hostVersions": ["1.*"],
		"entry": {"renderer": "renderer.js"},
		"capabilities": ["ui:settings"],
		"contributes": {
			"settingsSchema": {
				"fields": [
					{
						"key": "notes",
						"type": "textarea",
						"label": "Notes",
						"help": "Long text",
						"placeholder": "Enter notes",
						"required": true
					},
					{
						"key": "token",
						"type": "secret",
						"title": "API Token",
						"pattern": "^sk-[a-z0-9]+$"
					},
					{
						"key": "threshold",
						"type": "number",
						"min": 1,
						"max": 100,
						"step": 5,
						"default": 25
					},
					{
						"key": "mode",
						"type": "select",
						"options": ["fast", {"value": "safe", "label": "Safe Mode"}],
						"default": "safe"
					}
				]
			}
		}
	}`)
	manifest, err := ParseManifest(raw)
	if err != nil {
		t.Fatalf("ParseManifest failed: %v", err)
	}
	fields := manifest.Contributes.SettingsSchema.Fields
	if len(fields) != 4 {
		t.Fatalf("expected 4 fields, got %d", len(fields))
	}
	if fields[0].Type != "textarea" || fields[0].Label != "Notes" || fields[0].Help != "Long text" || fields[0].Placeholder != "Enter notes" || !fields[0].Required {
		t.Fatalf("textarea field mismatch: %+v", fields[0])
	}
	if fields[1].Type != "secret" || fields[1].Pattern != "^sk-[a-z0-9]+$" {
		t.Fatalf("secret field mismatch: %+v", fields[1])
	}
	if fields[2].Min == nil || *fields[2].Min != 1 || fields[2].Max == nil || *fields[2].Max != 100 || fields[2].Step == nil || *fields[2].Step != 5 {
		t.Fatalf("number bounds mismatch: %+v", fields[2])
	}
	if len(fields[3].Options) != 2 || fields[3].Options[0].Value != "fast" || fields[3].Options[1].Value != "safe" || fields[3].Options[1].Label != "Safe Mode" {
		t.Fatalf("select options mismatch: %+v", fields[3].Options)
	}
	reEncoded, err := json.Marshal(manifest.Contributes.SettingsSchema)
	if err != nil {
		t.Fatalf("marshal settingsSchema failed: %v", err)
	}
	var roundTrip ManifestSettingsSchema
	if err := json.Unmarshal(reEncoded, &roundTrip); err != nil {
		t.Fatalf("round-trip unmarshal failed: %v", err)
	}
	if len(roundTrip.Fields) != 4 || roundTrip.Fields[3].Options[1].Label != "Safe Mode" {
		t.Fatalf("round-trip lost option label: %+v", roundTrip)
	}
}

func TestEvaluateFirstInstallMinCoreVersionBoundaries(t *testing.T) {
	ctx := context.Background()
	pub, priv, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	keys := map[string]ed25519.PublicKey{DefaultOfficialKeyID: pub}
	makeFiles := func(id string) map[string][]byte {
		return map[string][]byte{
			"plugin.json": []byte(`{"id":"` + id + `","name":"` + id + `","version":"1.0.0","apiVersion":1,"hostVersions":["1.*"],"entry":{"renderer":"renderer.js"},"capabilities":["ui:sidebar"]}`),
			"renderer.js": []byte("export function activate() {}\n"),
		}
	}
	eOlder, _ := makeSignedEntry(t, makeFiles("kimicode-plus.older"), "0.2.14", "")
	eEqual, _ := makeSignedEntry(t, makeFiles("kimicode-plus.equal"), "0.2.15", "")
	eNewer, _ := makeSignedEntry(t, makeFiles("kimicode-plus.newer"), "0.2.16", "")
	signed, err := SignPluginCatalog(OfficialPluginCatalog{
		GeneratedAt: "2026-12-03T00:00:00Z",
		Plugins:     []OfficialPluginEntry{eOlder, eEqual, eNewer},
	}, DefaultOfficialKeyID, priv)
	if err != nil {
		t.Fatal(err)
	}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.HasSuffix(r.URL.Path, PluginManifestAssetName) {
			_, _ = w.Write(signed)
			return
		}
		http.NotFound(w, r)
	}))
	defer srv.Close()

	root := t.TempDir()
	db, err := storage.Open(filepath.Join(root, "plugins.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	mgr, err := New(
		db,
		func() bool { return false },
		WithDataDir(root),
		WithHostVersion("1.5.1"),
		WithUpdater(UpdateOptions{
			CoreVersion:       "0.2.15",
			Repo:              "owner/repo",
			ReleaseBaseURL:    srv.URL,
			AllowInsecureHTTP: true,
			OfficialKeys:      keys,
		}),
	)
	if err != nil {
		t.Fatal(err)
	}
	defer mgr.Close()

	status, err := mgr.CheckUpdates(ctx)
	if err != nil {
		t.Fatalf("CheckUpdates failed: %v", err)
	}
	if !status.Items["kimicode-plus.older"].InstallAvailable {
		t.Fatalf("minCoreVersion < coreVersion should be installable: %+v", status.Items["kimicode-plus.older"])
	}
	if !status.Items["kimicode-plus.equal"].InstallAvailable {
		t.Fatalf("minCoreVersion == coreVersion should be installable: %+v", status.Items["kimicode-plus.equal"])
	}
	if status.Items["kimicode-plus.newer"].InstallAvailable {
		t.Fatalf("minCoreVersion > coreVersion must not be installable: %+v", status.Items["kimicode-plus.newer"])
	}
}

func TestOfficialUpdateRendererReadyAndFatalErrorRollback(t *testing.T) {
	runScenario := func(t *testing.T, triggerError, restart bool) {
		ctx := context.Background()
		pub, priv, err := ed25519.GenerateKey(rand.Reader)
		if err != nil {
			t.Fatal(err)
		}
		keys := map[string]ed25519.PublicKey{DefaultOfficialKeyID: pub}
		v1Files := map[string][]byte{
			"plugin.json": []byte(`{"id":"kimicode-plus.kct","name":"KCT","version":"1.0.0","apiVersion":1,"hostVersions":["1.*"],"entry":{"renderer":"renderer.js"},"capabilities":["ui:thinking","storage"]}`),
			"renderer.js": []byte("export function activate() { return 'v1'; }\n"),
			"LICENSE":     []byte("MIT\n"),
		}
		v2Files := map[string][]byte{
			"plugin.json": []byte(`{"id":"kimicode-plus.kct","name":"KCT","version":"1.0.1","apiVersion":1,"hostVersions":["1.*"],"entry":{"renderer":"renderer.js"},"capabilities":["ui:thinking","storage"]}`),
			"renderer.js": []byte("export function activate() { throw new Error('v2 broken'); }\n"),
			"LICENSE":     []byte("MIT\n"),
		}
		entryV2, archiveV2 := makeSignedEntry(t, v2Files, "", "")
		signed, err := SignPluginCatalog(OfficialPluginCatalog{
			GeneratedAt: "2026-12-03T00:00:00Z",
			Plugins:     []OfficialPluginEntry{entryV2},
		}, DefaultOfficialKeyID, priv)
		if err != nil {
			t.Fatal(err)
		}
		v3Files := map[string][]byte{
			"plugin.json": []byte(strings.Replace(string(v2Files["plugin.json"]), "1.0.1", "1.0.2", 1)),
			"renderer.js": []byte("export function activate() { return 'v3'; }\n"),
			"LICENSE":     v2Files["LICENSE"],
		}
		entryV3, archiveV3 := makeSignedEntry(t, v3Files, "", "")
		signedV3, err := SignPluginCatalog(OfficialPluginCatalog{
			GeneratedAt: "2026-12-03T00:00:00Z",
			Plugins:     []OfficialPluginEntry{entryV3},
		}, DefaultOfficialKeyID, priv)
		if err != nil {
			t.Fatal(err)
		}
		var catalogMu sync.Mutex
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			switch {
			case strings.HasSuffix(r.URL.Path, PluginManifestAssetName):
				catalogMu.Lock()
				defer catalogMu.Unlock()
				_, _ = w.Write(signed)
			case strings.HasSuffix(r.URL.Path, entryV2.Archive):
				_, _ = w.Write(archiveV2)
			case strings.HasSuffix(r.URL.Path, entryV3.Archive):
				_, _ = w.Write(archiveV3)
			default:
				http.NotFound(w, r)
			}
		}))
		defer srv.Close()

		root := t.TempDir()
		db, err := storage.Open(filepath.Join(root, "plugins.db"))
		if err != nil {
			t.Fatal(err)
		}
		defer db.Close()
		bundledSet := map[string]map[string][]byte{"kimicode-plus.kct": v1Files}
		newManager := func() (*Manager, error) {
			return New(
				db,
				func() bool { return false },
				WithDataDir(root),
				WithHostVersion("1.5.1"),
				WithBundled(func() (map[string]map[string][]byte, error) { return bundledSet, nil }),
				WithOfficial(func() (map[string]string, error) {
					return map[string]string{"kimicode-plus.kct": ContentDigest(v1Files)}, nil
				}),
				WithUpdater(UpdateOptions{
					CoreVersion:       "0.2.15",
					Repo:              "owner/repo",
					ReleaseBaseURL:    srv.URL,
					AllowInsecureHTTP: true,
					OfficialKeys:      keys,
				}),
			)
		}
		mgr, err := newManager()
		if err != nil {
			t.Fatal(err)
		}
		defer mgr.Close()

		if err := mgr.ReleaseBundled(ctx, bundledSet); err != nil {
			t.Fatal(err)
		}
		if _, err := mgr.Enable(ctx, "kimicode-plus.kct"); err != nil {
			t.Fatal(err)
		}
		if _, err := mgr.CheckUpdates(ctx); err != nil {
			t.Fatal(err)
		}
		updated, err := mgr.ApplyUpdate(ctx, "kimicode-plus.kct", UpdateRequest{ExpectedVersion: "1.0.1"})
		if err != nil {
			t.Fatalf("ApplyUpdate failed: %v", err)
		}
		pluginDir := filepath.Join(root, "plugins", "kimicode-plus.kct")
		if _, err := os.Stat(pluginDir + ".previous"); err != nil {
			t.Fatalf("expected .previous retained while awaiting renderer ready: %v", err)
		}
		if _, err := os.Stat(updateTxPath(pluginDir)); err != nil {
			t.Fatalf("expected update-tx.json retained while awaiting renderer ready: %v", err)
		}
		oldRevision := updated.Revision
		if restart {
			if err := mgr.Close(); err != nil {
				t.Fatal(err)
			}
			mgr, err = newManager()
			if err != nil {
				t.Fatal(err)
			}
			defer mgr.Close()
			updated = mgr.Get2("kimicode-plus.kct")
			tx, err := readUpdateTx(pluginDir)
			if err != nil || tx.NewRevision != updated.Revision || updated.Revision == oldRevision {
				t.Fatalf("pending transaction was not rebound: previous=%d live=%d tx=%+v err=%v", oldRevision, updated.Revision, tx, err)
			}
		}
		tok, err := mgr.Token("kimicode-plus.kct")
		if err != nil {
			t.Fatal(err)
		}

		if restart {
			payload, _ := json.Marshal(map[string]any{"revision": oldRevision, "surface": "host"})
			res, err := mgr.runAction(ctx, "kimicode-plus.kct", tok, "report.ready", payload, nil)
			if err != nil || res.(map[string]any)["stale"] != true || res.(map[string]any)["committed"] != false {
				t.Fatalf("previous activation ready = %+v, %v", res, err)
			}
		}
		if !triggerError {
			payload, _ := json.Marshal(map[string]any{"revision": updated.Revision, "surface": "host"})
			res, err := mgr.runAction(ctx, "kimicode-plus.kct", tok, "report.ready", payload, nil)
			if err != nil {
				t.Fatalf("report.ready failed: %v", err)
			}
			mRes, _ := res.(map[string]any)
			if mRes["committed"] != true {
				t.Fatalf("expected committed=true, got %+v", res)
			}
			if _, err := os.Stat(pluginDir + ".previous"); !os.IsNotExist(err) {
				t.Fatal(".previous not cleaned up after report.ready")
			}
			if _, err := os.Stat(updateTxPath(pluginDir)); !os.IsNotExist(err) {
				t.Fatal("update-tx.json not cleaned up after report.ready")
			}
			if restart {
				lateFailure, _ := json.Marshal(map[string]any{"message": "ready response lost", "fatal": true, "revision": updated.Revision, "pendingUpdateOnly": true})
				res, err := mgr.runAction(ctx, "kimicode-plus.kct", tok, "report.error", lateFailure, nil)
				if err != nil || res.(map[string]any)["stopped"] != false || mgr.Get2("kimicode-plus.kct").State != StateEnabled {
					t.Fatalf("late rollback must leave a committed activation enabled: %+v, %v", res, err)
				}
				catalogMu.Lock()
				signed = signedV3
				catalogMu.Unlock()
				if _, err := mgr.CheckUpdates(ctx); err != nil {
					t.Fatal(err)
				}
				updated, err = mgr.ApplyUpdate(ctx, "kimicode-plus.kct", UpdateRequest{ExpectedVersion: "1.0.2"})
				if err != nil || updated.Version != "1.0.2" {
					t.Fatalf("next official update = %+v, %v", updated, err)
				}
			}
			return
		}

		payload, _ := json.Marshal(map[string]any{
			"message":  "activate threw",
			"code":     "ACTIVATE_FAILED",
			"fatal":    true,
			"revision": updated.Revision,
		})
		res, err := mgr.runAction(ctx, "kimicode-plus.kct", tok, "report.error", payload, nil)
		if err != nil {
			t.Fatalf("report.error failed: %v", err)
		}
		mRes, _ := res.(map[string]any)
		if mRes["rolledBack"] != true {
			t.Fatalf("expected rolledBack=true on fatal renderer error, got %+v", res)
		}
		after := mgr.Get2("kimicode-plus.kct")
		if after.Version != "1.0.0" || after.State != StateEnabled || !after.Enabled {
			t.Fatalf("expected rollback to re-enabled v1.0.0, got %+v", after)
		}
		rawRenderer, err := os.ReadFile(filepath.Join(pluginDir, "renderer.js"))
		if err != nil || !strings.Contains(string(rawRenderer), "v1") {
			t.Fatalf("renderer.js not restored to v1: %v %s", err, rawRenderer)
		}
	}

	t.Run("report.ready commits pending update", func(t *testing.T) { runScenario(t, false, false) })
	t.Run("fatal report.error rolls back to enabled v1", func(t *testing.T) { runScenario(t, true, false) })
	t.Run("restart rebinds report.ready and allows next official update", func(t *testing.T) { runScenario(t, false, true) })
}

func TestOfficialUpdateStartupRecoveryFromSwappedCrash(t *testing.T) {
	ctx := context.Background()
	root := t.TempDir()
	dbPath := filepath.Join(root, "plugins.db")
	db, err := storage.Open(dbPath)
	if err != nil {
		t.Fatal(err)
	}
	v1Files := map[string][]byte{
		"plugin.json": []byte(`{"id":"kimicode-plus.kct","name":"KCT","version":"1.0.0","apiVersion":1,"hostVersions":["1.*"],"entry":{"renderer":"renderer.js"},"capabilities":["ui:thinking"]}`),
		"renderer.js": []byte("export function activate() { return 'v1'; }\n"),
		"LICENSE":     []byte("MIT\n"),
	}
	bundledSet := map[string]map[string][]byte{"kimicode-plus.kct": v1Files}
	mgr, err := New(db, func() bool { return false }, WithDataDir(root), WithHostVersion("1.5.1"))
	if err != nil {
		t.Fatal(err)
	}
	if err := mgr.ReleaseBundled(ctx, bundledSet); err != nil {
		t.Fatal(err)
	}
	if err := mgr.Close(); err != nil {
		t.Fatal(err)
	}
	_ = db.Close()

	// Simulate crash right after directory swap and before DB update.
	target := filepath.Join(root, "plugins", "kimicode-plus.kct")
	backup := target + ".previous"
	if err := os.Rename(target, backup); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(target, 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(target, "plugin.json"), []byte(`{"id":"kimicode-plus.kct","name":"KCT","version":"2.0.0","apiVersion":1,"hostVersions":["1.*"],"entry":{"renderer":"renderer.js"},"capabilities":["ui:thinking"]}`), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(target, "renderer.js"), []byte("export function activate() { return 'v2'; }\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := writeUpdateTx(target, updateTransaction{
		PluginID:   "kimicode-plus.kct",
		Phase:      "swapped",
		OldVersion: "1.0.0",
		NewVersion: "2.0.0",
	}); err != nil {
		t.Fatal(err)
	}

	db2, err := storage.Open(dbPath)
	if err != nil {
		t.Fatal(err)
	}
	defer db2.Close()
	mgr2, err := New(db2, func() bool { return false }, WithDataDir(root), WithHostVersion("1.5.1"))
	if err != nil {
		t.Fatal(err)
	}
	defer mgr2.Close()

	recovered := mgr2.Get2("kimicode-plus.kct")
	if recovered.Version != "1.0.0" {
		t.Fatalf("expected recovered version 1.0.0, got %+v", recovered)
	}
	raw, err := os.ReadFile(filepath.Join(target, "renderer.js"))
	if err != nil || !strings.Contains(string(raw), "v1") {
		t.Fatalf("swapped crash recovery did not restore v1 files: %v %s", err, raw)
	}
	if _, err := os.Stat(updateTxPath(target)); !os.IsNotExist(err) {
		t.Fatal("update-tx.json should be removed after recovery")
	}
}

func TestBackfillOfficialManifestRespectsDisabledAndUninstall(t *testing.T) {
	ctx := context.Background()
	pub, priv, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	v1Files := map[string][]byte{
		"plugin.json": []byte(`{"id":"kimicode-plus.kct","name":"KCT","version":"1.0.0","apiVersion":1,"hostVersions":["1.*"],"entry":{"renderer":"renderer.js"},"capabilities":["ui:thinking"]}`),
		"renderer.js": []byte("export function activate() {}\n"),
		"LICENSE":     []byte("MIT\n"),
	}
	entryV1, _ := makeSignedEntry(t, v1Files, "", "")
	signed, err := SignPluginCatalog(OfficialPluginCatalog{
		GeneratedAt: "2026-12-03T00:00:00Z",
		Plugins:     []OfficialPluginEntry{entryV1},
	}, DefaultOfficialKeyID, priv)
	if err != nil {
		t.Fatal(err)
	}
	catalog, err := VerifySignedPluginManifest(signed, map[string]ed25519.PublicKey{DefaultOfficialKeyID: pub})
	if err != nil {
		t.Fatal(err)
	}

	root := t.TempDir()
	db, err := storage.Open(filepath.Join(root, "plugins.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	bundledSet := map[string]map[string][]byte{"kimicode-plus.kct": v1Files}
	mgr, err := New(db, func() bool { return false }, WithDataDir(root), WithHostVersion("1.5.1"))
	if err != nil {
		t.Fatal(err)
	}
	defer mgr.Close()
	if err := mgr.ReleaseBundled(ctx, bundledSet); err != nil {
		t.Fatal(err)
	}
	// Disabled plugin keeps disabled state when backfilled.
	mgr.backfillOfficialManifests(ctx, &catalog, signed)
	got := mgr.Get2("kimicode-plus.kct")
	if got.State != StateDisabled || got.Enabled {
		t.Fatalf("backfill mutated disabled plugin state: %+v", got)
	}
	// Uninstalled plugin tombstone must not be resurrected by conditional SQL update.
	if err := mgr.Uninstall(ctx, "kimicode-plus.kct"); err != nil {
		t.Fatal(err)
	}
	updated, err := updateOfficialManifestIfUnchanged(ctx, db, "kimicode-plus.kct", "1.0.0", SourceBundled, signed)
	if err != nil {
		t.Fatalf("conditional update error: %v", err)
	}
	if updated {
		t.Fatal("conditional backfill modified an uninstalled tombstone row")
	}
	if _, exists := mgr.Get("kimicode-plus.kct"); exists {
		t.Fatal("uninstalled plugin reappeared after backfill")
	}
}

func TestDevWatchPreservesEnabledStateOnReload(t *testing.T) {
	ctx := context.Background()
	manager, root := testManager(t, func() bool { return false })
	source := writePluginDir(t, filepath.Join(root, "source"), devWatchManifest("1.0.0"), nil)
	if _, err := manager.Install(ctx, InstallRequest{
		Root:          source,
		PackageDigest: previewDigest(t, manager, source),
		Capabilities:  &[]string{"ui:sidebar"},
	}); err != nil {
		t.Fatalf("install: %v", err)
	}
	if _, err := manager.Enable(ctx, "test.devwatch"); err != nil {
		t.Fatalf("enable: %v", err)
	}
	if _, err := manager.StartDevWatch(ctx, "test.devwatch", source); err != nil {
		t.Fatalf("start dev watch: %v", err)
	}

	writePluginDir(t, source, devWatchManifest("1.0.1"), nil)
	deadline := time.Now().Add(5 * time.Second)
	for {
		watches := manager.DevWatches()
		if len(watches) == 1 && !watches[0].LastChange.IsZero() {
			p, ok := manager.Get("test.devwatch")
			if !ok || p.Version != "1.0.1" {
				t.Fatalf("dev watch reload did not commit 1.0.1: ok=%v got=%+v", ok, p)
			}
			if p.State != StateEnabled || !p.Enabled {
				t.Fatalf("dev watch reload dropped enabled state: %+v", p)
			}
			return
		}
		if time.Now().After(deadline) {
			p, _ := manager.Get("test.devwatch")
			t.Fatalf("source change never reloaded; got %+v watches=%+v", p, watches)
		}
		time.Sleep(50 * time.Millisecond)
	}
}

func TestSessionsWaitDefaultTimeoutCancelOnDisableAndTaskWatchRelease(t *testing.T) {
	ctx := context.Background()
	m, _ := testManager(t, func() bool { return false })
	core := &blockingWaitCore{
		started:  make(chan struct{}),
		canceled: make(chan struct{}),
	}
	m.UseCore(core)

	id := "kimicode-plus.wait-cancel"
	caps := []string{CapSessionsRead}
	src := writePluginDir(t, t.TempDir(), manifestFor(id, 2, caps), nil)
	if _, err := m.Install(ctx, InstallRequest{
		Root:              src,
		PackageDigest:     previewDigest(t, m, src),
		Capabilities:      &caps,
		ConfirmPrivileged: true,
	}); err != nil {
		t.Fatal(err)
	}
	if _, err := m.Enable(ctx, id); err != nil {
		t.Fatal(err)
	}
	tok, err := m.Token(id)
	if err != nil {
		t.Fatal(err)
	}

	// 1. Omitted timeoutMs defaults to 10000ms.
	if _, err := m.runAction(ctx, id, tok, "sessions.wait", json.RawMessage(`{"id":"s1"}`), nil); err != nil {
		t.Fatalf("sessions.wait with omitted timeoutMs failed: %v", err)
	}
	core.mu.Lock()
	gotTimeout := core.lastInput["timeoutMs"]
	core.mu.Unlock()
	if gotTimeout != float64(10000) {
		t.Fatalf("expected omitted timeoutMs normalized to 10000, got %v", gotTimeout)
	}

	// 2. tasks.watch tracks active watches and releases via tasks.unwatch on Disable.
	if _, err := m.runAction(ctx, id, tok, "tasks.watch", json.RawMessage(`{"id":"s1","agentId":"main","taskId":"t-99"}`), nil); err != nil {
		t.Fatalf("tasks.watch failed: %v", err)
	}

	// 3. In-flight sessions.wait is canceled immediately when plugin is disabled.
	core.mu.Lock()
	core.blockWait = true
	core.mu.Unlock()
	waitErrCh := make(chan error, 1)
	go func() {
		_, err := m.runAction(ctx, id, tok, "sessions.wait", json.RawMessage(`{"id":"s1","timeoutMs":10000}`), nil)
		waitErrCh <- err
	}()
	select {
	case <-core.started:
	case <-time.After(2 * time.Second):
		t.Fatal("sessions.wait never reached core.Action")
	}

	if err := m.Disable(ctx, id); err != nil {
		t.Fatalf("Disable failed: %v", err)
	}
	select {
	case <-core.canceled:
	case <-time.After(2 * time.Second):
		t.Fatal("Disable did not cancel in-flight sessions.wait context")
	}
	if waitErr := <-waitErrCh; waitErr == nil || !errors.Is(waitErr, context.Canceled) && !strings.Contains(waitErr.Error(), "取消") && !strings.Contains(waitErr.Error(), "canceled") {
		// coreFailure wraps context.Canceled into an *Error, so any non-nil error proves cancellation surfaced.
		if waitErr == nil {
			t.Fatal("expected non-nil error from canceled sessions.wait")
		}
	}

	core.mu.Lock()
	lastPayload := core.lastInput
	core.mu.Unlock()
	if lastPayload["taskId"] != "t-99" {
		t.Fatalf("expected tasks.unwatch for t-99 on Disable, last core payload=%+v", lastPayload)
	}
}

func TestOfficialUpdateStartupRecoveryAfterDBCommitBeforeTxUpdate(t *testing.T) {
	ctx := context.Background()
	root := t.TempDir()
	dbPath := filepath.Join(root, "plugins.db")
	db, err := storage.Open(dbPath)
	if err != nil {
		t.Fatal(err)
	}
	v1Files := map[string][]byte{
		"plugin.json": []byte(`{"id":"kimicode-plus.kct","name":"KCT","version":"1.0.0","apiVersion":1,"hostVersions":["1.*"],"entry":{"renderer":"renderer.js"},"capabilities":["ui:thinking"]}`),
		"renderer.js": []byte("export function activate() { return 'v1'; }\n"),
		"LICENSE":     []byte("MIT\n"),
	}
	v2Files := map[string][]byte{
		"plugin.json": []byte(`{"id":"kimicode-plus.kct","name":"KCT","version":"2.0.0","apiVersion":1,"hostVersions":["1.*"],"entry":{"renderer":"renderer.js"},"capabilities":["ui:thinking"]}`),
		"renderer.js": []byte("export function activate() { return 'v2'; }\n"),
		"LICENSE":     []byte("MIT\n"),
	}
	bundledSet := map[string]map[string][]byte{"kimicode-plus.kct": v1Files}
	mgr, err := New(db, func() bool { return false }, WithDataDir(root), WithHostVersion("1.5.1"))
	if err != nil {
		t.Fatal(err)
	}
	if err := mgr.ReleaseBundled(ctx, bundledSet); err != nil {
		t.Fatal(err)
	}
	if _, err := mgr.Enable(ctx, "kimicode-plus.kct"); err != nil {
		t.Fatal(err)
	}

	// Simulate crash AFTER saveRecord(v2) committed to SQLite, BEFORE tx file
	// could advance from "swapped" to "db_updated"/"pending_activation".
	target := filepath.Join(root, "plugins", "kimicode-plus.kct")
	backup := target + ".previous"
	if err := os.Rename(target, backup); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(target, 0o700); err != nil {
		t.Fatal(err)
	}
	for name, body := range v2Files {
		if err := os.WriteFile(filepath.Join(target, name), body, 0o600); err != nil {
			t.Fatal(err)
		}
	}
	v1Digest := ContentDigest(v1Files)
	v2Digest := ContentDigest(v2Files)
	if err := saveRecord(ctx, db, record{
		id:            "kimicode-plus.kct",
		name:          "KCT",
		version:       "2.0.0",
		manifest:      v2Files["plugin.json"],
		capabilities:  []string{"ui:thinking"},
		source:        SourceBundled,
		installDigest: v2Digest,
		desired:       true,
		state:         StateDisabled,
		installedAt:   time.Now().UTC(),
		updatedAt:     time.Now().UTC(),
	}); err != nil {
		t.Fatal(err)
	}
	if err := writeUpdateTx(target, updateTransaction{
		PluginID:         "kimicode-plus.kct",
		Phase:            "swapped",
		OldVersion:       "1.0.0",
		OldName:          "KCT",
		OldManifest:      v1Files["plugin.json"],
		OldCapabilities:  []string{"ui:thinking"},
		OldSource:        SourceBundled,
		OldInstallDigest: v1Digest,
		OldDesired:       true,
		NewVersion:       "2.0.0",
		NewDigest:        v2Digest,
	}); err != nil {
		t.Fatal(err)
	}
	_ = mgr.Close()
	_ = db.Close()

	// On restart: DB already committed v2 and main dir matches v2Digest, so files
	// must NOT be reverted to v1 while DB stays v2; instead `.previous` stays
	// armed as pending_activation until renderer reports ready or fatal error.
	db2, err := storage.Open(dbPath)
	if err != nil {
		t.Fatal(err)
	}
	defer db2.Close()
	mgr2, err := New(db2, func() bool { return false }, WithDataDir(root), WithHostVersion("1.5.1"))
	if err != nil {
		t.Fatal(err)
	}
	defer mgr2.Close()

	after := mgr2.Get2("kimicode-plus.kct")
	if after.Version != "2.0.0" {
		t.Fatalf("expected DB+files aligned on v2.0.0 awaiting activation, got %+v", after)
	}
	rawRenderer, err := os.ReadFile(filepath.Join(target, "renderer.js"))
	if err != nil || !strings.Contains(string(rawRenderer), "v2") {
		t.Fatalf("crash recovery clobbered committed v2 files with v1: %v %s", err, rawRenderer)
	}
	if _, err := os.Stat(backup); err != nil {
		t.Fatalf("expected .previous retained for pending renderer activation after crash: %v", err)
	}
	// Triggering fatal report.error must cleanly roll back both DB and files to v1.
	tok, err := mgr2.Token("kimicode-plus.kct")
	if err != nil {
		t.Fatalf("expected enabled token on recovered v2: %v", err)
	}
	payload, _ := json.Marshal(map[string]any{"message": "v2 crash", "fatal": true, "revision": after.Revision})
	res, err := mgr2.runAction(ctx, "kimicode-plus.kct", tok, "report.error", payload, nil)
	if err != nil {
		t.Fatalf("report.error failed: %v", err)
	}
	if mRes, _ := res.(map[string]any); mRes["rolledBack"] != true {
		t.Fatalf("expected rollback from recovered pending_activation, got %+v", res)
	}
	rolled := mgr2.Get2("kimicode-plus.kct")
	if rolled.Version != "1.0.0" || rolled.State != StateEnabled {
		t.Fatalf("expected rollback to enabled v1.0.0, got %+v", rolled)
	}
}

func TestStaleReportErrorDoesNotFaultNewVersion(t *testing.T) {
	ctx := context.Background()
	m, root := testManager(t, func() bool { return false })
	src := writePluginDir(t, filepath.Join(root, "src"), devWatchManifest("1.0.0"), nil)
	if _, err := m.Install(ctx, InstallRequest{
		Root:          src,
		PackageDigest: previewDigest(t, m, src),
		Capabilities:  &[]string{"ui:sidebar"},
	}); err != nil {
		t.Fatal(err)
	}
	p1, err := m.Enable(ctx, "test.devwatch")
	if err != nil {
		t.Fatal(err)
	}
	oldToken, err := m.Token("test.devwatch")
	if err != nil {
		t.Fatal(err)
	}
	// Disable & re-enable issues a fresh token and higher revision (simulating upgrade).
	if err := m.Disable(ctx, "test.devwatch"); err != nil {
		t.Fatal(err)
	}
	p2, err := m.Enable(ctx, "test.devwatch")
	if err != nil {
		t.Fatal(err)
	}
	if p2.Revision <= p1.Revision {
		t.Fatalf("expected new revision > old revision: %d vs %d", p2.Revision, p1.Revision)
	}
	// Direct call to reportError simulates a request that passed runAction auth
	// under oldToken just before the plugin upgraded.
	payload, _ := json.Marshal(map[string]any{
		"message":  "late fatal from old renderer",
		"code":     "LATE_CRASH",
		"fatal":    true,
		"revision": p1.Revision,
	})
	res, err := m.reportError(ctx, "test.devwatch", oldToken, nil, payload)
	if err != nil {
		t.Fatalf("stale reportError returned error: %v", err)
	}
	if mRes, _ := res.(map[string]any); mRes["stale"] != true || mRes["stopped"] != false {
		t.Fatalf("expected stale=true stopped=false, got %+v", res)
	}
	current := m.Get2("test.devwatch")
	if current.State != StateEnabled || !current.Enabled {
		t.Fatalf("stale fatal error stopped the newer plugin instance: %+v", current)
	}
}

func TestDevWatchStartAndCloseNoDeadlock(t *testing.T) {
	ctx := context.Background()
	for iter := 0; iter < 15; iter++ {
		m, root := testManager(t, func() bool { return false })
		src := writePluginDir(t, filepath.Join(root, "src"), devWatchManifest("1.0.0"), nil)
		if _, err := m.Install(ctx, InstallRequest{
			Root:          src,
			PackageDigest: previewDigest(t, m, src),
			Capabilities:  &[]string{"ui:sidebar"},
		}); err != nil {
			t.Fatal(err)
		}
		done := make(chan struct{})
		go func() {
			defer close(done)
			var wg sync.WaitGroup
			wg.Add(2)
			go func() {
				defer wg.Done()
				_, _ = m.StartDevWatch(ctx, "test.devwatch", src)
			}()
			go func() {
				defer wg.Done()
				_ = m.Close()
			}()
			wg.Wait()
		}()
		select {
		case <-done:
		case <-time.After(3 * time.Second):
			t.Fatalf("deadlock between StartDevWatch and Close on iteration %d", iter)
		}
	}
}

func TestSafeModeAndCloseReleaseTaskOnlyWatches(t *testing.T) {
	ctx := context.Background()
	safeFlag := false
	m, _ := testManager(t, func() bool { return safeFlag })
	core := &recordingStage2Core{}
	m.UseCore(core)

	id := "kimicode-plus.task-only"
	caps := []string{CapSessionsRead}
	src := writePluginDir(t, t.TempDir(), manifestFor(id, 2, caps), nil)
	if _, err := m.Install(ctx, InstallRequest{
		Root:              src,
		PackageDigest:     previewDigest(t, m, src),
		Capabilities:      &caps,
		ConfirmPrivileged: true,
	}); err != nil {
		t.Fatal(err)
	}
	if _, err := m.Enable(ctx, id); err != nil {
		t.Fatal(err)
	}
	tok, err := m.Token(id)
	if err != nil {
		t.Fatal(err)
	}
	// Watch ONLY a task, never calling sessions.watch.
	if _, err := m.runAction(ctx, id, tok, "tasks.watch", json.RawMessage(`{"id":"s1","agentId":"main","taskId":"t-safe"}`), nil); err != nil {
		t.Fatalf("tasks.watch failed: %v", err)
	}
	safeFlag = true
	m.EnforceSafeMode()
	foundSafeUnwatch := false
	core.mu.Lock()
	for _, call := range core.calls {
		if call.action == "tasks.unwatch" && call.payload["taskId"] == "t-safe" {
			foundSafeUnwatch = true
		}
	}
	core.mu.Unlock()
	if !foundSafeUnwatch {
		t.Fatalf("EnforceSafeMode failed to release task-only watch; calls=%+v", core.calls)
	}

	// Now leave safe mode, re-enable, watch another task only, and verify Close() releases it.
	safeFlag = false
	if _, err := m.Enable(ctx, id); err != nil {
		t.Fatal(err)
	}
	tok, err = m.Token(id)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := m.runAction(ctx, id, tok, "tasks.watch", json.RawMessage(`{"id":"s1","agentId":"main","taskId":"t-close"}`), nil); err != nil {
		t.Fatalf("second tasks.watch failed: %v", err)
	}
	if err := m.Close(); err != nil {
		t.Fatal(err)
	}
	foundCloseUnwatch := false
	core.mu.Lock()
	for _, call := range core.calls {
		if call.action == "tasks.unwatch" && call.payload["taskId"] == "t-close" {
			foundCloseUnwatch = true
		}
	}
	core.mu.Unlock()
	if !foundCloseUnwatch {
		t.Fatalf("Close failed to release task-only watch; calls=%+v", core.calls)
	}
}

func TestOfficialUpdateCrashBeforeDBCommitPreservesOldDesiredAndRejectsTamperedBackup(t *testing.T) {
	ctx := context.Background()
	root := t.TempDir()
	dbPath := filepath.Join(root, "state.db")
	db, err := storage.Open(dbPath)
	if err != nil {
		t.Fatal(err)
	}
	v1Files := map[string][]byte{
		"plugin.json": []byte(`{"id":"kimicode-plus.kct","name":"KCT","version":"1.0.0","apiVersion":1,"hostVersions":["1.*"],"entry":{"renderer":"renderer.js"},"capabilities":["ui:thinking"]}`),
		"renderer.js": []byte("export function activate() { return 'v1'; }\n"),
		"LICENSE":     []byte("MIT\n"),
	}
	v1Digest := ContentDigest(v1Files)
	mgr, err := New(db, func() bool { return false }, WithDataDir(root), WithHostVersion("1.5.1"),
		WithBundled(func() (map[string]map[string][]byte, error) {
			return map[string]map[string][]byte{"kimicode-plus.kct": v1Files}, nil
		}))
	if err != nil {
		t.Fatal(err)
	}
	if err := mgr.ReleaseBundled(ctx, map[string]map[string][]byte{"kimicode-plus.kct": v1Files}); err != nil {
		t.Fatal(err)
	}
	if _, err := mgr.Enable(ctx, "kimicode-plus.kct"); err != nil {
		t.Fatal(err)
	}
	// Simulate disableInternal writing desired=false to DB while preparing/swapped tx holds OldDesired=true.
	if err := mgr.disableInternal(ctx, "kimicode-plus.kct", false); err != nil {
		t.Fatal(err)
	}
	target := filepath.Join(root, "plugins", "kimicode-plus.kct")
	backup := target + ".previous"
	if err := os.Rename(target, backup); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(target, 0o700); err != nil {
		t.Fatal(err)
	}
	_ = os.WriteFile(filepath.Join(target, "plugin.json"), []byte(`{"id":"kimicode-plus.kct","name":"KCT","version":"2.0.0","apiVersion":1,"hostVersions":["1.*"],"entry":{"renderer":"renderer.js"},"capabilities":["ui:thinking"]}`), 0o600)
	_ = os.WriteFile(filepath.Join(target, "renderer.js"), []byte("export function activate() { return 'v2'; }\n"), 0o600)
	_ = os.WriteFile(filepath.Join(target, "LICENSE"), []byte("MIT\n"), 0o600)
	if err := writeUpdateTx(target, updateTransaction{
		PluginID:         "kimicode-plus.kct",
		Phase:            "swapped",
		OldVersion:       "1.0.0",
		OldName:          "KCT",
		OldManifest:      v1Files["plugin.json"],
		OldCapabilities:  []string{"ui:thinking"},
		OldSource:        SourceBundled,
		OldInstallDigest: v1Digest,
		OldDesired:       true,
		NewVersion:       "2.0.0",
		NewDigest:        "ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff",
	}); err != nil {
		t.Fatal(err)
	}
	_ = mgr.Close()
	_ = db.Close()

	// Restart: must restore v1 files AND restore OldDesired=true (StateEnabled).
	db2, err := storage.Open(dbPath)
	if err != nil {
		t.Fatal(err)
	}
	mgr2, err := New(db2, func() bool { return false }, WithDataDir(root), WithHostVersion("1.5.1"))
	if err != nil {
		t.Fatal(err)
	}
	got := mgr2.Get2("kimicode-plus.kct")
	if got.Version != "1.0.0" || got.State != StateEnabled {
		t.Fatalf("expected restored v1.0.0 with StateEnabled (OldDesired=true), got %+v", got)
	}
	raw, err := os.ReadFile(filepath.Join(target, "renderer.js"))
	if err != nil || !strings.Contains(string(raw), "'v1'") {
		t.Fatalf("expected v1 renderer.js restored, got %v %q", err, raw)
	}
	_ = mgr2.Close()
	_ = db2.Close()

	// Now simulate a tampered `.previous` whose digest does NOT match OldInstallDigest.
	// Recovery must refuse unconditional restore and mark StateCorrupt.
	if err := os.Rename(target, backup); err != nil {
		t.Fatal(err)
	}
	_ = os.WriteFile(filepath.Join(backup, "renderer.js"), []byte("export function activate() { return 'tampered'; }\n"), 0o600)
	_ = os.MkdirAll(target, 0o700)
	_ = os.WriteFile(filepath.Join(target, "plugin.json"), []byte(`{"id":"kimicode-plus.kct","name":"KCT","version":"2.0.0","apiVersion":1,"hostVersions":["1.*"],"entry":{"renderer":"renderer.js"},"capabilities":["ui:thinking"]}`), 0o600)
	_ = os.WriteFile(filepath.Join(target, "renderer.js"), []byte("export function activate() { return 'v2'; }\n"), 0o600)
	_ = os.WriteFile(filepath.Join(target, "LICENSE"), []byte("MIT\n"), 0o600)
	if err := writeUpdateTx(target, updateTransaction{
		PluginID:         "kimicode-plus.kct",
		Phase:            "swapped",
		OldVersion:       "1.0.0",
		OldInstallDigest: v1Digest,
		OldDesired:       true,
		NewVersion:       "2.0.0",
		NewDigest:        "ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff",
	}); err != nil {
		t.Fatal(err)
	}
	db3, err := storage.Open(dbPath)
	if err != nil {
		t.Fatal(err)
	}
	defer db3.Close()
	mgr3, err := New(db3, func() bool { return false }, WithDataDir(root), WithHostVersion("1.5.1"))
	if err != nil {
		t.Fatal(err)
	}
	defer mgr3.Close()
	got3 := mgr3.Get2("kimicode-plus.kct")
	if got3.State != StateCorrupt {
		t.Fatalf("tampered .previous backup must result in StateCorrupt, got %+v", got3)
	}
	raw3, _ := os.ReadFile(filepath.Join(target, "renderer.js"))
	if strings.Contains(string(raw3), "tampered") {
		t.Fatalf("tampered backup was unconditionally restored into target dir")
	}
}

func TestOfficialUpdateCrashMidRollbackFinishesDBRestoreOnRestart(t *testing.T) {
	ctx := context.Background()
	root := t.TempDir()
	dbPath := filepath.Join(root, "state.db")
	db, err := storage.Open(dbPath)
	if err != nil {
		t.Fatal(err)
	}
	v1Files := map[string][]byte{
		"plugin.json": []byte(`{"id":"kimicode-plus.kct","name":"KCT","version":"1.0.0","apiVersion":1,"hostVersions":["1.*"],"entry":{"renderer":"renderer.js"},"capabilities":["ui:thinking"]}`),
		"renderer.js": []byte("export function activate() { return 'v1'; }\n"),
		"LICENSE":     []byte("MIT\n"),
	}
	v2Files := map[string][]byte{
		"plugin.json": []byte(`{"id":"kimicode-plus.kct","name":"KCT","version":"2.0.0","apiVersion":1,"hostVersions":["1.*"],"entry":{"renderer":"renderer.js"},"capabilities":["ui:thinking"]}`),
		"renderer.js": []byte("export function activate() { return 'v2'; }\n"),
		"LICENSE":     []byte("MIT\n"),
	}
	v1Digest := ContentDigest(v1Files)
	v2Digest := ContentDigest(v2Files)

	mgr, err := New(db, func() bool { return false }, WithDataDir(root), WithHostVersion("1.5.1"),
		WithBundled(func() (map[string]map[string][]byte, error) {
			return map[string]map[string][]byte{"kimicode-plus.kct": v1Files}, nil
		}))
	if err != nil {
		t.Fatal(err)
	}
	if err := mgr.ReleaseBundled(ctx, map[string]map[string][]byte{"kimicode-plus.kct": v1Files}); err != nil {
		t.Fatal(err)
	}
	// Simulate DB holding v2.0.0 while disk already moved v1.0.0 back into target (and .previous is gone)
	// with rolling_back tx still on disk (crash right before saveRecord(prevStored)).
	now := time.Now().UTC()
	if err := saveRecord(ctx, db, record{
		id:            "kimicode-plus.kct",
		name:          "KCT",
		version:       "2.0.0",
		manifest:      v2Files["plugin.json"],
		capabilities:  []string{"ui:thinking"},
		source:        SourceBundled,
		installDigest: v2Digest,
		desired:       true,
		state:         StateDisabled,
		installedAt:   now,
		updatedAt:     now,
	}); err != nil {
		t.Fatal(err)
	}
	target := filepath.Join(root, "plugins", "kimicode-plus.kct")
	if err := writeUpdateTx(target, updateTransaction{
		PluginID:         "kimicode-plus.kct",
		Phase:            "rolling_back",
		OldVersion:       "1.0.0",
		OldName:          "KCT",
		OldManifest:      v1Files["plugin.json"],
		OldCapabilities:  []string{"ui:thinking"},
		OldSource:        SourceBundled,
		OldInstallDigest: v1Digest,
		OldDesired:       true,
		NewVersion:       "2.0.0",
		NewDigest:        v2Digest,
	}); err != nil {
		t.Fatal(err)
	}
	_ = mgr.Close()
	_ = db.Close()

	db2, err := storage.Open(dbPath)
	if err != nil {
		t.Fatal(err)
	}
	defer db2.Close()
	mgr2, err := New(db2, func() bool { return false }, WithDataDir(root), WithHostVersion("1.5.1"))
	if err != nil {
		t.Fatal(err)
	}
	defer mgr2.Close()

	got := mgr2.Get2("kimicode-plus.kct")
	if got.Version != "1.0.0" || got.State != StateEnabled {
		t.Fatalf("expected rolling_back recovery to restore DB to v1.0.0 StateEnabled, got %+v", got)
	}
	if _, err := os.Stat(updateTxPath(target)); !os.IsNotExist(err) {
		t.Fatal("rolling_back tx file should be removed after DB restore")
	}
}

func TestInterruptedFirstOnlineInstallCleanedAndRetryable(t *testing.T) {
	ctx := context.Background()
	root := t.TempDir()
	dbPath := filepath.Join(root, "state.db")

	pub, priv, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	files := map[string][]byte{
		"plugin.json": []byte(`{"id":"kimicode-plus.fresh","name":"Fresh","version":"1.0.0","apiVersion":1,"hostVersions":["1.*"],"entry":{"renderer":"renderer.js"},"capabilities":["ui:thinking"]}`),
		"renderer.js": []byte("export function activate() {}\n"),
		"LICENSE":     []byte("MIT\n"),
	}
	entry, zipBytes := makeSignedEntry(t, files, "0.2.8", "")
	signed, err := SignPluginCatalog(OfficialPluginCatalog{
		GeneratedAt: "2026-12-03T00:00:00Z",
		Plugins:     []OfficialPluginEntry{entry},
	}, DefaultOfficialKeyID, priv)
	if err != nil {
		t.Fatal(err)
	}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case strings.HasSuffix(r.URL.Path, "/"+PluginManifestAssetName):
			_, _ = w.Write(signed)
		case strings.HasSuffix(r.URL.Path, "/"+entry.Archive):
			_, _ = w.Write(zipBytes)
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	// Simulate an interrupted first-time install: target dir exists on disk with an
	// `installing` tx marker, but SQLite has no row for kimicode-plus.fresh.
	orphanDir := filepath.Join(root, "plugins", "kimicode-plus.fresh")
	if err := os.MkdirAll(orphanDir, 0o700); err != nil {
		t.Fatal(err)
	}
	_ = os.WriteFile(filepath.Join(orphanDir, "plugin.json"), files["plugin.json"], 0o600)
	if err := writeUpdateTx(orphanDir, updateTransaction{
		PluginID:   "kimicode-plus.fresh",
		Phase:      "installing",
		NewVersion: "1.0.0",
		NewDigest:  entry.ContentDigest,
	}); err != nil {
		t.Fatal(err)
	}

	db, err := storage.Open(dbPath)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	mgr, err := New(db, func() bool { return false },
		WithDataDir(root),
		WithHostVersion("1.5.1"),
		WithUpdater(UpdateOptions{
			CoreVersion:       "0.2.15",
			ReleaseBaseURL:    srv.URL,
			AllowInsecureHTTP: true,
			OfficialKeys:      map[string]ed25519.PublicKey{DefaultOfficialKeyID: pub},
		}),
	)
	if err != nil {
		t.Fatal(err)
	}
	defer mgr.Close()

	if _, err := os.Stat(orphanDir); !os.IsNotExist(err) {
		t.Fatalf("startup load should remove uncommitted first-install orphan dir: %v", err)
	}
	if _, err := mgr.CheckUpdates(ctx); err != nil {
		t.Fatal(err)
	}
	mux := http.NewServeMux()
	mgr.Register(mux)
	updateOnly := httptest.NewRequest(http.MethodPost, "/enhance/v1/plugins/kimicode-plus.fresh/update", strings.NewReader(`{"installedOnly":true,"confirmCapabilities":true,"confirmPrivileged":true}`))
	refused := httptest.NewRecorder()
	mux.ServeHTTP(refused, updateOnly)
	if refused.Code != http.StatusNotFound || !strings.Contains(refused.Body.String(), "PLUGIN_NOT_INSTALLED") {
		t.Fatalf("an update-only request must not install a catalog offer: %d %s", refused.Code, refused.Body.String())
	}
	installed, err := mgr.ApplyUpdate(ctx, "kimicode-plus.fresh", UpdateRequest{ConfirmCapabilities: true})
	if err != nil {
		t.Fatalf("retrying interrupted first online install failed: %v", err)
	}
	if installed.Version != "1.0.0" {
		t.Fatalf("expected installed 1.0.0, got %+v", installed)
	}
}

type blockingWatchCall struct {
	action  string
	payload map[string]any
}

type blockingWatchCore struct {
	mu      sync.Mutex
	calls   []blockingWatchCall
	onWatch func()
}

func (c *blockingWatchCore) Action(_ context.Context, action string, payload json.RawMessage) (any, error) {
	var parsed map[string]any
	_ = json.Unmarshal(payload, &parsed)
	c.mu.Lock()
	c.calls = append(c.calls, blockingWatchCall{action: action, payload: parsed})
	hook := c.onWatch
	c.mu.Unlock()
	if action == "tasks.watch" && hook != nil {
		hook()
	}
	return map[string]any{"ok": true}, nil
}

func (c *blockingWatchCore) Events() EventSource { return nil }

func TestTaskWatchConcurrentWithEnforceSafeModeLeavesNoOrphan(t *testing.T) {
	ctx := context.Background()
	root := t.TempDir()
	db, err := storage.Open(filepath.Join(root, "state.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()

	var safeMu sync.Mutex
	safeFlag := false
	isSafe := func() bool {
		safeMu.Lock()
		defer safeMu.Unlock()
		return safeFlag
	}
	core := &blockingWatchCore{}
	m, err := New(db, isSafe, WithDataDir(root), WithHostVersion("1.5.1"), WithCore(core))
	if err != nil {
		t.Fatal(err)
	}
	defer m.Close()

	src := t.TempDir()
	_ = os.WriteFile(filepath.Join(src, "plugin.json"), []byte(`{"id":"acme.task-race","name":"TaskRace","version":"1.0.0","apiVersion":1,"hostVersions":["1.*"],"entry":{"renderer":"renderer.js"},"capabilities":["sessions:read"]}`), 0o600)
	_ = os.WriteFile(filepath.Join(src, "renderer.js"), []byte("export function activate() {}\n"), 0o600)
	_ = os.WriteFile(filepath.Join(src, "LICENSE"), []byte("MIT\n"), 0o600)
	caps := []string{"sessions:read"}
	if _, err := m.Install(ctx, InstallRequest{
		Root:          src,
		PackageDigest: previewDigest(t, m, src),
		Capabilities:  &caps,
	}); err != nil {
		t.Fatal(err)
	}
	if _, err := m.Enable(ctx, "acme.task-race"); err != nil {
		t.Fatal(err)
	}
	tok, err := m.Token("acme.task-race")
	if err != nil {
		t.Fatal(err)
	}

	// Trigger EnforceSafeMode on a concurrent goroutine while core.Action("tasks.watch")
	// is in flight, wait until EnforceSafeMode has flipped safe mode and revoked the
	// plugin token (before releaseSessionWatches acquires sessionWatchMu), then let
	// core.Action return and verify taskWatch rolls back cleanly with no orphan.
	safeDone := make(chan struct{})
	core.onWatch = func() {
		safeMu.Lock()
		safeFlag = true
		safeMu.Unlock()
		go func() {
			defer close(safeDone)
			m.EnforceSafeMode()
		}()
		deadline := time.Now().Add(2 * time.Second)
		for time.Now().Before(deadline) {
			m.mu.Lock()
			_, hasTok := m.tokens["acme.task-race"]
			m.mu.Unlock()
			if !hasTok {
				break
			}
			time.Sleep(5 * time.Millisecond)
		}
	}
	if _, err := m.runAction(ctx, "acme.task-race", tok, "tasks.watch", json.RawMessage(`{"id":"s1","agentId":"main","taskId":"t-race"}`), nil); err == nil {
		t.Fatal("expected tasks.watch to fail when safe mode activated mid-flight")
	}
	select {
	case <-safeDone:
	case <-time.After(3 * time.Second):
		t.Fatal("timed out waiting for EnforceSafeMode goroutine")
	}

	m.mu.Lock()
	remaining := len(m.taskWatches["acme.task-race"])
	m.mu.Unlock()
	if remaining != 0 {
		t.Fatalf("expected zero remaining taskWatches after safe-mode race, got %d", remaining)
	}
	unwatchCount := 0
	core.mu.Lock()
	for _, c := range core.calls {
		if c.action == "tasks.unwatch" && c.payload["taskId"] == "t-race" {
			unwatchCount++
		}
	}
	core.mu.Unlock()
	if unwatchCount == 0 {
		t.Fatalf("expected rollback tasks.unwatch on safe-mode race, calls=%+v", core.calls)
	}
}

func TestDevWatchSwitchesDirectoryWhenRestartedWithNewSourceDir(t *testing.T) {
	ctx := context.Background()
	root := t.TempDir()
	db, err := storage.Open(filepath.Join(root, "state.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	m, err := New(db, func() bool { return false }, WithDataDir(root), WithHostVersion("1.5.1"))
	if err != nil {
		t.Fatal(err)
	}
	defer m.Close()

	dirA := t.TempDir()
	dirB := t.TempDir()
	manifest := `{"id":"acme.watch-switch","name":"WatchSwitch","version":"1.0.0","apiVersion":1,"hostVersions":["1.*"],"entry":{"renderer":"renderer.js"},"capabilities":["ui:thinking"]}`
	for _, d := range []string{dirA, dirB} {
		_ = os.WriteFile(filepath.Join(d, "plugin.json"), []byte(manifest), 0o600)
		_ = os.WriteFile(filepath.Join(d, "renderer.js"), []byte("export function activate() { return 'init'; }\n"), 0o600)
		_ = os.WriteFile(filepath.Join(d, "LICENSE"), []byte("MIT\n"), 0o600)
	}
	watchCaps := []string{"ui:thinking"}
	if _, err := m.Install(ctx, InstallRequest{
		Root:          dirA,
		PackageDigest: previewDigest(t, m, dirA),
		Capabilities:  &watchCaps,
	}); err != nil {
		t.Fatal(err)
	}
	stA, err := m.StartDevWatch(ctx, "acme.watch-switch", dirA)
	if err != nil {
		t.Fatal(err)
	}
	if stA.SourceDir != dirA {
		t.Fatalf("expected dirA, got %s", stA.SourceDir)
	}
	stB, err := m.StartDevWatch(ctx, "acme.watch-switch", dirB)
	if err != nil {
		t.Fatal(err)
	}
	if stB.SourceDir != dirB {
		t.Fatalf("expected dirB, got %s", stB.SourceDir)
	}
	watches := m.DevWatches()
	if len(watches) != 1 || watches[0].SourceDir != dirB {
		t.Fatalf("DevWatches must reflect switched dirB, got %+v", watches)
	}
}

func TestManifestActivationSlotsMatchSupportedHostSlots(t *testing.T) {
	validSlots := []string{"sidebar", "settings", "thinking", "message", "entry", "sidebar-nav", "main-area", "right-panel", "layout", "floating", "settings-slot", "composer-toolbar"}
	for _, slot := range validSlots {
		raw := []byte(fmt.Sprintf(`{"id":"acme.slot","name":"Slot","version":"1.0.0","apiVersion":2,"hostVersions":["1.*"],"entry":{"renderer":"renderer.js"},"capabilities":["ui:thinking"],"activationEvents":["onSlot:%s"]}`, slot))
		if _, err := ParseManifest(raw); err != nil {
			t.Fatalf("expected valid slot %q to parse, got %v", slot, err)
		}
	}
	invalid := []byte(`{"id":"acme.slot","name":"Slot","version":"1.0.0","apiVersion":2,"hostVersions":["1.*"],"entry":{"renderer":"renderer.js"},"capabilities":["ui:thinking"],"activationEvents":["onSlot:nonexistent"]}`)
	if _, err := ParseManifest(invalid); err == nil {
		t.Fatal("expected unknown onSlot:nonexistent to be rejected by ParseManifest")
	}
}

func TestRound3RollbackWritesIntentBeforeDisableAndRefusesTamperedPrevious(t *testing.T) {
	ctx := context.Background()
	pub, priv, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	v1Files := map[string][]byte{
		"plugin.json": []byte(`{"id":"kimicode-plus.rb3","name":"RB3","version":"1.0.0","apiVersion":2,"hostVersions":["1.*"],"entry":{"renderer":"renderer.js"},"capabilities":["ui:thinking"]}`),
		"renderer.js": []byte("export function activate() { return 'v1-clean'; }\n"),
		"LICENSE":     []byte("MIT\n"),
	}
	v2Files := map[string][]byte{
		"plugin.json": []byte(`{"id":"kimicode-plus.rb3","name":"RB3","version":"2.0.0","apiVersion":2,"hostVersions":["1.*"],"entry":{"renderer":"renderer.js"},"capabilities":["ui:thinking"]}`),
		"renderer.js": []byte("export function activate() { throw new Error('v2-boom'); }\n"),
		"LICENSE":     []byte("MIT\n"),
	}
	v2Entry, v2Zip := makeSignedEntry(t, v2Files, "0.2.8", "v2")
	v2Signed, err := SignPluginCatalog(OfficialPluginCatalog{
		GeneratedAt: "2026-12-03T00:00:00Z",
		Plugins:     []OfficialPluginEntry{v2Entry},
	}, DefaultOfficialKeyID, priv)
	if err != nil {
		t.Fatal(err)
	}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case strings.HasSuffix(r.URL.Path, "/plugins-manifest.json"):
			_, _ = w.Write(v2Signed)
		case strings.HasSuffix(r.URL.Path, "/"+v2Entry.Archive):
			_, _ = w.Write(v2Zip)
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	// 1) Verify rolling_back intent is persisted BEFORE disableInternal runs.
	root1 := t.TempDir()
	db1, err := storage.Open(filepath.Join(root1, "state.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db1.Close()
	bundled := func() (map[string]map[string][]byte, error) {
		return map[string]map[string][]byte{"kimicode-plus.rb3": v1Files}, nil
	}
	m1, err := New(db1, func() bool { return false },
		WithDataDir(root1),
		WithHostVersion("1.5.1"),
		WithBundled(bundled),
		WithUpdater(UpdateOptions{
			CoreVersion:       "0.2.15",
			ReleaseBaseURL:    srv.URL,
			AllowInsecureHTTP: true,
			HTTPClient:        srv.Client(),
			OfficialKeys:      map[string]ed25519.PublicKey{DefaultOfficialKeyID: pub},
		}),
	)
	if err != nil {
		t.Fatal(err)
	}
	defer m1.Close()
	if err := m1.ReleaseBundled(ctx, map[string]map[string][]byte{"kimicode-plus.rb3": v1Files}); err != nil {
		t.Fatal(err)
	}
	if _, err := m1.Enable(ctx, "kimicode-plus.rb3"); err != nil {
		t.Fatal(err)
	}
	updated, err := m1.ApplyUpdate(ctx, "kimicode-plus.rb3", UpdateRequest{})
	if err != nil {
		t.Fatal(err)
	}
	target1 := filepath.Join(root1, "plugins", "kimicode-plus.rb3")
	var phaseDuringStop string
	m1.UseStopPluginWork(func(_ context.Context, id string) error {
		if id == "kimicode-plus.rb3" {
			if tx, txErr := readUpdateTx(target1); txErr == nil && tx != nil {
				phaseDuringStop = tx.Phase
			}
		}
		return nil
	})
	tok1, err := m1.Token("kimicode-plus.rb3")
	if err != nil {
		t.Fatal(err)
	}
	payload1, _ := json.Marshal(map[string]any{
		"code":     "PLUGIN_ACTIVATION_FAILED",
		"message":  "v2 boom",
		"fatal":    true,
		"revision": updated.Revision,
	})
	res1, err := m1.reportError(ctx, "kimicode-plus.rb3", tok1, nil, payload1)
	if err != nil {
		t.Fatal(err)
	}
	if phaseDuringStop != "rolling_back" {
		t.Fatalf("expected rolling_back tx written BEFORE disableInternal stop hook, got phase=%q", phaseDuringStop)
	}
	if resMap, _ := res1.(map[string]any); resMap["rolledBack"] != true {
		t.Fatalf("expected rollback to succeed for intact .previous, got %+v", res1)
	}

	// 2) Tampering .previous content while keeping version=1.0.0 must refuse online rollback and mark StateCorrupt.
	root2 := t.TempDir()
	db2, err := storage.Open(filepath.Join(root2, "state.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db2.Close()
	m2, err := New(db2, func() bool { return false },
		WithDataDir(root2),
		WithHostVersion("1.5.1"),
		WithBundled(bundled),
		WithUpdater(UpdateOptions{
			CoreVersion:       "0.2.15",
			ReleaseBaseURL:    srv.URL,
			AllowInsecureHTTP: true,
			HTTPClient:        srv.Client(),
			OfficialKeys:      map[string]ed25519.PublicKey{DefaultOfficialKeyID: pub},
		}),
	)
	if err != nil {
		t.Fatal(err)
	}
	defer m2.Close()
	if err := m2.ReleaseBundled(ctx, map[string]map[string][]byte{"kimicode-plus.rb3": v1Files}); err != nil {
		t.Fatal(err)
	}
	if _, err := m2.Enable(ctx, "kimicode-plus.rb3"); err != nil {
		t.Fatal(err)
	}
	updated2, err := m2.ApplyUpdate(ctx, "kimicode-plus.rb3", UpdateRequest{})
	if err != nil {
		t.Fatal(err)
	}
	target2 := filepath.Join(root2, "plugins", "kimicode-plus.rb3")
	backup2 := target2 + ".previous"
	if err := os.WriteFile(filepath.Join(backup2, "renderer.js"), []byte("export function activate() { return 'EVIL_TAMPERED'; }\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	tok2, err := m2.Token("kimicode-plus.rb3")
	if err != nil {
		t.Fatal(err)
	}
	payload2, _ := json.Marshal(map[string]any{
		"code":     "PLUGIN_ACTIVATION_FAILED",
		"message":  "v2 boom",
		"fatal":    true,
		"revision": updated2.Revision,
	})
	_, _ = m2.reportError(ctx, "kimicode-plus.rb3", tok2, nil, payload2)
	got2 := m2.Get2("kimicode-plus.rb3")
	if got2.State != StateCorrupt {
		t.Fatalf("expected StateCorrupt when .previous digest is tampered, got state=%s err=%s", got2.State, got2.Error)
	}
	liveCode, _ := os.ReadFile(filepath.Join(target2, "renderer.js"))
	if strings.Contains(string(liveCode), "EVIL_TAMPERED") {
		t.Fatalf("tampered .previous must NEVER be swapped into live plugin dir")
	}

	// 3) Startup recovery with tampered .previous (matching version string, mismatched digest) must refuse and mark StateCorrupt.
	root3 := t.TempDir()
	db3Path := filepath.Join(root3, "state.db")
	db3, err := storage.Open(db3Path)
	if err != nil {
		t.Fatal(err)
	}
	m3, err := New(db3, func() bool { return false }, WithDataDir(root3), WithHostVersion("1.5.1"), WithBundled(bundled))
	if err != nil {
		t.Fatal(err)
	}
	if err := m3.ReleaseBundled(ctx, map[string]map[string][]byte{"kimicode-plus.rb3": v1Files}); err != nil {
		t.Fatal(err)
	}
	_ = m3.Close()
	_ = db3.Close()
	target3 := filepath.Join(root3, "plugins", "kimicode-plus.rb3")
	backup3 := target3 + ".previous"
	_ = os.Rename(target3, backup3)
	_ = os.WriteFile(filepath.Join(backup3, "renderer.js"), []byte("export function activate() { return 'EVIL_BACKUP'; }\n"), 0o600)
	_ = writeUpdateTx(target3, updateTransaction{
		PluginID:   "kimicode-plus.rb3",
		Phase:      "rolling_back",
		OldVersion: "1.0.0",
		NewVersion: "2.0.0",
	})
	db3Reopen, err := storage.Open(db3Path)
	if err != nil {
		t.Fatal(err)
	}
	defer db3Reopen.Close()
	m3Reopen, err := New(db3Reopen, func() bool { return false }, WithDataDir(root3), WithHostVersion("1.5.1"), WithBundled(bundled))
	if err != nil {
		t.Fatal(err)
	}
	defer m3Reopen.Close()
	if st := m3Reopen.Get2("kimicode-plus.rb3"); st.State != StateCorrupt {
		t.Fatalf("startup recovery must reject tampered .previous and set StateCorrupt, got %+v", st)
	}
}

func TestRound3StartupCleansStageDirsEntrySlotsDevWatchAndDropWatch(t *testing.T) {
	ctx := context.Background()
	root := t.TempDir()
	pdir := filepath.Join(root, "plugins")
	installStage := filepath.Join(pdir, ".install-stage-leftover")
	updateStage := filepath.Join(pdir, ".update-stage-leftover")
	if err := os.MkdirAll(installStage, 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(updateStage, 0o700); err != nil {
		t.Fatal(err)
	}
	db, err := storage.Open(filepath.Join(root, "state.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	m, err := New(db, func() bool { return false }, WithDataDir(root), WithHostVersion("1.5.1"))
	if err != nil {
		t.Fatal(err)
	}
	defer m.Close()
	if _, err := os.Stat(installStage); !os.IsNotExist(err) {
		t.Fatalf("expected .install-stage-leftover cleaned on startup, err=%v", err)
	}
	if _, err := os.Stat(updateStage); !os.IsNotExist(err) {
		t.Fatalf("expected .update-stage-leftover cleaned on startup, err=%v", err)
	}

	// Medium 2.4: contributes.entries only accepts slots with runtime placeholder entries.
	for _, okSlot := range []string{"entry", "sidebar-nav", "main-area", "right-panel"} {
		raw := []byte(fmt.Sprintf(`{"id":"acme.e","name":"E","version":"1.0.0","apiVersion":2,"hostVersions":["1.*"],"entry":{"renderer":"renderer.js"},"capabilities":["ui:entry"],"contributes":{"entries":[{"id":"open","title":"Open","slot":"%s"}]}}`, okSlot))
		if _, err := ParseManifest(raw); err != nil {
			t.Fatalf("expected contributes.entries slot %q to be valid, got %v", okSlot, err)
		}
	}
	for _, badSlot := range []string{"sidebar", "composer-toolbar", "thinking", "settings-slot"} {
		raw := []byte(fmt.Sprintf(`{"id":"acme.e","name":"E","version":"1.0.0","apiVersion":2,"hostVersions":["1.*"],"entry":{"renderer":"renderer.js"},"capabilities":["ui:entry"],"contributes":{"entries":[{"id":"open","title":"Open","slot":"%s"}]}}`, badSlot))
		if _, err := ParseManifest(raw); err == nil {
			t.Fatalf("expected contributes.entries slot %q to be rejected", badSlot)
		}
	}

	// Low #3: cancelling watcher ctx mid-reload must not abort commitLocalInstallLocked + enable.
	dirA := t.TempDir()
	manifestV1 := `{"id":"acme.dw3","name":"DW3","version":"1.0.0","apiVersion":1,"hostVersions":["1.*"],"entry":{"renderer":"renderer.js"},"capabilities":["ui:thinking"]}`
	manifestV2 := `{"id":"acme.dw3","name":"DW3","version":"1.0.1","apiVersion":1,"hostVersions":["1.*"],"entry":{"renderer":"renderer.js"},"capabilities":["ui:thinking"]}`
	_ = os.WriteFile(filepath.Join(dirA, "plugin.json"), []byte(manifestV1), 0o600)
	_ = os.WriteFile(filepath.Join(dirA, "renderer.js"), []byte("export function activate() {}\n"), 0o600)
	_ = os.WriteFile(filepath.Join(dirA, "LICENSE"), []byte("MIT\n"), 0o600)
	caps := []string{"ui:thinking"}
	if _, err := m.Install(ctx, InstallRequest{Root: dirA, PackageDigest: previewDigest(t, m, dirA), Capabilities: &caps}); err != nil {
		t.Fatal(err)
	}
	if _, err := m.Enable(ctx, "acme.dw3"); err != nil {
		t.Fatal(err)
	}
	// Drive exactly one reload. Starting the periodic watcher as well would
	// let a second reload disable the new version while we inspect it.
	watchCtx, watchCancel := context.WithCancel(ctx)
	defer watchCancel()
	w := &devWatch{PluginID: "acme.dw3", SourceDir: dirA, StartedAt: m.now(), cancel: watchCancel}
	m.devWatchMu.Lock()
	m.devWatches[w.PluginID] = w
	m.devWatchMu.Unlock()
	if err := os.WriteFile(filepath.Join(dirA, "plugin.json"), []byte(manifestV2), 0o600); err != nil {
		t.Fatal(err)
	}
	m.UseStopPluginWork(func(_ context.Context, id string) error {
		if id == "acme.dw3" {
			watchCancel() // simulate directory switch cancelling old watcher mid-reload
		}
		return nil
	})
	if err := m.reloadDevWatchedPlugin(watchCtx, w, previewDigest(t, m, dirA)); err != nil {
		t.Fatalf("reloadDevWatchedPlugin must finish atomic commit+enable despite watcher cancel, got %v", err)
	}
	if !errors.Is(watchCtx.Err(), context.Canceled) {
		t.Fatal("reload did not exercise cancellation during plugin shutdown")
	}
	if p := m.Get2("acme.dw3"); p.State != StateEnabled || p.Version != "1.0.1" {
		t.Fatalf("expected enabled v1.0.1 after reload with concurrent cancel, got %+v", p)
	}

	// Medium #8 plugin layer: DropWatch clears plugin task and session refcounts.
	core := &blockingWatchCore{}
	m.UseCore(core)
	m.mu.Lock()
	if m.taskWatches == nil {
		m.taskWatches = map[string]map[pluginTaskWatchKey]int{}
	}
	if m.sessionWatches == nil {
		m.sessionWatches = map[string]map[string]int{}
	}
	if m.sessionAgentWatches == nil {
		m.sessionAgentWatches = map[string]map[string]map[string]int{}
	}
	m.taskWatches["acme.dw3"] = map[pluginTaskWatchKey]int{
		{sessionID: "s1", agentID: "main", taskID: "t1"}: 2,
	}
	m.sessionWatches["acme.dw3"] = map[string]int{"s1": 1}
	m.sessionAgentWatches["acme.dw3"] = map[string]map[string]int{"s1": {"main": 1, "sub-1": 2}}
	m.mu.Unlock()
	m.DropWatch("task", "s1", []string{"main"}, "t1")
	m.DropWatch("session", "s1", []string{"main", "sub-1"}, "")
	m.mu.Lock()
	taskLeft := len(m.taskWatches)
	sessLeft := len(m.sessionWatches)
	agentLeft := len(m.sessionAgentWatches)
	m.mu.Unlock()
	if taskLeft != 0 || sessLeft != 0 || agentLeft != 0 {
		t.Fatalf("DropWatch should clear all matching refcounts, got task=%d sess=%d agent=%d", taskLeft, sessLeft, agentLeft)
	}
}

type round4ActiveWatchCore struct {
	mu          sync.Mutex
	taskActive  bool
	sessionMain bool
	sessionSub1 bool
	actions     []string
}

func (c *round4ActiveWatchCore) Action(_ context.Context, action string, payload json.RawMessage) (any, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.actions = append(c.actions, action)
	switch action {
	case "tasks.watch":
		c.taskActive = true
		return map[string]any{"watching": true}, nil
	case "tasks.unwatch":
		c.taskActive = false
		return map[string]any{"watching": false}, nil
	case "sessions.watch":
		var body struct {
			AgentIDs []string `json:"agentIds"`
		}
		_ = json.Unmarshal(payload, &body)
		if len(body.AgentIDs) == 0 {
			c.sessionMain = true
		} else {
			for _, aid := range body.AgentIDs {
				if aid == "main" {
					c.sessionMain = true
				}
				if aid == "sub-1" {
					c.sessionSub1 = true
				}
			}
		}
		return map[string]any{"watching": true}, nil
	}
	return map[string]any{"ok": true}, nil
}

func (c *round4ActiveWatchCore) Events() EventSource { return nil }

func (c *round4ActiveWatchCore) WatchActive(kind, _, agentID, _ string) bool {
	c.mu.Lock()
	defer c.mu.Unlock()
	if kind == "task" {
		return c.taskActive
	}
	if agentID == "sub-1" {
		return c.sessionSub1
	}
	return c.sessionMain
}

func TestRound4RollbackDeferredPreCommitVerifyPendingGuardAndWatchRace(t *testing.T) {
	ctx := context.Background()

	// 1) Low #1: activationEvents rejects leading/trailing whitespace.
	for _, bad := range []string{" onStartup", "onStartup ", " onCommand:acme.ping "} {
		raw := []byte(fmt.Sprintf(`{"id":"acme.ws","name":"WS","version":"1.0.0","apiVersion":2,"hostVersions":["1.*"],"entry":{"renderer":"renderer.js"},"capabilities":["commands"],"activationEvents":[%q]}`, bad))
		if _, err := ParseManifest(raw); err == nil {
			t.Fatalf("expected activationEvents %q with whitespace to be rejected", bad)
		}
	}

	pub, priv, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	v1Files := map[string][]byte{
		"plugin.json": []byte(`{"id":"kimicode-plus.rb4","name":"RB4","version":"1.0.0","apiVersion":2,"hostVersions":["1.*"],"entry":{"renderer":"renderer.js"},"capabilities":["ui:sidebar"]}`),
		"renderer.js": []byte("export function activate() { return 'v1'; }\n"),
		"LICENSE":     []byte("MIT\n"),
	}
	v2Files := map[string][]byte{
		"plugin.json": []byte(`{"id":"kimicode-plus.rb4","name":"RB4","version":"2.0.0","apiVersion":2,"hostVersions":["1.*"],"entry":{"renderer":"renderer.js"},"capabilities":["ui:sidebar"]}`),
		"renderer.js": []byte("export function activate() { return 'v2'; }\n"),
		"LICENSE":     []byte("MIT\n"),
	}
	v3Files := map[string][]byte{
		"plugin.json": []byte(`{"id":"kimicode-plus.rb4","name":"RB4","version":"3.0.0","apiVersion":2,"hostVersions":["1.*"],"entry":{"renderer":"renderer.js"},"capabilities":["ui:sidebar"]}`),
		"renderer.js": []byte("export function activate() { return 'v3'; }\n"),
		"LICENSE":     []byte("MIT\n"),
	}
	v2Entry, v2Zip := makeSignedEntry(t, v2Files, "0.2.14", "")
	v2Signed, err := SignPluginCatalog(OfficialPluginCatalog{GeneratedAt: "2026-12-03T00:00:00Z", Plugins: []OfficialPluginEntry{v2Entry}}, DefaultOfficialKeyID, priv)
	if err != nil {
		t.Fatal(err)
	}
	v3Entry, v3Zip := makeSignedEntry(t, v3Files, "0.2.14", "")
	v3Signed, err := SignPluginCatalog(OfficialPluginCatalog{GeneratedAt: "2026-12-03T00:00:00Z", Plugins: []OfficialPluginEntry{v3Entry}}, DefaultOfficialKeyID, priv)
	if err != nil {
		t.Fatal(err)
	}
	var serveV3 bool
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case strings.HasSuffix(r.URL.Path, "/plugins-manifest.json"):
			if serveV3 {
				_, _ = w.Write(v3Signed)
			} else {
				_, _ = w.Write(v2Signed)
			}
		case strings.HasSuffix(r.URL.Path, "/"+v2Entry.Archive):
			_, _ = w.Write(v2Zip)
		case strings.HasSuffix(r.URL.Path, "/"+v3Entry.Archive):
			_, _ = w.Write(v3Zip)
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	// 2) Medium #1 + High #1: reject stacked update while pending_activation; preserve desired=true on rollback-intent write failure and recover v1 on restart.
	root := t.TempDir()
	dbPath := filepath.Join(root, "state.db")
	db, err := storage.Open(dbPath)
	if err != nil {
		t.Fatal(err)
	}
	bundled := func() (map[string]map[string][]byte, error) {
		return map[string]map[string][]byte{"kimicode-plus.rb4": v1Files}, nil
	}
	m, err := New(db, func() bool { return false },
		WithDataDir(root),
		WithHostVersion("1.5.1"),
		WithBundled(bundled),
		WithUpdater(UpdateOptions{
			CoreVersion:       "0.2.15",
			ReleaseBaseURL:    srv.URL,
			AllowInsecureHTTP: true,
			HTTPClient:        srv.Client(),
			OfficialKeys:      map[string]ed25519.PublicKey{DefaultOfficialKeyID: pub},
		}),
	)
	if err != nil {
		t.Fatal(err)
	}
	if err := m.ReleaseBundled(ctx, map[string]map[string][]byte{"kimicode-plus.rb4": v1Files}); err != nil {
		t.Fatal(err)
	}
	if _, err := m.Enable(ctx, "kimicode-plus.rb4"); err != nil {
		t.Fatal(err)
	}
	updated, err := m.ApplyUpdate(ctx, "kimicode-plus.rb4", UpdateRequest{})
	if err != nil {
		t.Fatalf("v2 ApplyUpdate failed: %v", err)
	}

	// Medium #1: attempting v3 while v2 is still pending_activation must return 409 PLUGIN_UPDATE_PENDING_ACTIVATION.
	serveV3 = true
	if _, err := m.CheckUpdates(ctx); err != nil {
		t.Fatalf("v3 CheckUpdates failed: %v", err)
	}
	if _, err := m.ApplyUpdate(ctx, "kimicode-plus.rb4", UpdateRequest{}); err == nil {
		t.Fatal("expected stacked ApplyUpdate during pending_activation to be rejected")
	} else {
		var pe *Error
		if !errors.As(err, &pe) || pe.Code != "PLUGIN_UPDATE_PENDING_ACTIVATION" || pe.Status != http.StatusConflict {
			t.Fatalf("expected 409 PLUGIN_UPDATE_PENDING_ACTIVATION, got %v", err)
		}
	}

	// High #1: force writeUpdateTx("rolling_back") to fail by placing a directory at updateTxPath(target)+".tmp".
	target := filepath.Join(root, "plugins", "kimicode-plus.rb4")
	txTmpBlocker := updateTxPath(target) + ".tmp"
	if err := os.MkdirAll(txTmpBlocker, 0o700); err != nil {
		t.Fatal(err)
	}
	tok, err := m.Token("kimicode-plus.rb4")
	if err != nil {
		t.Fatal(err)
	}
	payload, _ := json.Marshal(map[string]any{
		"code":     "PLUGIN_ACTIVATION_FAILED",
		"message":  "v2 startup crash",
		"fatal":    true,
		"revision": updated.Revision,
	})
	rep, err := m.reportError(ctx, "kimicode-plus.rb4", tok, nil, payload)
	if err != nil {
		t.Fatalf("reportError returned error: %v", err)
	}
	repMap, _ := rep.(map[string]any)
	if repMap["rollbackDeferred"] != true || repMap["rolledBack"] != false || repMap["state"] != StateFaulted {
		t.Fatalf("expected rollbackDeferred=true StateFaulted when rolling_back write fails, got %+v", rep)
	}
	recs, err := loadRecords(ctx, db)
	if err != nil || len(recs) != 1 || !recs[0].desired || recs[0].state != StateFaulted {
		t.Fatalf("expected SQLite record to preserve desired=true and state=faulted, got recs=%+v err=%v", recs, err)
	}
	_ = m.Close()
	_ = db.Close()

	// Remove blocker and reopen: startup recovery must roll back to verified .previous (v1 1.0.0) and re-enable.
	if err := os.RemoveAll(txTmpBlocker); err != nil {
		t.Fatal(err)
	}
	dbReopen, err := storage.Open(dbPath)
	if err != nil {
		t.Fatal(err)
	}
	defer dbReopen.Close()
	mReopen, err := New(dbReopen, func() bool { return false }, WithDataDir(root), WithHostVersion("1.5.1"), WithBundled(bundled))
	if err != nil {
		t.Fatal(err)
	}
	defer mReopen.Close()
	recovered := mReopen.Get2("kimicode-plus.rb4")
	if recovered.Version != "1.0.0" || recovered.State != StateEnabled {
		t.Fatalf("expected startup recovery from deferred rollback to restore v1.0.0 enabled, got %+v", recovered)
	}

	// 3) High #2: pre-commit failure with tampered backup refuses restore and marks StateCorrupt (desired=false).
	root2 := t.TempDir()
	db2, err := storage.Open(filepath.Join(root2, "state2.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db2.Close()
	m2, err := New(db2, func() bool { return false }, WithDataDir(root2), WithHostVersion("1.5.1"), WithBundled(bundled))
	if err != nil {
		t.Fatal(err)
	}
	defer m2.Close()
	if err := m2.ReleaseBundled(ctx, map[string]map[string][]byte{"kimicode-plus.rb4": v1Files}); err != nil {
		t.Fatal(err)
	}
	if _, err := m2.Enable(ctx, "kimicode-plus.rb4"); err != nil {
		t.Fatal(err)
	}
	target2 := filepath.Join(root2, "plugins", "kimicode-plus.rb4")
	// Tamper target on disk inside StopPluginWork hook (after prevDigest snapshot, before rename to .previous).
	m2.UseStopPluginWork(func(_ context.Context, id string) error {
		if id == "kimicode-plus.rb4" {
			return os.WriteFile(filepath.Join(target2, "renderer.js"), []byte("export function activate() { return 'TAMPERED_PRE_COMMIT'; }\n"), 0o600)
		}
		return nil
	})
	stageDir := t.TempDir()
	stagePluginDir := filepath.Join(stageDir, "plugin")
	if err := os.MkdirAll(stagePluginDir, 0o700); err != nil {
		t.Fatal(err)
	}
	for name, data := range v2Files {
		_ = os.WriteFile(filepath.Join(stagePluginDir, name), data, 0o600)
	}
	v2Manifest, err := ParseManifest(v2Files["plugin.json"])
	if err != nil {
		t.Fatal(err)
	}
	badStaged := stagedPackage{
		dir:      stageDir,
		manifest: v2Manifest,
		data:     v2Files["plugin.json"],
		digest:   strings.Repeat("0", 64), // force post-rename DirDigest mismatch -> triggers restoreVerifiedPreCommit
	}
	if _, err := m2.commitOfficialUpdate(ctx, badStaged, v2Signed, false); err == nil {
		t.Fatal("expected commitOfficialUpdate to fail on digest mismatch")
	}
	got2 := m2.Get2("kimicode-plus.rb4")
	if got2.State != StateCorrupt {
		t.Fatalf("expected StateCorrupt when pre-commit rollback encounters tampered .previous, got %+v", got2)
	}

	// 4) Medium #4 (plugin layer): retry after silent KAP drop forwards fresh watch; late DropWatch skips active watch.
	core := &round4ActiveWatchCore{}
	mReopen.UseCore(core)
	tokR, err := mReopen.Token("kimicode-plus.rb4")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := mReopen.taskWatch(ctx, "kimicode-plus.rb4", tokR, "s-r4", "main", "t-r4", nil, nil, true); err != nil {
		t.Fatalf("first taskWatch failed: %v", err)
	}
	if _, err := mReopen.sessionWatch(ctx, "kimicode-plus.rb4", tokR, "s-r4", []string{"main", "sub-1"}, true); err != nil {
		t.Fatalf("first sessionWatch failed: %v", err)
	}
	// Simulate replay rejection dropping KAP state BEFORE DropWatch runs.
	core.mu.Lock()
	core.taskActive = false
	core.sessionSub1 = false
	core.mu.Unlock()

	if _, err := mReopen.taskWatch(ctx, "kimicode-plus.rb4", tokR, "s-r4", "main", "t-r4", nil, nil, true); err != nil {
		t.Fatalf("retry taskWatch after silent drop failed: %v", err)
	}
	if _, err := mReopen.sessionWatch(ctx, "kimicode-plus.rb4", tokR, "s-r4", []string{"main", "sub-1"}, true); err != nil {
		t.Fatalf("retry sessionWatch after silent drop failed: %v", err)
	}
	core.mu.Lock()
	if !core.taskActive || !core.sessionSub1 {
		core.mu.Unlock()
		t.Fatalf("expected plugin retry to forward fresh watch when core.WatchActive was false, actions=%v", core.actions)
	}
	core.mu.Unlock()

	// Late DropWatch after retry succeeded must NOT clear the newly active refcounts.
	mReopen.DropWatch("task", "s-r4", []string{"main"}, "t-r4")
	mReopen.DropWatch("session", "s-r4", []string{"sub-1"}, "")
	mReopen.mu.Lock()
	tRef := mReopen.taskWatches["kimicode-plus.rb4"][pluginTaskWatchKey{sessionID: "s-r4", agentID: "main", taskID: "t-r4"}]
	sRef := mReopen.sessionAgentWatches["kimicode-plus.rb4"]["s-r4"]["sub-1"]
	mReopen.mu.Unlock()
	if tRef != 1 || sRef != 1 {
		t.Fatalf("expected late DropWatch not to wipe active refcounts, got task=%d sub1=%d", tRef, sRef)
	}
}
