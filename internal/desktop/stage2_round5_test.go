package desktop

import (
	"context"
	"crypto/ed25519"
	"crypto/rand"
	"encoding/json"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"enhancedkimi/internal/desktop/hostui"
	"github.com/coder/websocket"
)

// TestHostUIHotUpdateChildTimeoutFiresBeforeParent verifies on all three inject
// paths that a hot-update eval whose own deadline (120ms) expires before the
// parent attach context (5s) quarantines the bundle and falls back to embedded.
func TestHostUIHotUpdateChildTimeoutFiresBeforeParent(t *testing.T) {
	pub, priv, err := generateRound5Keys()
	if err != nil {
		t.Fatal(err)
	}
	keys := map[string]ed25519.PublicKey{"test-key": pub}
	hotFiles := map[string][]byte{
		"renderer.js":          []byte("function installNativeRenderer(){ while(true){} }"),
		"provider_enhance.js":  []byte("function createProviderEnhance(){ return {}; }"),
		"host/enhancement.js":  []byte("export const v = 'spin';"),
		"host/enhancement.css": []byte(".spin{}"),
	}
	archive, sha, digest := buildTestHostUIArchive(t, hotFiles)
	entry := HostUIEntry{
		Version:        "0.9.1",
		MinCoreVersion: "0.2.14",
		Archive:        "host-ui-0.2.20.zip",
		ArchiveBytes:   int64(len(archive)),
		ArchiveSHA256:  sha,
		ContentDigest:  digest,
	}
	manifest := signTestHostUIManifest(t, priv, "test-key", entry)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/download/plugins-latest/plugins-manifest.json":
			_, _ = w.Write(manifest)
		case "/download/plugins-latest/" + entry.Archive:
			_, _ = w.Write(archive)
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	previousTimeout := hostui.HotUpdateEvalTimeout
	hostui.HotUpdateEvalTimeout = 120 * time.Millisecond
	t.Cleanup(func() { hostui.HotUpdateEvalTimeout = previousTimeout })

	SetDefaultHostUIKeys(keys)
	t.Cleanup(func() { SetDefaultHostUIKeys(nil) })

	applyBundle := func(t *testing.T, dir string) {
		t.Helper()
		mgr := NewHostUIManager(HostUIOptions{
			DataDir:           dir,
			CoreVersion:       "0.2.14",
			ReleaseBaseURL:    srv.URL,
			AllowInsecureHTTP: true,
			OfficialKeys:      keys,
		})
		if _, err := mgr.Apply(context.Background()); err != nil {
			t.Fatalf("Apply hot bundle failed: %v", err)
		}
	}
	hotOpts := func(dir string) AttachOptions {
		return AttachOptions{
			DataDir:      dir,
			CoreURL:      "http://127.0.0.1:18998",
			PairingToken: strings.Repeat("b", AttachTokenMinLength),
			CoreVersion:  "0.2.14",
		}
	}
	parentCtx := func() (context.Context, context.CancelFunc) {
		return context.WithTimeout(context.Background(), 5*time.Second)
	}

	// 1) Darwin CDP path.
	darwinDir := t.TempDir()
	applyBundle(t, darwinDir)
	fakeCDP := &hangHotDarwinCDP{pid: 4301}
	dctx, dcancel := parentCtx()
	defer dcancel()
	dRes, dErr := runDarwinCDPAttachWithAssets(dctx, fakeCDP, ProcessInfo{PID: 4301, UID: 501, Started: "100", Executable: "/Applications/Kimi Code.app"}, hotOpts(darwinDir), "", nil, nil)
	if dErr != nil || dRes == nil || !fakeCDP.sawEmbedded {
		t.Fatalf("darwin: expected child timeout to quarantine hot bundle and retry embedded, res=%+v err=%v sawEmbedded=%v", dRes, dErr, fakeCDP.sawEmbedded)
	}
	if elapsed := fakeCDP.hotElapsed(); elapsed >= 4*time.Second {
		t.Fatalf("darwin: child timeout fired at %v, parent budget is 5s so it must be far shorter", elapsed)
	}
	after, err := ResolveHostUIAssets(darwinDir, "0.2.14", keys)
	if err != nil || after.Source != "embedded" || after.FallbackReason == "" {
		t.Fatalf("darwin: expected quarantined bundle on disk, got source=%s reason=%q err=%v", after.Source, after.FallbackReason, err)
	}

	// 2) Windows main-process path.
	winDir := t.TempDir()
	applyBundle(t, winDir)
	wsListener := newLocalListener(t)
	winPort := wsListener.Addr().(*net.TCPAddr).Port
	var sawWinMainEmbedded atomic.Bool
	var listenerClosed atomic.Bool
	wsSrv := &httptest.Server{Listener: wsListener}
	wsSrv.Config = &http.Server{Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/json/list":
			_ = json.NewEncoder(w).Encode([]WindowsCDPTarget{{Type: "node", WebSocketDebuggerURL: "ws://127.0.0.1:" + strconv.Itoa(winPort) + "/00000000-0000-4000-a000-00000000c001"}})
		case "/00000000-0000-4000-a000-00000000c001":
			wsHandleMainBridge(t, w, r, &sawWinMainEmbedded, func() {
				if listenerClosed.CompareAndSwap(false, true) {
					wsSrv.CloseClientConnections()
					wsListener.Close()
				}
			})
		}
	})}
	wsSrv.Start()
	t.Cleanup(func() {
		wsSrv.Close()
		wsListener.Close()
	})
	wctx, wcancel := parentCtx()
	defer wcancel()
	wRes, wErr := attachWindowsMain(wctx, WindowsCDPAttachOptions{
		HostPID: 6101, CoreURL: "http://127.0.0.1:18997", PairingToken: strings.Repeat("w", AttachTokenMinLength),
		CoreVersion: "0.2.14",
	}, winDir, winPort, func(context.Context) error { return nil })
	if wErr != nil || wRes == nil || wRes.Status != "installed" || !sawWinMainEmbedded.Load() {
		t.Fatalf("windows main: expected child timeout fallback to embedded, res=%+v err=%v sawEmbedded=%v", wRes, wErr, sawWinMainEmbedded.Load())
	}
	afterWin, err := ResolveHostUIAssets(winDir, "0.2.14", keys)
	if err != nil || afterWin.Source != "embedded" || afterWin.FallbackReason == "" {
		t.Fatalf("windows main: expected quarantined bundle on disk, got source=%s reason=%q err=%v", afterWin.Source, afterWin.FallbackReason, err)
	}

	// 3) Windows CDP renderer path.
	cdpDir := t.TempDir()
	applyBundle(t, cdpDir)
	pairToken := strings.Repeat("c", AttachTokenMinLength)
	coreMux := http.NewServeMux()
	coreMux.HandleFunc("POST /enhance/v1/pair", func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewEncoder(w).Encode(map[string]any{"sessionToken": strings.Repeat("s", 48)})
	})
	coreMux.HandleFunc("POST /enhance/v1/desktop/bridge-session", func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewEncoder(w).Encode(map[string]any{"bridgeKey": strings.Repeat("b", 48)})
	})
	coreSrv := httptest.NewServer(coreMux)
	defer coreSrv.Close()
	var cdpPort int
	var sawCDPEmbedded atomic.Bool
	cdpSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/json/version":
			_ = json.NewEncoder(w).Encode(WindowsCDPVersion{Browser: "Chrome/156.0", UserAgent: "kimi-code-app/1.5.1 Electron/40.4.1"})
		case "/json/list":
			wsURL := "ws://127.0.0.1:" + strconv.Itoa(cdpPort) + "/devtools/page/main-9"
			_ = json.NewEncoder(w).Encode([]WindowsCDPTarget{{ID: "main-9", Type: "page", URL: "app://renderer/index.html", WebSocketDebuggerURL: wsURL}})
		case "/devtools/page/main-9":
			wsHandleCDPPage(t, w, r, &sawCDPEmbedded)
		}
	}))
	defer cdpSrv.Close()
	parsed, _ := urlParse(cdpSrv.URL)
	cdpPort, _ = strconv.Atoi(parsed.Port())
	cctx, ccancel := parentCtx()
	defer ccancel()
	cRes, cErr := AttachWindowsCDP(cctx, WindowsCDPAttachOptions{
		DebugPort: cdpPort, HostPID: 6201, CoreURL: coreSrv.URL, PairingToken: pairToken,
		DataDir: cdpDir, CoreVersion: "0.2.14", Profile: `C:\Temp\iso-r5`,
	})
	if cErr != nil || cRes == nil || !sawCDPEmbedded.Load() {
		t.Fatalf("windows cdp: expected child timeout fallback to embedded, res=%+v err=%v sawEmbedded=%v", cRes, cErr, sawCDPEmbedded.Load())
	}
	afterCDP, err := ResolveHostUIAssets(cdpDir, "0.2.14", keys)
	if err != nil || afterCDP.Source != "embedded" || afterCDP.FallbackReason == "" {
		t.Fatalf("windows cdp: expected quarantined bundle on disk, got source=%s reason=%q err=%v", afterCDP.Source, afterCDP.FallbackReason, err)
	}
}

