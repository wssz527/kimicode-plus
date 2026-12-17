import { ASSETS } from "./shim-assets.js";

// Evaluated at module import time (before activate() installs the chrome shim),
// matching the previous banner so headless tests that stub globalThis.rive keep
// synchronous pet lifecycle behavior while Electron loads Rive lazily.
const monitorLegacyHost = !("chrome" in globalThis);

let boundCtx = null;
let activeController = null;
let loadedRive = null;
let pendingLoad = null;

export function bindRiveAssets(ctx) {
  activeController?.abort();
  boundCtx = ctx || null;
  activeController = typeof AbortController === "function" ? new AbortController() : null;
}

export function getMonitorRive() {
  if (monitorLegacyHost && globalThis.rive?.Rive && globalThis.rive?.RuntimeLoader) {
    return globalThis.rive;
  }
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

export function ensureMonitorRive() {
  const existing = getMonitorRive();
  if (existing) return Promise.resolve(existing);
  if (pendingLoad) return pendingLoad;
  const ctx = boundCtx;
  if (!ctx?.assets?.readText || !ctx?.assets?.readDataURL) {
    return Promise.resolve(null);
  }
  const signal = activeController?.signal;
  const task = (async () => {
    try {
      const [riveSource, wasmUrl, rivUrl] = await Promise.all([
        ctx.assets.readText("assets/rive/rive.js", { signal }),
        ctx.assets.readDataURL("assets/rive/rive.wasm", "application/wasm", { signal }),
        ctx.assets.readDataURL("assets/rive/kimi_avatar_web-PnsTWI-X.riv", "application/octet-stream", { signal }),
      ]);
      if (signal?.aborted || boundCtx !== ctx) return null;
      ASSETS["rive/rive.wasm"] = wasmUrl;
      ASSETS["rive/kimi_avatar_web-PnsTWI-X.riv"] = rivUrl;
      const mod = await importRiveModule(riveSource);
      if (signal?.aborted || boundCtx !== ctx) return null;
      const api = mod?.rive || mod?.default || null;
      if (api?.Rive && api?.RuntimeLoader) {
        loadedRive = api;
        return api;
      }
      return null;
    } catch (error) {
      if (!signal?.aborted) {
        ctx.log?.("warn", `吉祥物 Rive 资产按需加载失败：${error?.message || error}`);
      }
      return null;
    } finally {
      if (pendingLoad === task) pendingLoad = null;
    }
  })();
  pendingLoad = task;
  return task;
}

export function releaseMonitorRive() {
  activeController?.abort();
  activeController = null;
  boundCtx = null;
  pendingLoad = null;
}
