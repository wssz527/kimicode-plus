import type { Disposable } from "./context.js";

interface ThemeWatch {
  listeners: Set<() => void>;
  disconnect(): void;
}

interface SharedDOMObserverLike {
  version: number;
  observe(
    options: {
      target: Element;
      attributes?: boolean;
      attributeFilter?: readonly string[];
    },
    callback: () => void,
  ): () => void;
}

const SHARED_OBSERVER_KEY = Symbol.for("ekdp.dom-observer.v1");
const watches = new WeakMap<Document, ThemeWatch>();

function sharedObserver(): SharedDOMObserverLike | null {
  const candidate = (globalThis as typeof globalThis & { [SHARED_OBSERVER_KEY]?: unknown })[SHARED_OBSERVER_KEY];
  if (!candidate || typeof candidate !== "object") return null;
  const hub = candidate as SharedDOMObserverLike;
  return hub.version === 1 && typeof hub.observe === "function" ? hub : null;
}

export function watchHostTheme(doc: Document | null, listener: () => void): Disposable {
  if (!doc?.documentElement) return { dispose() {} };
  let watch = watches.get(doc);
  if (!watch) {
    const listeners = new Set<() => void>();
    const notify = () => {
      for (const callback of [...listeners]) {
        if (!listeners.has(callback)) continue;
        try { callback(); } catch {}
      }
    };
    const root = doc.documentElement;
    let disposeObserver: (() => void) | undefined;
    try {
      const hub = sharedObserver();
      if (hub) {
        disposeObserver = hub.observe({ target: root, attributes: true, attributeFilter: ["data-color-scheme", "data-theme"] }, notify);
      } else if (typeof MutationObserver === "function") {
        const observer = new MutationObserver(notify);
        observer.observe(root, { attributes: true, attributeFilter: ["data-color-scheme", "data-theme"] });
        disposeObserver = () => observer.disconnect();
      }
    } catch { disposeObserver?.(); }
    const view = doc.defaultView ?? (typeof window === "undefined" ? null : window);
    let query: MediaQueryList | undefined;
    try {
      query = view?.matchMedia?.("(prefers-color-scheme: dark)") ?? globalThis.matchMedia?.("(prefers-color-scheme: dark)");
      if (query?.addEventListener) query.addEventListener("change", notify);
      else query?.addListener?.(notify);
    } catch {}
    watch = {
      listeners,
      disconnect() {
        disposeObserver?.();
        if (query?.removeEventListener) query.removeEventListener("change", notify);
        else query?.removeListener?.(notify);
      },
    };
    watches.set(doc, watch);
  }
  const current = watch;
  const subscription = () => listener();
  current.listeners.add(subscription);
  return {
    dispose() {
      if (!current.listeners.delete(subscription) || current.listeners.size) return;
      watches.delete(doc);
      current.disconnect();
    },
  };
}
