import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { installMiniDomHarness, makeMiniNode } from "./helpers/monitor-dom.js";
import { monitorPluginCtx } from "./helpers/monitor-runtime.js";

const source = readFileSync("../plugins/monitor/renderer.js", "utf8");
const moduleUrl = `data:text/javascript;base64,${Buffer.from(source).toString("base64")}`;
const runtime = globalThis as unknown as Record<string, any>;

const WASM_URL = "data:application/wasm;base64,V0FTTQ==";
const RIV_URL = "data:application/octet-stream;base64,UklW";
const SECOND_RIV_URL = "data:application/octet-stream;base64,U0VDT05E";

let riveModuleNonce = 0;

function riveModuleSource() {
  riveModuleNonce += 1;
  return `
globalThis.__riveAudit.imports += 1;
export const rive = {
  RuntimeLoader: {
    setWasmUrl(url) { globalThis.__riveAudit.wasmUrls.push(url); },
    setWasmFallbackUrl(url) { globalThis.__riveAudit.fallbackUrls.push(url); }
  },
  Fit: { Contain: "contain" },
  Alignment: { Center: "center" },
  Rive: class {
    constructor(config) {
      const audit = globalThis.__riveAudit;
      this.config = config;
      this.cleaned = false;
      audit.instances.push(this);
      queueMicrotask(() => {
        if (this.cleaned) return;
        if (audit.failLoads > 0) {
          audit.failLoads -= 1;
          config.onLoadError?.(new Error("simulated Rive load error"));
        } else {
          config.onLoad?.();
        }
      });
    }
    stop() {}
    play() {}
    startRendering() {}
    stopRendering() {}
    drawFrame() {}
    cleanup() {
      this.cleaned = true;
      globalThis.__riveAudit.cleaned.push(this);
    }
  }
};
// module ${riveModuleNonce}
`;
}

function installAudit() {
  const audit = {
    imports: 0,
    failLoads: 0,
    instances: [] as any[],
    cleaned: [] as any[],
    wasmUrls: [] as string[],
    fallbackUrls: [] as any[],
    staleConstructed: 0,
  };
  runtime.__riveAudit = audit;
  return audit;
}

function deferredMountContext(
  store: Map<string, unknown>,
  disposers: Array<() => void>,
  assets?: Record<string, any>,
) {
  const base = monitorPluginCtx(runtime, store, disposers);
  let mountCallback: ((element: any) => () => void) | null = null;
  let unmount: (() => void) | null = null;
  let host: ReturnType<typeof makeMiniNode> | null = null;
  const ctx = {
    ...base,
    ...(assets ? { assets } : {}),
    ui: {
      mount(_slot: string, callback: (element: any) => () => void) {
        mountCallback = callback;
        return {
          dispose() {
            unmount?.();
            unmount = null;
            host?.remove();
            host = null;
          },
        };
      },
    },
  };
  return {
    ctx,
    mount() {
      assert.ok(mountCallback, "sidebar mount callback was registered");
      host = makeMiniNode("div");
      runtime.document.__docRoot.append(host);
      unmount = mountCallback(host);
      return host;
    },
  };
}

async function waitFor(predicate: () => boolean, message: string, timeoutMs = 2_000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.ok(predicate(), message);
}

async function disposeAll(disposers: Array<() => void>) {
  for (const dispose of disposers.splice(0).reverse()) dispose();
  await new Promise((resolve) => setTimeout(resolve, 20));
}

