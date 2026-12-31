import { markSelfManaged } from './dom-observer.js';
import { isNativeHud, shouldWatchActiveSession, syncProviderEnhanceBridge } from './slot-engine.js';
import type {
  BridgeError,
  BridgeTransport,
  BrowserHost,
  Cleanup,
  DOMContractEvaluation,
  Disposable,
  EntryDefinition,
  EntryMountHost,
  HostBridgeClient,
  HostBundleModule,
  LayoutHost,
  LocalScopeHandle,
  MainAreaDefinition,
  MainAreaHost,
  OfficialPanelContract,
  PluginActivatingRecord,
  PluginDescriptor,
  PluginFaultBreaker,
  PluginFaultIdentity,
  PluginHostBridge,
  PluginMainAreaRecord,
  PluginPanelRecord,
  PluginSettingsRequestRecord,
  PluginSettingsSlotRecord,
  RendererInstallOptions,
  RendererState,
  RightPanelDefinition,
  RightPanelHost,
  SettingsSlotHost,
  SettingsSlotSection,
  SettingsSlotTarget,
  SidebarNavDefinition,
  SidebarNavHost,
  SlotElement,
} from './types.js';

const FAULT_REPORTED_SYMBOL = Symbol.for('ekdp.faultReported');
const FAULT_FATAL_REPORTED_SYMBOL = Symbol.for('ekdp.faultFatalReported');

