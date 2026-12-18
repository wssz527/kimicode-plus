package cache

import (
	"context"
	"database/sql"
	"errors"
	"os"
	"path/filepath"
	"sync"
	"time"

	"enhancedkimi/internal/storage"
)

const (
	// scanInterval is the minimum allowed gap between record scans. The plan
	// forbids a shorter interval and forbids adding fsnotify: go.mod has no
	// fsnotify dependency, so scanning is the only mechanism.
	scanInterval = 5 * time.Second
	// scanSessionBudget bounds how many sessions one pass touches so a large
	// history does not turn a background tick into a full disk walk.
	scanSessionBudget = 200
	// mainStepRetention bounds raw main-agent step storage (preserves 14d recent
	// retention ranking plus margin for older models).
	mainStepRetention = 21 * 24 * time.Hour
	// subagentStepRetention bounds raw subagent step storage (covers today's
	// summary and 24h hourly history in every timezone with margin; older
	// subagent steps are kept at UTC-hour granularity in cache_hourly_rollup).
	subagentStepRetention = 48 * time.Hour
	// rollupRetention matches cache.history's longest 30d range plus 1d margin.
	rollupRetention = 31 * 24 * time.Hour
)

// reclaimCooldown is the minimum gap between space reclaims. The prune deletes
// every scan, but the file rewrite is only worth its I/O when a meaningful free
// list has actually accumulated.
const reclaimCooldown = 6 * time.Hour

// fullVacuumCooldown is the gap between attempts to convert a pre-auto_vacuum
// database to incremental mode. The conversion rewrites the whole file, so a
// legacy database that cannot convert right now (a busy writer, a full disk)
// waits a day before the core asks again — and one that already converted never
// pays the full path again.
const fullVacuumCooldown = 24 * time.Hour

// fullVacuumBudget bounds one conversion attempt. It runs on the scan path, so
// an unbounded VACUUM on a huge legacy file could hold the single write
// connection far longer than a scan tick should; an attempt that does not fit
// the budget is abandoned and retried after the cooldown.
const fullVacuumBudget = 10 * time.Second

// Store owns the cache_steps table and the scan positions.
//
// Everything below is reached concurrently: the automation tick, the settings page's
// four parallel cache reads and the keepalive closed loop all call into one Store. The
// database has its own concurrency contract, so the locks here cover only the Go state
// and never wrap a query: a lock that spans a query would serialize every reader and,
// worse, deadlock callers that hold another lock across the same calls.
type Store struct {
	db *sql.DB

	// mu covers home, files and lastScan.
	mu   sync.Mutex
	home string
	// files keeps one incremental reader per wire.jsonl path.
	files map[string]*fileState
	// lastScan guards the scan interval across callers.
	lastScan time.Time
	// lastReclaim throttles SQLite space reclaims across callers.
	lastReclaim time.Time
	// lastFullVacuum throttles the one-shot mode conversion of a legacy
	// database, separately from the cheap incremental pass above.
	lastFullVacuum time.Time

	// scanMu keeps two concurrent scans from reading the same file offsets and
	// inserting the same steps twice. It is separate from mu because a scan is long
	// and mu must stay available to Home/SetHome while it runs.
	scanMu sync.Mutex
}

// OpenMetrics reads already indexed data without migrations or a record scan.
func OpenMetrics(db *sql.DB) *Store {
	return &Store{db: db}
}