// hangHotDarwinCDP hangs forever on the hot-update bootstrap expression so the
// child deadline must fire first.
type hangHotDarwinCDP struct {
	mu          sync.Mutex
	pid         int
	evalCount   int
	hotAt       time.Time
	sawEmbedded bool
}

func (f *hangHotDarwinCDP) Evaluate(ctx context.Context, expression string) (json.RawMessage, error) {
	f.mu.Lock()
	f.evalCount++
	n := f.evalCount
	f.mu.Unlock()
	switch {
	case n == 1:
		return json.Marshal(map[string]any{"pid": f.pid, "type": "browser", "appVersion": "1.5.1", "electron": "40.4.1"})
	case n == 2:
		return json.Marshal(map[string]bool{"appMounted": true, "ptShell": true, "ptBody": true, "sideColumn": true, "sideFooter": true, "chat": true, "composer": true, "sideChat": true})
	case expression == darwinBridgeProbeExpression:
		return json.RawMessage(`{"present":false,"cleaned":true,"listening":false,"hasReady":true,"ready":false,"hasChannels":false}`), nil
	case strings.Contains(expression, `globalThis.__ekdNative?.cleanup`):
		return json.RawMessage(`true`), nil
	case strings.Contains(expression, `"hostUiSource":"hot-update"`):
		f.mu.Lock()
		f.hotAt = time.Now()
		f.mu.Unlock()
		<-ctx.Done()
		return nil, ctx.Err()
	case strings.Contains(expression, `"hostUiSource":"embedded"`):
		f.mu.Lock()
		f.sawEmbedded = true
		f.mu.Unlock()
		return json.RawMessage(`{"status":"installed","transport":"main-loopback-rpc","protocol":1}`), nil
	default:
		return json.RawMessage(`{}`), nil
	}
}

