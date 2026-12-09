package desktop

import (
	"encoding/json"
	"os"
	"os/exec"
	"path/filepath"
	"testing"
)

const hostUIBootstrapProbe = `
const fs = require('node:fs');
const http = require('node:http');
const Module = require('node:module');
const path = require('node:path');
const source = fs.readFileSync(path.resolve(process.argv[2]), 'utf8');
process.versions.electron = '99.0.0';
let nextId = 800;
let electron;

function fakeContents(url) {
  const page = {
    id: nextId++, url, destroyed: false, listeners: new Map(), onceListeners: new Map(),
    root: { dataset: {}, style: {}, classList: { contains() { return false; }, add() {}, remove() {}, toggle() {} } },
    skinVars: {},
    executeJavaScript(expression) {
      if (page.destroyed) return Promise.reject(new Error('destroyed'));
      if (expression.includes('HUD_TEST_RENDERER')) return Promise.resolve({ status: 'installed' });
      if (expression.includes('ekdpSkinActive') || expression.includes('prefers-color-scheme')) {
        const document = { documentElement: page.root };
        const window = { matchMedia: () => ({ matches: false }) };
        const getComputedStyle = () => ({ getPropertyValue: name => page.skinVars[name] || '' });
        return Promise.resolve(new Function('document', 'window', 'getComputedStyle', 'return ' + expression)(document, window, getComputedStyle));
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
  await state.cleanup();
  await new Promise(resolve => core.close(resolve));
  process.stdout.write(JSON.stringify({ initial, reusedState, sanitized, officialState, disabledState, reloaded }));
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
	output, err := exec.Command(node, probe, source).CombinedOutput()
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
	}
	if err := json.Unmarshal(output, &got); err != nil {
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
}