test("activation stays lazy, mounting loads the three Rive assets, and host assets win over a stale global", async () => {
  const harness = installMiniDomHarness(runtime);
  const audit = installAudit();
  const staleLegacy = {
    RuntimeLoader: {},
    Rive: class {
      constructor() {
        runtime.__riveAudit.staleConstructed += 1;
      }
    },
  };
  runtime.rive = staleLegacy;
  const reads: string[] = [];
  const riveSource = riveModuleSource();
  const assets = {
    readText(path: string) {
      reads.push(path);
      return riveSource;
    },
    readDataURL(path: string) {
      reads.push(path);
      return path.endsWith("rive.wasm") ? WASM_URL : RIV_URL;
    },
  };
  const store = new Map<string, unknown>();
  const disposers: Array<() => void> = [];
  const mount = deferredMountContext(store, disposers, assets);
  try {
    const mod = await import(`${moduleUrl}#lazy-activation`);
    const active = await mod.activate(mount.ctx);
    assert.equal(active?.status, "active");
    assert.deepEqual(reads, [], "activation without a mounted sidebar must not fetch Rive assets");
    assert.equal(audit.imports, 0);
    assert.equal(runtime.rive, staleLegacy);

    mount.mount();
    await waitFor(() => audit.instances.length === 1, "mounted pet should create a Rive instance");

    assert.deepEqual(reads, [
      "assets/rive/rive.js",
      "assets/rive/rive.wasm",
      "assets/rive/kimi_avatar_web-PnsTWI-X.riv",
    ]);
    assert.equal(audit.staleConstructed, 0, "ctx.assets must take precedence over a stale globalThis.rive");
    assert.equal(audit.imports, 1);
    assert.equal(audit.instances[0].config.src, RIV_URL);
    assert.deepEqual(audit.wasmUrls, [WASM_URL]);
    assert.equal(runtime.chrome.runtime.getURL("rive/rive.wasm"), WASM_URL);
    assert.equal(runtime.chrome.runtime.getURL("rive/kimi_avatar_web-PnsTWI-X.riv"), RIV_URL);
    assert.equal(runtime.rive, staleLegacy, "lazy loading must not replace or delete a legacy global");
  } finally {
    await disposeAll(disposers);
    delete runtime.rive;
    delete runtime.__riveAudit;
    harness.restore();
  }
});

test("a synchronous asset read error retries and recovers without stranding the loader", async () => {
  const harness = installMiniDomHarness(runtime);
  const audit = installAudit();
  delete runtime.chrome;
  delete runtime.rive;
  const riveSource = riveModuleSource();
  let reads = 0;
  const assets = {
    readText(path: string) {
      reads += 1;
      if (reads === 1) throw new Error("synchronous read failure");
      assert.equal(path, "assets/rive/rive.js");
      return riveSource;
    },
    readDataURL(path: string) {
      return path.endsWith("rive.wasm") ? WASM_URL : RIV_URL;
    },
  };
  const store = new Map<string, unknown>();
  const disposers: Array<() => void> = [];
  const mount = deferredMountContext(store, disposers, assets);
  try {
    const mod = await import(`${moduleUrl}#sync-read-retry`);
    await mod.activate(mount.ctx);
    mount.mount();
    await waitFor(() => audit.instances.length === 1, "loader should retry and create Rive after a transient error");
    assert.equal(reads, 2);
    assert.equal(audit.imports, 1);
    assert.equal(audit.instances[0].config.src, RIV_URL);
  } finally {
    await disposeAll(disposers);
    delete runtime.rive;
    delete runtime.__riveAudit;
    harness.restore();
  }
});

test("reactivation during an in-flight load aborts the old read and does not reuse its pending promise", async () => {
  const harness = installMiniDomHarness(runtime);
  const audit = installAudit();
  delete runtime.chrome;
  delete runtime.rive;
  const firstSource = riveModuleSource();
  const secondSource = riveModuleSource();
  let firstSignal: AbortSignal | undefined;
  let releaseFirst = () => {};
  const firstAssets = {
    readText(_path: string, options?: { signal?: AbortSignal }) {
      firstSignal = options?.signal;
      return new Promise<string>((resolve) => {
        releaseFirst = () => resolve(firstSource);
      });
    },
    readDataURL(path: string) {
      return path.endsWith("rive.wasm") ? WASM_URL : RIV_URL;
    },
  };
  const secondAssets = {
    readText() {
      return secondSource;
    },
    readDataURL(path: string) {
      return path.endsWith("rive.wasm") ? WASM_URL : SECOND_RIV_URL;
    },
  };
  const disposers: Array<() => void> = [];
  const first = deferredMountContext(new Map(), disposers, firstAssets);
  const second = deferredMountContext(new Map(), disposers, secondAssets);
  try {
    const mod = await import(`${moduleUrl}#reactivation-race`);
    await mod.activate(first.ctx);
    first.mount();
    await waitFor(() => firstSignal !== undefined, "first activation should start loading Rive");

    await disposeAll([disposers.pop()!]);
    assert.equal(firstSignal?.aborted, true, "disposing the first activation aborts its asset read");

    await mod.activate(second.ctx);
    second.mount();
    await waitFor(() => audit.instances.length === 1, "second activation must load Rive independently");
    assert.equal(audit.instances[0].config.src, SECOND_RIV_URL);
    assert.equal(audit.imports, 1);

    releaseFirst();
    await new Promise((resolve) => setTimeout(resolve, 30));
    assert.equal(audit.instances.length, 1, "late completion of the aborted load must not create another instance");
    assert.equal(runtime.chrome.runtime.getURL("rive/kimi_avatar_web-PnsTWI-X.riv"), SECOND_RIV_URL);
  } finally {
    releaseFirst();
    await disposeAll(disposers);
    delete runtime.rive;
    delete runtime.__riveAudit;
    harness.restore();
  }
});

