import { ASSETS } from "./shim-assets.js";
import { exposeGlobal } from "./services/globals.js";
import { normalizeWidgetConfig } from "../vendor/metrics.js";
import { CONFIG_KEY, MINI_KEY, mergeConfigChanges, notifyStorage, updateStorage, withDesktopDefaults } from "./state/widget-config.js";

const isPluginKey = (key) => typeof key === "string" && (key.startsWith("kimi-statusbar.") || key.startsWith("kcm."));
const mirror = new Map();
let host;
let revisions = new Map();
let writes = new Map();

async function persist(key, value, merge) {
  const ctx = host;
  if (!ctx || !isPluginKey(key)) return;
  const version = (revisions.get(key) || 0) + 1;
  const ownership = revisions;
  ownership.set(key, version);
  syncStorageKey(key, value);
  const commit = async () => {
    const next = merge
      ? await updateStorage(ctx.storage, key, merge, (data) => ctx.storage.set(key, data))
      : value;
    if (!merge) {
      if (value === undefined) await ctx.storage.delete(key);
      else await ctx.storage.set(key, value);
    }
    if (revisions !== ownership || ownership.get(key) !== version) return;
    syncStorageKey(key, next);
    if (key === CONFIG_KEY || key === MINI_KEY) notifyStorage(key, next);
  };
  const operation = (writes.get(key) || Promise.resolve()).then(commit).catch((error) => {
    ctx.log("warn", `面板配置写入失败：${error?.message || error}`);
  });
  writes.set(key, operation);
  await operation;
}

export function storeLayout(before, after, defaults, meta = {}) {
  return persist(CONFIG_KEY, after, (latest) => {
    const targetVersion = Number(after?.version);
    const latestVersion = Number(latest?.version);
    if (meta?.migrated) {
      if (latest != null && Number.isFinite(latestVersion) && Number.isFinite(targetVersion) && latestVersion >= targetVersion) {
        return latest;
      }
      return normalizeWidgetConfig(withDesktopDefaults(latest, defaults));
    }
    const baseline = latest != null && (!Number.isFinite(latestVersion) || latestVersion < targetVersion)
      ? normalizeWidgetConfig(withDesktopDefaults(latest, defaults)) : latest ?? defaults;
    const merged = mergeConfigChanges(baseline, before, after);
    if (merged && typeof merged === "object" && Number.isFinite(targetVersion)
      && (!Number.isFinite(Number(merged.version)) || Number(merged.version) < targetVersion)) {
      merged.version = targetVersion;
    }
    return merged;
  });
}

export function syncStorageKey(key, value) {
  if (!isPluginKey(key)) return;
  if (value === undefined) mirror.delete(key);
  else mirror.set(key, value);
}

function nativeStorage() {
  try {
    return globalThis.localStorage;
  } catch {
    return null;
  }
}

export const monitorLocalStorage = {
  getItem(key) {
    const name = String(key);
    if (name === "kimi-locale") return nativeStorageBeforeBridge()?.getItem(name) ?? null;
    return mirror.has(name) ? String(mirror.get(name)) : null;
  },
  setItem: (key, value) => { void persist(String(key), String(value)); },
  removeItem: (key) => { void persist(String(key), undefined); },
  key: (index) => [...mirror.keys()][index] ?? null,
  get length() { return mirror.size; },
  clear: () => { for (const key of mirror.keys()) void persist(key, undefined); }
};

export const monitorChrome = {
  runtime: {
    getURL: (path) => ASSETS[path] || path,
    sendMessage: async () => undefined
  },
  storage: {
    local: {
      async get(keys) {
        const names = keys == null ? [...mirror.keys()] : Array.isArray(keys) ? keys : [keys];
        return Object.fromEntries(names.filter((key) => mirror.has(key)).map((key) => [key, mirror.get(key)]));
      },
      set: (items) => Promise.all(Object.entries(items).map(([key, value]) => persist(key, value))),
      remove: (keys) => Promise.all((Array.isArray(keys) ? keys : [keys]).map((key) => persist(key, undefined))),
      clear: async () => monitorLocalStorage.clear()
    }
  }
};

let legacyStorage;
let releaseCompatibility = () => {};
const nativeStorageBeforeBridge = () => legacyStorage || nativeStorage();

// Older embedding surfaces with a replaceable storage value also call the adapter directly.
function installCompatibility() {
  const storage = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const cleanups = [];
  if ("chrome" in globalThis) return () => {};
  cleanups.push(exposeGlobal("chrome", monitorChrome));
  if (storage?.configurable && storage.writable && storage.value?.getItem) {
    const native = storage.value;
    legacyStorage = native;
    const scoped = {
      getItem: (key) => isPluginKey(String(key)) ? monitorLocalStorage.getItem(key) : native.getItem(key),
      setItem: (key, value) => isPluginKey(String(key)) ? monitorLocalStorage.setItem(key, value) : native.setItem(key, value),
      removeItem: (key) => isPluginKey(String(key)) ? monitorLocalStorage.removeItem(key) : native.removeItem(key),
      key: (index) => native.key(index),
      get length() { return native.length; },
      clear: monitorLocalStorage.clear
    };
    cleanups.push(exposeGlobal("localStorage", scoped, storage));
  }
  return () => cleanups.reverse().forEach((release) => release());
}

export async function bindStorage(ctx, isDisposed) {
  host = ctx;
  releaseCompatibility = installCompatibility();
  try {
    const keys = await ctx.storage.list();
    if (isDisposed()) return;
    await Promise.all(keys.map(async (key) => {
      try {
        if (!isPluginKey(key)) {
          await ctx.storage.delete(key);
          return;
        }
        const value = await ctx.storage.get(key);
        if (!isDisposed() && !revisions.has(key)) syncStorageKey(key, value);
      } catch {
        ctx.log("warn", `面板配置读取失败：${key}`);
      }
    }));
  } catch (error) {
    ctx.log("warn", `面板配置读取失败：${error?.message || error}`);
  }
}

export function disposeHost() {
  releaseCompatibility();
  releaseCompatibility = () => {};
  legacyStorage = undefined;
  host = undefined;
  writes = new Map();
  revisions = new Map();
  mirror.clear();
}

export function openExternalUrl(url) {
  const target = typeof url === "string" ? url.trim() : "";
  if (!target || !/^https?:\/\//i.test(target)) return false;
  const open = globalThis.window?.open;
  if (typeof open !== "function") return false;
  open.call(globalThis.window, target, "_blank", "noopener,noreferrer");
  return true;
}
