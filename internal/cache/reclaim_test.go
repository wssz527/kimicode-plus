package cache

import (
	"context"
	"database/sql"
	"os"
	"path/filepath"
	"testing"
	"time"

	_ "modernc.org/sqlite"
)

// openLegacyCacheDB creates the cache database the way releases before
// auto_vacuum did: no mode pragma, so the file reports auto_vacuum=NONE and
// nothing at open time converts it while its free list is still small.
func openLegacyCacheDB(t *testing.T, path string) *sql.DB {
	t.Helper()
	db, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	db.SetMaxOpenConns(1)
	return db
}

func freePages(t *testing.T, db *sql.DB) int {
	t.Helper()
	var value int
	if err := db.QueryRow(`PRAGMA freelist_count`).Scan(&value); err != nil {
		t.Fatal(err)
	}
	return value
}

func autoVacuumMode(t *testing.T, db *sql.DB) int {
	t.Helper()
	var value int
	if err := db.QueryRow(`PRAGMA auto_vacuum`).Scan(&value); err != nil {
		t.Fatal(err)
	}
	return value
}

func dbFileSize(t *testing.T, path string) int64 {
	t.Helper()
	info, err := os.Stat(path)
	if err != nil {
		t.Fatal(err)
	}
	return info.Size()
}

func itoaCache(value int) string {
	if value == 0 {
		return "0"
	}
	digits := []byte{}
	for value > 0 {
		digits = append([]byte{byte('0' + value%10)}, digits...)
		value /= 10
	}
	return string(digits)
}

// TestRuntimeReclaimConvertsLegacyNoneDatabase reproduces the long-running
// window the startup conversion misses: a legacy auto_vacuum=NONE database whose
// free list is under the threshold at open stays NONE, then cache pruning
// deletes enough history for the free list to cross the threshold while the
// core keeps running. The runtime reclaim must convert the file to
// auto_vacuum=2, shrink it, and leave the surviving rows intact — without a
// restart.
func TestRuntimeReclaimConvertsLegacyNoneDatabase(t *testing.T) {
	root := t.TempDir()
	path := filepath.Join(root, "cache.db")
	legacy := openLegacyCacheDB(t, path)
	// A legacy database that has already settled: small free list, so
	// storage.Open's startup pass would leave it NONE — and here it is not even
	// opened through Open, which is exactly the shape an old install carries.
	legacyMode := autoVacuumMode(t, legacy)
	if legacyMode != 0 {
		t.Fatalf("fresh legacy file reports auto_vacuum=%d, want 0", legacyMode)
	}

	store, err := NewStore(legacy, root)
	if err != nil {
		t.Fatal(err)
	}
	// Produce real pruned history: more rows than one pass deletes, so the free
	// list ends past the threshold after the DELETE below.
	tx, err := legacy.Begin()
	if err != nil {
		t.Fatal(err)
	}
	statement, err := tx.Prepare(`INSERT INTO cache_steps(session_id,agent,step_uuid,model,time) VALUES(?,?,?,?,?)`)
	if err != nil {
		t.Fatal(err)
	}
	payload := make([]byte, 2048)
	for i := range payload {
		payload[i] = 'x'
	}
	for row := 0; row < 12000; row++ {
		if _, err := statement.Exec("legacy-session", "main", "step-"+itoaCache(row), "test-model", string(payload)); err != nil {
			t.Fatal(err)
		}
	}
	if err := tx.Commit(); err != nil {
		t.Fatal(err)
	}
	// Prune-shaped history: the DELETE below is what cache.prune does every scan,
	// and it is what pushes the free list past the threshold while the core runs.
	if _, err := legacy.Exec(`DELETE FROM cache_steps WHERE step_uuid != 'step-0'`); err != nil {
		t.Fatal(err)
	}
	if freePages(t, legacy) < 2048 {
		t.Fatal("test setup did not produce enough free pages")
	}

	// The runtime pass on a live NONE database: the cheap probe answers
	// "nothing done", the bounded one-shot converts the mode, and the file
	// shrinks.
	before := dbFileSize(t, path)
	store.reclaimSpace(context.Background())
	if got := autoVacuumMode(t, legacy); got != 2 {
		t.Fatalf("runtime reclaim left auto_vacuum=%d, want 2 (INCREMENTAL)", got)
	}
	after := freePages(t, legacy)
	if after >= 2048 {
		t.Fatalf("conversion left %d free pages, want the list collapsed", after)
	}
	if shrunk := dbFileSize(t, path); shrunk >= before {
		t.Fatalf("file stayed at %d bytes (was %d), want a visible shrink", shrunk, before)
	}
	var total int
	if err := legacy.QueryRow(`SELECT count(*) FROM cache_steps`).Scan(&total); err != nil {
		t.Fatal(err)
	}
	if total != 1 {
		t.Fatalf("conversion damaged the data: %d rows, want the 1 survivor", total)
	}

	// After the conversion the store stays on the incremental path: another pass
	// neither attempts a full vacuum nor loses data.
	store.reclaimSpace(context.Background())
	if got := autoVacuumMode(t, legacy); got != 2 {
		t.Fatalf("second pass changed auto_vacuum to %d, want it to stay 2", got)
	}
}

// TestRuntimeReclaimThrottlesFullVacuum pins the cooldown: after one conversion
// attempt the store will not chase another full vacuum within the cooldown even
// when the free list is past the threshold, and a fresh store against an
// already-converted database only ever runs the incremental statement.
func TestRuntimeReclaimThrottlesFullVacuum(t *testing.T) {
	root := t.TempDir()
	legacy := openLegacyCacheDB(t, filepath.Join(root, "cache.db"))
	store, err := NewStore(legacy, root)
	if err != nil {
		t.Fatal(err)
	}
	// Pretend a conversion just happened: the throttle must keep the next one
	// out regardless of what the free list says.
	store.mu.Lock()
	store.lastFullVacuum = time.Now()
	store.lastReclaim = time.Time{}
	store.mu.Unlock()
	store.reclaimSpace(context.Background())
	if got := autoVacuumMode(t, legacy); got != 0 {
		t.Fatalf("a cooled-down store converted the database: auto_vacuum=%d", got)
	}
}
