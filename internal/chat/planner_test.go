package chat

import (
	"context"
	"database/sql"
	"encoding/json"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"enhancedkimi/internal/desktop/eventbus"
	"enhancedkimi/internal/provider"
	"enhancedkimi/internal/storage"
)

type plannerGeneratorFunc func(context.Context, string, []provider.Message, []map[string]any, string, func(provider.StreamEvent) error) error

func (f plannerGeneratorFunc) ValidateEffort(context.Context, string, string) error { return nil }

func (f plannerGeneratorFunc) Stream(ctx context.Context, model, effort string, messages []provider.Message, tools []map[string]any, session string, emit func(provider.StreamEvent) error) error {
	return f(ctx, model, messages, tools, session, emit)
}

func newTestPlanner(t *testing.T, generator PlannerGenerator) (*PlannerService, *sql.DB, string) {
	t.Helper()
	db, err := storage.Open(filepath.Join(t.TempDir(), "planner.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	root := t.TempDir()
	planner, err := NewPlanner(db, generator, root, eventbus.New())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(planner.Close)
	return planner, db, root
}

func plannerCall(name, arguments string) provider.ToolCallDelta {
	index := 0
	return provider.ToolCallDelta{Index: &index, ID: "call-1", Type: "function", Function: &provider.FunctionDelta{Name: &name, Arguments: &arguments}}
}

func createPlannerThread(t *testing.T, planner *PlannerService, options PlannerOptions) string {
	t.Helper()
	value, err := planner.PlannerAction(context.Background(), "planner.create", []byte(`{"model":"synthetic","options":`+mustPlannerJSON(options)+`}`))
	if err != nil {
		t.Fatal(err)
	}
	return value.(PlannerThread).ID
}

func mustPlannerJSON(value any) string {
	data, _ := json.Marshal(value)
	return string(data)
}

func plannerThread(t *testing.T, planner *PlannerService, id string) PlannerThread {
	t.Helper()
	value, err := planner.PlannerAction(context.Background(), "planner.get", []byte(`{"id":"`+id+`"}`))
	if err != nil {
		t.Fatal(err)
	}
	return value.(PlannerThread)
}

func waitPlanner(t *testing.T, planner *PlannerService, id string, predicate func(PlannerThread) bool) PlannerThread {
	t.Helper()
	deadline := time.Now().Add(5 * time.Second)
	for time.Now().Before(deadline) {
		thread := plannerThread(t, planner, id)
		if predicate(thread) {
			return thread
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatal("planner state timeout: " + mustPlannerJSON(plannerThread(t, planner, id)))
	return PlannerThread{}
}

func sendPlanner(t *testing.T, planner *PlannerService, id string) {
	t.Helper()
	_, err := planner.PlannerAction(context.Background(), "planner.send", []byte(`{"id":"`+id+`","text":"规划这个文件"}`))
	if err != nil {
		t.Fatal(err)
	}
}

func TestPlannerStreamsAndApprovesEveryWrite(t *testing.T) {
	var calls atomic.Int32
	generator := plannerGeneratorFunc(func(ctx context.Context, model string, messages []provider.Message, tools []map[string]any, session string, emit func(provider.StreamEvent) error) error {
		if calls.Add(1) == 1 {
			if err := emit(provider.StreamEvent{Text: "准备写入", Finish: "tool_calls", ToolCalls: []provider.ToolCallDelta{plannerCall("write_file", `{"path":"note.txt","content":"from tool"}`)}}); err != nil {
				return err
			}
			return nil
		}
		var last provider.Message
		for _, message := range messages {
			if message.Role == "tool" {
				last = message
			}
		}
		if !strings.Contains(last.Content, "已按用户批准写入") {
			t.Errorf("approved tool result not returned to model: %+v", last)
		}
		return emit(provider.StreamEvent{Text: "已完成", Finish: "stop"})
	})
	planner, _, root := newTestPlanner(t, generator)
	id := createPlannerThread(t, planner, PlannerOptions{Tools: true})
	sendPlanner(t, planner, id)
	pending := waitPlanner(t, planner, id, func(thread PlannerThread) bool { return thread.Approval != nil })
	if _, err := os.Stat(filepath.Join(root, "note.txt")); !os.IsNotExist(err) {
		t.Fatal("write happened before approval")
	}
	_, err := planner.PlannerAction(context.Background(), "planner.approve", []byte(`{"id":"`+id+`","approvalId":"`+pending.Approval.ID+`","allow":true}`))
	if err != nil {
		t.Fatal(err)
	}
	thread := waitPlanner(t, planner, id, func(thread PlannerThread) bool { return thread.Status == "idle" })
	if len(thread.Messages) != 4 || thread.Messages[1].Text != "准备写入" || thread.Messages[3].Text != "已完成" {
		t.Fatalf("unexpected persisted messages: %+v", thread.Messages)
	}
	if data, err := os.ReadFile(filepath.Join(root, "note.txt")); err != nil || string(data) != "from tool" {
		t.Fatalf("approved write missing: %q %v", data, err)
	}
	if calls.Load() != 2 {
		t.Fatalf("unexpected model calls: %d", calls.Load())
	}
}

func TestPlannerCreatesNestedDirectoriesAndRejectsSymlinks(t *testing.T) {
	generator := plannerGeneratorFunc(func(ctx context.Context, model string, messages []provider.Message, tools []map[string]any, session string, emit func(provider.StreamEvent) error) error {
		var last provider.Message
		for _, message := range messages {
			if message.Role == "tool" {
				last = message
			}
		}
		if !strings.Contains(last.Content, "已按用户批准写入") {
			if err := emit(provider.StreamEvent{Text: "准备写入", Finish: "tool_calls", ToolCalls: []provider.ToolCallDelta{plannerCall("write_file", `{"path":"docs/sub/plan.md","content":"nested"}`)}}); err != nil {
				return err
			}
			return nil
		}
		return emit(provider.StreamEvent{Text: "已完成", Finish: "stop"})
	})
	planner, _, root := newTestPlanner(t, generator)
	id := createPlannerThread(t, planner, PlannerOptions{Tools: true})
	sendPlanner(t, planner, id)
	pending := waitPlanner(t, planner, id, func(thread PlannerThread) bool { return thread.Approval != nil })
	if _, err := os.Stat(filepath.Join(root, "docs")); !os.IsNotExist(err) {
		t.Fatal("nested directories were created before approval")
	}
	if _, err := planner.PlannerAction(context.Background(), "planner.approve", []byte(`{"id":"`+id+`","approvalId":"`+pending.Approval.ID+`","allow":true}`)); err != nil {
		t.Fatal(err)
	}
	waitPlanner(t, planner, id, func(thread PlannerThread) bool { return thread.Status == "idle" })
	if data, err := os.ReadFile(filepath.Join(root, "docs", "sub", "plan.md")); err != nil || string(data) != "nested" {
		t.Fatalf("nested write missing: %q %v", data, err)
	}

	outside := t.TempDir()
	dangling := filepath.Join(root, "dangling")
	if err := os.Symlink(filepath.Join(outside, "missing.txt"), dangling); err == nil {
		if _, err := plannerPath(root, "dangling", true); err == nil {
			t.Fatal("accepted a dangling symlink")
		}
		if _, err := plannerPath(root, "dangling/plan.md", true); err == nil {
			t.Fatal("accepted a path through a dangling symlink")
		}
	}
	internalLink := filepath.Join(root, "internal-link")
	if err := os.Symlink(root, internalLink); err == nil {
		if _, err := plannerPath(root, "internal-link/plan.md", true); err == nil {
			t.Fatal("accepted a path through an internal symlink")
		}
	}
	target := filepath.Join(outside, "outside.txt")
	if err := os.WriteFile(target, []byte("private"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(target, filepath.Join(root, "write-link.md")); err == nil {
		if err := plannerWriteWithinRoot(root, "write-link.md", []byte("overwritten")); err == nil {
			t.Fatal("write followed a symlink")
		}
		if data, _ := os.ReadFile(target); string(data) != "private" {
			t.Fatalf("outside file was modified: %q", data)
		}
	}
}

func TestPlannerReadonlyRefusesWrite(t *testing.T) {
	var calls atomic.Int32
	generator := plannerGeneratorFunc(func(ctx context.Context, model string, messages []provider.Message, tools []map[string]any, session string, emit func(provider.StreamEvent) error) error {
		for _, tool := range tools {
			if tool["function"].(map[string]any)["name"] == "write_file" {
				t.Error("readonly planner received write tool")
			}
		}
		if calls.Add(1) == 1 {
			return emit(provider.StreamEvent{Finish: "tool_calls", ToolCalls: []provider.ToolCallDelta{plannerCall("write_file", `{"path":"blocked.txt","content":"no"}`)}})
		}
		return emit(provider.StreamEvent{Text: "已停止写入", Finish: "stop"})
	})
	planner, _, root := newTestPlanner(t, generator)
	id := createPlannerThread(t, planner, PlannerOptions{Tools: true, ReadOnly: true})
	sendPlanner(t, planner, id)
	waitPlanner(t, planner, id, func(thread PlannerThread) bool { return thread.Status == "idle" })
	if _, err := os.Stat(filepath.Join(root, "blocked.txt")); !os.IsNotExist(err) {
		t.Fatal("readonly write was not blocked")
	}
}

func TestPlannerStopAndRestartDoNotReplay(t *testing.T) {
	var calls atomic.Int32
	started := make(chan struct{})
	var once sync.Once
	generator := plannerGeneratorFunc(func(ctx context.Context, model string, messages []provider.Message, tools []map[string]any, session string, emit func(provider.StreamEvent) error) error {
		calls.Add(1)
		once.Do(func() { close(started) })
		if err := emit(provider.StreamEvent{Text: "部分回复"}); err != nil {
			return err
		}
		<-ctx.Done()
		return ctx.Err()
	})
	planner, db, root := newTestPlanner(t, generator)
	id := createPlannerThread(t, planner, PlannerOptions{})
	sendPlanner(t, planner, id)
	<-started
	restarted, err := NewPlanner(db, generator, root, eventbus.New())
	if err != nil {
		t.Fatal(err)
	}
	defer restarted.Close()
	recovered := plannerThread(t, restarted, id)
	if recovered.Status != "error" || recovered.Approval != nil || !strings.Contains(recovered.Error, "不会自动重发") {
		t.Fatalf("unsafe recovery: %+v", recovered)
	}
	if calls.Load() != 1 {
		t.Fatalf("recovery replayed provider call: %d", calls.Load())
	}
	if _, err := planner.stop(context.Background(), mustPlannerState(t, planner, id)); err != nil {
		t.Fatal(err)
	}
	stopped := plannerThread(t, planner, id)
	if stopped.Status != "idle" || !strings.Contains(stopped.Error, "已停止") || stopped.Messages[1].Text != "部分回复" {
		t.Fatalf("stop lost partial state: %+v", stopped)
	}
}

func mustPlannerState(t *testing.T, planner *PlannerService, id string) *plannerState {
	t.Helper()
	state, err := planner.state(context.Background(), id)
	if err != nil {
		t.Fatal(err)
	}
	return state
}

type revocablePlannerGenerator struct {
	plannerGeneratorFunc
	withdrawn atomic.Bool
}

func (g *revocablePlannerGenerator) ValidateEffort(context.Context, string, string) error {
	if g.withdrawn.Load() {
		return context.Canceled
	}
	return nil
}

func TestPlannerRetryChecksEffortBeforeChangingHistory(t *testing.T) {
	var calls atomic.Int32
	generator := &revocablePlannerGenerator{plannerGeneratorFunc: func(context.Context, string, []provider.Message, []map[string]any, string, func(provider.StreamEvent) error) error {
		calls.Add(1)
		return &provider.StatusError{Status: http.StatusTooManyRequests}
	}}
	planner, _, _ := newTestPlanner(t, generator)
	id := createPlannerThread(t, planner, PlannerOptions{Effort: "deep"})
	act := func(action string, revision uint64) error {
		_, err := planner.PlannerAction(context.Background(), action, []byte(mustPlannerJSON(map[string]any{"id": id, "text": "start", "revision": revision})))
		return err
	}
	if err := act("planner.send", plannerThread(t, planner, id).Revision); err != nil {
		t.Fatal(err)
	}
	failed := waitPlanner(t, planner, id, func(thread PlannerThread) bool { return thread.Status == "quota" })
	generator.withdrawn.Store(true)
	if err := act("planner.retry", failed.Revision); err == nil {
		t.Fatal("retry started with a withdrawn effort")
	}
	if got := plannerThread(t, planner, id); calls.Load() != 1 || mustPlannerJSON(got) != mustPlannerJSON(failed) {
		t.Fatalf("rejected retry changed the thread: %+v", got)
	}
}

func TestPlannerRetryPreservesFailureWithoutDuplicateUserMessage(t *testing.T) {
	var calls atomic.Int32
	generator := plannerGeneratorFunc(func(ctx context.Context, model string, messages []provider.Message, tools []map[string]any, session string, emit func(provider.StreamEvent) error) error {
		if calls.Add(1) == 1 {
			if err := emit(provider.StreamEvent{Text: "部分回复"}); err != nil {
				return err
			}
			return &provider.StatusError{Status: http.StatusTooManyRequests}
		}
		users := 0
		for _, message := range messages {
			if message.Role == "user" {
				users++
			}
			if message.Role == "assistant" && strings.Contains(message.Content, "部分回复") {
				t.Error("failed partial assistant message was sent back as complete history")
			}
		}
		if users != 1 {
			t.Errorf("retry duplicated user messages: %+v", messages)
		}
		return emit(provider.StreamEvent{Text: "恢复完成", Finish: "stop"})
	})
	planner, db, root := newTestPlanner(t, generator)
	id := createPlannerThread(t, planner, PlannerOptions{})
	sendPlanner(t, planner, id)
	failed := waitPlanner(t, planner, id, func(thread PlannerThread) bool { return thread.Status == "quota" })
	if len(failed.Messages) != 2 || !failed.Messages[1].Failed || failed.Messages[1].Text != "部分回复" {
		t.Fatalf("failed partial reply not preserved: %+v", failed.Messages)
	}
	if _, err := planner.PlannerAction(context.Background(), "planner.retry", []byte(`{"id":"`+id+`","revision":1}`)); err == nil {
		t.Fatal("stale recovery revision was accepted")
	}
	restarted, err := NewPlanner(db, generator, root, eventbus.New())
	if err != nil {
		t.Fatal(err)
	}
	defer restarted.Close()
	if _, err = restarted.PlannerAction(context.Background(), "planner.retry", []byte(`{"id":"`+id+`","revision":`+strconv.FormatUint(failed.Revision, 10)+`}`)); err != nil {
		t.Fatal(err)
	}
	completed := waitPlanner(t, restarted, id, func(thread PlannerThread) bool { return thread.Status == "idle" })
	if calls.Load() != 2 || len(completed.Messages) != 3 || completed.Messages[2].Text != "恢复完成" {
		t.Fatalf("retry did not continue original request: calls=%d messages=%+v", calls.Load(), completed.Messages)
	}
	if completed.Workspace != root {
		t.Fatalf("retry lost original workspace: %q", completed.Workspace)
	}
}

func TestPluginPlannerThreadKeepsItsFirstWorkspace(t *testing.T) {
	generator := plannerGeneratorFunc(func(_ context.Context, _ string, _ []provider.Message, _ []map[string]any, _ string, emit func(provider.StreamEvent) error) error {
		return emit(provider.StreamEvent{Text: "完成", Finish: "stop"})
	})
	planner, _, _ := newTestPlanner(t, generator)
	first, second := t.TempDir(), t.TempDir()
	planner.UseWorkspace(func(_ context.Context, id string) (string, error) {
		if id == "first" {
			return first, nil
		}
		return second, nil
	})
	const owner = "kimicode-plus.planner"
	ctx := context.Background()
	value, err := planner.PlannerAction(ctx, "planner.create", []byte(mustPlannerJSON(map[string]string{"model": "synthetic", "pluginOwner": owner, "sourceSessionId": "first"})))
	if err != nil {
		t.Fatal(err)
	}
	id := value.(PlannerThread).ID
	if value.(PlannerThread).Workspace != first {
		t.Fatalf("workspace not locked at creation: %+v", value)
	}
	for _, source := range []string{"second", "first"} {
		payload := map[string]string{"id": id, "text": source, "sourceSessionId": source, "pluginOwner": owner}
		if _, err := planner.PlannerAction(ctx, "planner.send", []byte(mustPlannerJSON(payload))); err != nil {
			t.Fatal(err)
		}
		done := waitPlanner(t, planner, id, func(thread PlannerThread) bool { return thread.Status == "idle" })
		if done.Workspace != first {
			t.Fatalf("send from %s resolved to %q, want %q", source, done.Workspace, first)
		}
	}
}

func TestPlannerPathRejectsEscape(t *testing.T) {
	root := t.TempDir()
	outside := filepath.Join(t.TempDir(), "outside.txt")
	if err := os.WriteFile(outside, []byte("private"), 0600); err != nil {
		t.Fatal(err)
	}
	for _, path := range []string{"../outside.txt", outside} {
		if _, err := plannerPath(root, path, false); err == nil {
			t.Fatalf("accepted %q", path)
		}
	}
	if err := os.Symlink(outside, filepath.Join(root, "link.txt")); err == nil {
		if _, err := plannerPath(root, "link.txt", false); err == nil {
			t.Fatal("accepted symlink escape")
		}
	}
}

// A thread remembers the plugin that created it, and stopping that plugin ends
// only its own in-flight work: built-in threads and other plugins keep streaming.
func TestStopPluginThreadsOnlyTouchesItsOwnWork(t *testing.T) {
	release := make(chan struct{})
	defer close(release)
	generator := plannerGeneratorFunc(func(ctx context.Context, model string, messages []provider.Message, tools []map[string]any, session string, emit func(provider.StreamEvent) error) error {
		if err := emit(provider.StreamEvent{Text: "开始"}); err != nil {
			return err
		}
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-release:
			return emit(provider.StreamEvent{Text: "结束", Finish: "stop"})
		}
	})
	planner, _, _ := newTestPlanner(t, generator)

	create := func(owner string) string {
		payload := map[string]any{"model": "synthetic", "options": PlannerOptions{}}
		if owner != "" {
			payload["pluginOwner"] = owner
		}
		value, err := planner.PlannerAction(context.Background(), "planner.create", []byte(mustPlannerJSON(payload)))
		if err != nil {
			t.Fatal(err)
		}
		return value.(PlannerThread).ID
	}
	pluginThread := create("kimicode-plus.probe")
	otherThread := create("kimicode-plus.other")
	builtinThread := create("")

	for _, id := range []string{pluginThread, otherThread, builtinThread} {
		sendPlanner(t, planner, id)
	}
	// "running" is set before the worker starts. Stop only once each
	// stream has actually produced the partial reply we expect to retain.
	for _, id := range []string{pluginThread, otherThread, builtinThread} {
		waitPlanner(t, planner, id, func(thread PlannerThread) bool {
			return thread.Status == "running" && len(thread.Messages) == 2 && thread.Messages[1].Text == "开始"
		})
	}

	stopped, err := planner.StopPluginThreads(context.Background(), "kimicode-plus.probe")
	if err != nil {
		t.Fatal(err)
	}
	if stopped != 1 {
		t.Fatalf("StopPluginThreads stopped %d threads, want 1", stopped)
	}
	thread := plannerThread(t, planner, pluginThread)
	if thread.Status != "stopped" || thread.PluginOwner != "kimicode-plus.probe" {
		t.Fatalf("plugin thread after stop = %+v", thread)
	}
	if thread.Error == "" {
		t.Fatal("a stopped thread kept no reason")
	}
	// History is kept: the partial reply is still there.
	if len(thread.Messages) != 2 || thread.Messages[1].Role != "assistant" || thread.Messages[1].Text != "开始" {
		t.Fatalf("stopping dropped the conversation: %+v", thread.Messages)
	}
	for _, id := range []string{otherThread, builtinThread} {
		if live := plannerThread(t, planner, id); live.Status != "running" {
			t.Fatalf("stopping one plugin stopped a thread it did not own (%s): %+v", id, live)
		}
	}
}

// The owner field is what Disable acts on, so a plugin cannot claim another
// plugin's thread by naming its owner: the plugin layer overwrites the field.
func TestPlannerOwnerComesFromTheCallingPlugin(t *testing.T) {
	generator := plannerGeneratorFunc(func(ctx context.Context, model string, messages []provider.Message, tools []map[string]any, session string, emit func(provider.StreamEvent) error) error {
		return emit(provider.StreamEvent{Text: "ok", Finish: "stop"})
	})
	planner, _, _ := newTestPlanner(t, generator)
	value, err := planner.PlannerAction(context.Background(), "planner.create", []byte(`{"model":"synthetic","options":{},"pluginOwner":"kimicode-plus.claims"}`))
	if err != nil {
		t.Fatal(err)
	}
	if owner := value.(PlannerThread).PluginOwner; owner != "kimicode-plus.claims" {
		t.Fatalf("explicit owner was not stored: %q", owner)
	}
	if stopped, err := planner.StopPluginThreads(context.Background(), ""); err != nil || stopped != 0 {
		t.Fatalf("an empty owner stopped %d threads (%v)", stopped, err)
	}
}

func TestPlannerLengthCanContinueFromPartialReply(t *testing.T) {
	var requests atomic.Int32
	planner, _, _ := newTestPlanner(t, plannerGeneratorFunc(func(_ context.Context, _ string, messages []provider.Message, _ []map[string]any, _ string, emit func(provider.StreamEvent) error) error {
		if requests.Add(1) == 1 {
			return emit(provider.StreamEvent{Text: "前半段", Reasoning: "当前思考", Finish: "length"})
		}
		if len(messages) != 4 || messages[2].Content != "前半段" || messages[2].ReasoningContent != "" || !strings.Contains(messages[3].Content, "截断处继续") {
			t.Errorf("continuation request lost context or replayed reasoning: %+v", messages)
		}
		return emit(provider.StreamEvent{Text: "后半段", Finish: "stop"})
	}))
	id := createPlannerThread(t, planner, PlannerOptions{})
	sendPlanner(t, planner, id)
	cut := waitPlanner(t, planner, id, func(thread PlannerThread) bool { return thread.Status == "truncated" })
	if !cut.CanContinue || len(cut.Messages) != 2 || !cut.Messages[1].Truncated || cut.Messages[1].Reasoning != "当前思考" {
		t.Fatalf("truncated state lost content: %+v", cut)
	}
	if _, err := planner.PlannerAction(context.Background(), "planner.retry", []byte(mustPlannerJSON(map[string]any{"id": id, "revision": cut.Revision}))); err != nil {
		t.Fatal(err)
	}
	done := waitPlanner(t, planner, id, func(thread PlannerThread) bool { return thread.Status == "idle" })
	if done.CanContinue || len(done.Messages) != 3 || done.Messages[2].Text != "后半段" {
		t.Fatalf("continuation did not complete: %+v", done)
	}
}

func TestPlannerStopsAndPairsEveryPendingToolCall(t *testing.T) {
	var requests atomic.Int32
	planner, _, root := newTestPlanner(t, plannerGeneratorFunc(func(_ context.Context, _ string, messages []provider.Message, _ []map[string]any, _ string, emit func(provider.StreamEvent) error) error {
		if requests.Add(1) == 1 {
			first := plannerCall("write_file", `{"path":"first.txt","content":"never"}`)
			second := plannerCall("write_file", `{"path":"second.txt","content":"never"}`)
			index := 1
			second.Index, second.ID = &index, "call-2"
			return emit(provider.StreamEvent{ToolCalls: []provider.ToolCallDelta{first, second}, Finish: "tool_calls"})
		}
		if len(messages) != 5 || len(messages[2].ToolCalls) != 2 || messages[3].ToolCallID != "call-1" || messages[4].ToolCallID != "call-2" {
			t.Errorf("continued with unpaired messages: %+v", messages)
		}
		return emit(provider.StreamEvent{Text: "恢复完成", Finish: "stop"})
	}))
	id := createPlannerThread(t, planner, PlannerOptions{Tools: true})
	sendPlanner(t, planner, id)
	waitPlanner(t, planner, id, func(thread PlannerThread) bool { return thread.Approval != nil })
	value, err := planner.PlannerAction(context.Background(), "planner.stop", []byte(mustPlannerJSON(map[string]any{"id": id})))
	if err != nil {
		t.Fatal(err)
	}
	stopped := value.(PlannerThread)
	if !stopped.CanContinue || stopped.Approval != nil || len(stopped.Messages) != 4 || !strings.Contains(stopped.Messages[2].Text, "中断") || !strings.Contains(stopped.Messages[3].Text, "中断") {
		t.Fatalf("stop did not pair every tool call: %+v", stopped)
	}
	for _, name := range []string{"first.txt", "second.txt"} {
		if _, err := os.Stat(filepath.Join(root, name)); !os.IsNotExist(err) {
			t.Fatalf("canceled write %s exists", name)
		}
	}
	if _, err := planner.PlannerAction(context.Background(), "planner.retry", []byte(mustPlannerJSON(map[string]any{"id": id, "revision": stopped.Revision}))); err != nil {
		t.Fatal(err)
	}
	waitPlanner(t, planner, id, func(thread PlannerThread) bool { return thread.Status == "idle" && !thread.CanContinue })
}

func TestPlannerRetriesOrdinaryErrorsWithoutEmptyAssistant(t *testing.T) {
	var calls atomic.Int32
	planner, _, _ := newTestPlanner(t, plannerGeneratorFunc(func(_ context.Context, _ string, messages []provider.Message, _ []map[string]any, _ string, emit func(provider.StreamEvent) error) error {
		if calls.Add(1) == 1 {
			return &provider.StatusError{Status: 502}
		}
		if len(messages) != 2 || messages[1].Role != "user" {
			t.Errorf("retry duplicated messages: %+v", messages)
		}
		return emit(provider.StreamEvent{Text: "成功", Finish: "stop"})
	}))
	id := createPlannerThread(t, planner, PlannerOptions{})
	sendPlanner(t, planner, id)
	failed := waitPlanner(t, planner, id, func(thread PlannerThread) bool { return thread.Status == "error" })
	if !failed.CanContinue || len(failed.Messages) != 1 {
		t.Fatalf("failure left an empty reply: %+v", failed)
	}
	if _, err := planner.PlannerAction(context.Background(), "planner.retry", []byte(mustPlannerJSON(map[string]any{"id": id, "revision": failed.Revision}))); err != nil {
		t.Fatal(err)
	}
	waitPlanner(t, planner, id, func(thread PlannerThread) bool { return thread.Status == "idle" })
}

func TestPlannerGitStatusIsScopedAndReadOnly(t *testing.T) {
	if _, err := exec.LookPath("git"); err != nil {
		t.Skip("Git unavailable")
	}
	root := t.TempDir()
	git := func(args ...string) {
		t.Helper()
		cmd := exec.Command("git", args...)
		cmd.Dir = root
		if out, err := cmd.CombinedOutput(); err != nil {
			t.Fatalf("git %v: %v: %s", args, err, out)
		}
	}
	git("init", "--quiet")
	workspace := filepath.Join(root, "project")
	if err := os.Mkdir(workspace, 0700); err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{"project/go.mod", "sibling.txt"} {
		if err := os.WriteFile(filepath.Join(root, name), []byte("new"), 0600); err != nil {
			t.Fatal(err)
		}
	}
	status, err := plannerGitStatus(context.Background(), workspace)
	if err != nil || !strings.Contains(status, "project/") || strings.Contains(status, "sibling.txt") {
		t.Fatalf("workspace status %q: %v", status, err)
	}
	git("config", "filter.planner-test.clean", "false")
	if _, err = plannerGitStatus(context.Background(), workspace); err == nil || !strings.Contains(err.Error(), "可执行 Git 过滤器") {
		t.Fatalf("unsafe Git configuration was accepted: %v", err)
	}
}
