package plugins

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"reflect"
	"strings"
	"time"

	"enhancedkimi/internal/storage"
)

var migrations = []string{
	// Migration 1 on a fresh database. An installation upgraded from an earlier
	// release already has this module at version 1 because that release created
	// `plugin_states` there, so the table is created only when it is missing and
	// the legacy row shape is carried forward by migration 2.
	`CREATE TABLE IF NOT EXISTS plugin_installs (
		id TEXT PRIMARY KEY,
		name TEXT NOT NULL,
		version TEXT NOT NULL,
		manifest BLOB NOT NULL,
		capabilities TEXT NOT NULL,
		source TEXT NOT NULL,
		desired INTEGER NOT NULL DEFAULT 0,
		state TEXT NOT NULL DEFAULT 'DISABLED',
		error TEXT NOT NULL DEFAULT '',
		tombstone INTEGER NOT NULL DEFAULT 0,
		installed_at TEXT NOT NULL,
		updated_at TEXT NOT NULL
	)`,
	`CREATE TABLE IF NOT EXISTS plugin_storage (
		plugin_id TEXT NOT NULL,
		key TEXT NOT NULL,
		value BLOB NOT NULL,
		updated_at TEXT NOT NULL,
		PRIMARY KEY(plugin_id, key)
	)`,
	`CREATE TABLE IF NOT EXISTS plugin_activity (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		plugin_id TEXT NOT NULL,
		kind TEXT NOT NULL,
		detail TEXT NOT NULL,
		at TEXT NOT NULL
	)`,
	`CREATE INDEX IF NOT EXISTS plugin_activity_recent ON plugin_activity(plugin_id, id DESC)`,
	// `desired` is the user's enabled intent, separate from `state`, which also
	// reports why a plugin is not running. A restart keeps the intent so the next
	// renderer can adopt the plugin; it never implies a running resource.
	//
	// This step must be able to run against a database created by the previous
	// release, where migration 1 created `plugin_states` instead. Such a database
	// records this module at version 1, so only this statement runs; it creates
	// `plugin_installs` when absent and adds the column when the earlier release
	// of this branch already created the table without it.
	`CREATE TABLE IF NOT EXISTS plugin_installs (
		id TEXT PRIMARY KEY,
		name TEXT NOT NULL,
		version TEXT NOT NULL,
		manifest BLOB NOT NULL,
		capabilities TEXT NOT NULL,
		source TEXT NOT NULL,
		desired INTEGER NOT NULL DEFAULT 0,
		state TEXT NOT NULL DEFAULT 'DISABLED',
		error TEXT NOT NULL DEFAULT '',
		tombstone INTEGER NOT NULL DEFAULT 0,
		installed_at TEXT NOT NULL,
		updated_at TEXT NOT NULL
	)`,
	`ALTER TABLE plugin_installs ADD COLUMN install_digest TEXT NOT NULL DEFAULT ''`,
	`ALTER TABLE plugin_installs ADD COLUMN official_manifest BLOB NOT NULL DEFAULT ''`,
	`CREATE INDEX IF NOT EXISTS plugin_activity_retention ON plugin_activity(at)`,
	`CREATE INDEX IF NOT EXISTS plugin_activity_network_recent ON plugin_activity(plugin_id, detail, at) WHERE kind='NETWORK'`,
	`UPDATE plugin_storage
		SET plugin_id = 'local/' || plugin_id
		WHERE plugin_id IN (SELECT id FROM plugin_installs WHERE source = 'LOCAL')
		  AND NOT EXISTS (
			SELECT 1 FROM plugin_storage existing
			WHERE existing.plugin_id = 'local/' || plugin_storage.plugin_id AND existing.key = plugin_storage.key
		  )`,
	`ALTER TABLE plugin_storage ADD COLUMN verified_source TEXT NOT NULL DEFAULT ''`,
	`CREATE TABLE IF NOT EXISTS plugin_notifier_dedupe (
		plugin_scope TEXT NOT NULL,
		channel_id TEXT NOT NULL,
		dedupe_key TEXT NOT NULL,
		status TEXT NOT NULL,
		updated_at TEXT NOT NULL,
		PRIMARY KEY(plugin_scope, channel_id, dedupe_key)
	)`,
}

