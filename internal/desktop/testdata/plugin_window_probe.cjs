const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const http = require('node:http');
const Module = require('node:module');
const path = require('node:path');

const source = fs.readFileSync(path.resolve(process.argv[2]), 'utf8');
process.versions.electron = '99.0.0';
let nextId = 100;
const windows = [];
const tmp = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'ekd-plugin-window-'));
process.on('exit', () => fs.rmSync(tmp, { recursive: true, force: true }));

function fakeContents(url) {
  const classes = new Set();
  const page = {
    id: nextId++, url, destroyed: false, listeners: new Map(), commands: [],
    root: {
      dataset: {},
      style: {},
      classList: {
        contains: name => classes.has(name),
        add: name => classes.add(name),
        remove: name => classes.delete(name),
      },
    },
    prefersDark: true,
    themeEvents: [],
    getURL() { return page.url; },
    isDestroyed() { return page.destroyed; },
    on(event, handler) { page.listeners.set(event, handler); return page; },
    once(event, handler) { page.listeners.set(event, handler); return page; },
    removeListener(event) { page.listeners.delete(event); return page; },
    setWindowOpenHandler() {},
    close() { page.destroyed = true; },
    loadURL(next) { page.url = next; return Promise.resolve(); },
    reload() { page.reloaded = (page.reloaded || 0) + 1; },
    executeJavaScript(expression) {
      if (page.destroyed) return Promise.reject(new Error('page destroyed'));
      if (expression.includes('PLUGIN_RENDERER')) {
        const start = expression.indexOf(')(');
        page.renderer = JSON.parse(expression.slice(start + 2, -1));
        return Promise.resolve(page.onBind?.()).then(() => {
          if (page.renderer.theme) page.root.dataset.colorScheme = page.renderer.theme;
          return { status: 'installed' };
        });
      }
      if (expression.includes('prefers-color-scheme')) {
        const document = { documentElement: page.root };
        const window = { matchMedia: () => ({ matches: page.prefersDark }) };
        return Promise.resolve(new Function('document', 'window', 'return ' + expression)(document, window));
      }
      if (expression.includes('ekd:theme-change')) {
        const document = { documentElement: page.root };
        const window = { dispatchEvent: event => page.themeEvents.push(event) };
        function CustomEvent(type, { detail }) { Object.assign(this, { type, detail }); }
        new Function('document', 'window', 'CustomEvent', expression)(document, window, CustomEvent);
        return Promise.resolve();
      }
      if (expression === 'window.__ekdNativeUI?.remove()') {
        page.removeCalled = true;
        return Promise.resolve();
      }
      if (expression.startsWith('window.dispatchEvent(new CustomEvent("ekd:hud-state"')) {
        const match = expression.match(/\{detail:(\{.*\})\}\)\)$/);
        if (match) {
          page.hudEvents = page.hudEvents || [];
          page.hudEvents.push(JSON.parse(match[1]));
        }
        return Promise.resolve();
      }
      if (expression.includes('window.__ekdPlugins')) {
        const window = page.bridgeMissing ? {} : { __ekdPlugins: {
          invokeCommand(command) {
            page.commands.push(command);
            if (page.commandError) throw page.commandError;
            return { executedBy: page.renderer.surface, command: command.command, args: command.args };
          },
        } };
        return Promise.resolve(new Function('window', 'return ' + expression)(window));
      }
      if (expression.includes('ekd:plugin-settings-changed')) {
        const window = { dispatchEvent: event => (page.settingsEvents ??= []).push({ ...event }) };
        function CustomEvent(type, { detail } = {}) { Object.assign(this, { type, detail }); }
        new Function('window', 'CustomEvent', expression)(window, CustomEvent);
        return Promise.resolve();
      }
      return Promise.resolve(null);
    },
  };
  fakeElectron.webContents.known.set(page.id, page);
  return page;
}

class FakeWindow {
  constructor(options = {}) {
    this.options = options;
    this.webContents = fakeContents('about:blank');
    this.destroyed = false;
    this.listeners = new Map();
    this.alwaysOnTopArgs = null;
    this.backgroundColor = options.backgroundColor;
    this.focusCalls = [];
    this.bounds = { x: options.x ?? 10, y: options.y ?? 10, width: options.width ?? 640, height: options.height ?? 840 };
    this.contentView = {
      added: [], removed: [],
      addChildView: view => this.contentView.added.push(view),
      removeChildView: view => this.contentView.removed.push(view),
    };
    windows.push(this);
  }
  on(event, handler) { this.listeners.set(event, handler); }
  setAlwaysOnTop(flag, level) { this.alwaysOnTopArgs = { flag, level }; }
  isAlwaysOnTop() { return this.alwaysOnTopArgs?.flag ?? this.options.alwaysOnTop; }
  setVisibleOnAllWorkspaces(flag) { this.visibleAllWorkspaces = flag; }
  isDestroyed() { return this.destroyed; }
  getBounds() { return { ...this.bounds }; }
  setMaximumSize(width, height) { this.maximumSize = [width, height]; }
  setBounds(bounds) {
    this.maximumAtResize = this.maximumSize;
    this.bounds = { ...bounds };
  }
  getSize() { return [this.bounds.width, this.bounds.height]; }
  setSize(width, height) { Object.assign(this.bounds, { width, height }); }
  setBackgroundColor(color) { this.backgroundColor = color; }
  loadURL(url) { this.webContents.url = url; return Promise.resolve(); }
  isMinimized() { return this.minimized; }
  restore() { this.minimized = false; this.focusCalls.push('restore'); }
  isVisible() { return this.shown; }
  show() { this.shown = true; this.focusCalls.push('show'); }
  moveTop() { this.focusCalls.push('moveTop'); }
  showInactive() { this.shownInactive = true; }
  focus() { this.focused = true; this.focusCalls.push('focus'); }
  close() {
    let prevented = false;
    this.listeners.get('close')?.({ preventDefault: () => { prevented = true; } });
    if (!prevented) this.destroy();
  }
  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    this.webContents.destroyed = true;
    this.listeners.get('closed')?.();
  }
}

const primaryDisplay = { workArea: { x: 0, y: 24, width: 1440, height: 876 } };
const secondaryDisplay = { workArea: { x: -1280, y: -120, width: 1280, height: 900 } };
let displays = [primaryDisplay, secondaryDisplay];
let lastDisplayMatch;
const overlap = (bounds, area) => {
  const width = Math.min(bounds.x + bounds.width, area.x + area.width) - Math.max(bounds.x, area.x);
  const height = Math.min(bounds.y + bounds.height, area.y + area.height) - Math.max(bounds.y, area.y);
  return Math.max(0, width) * Math.max(0, height);
};
const fakeElectron = {
  app: { getVersion: () => '9.9.9', focus: options => hostWindow.focusCalls.push(options) },
  ipcMain: new EventEmitter(),
  screen: {
    getPrimaryDisplay: () => primaryDisplay,
    getAllDisplays: () => displays,
    getDisplayMatching(bounds) {
      lastDisplayMatch = { ...bounds };
      return displays.reduce((best, display) => overlap(bounds, display.workArea) > overlap(bounds, best.workArea) ? display : best);
    },
  },
  session: { fromPartition: () => ({}) },
  dialog: { showOpenDialog: async () => ({ canceled: true, filePaths: [] }) },
  shell: { openExternal: async () => {} },
  BrowserWindow: Object.assign(FakeWindow, { fromWebContents: contents => windows.find(item => item.webContents === contents) }),
  WebContentsView: class WebContentsView {
    constructor() { this.webContents = fakeContents('about:blank'); }
    setBounds() {}
    setVisible() {}
  },
  webContents: {
    known: new Map(),
    fromId(id) { return fakeElectron.webContents.known.get(id); },
    getAllWebContents() { return [hostContents]; },
  },
};