func (f *hangHotDarwinCDP) Close(context.Context) error { return nil }

func (f *hangHotDarwinCDP) hotElapsed() time.Duration {
	f.mu.Lock()
	defer f.mu.Unlock()
	if f.hotAt.IsZero() {
		return 0
	}
	return time.Since(f.hotAt)
}

// wsHandleMainBridge mimics the Windows main-process Node debugging target: it
// answers identity probes immediately and hangs on hot-update bootstrap evals.
func wsHandleMainBridge(t *testing.T, w http.ResponseWriter, r *http.Request, sawEmbedded *atomic.Bool, closeListener func()) {
	t.Helper()
	conn, err := websocket.Accept(w, r, nil)
	if err != nil {
		return
	}
	conn.SetReadLimit(32 << 20)
	defer conn.Close(websocket.StatusNormalClosure, "")
	for {
		_, raw, readErr := conn.Read(r.Context())
		if readErr != nil {
			return
		}
		var msg struct {
			ID     int             `json:"id"`
			Method string          `json:"method"`
			Params json.RawMessage `json:"params"`
		}
		if json.Unmarshal(raw, &msg) != nil {
			return
		}
		if msg.Method != "Runtime.evaluate" {
			out, _ := json.Marshal(map[string]any{"id": msg.ID, "result": map[string]any{}})
			_ = conn.Write(r.Context(), websocket.MessageText, out)
			continue
		}
		var p struct {
			Expression string `json:"expression"`
		}
		_ = json.Unmarshal(msg.Params, &p)
		var value any
		switch {
		case strings.Contains(p.Expression, "clearTimeout(globalThis.__ekdDeadline)"):
			value = true
		case strings.Contains(p.Expression, "__ekdDeadline=setTimeout"):
			value = map[string]any{"pid": 6101, "type": "browser", "electron": "40.4.1"}
		case strings.Contains(p.Expression, "appVersion:app.getVersion()"):
			value = map[string]any{"appVersion": "1.5.1", "electron": "40.4.1", "ready": true}
		case strings.Contains(p.Expression, "installNativeBootstrap") && strings.Contains(p.Expression, `"hostUiSource":"hot-update"`):
			// The hot-update bootstrap never settles. The host-side CDP caller
			// reuses this WebSocket session for the fallback, so the handler
			// must keep reading the raw connection on a detached context while
			// dispatching later evals from a second reader loop.
			// A single goroutine owns the WebSocket reader from here on: it
			// swallows the hung eval's frames and answers every later eval with
			// an installed result, so the fallback can complete on this session.
			for {
				_, raw, readErr := conn.Read(context.Background())
				if readErr != nil {
					return
				}
				var m2 struct {
					ID     int             `json:"id"`
					Method string          `json:"method"`
					Params json.RawMessage `json:"params"`
				}
				if json.Unmarshal(raw, &m2) != nil || m2.Method != "Runtime.evaluate" {
					continue
				}
				var p2 struct {
					Expression string `json:"expression"`
				}
				_ = json.Unmarshal(m2.Params, &p2)
				if strings.Contains(p2.Expression, `"hostUiSource":"embedded"`) {
					sawEmbedded.Store(true)
				}
				if strings.Contains(p2.Expression, "('node:inspector').close()") {
					// Mirror the real host: answer the close expression, then the
					// inspector actually closes a moment later.
					resp, _ := json.Marshal(map[string]any{"id": m2.ID, "result": map[string]any{"result": map[string]any{"value": true}}})
					_ = conn.Write(context.Background(), websocket.MessageText, resp)
					conn.Close(websocket.StatusNormalClosure, "inspector closed")
					closeListener()
					return
				}
				resp, _ := json.Marshal(map[string]any{"id": m2.ID, "result": map[string]any{"result": map[string]any{"value": map[string]any{"status": "installed", "transport": "main-loopback-rpc", "protocol": 1}}}})
				_ = conn.Write(context.Background(), websocket.MessageText, resp)
			}
		default:
			if strings.Contains(p.Expression, `"hostUiSource":"embedded"`) {
				sawEmbedded.Store(true)
			}
			value = map[string]any{"status": "installed", "transport": "main-loopback-rpc", "protocol": 1}
		}
		resp, _ := json.Marshal(map[string]any{"id": msg.ID, "result": map[string]any{"result": map[string]any{"value": value}}})
		_ = conn.Write(r.Context(), websocket.MessageText, resp)
	}
}

