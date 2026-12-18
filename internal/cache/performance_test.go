package cache

import (
	"context"
	"enhancedkimi/internal/storage"
	"fmt"
	"path/filepath"
	"testing"
	"time"
)

// Repeatable dashboard workload without user records. Seed outside the timers.
func BenchmarkCacheDashboard(b *testing.B) {
	ctx := context.Background()
	now := time.Date(2026, 12, 17, 15, 20, 0, 0, time.UTC)
	db, err := storage.Open(filepath.Join(b.TempDir(), "metrics.db"))
	if err != nil {
		b.Fatal(err)
	}
	defer db.Close()
	s, err := NewStore(db, "")
	if err != nil {
		b.Fatal(err)
	}
	const count = 120
	for i := range count {
		id := fmt.Sprintf("session-%03d", i)
		if _, err := db.Exec("INSERT INTO cache_sessions(session_id) VALUES(?)", id); err != nil {
			b.Fatal(err)
		}
		steps := make([]Step, 400)
		for j := range steps {
			steps[j] = Step{Agent: "main", StepUUID: fmt.Sprint(j), Model: fmt.Sprintf("model-%d", i%8), At: now.Add(-time.Duration(i+j*count) * 30 * time.Second), InputOther: 90, InputCacheRead: 120, Output: 60, DecodeMS: 900}
		}
		if err := s.insertSteps(ctx, id, steps); err != nil {
			b.Fatal(err)
		}
	}
	for _, tc := range []struct {
		name string
		run  func() error
	}{
		{"Overview", func() error { _, err := s.Summary(ctx, now); return err }},
		{"Sessions20", func() error { _, err := s.Sessions(ctx, now, 20); return err }},
		{"Latest", func() error { _, err := s.LastMainSteps(ctx); return err }},
		{"IdlePrune", func() error { return s.Prune(ctx, now) }},
	} {
		b.Run(tc.name, func(b *testing.B) {
			b.ReportAllocs()
			for b.Loop() {
				if err := tc.run(); err != nil {
					b.Fatal(err)
				}
			}
		})
	}
}