export function localScope(): LocalScopeHandle {
  let items: Array<() => void> = [];
  let disposed = false;
  return {
    add(cleanup: Cleanup | void | null | undefined) {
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

export function tagPluginError(error: unknown, defaultCode: string): BridgeError {
  if (error instanceof Error) {
    const existing = (error as BridgeError).code;
    if (typeof existing === 'string' && existing.trim() !== '') return error as BridgeError;
    const desc = Object.getOwnPropertyDescriptor(error, 'code');
    if (!desc || desc.writable || desc.set) {
      try {
        Object.defineProperty(error, 'code', {
          value: defaultCode,
          writable: true,
          enumerable: true,
          configurable: true,
        });
        return error as BridgeError;
      } catch {}
    }
    const wrapped: BridgeError = new Error(error.message || defaultCode);
    wrapped.name = error.name || 'Error';
    if (error.stack) wrapped.stack = error.stack;
    wrapped.code = defaultCode;
    wrapped.cause = error;
    return wrapped;
  }
  const wrapped: BridgeError = new Error(String(error));
  wrapped.code = defaultCode;
  wrapped.cause = error;
  return wrapped;
}

export function createFallbackFaultBreaker(): PluginFaultBreaker {
  const faultWindowMs = 60000;
  const faultLimit = 5;
  const history = new Map<string, number[]>();
  const tripped = new Set<string>();
  const passiveRefusals = new Set([
    'PLUGIN_IDENTITY_REJECTED',
    'PLUGIN_DISABLED',
    'MANAGER_CLOSED',
    'SAFE_MODE',
    'PLUGIN_NOT_FOUND',
    'PLUGIN_REVISION_MISMATCH',
    'PLUGIN_STARTUP_UNAVAILABLE',
  ]);
  const isPassive = (error: any) => passiveRefusals.has(error?.code) || error?.status === 401;
  const meta = (error: any, fallbackCode: string) => ({
    code: error?.code || fallbackCode,
    message: error?.message || String(error),
  });
  return {
    isPassive,
    isTripped: (id: string) => tripped.has(id),
    record(id: string, error: unknown) {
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
    recordActivationFailure(id: string, error: unknown) {
      const { code, message } = meta(error, 'PLUGIN_ACTIVATION_FAILED');
      if (isPassive(error)) return { ignored: true, tripped: false, fatal: false, count: 0, limit: faultLimit, code, message };
      history.delete(id);
      tripped.add(id);
      return { ignored: false, tripped: true, fatal: true, count: 1, limit: faultLimit, code, message };
    },
    reset(id: string) {
      history.delete(id);
      tripped.delete(id);
    },
    clear() {
      history.clear();
      tripped.clear();
    },
  } as PluginFaultBreaker;
}

export function pluginRevisionOf(plugin: Partial<PluginDescriptor> | null | undefined): string {
  return `${plugin?.version || ''}|${plugin?.updatedAt || ''}|${Array.isArray(plugin?.capabilities) ? plugin.capabilities.join(',') : ''}`;
}

export function coreRevisionOf(plugin: Partial<PluginDescriptor> | null | undefined): number | string {
  return typeof plugin?.revision === 'number' && Number.isFinite(plugin.revision)
    ? plugin.revision
    : pluginRevisionOf(plugin);
}

export function parsePluginRevision(revision: string): { version: string; updatedAt: string; capabilities: string } | null {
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

export function makeRevisionMismatchError(message = '插件版本已变更，请重新同步'): BridgeError {
  const error: BridgeError = new Error(message);
  error.code = 'PLUGIN_REVISION_MISMATCH';
  return error;
}

export function makePluginDisabledError(message = '插件未运行，无法打开设置页'): BridgeError {
  const error: BridgeError = new Error(message);
  error.code = 'PLUGIN_DISABLED';
  return error;
}

export function makeHostUnmountedError(message = '插件未运行或宿主已卸载'): BridgeError {
  const error: BridgeError = new Error(message);
  error.code = 'HOST_UNMOUNTED';
  return error;
}

export function makeActivationFailedError(cause: any): BridgeError {
  const detail = cause?.message ? String(cause.message) : '';
  const message = detail ? `插件未运行，无法打开设置页：${detail}` : '插件未运行，无法打开设置页';
  const error: BridgeError = new Error(message);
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

export interface PluginHostDeps {
  options: RendererInstallOptions;
  bridge: HostBridgeClient;
  module: HostBundleModule;
  state: RendererState;
  isStale(): boolean;
  activeSession(): string;
  panelBody(): HTMLElement | null;
  panelContract(): OfficialPanelContract | undefined;
  acquireSidebarCollapse(): () => void;
  closeSessions(): void;
  mountSessions?(ids: string[]): Promise<void>;
  openSettings(tab?: string): Promise<void>;
  syncNativeEntries(): void;
  removeEntry(action: string): void;
  syncActiveSessionWatch(targetId: string): Promise<void>;
  pluginSlots: Record<string, () => SlotElement | null>;
  resolveSettingsSlotTarget(section: SettingsSlotSection, evaluation?: DOMContractEvaluation | null): SettingsSlotTarget | null;
}

export interface PluginHostHudView {
  readonly signal: AbortSignal;
  readonly phase: 'loading' | 'ready' | 'failed' | 'blocked' | 'removed';
  readonly message: string;
  readonly retryable: boolean;
  subscribe(listener: () => void): () => void;
  retry(): void;
  sync(run: () => Promise<void>): Promise<void>;
}

export interface PluginHostController {
  hud: PluginHostHudView | null;
  cancelPendingRetry(): void;
  noteFault(id: string, error: unknown, explicitIdentity?: PluginFaultIdentity): void;
  noteActivationFault(id: string, error: unknown, explicitIdentity?: PluginFaultIdentity): void;
  triggerSlotIfAvailable(slot: string): void;
  triggerVisibleSlots(): void;
  syncPluginSettingsSlots(evaluation: DOMContractEvaluation): void;
  syncPluginPanelTab(entry: PluginPanelRecord): void;
  activatePluginPanel(pluginId: string): void;
  deactivatePluginPanel(pluginId: string, hidePanel?: boolean): void;
  syncPlugins(syncOpts?: { waitForActivationMs?: number }): Promise<void>;
  mountPluginSettings: PluginHostBridge['mountSettings'];
  getPublishedPlugins(): Window['__ekdPlugins'] | null;
  getPublishedBrowserNav(): Window['__ekdPluginBrowserNavigated'] | null;
  dispose(): void;
}

export function createPluginSettingsSavedNotifier(deps: {
  windowsLoopback: boolean;
  nativeFeatures?: readonly string[];
  request: (action: string, payload?: Record<string, unknown>) => Promise<unknown>;
}): (token: string) => void {
  return (token: string) => {
    if (!deps.windowsLoopback && deps.nativeFeatures?.includes('plugin.settingsChanged') && token) {
      void deps.request('host.pluginSettingsChanged', { token }).catch(() => {});
    }
  };
}

function createHudLifecycle(deps: {
  options: RendererInstallOptions;
  state: RendererState;
  isStale: () => boolean;
  onRetrySync: () => void;
}) {
  const { options, state, isStale, onRetrySync } = deps;
  const id = options.pluginId || '';
  const timeout = options.activationTimeoutMs;
  const budget = timeout && timeout > 0 ? Math.min(timeout, 10000) : 10000;
  let epoch = 0;
  let releasingForRetry = false;
  let lifetime = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let observer: MutationObserver | undefined;
  let phase: 'loading' | 'ready' | 'failed' | 'blocked' | 'removed' = 'loading';
  let message = '';
  let retryable = false;
  const listeners = new Set<() => void>();
  const live = (attempt: number) => attempt === epoch && phase !== 'removed' && !state.removed && !isStale();

  function notify() {
    for (const listener of [...listeners]) listener();
  }

  function stopWaiting() {
    clearTimeout(timer);
    timer = undefined;
    observer?.disconnect();
    observer = undefined;
  }

  function fail(attempt: number) {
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
    const root = state.popoutRoot!;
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
    void state.plugins!.ensureActivated(id).then(() => {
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
    subscribe(listener: () => void) {
      if (typeof listener !== 'function') return () => {};
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    onMount,
    update,
    retry,
    async sync(run: () => Promise<void>) {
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

export function createPluginHost(deps: PluginHostDeps): PluginHostController {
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

  const pluginBridgeListeners = new Set<() => void>();
  function notifyPluginBridgeListeners(): void {
    for (const fn of [...pluginBridgeListeners]) {
      try { fn(); } catch {}
    }
  }

  let publishedPlugins: (PluginHostBridge & { invokeCommand(target: unknown): Promise<unknown> }) | null = null;
  let publishedBrowserNav: ((payload: { pluginId?: string; viewId?: string; url?: string }) => void) | null = null;
  let settingsSlotSeq = 0;
  let reconcileChain: Promise<void> = Promise.resolve();
  let settingsMountSeq = 0;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let retryDelay = 500;
  let hudLifecycle: ReturnType<typeof createHudLifecycle> | null = null;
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

  function cancelPendingRetry(): void {
    clearTimeout(retryTimer);
    retryTimer = undefined;
  }

  function retrySync(): void {
    if (retryTimer !== undefined || state.removed || isStale()) return;
    retryTimer = setTimeout(() => {
      retryTimer = undefined;
      void syncPlugins({ waitForActivationMs: 0 }).catch(() => {});
    }, retryDelay);
    (retryTimer as { unref?: () => void }).unref?.();
    retryDelay = Math.min(retryDelay * 2, 15000);
  }

  async function startupRead<T>(read: (signal: AbortSignal) => Promise<T>): Promise<T> {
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
    } catch (cause: any) {
      lifetime?.throwIfAborted();
      if (controller.signal.aborted || cause?.retryable || cause?.code === 'NATIVE_RPC'
        || [0, 408, 429, 502, 503, 504].includes(cause?.status)) {
        const error: BridgeError = new Error('插件加载时本地连接暂时不可用，正在重试');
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

  function capturePluginFaultIdentity(id: string, explicit?: PluginFaultIdentity | number | string): PluginFaultIdentity {
    const activating = state.pluginActivating?.get(id);
    const currentCoreRev = state.pluginCoreRevisions?.get(id) ?? activating?.coreRevision;
    const currentLocalRev = state.pluginRevisions?.get(id) ?? activating?.revision;
    const currentToken = state.pluginTokens.get(id) || activating?.token || '';
    if (explicit && typeof explicit === 'object') {
      const hasToken = typeof explicit.token === 'string' && explicit.token !== '';
      const hasRev = explicit.revision !== undefined && explicit.revision !== '';
      const hasLocalRev = typeof explicit.localRevision === 'string' && explicit.localRevision !== '';
      return {
        token: hasToken ? explicit.token : currentToken,
        revision: hasRev ? explicit.revision : currentCoreRev,
        localRevision: hasLocalRev ? explicit.localRevision : currentLocalRev,
      };
    }
    return {
      token: currentToken,
      revision: (explicit !== undefined && explicit !== '') ? explicit : currentCoreRev,
      localRevision: currentLocalRev,
    };
  }

  function resolveFaultTarget(
    id: string,
    explicitIdentity?: PluginFaultIdentity | number | string,
  ): { token: string; revision: number | string | undefined } | null {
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
    let capturedRevision: number | string | undefined;
    let capturedLocalRevision: string | undefined;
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

  function reportFault(id: string, error: any, fatal: boolean, explicitIdentity?: PluginFaultIdentity | number | string): string {
    const target = resolveFaultTarget(id, explicitIdentity);
    if (!target) return '';
    const message = error?.message || String(error);
    // A detached window shares the main renderer's token and revision.
    if (options.surface === 'plugin') fatal = false;
    const params: Record<string, unknown> = { message, code: error?.code || 'RENDERER_ERROR', fatal: Boolean(fatal) };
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

  function noteFault(id: string, error: any, explicitIdentity?: PluginFaultIdentity | number | string): void {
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

  function noteActivationFault(id: string, error: any, explicitIdentity?: PluginFaultIdentity | number | string): void {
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

  function unmountSettingsSlotEntry(entry: PluginSettingsSlotRecord | null | undefined): void {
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
    entry: PluginSettingsSlotRecord,
    evaluation: DOMContractEvaluation | null | undefined,
    mountOpts?: { propagateError?: boolean },
  ): void {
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
      if (rendered && (typeof rendered === 'object' || typeof rendered === 'function') && typeof (rendered as PromiseLike<unknown>).then === 'function') {
        Promise.resolve(rendered).then(
          cleanup => {
            if (entry.disposed || entry.scope !== childScope) {
              if (typeof cleanup === 'function') {
                try { cleanup(); } catch {}
              } else if (cleanup && typeof (cleanup as Disposable).dispose === 'function') {
                try { (cleanup as Disposable).dispose(); } catch {}
              }
              return;
            }
            entry.hasRenderedOnce = true;
            childScope.add(cleanup);
          },
          (error: any) => {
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
      childScope.add(rendered as Cleanup | void);
    } catch (error: any) {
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

  function syncPluginSettingsSlots(evaluation: DOMContractEvaluation): void {
    if (!state.pluginSettingsSlots || state.pluginSettingsSlots.size === 0) return;
    for (const entry of [...state.pluginSettingsSlots.values()]) {
      mountSettingsSlotEntry(entry, evaluation, { propagateError: false });
    }
  }

  const pluginSettingsSlotHost: SettingsSlotHost = {
    mount(pluginId, section, render) {
      const key = `${pluginId}:${section}:${++settingsSlotSeq}`;
      const faultIdentity = capturePluginFaultIdentity(pluginId);
      const entry: PluginSettingsSlotRecord = {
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

  function tabAttributes(container: Element | null): Attr[] {
    return [...(container?.attributes ?? [])].filter(attribute => attribute.name.startsWith('data-v-'));
  }

  const pluginEntryHost: EntryMountHost = {
    register(pluginId: string, definition: EntryDefinition) {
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
  const pluginSidebarNavHost: SidebarNavHost = {
    register(pluginId: string, definition: SidebarNavDefinition) {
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

  function emitDismissPopovers(detail: Record<string, unknown>): void {
    if (typeof window?.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
      window.dispatchEvent(new CustomEvent('ekd:dismiss-popovers', { detail }));
    }
  }

  function runPluginEntry(pluginId: string, definition: EntryDefinition, faultIdentity: PluginFaultIdentity): void {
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

  function syncMainPageFlag(): void {
    const docEl = document.documentElement;
    if (!docEl) return;
    const hasPage = [...state.pluginMainAreas.values()].some(h => h.mode === 'page');
    if (hasPage) docEl.dataset.ekdpMainPage = '1';
    else delete docEl.dataset.ekdpMainPage;
  }

  const pluginMainAreaHost: MainAreaHost = {
    mount(pluginId: string, definition: MainAreaDefinition) {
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
      const handle: PluginMainAreaRecord = {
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

  function syncPluginPanelTab(entry: PluginPanelRecord): void {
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

  function activatePluginPanel(pluginId: string): void {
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

  function deactivatePluginPanel(pluginId: string, hidePanel = true): void {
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
        const targetId = returnTabId && tabs.some(tab => tab.id === returnTabId) ? returnTabId : tabs[0]!.id;
        contract!.activateTab?.(targetId);
        return;
      }
      contract?.hidePanel?.();
    } else if (hidePanel) {
      entry.returnTabId = null;
    }
  }

  const pluginRightPanelHost: RightPanelHost = {
    mount(pluginId: string, definition: RightPanelDefinition) {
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
      const entry: PluginPanelRecord = { wrapper, tab, titleSpan, close, host, opened: false, returnTabId: null };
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

  const pluginLayoutHost: LayoutHost = { acquireSidebarCollapse: () => ({ dispose: acquireSidebarCollapse() }) };

  function pluginToken(id: string): string {
    return state.pluginTokens.get(id) || '';
  }
  function closePluginHostWindows(pluginId?: string): void {
    if (options.surface === 'plugin' || windowsLoopback) return;
    void transport.request('host.closePluginWindows', pluginId ? { id: pluginId } : {}).catch(() => {});
  }
  const pluginWindowHost = {
    popout: async (pluginId: string) => { await transport.request('plugin.window.open', { token: pluginToken(pluginId), sourceSessionId: activeSession() }); },
    close: async () => {
      if (hudLifecycle?.releasingForRetry) return;
      await transport.request('window.close');
    },
    openHud: async (pluginId: string) => { await transport.request('plugin.hud.open', { token: pluginToken(pluginId), sourceSessionId: activeSession() }); },
    closeHud: async (pluginId: string) => { await transport.request('plugin.hud.close', { token: pluginToken(pluginId) }); },
    setAlwaysOnTop: async (pinned: boolean) => {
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
    resizeHud: async (height: number, resizeOptions?: { width?: number; collapsed?: boolean }) => {
      const next = Number(height);
      if (!Number.isFinite(next) || next <= 0) return;
      const payload: Record<string, unknown> = { height: Math.round(next) };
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
    register: (pluginId: string, name: string, token?: string) => transport.request('plugin.command.register', { token: token || pluginToken(pluginId), name }),
    unregister: (pluginId: string, name: string, token?: string) => transport.request('plugin.command.unregister', { token: token || pluginToken(pluginId), name }),
    invoke: (pluginId: string, name: string, args: unknown, token?: string) => transport.request('plugin.command.invoke', { token: token || pluginToken(pluginId), name, args }),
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
  function triggerSlotIfAvailable(slot: string): void {
    if (!state.plugins?.triggerSlot) return;
    void state.plugins.triggerSlot(slot).catch(() => {});
  }
  function triggerVisibleSlots(): void {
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
  function isLocalRevisionCurrent(id: string, revision: string): boolean {
    return state.pluginRevisions.get(id) === revision || state.pluginActivating?.get(id)?.revision === revision;
  }

  async function loadPluginAsset(id: string, entryPath: string, requiredExport = 'activate', revision = ''): Promise<any> {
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
      const disabledError: BridgeError = new Error('插件已停用');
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
      const disabledError: BridgeError = new Error('插件已停用');
      disabledError.code = 'PLUGIN_DISABLED';
      throw disabledError;
    }
    if (revision && !isLocalRevisionCurrent(id, revision)) {
      throw makeRevisionMismatchError();
    }
    state.pluginAssets.set(key, loaded);
    return loaded;
  }

  async function loadPluginRawAsset(id: string, entryPath: string, revision = ''): Promise<string> {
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
      const disabledError: BridgeError = new Error('插件已停用');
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
    id: string,
    assetPath: string,
    callOptions?: { signal?: AbortSignal },
  ): Promise<{ source: string; encoding?: 'utf8' | 'base64' }> {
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
      const disabledError: BridgeError = new Error('插件已停用');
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
    const result: { source: string; encoding?: 'utf8' | 'base64' } = {
      source: typeof asset?.source === 'string' ? asset.source : '',
      encoding: asset?.encoding === 'base64' ? 'base64' : 'utf8',
    };
    state.pluginAssets.set(key, result);
    return result;
  }

  async function syncPlugins(syncOpts?: { waitForActivationMs?: number }): Promise<void> {
    if (state.removed || isStale()) return;
    let pendingActivations: Promise<unknown> | null = null;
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
    (pendingActivations as Promise<unknown>).catch(() => {});
    if (waitMs <= 0) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        pendingActivations,
        new Promise<void>(resolve => {
          timer = setTimeout(resolve, waitMs);
          (timer as { unref?: () => void } | undefined)?.unref?.();
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  }

  async function reconcilePlugins(): Promise<{ pendingActivations: Promise<unknown> } | undefined> {
    if (state.removed || isStale()) return;
    let list: {
      items?: PluginDescriptor[];
      safeMode?: boolean;
      platformLimitations?: unknown[];
      coreVersion?: string;
      coreFeatures?: string[];
    } | null = null;
    try {
      list = await startupRead(signal => coreGet('/plugins', { signal }));
      if (!Array.isArray(list?.items)) {
        retrySync();
        return;
      }
    } catch (error: any) {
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
        onFault: (id: string, error: unknown, decision: { fatal: boolean }, meta: PluginFaultIdentity) => reportFault(id, error, decision.fatal, meta),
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
        pickDirectory: async (opts?: Record<string, unknown>) => ((await transport.request('host.pickDirectory', opts || {}))?.path) || null,
        openSettings: async (tab?: string) => { await openSettings(tab || ''); },
        openSessionBeside: options.surface === 'host' && deps.mountSessions ? async (id: string, source: string) => {
          if (state.removed || isStale() || state.safeMode || activeSession() !== source) throw new Error('当前会话不可用，请重新选择');
          if (!state.features.multiSession) throw new Error('请先在 KimiCode+ 设置中开启「会话并排」');
          if (!state.sessionHandle) return deps.mountSessions!([id]);
          if (!state.addBeside) throw new Error('并排会话尚未就绪');
          state.addBeside(id);
        } : undefined,
        openSession: async (id: string, callOptions?: { signal?: AbortSignal }) => {
          await transport.request('host.openSession', { id }, callOptions);
        },
        authorizeSandboxUserAction: (() => {
          let confirmPending = false;
          return async (req: {
            action: 'exportTextFile' | 'copyText';
            pluginId: string;
            iframe: HTMLIFrameElement;
            signal?: AbortSignal;
            filename?: string;
            mimeType?: string;
            bytes: number;
          }) => {
            if (req.signal?.aborted) return false;
            const active = document.activeElement;
            const isExactIframe = Boolean(req.iframe && active === req.iframe);
            const navActivation = (navigator as Navigator & { userActivation?: { isActive?: boolean } }).userActivation;
            const hasGesture = navActivation?.isActive === true;
            if (!isExactIframe || !hasGesture) {
              return false;
            }
            if (req.action === 'copyText') {
              return true;
            }
            if (confirmPending || !document.body) return false;
            confirmPending = true;
            return new Promise<boolean>(resolve => {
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
              const finish = (allowed: boolean) => {
                if (settled) return;
                settled = true;
                confirmPending = false;
                window.removeEventListener('keydown', onKeyDown, true);
                req.signal?.removeEventListener?.('abort', onAbort);
                overlay.remove();
                resolve(allowed);
              };
              const onAbort = () => finish(false);
              const onKeyDown = (event: KeyboardEvent) => {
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
    const pluginRevision = (plugin: PluginDescriptor) => pluginRevisionOf(plugin);
    const pluginCoreRev = (plugin: PluginDescriptor) => coreRevisionOf(plugin);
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
              const disabledError: BridgeError = new Error(
                (pendingSettings.waitingForActivation || pendingSettings.loadingAsset)
                  ? '插件未运行，无法打开设置页'
                  : '插件未运行或宿主已卸载',
              );
              disabledError.code = 'PLUGIN_DISABLED';
              pendingSettings.unmountedError = disabledError;
            } else {
              const mismatchError: BridgeError = new Error('插件未运行或宿主已卸载：插件版本已更新，正在同步最新版本');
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
    const shouldStartEagerly = (plugin: PluginDescriptor) => {
      if (typeof module.shouldActivateOnStartup === 'function') {
        return module.shouldActivateOnStartup(plugin?.activationEvents);
      }
      return !Array.isArray(plugin?.activationEvents)
        || plugin.activationEvents.length === 0
        || plugin.activationEvents.includes('onStartup');
    };
    const activationTasks: Array<Promise<void>> = [];
    let registeredLazy = false;
    for (const plugin of enabled) {
      if (state.removed || isStale() || !state.plugins) return;
      if (state.pluginReleases.has(plugin.id)) continue;
      const revision = pluginRevision(plugin);
      if (windowsLoopback && plugin.executionMode === 'sandbox') {
        const sandboxErr: BridgeError = new Error(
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
        const ensureLazyToken = async (): Promise<string> => {
          if (!isLazyRevCurrent()) {
            const err: BridgeError = new Error('插件版本已变更，请重新同步');
            err.code = 'PLUGIN_REVISION_MISMATCH';
            throw err;
          }
          const cached = state.pluginTokens.get(plugin.id);
          if (cached) return cached;
          const tokenResponse = plugin.token
            ? { token: plugin.token }
            : await startupRead(signal => corePost('/plugins/' + encodeURIComponent(plugin.id) + '/token', {}, { signal }));
          if (!isLazyRevCurrent()) {
            const err: BridgeError = new Error('插件版本已变更，请重新同步');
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
      let cancelReject: ((err: Error) => void) | null = null;
      const cancelPromise = new Promise<never>((_, reject) => { cancelReject = reject; });
      cancelPromise.catch(() => {});
      const activatingEntry: PluginActivatingRecord = {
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
          const disabledError: BridgeError = new Error('插件已停用');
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
            const disabledError: BridgeError = new Error('插件已停用');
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
            isSandboxPlugin ? plugin.entry!.frame! : (plugin.entry?.renderer || 'renderer.js'),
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
          let loadTimer: ReturnType<typeof setTimeout> | undefined;
          const loadTimeoutPromise = new Promise<never>((_, reject) => {
            loadTimer = setTimeout(() => {
              const timeoutError: BridgeError = new Error(`插件 ${plugin.id} 模块加载超过 ${activationTimeoutMs}ms 未完成`);
              timeoutError.code = 'PLUGIN_ACTIVATION_TIMEOUT';
              reject(timeoutError);
            }, activationTimeoutMs);
            (loadTimer as { unref?: () => void } | undefined)?.unref?.();
          });
          let entry: any;
          try {
            entry = await Promise.race([assetPromise, cancelPromise, loadTimeoutPromise]);
          } finally {
            clearTimeout(loadTimer);
          }
          if (activatingEntry.cancelled || pluginActivating.get(plugin.id) !== activatingEntry) {
            const disabledError: BridgeError = new Error('插件已停用');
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
            const disabledError: BridgeError = new Error('插件已停用');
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
        } catch (error: any) {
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
    id: string,
    element: HTMLElement,
    mountOptions?: { signal?: AbortSignal; version?: string; updatedAt?: string; capabilities?: string[] },
  ): Promise<() => void> {
    const signal = mountOptions?.signal;
    const expectedVersion = typeof mountOptions?.version === 'string' && mountOptions.version ? mountOptions.version : null;
    const expectedUpdatedAt = typeof mountOptions?.updatedAt === 'string' && mountOptions.updatedAt ? mountOptions.updatedAt : null;
    const expectedCaps = Array.isArray(mountOptions?.capabilities) ? mountOptions.capabilities.join(',') : null;
    const matchesExpectedPlugin = (item: PluginDescriptor | undefined) => {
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
      const error: BridgeError = new Error('插件设置页挂载已取消');
      error.code = 'SETTINGS_MOUNT_CANCELLED';
      return error;
    };
    if (signal?.aborted) throw makeCancelledError();
    if (state.removed || isStale()) throw makeHostUnmountedError('插件宿主已卸载');

    const mountController = typeof AbortController === 'function' ? new AbortController() : null;
    const reqEntry: PluginSettingsRequestRecord = {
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

    let active: ReturnType<NonNullable<RendererState['plugins']>['get']> = null;
    const raceMountSignal = <T>(promise: Promise<T>): Promise<T> => {
      const resolveAbortError = (): Error | null => {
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
      let onCtrlAbort: (() => void) | undefined;
      const abortPromise = new Promise<never>((_, reject) => {
        onCtrlAbort = () => reject(resolveAbortError() || makeCancelledError());
        ctrlSignal.addEventListener('abort', onCtrlAbort, { once: true });
      });
      const guarded = Promise.resolve(promise);
      guarded.catch(() => {});
      return Promise.race([guarded, abortPromise]).finally(() => {
        if (onCtrlAbort) ctrlSignal.removeEventListener('abort', onCtrlAbort);
      });
    };

    const abortOrUnmounted = (): Error | null => {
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
    let settingsModule: any = null;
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
            loadPluginAsset(id, module.pluginEntryPath(plugin.entry!.settings!), 'renderSettings', pluginRevisionOf(plugin)),
          );
          reqEntry.loadingAsset = false;
          break;
        } catch (err: any) {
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

      const mountPromise = Promise.resolve().then(() => active!.mountSettings(
        settingsModule,
        element,
        mountController ? { signal: mountController.signal } : undefined,
      ));
      mountPromise.then(lateRelease => {
        if (reqEntry.disposed || reqEntry.cancelled || state.removed || isStale() || state.plugins?.get(id) !== active) {
          lateRelease?.dispose?.();
        }
      }, () => {});
      let release: Disposable;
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
    invokeCommand: (target: unknown) => state.plugins?.invokeLocal?.(target) ?? Promise.resolve(undefined),
    list: () => state.pluginList || [],
    subscribe: (listener: () => void) => {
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

  function dispose(): void {
    cancelPendingRetry();
    stopHudPluginsWatch?.();
    hudLifecycle?.dispose();
    for (const activating of [...state.pluginActivating.values()]) activating.cancel();
    state.pluginActivating.clear();
    const handoffKey = Symbol.for('ekdp.tweaks-remount-handoff.v1');
    const handoffHost = globalThis as Record<PropertyKey, any>;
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

export function createPluginBrowserHost(
  transport: Pick<BridgeTransport, 'request'>,
  pluginToken: (id: string) => string,
  browserNavListeners: Map<string, Set<(url: string) => void>> = new Map(),
): BrowserHost {
  const pluginBrowserHost: BrowserHost = {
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
        set!.delete(listener);
        if (set!.size === 0) browserNavListeners.delete(key);
      };
    },
    close: (pluginId, viewId) => transport.request("browser.view.close", { token: pluginToken(pluginId), viewId }),
  };
  return pluginBrowserHost;
}
// `core.fetch` carries the request body as base64 (`bodyBase64`) and ignores a
// string `body`; that encoding lives in bridge-client.ts.
