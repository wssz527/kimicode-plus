// Generated from web/src/host/ via `npm run build:renderer`. Do not edit directly.
const BRIDGE_CREDENTIAL_CODES = new Set([
  'TOKEN_EXPIRED',
  'BRIDGE_SESSION_EXPIRED',
  'RPC_DENIED',
  'RPC_OWNER',
  'PAIRING_EXPIRED',
]);

const BRIDGE_CREDENTIAL_MESSAGE =
  '增强核心本地通信凭据已刷新或正在重新连接；你的官方 Kimi 账号登录未受影响，请稍后重试。';

function bridgeRejectedBeforeDispatch(code) {
  return code === 'RPC_DENIED' || code === 'RPC_OWNER';
}

function bridgeCredentialFailure(status, code) {
  return BRIDGE_CREDENTIAL_CODES.has(code) || ((status === 401 || status === 403) && code === `HTTP_${status}`);
}

function bridgeAbortReason(signal) {
  if (signal?.reason !== undefined) return signal.reason;
  if (typeof DOMException === 'function') return new DOMException('The operation was aborted.', 'AbortError');
  return Object.assign(new Error('The operation was aborted.'), { name: 'AbortError' });
}

function sleepWithSignal(ms, signal) {
  if (signal?.aborted) return Promise.reject(bridgeAbortReason(signal));
  return new Promise((resolve, reject) => {
    let done = false;
    let onAbort;
    const timer = setTimeout(() => {
      if (done) return;
      done = true;
      if (onAbort) signal?.removeEventListener?.('abort', onAbort);
      resolve();
    }, ms);
    if (signal) {
      onAbort = () => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        reject(bridgeAbortReason(signal));
      };
      signal.addEventListener('abort', onAbort, { once: true });
    }
  });
}

function createInstallSession(env) {
  const win = (window);
  const freeze = Object.freeze;
  const installCtrl = (win.__ekdNativeInstall ??= { seq: 0, chain: Promise.resolve() });
  const mySeq = ++installCtrl.seq;
  const isStale = () => installCtrl.seq !== mySeq;
  const prevUI = win.__ekdNativeUI;
  let activeRemove = null;
  const prevRemove = prevUI && typeof prevUI.remove === 'function'
    ? Promise.resolve().then(() => prevUI.remove()).catch(() => {})
    : Promise.resolve();
  const teardownDone = installCtrl.chain.then(() => prevRemove);
  installCtrl.chain = teardownDone.catch(() => {});
  const pendingUI = freeze({
    remove: async () => {
      if (installCtrl.seq === mySeq) installCtrl.seq += 1;
      await teardownDone;
      if (typeof activeRemove === 'function') await activeRemove();
    },
  });
  win.__ekdNativeUI = pendingUI;
  return {
    freeze,
    installCtrl,
    mySeq,
    isStale,
    pendingUI,
    teardownDone,
    setActiveRemove(fn) {
      activeRemove = fn;
    },
  };
}

// Each renderer shares a single core budget across all plugin contexts. Leave
// room for other windows and native controls. Do not hold slots until response:
// events.poll may be open for seconds. Reserve a few starts for user actions.
function createRequestPacer(now = () => performance.now()) {
  const starts = [];
  return function acquire(background, signal) {
    const limit = background ? 100 : 136;
    const time = now();
    while (starts.length && starts[0] <= time - 1010) starts.shift();
    if (starts.length < limit) {
      starts.push(time);
      return;
    }
    const delay = Math.ceil(starts[starts.length - limit] + 1010 - time);
    return sleepWithSignal(delay, signal).then(() => acquire(background, signal));
  };
}

function createBridgeTransport(
  options,
  env,
) {
  const win = (window);
  // Third-party plugins share this page and can replace globals. Pin the
  // primitives the host depends on before any enhancement or plugin module
  // runs: a plugin that patches window.fetch could otherwise read the
  // X-EKD-Bridge credential off every host request.
  const nativeFetch = win.fetch.bind(win);
  const nativeStringify = JSON.stringify;
  const nativeParse = JSON.parse;
  const acquire = createRequestPacer();
  const windowsLoopback = options.transport === 'windows-cdp-loopback';

  async function bridgeRequest(
    action,
    payload,
    reqOptions,
  ) {
    const signal = reqOptions?.signal || null;
    if (signal?.aborted) throw bridgeAbortReason(signal);
    const replayable = action === 'update.status' || action === 'events.poll'
      || (action === 'core.fetch' && payload?.method === 'GET');
    const id = typeof globalThis.crypto?.randomUUID === 'function'
      ? globalThis.crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
    let response;
    let body;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      if (signal?.aborted) throw bridgeAbortReason(signal);
      const background = action === 'core.fetch' && typeof payload?.path === 'string'
        && /\/plugin-runtime\/(?:log|events\.poll|cache\.history|quota\.balances)$/.test(payload.path);
      const wait = acquire(background, signal);
      if (wait) await wait;
      if (signal?.aborted) throw bridgeAbortReason(signal);
      try {
        response = await nativeFetch(options.endpoint + '/ekd/native/v1', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-EKD-Bridge': options.bridgeKey },
          body: nativeStringify({ protocol: 1, id, action, payload }),
          ...(signal ? { signal } : {}),
        });
        body = await response.json().catch(() => null);
      } catch (error) {
        if (signal?.aborted || error?.name === 'AbortError') {
          throw signal?.aborted ? bridgeAbortReason(signal) : error;
        }
        if (!replayable || attempt === 1) {
          const wrapped = new Error(
            replayable ? BRIDGE_CREDENTIAL_MESSAGE : '增强核心连接中断，操作结果未知。请先查看当前状态。',
          );
          wrapped.code = replayable ? 'BRIDGE_SESSION_EXPIRED' : 'BRIDGE_OUTCOME_UNKNOWN';
          wrapped.status = 0;
          wrapped.retryable = replayable;
          wrapped.cause = error;
          throw wrapped;
        }
        await sleepWithSignal(250, signal);
        continue;
      }
      if (signal?.aborted) throw bridgeAbortReason(signal);
      const code = body?.error?.code || (!response.ok ? `HTTP_${response.status}` : '');
      const refused = (!response.ok || body?.error) && bridgeRejectedBeforeDispatch(code);
      if (!refused || attempt === 1) break;
      await sleepWithSignal(250, signal);
    }
    if (!response || !response.ok || body?.error) {
      const status = response?.status ?? 0;
      const code = body?.error?.code || `HTTP_${status}`;
      const error = new Error(body?.error?.message || `增强桥返回 HTTP ${status}`);
      error.code = code;
      error.status = Number.isInteger(body?.error?.status) ? body.error.status : status;
      if (Number.isInteger(body?.error?.kapCode)) error.kapCode = body.error.kapCode;
      if (bridgeCredentialFailure(status, code)) {
        error.message = BRIDGE_CREDENTIAL_MESSAGE;
        error.code = 'BRIDGE_SESSION_EXPIRED';
        error.retryable = true;
      }
      throw error;
    }
    if (body?.protocol !== 1 || body?.id !== id) throw new Error('增强桥响应标识不匹配');
    return body?.result;
  }

  const transport = {
    async request(action, payload = {}, reqOptions) {
      const signal = reqOptions?.signal || null;
      if (signal?.aborted) throw bridgeAbortReason(signal);
      if (windowsLoopback) {
        if (action === 'window.openSettings') {
          (win.__ekdNativeUI)?.openSettings?.(typeof payload?.tab === 'string' ? payload.tab : '');
          return {};
        }
        if (action === 'host.openSession') {
          (win.__ekdNativeUI)?.openOfficial?.(payload?.id);
          return {};
        }
        if (action === 'host.activateSession') {
          (win.__ekdNativeUI)?.activateSession?.(payload?.id);
          return {};
        }
        if (action === 'host.pickSession') {
          return (win.__ekdNativeUI)?.pickSession?.(payload?.exclude || []);
        }
        if (action === 'host.pickDirectory' && typeof win.kimiDesktop?.showOpenDialog === 'function') {
          const res = await win.kimiDesktop.showOpenDialog({
            title: typeof payload?.title === 'string' && payload.title.trim() ? payload.title.trim() : '选择项目文件夹',
            properties: ['openDirectory', 'createDirectory'],
            defaultPath: typeof payload?.defaultPath === 'string' && payload.defaultPath.trim() ? payload.defaultPath.trim() : undefined,
          });
          return { path: res?.canceled ? '' : (res?.filePaths?.[0] || '') };
        }
        if (action === 'host.pickFiles' && typeof win.kimiDesktop?.showOpenDialog === 'function') {
          const dialogOptions = {
            title: typeof payload?.title === 'string' && payload.title.trim() ? payload.title.trim() : '添加附件',
            properties: payload?.single ? ['openFile'] : ['openFile', 'multiSelections'],
          };
          if (Array.isArray(payload?.filters) && payload.filters.length > 0) {
            dialogOptions.filters = payload.filters;
          }
          const res = await win.kimiDesktop.showOpenDialog(dialogOptions);
          return res?.canceled ? [] : (res?.filePaths || []).map(p => ({ path: p, name: String(p).split(/[\\/]/).pop() || p }));
        }
        if (action === 'host.openBrowser') {
          const url = typeof payload?.url === 'string' ? payload.url : '';
          if (!/^https?:\/\//i.test(url)) throw new Error('只允许有效的 http 或 https 地址');
          const opened = typeof win.open === 'function' ? win.open(url, '_blank', 'noopener,noreferrer') : null;
          return { browserId: opened ? 'external' : '' };
        }
      }
      return bridgeRequest(action, payload, reqOptions);
    },
  };

  const coreFetch = async (
    method,
    path,
    body,
    reqOptions,
  ) => {
    if (reqOptions?.signal?.aborted) throw bridgeAbortReason(reqOptions.signal);
    let encoded = '';
    if (body !== undefined) {
      const bytes = new TextEncoder().encode(nativeStringify(body ?? {}));
      let binary = '';
      for (let index = 0; index < bytes.length; index += 0x8000) {
        binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
      }
      encoded = btoa(binary);
    }
    const mediaRead = method === 'POST' && /^\/plugin-runtime\/sessions\.(?:mediaImage|contextMedia)$/.test(path);
    const send = () => transport.request('core.fetch', {
      ...(mediaRead ? { acceptMediaJSON: true } : {}),
      path: '/enhance/v1' + path,
      method,
      headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
      bodyBase64: encoded,
    }, reqOptions);
    const decodeBody = (raw) => {
      if (!raw) return '';
      const bytes = Uint8Array;
      if (bytes.fromBase64) return new TextDecoder().decode(bytes.fromBase64(raw));
      const binary = atob(raw);
      const buffer = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) buffer[i] = binary.charCodeAt(i);
      return new TextDecoder().decode(buffer);
    };
    let result = await send();
    // Retry only local read refusals, never a provider quota error or an
    // indeterminate write. Read requests from plugins are POST envelopes.
    if (result?.status === 429 && (method === 'GET' ||
        /^\/plugin-runtime\/(?:storage\.(?:get|list)|config\.get|agents\.(?:pool|rules)\.get|models\.list|cache\.(?:summary|history|sessions)|sessions\.(?:list|contextMedia|mediaImage))$/.test(path))) {
      const detail = result.bodyBase64 ? nativeParse(decodeBody(result.bodyBase64)) : null;
      if (detail?.error?.code === 'RATE_LIMIT') {
        await sleepWithSignal(1050, reqOptions?.signal);
        result = await send();
      }
    }
    if (mediaRead && result?.status === 200 && result.bodyJSON !== undefined) return result.bodyJSON;
    const text = decodeBody(result?.bodyBase64);
    const parsed = text ? nativeParse(text) : null;
    if (result?.status >= 400) {
      const code = parsed?.error?.code || `HTTP_${result.status}`;
      const error = new Error(parsed?.error?.message || `核心返回 HTTP ${result.status}`);
      error.code = code;
      error.status = result.status;
      if (bridgeCredentialFailure(result.status, code)) {
        error.message = BRIDGE_CREDENTIAL_MESSAGE;
        error.code = 'BRIDGE_SESSION_EXPIRED';
        error.retryable = true;
      }
      throw error;
    }
    return parsed;
  };

  const coreGet = (path, reqOptions) => coreFetch('GET', path, undefined, reqOptions);
  const corePost = (path, body, reqOptions) => coreFetch('POST', path, body ?? {}, reqOptions);
  const pluginRequest = (path, body, reqOptions) => corePost(path, body, reqOptions);

  return {
    windowsLoopback,
    nativeStringify,
    nativeParse,
    bridgeRequest,
    transport,
    coreFetch,
    coreGet,
    corePost,
    pluginRequest,
  };
}

async function loadHostModule(
  moduleSource,
  isStale,
  env,
) {
  const URLCtor = env?.URL ?? URL;
  const BlobCtor = Blob;
  const moduleURL = URLCtor.createObjectURL(new BlobCtor([moduleSource], { type: 'text/javascript' }));
  let module;
  try {
    module = await import(/* @vite-ignore */ moduleURL);
  } catch (error) {
    URLCtor.revokeObjectURL(moduleURL);
    throw error;
  }
  if (isStale()) {
    URLCtor.revokeObjectURL(moduleURL);
    return null;
  }
  return { module, moduleURL };
}

const REGISTRY_KEY$1 = Symbol.for('ekdp.dom-observer.v1');
const CONTEXT_KEY$1 = Symbol.for('ekdp.dom-observer.context');

function isObservedNode(value) {
  if (!value || typeof value !== 'object') return false;
  const node = value;
  return node.nodeType === 1 || node.nodeType === 9 || node.nodeType === 11
    || typeof node.observe === 'function'
    || (node.nodeType === undefined && Boolean(node.dataset || node.style || node.nodeName));
}

function hasManagedAncestor(node) {
  for (let current = node; current; current = current.parentNode) {
    const element = current;
    if (element.nodeType === 1 && element.hasAttribute?.('data-ekdp-managed')) return true;
  }
  return false;
}

function filterManagedRecord(record) {
  // A managed subtree is owner territory as a whole: "managed" means the node
  // itself or one of its ancestors carries the mark, so anything inserted,
  // mutated or removed inside such a subtree — including plugin nodes that
  // are not marked themselves — follows the self-write rule and stays silent.
  // Records whose target lives outside every managed subtree are delivered
  // unless they are pure managed additions, so an external actor removing a
  // managed node (e.g. a guarded style) still reaches its owner.
  if (hasManagedAncestor(record.target)) return null;
  const added = [...Array.from(record.addedNodes)];
  if (added.length > 0 && added.every(hasManagedAncestor)) {
    const removed = [...Array.from(record.removedNodes)];
    if (removed.every(hasManagedAncestor)) return null;
  }
  return record;
}

function markSelfManaged(element) {
  if (typeof element.setAttribute === 'function') {
    element.setAttribute('data-ekdp-managed', 'true');
  }
  return element;
}

function createSharedDOMObserver(
  MutationObserverCtor = typeof MutationObserver === 'function' ? MutationObserver : undefined,
) {
  const buckets = new Map();
  let subscriptions = 0;

  function deliver(bucket, records) {
    for (const subscription of [...bucket.subscriptions]) {
      if (!bucket.subscriptions.has(subscription)) continue;
      const filtered = records
        .map(filterManagedRecord)
        .filter((record) => record !== null);
      if (filtered.length === 0) continue;
      try {
        subscription.callback(filtered);
      } catch (error) {
        if (typeof globalThis.reportError === 'function') globalThis.reportError(error);
        else console.error('[KimiCode+] DOM observer callback failed', error);
      }
    }
  }

  function releaseBucket(target, bucket) {
    bucket.observer.disconnect();
    bucket.subscriptions.clear();
    const byOptions = buckets.get(target);
    if (!byOptions) return;
    for (const [key, candidate] of byOptions) {
      if (candidate === bucket) byOptions.delete(key);
    }
    if (byOptions.size === 0) buckets.delete(target);
  }

  return {
    version: 1,
    observe(options, callback) {
      if (!isObservedNode(options?.target)) throw new TypeError('DOM observer target 无效');
      if (typeof callback !== 'function') throw new TypeError('DOM observer callback 无效');
      if (typeof MutationObserverCtor !== 'function') return () => {};
      const observerOptions = {
        childList: options.childList === true,
        subtree: options.subtree === true,
        attributes: options.attributes === true,
        ...(options.attributeFilter?.length ? { attributeFilter: [...options.attributeFilter] } : {}),
      };
      if (!observerOptions.childList && !observerOptions.attributes) throw new TypeError('DOM observer 必须指定 childList 或 attributes');
      const key = JSON.stringify(observerOptions);
      let byOptions = buckets.get(options.target);
      if (!byOptions) {
        byOptions = new Map();
        buckets.set(options.target, byOptions);
      }
      let bucket = byOptions.get(key);
      if (!bucket) {
        let currentBucket;
        const observer = new MutationObserverCtor(records => deliver(currentBucket, records));
        currentBucket = { observer, options: observerOptions, subscriptions: new Set() };
        observer.observe(options.target, observerOptions);
        bucket = currentBucket;
        byOptions.set(key, bucket);
      }
      const subscription = { callback };
      bucket.subscriptions.add(subscription);
      subscriptions += 1;
      let disposed = false;
      return () => {
        if (disposed) return;
        disposed = true;
        bucket.subscriptions.delete(subscription);
        subscriptions -= 1;
        if (bucket.subscriptions.size === 0) releaseBucket(options.target, bucket);
      };
    },
    subscriptionCount() {
      return subscriptions;
    },
  };
}

function installSharedDOMObserver(MutationObserverCtor) {
  const target = globalThis;
  const context = target.window ?? target;
  const existing = target[REGISTRY_KEY$1];
  if (existing?.version === 1 && typeof existing.observe === 'function' && existing[CONTEXT_KEY$1] === context) return existing;
  const Controller = MutationObserverCtor ?? target.MutationObserver ?? (typeof MutationObserver === 'function' ? MutationObserver : undefined);
  const controller = createSharedDOMObserver(Controller);
  Object.defineProperty(controller, CONTEXT_KEY$1, { value: context });
  Object.defineProperty(target, REGISTRY_KEY$1, { value: controller, configurable: true, enumerable: false, writable: false });
  return controller;
}

const EXTENSION_STYLES = `
  .ext-body[data-ekd-ext-view] > :is(.ext-scroll,.ext-custom-marketplace-body),
  .ext-body[data-ekd-ext-view] .ext-fixed :is(.ext-toolbar,.ext-subbar,.ext-header__refresh,.ext-custom-marketplace-pending-banner),
  .ext-search__menu:has(> [data-ekd-core-result]) > .ext-search__empty,
  .ext-container--list:has(> [data-ekd-core-row]) > .pp-view > .ext-page-empty {display:none!important}
  [data-ekd-core-result]{display:block;width:100%;border:0;background:none;text-align:left;padding:9px 12px;border-radius:8px;color:var(--color-text);font:inherit;cursor:pointer}
  [data-ekd-core-result]:is(:hover,:focus-visible){background:var(--color-hover)}
  .ekd-ext-heading{display:flex;align-items:center;gap:14px;margin-bottom:18px}
  [data-ekd-ext-panel]{width:100%;max-width:928px;padding:0 24px 48px;box-sizing:border-box;margin:0 auto;flex:none;min-width:0}
  [data-ekd-core-row],.ekd-ext-back{display:flex;align-items:center;border:0;font:inherit;background:transparent;color:var(--color-text);text-align:left;cursor:pointer;gap:12px;border-radius:10px}
  [data-ekd-core-row]{padding:14px 10px;margin:8px -10px 0;flex:none}
  [data-ekd-core-row]:hover,.ekd-ext-back:hover{background:var(--color-hover)}
  [data-ekd-core-row]:focus-visible,.ekd-ext-back:focus-visible{outline:2px solid var(--color-accent);outline-offset:2px}
  [data-ekd-core-row] svg{width:32px;height:32px;flex:none;color:var(--color-text)}
  [data-ekd-core-row] strong{display:block;font:500 14px/20px var(--font-ui,system-ui)}
  [data-ekd-core-row] small,[data-ekd-core-row] .ekd-core-action{font-size:12px;line-height:18px;color:var(--color-text-muted)}
  [data-ekd-core-row] .ekd-core-action{margin-left:auto;white-space:nowrap}
  .ekd-ext-back{padding:6px 8px;margin-left:-8px;font-size:13px;color:var(--color-text-muted)}
`;

