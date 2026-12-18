package cache

import (
	"context"
	"fmt"
	"sort"
	"time"

	"enhancedkimi/internal/storage"
)

// Reported states answer "did the provider report cache fields at all?". A zero
// hit rate and an unreported model look identical in the numbers but mean
// different things to a user, so they are never collapsed (plan D4, M2 section 3).
const (
	Reported    = "REPORTED"
	NotReported = "NOT_REPORTED"
	NoSamples   = "NO_SAMPLES"
)

// Default subscription keepalive bounds. Keepalive intervals are fixed at 25m
// inside a 30m window and are never shrunk or disabled from mixed RetentionBucket
// hit rates.
const (
	DefaultSubscriptionWindowMinutes   = 30
	DefaultSubscriptionIntervalMinutes = 25
	DefaultSubscriptionMarginMinutes   = 5
)

// StepCacheCoverage separates the binary cache-read signal (InputCacheRead > 0)
// from explicit context cache coverage (InputCacheRead / totalInput) so callers
// such as keepalive settlement never mistake a tiny partial hit for full-context
// cache preservation.
type StepCacheCoverage struct {
	HasCacheRead bool     `json:"hasCacheRead"`
	Coverage     *float64 `json:"coverage,omitempty"`
	Reported     string   `json:"reported"`
	TotalInput   int64    `json:"totalInput"`
	Output       int64    `json:"output"`
}

// EvaluateStepCacheCoverage computes both the binary InputCacheRead > 0 flag and
// the explicit context cache coverage ratio for one step.
func EvaluateStepCacheCoverage(step Step, reportsCache bool) StepCacheCoverage {
	totalInput := step.InputOther + step.InputCacheRead + step.InputCacheCreation
	cov := StepCacheCoverage{
		HasCacheRead: step.InputCacheRead > 0,
		TotalInput:   totalInput,
		Output:       step.Output,
		Reported:     NoSamples,
	}
	if totalInput <= 0 {
		return cov
	}
	if step.InputCacheRead > 0 || step.InputCacheCreation > 0 || reportsCache {
		ratio := float64(step.InputCacheRead) / float64(totalInput)
		cov.Coverage = &ratio
		cov.Reported = Reported
		return cov
	}
	cov.Reported = NotReported
	return cov
}

// EvaluateTurnCacheCoverage evaluates the earliest main-agent step of a turn for
// prompt cache coverage while summing output tokens across all steps in the turn.
func EvaluateTurnCacheCoverage(steps []Step, reportsCache bool) StepCacheCoverage {
	if len(steps) == 0 {
		return StepCacheCoverage{Reported: NoSamples}
	}
	turnReports := reportsCache
	var totalOutput int64
	for _, s := range steps {
		totalOutput += s.Output
		if s.InputCacheRead > 0 || s.InputCacheCreation > 0 {
			turnReports = true
		}
	}
	cov := EvaluateStepCacheCoverage(steps[0], turnReports)
	cov.Output = totalOutput
	return cov
}

// Speed is the decoding speed sample aggregate. It is derived from
// llmServerDecodeMs, see Step.DecodeMS for the field evidence.
type Speed struct {
	State           string   `json:"state"`
	TokensPerSecond *float64 `json:"tokensPerSecond,omitempty"`
	Samples         int      `json:"samples"`
	Note            string   `json:"note,omitempty"`
}

// Totals is the token aggregate for one dimension (all models or one model).
type Totals struct {
	Steps              int   `json:"steps"`
	InputOther         int64 `json:"inputOther"`
	InputCacheRead     int64 `json:"inputCacheRead"`
	InputCacheCreation int64 `json:"inputCacheCreation"`
	Output             int64 `json:"output"`
	// HitRate is input_cache_read over all input tokens. Nil means it must not be
	// displayed as a number: either nothing was sampled or the provider does not
	// report cache fields.
	HitRate  *float64 `json:"hitRate"`
	Reported string   `json:"reported"`
}

// ModelBreakdown is Totals plus the model identity.
type ModelBreakdown struct {
	Model string `json:"model"`
	Totals
	Speed Speed  `json:"speed"`
	Note  string `json:"note,omitempty"`
}

