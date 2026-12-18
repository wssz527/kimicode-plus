import { ASSETS } from "./shim-assets.js";

// Evaluated at module import time (before activate() installs the chrome shim),
// matching the previous banner so headless tests that stub globalThis.rive keep
// synchronous pet lifecycle behavior while Electron loads Rive lazily.
const monitorLegacyHost = !("chrome" in globalThis);
const RIVE_WASM_KEY = "rive/rive.wasm";
const RIVE_MODEL_KEY = "rive/kimi_avatar_web-PnsTWI-X.riv";
const ASSET_RETRY_DELAYS_MS = [80, 180];

let boundCtx = null;
let activeController = null;
let loadedRive = null;
let pendingLoad = null;
let missingAssetsWarned = false;

function hasAssetReader(ctx) {
  return typeof ctx?.assets?.readText === "function"
    && typeof ctx?.assets?.readDataURL === "function";
}

function clearManagedAssets() {
  delete ASSETS[RIVE_WASM_KEY];
  delete ASSETS[RIVE_MODEL_KEY];
}

function legacyGlobalRive() {
  if (!monitorLegacyHost) return null;
  const api = globalThis.rive;
  return api?.Rive && api?.RuntimeLoader ? api : null;
}

export function bindRiveAssets(ctx) {
  activeController?.abort();
  pendingLoad = null;
  loadedRive = null;
  missingAssetsWarned = false;
  clearManagedAssets();
  boundCtx = ctx || null;
  activeController = typeof AbortController === "function" ? new AbortController() : null;
}

export function getMonitorRive() {
  if (hasAssetReader(boundCtx)) return loadedRive;
  const legacy = legacyGlobalRive();
  if (legacy) return legacy;
  return loadedRive;
}

async function importRiveModule(source) {
  if (typeof URL?.createObjectURL === "function" && typeof Blob === "function") {
    const url = URL.createObjectURL(new Blob([source], { type: "text/javascript" }));
    try {
      return await import(/* @vite-ignore */ url);
    } catch (blobErr) {
      if (typeof Buffer === "function") {
        const dataUrl = `data:text/javascript;base64,${Buffer.from(source, "utf8").toString("base64")}`;
        return await import(/* @vite-ignore */ dataUrl);
      }
      throw blobErr;
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  if (typeof Buffer === "function") {
    const dataUrl = `data:text/javascript;base64,${Buffer.from(source, "utf8").toString("base64")}`;
    return await import(/* @vite-ignore */ dataUrl);
  }
  throw new Error("当前运行环境不支持动态加载 Rive 模块");
}

function waitForRetry(delay, signal) {
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve(false);
      return;
    }
    let timer;
    const finish = (continueLoad) => {
      clearTimeout(timer);
      signal?.removeEventListener?.("abort", onAbort);
      resolve(continueLoad);
    };
    const onAbort = () => finish(false);
    timer = setTimeout(() => finish(true), delay);
    signal?.addEventListener?.("abort", onAbort, { once: true });
  });
}

async function loadRiveFromContext(ctx, signal) {
  let lastError = null;
  for (let attempt = 0; attempt <= ASSET_RETRY_DELAYS_MS.length; attempt += 1) {
    if (signal?.aborted || boundCtx !== ctx) return null;
    try {
      const [riveSource, wasmUrl, rivUrl] = await Promise.all([
        ctx.assets.readText("assets/rive/rive.js", { signal }),
        ctx.assets.readDataURL("assets/rive/rive.wasm", "application/wasm", { signal }),
        ctx.assets.readDataURL("assets/rive/kimi_avatar_web-PnsTWI-X.riv", "application/octet-stream", { signal }),
      ]);
      if (signal?.aborted || boundCtx !== ctx) return null;
      const mod = await importRiveModule(riveSource);
      if (signal?.aborted || boundCtx !== ctx) return null;
      const api = mod?.rive || mod?.default || null;
      if (!api?.Rive || !api?.RuntimeLoader) throw new Error("Rive 模块缺少 Rive 或 RuntimeLoader 导出");
      ASSETS[RIVE_WASM_KEY] = wasmUrl;
      ASSETS[RIVE_MODEL_KEY] = rivUrl;
      loadedRive = api;
      return api;
    } catch (error) {
      lastError = error;
      if (signal?.aborted || boundCtx !== ctx) return null;
      const delay = ASSET_RETRY_DELAYS_MS[attempt];
      if (delay === undefined) break;
      const retry = await waitForRetry(delay, signal);
      if (!retry || boundCtx !== ctx) return null;
    }
  }
  if (!signal?.aborted && boundCtx === ctx) {
    ctx.log?.("warn", `吉祥物 Rive 资产按需加载失败：${lastError?.message || lastError}`);
  }
  return null;
}

export function ensureMonitorRive() {
  const existing = getMonitorRive();
  if (existing) return Promise.resolve(existing);
  if (pendingLoad) return pendingLoad;
  const ctx = boundCtx;
  if (!hasAssetReader(ctx)) {
    if (ctx && !missingAssetsWarned) {
      missingAssetsWarned = true;
      ctx.log?.("warn", "当前宿主未提供 ctx.assets，吉祥物 Rive 将保持未加载状态");
    }
    return Promise.resolve(null);
  }
  const signal = activeController?.signal;
  const task = loadRiveFromContext(ctx, signal);
  pendingLoad = task;
  void task.then(() => {
    if (pendingLoad === task) pendingLoad = null;
  });
  return task;
}

export function releaseMonitorRive() {
  activeController?.abort();
  activeController = null;
  boundCtx = null;
  pendingLoad = null;
  loadedRive = null;
  missingAssetsWarned = false;
  clearManagedAssets();
}
