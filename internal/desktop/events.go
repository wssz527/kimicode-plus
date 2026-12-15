package desktop

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"sync"
	"time"
)

type EventSizer interface {
	EventByteSize() int
}

const (
	defaultEventBusMaxEvents = 2000
	defaultEventBusMaxBytes  = 32 << 20
)

type busEntry struct {
	event      Event
	bytes      int
	snapshot   bool
	superseded bool
	oversized  bool
}

type Event struct {
	Sequence int64  `json:"sequence"`
	Scope    string `json:"scope"`
	Value    any    `json:"value"`
}

type EventPage struct {
	Events []Event `json:"events"`
	Next   int64   `json:"next"`
	Reset  bool    `json:"reset,omitempty"`
	BootID string  `json:"bootId,omitempty"`
}

type EventBus struct {
	mu                sync.Mutex
	bootID            string
	next              int64
	events            []busEntry
	totalBytes        int
	maxEvents         int
	maxBytes          int
	latestSnapshotSeq map[string]int64
	notify            chan struct{}
	closed            chan struct{}
	once              sync.Once
}

func newEventBusBootID() string {
	var raw [8]byte
	if _, err := rand.Read(raw[:]); err != nil {
		return fmt.Sprintf("boot-%d", time.Now().UnixNano())
	}
	return "boot-" + hex.EncodeToString(raw[:])
}

func NewEventBus() *EventBus {
	return &EventBus{
		bootID:            newEventBusBootID(),
		maxEvents:         defaultEventBusMaxEvents,
		maxBytes:          defaultEventBusMaxBytes,
		latestSnapshotSeq: map[string]int64{},
		notify:            make(chan struct{}),
		closed:            make(chan struct{}),
	}
}

// Close releases every pending Poll. Event long-polling waits up to the client
// timeout (8-10s), so shutdown must end those waits instead of letting the
// process sit idle until the deadline expires.
func (b *EventBus) Close() {
	b.once.Do(func() {
		b.mu.Lock()
		close(b.closed)
		b.mu.Unlock()
	})
}

// Publish appends one event and returns its sequence. Existing callers use it as
// a statement, so the return value is optional; an activity event that must name
// its own sequence uses it.
func (b *EventBus) Publish(scope string, value any) int64 {
	return b.publish(scope, value, false)
}

// PublishSnapshot appends a full-state snapshot for scope, superseding any
// earlier in-ring snapshot for the same scope so streaming updates do not retain
// redundant historical snapshots while preserving contiguous sequence numbers.
func (b *EventBus) PublishSnapshot(scope string, value any) int64 {
	return b.publish(scope, value, true)
}

func (b *EventBus) publish(scope string, value any, snapshot bool) int64 {
	size := estimateEventBytes(value) + len(scope)
	b.mu.Lock()
	defer b.mu.Unlock()
	maxEvents := b.maxEvents
	if maxEvents <= 0 {
		maxEvents = defaultEventBusMaxEvents
	}
	maxBytes := b.maxBytes
	if maxBytes <= 0 {
		maxBytes = defaultEventBusMaxBytes
	}
	if snapshot {
		if prevSeq, ok := b.latestSnapshotSeq[scope]; ok && len(b.events) > 0 {
			oldest := b.next - int64(len(b.events)) + 1
			idx := int(prevSeq - oldest)
			if idx >= 0 && idx < len(b.events) {
				prev := &b.events[idx]
				if prev.event.Scope == scope && prev.snapshot && !prev.superseded {
					b.totalBytes -= prev.bytes
					prev.event.Scope = ""
					prev.event.Value = nil
					prev.bytes = 0
					prev.superseded = true
				}
			}
		}
	}
	b.next++
	sequence := b.next
	// Keep a cursor gap for the affected scope without flushing unrelated streams.
	oversized := size > maxBytes
	if oversized {
		value, size = nil, 0
	}
	b.events = append(b.events, busEntry{
		event:     Event{Sequence: sequence, Scope: scope, Value: value},
		bytes:     size,
		snapshot:  snapshot,
		oversized: oversized,
	})
	b.totalBytes += size
	if snapshot {
		if b.latestSnapshotSeq == nil {
			b.latestSnapshotSeq = map[string]int64{}
		}
		b.latestSnapshotSeq[scope] = sequence
	}
	drop := 0
	for len(b.events)-drop > maxEvents || (b.totalBytes > maxBytes && drop < len(b.events)) {
		evicted := b.events[drop]
		b.totalBytes -= evicted.bytes
		if evicted.snapshot && !evicted.superseded && b.latestSnapshotSeq[evicted.event.Scope] == evicted.event.Sequence {
			delete(b.latestSnapshotSeq, evicted.event.Scope)
		}
		drop++
	}
	if drop > 0 {
		remaining := len(b.events) - drop
		copy(b.events, b.events[drop:])
		clear(b.events[remaining:])
		b.events = b.events[:remaining]
	}
	close(b.notify)
	b.notify = make(chan struct{})
	return sequence
}

