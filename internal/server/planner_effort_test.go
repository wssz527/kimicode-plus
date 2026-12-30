package server

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"sync/atomic"
	"testing"
	"time"

	"enhancedkimi/internal/chat"
	"enhancedkimi/internal/desktop"
	"enhancedkimi/internal/storage"
)

func TestPlannerEffortFromThreadToProvider(t *testing.T) {
	requests := make(chan string, 8)
	var withdrawn atomic.Bool
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Effort string `json:"reasoning_effort"`
		}
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			t.Error(err)
		}
		requests <- body.Effort
		w.Header().Set("Content-Type", "text/event-stream")
		fmt.Fprint(w, "data: {\"choices\":[{\"delta\":{\"content\":\"done\"},\"finish_reason\":\"stop\"}]}\n\ndata: [DONE]\n\n")
	}))
	defer provider.Close()
	kap := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet {
			t.Errorf("unexpected config write: %s", r.URL.Path)
		}
		switch r.URL.Path {
		case "/api/v1/config":
			levels := []string{"quick", "thorough"}
			if withdrawn.Load() {
				levels = levels[:1]
			}
			_ = json.NewEncoder(w).Encode(map[string]any{
				"providers": map[string]any{"test": map[string]any{"type": "openai", "base_url": provider.URL}},
				"models":    map[string]any{"test/m": map[string]any{"provider": "test", "model": "m", "support_efforts": levels, "default_effort": "quick"}},
			})
		case "/api/v1/providers/test":
			fmt.Fprint(w, `{"api_key":"mock-provider"}`)
		default:
			http.NotFound(w, r)
		}
	}))
	defer kap.Close()
	root := t.TempDir()
	writeInstanceRecord(t, root, kap.URL)
	db, err := storage.Open(filepath.Join(root, "planner.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	native, err := desktop.NewNativeService(db, desktop.NewKAPClient(root), root, func() bool { return false })
	if err != nil {
		t.Fatal(err)
	}
	defer native.Close()
	planner, err := chat.NewPlanner(db, newPlannerGenerator(nil, native, nil), root, native.Events())
	if err != nil {
		t.Fatal(err)
	}
	defer planner.Close()
	native.UsePlanner(planner)
	call := func(action string, payload map[string]any, reject bool) chat.PlannerThread {
		t.Helper()
		payload["pluginOwner"] = "kimicode-plus.planner"
		raw, _ := json.Marshal(payload)
		value, err := native.Action(context.Background(), "planner.service.planner."+action, raw)
		if (err != nil) != reject {
			t.Fatalf("%s returned %v, reject=%v", action, err, reject)
		}
		if reject {
			return chat.PlannerThread{}
		}
		return value.(chat.PlannerThread)
	}
	thread := call("create", map[string]any{"model": "test/m"}, false)
	before := thread.Revision
	configure := func(level string, reject bool) {
		call("configure", map[string]any{"id": thread.ID, "model": "test/m", "options": map[string]string{"effort": level}}, reject)
	}
	configure("unknown", true)
	configure("thorough", false)
	thread = call("get", map[string]any{"id": thread.ID}, false)
	if thread.Options.Effort != "thorough" {
		t.Fatal(thread.Options)
	}
	send := func(revision uint64, reject bool) {
		call("send", map[string]any{"id": thread.ID, "text": "plan", "revision": revision}, reject)
	}
	send(0, true)
	send(before, true)
	withdrawn.Store(true)
	send(thread.Revision, true)
	if got := call("get", map[string]any{"id": thread.ID}, false); len(got.Messages) != 0 || len(requests) != 0 {
		t.Fatalf("submitted despite rejected config: %+v", got)
	}
	withdrawn.Store(false)
	for _, want := range []string{"thorough", "quick"} {
		if want == "quick" {
			thread = call("create", map[string]any{"model": "test/m"}, false)
		}
		send(thread.Revision, false)
		select {
		case got := <-requests:
			if got != want {
				t.Fatalf("first request effort=%q want %q", got, want)
			}
		case <-time.After(3 * time.Second):
			t.Fatalf("no provider request: %+v", call("get", map[string]any{"id": thread.ID}, false))
		}
		send(thread.Revision, true)
	}
	if len(requests) != 0 {
		t.Fatal("replayed first request")
	}
}