// Summary answers cache.summary.
type Summary struct {
	GeneratedAt time.Time        `json:"generatedAt"`
	Hour        Totals           `json:"hour"`
	Today       Totals           `json:"today"`
	Models      []ModelBreakdown `json:"models"`
	Speed       Speed            `json:"speed"`
	Quota       Quota            `json:"quota"`
	// ReportingNote explains a global "not reported" state without implying 0%.
	ReportingNote string `json:"reportingNote,omitempty"`
}

// Quota is the allowance sub-object folded into cache.summary. It stays UNKNOWN
// when the official endpoint gives nothing usable.
type Quota struct {
	State  string `json:"state"`
	Source string `json:"source"`
	Note   string `json:"note,omitempty"`
	Value  any    `json:"value,omitempty"`
}

// SessionRow answers one cache.sessions entry.
type SessionRow struct {
	SessionID string `json:"sessionId"`
	Title     string `json:"title"`
	CWD       string `json:"cwd"`
	// Model is the newest model seen in this session, or UNKNOWN.
	Model string `json:"model"`
	// LastRequestAt is the newest main-agent step. It is what "距上次请求 N 分钟"
	// counts from; it deliberately ignores subagent activity.
	LastRequestAt *time.Time `json:"lastRequestAt"`
	IdleMinutes   *float64   `json:"idleMinutes"`
	// Recent is the aggregate over the newest 5 main-agent steps.
	Recent Totals `json:"recent"`
	// ContextTokens estimates how much context the session is carrying: the input
	// side of the newest step.
	ContextTokens  int64  `json:"contextTokens"`
	OpenBackground int    `json:"openBackground"`
	Blocked        bool   `json:"blocked"`
	Reported       string `json:"reported"`
	Note           string `json:"note,omitempty"`
}

// HistoryPoint is one bucket of cache.history.
type HistoryPoint struct {
	Bucket string  `json:"bucket"`
	Totals Totals  `json:"totals"`
	Sub    *Totals `json:"sub,omitempty"`
	Speed  Speed   `json:"speed"`
}

// History answers cache.history.
type History struct {
	TimeBasis string         `json:"timeBasis,omitempty"`
	Range     string         `json:"range"`
	Unit      string         `json:"unit"`
	Points    []HistoryPoint `json:"points"`
	Totals    Totals         `json:"totals"`
}

// RetentionBucket answers one cache.retention row: how the *first* request after
// an idle gap of a given length performed.
type RetentionBucket struct {
	Label   string `json:"label"`
	MinMs   int64  `json:"minMs"`
	MaxMs   int64  `json:"maxMs"`
	Samples int    `json:"samples"`
	// HitRate of the first step after the gap. Nil when no sample is usable.
	HitRate  *float64 `json:"hitRate"`
	Reported string   `json:"reported"`
}

// Retention answers cache.retention. It is the only honest basis for choosing a
// keepalive threshold: it observes how long cache actually survives, and it does
// not turn into a countdown (plan D4).
type Retention struct {
	IdleBuckets []RetentionBucket `json:"idleBuckets"`
	ByModel     []ModelRetention  `json:"byModel,omitempty"`
	Note        string            `json:"note"`
}

// ModelRetention is one row of Retention.ByModel. Models that never reported cache
// fields, and models with too few transitions to describe a cache lifetime, are
// left out: a picker row that only ever says 未上报 is noise, not a choice.
type ModelRetention struct {
	Model       string            `json:"model"`
	IdleBuckets []RetentionBucket `json:"idleBuckets"`
	// Samples is the number of retention transitions attributed to the model.
	Samples int `json:"samples,omitempty"`
	// LastSeen is the model's newest main-agent step; it ranks recent models first.
	LastSeen *time.Time `json:"lastSeen,omitempty"`
}

// retentionBounds are the idle gap buckets from the plan.
var retentionBounds = []struct {
	label string
	min   int64
	max   int64
}{
	{"0–2 分钟", 0, 2 * 60 * 1000},
	{"2–5 分钟", 2 * 60 * 1000, 5 * 60 * 1000},
	{"5–10 分钟", 5 * 60 * 1000, 10 * 60 * 1000},
	{"10–30 分钟", 10 * 60 * 1000, 30 * 60 * 1000},
	{"30 分钟以上", 30 * 60 * 1000, 0},
}

type rowTotals struct {
	steps, read, creation, other, output int64
}

