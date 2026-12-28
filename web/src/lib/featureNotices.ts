export const BROWSER_EXT_NOTICE_ID = "v0.2.30-browser-ext";
export const FEATURE_NOTICE_DISMISS_KEY = "ekd.featureNoticeDismissed";
const NOTICE_SEEN_EVENT = "ekd:feature-notice-seen";

type NoticeStorage = {
  localStorage?: Partial<Pick<Storage, "getItem" | "setItem">> | null;
  sessionStorage?: Partial<Pick<Storage, "getItem" | "setItem">> | null;
};

function parseSeen(raw: string | null | undefined): string[] {
  if (!raw) return [];
  if (raw === BROWSER_EXT_NOTICE_ID) return [raw];
  try {
    const ids: unknown = JSON.parse(raw);
    return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === "string" && !!id) : [];
  } catch {
    return [];
  }
}

const stores = ["localStorage", "sessionStorage"] as const;

export function readSeenFeatures(storage: NoticeStorage): Set<string> {
  const seen = new Set<string>();
  for (const store of stores) {
    try {
      for (const id of parseSeen(storage[store]?.getItem?.(FEATURE_NOTICE_DISMISS_KEY))) seen.add(id);
    } catch {}
  }
  return seen;
}

export function markFeaturesSeen(storage: NoticeStorage, ids: string[]): void {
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

export function subscribeSeenFeatures(onSeen: (ids: string[]) => void): () => void {
  const onNotice = (event: Event) => {
    const ids = (event as CustomEvent<{ ids?: string[] }>).detail?.ids;
    onSeen(Array.isArray(ids) ? ids : [BROWSER_EXT_NOTICE_ID]);
  };
  const onStorage = (event: StorageEvent) => {
    if (event.key === FEATURE_NOTICE_DISMISS_KEY) onSeen(parseSeen(event.newValue));
  };
  window.addEventListener(NOTICE_SEEN_EVENT, onNotice);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(NOTICE_SEEN_EVENT, onNotice);
    window.removeEventListener("storage", onStorage);
  };
}

export function isBrowserExtSpotlightDismissed(storage: NoticeStorage = typeof window !== "undefined" ? window : {}): boolean {
  return readSeenFeatures(storage).has(BROWSER_EXT_NOTICE_ID);
}

export function markBrowserExtSpotlightDismissed(storage: NoticeStorage = typeof window !== "undefined" ? window : {}): void {
  markFeaturesSeen(storage, [BROWSER_EXT_NOTICE_ID]);
}
