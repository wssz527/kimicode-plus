package plugins

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
	"time"
)

func useShortNotifierBackoffs(t *testing.T) {
	t.Helper()
	previous := notifierRetryBackoffs
	notifierRetryBackoffs = []time.Duration{time.Millisecond, time.Millisecond}
	t.Cleanup(func() { notifierRetryBackoffs = previous })
}

func TestNotifierDeliveryRetries(t *testing.T) {
	useShortNotifierBackoffs(t)
	manager, _ := testManager(t, func() bool { return false })
	manager.UseVault(testVault(t))
	manager.UseCore(&fakeCoreAction{})
	const manifest = `{
		"id":"test.notifybackoff","name":"NotifyBackoff","version":"1.0.0","apiVersion":2,
		"hostVersions":["1.*"],"entry":{"renderer":"renderer.js"},
		"capabilities":["credentials:notifier-channels","net:https","net:127.0.0.1"]
	}`
	token := installStage4TestPlugin(t, manager, "test.notifybackoff", manifest, map[string]string{
		"renderer.js": "export function activate() {}\n",
	})

	for _, tc := range []struct {
		name        string
		statuses    []int
		wantOK      bool
		wantRetries bool
		businessErr bool
	}{
		{name: "server error then success", statuses: []int{503, 200}, wantOK: true},
		{name: "interrupted connection then success", statuses: []int{0, 200}, wantOK: true},
		{name: "rate limit exhausts retries", statuses: []int{429, 429, 429}, wantRetries: true},
		{name: "bad request", statuses: []int{400}},
		{name: "provider signature error", statuses: []int{200}, businessErr: true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			var requests atomic.Int32
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				n := int(requests.Add(1))
				var body map[string]any
				if err := json.NewDecoder(r.Body).Decode(&body); err != nil || body["msg_type"] != "interactive" {
					t.Errorf("request %d lost payload: %#v, %v", n, body, err)
				}
				if n > len(tc.statuses) {
					_, _ = fmt.Fprint(w, `{"code":0}`)
					return
				}
				status := tc.statuses[n-1]
				if status == 0 {
					conn, _, err := w.(http.Hijacker).Hijack()
					if err != nil {
						t.Errorf("disconnect request: %v", err)
						return
					}
					_ = conn.Close()
					return
				}
				w.WriteHeader(status)
				if tc.businessErr {
					_, _ = fmt.Fprint(w, `{"code":19021,"msg":"signature mismatch"}`)
					return
				}
				_, _ = fmt.Fprint(w, `{"code":0}`)
			}))
			defer server.Close()

			if code, resp := callPlugin(t, manager, token, "notify.channel.save", map[string]any{
				"channelId": "retry-channel", "type": "feishu", "url": server.URL,
			}); code != http.StatusOK {
				t.Fatalf("save => %d %#v", code, resp)
			}
			params := map[string]any{"channelId": "retry-channel", "dedupeKey": tc.name}
			send := func() map[string]any {
				t.Helper()
				code, resp := callPlugin(t, manager, token, "notify.channel.send", params)
				value, ok := resp["value"].(map[string]any)
				if code != http.StatusOK || !ok {
					t.Fatalf("send => %d %#v", code, resp)
				}
				return value
			}
			first := send()
			wantAttempts := len(tc.statuses)
			if first["ok"] != tc.wantOK || first["attempts"] != float64(wantAttempts) ||
				first["status"] != float64(tc.statuses[wantAttempts-1]) || int(requests.Load()) != wantAttempts {
				t.Fatalf("unexpected delivery after %d requests: %#v", requests.Load(), first)
			}
			if !tc.wantOK && first["retryable"] != tc.wantRetries {
				t.Fatalf("unexpected retryability: %#v", first)
			}
			second := send()
			if tc.wantOK {
				if second["deduped"] != true || second["ok"] != true || int(requests.Load()) != wantAttempts {
					t.Fatalf("confirmed delivery was not deduped: %#v", second)
				}
			} else if second["deduped"] == true || second["ok"] != true || int(requests.Load()) != wantAttempts+1 {
				t.Fatalf("failed delivery did not release its claim: %#v", second)
			}
		})
	}
}