function createExtensionsPage(options) {
  let page = null;
  let tabs = null;
  let tab = null;
  let row = null;
  let result = null;
  let stop;
  let active = null;

  function select(button, value) {
    if (!button) return;
    button.classList.toggle('is-on', value);
    button.setAttribute('aria-selected', String(value));
    button.tabIndex = value ? 0 : -1;
  }
  function onExtensionsLink(event) {
    if ((event.target)?.closest?.('[data-settings-link="extensions"]')) close();
  }
  function close() {
    if (!active) return;
    const { handle, panel, body, previous, top } = active;
    active = null;
    options.unmount(handle);
    panel.remove();
    body.removeAttribute('data-ekd-ext-view');
    select(tab, false);
    if (!tabs?.querySelector('[aria-selected="true"]')) select(previous, true);
    body.scrollTop = top;
  }
  function show(view) {
    const body = tabs?.closest('.ext-body');
    if (!body || !tab || !tabs || !page || page.style.display === 'none') return false;
    if (active?.view === view) {
      if (view === 'settings-plugins') window.dispatchEvent(new CustomEvent('ekd:plugins-tab-reselect'));
      return true;
    }
    close();
    const previous = tabs.querySelector('[aria-selected="true"]');
    const top = body.scrollTop;
    const panel = markSelfManaged(document.createElement('div'));
    panel.setAttribute('data-ekd-ext-panel', view);
    panel.setAttribute('role', 'tabpanel');
    panel.setAttribute('aria-label', view === 'settings' ? 'KimiCode+' : '增强插件');
    if (view === 'settings') {
      const back = markSelfManaged(document.createElement('button'));
      back.type = 'button';
      back.className = 'ekd-ext-back';
      back.textContent = '‹  返回' + (row?.isConnected ? '已安装插件' : '扩展');
      back.addEventListener('click', () => { close(); (row ?? previous)?.focus?.(); });
      const heading = markSelfManaged(document.createElement('div'));
      heading.className = 'ekd-ext-heading';
      const title = markSelfManaged(document.createElement('strong'));
      title.textContent = 'KimiCode+ 设置';
      heading.append(back, title);
      panel.append(heading);
    }
    const host = markSelfManaged(document.createElement('div'));
    host.setAttribute('data-ekd-ext-host', view);
    panel.append(host);
    body.append(panel);
    try {
      const handle = options.mount(host, view, close);
      active = { view, body, panel, handle, previous, top };
    } catch (error) {
      panel.remove();
      throw error;
    }
    if (view === 'settings-plugins') {
      select(previous, false);
      select(tab, true);
    }
    body.setAttribute('data-ekd-ext-view', view);
    body.scrollTop = 0;
    panel.querySelector('button')?.focus?.();
    return true;
  }
  function nativeClick(event) {
    const target = (event.target)?.closest('[role="tab"]');
    if (target && target !== tab) close();
  }
  function navigate(event) {
    if (!tabs || !tab || !['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(event.key)) return;
    const buttons = Array.from(tabs.querySelectorAll('button[role="tab"]'));
    const i = buttons.indexOf(event.target);
    if (i < 0) return;
    const dest = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1
      : (i + (event.key === 'ArrowRight' ? 1 : -1) + buttons.length) % buttons.length;
    event.preventDefault();
    event.stopImmediatePropagation();
    buttons[dest]?.focus?.();
    buttons[dest]?.click();
  }
  function refreshStatus() {
    const info = row?.querySelector('small');
    if (!info) return;
    const label = options.status();
    if (info.textContent !== label) info.textContent = label;
  }
  function onSearchKey(event) {
    if (event.key !== 'Enter' || event.isComposing || !result?.isConnected || !(event.target).matches('.ext-search input')) return;
    if (result.parentElement?.querySelector('.ext-search__suggestion')) return;
    event.preventDefault();
    event.stopPropagation();
    result.click();
  }
  function syncRow() {
    const kind = page?.querySelector('.ext-kind-tabs .ext-kind-tab');
    const list = page?.querySelector('.ext-scroll--list .ext-container--list');
    const input = page?.querySelector('.ext-search input');
    const query = input?.value.trim().toLowerCase().replace(/\s+/g, '');
    const matches = list && kind?.getAttribute('aria-selected') === 'true'
      && (!query || 'kimicode+核心设置增强插件'.includes(query));
    const menu = matches && query ? page?.querySelector('.ext-search__menu') : null;
    if (result && result.parentElement !== menu) {
      result.remove();
      result = null;
    }
    if (menu && !result) {
      result = markSelfManaged(document.createElement('button'));
      result.type = 'button';
      result.setAttribute('role', 'option');
      result.setAttribute('data-ekd-core-result', '');
      result.textContent = 'KimiCode+ · 核心设置与更新';
      result.addEventListener('mousedown', event => event.preventDefault());
      result.addEventListener('click', () => { input?.blur?.(); show('settings'); });
      menu.append(result);
    }
    if (!list || !matches) {
      row?.remove();
      row = null;
      return;
    }
    if (!row) {
      row = markSelfManaged(document.createElement('button'));
      row.type = 'button';
      row.setAttribute('data-ekd-core-row', '');
      row.innerHTML = '<svg viewBox="0 0 32 32" fill="none" aria-hidden="true"><rect x="1" y="1" width="30" height="30" rx="9" fill="currentColor" opacity=".07"/><path d="M9 9v14m0-6 8-8m-5 5 6 9m4-14v7m-3.5-3.5h7" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg><span><strong>KimiCode+</strong><small></small></span><span class="ekd-core-action">设置 ›</span>';
      row.addEventListener('click', () => show('settings'));
    }
    refreshStatus();
    if (row.parentElement !== list) list.insertBefore(row, list.firstElementChild);
  }
  function detach() {
    close();
    tabs?.removeEventListener('click', nativeClick, true);
    tabs?.removeEventListener('keydown', navigate, true);
    tab?.remove();
    tab = null;
    tabs = null;
    result?.remove();
    result = null;
    row?.remove();
    row = null;
  }
  function dispose() {
    detach();
    stop?.();
    stop = undefined;
    page?.removeEventListener('input', syncRow);
    page?.removeEventListener('keydown', onSearchKey, true);
    page = null;
  }
  function sync() {
    const next = document.querySelector('.ext-page');
    if (next !== page) {
      dispose();
      page = next;
      if (page) {
        page.addEventListener('input', syncRow);
        page.addEventListener('keydown', onSearchKey, true);
        stop = options.observer.observe({ target: page, attributes: true, attributeFilter: ['style'] }, options.ensure);
      }
    }
    if (!page || page.style.display === 'none') {
      if (tabs || row || result) detach();
      return;
    }
    const target = page.querySelector('.ext-body .ext-header .ui-page-tabs');
    if (target !== tabs || (tab && !tab.isConnected)) detach();
    if (!target) return;
    if (!tab) {
      const template = target.querySelector('button[role="tab"]');
      if (!template) return;
      tabs = target;
      tab = markSelfManaged(template.cloneNode(false));
      tab.setAttribute('data-ekd-ext-tab', 'plugins-ekd');
      tab.textContent = '增强插件';
      select(tab, false);
      tab.addEventListener('click', () => show('settings-plugins'));
      tabs.addEventListener('click', nativeClick, true);
      tabs.addEventListener('keydown', navigate, true);
      tabs.append(tab);
    }
    if (active && (!active.panel.isConnected || (active.view === 'settings-plugins' && tabs?.querySelector('[aria-selected="true"]') !== tab))) close();
    syncRow();
  }
  function settingsLink(dialog) {
    return dialog.querySelector('button[data-settings-link="extensions"], [data-settings-link="extensions"] button');
  }
  function supported(dialog) {
    const root = document.querySelector('.ext-page');
    return Boolean(root && (dialog ? settingsLink(dialog) : root.style.display !== 'none' || document.querySelector('button.extensions-entry'))
      && root.querySelector('.ext-body .ext-header .ui-page-tabs button[role="tab"], .ext-body--details .plugin-details__back'));
  }
  async function open(view, current, link) {
    if (link) {
      close();
      link.click();
    } else if (document.querySelector('.ext-page')?.style.display === 'none') {
      const entry = document.querySelector('button.extensions-entry');
      if (!entry) throw new Error('请先从侧边栏打开「扩展」');
      entry.click();
    }
    await Promise.resolve();
    if (!current()) return false;
    document.querySelector('.ext-page .ext-body--details .plugin-details__back')?.click();
    const deadline = Date.now() + 2500;
    while (current()) {
      sync();
      if (!link?.isConnected && show(view)) return true;
      if (Date.now() >= deadline) throw new Error('扩展页面暂不可用，请重新打开「扩展」');
      await new Promise(resolve => setTimeout(resolve, 40));
    }
    return false;
  }
  return { sync, dispose, open, supported, settingsLink, refreshStatus, onExtensionsLink };
}

const BROWSER_EXT_NOTICE_ID = "v0.2.30-browser-ext";
const FEATURE_NOTICE_DISMISS_KEY = "ekd.featureNoticeDismissed";
const NOTICE_SEEN_EVENT = "ekd:feature-notice-seen";



function parseSeen(raw) {
  if (!raw) return [];
  if (raw === BROWSER_EXT_NOTICE_ID) return [raw];
  try {
    const ids = JSON.parse(raw);
    return Array.isArray(ids) ? ids.filter((id) => typeof id === "string" && !!id) : [];
  } catch {
    return [];
  }
}

const stores = ["localStorage", "sessionStorage"];

function readSeenFeatures(storage) {
  const seen = new Set();
  for (const store of stores) {
    try {
      for (const id of parseSeen(storage[store]?.getItem?.(FEATURE_NOTICE_DISMISS_KEY))) seen.add(id);
    } catch {}
  }
  return seen;
}

function markFeaturesSeen(storage, ids) {
  const seen = readSeenFeatures(storage);
  for (const id of ids) seen.add(id);
  const raw = JSON.stringify([...seen]);
  for (const store of stores) {
    try {
      storage[store]?.setItem?.(FEATURE_NOTICE_DISMISS_KEY, raw);
    } catch {}
  }
  if (typeof window !== "undefined" && typeof CustomEvent === "function") {
    window.dispatchEvent?.(new CustomEvent(NOTICE_SEEN_EVENT, { detail: { ids } }));
  }
}

function subscribeSeenFeatures(onSeen) {
  const onNotice = (event) => {
    const ids = (event).detail?.ids;
    onSeen(Array.isArray(ids) ? ids : [BROWSER_EXT_NOTICE_ID]);
  };
  const onStorage = (event) => {
    if (event.key === FEATURE_NOTICE_DISMISS_KEY) onSeen(parseSeen(event.newValue));
  };
  window.addEventListener(NOTICE_SEEN_EVENT, onNotice);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(NOTICE_SEEN_EVENT, onNotice);
    window.removeEventListener("storage", onStorage);
  };
}

const FAULT_IDENTITY_SYMBOL = Symbol.for('ekdp.faultIdentity');

const SETTINGS_ICON = 'm12 3 2.5 5 5.5 1-4 4 .8 5.5L12 16l-4.8 2.5L8 13 4 9l5.5-1L12 3Z';
const CACHE_ICON = 'M4 19V5 M4 19h16 M8 16v-4 M12 16V8 M16 16v-6';
const PLUGINS_ICON = 'M9 3v5m6-5v5M5 8h14m-2 0v4a5 5 0 0 1-10 0V8m5 9v4';
const ENTRY_ICONS = {
  split: 'M4 6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2Z M12 4v16',
};

const UPDATE_DISMISS_KEY = 'ekd:update-dismissed';
const UPDATE_VISIBLE_STATES = new Set(['available', 'downloading', 'verifying', 'restarting', 'rolled_back']);
const UPDATE_ICON = '<svg class="upd-pill-icon" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11"></path><path d="m7 10 5 5 5-5"></path><path d="M5 20h14"></path></svg>';


const FEATURE_NOTICES = [
  {
    id: 'v0.2.39-context-images', minVersion: '0.2.39', title: '图片侧边预览已预装',
    description: '新装或升级时，首次安装的图片侧边预览会默认启用，可读取会话中的工具图片。你可以在「增强插件」中停用或卸载。已停用或卸载的选择会保留。',
    action: '管理图片预览', tab: 'plugins-ekd', pluginId: 'kimicode-plus.context-images',
  },
  {
    id: 'v0.2.38-cache-fork', minVersion: '0.2.38', title: '缓存保活',
    description: '官方 K3.2 Flash 在临时副本中发送保活请求，原会话里不会多出消息。保活会消耗额度。「效果与记录」显示副本读取的缓存比例，原会话能命中多少要看下次提问。',
    action: '查看缓存保活插件', tab: 'plugins-ekd', pluginId: 'kimicode-plus.cache-guard',
  },
  {
    id: 'v0.2.38-relay-effort', minVersion: '0.2.38', title: '任务接力',
    description: '更新任务接力后，在执行预览中为每个阶段单独设置思考程度。规划、审查可以多想一步，简单任务可以选低档。留空跟随模型默认。',
    action: '查看任务接力插件', tab: 'plugins-ekd', pluginId: 'kimicode-plus.relay',
  },
  {
    id: 'v0.2.38-planner-effort', minVersion: '0.2.38', title: '本地规划',
    description: '更新 Planner 后，在本地规划的模型旁选择思考程度，从第一次请求起生效。网页摘要和最终交接仍按各自的设置运行。',
    action: '查看规划插件', tab: 'plugins-ekd', pluginId: 'kimicode-plus.planner',
  },
  {
    id: 'v0.2.36-model-config', minVersion: '0.2.36', title: '模型设置',
    description: '编辑模型时，展开「高级设置」就能调整思考模式、推理强度和工具调用。保存前会检查模型配置是否已被其他窗口修改。',
    action: '打开模型供应商', tab: 'providers',
  },
  {
    id: 'v0.2.36-agent-config', minVersion: '0.2.36', title: '子代理池',
    description: '在「智能体与会话」中为子代理排列候选模型，把常用组合保存为预设。下次切换任务时，可以直接套用。',
    action: '打开智能体与会话', tab: 'agent',
  },
  {
    id: 'v0.2.36-cockpit', minVersion: '0.2.36', title: '任务总览',
    description: '打开「任务总览」可以查看离开期间的进展和待确认事项。需要处理某个会话时，可以单独临时接管，处理完再恢复自动执行。',
    action: '查看任务总览插件', tab: 'plugins-ekd', pluginId: 'kimicode-plus.cockpit',
  },
  {
    id: 'v0.2.36-tweaks', minVersion: '0.2.36', title: '外观编辑',
    description: '编辑皮肤时可以保留草稿，随时对比修改前后的效果。还可以撤销上一步，或导入已有皮肤。',
    action: '查看外观插件', tab: 'plugins-ekd', pluginId: 'kimicode-plus.tweaks',
  },
  {
    id: 'v0.2.37-context-images', minVersion: '0.2.37', beforeVersion: '0.2.39', title: '图片侧边预览',
    description: '启用后，工具行或折叠组右侧会显示图片缩略图，支持悬停预览、大图切换、复制和保存。',
    action: '管理图片预览', tab: 'plugins-ekd', pluginId: 'kimicode-plus.context-images',
  },
  {
    id: BROWSER_EXT_NOTICE_ID, minVersion: '0.2.30', title: '浏览器扩展',
    description: '把 Kimi Code 已配置的全部或部分模型接入 Chrome、Edge 的官方 Kimi 浏览器扩展，无需重复填写密钥。网页划词可以沿用默认模型，也可以指定一个固定模型。',
    action: '去开启接入', tab: 'plugins-ekd', pluginId: 'kimicode-plus.browser-ext',
  },
];
const PENDING_PLUGIN_FOCUS_KEY = 'ekd.pendingPluginFocus';
const FEATURE_NOTICE_ICON = '<svg class="upd-pill-icon" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z"></path></svg>';

function compareSemver(a, b) {
  const parse = (raw) => {
    const clean = String(raw || '').trim().replace(/^v/i, '').split(/[-+]/)[0] || '';
    if (!clean) return null;
    const parts = clean.split('.');
    if (parts.length < 2) return null;
    const nums = parts.slice(0, 3).map(part => Number.parseInt(part, 10));
    if (nums.some(n => !Number.isFinite(n) || n < 0)) return null;
    return [nums[0] ?? 0, nums[1] ?? 0, nums[2] ?? 0];
  };
  const pa = parse(a);
  const pb = parse(b);
  if (!pa || !pb) return -1;
  for (let i = 0; i < 3; i += 1) {
    if (pa[i] !== pb[i]) return pa[i] - pb[i];
  }
  return 0;
}

const NATIVE_RENDERER_STYLES = `${EXTENSION_STYLES}
    /* light-dark() resolves from the element's color-scheme property, not from
       the host's data attribute. A standalone window is about:blank, so nothing
       else declares it there and every light-dark() fallback painted white in
       dark mode. */
    html[data-color-scheme="dark"]{color-scheme:dark}
    html[data-color-scheme="light"]{color-scheme:light}
    [data-ekd-containment=sessions]>:not(.ekd-session-host),[data-ekd-containment=settings]>:not(.ekd-settings-mount){display:none!important}
    .ekd-session-host{
      --ekd-composer-radius:var(--radius-composer,32px);
      --ekd-composer-corner:var(--corner-shape-composer,superellipse(1.5));
      --ekd-composer-bg:var(--color-composer-bg,light-dark(#fff,#1f1f1f));
      --ekd-composer-line:var(--color-composer-line,light-dark(#0002,#fff2));
      --ekd-composer-focus:var(--color-composer-focus-line,light-dark(#0004,#fff4));
      --ekd-composer-control:36px;
      --ekd-hairline:var(--p-hairline,1px);
      --ekd-divider:var(--color-line,light-dark(#0002,#fff2));
      display:flex;flex:1;min-width:0;min-height:0;width:100%;height:100%;overflow:hidden;
      padding-top:var(--ekd-header-h,0px);box-sizing:border-box;-webkit-app-region:no-drag
    }
    header.chat-header~.chat-layout .ekd-session-host,header.chat-header~.ekd-session-host{padding-top:0}
    .pt-body[data-ekdp-panel]>:not(.ekdp-panel-host){display:none!important}
    .pt-body[data-ekdp-panel]>.ekdp-panel-host[hidden]{display:none!important}
    .pt-body[data-ekdp-panel]>.ekdp-panel-host:not([hidden]){anchor-name:--ekdp-open-panel}
    .ekdp-panel-host{display:flex;flex:1;flex-direction:column;min-width:0;min-height:0;width:100%;height:100%;overflow:hidden}
    .ekdp-main-split{display:flex;flex:1 1 auto;min-width:0;min-height:0;width:100%;overflow:hidden}
    .ekdp-main-split[data-ekdp-mode="page"]>.ekdp-main-native,.ekdp-main-split[data-ekdp-mode="page"]>.ekdp-main-splitter{display:none!important}
    .ekdp-main-split[data-ekdp-mode="page"]>.ekdp-main-pane{flex:1 1 auto;width:100%;padding-top:44px;box-sizing:border-box;-webkit-app-region:no-drag}
    .ekdp-main-split[data-ekdp-mode="split"]>.ekdp-main-pane{padding-top:44px;box-sizing:border-box;-webkit-app-region:no-drag}
    header.chat-header~.chat-layout .ekdp-main-split>.ekdp-main-pane,header.chat-header~.ekdp-main-split>.ekdp-main-pane{padding-top:0}
    .ekdp-main-native{display:flex;flex:1 1 auto;flex-direction:column;min-width:0;min-height:0}
    .ekdp-main-pane{display:flex;flex:0 0 auto;flex-direction:column;min-width:0;min-height:0;background:var(--color-bg,light-dark(#fff,#121212))}
    .ekdp-main-splitter{flex:0 0 5px;cursor:col-resize;background:var(--color-line,#8884);opacity:.55;touch-action:none}
    .ekdp-main-splitter:hover,.ekdp-main-splitter:focus-visible,.ekdp-main-splitter.dragging{opacity:1;outline:none;background:var(--blue,#5b8def)}
    #ekdp-floating-layer,.ekdp-floating-layer{--ekdp-z-ambient:9010;--ekdp-z-shortcut:9060;--ekdp-z-banner:9150;--ekdp-z-widget:9300;--ekdp-z-popover:9420;--ekdp-z-modal:9550;position:fixed;inset:0;pointer-events:none;z-index:9000}
    .ekdp-slot-floating{pointer-events:auto;z-index:var(--ekdp-z-banner,9150)}
    .ekdp-slot-floating[data-ekdp-layer="ambient"]{pointer-events:none;z-index:var(--ekdp-z-ambient,9010)}
    .ekdp-slot-floating[data-ekdp-layer="shortcut"]{z-index:var(--ekdp-z-shortcut,9060)}
    .ekdp-slot-floating[data-ekdp-layer="banner"]{z-index:var(--ekdp-z-banner,9150)}
    .ekdp-slot-floating[data-ekdp-layer="widget"],.ekdp-slot-floating[data-ekdp-plugin="kimicode-plus.pet"]{z-index:var(--ekdp-z-widget,9300)}
    .ekdp-slot-floating[data-ekdp-layer="popover"]{z-index:var(--ekdp-z-popover,9420)}
    .ekdp-slot-floating[data-ekdp-layer="modal"]{z-index:var(--ekdp-z-modal,9550)}
    html:is([data-ekdp-main-page="1"],[data-ekdp-dialog-open="1"]) :is(.ekdp-slot-floating[data-ekdp-layer="shortcut"],[data-ekdp-chat-only="1"]){opacity:0!important;visibility:hidden!important;pointer-events:none!important}
    .ekdp-slot-composer-toolbar{display:inline-flex;flex-direction:row;align-items:center;gap:4px}
    .ekdp-slot-provider-form{display:block;width:100%;min-width:0;box-sizing:border-box}
    .ekdp-slot-account-menu{display:block;width:100%;min-width:0;box-sizing:border-box}
    .ekdp-slot-account-menu:empty{display:none}
    .ekdp-slot-settings-fallback{display:flex;flex-direction:column;gap:8px;padding:12px 16px;border:1px solid var(--color-line,rgba(128,128,128,.22));border-radius:12px;background:var(--color-surface,transparent)}
    .ekd-settings-mount{display:block;width:100%;min-width:0;min-height:0;flex:1 1 auto;max-height:100%;box-sizing:border-box;overflow-y:auto;overscroll-behavior:contain;scrollbar-width:thin;scrollbar-color:color-mix(in srgb,var(--color-text-faint,#888) 38%,transparent) transparent}
    .ekd-settings-mount::-webkit-scrollbar{width:6px;height:6px}
    .ekd-settings-mount::-webkit-scrollbar-track{background:transparent}
    .ekd-settings-mount::-webkit-scrollbar-thumb{background:color-mix(in srgb,var(--color-text-faint,#888) 34%,transparent);border-radius:9999px}
    .ekd-settings-mount::-webkit-scrollbar-thumb:hover{background:color-mix(in srgb,var(--color-text-faint,#888) 52%,transparent)}
    .ekd-settings-mount::-webkit-scrollbar-corner{background:transparent}
    .ekd-official-section{display:block;width:100%;min-width:0;box-sizing:border-box;padding:var(--space-4,16px) 0}
    .panel>.ekd-official-section:first-child,.plugins-panel>.ekd-official-section[data-ekd-official-section="plugins"]{padding-top:0}
    .plugins-panel[data-ekd-plugins-segmented="true"]:not(.ekd-plugins-active)>[data-ekd-official-section="plugins"]{display:none!important}
    .plugins-panel.ekd-plugins-active>:not(.pp-panel-title):not(.pp-toolbar):not([data-ekd-official-section="plugins"]){display:none!important}
    .plugins-panel.ekd-plugins-active .pp-tools{visibility:hidden;pointer-events:none}
    .ui-seg[data-ekd-plugins-active="true"] .ui-seg__item:not([data-ekd-plugins-tab]){background:transparent!important;box-shadow:none!important;color:var(--color-text-muted,var(--color-text-faint,inherit))!important}
    .ui-seg[data-ekd-plugins-active="true"] .ui-seg__indicator{opacity:0!important;pointer-events:none}
    .ekd-native-entry{position:relative}
    .ekd-session-picker{width:min(520px,calc(100vw - 40px));max-height:min(680px,calc(100vh - 60px));padding:0;border:1px solid var(--color-line,#8884);border-radius:8px;background:var(--color-surface-raised,var(--color-surface,var(--color-bg,light-dark(#fff,#121212))));color:var(--color-text,light-dark(#1a1c20,#eee));font:13px/1.5 var(--font-ui,system-ui);box-shadow:0 16px 50px rgba(0,0,0,.24)}
    .ekd-session-picker::backdrop{background:rgba(0,0,0,.36)}
    .ekd-picker-head{display:flex;gap:16px;padding:18px 18px 12px;border-bottom:1px solid var(--color-line,#8883)}
    .ekd-picker-head strong{font-size:15px}.ekd-picker-head p{margin:4px 0 0;color:var(--color-text-secondary,#aaa);font-size:12px}
    .ekd-picker-close{margin-left:auto;width:26px;height:26px;border:0;border-radius:6px;background:transparent;color:inherit;font-size:20px;cursor:pointer}
    .ekd-picker-close:hover{background:var(--color-hover,#8882)}
    .ekd-picker-search{display:flex;align-items:center;gap:10px;margin:12px 18px;padding:0 10px;border:1px solid var(--color-line,#8884);border-radius:6px;color:var(--color-text-secondary,#aaa);font-size:12px}
    .ekd-picker-search input{flex:1;min-width:0;height:32px;border:0;outline:0;background:transparent;color:inherit;font:inherit}
    .ekd-picker-list{max-height:380px;overflow:auto;padding:0 10px}
    .ekd-picker-list button{display:block;width:100%;padding:10px;border:0;border-radius:6px;background:transparent;color:inherit;text-align:left;cursor:pointer}
    .ekd-picker-list button:hover,.ekd-picker-list button:focus-visible{background:var(--color-hover,#8882)}
    .ekd-picker-list strong,.ekd-picker-list small{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .ekd-picker-list small{margin-top:2px;color:var(--color-text-secondary,#aaa);font-size:11px}
    .ekd-picker-foot,.ekd-picker-empty{margin:10px 18px 16px;color:var(--color-text-secondary,#aaa);font-size:11px}
    [data-ekd-update-pill].upd-pill{display:inline-flex;align-items:center;gap:4px;flex:none;height:24px;padding:0 9px;border:0;border-radius:9999px;font:500 11.5px/1 var(--font-ui,system-ui);white-space:nowrap;cursor:pointer;background:var(--color-warning,#d9822b);color:var(--color-text-on-accent,#fff);transition:filter 120ms ease;-webkit-app-region:no-drag}
    [data-ekd-update-pill].upd-pill:hover{filter:brightness(1.08)}
    [data-ekd-update-pill].upd-pill:focus-visible{outline:none;box-shadow:var(--p-focus-ring,0 0 0 2px color-mix(in srgb,var(--color-accent,#5b8def) 55%,transparent))}
    [data-ekd-update-pill].upd-pill[data-state="downloading"],[data-ekd-update-pill].upd-pill[data-state="verifying"],[data-ekd-update-pill].upd-pill[data-state="restarting"]{background:var(--color-accent,#5b8def);color:var(--color-text-on-accent,#fff)}
    [data-ekd-update-pill].upd-pill[data-state="rolled_back"]{background:var(--color-danger,#c64b52);color:var(--color-text-on-accent,#fff)}
    [data-ekd-update-pill].upd-pill[data-state="feature"]{background:color-mix(in srgb,var(--color-accent,#2563eb) 14%,transparent);color:var(--color-accent,#2563eb)}
    [data-ekd-update-pill].upd-pill .upd-pill-icon-wrap{display:inline-flex;flex:none;align-items:center;justify-content:center}
    [data-ekd-update-pill].upd-pill .upd-pill-icon{flex:none;color:currentColor}
    [data-ekd-update-pill].upd-pill .upd-pill-text{font-variant-numeric:tabular-nums}
    .custom-titlebar-safe>[data-ekd-update-pill].upd-pill{margin-left:auto;margin-right:8px}
    .side.macos-desktop.history-nav .ch-tail:has(>[data-ekd-update-pill]){max-width:100%}
    .side.macos-desktop .ch-tail [data-ekd-update-pill].upd-pill{width:24px;height:24px;padding:0;justify-content:center;gap:0}
    .side.macos-desktop .ch-tail [data-ekd-update-pill].upd-pill .upd-pill-text{display:none}
    @container sidebar-header (max-width: 210px){.ch-tail [data-ekd-update-pill].upd-pill{width:24px;height:24px;padding:0;justify-content:center;gap:0}.ch-tail [data-ekd-update-pill].upd-pill .upd-pill-text{display:none}}
    @container (max-width: 520px){header.chat-header>[data-ekd-update-pill].upd-pill{width:24px;height:24px;padding:0;justify-content:center;gap:0}header.chat-header>[data-ekd-update-pill].upd-pill .upd-pill-text{display:none}}
    .ekd-upd-pop{position:fixed;z-index:var(--ekdp-z-widget,9300);box-sizing:border-box;max-height:calc(100vh - 24px);overflow-y:auto;padding:16px;border:1px solid var(--color-line,rgba(128,128,128,.24));border-radius:14px;background:var(--color-surface-raised,var(--color-surface,var(--color-bg,light-dark(#fff,#222))));color:var(--color-text,light-dark(#1a1c20,#eee));font:12.5px/1.5 var(--font-ui,system-ui);box-shadow:0 16px 44px light-dark(rgba(15,23,42,.14),rgba(0,0,0,.42))}
    .ekd-upd-head{display:flex;align-items:flex-start;gap:10px}
    .ekd-feature-error{top:48px;left:50%;transform:translateX(-50%);max-width:min(420px,calc(100vw - 32px));width:max-content;padding:10px 12px;align-items:center;z-index:var(--ekdp-z-toast,11000)}
    .ekd-upd-heading{display:flex;flex:1;min-width:0;flex-direction:column;gap:2px}
    .ekd-upd-title{font-size:13.5px;font-weight:600;color:var(--color-text,light-dark(#1a1c20,#eee))}
    .ekd-upd-meta{font-size:11.5px;color:var(--color-text-faint,light-dark(#6b7280,#8e8e93))}
    .ekd-upd-close{flex:none;width:24px;height:24px;padding:0;border:0;border-radius:6px;background:transparent;color:var(--color-text-muted,var(--color-text-secondary,light-dark(#5c6370,#aaa)));font:16px/1 var(--font-ui,system-ui);cursor:pointer}
    .ekd-upd-close:hover{background:var(--color-hover,rgba(128,128,128,.16));color:var(--color-text,light-dark(#1a1c20,#eee))}
    .ekd-upd-body{display:flex;flex-direction:column;gap:10px;margin-top:10px}
    .ekd-upd-message{margin:0;font-size:12px;color:var(--color-text-muted,var(--color-text-secondary,light-dark(#5c6370,#aaa)));word-break:break-word}
    .ekd-upd-message.is-error{color:var(--color-danger,#c64b52)}
    .ekd-upd-bar{height:4px;border-radius:9999px;background:color-mix(in srgb,var(--color-text-faint,#888) 22%,transparent);overflow:hidden}
    .ekd-upd-bar>span{display:block;height:100%;border-radius:9999px;background:var(--color-accent,#5b8def);transition:width 200ms ease}
    .ekd-upd-notes{margin:0;padding-top:10px;border-top:1px solid var(--color-line,rgba(128,128,128,.24))}
    .ekd-upd-notes-title{margin:0 0 6px;font-size:11.5px;font-weight:500;color:var(--color-text-faint,light-dark(#6b7280,#8e8e93))}
    .ekd-upd-notes-body{margin:0;max-height:min(280px,38vh);overflow-y:auto;font:12px/1.6 var(--font-ui,system-ui);color:var(--color-text,light-dark(#1a1c20,#eee));scrollbar-width:thin;scrollbar-color:color-mix(in srgb,var(--color-text-faint,#888) 38%,transparent) transparent}
    .ekd-upd-notes-body::-webkit-scrollbar{width:6px}
    .ekd-upd-notes-body::-webkit-scrollbar-track{background:transparent}
    .ekd-upd-notes-body::-webkit-scrollbar-thumb{background:color-mix(in srgb,var(--color-text-faint,#888) 34%,transparent);border-radius:9999px}
    .ekd-feature-list{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin-top:2px}
    .ekd-feature-item{height:24px;padding:0 8px;border:1px solid var(--color-line,rgba(128,128,128,.28));border-radius:6px;background:transparent;color:var(--color-text,light-dark(#1a1c20,#eee));font:500 11.5px/1 var(--font-ui,system-ui);cursor:pointer}
    .ekd-feature-item:hover{background:var(--color-hover,rgba(128,128,128,.12))}
    .ekd-feature-item:focus-visible,.ekd-upd-close:focus-visible{outline:none;box-shadow:0 0 0 2px color-mix(in srgb,var(--color-accent,#2563eb) 55%,transparent)}
    .ekd-upd-list{margin:0;padding-left:16px;display:flex;flex-direction:column;gap:4px}
    .ekd-upd-list li{margin:0}
    .ekd-upd-h{margin:8px 0 4px;font-size:12px;font-weight:600;color:var(--color-text,light-dark(#1a1c20,#eee))}
    .ekd-upd-h:first-child{margin-top:0}
    .ekd-upd-p{margin:0 0 6px}
    .ekd-upd-p:last-child{margin-bottom:0}
    .ekd-upd-foot{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-top:14px;padding-top:12px;border-top:1px solid var(--color-line,rgba(128,128,128,.2))}
    .ekd-upd-links{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
    .ekd-upd-actions{display:flex;flex-wrap:wrap;align-items:center;justify-content:flex-end;gap:8px;max-width:100%;margin-left:auto}
    .ekd-upd-secondary{height:30px;padding:0 10px;border:1px solid var(--color-line,rgba(128,128,128,.28));border-radius:8px;background:transparent;color:var(--color-text,light-dark(#1a1c20,#eee));font:500 12px/1 var(--font-ui,system-ui);cursor:pointer;white-space:nowrap}
    .ekd-upd-secondary:hover{background:var(--color-hover,rgba(128,128,128,.12))}
    .ekd-upd-primary{height:30px;padding:0 12px;border:0;border-radius:8px;background:var(--color-accent,#2563eb);color:var(--color-text-on-accent,#fff);font:500 12px/1 var(--font-ui,system-ui);cursor:pointer;white-space:nowrap}
    .ekd-upd-primary:hover{filter:brightness(1.08)}
    .ekd-upd-primary:disabled{opacity:.6;cursor:default}
    .ekd-upd-link{padding:0;border:0;background:transparent;color:var(--color-text-muted,var(--color-text-secondary,light-dark(#5c6370,#aaa)));font:11.5px/1.4 var(--font-ui,system-ui);cursor:pointer}
    .ekd-upd-link:hover{color:var(--color-text,light-dark(#1a1c20,#eee));text-decoration:underline}
    .ekd-upd-plugin-box{display:flex;flex-direction:column;gap:6px;padding-top:10px;border-top:1px solid var(--color-line,rgba(128,128,128,.24))}
    .ekd-upd-plugin-box:first-child{padding-top:0;border-top:0}
    .ekd-upd-plugin-list{display:flex;flex-direction:column;gap:6px;max-height:200px;overflow-y:auto}
    .ekd-upd-plugin-row{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 8px;border:1px solid var(--color-line,rgba(128,128,128,.2));border-radius:8px;background:var(--color-hover,rgba(128,128,128,.06))}
    .ekd-upd-plugin-permissions{font-size:11px;overflow-wrap:anywhere}
    .ekd-upd-plugin-risk{display:flex;align-items:flex-start;gap:6px;font-size:11.5px}
    .ekd-upd-plugin-copy{display:flex;flex-direction:column;gap:1px;min-width:0;flex:1 1 auto}
    .ekd-upd-plugin-name{font-size:12px;font-weight:600;color:var(--color-text,light-dark(#1a1c20,#eee));overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .ekd-upd-plugin-ver{font-size:11px;color:var(--color-text-faint,light-dark(#6b7280,#8e8e93));font-variant-numeric:tabular-nums}
    .ekd-upd-plugin-tag{flex:none;font-size:10.5px;font-weight:500;padding:2px 6px;border-radius:999px;background:color-mix(in srgb,var(--color-accent,#2563eb) 14%,transparent);color:var(--color-accent,#2563eb);white-space:nowrap}
    .ekd-upd-plugin-tag.is-blocked{background:color-mix(in srgb,var(--color-warning,#b4761f) 15%,transparent);color:var(--color-warning,#b4761f)}
    [data-ekdp-keepalive-collapsed="true"]{display:none!important}
    .wb-keepalive-probe{margin:6px 0;padding:4px 10px;border:1px solid var(--color-line,light-dark(#0002,#fff2));border-radius:8px;color:var(--color-text-muted,var(--color-text-secondary,light-dark(#5c6370,#aaa)));font-size:12px}
    .wb-keepalive-probe>summary{cursor:pointer;display:flex;align-items:center;gap:6px;user-select:none;list-style:none}
    .wb-keepalive-probe>summary::-webkit-details-marker{display:none}
    @media(prefers-reduced-motion:reduce){.ekd-session-picker{scroll-behavior:auto}}
  `;

const STREAMING_CHAT_SELECTOR = '.chat-messages, .msg-list, .message-list, .a-msg, .u-turn';
const THINKING_NODE_SELECTOR = '.think, [data-ekdp-thinking]';
const HOST_STRUCTURE_SELECTOR = '.composer, .composer-card, .settings-dialog, .settings-region, [role="dialog"], .user-menu, .side, .side-footer, .pt-shell, .chat-header, .ch-tail, .custom-titlebar-safe, [data-ekd-official-section], .ekd-settings-mount';

function nodeToElement(node) {
  if (!node) return null;
  if ((node).nodeType === 1 || typeof (node).closest === 'function') {
    return node;
  }
  return (node).parentElement ?? null;
}

function elementContainsMatch(el, selector) {
  if (!el) return false;
  if (typeof el.matches === 'function' && el.matches(selector)) return true;
  if (typeof el.querySelector === 'function' && el.querySelector(selector)) return true;
  return false;
}

function classifyBodyMutations(records) {
  if (!Array.isArray(records) || records.length === 0) return 'full';
  if (records.every(record => record?.type === 'attributes')) {
    const meaningful = records.some(record => (record?.attributeName || '') !== 'class' && (record?.attributeName || '') !== 'style');
    if (!meaningful) return 'ignore';
  }
  let sawThinking = false;
  for (const record of records) {
    if (!record) return 'full';
    const targetEl = nodeToElement(record.target);
    if (!targetEl || typeof targetEl.closest !== 'function') return 'full';
    if (!targetEl.closest(STREAMING_CHAT_SELECTOR)) return 'full';
    const changedNodes = [];
    if (record.addedNodes) {
      for (const node of Array.from(record.addedNodes)) changedNodes.push(node);
    }
    if (record.removedNodes) {
      for (const node of Array.from(record.removedNodes)) changedNodes.push(node);
    }
    for (const node of changedNodes) {
      const el = nodeToElement(node);
      if (!el) continue;
      if (elementContainsMatch(el, HOST_STRUCTURE_SELECTOR)) return 'full';
      if (elementContainsMatch(el, THINKING_NODE_SELECTOR) || Boolean(el.closest?.(THINKING_NODE_SELECTOR))) {
        sawThinking = true;
      }
    }
    if (Boolean(targetEl.closest(THINKING_NODE_SELECTOR))) {
      sawThinking = true;
    }
  }
  return sawThinking ? 'thinking' : 'ignore';
}

function createFocusSyncGate(cooldownMs = 15000, now = () => Date.now()) {
  let lastSyncedAt = 0;
  return {
    markSynced() {
      lastSyncedAt = now();
    },
    shouldSync() {
      const current = now();
      if (lastSyncedAt > 0 && current - lastSyncedAt < cooldownMs) return false;
      return true;
    },
  };
}

function composerStyleProbe(
  composer,
  readComputedStyle = el => getComputedStyle(el),
) {
  const entry = { id: 'dom.composer_style', group: 'dom', label: '同屏输入框原生主题' };
  if (!composer) return { ...entry, status: 'untested', reason: '等待官方聊天输入框' };
  const radius = readComputedStyle(composer).getPropertyValue('--radius-composer').trim();
  return radius
    ? { ...entry, status: 'available', detail: `--radius-composer: ${radius}` }
    : { ...entry, status: 'disabled', reason: '缺少 --radius-composer，已启用同屏输入框内置样式' };
}

function syncSessionHeader(
  state,
  doc = document,
  ResizeObserverCtor = typeof ResizeObserver === 'function' ? ResizeObserver : undefined,
) {
  const host = state.sessionHostElement;
  if (!host) return;
  const header = doc.querySelector('header.chat-header');
  if (header === state.sessionHeader) return;
  state.sessionHeaderObserver?.disconnect();
  state.sessionHeaderObserver = null;
  state.sessionHeader = header;
  const measure = () => host.style.setProperty('--ekd-header-h', `${header?.getBoundingClientRect().height || 0}px`);
  measure();
  if (header && typeof ResizeObserverCtor === 'function') {
    state.sessionHeaderObserver = new ResizeObserverCtor(measure);
    state.sessionHeaderObserver.observe(header);
  }
}

function placeOfficialSection(
  state,
  panel,
  key,
  surface,
  placement,
  mountFn,
  makeHostFn,
  doc = document,
) {
  let entry = state.officialSections.get(key);
  for (const extra of doc.querySelectorAll(`[data-ekd-official-section="${key}"]`)) {
    if (!entry || extra !== entry.hostEl) extra.remove();
  }
  if (!entry) {
    const hostEl = markSelfManaged(doc.createElement('div'));
    hostEl.className = 'ekd-official-section';
    hostEl.dataset.ekdOfficialSection = key;
    const handle = mountFn(hostEl, surface, makeHostFn(() => {}));
    entry = { key, surface, hostEl, handle };
    state.officialSections.set(key, entry);
  }
  const { hostEl } = entry;
  if (placement.kind === 'prepend') {
    if (hostEl.parentElement !== panel || panel.firstElementChild !== hostEl) {
      panel.insertBefore(hostEl, panel.firstChild);
    }
    return entry;
  }
  if (placement.kind === 'after' && placement.anchor && placement.anchor.parentElement && panel.contains(placement.anchor)) {
    const container = placement.anchor.parentElement;
    if (hostEl.parentElement !== container || placement.anchor.nextElementSibling !== hostEl) {
      placement.anchor.after(hostEl);
    }
    return entry;
  }
  if (hostEl.parentElement !== panel || panel.lastElementChild !== hostEl) {
    panel.append(hostEl);
  }
  return entry;
}

function acquireSidebarCollapse(
  state,
  module,
  doc = document,
) {
  if (!state.sidebarRefs) {
    const collapse = module.findSidebarToggleButton(doc, 'collapse');
    state.sidebarCollapsed = collapse ? (collapse.click(), true) : null;
  }
  state.sidebarRefs += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    state.sidebarRefs = Math.max(0, state.sidebarRefs - 1);
    if (state.sidebarRefs > 0) return;
    const shouldExpand = state.sidebarCollapsed === true;
    state.sidebarCollapsed = null;
    if (shouldExpand) module.findSidebarToggleButton(doc, 'expand')?.click();
  };
}

function hasActiveProviderFormPlugin(
  state,
  surface = 'host',
  pluginId,
) {
  if (state.safeMode) return false;
  const items = Array.isArray(state.pluginList) ? state.pluginList : [];
  return items.some(item => (
    Boolean(item?.enabled)
    && (!item.state || item.state === 'ENABLED')
    && !state.faultBreaker?.isTripped?.(item.id)
    && (surface !== 'plugin' || item.id === pluginId)
    && Array.isArray(item.capabilities)
    && item.capabilities.includes('ui:provider-form')
  ));
}

function syncProviderEnhanceBridge(
  state,
  surface = 'host',
  pluginId,
) {
  const contractDisabled = state.contracts?.byId?.['dom.settings_providers']?.status === 'disabled';
  const shouldEnable = !state.removed
    && surface === 'host'
    && !contractDisabled
    && hasActiveProviderFormPlugin(state, surface, pluginId);
  if (shouldEnable) {
    state.providerEnhance?.setEnabled?.(true);
  } else {
    state.providerEnhance?.setEnabled?.(false);
    state.providerEnhance?.clearDecorations?.();
  }
  return shouldEnable;
}

function findProviderFormAnchorFallback(doc = document) {
  const isHidden = (el) => {
    const html = el;
    if (html.hidden || el.hasAttribute('hidden') || html.style?.display === 'none') return true;
    const styleAttr = el.getAttribute('style') || '';
    return /(?:^|;)\s*display\s*:\s*none\b/i.test(styleAttr);
  };
  const forms = Array.from(doc.querySelectorAll('.pf')).filter(node => !isHidden(node));
  const editForm = forms.find(node => !node.closest?.('.ap') && Boolean(node.querySelector?.('.pmt, .pf-back, .pf-nav, .pf-head-sticky')))
    ?? forms[0]
    ?? null;
  if (editForm) return editForm;
  return Array.from(doc.querySelectorAll('.ap')).find(node => !isHidden(node)) ?? null;
}

function resolveHostSettingsSlotTarget(
  state,
  module,
  section,
  evaluation,
  doc = document,
) {
  const probeMap = {
    account: 'dom.settings_account',
    'agent-permissions': 'dom.settings_agent',
    'agent-subagent': 'dom.settings_agent',
    lab: 'dom.settings_lab',
    plugins: 'dom.settings_plugins',
  };
  const probeId = probeMap[section];
  const probeDisabled = probeId && (evaluation ?? state.contracts)?.byId[probeId]?.status === 'disabled';
  if (probeDisabled) {
    const fallbackHost = state.settingsHost?.shadowRoot?.querySelector('[data-ekd-settings-slot-fallback]')
      ?? doc.querySelector('[data-ekd-ext-host="settings"]')?.shadowRoot?.querySelector('[data-ekd-settings-slot-fallback]')
      ?? doc.querySelector('[data-ekd-settings-slot-fallback]');
    return fallbackHost ? { container: fallbackHost, anchor: null, fallback: true } : null;
  }
  if (section === 'cache') {
    const cacheTarget = state.settingsHost?.shadowRoot?.querySelector?.('[data-ekd-settings-slot-target="cache"], [data-ekd-settings-root="cache"], [data-ekd-section="cache"]')
      || doc.querySelector('[data-ekd-settings-slot-target="cache"], [data-ekd-settings-root="cache"], [data-ekd-section="cache"]')
      || (state.settingsActiveTab === 'cache' ? (state.settingsHost || state.settingsBody) : null);
    if (cacheTarget) {
      return { container: cacheTarget, anchor: null, fallback: false };
    }
  }
  const target = module.resolveSettingsSlotTarget?.(doc, section);
  return target?.fallback ? null : target ?? null;
}

function isNativeHud(options) {
  return options.surface === 'plugin' && options.hud === true;
}

function shouldWatchActiveSession(
  state,
) {
  if (state.removed) return false;
  if (state.safeMode) return false;
  if (state.features?.multiSession === true || Boolean(state.sessionHandle)) return true;
  return Boolean(
    state.plugins
    || (state.pluginReleases && state.pluginReleases.size > 0)
    || (state.pluginActivating && state.pluginActivating.size > 0),
  );
}



const KEEPALIVE_TURN_ATTR = 'data-ekdp-keepalive-turn';
const KEEPALIVE_COLLAPSED_ATTR = 'data-ekdp-keepalive-collapsed';
const KEEPALIVE_TOGGLE_ATTR = 'data-ekdp-keepalive-toggle';
const KEEPALIVE_LIST_CONTAINERS = '.chat-messages, .msg-list, .message-list';