// NewStore migrates the schema and returns a store bound to home.
func NewStore(db *sql.DB, home string) (*Store, error) {
	if err := storage.Migrate(db, "cache_metrics", []string{
		`CREATE TABLE cache_steps(
			session_id TEXT NOT NULL,
			agent TEXT NOT NULL,
			step_uuid TEXT NOT NULL,
			model TEXT NOT NULL,
			time TEXT NOT NULL,
			turn_id TEXT NOT NULL DEFAULT '',
			step_index INTEGER NOT NULL DEFAULT 0,
			finish_reason TEXT NOT NULL DEFAULT '',
			input_other INTEGER NOT NULL DEFAULT 0,
			input_cache_read INTEGER NOT NULL DEFAULT 0,
			input_cache_creation INTEGER NOT NULL DEFAULT 0,
			output INTEGER NOT NULL DEFAULT 0,
			first_token_ms INTEGER NOT NULL DEFAULT -1,
			decode_ms INTEGER NOT NULL DEFAULT -1,
			PRIMARY KEY(session_id,agent,step_uuid))`,
		`CREATE INDEX cache_steps_time ON cache_steps(time)`,
		`CREATE INDEX cache_steps_session_time ON cache_steps(session_id,agent,time)`,
		`CREATE TABLE cache_sessions(
			session_id TEXT PRIMARY KEY,
			cwd TEXT NOT NULL DEFAULT '',
			title TEXT NOT NULL DEFAULT '',
			created_at TEXT NOT NULL DEFAULT '',
			updated_at TEXT NOT NULL DEFAULT '',
			agent_count INTEGER NOT NULL DEFAULT 0,
			scanned_at TEXT NOT NULL DEFAULT '')`,
		// cache_live holds the two volatile signals keepalive needs. They are not
		// derived from cache_steps because "a subagent is still running" and "the
		// main agent is blocked waiting" are states, not completed steps.
		`CREATE TABLE cache_live(
			session_id TEXT PRIMARY KEY,
			open_background INTEGER NOT NULL DEFAULT 0,
			blocked INTEGER NOT NULL DEFAULT 0,
			last_user_prompt TEXT NOT NULL DEFAULT '',
			updated_at TEXT NOT NULL DEFAULT '')`,
		`CREATE INDEX cache_steps_session_turn ON cache_steps(session_id,agent,turn_id,time)`,
		`DROP INDEX IF EXISTS cache_steps_session_turn`,
		`DROP INDEX IF EXISTS cache_steps_session_time`,
		`CREATE INDEX IF NOT EXISTS cache_steps_main_session_time ON cache_steps(session_id,time) WHERE agent='main'`,
		`CREATE TABLE IF NOT EXISTS cache_hourly_rollup(
			session_id TEXT NOT NULL,
			agent TEXT NOT NULL,
			hour_utc TEXT NOT NULL,
			model TEXT NOT NULL,
			steps INTEGER NOT NULL DEFAULT 0,
			input_other INTEGER NOT NULL DEFAULT 0,
			input_cache_read INTEGER NOT NULL DEFAULT 0,
			input_cache_creation INTEGER NOT NULL DEFAULT 0,
			output INTEGER NOT NULL DEFAULT 0,
			speed_output INTEGER NOT NULL DEFAULT 0,
			speed_decode_ms INTEGER NOT NULL DEFAULT 0,
			speed_samples INTEGER NOT NULL DEFAULT 0,
			PRIMARY KEY(session_id,agent,hour_utc,model))`,
		`CREATE INDEX IF NOT EXISTS cache_hourly_rollup_hour ON cache_hourly_rollup(hour_utc)`,
	}); err != nil {
		return nil, err
	}
	// Optional indexes leave the schema version readable by the previous build.
	if _, err := db.Exec(`CREATE INDEX IF NOT EXISTS cache_steps_reported ON cache_steps(model) WHERE ` + cacheSignal + `;
 CREATE INDEX IF NOT EXISTS cache_rollup_reported ON cache_hourly_rollup(model) WHERE ` + cacheSignal + `;
 CREATE INDEX IF NOT EXISTS cache_steps_sub_time ON cache_steps(time) WHERE agent!='main'`); err != nil {
		return nil, err
	}
	// cache_steps.time is compared and ordered as text, so any row written with a
	// variable-width timestamp keeps sorting wrongly until it is rewritten.
	if err := storage.BackfillSortableTimes(context.Background(), db, []storage.TimeColumn{
		{Table: "cache_steps", Column: "time"},
		{Table: "cache_sessions", Column: "created_at"},
		{Table: "cache_sessions", Column: "updated_at"},
		{Table: "cache_sessions", Column: "scanned_at"},
		{Table: "cache_live", Column: "last_user_prompt"},
		{Table: "cache_live", Column: "updated_at"},
	}); err != nil {
		return nil, err
	}
	// Dropping legacy indexes during migration can place tens of MiB onto the
	// freelist; hand incremental pages back immediately without touching legacy
	// auto_vacuum=NONE files (which stay bounded on the scan path).
	reclaimCtx, reclaimCancel := context.WithTimeout(context.Background(), 2*time.Second)
	_, _ = storage.ReclaimSpace(reclaimCtx, db, storage.ReclaimOptions{MinFreePages: storage.DefaultMinFreePages})
	reclaimCancel()
	return &Store{db: db, home: home, files: map[string]*fileState{}}, nil
}

// Home returns the resolved KIMI_CODE_HOME root the store reads from.
func (s *Store) Home() string {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.home
}

// SetHome repoints the store, dropping cached file offsets: a different home has
// different inodes and offsets mean nothing across roots.
func (s *Store) SetHome(home string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if home == s.home {
		return
	}
	s.home = home
	s.lastScan = time.Time{}
	s.files = map[string]*fileState{}
}

// fileStateFor returns the incremental reader for one wire path, creating it when it
// is new. The returned state is owned by the running scan, which holds scanMu.
func (s *Store) fileStateFor(path, agent string) *fileState {
	s.mu.Lock()
	defer s.mu.Unlock()
	state, ok := s.files[path]
	if !ok || state.parser == nil {
		state = &fileState{parser: newParser(agent)}
		s.files[path] = state
	}
	return state
}

// beginScan enforces the scan interval and claims the current home. A caller that is
// told to skip must not read records at all.
func (s *Store) beginScan(now time.Time, force bool) (string, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if !force && !s.lastScan.IsZero() && now.Sub(s.lastScan) < scanInterval {
		return "", false
	}
	s.lastScan = now
	return s.home, true
}

