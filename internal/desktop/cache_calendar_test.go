package desktop

import (
	"context"
	"testing"
	"time"
)

func TestDesktopHistoryUsesLocalCalendar(t *testing.T) {
	svc := newTestExtBridgeService(t, t.TempDir())
	at := time.Date(2026, 12, 18, 0, 15, 0, 0, time.Local)
	h, err := svc.cacheHistory(context.Background(), at.UTC(), "24h")
	if err != nil || h.TimeBasis != "local" || len(h.Points) == 0 || h.Points[len(h.Points)-1].Bucket != "2026-12-18T00:00" {
		t.Fatalf("expected local midnight, got %+v (%v)", h, err)
	}
}
