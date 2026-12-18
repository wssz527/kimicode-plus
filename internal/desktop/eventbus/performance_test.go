package eventbus

import (
	"context"
	"testing"
)

func BenchmarkPublishFull(b *testing.B) {
	bus := New()
	for range DefaultMaxEvents {
		bus.Publish("progress", 1)
	}
	b.ReportAllocs()
	for b.Loop() {
		bus.Publish("progress", 1)
	}
}

func BenchmarkStreamSnapshot(b *testing.B) {
	bus := New()
	for range DefaultMaxEvents {
		bus.Publish("other", 1)
	}
	ctx := context.Background()
	cursor := int64(DefaultMaxEvents)
	b.ReportAllocs()
	for b.Loop() {
		bus.PublishSnapshot("session", "delta")
		page := bus.Poll(ctx, cursor, []string{"session"}, 0)
		if page.Reset || len(page.Events) != 1 {
			b.Fatal(page)
		}
		cursor = page.Next
	}
}

func TestWrappedSnapshotOrderAndScopedReset(t *testing.T) {
	b := New()
	b.SetLimits(5, 1024)
	for range 37 {
		b.Publish("filler", 1)
	}
	b.PublishSnapshot("session", "previous")
	b.Publish("session", "approval")
	b.PublishSnapshot("session", "latest")
	b.Publish("other", make([]byte, 2048))
	p := b.Poll(context.Background(), 37, []string{"session"}, 0)
	if p.Reset || p.Next != 41 || len(p.Events) != 2 || p.Events[0].Value != "approval" || p.Events[1].Value != "latest" {
		t.Fatalf("unexpected stream: %+v", p)
	}
	if !b.Poll(context.Background(), 37, []string{"other"}, 0).Reset || !b.Poll(context.Background(), 14, []string{"session"}, 0).Reset {
		t.Fatal("missing gap reset")
	}
	b.SetLimits(2, 0)
	b.Publish("session", "end")
	b.SetLimits(50, 8<<10)
	for range 38 {
		b.Publish("other", 1)
	}
	p = b.Poll(context.Background(), 41, []string{"session"}, 0)
	if p.Reset || len(p.Events) != 1 || p.Events[0].Value != "end" {
		t.Fatalf("lost event through resize: %+v", p)
	}
}
