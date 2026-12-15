package desktop

import (
	"context"
	"encoding/json"
	"fmt"
	"runtime"
	"runtime/debug"
	"strings"
	"sync"
	"testing"
	"unicode/utf8"
	"unsafe"
)

func TestSnapshotRetention(t *testing.T) {
	measure := func(outputLen int) (uint64, SessionView) {
		turns := make([]NativeTurn, 0, 17)
		payload := strings.Repeat("A", outputLen)
		for i := range 16 {
			turns = append(turns, NativeTurn{
				TurnID: fmt.Sprintf("t-old-%d", i),
				Status: "ended",
				Items: []NativeItem{
					{
						ItemID: fmt.Sprintf("tool-%d-0", i),
						Type:   "tool_call",
						Name:   "Shell",
						Status: "ended",
						Output: payload,
					},
					{
						ItemID: fmt.Sprintf("tool-%d-1", i),
						Type:   "tool_call",
						Name:   "ReadFile",
						Status: "ended",
						Output: payload,
					},
				},
			})
		}
		turns = append(turns, NativeTurn{
			TurnID: "t-live",
			Status: "running",
			Items: []NativeItem{
				{
					ItemID: "msg-live",
					Type:   "assistant_message",
					Status: "running",
					Text:   "",
				},
			},
		})
		s := &NativeService{
			bus: NewEventBus(),
			cache: map[string]cachedSession{
				"s": {
					session:    NativeSession{ID: "s", Busy: true, MainTurnActive: true},
					turns:      turns,
					turnsKnown: true,
				},
			},
			agentWatchRefs: map[string]map[string]int{
				"s": {"main": 1},
			},
		}
		defer s.bus.Close()

		var (
			cursor   int64
			lastView SessionView
		)
		for range 128 {
			s.applyFrame(NativeFrame{
				Type:      "item.delta",
				SessionID: "s",
				TurnID:    "t-live",
				ItemID:    "msg-live",
				Field:     "text",
				Delta:     "abcd",
			})
			page := s.bus.Poll(context.Background(), cursor, []string{"session:s"}, 0)
			if page.Reset {
				t.Fatalf("unexpected bus reset at len=%d cursor=%d", outputLen, cursor)
			}
			if len(page.Events) != 1 {
				t.Fatalf("expected 1 snapshot event per poll, got %d", len(page.Events))
			}
			view, ok := page.Events[0].Value.(SessionView)
			if !ok {
				t.Fatalf("expected SessionView event, got %T", page.Events[0].Value)
			}
			lastView = view
			cursor = page.Next
		}

		runtime.GC()
		debug.FreeOSMemory()
		var ms runtime.MemStats
		runtime.ReadMemStats(&ms)
		runtime.KeepAlive(s)
		return ms.HeapAlloc, lastView
	}

	heap20000, view20000 := measure(20000)
	heap20001, view20001 := measure(20001)
	t.Logf("retained HeapAlloc: 20000B=%.2f MiB, 20001B=%.2f MiB",
		float64(heap20000)/(1024*1024), float64(heap20001)/(1024*1024))

	if heap20001 > 16<<20 {
		t.Fatalf("20001B retained heap too large: %.2f MiB (want < 16 MiB)", float64(heap20001)/(1024*1024))
	}
	if heap20001 > heap20000+(8<<20) {
		t.Fatalf("20001B retained heap amplified vs 20000B baseline: 20000B=%.2f MiB 20001B=%.2f MiB",
			float64(heap20000)/(1024*1024), float64(heap20001)/(1024*1024))
	}

	if len(view20000.Messages) != 33 || len(view20001.Messages) != 33 {
		t.Fatalf("unexpected message counts: 20000B=%d 20001B=%d", len(view20000.Messages), len(view20001.Messages))
	}
	wantTrunc := strings.Repeat("A", 20000) + "\n…（内容已截断）"
	msg := view20001.Messages[0]
	if msg.Text != wantTrunc {
		t.Fatalf("unexpected truncated message text len=%d", len(msg.Text))
	}
	outStr, ok := msg.ToolCalls[0].Output.(string)
	if !ok || outStr != wantTrunc {
		t.Fatalf("unexpected truncated tool output type=%T len=%d", msg.ToolCalls[0].Output, len(outStr))
	}
	if unsafe.StringData(msg.Text) != unsafe.StringData(outStr) {
		t.Fatal("expected tool message text and toolCall.Output to share the same truncated string backing")
	}

	// Structured non-string outputs <= 20000 bytes stay structured; > 20000 bytes truncate cleanly.
	smallItems := turnMessages(NativeTurn{
		TurnID: "t-struct-small",
		Status: "ended",
		Items: []NativeItem{{
			ItemID: "tc-small",
			Type:   "tool_call",
			Name:   "Inspect",
			Status: "ended",
			Output: []any{1, "two"},
		}},
	})
	if len(smallItems) != 1 {
		t.Fatalf("expected 1 message, got %d", len(smallItems))
	}
	if gotSlice, ok := smallItems[0].ToolCalls[0].Output.([]any); !ok || len(gotSlice) != 2 {
		t.Fatalf("expected structured []any output to be preserved, got %#v", smallItems[0].ToolCalls[0].Output)
	}
	if smallItems[0].Text != `[1,"two"]` {
		t.Fatalf("expected JSON text for small structured output, got %q", smallItems[0].Text)
	}

	bigStruct := map[string]any{"blob": strings.Repeat("Z", 20050)}
	bigItems := turnMessages(NativeTurn{
		TurnID: "t-struct-big",
		Status: "ended",
		Items: []NativeItem{{
			ItemID: "tc-big",
			Type:   "tool_call",
			Name:   "Inspect",
			Status: "ended",
			Output: bigStruct,
		}},
	})
	bigOutStr, ok := bigItems[0].ToolCalls[0].Output.(string)
	if !ok || !strings.HasSuffix(bigOutStr, "\n…（内容已截断）") {
		t.Fatalf("expected oversized structured output to truncate to string, got %T", bigItems[0].ToolCalls[0].Output)
	}
	if bigItems[0].Text != bigOutStr || unsafe.StringData(bigItems[0].Text) != unsafe.StringData(bigOutStr) {
		t.Fatal("expected oversized structured message text and toolCall.Output to share truncated string")
	}
}

