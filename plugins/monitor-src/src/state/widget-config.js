export const CONFIG_KEY = "kimi-statusbar.config";
export const MINI_KEY = "kimi-statusbar.mini";
export const STORAGE_EVENT = "ekdp-monitor-storage-changed";

export function notifyStorage(key, value) {
  if (typeof CustomEvent === "function") {
    globalThis.dispatchEvent?.(new CustomEvent(STORAGE_EVENT, { detail: { key, value } }));
  }
}

function isObject(value) {
  return value != null && typeof value === "object" && !Array.isArray(value);
}

export function hydrateSettings(raw) {
  const next = isObject(raw) ? structuredClone(raw) : {};
  const modules = isObject(next.modules) ? next.modules : {};
  next.modules = {
    ...modules,
    usageChart: { chartRange: "week", ...modules.usageChart },
    pet: { sidebarTidy: false, ...modules.pet },
    speed: { durationFormat: "ttft", ...modules.speed },
    duration: { durationFormat: "ttft", ...modules.duration }
  };
  return next;
}

export function withDesktopDefaults(raw, defaults) {
  const source = isObject(raw) ? { ...raw } : {};
  if (isObject(source.modules?.quotaWeek) && !source.modules.quotaMonth) {
    source.version = Math.max(4, Number(source.version) || 0);
    source.modules = { ...source.modules, quotaMonth: source.modules.quotaWeek };
    for (const key of ["orderMini", "orderFull", "orderHidden"]) {
      if (Array.isArray(source[key])) source[key] = source[key].map(id => id === "quotaWeek" ? "quotaMonth" : id);
    }
  }
  return {
    ...defaults,
    ...source,
    modules: Object.fromEntries(Object.entries(defaults.modules).map(([id, defaults]) => [
      id, { ...defaults, ...source.modules?.[id] }
    ]))
  };
}

export function mergeConfigChanges(latest, before, after) {
  if (JSON.stringify(before) === JSON.stringify(after)) return latest;
  if (!isObject(after)) return after;
  const next = isObject(latest) ? { ...latest } : {};
  for (const [key, value] of Object.entries(after)) {
    if (JSON.stringify(before?.[key]) !== JSON.stringify(value)) {
      next[key] = mergeConfigChanges(next[key], before?.[key], value);
    }
  }
  return next;
}

export async function updateStorage(storage, key, modify, write) {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const current = await storage.get(key);
    const next = modify(current);
    if (!storage.compareAndSet) {
      await write(next);
      return next;
    }
    const result = await storage.compareAndSet(key, current, next);
    if (result.swapped) return next;
  }
  throw new Error("面板设置同时发生了变化，请重试");
}
