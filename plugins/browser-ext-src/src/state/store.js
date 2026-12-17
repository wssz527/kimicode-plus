import { callExtBridge, formatExtBridgeError } from "../services/extbridge.js";

const sharedByCore = new WeakMap();

export function acquireExtBridge(ctx) {
  const key = ctx.core || ctx;
  let entry = sharedByCore.get(key);
  if (!entry) {
    entry = createStore(ctx);
    sharedByCore.set(key, entry);
  }
  entry.refs += 1;
  return {
    get snapshot() { return entry.snapshot; },
    subscribe: fn => entry.subscribe(fn),
    refresh: () => entry.refresh(),
    takeover: patch => entry.takeover(patch),
    save: patch => entry.save(patch),
    installCert: () => entry.certAction(true),
    uninstallCert: () => entry.certAction(false),
    applySysProxy: () => entry.sysProxyAction(true),
    restoreSysProxy: () => entry.sysProxyAction(false),
    runSelfTest: () => entry.runSelfTest(),
    clearBanner: () => entry.clearBanner(),
    release() {
      entry.refs = Math.max(0, entry.refs - 1);
      if (entry.refs === 0) {
        entry.dispose();
        sharedByCore.delete(key);
      }
    },
  };
}

function createStore(ctx) {
  const listeners = new Set();
  let disposed = false;
  let unsubEvent = null;

  const state = {
    loading: true,
    data: null,
    busy: "",
    banner: null,
    testResult: null,
  };

  const emit = () => {
    const snap = { ...state };
    for (const fn of [...listeners]) {
      try {
        fn(snap);
      } catch {
        // isolate subscriber errors
      }
    }
  };

  const setBanner = (tone, text) => {
    state.banner = text ? { tone, text } : null;
    emit();
  };

  const applyResponseState = res => {
    if (res && typeof res === "object") {
      if (res.state && typeof res.state === "object") {
        state.data = res.state;
      } else if ("runtime" in res || "enabled" in res) {
        state.data = res;
      }
    }
  };

  async function refresh() {
    if (disposed) return;
    try {
      const res = await callExtBridge(ctx.core, "extbridge.status", {});
      if (disposed) return;
      applyResponseState(res);
      state.loading = false;
      emit();
    } catch (cause) {
      if (disposed) return;
      state.loading = false;
      setBanner("error", formatExtBridgeError(cause));
    }
  }

  async function runBusy(kind, fn, timeoutMs = 45_000) {
    if (disposed || state.busy) return null;
    state.busy = kind;
    state.banner = null;
    emit();
    try {
      const res = await fn(timeoutMs);
      if (disposed) return null;
      applyResponseState(res);
      state.loading = false;
      return res;
    } catch (cause) {
      if (disposed) return null;
      setBanner("error", formatExtBridgeError(cause));
      return null;
    } finally {
      if (!disposed) {
        state.busy = "";
        emit();
      }
    }
  }

  async function takeover(patch) {
    const res = await runBusy("takeover", timeoutMs =>
      callExtBridge(ctx.core, "extbridge.takeover", patch || {}, { timeoutMs }), 90_000);
    if (!res || disposed) return res;
    const warning = res.takeover?.warning;
    if (warning === "sysproxy_conflict_pac") {
      setBanner("warn", formatExtBridgeError("sysproxy_conflict_pac"));
    } else if (patch?.enabled === false) {
      setBanner("info", "已关闭浏览器扩展桥接并按共存规则释放系统分流。");
    } else if (res.state?.runtime?.systemProxy?.active) {
      setBanner("ok", "浏览器扩展桥接已一键接管生效，在 Chrome / Edge 的 Kimi 扩展侧边栏即可选择 kcp/ 模型。");
    }
    return res;
  }

  async function save(patch) {
    const res = await runBusy("save", timeoutMs =>
      callExtBridge(ctx.core, "extbridge.save", patch || {}, { timeoutMs }), 20_000);
    if (res && !disposed) {
      setBanner("ok", "已保存扩展桥接设置。");
    }
    return res;
  }

  async function certAction(install) {
    const action = install ? "extbridge.cert.install" : "extbridge.cert.uninstall";
    const res = await runBusy("cert", timeoutMs =>
      callExtBridge(ctx.core, action, {}, { timeoutMs }), 90_000);
    if (res && !disposed) {
      setBanner("ok", install ? "本机专用证书已安装并受系统信任。" : "本机专用证书已卸载。");
    }
    return res;
  }

  async function sysProxyAction(apply) {
    const action = apply ? "extbridge.sysproxy.apply" : "extbridge.sysproxy.restore";
    const res = await runBusy("sysproxy", timeoutMs =>
      callExtBridge(ctx.core, action, {}, { timeoutMs }), 90_000);
    if (res && !disposed) {
      setBanner("ok", apply ? "系统自动分流（PAC）已恢复。" : "系统自动分流已还原。");
    }
    return res;
  }

  async function runSelfTest() {
    state.testResult = null;
    const res = await runBusy("test", timeoutMs =>
      callExtBridge(ctx.core, "extbridge.test", {}, { timeoutMs }), 20_000);
    if (res && !disposed) {
      state.testResult = res.result || null;
      emit();
    }
    return res;
  }

  try {
    if (typeof ctx.events?.on === "function") {
      unsubEvent = ctx.events.on("extbridge", () => {
        if (!state.busy) void refresh();
      });
    }
  } catch {
    // Event subscription is best-effort
  }

  void refresh();

  return {
    refs: 0,
    get snapshot() { return { ...state }; },
    subscribe(fn) {
      listeners.add(fn);
      fn({ ...state });
      return () => { listeners.delete(fn); };
    },
    refresh,
    takeover,
    save,
    certAction,
    sysProxyAction,
    runSelfTest,
    clearBanner() {
      state.banner = null;
      emit();
    },
    dispose() {
      disposed = true;
      listeners.clear();
      try { unsubEvent?.(); } catch {}
      unsubEvent = null;
    },
  };
}