// Scan reads new record lines and persists them. A scan that runs sooner than
// scanInterval after the previous one is skipped, which is what enforces the
// "not shorter than 5 seconds" rule no matter how often a caller ticks.
func (s *Store) Scan(ctx context.Context, now time.Time, force bool) (res ScanResult, scanErr error) {
	// Claim the interval only after acquiring the scan lock. A second reader
	// cannot observe the new timestamp before the first scan has even started.
	s.scanMu.Lock()
	defer s.scanMu.Unlock()
	if err := ctx.Err(); err != nil {
		return ScanResult{}, err
	}
	home, ok := s.beginScan(now, force)
	if !ok {
		return ScanResult{Skipped: true}, nil
	}
	defer func() {
		if scanErr != nil {
			// A cancelled or failed write must not consume the scan interval.
			s.mu.Lock()
			s.lastScan = time.Time{}
			s.mu.Unlock()
		}
	}()
	if home == "" {
		return ScanResult{}, nil
	}
	sessions, incomplete, err := discover(home)
	if err != nil {
		return ScanResult{}, err
	}
	result := ScanResult{Sessions: len(sessions)}
	if len(sessions) > scanSessionBudget {
		sessions = sessions[:scanSessionBudget]
		result.BudgetLimited = true
	}
	if err = s.prune(ctx, now); err != nil {
		return result, err
	}
	for _, session := range sessions {
		if err = s.scanSession(ctx, session, now, &result); err != nil {
			return result, err
		}
	}
	// A budget-limited or partial pass (such as a broken symlink to an unmounted
	// volume) only saw part of the sessions tree, so it cannot prove unseen sessions
	// were deleted.
	if !result.BudgetLimited && !incomplete {
		if err = s.pruneMissing(ctx, home, sessions); err != nil {
			return result, err
		}
	}
	return result, nil
}

// ScanResult reports what one scan did, for diagnostics and tests.
type ScanResult struct {
	Sessions      int
	Files         int
	Steps         int
	Restarts      int
	Skipped       bool
	BudgetLimited bool
}

type hourlyRollupKey struct {
	hourUTC string
	model   string
}

type hourlyRollupRow struct {
	agent   string
	hourUTC string
	model   string
	steps   int64
	other   int64
	read    int64
	create  int64
	output  int64
	spdOut  int64
	spdDec  int64
	spdCnt  int64
	replace bool
}

func retentionCutoffs(now time.Time) (mainCutoff, subCutoff, rollupCutoff time.Time) {
	if now.IsZero() {
		now = time.Now()
	}
	hourFloor := now.UTC().Truncate(time.Hour)
	return hourFloor.Add(-mainStepRetention),
		hourFloor.Add(-subagentStepRetention),
		hourFloor.Add(-rollupRetention)
}

func (s *Store) scanSession(ctx context.Context, session sessionDir, now time.Time, result *ScanResult) error {
	mainCutoff, subCutoff, rollupCutoff := retentionCutoffs(now)
	steps := []Step{}
	rollups := []hourlyRollupRow{}
	openBackground := 0
	blocked := false
	lastUserPrompt := int64(0)
	agentCount := 0
	for _, agent := range session.Agents {
		path := filepath.Join(session.Dir, "agents", agent, "wire.jsonl")
		state := s.fileStateFor(path, agent)
		startedAtZero := state.ref.Offset == 0
		read, restarted, err := readIncremental(path, state)
		if err != nil {
			continue
		}
		result.Files++
		if restarted {
			result.Restarts++
		}
		fullRead := startedAtZero || restarted
		cutoff := subCutoff
		if agent == "main" {
			cutoff = mainCutoff
		}
		archived := map[hourlyRollupKey]*hourlyRollupRow{}
		for _, step := range read {
			if step.At.IsZero() || step.At.Before(rollupCutoff) {
				continue
			}
			result.Steps++
			if !step.At.Before(cutoff) {
				steps = append(steps, step)
				continue
			}
			hourUTC := storage.SortableTime(step.At.UTC().Truncate(time.Hour))
			key := hourlyRollupKey{hourUTC: hourUTC, model: step.Model}
			row := archived[key]
			if row == nil {
				row = &hourlyRollupRow{
					agent:   step.Agent,
					hourUTC: hourUTC,
					model:   step.Model,
					replace: fullRead,
				}
				archived[key] = row
			}
			row.steps++
			row.other += step.InputOther
			row.read += step.InputCacheRead
			row.create += step.InputCacheCreation
			row.output += step.Output
			if step.Output > minSpeedOutput && step.DecodeMS > minSpeedDecodeMS {
				row.spdOut += step.Output
				row.spdDec += step.DecodeMS
				row.spdCnt++
			}
		}
		for _, row := range archived {
			rollups = append(rollups, *row)
		}
		agentCount++
		if agent == "main" {
			// A background subagent is open if either signal says so. subagent.spawned
			// with runInBackground is the authoritative start; task.started covers the
			// detached process/question tasks. Taking the max keeps one signal from
			// hiding the other.
			openBackground = state.parser.openTasks
			if count := len(state.parser.backgroundSubagents); count > openBackground {
				openBackground = count
			}
			blocked = state.parser.blocked
			lastUserPrompt = state.parser.lastUserPrompt
		}
	}
	err := s.persistSession(ctx, session, agentCount, steps, rollups, openBackground, blocked, lastUserPrompt, now)
	if err != nil {
		// Parsing advanced the readers before the transaction committed. Replay
		// this session only: raw step keys deduplicate and full rollups replace.
		s.mu.Lock()
		for _, agent := range session.Agents {
			delete(s.files, filepath.Join(session.Dir, "agents", agent, "wire.jsonl"))
		}
		s.mu.Unlock()
	}
	return err
}

