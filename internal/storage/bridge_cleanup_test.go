package storage

import (
	"path/filepath"
	"testing"
)

func TestCleanupRetiredBridgeTablesDropsEmptyAndPreservesNonEmpty(t *testing.T) {
	// Case 1: All 5 retired bridge tables exist and are empty -> all dropped, 'bridge' schema_versions entry removed.
	db, err := Open(filepath.Join(t.TempDir(), "empty.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()

	if err := Migrate(db, "bridge", []string{
		`CREATE TABLE attachment_blobs (ref TEXT PRIMARY KEY, data BLOB NOT NULL)`,
		`CREATE TABLE task_outbox (id TEXT PRIMARY KEY)`,
		`CREATE TABLE task_previews (id TEXT PRIMARY KEY, task_id TEXT REFERENCES task_outbox(id))`,
		`CREATE TABLE task_chain_slots (id TEXT PRIMARY KEY, task_id TEXT REFERENCES task_outbox(id))`,
		`CREATE TABLE task_attachment_refs (task_id TEXT REFERENCES task_outbox(id), blob_ref TEXT REFERENCES attachment_blobs(ref))`,
	}); err != nil {
		t.Fatal(err)
	}

	if err := CleanupRetiredBridgeTables(db); err != nil {
		t.Fatalf("CleanupRetiredBridgeTables: %v", err)
	}
	for _, table := range retiredBridgeTables {
		var exists int
		if err := db.QueryRow(`SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name=?`, table).Scan(&exists); err != nil || exists != 0 {
			t.Fatalf("expected retired table %s dropped, exists=%d err=%v", table, exists, err)
		}
	}
	var bridgeSchema int
	if err := db.QueryRow(`SELECT COUNT(*) FROM schema_versions WHERE module='bridge'`).Scan(&bridgeSchema); err != nil || bridgeSchema != 0 {
		t.Fatalf("expected schema_versions bridge row removed, count=%d err=%v", bridgeSchema, err)
	}
	// Second run is a clean idempotent no-op.
	if err := CleanupRetiredBridgeTables(db); err != nil {
		t.Fatalf("second CleanupRetiredBridgeTables: %v", err)
	}

	// Case 2: Non-empty table is preserved (zero data loss).
	db2, err := Open(filepath.Join(t.TempDir(), "nonempty.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db2.Close()
	if err := Migrate(db2, "bridge", []string{
		`CREATE TABLE task_outbox (id TEXT PRIMARY KEY)`,
		`CREATE TABLE task_previews (id TEXT PRIMARY KEY)`,
		`INSERT INTO task_outbox(id) VALUES('keep-me')`,
	}); err != nil {
		t.Fatal(err)
	}
	if err := CleanupRetiredBridgeTables(db2); err != nil {
		t.Fatalf("CleanupRetiredBridgeTables(nonempty): %v", err)
	}
	var outboxRows, previewsExists, bridgeSchema2 int
	if err := db2.QueryRow(`SELECT COUNT(*) FROM task_outbox`).Scan(&outboxRows); err != nil || outboxRows != 1 {
		t.Fatalf("non-empty task_outbox must be preserved: rows=%d err=%v", outboxRows, err)
	}
	if err := db2.QueryRow(`SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name='task_previews'`).Scan(&previewsExists); err != nil || previewsExists != 0 {
		t.Fatalf("empty task_previews must be dropped: exists=%d err=%v", previewsExists, err)
	}
	if err := db2.QueryRow(`SELECT COUNT(*) FROM schema_versions WHERE module='bridge'`).Scan(&bridgeSchema2); err != nil || bridgeSchema2 != 1 {
		t.Fatalf("bridge schema_versions must stay while a table remains: count=%d err=%v", bridgeSchema2, err)
	}
}
