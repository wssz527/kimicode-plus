package plugins

import (
	"context"
	"encoding/json"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

type sharedPollCore struct {
	pluginCoreDouble
	poll func([]string) EventPage
}

func (c *sharedPollCore) Events() EventSource { return c }

func (c *sharedPollCore) Poll(_ context.Context, _ int64, scopes []string, _ time.Duration) (EventPage, error) {
	return c.poll(scopes), nil
}

func TestSharedEventPollChecksEachPeerAfterPoll(t *testing.T) {
	metrics, err := ParseCapabilities([]string{CapMetricsRead})
	if err != nil {
		t.Fatal(err)
	}
	sessions, err := ParseCapabilities([]string{CapSessionsRead})
	if err != nil {
		t.Fatal(err)
	}
	m := &Manager{
		now: func() time.Time { return time.Unix(0, 0) },
		entries: map[string]*entry{
			"leader":  {state: StateEnabled, grants: metrics},
			"reader":  {state: StateEnabled, grants: metrics},
			"revoked": {state: StateEnabled, grants: metrics},
			"other":   {state: StateEnabled, grants: sessions},
		},
		tokens: map[string]string{"leader": "leader-token", "reader": "reader-token", "revoked": "revoked-token", "other": "other-token"},
	}
	m.core = &sharedPollCore{poll: func(scopes []string) EventPage {
		if len(scopes) != 1 || scopes[0] != "cache" {
			t.Fatalf("leader scopes = %v", scopes)
		}
		m.mu.Lock()
		delete(m.tokens, "revoked")
		m.entries["revoked"].state = StateDisabled
		m.mu.Unlock()
		return EventPage{Next: 1, Events: []Event{{Sequence: 1, Scope: "cache", Value: "update"}}}
	}}
	req := httptest.NewRequest("POST", "/plugin-runtime/events.poll", strings.NewReader(`{"token":"leader-token","params":{"scopes":["cache","session:s1"],"peerTokens":["reader-token","revoked-token","other-token","invalid"]}}`))
	req.SetPathValue("action", "events.poll")
	w := httptest.NewRecorder()
	m.handleRuntime(w, req)
	if w.Code != 200 {
		t.Fatalf("poll status = %d, body = %s", w.Code, w.Body)
	}
	var response struct {
		Value struct {
			EventPage
			PeerScopes [][]string `json:"peerScopes"`
		}
	}
	if err := json.Unmarshal(w.Body.Bytes(), &response); err != nil {
		t.Fatal(err)
	}
	page := response.Value
	if len(page.Events) != 1 || page.Events[0].Scope != "cache" || page.Next != 1 {
		t.Fatalf("event page = %+v", page.EventPage)
	}
	if got, want := string(mustMarshalPollScopes(t, page.PeerScopes)), `[["cache"],null,[],null]`; got != want {
		t.Fatalf("peer scopes = %s, want %s", got, want)
	}
}

func mustMarshalPollScopes(t *testing.T, scopes [][]string) []byte {
	t.Helper()
	data, err := json.Marshal(scopes)
	if err != nil {
		t.Fatal(err)
	}
	return data
}
