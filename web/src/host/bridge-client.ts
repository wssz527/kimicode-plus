import type {
  BridgeEnv,
  BridgeError,
  BridgeRequestOptions,
  HostBridgeClient,
  HostBundleModule,
  InstallSession,
  RendererInstallOptions,
} from './types.js';

export const BRIDGE_CREDENTIAL_CODES = new Set([
  'TOKEN_EXPIRED',
  'BRIDGE_SESSION_EXPIRED',
  'RPC_DENIED',
  'RPC_OWNER',
  'PAIRING_EXPIRED',
]);

export const BRIDGE_CREDENTIAL_MESSAGE =
  '增强核心本地通信凭据已刷新或正在重新连接；你的官方 Kimi 账号登录未受影响，请稍后重试。';

export function bridgeRejectedBeforeDispatch(code: string): boolean {
  return code === 'RPC_DENIED' || code === 'RPC_OWNER';
}

export function bridgeCredentialFailure(status: number, code: string): boolean {
  return BRIDGE_CREDENTIAL_CODES.has(code) || ((status === 401 || status === 403) && code === `HTTP_${status}`);
}

export function bridgeAbortReason(signal?: AbortSignal | null): unknown {
  if (signal?.reason !== undefined) return signal.reason;
  if (typeof DOMException === 'function') return new DOMException('The operation was aborted.', 'AbortError');
  return Object.assign(new Error('The operation was aborted.'), { name: 'AbortError' });
}

export function sleepWithSignal(ms: number, signal?: AbortSignal | null): Promise<void> {
  if (signal?.aborted) return Promise.reject(bridgeAbortReason(signal));
  return new Promise((resolve, reject) => {
    let done = false;
    let onAbort: (() => void) | undefined;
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

export function createInstallSession(env?: BridgeEnv): InstallSession {
  const win = (env?.window ?? window) as Window & Record<string, any>;
  const freeze = Object.freeze;
  const installCtrl = (win.__ekdNativeInstall ??= { seq: 0, chain: Promise.resolve() });
  const mySeq = ++installCtrl.seq;
  const isStale = () => installCtrl.seq !== mySeq;
  const prevUI = win.__ekdNativeUI;
  let activeRemove: (() => Promise<void>) | null = null;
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
export function createRequestPacer(now = () => performance.now()) {
  const starts: number[] = [];
  return function acquire(background: boolean, signal?: AbortSignal | null): Promise<void> | undefined {
    const limit = background ? 100 : 136;
    const time = now();
    while (starts.length && starts[0]! <= time - 1010) starts.shift();
    if (starts.length < limit) {
      starts.push(time);
      return;
    }
    const delay = Math.ceil(starts[starts.length - limit]! + 1010 - time);
    return sleepWithSignal(delay, signal).then(() => acquire(background, signal));
  };
}

export function createBridgeTransport(
  options: Pick<RendererInstallOptions, 'endpoint' | 'bridgeKey' | 'transport'>,
  env?: BridgeEnv,
): HostBridgeClient {
  const win = (env?.window ?? window) as Window & Record<string, any>;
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
    action: string,
    payload?: Record<string, unknown>,
    reqOptions?: BridgeRequestOptions,
  ): Promise<any> {
    const signal = reqOptions?.signal || null;
    if (signal?.aborted) throw bridgeAbortReason(signal);
    const replayable = action === 'update.status' || action === 'events.poll'
      || (action === 'core.fetch' && payload?.method === 'GET');
    const id = typeof globalThis.crypto?.randomUUID === 'function'
      ? globalThis.crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
    let response: Response | undefined;
    let body: any;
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
      } catch (error: any) {
        if (signal?.aborted || error?.name === 'AbortError') {
          throw signal?.aborted ? bridgeAbortReason(signal) : error;
        }
        if (!replayable || attempt === 1) {
          const wrapped: BridgeError = new Error(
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
      const error: BridgeError = new Error(body?.error?.message || `增强桥返回 HTTP ${status}`);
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
    async request(action: string, payload: Record<string, unknown> = {}, reqOptions?: BridgeRequestOptions): Promise<any> {
      const signal = reqOptions?.signal || null;
      if (signal?.aborted) throw bridgeAbortReason(signal);
      if (windowsLoopback) {
        if (action === 'window.openSettings') {
          (win.__ekdNativeUI as any)?.openSettings?.(typeof payload?.tab === 'string' ? payload.tab : '');
          return {};
        }
        if (action === 'host.openSession') {
          (win.__ekdNativeUI as any)?.openOfficial?.(payload?.id);
          return {};
        }
        if (action === 'host.activateSession') {
          (win.__ekdNativeUI as any)?.activateSession?.(payload?.id);
          return {};
        }
        if (action === 'host.pickSession') {
          return (win.__ekdNativeUI as any)?.pickSession?.(payload?.exclude || []);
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
          const dialogOptions: Record<string, unknown> = {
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
    method: string,
    path: string,
    body?: unknown,
    reqOptions?: BridgeRequestOptions,
  ): Promise<any> => {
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
    const decodeBody = (raw?: string) => {
      if (!raw) return '';
      const bytes = Uint8Array as typeof Uint8Array & { fromBase64?: (value: string) => Uint8Array };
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
      const error: BridgeError = new Error(parsed?.error?.message || `核心返回 HTTP ${result.status}`);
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

  const coreGet = (path: string, reqOptions?: BridgeRequestOptions) => coreFetch('GET', path, undefined, reqOptions);
  const corePost = (path: string, body?: unknown, reqOptions?: BridgeRequestOptions) => coreFetch('POST', path, body ?? {}, reqOptions);
  const pluginRequest = (path: string, body?: unknown, reqOptions?: BridgeRequestOptions) => corePost(path, body, reqOptions);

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

export async function loadHostModule(
  moduleSource: string,
  isStale: () => boolean,
  env?: BridgeEnv,
): Promise<{ module: HostBundleModule; moduleURL: string } | null> {
  const URLCtor = env?.URL ?? URL;
  const BlobCtor = env?.Blob ?? Blob;
  const moduleURL = URLCtor.createObjectURL(new BlobCtor([moduleSource], { type: 'text/javascript' }));
  let module: HostBundleModule;
  try {
    module = await import(/* @vite-ignore */ moduleURL) as HostBundleModule;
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
