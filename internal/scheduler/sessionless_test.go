package scheduler

import (
	"context"
	"encoding/json"
	"testing"
)

func TestSessionlessSummaryOnlyCountsUnreadOfficialRuns(t *testing.T) {
	ctx := context.Background()
	store, err := NewStore(openTestDB(t))
	if err != nil {
		t.Fatal(err)
	}
	engine, err := NewEngine(store, newFakeExecutor())
	if err != nil {
		t.Fatal(err)
	}
	defer engine.Close()
	for _, owner := range []string{"kimicode-plus.scheduler", "other.plugin"} {
		task, err := engine.SaveTask(ctx, owner, SaveTaskInput{Name: "private", Prompt: "private", CWD: t.TempDir(), Mode: ModeNewSession, PermissionMode: "manual", Schedule: ScheduleRule{Kind: "daily", Time: "09:30"}})
		if err != nil {
			t.Fatal(err)
		}
		for _, r := range []RunRecord{
			{ID: "failed", Status: RunFailed, Unread: true, Message: "secret"}, {ID: "skipped", Status: RunSkipped, Unread: true, SessionID: " "},
			{ID: "handled", Status: RunFailed}, {ID: "attached", Status: RunFailed, Unread: true, SessionID: "s1"},
			{ID: "archived", Status: RunFailed, Unread: true, Archived: true}, {ID: "ok", Status: RunCompleted, Unread: true},
		} {
			r.ID = owner + "-" + r.ID
			r.PluginID = owner
			r.TaskID = task.ID
			r.TaskName = task.Name
			r.Mode = ModeNewSession
			r.TriggerKind = TriggerScheduled
			if err := store.InsertRun(ctx, r); err != nil {
				t.Fatal(err)
			}
		}
	}
	check := func(want string) {
		t.Helper()
		summary, err := engine.Action(ctx, "reader.plugin", "schedule.summary", json.RawMessage(`{"pluginOwner":"other.plugin"}`))
		if err != nil {
			t.Fatal(err)
		}
		raw, err := json.Marshal(summary)
		if err != nil || string(raw) != want {
			t.Fatalf("summary=%s err=%v", raw, err)
		}
	}
	check(`{"failed":1,"skipped":1}`)
	check(`{"failed":1,"skipped":1}`)
	if err := store.MarkRunRead(ctx, "kimicode-plus.scheduler", "kimicode-plus.scheduler-failed", true); err != nil {
		t.Fatal(err)
	}
	check(`{"failed":0,"skipped":1}`)
}