// persistSession writes one session's new steps, rollups, metadata and live signals in a
// single transaction. A session with no new steps/rollups and unchanged metadata/live
// state is skipped entirely: the scan runs every few seconds and rewriting the
// same row each pass only churns the database.
func (s *Store) persistSession(ctx context.Context, session sessionDir, agents int, steps []Step, rollups []hourlyRollupRow, openBackground int, blocked bool, lastUserPrompt int64, now time.Time) error {
	created, updated := "", ""
	if session.Meta.CreatedAt > 0 {
		created = storage.SortableTime(millis(session.Meta.CreatedAt))
	}
	if session.Meta.UpdatedAt > 0 {
		updated = storage.SortableTime(millis(session.Meta.UpdatedAt))
	}
	prompt := ""
	if lastUserPrompt > 0 {
		prompt = storage.SortableTime(millis(lastUserPrompt))
	}
	changed, err := s.sessionMetadataChanged(ctx, session, created, updated, agents, openBackground, blocked, prompt)
	if err != nil {
		return err
	}
	if len(steps) == 0 && len(rollups) == 0 && !changed {
		return nil
	}

	return storage.Transaction(ctx, s.db, func(tx *sql.Tx) error {
		if len(steps) > 0 {
			if err := insertStepsTx(ctx, tx, session.ID, steps); err != nil {
				return err
			}
		}
		if len(rollups) > 0 {
			if err := upsertRollupsTx(ctx, tx, session.ID, rollups); err != nil {
				return err
			}
		}
		if !changed {
			return nil
		}
		if err := upsertSessionTx(ctx, tx, session, agents, created, updated, now); err != nil {
			return err
		}
		return upsertLiveTx(ctx, tx, session.ID, openBackground, blocked, prompt, now)
	})
}

func (s *Store) sessionMetadataChanged(ctx context.Context, session sessionDir, created, updated string, agents, openBackground int, blocked bool, prompt string) (bool, error) {
	var existingCWD, existingTitle, existingCreated, existingUpdated, existingPrompt sql.NullString
	var existingAgents, existingOpen, existingBlocked sql.NullInt64
	err := s.db.QueryRowContext(ctx, `SELECT s.cwd,s.title,s.created_at,s.updated_at,s.agent_count,l.open_background,l.blocked,l.last_user_prompt FROM cache_sessions s LEFT JOIN cache_live l ON l.session_id=s.session_id WHERE s.session_id=?`, session.ID).
		Scan(&existingCWD, &existingTitle, &existingCreated, &existingUpdated, &existingAgents, &existingOpen, &existingBlocked, &existingPrompt)
	if errors.Is(err, sql.ErrNoRows) {
		return true, nil
	}
	if err != nil {
		return false, err
	}
	return !existingCWD.Valid || !existingTitle.Valid || !existingCreated.Valid || !existingUpdated.Valid ||
		!existingAgents.Valid || !existingOpen.Valid || !existingBlocked.Valid || !existingPrompt.Valid ||
		existingCWD.String != session.Meta.CWD || existingTitle.String != session.Meta.Title ||
		existingCreated.String != created || existingUpdated.String != updated ||
		int(existingAgents.Int64) != agents || int(existingOpen.Int64) != openBackground ||
		int(existingBlocked.Int64) != boolInt(blocked) || existingPrompt.String != prompt, nil
}

func (s *Store) insertSteps(ctx context.Context, sessionID string, steps []Step) error {
	return storage.Transaction(ctx, s.db, func(tx *sql.Tx) error {
		return insertStepsTx(ctx, tx, sessionID, steps)
	})
}

func insertStepsTx(ctx context.Context, tx *sql.Tx, sessionID string, steps []Step) error {
	statement, err := tx.PrepareContext(ctx, `INSERT INTO cache_steps(session_id,agent,step_uuid,model,time,turn_id,step_index,finish_reason,input_other,input_cache_read,input_cache_creation,output,first_token_ms,decode_ms) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(session_id,agent,step_uuid) DO NOTHING`)
	if err != nil {
		return err
	}
	defer statement.Close()
	for _, step := range steps {
		if step.At.IsZero() {
			continue
		}
		if _, err = statement.ExecContext(ctx, sessionID, step.Agent, step.StepUUID, step.Model, storage.SortableTime(step.At), step.TurnID, step.StepIndex, step.Finish, step.InputOther, step.InputCacheRead, step.InputCacheCreation, step.Output, step.FirstTokenMS, step.DecodeMS); err != nil {
			return err
		}
	}
	return nil
}

