package desktop

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestParseMainPIDRequiresIsolatedProfile(t *testing.T) {
	executable := "/Applications/Kimi Code.app/Contents/MacOS/Kimi Code"
	output := []byte(" 101 1 " + executable + " --user-data-dir=/tmp/isolated --no-first-run\n 102 101 " + executable + " --type=renderer --user-data-dir=/tmp/isolated\n")
	pid, err := parseMainPID(output, executable, "/tmp/isolated")
	if err != nil || pid != 101 {
		t.Fatalf("unexpected pid %d: %v", pid, err)
	}
	if _, err = parseMainPID(output, executable, "/tmp/other"); err == nil {
		t.Fatal("other profile must not match")
	}
	output = append(output, []byte(" 103 1 "+executable+" --user-data-dir=/tmp/isolated\n")...)
	if _, err = parseMainPID(output, executable, "/tmp/isolated"); err == nil {
		t.Fatal("multiple main processes must be refused")
	}
}
func TestHostContractIsVersionAgnostic(t *testing.T) {
	for _, version := range []string{"1.3.4", "1.3.5", "1.3.7"} {
		identity := HostIdentity{Type: "browser", AppVersion: version, Electron: SupportedElectron}
		contract, err := identity.Contract()
		if err != nil {
			t.Fatalf("verified host %s rejected: %v", version, err)
		}
		if !contract.Verified {
			t.Fatalf("verified host %s not marked verified", version)
		}
	}
	unknown := HostIdentity{Type: "browser", AppVersion: "1.9.9", Electron: SupportedElectron}
	contract, err := unknown.Contract()
	if err != nil {
		t.Fatalf("unknown version with valid process type was rejected: %v", err)
	}
	if contract.Verified {
		t.Fatal("unknown version must not be marked human-verified")
	}
	if got := HostVersionNote(contract.AppVersion, contract.Electron); got != UnverifiedVersionNote {
		t.Fatalf("HostVersionNote = %q, want %q", got, UnverifiedVersionNote)
	}
	if _, err := (HostIdentity{Type: "renderer", AppVersion: "1.3.7", Electron: SupportedElectron}).Contract(); err == nil {
		t.Fatal("non-browser process must be rejected")
	}
	if _, err := (HostIdentity{Type: "browser", AppVersion: "", Electron: SupportedElectron}).Contract(); err == nil {
		t.Fatal("empty appVersion must be rejected")
	}
}

func TestNativeDOMAllowsEmptyOfficialChat(t *testing.T) {
	capabilities := map[string]bool{"ptShell": true, "ptBody": true, "sideColumn": true, "sideFooter": true, "chat": false, "composer": false, "sideChat": false}
	if missing := missingNativeCapability(capabilities); missing != "" {
		t.Fatalf("empty official chat blocked unrelated surfaces: %s", missing)
	}
	capabilities["sideFooter"] = false
	if missing := missingNativeCapability(capabilities); missing != "sideFooter" {
		t.Fatalf("missing required mount was accepted: %s", missing)
	}
}

func TestDarwinDOMWaitStaysWithinInspectorFuse(t *testing.T) {
	if darwinDOMWaitBudget >= darwinInspectorFuse {
		t.Fatalf("DOM wait budget %v must stay below inspector fuse %v", darwinDOMWaitBudget, darwinInspectorFuse)
	}
	if darwinMountedGrace >= darwinDOMWaitBudget {
		t.Fatalf("mounted grace %v must stay below DOM wait budget %v", darwinMountedGrace, darwinDOMWaitBudget)
	}
	partial := map[string]bool{"appMounted": true, "ptShell": true, "ptBody": true, "sideColumn": false, "sideFooter": false}
	if domReadyForNativeAttach(partial, 100*time.Millisecond) {
		t.Fatal("partial mounted DOM should wait brief hydration grace")
	}
	if !domReadyForNativeAttach(partial, darwinMountedGrace) {
		t.Fatal("mounted DOM with alternate sidebar layout must proceed before inspector fuse expires")
	}
	if domReadyForNativeAttach(map[string]bool{"appMounted": false}, darwinMountedGrace) {
		t.Fatal("unmounted app must not proceed")
	}
}

func TestIsMainRendererURLFiltersAuxiliaryPages(t *testing.T) {
	accepted := []string{
		"app://renderer/",
		"app://renderer/index.html",
		"app://renderer/index.html#/sessions/s1",
		"app://renderer/sessions/s1",
	}
	for _, u := range accepted {
		if !isMainRendererURL(u) {
			t.Fatalf("expected main renderer URL %q to be accepted", u)
		}
	}
	rejected := []string{
		"app://renderer/browser-control.html",
		"app://renderer/browser-overlay.html",
		"app://renderer/screenshot.html",
		"app://renderer/aux-popup.html?id=1",
		"https://example.com/index.html",
	}
	for _, u := range rejected {
		if isMainRendererURL(u) {
			t.Fatalf("expected auxiliary URL %q to be rejected", u)
		}
	}
}