test("onLoadError releases the failed Rive instance and retries until the pet loads", async () => {
  const harness = installMiniDomHarness(runtime);
  const audit = installAudit();
  audit.failLoads = 1;
  delete runtime.chrome;
  delete runtime.rive;
  const riveSource = riveModuleSource();
  const assets = {
    readText() {
      return riveSource;
    },
    readDataURL(path: string) {
      return path.endsWith("rive.wasm") ? WASM_URL : RIV_URL;
    },
  };
  const disposers: Array<() => void> = [];
  const mount = deferredMountContext(new Map(), disposers, assets);
  try {
    const mod = await import(`${moduleUrl}#instance-onload-error`);
    await mod.activate(mount.ctx);
    mount.mount();
    await waitFor(
      () => audit.instances.length === 2 && audit.cleaned.length === 1,
      "failed instance should be cleaned up and replaced by a retry instance",
    );

    assert.equal(audit.instances[0].cleaned, true);
    assert.equal(audit.instances[1].cleaned, false);
    assert.equal(audit.instances[1].config.src, RIV_URL);
    await waitFor(() => audit.instances.length === 2, "retry stabilizes once Rive loads");
    await new Promise((resolve) => setTimeout(resolve, 450));
    assert.equal(audit.instances.length, 2, "successful retry resets the failure budget");
  } finally {
    await disposeAll(disposers);
    delete runtime.rive;
    delete runtime.__riveAudit;
    harness.restore();
  }
});

test("an old host without ctx.assets stays usable and keeps a pre-existing global Rive", async () => {
  const harness = installMiniDomHarness(runtime);
  const audit = installAudit();
  delete runtime.chrome;
  delete runtime.rive;
  const logs: string[] = [];
  const disposers: Array<() => void> = [];
  const noAssets = deferredMountContext(new Map(), disposers);
  (noAssets.ctx as any).log = (_level: string, message: string) => logs.push(message);
  try {
    const mod = await import(`${moduleUrl}#old-host-without-assets`);
    const active = await mod.activate(noAssets.ctx);
    noAssets.mount();
    assert.equal(active?.status, "active");
    assert.equal(audit.instances.length, 0);
    assert.equal(runtime.rive, undefined);
    assert.equal(
      logs.filter((message) => message.includes("ctx.assets")).length,
      1,
      "missing assets should warn once per activation",
    );
    await disposeAll(disposers);

    const legacy = {
      RuntimeLoader: {
        setWasmUrl() {},
        setWasmFallbackUrl() {},
      },
      Fit: { Contain: "contain" },
      Alignment: { Center: "center" },
      Rive: class {
        constructor() {
          runtime.__riveAudit.instances.push(this);
        }
        cleanup() {}
        stop() {}
        play() {}
        startRendering() {}
        stopRendering() {}
      },
    };
    runtime.rive = legacy;
    const legacyMount = deferredMountContext(new Map(), disposers);
    await mod.activate(legacyMount.ctx);
    legacyMount.mount();
    assert.equal(audit.instances.length, 1, "old hosts with a global Rive keep synchronous pet startup");
    await disposeAll(disposers);
    assert.equal(runtime.rive, legacy, "plugin disposal does not delete a host-owned global Rive");
  } finally {
    await disposeAll(disposers);
    delete runtime.rive;
    delete runtime.__riveAudit;
    harness.restore();
  }
});