func upsertRollupsTx(ctx context.Context, tx *sql.Tx, sessionID string, rollups []hourlyRollupRow) error {
	var replaceStmt, addStmt *sql.Stmt
	defer func() {
		if replaceStmt != nil {
			_ = replaceStmt.Close()
		}
		if addStmt != nil {
			_ = addStmt.Close()
		}
	}()
	for _, r := range rollups {
		var stmt *sql.Stmt
		var err error
		if r.replace {
			if replaceStmt == nil {
				replaceStmt, err = tx.PrepareContext(ctx, `
					INSERT INTO cache_hourly_rollup(session_id,agent,hour_utc,model,steps,input_other,input_cache_read,input_cache_creation,output,speed_output,speed_decode_ms,speed_samples)
					VALUES(?,?,?,?,?,?,?,?,?,?,?,?)
					ON CONFLICT(session_id,agent,hour_utc,model) DO UPDATE SET
						steps=excluded.steps,
						input_other=excluded.input_other,
						input_cache_read=excluded.input_cache_read,
						input_cache_creation=excluded.input_cache_creation,
						output=excluded.output,
						speed_output=excluded.speed_output,
						speed_decode_ms=excluded.speed_decode_ms,
						speed_samples=excluded.speed_samples`)
				if err != nil {
					return err
				}
			}
			stmt = replaceStmt
		} else {
			if addStmt == nil {
				addStmt, err = tx.PrepareContext(ctx, `
					INSERT INTO cache_hourly_rollup(session_id,agent,hour_utc,model,steps,input_other,input_cache_read,input_cache_creation,output,speed_output,speed_decode_ms,speed_samples)
					VALUES(?,?,?,?,?,?,?,?,?,?,?,?)
					ON CONFLICT(session_id,agent,hour_utc,model) DO UPDATE SET
						steps=steps+excluded.steps,
						input_other=input_other+excluded.input_other,
						input_cache_read=input_cache_read+excluded.input_cache_read,
						input_cache_creation=input_cache_creation+excluded.input_cache_creation,
						output=output+excluded.output,
						speed_output=speed_output+excluded.speed_output,
						speed_decode_ms=speed_decode_ms+excluded.speed_decode_ms,
						speed_samples=speed_samples+excluded.speed_samples`)
				if err != nil {
					return err
				}
			}
			stmt = addStmt
		}
		if _, err := stmt.ExecContext(ctx, sessionID, r.agent, r.hourUTC, r.model, r.steps, r.other, r.read, r.create, r.output, r.spdOut, r.spdDec, r.spdCnt); err != nil {
			return err
		}
	}
	return nil
}

func upsertSessionTx(ctx context.Context, tx *sql.Tx, session sessionDir, agents int, created, updated string, now time.Time) error {
	_, err := tx.ExecContext(ctx, `INSERT INTO cache_sessions(session_id,cwd,title,created_at,updated_at,agent_count,scanned_at) VALUES(?,?,?,?,?,?,?) ON CONFLICT(session_id) DO UPDATE SET cwd=excluded.cwd,title=excluded.title,created_at=excluded.created_at,updated_at=excluded.updated_at,agent_count=excluded.agent_count,scanned_at=excluded.scanned_at`,
		session.ID, session.Meta.CWD, session.Meta.Title, created, updated, agents, storage.SortableTime(now))
	return err
}

func upsertLiveTx(ctx context.Context, tx *sql.Tx, sessionID string, openBackground int, blocked bool, prompt string, now time.Time) error {
	_, err := tx.ExecContext(ctx, `INSERT INTO cache_live(session_id,open_background,blocked,last_user_prompt,updated_at) VALUES(?,?,?,?,?) ON CONFLICT(session_id) DO UPDATE SET open_background=excluded.open_background,blocked=excluded.blocked,last_user_prompt=excluded.last_user_prompt,updated_at=excluded.updated_at`,
		sessionID, openBackground, boolInt(blocked), prompt, storage.SortableTime(now))
	return err
}

func boolInt(value bool) int {
	if value {
		return 1
	}
	return 0
}

// Prune rolls aged cache_steps into cache_hourly_rollup, deletes expired raw
// and rollup rows, and triggers bounded space reclamation.
func (s *Store) Prune(ctx context.Context, now time.Time) error {
	return s.prune(ctx, now)
}