// wsHandleCDPPage mimics one renderer page target for the CDP injection path.
func wsHandleCDPPage(t *testing.T, w http.ResponseWriter, r *http.Request, sawEmbedded *atomic.Bool) {
	t.Helper()
	conn, err := websocket.Accept(w, r, nil)
	if err != nil {
		return
	}
	conn.SetReadLimit(32 << 20)
	defer conn.Close(websocket.StatusNormalClosure, "")
	for {
		_, raw, readErr := conn.Read(r.Context())
		if readErr != nil {
			return
		}
		var msg struct {
			ID     int             `json:"id"`
			Method string          `json:"method"`
			Params json.RawMessage `json:"params"`
		}
		if json.Unmarshal(raw, &msg) != nil {
			return
		}
		if msg.Method != "Runtime.evaluate" {
			out, _ := json.Marshal(map[string]any{"id": msg.ID, "result": map[string]any{}})
			_ = conn.Write(r.Context(), websocket.MessageText, out)
			continue
		}
		var p struct {
			Expression string `json:"expression"`
		}
		_ = json.Unmarshal(msg.Params, &p)
		if strings.Contains(p.Expression, "__ekdNativeInstallEpoch") && strings.Contains(p.Expression, "installNativeRenderer") {
			if strings.Contains(p.Expression, `"hostUiSource":"embedded"`) {
				sawEmbedded.Store(true)
				value := map[string]any{"status": "installed", "userAgent": "kimi-code-app/1.5.1 Electron/40.4.1"}
				resp, _ := json.Marshal(map[string]any{"id": msg.ID, "result": map[string]any{"result": map[string]any{"value": value}}})
				_ = conn.Write(r.Context(), websocket.MessageText, resp)
				continue
			}
			<-r.Context().Done()
			return
		}
		out, _ := json.Marshal(map[string]any{"id": msg.ID, "result": map[string]any{}})
		_ = conn.Write(r.Context(), websocket.MessageText, out)
	}
}

