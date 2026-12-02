package storage

import (
	"context"
	"database/sql"
	"os"
	"path/filepath"
	"testing"

	_ "modernc.org/sqlite"
)

// openLegacyDB creates a database the way releases before auto_vacuum did: no
// mode pragma at all, so SQLite writes a file that reports auto_vacuum=NONE and
// never returns free pages on its own.
func openLegacyDB(t *testing.T, path string) *sql.DB {
	t.Helper()
	db, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	db.SetMaxOpenConns(1)
	if _, err := db.Exec(`CREATE TABLE cache_steps(session_id TEXT, payload TEXT)`); err != nil {
		t.Fatal(err)
	}
	return db
}

// fillSteps writes enough rows that deleting most of them leaves a free list
// well past the reclaim threshold.
func fillSteps(t *testing.T, db *sql.DB, sessions, rowsPerSession int) {
	t.Helper()
	tx, err := db.Begin()
	if err != nil {
		t.Fatal(err)
	}
	statement, err := tx.Prepare(`INSERT INTO cache_steps VALUES(?, ?)`)
	if err != nil {
		t.Fatal(err)
	}
	payload := make([]byte, 2048)
	for i := range payload {
		payload[i] = 'x'
	}
	for session := 0; session < sessions; session++ {
		for row := 0; row < rowsPerSession; row++ {
			if _, err := statement.Exec(string(rune('a'+session%26))+string(rune('0'+row%10)), string(payload)); err != nil {
				t.Fatal(err)
			}
		}
	}
	if err := tx.Commit(); err != nil {
		t.Fatal(err)
	}
}

func fileSize(t *testing.T, path string) int64 {
	t.Helper()
	info, err := os.Stat(path)
	if err != nil {
		t.Fatal(err)
	}
	return info.Size()
}

func pragmaInt(t *testing.T, db *sql.DB, pragma string) int {
	t.Helper()
	var value int
	if err := db.QueryRow(pragma).Scan(&value); err != nil {
		t.Fatal(err)
	}
	return value
}

// TestReclaimSpaceConvertsLegacyDatabaseAndShrinksIt reproduces the reported
// bloat: an old auto_vacuum=NONE database accumulates tens of MiB of free pages
// after cache_steps pruning, and nothing ever returned them. The maintenance
// converts the mode, hands the pages to the OS, and leaves the surviving rows
// readable.
func TestReclaimSpaceConvertsLegacyDatabaseAndShrinksIt(t *testing.T) {
	path := filepath.Join(t.TempDir(), "legacy.db")
	db := openLegacyDB(t, path)
	fillSteps(t, db, 8, 3000)

	if got := pragmaInt(t, db, `PRAGMA auto_vacuum`); got != 0 {
		t.Fatalf("legacy database reports auto_vacuum=%d, want 0 (NONE)", got)
	}
	if _, err := db.Exec(`DELETE FROM cache_steps WHERE rowid % 10 != 0`); err != nil {
		t.Fatal(err)
	}
	free := pragmaInt(t, db, `PRAGMA freelist_count`)
	if free < 2048 {
		t.Fatalf("test setup produced only %d free pages, want past the reclaim threshold", free)
	}
	before := fileSize(t, path)

	result, err := ReclaimSpace(context.Background(), db, ReclaimOptions{AllowFullVacuum: true})
	if err != nil {
		t.Fatal(err)
	}
	if !result.Vacuumed {
		t.Fatalf("reclaim did not run: %+v", result)
	}
	if got := pragmaInt(t, db, `PRAGMA auto_vacuum`); got != 2 {
		t.Fatalf("auto_vacuum=%d after reclaim, want 2 (INCREMENTAL)", got)
	}
	after := pragmaInt(t, db, `PRAGMA freelist_count`)
	if after > free/10 {
		t.Fatalf("freelist went from %d to %d, want a collapse", free, after)
	}
	shrunk := fileSize(t, path)
	if shrunk >= before {
		t.Fatalf("file stayed at %d bytes (was %d), want a visible shrink", shrunk, before)
	}
	var total int
	if err := db.QueryRow(`SELECT count(*) FROM cache_steps`).Scan(&total); err != nil {
		t.Fatal(err)
	}
	if total != 8*300 {
		t.Fatalf("reclaim damaged the surviving rows: %d remain, want %d", total, 8*300)
	}
}