// minModelRetentionSamples keeps one-off models out of the per-model list: a single
// transition describes one session's timing, not how long the model's cache lives.
const minModelRetentionSamples = 2

// modelRecentWindow ranks models used within it above models that stopped being
// used weeks ago, so the picker opens on the models the user is working with.
const modelRecentWindow = 14 * 24 * time.Hour

// modelRetentionAggregate is the per-model state Retention folds while it walks the
// steps: the bucket totals plus what the picker needs to filter and rank the model.
type modelRetentionAggregate struct {
	buckets  []rowTotals
	samples  int
	reported bool
	lastSeen time.Time
}

func (r rowTotals) totals() Totals {
	totals := Totals{
		Steps:              int(r.steps),
		InputOther:         r.other,
		InputCacheRead:     r.read,
		InputCacheCreation: r.creation,
		Output:             r.output,
	}
	totals.Reported, totals.HitRate = reportedOf(r)
	return totals
}

// reportedOf decides the reporting state and hit rate for one aggregate.
//
// A model that has never produced a non-zero cache field is reported as
// NOT_REPORTED: on this machine inputCacheCreation is always 0, and several
// providers report both fields as 0 forever, so a 0% hit rate would be a
// fabricated number. Real low hit rates (magpie deepseek: 3.1%) do produce a
// non-zero read count and therefore do get a number.
func reportedOf(r rowTotals) (string, *float64) {
	if r.steps == 0 {
		return NoSamples, nil
	}
	if r.read == 0 && r.creation == 0 {
		return NotReported, nil
	}
	denominator := r.other + r.read + r.creation
	if denominator <= 0 {
		return NoSamples, nil
	}
	rate := float64(r.read) / float64(denominator)
	return Reported, &rate
}

type speedAggregate struct {
	output   int64
	decodeMS int64
	samples  int
}

func (a speedAggregate) speed() Speed {
	if a.samples == 0 || a.decodeMS <= 0 {
		return Speed{State: NoSamples, Note: "没有可用的解码时长样本"}
	}
	rate := float64(a.output) / (float64(a.decodeMS) / 1000)
	return Speed{State: Reported, TokensPerSecond: &rate, Samples: a.samples}
}

// Add folds one step into the aggregate when the step is a usable speed sample.
// Short steps are excluded: with output <= 20 or decode <= 300ms the quotient is
// noise (the real maximum was 47337 tok/s).
func (a *speedAggregate) add(step Step) {
	if step.Output <= minSpeedOutput || step.DecodeMS <= minSpeedDecodeMS {
		return
	}
	a.output += step.Output
	a.decodeMS += step.DecodeMS
	a.samples++
}

func (r *rowTotals) add(v rowTotals) {
	r.steps += v.steps
	r.read += v.read
	r.creation += v.creation
	r.other += v.other
	r.output += v.output
}

func (a *speedAggregate) merge(v speedAggregate) {
	a.samples += v.samples
	a.output += v.output
	a.decodeMS += v.decodeMS
}

// Only rows with cache activity can establish that a model reports cache use.
// Keep this condition identical to the partial indexes in NewStore.
const cacheSignal = "(input_cache_read > 0 OR input_cache_creation > 0)"

