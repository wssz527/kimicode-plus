package storage

import (
	"context"
	"database/sql"
	"fmt"
)

// retiredBridgeTables lists the SQLite tables owned by the removed
// internal/bridge package in foreign-key-safe child-before-parent order.
var retiredBridgeTables = []string{
	"task_attachment_refs",
	"task_chain_slots",
	"task_previews",
	"task_outbox",
	"attachment_blobs",
}

// CleanupRetiredBridgeTables drops the retired task-bridge tables once per
// database when they are empty, and removes the stale 'bridge' entry from
// schema_versions once all five tables are gone. Any table that still contains
// rows is left untouched so no historical data is ever lost.
func CleanupRetiredBridgeTables(db *sql.DB) error {
	return Transaction(context.Background(), db, func(tx *sql.Tx) error {
		if _, err := tx.Exec(`CREATE TABLE IF NOT EXISTS schema_versions (module TEXT PRIMARY KEY, version INTEGER NOT NULL)`); err != nil {
			return err
		}
		var version int
		err := tx.QueryRow(`SELECT version FROM schema_versions WHERE module='bridge_cleanup'`).Scan(&version)
		if err != nil && err != sql.ErrNoRows {
			return err
		}
		if version >= 1 {
			return nil
		}
		remaining := 0
		for _, table := range retiredBridgeTables {
			var exists int
			if err := tx.QueryRow(`SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name=?`, table).Scan(&exists); err != nil {
				return err
			}
			if exists == 0 {
				continue
			}
			var count int
			if err := tx.QueryRow(`SELECT COUNT(*) FROM ` + table).Scan(&count); err != nil {
				return fmt.Errorf("count retired table %s: %w", table, err)
			}
			if count > 0 {
				remaining++
				continue
			}
			if _, err := tx.Exec(`DROP TABLE ` + table); err != nil {
				return fmt.Errorf("drop retired table %s: %w", table, err)
			}
		}
		if remaining == 0 {
			if _, err := tx.Exec(`DELETE FROM schema_versions WHERE module='bridge'`); err != nil {
				return err
			}
		}
		_, err = tx.Exec(`INSERT INTO schema_versions(module,version) VALUES('bridge_cleanup',1) ON CONFLICT(module) DO UPDATE SET version=excluded.version`)
		return err
	})
}
