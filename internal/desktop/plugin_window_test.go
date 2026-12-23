package desktop

import (
	"encoding/json"
	"os/exec"
	"path/filepath"
	"testing"
)

type sharedCommandResult struct {
	OK    bool `json:"ok"`
	Value struct {
		ExecutedBy string `json:"executedBy"`
		Command    string `json:"command"`
	} `json:"value"`
}

func TestPluginWindowRoutesCommandsAndReleasesItsScope(t *testing.T) {
	node, err := exec.LookPath("node")
	if err != nil {
		t.Skip("node is not installed; the executable plugin-window probe needs it")
	}
	probe, err := filepath.Abs("testdata/plugin_window_probe.cjs")
	if err != nil {
		t.Fatal(err)
	}
	source, err := filepath.Abs("assets/bootstrap.js")
	if err != nil {
		t.Fatal(err)
	}
	t.Run("native", func(t *testing.T) { runPluginWindowProbe(t, node, probe, source) })
	t.Run("windows-main-bridge", func(t *testing.T) { runPluginWindowProbe(t, node, probe, source, "--windows-main-bridge") })
}

func runPluginWindowProbe(t *testing.T, node string, args ...string) {
	t.Helper()
	output, err := exec.Command(node, args...).CombinedOutput()
	if err != nil {
		t.Fatalf("plugin-window probe failed: %v\n%s", err, output)
	}
	var run struct {
		Opened probeResult `json:"opened"`
		Window struct {
			Surface             string `json:"surface"`
			PluginID            string `json:"pluginId"`
			LegacyPlannerWindow bool   `json:"legacyPlannerWindow"`
		} `json:"window"`
		ForeignRegistration probeResult `json:"foreignRegistration"`
		MainRegistration    probeResult `json:"mainRegistration"`
		PopupRegistration   probeResult `json:"popupRegistration"`
		CrossWindow         struct {
			OK    bool `json:"ok"`
			Value struct {
				ExecutedBy string `json:"executedBy"`
				Command    string `json:"command"`
				Args       struct {
					SessionID string `json:"sessionId"`
				} `json:"args"`
			} `json:"value"`
		} `json:"crossWindow"`
		SharedCommand    sharedCommandResult `json:"sharedCommand"`
		SharedAfterClose sharedCommandResult `json:"sharedAfterClose"`
		ReverseWindow    struct {
			OK    bool `json:"ok"`
			Value struct {
				ExecutedBy string `json:"executedBy"`
			} `json:"value"`
		} `json:"reverseWindow"`
		View struct {
			OK    bool `json:"ok"`
			Value struct {
				InstanceID string `json:"instanceId"`
			} `json:"value"`
		} `json:"view"`
		MainView struct {
			OK    bool `json:"ok"`
			Value struct {
				InstanceID string `json:"instanceId"`
			} `json:"value"`
		} `json:"mainView"`
		DistinctInstanceIDs bool `json:"distinctInstanceIds"`
		BeforeCloseViews    int  `json:"beforeCloseViews"`
		Closed              struct {
			Destroyed          bool `json:"destroyed"`
			RendererRemoved    bool `json:"rendererRemoved"`
			Views              int  `json:"views"`
			OwnedViewDestroyed bool `json:"ownedViewDestroyed"`
			MainViewAlive      bool `json:"mainViewAlive"`
			DetachedViews      int  `json:"detachedViews"`
			PopupCommand       bool `json:"popupCommand"`
			ClosedCoreViews    []struct {
				PluginID   string `json:"pluginId"`
				ViewID     string `json:"viewId"`
				InstanceID string `json:"instanceId"`
			} `json:"closedCoreViews"`
		} `json:"closed"`
		ClosedCommand struct {
			Refused string `json:"refused"`
		} `json:"closedCommand"`
		MainStillWorks struct {
			OK bool `json:"ok"`
		} `json:"mainStillWorks"`
		MainViewReload struct {
			OK bool `json:"ok"`
		} `json:"mainViewReload"`
		HudOpened probeResult `json:"hudOpened"`
		HudWindow struct {
			Surface       string `json:"surface"`
			PluginID      string `json:"pluginId"`
			Hud           bool   `json:"hud"`
			AlwaysOnTop   bool   `json:"alwaysOnTop"`
			Frame         bool   `json:"frame"`
			ShownInactive bool   `json:"shownInactive"`
			X             int    `json:"x"`
			Y             int    `json:"y"`
		} `json:"hudWindow"`
		HudClosed    probeResult `json:"hudClosed"`
		HudDestroyed bool        `json:"hudDestroyed"`
		HudSelfClose struct {
			Expired   bool `json:"expired"`
			Cancelled bool `json:"cancelled"`
			Released  bool `json:"released"`
		} `json:"hudSelfClose"`
		HudEvents []struct {
			PluginID string `json:"pluginId"`
			Open     bool   `json:"open"`
		} `json:"hudEvents"`
		HudInitFailure          probeResult `json:"hudInitFailure"`
		HudDanglingAfterFailure bool        `json:"hudDanglingAfterFailure"`
		HudConcurrent           struct {
			OpenAOk                    bool `json:"openAOk"`
			OpenBOk                    bool `json:"openBOk"`
			CreatedCountOnParallelOpen int  `json:"createdCountOnParallelOpen"`
			CloseOk                    bool `json:"closeOk"`
			ReopenOk                   bool `json:"reopenOk"`
			FinalCloseOk               bool `json:"finalCloseOk"`
			RemainingLiveCount         int  `json:"remainingLiveCount"`
			DanglingRegistry           bool `json:"danglingRegistry"`
		} `json:"hudConcurrent"`
		FrameNavigateGuard struct {
			HostRegistered                  bool `json:"hostRegistered"`
			PluginRegistered                bool `json:"pluginRegistered"`
			HostBlocksSrcdocExternal        bool `json:"hostBlocksSrcdocExternal"`
			HostBlocksSrcdocBlank           bool `json:"hostBlocksSrcdocBlank"`
			HostAllowsInitialSrcdoc         bool `json:"hostAllowsInitialSrcdoc"`
			HostAllowsNonSandboxSubframe    bool `json:"hostAllowsNonSandboxSubframe"`
			PluginBlocksAnySubframeExternal bool `json:"pluginBlocksAnySubframeExternal"`
			PluginAllowsSrcdoc              bool `json:"pluginAllowsSrcdoc"`
		} `json:"frameNavigateGuard"`
		HostClosePluginWindows struct {
			ReopenedOk                bool `json:"reopenedOk"`
			ForeignClosedCount        int  `json:"foreignClosedCount"`
			AliveAfterForeign         bool `json:"aliveAfterForeign"`
			HostClosedCount           int  `json:"hostClosedCount"`
			DestroyedAfterHostReclaim bool `json:"destroyedAfterHostReclaim"`
			DanglingRegistry          bool `json:"danglingRegistry"`
		} `json:"hostClosePluginWindows"`
		HudDelayedAuthCancelled struct {
			ReclaimOk        bool `json:"reclaimOk"`
			OpenCancelled    bool `json:"openCancelled"`
			CreatedWindows   int  `json:"createdWindows"`
			DanglingRegistry bool `json:"danglingRegistry"`
		} `json:"hudDelayedAuthCancelled"`
	}
	if err := json.Unmarshal(output, &run); err != nil {
		t.Fatalf("unreadable probe answer: %v\n%s", err, output)
	}
	if !run.Opened.OK || run.Window.Surface != "plugin" || run.Window.PluginID != "kimicode-plus.planner" || run.Window.LegacyPlannerWindow {
		t.Fatalf("window did not follow the core-authorized plugin: %#v", run)
	}
	if run.ForeignRegistration.OK {
		t.Fatal("a plugin registered another plugin's command in its window")
	}
	if !run.MainRegistration.OK || !run.PopupRegistration.OK {
		t.Fatalf("valid command registrations failed: %#v", run)
	}
	if !run.CrossWindow.OK || run.CrossWindow.Value.ExecutedBy != "host" || run.CrossWindow.Value.Args.SessionID != "session-1" {
		t.Fatalf("command did not run in the owning main window: %#v", run.CrossWindow)
	}
	for _, result := range []sharedCommandResult{run.SharedCommand, run.SharedAfterClose} {
		if !result.OK || result.Value.ExecutedBy != "host" || result.Value.Command != "planner.shared" {
			t.Fatalf("shared command lost the main owner: %#v", result)
		}
	}
	if !run.ReverseWindow.OK || run.ReverseWindow.Value.ExecutedBy != "plugin" {
		t.Fatalf("command did not run in the owning popup: %#v", run.ReverseWindow)
	}
	if !run.View.OK || !run.MainView.OK || !run.DistinctInstanceIDs || run.BeforeCloseViews != 2 {
		t.Fatalf("window view instances were not isolated: %#v", run)
	}
	if !run.Closed.Destroyed || !run.Closed.RendererRemoved || run.Closed.Views != 1 || !run.Closed.OwnedViewDestroyed || !run.Closed.MainViewAlive || run.Closed.DetachedViews != 1 || run.Closed.PopupCommand {
		t.Fatalf("closing the popup leaked or broke views: %#v", run)
	}
	if len(run.Closed.ClosedCoreViews) != 1 || run.Closed.ClosedCoreViews[0].InstanceID != run.View.Value.InstanceID || run.Closed.ClosedCoreViews[0].ViewID != "web" {
		t.Fatalf("closing the popup did not release its core view record: %#v", run.Closed.ClosedCoreViews)
	}
	if run.ClosedCommand.Refused != "PLUGIN_COMMAND_UNAVAILABLE" || !run.MainStillWorks.OK || !run.MainViewReload.OK {
		t.Fatalf("closed-window routing or main view was not kept healthy: %#v", run)
	}
	if !run.HudOpened.OK || !run.HudWindow.Hud || !run.HudWindow.AlwaysOnTop || !run.HudWindow.Frame || !run.HudWindow.ShownInactive || run.HudWindow.PluginID != "kimicode-plus.planner" || !run.HudClosed.OK || !run.HudDestroyed {
		t.Fatalf("hud window lifecycle failed: %#v", run)
	}
	if run.HudWindow.X != 1040 || run.HudWindow.Y != 780 {
		t.Fatalf("expected HUD first-open corner coordinates (1040, 780), got (%d, %d)", run.HudWindow.X, run.HudWindow.Y)
	}
	if !run.HudSelfClose.Expired || !run.HudSelfClose.Cancelled || !run.HudSelfClose.Released {
		t.Fatalf("HUD self-close did not release the window: %#v", run.HudSelfClose)
	}
	if len(run.HudEvents) < 2 || !run.HudEvents[0].Open || run.HudEvents[len(run.HudEvents)-1].Open {
		t.Fatalf("expected ekd:hud-state open=true then open=false broadcasts, got %#v", run.HudEvents)
	}
	if run.HudInitFailure.OK || run.HudDanglingAfterFailure {
		t.Fatalf("failed HUD init must reject and remove dangling window record: failure=%#v dangling=%v", run.HudInitFailure, run.HudDanglingAfterFailure)
	}
	if !run.HudConcurrent.OpenAOk || !run.HudConcurrent.OpenBOk || run.HudConcurrent.CreatedCountOnParallelOpen != 1 || !run.HudConcurrent.CloseOk || !run.HudConcurrent.ReopenOk || !run.HudConcurrent.FinalCloseOk || run.HudConcurrent.RemainingLiveCount != 0 || run.HudConcurrent.DanglingRegistry {
		t.Fatalf("concurrent HUD open/close serialization failed: %#v", run.HudConcurrent)
	}
	if !run.FrameNavigateGuard.HostRegistered || !run.FrameNavigateGuard.PluginRegistered || !run.FrameNavigateGuard.HostBlocksSrcdocExternal || !run.FrameNavigateGuard.HostBlocksSrcdocBlank || !run.FrameNavigateGuard.HostAllowsInitialSrcdoc || !run.FrameNavigateGuard.HostAllowsNonSandboxSubframe || !run.FrameNavigateGuard.PluginBlocksAnySubframeExternal || !run.FrameNavigateGuard.PluginAllowsSrcdoc {
		t.Fatalf("will-frame-navigate sandbox guard check failed: %#v", run.FrameNavigateGuard)
	}
	if !run.HostClosePluginWindows.ReopenedOk || run.HostClosePluginWindows.ForeignClosedCount != 0 || !run.HostClosePluginWindows.AliveAfterForeign || run.HostClosePluginWindows.HostClosedCount != 1 || !run.HostClosePluginWindows.DestroyedAfterHostReclaim || run.HostClosePluginWindows.DanglingRegistry {
		t.Fatalf("host.closePluginWindows reclaim failed: %#v", run.HostClosePluginWindows)
	}
	if !run.HudDelayedAuthCancelled.ReclaimOk || !run.HudDelayedAuthCancelled.OpenCancelled || run.HudDelayedAuthCancelled.CreatedWindows != 0 || run.HudDelayedAuthCancelled.DanglingRegistry {
		t.Fatalf("delayed HUD auth was not cancelled by host.closePluginWindows: %#v", run.HudDelayedAuthCancelled)
	}
}