// record is the persisted half of an install. The manifest is stored verbatim so
// a later scan can tell "the files changed" from "the store is stale", and the
// granted capabilities are stored separately from the declared ones: a user may
// confirm fewer capabilities than the manifest asks for, and only the granted
// list is ever consulted for authorization.
type record struct {
	id               string
	name             string
	version          string
	manifest         []byte
	capabilities     []string
	source           string
	installDigest    string
	officialManifest []byte
	desired          bool
	state            string
	err              string
	tombstone        bool
	installedAt      time.Time
	updatedAt        time.Time
}

func migrate(db *sql.DB) error {
	if err := storage.Migrate(db, "plugins", migrations); err != nil {
		return fmt.Errorf("plugins migrations: %w", err)
	}
	return nil
}

func loadRecords(ctx context.Context, db *sql.DB) ([]record, error) {
	rows, err := db.QueryContext(ctx, `SELECT id,name,version,manifest,capabilities,source,install_digest,official_manifest,desired,state,error,tombstone,installed_at,updated_at FROM plugin_installs ORDER BY id`)
	if err != nil {
		return nil, fmt.Errorf("load plugin installs: %w", err)
	}
	defer rows.Close()
	var out []record
	for rows.Next() {
		var item record
		var capabilities string
		var desired, tombstone int
		var installed, updated string
		if err := rows.Scan(&item.id, &item.name, &item.version, &item.manifest, &capabilities, &item.source, &item.installDigest, &item.officialManifest, &desired, &item.state, &item.err, &tombstone, &installed, &updated); err != nil {
			return nil, fmt.Errorf("scan plugin install: %w", err)
		}
		item.desired = desired == 1
		item.tombstone = tombstone == 1
		if err := json.Unmarshal([]byte(capabilities), &item.capabilities); err != nil {
			return nil, fmt.Errorf("plugin %s capability list is unreadable", item.id)
		}
		item.installedAt, _ = storage.ParseSortableTime(installed)
		item.updatedAt, _ = storage.ParseSortableTime(updated)
		out = append(out, item)
	}
	return out, rows.Err()
}

func saveRecord(ctx context.Context, db *sql.DB, item record) error {
	capabilities, err := json.Marshal(item.capabilities)
	if err != nil {
		return err
	}
	desired, tombstone := 0, 0
	if item.desired {
		desired = 1
	}
	if item.tombstone {
		tombstone = 1
	}
	officialManifest := item.officialManifest
	if officialManifest == nil {
		officialManifest = []byte{}
	}
	_, err = db.ExecContext(ctx, `INSERT INTO plugin_installs(id,name,version,manifest,capabilities,source,install_digest,official_manifest,desired,state,error,tombstone,installed_at,updated_at)
		VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)
		ON CONFLICT(id) DO UPDATE SET name=excluded.name,version=excluded.version,manifest=excluded.manifest,capabilities=excluded.capabilities,
			source=excluded.source,install_digest=excluded.install_digest,official_manifest=excluded.official_manifest,desired=excluded.desired,state=excluded.state,error=excluded.error,tombstone=excluded.tombstone,
			installed_at=excluded.installed_at,updated_at=excluded.updated_at`,
		item.id, item.name, item.version, item.manifest, string(capabilities), item.source, item.installDigest, officialManifest, desired, item.state, item.err, tombstone,
		storage.SortableTime(item.installedAt), storage.SortableTime(item.updatedAt))
	if err != nil {
		return fmt.Errorf("save plugin install: %w", err)
	}
	return nil
}

