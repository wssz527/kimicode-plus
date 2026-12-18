package desktop

import "enhancedkimi/internal/desktop/eventbus"

type EventSizer = eventbus.Sizer
type Event = eventbus.Event
type EventPage = eventbus.Page
type EventBus = eventbus.Bus

func NewEventBus() *EventBus {
	return eventbus.New()
}

func estimateValueBytes(value any, depth int) int {
	return eventbus.EstimateValueBytes(value, depth)
}