func TestEventBusPublishSnapshotSupersedesAndPreservesOrder(t *testing.T) {
	bus := NewEventBus()
	defer bus.Close()

	v1 := SessionView{Phase: "running", Session: NativeSession{ID: "s1", Title: "v1"}}
	v2 := SessionView{Phase: "running", Session: NativeSession{ID: "s1", Title: "v2"}}
	v3 := SessionView{Phase: "idle", Session: NativeSession{ID: "s1", Title: "v3"}}

	seq1 := bus.PublishSnapshot("session:s1", v1)
	seq2 := bus.Publish("session:s1", map[string]any{"type": "task.output", "offset": int64(0), "text": "chunk1"})
	seq3 := bus.PublishSnapshot("session:s1", v2)
	seq4 := bus.Publish("session:s1", map[string]any{"type": "task.output", "offset": int64(6), "text": "chunk2"})
	seq5 := bus.PublishSnapshot("session:s1", v3)

	if seq1 != 1 || seq2 != 2 || seq3 != 3 || seq4 != 4 || seq5 != 5 {
		t.Fatalf("unexpected sequences: %d %d %d %d %d", seq1, seq2, seq3, seq4, seq5)
	}

	// Slow reader from 0 receives both non-snapshot task.output chunks in exact order + only latest snapshot v3.
	page0 := bus.Poll(context.Background(), 0, []string{"session:s1"}, 0)
	if page0.Reset || page0.Next != 5 || len(page0.Events) != 3 {
		t.Fatalf("unexpected page from 0: reset=%v next=%d len=%d", page0.Reset, page0.Next, len(page0.Events))
	}
	if page0.Events[0].Sequence != 2 || page0.Events[1].Sequence != 4 || page0.Events[2].Sequence != 5 {
		t.Fatalf("unexpected event sequence order: %+v", page0.Events)
	}
	if got := page0.Events[2].Value.(SessionView); got.Session.Title != "v3" {
		t.Fatalf("expected latest snapshot v3, got %+v", got.Session)
	}

	// Reader who already saw seq 1 still gets chunk1, chunk2, v3 without Reset.
	page1 := bus.Poll(context.Background(), 1, []string{"session:s1"}, 0)
	if page1.Reset || page1.Next != 5 || len(page1.Events) != 3 {
		t.Fatalf("unexpected page from 1: reset=%v next=%d len=%d", page1.Reset, page1.Next, len(page1.Events))
	}

	// Superseded entries must release their Value references and contribute 0 bytes.
	bus.mu.Lock()
	if !bus.events[0].superseded || bus.events[0].event.Value != nil || bus.events[0].bytes != 0 {
		bus.mu.Unlock()
		t.Fatalf("seq1 was not cleanly superseded: %+v", bus.events[0])
	}
	if !bus.events[2].superseded || bus.events[2].event.Value != nil || bus.events[2].bytes != 0 {
		bus.mu.Unlock()
		t.Fatalf("seq3 was not cleanly superseded: %+v", bus.events[2])
	}
	bus.mu.Unlock()

	// Unrelated activity events must survive rapid snapshot bursts without being evicted by byte budget.
	bus.Publish("activity", &activityEvent{Type: "turn.started", SessionID: "s1"})
	largeView := SessionView{
		Phase: "running",
		Messages: []NativeMessage{{
			ID:   "m1",
			Role: "tool",
			Text: strings.Repeat("X", 20000),
		}},
	}
	for range 500 {
		bus.PublishSnapshot("session:s1", largeView)
	}
	actPage := bus.Poll(context.Background(), 5, []string{"activity"}, 0)
	if actPage.Reset || len(actPage.Events) != 1 {
		t.Fatalf("activity event should survive snapshot storm without reset: reset=%v len=%d", actPage.Reset, len(actPage.Events))
	}
}

