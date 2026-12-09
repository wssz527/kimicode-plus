import { markSelfManaged, type SharedDOMObserver } from './dom-observer.js';

export interface SidebarTidyService {
  version: 1;
  sync(owner: string, enabled: boolean): () => void;
}

interface OwnerRegistration {
  enabled: boolean;
  release(): void;
}

interface TidyState {
  owners: Map<string, OwnerRegistration>;
  stopObservation: (() => void) | null;
  stopVisibility: (() => void) | null;
  style: HTMLStyleElement | null;
  active: boolean;
  originalClass: boolean;
  originalOwners: string | null;
}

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

function registryValue<T>(key: symbol): T | undefined {
  return (globalThis as typeof globalThis & { [key: symbol]: T })[key];
}

function descendants(root: Element, output: Element[] = []): Element[] {
  for (const child of Array.from(root.children)) {
    output.push(child);
    descendants(child, output);
  }
  return output;
}

export function sidebarTidyHeaderSafe(doc: Document = document): boolean {
  const header = doc.querySelector('aside.side .ch');
  if (!header) return true;
  const allowed = new Set<Element>();
  for (const selector of ['.ch-brand', '.ch-collapse']) {
    const element: Element | null = header.querySelector(selector);
    if (!element) continue;
    for (let node: Element | null = element; node && node !== header; node = node.parentElement) allowed.add(node);
    for (const descendant of descendants(element)) allowed.add(descendant);
  }
  return !descendants(header).some((element) => {
    if (allowed.has(element)) return false;
    if (typeof element.getBoundingClientRect === 'function') {
      const rect = element.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    }
    return !(element as HTMLElement).hidden;
  });
}

function setOwners(root: HTMLElement, owners: string[]): void {
  if (owners.length > 0) root.setAttribute(OWNERS_ATTR, owners.join(','));
  else root.removeAttribute(OWNERS_ATTR);
}

function setActive(root: HTMLElement, active: boolean): void {
  if (root.classList.contains(ACTIVE_CLASS) === active) return;
  root.classList.toggle(ACTIVE_CLASS, active);
}

function observeSidebar(state: TidyState): void {
  if (![...state.owners.values()].some((registration) => registration.enabled)) {
    state.stopObservation?.();
    state.stopObservation = null;
    return;
  }
  if (state.stopObservation) return;
  const doc = document;
  if (!doc.documentElement || !doc.body) return;
  const observers = registryValue<SharedDOMObserver>(OBSERVER_KEY);
  if (!observers) return;
  const evaluate = () => {
    if (![...state.owners.values()].some((registration) => registration.enabled) || doc.hidden === true || doc.visibilityState === 'hidden') return;
    state.active = sidebarTidyHeaderSafe(doc);
    setActive(doc.documentElement, state.active);
  };
  const onVisibility = () => evaluate();
  doc.addEventListener?.('visibilitychange', onVisibility);
  state.stopVisibility = () => doc.removeEventListener?.('visibilitychange', onVisibility);
  let sidebarDispose: (() => void) | null = null;
  let parentDispose: (() => void) | null = null;
  let mountDispose: (() => void) | null = null;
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
    const sidebar = doc.querySelector<HTMLElement>(TIDY_SELECTOR);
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

function syncState(state: TidyState): void {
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

function createSidebarTidyService(): SidebarTidyService {
  const state: TidyState = {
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

export function installSidebarTidyService(): SidebarTidyService {
  const target = globalThis as typeof globalThis & { [REGISTRY_KEY]?: SidebarTidyService };
  const context = (globalThis as typeof globalThis & { window?: unknown }).window ?? target;
  const existing = target[REGISTRY_KEY] as (SidebarTidyService & { [CONTEXT_KEY]?: unknown }) | undefined;
  if (existing?.version === 1 && typeof existing.sync === 'function' && existing[CONTEXT_KEY] === context) return existing;
  const service = createSidebarTidyService();
  Object.defineProperty(service, CONTEXT_KEY, { value: context });
  Object.defineProperty(target, REGISTRY_KEY, { value: service, configurable: true, enumerable: false, writable: false });
  return service;
}