// Summary reads one time range, including the previous day if the last hour
// crosses midnight. Keep unreported input visible on its own model row but
// exclude it from the combined hit-rate denominator.
func (s *Store) Summary(ctx context.Context, now time.Time) (Summary, error) {
	if err := s.ready(); err != nil {
		return Summary{}, err
	}
	reported, err := s.reportedModels(ctx)
	if err != nil {
		return Summary{}, err
	}
	day := storage.SortableTime(time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, now.Location()))
	hour := storage.SortableTime(now.Add(-time.Hour))
	rows, err := s.db.QueryContext(ctx, `SELECT model,time>=?1,time>=?2,COUNT(*),
 SUM(input_cache_read),SUM(input_cache_creation),SUM(input_other),SUM(output),
 COALESCE(SUM(output) FILTER (WHERE output>?3 AND decode_ms>?4),0),
 COALESCE(SUM(decode_ms) FILTER (WHERE output>?3 AND decode_ms>?4),0),
 COUNT(*) FILTER (WHERE output>?3 AND decode_ms>?4)
 FROM cache_steps WHERE time>=?5 AND time<=?6 GROUP BY 1,2,3`, day, hour, minSpeedOutput, minSpeedDecodeMS, min(day, hour), storage.SortableTime(now))
	if err != nil {
		return Summary{}, err
	}
	defer rows.Close()
	type stats struct {
		totals rowTotals
		speed  speedAggregate
	}
	models := map[string]*stats{}
	var today, recent stats
	for rows.Next() {
		var model string
		var isDay, isHour bool
		var t rowTotals
		var speed speedAggregate
		if err := rows.Scan(&model, &isDay, &isHour, &t.steps, &t.read, &t.creation, &t.other, &t.output, &speed.output, &speed.decodeMS, &speed.samples); err != nil {
			return Summary{}, err
		}
		if isDay {
			if models[model] == nil {
				models[model] = &stats{}
			}
			models[model].totals.add(t)
			models[model].speed.merge(speed)
		}
		if !reported[model] {
			t.other = 0
		}
		if isDay {
			today.totals.add(t)
			today.speed.merge(speed)
		}
		if isHour {
			recent.totals.add(t)
			recent.speed.merge(speed)
		}
	}
	if err := rows.Err(); err != nil {
		return Summary{}, err
	}
	summary := Summary{GeneratedAt: now.UTC(), Hour: recent.totals.totals(), Today: today.totals.totals(), Speed: today.speed.speed(), Models: make([]ModelBreakdown, 0, len(models))}
	if recent.speed.samples > 0 {
		summary.Speed = recent.speed.speed()
	}
	if summary.Today.Reported == NotReported && summary.Hour.Reported == NotReported {
		summary.ReportingNote = "今日所有模型都未上报缓存命中数据，因此不显示命中率，也不按 0% 处理。"
	}
	for model, v := range models {
		row := ModelBreakdown{Model: model, Totals: v.totals.totals(), Speed: Speed{State: NoSamples}}
		if v.speed.samples > 0 {
			row.Speed = v.speed.speed()
		}
		if row.Reported == NotReported {
			row.Note = "供应商未上报缓存数据"
		}
		summary.Models = append(summary.Models, row)
	}
	sort.Slice(summary.Models, func(i, j int) bool {
		a, b := summary.Models[i], summary.Models[j]
		if a.Steps == b.Steps {
			return a.Model > b.Model
		}
		return a.Steps > b.Steps
	})
	return summary, nil
}

// Sessions lists recently active sessions newest first.
func (s *Store) Sessions(ctx context.Context, now time.Time, limit int) ([]SessionRow, error) {
	if limit <= 0 || limit > 100 {
		limit = 20
	}
	return s.sessions(ctx, now, limit)
}

// AllSessions returns the same projection without pagination for verification.
func (s *Store) AllSessions(ctx context.Context, now time.Time) ([]SessionRow, error) {
	return s.sessions(ctx, now, -1)
}

