import type { Disposable } from "./context.js";

interface ThemeWatch {
  listeners: Set<() => void>;
  disconnect(): void;
}

const watches = new WeakMap<Document, ThemeWatch>();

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
    const view = doc.defaultView ?? (typeof window === "undefined" ? null : window);
    let observer: MutationObserver | undefined;
    try {
      if (typeof MutationObserver === "function") {
        observer = new MutationObserver(notify);
        observer.observe(doc.documentElement, { attributes: true, attributeFilter: ["data-color-scheme", "data-theme"] });
      }
    } catch { observer?.disconnect(); }
    let query: MediaQueryList | undefined;
    try {
      query = view?.matchMedia?.("(prefers-color-scheme: dark)") ?? globalThis.matchMedia?.("(prefers-color-scheme: dark)");
      if (query?.addEventListener) query.addEventListener("change", notify);
      else query?.addListener?.(notify);
    } catch {}
    watch = {
      listeners,
      disconnect() {
        observer?.disconnect();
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
