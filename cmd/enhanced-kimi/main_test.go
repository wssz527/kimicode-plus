package main

import (
	"context"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
	"time"

	"enhancedkimi/internal/desktop"
	"enhancedkimi/internal/server"
)

// TestEffectiveCommandKimiHomeMatchesLauncherDefaults locks the single KimiHome
// default shared by the attach, launch and core entries: explicit wins, daily
// instances fall back to KIMI_CODE_HOME then ~/.kimi-code, isolated profiles
// and consent-less installs must stay explicit.
func TestEffectiveCommandKimiHomeMatchesLauncherDefaults(t *testing.T) {
	t.Setenv("KIMI_CODE_HOME", "")
	if got := effectiveCommandKimiHome(`D:\Home`, "", true); got != `D:\Home` {
		t.Fatalf("explicit kimi-home must win: %q", got)
	}
	if got := effectiveCommandKimiHome("", `D:\Profile`, true); got != "" {
		t.Fatalf("isolated profile must stay explicit: %q", got)
	}
	if got := effectiveCommandKimiHome("", "", false); got != "" {
		t.Fatalf("consent-less install must stay explicit: %q", got)
	}
	t.Setenv("KIMI_CODE_HOME", `D:\EnvHome`)
	if got := effectiveCommandKimiHome("", "", true); got != `D:\EnvHome` {
		t.Fatalf("daily instance must honor KIMI_CODE_HOME: %q", got)
	}
	t.Setenv("KIMI_CODE_HOME", "")
	home, err := os.UserHomeDir()
	if err != nil {
		t.Skipf("no user home: %v", err)
	}
	if got := effectiveCommandKimiHome("", "", true); got != filepath.Join(home, ".kimi-code") {
		t.Fatalf("daily instance must default to ~/.kimi-code: %q", got)
	}
	if effectiveCommandKimiHome("", "", true) != desktop.EffectiveKimiHomeDefault("", "", true) {
		t.Fatal("CLI default drifted from the shared launcher default")
	}
}

// A server-wide WriteTimeout would cap every generation at one value. The chat
// path needs its own, larger budget, so the global field must stay unset.
func TestServerHasNoGlobalWriteTimeout(t *testing.T) {
	srv := newHTTPServer(http.NotFoundHandler())
	if srv.WriteTimeout != 0 {
		t.Fatalf("WriteTimeout %s would truncate a long completion", srv.WriteTimeout)
	}
	if srv.ReadHeaderTimeout == 0 || srv.ReadTimeout == 0 {
		t.Fatal("request read budgets must stay bounded")
	}
	if srv.MaxHeaderBytes != 16<<10 {
		t.Fatalf("header cap %d", srv.MaxHeaderBytes)
	}
}

// The chat write budget has to outlive both the old 60-second global cap and
// the shared provider chat budget, otherwise the socket closes mid-generation.
func TestChatWriteBudgetOutlivesLegacyCap(t *testing.T) {
	if server.ChatWriteBudget <= 60*time.Second {
		t.Fatalf("chat write budget %s does not exceed the old 60s cap", server.ChatWriteBudget)
	}
	if server.DefaultWriteBudget > server.ChatWriteBudget {
		t.Fatalf("default budget %s exceeds the chat budget %s", server.DefaultWriteBudget, server.ChatWriteBudget)
	}
}

// A slow chat handler must keep writing past the old 60-second cap on a real
// connection. The delay is scaled to prove the mechanism: the handler extends
// its deadline per write and the response survives a client read timeout that
// is shorter than the legacy cap but longer than the extension unit.
func TestChatResponseSurvivesServerWriteDeadline(t *testing.T) {
	const extension = 150 * time.Millisecond
	handler := server.Deadlines{Chat: extension, Default: 60 * time.Second}.Handler(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		flusher, ok := w.(http.Flusher)
		if !ok {
			t.Error("response writer cannot flush")
			return
		}
		for i := 0; i < 4; i++ {
			time.Sleep(extension / 2)
			if err := server.ExtendWriteDeadline(w, extension); err != nil {
				t.Errorf("extend write deadline: %v", err)
				return
			}
			w.Write([]byte("x"))
			flusher.Flush()
		}
	}))
	srv := newHTTPServer(handler)
	remote := httptest.NewServer(srv.Handler)
	defer remote.Close()
	client := &http.Client{Timeout: 4 * extension}
	res, err := client.Get(remote.URL + "/enhance/v1/chat/threads/t1/messages")
	if err != nil {
		t.Fatalf("chat response was cut at the first deadline: %v", err)
	}
	defer res.Body.Close()
	buf := make([]byte, 8)
	n, _ := res.Body.Read(buf)
	if n == 0 {
		t.Fatal("no bytes streamed back")
	}
}

func TestShutdownReleasesReadsAndLetsSavesFinish(t *testing.T) {
	stopping, stop := context.WithCancel(context.Background())
	defer stop()
	open := make(chan string, 2)
	finishSave := make(chan struct{})
	done := make(chan string, 2)
	handler := drainReads(stopping, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		open <- r.URL.Path
		select {
		case <-r.Context().Done():
			done <- r.URL.Path
		case <-finishSave:
			done <- "saved"
		}
	}))
	const base = "/enhance/v1/plugin-runtime/"
	for _, path := range []string{"models.list", "storage.set"} {
		go handler.ServeHTTP(httptest.NewRecorder(), httptest.NewRequest(http.MethodPost, base+path, nil))
	}
	<-open
	<-open
	stop()
	select {
	case got := <-done:
		close(finishSave)
		if got != base+"models.list" || <-done != "saved" {
			t.Fatal("shutdown interrupted a write")
		}
	case <-time.After(time.Second):
		close(finishSave)
		t.Fatal("reader still waiting after shutdown")
	}
}
