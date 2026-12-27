import type { PluginUpdateStatus } from '../api.js';
import {
  createBridgeTransport,
  createInstallSession,
  loadHostModule,
} from './bridge-client.js';
import { createPluginHost, type PluginHostController } from './plugin-host.js';
import { installSharedDOMObserver, markSelfManaged } from './dom-observer.js';
import { installSidebarTidyService } from './sidebar-tidy.js';
import {
  classifyBodyMutations,
  createFocusSyncGate,
  createSlotEngine,
  isNativeHud,
  shouldWatchActiveSession,
  type SlotEnginePluginHooks,
} from './slot-engine.js';
import type {
  PluginUpdateBannerItem,
  RendererInstallOptions,
  RendererInstallResult,
  RendererState,
} from './types.js';

function createPopoutRoot(hud: boolean): HTMLDivElement {
  const root = markSelfManaged(document.createElement('div'));
  root.style.cssText = 'height:100vh;min-height:0;overflow:hidden';
  if (hud) root.dataset.ekdpHud = 'true';
  return root;
}

export async function installNativeRenderer(options: RendererInstallOptions): Promise<RendererInstallResult> {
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
  const state: RendererState = {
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

  let pluginHostRef: PluginHostController | null = null;
  const pluginHooks: SlotEnginePluginHooks = {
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

  function applyStandaloneTheme(theme?: string): void {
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
  let unsubscribeHudNotice: (() => void) | undefined;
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
    const handlers: Array<() => void> = [];
    const action = (key: string, title: string, click: () => void) => {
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

  const deactivatePluginPanel = (pluginId: string, hidePanel = true) => pluginHostRef?.deactivatePluginPanel(pluginId, hidePanel);

  const nativeTabClick = (event: Event) => {
    const target = event.target as Element | null;
    const clickedNative = target?.closest('.ptb-tab:not([data-ekdp-plugin-panel])')
      || target?.closest('.sit-link:not([data-ekd-entry]), .pt-body .pl button.ui-menu-item:not([data-ekd-entry])');
    if (!clickedNative) return;
    if (clickedNative.classList?.contains('ptb-tab') && target?.closest('.ptb-x')) return;
    if (state.activePluginPanel) deactivatePluginPanel(state.activePluginPanel, false);
  };
  const sidebarResetClick = (event: Event) => {
    const target = event.target as Element | null;
    const newChat = target?.closest('button.btn-new-chat:not([data-ekd-sidebar-nav])');
    const sessionRow = target?.closest('[data-session-id]');
    const clickedSession = sessionRow && !target?.closest('[data-session-id] button:not(.row)');
    if (!newChat && !clickedSession) return;
    for (const handle of [...state.pluginMainAreas.values()]) {
      if (handle.mode === 'page') handle.dispose();
    }
  };
  const settingsTabClick = (event: Event) => {
    const target = event.target as Element | null;
    const clicked = target?.closest('.settings-tab-list button.tab[role="tab"]');
    const tab = clicked && !clicked.hasAttribute('data-ekd-settings-tab') ? clicked : null;
    if (tab) {
      if (state.settingsActiveTab) deactivateSettings();
      tab.classList.add('on');
      tab.setAttribute('aria-selected', 'true');
      setTimeout(() => ensure(), 40);
    }
  };
  const settingsScroll = (event: Event) => {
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

  function syncWindowTheme(surface: RendererInstallOptions['surface'], request: RendererState['request']): () => void {
    if (surface === 'plugin') {
      const onThemeChange = (event: Event) => {
        const theme = (event as CustomEvent<{ theme?: unknown }>).detail?.theme;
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
      const parts: string[] = [];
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
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let lastSent: ReturnType<typeof buildSnapshot> | null = null;
    let requestSeq = 0;
    const sameSnapshot = (left: ReturnType<typeof buildSnapshot> | null, right: ReturnType<typeof buildSnapshot>) => Boolean(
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
    const send = (next: ReturnType<typeof buildSnapshot>) => {
      lastSent = next;
      const seq = ++requestSeq;
      const payload: Record<string, unknown> = { theme: next.theme, themeEpoch, themeSeq: seq };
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
        }).catch((error: unknown) => contractDegraded('官方配置刷新', error));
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
      const updatesRes: PluginUpdateStatus = await bridge.coreFetch('GET', '/plugins/updates');
      if (state.removed || isStale() || request !== pluginUpdatesRequest) return;
      const next: PluginUpdateBannerItem[] = [];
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
  const unsubPlugins = pluginEventHost.subscribe('plugins', (event: any) => {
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