func updateOfficialManifestIfUnchanged(ctx context.Context, db *sql.DB, id, version, source string, officialManifest []byte) (bool, error) {
	if officialManifest == nil {
		officialManifest = []byte{}
	}
	res, err := db.ExecContext(ctx, `UPDATE plugin_installs SET official_manifest=? WHERE id=? AND version=? AND source=? AND tombstone=0`,
		officialManifest, id, version, source)
	if err != nil {
		return false, fmt.Errorf("update plugin official manifest: %w", err)
	}
	rows, err := res.RowsAffected()
	if err != nil {
		return false, nil
	}
	return rows > 0, nil
}

func saveRecordTx(ctx context.Context, tx *sql.Tx, item record) error {
	capabilities, err := json.Marshal(item.capabilities)
	if err != nil {
		return err
	}
	desired, tombstone := 0, 0
	if item.desired {
		desired = 1
	}
	if item.tombstone {
		tombstone = 1
	}
	officialManifest := item.officialManifest
	if officialManifest == nil {
		officialManifest = []byte{}
	}
	_, err = tx.ExecContext(ctx, `INSERT INTO plugin_installs(id,name,version,manifest,capabilities,source,install_digest,official_manifest,desired,state,error,tombstone,installed_at,updated_at)
		VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)
		ON CONFLICT(id) DO UPDATE SET name=excluded.name,version=excluded.version,manifest=excluded.manifest,capabilities=excluded.capabilities,
			source=excluded.source,install_digest=excluded.install_digest,official_manifest=excluded.official_manifest,desired=excluded.desired,state=excluded.state,error=excluded.error,tombstone=excluded.tombstone,
			installed_at=excluded.installed_at,updated_at=excluded.updated_at`,
		item.id, item.name, item.version, item.manifest, string(capabilities), item.source, item.installDigest, officialManifest, desired, item.state, item.err, tombstone,
		storage.SortableTime(item.installedAt), storage.SortableTime(item.updatedAt))
	if err != nil {
		return fmt.Errorf("save plugin install: %w", err)
	}
	return nil
}

func deleteRecord(ctx context.Context, db *sql.DB, id string) error {
	_, err := db.ExecContext(ctx, `DELETE FROM plugin_installs WHERE id=?`, id)
	return err
}

func deleteRecordTx(ctx context.Context, tx *sql.Tx, id string) error {
	_, err := tx.ExecContext(ctx, `DELETE FROM plugin_installs WHERE id=?`, id)
	if err != nil {
		return fmt.Errorf("delete plugin install: %w", err)
	}
	return nil
}

func storageClearTx(ctx context.Context, tx *sql.Tx, pluginID string) error {
	_, err := tx.ExecContext(ctx, `DELETE FROM plugin_storage WHERE plugin_id=?`, pluginID)
	if err != nil {
		return fmt.Errorf("clear plugin storage: %w", err)
	}
	if _, err := tx.ExecContext(ctx, `DELETE FROM plugin_notifier_dedupe WHERE plugin_scope=?`, pluginID); err != nil {
		return fmt.Errorf("clear notifier dedupe: %w", err)
	}
	return nil
}

const (
	notifierDedupeInFlightTTL = 2 * time.Minute
	notifierDedupeSentTTL     = 7 * 24 * time.Hour
)

// notifierDedupeState is the tri-state result of claiming a dedupe key:
// claimed means this caller owns the send, alreadySent means a confirmed
// delivery exists, inFlight means another request is sending right now.
type notifierDedupeState int

const (
	notifierDedupeClaimed notifierDedupeState = iota
	notifierDedupeAlreadySent
	notifierDedupeInFlight
)