func TestEventBusByteBudgetEvictsAndZerosBackingArray(t *testing.T) {
	bus := NewEventBus()
	defer bus.Close()
	bus.maxBytes = 256 << 10

	chunk := strings.Repeat("B", 64<<10)
	for i := range 10 {
		bus.Publish("session:s-budget", map[string]any{
			"type":   "task.output",
			"offset": int64(i * len(chunk)),
			"text":   chunk,
		})
	}

	bus.mu.Lock()
	totalBytes := bus.totalBytes
	kept := len(bus.events)
	fullSlice := bus.events[:cap(bus.events)]
	for i := kept; i < len(fullSlice); i++ {
		if fullSlice[i].event.Value != nil || fullSlice[i].bytes != 0 {
			bus.mu.Unlock()
			t.Fatalf("evicted backing array slot %d was not zeroed: %+v", i, fullSlice[i])
		}
	}
	bus.mu.Unlock()

	if totalBytes > 256<<10 {
		t.Fatalf("totalBytes %d exceeded maxBytes %d", totalBytes, 256<<10)
	}
	if kept < 1 || kept >= 10 {
		t.Fatalf("expected byte budget to evict older chunks while keeping newest, kept=%d", kept)
	}

	// Slow cursor behind oldest-1 must signal Reset=true.
	page := bus.Poll(context.Background(), 0, []string{"session:s-budget"}, 0)
	if !page.Reset || page.Next != 10 {
		t.Fatalf("expected Reset=true and Next=10 for evicted cursor, got reset=%v next=%d", page.Reset, page.Next)
	}
}

