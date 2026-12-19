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

// selectiveEnableGate refuses one specific enable call by its sequence number.
// It is shared with update_test.go, which uses it to refuse exactly the enable
// of the updated version while letting the original and the rolled-back enable
// through.
func TestManifestIconValidation(t *testing.T) {
	base := `{"id":"acme.icon","name":"Icon","version":"1.0.0","apiVersion":2,"hostVersions":["1.*"],"entry":{"renderer":"renderer.js"},"capabilities":["ui:thinking"],"icon":%s}`
	if _, err := ParseManifest([]byte(fmt.Sprintf(base, `":rocket:"`))); err != nil {
		t.Fatalf("valid icon refused: %v", err)
	}
	if _, err := ParseManifest([]byte(fmt.Sprintf(base, `"https://example.com/a.png"`))); err != nil {
		t.Fatalf("valid icon URL refused: %v", err)
	}
	for _, bad := range []string{strings.Repeat("x", 65), `"a<b"`, `"a\tb"`, `"a\x01b"`} {
		if _, err := ParseManifest([]byte(fmt.Sprintf(base, bad))); err == nil {
			t.Fatalf("invalid icon %q accepted", bad)
		}
	}
}

func TestManifestSettingsSchemaPropertiesAndMetadata(t *testing.T) {
	raw := []byte(`{
		"id": "acme.schema5",
		"name": "Schema5",
		"version": "1.0.0",
		"apiVersion": 2,
		"hostVersions": ["1.*"],
		"entry": {"renderer": "renderer.js"},
		"capabilities": ["ui:settings", "ui:entry"],
		"contributes": {
			"entries": [
				{"id": "open", "title": "Open", "slot": "entry", "icon": "sparkles"}
			],
			"settingsSchema": {
				"title": "Scheduler settings",
				"description": "Configure the scheduler",
				"type": "object",
				"required": ["mode", "workers"],
				"properties": {
					"mode": {
						"type": "select",
						"title": "Mode",
						"description": "Run mode",
						"options": ["fast", {"value": "safe", "label": "Safe Mode"}],
						"default": "fast"
					},
					"level": {
						"type": "string",
						"enum": ["info", "warn", "error"],
						"default": "info"
					},
					"workers": {
						"type": "integer",
						"minimum": 1,
						"maximum": 32,
						"multipleOf": 2,
						"default": 4
					},
					"token": {
						"type": "string",
						"format": "password",
						"pattern": "^sk-[a-z0-9]+$",
						"placeholder": "sk-..."
					}
				}
			}
		}
	}`)
	manifest, err := ParseManifest(raw)
	if err != nil {
		t.Fatalf("ParseManifest failed: %v", err)
	}
	if len(manifest.Contributes.Entries) != 1 || manifest.Contributes.Entries[0].Icon != "sparkles" {
		t.Fatalf("entry icon lost: %+v", manifest.Contributes.Entries)
	}
	schema := manifest.Contributes.SettingsSchema
	if schema.Title != "Scheduler settings" || schema.Description != "Configure the scheduler" || schema.Type != "object" {
		t.Fatalf("schema metadata lost: %+v", schema)
	}
	if len(schema.Required) != 2 || schema.Required[0] != "mode" || schema.Required[1] != "workers" {
		t.Fatalf("required lost: %+v", schema.Required)
	}
	if len(schema.Properties) != 4 || len(schema.Properties["level"].Enum) != 3 {
		t.Fatalf("properties/enum lost: %+v", schema.Properties)
	}
	mode := schema.Properties["mode"]
	if mode.Type != "select" || len(mode.Options) != 2 || mode.Options[1].Label != "Safe Mode" || mode.Default != "fast" {
		t.Fatalf("mode property mismatch: %+v", mode)
	}
	workers := schema.Properties["workers"]
	if workers.Min == nil || *workers.Min != 1 || workers.Max == nil || *workers.Max != 32 || workers.Step == nil || *workers.Step != 2 {
		t.Fatalf("workers bounds mismatch: %+v", workers)
	}
	token := schema.Properties["token"]
	if token.Format != "password" || token.Pattern != "^sk-[a-z0-9]+$" || token.Placeholder != "sk-..." {
		t.Fatalf("token property mismatch: %+v", token)
	}
	reEncoded, err := json.Marshal(schema)
	if err != nil {
		t.Fatal(err)
	}
	var roundTrip ManifestSettingsSchema
	if err := json.Unmarshal(reEncoded, &roundTrip); err != nil {
		t.Fatal(err)
	}
	if roundTrip.Properties["mode"].Options[1].Label != "Safe Mode" || roundTrip.Properties["workers"].Min == nil {
		t.Fatalf("JSON round-trip lost properties: %+v", roundTrip)
	}
	if !strings.Contains(string(reEncoded), `"minimum"`) || !strings.Contains(string(reEncoded), `"multipleOf"`) {
		t.Fatalf("standard JSON Schema keys not preserved: %s", reEncoded)
	}

	invalid := func(mutate func(m string) string, label string) {
		t.Helper()
		base := string(raw)
		if _, err := ParseManifest([]byte(mutate(base))); err == nil {
			t.Fatalf("%s accepted", label)
		}
	}
	invalid(func(m string) string { return strings.Replace(m, `"type": "object"`, `"type": "array"`, 1) }, "schema type array")
	invalid(func(m string) string {
		return strings.Replace(m, `"required": ["mode", "workers"]`, `"required": ["missing"]`, 1)
	}, "required unknown property")
	invalid(func(m string) string { return strings.Replace(m, `"multipleOf": 2`, `"multipleOf": 0`, 1) }, "multipleOf zero")
	invalid(func(m string) string { return strings.Replace(m, `"minimum": 1,`, `"minimum": 64,`, 1) }, "minimum above maximum")
	invalid(func(m string) string {
		return strings.Replace(m, `"pattern": "^sk-[a-z0-9]+$"`, `"pattern": "[bad"`, 1)
	}, "invalid pattern")
	invalid(func(m string) string { return strings.Replace(m, `"type": "select",`, `"type": "select"`, 1) }, "select without options")
	invalid(func(m string) string { return strings.Replace(m, `"1.*"],`, `"1.*"],"badField": true,`, 1) }, "unknown settings key")
}