const owners = {
  'planner-token-123456': 'kimicode-plus.planner',
  'multi-token-12345678': 'kimicode-plus.multi-session',
};
const plannerToken = Object.keys(owners).find(key => owners[key] === 'kimicode-plus.planner');
const otherToken = Object.keys(owners).find(key => owners[key] === 'kimicode-plus.multi-session');
const shared = { token: plannerToken, name: 'planner.shared' };
let sharedRegistered = false;
const closedViews = [];
let delayHudAuth = null;
const core = http.createServer((request, response) => {
  let body = '';
  request.on('data', chunk => { body += chunk; });
  request.on('end', () => {
    response.setHeader('Content-Type', 'application/json');
    if (request.url === '/enhance/v1/pair') {
      response.end(JSON.stringify({ sessionToken: 'core-token' }));
      return;
    }
    const action = request.url.replace('/enhance/v1/plugin-runtime/', '');
    const payload = body ? JSON.parse(body) : {};
    const pluginId = owners[payload.token];
    const params = payload.params || {};
    if (action === 'browser.close') closedViews.push({ pluginId, viewId: params.viewId, instanceId: params.instanceId });
    let value = {};
    if (action === 'runtime.info') value = { id: pluginId };
    if (action === 'ui.popout') value = { pluginId };
    if (action === 'ui.hud') value = { pluginId };
    if (action === 'commands.register' && params.name === shared.name) {
      sharedRegistered = true;
      value = { name: params.name, pluginId, pluginName: 'Planner', title: params.title };
    }
    if (action === 'commands.unregister' && params.name === shared.name) {
      value = { removed: sharedRegistered };
      sharedRegistered = false;
    }
    if (action === 'commands.invoke' && params.command === shared.name && !sharedRegistered) {
      response.statusCode = 404;
      response.end(JSON.stringify({ error: { code: 'PLUGIN_COMMAND_UNKNOWN' } }));
      return;
    }
    if (action === 'commands.list') value = { items: [
      ...(sharedRegistered ? [{ name: shared.name, pluginId: 'kimicode-plus.planner' }] : []),
      { name: 'multiSession.open', pluginId: 'kimicode-plus.multi-session' },
      { name: 'planner.refresh', pluginId: 'kimicode-plus.planner' },
    ] };
    if (action === 'commands.invoke') value = {
      command: params.command,
      ownerId: params.command === 'multiSession.open' ? 'kimicode-plus.multi-session' : 'kimicode-plus.planner',
      args: params.args,
    };
    if (action.startsWith('browser.')) value = { pluginId, instanceId: params.instanceId, viewId: params.viewId, url: params.url, visible: false };
    if (action === 'ui.hud' && delayHudAuth) {
      const gate = delayHudAuth;
      delayHudAuth = null;
      gate.entered();
      gate.promise.then(() => response.end(JSON.stringify({ value })));
      return;
    }
    response.end(JSON.stringify({ value }));
  });
});

const hostWindow = new FakeWindow();
const hostContents = hostWindow.webContents;
hostContents.url = 'app://renderer/index.html';
const originalLoad = Module._load;
Module._load = function (request) {
  if (request === 'electron') return fakeElectron;
  return originalLoad.apply(this, arguments);
};
globalThis.require = require;

