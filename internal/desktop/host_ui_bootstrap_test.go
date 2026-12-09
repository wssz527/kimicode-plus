package desktop

import (
	"bytes"
	"context"
	"encoding/json"
	"os"
	"os/exec"
	"path/filepath"
	"testing"
	"time"
)

const hostUIBootstrapProbe = `
const fs = require('node:fs');
const http = require('node:http');
const Module = require('node:module');
const path = require('node:path');
const source = fs.readFileSync(path.resolve(process.argv[2]), 'utf8');
process.versions.electron = '99.0.0';
let nextId = 800;
let themeReadDelayMs = 0;
let electron;

function fakeContents(url) {
  const page = {
    id: nextId++, url, destroyed: false, listeners: new Map(), onceListeners: new Map(),
    root: { dataset: {}, style: {}, classList: { contains() { return false; }, add() {}, remove() {}, toggle() {} } },
    skinVars: {},
    executeJavaScript(expression) {
      if (page.destroyed) return Promise.reject(new Error('destroyed'));
      if (expression.includes('HUD_TEST_RENDERER')) {
        const match = /"themeEpoch":(\d+)/.exec(expression);
        return Promise.resolve({ status: 'installed', themeEpoch: match ? Number(match[1]) : 0 });
      }
      if (expression.includes('ekdpSkinActive') || expression.includes('prefers-color-scheme')) {
        const evaluate = () => {
          const document = { documentElement: page.root };
          const window = { matchMedia: () => ({ matches: false }) };
          const getComputedStyle = () => ({ getPropertyValue: name => page.skinVars[name] || '' });
          return new Function('document', 'window', 'getComputedStyle', 'return ' + expression)(document, window, getComputedStyle);
        };
        if (themeReadDelayMs > 0 && expression.includes('prefers-color-scheme') && !expression.includes('ekdpSkinActive')) {
          return new Promise(resolve => setTimeout(() => resolve(evaluate()), themeReadDelayMs));
        }
        return Promise.resolve(evaluate());
      }
      if (expression.includes('ekd:theme-change')) {
        page.themeEvents = page.themeEvents || [];
        page.themeEvents.push({ theme: /const theme = "dark"/.test(expression) ? 'dark' : 'light', expression });
        return Promise.resolve();
      }
      return Promise.resolve(null);
    },
    getURL() { return page.url; },
    isDestroyed() { return page.destroyed; },
    on(event, handler) { page.listeners.set(event, handler); return page; },
    once(event, handler) { page.onceListeners.set(event, handler); return page; },
    removeListener(event) { page.listeners.delete(event); page.onceListeners.delete(event); return page; },
    emit(event) {
      const once = page.onceListeners.get(event); page.onceListeners.delete(event);
      const handler = page.listeners.get(event);
      once?.({ sender: page }); handler?.({ sender: page });
    },
    setWindowOpenHandler() {},
    destroy() { if (!page.destroyed) { page.destroyed = true; page.emit('destroyed'); } },
  };
  electron.webContents.known.set(page.id, page);
  return page;
}

class FakeWindow {
  constructor(options = {}) {
    this.options = options;
    this.webContents = fakeContents('about:blank');
    this.destroyed = false;
    this.listeners = new Map();
    this.backgroundColor = options.backgroundColor;
    this.bounds = { x: 10, y: 10, width: options.width || 640, height: options.height || 840 };
  }
  on(event, handler) { this.listeners.set(event, handler); }
  setAlwaysOnTop() {}
  setVisibleOnAllWorkspaces() {}
  isDestroyed() { return this.destroyed; }
  getBounds() { return { ...this.bounds }; }
  setBounds(bounds) { this.bounds = { ...bounds }; }
  setBackgroundColor(color) { this.backgroundColor = color; }
  loadURL(url) { this.webContents.url = url; return Promise.resolve(); }
  show() {}
  focus() {}
  showInactive() {}
  close() { this.destroy(); }
  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    this.webContents.destroyed = true;
    this.listeners.get('closed')?.();
    this.webContents.emit('destroyed');
  }
}

function makeElectron(host) {
  const appListeners = new Map();
  const value = {
    app: {
      getVersion: () => '9.9.9',
      on(event, handler) { appListeners.set(event, handler); return this; },
      once(event, handler) { appListeners.set(event, handler); return this; },
      removeListener(event) { appListeners.delete(event); return this; },
    },
    session: { fromPartition: () => ({}) },
    dialog: { showOpenDialog: async () => ({ canceled: true, filePaths: [] }) },
    shell: { openExternal: async () => {} },
    BrowserWindow: Object.assign(FakeWindow, { fromWebContents: () => null }),
    WebContentsView: class {},
    ipcMain: { prependListener() {}, on() {}, removeListener() {} },
    screen: { getPrimaryDisplay: () => ({ workArea: { x: 0, y: 0, width: 1440, height: 900 } }), getAllDisplays: () => [], getDisplayMatching: () => ({ workArea: { x: 0, y: 0, width: 1440, height: 900 } }) },
    webContents: {
      known: new Map(),
      fromId: id => value.webContents.known.get(id),
      getAllWebContents: () => [...value.webContents.known.values()],
    },
  };
  electron = value;
  return value;
}

const originalLoad = Module._load;
Module._load = function(request) { return request === 'electron' ? electron : originalLoad.apply(this, arguments); };
globalThis.require = require;

async function listen(server) {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return 'http://127.0.0.1:' + server.address().port;
}

async function bridge(state, contents, action, payload = {}) {
  const channel = state.channels.get(contents.id);
  const response = await fetch(state.endpoint + '/ekd/native/v1', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: channel.expectedOrigin, 'x-ekd-bridge': channel.key },
    body: JSON.stringify({ protocol: 1, id: 'id-' + action, action, payload }),
  });
  return response.json();
}

(async () => {
  makeElectron(null);
  const hostWindow = new FakeWindow();
  const host = hostWindow.webContents;
  host.url = 'app://renderer/index.html';
  const core = http.createServer((request, response) => {
    let body = '';
    request.on('data', chunk => { body += chunk; });
    request.on('end', () => {
      response.setHeader('Content-Type', 'application/json');
      if (request.url === '/enhance/v1/pair') {
        response.end(JSON.stringify({ sessionToken: 'core-token', expiresAt: new Date(Date.now() + 3600000).toISOString() }));
        return;
      }
      const payload = body ? JSON.parse(body) : {};
      const value = request.url.endsWith('/ui.hud') ? { pluginId: 'probe.hud' } : {};
      response.end(JSON.stringify({ value }));
    });
  });
  const coreURL = await listen(core);
  const run = new Function('return (' + source + ')')();
  await run({
    expectedApp: '9.9.9', expectedElectron: process.versions.electron,
    coreURL, pairingToken: 'p'.repeat(48), rendererSource: 'async function HUD_TEST_RENDERER(options) {}',
    cssSource: '', moduleSource: '',
  });
  const state = globalThis.__ekdNative;
  host.root.dataset.ekdpSkinActive = '1';
  host.root.dataset.ekdpEffectiveScheme = 'dark';
  host.skinVars = { '--ekdp-bg-secondary': 'rgb(18, 18, 18)', '--ekdp-surface': '#202020' };
  const opened = await bridge(state, host, 'plugin.hud.open', { token: 't'.repeat(32) });
  const hud = state.windows.get('hud:probe.hud');
  const initial = {
    opened: opened?.result?.opened === true,
    theme: hud?.webContents.themeEvents?.at(-1)?.theme,
    background: hud?.backgroundColor,
  };

  host.root.dataset.ekdpEffectiveScheme = 'light';
  host.skinVars = { '--ekdp-bg-secondary': 'rgba(250, 248, 242, 0.9)', '--ekdp-surface': '#faf8f2' };
  const reused = await bridge(state, host, 'plugin.hud.open', { token: 't'.repeat(32) });
  const reusedState = {
    sameWindow: state.windows.get('hud:probe.hud') === hud,
    focused: reused?.result?.focused === true,
    theme: hud?.webContents.themeEvents?.at(-1)?.theme,
    background: hud?.backgroundColor,
    safeCss: (hud?.webContents.themeEvents?.at(-1)?.expression || '').includes('rgba(250, 248, 242, 0.9)'),
  };

  hostWindow.minimized = true;
  const themed = await bridge(state, host, 'host.themeChanged', {
    theme: 'dark',
    skinCss: '--ekdp-surface:rgb(20, 20, 20);--ekdp-text:rgba(255,255,255,.8);--bad:url(https://evil.example/x);--ekdp-bg:expression(alert(1));',
    skinBg: 'rgb(20, 20, 20)',
  });
  const sanitized = {
    accepted: themed?.result !== undefined && !themed?.error,
    mainMinimized: hostWindow.minimized === true,
    background: hud?.backgroundColor,
    safeCss: (hud?.webContents.themeEvents?.at(-1)?.expression || '').includes('rgb(20, 20, 20)'),
    noUnsafeCss: !(hud?.webContents.themeEvents?.at(-1)?.expression || '').match(/url\s*\(|expression\s*\(|--bad:/i),
  };
  const official = await bridge(state, host, 'host.themeChanged', { theme: 'light', skinCss: '', skinBg: '' });
  const officialState = {
    accepted: official?.result !== undefined && !official?.error,
    theme: hud?.webContents.themeEvents?.at(-1)?.theme,
    background: hud?.backgroundColor,
    skinMirrorCleared: !(hud?.webContents.themeEvents?.at(-1)?.expression || '').includes('rgb(20, 20, 20)'),
  };
  await bridge(state, host, 'host.themeChanged', { theme: 'dark', skinCss: '--ekdp-surface:#202020;', skinBg: '#202020' });
  const disabled = await bridge(state, host, 'host.themeChanged', { theme: 'light', skinCss: '', skinBg: '' });
  const disabledState = {
    accepted: disabled?.result !== undefined && !disabled?.error,
    theme: hud?.webContents.themeEvents?.at(-1)?.theme,
    background: hud?.backgroundColor,
    skinMirrorCleared: !(hud?.webContents.themeEvents?.at(-1)?.expression || '').includes('#202020'),
  };

  host.root.dataset.colorScheme = 'light';
  delete host.root.dataset.ekdpSkinActive;
  delete host.root.dataset.ekdpEffectiveScheme;
  host.emit('did-finish-load');
  await new Promise(resolve => setTimeout(resolve, 40));
  const reloaded = {
    themeEvents: hud?.webContents.themeEvents?.at(-1)?.theme,
    rendererBound: state.channels.has(host.id),
  };
  const pageEpoch = state.themeStamp?.epoch ?? 0;
  const oldEpoch = Math.max(0, pageEpoch - 1);

  // A payload from the previous page generation (older bootstrap-assigned
  // epoch) arriving after the fresh page's bind must never be applied nor
  // push the stamp above the new page's baseline.
  const beforeOldPage = { theme: hud?.webContents.themeEvents?.at(-1)?.theme, background: hud?.backgroundColor };
  await bridge(state, host, 'host.themeChanged', { theme: 'dark', themeEpoch: oldEpoch, themeSeq: 9 });
  const oldPageLate = {
    theme: hud?.webContents.themeEvents?.at(-1)?.theme,
    background: hud?.backgroundColor,
    stampKept: state.themeStamp?.epoch === pageEpoch,
  };

  // A concurrent host.themeChanged that lands while the reuse path is still
  // reading the main window must win over the stale snapshot it read.
  themeReadDelayMs = 80;
  const raceOpen = bridge(state, host, 'plugin.hud.open', { token: 't'.repeat(32) });
  await new Promise(resolve => setTimeout(resolve, 25));
  await bridge(state, host, 'host.themeChanged', { theme: 'dark', skinCss: '--ekdp-surface:#0a0a0a;', skinBg: 'rgb(10, 10, 10)', themeEpoch: pageEpoch, themeSeq: 1 });
  const raced = await raceOpen;
  themeReadDelayMs = 0;
  const raceState = {
    focused: raced?.result?.focused === true,
    theme: hud?.webContents.themeEvents?.at(-1)?.theme,
    background: hud?.backgroundColor,
    mirror: (hud?.webContents.themeEvents?.at(-1)?.expression || '').includes('#0a0a0a'),
  };

  // Only #hex and comma-separated rgb()/rgba() reach setBackgroundColor.
  await bridge(state, host, 'host.themeChanged', { theme: 'dark', skinCss: '', skinBg: 'rgb(18 18 18)' });
  const spaceBg = { background: hud?.backgroundColor, rejected: hud?.backgroundColor === '#121212' };
  await bridge(state, host, 'host.themeChanged', { theme: 'dark', skinCss: '', skinBg: 'rgba(0, 0, 0, 50%)' });
  const percentBg = { background: hud?.backgroundColor, rejected: hud?.backgroundColor === '#121212' };
  await bridge(state, host, 'host.themeChanged', { theme: 'dark', skinCss: '--ekdp-bg-secondary:rgba(250, 248, 242, 0.9);', skinBg: 'rgba(250, 248, 242, 0.9)' });
  const alphaBg = {
    background: hud?.backgroundColor,
    kept: hud?.backgroundColor === 'rgba(250, 248, 242, 0.9)',
    mirrorKept: (hud?.webContents.themeEvents?.at(-1)?.expression || '').includes('rgba(250, 248, 242, 0.9)'),
  };

  // Out-of-order and stale-generation theme pushes are rejected by the stamp.
  await bridge(state, host, 'host.themeChanged', { theme: 'dark', skinCss: '--ekdp-surface:#111111;', skinBg: 'rgb(17, 17, 17)', themeEpoch: pageEpoch, themeSeq: 2 });
  const staleAfterNew = {
    theme: hud?.webContents.themeEvents?.at(-1)?.theme,
    background: hud?.backgroundColor,
    mirror: (hud?.webContents.themeEvents?.at(-1)?.expression || '').includes('#111111'),
  };
  await bridge(state, host, 'host.themeChanged', { theme: 'light', skinCss: '--ekdp-surface:#eeeeee;', skinBg: 'rgb(238, 238, 238)', themeEpoch: pageEpoch, themeSeq: 1 });
  const staleRejected = {
    theme: hud?.webContents.themeEvents?.at(-1)?.theme,
    background: hud?.backgroundColor,
    mirrorKept: (hud?.webContents.themeEvents?.at(-1)?.expression || '').includes('#111111'),
    mirrorNoNew: !(hud?.webContents.themeEvents?.at(-1)?.expression || '').includes('#eeeeee'),
  };
  await bridge(state, host, 'host.themeChanged', { theme: 'light', themeEpoch: oldEpoch, themeSeq: 9 });
  const staleEpochRejected = {
    theme: hud?.webContents.themeEvents?.at(-1)?.theme,
    background: hud?.backgroundColor,
  };
  await bridge(state, host, 'host.themeChanged', { theme: 'light', skinCss: '', skinBg: '', themeEpoch: pageEpoch, themeSeq: 3 });
  const freshAccepted = {
    theme: hud?.webContents.themeEvents?.at(-1)?.theme,
    background: hud?.backgroundColor,
    mirrorCleared: !(hud?.webContents.themeEvents?.at(-1)?.expression || '').includes('#111111'),
  };

  // A rejected background color must not block the DOM theme/skin mirror.
  hud.setBackgroundColor = () => { throw new Error('boom'); };
  await bridge(state, host, 'host.themeChanged', { theme: 'light', skinCss: '--ekdp-surface:#cfcfcf;', skinBg: 'rgb(207, 207, 207)', themeEpoch: pageEpoch, themeSeq: 4 });
  const bgFailure = {
    theme: hud?.webContents.themeEvents?.at(-1)?.theme,
    mirrorKept: (hud?.webContents.themeEvents?.at(-1)?.expression || '').includes('#cfcfcf'),
  };
  await state.cleanup();
  await new Promise(resolve => core.close(resolve));
  process.stdout.write(JSON.stringify({ initial, reusedState, sanitized, officialState, disabledState, reloaded, oldPageLate, raceState, spaceBg, percentBg, alphaBg, staleAfterNew, staleRejected, staleEpochRejected, freshAccepted, bgFailure }));
})().catch(error => { console.error(error); process.exitCode = 1; });
`