func claimNotifierDedupe(ctx context.Context, db *sql.DB, scope, channelID, dedupeKey string, now time.Time) (notifierDedupeState, error) {
	var state notifierDedupeState
	err := storage.Transaction(ctx, db, func(tx *sql.Tx) error {
		if _, err := tx.ExecContext(ctx, `DELETE FROM plugin_notifier_dedupe WHERE status='in_flight' AND updated_at < ?`,
			storage.SortableTime(now.Add(-notifierDedupeInFlightTTL))); err != nil {
			return err
		}
		if _, err := tx.ExecContext(ctx, `DELETE FROM plugin_notifier_dedupe WHERE status='sent' AND updated_at < ?`,
			storage.SortableTime(now.Add(-notifierDedupeSentTTL))); err != nil {
			return err
		}
		var existing string
		switch err := tx.QueryRowContext(ctx, `SELECT status FROM plugin_notifier_dedupe WHERE plugin_scope=? AND channel_id=? AND dedupe_key=?`,
			scope, channelID, dedupeKey).Scan(&existing); {
		case err == nil:
			if existing == "sent" {
				state = notifierDedupeAlreadySent
			} else {
				state = notifierDedupeInFlight
			}
			return nil
		case errors.Is(err, sql.ErrNoRows):
			res, err := tx.ExecContext(ctx, `INSERT INTO plugin_notifier_dedupe(plugin_scope, channel_id, dedupe_key, status, updated_at)
				VALUES(?, ?, ?, 'in_flight', ?)`, scope, channelID, dedupeKey, storage.SortableTime(now))
			if err != nil {
				return err
			}
			affected, err := res.RowsAffected()
			if err != nil {
				return err
			}
			if affected == 1 {
				state = notifierDedupeClaimed
			} else {
				// Lost an insert race inside the same transaction window.
				state = notifierDedupeInFlight
			}
			return nil
		default:
			return err
		}
	})
	return state, err
}

func markNotifierDedupeSent(ctx context.Context, db *sql.DB, scope, channelID, dedupeKey string, now time.Time) error {
	_, err := db.ExecContext(ctx, `UPDATE plugin_notifier_dedupe SET status='sent', updated_at=? WHERE plugin_scope=? AND channel_id=? AND dedupe_key=?`,
		storage.SortableTime(now), scope, channelID, dedupeKey)
	return err
}

func releaseNotifierDedupe(ctx context.Context, db *sql.DB, scope, channelID, dedupeKey string) error {
	_, err := db.ExecContext(ctx, `DELETE FROM plugin_notifier_dedupe WHERE plugin_scope=? AND channel_id=? AND dedupe_key=? AND status='in_flight'`,
		scope, channelID, dedupeKey)
	return err
}

func clearNotifierChannelDedupe(ctx context.Context, db *sql.DB, scope, channelID string) error {
	_, err := db.ExecContext(ctx, `DELETE FROM plugin_notifier_dedupe WHERE plugin_scope=? AND channel_id=?`, scope, channelID)
	return err
}

func setState(ctx context.Context, db *sql.DB, id, state string, desired bool, message string, now time.Time) error {
	flag := 0
	if desired {
		flag = 1
	}
	_, err := db.ExecContext(ctx, `UPDATE plugin_installs SET state=?,desired=?,error=?,updated_at=? WHERE id=? AND tombstone=0`,
		state, flag, message, storage.SortableTime(now), id)
	return err
}

func storageGet(ctx context.Context, db *sql.DB, pluginID, key string) ([]byte, bool, error) {
	value, _, ok, err := storageGetWithSource(ctx, db, pluginID, key)
	return value, ok, err
}

func storageGetWithSource(ctx context.Context, db *sql.DB, pluginID, key string) ([]byte, string, bool, error) {
	var value []byte
	var verifiedSource string
	err := db.QueryRowContext(ctx, `SELECT value, verified_source FROM plugin_storage WHERE plugin_id=? AND key=?`, pluginID, key).Scan(&value, &verifiedSource)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, "", false, nil
	}
	if err != nil {
		return nil, "", false, err
	}
	return value, verifiedSource, true, nil
}

func storageSet(ctx context.Context, db *sql.DB, pluginID, key string, value []byte, now time.Time) error {
	return storageSetWithSource(ctx, db, pluginID, key, value, "", now)
}

func storageSetWithSource(ctx context.Context, db *sql.DB, pluginID, key string, value []byte, verifiedSource string, now time.Time) error {
	_, err := db.ExecContext(ctx, `INSERT INTO plugin_storage(plugin_id,key,value,verified_source,updated_at) VALUES(?,?,?,?,?)
		ON CONFLICT(plugin_id,key) DO UPDATE SET value=excluded.value,verified_source=excluded.verified_source,updated_at=excluded.updated_at`,
		pluginID, key, value, verifiedSource, storage.SortableTime(now))
	return err
}