// TestBootstrapHangRendererDoesNotBlockEmbeddedBoot drives the real bootstrap.js
// through Node: an external rendererSource that never settles must be replaced by
// a later boot whose embedded injection succeeds, and the hung boot's finally
// block must release the chain so the second boot proceeds at all.
func TestBootstrapHangRendererDoesNotBlockEmbeddedBoot(t *testing.T) {
	node, err := exec.LookPath("node")
	if err != nil {
		t.Skip("node is not installed; the bootstrap hang probe needs it")
	}
	dir := t.TempDir()
	probe := filepath.Join(dir, "bootstrap_hang_probe.cjs")
	if err := os.WriteFile(probe, []byte(hangRendererProbe), 0o600); err != nil {
		t.Fatal(err)
	}
	source, err := filepath.Abs("assets/bootstrap.js")
	if err != nil {
		t.Fatal(err)
	}
	runtime := filepath.Join(dir, "runtime.json")
	output, err := exec.Command(node, probe, source, runtime).CombinedOutput()
	if err != nil {
		t.Fatalf("bootstrap hang probe failed: %v\n%s", err, output)
	}
	var got struct {
		FirstStatus  string   `json:"firstStatus"`
		SecondStatus string   `json:"secondStatus"`
		Renderers    []string `json:"renderers"`
		EpochBefore  uint64   `json:"epochBefore"`
		EpochAfter   uint64   `json:"epochAfter"`
	}
	if err := json.Unmarshal(output, &got); err != nil {
		t.Fatalf("unreadable probe JSON: %v\n%s", err, output)
	}
	embeddedCount := 0
	hangCount := 0
	for _, label := range got.Renderers {
		switch label {
		case "embedded":
			embeddedCount++
		case "hang":
			hangCount++
		}
	}
	// The hung first boot must fail or bail instead of wedging the chain, the
	// second boot must install through the embedded renderer, and the global
	// epoch must advance exactly with the second boot.
	if got.FirstStatus == "" || strings.HasPrefix(got.FirstStatus, "error:") && !strings.Contains(got.FirstStatus, "取代") && !strings.Contains(got.FirstStatus, "超时") {
		t.Fatalf("first hung boot ended unexpectedly: %q", got.FirstStatus)
	}
	if got.SecondStatus != "installed" || embeddedCount != 1 || hangCount != 0 || got.EpochAfter <= got.EpochBefore {
		t.Fatalf("hang-then-embedded boot did not recover: status=%q renderers=%v epoch %d->%d", got.SecondStatus, got.Renderers, got.EpochBefore, got.EpochAfter)
	}
}