func TestEventBusScopesAndUnknownCursor(t *testing.T) {
	bus := NewEventBus()
	initial := bus.Poll(context.Background(), -1, []string{"session:a"}, 0)
	if initial.Next != 0 || len(initial.Events) != 0 {
		t.Fatalf("unexpected initial page: %+v", initial)
	}
	bus.Publish("session:a", "a")
	bus.Publish("session:b", "b")
	page := bus.Poll(context.Background(), initial.Next, []string{"session:a"}, 0)
	if len(page.Events) != 1 || page.Events[0].Value != "a" || page.Next != 2 {
		t.Fatalf("events crossed scopes: %+v", page)
	}
	page = bus.Poll(context.Background(), 99, []string{"session:a"}, 0)
	if len(page.Events) != 0 {
		t.Fatalf("future cursor must not invent events: %+v", page)
	}
}

func TestEventBusUnrelatedEventsDoNotExtendPollDeadline(t *testing.T) {
	bus := NewEventBus()
	ctx, cancel := context.WithTimeout(t.Context(), time.Second)
	defer cancel()
	published := make(chan struct{})
	go func() {
		defer close(published)
		ticker := time.NewTicker(5 * time.Millisecond)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				bus.Publish("other", nil)
			}
		}
	}()
	page := bus.Poll(ctx, 0, []string{"cache"}, 50*time.Millisecond)
	endedByContext := ctx.Err()
	cancel()
	<-published
	if endedByContext != nil || len(page.Events) != 0 || page.Next == 0 {
		t.Fatalf("poll did not honor its own deadline: context=%v page=%+v", endedByContext, page)
	}
}