function normalizeId(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function shouldCollapseKeepAliveOrigin(origin) {
  return origin?.kind === 'keepalive_probe' && !origin.anomalous;
}

const turnOriginLookupCache = new WeakMap();

function buildTurnOriginLookup(
  view,
) {
  if (view && typeof view === 'object') {
    const cached = turnOriginLookupCache.get(view);
    if (cached) return cached;
  }
  const turnOrigins = new Map();
  const messageToTurnId = new Map();
  const messageOrigins = new Map();
  for (const turn of view?.turns ?? []) {
    const turnId = normalizeId(turn?.turn_id);
    if (turnId && turn?.origin) {
      turnOrigins.set(turnId, turn.origin);
    }
  }
  for (const message of view?.messages ?? []) {
    const msgId = normalizeId(message?.id);
    const turnId = normalizeId(message?.turnId);
    if (msgId && turnId) {
      messageToTurnId.set(msgId, turnId);
    }
    if (turnId && message?.origin && !turnOrigins.has(turnId)) {
      turnOrigins.set(turnId, message.origin);
    }
    if (msgId && message?.origin) {
      messageOrigins.set(msgId, message.origin);
    }
  }
  const result = { turnOrigins, messageToTurnId, messageOrigins };
  if (view && typeof view === 'object') {
    turnOriginLookupCache.set(view, result);
  }
  return result;
}

function hasAnyKeepAliveProbeOrigin(lookup) {
  for (const origin of lookup.turnOrigins.values()) {
    if (origin?.kind === 'keepalive_probe') return true;
  }
  for (const origin of lookup.messageOrigins.values()) {
    if (origin?.kind === 'keepalive_probe') return true;
  }
  return false;
}

function lookupTurnIdByMessageId(
  msgId,
  lookup,
  sessionsStore,
) {
  if (!msgId) return null;
  const fromView = lookup.messageToTurnId.get(msgId);
  if (fromView) return fromView;
  if (lookup.turnOrigins.has(msgId) || lookup.messageOrigins.has(msgId)) return msgId;
  if (sessionsStore) {
    if (typeof sessionsStore.getTurnIdByMessageId === 'function') {
      const resolved = normalizeId(sessionsStore.getTurnIdByMessageId(msgId));
      if (resolved) return resolved;
    }
    const mapOrRecord = sessionsStore.messageTurnIds;
    if (mapOrRecord instanceof Map) {
      const resolved = normalizeId(mapOrRecord.get(msgId));
      if (resolved) return resolved;
    } else if (mapOrRecord && typeof mapOrRecord === 'object') {
      const resolved = normalizeId(mapOrRecord[msgId]);
      if (resolved) return resolved;
    }
  }
  return null;
}

function readVerifiedIdFromProps(
  props,
  lookup,
  sessionsStore,
) {
  if (!props || typeof props !== 'object') return null;
  const directTurn = normalizeId(props['data-turn-id'])
    || normalizeId(props.turnId)
    || normalizeId(props.turn_id)
    || normalizeId(props.turn?.turn_id)
    || normalizeId(props.turn?.turnId)
    || normalizeId(props.turn?.id)
    || normalizeId(props.message?.turnId)
    || normalizeId(props.message?.turn_id)
    || normalizeId(props.item?.turnId)
    || normalizeId(props.item?.turn_id);
  if (directTurn) return directTurn;
  const msgId = normalizeId(props['data-message-id'])
    || normalizeId(props['data-message-key'])
    || normalizeId(props.messageId)
    || normalizeId(props.message_id)
    || normalizeId(props.messageKey)
    || normalizeId(props.message?.id)
    || normalizeId(props.item?.item_id)
    || normalizeId(props.item?.id);
  if (msgId) {
    return lookupTurnIdByMessageId(msgId, lookup, sessionsStore) ?? msgId;
  }
  return null;
}

const piniaElementTurnCache = new WeakMap();

function readPiniaStoreElementTurnId(element, sessionsStore) {
  if (!sessionsStore || typeof sessionsStore !== 'object') return null;
  if (typeof sessionsStore.getTurnIdForElement === 'function') {
    const id = normalizeId(sessionsStore.getTurnIdForElement(element));
    if (id) return id;
  }
  if (typeof sessionsStore.resolveElementTurnId === 'function') {
    const id = normalizeId(sessionsStore.resolveElementTurnId(element));
    if (id) return id;
  }
  if (sessionsStore.elementTurnIds && typeof sessionsStore.elementTurnIds.get === 'function') {
    const id = normalizeId(sessionsStore.elementTurnIds.get(element));
    if (id) return id;
  }
  const activeTurns = Array.isArray(sessionsStore.turns)
    ? sessionsStore.turns
    : Array.isArray(sessionsStore.activeSession?.turns)
      ? sessionsStore.activeSession.turns
      : null;
  const activeMessages = Array.isArray(sessionsStore.messages)
    ? sessionsStore.messages
    : Array.isArray(sessionsStore.activeSession?.messages)
      ? sessionsStore.activeSession.messages
      : null;
  let cached = piniaElementTurnCache.get(sessionsStore);
  if (!cached || cached.turnsRef !== activeTurns || cached.messagesRef !== activeMessages) {
    const map = new WeakMap();
    if (activeTurns) {
      for (const turn of activeTurns) {
        if (!turn || typeof turn !== 'object') continue;
        const turnId = normalizeId(turn.turn_id ?? turn.turnId ?? turn.id);
        if (turnId) {
          if (turn.el && typeof turn.el === 'object') map.set(turn.el, turnId);
          if (turn.element && typeof turn.element === 'object') map.set(turn.element, turnId);
        }
        if (Array.isArray(turn.items)) {
          for (const item of turn.items) {
            if (!item || typeof item !== 'object') continue;
            const itemTurnId = normalizeId(item.turn_id ?? item.turnId ?? turnId);
            if (!itemTurnId) continue;
            if (item.el && typeof item.el === 'object') map.set(item.el, itemTurnId);
            if (item.element && typeof item.element === 'object') map.set(item.element, itemTurnId);
          }
        }
      }
    }
    if (activeMessages) {
      for (const message of activeMessages) {
        if (!message || typeof message !== 'object') continue;
        const id = normalizeId(message.turnId ?? message.turn_id ?? message.id);
        if (!id) continue;
        if (message.el && typeof message.el === 'object') map.set(message.el, id);
        if (message.element && typeof message.element === 'object') map.set(message.element, id);
      }
    }
    cached = { turnsRef: activeTurns, messagesRef: activeMessages, map };
    piniaElementTurnCache.set(sessionsStore, cached);
  }
  return cached.map.get(element) ?? null;
}

function resolveHostMessageTurnId(
  element,
  lookup,
  sessionsStore,
) {
  const directTurnId = normalizeId(element.getAttribute?.('data-turn-id'));
  if (directTurnId) return directTurnId;

  const domMessageId = normalizeId(element.getAttribute?.('data-message-id'))
    || normalizeId(element.getAttribute?.('data-message-key'));
  if (domMessageId) {
    return lookupTurnIdByMessageId(domMessageId, lookup, sessionsStore) ?? domMessageId;
  }

  const ancestorTurn = typeof element.closest === 'function' ? element.closest('[data-turn-id]') : null;
  if (ancestorTurn && !ancestorTurn.matches?.(KEEPALIVE_LIST_CONTAINERS)) {
    const ancestorTurnId = normalizeId(ancestorTurn.getAttribute?.('data-turn-id'));
    if (ancestorTurnId) return ancestorTurnId;
  }

  const hostAny = element;
  const vnode = hostAny.__vnode ?? hostAny._vnode ?? null;
  const fromVnodeProps = readVerifiedIdFromProps(vnode?.props, lookup, sessionsStore);
  if (fromVnodeProps) return fromVnodeProps;

  const component = vnode?.component ?? hostAny.__vueParentComponent ?? null;
  if (component && (!component.subTree?.el || component.subTree.el === element || component.vnode?.el === element)) {
    const fromComponentProps = readVerifiedIdFromProps(component.props, lookup, sessionsStore);
    if (fromComponentProps) return fromComponentProps;
  }

  const vnodeKey = normalizeId(vnode?.key);
  if (vnodeKey && (lookup.turnOrigins.has(vnodeKey) || lookup.messageToTurnId.has(vnodeKey) || lookup.messageOrigins.has(vnodeKey))) {
    return lookup.messageToTurnId.get(vnodeKey) ?? vnodeKey;
  }

  return readPiniaStoreElementTurnId(element, sessionsStore);
}

function resolveTurnOriginForId(
  turnId,
  element,
  lookup,
) {
  const direct = lookup.turnOrigins.get(turnId);
  if (direct) return direct;
  const domMessageId = normalizeId(element.getAttribute?.('data-message-id'))
    || normalizeId(element.getAttribute?.('data-message-key'));
  if (domMessageId) {
    const mappedTurnId = lookup.messageToTurnId.get(domMessageId);
    if (mappedTurnId && lookup.turnOrigins.has(mappedTurnId)) {
      return lookup.turnOrigins.get(mappedTurnId);
    }
    if (lookup.messageOrigins.has(domMessageId)) {
      return lookup.messageOrigins.get(domMessageId);
    }
  }
  return lookup.messageOrigins.get(turnId) ?? null;
}

function restoreCollapsedElement(element) {
  element.removeAttribute(KEEPALIVE_COLLAPSED_ATTR);
  element.removeAttribute('aria-hidden');
  (element).hidden = false;
}

function applyCollapsedElement(element, collapsed) {
  if (collapsed) {
    element.setAttribute(KEEPALIVE_COLLAPSED_ATTR, 'true');
    element.setAttribute('aria-hidden', 'true');
    (element).hidden = true;
  } else {
    restoreCollapsedElement(element);
  }
}

function setDetailsOpenState(details, open) {
  const currentOpen = details.hasAttribute('open') || Boolean((details).open);
  if (currentOpen === open) return;
  if (open) {
    details.setAttribute('open', '');
    (details).open = true;
  } else {
    details.removeAttribute('open');
    (details).open = false;
  }
}

const keepAliveToggleNodes = new WeakMap();

function reconcileKeepAliveProbeDom(params) {
  const { doc, view, safeMode, sessionsStore, userExpandedTurns } = params;
  if (!doc || typeof doc.querySelectorAll !== 'function') return;

  if (safeMode || !view) {
    for (const toggle of Array.from(doc.querySelectorAll(`[${KEEPALIVE_TOGGLE_ATTR}]`))) {
      toggle.remove();
    }
    for (const collapsed of Array.from(doc.querySelectorAll(`[${KEEPALIVE_COLLAPSED_ATTR}]`))) {
      restoreCollapsedElement(collapsed);
    }
    return;
  }

  const lookup = buildTurnOriginLookup(view);
  if (!hasAnyKeepAliveProbeOrigin(lookup)) {
    for (const toggle of Array.from(doc.querySelectorAll(`[${KEEPALIVE_TOGGLE_ATTR}]`))) {
      toggle.remove();
    }
    for (const collapsed of Array.from(doc.querySelectorAll(`[${KEEPALIVE_COLLAPSED_ATTR}]`))) {
      restoreCollapsedElement(collapsed);
    }
    return;
  }
  const groups = new Map();
  const activeCollapsedNodes = new Set();

  for (const block of Array.from(doc.querySelectorAll('.u-turn, .a-msg'))) {
    if (block.closest?.('.ekd-session-host')) continue;
    const turnId = resolveHostMessageTurnId(block, lookup, sessionsStore);
    if (!turnId) continue;
    const origin = resolveTurnOriginForId(turnId, block, lookup);
    if (!origin || !shouldCollapseKeepAliveOrigin(origin)) {
      if (origin?.anomalous) userExpandedTurns?.delete(turnId);
      continue;
    }
    let group = groups.get(turnId);
    if (!group) {
      group = { origin, nodes: [] };
      groups.set(turnId, group);
    }
    group.nodes.push(block);
  }

  const existingToggles = new Map();
  for (const toggle of Array.from(doc.querySelectorAll(`[${KEEPALIVE_TOGGLE_ATTR}]`))) {
    const turnId = normalizeId(toggle.getAttribute(KEEPALIVE_TURN_ATTR));
    if (!turnId || !groups.has(turnId) || existingToggles.has(turnId)) {
      toggle.remove();
    } else {
      existingToggles.set(turnId, toggle);
    }
  }

  for (const [turnId, group] of groups) {
    const firstNode = group.nodes[0];
    const parent = firstNode?.parentElement;
    if (!firstNode || !parent || typeof doc.createElement !== 'function') continue;

    let details = existingToggles.get(turnId);
    if (!details) {
      details = markSelfManaged(doc.createElement('details'));
      details.className = 'wb-keepalive-probe';
      details.setAttribute(KEEPALIVE_TOGGLE_ATTR, 'true');
      details.setAttribute(KEEPALIVE_TURN_ATTR, turnId);
      const summary = markSelfManaged(doc.createElement('summary'));
      summary.setAttribute('aria-label', '保活探针（点击展开详情）');
      const label = markSelfManaged(doc.createElement('span'));
      label.textContent = '保活探针';
      summary.append(label);
      details.append(summary);

      const syncNodes = (expanded) => {
        for (const node of keepAliveToggleNodes.get(details) ?? []) {
          applyCollapsedElement(node, !expanded);
        }
      };

      details.addEventListener('toggle', () => {
        const nextOpen = details.hasAttribute('open') || Boolean((details).open);
        userExpandedTurns?.set(turnId, nextOpen);
        syncNodes(nextOpen);
      });
      summary.addEventListener('click', () => {
        if (typeof HTMLDetailsElement === 'undefined' || !(details instanceof HTMLDetailsElement)) {
          const nextOpen = !(details.hasAttribute('open') || Boolean((details).open));
          setDetailsOpenState(details, nextOpen);
          userExpandedTurns?.set(turnId, nextOpen);
          syncNodes(nextOpen);
        }
      });
    }

    keepAliveToggleNodes.set(details, group.nodes);
    if (firstNode.previousElementSibling !== details) {
      parent.insertBefore(details, firstNode);
    }

    const expanded = userExpandedTurns?.get(turnId) === true;
    setDetailsOpenState(details, expanded);
    for (const node of group.nodes) {
      activeCollapsedNodes.add(node);
      applyCollapsedElement(node, !expanded);
    }
  }

  for (const node of Array.from(doc.querySelectorAll(`[${KEEPALIVE_COLLAPSED_ATTR}]`))) {
    if (!activeCollapsedNodes.has(node)) {
      restoreCollapsedElement(node);
    }
  }
}







function createSlotEngine(deps) {
  const {
    options,
    bridge,
    module,
    moduleURL,
    state,
    freeze,
    installCtrl,
    mySeq,
    isStale,
    pendingUI,
    pluginHooks,
    domObserver,
  } = deps;
  const { transport, windowsLoopback, nativeStringify } = bridge;
  const nativeHud = isNativeHud(options);

  let publishedUI = null;
  let watchChain = Promise.resolve();
  let lastOverlayPayload = '';
  let lastEnsureAt = 0;
  let lastHadUserMenu = false;
  let ensureThrottleTimer = null;
  let thinkingCheckTimer = null;
  let observedSessionId = '';
  let observedSessionView = null;
  let sessionViewUnsubscribe = null;
  let probeObserverDispose = null;
  let probeReconcileHandle = null;
  let probeReconcileCancel = null;
  let hasMountedProbeDom = false;
  const userExpandedTurns = new Map();

  let nativeTabClick = null;
  let sidebarResetClick = null;
  let settingsTabClick = null;
  let settingsScroll = null;
  let onConfigSaved = null;
  let onAccountSwitched = null;
  let pluginRefresh = null;
  let refreshPluginUpdates = null;
  const syncSettingsFallback = () => {
    if (state.contracts && !state.removed) pluginHooks.syncPluginSettingsSlots(state.contracts);
  };
  if (options.surface === 'host') window.addEventListener('ekd:settings-slot-fallback-ready', syncSettingsFallback);

  const warnedContracts = new Set();
  function contractDegraded(area, error) {
    const detail = (error)?.message || String(error);
    const key = area + ': ' + detail;
    if (warnedContracts.has(key)) return;
    warnedContracts.add(key);
    console.warn(`[KimiCode+] ${area}契约探测失败，已停用对应增强入口；官方聊天区与输入不受影响。${detail}`);
  }
  function probe(area, run, fallback) {
    try {
      return run();
    } catch (error) {
      contractDegraded(area, error);
      return fallback;
    }
  }
  function piniaStore(name) {
    return probe('官方 Vue-Pinia 状态仓库', () => (document.querySelector('#app'))?.__vue_app__?.config?.globalProperties?.$pinia?._s?.get?.(name) || null, null);
  }
  const activeSession = () => {
    if (options.sourceSessionId) return options.sourceSessionId;
    return probe('官方会话状态', () => piniaStore('kimi.sessions')?.activeSessionId || '', '');
  };
  function listen(name, listener) {
    const handler = (event) => listener((event).detail);
    window.addEventListener(name, handler);
    return () => window.removeEventListener(name, handler);
  }
  function makeHost(close) {
    return module.createNativeHost(transport, {
      activeSession,
      onActiveSession: (listener) => listen('ekd:active-session', listener),
      onAddSession: (listener) => listen('ekd:add-session', listener),
      close,
      pickSession: (exclude) => options.popout ? transport.request('host.pickSession', { exclude }) : pickSession(exclude),
      localFilePath: typeof window.kimiDesktop?.getPathForFile === 'function' ? (file) => {
        try { return window.kimiDesktop.getPathForFile(file) || ''; }
        catch { return ''; }
      } : undefined,
    }, state.channel);
  }
  function mount(element, surface, host, extra = {}) {
    const handle = module.mountSurface(element, surface, {
      host,
      stylesheetURL: '',
      stylesheetText: options.cssSource,
      ...extra,
    });
    state.handles.add(handle);
    return handle;
  }
  function unmountHandle(handle) {
    if (!handle) return;
    handle.unmount();
    state.handles.delete(handle);
  }
  function contain(container, kind) {
    container.setAttribute('data-ekd-containment', kind);
    return () => container.removeAttribute('data-ekd-containment');
  }
  function panel() {
    return probe('官方右侧面板', () => {
      const shell = document.querySelector('.pt-shell');
      let found;
      const seen = new Set();
      function walk(node) {
        if (!node || seen.has(node) || found) return;
        seen.add(node);
        const component = node.component;
        if (component) {
          const candidate = component.props?.panel;
          if (candidate?.showPanel && candidate?.activateTab && candidate?.previewWidth && candidate?.panelTabs && (component.subTree?.el === shell || component.subTree?.el?.contains?.(shell))) found = candidate;
          walk(component.subTree);
        }
        if (Array.isArray(node.children)) node.children.forEach(walk);
      }
      walk((document.querySelector('#app'))?._vnode);
      return found;
    }, undefined);
  }
  function panelBody() {
    return document.querySelector('.pt-body');
  }
  function panelContract() {
    const shell = document.querySelector('.pt-shell');
    const root = (document.querySelector('#app'))?._vnode;
    const cached = state.panelContract;
    if (cached?.shell === shell && cached?.root === root && cached?.value) return cached.value;
    const value = shell ? panel() : undefined;
    state.panelContract = { shell, root, value };
    return value;
  }

  function acquireSidebarCollapseBound() {
    return acquireSidebarCollapse(state, module, document);
  }
  function syncSessionHeaderBound() {
    syncSessionHeader(state, document);
  }
  function closeSessions() {
    state.sessionHeaderObserver?.disconnect();
    state.sessionHeaderObserver = null;
    state.sessionHeader = null;
    unmountHandle(state.sessionHandle);
    state.sessionHandle = null;
    state.addBeside = undefined;
    state.sessionHostElement?.remove();
    state.sessionHostElement = null;
    state.sessionRelease?.();
    state.sessionRelease = null;
    state.sessionContainer = null;
    state.sessionSidebarRelease?.();
    state.sessionSidebarRelease = null;
  }
  async function mountSessions(extraIds) {
    if (!state.features.multiSession) throw new Error('请先在 KimiCode+ 设置中开启「会话并排」');
    const chat = document.querySelector('.chat');
    const composer = document.querySelector('.composer');
    const container = composer?.closest('.chat-main') || chat?.closest('.chat-main');
    if (!container || !composer) throw new Error('主聊天区契约未就绪');
    for (const handle of [...state.pluginMainAreas.values()]) handle.dispose();
    closeSessions();
    state.sessionSidebarRelease ??= acquireSidebarCollapseBound();
    state.sessionContainer = container;
    state.sessionRelease = contain(container, 'sessions');
    const element = markSelfManaged(document.createElement('div'));
    element.className = 'ekd-session-host';
    container.append(element);
    state.sessionHostElement = element;
    syncSessionHeaderBound();
    const host = makeHost(closeSessions);
    try {
      state.sessionHandle = mount(element, 'sessions', host, {
        initialExtraIds: extraIds, onNativeRestore: closeSessions,
        bindBeside: (add) => {
          if (state.sessionHostElement === element) state.addBeside = add;
        },
      });
    } catch (error) {
      closeSessions();
      throw error;
    }
  }

  // --- Official settings dialog & sections ---------------------------------
  function clearOfficialPluginsTab(resetActive = true) {
    if (state.officialPluginsSeg && state.officialPluginsSegClick) {
      state.officialPluginsSeg.removeEventListener('click', state.officialPluginsSegClick, true);
    }
    if (state.officialPluginsSeg) {
      state.officialPluginsSeg.removeAttribute('data-ekd-plugins-active');
    }
    if (state.officialPluginsPanel) {
      state.officialPluginsPanel.classList.remove('ekd-plugins-active');
      state.officialPluginsPanel.removeAttribute('data-ekd-plugins-segmented');
    }
    state.officialPluginsTabBtn?.remove();
    state.officialPluginsPanel = null;
    state.officialPluginsSeg = null;
    state.officialPluginsTabBtn = null;
    state.officialPluginsSegClick = null;
    if (resetActive) state.officialPluginsTabActive = false;
  }
  function applyOfficialPluginsTabState(panelEl, seg, btn) {
    const active = state.officialPluginsTabActive === true;
    if (panelEl) {
      const htmlPanel = panelEl;
      if (htmlPanel.dataset.ekdPluginsSegmented !== 'true') htmlPanel.dataset.ekdPluginsSegmented = 'true';
      if (panelEl.classList.contains('ekd-plugins-active') !== active) {
        panelEl.classList.toggle('ekd-plugins-active', active);
      }
    }
    if (seg) {
      const hasAttr = seg.getAttribute('data-ekd-plugins-active') === 'true';
      if (active && !hasAttr) seg.setAttribute('data-ekd-plugins-active', 'true');
      else if (!active && hasAttr) seg.removeAttribute('data-ekd-plugins-active');
    }
    if (btn) {
      if (btn.classList.contains('is-on') !== active) btn.classList.toggle('is-on', active);
      if (btn.getAttribute('aria-selected') !== String(active)) btn.setAttribute('aria-selected', String(active));
    }
  }
  function unmountOfficialSection(key) {
    const entry = state.officialSections.get(key);
    if (!entry) return;
    state.officialSections.delete(key);
    unmountHandle(entry.handle);
    entry.hostEl.remove();
  }
  function unmountAllOfficialSections() {
    clearOfficialPluginsTab(true);
    for (const key of [...state.officialSections.keys()]) unmountOfficialSection(key);
    for (const stale of document.querySelectorAll('[data-ekd-official-section], [data-ekd-plugins-tab]')) stale.remove();
  }
  function placeSection(
    panelEl,
    key,
    surface,
    placement,
  ) {
    return placeOfficialSection(state, panelEl, key, surface, placement, mount, makeHost, document);
  }
  function syncOfficialSettingsSections(evaluation) {
    if (!state.settingsDialog || state.settingsActiveTab || evaluation.byId['dom.settings_dialog']?.status === 'disabled') {
      unmountAllOfficialSections();
      return;
    }
    const desired = new Set();
    if (evaluation.byId['dom.settings_plugins']?.status !== 'disabled') {
      const pluginsPanel = module.findOfficialSettingsPanel(document, 'plugins');
      if (pluginsPanel) {
        const officialDetailOpen = Boolean(pluginsPanel.querySelector('.plugin-details')) || module.hasActiveSettingsSubpage(pluginsPanel);
        const seg = officialDetailOpen
          ? null
          : pluginsPanel.querySelector('.pp-toolbar [role="tablist"], .pp-toolbar .ui-seg');
        const officialBtn = seg
          ? seg.querySelector('button[role="tab"]:not([data-ekd-plugins-tab]), .ui-seg__item:not([data-ekd-plugins-tab])')
          : null;
        if (seg && officialBtn && state.officialPluginsTabPending) {
          state.officialPluginsTabActive = true;
          state.officialPluginsTabPending = false;
        }
        if (officialDetailOpen) {
          state.officialPluginsTabPending = false;
          clearOfficialPluginsTab(true);
          const existingPlugins = state.officialSections.get('plugins');
          if (existingPlugins && existingPlugins.hostEl.isConnected) {
            desired.add('plugins');
            existingPlugins.hostEl.hidden = true;
            existingPlugins.hostEl.setAttribute('aria-hidden', 'true');
          }
        } else if (seg && officialBtn) {
          if (state.officialPluginsSeg !== seg || !state.officialPluginsTabBtn?.isConnected) {
            clearOfficialPluginsTab(false);
            const btn = markSelfManaged(officialBtn.cloneNode(false));
            btn.classList.remove('is-on');
            btn.removeAttribute('disabled');
            btn.dataset.ekdPluginsTab = 'true';
            btn.setAttribute('role', 'tab');
            btn.setAttribute('aria-selected', String(state.officialPluginsTabActive));
            btn.textContent = 'KimiCode+';
            btn.addEventListener('click', event => {
              event.preventDefault();
              event.stopPropagation();
              const wasActive = state.officialPluginsTabActive === true;
              state.officialPluginsTabActive = true;
              applyOfficialPluginsTabState(pluginsPanel, seg, btn);
              const existingPlugins = state.officialSections.get('plugins');
              if (existingPlugins) {
                existingPlugins.hostEl.hidden = false;
                existingPlugins.hostEl.removeAttribute('aria-hidden');
              }
              if (wasActive) {
                try {
                  window.dispatchEvent(new CustomEvent('ekd:plugins-tab-reselect'));
                } catch {}
              }
              ensure(true);
            });
            seg.append(btn);
            const onSegClick = (event) => {
              const clicked = (event.target)?.closest?.('button[role="tab"], .ui-seg__item');
              if (!clicked || clicked.hasAttribute('data-ekd-plugins-tab')) return;
              if (state.officialPluginsTabActive) {
                state.officialPluginsTabActive = false;
                applyOfficialPluginsTabState(pluginsPanel, seg, btn);
                const existingPlugins = state.officialSections.get('plugins');
                if (existingPlugins) {
                  existingPlugins.hostEl.hidden = true;
                  existingPlugins.hostEl.setAttribute('aria-hidden', 'true');
                }
                setTimeout(() => ensure(true), 20);
              }
            };
            seg.addEventListener('click', onSegClick, true);
            state.officialPluginsPanel = pluginsPanel;
            state.officialPluginsSeg = seg;
            state.officialPluginsTabBtn = btn;
            state.officialPluginsSegClick = onSegClick;
          }
          applyOfficialPluginsTabState(pluginsPanel, seg, state.officialPluginsTabBtn);
          if (state.officialPluginsTabActive) {
            desired.add('plugins');
            const entry = placeSection(pluginsPanel, 'plugins', 'settings-plugins', { kind: 'append' });
            entry.hostEl.hidden = false;
            entry.hostEl.removeAttribute('aria-hidden');
          } else {
            const existingPlugins = state.officialSections.get('plugins');
            if (existingPlugins && pluginsPanel.contains(existingPlugins.hostEl) && existingPlugins.hostEl.isConnected) {
              desired.add('plugins');
              existingPlugins.hostEl.hidden = true;
              existingPlugins.hostEl.setAttribute('aria-hidden', 'true');
            }
          }
        } else {
          clearOfficialPluginsTab(true);
          state.officialPluginsTabPending = false;
          desired.add('plugins');
          const entry = placeSection(pluginsPanel, 'plugins', 'settings-plugins', { kind: 'append' });
          entry.hostEl.hidden = false;
          entry.hostEl.removeAttribute('aria-hidden');
        }
      } else {
        clearOfficialPluginsTab(true);
        const existingPlugins = state.officialSections.get('plugins');
        if (existingPlugins && existingPlugins.hostEl.isConnected) {
          desired.add('plugins');
          existingPlugins.hostEl.hidden = true;
          existingPlugins.hostEl.setAttribute('aria-hidden', 'true');
        }
      }
    } else {
      clearOfficialPluginsTab(true);
    }
    for (const key of [...state.officialSections.keys()]) {
      if (!desired.has(key)) unmountOfficialSection(key);
    }
    for (const stale of document.querySelectorAll('[data-ekd-official-section]')) {
      const key = (stale).dataset.ekdOfficialSection;
      const active = key ? state.officialSections.get(key) : null;
      if (!active || active.hostEl !== stale) stale.remove();
    }
  }

  async function refreshOfficialAuth() {
    if (state.officialAuthRefresh) return state.officialAuthRefresh;
    state.officialAuthRefresh = doRefreshOfficialAuth().finally(() => {
      state.officialAuthRefresh = null;
    });
    return state.officialAuthRefresh;
  }
  async function doRefreshOfficialAuth() {
    try {
      const pinia = (document.querySelector('#app'))?.__vue_app__?.config.globalProperties.$pinia?._s;
      const authStore = pinia?.get('kimi.auth');
      if (authStore) {
        if (typeof authStore.resetAuth === 'function') {
          authStore.resetAuth();
          await new Promise(resolve => setTimeout(resolve, 45));
        }
        if (typeof authStore.checkAuth === 'function') {
          await authStore.checkAuth();
        }
        if (typeof authStore.probeMembership === 'function') {
          await authStore.probeMembership();
        }
      }
      const configStore = pinia?.get('kimi.config');
      if (typeof configStore?.loadConfig === 'function') {
        await configStore.loadConfig();
      }
    } catch {}
  }

  // --- Settings tab injection & activation ---------------------------------
  function attachSettingsObserver(dialog) {
    state.settingsObserver?.();
    state.settingsObserver = null;
    if (!dialog || state.removed) return;
    state.settingsObserver = domObserver.observe({
      target: dialog,
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['style', 'hidden', 'aria-selected', 'class'],
    }, records => {
      const relevant = records.some(record => {
        const target = record.target;
        if (!(target instanceof Element)) return true;
        return !target.closest('[data-ekd-official-section], .ekd-settings-mount, [data-ekd-settings-tab], [data-ekd-plugins-tab]');
      });
      if (relevant) ensure();
    });
  }
  function hasCacheSettingsSlot() {
    if (!state.pluginSettingsSlots || state.pluginSettingsSlots.size === 0) return false;
    for (const entry of state.pluginSettingsSlots.values()) {
      if (!entry.disposed && entry.section === 'cache') return true;
    }
    return false;
  }
  function deactivateSettings() {
    const wasCache = state.settingsActiveTab === 'cache';
    state.settingsActiveTab = null;
    unmountHandle(state.settingsHandle);
    state.settingsHandle = null;
    state.settingsHost?.remove();
    state.settingsHost = null;
    state.settingsRelease?.();
    state.settingsRelease = null;
    for (const button of state.settingsTabs.values()) {
      button.classList.remove('on');
      button.setAttribute('aria-selected', 'false');
    }
    if (wasCache && state.contracts && !state.removed) {
      pluginHooks.syncPluginSettingsSlots(state.contracts);
    }
  }
  function detachSettings() {
    state.officialPluginsTabPending = false;
    if (state.settingsDialog) {
      state.settingsDialog.removeEventListener('click', extensions.onExtensionsLink, true);
      clearFeatureError();
      ++settingsNavigation;
      try { window.sessionStorage.removeItem(PENDING_PLUGIN_FOCUS_KEY); } catch {}
    }
    state.settingsObserver?.();
    state.settingsObserver = null;
    unmountAllOfficialSections();
    for (const button of state.settingsTabs.values()) button.remove();
    state.settingsTabs.clear();
    state.settingsDialog = null;
    state.settingsList = null;
    state.settingsBody = null;
  }
  function markSettingsActive() {
    for (const tab of state.settingsList?.querySelectorAll('button.tab[role="tab"]') || []) {
      const selected = typeof state.settingsActiveTab === 'string' && tab === state.settingsTabs.get(state.settingsActiveTab);
      if (tab.classList.contains('on') === selected && tab.getAttribute('aria-selected') === String(selected)) continue;
      tab.classList.toggle('on', selected);
      tab.setAttribute('aria-selected', String(selected));
    }
  }
  async function activateSettings(kind = 'kimicode-plus') {
    if (!state.settingsBody) return;
    const resolvedKind = kind === 'plugins-ekd' && state.settingsTabs.has(kind) ? kind
      : kind === 'cache' && hasCacheSettingsSlot() ? 'cache' : 'kimicode-plus';
    const alreadyActive = state.settingsActiveTab === resolvedKind
      && (resolvedKind === 'cache' ? Boolean(state.settingsHost?.isConnected) : Boolean(state.settingsHandle));
    if (alreadyActive) {
      if (resolvedKind === 'plugins-ekd') window.dispatchEvent(new CustomEvent('ekd:plugins-tab-reselect'));
      return;
    }
    unmountAllOfficialSections();
    unmountHandle(state.settingsHandle);
    state.settingsHandle = null;
    state.settingsHost?.remove();
    state.settingsHost = null;
    state.settingsRelease?.();
    state.settingsRelease = null;
    state.settingsActiveTab = resolvedKind;
    markSettingsActive();
    state.settingsRelease = contain(state.settingsBody, 'settings');
    const element = markSelfManaged(document.createElement('div'));
    element.className = 'ekd-settings-mount';
    if (resolvedKind === 'cache') {
      element.dataset.ekdSettingsSlotTarget = 'cache';
    }
    state.settingsBody.append(element);
    state.settingsHost = element;
    if (resolvedKind !== 'cache') {
      const host = makeHost(() => deactivateSettings());
      state.settingsHandle = resolvedKind === 'plugins-ekd'
        ? mount(element, 'settings-plugins', host)
        : mount(element, 'settings', host, {
          openPlugins: (id) => openSettings('plugins-ekd', id),
          standalonePlugins: state.settingsTabs.has('plugins-ekd'),
        });
    }
    pluginHooks.triggerSlotIfAvailable('settings');
    pluginHooks.triggerSlotIfAvailable('settings-slot');
    if (state.contracts) pluginHooks.syncPluginSettingsSlots(state.contracts);
  }
  const extensions = createExtensionsPage({
    observer: domObserver,
    ensure: () => ensure(true),
    status: () => [state.updateStatus?.currentVersion && `v${state.updateStatus.currentVersion}`,
      state.safeMode ? '安全模式' : '核心设置与更新'].filter(Boolean).join(' · '),
    mount: (node, view, close) => {
      pluginHooks.triggerSlotIfAvailable('settings');
      pluginHooks.triggerSlotIfAvailable('settings-slot');
      return mount(node, view, makeHost(close), {
        standalonePlugins: true,
        openPlugins: (id) => openSettings('plugins-ekd', id),
      });
    },
    unmount: handle => {
      unmountHandle(handle);
      try { window.sessionStorage.removeItem(PENDING_PLUGIN_FOCUS_KEY); } catch {}
    },
  });
  let settingsNavigation = 0;
  async function openSettings(tab, pluginId) {
    clearFeatureError();
    state.officialPluginsTabPending = false;
    try { window.sessionStorage.removeItem(PENDING_PLUGIN_FOCUS_KEY); } catch {}
    const parts = module.findSettingsDialogParts(document);
    const plugins = tab === 'plugins-ekd' || tab === 'plugins';
    const useExtensions = (!tab || tab === 'kimicode-plus' || plugins)
      && (!parts || parts.standalonePlugins) && extensions.supported(parts?.dialog);
    if (useExtensions && state.settingsDialog) {
      deactivateSettings();
      detachSettings();
    }
    const navigation = ++settingsNavigation;
    const focusPlugin = () => {
      if (!pluginId) return;
      try { window.sessionStorage.setItem(PENDING_PLUGIN_FOCUS_KEY, pluginId); } catch {}
      window.dispatchEvent(new CustomEvent('ekd:focus-plugin', { detail: { id: pluginId } }));
    };
    if (useExtensions) {
      const link = parts && extensions.settingsLink(parts.dialog);
      const current = () => navigation === settingsNavigation && !state.removed;
      try {
        if (await extensions.open(plugins ? 'settings-plugins' : 'settings', current, link) && current()) focusPlugin();
      } catch (error) {
        if (current()) syncSettingsTab();
        throw error;
      }
      return;
    }
    if (!parts) {
      const button = document.querySelector('button.side-footer-settings');
      if (!button) throw new Error('官方设置入口未就绪');
      button.click();
    }
    const officialTabs = new Set(['general', 'account', 'agent', 'providers', 'plugins', 'lab', 'archived']);
    const targetOfficialTab = tab === 'plugins-ekd' ? 'plugins' : tab;
    const wantOfficial = typeof targetOfficialTab === 'string' && officialTabs.has(targetOfficialTab);
    const findOfficialTab = (key) => module.findOfficialSettingsTab(document, key);
    const standalone = () => targetOfficialTab === 'plugins' && state.settingsTabs.has('plugins-ekd');
    const ready = () => state.settingsBody?.isConnected && state.settingsList?.isConnected
      && (!wantOfficial || standalone() || findOfficialTab(targetOfficialTab));
    const deadline = Date.now() + 10000;
    while (!ready()) {
      if (navigation !== settingsNavigation || state.removed) return;
      syncSettingsTab();
      if (ready()) break;
      if (Date.now() >= deadline) throw new Error('官方设置对话框契约未就绪');
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    if (navigation !== settingsNavigation || state.removed) return;
    if (standalone()) {
      await activateSettings('plugins-ekd');
      if (navigation === settingsNavigation && state.settingsActiveTab === 'plugins-ekd') focusPlugin();
      return;
    }
    if (wantOfficial) {
      if (state.settingsActiveTab) deactivateSettings();
      const targetTab = findOfficialTab(targetOfficialTab);
      if (!targetTab) throw new Error(`官方「${targetOfficialTab}」标签未找到`);
      targetTab.click();
      targetTab.classList.add('on');
      targetTab.setAttribute('aria-selected', 'true');
      pluginHooks.triggerSlotIfAvailable('settings');
      pluginHooks.triggerSlotIfAvailable('settings-slot');
      if (targetOfficialTab === 'providers') pluginHooks.triggerSlotIfAvailable('provider-form');
      state.plugins?.syncSlots?.();
      if (tab === 'plugins-ekd') {
        const dialog = state.settingsDialog;
        state.officialPluginsTabPending = true;
        ensure(true);
        try {
          while (navigation === settingsNavigation && dialog?.isConnected && dialog === state.settingsDialog) {
            const panel = module.findOfficialSettingsPanel(document, 'plugins');
            if (panel?.querySelector('.plugin-details') || (panel && module.hasActiveSettingsSubpage(panel))) {
              throw new Error('请先返回官方插件列表，再打开 KimiCode+ 插件。');
            }
            if (state.settingsActiveTab || findOfficialTab('plugins')?.getAttribute('aria-selected') === 'false') return;
            const host = state.officialSections.get('plugins')?.hostEl;
            if (panel && host?.isConnected && panel.contains(host) && !host.hidden && (!state.officialPluginsSeg || state.officialPluginsTabActive)) {
              focusPlugin();
              return;
            }
            if (!state.officialPluginsTabPending && !state.officialPluginsTabActive) return;
            if (Date.now() >= deadline) throw new Error('KimiCode+ 插件列表加载超时');
            await new Promise(resolve => setTimeout(resolve, 40));
          }
        } finally {
          if (navigation === settingsNavigation) state.officialPluginsTabPending = false;
        }
      }
      setTimeout(() => ensure(), 40);
      return;
    }
    await activateSettings(tab === 'cache' && hasCacheSettingsSlot() ? 'cache' : 'kimicode-plus');
  }
  function paintIcon(button, path) {
    const existing = button.querySelector('svg');
    if (!existing) return;
    existing.setAttribute('viewBox', '0 0 24 24');
    existing.setAttribute('fill', 'none');
    existing.setAttribute('stroke', 'currentColor');
    existing.setAttribute('stroke-width', '1.6');
    existing.setAttribute('stroke-linecap', 'round');
    existing.setAttribute('stroke-linejoin', 'round');
    existing.innerHTML = '<path d="' + path + '"></path>';
  }
  function replaceIcon(button) {
    paintIcon(button, SETTINGS_ICON);
  }
  function replaceCacheIcon(button) {
    paintIcon(button, CACHE_ICON);
  }
  function syncSettingsTab() {
    const parts = module.findSettingsDialogParts(document);
    if (!parts) {
      if (state.settingsDialog) {
        deactivateSettings();
        detachSettings();
      }
      return;
    }
    const { dialog, tabList: list, body } = parts;
    if (!list || !body || parts.officialTabs.length === 0) {
      if (state.settingsDialog) {
        deactivateSettings();
        detachSettings();
      }
      return;
    }
    if (state.settingsDialog !== dialog) {
      deactivateSettings();
      detachSettings();
      state.settingsDialog = dialog;
      dialog.addEventListener('click', extensions.onExtensionsLink, true);
      attachSettingsObserver(dialog);
    }
    if (state.settingsList !== list) {
      for (const button of state.settingsTabs.values()) button.remove();
      state.settingsTabs.clear();
      state.settingsList = list;
    }
    if (state.settingsBody !== body) {
      state.settingsRelease?.();
      state.settingsBody = body;
      if (state.settingsActiveTab && state.settingsHost) {
        state.settingsRelease = contain(body, 'settings');
        body.append(state.settingsHost);
      }
    }
    const wantCacheTab = hasCacheSettingsSlot();
    const integrated = parts.standalonePlugins && extensions.supported(dialog);
    const expectedKinds = wantCacheTab ? ['cache'] : [];
    if (!integrated) expectedKinds.push('kimicode-plus');
    if (parts.standalonePlugins && !integrated) expectedKinds.push('plugins-ekd');
    if (state.settingsActiveTab && !expectedKinds.includes(state.settingsActiveTab)) {
      deactivateSettings();
    }
    if (state.settingsActiveTab) {
      body.setAttribute('data-ekd-containment', 'settings');
      if (state.settingsHost && state.settingsHost.parentElement !== body) body.append(state.settingsHost);
    }
    const injected = [...state.settingsTabs.values()];
    if (
      state.settingsTabs.size === expectedKinds.length
      && expectedKinds.every(kind => state.settingsTabs.get(kind)?.isConnected)
    ) {
      if (state.settingsActiveTab) markSettingsActive();
      return;
    }
    const nativeTab = parts.officialTabs[0];
    if (!nativeTab) return;
    for (const button of injected) button.remove();
    for (const stale of list.querySelectorAll('[data-ekd-settings-tab]')) stale.remove();
    state.settingsTabs.clear();
    const archived = module.findOfficialSettingsTab(document, 'archived');
    const makeTab = (kind, label, paintFn) => {
      const button = markSelfManaged(nativeTab.cloneNode(true));
      button.classList.remove('on');
      button.setAttribute('aria-selected', 'false');
      button.dataset.ekdSettingsTab = '';
      button.setAttribute('data-ekd-settings-tab', kind);
      const span = button.querySelector('span');
      if (span) span.textContent = label;
      else button.textContent = label;
      button.addEventListener('click', event => {
        event.preventDefault();
        event.stopPropagation();
        void activateSettings(kind);
      });
      paintFn(button);
      state.settingsTabs.set(kind, button);
      list.insertBefore(button, archived || null);
      return button;
    };
    if (wantCacheTab) makeTab('cache', '缓存与用量', replaceCacheIcon);
    if (!integrated) makeTab('kimicode-plus', 'KimiCode+', replaceIcon);
    if (expectedKinds.includes('plugins-ekd')) makeTab('plugins-ekd', '增强插件', button => paintIcon(button, PLUGINS_ICON));
    if (state.settingsActiveTab) markSettingsActive();
  }

  // --- Update pill & popover -----------------------------------------------
  const PLUGIN_UPDATE_DISMISS_KEY = 'ekd.pluginUpdateDismissed';
  const seenFeatures = readSeenFeatures(window);
  let reading = null;
  const unsubscribeSeen = subscribeSeenFeatures(ids => {
    const count = seenFeatures.size;
    for (const id of ids) seenFeatures.add(id);
    if (seenFeatures.size !== count) syncUpdatePill();
  });

  let listingFeatures = false;
  let showEarlier = false;
  function noticeRelease() {
    const version = state.updateStatus?.currentVersion;
    if (compareSemver(version, '0.2.38') < 0) return '';
    let latest = '';
    for (const { minVersion } of FEATURE_NOTICES) {
      if (compareSemver(version, minVersion) >= 0 && (!latest || compareSemver(minVersion, latest) > 0)) latest = minVersion;
    }
    return latest;
  }
  function unreadFeatures(earlier = false) {
    const version = state.updateStatus?.currentVersion;
    if (!version) return [];
    const release = noticeRelease();
    return FEATURE_NOTICES.filter(item => !seenFeatures.has(item.id) && compareSemver(version, item.minVersion) >= 0 &&
      (!item.beforeVersion || compareSemver(version, item.beforeVersion) < 0) &&
      (release ? (item.minVersion !== release) === earlier : !earlier));
  }
  function readFeature(item) {
    listingFeatures = false;
    reading = item;
    seenFeatures.add(item.id);
    paintUpdatePopover();
    if (noticeRelease()) syncUpdatePill();
    positionUpdatePopover();
    markFeaturesSeen(window, [item.id]);
  }
  let featureError = null;
  let featureErrorTimer = null;
  function clearFeatureError() {
    if (featureErrorTimer !== null) clearTimeout(featureErrorTimer);
    featureErrorTimer = null;
    featureError?.remove();
    featureError = null;
  }
  function openFeatureSettings(item) {
    dismissUpdatePopover();
    if (!item.tab) return;
    const opening = openSettings(item.tab, item.pluginId);
    const navigation = settingsNavigation;
    void opening.catch(error => {
      if (state.removed || navigation !== settingsNavigation) return;
      const notice = markSelfManaged(document.createElement('div'));
      notice.className = 'ekd-upd-pop ekd-upd-head ekd-feature-error';
      notice.setAttribute('data-ekd-feature-error', 'true');
      notice.setAttribute('role', 'alert');
      const message = markSelfManaged(document.createElement('span'));
      message.textContent = error?.message || '设置打开失败，请重试。';
      notice.append(message);
      appendUpdateAction(notice, '×', 'ekd-upd-close', clearFeatureError).setAttribute('aria-label', '关闭跳转提示');
      featureError = notice;
      document.body.append(notice);
      featureErrorTimer = setTimeout(clearFeatureError, 6000);
    });
  }

  function dismissedVersions() {
    try {
      const raw = window.localStorage.getItem(UPDATE_DISMISS_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return new Set(Array.isArray(parsed) ? parsed.filter((item) => typeof item === 'string' && Boolean(item)) : []);
    } catch {
      return new Set();
    }
  }
  function readUpdateDismissed() {
    let latest = '';
    try {
      latest = window.sessionStorage.getItem(UPDATE_DISMISS_KEY) || '';
    } catch {}
    return latest;
  }
  function writeUpdateDismissed(version) {
    try {
      const versions = dismissedVersions();
      if (version) versions.add(version);
      else versions.clear();
      window.localStorage.setItem(UPDATE_DISMISS_KEY, JSON.stringify([...versions]));
      if (version) window.sessionStorage.setItem(UPDATE_DISMISS_KEY, version);
      else window.sessionStorage.removeItem(UPDATE_DISMISS_KEY);
    } catch {}
  }
  function updateDismissed(status) {
    const version = status?.latestVersion;
    if (!version) return false;
    if (readUpdateDismissed() === version) return true;
    return dismissedVersions().has(version);
  }
  function pluginUpdatesSignature(items) {
    return items
      .map(item => `${item.id}@${item.latestVersion}`)
      .sort()
      .join(',');
  }
  function pluginUpdatesDismissed(items) {
    const sig = pluginUpdatesSignature(items);
    if (!sig) return false;
    try {
      if (window.sessionStorage.getItem(PLUGIN_UPDATE_DISMISS_KEY) === sig) return true;
      return window.localStorage.getItem(PLUGIN_UPDATE_DISMISS_KEY) === sig;
    } catch {
      return false;
    }
  }
  function writePluginUpdatesDismissed(sig) {
    try {
      if (sig) {
        window.localStorage.setItem(PLUGIN_UPDATE_DISMISS_KEY, sig);
        window.sessionStorage.setItem(PLUGIN_UPDATE_DISMISS_KEY, sig);
      } else {
        window.localStorage.removeItem(PLUGIN_UPDATE_DISMISS_KEY);
        window.sessionStorage.removeItem(PLUGIN_UPDATE_DISMISS_KEY);
      }
    } catch {}
  }
  function applicablePluginUpdates() {
    return state.pluginUpdates.filter(item => item.canApply);
  }
  function coreUpdateVisible(status) {
    if (!status || !UPDATE_VISIBLE_STATES.has(status.state)) return false;
    if (status.state !== 'available') return true;
    return !updateDismissed(status);
  }
  function pluginUpdateVisible() {
    if (state.pluginUpdateBusy) return true;
    return state.pluginUpdates.length > 0 && !pluginUpdatesDismissed(state.pluginUpdates);
  }
  function updatePercent(status) {
    const total = Number(status?.totalBytes) || 0;
    if (!total) return 0;
    const done = Math.max(0, Number(status?.downloadedBytes) || 0);
    return Math.max(0, Math.min(100, Math.round((done / total) * 100)));
  }
  function updatePillLabel(status, features = []) {
    if (coreUpdateVisible(status)) {
      switch (status?.state) {
        case 'available': return '有新版本';
        case 'downloading': return `更新中 ${updatePercent(status)}%`;
        case 'verifying': return '正在更新…';
        case 'restarting': return '正在重启…';
        case 'rolled_back': return '更新已回滚';
        default: return '有新版本';
      }
    }
    if (state.pluginUpdateBusy) return '正在更新插件…';
    if (pluginUpdateVisible()) {
      const applicable = applicablePluginUpdates();
      if (applicable.length > 0) return `${applicable.length} 个插件可更新`;
      return '有插件新版本';
    }
    if (features.length > 1) return `${features.length} 项新功能`;
    if (features[0]) return `新功能：${features[0].title}`;
    return '有新版本';
  }
  function dismissUpdatePopover() {
    closeUpdatePopover();
    syncUpdatePill();
  }
  function closeUpdatePopover() {
    reading = null;
    listingFeatures = false;
    showEarlier = false;
    if (state.updateOutside) {
      document.removeEventListener('pointerdown', state.updateOutside, true);
      state.updateOutside = null;
    }
    if (state.updateKeydown) {
      document.removeEventListener('keydown', state.updateKeydown, true);
      state.updateKeydown = null;
    }
    window.removeEventListener('resize', positionUpdatePopover);
    state.updatePopover?.remove();
    state.updatePopover = null;
    state.updatePainted = null;
  }
  function positionUpdatePopover() {
    const popover = state.updatePopover;
    const pill = state.updatePill;
    if (!popover || !pill) return;
    const rect = pill.getBoundingClientRect();
    const width = Math.min(348, Math.max(272, window.innerWidth - 24));
    popover.style.width = `${width}px`;
    const height = popover.offsetHeight || 300;
    let left = Math.min(rect.right - width, window.innerWidth - width - 12);
    if (left < 12) left = 12;
    let top = rect.bottom + 8;
    if (top + height > window.innerHeight - 12) top = Math.max(12, rect.top - height - 8);
    popover.style.left = `${Math.round(left)}px`;
    popover.style.top = `${Math.round(Math.max(12, top))}px`;
  }
  function appendUpdateAction(node, text, className, onClick) {
    const button = markSelfManaged(document.createElement('button'));
    button.type = 'button';
    button.className = className;
    button.textContent = text;
    button.addEventListener('click', event => {
      event.preventDefault();
      event.stopPropagation();
      onClick();
    });
    node.append(button);
    return button;
  }
  function appendReleaseNotes(container, raw) {
    const lines = String(raw || '').split(/\r?\n/);
    let list = null;
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) {
        list = null;
        continue;
      }
      const bullet = /^[-*•]\s+(.+)$/.exec(line);
      if (bullet) {
        if (!list) {
          list = markSelfManaged(document.createElement('ul'));
          list.className = 'ekd-upd-list';
          container.append(list);
        }
        const li = markSelfManaged(document.createElement('li'));
        li.textContent = bullet[1] ?? '';
        list.append(li);
        continue;
      }
      list = null;
      const heading = /^#{1,4}\s+(.+)$/.exec(line);
      if (heading) {
        const h = markSelfManaged(document.createElement('h5'));
        h.className = 'ekd-upd-h';
        h.textContent = heading[1] ?? '';
        container.append(h);
        continue;
      }
      const p = markSelfManaged(document.createElement('p'));
      p.className = 'ekd-upd-p';
      p.textContent = line;
      container.append(p);
    }
  }
  function openExternal(url) {
    const safe = /^https?:\/\//i.test(String(url || '')) ? String(url) : '';
    if (!safe) return;
    void transport.request('host.openBrowser', { url: safe, mode: 'exec' })
      .catch(() => {
        if (typeof window.open === 'function') window.open(safe, '_blank', 'noopener,noreferrer');
      });
  }
  async function runBatchPluginUpdates(confirmPrivileged) {
    if (state.pluginUpdateBusy || state.removed) return;
    const targets = state.pluginUpdates.filter(item => item.canBatch);
    if (targets.length === 0 || (!confirmPrivileged && targets.some(item => item.addedPrivileged.length > 0))) return;
    state.pluginUpdateBusy = true;
    state.pluginUpdateError = '';
    const failures = [];
    let updatedCount = 0;
    for (let i = 0; i < targets.length; i += 1) {
      if (state.removed) return;
      const item = targets[i];
      state.pluginUpdateNote = `正在更新「${item.name}」（${i + 1}/${targets.length}）…`;
      syncUpdatePill();
      try {
        const request = {
          installedOnly: true,
          expectedVersion: item.latestVersion,
          confirmCapabilities: true,
          confirmPrivileged: confirmPrivileged && item.addedPrivileged.length > 0,
        };
        await bridge.coreFetch('POST', `/plugins/${encodeURIComponent(item.id)}/update`, request);
        updatedCount += 1;
      } catch (cause) {
        failures.push(`${item.name}：${cause?.message || '更新失败'}`);
      }
    }
    state.pluginUpdateBusy = false;
    if (failures.length > 0) {
      state.pluginUpdateNote = updatedCount > 0 ? `已更新 ${updatedCount} 个插件，部分失败：` : '';
      state.pluginUpdateError = failures.join('；');
    } else {
      state.pluginUpdateNote = `已完成 ${updatedCount} 个已安装插件更新。`;
      state.pluginUpdateError = '';
    }
    try {
      await refreshPluginUpdates?.();
    } catch {}
    syncUpdatePill();
  }
  function paintUpdatePopover(focusTitle = true) {
    const popover = state.updatePopover;
    const status = state.updateStatus;
    if (!popover) return;
    const hasCore = coreUpdateVisible(status);
    const showPlugins = pluginUpdateVisible();
    const pluginsToShow = showPlugins ? state.pluginUpdates : [];
    const hasPlugins = showPlugins || Boolean(state.pluginUpdateError);
    const feature = !hasCore && !hasPlugins ? reading : null;
    const inFeatures = Boolean(feature || (listingFeatures && !hasCore && !hasPlugins));
    const remaining = inFeatures ? unreadFeatures() : [];
    const earlier = inFeatures ? unreadFeatures(true) : [];
    const targets = pluginsToShow.filter(item => item.canBatch);
    const pluginSig = JSON.stringify(pluginsToShow);
    const previous = state.updatePainted;
    const shape = [
      hasCore && status ? [status.state, status.error || '', status.note || '', status.cannotApplyReason || '', status.releaseNotes || '', status.releaseUrl || '', status.latestVersion || '', status.canApply ? '1' : '0'].join('|') : 'no-core',
      pluginSig,
      state.pluginUpdateBusy ? 'busy' : 'idle',
      state.pluginUpdateNote,
      state.pluginUpdateError,
      inFeatures ? [feature?.id ?? 'list', showEarlier, ...remaining.map(item => item.id), ...earlier.map(item => item.id)].join(',') : 'no-feature',
    ].join('||');
    if (previous && previous.popover === popover && previous.shape === shape) {
      const percent = updatePercent(status);
      const fill = previous.fill;
      if (fill) fill.style.width = `${percent}%`;
      if (previous.progress) previous.progress.textContent = `正在下载更新… ${percent}%`;
      if (previous.title && hasCore) {
        previous.title.textContent = status?.state === 'available'
          ? `发现新版本 v${status.latestVersion || ''}`
          : `KimiCode+ ${updatePillLabel(status)}`;
      }
      return;
    }
    const painted = { popover, shape, fill: null, progress: null, title: null };
    state.updatePainted = painted;
    popover.replaceChildren();
    if (!hasCore && !hasPlugins && !inFeatures) return;

    if (inFeatures) {
      popover.setAttribute('aria-label', 'KimiCode+ 新功能');
      const head = markSelfManaged(document.createElement('div'));
      head.className = 'ekd-upd-head';
      const title = markSelfManaged(document.createElement('strong'));
      title.className = 'ekd-upd-title ekd-upd-heading';
      title.tabIndex = -1;
      title.textContent = feature ? `新功能：${feature.id === BROWSER_EXT_NOTICE_ID ? '浏览器扩展桥接' : feature.title}` : '本次新功能';
      head.append(title);
      const close = appendUpdateAction(head, '×', 'ekd-upd-close', dismissUpdatePopover);
      close.setAttribute('aria-label', '关闭新功能提示');

      const body = markSelfManaged(document.createElement('div'));
      body.className = 'ekd-upd-body';
      if (feature) {
        const description = markSelfManaged(document.createElement('p'));
        description.className = 'ekd-upd-message';
        description.textContent = feature.description;
        body.append(description);
      }
      const foot = markSelfManaged(document.createElement('div'));
      foot.className = 'ekd-upd-foot';
      function topics(items, labelText = '') {
        const list = markSelfManaged(document.createElement('div'));
        list.className = 'ekd-feature-list';
        if (labelText) {
          const label = markSelfManaged(document.createElement('span'));
          label.className = 'ekd-upd-meta';
          label.textContent = labelText;
          list.append(label);
        }
        for (const item of items) {
          appendUpdateAction(list, item.title, 'ekd-feature-item', () => readFeature(item));
        }
        body.append(list);
      }
      if (remaining.length) {
        topics(remaining, feature ? `还有 ${remaining.length} 项未读` : '');
        appendUpdateAction(foot, noticeRelease() ? '本次全部已读' : '全部已读', 'ekd-upd-link', () => {
          const ids = remaining.map(item => item.id);
          for (const id of ids) seenFeatures.add(id);
          markFeaturesSeen(window, ids);
          dismissUpdatePopover();
        });
      }
      if (earlier.length) {
        const toggle = appendUpdateAction(body, `往期未读（${earlier.length}）`, 'ekd-upd-link', () => {
          showEarlier = !showEarlier;
          paintUpdatePopover();
          positionUpdatePopover();
          popover.querySelector('[aria-expanded]')?.focus?.();
        });
        toggle.style.alignSelf = 'flex-start';
        toggle.setAttribute('aria-expanded', String(showEarlier));
        if (showEarlier) topics(earlier);
      }
      const actions = markSelfManaged(document.createElement('div'));
      actions.className = 'ekd-upd-actions';
      appendUpdateAction(actions, feature ? '知道了' : '稍后再看', 'ekd-upd-secondary', dismissUpdatePopover);
      if (feature) appendUpdateAction(actions, feature.action, 'ekd-upd-primary', () => openFeatureSettings(feature));
      foot.append(actions);
      popover.append(head, body, foot);
      if (focusTitle) title.focus?.();
      return;
    }

    const head = markSelfManaged(document.createElement('div'));
    head.className = 'ekd-upd-head';
    const title = markSelfManaged(document.createElement('strong'));
    title.className = 'ekd-upd-title';
    if (hasCore && status) {
      title.textContent = status.state === 'available'
        ? `发现新版本 v${status.latestVersion || ''}`
        : `KimiCode+ ${updatePillLabel(status)}`;
    } else if (state.pluginUpdateBusy) {
      title.textContent = '正在更新已安装插件';
    } else {
      title.textContent = `发现 ${pluginsToShow.length} 个已安装插件更新`;
    }
    painted.title = title;
    const meta = markSelfManaged(document.createElement('span'));
    meta.className = 'ekd-upd-meta';
    if (hasCore && status?.currentVersion) {
      meta.textContent = pluginsToShow.length > 0
        ? `KimiCode+ · 当前 v${status.currentVersion} · 另有 ${pluginsToShow.length} 个插件新版`
        : `KimiCode+ · 当前 v${status.currentVersion}`;
    } else {
      meta.textContent = 'KimiCode+ · 已安装官方插件热更新';
    }
    const close = markSelfManaged(document.createElement('button'));
    close.type = 'button';
    close.className = 'ekd-upd-close';
    close.setAttribute('aria-label', '关闭更新提示');
    close.textContent = '×';
    close.addEventListener('click', event => {
      event.preventDefault();
      event.stopPropagation();
      closeUpdatePopover();
    });
    const heading = markSelfManaged(document.createElement('div'));
    heading.className = 'ekd-upd-heading';
    heading.append(title, meta);
    head.append(heading, close);

    const body = markSelfManaged(document.createElement('div'));
    body.className = 'ekd-upd-body';
    if (hasCore && status) {
      const message = status.error || status.note || status.cannotApplyReason || '';
      if (status.state === 'downloading') {
        const percent = updatePercent(status);
        const bar = markSelfManaged(document.createElement('div'));
        bar.className = 'ekd-upd-bar';
        const fill = markSelfManaged(document.createElement('span'));
        fill.style.width = `${percent}%`;
        bar.append(fill);
        body.append(bar);
        const progress = markSelfManaged(document.createElement('p'));
        progress.className = 'ekd-upd-message';
        progress.textContent = `正在下载更新… ${percent}%`;
        body.append(progress);
        painted.fill = fill;
        painted.progress = progress;
      } else if (message) {
        const note = markSelfManaged(document.createElement('p'));
        note.className = 'ekd-upd-message';
        note.textContent = message;
        body.append(note);
      }
      if (status.releaseNotes) {
        const notes = markSelfManaged(document.createElement('div'));
        notes.className = 'ekd-upd-notes';
        const notesTitle = markSelfManaged(document.createElement('h4'));
        notesTitle.className = 'ekd-upd-notes-title';
        notesTitle.textContent = '更新内容';
        const notesBody = markSelfManaged(document.createElement('div'));
        notesBody.className = 'ekd-upd-notes-body';
        appendReleaseNotes(notesBody, status.releaseNotes);
        notes.append(notesTitle, notesBody);
        body.append(notes);
      }
    }

    if (hasPlugins) {
      const box = markSelfManaged(document.createElement('div'));
      box.className = 'ekd-upd-plugin-box';
      if (hasCore) {
        const subTitle = markSelfManaged(document.createElement('h4'));
        subTitle.className = 'ekd-upd-notes-title';
        subTitle.textContent = `已安装插件更新（${pluginsToShow.length}）`;
        box.append(subTitle);
      }
      if (state.pluginUpdateNote) {
        const note = markSelfManaged(document.createElement('p'));
        note.className = 'ekd-upd-message';
        note.textContent = state.pluginUpdateNote;
        box.append(note);
      }
      if (state.pluginUpdateError) {
        const err = markSelfManaged(document.createElement('p'));
        err.className = 'ekd-upd-message is-error';
        err.textContent = state.pluginUpdateError;
        box.append(err);
      }
      if (pluginsToShow.length > 0) {
        const list = markSelfManaged(document.createElement('div'));
        list.className = 'ekd-upd-plugin-list';
        for (const item of pluginsToShow) {
          const row = markSelfManaged(document.createElement('div'));
          row.className = 'ekd-upd-plugin-row';
          const copy = markSelfManaged(document.createElement('div'));
          copy.className = 'ekd-upd-plugin-copy';
          const name = markSelfManaged(document.createElement('span'));
          name.className = 'ekd-upd-plugin-name';
          name.textContent = item.name || item.id;
          const ver = markSelfManaged(document.createElement('span'));
          ver.className = 'ekd-upd-plugin-ver';
          ver.textContent = `v${item.currentVersion} → v${item.latestVersion}`;
          copy.append(name, ver);
          if (item.canApply && (item.needsConsent || item.addedCapabilities.length > 0)) {
            const capabilities = markSelfManaged(document.createElement('span'));
            capabilities.className = 'ekd-upd-plugin-permissions';
            capabilities.textContent = item.addedCapabilities.length > 0
              ? `新增权限：${item.addedCapabilities.join('、')}`
              : '更新需要确认新增权限';
            copy.append(capabilities);
          }
          if (item.canApply && item.addedPrivileged.length > 0) {
            const privileged = markSelfManaged(document.createElement('span'));
            privileged.className = 'ekd-upd-plugin-permissions';
            privileged.textContent = `新增高权限：${item.addedPrivileged.join('、')}`;
            copy.append(privileged);
          }
          const tag = markSelfManaged(document.createElement('span'));
          tag.className = `ekd-upd-plugin-tag${item.canApply ? '' : ' is-blocked'}`;
          tag.textContent = item.canApply ? '可热更新' : (item.requiresCoreUpdate ? '需先升核心' : '暂不可更新');
          if (!item.canApply && item.cannotApplyReason) tag.title = item.cannotApplyReason;
          row.append(copy, tag);
          list.append(row);
        }
        box.append(list);
      }
      body.append(box);
    }

    const foot = markSelfManaged(document.createElement('div'));
    foot.className = 'ekd-upd-foot';
    const links = markSelfManaged(document.createElement('div'));
    links.className = 'ekd-upd-links';
    if (hasCore && status) {
      const releaseUrl = typeof status.releaseUrl === 'string' ? status.releaseUrl : '';
      if (/^https:\/\//i.test(releaseUrl)) {
        appendUpdateAction(links, '查看发布页', 'ekd-upd-link', () => {
          openExternal(releaseUrl);
        });
      }
      appendUpdateAction(links, '更新设置', 'ekd-upd-link', () => {
        closeUpdatePopover();
        void openSettings('kimicode-plus').catch(() => {});
      });
    }
    if (hasPlugins) {
      appendUpdateAction(links, '打开插件页', 'ekd-upd-link', () => {
        closeUpdatePopover();
        void openSettings('plugins-ekd').catch(() => {});
      });
    }
    const actions = markSelfManaged(document.createElement('div'));
    actions.className = 'ekd-upd-actions';
    if (hasCore && status && status.state === 'available' && status.latestVersion) {
      const versionToDismiss = status.latestVersion;
      appendUpdateAction(actions, '忽略此版本', 'ekd-upd-secondary', () => {
        writeUpdateDismissed(versionToDismiss);
        closeUpdatePopover();
        syncUpdatePill();
      });
    }
    if (pluginsToShow.length > 0 && !state.pluginUpdateBusy) {
      const sigToDismiss = pluginUpdatesSignature(pluginsToShow);
      appendUpdateAction(actions, '忽略本次更新', 'ekd-upd-secondary', () => {
        writePluginUpdatesDismissed(sigToDismiss);
        closeUpdatePopover();
        syncUpdatePill();
      });
    }
    if (hasCore && status && status.state === 'available' && status.canApply) {
      const applyButton = appendUpdateAction(actions, '下载并更新', 'ekd-upd-primary', () => {
        if (applyButton.disabled) return;
        applyButton.disabled = true;
        body.querySelector('.ekd-upd-message.is-error')?.remove();
        void transport.request('update.apply')
          .then(next => { if (next && typeof next === 'object') applyUpdateStatus(next); })
          .catch((error) => {
            applyButton.disabled = false;
            const text = markSelfManaged(document.createElement('p'));
            text.className = 'ekd-upd-message is-error';
            text.textContent = error?.message || '更新启动失败';
            body.append(text);
          });
      });
    }
    if (targets.length > 0 || state.pluginUpdateBusy) {
      const needsPrivileged = targets.some(item => item.addedPrivileged.length > 0);
      const needsConsent = targets.some(item => item.needsConsent || item.addedCapabilities.length > 0);
      const confirmPrivileged = needsPrivileged ? markSelfManaged(document.createElement('input')) : null;
      if (confirmPrivileged && !state.pluginUpdateBusy) {
        const risk = markSelfManaged(document.createElement('label'));
        risk.className = 'ekd-upd-plugin-risk';
        confirmPrivileged.type = 'checkbox';
        const riskText = markSelfManaged(document.createElement('span'));
        riskText.textContent = '新增高权限可能允许插件访问敏感数据或执行操作。我已核对并同意授予这些权限。';
        risk.append(confirmPrivileged, riskText);
        body.append(risk);
      } else if (needsConsent && !state.pluginUpdateBusy) {
        const consent = markSelfManaged(document.createElement('p'));
        consent.className = 'ekd-upd-message';
        consent.textContent = '点击「一键全部更新」即同意授予以上新增权限。';
        body.append(consent);
      }
      const batchButton = appendUpdateAction(
        actions,
        state.pluginUpdateBusy ? '更新中…' : '一键全部更新',
        'ekd-upd-primary',
        () => {
          if (batchButton.disabled || state.pluginUpdateBusy) return;
          void runBatchPluginUpdates(Boolean(confirmPrivileged?.checked));
        },
      );
      batchButton.disabled = state.pluginUpdateBusy || needsPrivileged;
      confirmPrivileged?.addEventListener('change', () => {
        batchButton.disabled = state.pluginUpdateBusy || !confirmPrivileged.checked;
      });
    }
    if (links.childElementCount > 0) foot.append(links);
    if (actions.childElementCount > 0) foot.append(actions);
    popover.append(head, body);
    if (foot.childElementCount > 0) popover.append(foot);
  }
  function openUpdatePopover() {
    if (state.updatePopover || !state.updatePill || state.removed) return;
    const popover = markSelfManaged(document.createElement('div'));
    popover.className = 'ekd-upd-pop';
    popover.dataset.ekdUpdatePopover = 'true';
    popover.setAttribute('role', 'dialog');
    popover.setAttribute('aria-label', 'KimiCode+ 更新');
    document.body.append(popover);
    state.updatePopover = popover;
    const feature = state.updatePill.dataset.state === 'feature' ? unreadFeatures()[0] : null;
    listingFeatures = Boolean(feature && noticeRelease());
    if (feature && !listingFeatures) {
      readFeature(feature);
    } else {
      paintUpdatePopover();
      positionUpdatePopover();
    }
    state.updateOutside = (event) => {
      const path = typeof event.composedPath === 'function' ? event.composedPath() : [];
      if (path.includes(popover) || (state.updatePill && path.includes(state.updatePill))) return;
      dismissUpdatePopover();
    };
    state.updateKeydown = (event) => {
      if (event.key === 'Escape') {
        dismissUpdatePopover();
        state.updatePill?.focus?.();
      }
    };
    document.addEventListener('pointerdown', state.updateOutside, true);
    document.addEventListener('keydown', state.updateKeydown, true);
    window.addEventListener('resize', positionUpdatePopover);
  }
  function syncUpdatePill() {
    const status = state.updateStatus;
    const hasCore = coreUpdateVisible(status);
    const hasPluginUpd = pluginUpdateVisible() || Boolean(state.pluginUpdateError);
    const isFeatureOnly = !hasCore && !hasPluginUpd;
    if (state.updatePopover && (isFeatureOnly !== Boolean(reading || listingFeatures) ||
      (listingFeatures && !noticeRelease()) || (reading && compareSemver(status?.currentVersion, reading.minVersion) < 0))) closeUpdatePopover();
    const features = isFeatureOnly ? unreadFeatures() : [];
    if (reading && (!noticeRelease() || !features.length)) features.unshift(reading);
    const visible = !state.removed && (!isFeatureOnly || features.length > 0);
    const tail = visible ? module.findChatHeaderTail(document) : null;
    if (!tail) {
      if (!state.updatePill && !state.updatePopover) return;
      closeUpdatePopover();
      state.updatePill?.remove();
      state.updatePill = null;
      state.updatePillDigest = '';
      return;
    }
    const pillState = hasCore && status
      ? status.state
      : (state.pluginUpdateBusy ? 'downloading' : (isFeatureOnly ? 'feature' : 'available'));
    const applicableCount = hasPluginUpd ? applicablePluginUpdates().length : 0;
    const label = updatePillLabel(status, features);
    const digest = [
      pillState,
      label,
      hasCore && status ? (status.latestVersion || '') : '',
      hasCore && status ? (status.canApply ? '1' : '0') : '0',
      hasCore && status ? (status.error || status.note || status.cannotApplyReason || '') : '',
      JSON.stringify(state.pluginUpdates),
      String(applicableCount),
      state.pluginUpdateBusy ? '1' : '0',
      state.pluginUpdateNote,
      state.pluginUpdateError,
      isFeatureOnly ? features.map(item => item.id).join(',') : '',
    ].join('|');
    const isChatHeader = tail.classList?.contains('chat-header') ?? false;
    const spacer = isChatHeader ? tail.querySelector('.ch-spacer') : null;
    const beforeEl = !spacer && isChatHeader
      ? (tail.querySelector('.ch-session-info') ?? tail.querySelector('.ch-toggles'))
      : null;
    const positioned = state.updatePill?.parentElement === tail
      && (spacer
        ? spacer.nextElementSibling === state.updatePill
        : (!beforeEl || state.updatePill.nextElementSibling === beforeEl));
    if (positioned && digest === state.updatePillDigest) {
      if (state.updatePopover && isFeatureOnly) {
        const lastPaint = state.updatePainted;
        paintUpdatePopover(false);
        if (lastPaint !== state.updatePainted) positionUpdatePopover();
      }
      return;
    }
    state.updatePillDigest = digest;
    if (!state.updatePill) {
      const pill = markSelfManaged(document.createElement('button'));
      pill.type = 'button';
      pill.className = 'upd-pill';
      pill.dataset.ekdUpdatePill = 'true';
      pill.addEventListener('click', event => {
        event.preventDefault();
        event.stopPropagation();
        if (state.updatePopover) dismissUpdatePopover();
        else openUpdatePopover();
      });
      state.updatePill = pill;
    }
    const pill = state.updatePill;
    if (spacer) {
      if (spacer.nextElementSibling !== pill) spacer.after(pill);
    } else if (beforeEl) {
      if (pill.nextElementSibling !== beforeEl) tail.insertBefore(pill, beforeEl);
    } else if (pill.parentElement !== tail) {
      tail.append(pill);
    }
    pill.dataset.state = pillState;
    pill.setAttribute('aria-label', `KimiCode+ ${label}`);
    if (hasCore && status?.state === 'available') {
      pill.title = applicableCount > 0
        ? `KimiCode+ v${status.latestVersion || ''} 及 ${applicableCount} 个已安装插件有新版本，点击查看`
        : `KimiCode+ v${status.latestVersion || ''} 可用，点击查看更新`;
    } else if (!hasCore && applicableCount > 0) {
      pill.title = `${applicableCount} 个已安装插件有新版本，点击查看`;
    } else if (isFeatureOnly) {
      pill.title = noticeRelease() ? `${label}（点击选择想了解的功能）` : `${label}（点击查看，看过即收起）`;
    } else {
      pill.title = label;
    }
    pill.replaceChildren();
    const icon = markSelfManaged(document.createElement('span'));
    icon.className = 'upd-pill-icon-wrap';
    icon.innerHTML = isFeatureOnly ? FEATURE_NOTICE_ICON : UPDATE_ICON;
    const text = markSelfManaged(document.createElement('span'));
    text.className = 'upd-pill-text';
    text.textContent = label;
    pill.append(icon, text);
    if (state.updatePopover) {
      paintUpdatePopover(false);
      positionUpdatePopover();
    }
  }
  function applyUpdateStatus(status) {
    if (state.removed) return;
    if (!status || typeof status !== 'object' || typeof status.state !== 'string') {
      if (status === null) {
        state.updateStatus = null;
        syncUpdatePill();
      }
      return;
    }
    state.updateStatus = status;
    extensions.refreshStatus();
    syncUpdatePill();
  }
  function applyPluginUpdates(items) {
    if (state.removed) return;
    state.pluginUpdates = Array.isArray(items) ? items : [];
    if (state.pluginUpdates.length === 0 && !state.pluginUpdateBusy) {
      state.pluginUpdateNote = '';
      state.pluginUpdateError = '';
    }
    syncUpdatePill();
  }
  function disposeUpdateSurface() {
    clearFeatureError();
    unsubscribeSeen();
    state.unsubscribeUpdate?.();
    state.unsubscribeUpdate = null;
    closeUpdatePopover();
    state.updatePill?.remove();
    state.updatePill = null;
    state.updatePillDigest = '';
    state.updateStatus = null;
    state.pluginUpdates = [];
    state.pluginUpdateBusy = false;
    state.pluginUpdateNote = '';
    state.pluginUpdateError = '';
  }

  // --- Session picker & official session switching -------------------------
  async function pickSession(exclude = []) {
    if (state.picker) { state.picker.close(); state.picker.remove(); }
    return new Promise((resolve, reject) => {
      let settled = false;
      let items = null;
      let loadError = '';
      let retryTimer;
      const dialog = markSelfManaged(document.createElement('dialog'));
      dialog.className = 'ekd-session-picker';
      dialog.innerHTML = '<div class="ekd-picker-head"><div><strong>会话并排</strong><p>选择一个已有会话，与当前会话并排在主聊天区。</p></div><button type="button" class="ekd-picker-close" aria-label="关闭"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg></button></div><label class="ekd-picker-search"><span>搜索</span><input type="search" placeholder="搜索会话标题" /></label><div class="ekd-picker-list"></div><p class="ekd-picker-foot">最多 3 个同屏。关闭窗格不会结束会话。</p>';
      const list = dialog.querySelector('.ekd-picker-list');
      const input = dialog.querySelector('input');
      function finish(id) {
        if (settled) return;
        settled = true;
        clearTimeout(retryTimer);
        if (state.picker === dialog) state.picker = null;
        if (id) resolve(id);
        else reject(new Error('已取消选择'));
        dialog.close();
        dialog.remove();
      }
      async function loadSessions(retries = 3) {
        try {
          const result = await transport.request('sessions.list');
          if (settled) return;
          const listed = Array.isArray(result?.items) ? result.items : [];
          const available = listed.filter((session) => session && typeof session.id === 'string' && !exclude.includes(session.id));
          if (!available.length && retries > 0) {
            retryTimer = setTimeout(() => void loadSessions(retries - 1), 500);
            return;
          }
          items = available;
        } catch (error) {
          if (settled) return;
          loadError = error?.message || '无法读取会话。';
        }
        render();
      }
      function render() {
        const query = input.value.trim().toLowerCase();
        const sessions = items?.filter(session => !query || (session.title || session.id).toLowerCase().includes(query)) || [];
        list.replaceChildren();
        if (!sessions.length) {
          const empty = markSelfManaged(document.createElement('p'));
          empty.className = 'ekd-picker-empty';
          empty.setAttribute('role', 'status');
          empty.textContent = loadError || (items === null ? '正在读取会话…' : '没有可添加的已有会话。');
          list.append(empty);
          if (loadError || items?.length === 0) {
            const retry = markSelfManaged(document.createElement('button'));
            retry.type = 'button';
            retry.textContent = '刷新会话';
            retry.addEventListener('click', () => {
              items = null;
              loadError = '';
              render();
              void loadSessions();
            });
            list.append(retry);
          }
          return;
        }
        for (const session of sessions) {
          const button = markSelfManaged(document.createElement('button'));
          button.type = 'button';
          button.dataset.sessionId = session.id;
          const titleEl = markSelfManaged(document.createElement('strong')); titleEl.textContent = session.title || session.id.slice(0, 8);
          const detail = markSelfManaged(document.createElement('small')); detail.textContent = session.cwd || session.id;
          button.append(titleEl, detail);
          button.addEventListener('click', () => finish(session.id));
          list.append(button);
        }
      }
      input.addEventListener('input', render);
      dialog.querySelector('.ekd-picker-close')?.addEventListener('click', () => finish());
      dialog.addEventListener('close', () => finish(), { once: true });
      state.picker = dialog;
      document.body.append(dialog);
      render();
      dialog.showModal();
      input.focus();
      void loadSessions();
    });
  }
  function isVisible(element, requireLayout = true) {
    for (let node = element; node; node = node.parentElement) {
      const html = node;
      if (html.hidden || html.inert || node.hasAttribute('hidden') || node.hasAttribute('inert')
        || html.style?.display === 'none' || html.style?.visibility === 'hidden') return false;
      const style = node.ownerDocument?.defaultView?.getComputedStyle?.(node)
        ?? (typeof getComputedStyle === 'function' ? getComputedStyle(node) : html.style);
      if (style?.display === 'none' || style?.visibility === 'hidden' || style?.visibility === 'collapse') return false;
    }
    // A document without layout (including synthetic DOMs) has no meaningful rects.
    return !requireLayout || !document.documentElement.getClientRects?.().length || element.getClientRects().length > 0;
  }

  function officialChatState() {
    if ([...state.pluginMainAreas.values()].some(handle => handle.mode === 'page')
      || document.querySelector('.ekdp-main-split[data-ekdp-mode="page"], .chat-main[data-ekdp-page]')) return 'blocked';
    for (const native of document.querySelectorAll('.chat-main .ekdp-main-native')) {
      if (!isVisible(native)) return 'blocked';
    }
    const settings = module.findSettingsDialogParts(document);
    if ((settings && isVisible(settings.dialog)) || module.hasActiveSettingsSubpage(document.body)) return 'blocked';
    for (const modal of document.querySelectorAll('dialog[open], [role="dialog"], [role="alertdialog"], [aria-modal="true"]')) {
      // The managed update popover uses the dialog role without locking the
      // page. Settings, native dialogs and explicit modal locks still block.
      if (modal.matches('[data-ekdp-managed][role="dialog"]')
        && !modal.matches('dialog[open], [aria-modal="true"], .settings-dialog')
        && !modal.querySelector('.settings-region, .settings-tab-list')) continue;
      if (isVisible(modal)) return 'blocked';
    }
    let found = false;
    let rendering = false;
    for (const chat of document.querySelectorAll('.chat-main .chat')) {
      if (chat.closest('.ekdp-main-pane')) continue;
      found = true;
      if (isVisible(chat)) return 'visible';
      if (isVisible(chat, false)) rendering = true;
    }
    const main = document.querySelector('.chat-main');
    if (!main || !isVisible(main)) return 'blocked';
    if (!found) return 'empty';
    return rendering ? 'rendering' : 'blocked';
  }

  function activeSessionMatches(id) {
    return probe('官方会话选择结果', () => piniaStore('kimi.sessions')?.activeSessionId === id, false);
  }

  let chatRecheck;
  function openOfficial(id) {
    clearTimeout(chatRecheck);
    closeSessions();
    // Capture the original layout before disposal. A page or split requires a
    // real selection even if the store already names the requested session.
    if (options.surface === 'host' && !options.sourceSessionId && !state.pluginMainAreas.size
      && probe('官方聊天页', () => activeSessionMatches(id)
        && !document.querySelector('.ekdp-main-split, .ekdp-main-native') && officialChatState() === 'visible', false)) {
      return { opened: true };
    }
    for (const handle of [...state.pluginMainAreas.values()]) {
      if (handle.mode !== 'page') continue;
      try {
        handle.dispose();
      } catch (error) {
        contractDegraded('插件主区关闭', error);
        throw new Error('无法关闭插件主区，请先返回官方聊天页');
      }
    }
    const result = activateSession(id);
    const layout = probe('官方聊天页恢复', officialChatState, 'blocked');
    const obstruction = '官方聊天页未恢复或仍被遮挡，请先关闭设置或对话框';
    if (layout === 'blocked') throw new Error(obstruction);
    // Windows and scheduler callers consume this synchronously. Pinia has
    // accepted the target and an unobstructed empty main is valid. Check once
    // after Vue's render without reselecting or overriding a newer navigation.
    if (layout !== 'visible') {
      chatRecheck = setTimeout(() => {
        chatRecheck = undefined;
        if (state.removed || isStale()) return;
        probe('官方聊天页渲染', () => {
          if (!activeSessionMatches(id)) return;
          const current = officialChatState();
          if (current === 'blocked' || current === 'rendering') throw new Error(obstruction);
        }, undefined);
      }, 40);
    }
    return result;
  }

  function officialSessionRow(id) {
    const escaped = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(id) : id.replace(/["\\]/g, '\\$&');
    for (const selector of ['aside.side', 'div.side']) {
      for (const sidebar of document.querySelectorAll(selector)) {
        for (const item of sidebar.querySelectorAll('[data-session-id="' + escaped + '"]')) {
          const row = item.querySelector('.row');
          if (row && row.closest('[data-session-id]') === item && !row.closest('.session-info, [data-ekdp-managed]')) return row;
        }
      }
    }
    return null;
  }

  function activateSession(id) {
    const row = probe('官方会话行', () => officialSessionRow(id), null);
    if (row) {
      row.click();
      if (activeSessionMatches(id)) return { opened: true };
    }
    const store = piniaStore('kimi.sessions');
    if (typeof store?.setActiveSessionId !== 'function') throw new Error('官方会话选择契约未就绪');
    try {
      store.setActiveSessionId(id);
    } catch (error) {
      contractDegraded('官方会话选择', error);
      throw new Error('官方会话选择契约未就绪');
    }
    if (!activeSessionMatches(id)) throw new Error('官方宿主没有接受会话切换');
    return { opened: true };
  }

  // --- Style injection & entry mount manager -------------------------------
  const nativeStyle = markSelfManaged(document.createElement('style'));
  nativeStyle.textContent = NATIVE_RENDERER_STYLES;
  document.head.append(nativeStyle);
  if (!state.removed && !isStale()) {
    if (typeof module.ensureUIKitStyles === 'function') {
      state.kitStyles = module.ensureUIKitStyles(document, { cssText: module.UI_KIT_STYLES });
    } else if (typeof module.UI_KIT_STYLES === 'string' && module.UI_KIT_STYLES) {
      nativeStyle.setAttribute('data-ekd-kit-styles', 'true');
      nativeStyle.textContent += '\n' + module.UI_KIT_STYLES;
    }
  }
  state.entryMount = module.createEntryMountManager({
    document,
    openPanel: () => panelContract()?.showPanel?.(),
    onError: (pluginId, error) => {
      if (pluginId) { pluginHooks.noteFault(pluginId, error, error?.[FAULT_IDENTITY_SYMBOL]); return; }
      if (error?.message !== '已取消选择') console.warn('native entry failed', error?.message || error);
    },
  });

  function builtinEntryPlans() {
    if (!state.features.multiSession) return [];
    return [{
      action: 'split',
      title: '会话并排',
      icon: ENTRY_ICONS.split,
      async open() {
        if (state.sessionHandle) window.dispatchEvent(new CustomEvent('ekd:add-session'));
        else {
          const id = await pickSession([activeSession()]);
          if (id) await mountSessions([id]);
        }
      },
    }];
  }
  function pluginEntryPlans() {
    return [...state.pluginEntries].map(([key, entry]) => ({
      action: 'plugin:' + key,
      title: entry.definition.title,
      icon: entry.definition.icon,
      pluginId: entry.pluginId,
      faultIdentity: entry.faultIdentity,
      open: async () => {
        if (typeof window?.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
          window.dispatchEvent(new CustomEvent('ekd:dismiss-popovers', { detail: { source: 'entry', pluginId: entry.pluginId } }));
        }
        try {
          return await entry.definition.open();
        } catch (error) {
          const wrapped = (error instanceof Error ? error : new Error(String(error)));
          if (!wrapped.code) wrapped.code = 'PLUGIN_ENTRY_FAILED';
          wrapped[FAULT_IDENTITY_SYMBOL] = entry.faultIdentity;
          throw wrapped;
        }
      },
    }));
  }
  function sidebarNavPlans() {
    return [...state.pluginSidebarNav].map(([key, entry]) => ({
      action: 'sidebar:' + key,
      title: entry.definition.title,
      icon: entry.definition.icon,
      pluginId: entry.pluginId,
      faultIdentity: entry.faultIdentity,
      open: async () => {
        if (typeof window?.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
          window.dispatchEvent(new CustomEvent('ekd:dismiss-popovers', { detail: { source: 'entry', pluginId: entry.pluginId } }));
        }
        try {
          return await entry.definition.open();
        } catch (error) {
          const wrapped = (error instanceof Error ? error : new Error(String(error)));
          if (!wrapped.code) wrapped.code = 'PLUGIN_ENTRY_FAILED';
          wrapped[FAULT_IDENTITY_SYMBOL] = entry.faultIdentity;
          throw wrapped;
        }
      },
    }));
  }
  function allEntryPlans() {
    return [...builtinEntryPlans(), ...pluginEntryPlans()];
  }
  function syncOverlayEntries(entries) {
    if (options.popout || windowsLoopback) return;
    const next = entries.map(entry => ({ action: entry.action, title: entry.title, icon: entry.icon || '' }));
    const encoded = nativeStringify(next);
    if (encoded === lastOverlayPayload) return;
    lastOverlayPayload = encoded;
    void transport.request('host.syncOverlayEntries', { entries: next }).catch(() => {});
  }
  function invokeEntryPlan(action) {
    const plan = allEntryPlans().find(item => item.action === action);
    if (!plan) return false;
    if (typeof window?.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
      window.dispatchEvent(new CustomEvent('ekd:dismiss-popovers', { detail: { source: 'overlay-entry', pluginId: plan.pluginId || '' } }));
    }
    void Promise.resolve()
      .then(() => plan.open())
      .catch((error) => {
        if (plan.pluginId) { pluginHooks.noteFault(plan.pluginId, error, error?.[FAULT_IDENTITY_SYMBOL] || plan.faultIdentity); return; }
        if (error?.message !== '已取消选择') console.warn('native entry failed', error?.message || error);
      });
    return true;
  }
  function scheduleContractReport(probes, immediate = false) {
    if (options.surface !== 'host' || state.removed) return;
    const digest = nativeStringify(probes.map(p => [p.id, p.status, p.reason || '', p.detail || '']));
    if (digest === state.lastContractDigest) return;
    state.lastContractDigest = digest;
    const send = () => {
      state.contractReportTimer = null;
      if (state.removed) return;
      window.dispatchEvent(new CustomEvent('ekd:settings-probes', { detail: probes }));
      void transport.request('contracts.report', {
        appVersion: options.appVersion || '',
        electron: options.electron || '',
        probes,
      }).catch(() => {});
    };
    if (state.contractReportTimer) {
      clearTimeout(state.contractReportTimer);
      state.contractReportTimer = null;
    }
    if (immediate) send();
    else state.contractReportTimer = setTimeout(send, 120);
  }
  function syncEntryMount(gates) {
    const entries = allEntryPlans();
    state.entryMount?.sync(entries, sidebarNavPlans(), gates);
    syncOverlayEntries(gates?.rightPanel === false ? [] : entries);
  }
  function removeEntry(action) {
    state.entryMount?.remove(action);
  }
  function applyFeatures(next, initial) {
    const previous = state.features;
    state.features = { multiSession: next?.multiSession === true };
    if (!state.features.multiSession) {
      if (state.sessionContainer) closeSessions();
      removeEntry('split');
    }
    if (!nativeHud && !initial && previous.multiSession !== state.features.multiSession) {
      ensure();
      void syncActiveSessionWatch(shouldWatchActiveSession(state) ? activeSession() : '');
    }
  }
  async function refreshFeatures(signal) {
    const previous = state.features;
    try {
      const snapshot = await transport.request('features.get', {}, signal ? { signal } : undefined);
      // HUD startup and the initial read overlap. A newer event wins.
      if (nativeHud && (state.removed || isStale() || state.features !== previous || signal?.aborted)) return;
      applyFeatures(snapshot, true);
    } catch {
      if (!nativeHud) applyFeatures(null, true);
    }
  }

  // --- Plugin host DOM slot anchors ----------------------------------------
  const sidebarAnchor = () => {
    const footer = document.querySelector('.side-footer');
    const column = footer?.parentElement;
    if (!footer || !column) return null;
    let anchor = column.querySelector('[data-ekdp-sidebar-anchor]');
    if (!anchor) {
      anchor = markSelfManaged(document.createElement('div'));
      anchor.dataset.ekdpSidebarAnchor = '';
      anchor.className = 'ekdp-sidebar-anchor';
      column.insertBefore(anchor, footer);
    } else if (anchor.nextElementSibling !== footer) {
      column.insertBefore(anchor, footer);
    }
    return anchor;
  };
  const floatingLayerAnchor = () => {
    if (typeof module.ensureFloatingLayer === 'function') {
      return module.ensureFloatingLayer(document);
    }
    if (!document.body) return null;
    let layer = document.querySelector('#ekdp-floating-layer');
    if (!layer) {
      layer = markSelfManaged(document.createElement('div'));
      layer.id = 'ekdp-floating-layer';
      layer.className = 'ekdp-floating-layer';
      layer.setAttribute('data-ekdp-floating-layer', 'true');
      layer.setAttribute('data-ekdp-managed', 'true');
      layer.style.position = 'fixed';
      layer.style.inset = '0';
      layer.style.pointerEvents = 'none';
      layer.style.zIndex = '9000';
      document.body.append(layer);
    }
    return layer;
  };
  const composerToolbarAnchor = () => {
    if (typeof module.findComposerToolbarAnchor === 'function') {
      return module.findComposerToolbarAnchor(document);
    }
    const composer = document.querySelector('.composer');
    if (!composer) return null;
    return (
      composer.querySelector('.composer-toolbar')
      || composer.querySelector('.composer-actions')
      || composer.querySelector('.composer-footer')
      || composer.querySelector('.toolbar')
      || composer
    );
  };
  const providerFormAnchor = () => {
    if (state.contracts?.byId?.['dom.settings_providers']?.status === 'disabled') return null;
    if (typeof module.findProviderFormAnchor === 'function') {
      return module.findProviderFormAnchor(document);
    }
    return findProviderFormAnchorFallback(document);
  };
  const accountMenuAnchor = () => {
    if (state.contracts?.byId?.['dom.account_menu']?.status === 'disabled') return null;
    return (document.querySelector('.user-menu') ?? null);
  };
  const pluginSlots = {
    sidebar: sidebarAnchor,
    settings: () => state.settingsBody,
    thinking: () => (document.querySelector('.chat-main') ?? null),
    message: () => (document.querySelector('.chat-main') ?? null),
    floating: floatingLayerAnchor,
    'composer-toolbar': composerToolbarAnchor,
    'provider-form': providerFormAnchor,
    'account-menu': accountMenuAnchor,
  };

  // --- Main DOM synchronization & RAF loop ---------------------------------
  function syncNativeEntries() {
    if (nativeHud) return;
    try {
      syncNativeEntriesInner();
    } catch (error) {
      contractDegraded('官方界面同步', error);
    }
    pluginHooks.triggerVisibleSlots();
  }
  function syncNativeEntriesInner() {
    const firstEvaluation = state.contracts === null;
    const evaluation = module.evaluateDOMContracts(document, state.contractState);
    state.contractState = evaluation.state;
    state.contracts = evaluation;
    const gates = {
      sessionInfo: evaluation.byId['dom.session_info_available']?.status !== 'disabled',
      rightPanel: evaluation.byId['dom.right_panel']?.status !== 'disabled',
      sidebarNav: evaluation.byId['dom.sidebar_nav']?.status !== 'disabled',
    };
    syncEntryMount(gates);
    if (evaluation.byId['dom.sidebar_footer']?.status === 'disabled') {
      for (const anchor of document.querySelectorAll('[data-ekdp-sidebar-anchor]')) anchor.remove();
    }
    extensions.sync();
    if (evaluation.byId['dom.settings_dialog']?.status === 'disabled') {
      deactivateSettings();
      detachSettings();
    } else {
      syncSettingsTab();
      syncOfficialSettingsSections(evaluation);
    }
    syncProviderEnhanceBridge(state, options.surface || 'host', options.pluginId);
    syncUpdatePill();
    if (!gates.rightPanel) {
      // The native shell can disappear for a frame during a route change.
      // Keep the selection until a user action or a native tab supersedes it.
      for (const entry of state.pluginPanels.values()) {
        if (entry.wrapper.isConnected) entry.wrapper.remove();
      }
    } else {
      if (state.activePluginPanel && panelContract()?.activeTabId?.value) {
        pluginHooks.deactivatePluginPanel(state.activePluginPanel, false);
      }
      for (const [id, entry] of state.pluginPanels) {
        pluginHooks.syncPluginPanelTab(entry);
        if (state.activePluginPanel === id) {
          const body = panelBody();
          if (body) {
            body.dataset.ekdpPanel = id;
            if (entry.host.parentElement !== body) body.append(entry.host);
          }
        }
      }
    }
    if (state.sessionContainer && !state.sessionContainer.isConnected) closeSessions();
    if (state.sessionContainer) {
      state.sessionContainer.setAttribute('data-ekd-containment', 'sessions');
      syncSessionHeaderBound();
    }
    const composer = document.querySelector('.composer-card, .composer');
    const mainPageActive = [...state.pluginMainAreas.values()].some(h => h.mode === 'page')
      || Boolean(document.querySelector('.ekdp-main-split[data-ekdp-mode="page"]'));
    const dialogOpen = Boolean(document.querySelector('.settings-dialog, [role="dialog"] .settings-region, dialog[open]'));
    const docEl = document.documentElement;
    if (docEl) {
      const prevMain = docEl.dataset.ekdpMainPage === '1';
      const prevDialog = docEl.dataset.ekdpDialogOpen === '1';
      if (mainPageActive) docEl.dataset.ekdpMainPage = '1';
      else delete docEl.dataset.ekdpMainPage;
      if (dialogOpen) docEl.dataset.ekdpDialogOpen = '1';
      else delete docEl.dataset.ekdpDialogOpen;
      if ((!prevMain && mainPageActive) || (!prevDialog && dialogOpen)) {
        if (typeof window?.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
          window.dispatchEvent(new CustomEvent('ekd:dismiss-popovers', { detail: { source: mainPageActive ? 'main-area' : 'dialog' } }));
        }
      }
    }
    pluginHooks.syncPluginSettingsSlots(evaluation);
    reconcileProbesNow();
    scheduleContractReport([...evaluation.probes, composerStyleProbe(composer)], firstEvaluation || Boolean(module.findSettingsDialogParts(document)));
  }

  function reconcileProbesNow() {
    if (options.surface !== 'host' || typeof document === 'undefined') return;
    const activeView = state.removed || state.safeMode ? null : observedSessionView;
    const hasProbes = Boolean(activeView && hasAnyKeepAliveProbeOrigin(buildTurnOriginLookup(activeView)));
    if (!hasProbes && !hasMountedProbeDom) return;
    reconcileKeepAliveProbeDom({
      doc: document,
      view: activeView,
      safeMode: state.removed || state.safeMode,
      sessionsStore: piniaStore('kimi.sessions'),
      userExpandedTurns,
    });
    hasMountedProbeDom = hasProbes && Boolean(document.querySelector(`[${KEEPALIVE_TOGGLE_ATTR}], [${KEEPALIVE_COLLAPSED_ATTR}]`));
  }

  function scheduleProbeReconcile() {
    if (state.removed || state.safeMode || isStale() || probeReconcileHandle !== null) return;
    const run = () => {
      probeReconcileHandle = null;
      probeReconcileCancel = null;
      if (state.removed || isStale()) return;
      reconcileProbesNow();
    };
    if (typeof requestAnimationFrame === 'function') {
      probeReconcileHandle = requestAnimationFrame(run);
      probeReconcileCancel = cancelAnimationFrame;
    } else {
      probeReconcileHandle = setTimeout(run, 16);
      probeReconcileCancel = clearTimeout;
    }
  }

  function stopProbeObserver() {
    if (probeReconcileHandle !== null) {
      probeReconcileCancel?.(probeReconcileHandle);
      probeReconcileHandle = null;
      probeReconcileCancel = null;
    }
    probeObserverDispose?.();
    probeObserverDispose = null;
  }

  function startProbeObserver() {
    if (probeObserverDispose || state.removed || state.safeMode || options.surface !== 'host') return;
    if (typeof document === 'undefined' || !document.body) return;
    probeObserverDispose = domObserver.observe({
      target: document.body,
      childList: true,
      subtree: true,
    }, records => {
      if (state.removed || state.safeMode || !observedSessionView) return;
      const touchesThread = records.some(record => {
        const targetEl = nodeToElement(record.target);
        if (targetEl?.closest?.(`${KEEPALIVE_LIST_CONTAINERS}, .u-turn, .a-msg`)) return true;
        for (const node of Array.from(record.addedNodes ?? [])) {
          const addedEl = nodeToElement(node);
          if (addedEl && elementContainsMatch(addedEl, '.u-turn, .a-msg')) return true;
        }
        return false;
      });
      if (touchesThread) scheduleProbeReconcile();
    });
  }

  function resetProbeObservation(clearExpanded = false) {
    sessionViewUnsubscribe?.();
    sessionViewUnsubscribe = null;
    stopProbeObserver();
    observedSessionId = '';
    observedSessionView = null;
    if (clearExpanded) userExpandedTurns.clear();
    reconcileProbesNow();
  }

  function applyObservedSessionView(sessionId, view) {
    if (state.removed || state.safeMode || options.surface !== 'host') return;
    if (!sessionId || sessionId !== observedSessionId || !view || typeof view !== 'object') return;
    observedSessionView = view;
    const hasProbes = hasAnyKeepAliveProbeOrigin(buildTurnOriginLookup(view));
    if (hasProbes) {
      startProbeObserver();
      reconcileProbesNow();
    } else {
      stopProbeObserver();
      if (hasMountedProbeDom) reconcileProbesNow();
    }
  }

  const ENSURE_THROTTLE_MS = 120;
  function scheduleEnsureFrame() {
    if (state.ensureFrame !== null) return;
    const run = () => {
      state.ensureFrame = null;
      if (state.removed || isStale()) return;
      runEnsure();
    };
    state.ensureFrame = typeof requestAnimationFrame === 'function'
      ? requestAnimationFrame(run)
      : setTimeout(run, 16);
    state.ensureCancel = typeof cancelAnimationFrame === 'function' ? cancelAnimationFrame : clearTimeout;
  }
  function ensure(urgent = false) {
    if (state.removed || isStale()) {
      state.observer?.();
      state.settingsObserver?.();
      return;
    }
    const hasUserMenu = Boolean(document.querySelector('.user-menu'));
    const userMenuChanged = hasUserMenu !== lastHadUserMenu;
    const isCritical = urgent
      || lastEnsureAt === 0
      || userMenuChanged
      || Boolean(state.settingsDialog?.isConnected)
      || Boolean(state.officialPluginsTabPending)
      || Boolean(document.querySelector('.settings-dialog, [role="dialog"] .settings-region'));
    if (isCritical) {
      if (ensureThrottleTimer !== null) {
        clearTimeout(ensureThrottleTimer);
        ensureThrottleTimer = null;
      }
      scheduleEnsureFrame();
      return;
    }
    const elapsed = Date.now() - lastEnsureAt;
    if (elapsed >= ENSURE_THROTTLE_MS) {
      if (ensureThrottleTimer !== null) {
        clearTimeout(ensureThrottleTimer);
        ensureThrottleTimer = null;
      }
      scheduleEnsureFrame();
      return;
    }
    if (state.ensureFrame !== null || ensureThrottleTimer !== null) return;
    ensureThrottleTimer = setTimeout(() => {
      ensureThrottleTimer = null;
      if (state.removed || isStale()) return;
      scheduleEnsureFrame();
    }, ENSURE_THROTTLE_MS - elapsed);
  }
  function scheduleThinkingCheck() {
    if (state.removed || isStale() || thinkingCheckTimer !== null) return;
    thinkingCheckTimer = setTimeout(() => {
      thinkingCheckTimer = null;
      if (state.removed || isStale()) return;
      pluginHooks.triggerSlotIfAvailable('thinking');
      state.plugins?.syncSlots?.();
    }, ENSURE_THROTTLE_MS);
  }
  function runEnsure() {
    if (state.removed || isStale()) {
      state.observer?.();
      state.settingsObserver?.();
      return;
    }
    lastEnsureAt = Date.now();
    lastHadUserMenu = Boolean(document.querySelector('.user-menu'));
    syncNativeEntries();
  }

  function syncActiveSessionWatch(targetId) {
    watchChain = watchChain.then(async () => {
      try {
        // Plugin reconciliation also requests this host watch. Empty targets
        // still release an old subscription and never affect SDK watches.
        const next = nativeHud || state.removed || !shouldWatchActiveSession(state) ? '' : (targetId || '');
        const prev = state.watchedSession || '';
        if (next === prev && (!next || sessionViewUnsubscribe !== null)) return;
        if (prev || (!next && (observedSessionId || sessionViewUnsubscribe))) {
          state.watchedSession = '';
          resetProbeObservation(true);
          if (prev) await transport.request('session.unwatch', { id: prev }).catch(() => {});
        }
        if (next && !state.removed && shouldWatchActiveSession(state)) {
          observedSessionId = next;
          observedSessionView = null;
          userExpandedTurns.clear();
          if (options.surface === 'host' && !state.safeMode) {
            sessionViewUnsubscribe = state.channel.subscribe?.(`session:${next}`, payload => {
              if (state.removed || state.safeMode || observedSessionId !== next) return;
              if (payload && typeof payload === 'object') {
                applyObservedSessionView(next, payload);
              }
            }) ?? null;
          }
          const result = await transport.request('session.watch', { id: next });
          if (result?.watching === false) {
            state.watchedSession = '';
            sessionViewUnsubscribe?.();
            sessionViewUnsubscribe = null;
            if (result?.view && !state.removed && !state.safeMode && observedSessionId === next) {
              applyObservedSessionView(next, result.view);
            } else {
              resetProbeObservation();
            }
          } else if (state.removed || !shouldWatchActiveSession(state)) {
            resetProbeObservation();
            await transport.request('session.unwatch', { id: next }).catch(() => {});
            state.watchedSession = '';
          } else {
            state.watchedSession = next;
            if (result?.view) applyObservedSessionView(next, result.view);
          }
        }
      } catch (error) {
        resetProbeObservation();
        contractDegraded('官方会话实时订阅', error);
      }
    });
    return watchChain;
  }
  function unwatchActiveSession() {
    return syncActiveSessionWatch('');
  }

  function publishNativeUI() {
    const ui = {
      mainBridgeCore: options.coreURL || '',
      bundleHash: options.bundleHash || '',
      remove: () => {
        if (installCtrl.seq === mySeq) installCtrl.seq += 1;
        return state.remove();
      },
      mountSessions: extraIds => mountSessions(extraIds),
      pickSession: exclude => pickSession(exclude),
      openOfficial: id => openOfficial(id),
      activateSession: id => activateSession(id),
      openSettings: tab => openSettings(tab),
      invokeEntry: action => invokeEntryPlan(action),
      contracts: () => (state.contracts?.probes || []).map((item) => ({ ...item })),
      get plugins() {
        const runtime = state.plugins;
        if (!runtime) return null;
        return { stats: () => runtime.stats?.(), eventLoops: () => runtime.eventLoops?.() };
      },
      get sidebarRefs() { return state.sidebarRefs; },
      get sidebarCollapsed() { return state.sidebarCollapsed; },
    };
    if (freeze) freeze(ui);
    publishedUI = ui;
    window.__ekdNativeUI = ui;
    return ui;
  }

  function createRemove() {
    let removePromise = null;
    return () => (removePromise ??= (async () => {
      if (state.removed) return;
      state.removed = true;
      clearTimeout(chatRecheck);
      if (state.ensureFrame !== null) {
        state.ensureCancel?.(state.ensureFrame);
        state.ensureFrame = null;
      }
      if (ensureThrottleTimer !== null) {
        clearTimeout(ensureThrottleTimer);
        ensureThrottleTimer = null;
      }
      if (thinkingCheckTimer !== null) {
        clearTimeout(thinkingCheckTimer);
        thinkingCheckTimer = null;
      }
      window.removeEventListener('ekd:settings-slot-fallback-ready', syncSettingsFallback);
      state.observer?.();
      state.settingsObserver?.();
      state.settingsObserver = null;
      sessionViewUnsubscribe?.();
      sessionViewUnsubscribe = null;
      stopProbeObserver();
      observedSessionId = '';
      observedSessionView = null;
      userExpandedTurns.clear();
      reconcileProbesNow();
      state.unsubscribeSession?.();
      state.unsubscribeConfig?.();
      state.unsubscribeAccounts?.();
      state.unsubscribeSchedule?.();
      state.unsubscribeFeatures?.();
      state.unsubscribePlugins?.();
      disposeUpdateSurface();
      state.channel?.close();
      if (onConfigSaved) window.removeEventListener('ekd:config-saved', onConfigSaved);
      if (onAccountSwitched) window.removeEventListener('ekd:account-switched', onAccountSwitched);
      for (const node of document.querySelectorAll('[data-ekd-update-pill],[data-ekd-update-popover],[data-ekd-plugins-tab],[data-ekd-settings-tab],[data-ekd-official-section]')) node.remove();
      if (pluginRefresh) {
        document.removeEventListener('visibilitychange', pluginRefresh);
        window.removeEventListener('focus', pluginRefresh);
      }
      pluginHooks.disposePluginHost();
      if (nativeTabClick) document.removeEventListener('click', nativeTabClick, true);
      if (sidebarResetClick) document.removeEventListener('click', sidebarResetClick, true);
      if (settingsTabClick) document.removeEventListener('click', settingsTabClick, true);
      if (settingsScroll) document.removeEventListener('scroll', settingsScroll, true);
      clearTimeout(state.settingsScrollTimer ?? undefined);
      clearTimeout(state.contractReportTimer ?? undefined);
      state.contractReportTimer = null;
      state.picker?.close();
      extensions.dispose();
      deactivateSettings();
      detachSettings();
      closeSessions();
      for (const handle of [...state.handles]) unmountHandle(handle);
      state.entryMount?.dispose();
      state.entryMount = null;
      state.pluginSidebarNav.clear();
      lastOverlayPayload = '';
      syncOverlayEntries([]);
      state.providerEnhance?.remove();
      state.providerEnhance = null;
      nativeStyle.remove();
      state.kitStyles?.dispose?.();
      state.kitStyles = null;
      document.head?.querySelector?.('style[data-ekd-kit-styles]')?.remove?.();
      URL.revokeObjectURL(moduleURL);
      if ((publishedUI && window.__ekdNativeUI === publishedUI) || window.__ekdNativeUI === pendingUI) delete window.__ekdNativeUI;
      if (!nativeHud || state.watchedSession) {
        let timeout;
        try {
          await Promise.race([unwatchActiveSession(), new Promise(resolve => { timeout = setTimeout(resolve, 250); })]);
        } finally {
          clearTimeout(timeout);
        }
      }
    })());
  }

  return {
    contractDegraded,
    probe,
    piniaStore,
    activeSession,
    makeHost,
    mount,
    unmountHandle,
    contain,
    listen,
    panel,
    panelBody,
    panelContract,
    acquireSidebarCollapse: acquireSidebarCollapseBound,
    closeSessions,
    mountSessions,
    pickSession,
    openOfficial,
    activateSession,
    openSettings,
    deactivateSettings,
    detachSettings,
    applyFeatures,
    refreshFeatures,
    applyUpdateStatus,
    applyPluginUpdates,
    disposeUpdateSurface,
    syncNativeEntries,
    removeEntry,
    ensure,
    scheduleThinkingCheck,
    runEnsure,
    publishNativeUI,
    syncActiveSessionWatch,
    unwatchActiveSession,
    pluginSlots,
    resolveSettingsSlotTarget: (section, evaluation) => resolveHostSettingsSlotTarget(state, module, section, evaluation, document),
    refreshOfficialAuth,
    setListeners(listeners) {
      if (listeners.nativeTabClick !== undefined) nativeTabClick = listeners.nativeTabClick;
      if (listeners.sidebarResetClick !== undefined) sidebarResetClick = listeners.sidebarResetClick;
      if (listeners.settingsTabClick !== undefined) settingsTabClick = listeners.settingsTabClick;
      if (listeners.settingsScroll !== undefined) settingsScroll = listeners.settingsScroll;
      if (listeners.onConfigSaved !== undefined) onConfigSaved = listeners.onConfigSaved;
      if (listeners.onAccountSwitched !== undefined) onAccountSwitched = listeners.onAccountSwitched;
      if (listeners.pluginRefresh !== undefined) pluginRefresh = listeners.pluginRefresh;
      if (listeners.refreshPluginUpdates !== undefined) refreshPluginUpdates = listeners.refreshPluginUpdates;
    },
    createRemove,
  };
}

const FAULT_REPORTED_SYMBOL = Symbol.for('ekdp.faultReported');
const FAULT_FATAL_REPORTED_SYMBOL = Symbol.for('ekdp.faultFatalReported');

function localScope() {
  let items = [];
  let disposed = false;
  return {
    add(cleanup) {
      if (cleanup === undefined || cleanup === null) return;
      const run = typeof cleanup === 'function' ? cleanup : () => cleanup.dispose();
      if (disposed) {
        try { run(); } catch {}
        return;
      }
      items.push(run);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const run of items.reverse()) {
        try { run(); } catch {}
      }
      items = [];
    },
  };
}

function tagPluginError(error, defaultCode) {
  if (error instanceof Error) {
    const existing = (error).code;
    if (typeof existing === 'string' && existing.trim() !== '') return error;
    const desc = Object.getOwnPropertyDescriptor(error, 'code');
    if (!desc || desc.writable || desc.set) {
      try {
        Object.defineProperty(error, 'code', {
          value: defaultCode,
          writable: true,
          enumerable: true,
          configurable: true,
        });
        return error;
      } catch {}
    }
    const wrapped = new Error(error.message || defaultCode);
    wrapped.name = error.name || 'Error';
    if (error.stack) wrapped.stack = error.stack;
    wrapped.code = defaultCode;
    wrapped.cause = error;
    return wrapped;
  }
  const wrapped = new Error(String(error));
  wrapped.code = defaultCode;
  wrapped.cause = error;
  return wrapped;
}

function createFallbackFaultBreaker() {
  const faultWindowMs = 60000;
  const faultLimit = 5;
  const history = new Map();
  const tripped = new Set();
  const passiveRefusals = new Set([
    'PLUGIN_IDENTITY_REJECTED',
    'PLUGIN_DISABLED',
    'MANAGER_CLOSED',
    'SAFE_MODE',
    'PLUGIN_NOT_FOUND',
    'PLUGIN_REVISION_MISMATCH',
    'PLUGIN_STARTUP_UNAVAILABLE',
  ]);
  const isPassive = (error) => passiveRefusals.has(error?.code) || error?.status === 401;
  const meta = (error, fallbackCode) => ({
    code: error?.code || fallbackCode,
    message: error?.message || String(error),
  });
  return {
    isPassive,
    isTripped: (id) => tripped.has(id),
    record(id, error) {
      const { code, message } = meta(error, 'RENDERER_ERROR');
      if (isPassive(error)) return { ignored: true, tripped: false, fatal: false, count: 0, limit: faultLimit, code, message };
      const now = Date.now();
      const kept = (history.get(id) || []).filter(ts => now - ts < faultWindowMs);
      kept.push(now);
      if (kept.length >= faultLimit) {
        history.delete(id);
        tripped.add(id);
        return { ignored: false, tripped: true, fatal: true, count: kept.length, limit: faultLimit, code, message };
      }
      history.set(id, kept);
      return { ignored: false, tripped: false, fatal: false, count: kept.length, limit: faultLimit, code, message };
    },
    recordActivationFailure(id, error) {
      const { code, message } = meta(error, 'PLUGIN_ACTIVATION_FAILED');
      if (isPassive(error)) return { ignored: true, tripped: false, fatal: false, count: 0, limit: faultLimit, code, message };
      history.delete(id);
      tripped.add(id);
      return { ignored: false, tripped: true, fatal: true, count: 1, limit: faultLimit, code, message };
    },
    reset(id) {
      history.delete(id);
      tripped.delete(id);
    },
    clear() {
      history.clear();
      tripped.clear();
    },
  };
}

function pluginRevisionOf(plugin) {
  return `${plugin?.version || ''}|${plugin?.updatedAt || ''}|${Array.isArray(plugin?.capabilities) ? plugin.capabilities.join(',') : ''}`;
}

function coreRevisionOf(plugin) {
  return typeof plugin?.revision === 'number' && Number.isFinite(plugin.revision)
    ? plugin.revision
    : pluginRevisionOf(plugin);
}

function parsePluginRevision(revision) {
  if (typeof revision !== 'string' || !revision) return null;
  const first = revision.indexOf('|');
  if (first < 0) return null;
  const second = revision.indexOf('|', first + 1);
  if (second < 0) return null;
  return {
    version: revision.slice(0, first),
    updatedAt: revision.slice(first + 1, second),
    capabilities: revision.slice(second + 1),
  };
}

function makeRevisionMismatchError(message = '插件版本已变更，请重新同步') {
  const error = new Error(message);
  error.code = 'PLUGIN_REVISION_MISMATCH';
  return error;
}

function makePluginDisabledError(message = '插件未运行，无法打开设置页') {
  const error = new Error(message);
  error.code = 'PLUGIN_DISABLED';
  return error;
}

function makeHostUnmountedError(message = '插件未运行或宿主已卸载') {
  const error = new Error(message);
  error.code = 'HOST_UNMOUNTED';
  return error;
}

function makeActivationFailedError(cause) {
  const detail = cause?.message ? String(cause.message) : '';
  const message = detail ? `插件未运行，无法打开设置页：${detail}` : '插件未运行，无法打开设置页';
  const error = new Error(message);
  const causeCode = typeof cause?.code === 'string' ? cause.code : '';
  error.code = (
    causeCode
    && causeCode !== 'PLUGIN_DISABLED'
    && causeCode !== 'PLUGIN_REVISION_MISMATCH'
    && causeCode !== 'SETTINGS_MOUNT_CANCELLED'
  ) ? causeCode : 'PLUGIN_ACTIVATION_FAILED';
  if (cause !== undefined && cause !== null) error.cause = cause;
  return error;
}







function createPluginSettingsSavedNotifier(deps) {
  return (token) => {
    if (!deps.windowsLoopback && deps.nativeFeatures?.includes('plugin.settingsChanged') && token) {
      void deps.request('host.pluginSettingsChanged', { token }).catch(() => {});
    }
  };
}

function createHudLifecycle(deps) {
  const { options, state, isStale, onRetrySync } = deps;
  const id = options.pluginId || '';
  const timeout = options.activationTimeoutMs;
  const budget = timeout && timeout > 0 ? Math.min(timeout, 10000) : 10000;
  let epoch = 0;
  let releasingForRetry = false;
  let lifetime = new AbortController();
  let timer;
  let observer;
  let phase = 'loading';
  let message = '';
  let retryable = false;
  const listeners = new Set();
  const live = (attempt) => attempt === epoch && phase !== 'removed' && !state.removed && !isStale();

  function notify() {
    for (const listener of [...listeners]) listener();
  }

  function stopWaiting() {
    clearTimeout(timer);
    timer = undefined;
    observer?.disconnect();
    observer = undefined;
  }

  function fail(attempt) {
    if (!live(attempt) || phase === 'blocked' || phase === 'ready' || phase === 'failed') return;
    stopWaiting();
    phase = 'failed';
    message = '插件加载失败';
    retryable = true;
    notify();
  }

  function start() {
    stopWaiting();
    const attempt = ++epoch;
    phase = 'loading';
    message = '正在加载插件…';
    retryable = false;
    notify();
    timer = setTimeout(() => fail(attempt), budget);
  }

  function replaceRoot() {
    state.popoutRoot?.remove();
    const root = markSelfManaged(document.createElement('div'));
    root.style.cssText = 'height:100vh;min-height:0;overflow:hidden';
    root.dataset.ekdpHud = 'true';
    state.popoutRoot = root;
    document.body.append(root);
  }

  function retry() {
    if (!live(epoch) || phase !== 'failed') return;
    start();
    releasingForRetry = true;
    try {
      lifetime.abort();
      lifetime = new AbortController();
      state.pluginActivating.get(id)?.cancel();
      state.pluginActivating.delete(id);
      state.pluginReleases.get(id)?.();
      state.pluginReleases.delete(id);
    } finally {
      queueMicrotask(() => { releasingForRetry = false; });
    }
    state.pluginActivationErrors?.delete(id);
    state.pluginRevisions.delete(id);
    state.pluginCoreRevisions.delete(id);
    state.pluginTokens.delete(id);
    state.pluginAssets.clear();
    replaceRoot();
    onRetrySync();
  }

  function update() {
    if (!live(epoch)) return;
    const target = state.pluginList?.find(item => item.id === id);
    if (state.safeMode || (state.pluginList && !target?.enabled)) {
      stopWaiting();
      epoch++;
      phase = 'blocked';
      message = state.safeMode ? '安全模式已阻止插件运行' : target ? '插件已停用' : '插件未安装';
      retryable = false;
      notify();
      return;
    }
    if (phase === 'blocked' && target?.enabled) start();
    if (!state.pluginActivating.has(id) && state.pluginActivationErrors?.has(id)) fail(epoch);
  }

  function onMount() {
    if (!live(epoch)) return () => {};
    if (phase !== 'loading') start();
    const attempt = epoch;
    const root = state.popoutRoot;
    let activated = false;
    const reveal = () => {
      if (!live(attempt) || state.popoutRoot !== root || !root.childNodes.length) return;
      observer?.disconnect();
      observer = undefined;
      if (activated) {
        stopWaiting();
        phase = 'ready';
      }
      message = '';
      retryable = false;
      notify();
    };
    if (root.childNodes.length) reveal();
    else {
      observer = new MutationObserver(reveal);
      observer.observe(root, { childList: true });
    }
    void state.plugins.ensureActivated(id).then(() => {
      activated = true;
      reveal();
    }, () => fail(attempt));
    return () => {
      if (!live(attempt) || state.popoutRoot !== root) return;
      replaceRoot();
      if (phase === 'failed') epoch++;
      else start();
    };
  }

  start();
  return {
    get signal() { return lifetime.signal; },
    get releasingForRetry() { return releasingForRetry; },
    get phase() { return phase; },
    get message() { return message; },
    get retryable() { return retryable; },
    subscribe(listener) {
      if (typeof listener !== 'function') return () => {};
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    onMount,
    update,
    retry,
    async sync(run) {
      const attempt = epoch;
      try {
        await run();
        if (!live(attempt)) return;
        update();
        if (!state.pluginList) fail(attempt);
      } catch {
        fail(attempt);
      }
    },
    dispose() {
      if (phase === 'removed') return;
      epoch++;
      phase = 'removed';
      releasingForRetry = false;
      lifetime.abort();
      stopWaiting();
      message = '';
      retryable = false;
      notify();
      listeners.clear();
    },
  };
}

function createPluginHost(deps) {
  const {
    options,
    bridge,
    module,
    state,
    isStale,
    activeSession,
    panelBody,
    panelContract,
    acquireSidebarCollapse,
    closeSessions,
    openSettings,
    syncNativeEntries,
    removeEntry,
    syncActiveSessionWatch,
    pluginSlots,
    resolveSettingsSlotTarget,
  } = deps;
  const { transport, windowsLoopback, coreGet, corePost, pluginRequest } = bridge;
  const activationTimeoutMs =
    typeof options.activationTimeoutMs === 'number'
    && Number.isFinite(options.activationTimeoutMs)
    && options.activationTimeoutMs > 0
      ? options.activationTimeoutMs
      : (typeof module.activationTimeoutMs === 'number'
        && Number.isFinite(module.activationTimeoutMs)
        && module.activationTimeoutMs > 0
          ? module.activationTimeoutMs
          : 15000);

  const pluginBridgeListeners = new Set();
  function notifyPluginBridgeListeners() {
    for (const fn of [...pluginBridgeListeners]) {
      try { fn(); } catch {}
    }
  }

  let publishedPlugins = null;
  let publishedBrowserNav = null;
  let settingsSlotSeq = 0;
  let reconcileChain = Promise.resolve();
  let settingsMountSeq = 0;
  let retryTimer;
  let retryDelay = 500;
  let hudLifecycle = null;
  if (isNativeHud(options)) {
    hudLifecycle = createHudLifecycle({
      options,
      state,
      isStale,
      onRetrySync: () => {
        cancelPendingRetry();
        if (hudLifecycle) void hudLifecycle.sync(syncPlugins);
      },
    });
  }

  function cancelPendingRetry() {
    clearTimeout(retryTimer);
    retryTimer = undefined;
  }

  function retrySync() {
    if (retryTimer !== undefined || state.removed || isStale()) return;
    retryTimer = setTimeout(() => {
      retryTimer = undefined;
      void syncPlugins({ waitForActivationMs: 0 }).catch(() => {});
    }, retryDelay);
    (retryTimer).unref?.();
    retryDelay = Math.min(retryDelay * 2, 15000);
  }

  async function startupRead(read) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), activationTimeoutMs);
    const lifetime = hudLifecycle?.signal;
    const stop = () => { clearTimeout(timeout); controller.abort(); };
    lifetime?.addEventListener('abort', stop, { once: true });
    try {
      lifetime?.throwIfAborted();
      const result = await read(controller.signal);
      lifetime?.throwIfAborted();
      return result;
    } catch (cause) {
      lifetime?.throwIfAborted();
      if (controller.signal.aborted || cause?.retryable || cause?.code === 'NATIVE_RPC'
        || [0, 408, 429, 502, 503, 504].includes(cause?.status)) {
        const error = new Error('插件加载时本地连接暂时不可用，正在重试');
        error.code = 'PLUGIN_STARTUP_UNAVAILABLE';
        error.cause = cause;
        throw error;
      }
      throw cause;
    } finally {
      lifetime?.removeEventListener('abort', stop);
      clearTimeout(timeout);
    }
  }

  const faultBreaker = typeof module.createFaultBreaker === 'function'
    ? module.createFaultBreaker()
    : createFallbackFaultBreaker();
  state.faultBreaker = faultBreaker;

  function capturePluginFaultIdentity(id, explicit) {
    const activating = state.pluginActivating?.get(id);
    const currentCoreRev = state.pluginCoreRevisions?.get(id) ?? activating?.coreRevision;
    const currentLocalRev = state.pluginRevisions?.get(id) ?? activating?.revision;
    const currentToken = state.pluginTokens.get(id) || activating?.token || '';
    return {
      token: currentToken,
      revision: currentCoreRev,
      localRevision: currentLocalRev,
    };
  }

  function resolveFaultTarget(
    id,
    explicitIdentity,
  ) {
    if (state.removed || isStale()) return null;
    const activating = state.pluginActivating?.get(id);
    const currentCoreRev = state.pluginCoreRevisions?.get(id) ?? activating?.coreRevision;
    const currentLocalRev = state.pluginRevisions?.get(id) ?? activating?.revision;
    const currentToken = state.pluginTokens.get(id) || activating?.token || '';
    const hasCurrent = Boolean(
      state.pluginReleases.has(id)
      || activating
      || state.plugins?.get?.(id)
      || state.plugins?.hasLazy?.(id)
      || currentCoreRev !== undefined
      || currentLocalRev !== undefined
      || currentToken,
    );
    if (!hasCurrent) return null;
    let capturedToken = '';
    let capturedRevision;
    let capturedLocalRevision;
    if (explicitIdentity && typeof explicitIdentity === 'object') {
      capturedToken = typeof explicitIdentity.token === 'string' ? explicitIdentity.token : '';
      capturedRevision = explicitIdentity.revision;
      capturedLocalRevision = typeof explicitIdentity.localRevision === 'string' ? explicitIdentity.localRevision : undefined;
    } else if (explicitIdentity !== undefined && explicitIdentity !== '') {
      capturedRevision = explicitIdentity;
    }
    if (capturedRevision !== undefined && capturedRevision !== '' && currentCoreRev !== undefined && currentCoreRev !== capturedRevision) {
      return null;
    }
    if (capturedLocalRevision && currentLocalRev && currentLocalRev !== capturedLocalRevision) {
      return null;
    }
    if (capturedToken && currentToken !== capturedToken) {
      return null;
    }
    const token = capturedToken || currentToken;
    const revision = (capturedRevision !== undefined && capturedRevision !== '') ? capturedRevision : currentCoreRev;
    return { token, revision };
  }

  function reportFault(id, error, fatal, explicitIdentity) {
    const target = resolveFaultTarget(id, explicitIdentity);
    if (!target) return '';
    const message = error?.message || String(error);
    // A detached window shares the main renderer's token and revision.
    if (options.surface === 'plugin') fatal = false;
    const params = { message, code: error?.code || 'RENDERER_ERROR', fatal: Boolean(fatal) };
    if (target.revision !== undefined && target.revision !== '') params.revision = target.revision;
    void corePost('/plugin-runtime/report.error', {
      token: target.token,
      params,
    }).then(async result => {
      const payload = result && typeof result === 'object' && result.value && typeof result.value === 'object'
        ? result.value
        : result;
      if (payload?.rolledBack === true) {
        await syncPlugins();
        return;
      }
      if (!fatal || payload?.stopped === false) return;
      await syncPlugins();
    }).catch(() => {});
    return message;
  }

  function noteFault(id, error, explicitIdentity) {
    if (error && typeof error === 'object' && error[FAULT_REPORTED_SYMBOL]) return;
    const target = resolveFaultTarget(id, explicitIdentity);
    if (!target) return;
    if (faultBreaker.isTripped(id)) return;
    const decision = faultBreaker.record(id, error);
    if (decision.ignored) return;
    if (error && typeof error === 'object') {
      try { error[FAULT_REPORTED_SYMBOL] = true; } catch {}
    }
    if (decision.fatal) syncProviderEnhanceBridge(state, options.surface || 'host', options.pluginId);
    reportFault(id, error, decision.fatal, target);
  }

  function noteActivationFault(id, error, explicitIdentity) {
    if (error && typeof error === 'object' && error[FAULT_FATAL_REPORTED_SYMBOL]) return;
    if (faultBreaker.isPassive(error)) return;
    const target = resolveFaultTarget(id, explicitIdentity);
    if (!target) return;
    if (faultBreaker.isTripped(id)) return;
    const decision = faultBreaker.recordActivationFailure(id, error);
    if (decision.ignored) return;
    if (error && typeof error === 'object') {
      try {
        error[FAULT_REPORTED_SYMBOL] = true;
        error[FAULT_FATAL_REPORTED_SYMBOL] = true;
      } catch {}
    }
    syncProviderEnhanceBridge(state, options.surface || 'host', options.pluginId);
    reportFault(id, error, true, target);
  }

  function unmountSettingsSlotEntry(entry) {
    if (!entry) return;
    if (entry.scope) {
      entry.scope.dispose();
      entry.scope = null;
    }
    if (entry.hostEl) {
      entry.hostEl.remove();
      entry.hostEl = null;
    }
    entry.mountedTarget = null;
  }

  function mountSettingsSlotEntry(
    entry,
    evaluation,
    mountOpts,
  ) {
    if (!entry || entry.disposed) return;
    const target = resolveSettingsSlotTarget(entry.section, evaluation);
    if (!target || !target.container) {
      unmountSettingsSlotEntry(entry);
      return;
    }
    if (
      entry.hostEl
      && entry.hostEl.isConnected
      && entry.mountedTarget?.container === target.container
      && entry.mountedTarget.anchor === target.anchor
      && entry.mountedTarget.fallback === target.fallback
      && entry.hostEl.parentElement === (target.anchor?.parentElement ?? target.container)
    ) {
      return;
    }
    unmountSettingsSlotEntry(entry);
    const ownerDoc = target.container.ownerDocument || document;
    const hostEl = markSelfManaged(ownerDoc.createElement('div'));
    hostEl.className = target.fallback
      ? 'ekdp-slot ekdp-slot-settings-slot ekdp-slot-settings-fallback'
      : 'ekdp-slot ekdp-slot-settings-slot';
    hostEl.dataset.ekdpPlugin = entry.pluginId;
    hostEl.dataset.ekdpSettingsSlot = entry.section;
    hostEl.dataset.ekdpSlotFallback = String(Boolean(target.fallback));
    if (target.anchor && typeof target.anchor.after === 'function' && target.container.contains?.(target.anchor)) {
      target.anchor.after(hostEl);
    } else {
      target.container.append(hostEl);
    }
    const childScope = localScope();
    entry.hostEl = hostEl;
    entry.scope = childScope;
    entry.mountedTarget = target;
    const propagate = Boolean(mountOpts?.propagateError);
    const isFirstMount = !entry.hasRenderedOnce;
    try {
      const rendered = entry.render(hostEl);
      if (rendered && (typeof rendered === 'object' || typeof rendered === 'function') && typeof (rendered).then === 'function') {
        Promise.resolve(rendered).then(
          cleanup => {
            if (entry.disposed || entry.scope !== childScope) {
              if (typeof cleanup === 'function') {
                try { cleanup(); } catch {}
              } else if (cleanup && typeof (cleanup).dispose === 'function') {
                try { (cleanup).dispose(); } catch {}
              }
              return;
            }
            entry.hasRenderedOnce = true;
            childScope.add(cleanup);
          },
          (error) => {
            if (entry.scope === childScope) {
              if (propagate || isFirstMount) entry.dispose();
              else unmountSettingsSlotEntry(entry);
            }
            const alreadyFatal = Boolean(error && typeof error === 'object' && error[FAULT_FATAL_REPORTED_SYMBOL]);
            const alreadyReported = Boolean(error && typeof error === 'object' && error[FAULT_REPORTED_SYMBOL]);
            const treatAsActivation = (propagate && state.pluginActivating?.has(entry.pluginId)) || isFirstMount;
            if (treatAsActivation) {
              if (!alreadyFatal) {
                noteActivationFault(entry.pluginId, tagPluginError(error, 'PLUGIN_MOUNT_FAILED'), entry.faultIdentity);
              }
            } else if (!alreadyReported) {
              noteFault(entry.pluginId, tagPluginError(error, 'PLUGIN_MOUNT_FAILED'), entry.faultIdentity);
            }
          },
        );
        return;
      }
      entry.hasRenderedOnce = true;
      childScope.add(rendered);
    } catch (error) {
      if (propagate) {
        entry.dispose();
        throw error;
      }
      if (isFirstMount) {
        entry.dispose();
      } else {
        unmountSettingsSlotEntry(entry);
      }
      const alreadyFatal = Boolean(error && typeof error === 'object' && error[FAULT_FATAL_REPORTED_SYMBOL]);
      const alreadyReported = Boolean(error && typeof error === 'object' && error[FAULT_REPORTED_SYMBOL]);
      if (isFirstMount) {
        if (!alreadyFatal) {
          noteActivationFault(entry.pluginId, tagPluginError(error, 'PLUGIN_MOUNT_FAILED'), entry.faultIdentity);
        }
      } else if (!alreadyReported) {
        noteFault(entry.pluginId, tagPluginError(error, 'PLUGIN_MOUNT_FAILED'), entry.faultIdentity);
      }
    }
  }

  function syncPluginSettingsSlots(evaluation) {
    if (!state.pluginSettingsSlots || state.pluginSettingsSlots.size === 0) return;
    for (const entry of [...state.pluginSettingsSlots.values()]) {
      mountSettingsSlotEntry(entry, evaluation, { propagateError: false });
    }
  }

  const pluginSettingsSlotHost = {
    mount(pluginId, section, render) {
      const key = `${pluginId}:${section}:${++settingsSlotSeq}`;
      const faultIdentity = capturePluginFaultIdentity(pluginId);
      const entry = {
        key,
        pluginId,
        section,
        render,
        faultIdentity,
        hostEl: null,
        scope: null,
        mountedTarget: null,
        hasRenderedOnce: false,
        disposed: false,
        dispose() {
          if (entry.disposed) return;
          entry.disposed = true;
          unmountSettingsSlotEntry(entry);
          state.pluginSettingsSlots.delete(key);
          if (section === 'cache' && !state.removed) syncNativeEntries();
        },
      };
      state.pluginSettingsSlots.set(key, entry);
      mountSettingsSlotEntry(entry, state.contracts, { propagateError: true });
      if (section === 'cache' && !entry.disposed && !state.removed) syncNativeEntries();
      return { dispose: () => entry.dispose() };
    },
  };

  // --- API v2 host surfaces -------------------------------------------------

  function tabAttributes(container) {
    return [...(container?.attributes ?? [])].filter(attribute => attribute.name.startsWith('data-v-'));
  }

  const pluginEntryHost = {
    register(pluginId, definition) {
      if (!definition || typeof definition.id !== 'string' || !definition.id || typeof definition.open !== 'function') {
        throw new Error('插件入口必须提供 id 和 open()');
      }
      if (typeof definition.title !== 'string' || !definition.title.trim()) throw new Error('插件入口必须有 title');
      const key = pluginId + ':' + definition.id;
      const faultIdentity = capturePluginFaultIdentity(pluginId);
      const entry = { pluginId, definition, faultIdentity };
      state.pluginEntries.set(key, entry);
      syncNativeEntries();
      if (options.surface === 'plugin' && pluginId === options.pluginId) queueMicrotask(() => {
        if (state.pluginEntries.get(key) === entry) runPluginEntry(pluginId, definition, faultIdentity);
      });
      return { dispose: () => {
        if (state.pluginEntries.get(key) !== entry) return;
        state.pluginEntries.delete(key);
        removeEntry('plugin:' + key);
        syncNativeEntries();
      } };
    },
  };
  const pluginSidebarNavHost = {
    register(pluginId, definition) {
      if (!definition || typeof definition.id !== 'string' || !definition.id || typeof definition.open !== 'function') {
        throw new Error('侧栏入口必须提供 id 和 open()');
      }
      if (typeof definition.title !== 'string' || !definition.title.trim()) throw new Error('侧栏入口必须有 title');
      const key = pluginId + ':' + definition.id;
      const faultIdentity = capturePluginFaultIdentity(pluginId);
      const entry = { pluginId, definition, faultIdentity };
      state.pluginSidebarNav.set(key, entry);
      syncNativeEntries();
      return { dispose: () => {
        if (state.pluginSidebarNav.get(key) !== entry) return;
        state.pluginSidebarNav.delete(key);
        removeEntry('sidebar:' + key);
        syncNativeEntries();
      } };
    },
  };

  function emitDismissPopovers(detail) {
    if (typeof window?.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
      window.dispatchEvent(new CustomEvent('ekd:dismiss-popovers', { detail }));
    }
  }

  function runPluginEntry(pluginId, definition, faultIdentity) {
    emitDismissPopovers({ source: 'entry', pluginId });
    Promise.resolve()
      .then(() => definition.open())
      .catch(error => {
        noteFault(
          pluginId,
          tagPluginError(error, 'PLUGIN_ENTRY_FAILED'),
          faultIdentity,
        );
      });
  }

  function syncMainPageFlag() {
    const docEl = document.documentElement;
    if (!docEl) return;
    const hasPage = [...state.pluginMainAreas.values()].some(h => h.mode === 'page');
    if (hasPage) docEl.dataset.ekdpMainPage = '1';
    else delete docEl.dataset.ekdpMainPage;
  }

  const pluginMainAreaHost = {
    mount(pluginId, definition) {
      for (const handle of [...state.pluginMainAreas.values()]) handle.dispose();
      if (state.sessionHandle || state.sessionHostElement || state.sessionRelease) closeSessions();
      const container = document.querySelector('.composer')?.closest('.chat-main') || document.querySelector('.chat')?.closest('.chat-main');
      if (!container) throw new Error('主聊天区契约未就绪');
      const mount = module.mountMainAreaSurface({ document, container, pluginId, definition, window });
      const release = () => {
        if (state.pluginMainAreas.get(pluginId) === handle) state.pluginMainAreas.delete(pluginId);
        mount.dispose();
        syncMainPageFlag();
      };
      const handle = {
        mode: definition?.mode === 'page' ? 'page' : 'split',
        setWidth: mount.setWidth,
        width: mount.width,
        dispose: release,
      };
      state.pluginMainAreas.set(pluginId, handle);
      syncMainPageFlag();
      emitDismissPopovers({ source: 'main-area', pluginId });
      return handle;
    },
  };

  function syncPluginPanelTab(entry) {
    const tabs = document.querySelector('.ptb-tabs');
    if (!tabs) return;
    if (!entry.opened) {
      if (entry.wrapper.isConnected) entry.wrapper.remove();
      return;
    }
    const attributes = tabAttributes(tabs);
    for (const element of [entry.wrapper, entry.tab, entry.titleSpan, entry.close]) {
      for (const attribute of attributes) {
        if (element.getAttribute(attribute.name) !== attribute.value) {
          element.setAttribute(attribute.name, attribute.value);
        }
      }
    }
    const dragFill = tabs.querySelector('.ptb-drag-fill');
    const needsMove = entry.wrapper.parentElement !== tabs
      || (dragFill && (dragFill.compareDocumentPosition(entry.wrapper) & Node.DOCUMENT_POSITION_FOLLOWING));
    if (needsMove) tabs.insertBefore(entry.wrapper, dragFill || null);
  }

  function activatePluginPanel(pluginId) {
    const entry = state.pluginPanels.get(pluginId);
    const body = panelBody();
    const contract = panelContract();
    if (!entry) return;
    emitDismissPopovers({ source: 'right-panel', pluginId });
    if (state.activePluginPanel && state.activePluginPanel !== pluginId) {
      deactivatePluginPanel(state.activePluginPanel, false);
    }
    entry.opened = true;
    if (contract?.activeTabId?.value) entry.returnTabId = contract.activeTabId.value;
    if (contract?.activeTabId) contract.activeTabId.value = null;
    contract?.showPanel?.();
    if (body) {
      syncPluginPanelTab(entry);
      if (entry.host.parentElement !== body) body.append(entry.host);
      body.dataset.ekdpPanel = pluginId;
    }
    state.activePluginPanel = pluginId;
    for (const [id, other] of state.pluginPanels) {
      const active = id === pluginId;
      other.host.hidden = !active;
      other.tab.setAttribute('aria-selected', String(active));
      other.wrapper.classList.toggle('on', active);
    }
    triggerSlotIfAvailable('right-panel');
  }

  function deactivatePluginPanel(pluginId, hidePanel = true) {
    const entry = state.pluginPanels.get(pluginId);
    if (!entry) return;
    entry.tab.setAttribute('aria-selected', 'false');
    entry.wrapper.classList.remove('on');
    entry.host.hidden = true;
    if (hidePanel) {
      entry.opened = false;
      entry.wrapper.remove();
    }
    const wasActive = state.activePluginPanel === pluginId;
    if (wasActive) {
      state.activePluginPanel = null;
      const body = panelBody();
      if (body) delete body.dataset.ekdpPanel;
    }
    if (hidePanel && wasActive) {
      const returnTabId = entry.returnTabId;
      entry.returnTabId = null;
      const nextPlugin = [...state.pluginPanels.entries()].find(([id, other]) => id !== pluginId && other.opened)?.[0];
      if (nextPlugin) {
        activatePluginPanel(nextPlugin);
        return;
      }
      const contract = panelContract();
      const tabs = contract?.panelTabs?.value;
      if (Array.isArray(tabs) && tabs.length) {
        const targetId = returnTabId && tabs.some(tab => tab.id === returnTabId) ? returnTabId : tabs[0].id;
        contract.activateTab?.(targetId);
        return;
      }
      contract?.hidePanel?.();
    } else if (hidePanel) {
      entry.returnTabId = null;
    }
  }

  const pluginRightPanelHost = {
    mount(pluginId, definition) {
      if (options.surface === 'plugin') {
        if (pluginId !== options.pluginId || !state.popoutRoot) throw new Error('插件窗口只能挂载所属插件');
        const host = state.popoutRoot;
        const mountScope = localScope();
        document.title = definition?.title || 'KimiCode+ 插件';
        try {
          mountScope.add(definition.render(host));
          if (hudLifecycle) mountScope.add(hudLifecycle.onMount());
        } catch (error) {
          mountScope.dispose();
          host.replaceChildren();
          throw error;
        }
        let released = false;
        return {
          open: () => { if (!released) host.hidden = false; },
          close: () => { void transport.request('window.close'); },
          get open_() { return !released; },
          dispose: () => {
            if (released) return;
            released = true;
            mountScope.dispose();
            host.replaceChildren();
          },
        };
      }
      if (state.pluginPanels.has(pluginId)) state.pluginPanels.get(pluginId)?.dispose?.();
      const wrapper = markSelfManaged(document.createElement("div"));
      wrapper.className = "ptb-tab";
      wrapper.dataset.ekdpPluginPanel = pluginId;
      const tab = markSelfManaged(document.createElement("button"));
      tab.type = "button";
      tab.className = "ptb-tab-main";
      tab.setAttribute("role", "tab");
      tab.setAttribute("aria-selected", "false");
      tab.tabIndex = 0;
      const titleSpan = markSelfManaged(document.createElement("span"));
      titleSpan.className = "panel-tab-title";
      titleSpan.textContent = definition?.title || "插件面板";
      tab.append(titleSpan);
      const close = markSelfManaged(document.createElement("button"));
      close.type = "button";
      close.className = "ptb-x";
      close.setAttribute("aria-label", "关闭面板");
      close.tabIndex = 0;
      close.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M17.9542 4.77253C18.3056 4.42106 18.8761 4.42106 19.2276 4.77253C19.579 5.12401 19.579 5.69452 19.2276 6.04597L13.2735 12.0001L19.2276 17.9542C19.5791 18.3056 19.5791 18.8761 19.2276 19.2276C18.8761 19.5791 18.3056 19.5791 17.9542 19.2276L12.0001 13.2735L6.04595 19.2276C5.69451 19.5791 5.12399 19.579 4.77252 19.2276C4.42104 18.8761 4.42104 18.3056 4.77252 17.9542L10.7266 12.0001L4.77252 6.04597C4.42104 5.6945 4.42104 5.124 4.77252 4.77253C5.12399 4.42107 5.69448 4.42106 6.04595 4.77253L12.0001 10.7266L17.9542 4.77253Z" fill="currentColor"></path></svg>';
      wrapper.append(tab, close);
      const host = markSelfManaged(document.createElement("div"));
      host.className = "ekdp-panel-host";
      host.dataset.ekdpPlugin = pluginId;
      host.hidden = true;
      panelBody()?.append(host);
      const mountScope = localScope();
      try {
        mountScope.add(definition.render(host));
      } catch (error) {
        mountScope.dispose();
        wrapper.remove();
        host.remove();
        throw error;
      }
      const entry = { wrapper, tab, titleSpan, close, host, opened: false, returnTabId: null };
      state.pluginPanels.set(pluginId, entry);
      tab.addEventListener("click", () => activatePluginPanel(pluginId));
      close.addEventListener("click", event => {
        event.preventDefault();
        event.stopPropagation();
        deactivatePluginPanel(pluginId);
      });
      let released = false;
      const dispose = () => {
        if (released) return;
        released = true;
        deactivatePluginPanel(pluginId);
        if (state.pluginPanels.get(pluginId) === entry) state.pluginPanels.delete(pluginId);
        mountScope.dispose();
        wrapper.remove();
        host.remove();
      };
      entry.dispose = dispose;
      const isCurrent = () => !released && state.pluginPanels.get(pluginId) === entry;
      return {
        open: () => { if (isCurrent()) activatePluginPanel(pluginId); },
        close: () => { if (isCurrent()) deactivatePluginPanel(pluginId); },
        get open_() { return isCurrent() && state.activePluginPanel === pluginId; },
        dispose,
      };
    },
  };

  const pluginLayoutHost = { acquireSidebarCollapse: () => ({ dispose: acquireSidebarCollapse() }) };

  function pluginToken(id) {
    return state.pluginTokens.get(id) || '';
  }
  function closePluginHostWindows(pluginId) {
    if (options.surface === 'plugin' || windowsLoopback) return;
    void transport.request('host.closePluginWindows', pluginId ? { id: pluginId } : {}).catch(() => {});
  }
  const pluginWindowHost = {
    popout: async (pluginId) => { await transport.request('plugin.window.open', { token: pluginToken(pluginId), sourceSessionId: activeSession() }); },
    close: async () => {
      if (hudLifecycle?.releasingForRetry) return;
      await transport.request('window.close');
    },
    openHud: async (pluginId) => { await transport.request('plugin.hud.open', { token: pluginToken(pluginId), sourceSessionId: activeSession() }); },
    closeHud: async (pluginId) => { await transport.request('plugin.hud.close', { token: pluginToken(pluginId) }); },
    setAlwaysOnTop: async (pinned) => {
      const res = await transport.request('window.setAlwaysOnTop', { pinned: Boolean(pinned) });
      if (typeof res === 'boolean') return res;
      if (typeof res?.pinned === 'boolean') return res.pinned;
      if (typeof res?.alwaysOnTop === 'boolean') return res.alwaysOnTop;
      return Boolean(pinned);
    },
    getAlwaysOnTop: async () => {
      const res = await transport.request('window.getAlwaysOnTop');
      if (typeof res === 'boolean') return res;
      if (typeof res?.pinned === 'boolean') return res.pinned;
      return res?.alwaysOnTop === true;
    },
    resizeHud: async (height, resizeOptions) => {
      const next = Number(height);
      if (!Number.isFinite(next) || next <= 0) return;
      const payload = { height: Math.round(next) };
      if (resizeOptions && Number.isFinite(Number(resizeOptions.width)) && Number(resizeOptions.width) > 0) {
        payload.width = Math.round(Number(resizeOptions.width));
      }
      if (resizeOptions && typeof resizeOptions.collapsed === 'boolean') {
        payload.collapsed = resizeOptions.collapsed;
      }
      return transport.request('window.resizeHud', payload);
    },
  };
  const pluginCommandHost = {
    register: (pluginId, name, token) => transport.request('plugin.command.register', { token: token || pluginToken(pluginId), name }),
    unregister: (pluginId, name, token) => transport.request('plugin.command.unregister', { token: token || pluginToken(pluginId), name }),
    invoke: (pluginId, name, args, token) => transport.request('plugin.command.invoke', { token: token || pluginToken(pluginId), name, args }),
  };
  publishedBrowserNav = payload => {
    if (!payload || typeof payload.pluginId !== 'string' || typeof payload.viewId !== 'string' || typeof payload.url !== 'string') return;
    const listeners = state.browserNavListeners.get(payload.pluginId + ':' + payload.viewId);
    if (!listeners) return;
    for (const listener of [...listeners]) {
      try { listener(payload.url); } catch {}
    }
  };
  window.__ekdPluginBrowserNavigated = publishedBrowserNav;
  const browserHost = createPluginBrowserHost(transport, pluginToken, state.browserNavListeners);

  // --- Slot lazy activation triggers ----------------------------------------
  function triggerSlotIfAvailable(slot) {
    if (!state.plugins?.triggerSlot) return;
    void state.plugins.triggerSlot(slot).catch(() => {});
  }
  function triggerVisibleSlots() {
    state.plugins?.syncSlots?.();
    if (!state.plugins?.triggerSlot) return;
    const hasSidebarFooter = Boolean(document.querySelector('.side-footer')?.parentElement);
    const hasSidebarNavButtons = typeof module.findSidebarNewChatButtons === 'function'
      ? module.findSidebarNewChatButtons(document).length > 0
      : Boolean(document.querySelector('button.btn-new-chat'));
    const hasSidebarShell = Boolean(document.querySelector('.side, .sidebar-actions, aside.sidebar, nav.sidebar'));
    const hasSidebar = hasSidebarFooter || hasSidebarNavButtons || hasSidebarShell;
    const hasEntrySurface = Boolean(
      hasSidebar
      || (typeof module.findSessionInfoAvailableContainers === 'function' && module.findSessionInfoAvailableContainers(document).length > 0)
      || (typeof module.findRightPanelContainers === 'function' && module.findRightPanelContainers(document).length > 0)
      || document.querySelector('aside.session-info, .sit-section, .pt-body .pl, .panel-add-menu'),
    );
    const hasMainArea = Boolean(document.querySelector('.chat-main, .chat'));
    const hasLayout = Boolean(
      hasMainArea
      || hasSidebar
      || document.querySelector('#app, .app-shell, .chat-layout, .pt-shell, button.sidebar-toggle-btn, button.custom-sidebar-toggle, button.ch-collapse'),
    );
    const hasRightPanel = Boolean(
      document.querySelector('.pt-shell, .pt-body, .ptb-tabs')
      || state.popoutRoot
      || state.pluginPanels.size > 0,
    );
    const hasSettingsDialog = Boolean(
      state.settingsDialog
      || document.querySelector('.settings-dialog, [role="dialog"] .settings-region, [role="dialog"] .settings-tab-list'),
    );
    const hasSettingsSurface = Boolean(
      hasSettingsDialog
      || state.settingsBody
      || state.settingsHost
      || state.pluginSettings.size > 0
      || document.querySelector('.ekd-settings-mount, [data-ekd-ext-host], [data-ekd-settings-slot-fallback]'),
    );
    const hasComposer = Boolean(document.querySelector('.composer-card, .composer'));
    const hasProviderForm = Boolean(
      state.contracts?.byId?.['dom.settings_providers']?.status !== 'disabled'
      && document.querySelector('.pf, .ap'),
    );
    const hasAccountMenu = Boolean(
      state.contracts?.byId?.['dom.account_menu']?.status !== 'disabled'
      && document.querySelector('.user-menu'),
    );
    const hasThinking = Boolean(document.querySelector('.think, [data-ekdp-thinking], [data-ekdp-thinking-root]'));
    const hasMessage = Boolean(document.querySelector('.u-turn, .a-msg, .chat-messages, .msg-list, .message-list'));

    if (hasSidebar) {
      triggerSlotIfAvailable('sidebar');
      triggerSlotIfAvailable('sidebar-nav');
    } else if (hasSidebarNavButtons) {
      triggerSlotIfAvailable('sidebar-nav');
    }
    if (hasEntrySurface) triggerSlotIfAvailable('entry');
    if (hasMainArea) triggerSlotIfAvailable('main-area');
    if (hasLayout) triggerSlotIfAvailable('layout');
    if (hasRightPanel) triggerSlotIfAvailable('right-panel');
    if (hasSettingsSurface) {
      triggerSlotIfAvailable('settings');
      triggerSlotIfAvailable('settings-slot');
    }
    if (hasComposer) triggerSlotIfAvailable('composer-toolbar');
    if (hasProviderForm) triggerSlotIfAvailable('provider-form');
    if (hasAccountMenu) triggerSlotIfAvailable('account-menu');
    if (document.body) triggerSlotIfAvailable('floating');
    if (hasThinking) triggerSlotIfAvailable('thinking');
    if (hasMessage) triggerSlotIfAvailable('message');
  }

  // --- Plugin asset loading, sync, reconciliation & settings mount ----------
  function isLocalRevisionCurrent(id, revision) {
    return state.pluginRevisions.get(id) === revision || state.pluginActivating?.get(id)?.revision === revision;
  }

  async function loadPluginAsset(id, entryPath, requiredExport = 'activate', revision = '') {
    const key = id + '/' + entryPath + '/' + requiredExport + (revision ? '/' + revision : '');
    if (revision && !isLocalRevisionCurrent(id, revision)) {
      throw makeRevisionMismatchError();
    }
    if (state.pluginAssets.has(key)) return state.pluginAssets.get(key);
    let assetPath = '/plugins/' + encodeURIComponent(id) + '/assets/' + entryPath.split('/').map(encodeURIComponent).join('/');
    if (revision) {
      const parsed = parsePluginRevision(revision);
      if (parsed) {
        assetPath += '?version=' + encodeURIComponent(parsed.version)
          + '&updatedAt=' + encodeURIComponent(parsed.updatedAt)
          + '&capabilities=' + encodeURIComponent(parsed.capabilities);
      }
    }
    const asset = await startupRead(signal => coreGet(assetPath, { signal }));
    if (state.removed || isStale()) {
      const disabledError = new Error('插件已停用');
      disabledError.code = 'PLUGIN_DISABLED';
      throw disabledError;
    }
    if (revision) {
      const validMeta = typeof asset?.version === 'string'
        && typeof asset?.updatedAt === 'string'
        && Array.isArray(asset?.capabilities)
        && pluginRevisionOf(asset) === revision;
      if (!validMeta || !isLocalRevisionCurrent(id, revision)) {
        throw makeRevisionMismatchError();
      }
    }
    const lifetime = hudLifecycle?.signal;
    const loaded = await module.loadPluginModule(asset?.source || '', requiredExport);
    lifetime?.throwIfAborted();
    if (state.removed || isStale()) {
      const disabledError = new Error('插件已停用');
      disabledError.code = 'PLUGIN_DISABLED';
      throw disabledError;
    }
    if (revision && !isLocalRevisionCurrent(id, revision)) {
      throw makeRevisionMismatchError();
    }
    state.pluginAssets.set(key, loaded);
    return loaded;
  }

  async function loadPluginRawAsset(id, entryPath, revision = '') {
    const key = id + '/' + entryPath + '/raw' + (revision ? '/' + revision : '');
    if (revision && !isLocalRevisionCurrent(id, revision)) {
      throw makeRevisionMismatchError();
    }
    if (state.pluginAssets.has(key)) return state.pluginAssets.get(key);
    let assetPath = '/plugins/' + encodeURIComponent(id) + '/assets/' + entryPath.split('/').map(encodeURIComponent).join('/');
    if (revision) {
      const parsed = parsePluginRevision(revision);
      if (parsed) {
        assetPath += '?version=' + encodeURIComponent(parsed.version)
          + '&updatedAt=' + encodeURIComponent(parsed.updatedAt)
          + '&capabilities=' + encodeURIComponent(parsed.capabilities);
      }
    }
    const asset = await startupRead(signal => coreGet(assetPath, { signal }));
    if (state.removed || isStale()) {
      const disabledError = new Error('插件已停用');
      disabledError.code = 'PLUGIN_DISABLED';
      throw disabledError;
    }
    if (revision) {
      const validMeta = typeof asset?.version === 'string'
        && typeof asset?.updatedAt === 'string'
        && Array.isArray(asset?.capabilities)
        && pluginRevisionOf(asset) === revision;
      if (!validMeta || !isLocalRevisionCurrent(id, revision)) {
        throw makeRevisionMismatchError();
      }
    }
    const source = typeof asset?.source === 'string' ? asset.source : '';
    if (!source.trim()) {
      throw new Error('沙箱插件入口是空文件');
    }
    state.pluginAssets.set(key, source);
    return source;
  }

  async function loadPluginStaticAsset(
    id,
    assetPath,
    callOptions,
  ) {
    const cleaned = typeof assetPath === 'string' ? assetPath.trim() : '';
    if (!cleaned || !cleaned.startsWith('assets/') || cleaned.includes('\\') || cleaned.includes('..') || cleaned.includes('?') || cleaned.includes('#')) {
      throw new Error('插件静态资源路径无效');
    }
    const revision = state.pluginRevisions.get(id) || state.pluginActivating?.get(id)?.revision || '';
    const key = id + '/' + cleaned + '/static' + (revision ? '/' + revision : '');
    if (state.pluginAssets.has(key)) return state.pluginAssets.get(key);
    let urlPath = '/plugins/' + encodeURIComponent(id) + '/assets/' + cleaned.split('/').map(encodeURIComponent).join('/');
    if (revision) {
      const parsed = parsePluginRevision(revision);
      if (parsed) {
        urlPath += '?version=' + encodeURIComponent(parsed.version)
          + '&updatedAt=' + encodeURIComponent(parsed.updatedAt)
          + '&capabilities=' + encodeURIComponent(parsed.capabilities);
      }
    }
    const asset = await coreGet(urlPath, { signal: callOptions?.signal });
    if (state.removed || isStale()) {
      const disabledError = new Error('插件已停用');
      disabledError.code = 'PLUGIN_DISABLED';
      throw disabledError;
    }
    if (revision) {
      const validMeta = typeof asset?.version === 'string'
        && typeof asset?.updatedAt === 'string'
        && Array.isArray(asset?.capabilities)
        && pluginRevisionOf(asset) === revision;
      if (!validMeta || !isLocalRevisionCurrent(id, revision)) {
        throw makeRevisionMismatchError();
      }
    }
    const result = {
      source: typeof asset?.source === 'string' ? asset.source : '',
      encoding: asset?.encoding === 'base64' ? 'base64' : 'utf8',
    };
    state.pluginAssets.set(key, result);
    return result;
  }

  async function syncPlugins(syncOpts) {
    if (state.removed || isStale()) return;
    let pendingActivations = null;
    const step = reconcileChain.then(async () => {
      if (state.removed || isStale()) return;
      const result = await reconcilePlugins();
      pendingActivations = result?.pendingActivations || null;
    });
    reconcileChain = step.catch(() => {});
    state.pluginSyncStep = step;
    step.finally(() => {
      if (state.pluginSyncStep === step) state.pluginSyncStep = null;
    }).catch(() => {});
    await step;
    if (!pendingActivations) return;
    const waitMs = syncOpts?.waitForActivationMs;
    if (typeof waitMs !== 'number' || !Number.isFinite(waitMs) || waitMs < 0) {
      await pendingActivations;
      return;
    }
    (pendingActivations).catch(() => {});
    if (waitMs <= 0) return;
    let timer;
    try {
      await Promise.race([
        pendingActivations,
        new Promise(resolve => {
          timer = setTimeout(resolve, waitMs);
          (timer)?.unref?.();
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  }

  async function reconcilePlugins() {
    if (state.removed || isStale()) return;
    let list = null;
    try {
      list = await startupRead(signal => coreGet('/plugins', { signal }));
      if (!Array.isArray(list?.items)) {
        retrySync();
        return;
      }
    } catch (error) {
      console.warn('plugin list unavailable', error?.message || error);
      if (error?.code === 'PLUGIN_STARTUP_UNAVAILABLE') retrySync();
      return;
    }
    if (state.removed || isStale()) return;
    const safeMode = Boolean(list?.safeMode);
    state.safeMode = safeMode;
    const items = list?.items || [];
    state.pluginList = items;
    const nextListSignature = (safeMode ? 'safe=1\n' : 'safe=0\n') + items
      .map(item => `${item.id}|${item.enabled ? 1 : 0}|${item.state || ''}|${pluginRevisionOf(item)}|${typeof item.revision === 'number' ? item.revision : ''}`)
      .join('\n');
    const listChanged = state.pluginListSignature !== nextListSignature;
    state.pluginListSignature = nextListSignature;
    const enabled = safeMode
      ? []
      : items.filter(plugin => plugin.enabled && (options.surface !== 'plugin' || plugin.id === options.pluginId));
    if (!enabled.length) {
      const hadLiveState = Boolean(
        state.plugins
        || state.pluginReleases.size
        || state.pluginActivating?.size
        || state.pluginSettings.size
        || state.pluginSettingsRequests?.size,
      );
      for (const entry of [...(state.pluginActivating?.values() || [])]) entry.cancel();
      state.pluginActivating?.clear();
      for (const [reqId, req] of [...(state.pluginSettingsRequests?.entries() || [])]) {
        if (req.waitingForActivation || req.loadingAsset) {
          if (state.pluginReleases.has(reqId)) {
            if (!req.unmountedError) req.unmountedError = makePluginDisabledError('插件未运行，无法打开设置页');
            req.cancelled = true;
            req.disposeOwned?.();
            state.pluginSettingsRequests.delete(reqId);
          }
          continue;
        }
        if (!req.unmountedError) req.unmountedError = makePluginDisabledError('插件未运行或宿主已卸载');
        req.cancelled = true;
        req.disposeOwned?.();
        state.pluginSettingsRequests.delete(reqId);
      }
      for (const release of [...state.pluginSettings.values()]) release.dispose();
      state.pluginSettings.clear();
      for (const release of [...state.pluginReleases.values()]) release();
      state.pluginReleases.clear();
      closePluginHostWindows();
      state.pluginRevisions.clear();
      state.pluginCoreRevisions?.clear();
      state.pluginActivationErrors?.clear();
      state.pluginTokens.clear();
      state.pluginAssets.clear();
      state.plugins?.dispose();
      state.plugins = null;
      const leftoverFloating = document.querySelector('#ekdp-floating-layer');
      if (leftoverFloating && leftoverFloating.children.length === 0) leftoverFloating.remove();
      syncProviderEnhanceBridge(state, options.surface || 'host', options.pluginId);
      if (!shouldWatchActiveSession(state)) {
        void syncActiveSessionWatch('');
      }
      if (listChanged || hadLiveState) notifyPluginBridgeListeners();
      return;
    }
    if (!state.plugins) {
      state.plugins = module.createPluginRuntime({
        slots: pluginSlots,
        request: pluginRequest,
        kitStylesText: module.UI_KIT_STYLES,
        host: {
          version: list?.coreVersion,
          features: [...new Set([...(list?.coreFeatures ?? []), ...(options.nativeFeatures ?? [])])],
        },
        surface: options.surface === 'plugin' ? 'popout' : 'host',
        instanceId: options.instanceId,
        activationTimeoutMs,
        faultBreaker,
        onFault: (id, error, decision, meta) => reportFault(id, error, decision.fatal, meta),
        onSyncRequired: () => syncPlugins(),
        entryHost: pluginEntryHost,
        sidebarNavHost: pluginSidebarNavHost,
        mainAreaHost: pluginMainAreaHost,
        rightPanelHost: pluginRightPanelHost,
        settingsSlotHost: pluginSettingsSlotHost,
        layoutHost: options.surface === 'plugin' ? { acquireSidebarCollapse: () => ({ dispose: () => {} }) } : pluginLayoutHost,
        browserHost,
        windowHost: pluginWindowHost,
        commandHost: windowsLoopback ? undefined : pluginCommandHost,
        onPluginSettingsSaved: createPluginSettingsSavedNotifier({
          windowsLoopback,
          nativeFeatures: options.nativeFeatures,
          request: (action, payload) => transport.request(action, payload),
        }),
        platformLimitations: list?.platformLimitations || [],
        pickFiles: async () => (await transport.request('host.pickFiles', {})) || [],
        pickDirectory: async (opts) => ((await transport.request('host.pickDirectory', opts || {}))?.path) || null,
        openSettings: async (tab) => { await openSettings(tab || ''); },
        openSessionBeside: options.surface === 'host' && deps.mountSessions ? async (id, source) => {
          if (state.removed || isStale() || state.safeMode || activeSession() !== source) throw new Error('当前会话不可用，请重新选择');
          if (!state.features.multiSession) throw new Error('请先在 KimiCode+ 设置中开启「会话并排」');
          if (!state.sessionHandle) return deps.mountSessions([id]);
          if (!state.addBeside) throw new Error('并排会话尚未就绪');
          state.addBeside(id);
        } : undefined,
        openSession: async (id, callOptions) => {
          await transport.request('host.openSession', { id }, callOptions);
        },
        authorizeSandboxUserAction: (() => {
          let confirmPending = false;
          return async (req) => {
            if (req.signal?.aborted) return false;
            const active = document.activeElement;
            const isExactIframe = Boolean(req.iframe && active === req.iframe);
            const navActivation = (navigator).userActivation;
            const hasGesture = navActivation?.isActive === true;
            if (!isExactIframe || !hasGesture) {
              return false;
            }
            if (req.action === 'copyText') {
              return true;
            }
            if (confirmPending || !document.body) return false;
            confirmPending = true;
            return new Promise(resolve => {
              const overlay = markSelfManaged(document.createElement('div'));
              overlay.setAttribute('role', 'dialog');
              overlay.setAttribute('aria-modal', 'true');
              overlay.style.cssText = 'position:fixed;inset:0;z-index:2147483640;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,0.45);';
              const card = markSelfManaged(document.createElement('div'));
              card.style.cssText = 'width:min(380px,90vw);padding:16px;border-radius:10px;background:var(--color-bg-elevated,#1f2329);color:var(--color-text,#f2f4f8);border:1px solid var(--color-border,rgba(255,255,255,0.14));box-shadow:0 12px 32px rgba(0,0,0,0.4);font-size:13px;line-height:1.5;';
              const heading = markSelfManaged(document.createElement('div'));
              heading.style.cssText = 'font-weight:600;font-size:14px;margin-bottom:8px;';
              heading.textContent = '允许插件导出文件？';
              const detail = markSelfManaged(document.createElement('div'));
              detail.style.cssText = 'margin-bottom:14px;opacity:0.88;word-break:break-all;';
              const sizeKB = req.bytes >= 1024 ? `${(req.bytes / 1024).toFixed(1)} KiB` : `${req.bytes} B`;
              detail.textContent = `插件 ${req.pluginId} 请求导出 ${req.filename || 'export.txt'}（${req.mimeType || 'text/plain'}，${sizeKB}）。`;
              const actions = markSelfManaged(document.createElement('div'));
              actions.style.cssText = 'display:flex;justify-content:flex-end;gap:8px;';
              const cancelBtn = markSelfManaged(document.createElement('button'));
              cancelBtn.type = 'button';
              cancelBtn.textContent = '取消';
              cancelBtn.style.cssText = 'padding:6px 12px;border-radius:6px;border:1px solid var(--color-border,rgba(255,255,255,0.18));background:transparent;color:inherit;cursor:pointer;';
              const okBtn = markSelfManaged(document.createElement('button'));
              okBtn.type = 'button';
              okBtn.textContent = '确认保存';
              okBtn.style.cssText = 'padding:6px 12px;border-radius:6px;border:none;background:var(--color-accent,#3b82f6);color:#fff;cursor:pointer;font-weight:500;';
              let settled = false;
              const finish = (allowed) => {
                if (settled) return;
                settled = true;
                confirmPending = false;
                window.removeEventListener('keydown', onKeyDown, true);
                req.signal?.removeEventListener?.('abort', onAbort);
                overlay.remove();
                resolve(allowed);
              };
              const onAbort = () => finish(false);
              const onKeyDown = (event) => {
                if (event.key === 'Escape') {
                  event.preventDefault();
                  finish(false);
                }
              };
              cancelBtn.addEventListener('click', () => finish(false));
              okBtn.addEventListener('click', () => finish(true));
              overlay.addEventListener('click', event => {
                if (event.target === overlay) finish(false);
              });
              window.addEventListener('keydown', onKeyDown, true);
              req.signal?.addEventListener?.('abort', onAbort, { once: true });
              actions.append(cancelBtn, okBtn);
              card.append(heading, detail, actions);
              overlay.append(card);
              document.body.append(overlay);
              if (req.signal?.aborted) {
                finish(false);
                return;
              }
              okBtn.focus();
            });
          };
        })(),
        activeSession,
        readAsset: loadPluginStaticAsset,
      });
    }
    const currentSession = activeSession();
    if (currentSession && shouldWatchActiveSession(state) && state.watchedSession !== currentSession) {
      void syncActiveSessionWatch(currentSession);
    }
    const pluginRevision = (plugin) => pluginRevisionOf(plugin);
    const pluginCoreRev = (plugin) => coreRevisionOf(plugin);
    const pluginCoreRevisions = (state.pluginCoreRevisions ||= new Map());
    const wanted = new Map(enabled.map(plugin => [plugin.id, plugin]));
    let removedOrChanged = false;
    for (const id of [...state.pluginReleases.keys()]) {
      const next = wanted.get(id);
      if (
        next
        && state.pluginRevisions.get(id) === pluginRevision(next)
        && pluginCoreRevisions.get(id) === pluginCoreRev(next)
      ) continue;
      removedOrChanged = true;
      const pendingSettings = state.pluginSettingsRequests?.get(id);
      if (pendingSettings) {
        const keepWaiting = Boolean(
          next
          && (pendingSettings.waitingForActivation || pendingSettings.loadingAsset)
          && (!pendingSettings.matchesPlugin || pendingSettings.matchesPlugin(next)),
        );
        if (!keepWaiting) {
          if (!pendingSettings.unmountedError) {
            if (!next) {
              const disabledError = new Error(
                (pendingSettings.waitingForActivation || pendingSettings.loadingAsset)
                  ? '插件未运行，无法打开设置页'
                  : '插件未运行或宿主已卸载',
              );
              disabledError.code = 'PLUGIN_DISABLED';
              pendingSettings.unmountedError = disabledError;
            } else {
              const mismatchError = new Error('插件未运行或宿主已卸载：插件版本已更新，正在同步最新版本');
              mismatchError.code = 'PLUGIN_REVISION_MISMATCH';
              pendingSettings.unmountedError = mismatchError;
            }
          }
          pendingSettings.cancelled = true;
          pendingSettings.disposeOwned?.();
          state.pluginSettingsRequests.delete(id);
        }
      }
      state.pluginSettings.get(id)?.dispose();
      state.pluginSettings.delete(id);
      state.pluginReleases.get(id)?.();
      state.pluginReleases.delete(id);
      closePluginHostWindows(id);
      state.pluginRevisions.delete(id);
      state.pluginCoreRevisions?.delete(id);
      state.pluginActivationErrors?.delete(id);
      state.pluginTokens.delete(id);
      state.faultBreaker?.reset(id);
      for (const key of [...state.pluginAssets.keys()]) {
        if (key.startsWith(id + '/')) state.pluginAssets.delete(key);
      }
    }
    const pluginActivating = (state.pluginActivating ||= new Map());
    for (const [id, activatingEntry] of [...pluginActivating.entries()]) {
      const next = wanted.get(id);
      if (
        next
        && activatingEntry.revision === pluginRevision(next)
        && activatingEntry.coreRevision === pluginCoreRev(next)
      ) continue;
      activatingEntry.cancel();
      pluginActivating.delete(id);
      closePluginHostWindows(id);
      state.pluginCoreRevisions?.delete(id);
      state.pluginActivationErrors?.delete(id);
      state.pluginTokens.delete(id);
      state.faultBreaker?.reset(id);
      for (const key of [...state.pluginAssets.keys()]) {
        if (key.startsWith(id + '/')) state.pluginAssets.delete(key);
      }
    }
    const shouldStartEagerly = (plugin) => {
      if (typeof module.shouldActivateOnStartup === 'function') {
        return module.shouldActivateOnStartup(plugin?.activationEvents);
      }
      return !Array.isArray(plugin?.activationEvents)
        || plugin.activationEvents.length === 0
        || plugin.activationEvents.includes('onStartup');
    };
    const activationTasks = [];
    let registeredLazy = false;
    for (const plugin of enabled) {
      if (state.removed || isStale() || !state.plugins) return;
      if (state.pluginReleases.has(plugin.id)) continue;
      const revision = pluginRevision(plugin);
      if (windowsLoopback && plugin.executionMode === 'sandbox') {
        const sandboxErr = new Error(
          'Windows 兼容接入模式缺少 Electron 主进程导航隔离（will-frame-navigate），已阻止挂载沙箱插件；请从 KimiCode+ 入口重新打开 Kimi Code 切换至主进程桥接模式。',
        );
        sandboxErr.code = 'PLATFORM_UNSUPPORTED';
        (state.pluginActivationErrors ||= new Map()).set(plugin.id, { revision, error: sandboxErr });
        continue;
      }
      const coreRev = pluginCoreRev(plugin);
      if (pluginActivating.get(plugin.id)?.revision === revision && pluginActivating.get(plugin.id)?.coreRevision === coreRev) continue;
      const runtime = state.plugins;
      if (!shouldStartEagerly(plugin) && typeof runtime.registerLazy === 'function') {
        const hasLazyCommands = Array.isArray(plugin.contributes?.commands)
          && plugin.contributes.commands.length > 0
          && Array.isArray(plugin.capabilities)
          && plugin.capabilities.includes('commands');
        state.pluginRevisions.set(plugin.id, revision);
        state.pluginCoreRevisions?.set(plugin.id, coreRev);
        const isLazyRevCurrent = () => (
          !state.removed
          && !isStale()
          && state.plugins === runtime
          && state.pluginRevisions.get(plugin.id) === revision
          && (!state.pluginCoreRevisions || state.pluginCoreRevisions.get(plugin.id) === coreRev)
        );
        const ensureLazyToken = async () => {
          if (!isLazyRevCurrent()) {
            const err = new Error('插件版本已变更，请重新同步');
            err.code = 'PLUGIN_REVISION_MISMATCH';
            throw err;
          }
          const cached = state.pluginTokens.get(plugin.id);
          if (cached) return cached;
          const tokenResponse = plugin.token
            ? { token: plugin.token }
            : await startupRead(signal => corePost('/plugins/' + encodeURIComponent(plugin.id) + '/token', {}, { signal }));
          if (!isLazyRevCurrent()) {
            const err = new Error('插件版本已变更，请重新同步');
            err.code = 'PLUGIN_REVISION_MISMATCH';
            throw err;
          }
          const token = tokenResponse?.token;
          if (!token) throw new Error('插件令牌不可用');
          state.pluginTokens.set(plugin.id, token);
          return token;
        };
        let preloadedToken = plugin.token || state.pluginTokens.get(plugin.id) || '';
        if (preloadedToken) {
          state.pluginTokens.set(plugin.id, preloadedToken);
        } else if (hasLazyCommands) {
          try {
            preloadedToken = await ensureLazyToken();
          } catch (error) {
            if (!state.removed && !isStale()) {
              noteFault(plugin.id, error, { token: preloadedToken || '', revision: coreRev, localRevision: revision });
            }
          }
        }
        if (!isLazyRevCurrent()) continue;
        const isSandboxPlugin = plugin.executionMode === 'sandbox';
        const lazyHandle = runtime.registerLazy({
          id: plugin.id,
          version: plugin.version,
          apiVersion: plugin.apiVersion,
          revision: coreRev,
          granted: plugin.capabilities || [],
          token: preloadedToken || undefined,
          resolveToken: hasLazyCommands && !preloadedToken ? ensureLazyToken : undefined,
          contributes: plugin.contributes,
          activationEvents: plugin.activationEvents,
          executionMode: isSandboxPlugin ? 'sandbox' : 'inline',
          async load() {
            const token = await ensureLazyToken();
            if (isSandboxPlugin) {
              if (!plugin.entry?.frame) {
                throw new Error('沙箱插件缺少 entry.frame');
              }
              const framePath = module.pluginEntryPath(plugin.entry.frame);
              const frameSource = await loadPluginRawAsset(plugin.id, framePath, revision);
              return { frameSource, token };
            }
            const entryPath = module.pluginEntryPath(plugin.entry?.renderer || 'renderer.js');
            const entry = await loadPluginAsset(plugin.id, entryPath, 'activate', revision);
            return { module: entry, token };
          },
        });
        state.pluginReleases.set(plugin.id, () => {
          lazyHandle.dispose();
          runtime.deactivate(plugin.id);
        });
        state.pluginActivationErrors?.delete(plugin.id);
        registeredLazy = true;
        continue;
      }
      let cancelReject = null;
      const cancelPromise = new Promise((_, reject) => { cancelReject = reject; });
      cancelPromise.catch(() => {});
      const activatingEntry = {
        revision,
        coreRevision: coreRev,
        token: '',
        runtime,
        cancelled: false,
        promise: null,
        cancel() {
          if (activatingEntry.cancelled) return;
          activatingEntry.cancelled = true;
          activatingEntry.runtime?.deactivate(plugin.id);
          const disabledError = new Error('插件已停用');
          disabledError.code = 'PLUGIN_DISABLED';
          cancelReject?.(disabledError);
        },
      };
      pluginActivating.set(plugin.id, activatingEntry);
      const task = (async () => {
        try {
          const tokenPromise = plugin.token
            ? Promise.resolve({ token: plugin.token })
            : startupRead(signal => corePost('/plugins/' + encodeURIComponent(plugin.id) + '/token', {}, { signal }));
          tokenPromise.catch(() => {});
          const token = (await Promise.race([tokenPromise, cancelPromise]))?.token;
          if (activatingEntry.cancelled || pluginActivating.get(plugin.id) !== activatingEntry) {
            const disabledError = new Error('插件已停用');
            disabledError.code = 'PLUGIN_DISABLED';
            throw disabledError;
          }
          if (state.removed || isStale() || !state.plugins) return;
          if (!token) return;
          activatingEntry.token = token;
          state.pluginTokens.set(plugin.id, token);
          const isSandboxPlugin = plugin.executionMode === 'sandbox';
          if (isSandboxPlugin && !plugin.entry?.frame) {
            throw new Error('沙箱插件缺少 entry.frame');
          }
          const entryPath = module.pluginEntryPath(
            isSandboxPlugin ? plugin.entry.frame : (plugin.entry?.renderer || 'renderer.js'),
          );
          const assetKey = plugin.id + '/' + entryPath + (isSandboxPlugin ? '/raw' : '/activate') + (revision ? '/' + revision : '');
          const assetPromise = Promise.resolve(
            isSandboxPlugin
              ? loadPluginRawAsset(plugin.id, entryPath, revision)
              : loadPluginAsset(plugin.id, entryPath, 'activate', revision),
          );
          assetPromise.then(() => {
            if (activatingEntry.cancelled && pluginActivating.get(plugin.id)?.revision !== revision && state.pluginRevisions.get(plugin.id) !== revision) {
              state.pluginAssets.delete(assetKey);
            }
          }, () => {});
          let loadTimer;
          const loadTimeoutPromise = new Promise((_, reject) => {
            loadTimer = setTimeout(() => {
              const timeoutError = new Error(`插件 ${plugin.id} 模块加载超过 ${activationTimeoutMs}ms 未完成`);
              timeoutError.code = 'PLUGIN_ACTIVATION_TIMEOUT';
              reject(timeoutError);
            }, activationTimeoutMs);
            (loadTimer)?.unref?.();
          });
          let entry;
          try {
            entry = await Promise.race([assetPromise, cancelPromise, loadTimeoutPromise]);
          } finally {
            clearTimeout(loadTimer);
          }
          if (activatingEntry.cancelled || pluginActivating.get(plugin.id) !== activatingEntry) {
            const disabledError = new Error('插件已停用');
            disabledError.code = 'PLUGIN_DISABLED';
            throw disabledError;
          }
          if (state.removed || isStale() || !state.plugins) return;
          const activatePromise = Promise.resolve(
            isSandboxPlugin
              ? runtime.activate(null, {
                id: plugin.id,
                version: plugin.version,
                apiVersion: plugin.apiVersion,
                revision: coreRev,
                granted: plugin.capabilities || [],
                token,
                contributes: plugin.contributes,
                activationEvents: plugin.activationEvents,
                executionMode: 'sandbox',
                frameSource: String(entry),
              })
              : runtime.activate(entry, {
                id: plugin.id,
                version: plugin.version,
                apiVersion: plugin.apiVersion,
                revision: coreRev,
                granted: plugin.capabilities || [],
                token,
                contributes: plugin.contributes,
                activationEvents: plugin.activationEvents,
                executionMode: 'inline',
              }),
          );
          activatePromise.catch(() => {});
          await Promise.race([activatePromise, cancelPromise]);
          if (activatingEntry.cancelled || pluginActivating.get(plugin.id) !== activatingEntry) {
            const disabledError = new Error('插件已停用');
            disabledError.code = 'PLUGIN_DISABLED';
            throw disabledError;
          }
          if (state.removed || isStale() || state.plugins !== runtime) {
            runtime.deactivate(plugin.id);
            return;
          }
          state.pluginReleases.set(plugin.id, () => runtime.deactivate(plugin.id));
          state.pluginRevisions.set(plugin.id, pluginRevision(plugin));
          state.pluginCoreRevisions?.set(plugin.id, coreRev);
          state.pluginActivationErrors?.delete(plugin.id);
        } catch (error) {
          if (state.removed || isStale()) return;
          const revisionMismatch = error?.code === 'PLUGIN_REVISION_MISMATCH';
          const cancelled = activatingEntry.cancelled || error?.code === 'PLUGIN_DISABLED' || revisionMismatch;
          if (!cancelled) {
            (state.pluginActivationErrors ||= new Map()).set(plugin.id, { revision, error });
            if (error?.code === 'PLUGIN_STARTUP_UNAVAILABLE') {
              retrySync();
            } else {
              noteActivationFault(plugin.id, error, {
                token: activatingEntry.token || '',
                revision: coreRev,
                localRevision: revision,
              });
            }
            if (error?.code === 'PLUGIN_ACTIVATION_TIMEOUT') {
              activatingEntry.cancel();
            }
          }
          if (pluginActivating.get(plugin.id) === activatingEntry) {
            state.pluginTokens.delete(plugin.id);
            state.pluginRevisions.delete(plugin.id);
            state.pluginCoreRevisions?.delete(plugin.id);
            for (const key of [...state.pluginAssets.keys()]) {
              if (key.startsWith(plugin.id + '/')) state.pluginAssets.delete(key);
            }
          }
          if (revisionMismatch && !activatingEntry.cancelled && !state.removed && !isStale()) {
            const resync = typeof syncPlugins === 'function' ? syncPlugins : state.syncPlugins;
            if (typeof resync === 'function') {
              void Promise.resolve().then(() => {
                if (state.removed || isStale()) return;
                return resync({ waitForActivationMs: 0 });
              }).catch(() => {});
            }
          }
        } finally {
          if (pluginActivating.get(plugin.id) === activatingEntry) {
            pluginActivating.delete(plugin.id);
          }
          if (!state.removed && !isStale() && typeof notifyPluginBridgeListeners === 'function') {
            notifyPluginBridgeListeners();
          }
        }
      })();
      activatingEntry.promise = task;
      activationTasks.push(task);
    }
    if (registeredLazy && typeof triggerVisibleSlots === 'function') {
      triggerVisibleSlots();
    }
    syncProviderEnhanceBridge(state, options.surface || 'host', options.pluginId);
    if ((removedOrChanged || (typeof listChanged === 'boolean' && listChanged)) && typeof notifyPluginBridgeListeners === 'function') {
      notifyPluginBridgeListeners();
    }
    const pendingActivations = Promise.all(activationTasks).then(() => {
      if (enabled.every(plugin => state.pluginReleases.has(plugin.id))) retryDelay = 500;
    });
    if (state.deferPluginActivations) return { pendingActivations };
    await pendingActivations;
    return undefined;
  }

  async function mountPluginSettings(
    id,
    element,
    mountOptions,
  ) {
    const signal = mountOptions?.signal;
    const expectedVersion = typeof mountOptions?.version === 'string' && mountOptions.version ? mountOptions.version : null;
    const expectedUpdatedAt = typeof mountOptions?.updatedAt === 'string' && mountOptions.updatedAt ? mountOptions.updatedAt : null;
    const expectedCaps = Array.isArray(mountOptions?.capabilities) ? mountOptions.capabilities.join(',') : null;
    const matchesExpectedPlugin = (item) => {
      if (!item || !item.enabled) return false;
      if (expectedVersion !== null && (item.version || '') !== expectedVersion) return false;
      if (expectedUpdatedAt !== null && (item.updatedAt || '') !== expectedUpdatedAt) return false;
      if (expectedCaps !== null && (Array.isArray(item.capabilities) ? item.capabilities.join(',') : '') !== expectedCaps) return false;
      return true;
    };
    const isDesiredActive = () => {
      const inst = state.plugins?.get(id);
      if (!inst) return false;
      const listed = (state.pluginList || []).find(item => item.id === id);
      if (!listed || !matchesExpectedPlugin(listed)) return false;
      const activeRev = state.pluginRevisions?.get(id);
      if (activeRev !== undefined && activeRev !== pluginRevisionOf(listed)) return false;
      if (state.pluginActivating?.has(id)) return false;
      return true;
    };
    const makeCancelledError = () => {
      const error = new Error('插件设置页挂载已取消');
      error.code = 'SETTINGS_MOUNT_CANCELLED';
      return error;
    };
    if (signal?.aborted) throw makeCancelledError();
    if (state.removed || isStale()) throw makeHostUnmountedError('插件宿主已卸载');

    const mountController = typeof AbortController === 'function' ? new AbortController() : null;
    const reqEntry = {
      seq: ++settingsMountSeq,
      cancelled: false,
      waitingForActivation: true,
      loadingAsset: false,
      matchesPlugin: matchesExpectedPlugin,
      unmountedError: null,
      release: null,
      disposed: false,
      disposeOwned: null,
      controller: mountController,
    };
    const prevReq = state.pluginSettingsRequests.get(id);
    if (prevReq) {
      prevReq.cancelled = true;
      prevReq.disposeOwned?.();
    }
    const prevRelease = state.pluginSettings.get(id);
    if (prevRelease) {
      state.pluginSettings.delete(id);
      prevRelease.dispose?.();
    }
    state.pluginSettingsRequests.set(id, reqEntry);

    const disposeOwned = () => {
      if (reqEntry.disposed) return;
      reqEntry.disposed = true;
      signal?.removeEventListener?.('abort', onAbort);
      if (mountController && !mountController.signal.aborted) {
        mountController.abort();
      }
      const owned = reqEntry.release;
      reqEntry.release = null;
      if (owned) {
        if (state.pluginSettings.get(id) === owned) state.pluginSettings.delete(id);
        owned.dispose?.();
      }
      if (state.pluginSettingsRequests.get(id) === reqEntry) {
        state.pluginSettingsRequests.delete(id);
      }
    };
    const onAbort = () => {
      reqEntry.cancelled = true;
      disposeOwned();
    };
    reqEntry.disposeOwned = disposeOwned;
    signal?.addEventListener?.('abort', onAbort, { once: true });

    const isCancelled = () => Boolean(
      reqEntry.cancelled
      || reqEntry.disposed
      || signal?.aborted
      || mountController?.signal.aborted
      || state.pluginSettingsRequests.get(id) !== reqEntry,
    );

    let active = null;
    const raceMountSignal = (promise) => {
      const resolveAbortError = () => {
        if (state.removed || isStale()) {
          return makeHostUnmountedError('插件未运行或宿主已卸载');
        }
        if (signal?.aborted) {
          return makeCancelledError();
        }
        if (reqEntry.unmountedError) {
          return reqEntry.unmountedError;
        }
        if (active && state.plugins?.get(id) !== active) {
          return reqEntry.loadingAsset
            ? makeRevisionMismatchError()
            : makeHostUnmountedError('插件未运行或宿主已卸载');
        }
        if (isCancelled()) {
          return makeCancelledError();
        }
        return null;
      };
      const immediateError = resolveAbortError();
      if (immediateError) return Promise.reject(immediateError);
      const ctrlSignal = mountController?.signal || signal || null;
      if (!ctrlSignal) return promise;
      let onCtrlAbort;
      const abortPromise = new Promise((_, reject) => {
        onCtrlAbort = () => reject(resolveAbortError() || makeCancelledError());
        ctrlSignal.addEventListener('abort', onCtrlAbort, { once: true });
      });
      const guarded = Promise.resolve(promise);
      guarded.catch(() => {});
      return Promise.race([guarded, abortPromise]).finally(() => {
        if (onCtrlAbort) ctrlSignal.removeEventListener('abort', onCtrlAbort);
      });
    };

    const abortOrUnmounted = () => {
      if (state.removed || isStale()) {
        return makeHostUnmountedError('插件未运行或宿主已卸载');
      }
      if (signal?.aborted) {
        return makeCancelledError();
      }
      if (reqEntry.unmountedError) {
        return reqEntry.unmountedError;
      }
      if (active && state.plugins?.get(id) !== active) {
        return makeHostUnmountedError('插件未运行或宿主已卸载');
      }
      if (isCancelled()) return makeCancelledError();
      return null;
    };

    const maxRevisionRetries = 2;
    let settingsModule = null;
    try {
      for (let attempt = 0; ; attempt += 1) {
        active = null;
        reqEntry.waitingForActivation = true;
        reqEntry.loadingAsset = false;
        if (!isDesiredActive()) {
          if (state.pluginSyncStep) {
            await raceMountSignal(state.pluginSyncStep.catch(() => {}));
          }
          if (state.removed || isStale()) throw makeHostUnmountedError('插件宿主已卸载');
          if (reqEntry.unmountedError) throw reqEntry.unmountedError;
          if (isCancelled()) throw makeCancelledError();

          if (!isDesiredActive()) {
            const listedNow = (state.pluginList || []).find(item => item.id === id);
            const wantRev = listedNow && matchesExpectedPlugin(listedNow) ? pluginRevisionOf(listedNow) : null;
            const activatingEntry = state.pluginActivating?.get(id);
            const activatingMatch = Boolean(wantRev && activatingEntry?.promise && activatingEntry.revision === wantRev);
            if (!activatingMatch && !state.plugins?.hasLazy?.(id)) {
              void syncPlugins({ waitForActivationMs: 0 }).catch(() => {});
              if (state.pluginSyncStep) {
                await raceMountSignal(state.pluginSyncStep.catch(() => {}));
              }
            }
          }
          if (state.removed || isStale()) throw makeHostUnmountedError('插件宿主已卸载');
          if (reqEntry.unmountedError) throw reqEntry.unmountedError;
          if (isCancelled()) throw makeCancelledError();

          while (!isDesiredActive()) {
            const activating = state.pluginActivating?.get(id);
            if (!activating?.promise) break;
            const listed = (state.pluginList || []).find(item => item.id === id);
            if (listed && !matchesExpectedPlugin(listed)) break;
            await raceMountSignal(activating.promise.catch(() => {}));
            if (state.removed || isStale()) throw makeHostUnmountedError('插件宿主已卸载');
            if (reqEntry.unmountedError) throw reqEntry.unmountedError;
            if (isCancelled()) throw makeCancelledError();
          }
        }

        reqEntry.waitingForActivation = false;
        if (state.removed || isStale()) throw makeHostUnmountedError('插件宿主已卸载');
        if (reqEntry.unmountedError) throw reqEntry.unmountedError;
        if (isCancelled()) throw makeCancelledError();

        const plugin = (state.pluginList || []).find(item => item.id === id);
        if (!plugin || !plugin.enabled) {
          throw makePluginDisabledError('插件未运行，无法打开设置页');
        }
        if (!matchesExpectedPlugin(plugin)) {
          throw makeRevisionMismatchError('插件版本已更新，正在同步最新版本');
        }
        const expectedRev = pluginRevisionOf(plugin);
        if (state.plugins?.hasLazy?.(id) && typeof state.plugins.ensureActivated === 'function') {
          const lazyFaultIdentity = capturePluginFaultIdentity(id);
          try {
            await raceMountSignal(state.plugins.ensureActivated(id));
          } catch (lazyErr) {
            if (state.removed || isStale()) throw makeHostUnmountedError('插件宿主已卸载');
            if (signal?.aborted || isCancelled()) throw makeCancelledError();
            noteActivationFault(id, lazyErr, lazyFaultIdentity);
            throw makeActivationFailedError(lazyErr);
          }
          if (state.removed || isStale()) throw makeHostUnmountedError('插件宿主已卸载');
          if (reqEntry.unmountedError) throw reqEntry.unmountedError;
          if (isCancelled()) throw makeCancelledError();
        }
        triggerSlotIfAvailable('settings');
        triggerSlotIfAvailable('settings-slot');
        active = state.plugins?.get(id) ?? null;
        if (!isDesiredActive() || !active) {
          const recorded = state.pluginActivationErrors?.get(id);
          const cause = recorded && (!recorded.revision || recorded.revision === expectedRev)
            ? recorded.error
            : null;
          throw makeActivationFailedError(cause);
        }
        const hasSchemaSettings = Boolean(plugin?.contributes?.settingsSchema?.fields?.length);
        const hasCustomSettings = Boolean(plugin?.entry?.settings) && plugin?.executionMode !== 'sandbox';
        const hasSandboxSettings = Boolean(
          plugin?.executionMode === 'sandbox'
          && plugin?.entry?.frame
          && Array.isArray(plugin?.capabilities)
          && plugin.capabilities.includes('ui:settings'),
        );
        if (!hasCustomSettings && !hasSchemaSettings && !hasSandboxSettings) throw new Error('这个插件没有设置页');

        if (!hasCustomSettings) {
          settingsModule = null;
          break;
        }

        try {
          reqEntry.loadingAsset = true;
          settingsModule = await raceMountSignal(
            loadPluginAsset(id, module.pluginEntryPath(plugin.entry.settings), 'renderSettings', pluginRevisionOf(plugin)),
          );
          reqEntry.loadingAsset = false;
          break;
        } catch (err) {
          reqEntry.loadingAsset = false;
          if (err?.code === 'PLUGIN_REVISION_MISMATCH' && attempt < maxRevisionRetries && !state.removed && !isStale() && !isCancelled()) {
            active = null;
            reqEntry.waitingForActivation = true;
            reqEntry.unmountedError = null;
            void syncPlugins({ waitForActivationMs: 0 }).catch(() => {});
            if (state.pluginSyncStep) {
              await raceMountSignal(state.pluginSyncStep.catch(() => {}));
            }
            if (state.removed || isStale()) throw makeHostUnmountedError('插件宿主已卸载');
            if (reqEntry.unmountedError) throw reqEntry.unmountedError;
            if (isCancelled()) throw makeCancelledError();
            continue;
          }
          throw err;
        }
      }
      const beforeMountError = abortOrUnmounted();
      if (beforeMountError) throw beforeMountError;

      const mountPromise = Promise.resolve().then(() => active.mountSettings(
        settingsModule,
        element,
        mountController ? { signal: mountController.signal } : undefined,
      ));
      mountPromise.then(lateRelease => {
        if (reqEntry.disposed || reqEntry.cancelled || state.removed || isStale() || state.plugins?.get(id) !== active) {
          lateRelease?.dispose?.();
        }
      }, () => {});
      let release;
      try {
        release = await raceMountSignal(mountPromise);
      } catch (mountErr) {
        if (state.removed || isStale()) {
          throw makeHostUnmountedError('插件未运行或宿主已卸载');
        }
        if (signal?.aborted) {
          throw makeCancelledError();
        }
        if (reqEntry.unmountedError) {
          throw reqEntry.unmountedError;
        }
        throw mountErr;
      }
      const afterMountError = abortOrUnmounted();
      if (afterMountError) {
        release?.dispose?.();
        throw afterMountError;
      }
      reqEntry.release = release;
      state.pluginSettings.set(id, release);
      return () => {
        disposeOwned();
      };
    } catch (error) {
      disposeOwned();
      throw error;
    }
  }

  publishedPlugins = {
    sync: syncPlugins,
    mountSettings: mountPluginSettings,
    invokeCommand: (target) => state.plugins?.invokeLocal?.(target) ?? Promise.resolve(undefined),
    list: () => state.pluginList || [],
    subscribe: (listener) => {
      if (typeof listener !== 'function') return () => {};
      pluginBridgeListeners.add(listener);
      return () => {
        pluginBridgeListeners.delete(listener);
      };
    },
  };
  window.__ekdPlugins = publishedPlugins;
  state.syncPlugins = syncPlugins;
  state.mountPluginSettings = mountPluginSettings;
  const stopHudPluginsWatch = hudLifecycle ? publishedPlugins.subscribe?.(hudLifecycle.update) : undefined;

  function dispose() {
    cancelPendingRetry();
    stopHudPluginsWatch?.();
    hudLifecycle?.dispose();
    for (const activating of [...state.pluginActivating.values()]) activating.cancel();
    state.pluginActivating.clear();
    const handoffKey = Symbol.for('ekdp.tweaks-remount-handoff.v1');
    const handoffHost = globalThis;
    const prevHandoff = handoffHost[handoffKey];
    const handoff = prevHandoff && typeof prevHandoff === 'object' ? prevHandoff : {};
    handoff.active = true;
    handoff.expiresAt = Date.now() + 8000;
    handoffHost[handoffKey] = handoff;
    try {
      for (const release of [...state.pluginReleases.values()]) release();
    } finally {
      handoff.active = false;
    }
    for (const entry of [...state.pluginPanels.values()]) entry.dispose?.();
    state.pluginPanels.clear();
    for (const handle of [...state.pluginMainAreas.values()]) handle.dispose();
    state.pluginMainAreas.clear();
    for (const slotEntry of [...state.pluginSettingsSlots.values()]) slotEntry.dispose?.();
    state.pluginSettingsSlots.clear();
    document.querySelector('#ekdp-floating-layer')?.remove();
    delete document.documentElement?.dataset?.ekdpMainPage;
    delete document.documentElement?.dataset?.ekdpDialogOpen;
    state.faultBreaker?.clear?.();
    state.pluginEntries.clear();
    state.pluginReleases.clear();
    state.pluginRevisions.clear();
    state.pluginCoreRevisions?.clear();
    state.pluginActivationErrors?.clear();
    for (const req of [...state.pluginSettingsRequests.values()]) {
      req.cancelled = true;
      req.disposeOwned?.();
    }
    state.pluginSettingsRequests.clear();
    for (const release of [...state.pluginSettings.values()]) release.dispose();
    state.pluginSettings.clear();
    state.browserNavListeners.clear();
    if (publishedBrowserNav && window.__ekdPluginBrowserNavigated === publishedBrowserNav) delete window.__ekdPluginBrowserNavigated;
    state.plugins?.dispose();
    state.plugins = null;
    state.providerEnhance?.setEnabled?.(false);
    state.providerEnhance?.clearDecorations?.();
    pluginBridgeListeners.clear();
    if (publishedPlugins && window.__ekdPlugins === publishedPlugins) delete window.__ekdPlugins;
  }

  return {
    hud: hudLifecycle,
    cancelPendingRetry,
    noteFault,
    noteActivationFault,
    triggerSlotIfAvailable,
    triggerVisibleSlots,
    syncPluginSettingsSlots,
    syncPluginPanelTab,
    activatePluginPanel,
    deactivatePluginPanel,
    syncPlugins,
    mountPluginSettings,
    getPublishedPlugins: () => publishedPlugins,
    getPublishedBrowserNav: () => publishedBrowserNav,
    dispose,
  };
}

function createPluginBrowserHost(
  transport,
  pluginToken,
  browserNavListeners = new Map(),
) {
  const pluginBrowserHost = {
    open: async (pluginId, viewId, url) => {
      const token = pluginToken(pluginId);
      await transport.request("browser.view.open", { token, viewId, url });
      return () => transport.request("browser.view.close", { token, viewId });
    },
    navigate: (pluginId, viewId, url) => transport.request("browser.view.navigate", { token: pluginToken(pluginId), viewId, url }),
    history: async (pluginId, viewId, operation) => Boolean((await transport.request("browser.view.history", { token: pluginToken(pluginId), viewId, operation }))?.changed),
    external: (pluginId, viewId) => transport.request("browser.view.external", { token: pluginToken(pluginId), viewId }).then(() => {}),
    bounds: (pluginId, viewId, bounds) => transport.request("browser.view.bounds", { token: pluginToken(pluginId), viewId, ...bounds }),
    extract: (pluginId, viewId) => transport.request("browser.view.extract", { token: pluginToken(pluginId), viewId }),
    adapter: (pluginId, viewId, adapter) => transport.request("browser.view.adapter", { token: pluginToken(pluginId), viewId, adapter }),
    onNavigate: (pluginId, viewId, listener) => {
      const key = pluginId + ':' + viewId;
      let set = browserNavListeners.get(key);
      if (!set) {
        set = new Set();
        browserNavListeners.set(key, set);
      }
      set.add(listener);
      return () => {
        set.delete(listener);
        if (set.size === 0) browserNavListeners.delete(key);
      };
    },
    close: (pluginId, viewId) => transport.request("browser.view.close", { token: pluginToken(pluginId), viewId }),
  };
  return pluginBrowserHost;
}
// `core.fetch` carries the request body as base64 (`bodyBase64`) and ignores a
// string `body`; that encoding lives in bridge-client.ts.

const REGISTRY_KEY = Symbol.for('ekdp.sidebar-tidy.v1');
const CONTEXT_KEY = Symbol.for('ekdp.sidebar-tidy.context');
const OBSERVER_KEY = Symbol.for('ekdp.dom-observer.v1');
const OWNERS_ATTR = 'data-ekdp-sidebar-tidy-owners';
const ACTIVE_CLASS = 'ksb-sidebar-tidy';
const TIDY_SELECTOR = 'aside.side';

const SIDEBAR_TIDY_CSS = `
html.ksb-sidebar-tidy aside.side .ch{position:relative;height:0;min-height:0;padding:0;overflow:visible}
html.ksb-sidebar-tidy aside.side .ch-brand{display:none}
html.ksb-sidebar-tidy aside.side .ch-collapse{position:absolute;top:12px;right:12px;z-index:2;pointer-events:auto;-webkit-app-region:no-drag}
html.ksb-sidebar-tidy aside.side .rc-dev{height:26px;margin:12px 46px 0 0;padding:0 0 0 8px}
html.ksb-sidebar-tidy aside.side .rc-dev-trigger{height:26px;padding:4px 8px}
html.ksb-sidebar-tidy aside.side .btn-wrap,html.ksb-sidebar-tidy aside.side .sidebar-actions{margin-top:8px}
html.ksb-sidebar-tidy aside.side:has(.ch .ch-collapse):not(:has(.rc-dev)) .btn-wrap,html.ksb-sidebar-tidy aside.side:has(.ch .ch-collapse):not(:has(.rc-dev)) .sidebar-actions{margin-top:10px;margin-right:44px}
html.ksb-sidebar-tidy aside.side .sidebar-actions .ui-kbd{display:none}
html.ksb-sidebar-tidy aside.side .ch:not(:has(.ch-collapse)){height:42px;min-height:42px;padding:0}
html.ksb-sidebar-tidy aside.side:has(.ch:not(:has(.ch-collapse))) .btn-wrap,html.ksb-sidebar-tidy aside.side:has(.ch:not(:has(.ch-collapse))) .sidebar-actions{margin-top:2px}
`;

function registryValue(key) {
  return (globalThis)[key];
}

function descendants(root, output = []) {
  for (const child of Array.from(root.children)) {
    output.push(child);
    descendants(child, output);
  }
  return output;
}

function sidebarTidyHeaderSafe(doc = document) {
  const header = doc.querySelector('aside.side .ch');
  if (!header) return true;
  const allowed = new Set();
  for (const selector of ['.ch-brand', '.ch-collapse']) {
    const element = header.querySelector(selector);
    if (!element) continue;
    for (let node = element; node && node !== header; node = node.parentElement) allowed.add(node);
    for (const descendant of descendants(element)) allowed.add(descendant);
  }
  return !descendants(header).some((element) => {
    if (allowed.has(element)) return false;
    if (typeof element.getBoundingClientRect === 'function') {
      const rect = element.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    }
    return !(element).hidden;
  });
}

function setOwners(root, owners) {
  if (owners.length > 0) root.setAttribute(OWNERS_ATTR, owners.join(','));
  else root.removeAttribute(OWNERS_ATTR);
}

function setActive(root, active) {
  if (root.classList.contains(ACTIVE_CLASS) === active) return;
  root.classList.toggle(ACTIVE_CLASS, active);
}

function observeSidebar(state) {
  if (![...state.owners.values()].some((registration) => registration.enabled)) {
    state.stopObservation?.();
    state.stopObservation = null;
    return;
  }
  if (state.stopObservation) return;
  const doc = document;
  if (!doc.documentElement || !doc.body) return;
  const observers = registryValue(OBSERVER_KEY);
  if (!observers) return;
  const evaluate = () => {
    if (![...state.owners.values()].some((registration) => registration.enabled) || doc.hidden === true || doc.visibilityState === 'hidden') return;
    state.active = sidebarTidyHeaderSafe(doc);
    setActive(doc.documentElement, state.active);
  };
  const onVisibility = () => evaluate();
  doc.addEventListener?.('visibilitychange', onVisibility);
  state.stopVisibility = () => doc.removeEventListener?.('visibilitychange', onVisibility);
  let sidebarDispose = null;
  let parentDispose = null;
  let mountDispose = null;
  const clearTargets = () => {
    sidebarDispose?.();
    parentDispose?.();
    mountDispose?.();
    sidebarDispose = null;
    parentDispose = null;
    mountDispose = null;
  };
  const rebind = () => {
    clearTargets();
    const sidebar = doc.querySelector(TIDY_SELECTOR);
    if (!sidebar) {
      state.active = false;
      setActive(doc.documentElement, false);
      // Directed wait only: a plain childList observer on body (no subtree)
      // wakes when the app shell mounts; deep re-insertion is picked up when
      // the owning plugin re-syncs its owner.
      mountDispose = observers.observe({ target: doc.body, childList: true }, () => {
        if (doc.querySelector(TIDY_SELECTOR)) rebind();
      });
      return;
    }
    sidebarDispose = observers.observe({
      target: sidebar,
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['class', 'style', 'hidden', 'aria-hidden'],
    }, evaluate);
    const parent = sidebar.parentElement;
    if (parent) parentDispose = observers.observe({ target: parent, childList: true }, rebind);
    evaluate();
  };
  state.stopObservation = () => {
    clearTargets();
    state.stopVisibility?.();
    state.stopVisibility = null;
  };
  rebind();
}

function syncState(state) {
  const root = document.documentElement;
  if (!root) return;
  if (![...state.owners.values()].some((registration) => registration.enabled)) {
    state.stopObservation?.();
    state.stopObservation = null;
    state.stopVisibility?.();
    state.stopVisibility = null;
    state.style?.remove();
    state.style = null;
    setActive(root, state.originalClass);
    if (state.originalOwners === null) root.removeAttribute(OWNERS_ATTR);
    else root.setAttribute(OWNERS_ATTR, state.originalOwners);
    state.active = false;
    return;
  }
  if (!state.style) {
    state.style = markSelfManaged(document.createElement('style'));
    state.style.dataset.ekdpSidebarTidy = '1';
    state.style.textContent = SIDEBAR_TIDY_CSS;
    document.head.append(state.style);
  }
  const owners = [...state.owners].filter(([, registration]) => registration.enabled).map(([owner]) => owner);
  setOwners(root, owners);
  if (document.hidden !== true && document.visibilityState !== 'hidden') {
    state.active = sidebarTidyHeaderSafe(document);
    setActive(root, state.active);
  }
  observeSidebar(state);
}

function createSidebarTidyService() {
  const state = {
    owners: new Map(),
    stopObservation: null,
    stopVisibility: null,
    style: null,
    active: false,
    originalClass: document.documentElement?.classList?.contains(ACTIVE_CLASS) === true,
    originalOwners: document.documentElement?.getAttribute?.(OWNERS_ATTR) ?? null,
  };
  return {
    version: 1,
    sync(owner, enabled) {
      if (typeof owner !== 'string' || !owner.trim() || owner.length > 64) throw new TypeError('sidebar tidy owner 无效');
      const key = owner.trim();
      let registration = state.owners.get(key);
      if (!registration) {
        registration = { enabled: false, release: () => {} };
        state.owners.set(key, registration);
      }
      const wasEnabled = registration.enabled;
      if (wasEnabled && enabled !== true) {
        registration.release();
        return () => {};
      }
      registration.enabled = enabled === true;
      syncState(state);
      if (wasEnabled || !registration.enabled) return registration.release;
      let disposed = false;
      const release = () => {
        if (disposed) return;
        disposed = true;
        if (state.owners.get(key) !== registration) return;
        state.owners.delete(key);
        syncState(state);
      };
      registration.release = release;
      return release;
    },
  };
}

function installSidebarTidyService() {
  const target = globalThis;
  const context = (globalThis).window ?? target;
  const existing = target[REGISTRY_KEY];
  if (existing?.version === 1 && typeof existing.sync === 'function' && existing[CONTEXT_KEY] === context) return existing;
  const service = createSidebarTidyService();
  Object.defineProperty(service, CONTEXT_KEY, { value: context });
  Object.defineProperty(target, REGISTRY_KEY, { value: service, configurable: true, enumerable: false, writable: false });
  return service;
}

function createPopoutRoot(hud) {
  const root = markSelfManaged(document.createElement('div'));
  root.style.cssText = 'height:100vh;min-height:0;overflow:hidden';
  if (hud) root.dataset.ekdpHud = 'true';
  return root;
}

async function installNativeRenderer(options) {
  const nativeHud = isNativeHud(options);
  const domObserver = installSharedDOMObserver(MutationObserver);
  installSidebarTidyService();
  const session = createInstallSession();
  const { freeze, installCtrl, mySeq, isStale, pendingUI, teardownDone } = session;
  // Bootstrap assigns a persistent monotonic theme epoch per host bind (see
  // internal/desktop/assets/bootstrap.js); old cores omit it, so the install
  // seq keeps the payload stamped in that case.
  const themeEpoch = Number.isFinite(options.themeEpoch) ? Math.trunc(Number(options.themeEpoch)) : mySeq;
  await teardownDone;
  if (isStale()) return { status: 'removed', surface: options.surface || 'host', domRevision: 1 };

  const bridge = createBridgeTransport(options);
  const { transport, nativeStringify } = bridge;

  const loaded = await loadHostModule(options.moduleSource, isStale);
  if (!loaded) return { status: 'removed', surface: options.surface || 'host', domRevision: 1 };
  const { module, moduleURL } = loaded;

  const channel = module.createEventChannel(transport);
  const state = {
    module,
    request: transport.request,
    channel,
    features: { multiSession: false },
    handles: new Set(),
    entryMount: null,
    sidebarRefs: 0,
    sidebarCollapsed: null,
    observer: null,
    ensureFrame: null,
    ensureCancel: null,
    sessionContainer: null,
    sessionHeader: null,
    sessionHeaderObserver: null,
    sessionHostElement: null,
    sessionHandle: null,
    sessionRelease: null,
    sessionSidebarRelease: null,
    picker: null,
    providerEnhance: null,
    settingsDialog: null,
    settingsList: null,
    settingsBody: null,
    settingsTabs: new Map(),
    settingsHost: null,
    settingsHandle: null,
    settingsActiveTab: null,
    settingsRelease: null,
    settingsObserver: null,
    updateStatus: null,
    pluginUpdates: [],
    pluginUpdateBusy: false,
    pluginUpdateNote: '',
    pluginUpdateError: '',
    updatePill: null,
    updatePopover: null,
    updateOutside: null,
    updateKeydown: null,
    updatePillDigest: '',
    updatePainted: null,
    unsubscribeUpdate: null,
    officialSections: new Map(),
    officialAuthRefresh: null,
    officialPluginsTabActive: false,
    officialPluginsTabPending: false,
    officialPluginsPanel: null,
    officialPluginsSeg: null,
    officialPluginsTabBtn: null,
    officialPluginsSegClick: null,
    seenSchedulerNotifyTags: new Set(),
    unsubscribeSchedule: null,
    unsubscribeConfig: null,
    unsubscribeAccounts: null,
    removed: false,
    pluginEntries: new Map(),
    pluginSidebarNav: new Map(),
    pluginPanels: new Map(),
    pluginMainAreas: new Map(),
    pluginSettingsSlots: new Map(),
    faultBreaker: null,
    activePluginPanel: null,
    panelContract: null,
    plugins: null,
    popoutRoot: null,
    pluginReleases: new Map(),
    pluginRevisions: new Map(),
    pluginCoreRevisions: new Map(),
    pluginActivating: new Map(),
    kitStyles: null,
    pluginSyncStep: null,
    deferPluginActivations: true,
    pluginTokens: new Map(),
    pluginAssets: new Map(),
    pluginSettings: new Map(),
    pluginSettingsRequests: new Map(),
    safeMode: false,
    watchedSession: '',
    browserNavListeners: new Map(),
    contractState: module.createDOMContractState(),
    contracts: null,
    lastContractDigest: '',
    contractReportTimer: null,
  };

  let pluginHostRef = null;
  const pluginHooks = {
    noteFault: (id, error, explicitIdentity) => pluginHostRef?.noteFault(id, error, explicitIdentity),
    triggerSlotIfAvailable: slot => pluginHostRef?.triggerSlotIfAvailable(slot),
    triggerVisibleSlots: () => pluginHostRef?.triggerVisibleSlots(),
    syncPluginSettingsSlots: evaluation => pluginHostRef?.syncPluginSettingsSlots(evaluation),
    syncPluginPanelTab: entry => pluginHostRef?.syncPluginPanelTab(entry),
    deactivatePluginPanel: (pluginId, hidePanel) => pluginHostRef?.deactivatePluginPanel(pluginId, hidePanel),
    getPublishedPlugins: () => pluginHostRef?.getPublishedPlugins() ?? null,
    getPublishedBrowserNav: () => pluginHostRef?.getPublishedBrowserNav() ?? null,
    disposePluginHost: () => pluginHostRef?.dispose(),
  };

  function applyStandaloneTheme(theme) {
    const scheme = theme === 'light' ? 'light' : 'dark';
    const root = document.documentElement;
    root.dataset.colorScheme = scheme;
    root.dataset.ekdpScheme = scheme;
    root.style.colorScheme = scheme;
  }

  if (options.surface === 'plugin' || options.surface === 'settings') {
    applyStandaloneTheme(options.theme);
  }

  const slotEngine = createSlotEngine({
    options,
    bridge,
    module,
    moduleURL,
    state,
    freeze,
    installCtrl,
    mySeq,
    isStale,
    pendingUI,
    pluginHooks,
    domObserver,
  });

  const {
    contractDegraded,
    probe,
    piniaStore,
    activeSession,
    makeHost,
    mount,
    panelBody,
    panelContract,
    acquireSidebarCollapse,
    closeSessions,
    openOfficial,
    openSettings,
    deactivateSettings,
    applyFeatures,
    refreshFeatures,
    applyUpdateStatus,
    applyPluginUpdates,
    syncNativeEntries,
    removeEntry,
    ensure,
    scheduleThinkingCheck,
    publishNativeUI,
    syncActiveSessionWatch,
    pluginSlots,
    resolveSettingsSlotTarget,
    refreshOfficialAuth,
  } = slotEngine;

  const pluginHostDeps = {
    options,
    bridge,
    module,
    state,
    isStale,
    activeSession,
    panelBody,
    panelContract,
    acquireSidebarCollapse,
    closeSessions,
    mountSessions: slotEngine.mountSessions,
    openSettings,
    syncNativeEntries,
    removeEntry,
    syncActiveSessionWatch,
    pluginSlots,
    resolveSettingsSlotTarget,
  };
  let hudNoticeClear = () => {};
  let unsubscribeHudNotice;
  function renderHudNotice() {
    const view = pluginHostRef?.hud;
    if (!view || !view.message || view.phase === 'removed') {
      hudNoticeClear();
      return;
    }
    hudNoticeClear();
    const notice = markSelfManaged(document.createElement('div'));
    notice.dataset.ekdpHudStatus = view.phase;
    notice.setAttribute('role', 'status');
    notice.style.cssText = 'position:fixed;inset:0;z-index:2147483647;display:flex;align-items:center;justify-content:center;gap:6px;padding:4px;background:var(--color-surface,light-dark(#fff,#181818));color:inherit;font:13px system-ui;-webkit-app-region:drag';
    const label = markSelfManaged(document.createElement('span'));
    label.textContent = view.message;
    notice.append(label);
    const handlers = [];
    const action = (key, title, click) => {
      const button = markSelfManaged(document.createElement('button'));
      button.setAttribute(key, '');
      button.type = 'button';
      button.textContent = title;
      button.style.cssText = 'cursor:pointer;flex:none;padding:3px 7px;font:inherit;-webkit-app-region:no-drag';
      button.addEventListener('click', click);
      handlers.push(() => button.removeEventListener('click', click));
      notice.append(button);
    };
    if (view.retryable) action('data-ekdp-hud-retry', '重试', () => { view.retry(); });
    action('data-ekdp-hud-close', '关闭', () => { void state.request('window.close').catch(() => window.close()); });
    document.body.append(notice);
    hudNoticeClear = () => {
      for (const remove of handlers) remove();
      notice.remove();
      hudNoticeClear = () => {};
    };
  }
  const remove = slotEngine.createRemove();
  const stopThemeSync = syncWindowTheme(options.surface, transport.request);
  state.remove = async () => {
    stopThemeSync();
    await remove();
    unsubscribeHudNotice?.();
    unsubscribeHudNotice = undefined;
    hudNoticeClear();
    if (nativeHud) state.popoutRoot?.remove();
  };
  session.setActiveRemove(state.remove);
  if (isStale()) {
    await state.remove();
    return { status: 'removed', surface: options.surface || 'host', domRevision: 1 };
  }

  const deactivatePluginPanel = (pluginId, hidePanel = true) => pluginHostRef?.deactivatePluginPanel(pluginId, hidePanel);

  const nativeTabClick = (event) => {
    const target = event.target;
    const clickedNative = target?.closest('.ptb-tab:not([data-ekdp-plugin-panel])')
      || target?.closest('.sit-link:not([data-ekd-entry]), .pt-body .pl button.ui-menu-item:not([data-ekd-entry])');
    if (!clickedNative) return;
    if (clickedNative.classList?.contains('ptb-tab') && target?.closest('.ptb-x')) return;
    if (state.activePluginPanel) deactivatePluginPanel(state.activePluginPanel, false);
  };
  const sidebarResetClick = (event) => {
    const target = event.target;
    const newChat = target?.closest('button.btn-new-chat:not([data-ekd-sidebar-nav])');
    const sessionRow = target?.closest('[data-session-id]');
    const clickedSession = sessionRow && !target?.closest('[data-session-id] button:not(.row)');
    if (!newChat && !clickedSession) return;
    for (const handle of [...state.pluginMainAreas.values()]) {
      if (handle.mode === 'page') handle.dispose();
    }
  };
  const settingsTabClick = (event) => {
    const target = event.target;
    const clicked = target?.closest('.settings-tab-list button.tab[role="tab"]');
    const tab = clicked && !clicked.hasAttribute('data-ekd-settings-tab') ? clicked : null;
    if (tab) {
      if (state.settingsActiveTab) deactivateSettings();
      tab.classList.add('on');
      tab.setAttribute('aria-selected', 'true');
      setTimeout(() => ensure(), 40);
    }
  };
  const settingsScroll = (event) => {
    if (!state.settingsActiveTab || !state.settingsBody || event.target !== state.settingsBody) return;
    const body = state.settingsBody;
    body.classList.add('scrolling');
    clearTimeout(state.settingsScrollTimer ?? undefined);
    state.settingsScrollTimer = setTimeout(() => body.classList.remove('scrolling'), 900);
  };
  slotEngine.setListeners({
    nativeTabClick,
    sidebarResetClick,
    settingsTabClick,
    settingsScroll,
  });
  if (!nativeHud) {
    document.addEventListener('click', settingsTabClick, true);
    document.addEventListener('scroll', settingsScroll, true);
  }

  function syncWindowTheme(surface, request) {
    if (surface === 'plugin') {
      const onThemeChange = (event) => {
        const theme = (event).detail?.theme;
        if (theme === 'light' || theme === 'dark') applyStandaloneTheme(theme);
      };
      window.addEventListener('ekd:theme-change', onThemeChange);
      return () => window.removeEventListener('ekd:theme-change', onThemeChange);
    }
    // Renderer-only Windows sessions have no main-process HUD or theme receiver.
    if (surface !== 'host' || options.transport === 'windows-cdp-loopback') return () => {};

    const root = document.documentElement;
    const systemTheme = window.matchMedia?.('(prefers-color-scheme: dark)');
    const readTheme = () => {
      const configured = root.dataset?.colorScheme ?? root.dataset?.theme;
      if (configured === 'light' || configured === 'dark') return configured;
      if (root.classList?.contains('dark') || root.classList?.contains('theme-dark')) return 'dark';
      if (root.classList?.contains('light') || root.classList?.contains('theme-light')) return 'light';
      return systemTheme?.matches ? 'dark' : 'light';
    };
    const SKIN_MIRROR_VARS = [
      '--ekdp-bg', '--ekdp-bg-secondary', '--ekdp-surface', '--ekdp-surface-elevated',
      '--ekdp-text', '--ekdp-text-secondary', '--ekdp-text-muted', '--ekdp-border', '--ekdp-line',
      '--ekdp-hover', '--ekdp-active', '--ekdp-accent', '--ekdp-text-on-accent',
      '--ekdp-warning', '--ekdp-danger', '--ekdp-success',
      '--color-bg', '--color-bg-secondary', '--color-surface', '--color-surface-elevated',
      '--color-text', '--color-text-secondary', '--color-text-muted', '--color-line', '--color-border',
      '--color-hover', '--color-active', '--color-accent', '--color-success', '--color-warning', '--color-danger',
    ];
    const readSkinMirror = () => {
      if (root.dataset?.ekdpSkinActive !== '1' || typeof getComputedStyle !== 'function') {
        return { skinCss: '', skinBg: '', effectiveTheme: '' };
      }
      const cs = getComputedStyle(root);
      const parts = [];
      for (const name of SKIN_MIRROR_VARS) {
        const val = cs.getPropertyValue(name).trim();
        if (val) parts.push(`${name}:${val};`);
      }
      const eff = root.dataset?.ekdpEffectiveScheme;
      const bg = (cs.getPropertyValue('--ekdp-bg-secondary') || cs.getPropertyValue('--ekdp-surface') || cs.getPropertyValue('--color-bg') || '').trim();
      return {
        skinCss: parts.join(''),
        skinBg: bg,
        effectiveTheme: eff === 'dark' || eff === 'light' ? eff : '',
      };
    };
    const buildSnapshot = () => {
      const mirror = readSkinMirror();
      const theme = mirror.effectiveTheme || readTheme();
      return { theme, skinCss: mirror.skinCss, skinBg: mirror.skinBg };
    };
    let stopped = false;
    let retryTimer = null;
    let lastSent = null;
    let requestSeq = 0;
    const sameSnapshot = (left, right) => Boolean(
      left && left.theme === right.theme && left.skinCss === right.skinCss && left.skinBg === right.skinBg,
    );
    // Dispatch stays synchronous (slots/settings remount on the same tick).
    // Ordering is enforced by stamps, not a queue: bootstrap rejects any
    // payload whose (epoch, seq) is older than what it already applied, so a
    // superseded in-flight request can never overwrite the current skin.
    // Only the latest sequence may schedule the retry, and the retry resends
    // the current snapshot unconditionally — the newest dispatch may have
    // failed while an older one won, so deduplicating against a remembered
    // snapshot would leave the HUD on a stale theme.
    const send = (next) => {
      lastSent = next;
      const seq = ++requestSeq;
      const payload = { theme: next.theme, themeEpoch, themeSeq: seq };
      if (next.skinCss) {
        payload.skinCss = next.skinCss;
        payload.skinBg = next.skinBg;
      }
      void request('host.themeChanged', payload).catch(() => {
        if (stopped || seq !== requestSeq) return;
        clearTimeout(retryTimer ?? undefined);
        retryTimer = setTimeout(() => {
          retryTimer = null;
          send(buildSnapshot());
        }, 250);
      });
    };
    const schedule = () => {
      if (stopped) return;
      const next = buildSnapshot();
      if (sameSnapshot(lastSent, next)) return;
      clearTimeout(retryTimer ?? undefined);
      retryTimer = null;
      send(next);
    };
    const stop = domObserver.observe({
      target: root,
      attributes: true,
      attributeFilter: ['data-color-scheme', 'data-theme', 'class', 'data-ekdp-skin-active', 'data-ekdp-skin-id', 'data-ekdp-effective-scheme', 'style'],
    }, schedule);
    systemTheme?.addEventListener('change', schedule);
    window.addEventListener?.('ekdp-tweaks:skin-state', schedule);
    return () => {
      stopped = true;
      stop();
      clearTimeout(retryTimer ?? undefined);
      systemTheme?.removeEventListener('change', schedule);
      window.removeEventListener?.('ekdp-tweaks:skin-state', schedule);
    };
  }

  if (options.surface === 'plugin') {
    document.title = options.hud ? 'KimiCode+ 迷你监视条' : 'KimiCode+ 增强插件';
    document.body.style.cssText = 'margin:0;height:100vh;overflow:hidden;background:var(--color-surface,var(--color-bg,light-dark(#fff,#121212)));color:var(--color-text,light-dark(#1a1c20,#eee))';
    state.popoutRoot = createPopoutRoot(Boolean(options.hud));
    document.body.replaceChildren(state.popoutRoot);
    if (nativeHud) {
      pluginHostRef = createPluginHost(pluginHostDeps);
      unsubscribeHudNotice = pluginHostRef.hud?.subscribe(renderHudNotice);
      renderHudNotice();
    }
    window.__ekdNativeUI = publishNativeUI();
  } else if (options.surface === 'settings') {
    document.title = 'KimiCode+ 设置';
    document.body.style.cssText = 'margin:0;height:100vh;overflow:hidden;background:var(--color-surface,var(--color-bg,light-dark(#fff,#121212)));color:var(--color-text,light-dark(#1a1c20,#eee))';
    const element = markSelfManaged(document.createElement('div'));
    element.style.cssText = 'height:100vh;min-height:0';
    document.body.replaceChildren(element);
    const host = makeHost(() => { void transport.request('window.close'); });
    mount(element, options.surface, host, {});
    window.__ekdNativeUI = publishNativeUI();
    return { status: 'installed', surface: options.surface };
  }

  if (!nativeHud) {
    document.addEventListener('click', nativeTabClick, true);
    document.addEventListener('click', sidebarResetClick, true);
  }
  publishNativeUI();
  if (pluginHostRef?.hud) void refreshFeatures(pluginHostRef.hud.signal);
  else await refreshFeatures();
  if (state.removed) return { status: 'removed', surface: 'host', domRevision: 1 };
  if (isStale()) {
    await state.remove();
    return { status: 'removed', surface: 'host', domRevision: 1 };
  }

  state.unsubscribeFeatures = makeHost(() => {}).subscribe('features', value => applyFeatures(value, false));
  if (options.surface === 'host') {
    state.unsubscribeUpdate = makeHost(() => {}).subscribe('update', applyUpdateStatus);
    void transport.request('update.status').then(applyUpdateStatus).catch(() => {});
  }

  if (!nativeHud) installOfficialPage();
  function installOfficialPage() {
    let previousSession = activeSession();
    if (previousSession && shouldWatchActiveSession(state)) void syncActiveSessionWatch(previousSession);
    const sessionStore = piniaStore('kimi.sessions');
    state.unsubscribeSession = probe('官方会话状态订阅', () => sessionStore?.$subscribe?.(() => {
      try {
        const id = activeSession();
        if (id === previousSession) return;
        previousSession = id;
        if (!id && state.sessionHandle) closeSessions();
        for (const handle of [...state.pluginMainAreas.values()]) {
          if (handle.mode === 'page') handle.dispose();
        }
        if (shouldWatchActiveSession(state)) {
          void syncActiveSessionWatch(id);
        } else {
          void syncActiveSessionWatch('');
        }
        window.dispatchEvent(new CustomEvent('ekd:active-session', { detail: id }));
      } catch (error) {
        contractDegraded('官方会话状态订阅', error);
      }
    }, { detached: true, flush: 'sync' }), null);

    const configStore = piniaStore('kimi.config');
    let lastConfigSnapshot = nativeStringify(probe('官方配置', () => configStore?.config ?? null, null));
    state.unsubscribeConfig = probe('官方配置订阅', () => configStore?.$subscribe?.(() => {
      try {
        const nextSnapshot = nativeStringify(probe('官方配置', () => configStore?.config ?? null, null));
        if (nextSnapshot === lastConfigSnapshot) return;
        lastConfigSnapshot = nextSnapshot;
        window.dispatchEvent(new CustomEvent('ekd:official-config-changed'));
      } catch (error) {
        contractDegraded('官方配置订阅', error);
      }
    }, { detached: true }), null);

    const onConfigSaved = () => {
      const store = piniaStore('kimi.config');
      if (typeof store?.loadConfig === 'function') {
        void store.loadConfig().then(() => {
          lastConfigSnapshot = nativeStringify(probe('官方配置', () => store?.config ?? null, null));
        }).catch((error) => contractDegraded('官方配置刷新', error));
      }
    };
    window.addEventListener('ekd:config-saved', onConfigSaved);

    const onAccountSwitched = () => {
      void refreshOfficialAuth();
    };
    window.addEventListener('ekd:account-switched', onAccountSwitched);
    slotEngine.setListeners({ onConfigSaved, onAccountSwitched });

    const accountEventHost = makeHost(() => {});
    state.unsubscribeAccounts = accountEventHost.subscribe('accounts', event => {
      if (event?.type === 'account.switched' && event?.refreshAuth) {
        window.dispatchEvent(new CustomEvent('ekd:account-switched', { detail: event }));
        void refreshOfficialAuth();
      }
    });
    state.unsubscribeSchedule = accountEventHost.subscribe('schedule', event => {
      if (!event || typeof event !== 'object' || event.kind !== 'run.notify' || !event.notification) return;
      if (typeof module.dispatchSchedulerNotification !== 'function') return;
      module.dispatchSchedulerNotification(event.notification, {
        document,
        storage: window.localStorage,
        seenTags: state.seenSchedulerNotifyTags,
        showWindow: () => {
          try { window.kimiDesktop?.showWindow?.(); } catch { /* still try to focus the page */ }
          if (options.transport !== 'windows-cdp-loopback') {
            void transport.request('host.focusMainWindow').catch(() => {});
          }
        },
        focusWindow: () => { window.focus(); },
        openSession: id => { openOfficial(id); },
        openRuns: detail => {
          window.dispatchEvent(new CustomEvent('ekd:scheduler-open-runs', { detail }));
        },
      });
    });

    ensure(true);
    state.observer = domObserver.observe({ target: document.body, childList: true, subtree: true }, records => {
      const kind = classifyBodyMutations(records);
      if (kind === 'ignore') return;
      if (kind === 'thinking') {
        scheduleThinkingCheck();
        return;
      }
      ensure();
    });
  }

  pluginHostRef ??= createPluginHost(pluginHostDeps);

  const { syncPlugins } = pluginHostRef;

  state.providerEnhance = options.surface === 'host' ? createProviderEnhance({ request: transport.request }) : null;
  state.providerEnhance?.install({
    excludeOrigins: [options.endpoint],
    readOfficialConfig: () => probe('官方配置', () => piniaStore('kimi.config')?.config ?? null, null),
    enabled: false,
  });

  const focusSyncGate = createFocusSyncGate(15000);
  let pluginUpdatesRequest = 0;
  const refreshPluginUpdates = async () => {
    if (options.surface !== 'host' || state.removed || isStale()) return;
    const request = ++pluginUpdatesRequest;
    try {
      const updatesRes = await bridge.coreFetch('GET', '/plugins/updates');
      if (state.removed || isStale() || request !== pluginUpdatesRequest) return;
      const next = [];
      for (const [id, upd] of Object.entries(updatesRes?.items ?? {})) {
        if (!upd?.installed || !upd.updateAvailable) continue;
        next.push({
          id,
          name: upd.name || id,
          currentVersion: upd.currentVersion,
          latestVersion: upd.latestVersion,
          canApply: upd.canApply === true,
          canBatch: upd.canApply === true && typeof upd.requiresCoreUpdate === 'boolean',
          cannotApplyReason: upd.cannotApplyReason,
          requiresCoreUpdate: !upd.canApply && (upd.requiresCoreUpdate ?? (upd.hostCompatible === false && Boolean(upd.minCoreVersion))),
          needsConsent: upd.needsConsent === true,
          addedCapabilities: Array.isArray(upd.addedCapabilities) ? upd.addedCapabilities : [],
          addedPrivileged: Array.isArray(upd.addedPrivileged) ? upd.addedPrivileged : [],
        });
      }
      applyPluginUpdates(next);
    } catch {
      // ignore transient plugin update read errors on startup/offline
    }
  };
  const runPluginSync = () => {
    focusSyncGate.markSynced();
    const hudView = pluginHostRef?.hud;
    return hudView ? hudView.sync(syncPlugins) : syncPlugins();
  };
  const pluginEventHost = makeHost(() => {});
  const unsubFeatures = pluginEventHost.subscribe('features', () => { void runPluginSync(); });
  const unsubPlugins = pluginEventHost.subscribe('plugins', (event) => {
    if (event?.type === 'plugins.updates_checked') {
      void refreshPluginUpdates();
      return;
    }
    void runPluginSync();
    void refreshPluginUpdates();
  });
  state.unsubscribePlugins = () => { unsubFeatures(); unsubPlugins(); };
  void runPluginSync();
  if (options.surface === 'host') {
    void refreshPluginUpdates();
  }

  function pluginRefresh() {
    if (document.visibilityState === 'hidden') return;
    if (!focusSyncGate.shouldSync()) return;
    void runPluginSync();
    if (options.surface === 'host') void refreshPluginUpdates();
  }
  slotEngine.setListeners({ pluginRefresh, refreshPluginUpdates });
  document.addEventListener('visibilitychange', pluginRefresh);
  window.addEventListener('focus', pluginRefresh);
  return { status: 'installed', surface: 'host', domRevision: 1, themeEpoch };
}