func TestRenderedTurnCacheInvalidation(t *testing.T) {
	s := &NativeService{
		bus: NewEventBus(),
		cache: map[string]cachedSession{
			"s": {
				session: NativeSession{ID: "s", Busy: true, MainTurnActive: true},
				turns: []NativeTurn{
					{
						TurnID: "t1",
						Status: "ended",
						Items: []NativeItem{
							{ItemID: "i1", Type: "assistant_message", Status: "ended", Text: "initial-v1"},
						},
					},
					{
						TurnID: "t2",
						Status: "running",
						Items: []NativeItem{
							{ItemID: "i2", Type: "assistant_message", Status: "running", Text: "live"},
						},
					},
				},
				turnsKnown: true,
			},
		},
		agentWatchRefs: map[string]map[string]int{"s": {"main": 1}},
	}
	defer s.bus.Close()

	// Seed renderedTurns via a delta on t2.
	s.applyFrame(NativeFrame{Type: "item.delta", SessionID: "s", TurnID: "t2", ItemID: "i2", Field: "text", Delta: "!"})
	s.mu.Lock()
	if _, cached := s.cache["s"].renderedTurns["t1"]; !cached {
		s.mu.Unlock()
		t.Fatal("expected historical turn t1 to be cached in renderedTurns")
	}
	s.mu.Unlock()

	// 1) item.updated on historical turn t1 must invalidate cache.
	s.applyFrame(NativeFrame{
		Type:      "item.updated",
		SessionID: "s",
		TurnID:    "t1",
		ItemID:    "i1",
		Set:       json.RawMessage(`{"text":"updated-v2"}`),
	})
	s.mu.Lock()
	view := sessionViewFromCacheWithOrigins(s.cache["s"], s.cache["s"].turnOrigins)
	s.mu.Unlock()
	if view.Messages[0].Text != "updated-v2" {
		t.Fatalf("expected item.updated to invalidate t1 cache, got %q", view.Messages[0].Text)
	}

	// 2) item.ended on historical turn t1 must invalidate cache.
	s.applyFrame(NativeFrame{
		Type:      "item.ended",
		SessionID: "s",
		TurnID:    "t1",
		Item:      NativeItem{ItemID: "i1", Type: "assistant_message", Status: "ended", Text: "ended-v3"},
	})
	s.mu.Lock()
	view = sessionViewFromCacheWithOrigins(s.cache["s"], s.cache["s"].turnOrigins)
	s.mu.Unlock()
	if view.Messages[0].Text != "ended-v3" {
		t.Fatalf("expected item.ended to invalidate t1 cache, got %q", view.Messages[0].Text)
	}

	// 3) turnOrigins changes must apply without mutating cached base messages.
	origin := &NativeTurnOrigin{Kind: "keepalive_probe", IntentID: "intent-1"}
	s.mu.Lock()
	withOrigin := sessionViewFromCacheWithOrigins(s.cache["s"], map[string]*NativeTurnOrigin{"t1": origin})
	withoutOrigin := sessionViewFromCacheWithOrigins(s.cache["s"], nil)
	s.mu.Unlock()
	if withOrigin.Messages[0].Origin == nil || withOrigin.Messages[0].Origin.Kind != "keepalive_probe" {
		t.Fatalf("expected origin on t1 message, got %+v", withOrigin.Messages[0].Origin)
	}
	if withoutOrigin.Messages[0].Origin != nil {
		t.Fatalf("cached turn message leaked origin into subsequent view: %+v", withoutOrigin.Messages[0].Origin)
	}

	// 4) turn.ended on t2 with Error must populate error message cleanly.
	s.applyFrame(NativeFrame{
		Type:      "turn.ended",
		SessionID: "s",
		Turn: NativeTurn{
			TurnID: "t2",
			Status: "failed",
			Error:  &NativeTurnError{Code: "E_TEST", Message: "boom"},
		},
	})
	s.mu.Lock()
	view = sessionViewFromCacheWithOrigins(s.cache["s"], nil)
	s.mu.Unlock()
	if last := view.Messages[len(view.Messages)-1]; last.Role != "error" || last.Text != "boom" {
		t.Fatalf("expected error message for failed turn t2, got %+v", last)
	}

	// 5) turns.removed must remove turn from view and prune renderedTurns.
	s.applyFrame(NativeFrame{Type: "turns.removed", SessionID: "s", TurnIDs: []string{"t1"}})
	s.mu.Lock()
	if _, stillCached := s.cache["s"].renderedTurns["t1"]; stillCached {
		s.mu.Unlock()
		t.Fatal("expected removed turn t1 to be pruned from renderedTurns")
	}
	view = sessionViewFromCacheWithOrigins(s.cache["s"], nil)
	s.mu.Unlock()
	for _, m := range view.Messages {
		if m.TurnID == "t1" {
			t.Fatalf("removed turn t1 still present in view: %+v", m)
		}
	}

	// 6) Concurrent applyFrame + sessionViewFromCacheWithOrigins must be race-free.
	var wg sync.WaitGroup
	wg.Add(2)
	go func() {
		defer wg.Done()
		for i := range 100 {
			s.applyFrame(NativeFrame{
				Type:      "turn.started",
				SessionID: "s",
				Turn: NativeTurn{
					TurnID: fmt.Sprintf("t-race-%d", i%4),
					Status: "running",
					Items:  []NativeItem{{ItemID: "m", Type: "assistant_message", Text: "x"}},
				},
			})
			s.applyFrame(NativeFrame{
				Type:      "item.delta",
				SessionID: "s",
				TurnID:    fmt.Sprintf("t-race-%d", i%4),
				ItemID:    "m",
				Field:     "text",
				Delta:     "y",
			})
		}
	}()
	go func() {
		defer wg.Done()
		for range 100 {
			s.mu.Lock()
			snap := s.cache["s"]
			s.mu.Unlock()
			_ = sessionViewFromCacheWithOrigins(snap, snap.turnOrigins)
		}
	}()
	wg.Wait()
}

