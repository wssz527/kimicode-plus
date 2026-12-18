package eventbus

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"sync"
	"time"
)

// Sizer allows custom event payloads to report an approximate in-memory byte
// footprint so the bounded ring buffer can enforce memory limits accurately.
type Sizer interface {
	EventByteSize() int
}

const (
	DefaultMaxEvents = 2000
	DefaultMaxBytes  = 32 << 20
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

type Page struct {
	Events []Event `json:"events"`
	Next   int64   `json:"next"`
	Reset  bool    `json:"reset,omitempty"`
	BootID string  `json:"bootId,omitempty"`
}

type Bus struct {
	mu                sync.Mutex
	bootID            string
	next              int64
	events            []busEntry
	head, count       int
	totalBytes        int
	maxEvents         int
	maxBytes          int
	latestSnapshotSeq map[string]int64
	notify            chan struct{}
	closed            chan struct{}
	once              sync.Once
}

func newBootID() string {
	var raw [8]byte
	if _, err := rand.Read(raw[:]); err != nil {
		return fmt.Sprintf("boot-%d", time.Now().UnixNano())
	}
	return "boot-" + hex.EncodeToString(raw[:])
}

func New() *Bus {
	return &Bus{
		bootID:            newBootID(),
		maxEvents:         DefaultMaxEvents,
		maxBytes:          DefaultMaxBytes,
		latestSnapshotSeq: map[string]int64{},

		closed: make(chan struct{}),
	}
}

// SetLimits adjusts the ring buffer's event count and byte budget (0 keeps default).
func (b *Bus) SetLimits(maxEvents, maxBytes int) {
	b.mu.Lock()
	defer b.mu.Unlock()
	if maxEvents > 0 {
		b.maxEvents = maxEvents
	}
	if maxBytes > 0 {
		b.maxBytes = maxBytes
	}
}

// Stats returns the retained entry count and estimated retained bytes.
func (b *Bus) Stats() (entries int, totalBytes int) {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.count, b.totalBytes
}

// EntrySuperseded reports whether the retained slot at idx has been superseded
// and cleared. Returns false if idx is out of range.
func (b *Bus) EntrySuperseded(idx int) bool {
	b.mu.Lock()
	defer b.mu.Unlock()
	if idx < 0 || idx >= b.count {
		return false
	}
	e := b.events[b.slot(idx)]
	return e.superseded && e.event.Value == nil && e.bytes == 0
}

// Close releases every pending Poll. Event long-polling waits up to the client
// timeout (8-10s), so shutdown must end those waits instead of letting the
// process sit idle until the deadline expires.
func (b *Bus) Close() {
	b.once.Do(func() {
		b.mu.Lock()
		close(b.closed)
		b.mu.Unlock()
	})
}

// Publish appends one event and returns its sequence. Existing callers use it as
// a statement, so the return value is optional; an activity event that must name
// its own sequence uses it.
func (b *Bus) Publish(scope string, value any) int64 {
	return b.publish(scope, value, false)
}

// PublishSnapshot appends a full-state snapshot for scope, superseding any
// earlier in-ring snapshot for the same scope so streaming updates do not retain
// redundant historical snapshots while preserving contiguous sequence numbers.
func (b *Bus) PublishSnapshot(scope string, value any) int64 {
	return b.publish(scope, value, true)
}

// slot translates a retained sequence offset into the circular buffer.
func (b *Bus) slot(offset int) int {
	return (b.head + offset) % len(b.events)
}

func (b *Bus) publish(scope string, value any, snapshot bool) int64 {
	size := EstimateValueBytes(value, 0) + len(scope)
	b.mu.Lock()
	defer b.mu.Unlock()
	if snapshot {
		if prevSeq, ok := b.latestSnapshotSeq[scope]; ok && b.count > 0 {
			oldest := b.next - int64(b.count) + 1
			idx := int(prevSeq - oldest)
			if idx >= 0 && idx < b.count {
				prev := &b.events[b.slot(idx)]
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
	oversized := size > b.maxBytes
	if oversized {
		value, size = nil, 0
	}
	// Evict before insertion. Clear references immediately, even when a large
	// entry displaces several smaller ones. Moving the whole queue per delta
	// otherwise makes a long-running session pay for 2,000 events per publish.
	for b.count > 0 && (b.count >= b.maxEvents || b.totalBytes > b.maxBytes-size) {
		old := &b.events[b.head]
		if old.snapshot && b.latestSnapshotSeq[old.event.Scope] == old.event.Sequence {
			delete(b.latestSnapshotSeq, old.event.Scope)
		}
		b.totalBytes -= old.bytes
		*old = busEntry{}
		b.head = b.slot(1)
		b.count--
	}
	if b.count == len(b.events) {
		grown := make([]busEntry, min(b.maxEvents, max(16, b.count*2)))
		n := copy(grown, b.events[b.head:])
		copy(grown[n:], b.events[:b.head])
		b.events, b.head = grown, 0
	}
	b.events[b.slot(b.count)] = busEntry{
		event: Event{Sequence: sequence, Scope: scope, Value: value},
		bytes: size, snapshot: snapshot, oversized: oversized,
	}
	b.count++
	b.totalBytes += size
	if snapshot {
		b.latestSnapshotSeq[scope] = sequence
	}
	if b.notify != nil {
		close(b.notify)
		b.notify = nil
	}
	return sequence
}

// EstimateValueBytes estimates the in-memory footprint of value for ring-buffer
// byte budgeting, capping recursion at depth 64.
func EstimateValueBytes(value any, depth int) int {
	if value == nil {
		return 64
	}
	if depth > 64 {
		return DefaultMaxBytes + 1
	}
	switch v := value.(type) {
	case Sizer:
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
			total += EstimateValueBytes(el, depth+1)
		}
		return total
	case map[string]any:
		total := 64
		for k, val := range v {
			total += len(k) + EstimateValueBytes(val, depth+1)
		}
		return total
	case []any:
		total := 64
		for _, el := range v {
			total += EstimateValueBytes(el, depth+1)
		}
		return total
	default:
		return 256
	}
}

func (b *Bus) Poll(ctx context.Context, after int64, scopes []string, wait time.Duration) Page {
	allowed := make(map[string]bool, len(scopes))
	for _, scope := range scopes {
		allowed[scope] = true
	}
	var timer *time.Timer
	for {
		b.mu.Lock()
		oldest := b.next - int64(b.count) + 1
		if after < 0 {
			after = b.next
		}
		page := Page{Events: []Event{}, Next: b.next, Reset: after < oldest-1 || after > b.next, BootID: b.bootID}
		// Ring entries have contiguous sequences, so skip the prefix already read.
		start := max(0, min(after, b.next)-oldest+1)
		for i := int(start); i < b.count; i++ {
			entry := &b.events[b.slot(i)]
			if !entry.superseded && allowed[entry.event.Scope] {
				if entry.oversized {
					page.Reset = true
				} else {
					page.Events = append(page.Events, entry.event)
				}
			}
		}
		if b.notify == nil && len(page.Events) == 0 && !page.Reset && wait > 0 {
			b.notify = make(chan struct{})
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
