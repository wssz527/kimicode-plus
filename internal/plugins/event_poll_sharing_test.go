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

func TestSingleEventPollRevalidatesTokenAndGrants(t *testing.T) {
	metrics, err := ParseCapabilities([]string{CapMetricsRead})
	if err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		name       string
		validToken bool
		wantStatus int
	}{
		{"revoked token", false, 401},
		{"revoked grant", true, 200},
	} {
		t.Run(tc.name, func(t *testing.T) {
			m := &Manager{
				now:     func() time.Time { return time.Unix(0, 0) },
				entries: map[string]*entry{"reader": {state: StateEnabled, grants: metrics}},
				tokens:  map[string]string{"reader": "reader-token"},
			}
			m.core = &sharedPollCore{poll: func(scopes []string) EventPage {
				if len(scopes) != 1 || scopes[0] != "cache" {
					t.Fatalf("poll scopes = %v", scopes)
				}
				m.mu.Lock()
				if tc.validToken {
					m.entries["reader"].grants = Grants{}
				} else {
					delete(m.tokens, "reader")
				}
				m.mu.Unlock()
				return EventPage{Next: 1, Events: []Event{{Sequence: 1, Scope: "cache", Value: "revoked-content"}}}
			}}
			req := httptest.NewRequest("POST", "/plugin-runtime/events.poll", strings.NewReader(`{"token":"reader-token","params":{"scopes":["cache"]}}`))
			req.SetPathValue("action", "events.poll")
			w := httptest.NewRecorder()
			m.handleRuntime(w, req)
			if w.Code != tc.wantStatus || strings.Contains(w.Body.String(), "revoked-content") {
				t.Fatalf("poll status = %d, body = %s", w.Code, w.Body)
			}
		})
	}
}

func TestPluginListReportsCoreCapabilities(t *testing.T) {
	m := &Manager{safe: func() bool { return false }, updater: newPluginUpdater(UpdateOptions{CoreVersion: "0.2.73"})}
	defer m.updater.close()
	w := httptest.NewRecorder()
	m.handleList(w, httptest.NewRequest("GET", APIPrefix+"/plugins", nil))
	var list struct {
		CoreVersion  string
		CoreFeatures []string
	}
	if err := json.Unmarshal(w.Body.Bytes(), &list); err != nil {
		t.Fatal(err)
	}
	if w.Code != 200 || list.CoreVersion != "0.2.73" || strings.Join(list.CoreFeatures, ",") != "session.phase,models.slashKey" {
		t.Fatalf("plugin list = %d, %+v", w.Code, list)
	}
}