func storageDelete(ctx context.Context, db *sql.DB, pluginID, key string) error {
	_, err := db.ExecContext(ctx, `DELETE FROM plugin_storage WHERE plugin_id=? AND key=?`, pluginID, key)
	return err
}

func storageList(ctx context.Context, db *sql.DB, pluginID, prefix string, limit int) ([]string, error) {
	rows, err := db.QueryContext(ctx, `SELECT key FROM plugin_storage WHERE plugin_id=? AND key>=? AND key<? ORDER BY key LIMIT ?`,
		pluginID, prefix, prefix+"\uffff", limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	keys := []string{}
	for rows.Next() {
		var key string
		if err := rows.Scan(&key); err != nil {
			return nil, err
		}
		keys = append(keys, key)
	}
	return keys, rows.Err()
}

func storageClear(ctx context.Context, db *sql.DB, pluginID string) error {
	_, err := db.ExecContext(ctx, `DELETE FROM plugin_storage WHERE plugin_id=?`, pluginID)
	return err
}

type storageLeaseRecord struct {
	Owner     string `json:"owner"`
	ExpiresAt int64  `json:"expiresAt"`
}

type storageLeaseResult struct {
	Acquired  bool   `json:"acquired,omitempty"`
	Renewed   bool   `json:"renewed,omitempty"`
	Released  bool   `json:"released,omitempty"`
	Owner     string `json:"owner,omitempty"`
	ExpiresAt int64  `json:"expiresAt,omitempty"`
}

func storageLeaseOp(ctx context.Context, db *sql.DB, pluginID, key, op, owner string, ttlMs int64, now time.Time) (storageLeaseResult, error) {
	nowMs := now.UnixMilli()
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return storageLeaseResult{}, err
	}
	defer func() { _ = tx.Rollback() }()

	var raw []byte
	var current storageLeaseRecord
	hasRow := false
	err = tx.QueryRowContext(ctx, `SELECT value FROM plugin_storage WHERE plugin_id=? AND key=?`, pluginID, key).Scan(&raw)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return storageLeaseResult{}, err
	}
	if err == nil {
		hasRow = true
		_ = json.Unmarshal(raw, &current)
	}
	activeOther := hasRow && current.Owner != "" && current.Owner != owner && current.ExpiresAt > nowMs

	switch op {
	case "claim":
		if activeOther {
			return storageLeaseResult{Acquired: false, Owner: current.Owner, ExpiresAt: current.ExpiresAt}, nil
		}
		next := storageLeaseRecord{Owner: owner, ExpiresAt: nowMs + ttlMs}
		encoded, err := json.Marshal(next)
		if err != nil {
			return storageLeaseResult{}, err
		}
		if _, err := tx.ExecContext(ctx, `INSERT INTO plugin_storage(plugin_id,key,value,verified_source,updated_at) VALUES(?,?,?,?,?)
			ON CONFLICT(plugin_id,key) DO UPDATE SET value=excluded.value,verified_source=excluded.verified_source,updated_at=excluded.updated_at`,
			pluginID, key, encoded, "", storage.SortableTime(now)); err != nil {
			return storageLeaseResult{}, err
		}
		if err := tx.Commit(); err != nil {
			return storageLeaseResult{}, err
		}
		return storageLeaseResult{Acquired: true, Owner: next.Owner, ExpiresAt: next.ExpiresAt}, nil
	case "renew":
		if !hasRow || current.Owner != owner {
			return storageLeaseResult{Renewed: false, Owner: current.Owner, ExpiresAt: current.ExpiresAt}, nil
		}
		next := storageLeaseRecord{Owner: owner, ExpiresAt: nowMs + ttlMs}
		encoded, err := json.Marshal(next)
		if err != nil {
			return storageLeaseResult{}, err
		}
		if _, err := tx.ExecContext(ctx, `UPDATE plugin_storage SET value=?, updated_at=? WHERE plugin_id=? AND key=?`,
			encoded, storage.SortableTime(now), pluginID, key); err != nil {
			return storageLeaseResult{}, err
		}
		if err := tx.Commit(); err != nil {
			return storageLeaseResult{}, err
		}
		return storageLeaseResult{Renewed: true, Owner: next.Owner, ExpiresAt: next.ExpiresAt}, nil
	case "release":
		if !hasRow || current.Owner != owner {
			return storageLeaseResult{Released: false, Owner: current.Owner, ExpiresAt: current.ExpiresAt}, nil
		}
		if _, err := tx.ExecContext(ctx, `DELETE FROM plugin_storage WHERE plugin_id=? AND key=?`, pluginID, key); err != nil {
			return storageLeaseResult{}, err
		}
		if err := tx.Commit(); err != nil {
			return storageLeaseResult{}, err
		}
		return storageLeaseResult{Released: true, Owner: owner}, nil
	default:
		return storageLeaseResult{}, fmt.Errorf("unknown lease op %q", op)
	}
}

