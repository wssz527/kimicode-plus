package storage

import (
	"context"
	"database/sql"
	"fmt"
	"log/slog"
	"net/url"
	"os"
	"path/filepath"
	"time"

	_ "modernc.org/sqlite"
)

func Open(path string) (*sql.DB, error) {
	absolute, err := filepath.Abs(path)
	if err != nil {
		return nil, err
	}
	path = absolute
	if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
		return nil, err
	}
	if info, err := os.Lstat(path); err == nil && info.Mode()&os.ModeSymlink != 0 {
		return nil, fmt.Errorf("database must not be a symbolic link")
	} else if err != nil && !os.IsNotExist(err) {
		return nil, err
	}
	f, err := os.OpenFile(path, os.O_CREATE|os.O_RDWR, 0600)
	if err != nil {
		return nil, err
	}
	if err = f.Chmod(0600); err != nil {
		f.Close()
		return nil, err
	}
	if err = f.Close(); err != nil {
		return nil, err
	}
	db, err := openSQLite(path, false)
	if err != nil {
		return nil, err
	}
	// The write connection pool still has no other user, so this is the one safe
	// moment to convert a pre-auto_vacuum database: the mode switch needs a full
	// VACUUM, and it is only worth its rewrite when a large free list has
	// actually accumulated. A failure here must not block startup; the file
	// keeps working and the next open tries again — and the cache store keeps a
	// bounded runtime path that can convert a legacy database while the core
	// runs, so a skip here is a delay, never a permanent miss. The context is
	// bounded because the updater supervisor only waits 30 seconds for a healthy
	// core: a huge free list or a lock contention must not eat that budget.
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if _, err := ReclaimSpace(ctx, db, ReclaimOptions{MinFreePages: DefaultMinFreePages, AllowFullVacuum: true}); err != nil {
		slog.Warn("database space reclaim skipped", "path", path, "error", err)
	}
	return db, nil
}

// OpenReadOnly opens an existing database for snapshot queries while the core
// continues to write through the WAL connection.
func OpenReadOnly(path string) (*sql.DB, error) {
	absolute, err := filepath.Abs(path)
	if err != nil {
		return nil, err
	}
	info, err := os.Lstat(absolute)
	if err != nil {
		return nil, err
	}
	if !info.Mode().IsRegular() {
		return nil, fmt.Errorf("database must be a regular file")
	}
	return openSQLite(absolute, true)
}

func openSQLite(path string, readOnly bool) (*sql.DB, error) {
	uriPath := filepath.ToSlash(path)
	if filepath.VolumeName(path) != "" {
		uriPath = "/" + uriPath
	}
	u := &url.URL{Scheme: "file", Path: uriPath}
	options := "?_pragma=busy_timeout(5000)&_pragma=foreign_keys(1)"
	if readOnly {
		options += "&mode=ro&_pragma=query_only(1)"
	} else {
		options += "&_pragma=journal_mode(WAL)&_pragma=auto_vacuum(INCREMENTAL)"
	}
	db, err := sql.Open("sqlite", u.String()+options)
	if err != nil {
		return nil, err
	}
	if !readOnly {
		db.SetMaxOpenConns(1)
	} else {
		db.SetMaxOpenConns(4)
	}
	if err = db.Ping(); err != nil {
		db.Close()
		return nil, err
	}
	return db, nil
}

// ReclaimSpace returns SQLite free pages to the operating system. Free pages
// pile up wherever rows are regularly deleted (cache_steps pruning, activity
// retention) and, without auto_vacuum, SQLite never gives them back: a database
// that once held 40 MiB of history keeps that size forever.
//
// A database created by this build already runs auto_vacuum=INCREMENTAL, so the
// maintenance is one incremental_vacuum statement. A database created before
// that pragma existed reports NONE; changing the mode requires a full VACUUM,
// which rewrites the file, so it only happens when a caller explicitly asks for
// a mode conversion and the free-list is actually large.
//
// The caller owns throttling: this function is synchronous I/O and must not run
// on a hot path.
func ReclaimSpace(ctx context.Context, db *sql.DB, opts ReclaimOptions) (ReclaimResult, error) {
	result := ReclaimResult{}
	if opts.MinFreePages <= 0 {
		opts.MinFreePages = DefaultMinFreePages
	}
	var mode, freePages int
	if err := db.QueryRowContext(ctx, `PRAGMA auto_vacuum`).Scan(&mode); err != nil {
		return result, err
	}
	if err := db.QueryRowContext(ctx, `PRAGMA freelist_count`).Scan(&freePages); err != nil {
		return result, err
	}
	result.AutoVacuum = mode
	result.FreePages = freePages
	if freePages < opts.MinFreePages {
		return result, nil
	}
	switch mode {
	case 2:
		if _, err := db.ExecContext(ctx, `PRAGMA incremental_vacuum`); err != nil {
			return result, err
		}
	case 0:
		if !opts.AllowFullVacuum {
			return result, nil
		}
		// The mode pragma only affects a database file rewritten afterwards: set
		// it first, then VACUUM rebuilds the file under the new mode in one pass.
		// VACUUM cannot run inside a transaction, so it goes through its own
		// connection-level statement with everything else idle.
		if _, err := db.ExecContext(ctx, `PRAGMA auto_vacuum = INCREMENTAL`); err != nil {
			return result, err
		}
		if _, err := db.ExecContext(ctx, `VACUUM`); err != nil {
			return result, err
		}
	default:
		return result, nil
	}
	if err := db.QueryRowContext(ctx, `PRAGMA freelist_count`).Scan(&result.FreePagesAfter); err != nil {
		return result, err
	}
	result.Vacuumed = true
	return result, nil
}

// DefaultMinFreePages is the free-list size worth acting on, roughly 8 MiB at
// SQLite's default 4 KiB page size.
const DefaultMinFreePages = 2048

type ReclaimOptions struct {
	// MinFreePages is the free-list threshold below which nothing happens.
	MinFreePages int
	// AllowFullVacuum permits the VACUUM rewrite a pre-auto_vacuum database
	// needs to switch modes. Callers on a latency-sensitive path leave it off.
	AllowFullVacuum bool
}

type ReclaimResult struct {
	AutoVacuum     int
	FreePages      int
	FreePagesAfter int
	Vacuumed       bool
}

func Transaction(ctx context.Context, db *sql.DB, fn func(*sql.Tx) error) error {
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if err = fn(tx); err != nil {
		return err
	}
	return tx.Commit()
}

func Migrate(db *sql.DB, module string, migrations []string) error {
	return Transaction(context.Background(), db, func(tx *sql.Tx) error {
		if _, err := tx.Exec(`CREATE TABLE IF NOT EXISTS schema_versions (module TEXT PRIMARY KEY, version INTEGER NOT NULL)`); err != nil {
			return err
		}
		var version int
		err := tx.QueryRow(`SELECT version FROM schema_versions WHERE module=?`, module).Scan(&version)
		if err != nil && err != sql.ErrNoRows {
			return err
		}
		if version > len(migrations) {
			return fmt.Errorf("database module %s is newer than this application", module)
		}
		for i := version; i < len(migrations); i++ {
			if _, err := tx.Exec(migrations[i]); err != nil {
				return fmt.Errorf("migration %s/%d: %w", module, i+1, err)
			}
		}
		_, err = tx.Exec(`INSERT INTO schema_versions(module,version) VALUES(?,?) ON CONFLICT(module) DO UPDATE SET version=excluded.version`, module, len(migrations))
		return err
	})
}
