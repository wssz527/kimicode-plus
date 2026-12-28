async function installNativeBootstrap(options) {
  const req = typeof require === 'function' ? require : process.mainModule.require.bind(process.mainModule);
  const { webContents, BrowserWindow, WebContentsView, session, app, dialog, shell, ipcMain, screen } = req('electron');
  const http = req('node:http');
  const crypto = req('node:crypto');
  if (app.getVersion() !== options.expectedApp || process.versions.electron !== options.expectedElectron) throw new Error('宿主版本在接入时发生变化');
  if (options.windowsMainBridge && (typeof BrowserWindow !== 'function' || typeof WebContentsView !== 'function' || typeof ipcMain?.prependListener !== 'function')) {
    throw new Error('Windows 官方宿主缺少插件窗口所需的 Electron 接口');
  }
  const bootCtrl = (globalThis.__ekdNativeBoot ??= { seq: 0, chain: Promise.resolve() });
  const bootSeq = ++bootCtrl.seq;
  const bootStale = () => bootCtrl.seq !== bootSeq;
  // An epoch the whole host process can bump: a boot that was superseded must
  // stop touching webContents and globals even after its own chain settled.
  const bootEpoch = (globalThis.__ekdNativeBootEpoch ??= 0) + 1;
  globalThis.__ekdNativeBootEpoch = bootEpoch;
  const epochStale = () => globalThis.__ekdNativeBootEpoch !== bootEpoch;
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  const stageError = (stage, cause) => {
    const msg = cause?.message || String(cause || '未知错误');
    const tagged = new Error(msg.startsWith('[ekd-stage:') ? msg : `[ekd-stage:${stage}] ${msg}`);
    tagged.ekdStage = stage;
    return tagged;
  };
  const bounded = (promise, ms, label) => Promise.race([
    promise,
    sleep(ms).then(() => { throw new Error(label + '超时（' + ms + 'ms）'); }),
  ]);
  let releaseBoot;
  const prevBoot = bootCtrl.chain;
  bootCtrl.chain = new Promise(resolve => { releaseBoot = resolve; });
  try {
  await bounded(Promise.race([prevBoot, sleep(3000).then(() => 'prev-boot-timeout')]), 3500, '等待上一次引导');
  if (epochStale()) return { status: 'removed', transport: 'main-loopback-rpc', protocol: 1, appVersion: app.getVersion(), electron: process.versions.electron };
  if (bootStale()) return { status: 'removed', transport: 'main-loopback-rpc', protocol: 1, appVersion: app.getVersion(), electron: process.versions.electron };
  if (globalThis.__ekdNative) {
    try { await globalThis.__ekdNative.cleanup(); } catch (err) { throw stageError('cleanup', err); }
  }
  if (epochStale()) return { status: 'removed', transport: 'main-loopback-rpc', protocol: 1, appVersion: app.getVersion(), electron: process.versions.electron };
  if (bootStale()) return { status: 'removed', transport: 'main-loopback-rpc', protocol: 1, appVersion: app.getVersion(), electron: process.versions.electron };
  const isMainRendererURL = url => {
    if (typeof url !== 'string' || !url.startsWith('app://renderer/')) return false;
    if (/screenshot|browser-overlay|browser-control/.test(url)) return false;
    const path = url.slice('app://renderer/'.length).split(/[?#]/)[0];
    return path === '' || path === 'index.html' || !path.endsWith('.html');
  };
  // The main window can be closed and reopened without this process exiting
  // (Cmd+W on macOS, then reopening from the Dock). The reference therefore has
  // to be replaceable: the host integration, the loopback server and the core
  // session all outlive one window, and only the per-window state is dropped.
  const findMainContents = () => webContents.getAllWebContents().find(item => !item.isDestroyed() && isMainRendererURL(item.getURL()));
  const initialWC = findMainContents();
  if (!initialWC) throw stageError('window', '隔离主窗口未找到');
  let currentWC = initialWC;
  const mainWindow = () => (currentWC && !currentWC.isDestroyed() ? currentWC : null);
  function requireMainWindow() {
    const live = mainWindow();
    if (!live) throw new Error('增强主窗口尚未打开，请从托盘菜单或 Dock 重新打开 Kimi Code 窗口');
    return live;
  }
  function focusMainWindow() {
    const live = requireMainWindow();
    const win = BrowserWindow.fromWebContents(live);
    if (win) {
      if (win.isMinimized()) win.restore();
      if (!win.isVisible()) win.show();
      if (typeof win.moveTop === 'function') win.moveTop();
      win.focus();
      if (process.platform === 'darwin' && app && typeof app.focus === 'function') app.focus({ steal: true });
    }
    return live;
  }
  async function pairCore(pairingToken) {
    const permissions = ['core:read','settings:write','models:read','models:write','usage:read','usage:write','tasks:read','tasks:write','chat:read','chat:write','plugins:read','plugins:write','adapter:write','credentials:read','credentials:write','workspace:read','workspace:write','browser:read','browser:write','update:read','update:write'];
    if (process.platform === 'win32') permissions.push('host:electron-main');
    const response = await fetch(new URL('/enhance/v1/pair', options.coreURL), {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pairingToken, permissions }), signal: AbortSignal.timeout(5000), redirect: 'error',
    });
    const pair = await response.json();
    if (!response.ok || !pair.sessionToken) {
      const error = new Error(pair?.error?.message || '增强核心配对失败');
      // The status decides whether a retry is meaningful: a restarted core
      // answers 401 to the token it no longer knows, and the caller must re-read
      // runtime.json rather than keep presenting that token.
      error.status = response.status;
      error.code = pair?.error?.code || '';
      throw error;
    }
    const expiresAtMs = Date.parse(pair.expiresAt);
    return { sessionToken: pair.sessionToken, expiresAtMs: Number.isFinite(expiresAtMs) ? expiresAtMs : Date.now() + 12 * 60 * 60 * 1000 };
  }
  let initialPair;
  try {
    initialPair = await pairCore(options.pairingToken);
  } catch (err) {
    throw stageError('pair', err);
  }
  if (bootStale()) return { status: 'removed', transport: 'main-loopback-rpc', protocol: 1, appVersion: app.getVersion(), electron: process.versions.electron };
  let coreToken = initialPair.sessionToken;
  let coreTokenExpiresAtMs = initialPair.expiresAtMs;
  let pairedWith = options.pairingToken;
  const pairedVersion = typeof options.coreVersion === 'string' ? options.coreVersion.trim() : '';
  let pairing = null;
  const state = { channels: new Map(), windows: new Map(), windowOps: new Map(), windowTokens: new Map(), windowOpEpoch: 0, closeAllEpoch: 0, pluginCloseEpoch: new Map(), windowClosed: new WeakMap(), views: new Map(), pluginViews: new Map(), pluginViewTokens: new Map(), pluginViewOwners: new Map(), pluginViewQueues: new Map(), pluginCommands: new Map(), bounds: new Map(), bindChains: new Map(), rebindTimer: null, cleanupPromise: null, browserWindow: null, server: null, cleanup: null, overlayEntries: [], activeOverlayMenu: null, themeStamp: null, themeEpoch: 0, ready: false, mainContentsId: null, mainBindSeq: 0 };
  globalThis.__ekdNative = state;
  let appQuitting = false;
  const windowLifecycle = new WeakMap();
  const isClosing = win => windowLifecycle.get(win)?.closing === true;
  const hudExpandedHeights = new Map();
  const programmaticBounds = new WeakMap();
  const hudBoundsPath = (() => {
    if (!options.runtimePath) return '';
    try {
      const pathMod = req('node:path');
      return pathMod.join(pathMod.dirname(options.runtimePath), 'hud-bounds.json');
    } catch {
      return '';
    }
  })();
  let hudBoundsSaveTimer = null;
  function pluginBounds(entry) {
    if (!entry || ![entry.x, entry.y, entry.width, entry.height].every(Number.isFinite)
        || entry.width <= 0 || entry.height <= 0) return;
    return {
      x: Math.round(entry.x), y: Math.round(entry.y),
      width: Math.max(400, Math.min(3840, Math.round(entry.width))),
      height: Math.max(500, Math.min(2160, Math.round(entry.height))),
    };
  }
  function loadPersistedHudBounds() {
    if (!hudBoundsPath) return;
    try {
      const raw = req('node:fs').readFileSync(hudBoundsPath, 'utf8');
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return;
      for (const [kind, entry] of Object.entries(parsed)) {
        if (kind.startsWith('plugin:')) {
          const bounds = pluginBounds(entry);
          if (bounds) state.bounds.set(kind, bounds);
          continue;
        }
        if (!kind.startsWith('hud:') || !entry || typeof entry !== 'object') continue;
        if (Number.isFinite(entry.x) && Number.isFinite(entry.y)) {
          const item = { x: Math.round(entry.x), y: Math.round(entry.y), collapsed: entry.collapsed === true };
          if (Number.isFinite(entry.width) && entry.width >= 140 && entry.width < 376) item.width = Math.round(entry.width);
          state.bounds.set(kind, item);
          if (Number.isFinite(entry.height) && entry.height >= 40 && entry.height <= 380) {
            hudExpandedHeights.set(kind, Math.round(entry.height));
          }
        }
      }
    } catch {}
  }
  function flushPersistedHudBounds() {
    if (hudBoundsSaveTimer) {
      clearTimeout(hudBoundsSaveTimer);
      hudBoundsSaveTimer = null;
    }
    if (!hudBoundsPath) return;
    try {
      const payload = {};
      for (const [kind, entry] of state.bounds) {
        if (kind.startsWith('plugin:')) {
          const bounds = pluginBounds(entry);
          if (bounds) payload[kind] = bounds;
          continue;
        }
        if (!kind.startsWith('hud:') || !entry || !Number.isFinite(entry.x) || !Number.isFinite(entry.y)) continue;
        const out = { x: Math.round(entry.x), y: Math.round(entry.y), collapsed: entry.collapsed === true };
        if (Number.isFinite(entry.width) && entry.width >= 140 && entry.width < 376) out.width = Math.round(entry.width);
        const savedH = hudExpandedHeights.get(kind);
        if (!out.collapsed && Number.isFinite(savedH) && savedH >= 40 && savedH <= 380) out.height = Math.round(savedH);
        payload[kind] = out;
      }
      req('node:fs').writeFileSync(hudBoundsPath, JSON.stringify(payload, null, 2), 'utf8');
    } catch {}
  }
  function schedulePersistHudBounds() {
    if (!hudBoundsPath) return;
    if (hudBoundsSaveTimer) clearTimeout(hudBoundsSaveTimer);
    hudBoundsSaveTimer = setTimeout(() => {
      hudBoundsSaveTimer = null;
      flushPersistedHudBounds();
    }, 150);
  }
  loadPersistedHudBounds();
  const browserSession = session.fromPartition('persist:ekd-native-browser');
  function json(response, status, value, origin) {
    response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Headers': 'content-type,x-ekd-bridge', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Private-Network': 'true', 'Vary': 'Origin' });
    response.end(JSON.stringify(value));
  }
  function readBody(request) {
    return new Promise((resolve, reject) => {
      let size = 0; const chunks = [];
      request.on('data', chunk => { size += chunk.length; if (size > 36 * 1024 * 1024) { reject(new Error('RPC 请求过大')); request.destroy(); } else chunks.push(chunk); });
      request.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
      request.on('error', reject);
    });
  }
  // A session token lasts twelve hours. Renewing it is what keeps an attach
  // alive past that, so the runtime record is the only input: it carries the
  // token of the core that is running now, whether that is the same instance or
  // a replacement after a restart.
  //
  // One loop, one attempt type: each try re-reads runtime.json and then pairs.
  // Reading once and retrying the pair would keep presenting the *old*
  // pairingToken after a restarted core wrote a new one, and the core answers
  // 401 to a token it never issued.
  function refreshCoreSession() {
    pairing ??= (async () => {
      if (!options.runtimePath || state.cleaned) return false;
      const attempts = 4;
      const backoff = attempt => new Promise(resolve => setTimeout(resolve, 250 * 2 ** attempt));
      let runtime = null;
      let refreshed = null;
      for (let attempt = 0; attempt < attempts; attempt += 1) {
        if (state.cleaned) return false;
        runtime = null;
        try {
          const record = JSON.parse(await req('node:fs/promises').readFile(options.runtimePath, 'utf8'));
          if (record?.url === options.coreURL && typeof record.pairingToken === 'string' && record.pairingToken.length >= 32) {
            runtime = record;
          }
        } catch {
          runtime = null;
        }
        if (runtime) {
          try {
            refreshed = await pairCore(runtime.pairingToken);
            break;
          } catch (error) {
            const status = Number(error?.status) || 0;
            const transient = status === 401 || status === 403
              || error?.name === 'TimeoutError'
              || /fetch failed|ECONNREFUSED|ECONNRESET|socket hang up|增强核心配对失败/i.test(String(error?.message || error));
            if (!transient || attempt === attempts - 1) throw error;
          }
        }
        if (attempt < attempts - 1) await backoff(attempt);
      }
      if (!runtime || !refreshed || state.cleaned) return false;
      const restarted = pairedWith !== runtime.pairingToken;
      coreToken = refreshed.sessionToken;
      coreTokenExpiresAtMs = refreshed.expiresAtMs;
      if (restarted) {
        // Only a different pairing token means the core is a new instance, and
        // only then is re-injecting the renderer safe. A plain token expiry on
        // the same core must never tear down the windows the user has open.
        // When the core upgraded to a new version, defer stale re-injection
        // briefly so the new core's reattach can replace bootstrap cleanly once.
        pairedWith = runtime.pairingToken;
        const nextVersion = typeof runtime.version === 'string' ? runtime.version.trim() : '';
        const versionChanged = Boolean(pairedVersion && nextVersion && nextVersion !== pairedVersion);
        if (state.rebindTimer) {
          clearTimeout(state.rebindTimer);
          state.rebindTimer = null;
        }
        if (versionChanged) {
          const delayMs = Number.isFinite(options.upgradeRebindDelayMs) && options.upgradeRebindDelayMs >= 0
            ? options.upgradeRebindDelayMs
            : 1500;
          state.rebindTimer = setTimeout(() => {
            state.rebindTimer = null;
            rebindRenderers();
          }, delayMs);
        } else {
          setImmediate(rebindRenderers);
        }
      }
      return true;
    })().finally(() => { pairing = null; });
    return pairing;
  }
  function combineAbortSignal(timeoutMs, externalSignal) {
    const timeoutSignal = AbortSignal.timeout(timeoutMs);
    if (!externalSignal) return { signal: timeoutSignal, cleanup: () => {} };
    if (typeof AbortSignal.any === 'function') {
      return { signal: AbortSignal.any([timeoutSignal, externalSignal]), cleanup: () => {} };
    }
    const controller = new AbortController();
    const forward = source => {
      if (!controller.signal.aborted) controller.abort(source.reason);
    };
    if (externalSignal.aborted) {
      forward(externalSignal);
      return { signal: controller.signal, cleanup: () => {} };
    }
    const onTimeout = () => forward(timeoutSignal);
    const onExternal = () => forward(externalSignal);
    timeoutSignal.addEventListener('abort', onTimeout, { once: true });
    externalSignal.addEventListener('abort', onExternal, { once: true });
    return {
      signal: controller.signal,
      cleanup: () => {
        timeoutSignal.removeEventListener('abort', onTimeout);
        externalSignal.removeEventListener('abort', onExternal);
      },
    };
  }
  function parseAllowedCoreFetchTarget(rawTarget) {
    const deny = () => new Error('核心请求路径不被允许');
    if (typeof rawTarget !== 'string' || !rawTarget.startsWith('/enhance/v1/') || rawTarget.includes('#') || rawTarget.includes('\x00')) {
      throw deny();
    }
    const qIndex = rawTarget.indexOf('?');
    const rawPathname = qIndex >= 0 ? rawTarget.slice(0, qIndex) : rawTarget;
    const rawSearch = qIndex >= 0 ? rawTarget.slice(qIndex) : '';
    if (!rawPathname.startsWith('/enhance/v1/') || rawPathname.includes('\\') || /[\x00-\x1f\x7f]/.test(rawPathname) || /%(?:2f|5c)/i.test(rawPathname)) {
      throw deny();
    }
    let parsed;
    try {
      parsed = new URL(rawPathname, 'http://ekd.local');
    } catch {
      throw deny();
    }
    if (parsed.origin !== 'http://ekd.local' || parsed.pathname !== rawPathname) {
      throw deny();
    }
    const suffix = rawPathname.slice('/enhance/v1/'.length);
    const segments = suffix.split('/');
    for (const seg of segments) {
      if (!seg || seg === '.' || seg === '..') throw deny();
      let decoded;
      try {
        decoded = decodeURIComponent(seg);
      } catch {
        throw deny();
      }
      if (!decoded || decoded === '.' || decoded === '..' || decoded.includes('/') || decoded.includes('\\') || decoded.includes('\x00')) {
        throw deny();
      }
    }
    return { pathname: parsed.pathname, search: rawSearch };
  }
  async function coreFetch(path, init = {}, search = '') {
    const externalSignal = init.signal || null;
    if (externalSignal?.aborted) {
      throw externalSignal.reason || Object.assign(new Error('The operation was aborted.'), { name: 'AbortError' });
    }
    const headers = new Headers(init.headers || {});
    headers.set('Accept', 'application/json');
    if (init.body !== undefined && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
    const request = async token => {
      if (externalSignal?.aborted) {
        throw externalSignal.reason || Object.assign(new Error('The operation was aborted.'), { name: 'AbortError' });
      }
      headers.set('Authorization', 'Bearer ' + token);
      const { signal, cleanup } = combineAbortSignal(120000, externalSignal);
      try {
        const targetUrl = new URL(options.coreURL);
        targetUrl.pathname = path;
        targetUrl.search = typeof search === 'string' ? search : '';
        return await fetch(targetUrl, { ...init, headers, signal, redirect: 'error' });
      } finally {
        cleanup();
      }
    };
    // Renew ahead of the expiry instead of waiting for a failure. This also
    // covers a laptop that slept through the twelve-hour mark: the first request
    // after waking renews before it is sent.
    if (options.runtimePath && !state.cleaned && coreTokenExpiresAtMs > 0 && Date.now() >= coreTokenExpiresAtMs - 15 * 60 * 1000) {
      await refreshCoreSession().catch(error => { console.warn('[EKD] proactive core session renewal failed:', error?.message || String(error)); });
    }
    if (externalSignal?.aborted) {
      throw externalSignal.reason || Object.assign(new Error('The operation was aborted.'), { name: 'AbortError' });
    }
    const originalToken = coreToken;
    let response = await request(originalToken);
    // A 401 TOKEN_EXPIRED is the one renewable failure. A 403 means this
    // credential is live but not scoped for the resource, which renewing cannot
    // fix and would only spend the /pair rate limit on.
    if (response.status !== 401 || !options.runtimePath || state.cleaned) return response;
    const failure = await response.clone().json().catch(() => null);
    if (failure?.error?.code !== 'TOKEN_EXPIRED') return response;
    if (externalSignal?.aborted) {
      await response.body?.cancel().catch(() => {});
      throw externalSignal.reason || Object.assign(new Error('The operation was aborted.'), { name: 'AbortError' });
    }
    if (coreToken === originalToken) await refreshCoreSession().catch(error => { console.warn('[EKD] reactive core session renewal failed:', error?.message || String(error)); });
    if (externalSignal?.aborted) {
      await response.body?.cancel().catch(() => {});
      throw externalSignal.reason || Object.assign(new Error('The operation was aborted.'), { name: 'AbortError' });
    }
    if (state.cleaned || coreToken === originalToken) return response;
    await response.body?.cancel();
    // Exactly one retry: a renewed token that is still refused is a real
    // authorization failure and must surface to the caller unchanged.
    return request(coreToken);
  }
  async function nativeAction(action, payload, signal) {
    const response = await coreFetch('/enhance/v1/desktop/actions/' + action, {
      method: 'POST',
      body: JSON.stringify(payload || {}),
      ...(signal ? { signal } : {}),
    });
    const body = await response.json().catch(() => null);
    if (signal?.aborted) {
      throw signal.reason || Object.assign(new Error('The operation was aborted.'), { name: 'AbortError' });
    }
    if (!response.ok) {
      const error = new Error(body?.error?.message || `核心返回 HTTP ${response.status}`);
      error.code = body?.error?.code || 'CORE_ERROR';
      error.status = Number.isInteger(body?.error?.status) ? body.error.status : response.status;
      if (Number.isInteger(body?.error?.kapCode)) error.kapCode = body.error.kapCode;
      throw error;
    }
    return body?.value;
  }
  // A plugin view is owned by one plugin and one view id; both must be present
  // and well-formed before anything touches Electron.
  function pluginViewKey(pluginId, viewId, instanceId) {
    if (typeof pluginId !== 'string' || !/^[a-z0-9][a-z0-9.-]{0,63}$/.test(pluginId)) throw new Error('插件 ID 无效');
    if (typeof viewId !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(viewId)) throw new Error('网页视图 ID 无效');
    if (typeof instanceId !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(instanceId)) throw new Error('网页视图实例 ID 无效');
    return instanceId + '/' + pluginId + '/' + viewId;
  }
  function isBrowserURL(value) {
    try {
      const parsed = new URL(value);
      return (parsed.protocol === 'http:' || parsed.protocol === 'https:') && !parsed.username && !parsed.password && value.length <= 2048;
    } catch { return false; }
  }
  function browserURL(value) {
    const text = String(value || '');
    if (!isBrowserURL(text)) throw new Error('只允许有效的 http 或 https 地址');
    return text;
  }
  // Every plugin browser call is authorized by the core, not by this process.
  // The bridge forwards the plugin's own token and the core verifies, in one
  // step, that the token is live, the plugin is enabled, it holds browser:view
  // and its official digest still matches. The answer names the owner, so a
  // payload can never name one — and a plugin without the capability can never
  // reach Electron at all.
  async function corePluginAction(action, token, params) {
    if (typeof token !== 'string' || token.length < 16 || token.length > 256) throw new Error('插件身份令牌无效');
    const response = await coreFetch('/enhance/v1/plugin-runtime/' + action, { method: 'POST', body: JSON.stringify({ token, params }) });
    const answer = await response.json().catch(() => null);
    if (!response.ok) {
      const error = new Error(answer?.error?.message || `核心返回 HTTP ${response.status}`);
      error.code = answer?.error?.code || 'CORE_ERROR';
      throw error;
    }
    return answer?.value;
  }
  async function coreBrowserAction(action, token, params) {
    const value = await corePluginAction(action, token, params);
    if (!value || typeof value.pluginId !== 'string' || typeof value.viewId !== 'string') throw new Error('核心返回的网页视图归属无效');
    return value;
  }
  // Views are keyed by the owner the core named plus the view id. The token that
  // created each page is recorded next to it, because a plugin being torn down
  // has already lost its token when its release runs: that recorded token is
  // what still proves the page is its own to destroy.
  function dropPluginView(key) {
    const view = state.pluginViews.get(key);
    state.pluginViews.delete(key);
    state.pluginViewTokens.delete(key);
    const ownerId = state.pluginViewOwners.get(key);
    state.pluginViewOwners.delete(key);
    if (!view) return false;
    const contents = webContents.fromId(ownerId);
    const owner = contents && !contents.isDestroyed() ? BrowserWindow.fromWebContents(contents) : null;
    try { owner?.contentView.removeChildView(view); } catch {}
    if (!view.webContents.isDestroyed()) view.webContents.close();
    return true;
  }
  function withPluginViewLock(lockKey, task) {
    const previous = state.pluginViewQueues.get(lockKey) || Promise.resolve();
    const run = previous.catch(() => {}).then(task);
    const settled = run.catch(() => {});
    state.pluginViewQueues.set(lockKey, settled);
    settled.finally(() => {
      if (state.pluginViewQueues.get(lockKey) === settled) state.pluginViewQueues.delete(lockKey);
    });
    return run;
  }
  function destroyPluginViews() {
    for (const key of [...state.pluginViews.keys()]) dropPluginView(key);
  }
  function releaseOwnedPluginViews(contentsId) {
    const pending = [];
    for (const [key, owner] of [...state.pluginViewOwners]) {
      if (owner !== contentsId) continue;
      const token = state.pluginViewTokens.get(key);
      const slash = key.indexOf('/');
      const secondSlash = slash >= 0 ? key.indexOf('/', slash + 1) : -1;
      const instanceId = slash > 0 ? key.slice(0, slash) : '';
      const viewId = secondSlash > slash ? key.slice(secondSlash + 1) : '';
      dropPluginView(key);
      if (token && instanceId && viewId) {
        pending.push(coreBrowserAction('browser.close', token, { viewId, instanceId }).catch(() => {}));
      }
    }
    return Promise.all(pending);
  }
  // Reading a plugin page works on the page it is actually on, not on the
  // address core recorded when the view was opened. A sign-in redirect or an
  // in-page route change moves the plugin's own view, and the plugin owns that
  // page — browser:view already lets it navigate anywhere http(s). The check
  // that still matters is the scheme: a view that ended up on file:, data: or
  // javascript: has left the web and must not be read.
  function currentPluginPage(view) {
    const current = String(view.webContents.getURL() || '');
    if (!isBrowserURL(current)) throw new Error('插件网页视图已离开 http 或 https 页面');
    return current;
  }
  // Resolves the Electron view the core just authorized. A view the core knows
  // about but this process never built is reported missing rather than created
  // here: only browser.view.open may create one.
  function livePluginView(answer, target) {
    const instanceId = state.channels.get(target.id)?.instanceId || '';
    if (answer.instanceId !== instanceId) throw new Error('网页视图实例与宿主窗口不匹配');
    const key = pluginViewKey(answer.pluginId, answer.viewId, instanceId);
    const view = state.pluginViews.get(key);
    if (!view || view.webContents.isDestroyed()) throw new Error('插件网页视图不存在');
    return { key, view };
  }
  function rememberViewToken(key, view, token) {
    // An asynchronous operation can finish after window teardown or view replacement.
    if (state.pluginViews.get(key) !== view || view.webContents.isDestroyed()) throw new Error('插件网页视图已关闭');
    state.pluginViewTokens.set(key, token);
  }
  function ownedBrowser(target, mode) { return mode === 'exec' ? state.browserWindow?.webContents : state.views.get(target.id)?.webContents; }
  // A site adapter is a function body the plugin wrote, run once against its own
  // page. It is evaluated as an expression so a body that is not a function
  // throws instead of running as a statement, and its answer is serialized to
  // JSON here: the caller receives data, never a live object it could use to
  // reach the page or this process.
  async function runSiteAdapter(contents, adapter) {
    const source = typeof adapter?.source === 'string' ? adapter.source : '';
    if (!source) throw new Error('站点适配器缺少函数体');
    const args = JSON.stringify(adapter?.args ?? null);
    const expression = [
      '(() => {',
      'const run = (' + source + ');',
      'if (typeof run !== "function") throw new Error("站点适配器必须是函数表达式");',
      'return Promise.resolve(run(' + args + '));',
      '})()',
    ].join('\n');
    const value = await contents.executeJavaScript(expression, true);
    const text = JSON.stringify(value === undefined ? null : value);
    if (typeof text !== 'string') throw new Error('站点适配器返回值无法序列化为 JSON');
    if (text.length > 200000) throw new Error('站点适配器返回值超过 200000 字符');
    return JSON.parse(text);
  }
  function notifyHudState(kind, open, reason = 'user') {
    if (typeof kind !== 'string' || !kind.startsWith('hud:')) return;
    const pluginId = kind.slice(4);
    if (!pluginId) return;
    const live = mainWindow();
    if (!live || live.isDestroyed()) return;
    const detail = JSON.stringify({ pluginId, open: Boolean(open), reason });
    void live.executeJavaScript('window.dispatchEvent(new CustomEvent("ekd:hud-state",{detail:' + detail + '}))').catch(() => {});
  }
  function createWillFrameNavigateGuard(isPluginWindow) {
    return (eventOrDetails, legacyUrl, _inPlace, legacyIsMainFrame) => {
      const isMain = typeof eventOrDetails?.isMainFrame === 'boolean'
        ? eventOrDetails.isMainFrame
        : Boolean(legacyIsMainFrame);
      if (isMain) return;
      const targetUrl = typeof eventOrDetails?.url === 'string'
        ? eventOrDetails.url
        : (typeof legacyUrl === 'string' ? legacyUrl : '');
      if (targetUrl === 'about:srcdoc') return;
      const frameUrl = typeof eventOrDetails?.frame?.url === 'string' ? eventOrDetails.frame.url : '';
      const frameOrigin = typeof eventOrDetails?.frame?.origin === 'string' ? eventOrDetails.frame.origin : '';
      if (isPluginWindow || frameUrl === 'about:srcdoc' || frameOrigin === 'null') {
        eventOrDetails?.preventDefault?.();
      }
    };
  }
  function waitForWindowWork(work, timeoutMs) {
    let timer;
    const deadline = new Promise(resolve => { timer = setTimeout(resolve, timeoutMs); });
    return Promise.race([work, deadline]).finally(() => clearTimeout(timer));
  }
  function closePluginWindowKind(kind, emitWhenMissing = false, reason = 'user', closeEpoch = ++state.windowOpEpoch) {
    const hud = kind.startsWith('hud:');
    const requested = state.windows.get(kind);
    const lifecycle = windowLifecycle.get(requested);
    if (hud) {
      // Authorization may finish after a self-close and a fresh open. Order
      // operations by intent, and record the reason before a pending bind exits.
      if (isPluginWindowOpenCancelled(kind.slice(4), closeEpoch, kind) || lifecycle?.openEpoch > closeEpoch) {
        return Promise.resolve({ closed: false, open: Boolean(requested && !requested.isDestroyed()), cancelled: true });
      }
      state.pluginCloseEpoch.set(kind, closeEpoch);
    }
    if (lifecycle && !lifecycle.closing) {
      lifecycle.reason = reason;
      // The queued close itself cannot run until the current open returns.
      lifecycle.cancelOpen?.();
    }
    return serializeWindowOp(kind, async () => {
      const existing = state.windows.get(kind);
      if (existing && !existing.isDestroyed()) {
        const active = windowLifecycle.get(existing);
        if (hud && active?.openEpoch > closeEpoch) return { closed: false, open: true, cancelled: true };
        const closedWait = state.windowClosed.get(existing);
        if (!active?.closing) {
          if (active) active.reason = reason;
          existing.close();
        }
        if (closedWait) await waitForWindowWork(closedWait, 400);
      } else if (hud && emitWhenMissing && !requested) {
        notifyHudState(kind, false, reason);
      }
      return { closed: true, open: false };
    });
  }
  function serializeWindowOp(kind, fn) {
    const prev = state.windowOps.get(kind) || Promise.resolve();
    const run = prev.catch(() => {}).then(fn);
    const settled = run.catch(() => {});
    state.windowOps.set(kind, settled);
    settled.finally(() => {
      if (state.windowOps.get(kind) === settled) state.windowOps.delete(kind);
    });
    return run;
  }
  function isPluginWindowOpenCancelled(pluginId, openEpoch, kind) {
    if (state.cleaned) return true;
    if (typeof openEpoch !== 'number' || openEpoch <= 0) return false;
    // Unprefixed IDs cancel both windows. A HUD-only close must leave a
    // simultaneous full-size plugin popout alone.
    const closedAt = Math.max(state.closeAllEpoch, state.pluginCloseEpoch.get(pluginId) || 0, state.pluginCloseEpoch.get(kind) || 0);
    return closedAt > openEpoch;
  }
  const HUD_WIDTH = 376;
  const HUD_MIN_WIDTH = 160;
  const HUD_MIN_HEIGHT = 40;
  const HUD_MAX_HEIGHT = 380;
  const HUD_BOTTOM_SNAP = 40;
  const HUD_RIGHT_SNAP = 48;
  function matchesHudPosition(cur, prog) {
    return prog && Math.abs(cur.x - prog.x) <= 2 && Math.abs(cur.y - prog.y) <= 2;
  }
  const hudAnchors = new WeakMap();
  function hudAnchor(win, bounds, area) {
    const previous = hudAnchors.get(win);
    if (previous && matchesHudPosition(bounds, previous)
        && ['x', 'y', 'width', 'height'].every(key => area?.[key] === previous.area?.[key])) {
      // Keep the chosen edges, but account for OS size changes at the same origin.
      return { ...previous, width: bounds.width, height: bounds.height };
    }
    const { x, y, width, height } = bounds;
    const right = area && (area.x + area.width - (x + width) <= HUD_RIGHT_SNAP || x + width / 2 > area.x + area.width / 2);
    const bottom = area && (area.y + area.height - (y + height) <= HUD_BOTTOM_SNAP || y + height / 2 > area.y + area.height / 2);
    return { x, y, width, height, horizontal: right ? 'right' : 'left', vertical: bottom ? 'bottom' : 'top' };
  }
  let latestThemeChange = null;

  function isPluginWindowKind(kind) {
    return kind.startsWith('plugin:') || kind.startsWith('hud:');
  }
  function pluginWindowKind(win) {
    if (!win || win.isDestroyed()) return undefined;
    return [...state.windows].find(([kind, candidate]) => candidate === win && isPluginWindowKind(kind))?.[0];
  }
  function requirePluginWindow(target) {
    const win = BrowserWindow.fromWebContents(target);
    if (target === currentWC || !pluginWindowKind(win)) throw new Error('只有插件窗口和悬浮小窗支持此操作');
    return win;
  }
  function displayWorkArea(display) {
    const area = display?.workArea;
    if (area && [area.x, area.y, area.width, area.height].every(Number.isFinite) && area.width > 0 && area.height > 0) return area;
  }
  function primaryWorkArea() {
    try { return displayWorkArea(screen?.getPrimaryDisplay?.()); } catch { return undefined; }
  }
  function matchingWorkArea(bounds) {
    try {
      const area = displayWorkArea(screen?.getDisplayMatching?.(bounds));
      if (area) return area;
    } catch {}
    return primaryWorkArea();
  }
  function clampWindowPosition({ x, y, width, height }, area) {
    if (area) {
      x = Math.max(area.x, Math.min(x, area.x + area.width - width));
      y = Math.max(area.y, Math.min(y, area.y + area.height - height));
    }
    return { x, y, width, height };
  }
  function workAreas(primary) {
    try {
      const areas = screen.getAllDisplays().map(displayWorkArea).filter(Boolean);
      if (areas.length) return areas;
    } catch {}
    return primary ? [primary] : [];
  }
  function overlappingWorkArea({ x, y, width, height }, areas, minWidth = 1, minHeight = 1) {
    let bestArea;
    let bestOverlap = 0;
    for (const area of areas) {
      const overlapWidth = Math.min(x + width, area.x + area.width) - Math.max(x, area.x);
      const overlapHeight = Math.min(y + height, area.y + area.height) - Math.max(y, area.y);
      if (overlapWidth < minWidth || overlapHeight < minHeight) continue;
      const overlap = overlapWidth * overlapHeight;
      if (overlap <= bestOverlap) continue;
      bestArea = area;
      bestOverlap = overlap;
    }
    return bestArea;
  }
  function restorePluginBounds(previous) {
    const saved = pluginBounds(previous);
    const primary = primaryWorkArea();
    const areas = workAreas(primary);
    const area = (saved && overlappingWorkArea(saved, areas)) || primary || areas[0];
    const width = Math.min(saved?.width ?? 640, area?.width ?? Infinity);
    const height = Math.min(saved?.height ?? 840, area?.height ?? Infinity);
    return {
      ...(saved ? clampWindowPosition({ ...saved, width, height }, area) : { width, height }),
      minWidth: Math.min(400, width), minHeight: Math.min(500, height),
    };
  }
  function restoreHudBounds(previous, kind) {
    const width = previous?.collapsed === true && Number.isFinite(previous?.width)
      ? Math.max(HUD_MIN_WIDTH, Math.min(HUD_WIDTH, Math.round(previous.width)))
      : HUD_WIDTH;
    const savedExpandedH = kind ? hudExpandedHeights.get(kind) : undefined;
    const height = previous?.collapsed === true
      ? HUD_MIN_HEIGHT
      : (Number.isFinite(savedExpandedH) ? Math.max(HUD_MIN_HEIGHT, Math.min(HUD_MAX_HEIGHT, Math.round(savedExpandedH))) : 100);
    const primary = primaryWorkArea();
    const areas = workAreas(primary);
    const { x, y } = previous || {};
    if (Number.isFinite(x) && Number.isFinite(y)) {
      const bestArea = overlappingWorkArea({ x, y, width, height }, areas, HUD_MIN_HEIGHT, HUD_MIN_HEIGHT / 2);
      if (bestArea) return clampWindowPosition({ x, y, width, height }, bestArea);
    }
    const fallbackHeight = previous?.collapsed === true ? HUD_MIN_HEIGHT : 100;
    const area = primary || areas[0];
    return clampWindowPosition({ x: area && area.x + area.width - width - 24, y: area && area.y + area.height - fallbackHeight - 20, width, height: fallbackHeight }, area);
  }
  function rememberHudBounds(kind, { x, y, width, height }, collapsed = state.bounds.get(kind)?.collapsed === true, immediate = false) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    const entry = { x: Math.round(x), y: Math.round(y), collapsed };
    const effectiveWidth = Number.isFinite(width) ? Math.round(width) : state.bounds.get(kind)?.width;
    if (collapsed && Number.isFinite(effectiveWidth) && effectiveWidth >= HUD_MIN_WIDTH && effectiveWidth < HUD_WIDTH) {
      entry.width = effectiveWidth;
    }
    if (!collapsed && Number.isFinite(height) && height >= HUD_MIN_HEIGHT && height <= HUD_MAX_HEIGHT) {
      hudExpandedHeights.set(kind, Math.round(height));
    }
    state.bounds.set(kind, entry);
    if (immediate) flushPersistedHudBounds();
    else schedulePersistHudBounds();
  }
  function windowBackground(theme) {
    return theme === 'dark' ? '#121212' : '#ffffff';
  }
  const READ_MAIN_THEME_SCRIPT = `(() => {
    const root = document.documentElement;
    const configured = root?.dataset?.colorScheme ?? root?.dataset?.theme;
    if (configured === 'light' || configured === 'dark') return configured;
    if (root?.classList?.contains('dark') || root?.classList?.contains('theme-dark')) return 'dark';
    if (root?.classList?.contains('light') || root?.classList?.contains('theme-light')) return 'light';
    return window.matchMedia?.('(prefers-color-scheme: dark)')?.matches ? 'dark' : 'light';
  })()`;
  const READ_MAIN_SKIN_SCRIPT = `(() => {
    const root = document.documentElement;
    if (root?.dataset?.ekdpSkinActive !== '1' || typeof getComputedStyle !== 'function') return null;
    const cs = getComputedStyle(root);
    const names = [
      '--ekdp-bg','--ekdp-bg-secondary','--ekdp-surface','--ekdp-surface-elevated',
      '--ekdp-text','--ekdp-text-secondary','--ekdp-text-muted','--ekdp-border','--ekdp-line',
      '--ekdp-hover','--ekdp-active','--ekdp-accent','--ekdp-text-on-accent',
      '--ekdp-warning','--ekdp-danger','--ekdp-success',
      '--color-bg','--color-bg-secondary','--color-surface','--color-surface-elevated',
      '--color-text','--color-text-secondary','--color-text-muted','--color-line','--color-border',
      '--color-hover','--color-active','--color-accent','--color-success','--color-warning','--color-danger',
    ];
    const parts = [];
    for (const n of names) {
      const v = cs.getPropertyValue(n).trim();
      if (v) parts.push(n + ':' + v + ';');
    }
    if (!parts.length) return null;
    const eff = root.dataset.ekdpEffectiveScheme;
    const bg = (cs.getPropertyValue('--ekdp-bg-secondary') || cs.getPropertyValue('--ekdp-surface') || cs.getPropertyValue('--color-bg') || '').trim();
    return { theme: eff === 'dark' || eff === 'light' ? eff : '', css: parts.join(''), bg };
  })()`;
  const MIRRORED_SKIN_VARS = new Set([
    '--ekdp-bg','--ekdp-bg-secondary','--ekdp-surface','--ekdp-surface-elevated',
    '--ekdp-text','--ekdp-text-secondary','--ekdp-text-muted','--ekdp-border','--ekdp-line',
    '--ekdp-hover','--ekdp-active','--ekdp-accent','--ekdp-text-on-accent',
    '--ekdp-warning','--ekdp-danger','--ekdp-success',
    '--color-bg','--color-bg-secondary','--color-surface','--color-surface-elevated',
    '--color-text','--color-text-secondary','--color-text-muted','--color-line','--color-border',
    '--color-hover','--color-active','--color-accent','--color-success','--color-warning','--color-danger',
  ]);
  function safeMirroredColor(value) {
    const color = String(value || '').trim();
    if (/^#[0-9a-fA-F]{3,8}$/.test(color)) return color;
    const match = /^rgba?\(\s*(\d{1,3})\s*[, ]\s*(\d{1,3})\s*[, ]\s*(\d{1,3})(?:\s*[,/]\s*(\d*\.?\d+%?))?\s*\)$/i.exec(color);
    if (!match) return '';
    if (match.slice(1, 4).some(channel => Number(channel) > 255)) return '';
    const alpha = match[4];
    if (alpha && Number.parseFloat(alpha) > (alpha.endsWith('%') ? 100 : 1)) return '';
    return color;
  }
  function safeMirroredBackground(value) {
    const color = String(value || '').trim();
    // Electron's setBackgroundColor documents only #hex and comma-separated
    // rgb()/rgba() with a decimal alpha; stricter shapes are rejected here so
    // a user-crafted skin cannot wedge the window background path.
    if (/^#[0-9a-fA-F]{6}$/.test(color)) return color;
    if (!/^rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*(?:,\s*\d*\.?\d+\s*)?\)$/i.test(color)) return '';
    return safeMirroredColor(color);
  }
  function sanitizeMirroredSkin(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const rawCss = typeof raw.css === 'string' ? raw.css.trim() : '';
    if (!rawCss || rawCss.length > 4096) return null;
    const validDecls = [];
    for (const part of rawCss.split(';')) {
      const decl = part.trim();
      if (!decl) continue;
      const colon = decl.indexOf(':');
      if (colon <= 0) continue;
      const name = decl.slice(0, colon).trim();
      const value = decl.slice(colon + 1).trim();
      if (!MIRRORED_SKIN_VARS.has(name)) continue;
      if (!value || value.length > 512 || /[;{}\r\n\\<>]|\/\*|@import|url\s*\(|expression\s*\(|javascript\s*:|var\s*\(/i.test(value)) continue;
      const safeValue = safeMirroredColor(value);
      if (!safeValue) continue;
      validDecls.push(name + ':' + safeValue + ';');
    }
    const css = validDecls.join('');
    const bgValue = typeof raw.bg === 'string' ? raw.bg.trim() : '';
    const bg = safeMirroredBackground(bgValue);
    const theme = raw.theme === 'dark' || raw.theme === 'light' ? raw.theme : '';
    return css || bg ? { css, bg, theme } : null;
  }
  async function applyPluginWindowTheme(win, theme, skin = null) {
    const cleanSkin = sanitizeMirroredSkin(skin);
    const effectiveTheme = cleanSkin?.theme || (theme === 'light' ? 'light' : 'dark');
    try {
      win.setBackgroundColor(cleanSkin?.bg || windowBackground(effectiveTheme));
    } catch (error) {
      console.warn('KimiCode+ 窗口背景色应用失败，继续同步主题与皮肤镜像', error?.message || String(error));
    }
    await waitForWindowWork(win.webContents.executeJavaScript(`(() => {
      const theme = ${JSON.stringify(effectiveTheme)};
      const skinCss = ${JSON.stringify(cleanSkin?.css || '')};
      const root = document.documentElement;
      root.dataset.colorScheme = theme;
      root.dataset.ekdpScheme = theme;
      root.style.colorScheme = theme;
      if (document.head && typeof document.createElement === 'function') {
        let tag = document.head.querySelector('style[data-ekd-skin-mirror="1"]');
        if (skinCss) {
          if (!tag) {
            tag = document.createElement('style');
            tag.setAttribute('data-ekd-skin-mirror', '1');
            document.head.appendChild(tag);
          }
          tag.textContent = ':root,html,body,[data-ekdp-scheme],html .ekdp-ck-root,html .ekdp-ck-root[data-ekdp-scheme],html .ekdp-ck-root[data-color-scheme],html .ekdp-p-root[data-ekdp-scheme],html .ekdp-p-root[data-color-scheme]{' + skinCss + '}';
          document.head.appendChild(tag);
        } else if (tag) {
          tag.remove();
        }
      }
      window.dispatchEvent(new CustomEvent('ekd:theme-change', { detail: { theme } }));
    })()`), 150);
  }
  async function readWindowTheme(contents) {
    const values = await waitForWindowWork(Promise.all([
      contents.executeJavaScript(READ_MAIN_THEME_SCRIPT),
      contents.executeJavaScript(READ_MAIN_SKIN_SCRIPT).catch(() => null),
    ]), 150).catch(() => null);
    if (!values) return null;
    const skin = sanitizeMirroredSkin(values[1]);
    return { theme: skin?.theme || (values[0] === 'light' ? 'light' : 'dark'), skin };
  }
  function openWindow(kind, source = {}) {
    return serializeWindowOp(kind, async () => {
      const hud = kind.startsWith('hud:');
      // Self-close and native title-bar close run outside the request queue.
      // Do not focus a dying window or attach its replacement's token to it.
      const previousWindow = state.windows.get(kind);
      if (isClosing(previousWindow)) await state.windowClosed.get(previousWindow);
      if (state.cleaned || isPluginWindowOpenCancelled(source.pluginId, source.openEpoch, kind)) return { opened: false, open: false };
      const existing = state.windows.get(kind);
      if (existing && !existing.isDestroyed()) {
        existing.show(); existing.focus();
        if (hud) {
          const active = windowLifecycle.get(existing);
          if (active && source.openEpoch >= active.openEpoch) {
            active.openEpoch = source.openEpoch;
            state.windowTokens.set(kind, source.token);
          }
          // Focus must never depend on theme alignment: the main window may be
          // gone, destroyed mid-read or wedged, so every step below is
          // best-effort and the queue only ever waits for the short timeout.
          try {
            const themeChangeAtRead = latestThemeChange;
            const read = await readWindowTheme(requireMainWindow());
            if (read && !existing.isDestroyed() && !isClosing(existing)) {
              const snapshot = latestThemeChange !== themeChangeAtRead ? latestThemeChange : read;
              latestThemeChange = snapshot;
              await applyPluginWindowTheme(existing, snapshot.theme, snapshot.skin).catch(() => {});
            }
          } catch (error) {
            console.warn('KimiCode+ 复用窗口主题对齐失败，保留当前主题', error?.message || String(error));
          }
          if (existing.isDestroyed() || isClosing(existing) || isPluginWindowOpenCancelled(source.pluginId, source.openEpoch, kind)) {
            return { opened: false, open: false };
          }
          notifyHudState(kind, true);
        }
        return { focused: true, open: true };
      }
      const themeChangeAtOpen = latestThemeChange;
      const mainWC = requireMainWindow();
      const mainSnapshot = await readWindowTheme(mainWC) || latestThemeChange || { theme: 'dark', skin: null };
      if (mainWC !== mainWindow() || isPluginWindowOpenCancelled(source.pluginId, source.openEpoch, kind)) return { opened: false, open: false };
      let activeSkin = latestThemeChange !== themeChangeAtOpen ? (latestThemeChange.skin || null) : mainSnapshot.skin;
      let theme = latestThemeChange !== themeChangeAtOpen
        ? latestThemeChange.theme
        : mainSnapshot.theme;
      const previous = state.bounds.get(kind);
      const win = new BrowserWindow(hud ? {
        title: 'KimiCode+ 悬浮小窗',
        ...restoreHudBounds(previous, kind),
        minWidth: HUD_MIN_WIDTH, maxWidth: HUD_WIDTH, minHeight: HUD_MIN_HEIGHT, maxHeight: HUD_MAX_HEIGHT,
        show: false, frame: false, resizable: false, alwaysOnTop: true, skipTaskbar: true,
        autoHideMenuBar: true, backgroundColor: activeSkin?.bg || windowBackground(theme),
        webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, devTools: false },
      } : {
        title: 'KimiCode+ 插件',
        ...restorePluginBounds(previous),
        show: false, autoHideMenuBar: true, backgroundColor: activeSkin?.bg || windowBackground(theme),
        webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, devTools: false },
      });
      if (hud) {
        if (typeof win.setAlwaysOnTop === 'function') win.setAlwaysOnTop(true, 'floating');
        if (typeof win.setVisibleOnAllWorkspaces === 'function') win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
        if (typeof win.on === 'function') {
          win.on('moved', () => {
            if (win.isDestroyed()) return;
            const cur = win.getBounds();
            const prog = programmaticBounds.get(win);
            if (matchesHudPosition(cur, prog) && Date.now() - prog.at < 500) return;
            programmaticBounds.delete(win);
            hudAnchors.delete(win);
            rememberHudBounds(kind, cur);
          });
        }
      }
      let resolveClosed;
      state.windowClosed.set(win, new Promise(resolve => { resolveClosed = resolve; }));
      state.windows.set(kind, win);
      if (hud) state.windowTokens.set(kind, source.token);
      const lifecycle = { openEpoch: source.openEpoch, closing: false, cancelled: false };
      windowLifecycle.set(win, lifecycle);
      const cancelled = new Promise(resolve => {
        lifecycle.cancelOpen = () => {
          lifecycle.cancelled = true;
          resolve({ status: 'removed' });
        };
      });
      const discardOpen = () => {
        if (!lifecycle.closing && !win.isDestroyed()) win.destroy();
        return { opened: false, open: false, cancelled: true };
      };
      const contentsId = win.webContents.id;
      let deadline;
      win.on('close', event => {
        event.preventDefault();
        if (lifecycle.closing) return;
        lifecycle.closing = true;
        lifecycle.cancelOpen?.();
        if (hud && !lifecycle.reason) state.pluginCloseEpoch.set(kind, ++state.windowOpEpoch);
        if (!win.isDestroyed()) {
          if (hud) rememberHudBounds(kind, win.getBounds(), undefined, true);
          else {
            state.bounds.set(kind, win.getBounds());
            flushPersistedHudBounds();
          }
        }
        // A failed renderer may never settle remove(). Bound teardown within
        // closePluginWindowKind's wait, even for a native self-close.
        const destroy = () => { if (!win.isDestroyed()) win.destroy(); };
        deadline = setTimeout(destroy, 350);
        void Promise.resolve().then(() => win.webContents.executeJavaScript('window.__ekdNativeUI?.remove()'))
          .catch(() => {})
          .then(() => !win.isDestroyed() && waitForWindowWork(releaseOwnedPluginViews(contentsId), 250))
          .finally(() => { clearTimeout(deadline); destroy(); });
      });
      win.on('closed', () => {
        clearTimeout(deadline);
        lifecycle.cancelOpen?.();
        dropWindowState(contentsId);
        const wasCurrent = state.windows.get(kind) === win;
        if (wasCurrent) {
          state.windows.delete(kind);
          state.windowTokens.delete(kind);
        }
        if (hud && wasCurrent && !state.cleaned && !appQuitting) {
          notifyHudState(kind, false, lifecycle.reason || 'user');
        }
        resolveClosed();
      });
      win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      // The window only ever hosts the injected renderer on about:blank. Any
      // other navigation would put an external page inside a window that carries
      // a bridge key, so it is refused instead of followed.
      win.webContents.on('will-navigate', (event, url) => {
        if (url !== 'about:blank') event.preventDefault();
      });
      win.webContents.on('will-frame-navigate', createWillFrameNavigateGuard(true));
      try {
        await Promise.race([win.loadURL('about:blank'), cancelled]);
        if (lifecycle.cancelled) return discardOpen();
        const themeChangeAtBind = latestThemeChange;
        if (themeChangeAtBind !== themeChangeAtOpen) {
          activeSkin = themeChangeAtBind.skin || null;
          theme = themeChangeAtBind.theme;
          try {
            win.setBackgroundColor(activeSkin?.bg || windowBackground(theme));
          } catch (error) {
            console.warn('KimiCode+ 窗口背景色应用失败，继续同步主题与皮肤镜像', error?.message || String(error));
          }
        }
        await bindRenderer(win.webContents, 'plugin', { popout: true, hud, theme, pluginId: source.pluginId, sourceSessionId: source.sourceSessionId || '' }, cancelled);
        if (!lifecycle.cancelled && !win.isDestroyed()) {
          if (latestThemeChange !== themeChangeAtBind) {
            await applyPluginWindowTheme(win, latestThemeChange.theme, latestThemeChange.skin || null).catch(() => {});
          } else if (activeSkin || themeChangeAtBind !== themeChangeAtOpen) {
            await applyPluginWindowTheme(win, theme, activeSkin).catch(() => {});
          }
        }
      } catch (err) {
        if (lifecycle.cancelled) return discardOpen();
        const wasCurrent = state.windows.get(kind) === win;
        if (wasCurrent) {
          state.windows.delete(kind);
          state.windowTokens.delete(kind);
        }
        if (!win.isDestroyed()) win.destroy();
        if (hud && wasCurrent) notifyHudState(kind, false, 'failed');
        resolveClosed();
        throw err;
      } finally {
        lifecycle.cancelOpen = null;
      }
      if (lifecycle.cancelled || isPluginWindowOpenCancelled(source.pluginId, source.openEpoch, kind) || state.windows.get(kind) !== win || win.isDestroyed()) {
        return discardOpen();
      }
      if (hud && typeof win.showInactive === 'function') win.showInactive();
      else { win.show(); win.focus(); }
      if (hud) notifyHudState(kind, true);
      return { opened: true, open: true };
    });
  }
  async function alignPluginWindowsToMain(contents) {
    if (state.cleaned || !contents || contents.isDestroyed()) return;
    const themeChangeAtRead = latestThemeChange;
    const read = await readWindowTheme(contents);
    if (!read || state.cleaned || contents.isDestroyed()) return;
    const snapshot = latestThemeChange !== themeChangeAtRead ? latestThemeChange : read;
    latestThemeChange = snapshot;
    await Promise.allSettled([...state.windows]
      .filter(([kind, win]) => isPluginWindowKind(kind) && !win.isDestroyed())
      .map(([, win]) => applyPluginWindowTheme(win, snapshot.theme, snapshot.skin)));
  }
  function bindRenderer(target, surface, extra = {}, cancelled) {
    const contentsId = target.id;
    const prev = state.bindChains.get(contentsId) || Promise.resolve();
    const run = prev.catch(() => {}).then(async () => {
      if (state.cleaned || !target || target.isDestroyed()) return { status: 'removed' };
      const isHostSurface = surface === 'host';
      const hostBindSeq = isHostSurface ? ++state.mainBindSeq : 0;
      if (isHostSurface) state.ready = false;
      dropCommandRoutes(contentsId);
      releaseOwnedPluginViews(contentsId);
      const key = crypto.randomBytes(32).toString('base64url');
      const instanceId = crypto.randomBytes(16).toString('base64url');
      state.channels.set(contentsId, { key, instanceId, pluginId: extra.pluginId, expectedOrigin: target === currentWC ? 'app://renderer' : 'null' });
      // Theme epochs are assigned by the bootstrap, not the page: a reload
      // gives the new page a strictly larger epoch than any event the old
      // page can still have in flight, so a late stale payload can neither
      // be applied nor push the stamp above the fresh page's baseline.
      const themeEpoch = isHostSurface ? ++state.themeEpoch : 0;
      const config = {
        endpoint: state.endpoint, bridgeKey: key, instanceId, moduleSource: options.moduleSource, cssSource: options.cssSource,
        coreURL: options.windowsMainBridge ? options.coreURL : '',
        nativeFeatures: ['hud.compact', 'hud.geometry', 'plugin.settingsChanged'],
        bundleHash: options.bundleHash || '',
        appVersion: options.reportedApp || app.getVersion(), electron: process.versions.electron,
        surface, themeEpoch, ...extra,
      };
      // The page-side promise cannot be cancelled, so the wait races against a
      // guard that fires when a newer boot takes the epoch or the deadline
      // passes. Either way the bind fails loudly instead of wedging the chain,
      // and the caller's finally always releases the boot gate.
      let bindTimer = null;
      const bindGuard = new Promise((_, reject) => {
        const started = Date.now();
        bindTimer = setInterval(() => {
          if (epochStale()) {
            clearInterval(bindTimer);
            reject(stageError('window', '渲染器安装被更新的引导取代'));
          } else if (Date.now() - started >= 12000) {
            clearInterval(bindTimer);
            reject(stageError('renderer-install', '渲染器安装等待超时（12000ms）'));
          }
        }, 50);
      });
      let mounted;
      try {
        const attempt = target.executeJavaScript('(' + options.rendererSource + ')(' + JSON.stringify(config) + ')');
        mounted = await Promise.race(cancelled ? [attempt, bindGuard, cancelled] : [attempt, bindGuard]);
      } catch (err) {
        if (isHostSurface && state.mainBindSeq === hostBindSeq) state.ready = false;
        if (!target || target.isDestroyed() || state.cleaned || epochStale()) {
          throw stageError('window', err);
        }
        throw stageError('renderer-install', err);
      } finally {
        clearInterval(bindTimer);
      }
      if (isHostSurface && mounted?.status === 'installed' && !state.cleaned && target === mainWindow() && state.mainBindSeq === hostBindSeq && state.channels.has(contentsId)) {
        state.ready = true;
        state.themeStamp = { epoch: themeEpoch, seq: 0 };
        await alignPluginWindowsToMain(target).catch(error => console.warn('KimiCode+ host theme alignment failed', error?.message || String(error)));
      }
      return mounted;
    });
    const settled = run.catch(() => {});
    state.bindChains.set(contentsId, settled);
    settled.finally(() => {
      if (state.bindChains.get(contentsId) === settled) state.bindChains.delete(contentsId);
    });
    return run;
  }
  function rebindRenderers() {
    const target = mainWindow();
    if (state.cleaned || !target) return;
    destroyPluginViews();
    for (const kind of state.windows.keys()) void closePluginWindowKind(kind, false, 'teardown').catch(() => {});
    void bindRenderer(target, 'host').catch(error => console.warn('KimiCode+ host reconnection failed', error.message));
  }
  function dropCommandRoutes(contentsId) {
    for (const [key, owners] of state.pluginCommands) {
      owners.delete(contentsId);
      if (!owners.size) state.pluginCommands.delete(key);
    }
  }
  function checkPluginWindow(target, channel, pluginId) {
    if (!channel || state.cleaned || target.isDestroyed() || state.channels.get(target.id) !== channel
        || typeof pluginId !== 'string' || !/^[a-z0-9][a-z0-9.-]{0,63}$/.test(pluginId)
        || (target !== currentWC && channel.pluginId !== pluginId)) throw new Error('插件与窗口归属不符');
  }
  async function verifiedPluginId(target, channel, token) {
    const identity = await corePluginAction('runtime.info', token, {});
    checkPluginWindow(target, channel, identity?.id);
    return identity.id;
  }
  function removeCommandRoute(key, contentsId) {
    const owners = state.pluginCommands.get(key);
    if (!owners?.delete(contentsId)) return false;
    if (!owners.size) state.pluginCommands.delete(key);
    return true;
  }
  function changeCommandRoute(target, payload, register) {
    const channel = state.channels.get(target.id);
    return serializeWindowOp('command:' + payload.name, async () => {
      const pluginId = await verifiedPluginId(target, channel, payload.token);
      const answer = await corePluginAction('commands.list', payload.token, {});
      checkPluginWindow(target, channel, pluginId);
      const key = pluginId + ':' + payload.name;
      channel.pendingCommands?.delete(key);
      if (!register) return { removed: removeCommandRoute(key, target.id) };
      const command = answer?.items?.find(item => item?.name === payload.name && item?.pluginId === pluginId);
      if (!command) throw new Error('核心没有确认这个命令属于当前插件');
      const owners = state.pluginCommands.get(key) || new Set();
      owners.delete(target.id);
      owners.add(target.id);
      state.pluginCommands.set(key, owners);
      return { registered: true, ownerId: pluginId, command: command.name };
    });
  }
  // Each registration has two steps. Protect the core command in between,
  // without exposing the new window as an executable route until it is ready.
  function updateCoreCommand(target, action, body, forward) {
    const channel = state.channels.get(target.id);
    const { token, params } = JSON.parse(body.toString('utf8'));
    const name = typeof params?.name === 'string' ? params.name.trim() : '';
    const requestBody = JSON.stringify({ token, params: { name, title: params?.title } });
    return serializeWindowOp('command:' + name, async () => {
      const pluginId = await verifiedPluginId(target, channel, token);
      const key = pluginId + ':' + name;
      if (action === 'register') {
        const result = await forward(requestBody);
        if (result.status >= 200 && result.status < 300 && state.channels.get(target.id) === channel) {
          (channel.pendingCommands ??= new Set()).add(key);
        }
        return result;
      }
      // The renderer releases the process-wide command BEFORE its local route.
      const others = [...state.channels].some(([id, peer]) => {
        if (id === target.id || (!peer.pendingCommands?.has(key) && !state.pluginCommands.get(key)?.has(id))) return false;
        const owner = webContents.fromId(id);
        return owner && !owner.isDestroyed();
      });
      const pending = channel.pendingCommands?.delete(key);
      if (!others) return forward(requestBody);
      const answer = await corePluginAction('commands.list', token, {});
      checkPluginWindow(target, channel, pluginId);
      if (!answer?.items?.some(item => item?.pluginId === pluginId && item?.name === name)) return forward(requestBody);
      const removed = removeCommandRoute(key, target.id) || Boolean(pending);
      return {
        status: 200, headers: [['Content-Type', 'application/json']],
        bodyBase64: Buffer.from(JSON.stringify({ value: { removed } })).toString('base64'),
      };
    });
  }
  async function invokeWindowCommand(target, answer) {
    const key = answer.ownerId + ':' + answer.command;
    const owners = state.pluginCommands.get(key);
    if (owners) {
      const mainId = mainWindow()?.id;
      const candidates = [...owners].reverse().filter(id => id !== mainId);
      if (owners.has(mainId)) candidates.unshift(mainId);
      const command = JSON.stringify({ command: answer.command, ownerId: answer.ownerId, args: answer.args ?? null });
      for (const id of candidates) {
        if (!owners.has(id)) continue;
        const owner = webContents.fromId(id);
        const channel = state.channels.get(id);
        if (!owner || owner.isDestroyed() || !channel || (owner !== currentWC && channel.pluginId !== answer.ownerId)) {
          dropCommandRoutes(id);
          continue;
        }
        if (isClosing(BrowserWindow.fromWebContents(owner))) continue;
        if (owner === currentWC && target !== currentWC) focusMainWindow();
        // Only a missing bridge is safe to retry. Once invoked, even a rejected
        // promise can mean the handler has already performed its side effect.
        const result = await owner.executeJavaScript('(async () => { const bridge = window.__ekdPlugins; '
          + 'if (typeof bridge?.invokeCommand !== "function") return { delivered: false }; '
          + 'return { delivered: true, value: await bridge.invokeCommand(' + command + ') }; })()');
        if (result?.delivered === false) continue;
        return result?.value ?? null;
      }
    }
    const error = new Error('命令所属插件没有可执行的宿主窗口');
    error.code = 'PLUGIN_COMMAND_UNAVAILABLE';
    throw error;
  }
  async function notifyPluginSettings(target, payload) {
    const channel = state.channels.get(target.id);
    if (Object.keys(payload).some(key => key !== 'token')) throw new Error('不允许指定目标插件');
    const pluginId = await verifiedPluginId(target, channel, payload.token);
    if (isClosing(BrowserWindow.fromWebContents(target))) return {};
    const expression = 'window.dispatchEvent(new CustomEvent("ekd:plugin-settings-changed", {detail:' + JSON.stringify({ pluginId }) + '}))';
    const notify = contents => {
      if (!contents || contents === target || contents.isDestroyed() || !state.channels.has(contents.id)) return;
      void contents.executeJavaScript(expression).catch(() => {});
    };
    notify(mainWindow());
    for (const kind of ['plugin:' + pluginId, 'hud:' + pluginId]) {
      const win = state.windows.get(kind);
      if (win && !win.isDestroyed() && !isClosing(win)) notify(win.webContents);
    }
    return {};
  }
  async function dispatch(target, message, signal) {
    const payload = message.payload || {};
    if (message.action.startsWith('browser.view.')) payload.instanceId = state.channels.get(target.id)?.instanceId || '';
    switch (message.action) {
      case 'core.fetch': {
        const targetUrl = parseAllowedCoreFetchTarget(payload.path);
        const method = String(payload.method || 'GET').toUpperCase();
        if (!['GET','POST','PUT','PATCH','DELETE'].includes(method)) throw new Error('核心请求方法不被允许');
        const headers = {};
        for (const [key, value] of Object.entries(payload.headers || {})) {
          if (['accept','content-type','idempotency-key','x-attachment-sha256','x-attachment-type'].includes(key.toLowerCase()) && typeof value === 'string') headers[key] = value;
        }
        const body = payload.bodyBase64 ? Buffer.from(payload.bodyBase64, 'base64') : undefined;
        if (body && body.length > 24 * 1024 * 1024) throw new Error('核心请求体过大');
        const forward = async (requestBody = body) => {
          const response = await coreFetch(targetUrl.pathname, { method, headers, body: requestBody, ...(signal ? { signal } : {}) }, targetUrl.search);
          if (payload.acceptMediaJSON === true && method === 'POST' && response.ok &&
              /^\/enhance\/v1\/plugin-runtime\/sessions\.(?:mediaImage|contextMedia)$/.test(targetUrl.pathname)) {
            return { status: response.status, bodyJSON: await response.json() };
          }
          const result = Buffer.from(await response.arrayBuffer()).toString('base64');
          return { status: response.status, headers: [['Content-Type', response.headers.get('content-type') || 'application/json']], bodyBase64: result };
        };
        const command = /^\/enhance\/v1\/plugin-runtime\/commands\.(register|unregister)$/.exec(decodeURIComponent(targetUrl.pathname));
        if (method === 'POST' && command) return updateCoreCommand(target, command[1], body, forward);
        return forward();
      }
      case 'window.openSettings': return focusMainWindow().executeJavaScript('window.__ekdNativeUI.openSettings(' + JSON.stringify(typeof payload.tab === 'string' ? payload.tab : '') + ')');
      case 'plugin.window.open': {
        const channel = state.channels.get(target.id);
        const openEpoch = ++state.windowOpEpoch;
        const answer = await corePluginAction('ui.popout', payload.token, {});
        checkPluginWindow(target, channel, answer?.pluginId);
        if (isPluginWindowOpenCancelled(answer.pluginId, openEpoch)) return { opened: false, open: false, cancelled: true };
        return openWindow('plugin:' + answer.pluginId, { pluginId: answer.pluginId, sourceSessionId: typeof payload.sourceSessionId === 'string' ? payload.sourceSessionId : '', openEpoch });
      }
      case 'plugin.hud.open': {
        const channel = state.channels.get(target.id);
        const openEpoch = ++state.windowOpEpoch;
        const answer = await corePluginAction('ui.hud', payload.token, {});
        checkPluginWindow(target, channel, answer?.pluginId);
        const kind = 'hud:' + answer.pluginId;
        if (isPluginWindowOpenCancelled(answer.pluginId, openEpoch, kind)) return { opened: false, open: false, cancelled: true };
        return openWindow(kind, { pluginId: answer.pluginId, token: payload.token, sourceSessionId: typeof payload.sourceSessionId === 'string' ? payload.sourceSessionId : '', openEpoch });
      }
      case 'plugin.hud.close': {
        const channel = state.channels.get(target.id);
        // A HUD's own runtime token can expire independently of the opener's.
        // Close this exact WebContents only, never a caller-supplied target.
        const ownHud = target !== currentWC && channel?.pluginId && state.windows.get('hud:' + channel.pluginId);
        if (ownHud && !ownHud.isDestroyed() && ownHud.webContents === target) {
          checkPluginWindow(target, channel, channel.pluginId);
          ownHud.close();
          return { closed: true, open: false };
        }
        const closeEpoch = ++state.windowOpEpoch;
        let kind = '';
        try {
          const answer = await corePluginAction('ui.hud', payload.token, {});
          if (typeof answer?.pluginId !== 'string' || !/^[a-z0-9][a-z0-9.-]{0,63}$/.test(answer.pluginId)) throw new Error('核心返回的监视条归属无效');
          kind = 'hud:' + answer.pluginId;
        } catch (err) {
          const recorded = typeof payload?.token === 'string' && payload.token
            ? [...state.windowTokens].find(([candidate, token]) => candidate.startsWith('hud:') && token === payload.token)
            : null;
          if (!recorded) throw err;
          kind = recorded[0];
        }
        checkPluginWindow(target, channel, kind.slice(4));
        return closePluginWindowKind(kind, true, 'user', closeEpoch);
      }
      case 'host.closePluginWindows': {
        if (target !== currentWC) return { closed: 0 };
        const rawId = typeof payload?.id === 'string' ? payload.id.trim() : '';
        const kinds = [];
        if (rawId) {
          if (!/^[a-z0-9][a-z0-9.-]{0,63}$/.test(rawId)) throw new Error('无效的插件 ID');
          state.pluginCloseEpoch.set(rawId, ++state.windowOpEpoch);
          for (const prefix of ['hud:', 'plugin:']) {
            const kind = prefix + rawId;
            if (state.windows.has(kind) || state.windowOps.has(kind)) kinds.push(kind);
          }
        } else {
          state.closeAllEpoch = ++state.windowOpEpoch;
          const allKinds = new Set([...state.windows.keys(), ...state.windowOps.keys()]);
          for (const kind of allKinds) {
            if (isPluginWindowKind(kind)) kinds.push(kind);
          }
        }
        await Promise.all(kinds.map(kind => closePluginWindowKind(kind, kind.startsWith('hud:'), 'teardown')));
        return { closed: kinds.length };
      }
      case 'window.close': {
        const win = requirePluginWindow(target);
        win.close();
        return {};
      }
      case 'window.setAlwaysOnTop': {
        const win = requirePluginWindow(target);
        const pinned = Boolean(payload?.pinned);
        win.setAlwaysOnTop(pinned, pinned ? 'floating' : 'normal');
        return { alwaysOnTop: pinned, pinned };
      }
      case 'window.getAlwaysOnTop': {
        const win = requirePluginWindow(target);
        const pinned = Boolean(win.isAlwaysOnTop());
        return { alwaysOnTop: pinned, pinned };
      }
      case 'window.resizeHud': {
        const win = BrowserWindow.fromWebContents(target);
        const kind = pluginWindowKind(win);
        if (!kind?.startsWith('hud:')) throw new Error('只有悬浮小窗可以调整高度');
        const height = Number(payload?.height);
        if (Number.isNaN(height)) throw new Error('无效的悬浮小窗高度');
        const nextHeight = Math.round(Math.max(HUD_MIN_HEIGHT, Math.min(HUD_MAX_HEIGHT, height)));
        const rawWidth = payload?.width !== undefined && payload?.width !== null ? Number(payload.width) : NaN;
        const nextWidth = Number.isFinite(rawWidth) && rawWidth > 0
          ? Math.round(Math.max(HUD_MIN_WIDTH, Math.min(HUD_WIDTH, rawWidth)))
          : HUD_WIDTH;
        const bounds = win.getBounds();
        const workArea = matchingWorkArea(bounds);
        const anchor = hudAnchor(win, bounds, workArea);
        const x = anchor.horizontal === 'right' ? anchor.x + anchor.width - nextWidth : anchor.x;
        const y = anchor.vertical === 'bottom' ? anchor.y + anchor.height - nextHeight : anchor.y;
        const finalBounds = clampWindowPosition({ x, y, width: nextWidth, height: nextHeight }, workArea);
        // Windows can reset the size constraints for a non-resizable window in setBounds.
        if (typeof win.setMinimumSize === 'function') win.setMinimumSize(HUD_MIN_WIDTH, HUD_MIN_HEIGHT);
        if (typeof win.setMaximumSize === 'function') win.setMaximumSize(HUD_WIDTH, HUD_MAX_HEIGHT);
        programmaticBounds.set(win, { x: finalBounds.x, y: finalBounds.y, at: Date.now() });
        win.setBounds(finalBounds);
        const actual = win.getBounds();
        programmaticBounds.set(win, { x: actual.x, y: actual.y, at: Date.now() });
        hudAnchors.set(win, { ...actual, area: workArea, horizontal: anchor.horizontal, vertical: anchor.vertical });
        const collapsed = typeof payload?.collapsed === 'boolean' ? payload.collapsed : nextHeight <= HUD_MIN_HEIGHT;
        rememberHudBounds(kind, actual, collapsed);
        return { height: actual.height, width: actual.width, bounds: actual };
      }
      case 'window.ensureWidth': {
        const win = BrowserWindow.fromWebContents(target);
        if (!win || pluginWindowKind(win)?.startsWith('hud:')) return {};
        const size = win.getSize(); const width = Math.max(Number(payload.width) || 0, size[0]);
        if (width > size[0]) win.setSize(Math.min(width, 3000), size[1]);
        return {};
      }
      case 'host.openSession': return focusMainWindow().executeJavaScript('window.__ekdNativeUI.openOfficial(' + JSON.stringify(payload.id) + ')');
      case 'host.pickSession': return focusMainWindow().executeJavaScript('window.__ekdNativeUI.pickSession(' + JSON.stringify(payload.exclude || []) + ')');
      case 'host.activateSession': return focusMainWindow().executeJavaScript('window.__ekdNativeUI.activateSession(' + JSON.stringify(payload.id) + ')');
      case 'host.focusMainWindow': focusMainWindow(); return { focused: true };
      case 'host.themeChanged': {
        if (target !== mainWindow()) throw new Error('只有主窗口可以同步主题');
        const { theme } = payload;
        if (theme !== 'dark' && theme !== 'light') throw new Error('无效的窗口主题');
        const epoch = Number(payload?.themeEpoch);
        const seq = Number(payload?.themeSeq);
        const stamp = state.themeStamp;
        if (Number.isFinite(epoch) && Number.isFinite(seq) && stamp
          && (epoch < stamp.epoch || (epoch === stamp.epoch && seq < stamp.seq))) {
          return { stale: true };
        }
        const skin = sanitizeMirroredSkin({ css: payload?.skinCss, bg: payload?.skinBg, theme });
        latestThemeChange = { theme, skin };
        if (Number.isFinite(epoch) && Number.isFinite(seq)) state.themeStamp = { epoch, seq };
        const pending = [];
        for (const [kind, win] of state.windows) {
          if (isPluginWindowKind(kind) && !win.isDestroyed()) pending.push(applyPluginWindowTheme(win, theme, skin));
        }
        await Promise.allSettled(pending);
        return {};
      }
      case 'host.syncOverlayEntries': {
        if (target !== currentWC) return {};
        state.overlayEntries = sanitizeOverlayEntries(payload.entries);
        if (state.activeOverlayMenu) {
          const ov = webContents.getAllWebContents().find(item => !item.isDestroyed() && item.getURL().includes('browser-overlay'));
          if (ov) {
            const activeActions = state.overlayEntries.map(entry => entry.action);
            void ov.executeJavaScript('(() => { const keep = ' + JSON.stringify(activeActions) + '; for (const row of document.querySelectorAll(".overlay-menu-row[data-ekd-entry]")) { if (!keep.includes(row.dataset.ekdEntry)) row.closest(".overlay-menu-row-group")?.remove(); } })()').catch(() => {});
          }
        }
        return { count: state.overlayEntries.length };
      }
      case 'host.pickFiles': {
        const dialogOptions = {
          title: typeof payload?.title === 'string' && payload.title.trim() ? payload.title.trim() : '添加附件',
          properties: payload?.single ? ['openFile'] : ['openFile', 'multiSelections'],
        };
        if (Array.isArray(payload?.filters) && payload.filters.length > 0) {
          dialogOptions.filters = payload.filters;
        }
        const result = await dialog.showOpenDialog(BrowserWindow.fromWebContents(target), dialogOptions);
        return result.canceled ? [] : result.filePaths.map(path => ({ path, name: req('node:path').basename(path) }));
      }
      case 'host.pickDirectory': {
        const dialogOptions = {
          title: typeof payload.title === 'string' && payload.title.trim() ? payload.title.trim() : '选择项目文件夹',
          properties: ['openDirectory', 'createDirectory'],
        };
        if (typeof payload.defaultPath === 'string' && payload.defaultPath.trim()) {
          dialogOptions.defaultPath = payload.defaultPath.trim();
        }
        const result = await dialog.showOpenDialog(BrowserWindow.fromWebContents(target), dialogOptions);
        return { path: result.canceled ? '' : (result.filePaths[0] || '') };
      }
      case 'host.openBrowser': {
        const url = new URL(payload.url);
        if (!['http:','https:'].includes(url.protocol) || url.href.length > 2048) throw new Error('只允许有效的 http 或 https 地址');
        if (payload.mode === 'exec') {
          if (!state.browserWindow || state.browserWindow.isDestroyed()) {
            state.browserWindow = new BrowserWindow({ title: 'KimiCode+ 网页', width: 1000, height: 800, webPreferences: { session: browserSession, contextIsolation: true, nodeIntegration: false, sandbox: true } });
            state.browserWindow.on('closed', () => { state.browserWindow = null; });
          }
          const browser = state.browserWindow.webContents;
          if (browser.getURL() !== url.href) await browser.loadURL(url.href);
          state.browserWindow.show();
          return { browserId: browser.id };
        }
        let view = state.views.get(target.id);
        if (!view) {
          view = new WebContentsView({ webPreferences: { session: browserSession, contextIsolation: true, nodeIntegration: false, sandbox: true } });
          BrowserWindow.fromWebContents(target).contentView.addChildView(view);
          view.setVisible(false); state.views.set(target.id, view);
        }
        if (view.webContents.getURL() !== url.href) await view.webContents.loadURL(url.href);
        return { browserId: view.webContents.id };
      }
      case 'host.browserBounds': {
        const view = state.views.get(target.id);
        if (view) {
          if (payload.visible && payload.width > 0 && payload.height > 0) view.setBounds({ x: Math.round(payload.x), y: Math.round(payload.y), width: Math.round(payload.width), height: Math.round(payload.height) });
          view.setVisible(Boolean(payload.visible && payload.width > 0 && payload.height > 0));
        }
        return {};
      }
      // Plugin-owned views. Each action starts at the core: the plugin's token
      // is authorized for browser:view, the core answers with the owner and the
      // canonical URL, and only then does this process touch Electron.
      case 'browser.view.open': {
        const channel = state.channels.get(target.id);
        return withPluginViewLock(String(payload.instanceId || '') + '/' + String(payload.viewId || ''), async () => {
          if (target !== currentWC) await verifiedPluginId(target, channel, payload.token);
          const answer = await coreBrowserAction('browser.open', payload.token, { viewId: payload.viewId, instanceId: payload.instanceId, url: payload.url });
          const key = pluginViewKey(answer.pluginId, answer.viewId, answer.instanceId);
          const url = browserURL(answer.url);
          let view = state.pluginViews.get(key);
          let created = false;
          if (!view) {
            const owner = target.isDestroyed() ? null : BrowserWindow.fromWebContents(target);
            if (!owner || state.channels.get(target.id)?.instanceId !== answer.instanceId) {
              // The core now believes the view exists; without a live owner
              // window here it cannot, so the registry is put back the way it was.
              await coreBrowserAction('browser.close', payload.token, { viewId: answer.viewId, instanceId: answer.instanceId }).catch(() => {});
              throw new Error('插件网页视图缺少宿主窗口');
            }
            view = new WebContentsView({ webPreferences: { session: browserSession, contextIsolation: true, nodeIntegration: false, sandbox: true } });
            owner.contentView.addChildView(view);
            view.setVisible(false);
            view.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
            view.webContents.on('will-navigate', (event, next) => {
              if (!isBrowserURL(next)) event.preventDefault();
            });
            const pushNavigate = nextUrl => {
              if (!isBrowserURL(nextUrl) || state.pluginViews.get(key) !== view) return;
              const ownerContents = webContents.fromId(state.pluginViewOwners.get(key));
              if (!ownerContents || ownerContents.isDestroyed()) return;
              const event = { pluginId: answer.pluginId, instanceId: answer.instanceId, viewId: answer.viewId, url: String(nextUrl) };
              ownerContents.executeJavaScript('window.__ekdPluginBrowserNavigated?.(' + JSON.stringify(event) + ')').catch(() => {});
            };
            view.webContents.on('did-navigate', (_event, nextUrl) => pushNavigate(nextUrl));
            view.webContents.on('did-navigate-in-page', (_event, nextUrl) => pushNavigate(nextUrl));
            state.pluginViews.set(key, view);
            state.pluginViewTokens.set(key, payload.token);
            state.pluginViewOwners.set(key, target.id);
            created = true;
          }
          try {
            if (view.webContents.getURL() !== url) await view.webContents.loadURL(url);
            if (target.isDestroyed() || state.channels.get(target.id)?.instanceId !== answer.instanceId || state.pluginViews.get(key) !== view) {
              throw new Error('插件网页视图宿主窗口已关闭');
            }
          } catch (error) {
            // A page that never loaded leaves nothing usable behind: the Electron
            // view goes away and the core record is released, so a retry starts
            // from a clean state instead of reusing a broken view.
            if (state.pluginViews.get(key) === view) {
              dropPluginView(key);
              await coreBrowserAction('browser.close', payload.token, { viewId: answer.viewId, instanceId: answer.instanceId }).catch(() => {});
            }
            throw error;
          }
          if (!created && state.pluginViewTokens.get(key) !== payload.token) state.pluginViewTokens.set(key, payload.token);
          return { browserId: view.webContents.id, pluginId: answer.pluginId, instanceId: answer.instanceId, viewId: answer.viewId, url: answer.url };
        });
      }
      case 'browser.view.navigate': {
        return withPluginViewLock(String(payload.instanceId || '') + '/' + String(payload.viewId || ''), async () => {
          const answer = await coreBrowserAction('browser.navigate', payload.token, { viewId: payload.viewId, instanceId: payload.instanceId, url: payload.url });
          const { key, view } = livePluginView(answer, target);
          const url = browserURL(answer.url);
          if (view.webContents.getURL() !== url) await view.webContents.loadURL(url);
          rememberViewToken(key, view, payload.token);
          return { pluginId: answer.pluginId, viewId: answer.viewId, url: answer.url };
        });
      }
      case 'browser.view.history': {
        if (!['back','forward','reload'].includes(payload.operation)) throw new Error('网页导航动作无效');
        const answer = await coreBrowserAction('browser.' + payload.operation, payload.token, { viewId: payload.viewId, instanceId: payload.instanceId });
        const { key, view } = livePluginView(answer, target);
        currentPluginPage(view);
        let changed = true;
        if (payload.operation === 'back') {
          changed = view.webContents.canGoBack();
          if (changed) view.webContents.goBack();
        } else if (payload.operation === 'forward') {
          changed = view.webContents.canGoForward();
          if (changed) view.webContents.goForward();
        } else view.webContents.reload();
        state.pluginViewTokens.set(key, payload.token);
        return { pluginId: answer.pluginId, viewId: answer.viewId, changed };
      }
      case 'browser.view.external': {
        const answer = await coreBrowserAction('browser.openExternal', payload.token, { viewId: payload.viewId, instanceId: payload.instanceId });
        const { key, view } = livePluginView(answer, target);
        const url = currentPluginPage(view);
        await shell.openExternal(url);
          rememberViewToken(key, view, payload.token);
        return { pluginId: answer.pluginId, viewId: answer.viewId, url };
      }
      case 'browser.view.bounds': {
        const visible = Boolean(payload.visible && payload.width > 0 && payload.height > 0);
        const params = { viewId: payload.viewId, instanceId: payload.instanceId, visible, x: payload.x, y: payload.y, width: payload.width, height: payload.height };
        const answer = await coreBrowserAction(visible ? 'browser.bounds' : 'browser.visible', payload.token, params);
        const { key, view } = livePluginView(answer, target);
        if (visible) view.setBounds({ x: Math.round(payload.x), y: Math.round(payload.y), width: Math.round(payload.width), height: Math.round(payload.height) });
        view.setVisible(visible);
        state.pluginViewTokens.set(key, payload.token);
        return { pluginId: answer.pluginId, viewId: answer.viewId, visible: Boolean(answer.visible) };
      }
      case 'browser.view.extract': {
        const answer = await coreBrowserAction('browser.extract', payload.token, { viewId: payload.viewId, instanceId: payload.instanceId });
        const { key, view } = livePluginView(answer, target);
        currentPluginPage(view);
        const text = await view.webContents.executeJavaScript('window.getSelection()?.toString() || document.querySelector("main")?.innerText || document.body.innerText');
          rememberViewToken(key, view, payload.token);
        return String(text || '').slice(0, 200000);
      }
      case 'browser.view.adapter': {
        const answer = await coreBrowserAction('browser.adapter', payload.token, { viewId: payload.viewId, instanceId: payload.instanceId, adapter: payload.adapter });
        const { key, view } = livePluginView(answer, target);
        currentPluginPage(view);
        const result = await runSiteAdapter(view.webContents, answer.adapter);
          rememberViewToken(key, view, payload.token);
        return result;
      }
      case 'browser.view.close': {
        if (typeof payload.viewId !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(payload.viewId)) throw new Error('网页视图 ID 无效');
        const recorded = [...state.pluginViewTokens].find(([candidate, token]) => token === payload.token && candidate.startsWith(payload.instanceId + '/') && candidate.endsWith('/' + payload.viewId) && state.pluginViewOwners.get(candidate) === target.id);
        // Interrupt an owned load before joining its queue; a stalled navigation
        // must not prevent teardown, including after the core revokes the token.
        const interrupted = recorded ? dropPluginView(recorded[0]) : false;
        return withPluginViewLock(String(payload.instanceId || '') + '/' + String(payload.viewId || ''), async () => {
          let key;
          try {
            const answer = await coreBrowserAction('browser.close', payload.token, { viewId: payload.viewId, instanceId: payload.instanceId });
            key = pluginViewKey(answer.pluginId, answer.viewId, answer.instanceId);
          } catch (error) {
            if (!recorded) throw error;
            key = recorded[0];
          }
          return { closed: dropPluginView(key) || interrupted };
        });
      }
      case 'plugin.command.register': return changeCommandRoute(target, payload, true);
      case 'plugin.command.unregister': return changeCommandRoute(target, payload, false);
      case 'plugin.command.invoke': {
        const channel = state.channels.get(target.id);
        if (target !== currentWC) await verifiedPluginId(target, channel, payload.token);
        const answer = await corePluginAction('commands.invoke', payload.token, { command: payload.name, args: payload.args ?? null });
        if (state.cleaned || target.isDestroyed() || state.channels.get(target.id) !== channel) throw new Error('命令调用窗口已失效');
        return invokeWindowCommand(target, answer);
      }
      case 'host.pluginSettingsChanged': return notifyPluginSettings(target, payload);
      case 'host.extractBrowser': {
        const browser = ownedBrowser(target, payload.mode);
        if (!browser || browser.isDestroyed()) throw new Error('请先打开增强程序创建的网页聊天');
        const text = await browser.executeJavaScript('window.getSelection()?.toString() || document.querySelector("main")?.innerText || document.body.innerText');
        return String(text || '').slice(0, 200000);
      }
      default: return nativeAction(message.action, payload, signal);
    }
  }
  const server = http.createServer(async (request, response) => {
    const origin = request.headers.origin || '';
    const trustedPreflight = ['app://renderer','null'].includes(origin) && ['127.0.0.1','::ffff:127.0.0.1','::1'].includes(request.socket.remoteAddress);
    if (request.method === 'OPTIONS') {
      json(response, trustedPreflight ? 204 : 403, {}, trustedPreflight ? origin : 'null');
      return;
    }
    let channel;
    for (const candidate of state.channels.values()) if (candidate.key === request.headers['x-ekd-bridge']) { channel = candidate; break; }
    if (!trustedPreflight || !channel || channel.expectedOrigin !== origin || request.method !== 'POST' || request.url !== '/ekd/native/v1') {
      json(response, 403, { error: { code: 'RPC_DENIED', message: '增强桥来源或凭据无效' } }, origin || 'null');
      return;
    }
    let id = '';
    const rpcController = new AbortController();
    const onClose = () => {
      if (!response.writableEnded) rpcController.abort();
    };
    response.on('close', onClose);
    try {
      const body = JSON.parse(await readBody(request));
      id = typeof body.id === 'string' ? body.id : '';
      // Plugin-owned views are addressed over the bridge as namespaced verbs
      // (`browser.view.open`), so the action grammar allows dotted prefixes
      // rather than a single one.
      if (body.protocol !== 1 || !id || id.length > 100 || typeof body.action !== 'string' || body.action.length > 80 || !/^(?:[a-z]+\.){0,4}[a-zA-Z][a-zA-Z0-9]*$/.test(body.action)) throw new Error('增强桥请求格式无效');
      if (request.owner.isDestroyed() || state.channels.get(request.owner.id) !== channel) {
        json(response, 403, { error: { code: 'RPC_OWNER', message: '增强桥窗口已失效' } }, origin);
        return;
      }
      const result = await dispatch(request.owner, { id, action: body.action, payload: body.payload }, rpcController.signal);
      if (!response.writableEnded && !response.destroyed) {
        json(response, 200, { protocol: 1, id, result }, origin);
      }
    } catch (error) {
      if (!response.writableEnded && !response.destroyed) {
        json(response, 200, {
          protocol: 1,
          id,
          error: {
            code: error.code || 'NATIVE_RPC',
            message: error.message || String(error),
            ...(Number.isInteger(error.status) ? { status: error.status } : {}),
            ...(Number.isInteger(error.kapCode) ? { kapCode: error.kapCode } : {}),
          },
        }, origin);
      }
    } finally {
      response.off('close', onClose);
    }
  });
  const originalHandler = server.listeners('request')[0];
  server.removeAllListeners('request');
  server.on('request', (request, response) => {
    let channelEntry;
    const key = request.headers['x-ekd-bridge'];
    for (const [id, candidate] of state.channels) if (candidate.key === key) { channelEntry = { id, candidate }; break; }
    if (request.method === 'POST' && channelEntry) request.owner = webContents.fromId(channelEntry.id);
    if (request.method === 'POST' && !request.owner) {
      json(response, 403, { protocol: 1, id: '', error: { code: 'RPC_OWNER', message: '增强桥窗口已失效' } }, request.headers.origin || 'null');
      return;
    }
    void originalHandler(request, response);
  });
  const OVERLAY_ICON_PATH = /^[MmLlHhVvCcSsQqTtAaZz0-9eE ,.+-]+$/;
  const PANEL_ADD_ITEM_IDS = new Set(['diff', 'browser', 'term', 'files', 'btw', 'inspector']);
  function sanitizeOverlayEntries(list) {
    if (!Array.isArray(list)) return [];
    const out = [];
    for (const item of list.slice(0, 16)) {
      if (!item || typeof item.action !== 'string' || !item.action || item.action.length > 128) continue;
      if (typeof item.title !== 'string' || !item.title.trim() || item.title.length > 80) continue;
      const icon = typeof item.icon === 'string' && OVERLAY_ICON_PATH.test(item.icon) ? item.icon : '';
      out.push({ action: item.action, title: item.title.trim(), icon });
    }
    return out;
  }
  function isPanelAddMenuPayload(payload) {
    if (!payload || payload.placement !== 'bottom-end' || payload.width !== 220 || !Array.isArray(payload.items) || payload.items.length === 0) return false;
    return payload.items.every(item => item && typeof item.id === 'string' && PANEL_ADD_ITEM_IDS.has(item.id));
  }
  function patchOverlayIcons(ov, menu) {
    if (!ov || ov.isDestroyed() || !menu?.entries?.length) return;
    const expr = `(() => {
      const rows = [...document.querySelectorAll('.browser-overlay-list .overlay-menu-row')];
      const entries = ${JSON.stringify(menu.entries)};
      const start = ${Number(menu.officialCount)};
      for (let i = 0; i < entries.length; i++) {
        const row = rows[start + i];
        const entry = entries[i];
        if (!row || !entry) continue;
        row.dataset.ekdEntry = entry.action;
        const svg = row.querySelector('.overlay-menu-icon svg');
        if (svg && entry.icon) {
          svg.setAttribute('viewBox', '0 0 24 24');
          svg.setAttribute('fill', 'none');
          svg.setAttribute('stroke', 'currentColor');
          svg.setAttribute('stroke-width', '1.6');
          svg.setAttribute('stroke-linecap', 'round');
          svg.setAttribute('stroke-linejoin', 'round');
          svg.innerHTML = '<path d="' + entry.icon + '"></path>';
        }
      }
      return rows.length;
    })()`;
    void ov.executeJavaScript(expr).catch(() => {});
  }
  const onOverlayOpen = (event, payload) => {
    const host = mainWindow();
    if (!host || event.sender !== host || !state.overlayEntries.length || !isPanelAddMenuPayload(payload)) {
      if (host && event.sender === host) state.activeOverlayMenu = null;
      return;
    }
    const officialCount = payload.items.length;
    const entries = state.overlayEntries.slice();
    state.activeOverlayMenu = { menuId: payload.menuId, officialCount, entries };
    for (const entry of entries) {
      payload.items.push({ kind: 'item', id: 'ekd:' + entry.action, label: entry.title, icon: 'message' });
    }
  };
  const onOverlayRendered = (event) => {
    if (!state.activeOverlayMenu || !event?.sender || event.sender.isDestroyed()) return;
    if (!String(event.sender.getURL?.() || '').includes('browser-overlay')) return;
    patchOverlayIcons(event.sender, state.activeOverlayMenu);
  };
  const onOverlayActivate = (event, payload) => {
    if (!payload || typeof payload.itemId !== 'string' || !payload.itemId.startsWith('ekd:')) return;
    const action = payload.itemId.slice(4);
    const known = state.overlayEntries.some(entry => entry.action === action)
      || state.activeOverlayMenu?.entries?.some(entry => entry.action === action);
    state.activeOverlayMenu = null;
    const host = mainWindow();
    if (!known || !host) return;
    void host.executeJavaScript('window.__ekdNativeUI?.invokeEntry?.(' + JSON.stringify(action) + ')').catch(() => {});
  };
  const onOverlayClosed = () => { state.activeOverlayMenu = null; };
  if (ipcMain && typeof ipcMain.prependListener === 'function') {
    ipcMain.prependListener('kimi:browser-overlay-open', onOverlayOpen);
    ipcMain.on('kimi:browser-overlay-rendered', onOverlayRendered);
    ipcMain.prependListener('kimi:browser-overlay-activate', onOverlayActivate);
    ipcMain.on('kimi:browser-overlay-hidden', onOverlayClosed);
    ipcMain.on('kimi:browser-overlay-dismiss', onOverlayClosed);
  }
  state.server = server;
  try {
    await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  } catch (err) {
    throw stageError('rpc', err);
  }
  state.endpoint = 'http://127.0.0.1:' + server.address().port;
  // One window's listeners. They are installed per window and removed with that
  // same window, so the reopen path cannot accumulate handlers across windows.
  function unattachMainWebContents(contents) {
    if (!contents) return;
    // removeListener stays valid after destroyed, so the persistent reload
    // handler is dropped here even when teardown follows a closed window.
    try { contents.removeListener('did-finish-load', onMainDidFinishLoad); } catch {}
    try { contents.removeListener('will-frame-navigate', onMainWillFrameNavigate); } catch {}
    try { contents.removeListener('destroyed', onMainDestroyed); } catch {}
  }
  // Closing only the main window must not tear the integration down: the
  // loopback server, the core session and the app listeners outlive it. Only the
  // state that belonged to that window goes away, so a reopened window starts
  // from a clean slate without a second integration or a leaked channel.
  function dropWindowState(contentsId) {
    if (state.mainContentsId === contentsId) {
      state.ready = false;
    }
    const instanceId = state.channels.get(contentsId)?.instanceId;
    if (instanceId) {
      for (const lock of state.pluginViewQueues.keys()) {
        if (lock.startsWith(instanceId + '/')) state.pluginViewQueues.delete(lock);
      }
    }
    state.channels.delete(contentsId);
    dropCommandRoutes(contentsId);
    void releaseOwnedPluginViews(contentsId);
    const view = state.views.get(contentsId);
    if (view) {
      if (!view.webContents.isDestroyed()) view.webContents.close();
      state.views.delete(contentsId);
    }
  }
  const onMainDidFinishLoad = () => {
    const contents = currentWC;
    if (!contents || contents.isDestroyed()) return;
    if (contents.getURL().startsWith('app://renderer/')) void bindRenderer(contents, 'host').catch(() => {});
  };
  const onMainWillFrameNavigate = createWillFrameNavigateGuard(false);
  const onMainDestroyed = () => {
    const contents = currentWC;
    if (!contents) return;
    unattachMainWebContents(contents);
    currentWC = null;
    state.ready = false;
    state.mainContentsId = null;
    if (!state.cleaned) {
      state.overlayEntries = [];
      state.activeOverlayMenu = null;
      dropWindowState(contents.id);
    }
  };
  function attachMainWebContents(next) {
    if (!next || next.isDestroyed()) throw stageError('window', '增强主窗口尚未打开，请从托盘菜单或 Dock 重新打开 Kimi Code 窗口');
    currentWC = next;
    state.mainContentsId = next.id;
    state.ready = false;
    next.on('did-finish-load', onMainDidFinishLoad);
    next.on('will-frame-navigate', onMainWillFrameNavigate);
    next.once('destroyed', onMainDestroyed);
  }
  // macOS keeps the process alive after Cmd+W, and reopening from the Dock
  // creates a brand-new webContents. Nothing else re-injects the host renderer,
  // so the reopened window stayed unenhanced forever; this listener notices the
  // replacement and binds it like the first window.
  // Electron passes the event first, the new webContents second.
  const onWebContentsCreated = (_event, contents) => {
    if (state.cleaned || !contents || typeof contents.once !== 'function') return;
    const adopt = () => {
      if (state.cleaned || mainWindow()) return;
      if (!isMainRendererURL(contents.getURL())) return;
      try {
        attachMainWebContents(contents);
        void bindRenderer(contents, 'host').catch(error => console.warn('KimiCode+ host reconnection failed', error.message));
      } catch {}
    };
    contents.once('did-finish-load', adopt);
  };
  const onBeforeQuit = () => { appQuitting = true; void state.cleanup(); };
  if (typeof app?.on === 'function') app.on('web-contents-created', onWebContentsCreated);
  if (typeof app?.once === 'function') app.once('before-quit', onBeforeQuit);
  state.cleanup = () => (state.cleanupPromise ??= (async () => {
    state.cleaned = true;
    state.ready = false;
    state.mainContentsId = null;
    for (const [kind, win] of state.windows) {
      if (isPluginWindowKind(kind) && win && !win.isDestroyed()) {
        try {
          if (kind.startsWith('hud:')) rememberHudBounds(kind, win.getBounds(), undefined, false);
          else state.bounds.set(kind, win.getBounds());
        } catch {}
      }
    }
    flushPersistedHudBounds();
    if (state.rebindTimer) {
      clearTimeout(state.rebindTimer);
      state.rebindTimer = null;
    }
    coreToken = '';
    if (typeof app?.removeListener === 'function') {
      app.removeListener('web-contents-created', onWebContentsCreated);
      app.removeListener('before-quit', onBeforeQuit);
    }
    if (ipcMain && typeof ipcMain.removeListener === 'function') {
      ipcMain.removeListener('kimi:browser-overlay-open', onOverlayOpen);
      ipcMain.removeListener('kimi:browser-overlay-rendered', onOverlayRendered);
      ipcMain.removeListener('kimi:browser-overlay-activate', onOverlayActivate);
      ipcMain.removeListener('kimi:browser-overlay-hidden', onOverlayClosed);
      ipcMain.removeListener('kimi:browser-overlay-dismiss', onOverlayClosed);
    }
    state.overlayEntries = [];
    state.activeOverlayMenu = null;
    const closing = currentWC;
    unattachMainWebContents(closing);
    currentWC = null;
    for (const win of state.windows.values()) if (!win.isDestroyed()) win.destroy();
    state.windows.clear();
    state.windowTokens.clear();
    if (state.browserWindow && !state.browserWindow.isDestroyed()) state.browserWindow.destroy();
    for (const view of state.views.values()) if (!view.webContents.isDestroyed()) view.webContents.close();
    state.views.clear();
    destroyPluginViews();
    state.pluginViewQueues.clear();
    state.pluginCommands.clear();
    state.channels.clear();
    if (server.listening) {
      const closed = new Promise(resolve => server.close(resolve));
      server.closeAllConnections();
      await closed;
    }
    if (closing && !closing.isDestroyed()) await closing.executeJavaScript('window.__ekdNativeUI?.remove()').catch(() => {});
    const pendingBinds = [...state.bindChains.values()];
    if (pendingBinds.length > 0) {
      await Promise.race([Promise.allSettled(pendingBinds), new Promise(resolve => setTimeout(resolve, 1500))]);
      if (closing && !closing.isDestroyed()) await closing.executeJavaScript('window.__ekdNativeUI?.remove()').catch(() => {});
    }
    state.bindChains.clear();
    if (globalThis.__ekdNative === state) delete globalThis.__ekdNative;
  })());
  if (bootStale()) {
    await state.cleanup();
    return { status: 'removed', transport: 'main-loopback-rpc', protocol: 1, appVersion: app.getVersion(), electron: process.versions.electron };
  }
  if (epochStale()) return { status: 'removed', transport: 'main-loopback-rpc', protocol: 1, appVersion: app.getVersion(), electron: process.versions.electron };
  attachMainWebContents(initialWC);
  const mounted = await bindRenderer(initialWC, 'host');
  return { status: mounted.status, transport: 'main-loopback-rpc', protocol: 1, appVersion: app.getVersion(), electron: process.versions.electron };
  } finally {
    releaseBoot();
  }
}