// hangRendererProbe installs the shipped bootstrap with a rendererSource that
// never settles, then boots again with an embedded one that must win despite
// the hang. cleanup is not required to succeed for the hung boot; the probe
// asserts the epoch advanced, the chain was released, and the embedded bind
// ran exactly once.
const hangRendererProbe = `
const fs = require('node:fs');
const http = require('node:http');
const Module = require('node:module');
const path = require('node:path');

const source = fs.readFileSync(path.resolve(process.argv[2]), 'utf8');
const runtimePath = path.resolve(process.argv[3]);
process.versions.electron = '99.0.0';

let currentElectron = null;
const originalLoad = Module._load;
Module._load = function (request) {
  if (request === 'electron') return currentElectron;
  return originalLoad.apply(this, arguments);
};
globalThis.require = require;

function listen(server) {
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
}

function makeHost(electron, renderers) {
  const page = {
    id: 801,
    url: 'app://renderer/index.html',
    destroyed: false,
    listeners: new Map(),
    onceListeners: new Map(),
    getURL() { return page.url; },
    isDestroyed() { return page.destroyed; },
    on(event, handler) { page.listeners.set(event, handler); return page; },
    once(event, handler) { page.onceListeners.set(event, handler); return page; },
    removeListener(event) { page.listeners.delete(event); return page; },
    setWindowOpenHandler() {},
    async executeJavaScript(expression) {
      if (expression.includes('prefers-color-scheme')) return 'dark';
      if (expression.startsWith('(') && expression.includes('RENDERER(options)') || expression.startsWith('function(options)')) {
        renderers.push(expression);
        if (expression.includes('HANGING_RENDERER')) return new Promise(() => {});
        return { status: 'installed' };
      }
      if (expression.includes('__ekdNativeUI?.remove')) return null;
      return null;
    },
  };
  const electronShim = {
    app: {
      getVersion: () => '9.9.9',
      on() { return this; },
      once() { return this; },
      removeListener() { return this; },
    },
    session: { fromPartition: () => ({}) },
    dialog: { showOpenDialog: async () => ({ canceled: true, filePaths: [] }) },
    shell: { async openExternal() {} },
    BrowserWindow: Object.assign(function () {}, { fromWebContents: () => null }),
    WebContentsView: class {},
    ipcMain: { prependListener() {}, on() {}, removeListener() {} },
    webContents: {
      fromId(id) { return id === page.id ? page : null; },
      getAllWebContents() { return [page]; },
    },
  };
  electronShim.__page = page;
  currentElectron = electronShim;
  return electronShim;
}

function makeCore() {
  return http.createServer((request, response) => {
    let body = '';
    request.on('data', chunk => { body += chunk; });
    request.on('end', () => {
      response.setHeader('Content-Type', 'application/json');
      if (request.url === '/enhance/v1/pair') {
        response.end(JSON.stringify({ sessionToken: 'tok-' + body.length, expiresAt: new Date(Date.now() + 3600_000).toISOString() }));
        return;
      }
      response.end(JSON.stringify({ value: { ok: true } }));
    });
  });
}

function bootOptions(coreURL, pairingToken, rendererSource) {
  return {
    expectedApp: '9.9.9',
    expectedElectron: process.versions.electron,
    coreURL,
    pairingToken,
    runtimePath,
    rendererSource,
    cssSource: '',
    moduleSource: '',
  };
}

(async () => {
  const core = makeCore();
  const port = await listen(core);
  const coreURL = 'http://127.0.0.1:' + port;
  fs.writeFileSync(runtimePath, JSON.stringify({ url: coreURL, pairingToken: 'p'.repeat(48) }), 'utf8');
  const renderers = [];
  makeHost(null, renderers);
  const runBootstrap = new Function('return (' + source + ')')();

  const HANGING_RENDERER = 'async function HANGING_RENDERER(options) { await new Promise(() => {}); }';
  const firstPromise = runBootstrap(bootOptions(coreURL, 'p'.repeat(48), HANGING_RENDERER)).then(
    value => ({ v: value }),
    error => ({ e: error }),
  );
  // The epoch bump of the second boot must make the first boot abandon its
  // bind attempt; the boot chain itself is released by the first boot's
  // finally block regardless.
  const firstEpochBefore = globalThis.__ekdNativeBootEpoch || 0;
  const EMBEDDED_RENDERER = 'async function EMBEDDED_RENDERER(options) { return { status: "installed" }; }';
  const second = await Promise.race([
    runBootstrap(bootOptions(coreURL, 'p'.repeat(48), EMBEDDED_RENDERER)).then(
      value => ({ v: value }),
      error => ({ e: error }),
    ),
    new Promise(resolve => setTimeout(() => resolve({ v: { status: 'second-stuck' } }), 9000)),
  ]);
  const first = await Promise.race([
    firstPromise,
    new Promise(resolve => setTimeout(() => resolve({ v: { status: 'first-still-hanging' } }), 9000)),
  ]);
  const epochAfter = globalThis.__ekdNativeBootEpoch || 0;
  process.stdout.write(JSON.stringify({
    firstStatus: first.e ? 'error:' + first.e.message : (first.v && first.v.status),
    secondStatus: second.e ? 'error:' + second.e.message : (second.v && second.v.status),
    renderers: renderers.map(r => r.includes('HANG') ? 'hang' : 'embedded'),
    epochBefore: firstEpochBefore,
    epochAfter,
  }));
  process.exit(0);
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
`