async function main() {
  await new Promise(resolve => core.listen(0, '127.0.0.1', resolve));
  const install = new Function('return (' + source + ')')();
  const installOptions = {
    runtimePath: path.join(tmp, 'runtime.json'),
    expectedApp: '9.9.9', expectedElectron: process.versions.electron,
    coreURL: `http://127.0.0.1:${core.address().port}`, pairingToken: 'pair-token',
    rendererSource: 'async function PLUGIN_RENDERER(options) {}', cssSource: '', moduleSource: '',
    windowsMainBridge: process.argv.includes('--windows-main-bridge'),
  };
  const installed = await install(installOptions);
  const assertNativeFeatures = contents => {
    assert.deepEqual(contents.renderer.nativeFeatures, ['hud.compact', 'hud.geometry', 'plugin.settingsChanged']);
    const expectedCoreURL = process.argv.includes('--windows-main-bridge') ? `http://127.0.0.1:${core.address().port}` : '';
    assert.equal(contents.renderer.coreURL, expectedCoreURL);
  };
  assertNativeFeatures(hostContents);
  let state = globalThis.__ekdNative;
  async function bridge(contents, action, payload) {
    const channel = state.channels.get(contents.id);
    const response = await fetch(state.endpoint + '/ekd/native/v1', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: channel.expectedOrigin, 'x-ekd-bridge': channel.key },
      body: JSON.stringify({ protocol: 1, id: 'probe-' + action, action, payload }),
    });
    const body = await response.json();
    if (body.error) return { refused: body.error.code, message: body.error.message };
    if (body.result?.error) return { refused: body.result.error.code, message: body.result.error.message };
    return { ok: true, value: body.result };
  }
  const findings = { installed };
  findings.opened = await bridge(hostContents, 'plugin.window.open', {
    token: 'planner-token-123456', pluginId: 'kimicode-plus.multi-session',
  });
  const win = state.windows.get('plugin:kimicode-plus.planner');
  findings.window = win ? {
    surface: win.webContents.renderer.surface,
    pluginId: win.webContents.renderer.pluginId,
    legacyPlannerWindow: state.windows.has('planner'),
  } : null;
  if (!win) return findings;
  const popup = win.webContents;
  assertNativeFeatures(popup);
  assert.equal(popup.renderer.theme, 'dark');
  assert.equal(win.backgroundColor, '#121212');
  for (const action of ['window.close', 'window.setAlwaysOnTop', 'window.getAlwaysOnTop']) {
    const answer = await bridge(hostContents, action, { pinned: true });
    assert.equal(answer.refused, 'NATIVE_RPC', action);
  }
  assert.equal(hostWindow.destroyed, false);
  assert.equal(hostWindow.alwaysOnTopArgs, null);
  findings.foreignRegistration = await bridge(popup, 'plugin.command.register', {
    token: 'planner-token-123456', name: 'multiSession.open',
  });
  findings.mainRegistration = await bridge(hostContents, 'plugin.command.register', {
    token: 'multi-token-12345678', name: 'multiSession.open',
  });
  findings.popupRegistration = await bridge(popup, 'plugin.command.register', {
    token: 'planner-token-123456', name: 'planner.refresh',
  });
  const prepareFocus = () => {
    hostWindow.focusCalls.length = 0;
    hostWindow.minimized = true;
    hostWindow.shown = false;
  };
  const expectedFocus = ['restore', 'show', 'moveTop', 'focus'];
  if (process.platform === 'darwin') expectedFocus.push({ steal: true });
  prepareFocus();
  findings.crossWindow = await bridge(popup, 'plugin.command.invoke', {
    token: 'planner-token-123456', name: 'multiSession.open', args: { sessionId: 'session-1' },
  });
  assert.deepEqual(hostWindow.focusCalls, expectedFocus);
  prepareFocus();
  findings.reverseWindow = await bridge(hostContents, 'plugin.command.invoke', {
    token: 'multi-token-12345678', name: 'planner.refresh', args: null,
  });
  assert.deepEqual(hostWindow.focusCalls, []);
  for (const [action, payload] of [
    ['host.openSession', { id: 'session-1' }], ['host.activateSession', { id: 'session-1' }],
    ['host.pickSession', { exclude: [] }], ['window.openSettings', { tab: 'plugins' }],
    ['host.focusMainWindow', {}],
  ]) {
    prepareFocus();
    const answer = await bridge(popup, action, payload);
    assert.equal(answer.ok, true, action);
    assert.deepEqual(hostWindow.focusCalls, expectedFocus, action);
    if (action === 'host.focusMainWindow') assert.deepEqual(answer.value, { focused: true });
  }
  // Exercise the actual runtime order: the global core action runs before
  // plugin.command.{register,unregister} updates the renderer route.
  async function coreCommand(contents, action, { token, name }) {
    const bodyBase64 = Buffer.from(JSON.stringify({ token, params: { name } })).toString('base64');
    const result = await bridge(contents, 'core.fetch', {
      method: 'POST', path: '/enhance/v1/plugin-runtime/commands.' + action, bodyBase64,
    });
    if (!result.ok) return result;
    return JSON.parse(Buffer.from(result.value.bodyBase64, 'base64').toString());
  }
  async function registerShared(contents) {
    assert.equal((await coreCommand(contents, 'register', shared)).value.pluginId, owners[plannerToken]);
    assert.equal((await bridge(contents, 'plugin.command.register', shared)).value?.ownerId, owners[plannerToken]);
  }
  async function unregisterShared(contents) {
    assert.equal((await coreCommand(contents, 'unregister', shared)).value.removed, true);
    assert.equal((await bridge(contents, 'plugin.command.unregister', shared)).ok, true);
  }
  const foreign = { name: 'multiSession.open', token: otherToken };
  for (const action of ['register', 'unregister', 'invoke']) {
    assert.equal((await bridge(popup, 'plugin.command.' + action, foreign)).refused, 'NATIVE_RPC', action);
  }
  const foreignWindows = ['plugin.window.open', 'plugin.hud.open', 'plugin.hud.close', 'browser.view.open'];
  for (const action of foreignWindows) {
    const result = await bridge(popup, action, { token: otherToken, url: 'https://example.com/', viewId: 'foreign' });
    assert.equal(result.refused, 'NATIVE_RPC', action);
  }
  const invokeShared = () => bridge(popup, 'plugin.command.invoke', shared);
  await registerShared(hostContents);
  // While the popup is between its two register calls, releasing the last
  // ready owner must keep the global entry but must not run the popup yet.
  assert.equal((await coreCommand(popup, 'register', shared)).value.pluginId, owners[plannerToken]);
  await unregisterShared(hostContents);
  assert.equal((await invokeShared()).refused, 'PLUGIN_COMMAND_UNAVAILABLE');
  assert.equal((await bridge(popup, 'plugin.command.register', shared)).value.ownerId, owners[plannerToken]);
  assert.equal((await invokeShared()).value.executedBy, 'plugin');
  await registerShared(hostContents);
  await registerShared(popup);
  findings.sharedCommand = await invokeShared();
  assert.equal(findings.sharedCommand.value?.executedBy, 'host');
  hostContents.bridgeMissing = true;
  assert.equal((await invokeShared()).value.executedBy, 'plugin', 'unbound main bridge can fall back');
  hostContents.bridgeMissing = false;
  const previousCalls = popup.commands.length;
  hostContents.commandError = Object.assign(new Error('handler failed'), { code: 'PLUGIN_COMMAND_UNAVAILABLE' });
  assert.equal((await invokeShared()).refused, 'PLUGIN_COMMAND_UNAVAILABLE');
  assert.equal(popup.commands.length, previousCalls, 'a handler that throws must never be retried elsewhere');
  hostContents.commandError = null;
  await unregisterShared(hostContents);
  assert.equal((await invokeShared()).value.executedBy, 'plugin');
  await registerShared(hostContents);
  await unregisterShared(popup);
  assert.equal((await invokeShared()).value.executedBy, 'host');
  await registerShared(popup);
  assert.equal((await bridge(popup, 'plugin.command.unregister', shared)).value.removed, true);
  assert.equal((await invokeShared()).value.executedBy, 'host');
  await registerShared(popup);

  const settingsAction = 'host.pluginSettingsChanged';
  const detail = { pluginId: owners[plannerToken] };
  const settingsEvent = { type: 'ekd:plugin-settings-changed', detail };
  const otherKind = 'plugin:' + owners[otherToken];
  assert.equal((await bridge(hostContents, 'plugin.window.open', { token: otherToken })).ok, true);
  const other = state.windows.get(otherKind);
  assert.equal((await bridge(hostContents, settingsAction, { token: plannerToken })).ok, true);
  assert.deepEqual(popup.settingsEvents, [settingsEvent]);
  assert.equal(hostContents.settingsEvents, undefined, 'the sender already observed its local save');
  for (const pluginId of ['bad/id', 'bad"code', 'A', 'x'.repeat(65), '', ['a'], owners[otherToken]]) {
    for (const sender of [hostContents, popup]) {
      assert.equal((await bridge(sender, settingsAction, { token: plannerToken, pluginId })).refused, 'NATIVE_RPC');
    }
  }
  assert.equal((await bridge(popup, settingsAction, { token: otherToken })).refused, 'NATIVE_RPC');
  assert.equal((await bridge(hostContents, settingsAction, {})).refused, 'NATIVE_RPC');
  const badToken = 'invalid-owner'.repeat(2);
  for (const id of ['bad/id', 'Uppercase', 'x'.repeat(65)]) {
    owners[badToken] = id;
    assert.equal((await bridge(hostContents, settingsAction, { token: badToken })).refused, 'NATIVE_RPC');
  }
  delete owners[badToken];
  const denied = await fetch(state.endpoint + '/ekd/native/v1', {
    method: 'POST', headers: { Origin: 'app://renderer' },
    body: JSON.stringify({ protocol: 1, id: 'denied', action: settingsAction, payload: { token: plannerToken } }),
  });
  assert.equal(denied.status, 403);
  assert.equal(popup.settingsEvents.length, 1);
  assert.equal((await bridge(popup, settingsAction, { token: plannerToken })).ok, true);
  assert.deepEqual(hostContents.settingsEvents, [settingsEvent]);
  assert.equal(other.webContents.settingsEvents, undefined, 'an unrelated plugin cannot observe the event');
  assert.equal((await coreCommand(other.webContents, 'unregister', shared)).refused, 'NATIVE_RPC');
  assert.equal((await invokeShared()).value.executedBy, 'host');
  other.close();
  await state.windowClosed.get(other);
  const pluginBounds = { x: -1200, y: -90, width: 730, height: 730 };
  win.setBounds(pluginBounds);
  findings.view = await bridge(popup, 'browser.view.open', {
    token: 'planner-token-123456', viewId: 'web', url: 'https://example.com/',
  });
  const ownedView = state.pluginViews.get(findings.view.value.instanceId + '/kimicode-plus.planner/web');
  findings.mainView = await bridge(hostContents, 'browser.view.open', {
    token: 'planner-token-123456', viewId: 'web', url: 'https://example.com/main',
  });
  const mainView = state.pluginViews.get(findings.mainView.value.instanceId + '/kimicode-plus.planner/web');
  findings.distinctInstanceIds = Boolean(findings.view.value?.instanceId && findings.mainView.value?.instanceId && findings.view.value.instanceId !== findings.mainView.value.instanceId);
  findings.beforeCloseViews = state.pluginViews.size;
  assert.deepEqual(await bridge(popup, 'window.setAlwaysOnTop', { pinned: true }), { ok: true, value: { alwaysOnTop: true, pinned: true } });
  assert.deepEqual(await bridge(popup, 'window.getAlwaysOnTop', {}), { ok: true, value: { alwaysOnTop: true, pinned: true } });
  assert.deepEqual(await bridge(popup, 'window.close', {}), { ok: true, value: {} });
  for (let i = 0; i < 100 && !win.destroyed; i++) {
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  findings.closed = {
    destroyed: win.destroyed,
    rendererRemoved: popup.removeCalled === true,
    views: state.pluginViews.size,
    ownedViewDestroyed: ownedView?.webContents.isDestroyed() === true,
    mainViewAlive: mainView?.webContents.isDestroyed() === false,
    detachedViews: win.contentView.removed.length,
    popupCommand: state.pluginCommands.has('kimicode-plus.planner:planner.refresh'),
    closedCoreViews: [...closedViews],
  };
  findings.sharedAfterClose = await bridge(hostContents, 'plugin.command.invoke', shared);
  assert.equal(findings.sharedAfterClose.value?.executedBy, 'host');
  await unregisterShared(hostContents);
  assert.equal(sharedRegistered, false, 'only the last explicit unregister releases the core command');
  const pluginKind = 'plugin:kimicode-plus.planner';
  assert.deepEqual(state.bounds.get(pluginKind), pluginBounds);
  const saved = () => JSON.parse(fs.readFileSync(path.join(tmp, 'hud-bounds.json'), 'utf8'));
  assert.deepEqual(saved()[pluginKind], pluginBounds);
  findings.closedCommand = await bridge(hostContents, 'plugin.command.invoke', {
    token: 'multi-token-12345678', name: 'planner.refresh', args: null,
  });
  findings.mainStillWorks = await bridge(hostContents, 'plugin.command.invoke', {
    token: 'multi-token-12345678', name: 'multiSession.open', args: { sessionId: 'session-2' },
  });
  findings.mainViewReload = await bridge(hostContents, 'browser.view.history', {
    token: 'planner-token-123456', viewId: 'web', operation: 'reload',
  });
  findings.hudOpened = await bridge(hostContents, 'plugin.hud.open', {
    token: 'planner-token-123456', pluginId: 'kimicode-plus.multi-session',
  });
  const hudWin = state.windows.get('hud:kimicode-plus.planner');
  findings.hudWindow = hudWin ? {
    surface: hudWin.webContents.renderer.surface,
    pluginId: hudWin.webContents.renderer.pluginId,
    hud: hudWin.webContents.renderer.hud === true,
    alwaysOnTop: hudWin.options?.alwaysOnTop === true && hudWin.alwaysOnTopArgs?.flag === true,
    frame: hudWin.options?.frame === false,
    shownInactive: hudWin.shownInactive === true,
    x: hudWin.options?.x,
    y: hudWin.options?.y,
  } : null;
  const { title, width, height, minWidth, minHeight, maxWidth, maxHeight, resizable } = hudWin.options;
  assert.deepEqual({ title, width, height, minWidth, minHeight, maxWidth, maxHeight, resizable }, {
    title: 'KimiCode+ 悬浮小窗', width: 376, height: 100,
    minWidth: 160, minHeight: 40, maxWidth: 376, maxHeight: 380, resizable: false,
  });
  const hud = hudWin.webContents;
  assert.equal((await bridge(hostContents, settingsAction, { token: plannerToken })).ok, true);
  assert.deepEqual(hud.settingsEvents, [settingsEvent]);
  assert.equal(popup.settingsEvents.length, 1, 'closed popup must not receive later settings');
  const hudKind = 'hud:kimicode-plus.planner';
  const hudToken = state.windowTokens.get(hudKind);
  assertNativeFeatures(hud);
  assert.equal(hud.renderer.theme, 'dark');
  assert.equal(hudWin.backgroundColor, '#121212');
  assert.equal((await bridge(hostContents, 'plugin.window.open', { token: hudToken })).ok, true);
  const themedPopup = state.windows.get('plugin:kimicode-plus.planner');
  const assertTheme = (targetWindow, theme, backgroundColor) => {
    const contents = targetWindow.webContents;
    assert.equal(targetWindow.backgroundColor, backgroundColor);
    assert.deepEqual(contents.root.dataset, { colorScheme: theme, ekdpScheme: theme });
    assert.equal(contents.root.style.colorScheme, theme);
    assert.equal(contents.themeEvents.at(-1).type, 'ekd:theme-change');
    assert.deepEqual(contents.themeEvents.at(-1).detail, { theme });
  };
  assert.equal((await bridge(hud, 'host.themeChanged', { theme: 'light' })).refused, 'NATIVE_RPC');
  assert.equal((await bridge(hostContents, 'host.themeChanged', { theme: 'auto' })).refused, 'NATIVE_RPC');
  assert.equal(hud.themeEvents.length, 0);
  for (const [theme, backgroundColor] of [['light', '#ffffff'], ['dark', '#121212'], ['light', '#ffffff']]) {
    hostContents.root.dataset.colorScheme = theme;
    assert.equal((await bridge(hostContents, 'host.themeChanged', { theme })).ok, true);
    assertTheme(hudWin, theme, backgroundColor);
    assertTheme(themedPopup, theme, backgroundColor);
  }
  assert.equal(popup.themeEvents.length, 0);
  assert.equal(hostContents.themeEvents.length, 0);
  assert.equal((await bridge(themedPopup.webContents, 'window.resizeHud', { height: 120 })).refused, 'NATIVE_RPC');
  assert.equal((await bridge(themedPopup.webContents, 'window.close', {})).ok, true);
  await state.windowClosed.get(themedPopup);
  assert.deepEqual((await bridge(hud, 'window.getAlwaysOnTop', {})).value, { alwaysOnTop: true, pinned: true });
  assert.deepEqual((await bridge(hud, 'window.setAlwaysOnTop', { pinned: false })).value, { alwaysOnTop: false, pinned: false });
  assert.deepEqual(hudWin.alwaysOnTopArgs, { flag: false, level: 'normal' });
  assert.deepEqual((await bridge(hud, 'window.getAlwaysOnTop', {})).value, { alwaysOnTop: false, pinned: false });
  assert.deepEqual((await bridge(hud, 'window.setAlwaysOnTop', { pinned: true })).value, { alwaysOnTop: true, pinned: true });
  assert.deepEqual(hudWin.alwaysOnTopArgs, { flag: true, level: 'floating' });
  assert.equal((await bridge(hostContents, 'window.resizeHud', { height: 120 })).refused, 'NATIVE_RPC');
  assert.equal((await bridge(hud, 'window.resizeHud', { height: 'invalid' })).refused, 'NATIVE_RPC');
  const assertResize = async (payload, x, y, height, width = 376) => {
    const bounds = { x, y, width, height };
    assert.deepEqual(await bridge(hud, 'window.resizeHud', payload), { ok: true, value: { height, width: bounds.width, bounds } });
    assert.deepEqual(hudWin.getBounds(), bounds);
  };
  await assertResize({ height: '500' }, 1040, 500, 380);
  await assertResize({ height: 1 }, 1040, 840, 40);
  assert.equal((await bridge(hud, 'window.ensureWidth', { width: 900 })).ok, true);
  assert.equal(hudWin.getBounds().width, 376);

  const dragCapsule = (x, y) => {
    hudWin.setBounds({ x, y, width: 248, height: 40 });
    hudWin.listeners.get('moved')();
  };
  const expand = { height: 240, width: 376, collapsed: false };
  const collapse = { height: 40, width: 248, collapsed: true };
  dragCapsule(550, 400);
  await assertResize(expand, 550, 400, 240);
  await assertResize(collapse, 550, 400, 40, 248);
  await assertResize(expand, 550, 400, 240);
  hudWin.setBounds({ ...hudWin.getBounds(), x: 551, y: 399 });
  hudWin.listeners.get('moved')();
  assert.deepEqual(state.bounds.get(hudKind), { x: 550, y: 400, collapsed: false });
  await assertResize(collapse, 550, 400, 40, 248);
  hudWin.setBounds({ ...hudWin.getBounds(), x: 551, y: 401 });
  await assertResize(expand, 550, 400, 240);
  assert.deepEqual(state.bounds.get(hudKind), { x: 550, y: 400, collapsed: false });
  hudWin.listeners.get('moved')();
  await assertResize(collapse, 550, 400, 40, 248);
  dragCapsule(620, 450);
  hudWin.maximumSize = [248, 40];
  await assertResize(expand, 492, 250, 240);
  assert.deepEqual(hudWin.maximumAtResize, [376, 380], 'restore the full HUD maximum before setBounds');
  await assertResize(collapse, 620, 450, 40, 248);
  await assertResize(expand, 492, 250, 240);
  await assertResize(collapse, 620, 450, 40, 248);

  // Moving by one physical pixel just after setBounds must not reset the
  // anchor, but a subsequent real drag must. OS size changes keep the new edge.
  hudWin.setBounds({ x: 621, y: 451, width: 248, height: 40 });
  hudWin.listeners.get('moved')();
  dragCapsule(910, 640);
  await assertResize(expand, 782, 440, 240);
  hudWin.setBounds({ ...hudWin.getBounds(), height: 200, width: 356 });
  await assertResize(collapse, 890, 600, 40, 248);
  const setBounds = hudWin.setBounds;
  hudWin.setBounds = bounds => setBounds.call(hudWin, { ...bounds, height: 180, width: 340 });
  await assertResize(expand, 762, 400, 180, 340);
  hudWin.setBounds = setBounds;
  displays = [{ workArea: { x: 0, y: 0, width: 2400, height: 1600 } }];
  await assertResize(collapse, 762, 400, 40, 248);
  displays = [primaryDisplay, secondaryDisplay];

  const draggedAcrossEdge = { x: -250, y: 704, width: 420, height: 40 };
  hudWin.setBounds(draggedAcrossEdge);
  await assertResize({ height: 240, collapsed: false }, -376, 504, 240);
  assert.deepEqual(lastDisplayMatch, draggedAcrossEdge);
  await assertResize({ height: 40, collapsed: true }, -376, 704, 40);
  assert.deepEqual(state.bounds.get(hudKind), { x: -376, y: 704, collapsed: true });

  hudWin.setBounds({ x: -620, y: 340, width: 376, height: 40 });
  await assertResize({ height: 380 }, -620, 0, 380);
  assert.equal(state.bounds.get(hudKind).collapsed, false);
  await assertResize({ height: 40 }, -620, 340, 40);
  assert.equal(state.bounds.get(hudKind).collapsed, true);
  hudWin.setBounds({ x: -1285, y: -150, width: 376, height: 40 });
  await assertResize({ height: 160 }, -1280, -120, 160);
  assert.equal(state.bounds.get(hudKind).collapsed, false);

  const getDisplayMatching = fakeElectron.screen.getDisplayMatching;
  fakeElectron.screen.getDisplayMatching = () => { throw new Error('display lookup unavailable'); };
  hudWin.setBounds({ x: 1450, y: 880, width: 376, height: 40 });
  await assertResize({ height: 200 }, 1064, 700, 200);
  assert.equal(state.bounds.get(hudKind).collapsed, false);
  fakeElectron.screen.getDisplayMatching = getDisplayMatching;

  hudWin.setBounds({ x: -620, y: 740, width: 376, height: 40 });
  await assertResize({ height: 40 }, -620, 740, 40);
  assert.equal(state.bounds.get(hudKind).collapsed, true);
  findings.hudClosed = await bridge(hostContents, 'plugin.hud.close', {
    token: 'planner-token-123456',
  });
  for (let i = 0; i < 100 && hudWin && !hudWin.destroyed; i++) {
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  findings.hudDestroyed = Boolean(hudWin && hudWin.destroyed && !state.windows.has('hud:kimicode-plus.planner'));
  findings.hudEvents = hostContents.hudEvents || [];
  assert.deepEqual(state.bounds.get(hudKind), { x: -620, y: 740, collapsed: true });

  const openHud = async () => {
    assert.equal((await bridge(hostContents, 'plugin.hud.open', { token: hudToken })).ok, true);
    return state.windows.get(hudKind);
  };
  const closeHud = async () => {
    assert.equal((await bridge(hostContents, 'plugin.hud.close', { token: hudToken })).ok, true);
    assert.equal(state.windows.has(hudKind), false);
  };
  state.bounds.set(hudKind, { ...state.bounds.get(hudKind), width: 520, height: 300 });
  const collapsedHud = await openHud();
  assert.deepEqual(collapsedHud.getBounds(), { x: -620, y: 740, width: 376, height: 40 });
  assert.equal(collapsedHud.webContents.renderer.theme, 'light');
  assert.equal(collapsedHud.backgroundColor, '#ffffff');
  assert.equal((await bridge(collapsedHud.webContents, 'window.resizeHud', { height: 260, collapsed: false })).ok, true);
  await closeHud();
  assert.deepEqual(state.bounds.get(hudKind), { x: -620, y: 520, collapsed: false });
  const expandedHud = await openHud();
  assert.deepEqual(expandedHud.getBounds(), { x: -620, y: 520, width: 376, height: 260 });
  assert.equal((await bridge(expandedHud.webContents, 'window.resizeHud', { height: 40 })).ok, true);
  const implicitCollapsedBounds = expandedHud.getBounds();
  await closeHud();
  assert.deepEqual(state.bounds.get(hudKind), { x: implicitCollapsedBounds.x, y: implicitCollapsedBounds.y, collapsed: true });
  const reopenedImplicitCollapsed = await openHud();
  assert.deepEqual(reopenedImplicitCollapsed.getBounds(), { x: implicitCollapsedBounds.x, y: implicitCollapsedBounds.y, width: 376, height: 40 });
  assert.equal((await bridge(reopenedImplicitCollapsed.webContents, 'window.resizeHud', { height: 260 })).ok, true);
  await closeHud();
  assert.equal(state.bounds.get(hudKind).collapsed, false);

  displays = [primaryDisplay];
  const narrowHud = await openHud();
  assert.deepEqual(narrowHud.getBounds(), { x: 1040, y: 780, width: 376, height: 100 });
  const rightEdgeBeforeCollapse = narrowHud.getBounds().x + narrowHud.getBounds().width;
  assert.equal((await bridge(narrowHud.webContents, 'window.resizeHud', { height: 40, width: 228, collapsed: true })).ok, true);
  assert.equal(narrowHud.getBounds().width, 228);
  assert.equal(narrowHud.getBounds().x + narrowHud.getBounds().width, rightEdgeBeforeCollapse, 'right-anchored HUD keeps right edge fixed when collapsing narrow');
  await closeHud();
  const reopenedNarrow = await openHud();
  assert.equal(reopenedNarrow.getBounds().width, 228, 'reopened collapsed HUD preserves narrow width');
  assert.equal((await bridge(reopenedNarrow.webContents, 'window.resizeHud', { height: 180, width: 376, collapsed: false })).ok, true);
  assert.equal(reopenedNarrow.getBounds().width, 376);
  assert.equal(reopenedNarrow.getBounds().x + reopenedNarrow.getBounds().width, rightEdgeBeforeCollapse, 'expanding narrow HUD grows leftward keeping right edge fixed');
  await closeHud();
  const getAllDisplays = fakeElectron.screen.getAllDisplays;
  fakeElectron.screen.getAllDisplays = () => { throw new Error('display list unavailable'); };
  state.bounds.set(hudKind, { x: 250, y: 300, collapsed: false });
  assert.deepEqual((await openHud()).getBounds(), { x: 250, y: 300, width: 376, height: 180 });
  await closeHud();
  fakeElectron.screen.getAllDisplays = getAllDisplays;
  displays = [primaryDisplay, secondaryDisplay];

  // System-light main window theme must initialize new HUD and plugin popout in light mode.
  hostContents.root.dataset.colorScheme = 'system';
  hostContents.prefersDark = false;
  const systemLightHud = await openHud();
  assert.equal(systemLightHud.webContents.renderer.theme, 'light');
  assert.equal(systemLightHud.backgroundColor, '#ffffff');
  assert.equal((await bridge(hostContents, 'plugin.window.open', { token: hudToken })).ok, true);
  const systemLightPopup = state.windows.get('plugin:kimicode-plus.planner');
  assert.equal(systemLightPopup.webContents.renderer.theme, 'light');
  assert.equal(systemLightPopup.backgroundColor, '#ffffff');
  assert.equal((await bridge(systemLightPopup.webContents, settingsAction, { token: plannerToken })).ok, true);
  assert.deepEqual(systemLightHud.webContents.settingsEvents, [settingsEvent]);
  assert.equal(systemLightPopup.webContents.settingsEvents, undefined);
  await registerShared(systemLightPopup.webContents);
  await registerShared(systemLightHud.webContents);
  const newestOwner = await bridge(hostContents, 'plugin.command.invoke', shared);
  assert.equal(newestOwner.ok, true);
  assert.equal(systemLightHud.webContents.commands.length, 1, 'most recent ready popout wins without a main handler');
  assert.equal(systemLightPopup.webContents.commands.length, 0);
  await unregisterShared(systemLightHud.webContents);
  assert.equal((await bridge(hostContents, 'plugin.command.invoke', shared)).ok, true);
  assert.equal(systemLightPopup.webContents.commands.length, 1);
  await unregisterShared(systemLightPopup.webContents);
  assert.equal((await bridge(systemLightPopup.webContents, 'window.close', {})).ok, true);
  await state.windowClosed.get(systemLightPopup);
  await closeHud();
  hostContents.root.dataset.colorScheme = 'light';
  hostContents.prefersDark = true;

  const origLoadURL = FakeWindow.prototype.loadURL;
  let startBinding;
  let finishBinding;
  const bindStarted = new Promise(resolve => { startBinding = resolve; });
  const bindBlocked = new Promise(resolve => { finishBinding = resolve; });
  FakeWindow.prototype.loadURL = function(url) {
    this.webContents.onBind = () => { startBinding(); return bindBlocked; };
    return origLoadURL.call(this, url);
  };
  const openingHud = openHud();
  await bindStarted;
  hostContents.root.dataset.colorScheme = 'dark';
  assert.equal((await bridge(hostContents, 'host.themeChanged', { theme: 'dark' })).ok, true);
  finishBinding();
  const darkHud = await openingHud;
  assertTheme(darkHud, 'dark', '#121212');
  // Verify mirrored skin background color updates live HUD window backgroundColor and rejects rule breakout CSS.
  assert.equal((await bridge(hostContents, 'host.themeChanged', {
    theme: 'light',
    skinCss: '--ekdp-surface:#f5efe4;--ekdp-text:#2c261f;',
    skinBg: '#f5efe4',
  })).ok, true);
  assert.equal(darkHud.backgroundColor, '#f5efe4');
  assert.equal((await bridge(hostContents, 'host.themeChanged', {
    theme: 'light',
    skinCss: ':root{body{display:none}}',
    skinBg: '#112233',
  })).ok, true);
  assert.equal(darkHud.backgroundColor, '#ffffff', 'malformed CSS with braces must be rejected');
  assert.equal((await bridge(hostContents, 'host.themeChanged', {
    theme: 'dark',
    skinCss: '',
    skinBg: '',
  })).ok, true);
  assert.equal(darkHud.backgroundColor, '#121212');
  await closeHud();

  // Simulate loadURL failure on HUD open to verify window cleanup (no dangling registry entry).
  let failedOnce = false;
  FakeWindow.prototype.loadURL = function(url) {
    if (!failedOnce) {
      failedOnce = true;
      return Promise.reject(new Error('synthetic loadURL failure'));
    }
    return origLoadURL.call(this, url);
  };
  findings.hudInitFailure = await bridge(hostContents, 'plugin.hud.open', {
    token: 'planner-token-123456',
  });
  FakeWindow.prototype.loadURL = origLoadURL;
  findings.hudDanglingAfterFailure = state.windows.has('hud:kimicode-plus.planner');
  assert.equal(hostContents.hudEvents.at(-1)?.reason, 'failed', 'init failure must not persist a user dismissal');

  // Concurrent HUD open + close serialization: duplicate open calls must reuse a single BrowserWindow.
  const beforeConcurrentCount = windows.length;
  FakeWindow.prototype.loadURL = function(url) {
    return new Promise(resolve => setTimeout(() => {
      this.webContents.url = url;
      resolve();
    }, 20));
  };
  const [concurrentOpenA, concurrentOpenB] = await Promise.all([
    bridge(hostContents, 'plugin.hud.open', { token: 'planner-token-123456' }),
    bridge(hostContents, 'plugin.hud.open', { token: 'planner-token-123456' }),
  ]);
  const createdDuringConcurrent = windows.slice(beforeConcurrentCount);
  const [concurrentClose, concurrentReopen] = await Promise.all([
    bridge(hostContents, 'plugin.hud.close', { token: 'planner-token-123456' }),
    bridge(hostContents, 'plugin.hud.open', { token: 'planner-token-123456' }),
  ]);
  const finalClose = await bridge(hostContents, 'plugin.hud.close', { token: 'planner-token-123456' });
  FakeWindow.prototype.loadURL = origLoadURL;
  const allConcurrentWindows = windows.slice(beforeConcurrentCount);
  findings.hudConcurrent = {
    openAOk: Boolean(concurrentOpenA?.ok),
    openBOk: Boolean(concurrentOpenB?.ok),
    createdCountOnParallelOpen: createdDuringConcurrent.length,
    closeOk: Boolean(concurrentClose?.ok),
    reopenOk: Boolean(concurrentReopen?.ok),
    finalCloseOk: Boolean(finalClose?.ok),
    remainingLiveCount: allConcurrentWindows.filter(item => !item.destroyed).length,
    danglingRegistry: state.windows.has('hud:kimicode-plus.planner'),
  };

  // Verify host.closePluginWindows reclaims HUD + popout without plugin token
  // and blocks sub-frame sandbox navigations via will-frame-navigate.
  const hostReopenHud = await bridge(hostContents, 'plugin.hud.open', { token: 'planner-token-123456' });
  const hostReopenWin = windows[windows.length - 1];
  const hostFrameNav = hostContents.listeners.get('will-frame-navigate');
  const pluginFrameNav = hostReopenWin?.webContents?.listeners?.get('will-frame-navigate');
  const checkNavBlocked = (fn, details) => {
    if (typeof fn !== 'function') return null;
    let prevented = false;
    fn({ ...details, preventDefault() { prevented = true; } });
    return prevented;
  };
  findings.frameNavigateGuard = {
    hostRegistered: typeof hostFrameNav === 'function',
    pluginRegistered: typeof pluginFrameNav === 'function',
    hostBlocksSrcdocExternal: checkNavBlocked(hostFrameNav, { isMainFrame: false, url: 'https://evil.example/?leak=1', frame: { url: 'about:srcdoc', origin: 'null' } }),
    hostBlocksSrcdocBlank: checkNavBlocked(hostFrameNav, { isMainFrame: false, url: 'about:blank', frame: { url: 'about:srcdoc', origin: 'null' } }),
    hostAllowsInitialSrcdoc: checkNavBlocked(hostFrameNav, { isMainFrame: false, url: 'about:srcdoc', frame: { url: 'about:srcdoc', origin: 'null' } }) === false,
    hostAllowsNonSandboxSubframe: checkNavBlocked(hostFrameNav, { isMainFrame: false, url: 'https://docs.example/', frame: { url: 'app://renderer/index.html', origin: 'app://renderer' } }) === false,
    pluginBlocksAnySubframeExternal: checkNavBlocked(pluginFrameNav, { isMainFrame: false, url: 'https://evil.example/?leak=2', frame: { url: 'about:blank', origin: 'null' } }),
    pluginAllowsSrcdoc: checkNavBlocked(pluginFrameNav, { isMainFrame: false, url: 'about:srcdoc', frame: { url: 'about:srcdoc', origin: 'null' } }) === false,
  };
  const foreignCloseAttempt = await bridge(hostReopenWin.webContents, 'host.closePluginWindows', { id: 'kimicode-plus.planner' });
  const aliveAfterForeign = !hostReopenWin.destroyed;
  const hostReclaim = await bridge(hostContents, 'host.closePluginWindows', { id: 'kimicode-plus.planner' });
  findings.hostClosePluginWindows = {
    reopenedOk: Boolean(hostReopenHud?.ok),
    foreignClosedCount: foreignCloseAttempt?.value?.closed ?? -1,
    aliveAfterForeign,
    hostClosedCount: hostReclaim?.value?.closed ?? -1,
    destroyedAfterHostReclaim: Boolean(hostReopenWin?.destroyed),
    danglingRegistry: state.windows.has('hud:kimicode-plus.planner'),
  };

  // Race: plugin.hud.open is awaiting core auth when host.closePluginWindows fires.
  let releaseDelayedAuth;
  let markAuthEntered;
  const authEntered = new Promise(resolve => { markAuthEntered = resolve; });
  delayHudAuth = {
    entered: markAuthEntered,
    promise: new Promise(resolve => { releaseDelayedAuth = resolve; }),
  };
  const winCountBeforeDelayed = windows.length;
  const delayedOpenPromise = bridge(hostContents, 'plugin.hud.open', { token: 'planner-token-123456' });
  await authEntered;
  const reclaimWhileAuthorizing = await bridge(hostContents, 'host.closePluginWindows', { id: 'kimicode-plus.planner' });
  releaseDelayedAuth();
  const delayedOpenResult = await delayedOpenPromise;
  findings.hudDelayedAuthCancelled = {
    reclaimOk: Boolean(reclaimWhileAuthorizing?.ok),
    openCancelled: Boolean(delayedOpenResult?.value?.cancelled) && delayedOpenResult?.value?.opened === false,
    createdWindows: windows.length - winCountBeforeDelayed,
    danglingRegistry: state.windows.has('hud:kimicode-plus.planner'),
  };

  // The HUD has its own renderer token. Once it expires, only that exact
  // window may still close itself. The host must not be able to name a target.
  const self = await openHud();
  const expired = { token: 'expired-hud-instance' };
  assert.equal((await bridge(hostContents, 'plugin.hud.close', { ...expired, pluginId: owners[plannerToken] })).refused, 'NATIVE_RPC');
  assert.equal(self.destroyed, false);
  const authorized = new Promise(resolve => {
    delayHudAuth = { entered: resolve, promise: new Promise(release => { releaseDelayedAuth = release; }) };
  });
  const lateOpen = bridge(hostContents, 'plugin.hud.open', { token: hudToken });
  await authorized;
  const ownClose = await bridge(self.webContents, 'plugin.hud.close', expired);
  assert.equal(ownClose.ok, true, 'self-close should work after the HUD token expires');
  await state.windowClosed.get(self);
  releaseDelayedAuth();
  const late = await lateOpen;
  assert.equal(late.value?.cancelled, true, 'an older authorization must not revive the closed HUD');
  assert.equal(state.windows.has(hudKind), false);

  const stuck = await openHud();
  const lifecycle = {};
  // A real schema save always supplies a live token, including on a child.
  const unverified = await bridge(stuck.webContents, settingsAction, {});
  lifecycle.missingTokenRejected = unverified.refused === 'NATIVE_RPC';
  await registerShared(stuck.webContents);
  const oldId = stuck.webContents.id;
  const viewRequest = { token: plannerToken, viewId: 'hudPage', url: 'https://example.com/' };
  const openedPage = await bridge(stuck.webContents, 'browser.view.open', viewRequest);
  const viewKey = openedPage.value.instanceId + '/' + owners[plannerToken] + '/hudPage';
  const oldPage = state.pluginViews.get(viewKey);
  await bridge(stuck.webContents, 'host.openBrowser', { url: viewRequest.url });
  const oldBrowser = state.views.get(oldId);
  let finishNavigation;
  let markNavigation;
  const navigating = new Promise(resolve => { markNavigation = resolve; });
  oldPage.webContents.loadURL = () => new Promise(resolve => {
    finishNavigation = resolve;
    markNavigation();
  });
  const lateNavigation = bridge(stuck.webContents, 'browser.view.navigate', { ...viewRequest, url: viewRequest.url + 'next' });
  await navigating;
  const execute = stuck.webContents.executeJavaScript;
  let finishRemoval;
  const removing = new Promise(resolve => { finishRemoval = resolve; });
  stuck.webContents.executeJavaScript = expression => expression === 'window.__ekdNativeUI?.remove()'
    ? removing : execute(expression);
  assert.equal((await bridge(stuck.webContents, 'window.close', {})).ok, true);
  const reopenDuringRemoval = openHud();
  await bridge(hostContents, settingsAction, { token: plannerToken });
  lifecycle.noBroadcastDuringRemoval = !stuck.webContents.settingsEvents?.length;
  lifecycle.noCommandDuringRemoval = (await bridge(hostContents, 'plugin.command.invoke', shared)).refused === 'PLUGIN_COMMAND_UNAVAILABLE';
  await registerShared(hostContents);
  await Promise.race([state.windowClosed.get(stuck), new Promise(resolve => setTimeout(resolve, 1000))]);
  assert.equal(stuck.destroyed, true, 'a hung renderer must not keep a HUD alive');
  const reopened = await reopenDuringRemoval;
  lifecycle.reopened = Boolean(reopened && reopened !== stuck && state.windows.get(hudKind) === reopened && !reopened.destroyed);
  lifecycle.retainedToken = state.windowTokens.get(hudKind) === hudToken;
  lifecycle.releasedBrowser = !state.views.has(oldId) && oldBrowser.webContents.isDestroyed();
  lifecycle.releasedQueue = !state.pluginViewQueues.has(openedPage.value.instanceId + '/hudPage');
  lifecycle.releasedRoute = !state.pluginCommands.get(owners[plannerToken] + ':' + shared.name)?.has(oldId);
  lifecycle.mainStillRouted = (await bridge(hostContents, 'plugin.command.invoke', shared)).value?.executedBy === 'host';
  const replacement = lifecycle.reopened ? reopened : await openHud();
  const replacementChannel = state.channels.get(replacement.webContents.id);
  await registerShared(replacement.webContents);
  const replacementPage = await bridge(replacement.webContents, 'browser.view.open', viewRequest);
  const newKey = replacementPage.value.instanceId + '/' + owners[plannerToken] + '/hudPage';
  finishRemoval();
  finishNavigation();
  await lateNavigation;
  await new Promise(resolve => setImmediate(resolve));
  lifecycle.releasedViews = !state.pluginViews.has(viewKey) && !state.pluginViewTokens.has(viewKey)
    && !state.pluginViewOwners.has(viewKey) && oldPage.webContents.isDestroyed()
    && closedViews.filter(item => item.instanceId === openedPage.value.instanceId).length === 1;
  lifecycle.replacementUntouched = state.windows.get(hudKind) === replacement
    && state.channels.get(replacement.webContents.id) === replacementChannel
    && state.pluginCommands.get(owners[plannerToken] + ':' + shared.name)?.has(replacement.webContents.id)
    && state.pluginViews.has(newKey);
  await closeHud();
  await unregisterShared(hostContents);
  findings.hudSelfClose = {
    expired: ownClose.ok && self.destroyed,
    cancelled: late.value.cancelled,
    released: !state.windows.has(hudKind) && !state.channels.has(stuck.webContents.id),
  };
  // A close authorized late must never tear down a newer HUD.
  const previousHud = await openHud();
  const closingAuth = new Promise(resolve => {
    delayHudAuth = { entered: resolve, promise: new Promise(release => { releaseDelayedAuth = release; }) };
  });
  const delayedClose = bridge(hostContents, 'plugin.hud.close', { token: hudToken });
  await closingAuth;
  await bridge(previousHud.webContents, 'plugin.hud.close', expired);
  await state.windowClosed.get(previousHud);
  const newHud = await openHud();
  releaseDelayedAuth();
  await delayedClose;
  lifecycle.newHudSurvivedOldClose = state.windows.get(hudKind) === newHud && !newHud.destroyed;
  await closeHud();
  // A host teardown must preempt both phases of an unfinished open.
  for (const stage of ['Load', 'Bind']) {
    let release;
    let entered;
    const started = new Promise(resolve => { entered = resolve; });
    const block = () => new Promise(resolve => { release = resolve; entered(); });
    FakeWindow.prototype.loadURL = function(url) {
      if (stage === 'Load') return block();
      this.webContents.onBind = block;
      return origLoadURL.call(this, url);
    };
    const beforeTeardown = hostContents.hudEvents.length;
    const pendingHud = bridge(hostContents, 'plugin.hud.open', { token: hudToken });
    await started;
    FakeWindow.prototype.loadURL = origLoadURL;
    const bindingId = state.windows.get(hudKind).webContents.id;
    const reclaim = bridge(hostContents, 'host.closePluginWindows', { id: owners[plannerToken] });
    const pendingTeardown = Promise.all([pendingHud, reclaim]);
    await Promise.race([pendingTeardown, new Promise(resolve => setTimeout(resolve, 900))]);
    lifecycle['cancelled' + stage] = !state.bindChains.has(bindingId) && !state.channels.has(bindingId) && !state.windowOps.has(hudKind);
    release();
    await pendingTeardown;
    const events = hostContents.hudEvents.slice(beforeTeardown);
    assert.deepEqual(events, [{ pluginId: owners[plannerToken], open: false, reason: 'teardown' }]);
  }
  // A focus request may still be painting the theme when the HUD closes.
  // Waiting for that renderer forever would strand the replacement in windowOps.
  const painting = await openHud();
  const runScript = painting.webContents.executeJavaScript;
  let unblockTheme;
  let enterTheme;
  const themeStarted = new Promise(resolve => { enterTheme = resolve; });
  painting.webContents.executeJavaScript = expression => expression.includes('ekd:theme-change')
    ? new Promise(resolve => { unblockTheme = resolve; enterTheme(); }) : runScript(expression);
  const focusing = bridge(hostContents, 'plugin.hud.open', { token: hudToken });
  await themeStarted;
  await bridge(painting.webContents, 'window.close', {});
  await state.windowClosed.get(painting);
  const queuedOpen = openHud();
  lifecycle.focusReleased = Boolean(await Promise.race([queuedOpen, new Promise(resolve => setTimeout(resolve, 900))]));
  unblockTheme();
  await Promise.all([focusing, queuedOpen]);
  await closeHud();

  // A hung ordinary popup must still save its latest geometry and close.
  await bridge(hostContents, 'plugin.window.open', { token: plannerToken });
  const hungPopup = state.windows.get(pluginKind);
  const popupScript = hungPopup.webContents.executeJavaScript;
  let unblockPopup;
  hungPopup.webContents.executeJavaScript = expression => expression === 'window.__ekdNativeUI?.remove()'
    ? new Promise(resolve => { unblockPopup = resolve; }) : popupScript(expression);
  hungPopup.setBounds(pluginBounds);
  hungPopup.close();
  await Promise.race([state.windowClosed.get(hungPopup), new Promise(resolve => setTimeout(resolve, 900))]);
  lifecycle.popupReleased = hungPopup.destroyed && !state.channels.has(hungPopup.webContents.id) && !state.windows.has(pluginKind);
  assert.deepEqual(saved()[pluginKind], pluginBounds);
  unblockPopup();
  await state.windowClosed.get(hungPopup);
  const hostScript = hostContents.executeJavaScript;
  let resumeRead;
  let enterRead;
  const reading = new Promise(resolve => { enterRead = resolve; });
  hostContents.executeJavaScript = expression => expression.includes('prefers-color-scheme')
    ? new Promise(resolve => { resumeRead = resolve; enterRead(); }) : hostScript(expression);
  const blockedOpen = bridge(hostContents, 'plugin.hud.open', { token: hudToken });
  await reading;
  const cancelBlocked = bridge(hostContents, 'host.closePluginWindows', { id: owners[plannerToken] });
  const cancelledPair = Promise.all([blockedOpen, cancelBlocked]);
  const timely = await Promise.race([cancelledPair, new Promise(resolve => setTimeout(resolve, 900))]);
  lifecycle.cancelledBeforeRead = timely?.[0]?.value?.open === false && !state.windowOps.has(hudKind)
    && !state.windows.has(hudKind) && !state.windowTokens.has(hudKind);
  hostContents.executeJavaScript = hostScript;
  resumeRead('dark');
  await cancelledPair;
  assert.deepEqual(lifecycle, {
    missingTokenRejected: true, noBroadcastDuringRemoval: true, noCommandDuringRemoval: true,
    reopened: true, retainedToken: true, releasedBrowser: true, releasedRoute: true, mainStillRouted: true,
    releasedViews: true, releasedQueue: true, replacementUntouched: true, newHudSurvivedOldClose: true,
    cancelledLoad: true, cancelledBind: true, focusReleased: true, popupReleased: true, cancelledBeforeRead: true,
  });
  findings.hudLifecycle = lifecycle;
  const reopenPlugin = async () => {
    assert.equal((await bridge(hostContents, 'plugin.window.open', { token: plannerToken })).ok, true);
    return state.windows.get(pluginKind);
  };
  // A window straddling the seam must use the larger overlap, then clamp
  // both coordinates into the chosen work area.
  state.bounds.set(pluginKind, { x: -420, y: 208, width: 730, height: 730 });
  const onSeam = await reopenPlugin();
  assert.deepEqual(onSeam.getBounds(), { x: -730, y: 50, width: 730, height: 730 });
  onSeam.close();
  await state.windowClosed.get(onSeam);
  state.bounds.set(pluginKind, pluginBounds);
  const restored = await reopenPlugin();
  assert.deepEqual(restored.getBounds(), pluginBounds);
  await registerShared(hostContents);
  await registerShared(restored.webContents);
  const oldChannel = state.channels.get(hostContents.id);
  hostContents.listeners.get('did-finish-load')();
  await state.bindChains.get(hostContents.id);
  assert.notEqual(state.channels.get(hostContents.id), oldChannel);
  assert.equal((await bridge(hostContents, 'plugin.command.invoke', shared)).value.executedBy, 'plugin');
  await registerShared(hostContents);
  fakeElectron.webContents.known.delete(hostContents.id);
  assert.equal((await bridge(restored.webContents, 'plugin.command.invoke', shared)).value.executedBy, 'plugin');
  fakeElectron.webContents.known.set(hostContents.id, hostContents);
  assert.equal((await bridge(hostContents, 'plugin.command.invoke', shared)).value.executedBy, 'plugin');
  const onQuit = { x: -1200, y: -90, width: 960, height: 710 };
  restored.setBounds(onQuit);
  const hudBeforeQuit = saved()[hudKind];
  await state.cleanup();
  assert.deepEqual(saved()[pluginKind], onQuit);
  assert.deepEqual(saved()[hudKind], hudBeforeQuit);
  displays = [primaryDisplay];
  await install(installOptions);
  state = globalThis.__ekdNative;
  assert.deepEqual(state.bounds.get(pluginKind), onQuit);
  const onPrimary = await reopenPlugin();
  assert.deepEqual(onPrimary.getBounds(), { x: 0, y: 24, width: 960, height: 710 });
  onPrimary.close();
  await state.windowClosed.get(onPrimary);
  displays = [{ workArea: { x: 0, y: 24, width: 380, height: 480 } }];
  const small = await reopenPlugin();
  assert.deepEqual(small.getBounds(), { x: 0, y: 24, width: 380, height: 480 });
  assert.equal(small.options.minWidth, 380);
  assert.equal(small.options.minHeight, 480);
  await state.cleanup();
  return findings;
}

main().then(findings => {
  core.close();
  process.stdout.write(JSON.stringify(findings, null, 2) + '\n');
}).catch(error => {
  core.close();
  process.stderr.write(String(error?.stack || error) + '\n');
  process.exit(1);
});