// prune rolls up raw step rows past their retention cutoff (21d for main agent,
// 48h for subagents) into UTC-hour buckets, deletes expired raw and >31d rollup
// rows in one transaction, and hands freed pages back to the filesystem.
func (s *Store) prune(ctx context.Context, now time.Time) error {
	mainCutoff, subCutoff, rollupCutoff := retentionCutoffs(now)
	mainStr := storage.SortableTime(mainCutoff)
	subStr := storage.SortableTime(subCutoff)
	rollupStr := storage.SortableTime(rollupCutoff)
	// Most scans have no expiring records. Two indexed probes avoid regrouping
	// every retained step and acquiring the write lock on each idle tick.
	var due bool
	if err := s.db.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM cache_steps WHERE time<?)
 OR EXISTS(SELECT 1 FROM cache_steps WHERE agent!='main' AND time<?)
 OR EXISTS(SELECT 1 FROM cache_hourly_rollup WHERE hour_utc<?)`, mainStr, subStr, rollupStr).Scan(&due); err != nil {
		return err
	}
	if !due {
		s.reclaimSpace(ctx)
		return nil
	}
	if err := storage.Transaction(ctx, s.db, func(tx *sql.Tx) error {
		if _, err := tx.ExecContext(ctx, `
 INSERT INTO cache_hourly_rollup(
				session_id, agent, hour_utc, model,
				steps, input_other, input_cache_read, input_cache_creation, output,
				speed_output, speed_decode_ms, speed_samples
			)
			SELECT
				session_id,
				agent,
				substr(time, 1, 13) || ':00:00.000000000Z' AS hour_utc,
				model,
				COUNT(*),
				COALESCE(SUM(input_other), 0),
				COALESCE(SUM(input_cache_read), 0),
				COALESCE(SUM(input_cache_creation), 0),
				COALESCE(SUM(output), 0),
				COALESCE(SUM(CASE WHEN output > ? AND decode_ms > ? THEN output ELSE 0 END), 0),
				COALESCE(SUM(CASE WHEN output > ? AND decode_ms > ? THEN decode_ms ELSE 0 END), 0),
				COALESCE(SUM(CASE WHEN output > ? AND decode_ms > ? THEN 1 ELSE 0 END), 0)
			FROM cache_steps
			WHERE time >= ?
			  AND ((agent = 'main' AND time < ?) OR (agent != 'main' AND time < ?))
			GROUP BY session_id, agent, hour_utc, model
			ON CONFLICT(session_id, agent, hour_utc, model) DO UPDATE SET
				steps = steps + excluded.steps,
				input_other = input_other + excluded.input_other,
				input_cache_read = input_cache_read + excluded.input_cache_read,
				input_cache_creation = input_cache_creation + excluded.input_cache_creation,
				output = output + excluded.output,
				speed_output = speed_output + excluded.speed_output,
				speed_decode_ms = speed_decode_ms + excluded.speed_decode_ms,
				speed_samples = speed_samples + excluded.speed_samples`,
			minSpeedOutput, minSpeedDecodeMS,
			minSpeedOutput, minSpeedDecodeMS,
			minSpeedOutput, minSpeedDecodeMS,
			rollupStr, mainStr, subStr,
		); err != nil {
			return err
		}
		if _, err := tx.ExecContext(ctx, `DELETE FROM cache_steps WHERE (agent = 'main' AND time < ?) OR (agent != 'main' AND time < ?)`, mainStr, subStr); err != nil {
			return err
		}
		if _, err := tx.ExecContext(ctx, `DELETE FROM cache_hourly_rollup WHERE hour_utc < ?`, rollupStr); err != nil {
			return err
		}
		return nil
	}); err != nil {
		return err
	}
	// Deleted rows are the usual trigger, but an old database converted at open
	// time can still carry pages from a previous life, so every cooldown-expired
	// prune asks once; below the threshold that question is a single PRAGMA.
	s.reclaimSpace(ctx)
	return nil
}

// reclaimSpace hands the free pages a prune produced back to the filesystem. It
// runs only past the cooldown and never fails a scan: a busy or locked database
// just skips this pass, and the next prune past the cooldown picks the pages up.
//
// A database this build created already runs auto_vacuum=INCREMENTAL, so its
// pass is one PRAGMA. A legacy database opened with auto_vacuum=NONE used to
// stay NONE forever here, because the conversion needs a full VACUUM the scan
// path never attempted; it now converts in a bounded one-shot once its free
// list crosses the threshold, and after that it lives on the incremental path.
func (s *Store) reclaimSpace(ctx context.Context) {
	s.mu.Lock()
	now := time.Now()
	if !s.lastReclaim.IsZero() && now.Sub(s.lastReclaim) < reclaimCooldown {
		s.mu.Unlock()
		return
	}
	s.lastReclaim = now
	lastFull := s.lastFullVacuum
	s.mu.Unlock()
	result, err := storage.ReclaimSpace(ctx, s.db, storage.ReclaimOptions{MinFreePages: storage.DefaultMinFreePages})
	if err != nil {
		s.mu.Lock()
		s.lastReclaim = time.Time{}
		s.mu.Unlock()
		return
	}
	if result.AutoVacuum == 0 {
		// The read-only probe above answered "nothing happened" because the
		// legacy mode is not convertible through it. One bounded attempt per
		// fullVacuumCooldown, only while the free list is still large after that
		// answer: a conversion is a full-file rewrite and must not chase a
		// threshold the incremental path could not meet by definition.
		if result.FreePages < storage.DefaultMinFreePages || (!lastFull.IsZero() && now.Sub(lastFull) < fullVacuumCooldown) {
			return
		}
		s.mu.Lock()
		s.lastFullVacuum = now
		s.mu.Unlock()
		vacuumCtx, cancel := context.WithTimeout(ctx, fullVacuumBudget)
		defer cancel()
		if _, err := storage.ReclaimSpace(vacuumCtx, s.db, storage.ReclaimOptions{MinFreePages: storage.DefaultMinFreePages, AllowFullVacuum: true}); err != nil {
			s.mu.Lock()
			s.lastReclaim = time.Time{}
			s.mu.Unlock()
		}
	}
}

// pruneMissing deletes the rows of sessions that no longer exist on disk. It must
// only run after a complete discovery pass: when a scan is budget-limited, the
// session list says nothing about the sessions outside it.
func (s *Store) pruneMissing(ctx context.Context, home string, sessions []sessionDir) error {
	// A missing sessions root is not evidence that every session was deleted; it is
	// usually a wrong or not-yet-populated KIMI_CODE_HOME, and the derived history
	// must survive that.
	root := filepath.Join(home, "sessions")
	if info, err := os.Stat(root); err != nil || !info.IsDir() {
		return nil
	}
	live := make(map[string]bool, len(sessions))
	for _, session := range sessions {
		live[session.ID] = true
	}
	rows, err := s.db.QueryContext(ctx, `SELECT session_id FROM cache_sessions UNION SELECT session_id FROM cache_steps UNION SELECT session_id FROM cache_hourly_rollup UNION SELECT session_id FROM cache_live`)
	if err != nil {
		return err
	}
	stale := []string{}
	for rows.Next() {
		var sessionID string
		if err = rows.Scan(&sessionID); err != nil {
			rows.Close()
			return err
		}
		if !live[sessionID] {
			stale = append(stale, sessionID)
		}
	}
	if err = rows.Err(); err != nil {
		rows.Close()
		return err
	}
	// The pool holds a single connection, so the cursor must be closed before the
	// delete transaction can take it.
	rows.Close()
	if len(stale) > 0 {
		if err = storage.Transaction(ctx, s.db, func(tx *sql.Tx) error {
			for _, table := range []string{"cache_steps", "cache_hourly_rollup", "cache_sessions", "cache_live"} {
				if err := deleteSessionRows(ctx, tx, table, stale); err != nil {
					return err
				}
			}
			return nil
		}); err != nil {
			return err
		}
		s.reclaimSpace(ctx)
	}
	s.forgetStaleFiles(sessions)
	return nil
}

func deleteSessionRows(ctx context.Context, tx *sql.Tx, table string, sessionIDs []string) error {
	statement, err := tx.PrepareContext(ctx, `DELETE FROM `+table+` WHERE session_id=?`)
	if err != nil {
		return err
	}
	defer statement.Close()
	for _, sessionID := range sessionIDs {
		if _, err = statement.ExecContext(ctx, sessionID); err != nil {
			return err
		}
	}
	return nil
}

// forgetStaleFiles drops incremental readers the discovered sessions no longer
// cover: without it a deleted session keeps a parser and its pending usage list
// alive forever.
func (s *Store) forgetStaleFiles(sessions []sessionDir) {
	live := make(map[string]bool)
	for _, session := range sessions {
		for _, agent := range session.Agents {
			live[filepath.Join(session.Dir, "agents", agent, "wire.jsonl")] = true
		}
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	for path := range s.files {
		if !live[path] {
			delete(s.files, path)
		}
	}
}

// LiveSignals is what keepalive needs about one session's current state.
type LiveSignals struct {
	OpenBackground int
	Blocked        bool
	LastUserPrompt time.Time
}

// Live reads the volatile signals recorded by the last scan.
func (s *Store) Live(ctx context.Context, sessionID string) (LiveSignals, error) {
	signals := LiveSignals{}
	var open, blocked int
	var prompt string
	err := s.db.QueryRowContext(ctx, `SELECT open_background,blocked,last_user_prompt FROM cache_live WHERE session_id=?`, sessionID).Scan(&open, &blocked, &prompt)
	if errors.Is(err, sql.ErrNoRows) {
		return signals, nil
	}
	if err != nil {
		return signals, err
	}
	signals.OpenBackground = open
	signals.Blocked = blocked == 1
	if prompt != "" {
		signals.LastUserPrompt, _ = time.Parse(time.RFC3339Nano, prompt)
	}
	return signals, nil
}

// LiveAll reads all cached live signals in a single query for scheduler ticks.
func (s *Store) LiveAll(ctx context.Context) (map[string]LiveSignals, error) {
	out := map[string]LiveSignals{}
	rows, err := s.db.QueryContext(ctx, `SELECT session_id,open_background,blocked,last_user_prompt FROM cache_live`)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	for rows.Next() {
		var id, prompt string
		var open, blocked int
		if err := rows.Scan(&id, &open, &blocked, &prompt); err != nil {
			return out, err
		}
		sig := LiveSignals{OpenBackground: open, Blocked: blocked == 1}
		if prompt != "" {
			sig.LastUserPrompt, _ = time.Parse(time.RFC3339Nano, prompt)
		}
		out[id] = sig
	}
	return out, rows.Err()
}

// LastMainSteps returns the newest persisted main-agent step per session in one query.
func (s *Store) LastMainSteps(ctx context.Context) (map[string]Step, error) {
	out := map[string]Step{}
	rows, err := s.db.QueryContext(ctx, `
		SELECT c.session_id,c.agent,c.step_uuid,c.model,c.time,c.turn_id,c.input_other,c.input_cache_read,c.input_cache_creation,c.output,c.first_token_ms,c.decode_ms
 FROM (SELECT DISTINCT session_id FROM cache_steps WHERE agent='main') s
 JOIN cache_steps c ON c.rowid = (
  SELECT rowid FROM cache_steps WHERE agent='main' AND session_id=s.session_id ORDER BY time DESC,rowid DESC LIMIT 1)
 `)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	for rows.Next() {
		var step Step
		var at string
		if err := rows.Scan(&step.SessionID, &step.Agent, &step.StepUUID, &step.Model, &at, &step.TurnID, &step.InputOther, &step.InputCacheRead, &step.InputCacheCreation, &step.Output, &step.FirstTokenMS, &step.DecodeMS); err != nil {
			return out, err
		}
		step.At, _ = time.Parse(time.RFC3339Nano, at)
		out[step.SessionID] = step
	}
	return out, rows.Err()
}

// LastMainStep returns the newest persisted main-agent step for a session. It is
// the anchor keepalive uses both for "time since the main agent last called a
// model" and for verifying the next step's input_cache_read.
func (s *Store) LastMainStep(ctx context.Context, sessionID string) (Step, bool, error) {
	step := Step{}
	var at string
	err := s.db.QueryRowContext(ctx, `SELECT session_id,agent,step_uuid,model,time,turn_id,input_other,input_cache_read,input_cache_creation,output,first_token_ms,decode_ms FROM cache_steps WHERE session_id=? AND agent='main' ORDER BY time DESC,rowid DESC LIMIT 1`, sessionID).
		Scan(&step.SessionID, &step.Agent, &step.StepUUID, &step.Model, &at, &step.TurnID, &step.InputOther, &step.InputCacheRead, &step.InputCacheCreation, &step.Output, &step.FirstTokenMS, &step.DecodeMS)
	if errors.Is(err, sql.ErrNoRows) {
		return step, false, nil
	}
	if err != nil {
		return step, false, err
	}
	step.At, _ = time.Parse(time.RFC3339Nano, at)
	return step, true, nil
}

// MainStepsForTurn returns every persisted main-agent step recorded for one
// official turn, oldest first. Keepalive settles a whole keepalive turn with it:
// a probe that called tools or was interrupted still spent every step recorded so
// far, and the earliest step alone decides the cache verdict.
func (s *Store) MainStepsForTurn(ctx context.Context, sessionID, turnID string) ([]Step, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT step_uuid,model,time,input_other,input_cache_read,input_cache_creation,output FROM cache_steps WHERE session_id=? AND agent='main' AND turn_id=? ORDER BY time,rowid`, sessionID, turnID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	steps := []Step{}
	for rows.Next() {
		step := Step{SessionID: sessionID, Agent: "main", TurnID: turnID}
		var at string
		if err = rows.Scan(&step.StepUUID, &step.Model, &at, &step.InputOther, &step.InputCacheRead, &step.InputCacheCreation, &step.Output); err != nil {
			return nil, err
		}
		step.At = parseTime(at)
		steps = append(steps, step)
	}
	return steps, rows.Err()
}