type storageCASResult struct {
	Swapped bool
	Found   bool
	Current []byte
}

func jsonValuesEqual(a, b []byte) bool {
	var va, vb any
	if err := json.Unmarshal(a, &va); err != nil {
		return false
	}
	if err := json.Unmarshal(b, &vb); err != nil {
		return false
	}
	return reflect.DeepEqual(va, vb)
}

func storageCompareAndSet(ctx context.Context, db *sql.DB, pluginID, key string, expectedExists bool, expected, value []byte, now time.Time) (storageCASResult, error) {
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return storageCASResult{}, err
	}
	defer func() { _ = tx.Rollback() }()

	var current []byte
	hasRow := false
	err = tx.QueryRowContext(ctx, `SELECT value FROM plugin_storage WHERE plugin_id=? AND key=?`, pluginID, key).Scan(&current)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return storageCASResult{}, err
	}
	if err == nil {
		hasRow = true
	}

	matched := false
	if !expectedExists {
		matched = !hasRow
	} else if hasRow {
		matched = jsonValuesEqual(current, expected)
	}
	if !matched {
		return storageCASResult{Swapped: false, Found: hasRow, Current: current}, nil
	}

	if _, err := tx.ExecContext(ctx, `INSERT INTO plugin_storage(plugin_id,key,value,verified_source,updated_at) VALUES(?,?,?,?,?)
		ON CONFLICT(plugin_id,key) DO UPDATE SET value=excluded.value,verified_source=excluded.verified_source,updated_at=excluded.updated_at`,
		pluginID, key, value, "", storage.SortableTime(now)); err != nil {
		return storageCASResult{}, err
	}
	if err := tx.Commit(); err != nil {
		return storageCASResult{}, err
	}
	return storageCASResult{Swapped: true, Found: true, Current: value}, nil
}

// pluginStorageScope partitions private plugin storage by verified install
// source so a local package that reuses an official plugin's ID cannot read or
// poison the official plugin's settings (such as custom outbound endpoints).
// Official installs keep their bare plugin ID for backward compatibility; valid
// plugin IDs cannot contain '/', so the local prefix is disjoint.
func pluginStorageScope(source, pluginID string) string {
	if source == SourceLocal {
		return "local/" + pluginID
	}
	return pluginID
}

// PluginStorage and SetPluginStorage always address the official bundled
// plugin partition so host services (such as standalone KCT migration) never
// read or seed a same-ID local plugin's storage by mistake.
func (m *Manager) PluginStorage(ctx context.Context, id, key string) ([]byte, bool, error) {
	if err := validateStorageKey(key); err != nil {
		return nil, false, err
	}
	return storageGet(ctx, m.db, pluginStorageScope(SourceBundled, id), key)
}