func TestAppendDeltaAndCompactCachedItemBounds(t *testing.T) {
	// 1) Streaming deltas into output, input_text, reasoning, and assistant text must cap cleanly on UTF-8 boundaries.
	chunk := strings.Repeat("你a", 256) // 1024 bytes (3+1 bytes per repeat)
	toolItem := NativeItem{ItemID: "tc1", Type: "tool_call", Name: "Shell", Status: "running"}
	asstItem := NativeItem{ItemID: "a1", Type: "assistant_message", Status: "running"}
	for range 500 {
		toolItem.appendDelta("output", chunk)
		toolItem.appendDelta("input_text", chunk)
		asstItem.appendDelta("text", chunk)
		asstItem.appendDelta("reasoning", chunk)
	}
	outStr := toolItem.Output.(string)
	for name, val := range map[string]string{
		"output":     outStr,
		"input_text": toolItem.InputText,
		"text":       asstItem.Text,
		"reasoning":  asstItem.Reasoning,
	} {
		if len(val) > cachedItemRawMaxBytes {
			t.Fatalf("%s exceeded cap: len=%d > %d", name, len(val), cachedItemRawMaxBytes)
		}
		if len(val) <= cachedItemDisplayLimit {
			t.Fatalf("%s fell below display limit: len=%d <= %d", name, len(val), cachedItemDisplayLimit)
		}
		if !utf8.ValidString(val) {
			t.Fatalf("%s is not valid UTF-8 after bounded delta", name)
		}
		if got := boundedText(val, cachedItemDisplayLimit); !strings.HasSuffix(got, "\n…（内容已截断）") {
			t.Fatalf("%s lost truncation suffix", name)
		}
	}

	// 2) user_message text must NOT be truncated by appendDelta or compactCachedItem (needed intact for 429 retry).
	longPrompt := strings.Repeat("U", 25000)
	userItem := NativeItem{ItemID: "u1", Type: "user_message", Status: "ended", Text: longPrompt}
	userItem.appendDelta("text", "tail")
	compactCachedItem(&userItem, true)
	if len(userItem.Text) != 25004 || !strings.HasSuffix(userItem.Text, "tail") {
		t.Fatalf("user_message text was unexpectedly truncated: len=%d", len(userItem.Text))
	}

	// 3) item.Display and item.Input must stay intact on pending non-ended approvals, then clear/compact on end.
	pendingApproval := NativeItem{
		ItemID:        "tool-plan",
		Type:          "tool_call",
		Name:          "plan",
		InteractionID: "inter-1",
		Stage:         "awaiting_approval",
		Status:        "running",
		Input:         strings.Repeat("P", 25000),
		Display:       json.RawMessage(`{"kind":"plan_review","plan":"steps","review":{"state":"pending"}}`),
	}
	compactCachedItem(&pendingApproval, false)
	if len(pendingApproval.Display) == 0 {
		t.Fatal("pending approval Display was stripped prematurely")
	}
	if len(pendingApproval.Input.(string)) != 25000 {
		t.Fatalf("pending approval Input was compacted prematurely: len=%d", len(pendingApproval.Input.(string)))
	}

	compactCachedItem(&pendingApproval, true)
	if pendingApproval.Display != nil {
		t.Fatal("terminal tool_call Display was not cleared")
	}
	if len(pendingApproval.Input.(string)) > cachedItemRawMaxBytes {
		t.Fatalf("terminal tool_call Input was not compacted: len=%d", len(pendingApproval.Input.(string)))
	}
}