// StepAfter returns the first main-agent step newer than after. keepalive uses it
// to read the step that followed a keepalive message.
func (s *Store) StepAfter(ctx context.Context, sessionID string, after time.Time) (Step, bool, error) {
	step := Step{}
	var at string
	err := s.db.QueryRowContext(ctx, `SELECT session_id,agent,step_uuid,model,time,turn_id,input_other,input_cache_read,input_cache_creation,output,first_token_ms,decode_ms FROM cache_steps WHERE session_id=? AND agent='main' AND time>? ORDER BY time ASC,rowid ASC LIMIT 1`, sessionID, storage.SortableTime(after)).
		Scan(&step.SessionID, &step.Agent, &step.StepUUID, &step.Model, &at, &step.TurnID, &step.InputOther, &step.InputCacheRead, &step.InputCacheCreation, &step.Output, &step.FirstTokenMS, &step.DecodeMS)
	if errors.Is(err, sql.ErrNoRows) {
		return step, false, nil
	}
	if err != nil {
		return step, false, err
	}
	step.At, _ = time.Parse(time.RFC3339Nano, at)
	return step, true, nil
}

var errNoDatabase = errors.New("缓存数据层未初始化")

func (s *Store) ready() error {
	if s == nil || s.db == nil {
		return errNoDatabase
	}
	return nil
}

func parseTime(value string) time.Time {
	if value == "" {
		return time.Time{}
	}
	at, err := time.Parse(time.RFC3339Nano, value)
	if err != nil {
		return time.Time{}
	}
	return at
}

// MainSteps returns every persisted main-agent step for a session in time order.
// Verification uses it to compare the stored set against the raw record file.
func (s *Store) MainSteps(ctx context.Context, sessionID string) ([]Step, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT session_id,agent,step_uuid,model,time,input_other,input_cache_read,input_cache_creation,output,first_token_ms,decode_ms FROM cache_steps WHERE session_id=? AND agent='main' ORDER BY time ASC,rowid ASC`, sessionID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	steps := []Step{}
	for rows.Next() {
		step := Step{}
		var at string
		if err = rows.Scan(&step.SessionID, &step.Agent, &step.StepUUID, &step.Model, &at, &step.InputOther, &step.InputCacheRead, &step.InputCacheCreation, &step.Output, &step.FirstTokenMS, &step.DecodeMS); err != nil {
			return nil, err
		}
		step.At = parseTime(at)
		steps = append(steps, step)
	}
	return steps, rows.Err()
}
