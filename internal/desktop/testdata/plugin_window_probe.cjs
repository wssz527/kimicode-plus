const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const Module = require('node:module');
const path = require('node:path');

const source = fs.readFileSync(path.resolve(process.argv[2]), 'utf8');
process.versions.electron = '99.0.0';
let nextId = 100;
const windows = [];

function fakeContents(url) {
  const page = {
    id: nextId++, url, destroyed: false, listeners: new Map(), commands: [],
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
        return Promise.resolve({ status: 'installed' });
      }
      if (expression === 'document.documentElement.dataset.colorScheme||"dark"') return Promise.resolve('dark');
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
      if (expression.startsWith('window.__ekdPlugins ?')) {
        const match = expression.match(/invokeCommand\((.*)\) : Promise/);
        const command = JSON.parse(match[1]);
        page.commands.push(command);
        return Promise.resolve({ executedBy: page.renderer.surface, command: command.command, args: command.args });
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
  setBounds(bounds) { this.bounds = bounds; }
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

const fakeElectron = {
  app: { getVersion: () => '9.9.9', focus: options => hostWindow.focusCalls.push(options) },
  screen: { getPrimaryDisplay: () => ({ workArea: { x: 0, y: 24, width: 1440, height: 876 } }) },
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
    if (action === 'commands.list') value = { items: [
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
  const installed = await install({
    expectedApp: '9.9.9', expectedElectron: process.versions.electron,
    coreURL: `http://127.0.0.1:${core.address().port}`, pairingToken: 'pair-token',
    rendererSource: 'async function PLUGIN_RENDERER(options) {}', cssSource: '', moduleSource: '',
  });
  const state = globalThis.__ekdNative;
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
  win.close();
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
  const { title, width, height, minWidth, minHeight, maxWidth, maxHeight } = hudWin.options;
  assert.deepEqual({ title, width, height, minWidth, minHeight, maxWidth, maxHeight }, {
    title: 'KimiCode+ 悬浮小窗', width: 380, height: 100,
    minWidth: 320, minHeight: 84, maxWidth: 520, maxHeight: 360,
  });
  const hud = hudWin.webContents;
  assert.deepEqual((await bridge(hud, 'window.getAlwaysOnTop', {})).value, { alwaysOnTop: true, pinned: true });
  assert.deepEqual((await bridge(hud, 'window.setAlwaysOnTop', { pinned: false })).value, { alwaysOnTop: false, pinned: false });
  assert.deepEqual(hudWin.alwaysOnTopArgs, { flag: false, level: 'normal' });
  assert.deepEqual((await bridge(hud, 'window.getAlwaysOnTop', {})).value, { alwaysOnTop: false, pinned: false });
  assert.deepEqual((await bridge(hud, 'window.setAlwaysOnTop', { pinned: true })).value, { alwaysOnTop: true, pinned: true });
  assert.deepEqual(hudWin.alwaysOnTopArgs, { flag: true, level: 'floating' });
  assert.equal((await bridge(hostContents, 'window.resizeHud', { height: 120 })).ok, undefined);
  assert.deepEqual((await bridge(hud, 'window.resizeHud', { height: '500' })).value, { height: 340 });
  assert.deepEqual(hudWin.getBounds(), { x: 1040, y: 560, width: 380, height: 340 });
  assert.deepEqual((await bridge(hud, 'window.resizeHud', { height: 1 })).value, { height: 84 });
  assert.deepEqual(hudWin.getBounds(), { x: 1040, y: 560, width: 380, height: 84 });
  findings.hudClosed = await bridge(hostContents, 'plugin.hud.close', {
    token: 'planner-token-123456',
  });
  for (let i = 0; i < 100 && hudWin && !hudWin.destroyed; i++) {
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  findings.hudDestroyed = Boolean(hudWin && hudWin.destroyed && !state.windows.has('hud:kimicode-plus.planner'));
  findings.hudEvents = hostContents.hudEvents || [];

  // Simulate loadURL failure on HUD open to verify window cleanup (no dangling registry entry).
  const origLoadURL = FakeWindow.prototype.loadURL;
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