func TestSnapshotFrameIsolation(t *testing.T) {
	s := &NativeService{bus: NewEventBus(), cache: map[string]cachedSession{"s": {session: NativeSession{ID: "s"}}}}
	defer s.bus.Close()
	s.applyFrame(NativeFrame{Type: "turn.started", SessionID: "s", Turn: NativeTurn{TurnID: "t", Items: []NativeItem{
		{ItemID: "a", Type: "assistant_message", Attachments: []NativeAttachment{{Name: "old"}}, ToolCalls: []NativeToolCall{{Name: "first"}}},
		{ItemID: "b", Type: "tool_call", Stage: "awaiting_approval", InteractionID: "approval", Display: json.RawMessage(`{"kind":"plan_review"}`), Input: strings.Repeat("x", 30000)},
	}}})
	page := s.bus.Poll(context.Background(), 0, []string{"session:s"}, 0)
	before := page.Events[0].Value.(SessionView)
	s.applyFrame(NativeFrame{Type: "item.updated", SessionID: "s", TurnID: "t", ItemID: "a", Set: json.RawMessage(`{"attachments":[{"name":"new"}],"tool_calls":[{"name":"second"}]}`)})
	if before.Messages[0].Attachments[0].Name != "old" || before.Messages[0].ToolCalls[0].Name != "first" {
		t.Error("item patch overwrote an already published event")
	}
	prior := s.cache["s"]
	s.applyFrame(NativeFrame{Type: "turn.ended", SessionID: "s", TurnID: "t"})
	if item := prior.turns[0].Items[1]; len(item.Display) == 0 || len(item.Input.(string)) != 30000 {
		t.Error("ending a turn modified the preceding cache snapshot")
	}
	if item := s.cache["s"].turns[0].Items[1]; item.Display != nil || len(item.Input.(string)) > cachedItemRawMaxBytes {
		t.Error("terminal item was not compacted")
	}
	s.applyFrame(NativeFrame{Type: "item.removed", SessionID: "s", TurnID: "t", ItemID: "b"})
	items := s.cache["s"].turns[0].Items
	for _, item := range items[len(items):cap(items)] {
		if item.Input != nil {
			t.Error("removed item retained in slice tail")
		}
	}
}