// TestReclaimSpaceIncrementalModeReusesTheFile covers the databases this build
// creates: INCREMENTAL mode needs no rewrite, so the maintenance is a plain
// incremental_vacuum and the mode never changes.
func TestReclaimSpaceIncrementalModeReusesTheFile(t *testing.T) {
	path := filepath.Join(t.TempDir(), "modern.db")
	db, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if err := Migrate(db, "reclaim_probe", []string{`CREATE TABLE cache_steps(session_id TEXT, payload TEXT)`}); err != nil {
		t.Fatal(err)
	}
	fillSteps(t, db, 4, 3000)
	if _, err := db.Exec(`DELETE FROM cache_steps WHERE rowid % 10 != 0`); err != nil {
		t.Fatal(err)
	}
	result, err := ReclaimSpace(context.Background(), db, ReclaimOptions{})
	if err != nil {
		t.Fatal(err)
	}
	if !result.Vacuumed || result.FreePagesAfter > result.FreePages/10 {
		t.Fatalf("incremental reclaim left %+v", result)
	}
	if got := pragmaInt(t, db, `PRAGMA auto_vacuum`); got != 2 {
		t.Fatalf("auto_vacuum=%d after reclaim, want 2", got)
	}
}

// TestOpenConvertsLegacyDatabaseWithLargeFreeList pins the startup maintenance:
// opening a database that accumulated pages under the old NONE mode converts it
// to INCREMENTAL and hands the pages back, without any explicit caller action.
func TestOpenConvertsLegacyDatabaseWithLargeFreeList(t *testing.T) {
	path := filepath.Join(t.TempDir(), "legacy-bloat.db")
	legacy := openLegacyDB(t, path)
	fillSteps(t, legacy, 8, 3000)
	if _, err := legacy.Exec(`DELETE FROM cache_steps WHERE rowid % 10 != 0`); err != nil {
		t.Fatal(err)
	}
	free := pragmaInt(t, legacy, `PRAGMA freelist_count`)
	if free < 2048 {
		t.Fatalf("test setup produced only %d free pages", free)
	}
	sizeBefore := fileSize(t, path)
	legacy.Close()

	db, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if got := pragmaInt(t, db, `PRAGMA auto_vacuum`); got != 2 {
		t.Fatalf("open left auto_vacuum=%d, want 2 (INCREMENTAL)", got)
	}
	if after := pragmaInt(t, db, `PRAGMA freelist_count`); after > free/10 {
		t.Fatalf("open left %d free pages (was %d), want them reclaimed", after, free)
	}
	if fileSize(t, path) >= sizeBefore {
		t.Fatalf("file stayed at %d bytes (was %d), want a visible shrink", fileSize(t, path), sizeBefore)
	}
	var total int
	if err := db.QueryRow(`SELECT count(*) FROM cache_steps`).Scan(&total); err != nil {
		t.Fatal(err)
	}
	if total != 8*300 {
		t.Fatalf("conversion damaged the data: %d rows, want %d", total, 8*300)
	}
}

// TestOpenLeavesSmallFreeListAlone keeps the startup cost bounded: a legacy
// database whose free list is under the threshold is neither converted nor
// rewritten during open.
func TestOpenLeavesSmallFreeListAlone(t *testing.T) {
	path := filepath.Join(t.TempDir(), "legacy-small.db")
	legacy := openLegacyDB(t, path)
	fillSteps(t, legacy, 1, 10)
	legacy.Close()

	db, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if got := pragmaInt(t, db, `PRAGMA auto_vacuum`); got != 0 {
		t.Fatalf("small database was converted at open: auto_vacuum=%d, want 0", got)
	}
}

