package cache

import (
	"context"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestScanReplaysUncommittedFilesAndKeepsHistoryOnBrokenMetadata(t *testing.T) {
	home := t.TempDir()
	s := newTestStore(t, home)
	now := time.Now().UTC().Truncate(time.Second)
	ctx := context.Background()
	const id = "session_retry"
	for _, agent := range []string{"main", "sub"} {
		writeWire(t, home, id, agent, modelSteps(agent, "test/model", sampleUsage(10, 40, 20, 0), now.Add(-72*time.Hour), 0, time.Hour*71)...)
	}
	if _, err := s.db.Exec(`CREATE TRIGGER fail_once BEFORE INSERT ON cache_live BEGIN SELECT RAISE(ABORT, 'write unavailable'); END`); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Scan(ctx, now, false); err == nil {
		t.Fatal("expected transaction failure")
	}
	if _, err := s.db.Exec("DROP TRIGGER fail_once"); err != nil {
		t.Fatal(err)
	}
	if r, err := s.Scan(ctx, now.Add(time.Second), false); err != nil || r.Skipped {
		t.Fatalf("retry: %+v %v", r, err)
	}
	for _, broken := range []bool{false, true} {
		if broken {
			if err := os.WriteFile(filepath.Join(home, "sessions", "wd_test", id, "state.json"), []byte("{"), 0600); err != nil {
				t.Fatal(err)
			}
			if _, err := s.Scan(ctx, now.Add(time.Minute), true); err != nil {
				t.Fatal(err)
			}
		}
		h, err := s.History(ctx, now.Add(time.Minute), "7d")
		if err != nil || h.Totals.Steps != 4 || h.Totals.Output != 160 {
			t.Fatalf("broken=%v: history %+v, %v", broken, h.Totals, err)
		}
	}
}

func TestSummaryMidnightAndDaylightSavingHistory(t *testing.T) {
	loc, err := time.LoadLocation("America/New_York")
	if err != nil {
		t.Fatal(err)
	}
	now := time.Date(2026, 3, 10, 0, 15, 0, 0, loc)
	s := newTestStore(t, t.TempDir())
	ctx := context.Background()
	steps := []Step{
		{StepUUID: "previous", At: now.Add(-30 * time.Minute), Agent: "main", Model: "known", InputCacheRead: 8, InputOther: 2, Output: 60, DecodeMS: 600},
		{StepUUID: "today", At: now.Add(-time.Minute), Agent: "main", Model: "known", InputOther: 10, Output: 5},
		{StepUUID: "future", At: now.Add(time.Minute), Agent: "main", Model: "known", InputCacheRead: 60, Output: 100},
	}
	if err := s.insertSteps(ctx, "session_dst", steps); err != nil {
		t.Fatal(err)
	}
	summary, err := s.Summary(ctx, now)
	if err != nil || summary.Today.Steps != 1 || summary.Today.InputOther != 10 || summary.Hour.Steps != 2 || summary.Hour.HitRate == nil || *summary.Hour.HitRate != 0.4 || summary.Speed.Samples != 1 {
		t.Fatalf("summary %+v, %v", summary, err)
	}
	h, err := s.History(ctx, now, "7d")
	if err != nil || h.Totals.Steps != 2 || h.Points[len(h.Points)-1].Bucket != "2026-03-10" {
		t.Fatalf("history across spring transition %+v, %v", h, err)
	}
}