func TestColdMergeRenderedTurns(t *testing.T) {
	turn := func(id, text string) NativeTurn {
		return NativeTurn{TurnID: id, Items: []NativeItem{{Type: "assistant_message", Text: text}}}
	}
	final := turn("t", "final")
	final.Status = "ended"
	previous := cachedSession{session: NativeSession{ID: "s"}, turns: []NativeTurn{final}}
	s := &NativeService{cache: map[string]cachedSession{"s": previous}, removedTurns: map[string]map[string]bool{"s": {"gone": true}}}
	loaded := cachedSession{session: previous.session, turns: []NativeTurn{turn("gone", "removed"), turn("t", "partial")}}
	reduceSessionState(&loaded)
	populateRenderedTurns(&loaded)
	merged := s.mergeSessionView("s", 1, previous, loaded)
	if _, exists := merged.renderedTurns["gone"]; exists {
		t.Error("filtered turn retained by rendered cache")
	}
	if view := sessionViewFromCache(merged); len(view.Messages) != 1 || view.Messages[0].Text != "final" {
		t.Fatalf("stale render after cold merge: %+v", view.Messages)
	}
}

func TestRetryPromptSurvivesCompaction(t *testing.T) {
	prompt := strings.Repeat("你", 9000)
	for _, kind := range []string{"user", "user_message"} {
		for _, field := range []string{"text", "input_text"} {
			item := NativeItem{Type: kind}
			item.appendDelta(field, prompt)
			compactCachedItem(&item, true)
			snap := snapshotFromCache(cachedSession{turns: []NativeTurn{{Items: []NativeItem{item}, Error: &NativeTurnError{StatusCode: 429}}}})
			if snap.quotaUserText != prompt {
				t.Errorf("%s.%s retained %d of %d bytes", kind, field, len(snap.quotaUserText), len(prompt))
			}
		}
	}
}

func TestEventBusOversizedPayloads(t *testing.T) {
	large := strings.Repeat("x", 65536)
	for name, payload := range map[string]any{
		"text":     SessionView{Messages: []NativeMessage{{Text: large}}},
		"notice":   SessionView{Notices: []NativeNotice{{Detail: large}}},
		"task":     SessionView{Tasks: []NativeTask{{ResultSummary: large}}},
		"metadata": SessionView{Session: NativeSession{Metadata: map[string]any{"nested": []any{[]any{[]any{large}}}}}},
		"activity": &activityEvent{Payload: map[string]any{"tasks": []map[string]any{{"taskId": large}}}},
	} {
		t.Run(name, func(t *testing.T) {
			bus := NewEventBus()
			defer bus.Close()
			bus.maxBytes = 8192
			bus.Publish("other", "keep")
			bus.PublishSnapshot("s", "old")
			seq := bus.PublishSnapshot("s", payload)
			page := bus.Poll(context.Background(), 0, []string{"s"}, 0)
			if bus.totalBytes > bus.maxBytes || !page.Reset || len(page.Events) != 0 || page.Next != seq {
				t.Fatalf("over-budget event retained or lost silently: size=%d reset=%v count=%d next=%d", bus.totalBytes, page.Reset, len(page.Events), page.Next)
			}
			if other := bus.Poll(context.Background(), 0, []string{"other"}, 0); other.Reset || len(other.Events) != 1 {
				t.Error("oversized snapshot displaced unrelated events")
			}
			bus.PublishSnapshot("s", "new")
			if next := bus.Poll(context.Background(), seq, []string{"s"}, 0); next.Reset || len(next.Events) != 1 || next.Events[0].Value != "new" {
				t.Fatalf("failed to resume after reset: %+v", next)
			}
		})
	}
}