func TestEventBusCloseReleasesPendingPoll(t *testing.T) {
	bus := NewEventBus()
	done := make(chan EventPage, 1)
	go func() {
		done <- bus.Poll(context.Background(), 0, []string{"accounts"}, 10*time.Second)
	}()
	time.Sleep(50 * time.Millisecond)
	started := time.Now()
	bus.Close()
	select {
	case page := <-done:
		if len(page.Events) != 0 {
			t.Fatalf("closed poll invented events: %+v", page)
		}
		if elapsed := time.Since(started); elapsed > time.Second {
			t.Fatalf("close took %s, want an immediate return", elapsed)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("Close did not release a pending poll")
	}
	// A poll issued after Close must return immediately too.
	page := bus.Poll(context.Background(), 0, nil, 10*time.Second)
	if len(page.Events) != 0 {
		t.Fatalf("poll after close: %+v", page)
	}
	// Close is idempotent.
	bus.Close()
}

func TestSessionViewPreservesMessagesAndPlanApproval(t *testing.T) {
	cache := cachedSession{
		session: NativeSession{ID: "s1", Title: "one"},
		turns: []NativeTurn{{TurnID: "turn1", Items: []NativeItem{
			{ItemID: "u1", Type: "user_message", Text: "hello", CreatedAt: "2026-11-16T00:00:00Z", Attachments: []NativeAttachment{{Kind: "file", Name: "note.txt"}}},
			{ItemID: "a1", Type: "assistant_message", Text: "world"},
			{ItemID: "tool1", Type: "tool_call", Name: "plan", InteractionID: "i1", Stage: "awaiting_approval", Display: []byte(`{"kind":"plan_review","plan":"steps","review":{"state":"pending"},"options":[{"label":"执行"}]}`)},
		}}},
	}
	view := sessionViewFromCache(cache)
	if len(view.Messages) != 3 || view.Messages[0].Role != "user" || view.Messages[1].Text != "world" || view.Messages[2].Role != "tool" {
		t.Fatalf("messages changed: %+v", view.Messages)
	}
	if len(view.Messages[0].Attachments) != 1 || view.Messages[0].Attachments[0].Name != "note.txt" {
		t.Fatalf("message attachments lost: %+v", view.Messages[0])
	}
	if view.Messages[0].At != "2026-11-16T00:00:00Z" || view.Messages[1].At != "" {
		t.Fatalf("message timestamps changed: %+v", view.Messages)
	}
	if len(view.Approvals) != 1 || view.Approvals[0].Detail != "steps" || view.Approvals[0].Options[0].Value != "执行" {
		t.Fatalf("approval changed: %+v", view.Approvals)
	}
}

func TestTurnEndedPreservesStreamedItems(t *testing.T) {
	service := &NativeService{bus: NewEventBus(), cache: map[string]cachedSession{
		"s1": {session: NativeSession{ID: "s1", Busy: true, MainTurnActive: true}, turns: []NativeTurn{{TurnID: "turn1", Items: []NativeItem{{ItemID: "a1", Type: "assistant_message", Text: "complete reply"}}}}},
	}}
	service.applyFrame(NativeFrame{Type: "turn.ended", SessionID: "s1", Turn: NativeTurn{TurnID: "turn1"}})
	view := sessionViewFromCache(service.cache["s1"])
	if len(view.Messages) != 1 || view.Messages[0].Text != "complete reply" {
		t.Fatalf("turn completion erased messages: %+v", view.Messages)
	}
	if view.Session.Busy || view.Session.MainTurnActive {
		t.Fatal("turn completion did not release busy state")
	}
}

func TestAutomationDefaultsAreIndependentAndDisabled(t *testing.T) {
	settings := defaultAutomationSettings()
	if settings.KeepAlive.Enabled || settings.Compaction.Enabled || settings.Recovery.Enabled {
		t.Fatal("automation must be opt-in")
	}
	if settings.KeepAlive.Minutes != 25 || settings.Compaction.IdleMinutes != 25 || settings.Compaction.ContextThreshold != 60 {
		t.Fatalf("unexpected defaults: %+v", settings)
	}
}

func TestEventPollWithoutScopesDoesNotPanic(t *testing.T) {
	service := &NativeService{bus: NewEventBus()}
	ctx, cancel := context.WithTimeout(context.Background(), time.Second)
	defer cancel()
	value, err := service.Action(ctx, "events.poll", []byte(`{"after":0,"waitMs":0}`))
	if err != nil {
		t.Fatal(err)
	}
	page, ok := value.(EventPage)
	if !ok || len(page.Events) != 0 {
		t.Fatalf("unexpected page: %+v", value)
	}
}

func TestPromptPreservesPermissionAndLocalAttachments(t *testing.T) {
	file := filepath.Join(t.TempDir(), "note.txt")
	if err := os.WriteFile(file, []byte("synthetic attachment"), 0600); err != nil {
		t.Fatal(err)
	}
	var body map[string]any
	requests := 0
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		requests++
		if r.URL.Path != "/api/v1/sessions/s1/prompts" {
			t.Errorf("unexpected path %s", r.URL.Path)
		}
		body = nil
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			t.Error(err)
		}
		writeNativeTestEnvelope(w, map[string]any{"prompt_id": "p1"})
	}))
	defer server.Close()
	kap := NewKAPClient("")
	kap.base, kap.token = server.URL, "synthetic"
	service := &NativeService{kap: kap, cache: map[string]cachedSession{}}
	input := map[string]any{"id": "s1", "text": "review", "mode": "plan", "permissionMode": "manual", "attachments": []any{file}}
	if _, err := service.sendPrompt(context.Background(), input); err != nil {
		t.Fatal(err)
	}
	if body["permission_mode"] != "manual" || body["plan_mode"] != true {
		t.Fatalf("prompt controls changed: %+v", body)
	}
	content := body["content"].([]any)
	if len(content) != 2 || content[1].(map[string]any)["path"] != file {
		t.Fatalf("attachment lost: %+v", content)
	}
	delete(input, "permissionMode")
	if _, err := service.sendPrompt(context.Background(), input); err != nil {
		t.Fatal(err)
	}
	if _, exists := body["permission_mode"]; exists {
		t.Fatalf("inherited permission was overridden: %+v", body)
	}
	input["permissionMode"] = "unknown"
	if _, err := service.sendPrompt(context.Background(), input); err == nil {
		t.Fatal("invalid permission accepted")
	}
	delete(input, "permissionMode")
	input["attachments"] = []any{"relative.txt"}
	if _, err := service.sendPrompt(context.Background(), input); err == nil {
		t.Fatal("relative attachment accepted")
	}
	if requests != 2 {
		t.Fatalf("invalid input sent %d requests", requests)
	}
}

func TestReplyRejectsUnknownDecision(t *testing.T) {
	service := &NativeService{bus: NewEventBus()}
	for _, decision := range []string{"approve", "APPROVED", "ok", ""} {
		_, err := service.reply(context.Background(), map[string]any{
			"id": "s1", "interactionId": "i1", "value": map[string]any{"decision": decision},
		})
		if err == nil {
			t.Fatalf("decision %q was accepted", decision)
		}
		if service.kap != nil {
			t.Fatal("a rejected decision must not reach the official client")
		}
	}
}