func generateRound5Keys() (ed25519.PublicKey, ed25519.PrivateKey, error) {
	pub, priv, err := ed25519.GenerateKey(rand.Reader)
	return pub, priv, err
}

func urlParse(raw string) (*url.URL, error) {
	return url.Parse(raw)
}

func TestHostUIApplyAndResetDoNotDeadlockWhenReattachQuarantines(t *testing.T) {
	pub, priv, err := generateRound5Keys()
	if err != nil {
		t.Fatal(err)
	}
	keys := map[string]ed25519.PublicKey{"test-key": pub}
	hotFiles := map[string][]byte{
		"renderer.js":          []byte("function installNativeRenderer(){ return { status: 'ok' }; }"),
		"provider_enhance.js":  []byte("function createProviderEnhance(){ return {}; }"),
		"host/enhancement.js":  []byte("export const v = 'r6';"),
		"host/enhancement.css": []byte(".r6{}"),
	}
	archive, sha, digest := buildTestHostUIArchive(t, hotFiles)
	entry := HostUIEntry{
		Version:        "0.9.1",
		MinCoreVersion: "0.2.14",
		Archive:        "host-ui-0.2.21.zip",
		ArchiveBytes:   int64(len(archive)),
		ArchiveSHA256:  sha,
		ContentDigest:  digest,
	}
	manifest := signTestHostUIManifest(t, priv, "test-key", entry)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/download/plugins-latest/plugins-manifest.json":
			_, _ = w.Write(manifest)
		case "/download/plugins-latest/" + entry.Archive:
			_, _ = w.Write(archive)
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	dir := t.TempDir()
	mgr := NewHostUIManager(HostUIOptions{
		DataDir:           dir,
		CoreVersion:       "0.2.14",
		ReleaseBaseURL:    srv.URL,
		AllowInsecureHTTP: true,
		OfficialKeys:      keys,
		OnApplyReattach: func(ctx context.Context) error {
			// Invoking QuarantineFailedHostUIBundle inside reattach would deadlock
			// if Apply held hostUIDirMutex across OnApplyReattach.
			return QuarantineFailedHostUIBundle(dir, digest, "reattach quarantined hot bundle")
		},
	})
	done := make(chan error, 1)
	go func() {
		_, applyErr := mgr.Apply(context.Background())
		done <- applyErr
	}()
	select {
	case applyErr := <-done:
		if applyErr == nil {
			t.Fatal("expected Apply to reject bundle quarantined during reattach")
		}
	case <-time.After(3 * time.Second):
		t.Fatal("Apply deadlocked when OnApplyReattach called QuarantineFailedHostUIBundle")
	}

	// Install cleanly and verify Reset also releases hostUIDirMutex before reattach,
	// and a mismatched digest quarantine leaves the active bundle and failed marker untouched.
	mgrClean := NewHostUIManager(HostUIOptions{
		DataDir:           dir,
		CoreVersion:       "0.2.14",
		ReleaseBaseURL:    srv.URL,
		AllowInsecureHTTP: true,
		OfficialKeys:      keys,
	})
	if _, err := mgrClean.Apply(context.Background()); err != nil {
		t.Fatalf("clean Apply failed: %v", err)
	}
	if err := QuarantineFailedHostUIBundle(dir, "0000000000000000000000000000000000000000000000000000000000000000", "stale bundle reason"); err != nil {
		t.Fatalf("mismatched quarantine returned error: %v", err)
	}
	if st := mgrClean.Status(); st.Source != "hot-update" || st.FallbackReason != "" {
		t.Fatalf("mismatched quarantine disturbed active bundle: %+v", st)
	}

	mgrReset := NewHostUIManager(HostUIOptions{
		DataDir:           dir,
		CoreVersion:       "0.2.14",
		ReleaseBaseURL:    srv.URL,
		AllowInsecureHTTP: true,
		OfficialKeys:      keys,
		OnApplyReattach: func(ctx context.Context) error {
			return QuarantineFailedHostUIBundle(dir, "", "probe lock during reset")
		},
	})
	resetDone := make(chan error, 1)
	go func() {
		_, resetErr := mgrReset.Reset(context.Background())
		resetDone <- resetErr
	}()
	select {
	case resetErr := <-resetDone:
		if resetErr != nil {
			t.Fatalf("Reset failed: %v", resetErr)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("Reset deadlocked when OnApplyReattach called QuarantineFailedHostUIBundle")
	}
}

func TestKAPReplayResubscribesWhenSessionGenReplacedDuringReplay(t *testing.T) {
	var mu sync.Mutex
	var subFrames []map[string]any
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		conn, err := websocket.Accept(w, r, &websocket.AcceptOptions{InsecureSkipVerify: true})
		if err != nil {
			return
		}
		defer conn.Close(websocket.StatusNormalClosure, "done")
		ctx := r.Context()
		for {
			_, data, err := conn.Read(ctx)
			if err != nil {
				return
			}
			var frame map[string]any
			if json.Unmarshal(data, &frame) != nil {
				continue
			}
			if frame["type"] == "subscribe" {
				mu.Lock()
				subFrames = append(subFrames, frame)
				count := len(subFrames)
				mu.Unlock()
				code := 0
				if count == 1 {
					// Reject the first (stale-gen) replay subscribe; accept the replacement.
					code = 409
				}
				resp, _ := json.Marshal(map[string]any{
					"type":       "response",
					"request_id": frame["request_id"],
					"code":       code,
					"msg":        "stale",
				})
				_ = conn.Write(ctx, websocket.MessageText, resp)
			}
		}
	}))
	defer server.Close()

	kap := NewKAPClient("")
	kap.base = server.URL
	kap.token = "tok"
	if err := kap.Watch("sess-r6"); err != nil {
		t.Fatal(err)
	}
	var swapped atomic.Bool
	kap.replayPassHook = func() {
		if swapped.CompareAndSwap(false, true) {
			// Replace the exact same (session, main) subscription while socket is still
			// unpublished, bumping its generation.
			kap.Unwatch("sess-r6")
			_ = kap.Watch("sess-r6")
		}
	}

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	done := make(chan struct{})
	go func() {
		defer close(done)
		_, _ = kap.runEventConnection(ctx, func(NativeFrame) {})
	}()

	deadline := time.Now().Add(3 * time.Second)
	for time.Now().Before(deadline) {
		mu.Lock()
		n := len(subFrames)
		mu.Unlock()
		if n >= 2 {
			break
		}
		time.Sleep(20 * time.Millisecond)
	}
	cancel()
	<-done

	mu.Lock()
	gotCount := len(subFrames)
	mu.Unlock()
	if gotCount < 2 {
		t.Fatalf("expected second subscribe frame when session generation was replaced during replay, got %d frames", gotCount)
	}
	if gen := kap.SessionAgentWatchGen("sess-r6", "main"); gen == 0 {
		t.Fatal("replacement session generation should remain watched after stale-gen rejection")
	}
}