func TestBoundedDeltaAndTaskChunkReleaseSource(t *testing.T) {
	payload := strings.Repeat("a", 65535) + "你"
	short := appendBoundedDelta("", payload, cachedItemRawMaxBytes)
	if unsafe.StringData(short) == unsafe.StringData(payload) {
		t.Error("short delta retains full frame")
	}
	s := &NativeService{bus: NewEventBus()}
	defer s.bus.Close()
	s.bus.maxBytes = 8192
	s.applyFrame(NativeFrame{Type: "task.output", SessionID: "s", Offset: 17, Text: payload})
	page := s.bus.Poll(context.Background(), 0, []string{"session:s"}, 0)
	if !page.Reset || len(page.Events) != 1 {
		t.Fatalf("unexpected chunk page: reset=%v len=%d", page.Reset, len(page.Events))
	}
	chunk := page.Events[0].Value.(map[string]any)
	if chunk["offset"] != int64(65535+17) || chunk["text"] != "你" {
		t.Fatalf("bad chunk: %+v", chunk)
	}
	if unsafe.StringData(chunk["text"].(string)) == unsafe.StringData(payload[65535:]) {
		t.Error("last chunk retains full task frame")
	}
}

func TestLiveToolPreviewReuse(t *testing.T) {
	s := &NativeService{bus: NewEventBus(), cache: map[string]cachedSession{"s": {session: NativeSession{ID: "s"}}}}
	defer s.bus.Close()
	output := strings.Repeat("x", 19999) + "你好"
	s.applyFrame(NativeFrame{Type: "turn.started", SessionID: "s", Turn: NativeTurn{TurnID: "t", Items: []NativeItem{
		{ItemID: "tool", Type: "tool_call", Status: "ended", Output: output},
		{ItemID: "json", Type: "tool_call", Status: "ended", Output: map[string]any{"key": "value"}},
		{ItemID: "reply", Type: "assistant_message"},
	}}})
	first := sessionViewFromCache(s.cache["s"])
	s.applyFrame(NativeFrame{Type: "item.delta", SessionID: "s", TurnID: "t", ItemID: "reply", Field: "text", Delta: "next"})
	next := sessionViewFromCache(s.cache["s"])
	for i, want := range []string{boundedText(output, 20000), `{"key":"value"}`} {
		if next.Messages[i].Text != want || unsafe.StringData(first.Messages[i].Text) != unsafe.StringData(next.Messages[i].Text) {
			t.Errorf("tool %d preview changed or rebuilt on unrelated delta", i)
		}
	}
	s.applyFrame(NativeFrame{Type: "item.updated", SessionID: "s", TurnID: "t", ItemID: "tool", Set: json.RawMessage(`{"output":"updated"}`)})
	if got := sessionViewFromCache(s.cache["s"]).Messages[0]; got.Text != "updated" || got.ToolCalls[0].Output != "updated" {
		t.Fatal("stale tool preview after patch")
	}
}

func TestLiveTurnWindow(t *testing.T) {
	s := &NativeService{bus: NewEventBus(), cache: map[string]cachedSession{"s": {session: NativeSession{ID: "s"}}}}
	defer s.bus.Close()
	for i := range 65 {
		id := fmt.Sprint(i)
		s.applyFrame(NativeFrame{Type: "turn.started", SessionID: "s", Turn: NativeTurn{TurnID: id, Items: []NativeItem{{Type: "assistant_message", Text: id}}}})
		s.applyFrame(NativeFrame{Type: "turn.ended", SessionID: "s", TurnID: id})
	}
	cache := s.cache["s"]
	if len(cache.turns) != 50 || len(cache.renderedTurns) != 50 || cache.turns[0].TurnID != "15" || cache.turns[49].TurnID != "64" {
		t.Fatalf("live cache diverged from session.view page: turns=%d rendered=%d", len(cache.turns), len(cache.renderedTurns))
	}
}
