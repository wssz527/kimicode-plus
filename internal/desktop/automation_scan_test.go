package desktop

import (
	"context"
	"net/http"
	"sync/atomic"
	"testing"
	"time"
)

func TestAutomationQuietScanAndEventWake(t *testing.T) {
	var listings atomic.Int32
	home := t.TempDir()
	service, _ := newAutomationTestServiceWithHome(t, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/api/v1/sessions" {
			listings.Add(1)
			writeNativeTestEnvelope(w, map[string]any{"items": []any{nativeTestSession("s1", 0, nil)}})
			return
		}
		writeNativeTestEnvelope(w, map[string]any{})
	}), home)
	service.cancel()
	service.wg.Wait()
	ctx := context.Background()
	settings := defaultAutomationSettings()
	settings.Compaction.Enabled = true
	if err := service.storeAutomationSettings(ctx, settings); err != nil {
		t.Fatal(err)
	}
	now := time.Now().UTC()
	schedule := automationScanSchedule{}
	tick := func(elapsed time.Duration, wantListings int32) {
		t.Helper()
		if err := service.automationScheduledTick(ctx, now.Add(elapsed), &schedule); err != nil {
			t.Fatal(err)
		}
		if got := listings.Load(); got != wantListings {
			t.Fatalf("%s: session scans = %d, want %d", elapsed, got, wantListings)
		}
	}
	tick(0, 1)
	for elapsed := 5 * time.Second; elapsed < 30*time.Second; elapsed += 5 * time.Second {
		tick(elapsed, 1)
	}
	tick(30*time.Second, 2)
	keepAliveFixture{home: home, lastCacheRead: 500}.write(t, "synthetic/test")
	store := service.initializedCacheStore()
	if _, found, err := store.LastMainStep(ctx, "s1"); err != nil || found {
		t.Fatalf("record appeared before the scheduler woke: found=%v err=%v", found, err)
	}
	service.applyFrame(NativeFrame{Type: "turns.removed", SessionID: "s1"})
	select {
	case <-service.automationWake:
		schedule.dirty = true
	default:
		t.Fatal("activity did not wake the scheduler")
	}
	tick(31*time.Second, 3)
	if step, found, err := store.LastMainStep(ctx, "s1"); err != nil || !found || step.StepUUID != "step-main" {
		t.Fatalf("event wake did not parse the new records immediately: step=%+v found=%v err=%v", step, found, err)
	}
	tick(32*time.Second, 3)
	tick(36*time.Second, 4)
	tick(41*time.Second, 4)
}

func TestAutomationQuietScanHonorsPolicyDeadlines(t *testing.T) {
	now := time.Now().UTC().Truncate(time.Second)
	limit := int64(1000)
	session := nativeTestSession("s1", 800, &limit)
	session["updated_at"] = now.Add(-4*time.Minute - 47*time.Second).Format(time.RFC3339)
	var compactions atomic.Int32
	service, _ := newAutomationTestService(t, automationTestSessionHandler(t, session, nil, nil, nil, func(path string, _ map[string]any) {
		if path == "/api/v1/sessions/s1:compact" {
			compactions.Add(1)
		}
	}))
	service.cancel()
	service.wg.Wait()
	ctx := context.Background()
	settings := defaultAutomationSettings()
	settings.Compaction.Enabled = true
	settings.Compaction.IdleMinutes = 5
	if err := service.storeAutomationSettings(ctx, settings); err != nil {
		t.Fatal(err)
	}
	schedule := automationScanSchedule{}
	for _, elapsed := range []time.Duration{0, 5 * time.Second, 10 * time.Second, 15 * time.Second} {
		if err := service.automationScheduledTick(ctx, now.Add(elapsed), &schedule); err != nil {
			t.Fatal(err)
		}
		if elapsed == 0 && !schedule.nextPolicy.Equal(now.Add(13*time.Second)) {
			t.Fatalf("expected the cached session's compaction deadline, got %v", schedule.nextPolicy)
		}
		if elapsed < 15*time.Second && (!schedule.lastScan.Equal(now) || compactions.Load() != 0) {
			t.Fatalf("compaction scanned or ran before its deadline at %s", elapsed)
		}
	}
	if !schedule.lastScan.Equal(now.Add(15*time.Second)) || compactions.Load() != 1 {
		t.Fatalf("deadline did not override quiet scan interval: scan=%v compactions=%d", schedule.lastScan, compactions.Load())
	}
}