func (m *Manager) SetPluginStorage(ctx context.Context, id, key string, value []byte) error {
	if err := validateStorageKey(key); err != nil {
		return err
	}
	if len(value) > storageValueLimit {
		return apiError(http.StatusRequestEntityTooLarge, "PLUGIN_STORAGE_LIMIT", fmt.Sprintf("单个值不超过 %d 字节", storageValueLimit))
	}
	return storageSetWithSource(ctx, m.db, pluginStorageScope(SourceBundled, id), key, value, SourceBundled, m.now())
}

// ActivityKind names the audited event classes. The set is closed so the UI can
// label every row without a fallback for unknown kinds.
const (
	ActivityInstall    = "INSTALL"
	ActivityEnable     = "ENABLE"
	ActivityDisable    = "DISABLE"
	ActivityUninstall  = "UNINSTALL"
	ActivityLog        = "LOG"
	ActivityError      = "ERROR"
	ActivitySession    = "SESSIONS_SEND"
	ActivityConfig     = "CONFIG_WRITE"
	ActivityNetwork    = "NETWORK"
	ActivityCorrupt    = "CORRUPT"
	ActivityVersion    = "VERSION_BLOCKED"
	ActivityBlocked    = "ENABLE_BLOCKED"
	ActivitySafeMode   = "SAFE_MODE"
	ActivityUpgrade    = "UPGRADE"
	ActivityDevWatch   = "DEV_WATCH"
	ActivityRestore    = "RESTORE"
	ActivityCredential = "CREDENTIAL"
	ActivityCommand    = "COMMAND"
	ActivityHandoff    = "HANDOFF"
	ActivityPlanner    = "PLANNER"
)

type Activity struct {
	ID       int64  `json:"id"`
	PluginID string `json:"pluginId"`
	Kind     string `json:"kind"`
	Detail   string `json:"detail"`
	At       string `json:"at"`
}

const pluginActivityRetention = 30 * 24 * time.Hour

func pruneActivity(ctx context.Context, db *sql.DB, now time.Time) error {
	_, err := db.ExecContext(ctx, `DELETE FROM plugin_activity WHERE at < ?`, storage.SortableTime(now.Add(-pluginActivityRetention)))
	return err
}

func recordActivity(ctx context.Context, db *sql.DB, pluginID, kind, detail string, now time.Time) error {
	detail = truncate(detail, 400)
	at := storage.SortableTime(now)
	if kind == ActivityNetwork {
		_, err := db.ExecContext(ctx, `INSERT INTO plugin_activity(plugin_id,kind,detail,at)
   SELECT ?, 'NETWORK', ?, ? WHERE NOT EXISTS (
    SELECT 1 FROM plugin_activity WHERE plugin_id=? AND kind='NETWORK' AND detail=? AND at>=?
   )`, pluginID, detail, at, pluginID, detail, storage.SortableTime(now.Add(-time.Minute)))
		return err
	}
	_, err := db.ExecContext(ctx, `INSERT INTO plugin_activity(plugin_id,kind,detail,at) VALUES(?,?,?,?)`, pluginID, kind, detail, at)
	return err
}

func loadActivity(ctx context.Context, db *sql.DB, pluginID string, before int64, offset, limit int) ([]Activity, int, error) {
	out := []Activity{}
	var total int
	err := storage.Transaction(ctx, db, func(tx *sql.Tx) error {
		if err := tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM plugin_activity WHERE plugin_id=?`, pluginID).Scan(&total); err != nil {
			return err
		}
		if before <= 0 {
			before = 1<<63 - 1
		}
		rows, err := tx.QueryContext(ctx, `SELECT id,plugin_id,kind,detail,at FROM plugin_activity
   WHERE plugin_id=? AND id<? ORDER BY id DESC LIMIT ? OFFSET ?`, pluginID, before, limit, offset)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var item Activity
			if err := rows.Scan(&item.ID, &item.PluginID, &item.Kind, &item.Detail, &item.At); err != nil {
				return err
			}
			out = append(out, item)
		}
		return rows.Err()
	})
	return out, total, err
}

func truncate(text string, limit int) string {
	text = strings.TrimSpace(text)
	if len(text) <= limit {
		return text
	}
	return strings.ToValidUTF8(text[:limit], "") + "…"
}
