package eventbus

import (
	"context"
	"strings"
	"testing"
	"time"
)

func TestBusSnapshotSupersedeByteBudgetAndClose(t *testing.T) {
	bus := New()
	defer bus.Close()

	seq1 := bus.PublishSnapshot("s:1", "v1")
	seq2 := bus.Publish("s:1", "chunk-1")
	seq3 := bus.PublishSnapshot("s:1", "v2")
	if seq1 != 1 || seq2 != 2 || seq3 != 3 {
		t.Fatalf("sequences = %d,%d,%d", seq1, seq2, seq3)
	}
	if !bus.EntrySuperseded(0) {
		t.Fatalf("expected initial snapshot slot 0 to be superseded")
	}

	page := bus.Poll(context.Background(), 0, []string{"s:1"}, 0)
	if page.Reset || page.Next != 3 || len(page.Events) != 2 || page.Events[1].Value != "v2" {
		t.Fatalf("unexpected poll page: %+v", page)
	}

	// Byte budget eviction zeros unused backing array slots.
	bus2 := New()
	defer bus2.Close()
	bus2.SetLimits(0, 128<<10)
	chunk := strings.Repeat("A", 32<<10)
	for range 8 {
		bus2.Publish("s:2", chunk)
	}
	bus2.mu.Lock()
	kept := bus2.count
	totalBytes := bus2.totalBytes
	full := bus2.events
	for i := kept; i < len(full); i++ {
		slot := bus2.slot(i)
		if full[slot].event.Value != nil || full[slot].bytes != 0 {
			bus2.mu.Unlock()
			t.Fatalf("evicted backing slot %d not zeroed: %+v", slot, full[slot])
		}
	}
	bus2.mu.Unlock()
	if totalBytes > 128<<10 || kept >= 8 {
		t.Fatalf("expected byte eviction: kept=%d totalBytes=%d", kept, totalBytes)
	}

	// Close immediately wakes blocked Poll.
	bus3 := New()
	done := make(chan Page, 1)
	go func() {
		done <- bus3.Poll(context.Background(), 0, []string{"s:3"}, 5*time.Second)
	}()
	time.Sleep(15 * time.Millisecond)
	bus3.Close()
	select {
	case <-done:
	case <-time.After(time.Second):
		t.Fatalf("Close did not wake pending Poll")
	}
}