func (s *Store) sessions(ctx context.Context, now time.Time, limit int) ([]SessionRow, error) {
	if err := s.ready(); err != nil {
		return nil, err
	}
	// One reverse index seek per session. SQLite sorts NULL last in DESC order.
	rows, err := s.db.QueryContext(ctx, `SELECT s.session_id,s.title,s.cwd,
 COALESCE(l.open_background,0),COALESCE(l.blocked,0)
 FROM cache_sessions s LEFT JOIN cache_live l ON l.session_id=s.session_id
 ORDER BY (SELECT time FROM cache_steps WHERE session_id=s.session_id AND agent='main'
 ORDER BY time DESC,rowid DESC LIMIT 1) DESC,s.updated_at DESC,s.scanned_at DESC LIMIT ?`, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	result := []SessionRow{}
	for rows.Next() {
		var row SessionRow
		if err := rows.Scan(&row.SessionID, &row.Title, &row.CWD, &row.OpenBackground, &row.Blocked); err != nil {
			return nil, err
		}
		result = append(result, row)
	}
	if rows.Err() != nil || len(result) == 0 {
		return result, rows.Err()
	}
	reported, err := s.reportedModels(ctx)
	if err != nil {
		return nil, err
	}
	for i := range result {
		if err := s.fillSession(ctx, &result[i], now, reported); err != nil {
			return nil, err
		}
	}
	return result, nil
}

// The first of the latest five steps supplies the last request and context
// length. The other four only contribute to the combined hit rate.
func (s *Store) fillSession(ctx context.Context, row *SessionRow, now time.Time, reported map[string]bool) error {
	rows, err := s.db.QueryContext(ctx, `SELECT time,model,input_cache_read,input_cache_creation,input_other,output
 FROM cache_steps WHERE session_id=? AND agent='main' ORDER BY time DESC,rowid DESC LIMIT 5`, row.SessionID)
	if err != nil {
		return err
	}
	defer rows.Close()
	var recent rowTotals
	for rows.Next() {
		var at, model string
		t := rowTotals{steps: 1}
		if err := rows.Scan(&at, &model, &t.read, &t.creation, &t.other, &t.output); err != nil {
			return err
		}
		if recent.steps == 0 {
			last := parseTime(at)
			idle := now.Sub(last).Minutes()
			row.LastRequestAt, row.IdleMinutes = &last, &idle
			row.Model = model
			row.ContextTokens = t.other + t.read + t.creation
		}
		if !reported[model] {
			t.other = 0
		}
		recent.add(t)
	}
	row.Recent = recent.totals()
	row.Reported = row.Recent.Reported
	if row.Reported == NotReported {
		row.Note = "供应商未上报缓存数据"
	}
	return rows.Err()
}

// reportedModels returns the set of models that ever reported a cache field.
// Aggregates exclude input_other from every other model, so a provider that does
// not report cache usage cannot look like a 0% hit rate. The synthetic UNKNOWN
// model is never treated as reporting: one unattributed row with a non-zero read
// must not turn every later unattributed row into a real cache miss.
func (s *Store) reportedModels(ctx context.Context) (map[string]bool, error) {
	// Seek to the next distinct key instead of scanning every step for each
	// dashboard request. Old read-only databases may lack the index or rollup.
	var indexed, rollup bool
	if err := s.db.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE name='cache_steps_reported'),
 EXISTS(SELECT 1 FROM sqlite_master WHERE name='cache_hourly_rollup')`).Scan(&indexed, &rollup); err != nil {
		return nil, err
	}
	query := `SELECT DISTINCT model FROM cache_steps WHERE ` + cacheSignal
	if indexed {
		query = `WITH RECURSIVE keys(model) AS (
 SELECT min(model) FROM cache_steps WHERE ` + cacheSignal + `
 UNION ALL SELECT (SELECT min(model) FROM cache_steps WHERE ` + cacheSignal + ` AND model>keys.model)
 FROM keys WHERE model IS NOT NULL)
 SELECT model FROM keys WHERE model IS NOT NULL`
	}
	if rollup {
		query += ` UNION SELECT model FROM cache_hourly_rollup WHERE ` + cacheSignal
	}
	rows, err := s.db.QueryContext(ctx, query)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	reported := map[string]bool{}
	for rows.Next() {
		var model string
		if err = rows.Scan(&model); err != nil {
			return nil, err
		}
		if model != "" && model != ModelUnknown {
			reported[model] = true
		}
	}
	return reported, rows.Err()
}

// History aggregates by hour or day over one of the three accepted ranges.
func (s *Store) History(ctx context.Context, now time.Time, span string) (History, error) {
	if err := s.ready(); err != nil {
		return History{}, err
	}
	unit := "hour"
	window := 24 * time.Hour
	switch span {
	case "", "24h":
		span, unit, window = "24h", "hour", 24*time.Hour
	case "7d":
		unit, window = "day", 7*24*time.Hour
	case "30d":
		unit, window = "day", 30*24*time.Hour
	default:
		return History{}, errInvalidRange
	}
	from := now.Add(-window)
	format := "2006-01-02"
	cursor := time.Date(from.Year(), from.Month(), from.Day(), 0, 0, 0, 0, from.Location())
	if unit == "hour" {
		format = "2006-01-02T15:00"
		cursor = from.Add(-time.Duration(from.Minute())*time.Minute - time.Duration(from.Second())*time.Second - time.Duration(from.Nanosecond()))
	}
	type bucket struct {
		total, sub rowTotals
		speed      speedAggregate
	}
	byLabel := map[string]*bucket{}
	order := []string{}
	for !cursor.After(now) {
		label := cursor.Format(format)
		if byLabel[label] == nil {
			order = append(order, label)
			byLabel[label] = &bucket{}
		}
		if unit == "hour" {
			cursor = cursor.Add(time.Hour)
		} else {
			cursor = cursor.AddDate(0, 0, 1)
		}
	}
	reported, err := s.reportedModels(ctx)
	if err != nil {
		return History{}, err
	}

	// Both sides of an hourly archival move must come from the same SQLite
	// snapshot. Otherwise concurrent pruning can count one step twice.
	query := `SELECT time,agent,model,1,input_cache_read,input_cache_creation,input_other,output,decode_ms,0,0
 FROM cache_steps WHERE time>=?1 AND time<=?2`
	args := []any{storage.SortableTime(from), storage.SortableTime(now)}
	var hourly bool
	if err := s.db.QueryRowContext(ctx, "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name='cache_hourly_rollup')").Scan(&hourly); err != nil {
		return History{}, err
	}
	if hourly {
		query += ` UNION ALL SELECT hour_utc,agent,model,steps,input_cache_read,input_cache_creation,input_other,output,
 speed_decode_ms,speed_output,speed_samples FROM cache_hourly_rollup WHERE hour_utc>=?3 AND hour_utc<=?2`
		args = append(args, storage.SortableTime(from.UTC().Truncate(time.Hour)))
	}
	rows, err := s.db.QueryContext(ctx, query, args...)
	if err != nil {
		return History{}, err
	}
	defer rows.Close()
	var total rowTotals
	for rows.Next() {
		var at, agent, model string
		var t rowTotals
		var speed speedAggregate
		if err = rows.Scan(&at, &agent, &model, &t.steps, &t.read, &t.creation, &t.other, &t.output, &speed.decodeMS, &speed.output, &speed.samples); err != nil {
			return History{}, err
		}
		b := byLabel[parseTime(at).In(now.Location()).Format(format)]
		if b == nil {
			continue
		}
		if !reported[model] {
			t.other = 0
		}
		b.total.add(t)
		total.add(t)
		if agent != "" && agent != "main" {
			b.sub.add(t)
		}
		if speed.samples > 0 {
			b.speed.merge(speed)
		} else if t.steps == 1 {
			b.speed.add(Step{Output: t.output, DecodeMS: speed.decodeMS})
		}
	}
	if err := rows.Err(); err != nil {
		return History{}, err
	}
	points := make([]HistoryPoint, 0, len(order))
	for _, label := range order {
		b := byLabel[label]
		point := HistoryPoint{Bucket: label, Totals: b.total.totals(), Speed: Speed{State: NoSamples}}
		if b.total.steps > 0 {
			point.Speed = b.speed.speed()
		}
		if b.sub.steps > 0 {
			sub := b.sub.totals()
			point.Sub = &sub
		}
		points = append(points, point)
	}
	return History{Range: span, Unit: unit, Points: points, Totals: total.totals()}, nil
}

// Retention measures the hit rate of the first request after an idle gap. This is
// the only honest way to help a user pick a keepalive threshold: it never turns
// into a countdown, because the real TTL is not published (plan D4).
func (s *Store) Retention(ctx context.Context, now time.Time) (Retention, error) {
	if err := s.ready(); err != nil {
		return Retention{}, err
	}
	// The overall buckets use the same rule as the per-model rows: only models
	// that actually report cache fields contribute samples and uncached input.
	aggregates := make([]rowTotals, len(retentionBounds))
	reportedModelsForRetention, err := s.reportedModels(ctx)
	if err != nil {
		return Retention{}, err
	}
	byModel := make(map[string]*modelRetentionAggregate)
	rows, err := s.db.QueryContext(ctx, `SELECT session_id,time,model,input_cache_read,input_cache_creation,input_other FROM cache_steps WHERE agent='main' ORDER BY session_id,time ASC`)
	if err != nil {
		return Retention{}, err
	}
	defer rows.Close()
	var previousSession, previousModel string
	var previousTime time.Time
	for rows.Next() {
		var sessionID, at, model string
		var read, creation, other int64
		if err = rows.Scan(&sessionID, &at, &model, &read, &creation, &other); err != nil {
			return Retention{}, err
		}
		parsed := parseTime(at)
		if parsed.IsZero() {
			continue
		}
		var aggregate *modelRetentionAggregate
		if model != "" && model != ModelUnknown {
			aggregate = byModel[model]
			if aggregate == nil {
				aggregate = &modelRetentionAggregate{buckets: make([]rowTotals, len(retentionBounds))}
				byModel[model] = aggregate
			}
			if parsed.After(aggregate.lastSeen) {
				aggregate.lastSeen = parsed
			}
		}
		if previousSession == sessionID && !previousTime.IsZero() {
			gap := parsed.Sub(previousTime).Milliseconds()
			for index, bound := range retentionBounds {
				if gap < bound.min || (bound.max > 0 && gap >= bound.max) {
					continue
				}
				// Bucket samples follow the same rule as the per-model rows: only a
				// model that reports cache fields is a real cache sample. Counting an
				// unreported model here would inflate the sample count the UI shows
				// next to the hit rate while contributing nothing to the rate itself.
				if reportedModelsForRetention[model] {
					addRetentionSample(&aggregates[index], read, creation, other)
				}
				if aggregate != nil && model == previousModel {
					addRetentionSample(&aggregate.buckets[index], read, creation, other)
					aggregate.samples++
					// Only a sample with real cache activity proves the provider reports
					// cache fields for this model; otherwise every bucket says 未上报.
					if read > 0 || creation > 0 {
						aggregate.reported = true
					}
				}
				break
			}
		}
		previousSession, previousModel, previousTime = sessionID, model, parsed
	}
	if err = rows.Err(); err != nil {
		return Retention{}, err
	}
	models := make([]ModelRetention, 0, len(byModel))
	for model, aggregate := range byModel {
		if aggregate.samples < minModelRetentionSamples || !aggregate.reported {
			continue
		}
		lastSeen := aggregate.lastSeen
		models = append(models, ModelRetention{
			Model:       model,
			IdleBuckets: retentionBuckets(aggregate.buckets, true),
			Samples:     aggregate.samples,
			LastSeen:    &lastSeen,
		})
	}
	// Recently used models come first, then the ones with more samples, then the
	// newer last step; the name tie-break keeps the list deterministic.
	cutoff := now.Add(-modelRecentWindow)
	sort.Slice(models, func(i, j int) bool {
		recentI, recentJ := models[i].LastSeen.After(cutoff), models[j].LastSeen.After(cutoff)
		if recentI != recentJ {
			return recentI
		}
		if models[i].Samples != models[j].Samples {
			return models[i].Samples > models[j].Samples
		}
		if !models[i].LastSeen.Equal(*models[j].LastSeen) {
			return models[i].LastSeen.After(*models[j].LastSeen)
		}
		return models[i].Model < models[j].Model
	})
	return Retention{
		IdleBuckets: retentionBuckets(aggregates, false),
		ByModel:     models,
		Note:        fmt.Sprintf("按主代理两次请求的间隔统计缓存读取比例；总体仅统计保留期内上报过缓存数据的模型（主代理最近 %d 天）。分模型只计入同一会话连续使用同一已知模型的请求，且只列出至少 %d 个样本、上报过缓存数据的模型，最近 %d 天活跃的模型排在前面。", int(mainStepRetention/(24*time.Hour)), minModelRetentionSamples, int(modelRecentWindow/(24*time.Hour))),
	}, nil
}

func addRetentionSample(totals *rowTotals, read, creation, other int64) {
	totals.steps++
	totals.read += read
	totals.creation += creation
	totals.other += other
}

func retentionBuckets(aggregates []rowTotals, knownModel bool) []RetentionBucket {
	buckets := make([]RetentionBucket, 0, len(retentionBounds))
	for index, bound := range retentionBounds {
		totals := aggregates[index]
		state, rate := reportedOf(totals)
		if knownModel && state == NotReported && totals.other > 0 {
			zero := 0.0
			state, rate = Reported, &zero
		}
		buckets = append(buckets, RetentionBucket{
			Label: bound.label, MinMs: bound.min, MaxMs: bound.max,
			Samples: int(totals.steps), HitRate: rate, Reported: state,
		})
	}
	return buckets
}

var errInvalidRange = &rangeError{}

type rangeError struct{}

func (e *rangeError) Error() string { return "历史区间只能是 24h、7d 或 30d" }