func TestBootstrapHUDThemeAndSkinAlignment(t *testing.T) {
	node, err := exec.LookPath("node")
	if err != nil {
		t.Skip("node is not installed; the executable bootstrap probe needs it")
	}
	dir := t.TempDir()
	probe := filepath.Join(dir, "host_ui_bootstrap_probe.cjs")
	if err := os.WriteFile(probe, []byte(hostUIBootstrapProbe), 0o600); err != nil {
		t.Fatal(err)
	}
	source, err := filepath.Abs("assets/bootstrap.js")
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, node, probe, source)
	cmd.WaitDelay = 5 * time.Second
	output, err := cmd.CombinedOutput()
	if err != nil {
		t.Fatalf("host UI bootstrap probe failed: %v\n%s", err, output)
	}
	var got struct {
		Initial struct {
			Opened     bool   `json:"opened"`
			Theme      string `json:"theme"`
			Background string `json:"background"`
		} `json:"initial"`
		Reused struct {
			SameWindow bool   `json:"sameWindow"`
			Focused    bool   `json:"focused"`
			Theme      string `json:"theme"`
			Background string `json:"background"`
			SafeCSS    bool   `json:"safeCss"`
		} `json:"reusedState"`
		Sanitized struct {
			Accepted      bool   `json:"accepted"`
			MainMinimized bool   `json:"mainMinimized"`
			Background    string `json:"background"`
			SafeCSS       bool   `json:"safeCss"`
			NoUnsafeCSS   bool   `json:"noUnsafeCss"`
		} `json:"sanitized"`
		Official struct {
			Accepted          bool   `json:"accepted"`
			Theme             string `json:"theme"`
			Background        string `json:"background"`
			SkinMirrorCleared bool   `json:"skinMirrorCleared"`
		} `json:"officialState"`
		Disabled struct {
			Accepted          bool   `json:"accepted"`
			Theme             string `json:"theme"`
			Background        string `json:"background"`
			SkinMirrorCleared bool   `json:"skinMirrorCleared"`
		} `json:"disabledState"`
		Reloaded struct {
			ThemeEvents   string `json:"themeEvents"`
			RendererBound bool   `json:"rendererBound"`
		} `json:"reloaded"`
		OldPageLate struct {
			Theme      string `json:"theme"`
			Background string `json:"background"`
			StampKept  bool   `json:"stampKept"`
		} `json:"oldPageLate"`
		Race struct {
			Focused    bool   `json:"focused"`
			Theme      string `json:"theme"`
			Background string `json:"background"`
			Mirror     bool   `json:"mirror"`
		} `json:"raceState"`
		SpaceBg struct {
			Background string `json:"background"`
			Rejected   bool   `json:"rejected"`
		} `json:"spaceBg"`
		PercentBg struct {
			Background string `json:"background"`
			Rejected   bool   `json:"rejected"`
		} `json:"percentBg"`
		AlphaBg struct {
			Background string `json:"background"`
			Kept       bool   `json:"kept"`
			MirrorKept bool   `json:"mirrorKept"`
		} `json:"alphaBg"`
		StaleAfterNew struct {
			Theme      string `json:"theme"`
			Background string `json:"background"`
			Mirror     bool   `json:"mirror"`
		} `json:"staleAfterNew"`
		StaleRejected struct {
			Theme       string `json:"theme"`
			Background  string `json:"background"`
			MirrorKept  bool   `json:"mirrorKept"`
			MirrorNoNew bool   `json:"mirrorNoNew"`
		} `json:"staleRejected"`
		StaleEpochRejected struct {
			Theme      string `json:"theme"`
			Background string `json:"background"`
		} `json:"staleEpochRejected"`
		FreshAccepted struct {
			Theme         string `json:"theme"`
			Background    string `json:"background"`
			MirrorCleared bool   `json:"mirrorCleared"`
		} `json:"freshAccepted"`
		BgFailure struct {
			Theme      string `json:"theme"`
			MirrorKept bool   `json:"mirrorKept"`
		} `json:"bgFailure"`
	}
	if err := json.Unmarshal(output[bytes.IndexByte(output, '{'):], &got); err != nil {
		t.Fatalf("unreadable probe JSON: %v\n%s", err, output)
	}
	if !got.Initial.Opened || got.Initial.Theme != "dark" || got.Initial.Background != "rgb(18, 18, 18)" {
		t.Fatalf("new HUD did not align the main skin: %+v", got.Initial)
	}
	if !got.Reused.SameWindow || !got.Reused.Focused || got.Reused.Theme != "light" || got.Reused.Background != "rgba(250, 248, 242, 0.9)" || !got.Reused.SafeCSS {
		t.Fatalf("reused HUD did not realign the current skin: %+v", got.Reused)
	}
	if !got.Sanitized.Accepted || !got.Sanitized.MainMinimized || got.Sanitized.Background != "rgb(20, 20, 20)" || !got.Sanitized.SafeCSS || !got.Sanitized.NoUnsafeCSS {
		t.Fatalf("skin sanitizer did not keep safe declarations only: %+v", got.Sanitized)
	}
	if !got.Official.Accepted || got.Official.Theme != "light" || got.Official.Background != "#ffffff" || !got.Official.SkinMirrorCleared {
		t.Fatalf("official skin did not clear the HUD mirror: %+v", got.Official)
	}
	if !got.Disabled.Accepted || got.Disabled.Theme != "light" || got.Disabled.Background != "#ffffff" || !got.Disabled.SkinMirrorCleared {
		t.Fatalf("disabling the skin did not clear the HUD mirror: %+v", got.Disabled)
	}
	if got.Reloaded.ThemeEvents != "light" || !got.Reloaded.RendererBound {
		t.Fatalf("main reload did not realign the HUD: %+v", got.Reloaded)
	}
	if got.OldPageLate.Theme != "light" || got.OldPageLate.Background != "#ffffff" || !got.OldPageLate.StampKept {
		t.Fatalf("late payload from the old page generation was applied: %+v", got.OldPageLate)
	}
	if !got.Race.Focused || got.Race.Theme != "dark" || got.Race.Background != "rgb(10, 10, 10)" || !got.Race.Mirror {
		t.Fatalf("reuse-path theme race kept a stale snapshot: %+v", got.Race)
	}
	if !got.SpaceBg.Rejected || !got.PercentBg.Rejected {
		t.Fatalf("non-Electron background shapes were not rejected: %+v %+v", got.SpaceBg, got.PercentBg)
	}
	if !got.AlphaBg.Kept || !got.AlphaBg.MirrorKept || got.AlphaBg.Background != "rgba(250, 248, 242, 0.9)" {
		t.Fatalf("rgba alpha was not preserved end to end: %+v", got.AlphaBg)
	}
	if got.StaleAfterNew.Theme != "dark" || got.StaleAfterNew.Background != "rgb(17, 17, 17)" || !got.StaleAfterNew.Mirror {
		t.Fatalf("fresh theme push did not land: %+v", got.StaleAfterNew)
	}
	if got.StaleRejected.Theme != "dark" || got.StaleRejected.Background != "rgb(17, 17, 17)" || !got.StaleRejected.MirrorKept || !got.StaleRejected.MirrorNoNew {
		t.Fatalf("stale sequence was applied over the newer skin: %+v", got.StaleRejected)
	}
	if got.StaleEpochRejected.Theme != "dark" || got.StaleEpochRejected.Background != "rgb(17, 17, 17)" {
		t.Fatalf("stale generation was applied over the newer skin: %+v", got.StaleEpochRejected)
	}
	if got.FreshAccepted.Theme != "light" || got.FreshAccepted.Background != "#ffffff" || !got.FreshAccepted.MirrorCleared {
		t.Fatalf("fresh push after stale ones was rejected: %+v", got.FreshAccepted)
	}
	if got.BgFailure.Theme != "light" || !got.BgFailure.MirrorKept {
		t.Fatalf("background failure blocked the DOM theme mirror: %+v", got.BgFailure)
	}
}