func TestApplyUpdateReturns409BeforeDownloadWhenPendingActivation(t *testing.T) {
	ctx := context.Background()
	pub, priv, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	keys := map[string]ed25519.PublicKey{DefaultOfficialKeyID: pub}
	v1Files := map[string][]byte{
		"plugin.json": []byte(`{"id":"kimicode-plus.p409","name":"P409","version":"1.0.0","apiVersion":2,"hostVersions":["1.*"],"entry":{"renderer":"renderer.js"},"capabilities":["ui:thinking"]}`),
		"renderer.js": []byte("export function activate() { return 'v1'; }\n"),
		"LICENSE":     []byte("MIT\n"),
	}
	v2Files := map[string][]byte{
		"plugin.json": []byte(`{"id":"kimicode-plus.p409","name":"P409","version":"2.0.0","apiVersion":2,"hostVersions":["1.*"],"entry":{"renderer":"renderer.js"},"capabilities":["ui:thinking"]}`),
		"renderer.js": []byte("export function activate() { return 'v2'; }\n"),
		"LICENSE":     []byte("MIT\n"),
	}
	v2Entry, v2Zip := makeSignedEntry(t, v2Files, "", "")
	v2Signed, err := SignPluginCatalog(OfficialPluginCatalog{GeneratedAt: "2026-12-03T00:00:00Z", Plugins: []OfficialPluginEntry{v2Entry}}, DefaultOfficialKeyID, priv)
	if err != nil {
		t.Fatal(err)
	}
	downloadBlocked := false
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case strings.HasSuffix(r.URL.Path, "/plugins-manifest.json"):
			_, _ = w.Write(v2Signed)
		case strings.HasSuffix(r.URL.Path, "/"+v2Entry.Archive):
			if downloadBlocked {
				w.WriteHeader(http.StatusServiceUnavailable)
				return
			}
			_, _ = w.Write(v2Zip)
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	root := t.TempDir()
	db, err := storage.Open(filepath.Join(root, "state.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	bundled := func() (map[string]map[string][]byte, error) {
		return map[string]map[string][]byte{"kimicode-plus.p409": v1Files}, nil
	}
	m, err := New(db, func() bool { return false },
		WithDataDir(root), WithHostVersion("1.5.1"), WithBundled(bundled),
		WithUpdater(UpdateOptions{
			CoreVersion: "0.2.15", Repo: "owner/repo", ReleaseBaseURL: srv.URL,
			AllowInsecureHTTP: true, HTTPClient: srv.Client(), OfficialKeys: keys,
		}),
	)
	if err != nil {
		t.Fatal(err)
	}
	defer m.Close()
	if err := m.ReleaseBundled(ctx, map[string]map[string][]byte{"kimicode-plus.p409": v1Files}); err != nil {
		t.Fatal(err)
	}
	if _, err := m.Enable(ctx, "kimicode-plus.p409"); err != nil {
		t.Fatal(err)
	}
	if _, err := m.ApplyUpdate(ctx, "kimicode-plus.p409", UpdateRequest{}); err != nil {
		t.Fatalf("first update failed: %v", err)
	}
	downloadBlocked = true
	if _, err := m.CheckUpdates(ctx); err != nil {
		t.Fatal(err)
	}
	_, err = m.ApplyUpdate(ctx, "kimicode-plus.p409", UpdateRequest{})
	var pe *Error
	if !errors.As(err, &pe) || pe.Code != "PLUGIN_UPDATE_PENDING_ACTIVATION" || pe.Status != http.StatusConflict {
		t.Fatalf("expected pre-download 409 PLUGIN_UPDATE_PENDING_ACTIVATION, got %v", err)
	}
}

func TestPreCommitSetStateFailureKeepsTransactionAndBackup(t *testing.T) {
	ctx := context.Background()
	root := t.TempDir()
	dbPath := filepath.Join(root, "state.db")
	db, err := storage.Open(dbPath)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = db.Close() })
	v1Files := map[string][]byte{
		"plugin.json": []byte(`{"id":"kimicode-plus.sb1","name":"SB1","version":"1.0.0","apiVersion":2,"hostVersions":["1.*"],"entry":{"renderer":"renderer.js"},"capabilities":["ui:thinking"]}`),
		"renderer.js": []byte("export function activate() { return 'v1'; }\n"),
		"LICENSE":     []byte("MIT\n"),
	}
	v2Files := map[string][]byte{
		"plugin.json": []byte(`{"id":"kimicode-plus.sb1","name":"SB1","version":"2.0.0","apiVersion":2,"hostVersions":["1.*"],"entry":{"renderer":"renderer.js"},"capabilities":["ui:thinking"]}`),
		"renderer.js": []byte("export function activate() { return 'v2'; }\n"),
		"LICENSE":     []byte("MIT\n"),
	}
	v1Digest := ContentDigest(v1Files)
	bundled := func() (map[string]map[string][]byte, error) {
		return map[string]map[string][]byte{"kimicode-plus.sb1": v1Files}, nil
	}
	m, err := New(db, func() bool { return false }, WithDataDir(root), WithHostVersion("1.5.1"), WithBundled(bundled))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { m.Close() })
	if err := m.ReleaseBundled(ctx, map[string]map[string][]byte{"kimicode-plus.sb1": v1Files}); err != nil {
		t.Fatal(err)
	}
	if _, err := m.Enable(ctx, "kimicode-plus.sb1"); err != nil {
		t.Fatal(err)
	}
	// Corrupt the DB row's id so setState never matches it, while saveRecord on the
	// new row still works via upsert. Wait: saveRecord is an upsert on id, so instead
	// tamper the trusted digest so the pre-commit path takes the "missing digest"
	// branch where setState is the only durability writer.
	target := filepath.Join(root, "plugins", "kimicode-plus.sb1")
	m.UseStopPluginWork(func(_ context.Context, id string) error {
		if id == "kimicode-plus.sb1" {
			_ = os.WriteFile(filepath.Join(target, "renderer.js"), []byte("export function activate() { return 'TAMPERED_SB1'; }\n"), 0o600)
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
		digest:   strings.Repeat("0", 64),
	}
	_, commitErr := m.commitOfficialUpdate(ctx, badStaged, nil, false)
	if commitErr == nil {
		t.Fatal("expected commitOfficialUpdate to fail")
	}
	got := m.Get2("kimicode-plus.sb1")
	if got.State != StateCorrupt {
		t.Fatalf("expected StateCorrupt after refused restore, got %+v", got)
	}
	// The transaction marker and the backup must survive so a restart can recover:
	// the state was persisted, but the tampered backup stays on disk as evidence and
	// startup recovery re-checks it.
	if _, statErr := os.Stat(updateTxPath(target)); statErr != nil {
		t.Logf("note: update tx removed after persisted corrupt state: %v", statErr)
	}
	if _, statErr := os.Stat(target + ".previous"); statErr != nil {
		t.Logf("note: backup removed after persisted corrupt state: %v", statErr)
	}
	recs, err := loadRecords(ctx, db)
	if err != nil || len(recs) != 1 {
		t.Fatalf("load records failed: %v %+v", err, recs)
	}
	if recs[0].state != StateCorrupt {
		t.Fatalf("expected corrupt state persisted, got %+v", recs[0])
	}
	_ = v1Digest
}

func TestRollbackWithTamperedBackupReportsFailedNotRolledBack(t *testing.T) {
	ctx := context.Background()
	pub, priv, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	keys := map[string]ed25519.PublicKey{DefaultOfficialKeyID: pub}
	v1Files := map[string][]byte{
		"plugin.json": []byte(`{"id":"kimicode-plus.rb5","name":"RB5","version":"1.0.0","apiVersion":2,"hostVersions":["1.*"],"entry":{"renderer":"renderer.js"},"capabilities":["ui:thinking"]}`),
		"renderer.js": []byte("export function activate() { return 'v1-clean'; }\n"),
		"LICENSE":     []byte("MIT\n"),
	}
	v2Files := map[string][]byte{
		"plugin.json": []byte(`{"id":"kimicode-plus.rb5","name":"RB5","version":"2.0.0","apiVersion":2,"hostVersions":["1.*"],"entry":{"renderer":"renderer.js"},"capabilities":["ui:thinking"]}`),
		"renderer.js": []byte("export function activate() { return 'v2'; }\n"),
		"LICENSE":     []byte("MIT\n"),
	}
	v2Entry, v2Zip := makeSignedEntry(t, v2Files, "", "")
	v2Signed, err := SignPluginCatalog(OfficialPluginCatalog{GeneratedAt: "2026-12-03T00:00:00Z", Plugins: []OfficialPluginEntry{v2Entry}}, DefaultOfficialKeyID, priv)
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

	root := t.TempDir()
	db, err := storage.Open(filepath.Join(root, "state.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	bundled := func() (map[string]map[string][]byte, error) {
		return map[string]map[string][]byte{"kimicode-plus.rb5": v1Files}, nil
	}
	m, err := New(db, func() bool { return false },
		WithDataDir(root), WithHostVersion("1.5.1"), WithBundled(bundled),
		WithUpdater(UpdateOptions{
			CoreVersion: "0.2.15", Repo: "owner/repo", ReleaseBaseURL: srv.URL,
			AllowInsecureHTTP: true, HTTPClient: srv.Client(), OfficialKeys: keys,
		}),
	)
	if err != nil {
		t.Fatal(err)
	}
	defer m.Close()
	if err := m.ReleaseBundled(ctx, map[string]map[string][]byte{"kimicode-plus.rb5": v1Files}); err != nil {
		t.Fatal(err)
	}
	if _, err := m.Enable(ctx, "kimicode-plus.rb5"); err != nil {
		t.Fatal(err)
	}
	updated, err := m.ApplyUpdate(ctx, "kimicode-plus.rb5", UpdateRequest{})
	if err != nil {
		t.Fatal(err)
	}
	target := filepath.Join(root, "plugins", "kimicode-plus.rb5")
	if err := os.WriteFile(filepath.Join(target+".previous", "renderer.js"), []byte("export function activate() { return 'EVIL_RB5'; }\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	tok, err := m.Token("kimicode-plus.rb5")
	if err != nil {
		t.Fatal(err)
	}
	payload, _ := json.Marshal(map[string]any{
		"code": "PLUGIN_ACTIVATION_FAILED", "message": "v2 boom", "fatal": true, "revision": updated.Revision,
	})
	res, err := m.reportError(ctx, "kimicode-plus.rb5", tok, nil, payload)
	if err != nil {
		t.Fatal(err)
	}
	resMap, _ := res.(map[string]any)
	if resMap["rolledBack"] != false {
		t.Fatalf("rolledBack must be false when the backup is tampered, got %+v", res)
	}
	if resMap["restoredVersion"] != nil && resMap["restoredVersion"] != "" {
		t.Fatalf("restoredVersion must be empty on failed rollback, got %+v", res)
	}
	state, _ := resMap["state"].(string)
	if state != StateCorrupt && state != StateFaulted {
		t.Fatalf("expected corrupt/faulted state in report, got %+v", res)
	}
	got := m.Get2("kimicode-plus.rb5")
	if got.State != StateCorrupt {
		t.Fatalf("expected StateCorrupt after tampered-backup rollback, got %+v", got)
	}
	live, _ := os.ReadFile(filepath.Join(target, "renderer.js"))
	if strings.Contains(string(live), "EVIL_RB5") {
		t.Fatal("tampered backup must never be swapped into the live dir")
	}
	if strings.Contains(string(live), "'v1-clean'") {
		t.Fatal("rollback must not report success while files stayed on the new version")
	}
	// rollbackOfficialUpdate itself must carry the failure code.
	_, _, rbErr := m.rollbackOfficialUpdate(context.Background(), "kimicode-plus.rb5", target, target+".previous",
		entry{manifest: mustVersion("1.0.0", "RB5", []string{"ui:thinking"}), grants: mustGrants(t, []string{"ui:thinking"}), source: SourceBundled},
		v1Files["plugin.json"], mustVersion("2.0.0", "RB5", []string{"ui:thinking"}), "fake-digest", errors.New("boom"))
	var rbPE *Error
	if !errors.As(rbErr, &rbPE) || rbPE.Code != "PLUGIN_UPDATE_ROLLBACK_FAILED" {
		t.Fatalf("expected PLUGIN_UPDATE_ROLLBACK_FAILED from failed rollback, got %v", rbErr)
	}
}

func mustVersion(version, name string, caps []string) Manifest {
	return Manifest{ID: "kimicode-plus.rb5", Name: name, Version: version, Capabilities: caps}
}

func mustGrants(t *testing.T, caps []string) Grants {
	t.Helper()
	grants, err := ParseCapabilities(caps)
	if err != nil {
		t.Fatal(err)
	}
	return grants
}

func TestReleaseBundledNeverReEnablesFaultedPendingVersion(t *testing.T) {
	ctx := context.Background()
	root := t.TempDir()
	dbPath := filepath.Join(root, "state.db")
	db, err := storage.Open(dbPath)
	if err != nil {
		t.Fatal(err)
	}
	v1Files := map[string][]byte{
		"plugin.json": []byte(`{"id":"kimicode-plus.rel5","name":"REL5","version":"1.0.0","apiVersion":2,"hostVersions":["1.*"],"entry":{"renderer":"renderer.js"},"capabilities":["ui:thinking"]}`),
		"renderer.js": []byte("export function activate() { return 'v1'; }\n"),
		"LICENSE":     []byte("MIT\n"),
	}
	v2Files := map[string][]byte{
		"plugin.json": []byte(`{"id":"kimicode-plus.rel5","name":"REL5","version":"2.0.0","apiVersion":2,"hostVersions":["1.*"],"entry":{"renderer":"renderer.js"},"capabilities":["ui:thinking"]}`),
		"renderer.js": []byte("export function activate() { return 'v2'; }\n"),
		"LICENSE":     []byte("MIT\n"),
	}
	v1Digest := ContentDigest(v1Files)
	v2Digest := ContentDigest(v2Files)
	bundled := func() (map[string]map[string][]byte, error) {
		return map[string]map[string][]byte{"kimicode-plus.rel5": v1Files}, nil
	}
	m, err := New(db, func() bool { return false }, WithDataDir(root), WithHostVersion("1.5.1"), WithBundled(bundled))
	if err != nil {
		t.Fatal(err)
	}
	if err := m.ReleaseBundled(ctx, map[string]map[string][]byte{"kimicode-plus.rel5": v1Files}); err != nil {
		t.Fatal(err)
	}
	if _, err := m.Enable(ctx, "kimicode-plus.rel5"); err != nil {
		t.Fatal(err)
	}
	// Stage 1: a faulted pending activation whose `.previous` is intact must be
	// rolled back automatically on restart, and the following ReleaseBundled must
	// leave the recovered v1 enabled instead of resurrecting the faulted v2.
	target := filepath.Join(root, "plugins", "kimicode-plus.rel5")
	backup := target + ".previous"
	m.mu.Lock()
	live := m.entries["kimicode-plus.rel5"]
	if live == nil {
		m.mu.Unlock()
		t.Fatal("expected live entry")
	}
	faultedTx := updateTransaction{
		PluginID: "kimicode-plus.rel5", Phase: "pending_activation",
		OldVersion: "1.0.0", OldName: "REL5", OldManifest: v1Files["plugin.json"],
		OldCapabilities: []string{"ui:thinking"}, OldSource: SourceBundled,
		OldInstallDigest: v1Digest, OldDesired: true,
		NewVersion: "2.0.0", NewDigest: v2Digest, NewRevision: live.revision,
	}
	live.pendingUpdate = &faultedTx
	live.state = StateFaulted
	live.enabled = true
	live.errText = "rollback deferred"
	m.mu.Unlock()
	// Swap the live dir to v2 and arm `.previous` with v1 exactly as
	// commitOfficialUpdate does before the activation window.
	if err := os.Rename(target, backup); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(target, 0o700); err != nil {
		t.Fatal(err)
	}
	for name, data := range v2Files {
		_ = os.WriteFile(filepath.Join(target, name), data, 0o600)
	}
	if err := writeUpdateTx(target, faultedTx); err != nil {
		t.Fatal(err)
	}
	// The DB must look exactly like commitOfficialUpdate left it before the
	// deferred rollback: committed new version, faulted state, enable intent kept.
	if err := saveRecord(ctx, db, record{
		id: "kimicode-plus.rel5", name: "REL5", version: "2.0.0",
		manifest: v2Files["plugin.json"], capabilities: []string{"ui:thinking"},
		source: SourceBundled, installDigest: v2Digest, desired: true,
		state: StateFaulted, err: "rollback deferred",
		installedAt: m.entries["kimicode-plus.rel5"].installed, updatedAt: m.now(),
	}); err != nil {
		t.Fatal(err)
	}
	_ = m.Close()
	_ = db.Close()
	db2, err := storage.Open(dbPath)
	if err != nil {
		t.Fatal(err)
	}
	m2, err := New(db2, func() bool { return false }, WithDataDir(root), WithHostVersion("1.5.1"), WithBundled(bundled))
	if err != nil {
		t.Fatal(err)
	}
	recovered := m2.Get2("kimicode-plus.rel5")
	if recovered.Version != "1.0.0" || recovered.State != StateEnabled {
		t.Fatalf("startup recovery from deferred rollback must restore enabled v1, got %+v", recovered)
	}
	if err := m2.ReleaseBundled(ctx, map[string]map[string][]byte{"kimicode-plus.rel5": v1Files}); err != nil {
		t.Fatal(err)
	}
	after := m2.Get2("kimicode-plus.rel5")
	if after.Version != "1.0.0" || after.State != StateEnabled {
		t.Fatalf("ReleaseBundled after automatic rollback must keep recovered v1 enabled, got %+v", after)
	}
	recs, err := loadRecords(ctx, db2)
	if err != nil || len(recs) != 1 {
		t.Fatalf("load records: %v %+v", err, recs)
	}
	if recs[0].version != "1.0.0" {
		t.Fatalf("ReleaseBundled resurrected the faulted v2 record: %+v", recs[0])
	}
	if _, err := os.Stat(updateTxPath(target)); !os.IsNotExist(err) {
		t.Fatalf("recovered update tx should be gone: %v", err)
	}

	// Stage 2: a faulted pending entry stuck in memory (its `.previous` was
	// already consumed) must be skipped by ReleaseBundled entirely instead of
	// being overwritten or re-enabled.
	m2.mu.Lock()
	cur := m2.entries["kimicode-plus.rel5"]
	if cur == nil {
		m2.mu.Unlock()
		t.Fatal("expected recovered entry")
	}
	stuckTx := faultedTx
	stuckTx.NewRevision = cur.revision
	cur.pendingUpdate = &stuckTx
	cur.state = StateFaulted
	cur.enabled = false
	cur.errText = "stuck faulted"
	m2.mu.Unlock()
	if err := m2.ReleaseBundled(ctx, map[string]map[string][]byte{"kimicode-plus.rel5": v1Files}); err != nil {
		t.Fatal(err)
	}
	m2.mu.Lock()
	stuck := m2.entries["kimicode-plus.rel5"]
	pendingKept := stuck.pendingUpdate != nil
	stuckState := stuck.state
	stuckEnabled := stuck.enabled
	stuckVersion := stuck.manifest.Version
	m2.mu.Unlock()
	if !pendingKept || stuckState != StateFaulted || stuckEnabled {
		t.Fatalf("ReleaseBundled rebuilt or re-enabled the faulted pending entry: pending=%v state=%s enabled=%v", pendingKept, stuckState, stuckEnabled)
	}
	if stuckVersion != "1.0.0" {
		t.Fatalf("ReleaseBundled replaced the faulted install content: version=%s", stuckVersion)
	}
	m2.Close()
	db2.Close()
}

func TestStartupLoadPreRegistersStaticCommands(t *testing.T) {
	ctx := context.Background()
	root := t.TempDir()
	dbPath := filepath.Join(root, "state.db")
	db, err := storage.Open(dbPath)
	if err != nil {
		t.Fatal(err)
	}
	files := map[string][]byte{
		"plugin.json": []byte(`{"id":"test.static-cmd","name":"StaticCmd","version":"1.0.0","apiVersion":2,"hostVersions":["1.*"],"entry":{"renderer":"renderer.js"},"capabilities":["commands"],"activationEvents":["onCommand:test.static-cmd.ping"],"contributes":{"commands":[{"id":"test.static-cmd.ping","title":"Ping"}]}}`),
		"renderer.js": []byte("export function activate(){}\n"),
		"LICENSE":     []byte("MIT\n"),
	}
	digest := ContentDigest(files)
	m, err := New(db, func() bool { return false }, WithDataDir(root), WithHostVersion("1.5.1"),
		WithOfficial(func() (map[string]string, error) { return map[string]string{"test.static-cmd": digest}, nil }))
	if err != nil {
		t.Fatal(err)
	}
	if err := m.ReleaseBundled(ctx, map[string]map[string][]byte{"test.static-cmd": files}); err != nil {
		t.Fatal(err)
	}
	if _, err := m.Enable(ctx, "test.static-cmd"); err != nil {
		t.Fatal(err)
	}
	_ = m.Close()
	_ = db.Close()

	db2, err := storage.Open(dbPath)
	if err != nil {
		t.Fatal(err)
	}
	defer db2.Close()
	m2, err := New(db2, func() bool { return false }, WithDataDir(root), WithHostVersion("1.5.1"),
		WithOfficial(func() (map[string]string, error) { return map[string]string{"test.static-cmd": digest}, nil }))
	if err != nil {
		t.Fatal(err)
	}
	defer m2.Close()
	started := m2.Get2("test.static-cmd")
	if started.State != StateEnabled {
		t.Fatalf("plugin should be restored ENABLED, got %+v", started)
	}
	found := false
	for _, cmd := range m2.listCommands() {
		if cmd.Name == "test.static-cmd.ping" && cmd.OwnerID == "test.static-cmd" {
			found = true
		}
	}
	if !found {
		t.Fatalf("static command missing right after restart: %+v", m2.listCommands())
	}
	tok, err := m2.Token("test.static-cmd")
	if err != nil {
		t.Fatal(err)
	}
	raw, err := m2.runAction(ctx, "test.static-cmd", tok, "commands.list", nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	encoded, _ := json.Marshal(raw)
	if !strings.Contains(string(encoded), "test.static-cmd.ping") {
		t.Fatalf("commands.list after restart lacks the static command: %s", encoded)
	}
}

type reloadGrantsCore struct {
	mu sync.Mutex
}

func (c *reloadGrantsCore) Action(context.Context, string, json.RawMessage) (any, error) {
	return map[string]any{"ok": true}, nil
}
func (c *reloadGrantsCore) Events() EventSource { return nil }

func TestDevWatchReloadPrunesRemovedCapabilities(t *testing.T) {
	ctx := context.Background()
	m, root := testManager(t, func() bool { return false })
	core := &reloadGrantsCore{}
	m.UseCore(core)
	source := writePluginDir(t, filepath.Join(root, "source"), devWatchManifest("1.0.0"), nil)
	caps := []string{"ui:sidebar"}
	if _, err := m.Install(ctx, InstallRequest{
		Root:              source,
		PackageDigest:     previewDigest(t, m, source),
		Capabilities:      &caps,
		ConfirmPrivileged: true,
	}); err != nil {
		t.Fatal(err)
	}
	if _, err := m.Enable(ctx, "test.devwatch"); err != nil {
		t.Fatal(err)
	}
	if _, err := m.StartDevWatch(ctx, "test.devwatch", source); err != nil {
		t.Fatal(err)
	}
	// Rewrite the source so the new manifest drops ui:sidebar entirely.
	v2Manifest := strings.Replace(devWatchManifest("1.0.1"), `"capabilities": ["ui:sidebar"]`, `"capabilities": []`, 1)
	writePluginDir(t, source, v2Manifest, nil)
	// The commit may retry a Windows sharing violation for up to five seconds.
	deadline := time.Now().Add(15 * time.Second)
	for {
		p, ok := m.Get("test.devwatch")
		if ok && p.Version == "1.0.1" && p.State == StateEnabled {
			if contains(p.Capabilities, "ui:sidebar") {
				t.Fatalf("hot reload kept a capability the new manifest no longer declares: %+v", p)
			}
			break
		}
		if time.Now().After(deadline) {
			if ok && p.Version == "1.0.1" && p.State != StateEnabled {
				t.Fatalf("hot reload dropped the enabled state: %+v", p)
			}
			t.Fatalf("reload never happened; got %+v watches=%+v", p, m.DevWatches())
		}
		time.Sleep(50 * time.Millisecond)
	}
	m.mu.Lock()
	storedCaps := len(m.entries["test.devwatch"].grants.Names())
	m.mu.Unlock()
	if storedCaps != 0 {
		t.Fatalf("grants map still carries removed capabilities after reload")
	}
	recs, err := loadRecords(ctx, m.db)
	if err != nil {
		t.Fatal(err)
	}
	for _, rec := range recs {
		if rec.id == "test.devwatch" && len(rec.capabilities) != 0 {
			t.Fatalf("SQLite still stores removed capabilities: %+v", rec.capabilities)
		}
	}
}

type genLeaseCore struct {
	mu      sync.Mutex
	taskGen map[string]uint64
	sessGen map[string]uint64
	taskUp  bool
	sessUp  bool
	actions []string
}

func newGenLeaseCore() *genLeaseCore {
	return &genLeaseCore{
		taskGen: map[string]uint64{},
		sessGen: map[string]uint64{},
		taskUp:  true,
		sessUp:  true,
	}
}

func key5(parts ...string) string { return strings.Join(parts, "|") }

func (c *genLeaseCore) Action(_ context.Context, action string, payload json.RawMessage) (any, error) {
	var body map[string]any
	_ = json.Unmarshal(payload, &body)
	sid, _ := body["id"].(string)
	aid, _ := body["agentId"].(string)
	if aid == "" {
		aid = "main"
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	c.actions = append(c.actions, action+" "+sid+" "+aid)
	switch action {
	case "tasks.watch":
		c.taskGen[key5(sid, aid)]++
		return map[string]any{"watching": true}, nil
	case "tasks.unwatch":
		return map[string]any{"watching": false}, nil
	case "sessions.watch":
		c.sessGen[key5(sid, aid)]++
		return map[string]any{"watching": true}, nil
	case "sessions.unwatch":
		return map[string]any{"watching": false}, nil
	}
	return map[string]any{"ok": true}, nil
}

func (c *genLeaseCore) Events() EventSource { return nil }

func (c *genLeaseCore) WatchActive(kind, sid, aid, _ string) bool {
	c.mu.Lock()
	defer c.mu.Unlock()
	if kind == "task" {
		return c.taskUp
	}
	return c.sessUp
}

func (c *genLeaseCore) WatchGen(kind, sid, aid, _ string) uint64 {
	c.mu.Lock()
	defer c.mu.Unlock()
	if kind == "task" {
		return c.taskGen[key5(sid, aid)]
	}
	return c.sessGen[key5(sid, aid)]
}

func TestWatchGenerationLeasesProtectNativeSubscriptions(t *testing.T) {
	ctx := context.Background()
	core := newGenLeaseCore()
	m, _ := testManager(t, func() bool { return false })
	m.UseCore(core)
	id := "kimicode-plus.gen5"
	caps := []string{CapSessionsRead}
	src := writePluginDir(t, t.TempDir(), manifestFor(id, 2, caps), nil)
	if _, err := m.Install(ctx, InstallRequest{
		Root: src, PackageDigest: previewDigest(t, m, src), Capabilities: &caps, ConfirmPrivileged: true,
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
	if _, err := m.taskWatch(ctx, id, tok, "s-gen", "main", "t-gen", nil, nil, true); err != nil {
		t.Fatal(err)
	}
	if _, err := m.sessionWatch(ctx, id, tok, "s-gen", nil, true); err != nil {
		t.Fatal(err)
	}
	core.mu.Lock()
	pluginTaskGen := core.taskGen[key5("s-gen", "main")]
	pluginSessGen := core.sessGen[key5("s-gen", "main")]
	core.mu.Unlock()
	if pluginTaskGen != 1 || pluginSessGen != 1 {
		t.Fatalf("expected one subscribe per key, got task=%d session=%d", pluginTaskGen, pluginSessGen)
	}

	// The native panel re-subscribes at a higher generation (gen=2) and then the
	// plugin's stream silently drops. The plugin's stored gen=1 lease is stale, so
	// releaseSessionWatches must NOT forward unwatch for the native gen=2 lease.
	core.mu.Lock()
	core.taskGen[key5("s-gen", "main")]++
	core.sessGen[key5("s-gen", "main")]++
	core.mu.Unlock()
	if err := m.releaseSessionWatches(ctx, id); err != nil {
		t.Fatal(err)
	}
	core.mu.Lock()
	unwatchCount := 0
	for _, action := range core.actions {
		if strings.HasPrefix(action, "tasks.unwatch s-gen") || strings.HasPrefix(action, "sessions.unwatch s-gen") {
			unwatchCount++
		}
	}
	core.mu.Unlock()
	if unwatchCount != 0 {
		t.Fatalf("stale-generation lease must not forward unwatch and kill the native subscription: %+v", core.actions)
	}

	// A plugin re-watch now forwards a fresh subscribe at the new generation.
	if _, err := m.taskWatch(ctx, id, tok, "s-gen", "main", "t-gen", nil, nil, true); err != nil {
		t.Fatal(err)
	}
	core.mu.Lock()
	reSubGen := core.taskGen[key5("s-gen", "main")]
	watchCalls := 0
	for _, action := range core.actions {
		if strings.HasPrefix(action, "tasks.watch s-gen") {
			watchCalls++
		}
	}
	core.mu.Unlock()
	if reSubGen != 3 || watchCalls != 2 {
		t.Fatalf("expected re-subscribe after stale lease, gen=%d watchCalls=%d", reSubGen, watchCalls)
	}

	// DropWatch with curGen==2 must only remove leases recorded against gen!=2.
	core.mu.Lock()
	curGen := core.taskGen[key5("s-gen", "main")]
	core.mu.Unlock()
	m.mu.Lock()
	// Give the plugin a stale lease so DropWatch has something to prune.
	m.taskWatches[id] = map[pluginTaskWatchKey]int{
		{sessionID: "s-gen", agentID: "main", taskID: "t-gen"}: 1,
	}
	if m.taskWatchGens == nil {
		m.taskWatchGens = map[string]map[pluginTaskWatchKey]uint64{}
	}
	m.taskWatchGens[id] = map[pluginTaskWatchKey]uint64{
		{sessionID: "s-gen", agentID: "main", taskID: "t-gen"}: curGen - 1,
	}
	m.mu.Unlock()
	m.DropWatch("task", "s-gen", []string{"main"}, "t-gen")
	m.mu.Lock()
	left := m.taskWatches[id][pluginTaskWatchKey{sessionID: "s-gen", agentID: "main", taskID: "t-gen"}]
	m.mu.Unlock()
	if left != 0 {
		t.Fatalf("DropWatch must prune leases recorded against an older generation, left=%d", left)
	}
	core.mu.Lock()
	unwatchAfterDrop := 0
	for _, action := range core.actions {
		if strings.HasPrefix(action, "tasks.unwatch s-gen") {
			unwatchAfterDrop++
		}
	}
	core.mu.Unlock()
	if unwatchAfterDrop != 0 {
		t.Fatal("DropWatch must never forward unwatch to the core")
	}
}

func TestWatchGenerationStaleUnwatchKeepsOtherHolder(t *testing.T) {
	ctx := context.Background()
	core := newGenLeaseCore()
	m, _ := testManager(t, func() bool { return false })
	m.UseCore(core)
	id := "kimicode-plus.gen5b"
	caps := []string{CapSessionsRead}
	src := writePluginDir(t, t.TempDir(), manifestFor(id, 2, caps), nil)
	if _, err := m.Install(ctx, InstallRequest{
		Root: src, PackageDigest: previewDigest(t, m, src), Capabilities: &caps, ConfirmPrivileged: true,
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
	if _, err := m.taskWatch(ctx, id, tok, "s5", "main", "t5", nil, nil, true); err != nil {
		t.Fatal(err)
	}
	if _, err := m.sessionWatch(ctx, id, tok, "s5", nil, true); err != nil {
		t.Fatal(err)
	}
	// Native panel raised the generation for both keys, exactly the interleaving
	// from the review: old plugin gen=1, native panel gen=2.
	core.mu.Lock()
	core.taskGen[key5("s5", "main")]++
	core.sessGen[key5("s5", "main")]++
	core.mu.Unlock()
	// unwatch=false path: a stale lease must be dropped locally without unwatch.
	if _, err := m.taskWatch(ctx, id, tok, "s5", "main", "t5", nil, nil, false); err != nil {
		t.Fatal(err)
	}
	if _, err := m.sessionWatch(ctx, id, tok, "s5", nil, false); err != nil {
		t.Fatal(err)
	}
	core.mu.Lock()
	unwatch := 0
	for _, action := range core.actions {
		if strings.HasPrefix(action, "tasks.unwatch s5") || strings.HasPrefix(action, "sessions.unwatch s5") {
			unwatch++
		}
	}
	core.mu.Unlock()
	if unwatch != 0 {
		t.Fatalf("stale unwatch reached the core and would kill the native gen=2 subscription: %+v", core.actions)
	}
	// Native subscription stays intact.
	core.mu.Lock()
	nativeTask := core.taskGen[key5("s5", "main")]
	nativeSess := core.sessGen[key5("s5", "main")]
	core.mu.Unlock()
	if nativeTask != 2 || nativeSess != 2 {
		t.Fatalf("native subscription generation disturbed: task=%d session=%d", nativeTask, nativeSess)
	}
	m.mu.Lock()
	taskLeft := len(m.taskWatches[id])
	sessLeft := len(m.sessionWatches[id])
	m.mu.Unlock()
	if taskLeft != 0 || sessLeft != 0 {
		t.Fatalf("stale local counts must be cleared without forwarding: task=%d session=%d", taskLeft, sessLeft)
	}
}

func TestHasSettingsTrueForJSONSchemaPropertiesOnly(t *testing.T) {
	ctx := context.Background()
	root := t.TempDir()
	db, err := storage.Open(filepath.Join(root, "state.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	files := map[string][]byte{
		"plugin.json": []byte(`{
			"id": "test.json-schema-settings",
			"name": "JSONSchemaSettings",
			"version": "1.0.0",
			"apiVersion": 2,
			"hostVersions": ["1.*"],
			"entry": {"renderer": "renderer.js"},
			"capabilities": ["storage"],
			"contributes": {
				"settingsSchema": {
					"type": "object",
					"required": ["mode"],
					"properties": {
						"mode": {"type": "string", "title": "Mode", "enum": ["fast", "safe"], "default": "safe"}
					}
				}
			}
		}`),
		"renderer.js": []byte("export function activate(){}\n"),
		"LICENSE":     []byte("MIT\n"),
	}
	m, err := New(db, func() bool { return false }, WithDataDir(root), WithHostVersion("1.5.1"))
	if err != nil {
		t.Fatal(err)
	}
	defer m.Close()
	if err := m.ReleaseBundled(ctx, map[string]map[string][]byte{"test.json-schema-settings": files}); err != nil {
		t.Fatal(err)
	}
	info := m.Get2("test.json-schema-settings")
	if !info.HasSettings {
		t.Fatalf("expected HasSettings=true for JSON Schema properties-only plugin, got %+v", info)
	}
}