func estimateEventBytes(value any) int {
	return estimateValueBytes(value, 0)
}

func estimateValueBytes(value any, depth int) int {
	if value == nil {
		return 64
	}
	if depth > 64 {
		return defaultEventBusMaxBytes + 1
	}
	switch v := value.(type) {
	case EventSizer:
		if n := v.EventByteSize(); n > 64 {
			return n
		}
		return 64
	case bool, int, int64, float64:
		return 64
	case string:
		return 64 + len(v)
	case []byte:
		return 64 + cap(v)
	case json.RawMessage:
		return 64 + cap(v)
	case []map[string]any:
		total := 64
		for _, el := range v {
			total += estimateValueBytes(el, depth+1)
		}
		return total
	case map[string]any:
		total := 64
		for k, val := range v {
			total += len(k) + estimateValueBytes(val, depth+1)
		}
		return total
	case []any:
		total := 64
		for _, el := range v {
			total += estimateValueBytes(el, depth+1)
		}
		return total
	case *activityEvent:
		if v == nil {
			return 64
		}
		return 256 + len(v.Type) + len(v.SessionID) + len(v.AgentID) + len(v.TurnID) + estimateValueBytes(v.Payload, depth+1)
	case activityEvent:
		return 256 + len(v.Type) + len(v.SessionID) + len(v.AgentID) + len(v.TurnID) + estimateValueBytes(v.Payload, depth+1)
	default:
		return 256
	}
}

func (b *EventBus) Poll(ctx context.Context, after int64, scopes []string, wait time.Duration) EventPage {
	allowed := make(map[string]bool, len(scopes))
	for _, scope := range scopes {
		allowed[scope] = true
	}
	var timer *time.Timer
	for {
		b.mu.Lock()
		oldest := b.next - int64(len(b.events)) + 1
		if after < 0 {
			after = b.next
		}
		page := EventPage{Events: []Event{}, Next: b.next, Reset: after < oldest-1 || after > b.next, BootID: b.bootID}
		// Ring entries have contiguous sequences, so skip the prefix already read.
		start := max(0, min(after, b.next)-oldest+1)
		for _, entry := range b.events[start:] {
			if !entry.superseded && allowed[entry.event.Scope] {
				if entry.oversized {
					page.Reset = true
				} else {
					page.Events = append(page.Events, entry.event)
				}
			}
		}
		notify := b.notify
		closed := b.closed
		b.mu.Unlock()
		if len(page.Events) > 0 || page.Reset || wait <= 0 {
			return page
		}
		select {
		case <-closed:
			return page
		default:
		}
		if timer == nil {
			timer = time.NewTimer(wait)
			defer timer.Stop()
		}
		select {
		case <-ctx.Done():
			return page
		case <-closed:
			return page
		case <-notify:
			after = page.Next
		case <-timer.C:
			return page
		}
	}
}