// TestOpenReclaimIsBounded pins the startup budget: the conversion a legacy
// database needs at open runs under a context with a deadline, so a pathological
// file or lock contention fails the reclaim instead of holding open — and with
// it the updater supervisor's health window — indefinitely.
func TestOpenReclaimIsBounded(t *testing.T) {
	path := filepath.Join(t.TempDir(), "legacy-bounded.db")
	legacy := openLegacyDB(t, path)
	fillSteps(t, legacy, 2, 2000)
	if _, err := legacy.Exec(`DELETE FROM cache_steps WHERE rowid % 10 != 0`); err != nil {
		t.Fatal(err)
	}
	if pragmaInt(t, legacy, `PRAGMA freelist_count`) < 2048 {
		t.Fatal("test setup did not cross the reclaim threshold")
	}
	legacy.Close()

	db, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	// With a generous timeout the open-time pass completes the conversion it
	// would have attempted before the bound existed.
	if got := pragmaInt(t, db, `PRAGMA auto_vacuum`); got != 2 {
		t.Fatalf("bounded open-time reclaim left auto_vacuum=%d, want 2", got)
	}

	// A context that is already dead makes ReclaimSpace fail fast rather than
	// rewrite the file — the property the bound guarantees when the deadline is
	// 5 seconds and the database is huge.
	blocked := openLegacyDB(t, filepath.Join(t.TempDir(), "legacy-deadline.db"))
	fillSteps(t, blocked, 2, 2000)
	if _, err := blocked.Exec(`DELETE FROM cache_steps WHERE rowid % 10 != 0`); err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if _, err := ReclaimSpace(ctx, blocked, ReclaimOptions{AllowFullVacuum: true}); err == nil {
		t.Fatal("a dead context did not stop the reclaim")
	}
}

// TestReclaimSpaceSkipsSmallFreeLists proves the threshold gate: a database
// whose free list is under MinFreePages is left alone, so a maintenance pass
// never rewrites a file for a few kilobytes.
func TestReclaimSpaceSkipsSmallFreeLists(t *testing.T) {
	path := filepath.Join(t.TempDir(), "small.db")
	db := openLegacyDB(t, path)
	fillSteps(t, db, 1, 10)
	result, err := ReclaimSpace(context.Background(), db, ReclaimOptions{AllowFullVacuum: true})
	if err != nil {
		t.Fatal(err)
	}
	if result.Vacuumed || result.FreePagesAfter != 0 {
		t.Fatalf("reclaim ran on a small free list: %+v", result)
	}
}

// TestReclaimSpaceRefusesFullVacuumUnlessAllowed pins the safety gate: without
// AllowFullVacuum a legacy NONE-mode database is only reported, never rewritten,
// because the caller decides when a file rewrite is acceptable.
func TestReclaimSpaceRefusesFullVacuumUnlessAllowed(t *testing.T) {
	path := filepath.Join(t.TempDir(), "guarded.db")
	db := openLegacyDB(t, path)
	fillSteps(t, db, 4, 3000)
	if _, err := db.Exec(`DELETE FROM cache_steps WHERE rowid % 10 != 0`); err != nil {
		t.Fatal(err)
	}
	free := pragmaInt(t, db, `PRAGMA freelist_count`)
	if free < 2048 {
		t.Fatalf("test setup produced only %d free pages", free)
	}
	result, err := ReclaimSpace(context.Background(), db, ReclaimOptions{})
	if err != nil {
		t.Fatal(err)
	}
	if result.Vacuumed {
		t.Fatalf("reclaim rewrote a legacy database without permission: %+v", result)
	}
	if got := pragmaInt(t, db, `PRAGMA freelist_count`); got != free {
		t.Fatalf("freelist changed from %d to %d without a vacuum", free, got)
	}
}
