/* 由 plugins/browser-ext-src/build/bundle.mjs 生成 */

// plugins/build/shared/request.js
function requestWithTimeout(core, action, params = {}, { timeoutMs = 15e3, signal } = {}) {
  const timeout = AbortSignal.timeout(timeoutMs);
  const controller = new AbortController();
  const abort = () => controller.abort(signal?.aborted ? signal.reason : timeout.reason);
  if (signal?.aborted) abort();
  signal?.addEventListener("abort", abort, { once: true });
  timeout.addEventListener("abort", abort, { once: true });
  let onAbort;
  const cancelled = new Promise((_, reject) => {
    onAbort = () => reject(controller.signal.reason);
    if (controller.signal.aborted) onAbort();
    else controller.signal.addEventListener("abort", onAbort, { once: true });
  });
  const request = Promise.resolve().then(() => {
    controller.signal.throwIfAborted();
    return core.request(action, params, { signal: controller.signal });
  });
  return Promise.race([request, cancelled]).finally(() => {
    controller.signal.removeEventListener("abort", onAbort);
    signal?.removeEventListener("abort", abort);
    timeout.removeEventListener("abort", abort);
  });
}

// plugins/browser-ext-src/src/services/extbridge.js
var ERROR_MESSAGES = {
  sysproxy_read_failed: "读取系统分流设置失败，请检查网络服务后重试。",
  sysproxy_busy: "另一项系统分流操作正在进行，请在它完成后重试。",
  sysproxy_owner_changed: "系统分流已由另一款应用接管。已保留当前设置，请刷新后再点击切回。",
  ext_bridge_rollback_failed: "设置保存失败且未能完整恢复，请核对监听端口和系统分流。",
  cert_install_cancelled: "你已取消系统证书安装授权。",
  cert_install_failed: "安装本机专用证书失败，请重试或检查系统权限。",
  cert_uninstall_cancelled: "你已取消卸载系统证书。",
  cert_uninstall_failed: "卸载本机专用证书失败，请重试。",
  cert_trust_unsupported_platform: "当前系统不支持自动安装根证书，请手动信任本机证书。",
  cert_not_trusted: "本机专用证书尚未受系统信任，请先完成证书安装。",
  sysproxy_apply_cancelled: "你已取消系统分流（PAC）配置授权。",
  sysproxy_apply_failed: "配置系统自动分流失败，请检查网络设置或改用手动分流规则。",
  sysproxy_restore_cancelled: "你已取消还原系统分流授权。",
  sysproxy_restore_failed: "还原系统自动分流失败，请在系统网络设置中手动关闭自动代理配置。",
  sysproxy_conflict_pac: "检测到系统正在使用其他自动代理脚本（PAC），为免覆盖未自动替换；请在「高级与手动分流」查看手动规则。",
  sysproxy_no_network_service: "未找到活跃的系统网络接口，请确认已联网后重试。",
  sysproxy_unsupported_platform: "当前系统不支持自动写入系统 PAC，请使用「高级与手动分流」中的地址手动配置。",
  ext_bridge_port_in_use: "监听端口已被占用，请在「高级与手动分流」中更换其他端口（如 28768）。",
  invalid_ext_bridge_port: "监听端口必须在 1024–65535 之间。",
  ext_bridge_not_running: "扩展桥接服务尚未启动，请先开启接入。",
  ext_bridge_unavailable: "浏览器扩展桥接引擎尚未就绪，请重启 KimiCode+ 核心后重试。",
  SAFE_MODE: "当前处于安全模式，已暂停浏览器扩展桥接操作。"
};
function formatExtBridgeError(cause) {
  if (!cause) return "操作失败，请稍后重试。";
  const raw = typeof cause === "string" ? cause.trim() : typeof cause?.message === "string" && cause.message.trim() || typeof cause?.code === "string" && cause.code.trim() || String(cause);
  if (ERROR_MESSAGES[raw]) return ERROR_MESSAGES[raw];
  for (const [code, text] of Object.entries(ERROR_MESSAGES)) {
    if (raw.includes(code)) return text;
  }
  return raw || "操作失败，请稍后重试。";
}
function cleanModelDisplayName(model) {
  if (!model) return "";
  let name = String(model.displayName || model.id || "").trim();
  const slash = name.indexOf("/");
  if (slash > 0 && slash < name.length - 1 && !/\s/.test(name.slice(0, slash))) {
    name = name.slice(slash + 1).trim();
  }
  return name || String(model.id || "");
}

// plugins/browser-ext-src/src/state/store.js
var sharedByCore = /* @__PURE__ */ new WeakMap();
function acquireExtBridge(ctx) {
  const key = ctx.core || ctx;
  let entry = sharedByCore.get(key);
  if (!entry) {
    entry = createStore(ctx);
    sharedByCore.set(key, entry);
  }
  entry.refs += 1;
  let released = false;
  return {
    get snapshot() {
      return entry.snapshot;
    },
    subscribe: (fn) => entry.subscribe(fn),
    refresh: () => entry.refresh(),
    takeover: (patch) => entry.takeover(patch),
    save: (patch) => entry.save(patch),
    installCert: () => entry.certAction(true),
    uninstallCert: () => entry.certAction(false),
    applySysProxy: () => entry.sysProxyAction(true),
    restoreSysProxy: () => entry.sysProxyAction(false),
    runSelfTest: () => entry.runSelfTest(),
    clearBanner: () => entry.clearBanner(),
    release() {
      if (released) return;
      released = true;
      entry.refs -= 1;
      if (entry.refs === 0) {
        entry.dispose();
        sharedByCore.delete(key);
      }
    }
  };
}
function createStore(ctx) {
  const listeners = /* @__PURE__ */ new Set();
  let disposed = false;
  let unsubEvent = null;
  const state = {
    loading: true,
    data: null,
    busy: "",
    banner: null,
    testResult: null
  };
  const emit = () => {
    const snap = { ...state };
    for (const fn of [...listeners]) {
      try {
        fn(snap);
      } catch {
      }
    }
  };
  const setBanner = (tone, text) => {
    state.banner = text ? { tone, text } : null;
    emit();
  };
  const applyResponseState = (res) => {
    if (res && typeof res === "object") {
      if (res.state && typeof res.state === "object") {
        state.data = res.state;
      } else if ("runtime" in res || "enabled" in res) {
        state.data = res;
      }
    }
  };
  let revision = 0;
  async function refresh() {
    if (disposed || state.busy) return;
    const read = ++revision;
    try {
      const res = await requestWithTimeout(ctx.core, "extbridge.status", {});
      if (disposed || read !== revision) return;
      applyResponseState(res);
      state.loading = false;
      emit();
    } catch (cause) {
      if (disposed || read !== revision) return;
      state.loading = false;
      setBanner("error", formatExtBridgeError(cause));
    }
  }
  async function runBusy(kind, fn, timeoutMs = 45e3) {
    if (disposed || state.busy) return null;
    ++revision;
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
      queueMicrotask(refresh);
      return null;
    } finally {
      if (!disposed) {
        state.busy = "";
        emit();
      }
    }
  }
  async function takeover(patch) {
    const res = await runBusy("takeover", (timeoutMs) => requestWithTimeout(ctx.core, "extbridge.takeover", patch || {}, { timeoutMs }), 12e4);
    if (!res || disposed) return res;
    const warning = res.takeover?.warning;
    const hasWarning = typeof warning === "string" ? warning.length > 0 : Boolean(warning);
    if (hasWarning) {
      const detail = formatExtBridgeError(warning);
      setBanner("warn", patch?.enabled === false ? `浏览器扩展桥接已关闭，但系统分流还原未完成：${detail} 可点击「还原系统分流」重试。` : detail);
    } else if (patch?.enabled === false) {
      setBanner("info", "已关闭浏览器扩展桥接并按共存规则释放系统分流。");
    } else if (res.state?.runtime?.systemProxy?.active) {
      setBanner("ok", "浏览器扩展桥接已一键接管生效，在 Chrome / Edge 的 Kimi 扩展侧边栏即可选择 kcp/ 模型。");
    }
    return res;
  }
  async function save(patch) {
    const res = await runBusy("save", (timeoutMs) => requestWithTimeout(ctx.core, "extbridge.save", patch || {}, { timeoutMs }), 2e4);
    if (res && !disposed) {
      const rt = res.state?.runtime || {};
      const touchesCatalog = patch && ("hideOfficialModels" in patch || "modelSyncMode" in patch || "selectedModelIds" in patch || "injectModels" in patch || "overrideOfficial" in patch || "targetModelId" in patch);
      if (touchesCatalog && res.state?.enabled && rt.running) {
        if (Number(rt.modelsSyncedAt || 0) > 0) {
          setBanner("ok", "已保存设置，浏览器扩展将在约 5 秒内自动同步。");
        } else {
          setBanner("info", "已保存设置，正等待浏览器扩展拉取新列表（旧缓存到期后会自动同步，之后每次改动 5 秒内生效）。");
        }
      } else {
        setBanner("ok", "已保存扩展桥接设置。");
      }
    }
    return res;
  }
  async function certAction(install) {
    const action = install ? "extbridge.cert.install" : "extbridge.cert.uninstall";
    const res = await runBusy("cert", (timeoutMs) => requestWithTimeout(ctx.core, action, {}, { timeoutMs }), 9e4);
    if (res && !disposed) {
      setBanner("ok", install ? "本机专用证书已安装并受系统信任。" : "本机专用证书已卸载。");
    }
    return res;
  }
  async function sysProxyAction(apply) {
    const action = apply ? "extbridge.sysproxy.apply" : "extbridge.sysproxy.restore";
    const res = await runBusy("sysproxy", (timeoutMs) => requestWithTimeout(ctx.core, action, {}, { timeoutMs }), 9e4);
    if (res && !disposed) {
      const sp = res.systemProxy || res.state?.runtime?.systemProxy;
      if (sp?.siblingOwner || apply && !sp?.active) {
        setBanner("warn", "系统分流归属已改变，已保留当前配置。");
      } else {
        setBanner("ok", apply ? "系统自动分流（PAC）已恢复。" : "系统自动分流已还原。");
      }
    }
    return res;
  }
  async function runSelfTest() {
    state.testResult = null;
    const res = await runBusy("test", (timeoutMs) => requestWithTimeout(ctx.core, "extbridge.test", {}, { timeoutMs }), 2e4);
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
  }
  void refresh();
  return {
    refs: 0,
    get snapshot() {
      return { ...state };
    },
    subscribe(fn) {
      listeners.add(fn);
      fn({ ...state });
      return () => {
        listeners.delete(fn);
      };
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
      try {
        unsubEvent?.();
      } catch {
      }
      unsubEvent = null;
    }
  };
}

// plugins/browser-ext-src/src/styles/browser-ext.css
var browser_ext_default = '.kcp-eb-root {\n  display: flex;\n  flex-direction: column;\n  gap: 12px;\n  font-size: 13px;\n  line-height: 1.5;\n  color: var(--color-text, light-dark(#1f2328, #e6edf3));\n}\n\n.kcp-eb-card {\n  display: flex;\n  flex-direction: column;\n  gap: 10px;\n  padding: 14px 16px;\n  border-radius: 12px;\n  border: 1px solid var(--color-line, light-dark(rgba(0, 0, 0, 0.09), rgba(255, 255, 255, 0.1)));\n  background: var(--color-surface, light-dark(#ffffff, rgba(255, 255, 255, 0.03)));\n}\n\n.kcp-eb-head {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  gap: 10px;\n  flex-wrap: wrap;\n}\n\n.kcp-eb-title-wrap {\n  display: flex;\n  align-items: center;\n  gap: 8px;\n  flex-wrap: wrap;\n  min-width: 0;\n}\n\n.kcp-eb-title {\n  margin: 0;\n  font-size: 14px;\n  font-weight: 600;\n}\n\n.kcp-eb-badge {\n  display: inline-flex;\n  align-items: center;\n  padding: 2px 8px;\n  border-radius: 999px;\n  font-size: 11px;\n  font-weight: 600;\n  white-space: nowrap;\n}\n\n.kcp-eb-badge[data-tone="ok"] {\n  background: light-dark(rgba(22, 163, 74, 0.12), rgba(74, 222, 128, 0.16));\n  color: light-dark(#15803d, #86efac);\n}\n\n.kcp-eb-badge[data-tone="warn"] {\n  background: light-dark(rgba(217, 119, 6, 0.14), rgba(251, 191, 36, 0.18));\n  color: light-dark(#b45309, #fcd34d);\n}\n\n.kcp-eb-badge[data-tone="bad"] {\n  background: light-dark(rgba(220, 38, 38, 0.12), rgba(248, 113, 113, 0.18));\n  color: light-dark(#b91c1c, #fca5a5);\n}\n\n.kcp-eb-badge[data-tone="neutral"] {\n  background: light-dark(rgba(100, 116, 139, 0.12), rgba(148, 163, 184, 0.16));\n  color: var(--color-text-muted, light-dark(#57606a, #9ba3b4));\n}\n\n.kcp-eb-actions {\n  display: flex;\n  align-items: center;\n  gap: 8px;\n  flex-wrap: wrap;\n}\n\n.kcp-eb-btn {\n  display: inline-flex;\n  align-items: center;\n  justify-content: center;\n  gap: 6px;\n  padding: 6px 12px;\n  border-radius: 8px;\n  border: 1px solid var(--color-line, light-dark(rgba(0, 0, 0, 0.14), rgba(255, 255, 255, 0.16)));\n  background: transparent;\n  color: inherit;\n  font-size: 12px;\n  font-weight: 500;\n  cursor: pointer;\n  transition: opacity 0.15s ease, background 0.15s ease;\n}\n\n.kcp-eb-btn:hover:not(:disabled) {\n  background: light-dark(rgba(0, 0, 0, 0.05), rgba(255, 255, 255, 0.08));\n}\n\n.kcp-eb-btn:disabled {\n  opacity: 0.52;\n  cursor: not-allowed;\n}\n\n.kcp-eb-btn--primary {\n  background: var(--color-accent, #2563eb);\n  border-color: var(--color-accent, #2563eb);\n  color: #ffffff;\n}\n\n.kcp-eb-btn--primary:hover:not(:disabled) {\n  background: var(--color-accent, #2563eb);\n  opacity: 0.9;\n}\n\n.kcp-eb-btn--danger {\n  color: light-dark(#b91c1c, #fca5a5);\n  border-color: light-dark(rgba(220, 38, 38, 0.28), rgba(248, 113, 113, 0.3));\n}\n\n.kcp-eb-muted {\n  margin: 0;\n  font-size: 12px;\n  color: var(--color-text-muted, light-dark(#57606a, #9ba3b4));\n}\n\n.kcp-eb-banner {\n  padding: 9px 12px;\n  border-radius: 8px;\n  font-size: 12px;\n  border: 1px solid transparent;\n}\n\n.kcp-eb-banner[data-tone="ok"] {\n  background: light-dark(rgba(22, 163, 74, 0.09), rgba(74, 222, 128, 0.12));\n  border-color: light-dark(rgba(22, 163, 74, 0.22), rgba(74, 222, 128, 0.25));\n  color: light-dark(#166534, #bbf7d0);\n}\n\n.kcp-eb-banner[data-tone="warn"] {\n  background: light-dark(rgba(217, 119, 6, 0.1), rgba(251, 191, 36, 0.12));\n  border-color: light-dark(rgba(217, 119, 6, 0.25), rgba(251, 191, 36, 0.28));\n  color: light-dark(#92400e, #fde68a);\n}\n\n.kcp-eb-banner[data-tone="error"] {\n  background: light-dark(rgba(220, 38, 38, 0.09), rgba(248, 113, 113, 0.12));\n  border-color: light-dark(rgba(220, 38, 38, 0.24), rgba(248, 113, 113, 0.28));\n  color: light-dark(#991b1b, #fecaca);\n}\n\n.kcp-eb-banner[data-tone="info"] {\n  background: light-dark(rgba(37, 99, 235, 0.08), rgba(96, 165, 250, 0.12));\n  border-color: light-dark(rgba(37, 99, 235, 0.2), rgba(96, 165, 250, 0.24));\n}\n\n.kcp-eb-row {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  gap: 12px;\n  flex-wrap: wrap;\n}\n\n.kcp-eb-field {\n  display: flex;\n  flex-direction: column;\n  gap: 4px;\n}\n\n.kcp-eb-label {\n  font-size: 12px;\n  font-weight: 500;\n}\n\n.kcp-eb-select,\n.kcp-eb-input {\n  width: 100%;\n  max-width: 420px;\n  padding: 6px 10px;\n  border-radius: 8px;\n  border: 1px solid var(--color-line, light-dark(rgba(0, 0, 0, 0.15), rgba(255, 255, 255, 0.16)));\n  background: var(--color-bg, light-dark(#ffffff, #161b22));\n  color: inherit;\n  font-size: 12px;\n}\n\n.kcp-eb-input--port {\n  width: 110px;\n}\n\n.kcp-eb-check {\n  display: inline-flex;\n  align-items: center;\n  gap: 8px;\n  font-size: 12px;\n  cursor: pointer;\n}\n\n.kcp-eb-mode-group {\n  display: flex;\n  flex-direction: column;\n  gap: 6px;\n  padding: 10px 12px;\n  border-radius: 10px;\n  border: 1px solid var(--color-line, light-dark(rgba(0, 0, 0, 0.08), rgba(255, 255, 255, 0.09)));\n  background: light-dark(rgba(15, 23, 42, 0.025), rgba(255, 255, 255, 0.025));\n}\n\n.kcp-eb-mode-options {\n  display: flex;\n  flex-wrap: wrap;\n  gap: 8px 16px;\n}\n\n.kcp-eb-model-picker {\n  display: flex;\n  flex-direction: column;\n  gap: 8px;\n  margin-top: 4px;\n}\n\n.kcp-eb-model-grid {\n  display: grid;\n  grid-template-columns: repeat(auto-fill, minmax(190px, 1fr));\n  gap: 6px 10px;\n  max-height: 176px;\n  overflow-y: auto;\n  padding: 8px 10px;\n  border-radius: 8px;\n  border: 1px solid var(--color-line, light-dark(rgba(0, 0, 0, 0.08), rgba(255, 255, 255, 0.1)));\n  background: var(--color-bg, light-dark(#ffffff, rgba(0, 0, 0, 0.16)));\n}\n\n.kcp-eb-model-item {\n  display: flex;\n  align-items: center;\n  gap: 7px;\n  font-size: 12px;\n  cursor: pointer;\n  min-width: 0;\n}\n\n.kcp-eb-model-name {\n  overflow: hidden;\n  text-overflow: ellipsis;\n  white-space: nowrap;\n}\n\n.kcp-eb-model-prov {\n  flex: none;\n  font-size: 11px;\n  color: var(--color-text-muted, light-dark(#57606a, #9ba3b4));\n}\n\n.kcp-eb-btn--xs {\n  padding: 3px 8px;\n  font-size: 11px;\n  border-radius: 6px;\n}\n\n.kcp-eb-details {\n  border-radius: 10px;\n  border: 1px solid var(--color-line, light-dark(rgba(0, 0, 0, 0.09), rgba(255, 255, 255, 0.1)));\n  padding: 10px 14px;\n}\n\n.kcp-eb-details > summary {\n  cursor: pointer;\n  font-size: 12px;\n  font-weight: 600;\n  user-select: none;\n}\n\n.kcp-eb-details-body {\n  display: flex;\n  flex-direction: column;\n  gap: 12px;\n  margin-top: 12px;\n}\n\n.kcp-eb-code {\n  display: block;\n  padding: 8px 10px;\n  border-radius: 8px;\n  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;\n  font-size: 11px;\n  word-break: break-all;\n  background: light-dark(rgba(15, 23, 42, 0.05), rgba(255, 255, 255, 0.06));\n}\n\n.kcp-eb-divider {\n  height: 1px;\n  background: var(--color-line, light-dark(rgba(0, 0, 0, 0.08), rgba(255, 255, 255, 0.08)));\n}\n';

// plugins/browser-ext-src/src/ui/panel.js
var STYLE_ID = "kcp-browser-ext-styles";
function hasOwnSystemProxyResidue(sp) {
  if (sp?.ownService) return true;
  if (!sp || sp.siblingOwner || sp.conflictPac) return false;
  const configuredUrl = String(sp.configuredUrl || "");
  return Boolean(sp.active || /^http:\/\/(?:127\.0\.0\.1|localhost):\d+\/kcp-extbridge\.pac$/i.test(configuredUrl));
}
function ensureStyles(el2) {
  const root = el2?.getRootNode?.();
  const target = root && typeof root.querySelector === "function" && root !== document ? root : document.head;
  if (!target || target.querySelector(`#${STYLE_ID}`)) return;
  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.textContent = browser_ext_default;
  target.appendChild(style);
}
function handlePrimary(store, summary, data) {
  const handover = Boolean(data?.runtime?.systemProxy?.siblingOwner);
  return store.takeover(summary.primaryAction === "takeover-off" ? { enabled: false } : {
    enabled: true,
    allowHandover: handover,
    autoSystemProxy: handover || data?.autoSystemProxy !== false,
    injectModels: data?.injectModels !== false
  });
}
function deriveModelSyncNotice(data) {
  if (!data || !data.enabled) return null;
  const rt = data.runtime || {};
  const cert = rt.cert || {};
  const sp = rt.systemProxy || {};
  if (!rt.running || !cert.trusted || sp.siblingOwner) return null;
  if (data.autoSystemProxy !== false && !sp.active && !sp.conflictPac) return null;
  const cfgRev = Number(rt.modelsConfigRev || 0);
  const syncRev = Number(rt.modelsSyncedRev || 0);
  const syncAt = Number(rt.modelsSyncedAt || 0);
  if (syncAt > 0 && (cfgRev === 0 || syncRev >= cfgRev)) {
    return {
      tone: "ok",
      text: "浏览器扩展已同步最新模型列表（后续修改将在约 5 秒内自动刷新，无需刷新网页或重载扩展）。"
    };
  }
  if (syncAt > 0 && syncRev < cfgRev) {
    return {
      tone: "info",
      text: "配置已保存，正等待浏览器扩展自动刷新（约 5 秒内生效，无需刷新网页或重载扩展）。"
    };
  }
  return {
    tone: "info",
    text: "已开启接入，正等待浏览器扩展同步模型列表（若开启前刚打开过扩展，官方本地缓存到期后会自动刷新，之后每次改动约 5 秒内生效；无需手动重载扩展）。"
  };
}
function deriveStatusSummary(data) {
  if (!data) {
    return {
      badge: "加载中…",
      tone: "neutral",
      primaryLabel: "一键开启接入",
      primaryStyle: "primary",
      primaryAction: "takeover-on",
      detail: "正在读取浏览器扩展桥接状态…"
    };
  }
  const rt = data.runtime || {};
  const cert = rt.cert || {};
  const sp = rt.systemProxy || {};
  const sib = sp.siblingOwner || null;
  const sibName = sib?.appName || "KimiWork +";
  const enabled = Boolean(data.enabled);
  const autoSys = data.autoSystemProxy !== false;
  const port = Number(rt.port || data.port || 28767);
  if (sib) {
    return {
      badge: sp.ownService ? "多个网络接口分别接入" : `当前由 ${sibName} 代理`,
      tone: "warn",
      primaryLabel: "切回 KimiCode+ 代理",
      primaryStyle: "primary",
      primaryAction: "takeover-on",
      detail: sp.ownService ? "还原仅清理 KimiCode+ 负责的接口。切回会接替另一款应用的分流。" : `当前浏览器扩展分流正由 ${sibName} 负责，点击「切回 KimiCode+ 代理」会启用自动分流并接替它，原有代理设置将保留。`
    };
  }
  if (!enabled) {
    if (hasOwnSystemProxyResidue(sp)) {
      return {
        badge: "未开启 · 系统分流待还原",
        tone: "warn",
        primaryLabel: "一键开启接入",
        primaryStyle: "primary",
        primaryAction: "takeover-on",
        detail: "浏览器扩展桥接已关闭，但 KimiCode+ 的系统分流配置仍在系统中。点击「还原系统分流」即可恢复原有代理设置。"
      };
    }
    const chainHint = sp.chainedProxy ? `（已检测到现有代理 ${sp.chainedProxy}，开启后会自动串联，不冲突）` : "（兼容无代理与 TUN 模式，关闭即自动还原）";
    return {
      badge: "未开启",
      tone: "neutral",
      primaryLabel: "一键开启接入",
      primaryStyle: "primary",
      primaryAction: "takeover-on",
      detail: `把 Kimi Code 已配置的全部模型接入 Chrome / Edge 的 Kimi 官方浏览器扩展${chainHint}。`
    };
  }
  if (!rt.running) {
    return {
      badge: "未监听（检查端口）",
      tone: "bad",
      primaryLabel: "重新启动接入",
      primaryStyle: "primary",
      primaryAction: "takeover-on",
      detail: `本地端口 127.0.0.1:${port} 启动失败或被占用，请在下方「高级与手动分流」调整端口。`
    };
  }
  if (!cert.trusted) {
    return {
      badge: "待安装证书",
      tone: "warn",
      primaryLabel: "安装证书并生效",
      primaryStyle: "primary",
      primaryAction: "takeover-on",
      detail: "尚未信任仅限 agent-gw.kimi.com 的本机专用证书；点击按钮确认一次系统提示即可生效。"
    };
  }
  if (sp.conflictPac) {
    return {
      badge: `运行中 · 手动分流 :${port}`,
      tone: "warn",
      primaryLabel: "关闭接入",
      primaryStyle: "outline",
      primaryAction: "takeover-off",
      detail: `检测到系统正在使用其他 PAC（${sp.conflictPacUrl || "已配置"}），未覆盖原规则；请展开下方「高级与手动分流」复制手动分流规则。`
    };
  }
  if (sp.active) {
    const detail = sp.chainedProxy ? `系统自动分流已生效（仅分流 agent-gw.kimi.com，其余网站已自动串联现有代理 ${sp.chainedProxy}）。` : "系统自动分流已生效（仅分流 agent-gw.kimi.com，其余网站直连或继续走 TUN）。";
    return {
      badge: "已一键接入",
      tone: "ok",
      primaryLabel: "关闭接入",
      primaryStyle: "outline",
      primaryAction: "takeover-off",
      detail
    };
  }
  if (autoSys) {
    return {
      badge: "待启用系统分流",
      tone: "warn",
      primaryLabel: "开启系统分流",
      primaryStyle: "primary",
      primaryAction: "takeover-on",
      detail: "本机代理与证书已就绪，但系统自动分流当前未生效（可能被代理软件重设）；点击开启或恢复系统分流。"
    };
  }
  return {
    badge: `运行中 · 手动分流 :${port}`,
    tone: "ok",
    primaryLabel: "关闭接入",
    primaryStyle: "outline",
    primaryAction: "takeover-off",
    detail: `手动分流模式已就绪（127.0.0.1:${port}），可在下方复制 PAC 或代理软件分流规则。`
  };
}
function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === void 0 || v === null || v === false) continue;
    if (k === "className") node.className = v;
    else if (k === "text") node.textContent = String(v);
    else if (k === "dataset") {
      for (const [dk, dv] of Object.entries(v)) {
        if (dv !== void 0 && dv !== null) node.dataset[dk] = String(dv);
      }
    } else if (k.startsWith("on") && typeof v === "function") {
      node.addEventListener(k.slice(2).toLowerCase(), v);
    } else if (k === "checked" || k === "disabled" || k === "selected" || k === "open") {
      node[k] = Boolean(v);
    } else if (k === "value") {
      node.value = String(v);
    } else {
      node.setAttribute(k, String(v));
    }
  }
  for (const child of children) {
    if (child === null || child === void 0 || child === false) continue;
    node.appendChild(typeof child === "string" ? document.createTextNode(child) : child);
  }
  return node;
}
function mountExtBridgePanel(ctx, container, store) {
  ensureStyles(container);
  let advancedOpen = false;
  let portDraft = "";
  let lastRenderedPort = null;
  const root = el("div", { className: "kcp-eb-root" });
  container.replaceChildren(root);
  const copyText = async (text, label) => {
    try {
      await navigator.clipboard.writeText(text);
      ctx.log?.("info", `已复制 ${label}`);
    } catch {
    }
  };
  const render = (snap) => {
    const data = snap.data;
    const busy = Boolean(snap.busy);
    const summary = deriveStatusSummary(data);
    const rt = data?.runtime || {};
    const cert = rt.cert || {};
    const sp = rt.systemProxy || {};
    const sib = sp.siblingOwner || null;
    const models = Array.isArray(data?.models) ? data.models : [];
    const port = Number(rt.port || data?.port || 28767);
    if (lastRenderedPort !== port) {
      lastRenderedPort = port;
      portDraft = String(port);
    }
    if (sp.conflictPac) advancedOpen = true;
    const children = [];
    const primaryBtn = el("button", {
      type: "button",
      className: `kcp-eb-btn ${summary.primaryStyle === "primary" ? "kcp-eb-btn--primary" : ""}`,
      disabled: busy || snap.loading,
      text: snap.busy === "takeover" ? "正在处理…" : summary.primaryLabel,
      onClick: () => handlePrimary(store, summary, data)
    });
    const showRecoverSysProxy = Boolean(
      data?.enabled && rt.running && cert.trusted && !sp.active && !sp.conflictPac && !sib && sp.supported !== false
    );
    const showRestoreSysProxy = Boolean((!data?.enabled || sib || sp.conflictPac) && hasOwnSystemProxyResidue(sp));
    const recoverBtn = showRecoverSysProxy ? el("button", {
      type: "button",
      className: "kcp-eb-btn",
      disabled: busy,
      text: snap.busy === "sysproxy" ? "正在恢复…" : "恢复系统分流",
      onClick: () => void store.applySysProxy()
    }) : null;
    const restoreSysProxyBtn = showRestoreSysProxy ? el("button", {
      type: "button",
      className: "kcp-eb-btn",
      disabled: busy,
      text: snap.busy === "sysproxy" ? "正在还原…" : "还原系统分流",
      onClick: () => void store.restoreSysProxy()
    }) : null;
    const refreshBtn = el("button", {
      type: "button",
      className: "kcp-eb-btn",
      disabled: busy,
      text: "刷新",
      onClick: () => void store.refresh()
    });
    const statusCard = el(
      "div",
      { className: "kcp-eb-card" },
      el(
        "div",
        { className: "kcp-eb-head" },
        el(
          "div",
          { className: "kcp-eb-title-wrap" },
          el("h4", { className: "kcp-eb-title", text: "浏览器扩展桥接（Chrome / Edge）" }),
          el("span", { className: "kcp-eb-badge", dataset: { tone: summary.tone }, text: summary.badge })
        ),
        el("div", { className: "kcp-eb-actions" }, primaryBtn, recoverBtn, restoreSysProxyBtn, refreshBtn)
      ),
      el("p", { className: "kcp-eb-muted", text: summary.detail }),
      snap.banner ? el("div", { className: "kcp-eb-banner", dataset: { tone: snap.banner.tone }, text: snap.banner.text }) : null
    );
    children.push(statusCard);
    if (data) {
      const injectEnabled = data.injectModels !== false;
      const syncMode = data.modelSyncMode === "selected" ? "selected" : "all";
      const savedSelectedIds = Array.isArray(data.selectedModelIds) ? data.selectedModelIds.filter((id) => typeof id === "string" && id.trim()) : [];
      const availableIds = new Set(models.map((m) => m.id));
      const selectedSet = new Set(savedSelectedIds.filter((id) => availableIds.has(id)));
      const activeInjectedCount = !injectEnabled ? 0 : syncMode === "selected" ? selectedSet.size : models.length;
      const injectCheck = el("input", {
        type: "checkbox",
        checked: injectEnabled,
        disabled: busy,
        onChange: (e) => void store.save({ injectModels: Boolean(e.target.checked) })
      });
      const hideOfficialCheck = injectEnabled ? el(
        "label",
        { className: "kcp-eb-check" },
        el("input", {
          type: "checkbox",
          checked: Boolean(data.hideOfficialModels),
          disabled: busy,
          onChange: (e) => void store.save({ hideOfficialModels: Boolean(e.target.checked) })
        }),
        "隐藏官方模型（仅显示 Kimi Code 导入的模型；不隐藏时官方模型在前，导入模型在后）"
      ) : null;
      const modeAllRadio = el("input", {
        type: "radio",
        name: "kcp-eb-sync-mode",
        value: "all",
        checked: syncMode === "all",
        disabled: busy,
        onChange: () => {
          if (syncMode !== "all") void store.save({ modelSyncMode: "all" });
        }
      });
      const modeSelectedRadio = el("input", {
        type: "radio",
        name: "kcp-eb-sync-mode",
        value: "selected",
        checked: syncMode === "selected",
        disabled: busy,
        onChange: () => {
          if (syncMode !== "selected") {
            const initial = selectedSet.size > 0 ? [...selectedSet] : models.map((m) => m.id);
            void store.save({ modelSyncMode: "selected", selectedModelIds: initial });
          }
        }
      });
      let modelPickerNode = null;
      if (injectEnabled && syncMode === "selected") {
        const selectAllBtn = el("button", {
          type: "button",
          className: "kcp-eb-btn kcp-eb-btn--xs",
          disabled: busy || models.length === 0 || selectedSet.size === models.length,
          text: "全选",
          onClick: () => void store.save({ modelSyncMode: "selected", selectedModelIds: models.map((m) => m.id) })
        });
        const clearAllBtn = el("button", {
          type: "button",
          className: "kcp-eb-btn kcp-eb-btn--xs",
          disabled: busy || selectedSet.size === 0,
          text: "清空",
          onClick: () => void store.save({ modelSyncMode: "selected", selectedModelIds: [] })
        });
        const grid = el(
          "div",
          { className: "kcp-eb-model-grid" },
          ...models.map((m) => {
            const clean = cleanModelDisplayName(m);
            const checked = selectedSet.has(m.id);
            return el(
              "label",
              { className: "kcp-eb-model-item", title: m.providerLabel ? `${clean} · ${m.providerLabel}` : clean },
              el("input", {
                type: "checkbox",
                checked,
                disabled: busy,
                onChange: (e) => {
                  const next = new Set(selectedSet);
                  if (e.target.checked) next.add(m.id);
                  else next.delete(m.id);
                  void store.save({ modelSyncMode: "selected", selectedModelIds: [...next] });
                }
              }),
              el("span", { className: "kcp-eb-model-name", text: clean }),
              m.providerLabel ? el("span", { className: "kcp-eb-model-prov", text: m.providerLabel }) : null
            );
          })
        );
        modelPickerNode = el(
          "div",
          { className: "kcp-eb-model-picker" },
          el(
            "div",
            { className: "kcp-eb-row" },
            el("span", {
              className: "kcp-eb-muted",
              text: models.length > 0 ? `已勾选 ${selectedSet.size} / ${models.length} 个模型导入浏览器扩展侧边栏` : "暂未发现可用的 Kimi Code 模型"
            }),
            el("div", { className: "kcp-eb-actions" }, selectAllBtn, clearAllBtn)
          ),
          models.length > 0 ? grid : null,
          models.length > 0 && selectedSet.size === 0 ? el("p", { className: "kcp-eb-muted", text: "未勾选任何模型时，侧边栏下拉框将仅保留官方模型。" }) : null
        );
      }
      const modeSection = injectEnabled ? el(
        "div",
        { className: "kcp-eb-mode-group" },
        el("span", { className: "kcp-eb-label", text: "模型导入方式" }),
        el(
          "div",
          { className: "kcp-eb-mode-options" },
          el("label", { className: "kcp-eb-check" }, modeAllRadio, `同步全部 Kimi Code 模型（与当前配置保持一致，共 ${models.length} 个）`),
          el("label", { className: "kcp-eb-check" }, modeSelectedRadio, "仅导入选定模型")
        ),
        modelPickerNode
      ) : null;
      const currentTarget = data.overrideQuickActions || data.overrideOfficial ? data.targetModelId || "" : "";
      const selectEl = el("select", {
        className: "kcp-eb-select",
        disabled: busy,
        onChange: (e) => {
          const val = e.target.value;
          if (!val) {
            void store.save({ targetModelId: "", overrideQuickActions: false, overrideOfficial: false });
          } else {
            void store.save({ targetModelId: val, overrideQuickActions: true });
          }
        }
      });
      selectEl.appendChild(el("option", {
        value: "",
        selected: !currentTarget,
        text: "官方默认（不替换网页划词，侧边栏仍可自由选择 kcp/ 模型）"
      }));
      for (const m of models) {
        const clean = cleanModelDisplayName(m);
        const recTag = m.id === data.recommendedModelId ? " · 推荐" : "";
        const prov = m.providerLabel ? ` · ${m.providerLabel}` : "";
        const proto = m.protocol && m.protocol !== "openai" ? ` [${m.protocol}]` : "";
        selectEl.appendChild(el("option", {
          value: m.id,
          selected: currentTarget === m.id,
          text: `${clean}${prov}${proto}${recTag}`
        }));
      }
      if (currentTarget && !models.some((m) => m.id === currentTarget)) {
        selectEl.appendChild(el("option", {
          value: currentTarget,
          selected: true,
          text: `${currentTarget}（已从 Kimi Code 移除）`
        }));
      }
      const activeTarget = data.activeTargetModel;
      const unavailableBanner = (data.overrideQuickActions || data.overrideOfficial) && activeTarget && activeTarget.available === false ? el("div", {
        className: "kcp-eb-banner",
        dataset: { tone: "error" },
        text: `已选模型「${activeTarget.id}」当前不可用：划词/替换请求会直接报错，绝不静默回退扣官方额度，请改选其他模型或切回「官方默认」。`
      }) : null;
      const overrideOfficialCheck = currentTarget ? el(
        "label",
        { className: "kcp-eb-check" },
        el("input", {
          type: "checkbox",
          checked: Boolean(data.overrideOfficial),
          disabled: busy,
          onChange: (e) => void store.save({ overrideOfficial: Boolean(e.target.checked), targetModelId: currentTarget })
        }),
        "同时设为浏览器扩展默认模型（覆盖官方默认模型）"
      ) : null;
      const modelSyncNotice = deriveModelSyncNotice(data);
      const modelSyncBanner = modelSyncNotice ? el("div", {
        className: "kcp-eb-banner",
        dataset: { tone: modelSyncNotice.tone, ebSyncNotice: "true" },
        text: modelSyncNotice.text
      }) : null;
      const modelsCard = el(
        "div",
        { className: "kcp-eb-card" },
        el(
          "div",
          { className: "kcp-eb-head" },
          el("h4", {
            className: "kcp-eb-title",
            text: syncMode === "selected" && injectEnabled ? `Kimi Code 模型映射（已选 ${activeInjectedCount} / ${models.length} 个模型）` : `Kimi Code 模型映射（已发现 ${models.length} 个模型）`
          }),
          el("span", { className: "kcp-eb-muted", text: "零重复录 Key · 关窗常驻在线" })
        ),
        el(
          "label",
          { className: "kcp-eb-check" },
          injectCheck,
          "向浏览器扩展侧边栏下拉框注入 Kimi Code 模型（kcp/ 前缀）"
        ),
        hideOfficialCheck,
        modeSection,
        modelSyncBanner,
        el(
          "div",
          { className: "kcp-eb-field" },
          el("span", { className: "kcp-eb-label", text: "网页划词解释 / 翻译模型" }),
          selectEl,
          el("p", {
            className: "kcp-eb-muted",
            text: "支持 OpenAI / Kimi Code / Anthropic / OpenAI Responses / Gemini 全协议流式转发；kcp/managed:kimi-code 自动跟随多账号切换。"
          })
        ),
        overrideOfficialCheck,
        unavailableBanner
      );
      children.push(modelsCard);
      const intercepted = Number(rt.interceptedRequests || 0);
      const passthrough = Number(rt.passthroughRequests || 0);
      let statsText = "在浏览器扩展侧边栏发一条消息后，这里会实时显示已转发次数与最近服务的模型。";
      if (rt.lastError) {
        statsText = `最近异常：${rt.lastError}`;
      } else if (intercepted > 0 || passthrough > 0) {
        const parts = [`已转发 ${intercepted} 次`];
        if (rt.lastModel) parts.push(`最近模型 ${rt.lastModel}`);
        parts.push(`直通官方 ${passthrough} 次`);
        statsText = parts.join(" · ");
      }
      let testBanner = null;
      if (snap.testResult) {
        const tr = snap.testResult;
        const okText = tr.ok ? `自检通过（${tr.durationMs || 0} ms）：本机代理 ${tr.listenAddr} 正常、证书已受信任、TLS 握手成功、已注入 ${tr.injectedModelCount || 0} 个 kcp/ 模型。` : `自检未完全通过（${tr.durationMs || 0} ms）：代理=${tr.proxyRunning ? "正常" : "未运行"} · 证书信任=${tr.certTrusted ? "已信任" : "未信任"} · TLS=${tr.tlsHandshakeOk ? "成功" : "失败"} · 模型接口=${tr.modelsEndpointOk ? "正常" : "异常"}${tr.error ? `（${tr.error}）` : ""}`;
        testBanner = el("div", {
          className: "kcp-eb-banner",
          dataset: { tone: tr.ok ? "ok" : "warn" },
          text: okText
        });
      }
      const diagCard = el(
        "div",
        { className: "kcp-eb-card" },
        el(
          "div",
          { className: "kcp-eb-row" },
          el("p", { className: "kcp-eb-muted", text: statsText }),
          el("button", {
            type: "button",
            className: "kcp-eb-btn",
            disabled: busy || !rt.running,
            text: snap.busy === "test" ? "正在自检…" : "一键端到端自检",
            onClick: () => void store.runSelfTest()
          })
        ),
        testBanner
      );
      children.push(diagCard);
      const portInput = el("input", {
        type: "number",
        min: "1024",
        max: "65535",
        value: portDraft,
        className: "kcp-eb-input kcp-eb-input--port",
        disabled: busy,
        onInput: (e) => {
          portDraft = e.target.value;
        }
      });
      const savePortBtn = el("button", {
        type: "button",
        className: "kcp-eb-btn",
        disabled: busy,
        text: "保存端口",
        onClick: () => {
          const parsed = Number.parseInt(portDraft, 10);
          if (!Number.isInteger(parsed) || parsed < 1024 || parsed > 65535) return;
          void store.save({ port: parsed });
        }
      });
      const autoSysCheck = el("input", {
        type: "checkbox",
        checked: data.autoSystemProxy !== false,
        disabled: busy,
        onChange: (e) => void store.save({ autoSystemProxy: Boolean(e.target.checked) })
      });
      const canRestore = hasOwnSystemProxyResidue(sp);
      const restoreBtn = canRestore ? el("button", {
        type: "button",
        className: "kcp-eb-btn",
        disabled: busy,
        text: snap.busy === "sysproxy" ? "正在还原…" : "还原系统分流",
        onClick: () => void store.restoreSysProxy()
      }) : null;
      const certMeta = cert.exists ? `KimiCode+ Local Extension CA（仅限 agent-gw.kimi.com） · 指纹 ${(cert.fingerprintSha256 || "").slice(0, 16)}…${cert.expiresAt ? ` · 有效期至 ${cert.expiresAt.slice(0, 10)}` : ""}` : "尚未生成本机专用证书（首次开启接入时自动生成）。";
      const pacUrl = `http://127.0.0.1:${port}/kcp-extbridge.pac`;
      const clashRule = `DOMAIN,agent-gw.kimi.com,KimiCodeExtBridge  # HTTP 代理 127.0.0.1:${port}`;
      const details = el(
        "details",
        {
          className: "kcp-eb-details",
          open: advancedOpen,
          onToggle: (e) => {
            advancedOpen = Boolean(e.target.open);
          }
        },
        el("summary", { text: "高级与手动分流（端口 / 证书 / PAC 与代理软件规则）" }),
        el(
          "div",
          { className: "kcp-eb-details-body" },
          el(
            "div",
            { className: "kcp-eb-row" },
            el("label", { className: "kcp-eb-check" }, autoSysCheck, "自动配置系统分流（PAC，推荐）"),
            restoreBtn
          ),
          el(
            "div",
            { className: "kcp-eb-row" },
            el("div", { className: "kcp-eb-actions" }, el("span", { className: "kcp-eb-label", text: "本地监听端口：" }), portInput, savePortBtn)
          ),
          el("div", { className: "kcp-eb-divider" }),
          el(
            "div",
            { className: "kcp-eb-row" },
            el(
              "div",
              { className: "kcp-eb-field" },
              el(
                "div",
                { className: "kcp-eb-title-wrap" },
                el("span", { className: "kcp-eb-label", text: "本机受限 CA 证书" }),
                el("span", {
                  className: "kcp-eb-badge",
                  dataset: { tone: cert.trusted ? "ok" : cert.exists ? "warn" : "neutral" },
                  text: cert.trusted ? "已受信任" : cert.exists ? "未信任" : "未生成"
                })
              ),
              el("p", { className: "kcp-eb-muted", text: certMeta })
            ),
            el(
              "div",
              { className: "kcp-eb-actions" },
              !cert.trusted ? el("button", {
                type: "button",
                className: "kcp-eb-btn",
                disabled: busy,
                text: snap.busy === "cert" ? "正在安装…" : "安装证书",
                onClick: () => void store.installCert()
              }) : null,
              cert.exists ? el("button", {
                type: "button",
                className: "kcp-eb-btn kcp-eb-btn--danger",
                disabled: busy,
                text: snap.busy === "cert" ? "正在卸载…" : "卸载证书",
                onClick: () => void store.uninstallCert()
              }) : null
            )
          ),
          el("div", { className: "kcp-eb-divider" }),
          el(
            "div",
            { className: "kcp-eb-field" },
            el(
              "div",
              { className: "kcp-eb-row" },
              el("span", { className: "kcp-eb-label", text: "PAC 地址（SwitchyOmega / 系统手动配置）" }),
              el("button", {
                type: "button",
                className: "kcp-eb-btn",
                text: "复制 PAC",
                onClick: () => void copyText(pacUrl, "PAC 地址")
              })
            ),
            el("code", { className: "kcp-eb-code", text: pacUrl })
          ),
          el(
            "div",
            { className: "kcp-eb-field" },
            el(
              "div",
              { className: "kcp-eb-row" },
              el("span", { className: "kcp-eb-label", text: "Clash / Mihomo 手动分流规则" }),
              el("button", {
                type: "button",
                className: "kcp-eb-btn",
                text: "复制规则",
                onClick: () => void copyText(clashRule, "手动分流规则")
              })
            ),
            el("code", { className: "kcp-eb-code", text: clashRule })
          )
        )
      );
      children.push(details);
    }
    root.replaceChildren(...children.filter(Boolean));
  };
  const unsubscribe = store.subscribe(render);
  return () => {
    unsubscribe();
    root.remove();
  };
}

// plugins/browser-ext-src/src/ui/general-slot.js
function mountGeneralSlotCard(ctx, container, store) {
  ensureStyles(container);
  let expanded = false;
  let unmountPanel = null;
  const wrapper = document.createElement("div");
  wrapper.className = "kcp-eb-root";
  container.replaceChildren(wrapper);
  const render = (snap) => {
    if (expanded) {
      if (!unmountPanel) {
        const panelHost = document.createElement("div");
        const collapseBar = document.createElement("div");
        collapseBar.className = "kcp-eb-row";
        const hint = document.createElement("span");
        hint.className = "kcp-eb-muted";
        hint.textContent = "浏览器扩展桥接详细配置";
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "kcp-eb-btn";
        btn.textContent = "收起";
        btn.addEventListener("click", () => {
          expanded = false;
          unmountPanel?.();
          unmountPanel = null;
          render(store.snapshot);
        });
        collapseBar.append(hint, btn);
        wrapper.replaceChildren(collapseBar, panelHost);
        unmountPanel = mountExtBridgePanel(ctx, panelHost, store);
      }
      return;
    }
    const data = snap.data;
    const summary = deriveStatusSummary(data);
    const busy = Boolean(snap.busy);
    const modelsCount = Array.isArray(data?.models) ? data.models.length : 0;
    const card = document.createElement("div");
    card.className = "kcp-eb-card";
    const head = document.createElement("div");
    head.className = "kcp-eb-head";
    const titleWrap = document.createElement("div");
    titleWrap.className = "kcp-eb-title-wrap";
    const title = document.createElement("h4");
    title.className = "kcp-eb-title";
    title.textContent = "浏览器扩展桥接";
    const badge = document.createElement("span");
    badge.className = "kcp-eb-badge";
    badge.dataset.tone = summary.tone;
    badge.textContent = summary.badge;
    titleWrap.append(title, badge);
    const actions = document.createElement("div");
    actions.className = "kcp-eb-actions";
    const primaryBtn = document.createElement("button");
    primaryBtn.type = "button";
    primaryBtn.className = `kcp-eb-btn ${summary.primaryStyle === "primary" ? "kcp-eb-btn--primary" : ""}`;
    primaryBtn.disabled = busy || snap.loading;
    primaryBtn.textContent = snap.busy === "takeover" ? "正在处理…" : summary.primaryLabel;
    primaryBtn.addEventListener("click", () => void handlePrimary(store, summary, data));
    const configBtn = document.createElement("button");
    configBtn.type = "button";
    configBtn.className = "kcp-eb-btn";
    configBtn.textContent = "配置模型与分流";
    configBtn.addEventListener("click", () => {
      expanded = true;
      render(store.snapshot);
    });
    const sp = data?.runtime?.systemProxy || {};
    let restoreBtn = null;
    if (data && (!data.enabled || sp.siblingOwner || sp.conflictPac) && hasOwnSystemProxyResidue(sp)) {
      restoreBtn = document.createElement("button");
      restoreBtn.type = "button";
      restoreBtn.className = "kcp-eb-btn";
      restoreBtn.disabled = busy;
      restoreBtn.textContent = snap.busy === "sysproxy" ? "正在还原…" : "还原系统分流";
      restoreBtn.addEventListener("click", () => void store.restoreSysProxy());
    }
    actions.append(primaryBtn);
    if (restoreBtn) actions.append(restoreBtn);
    actions.append(configBtn);
    head.append(titleWrap, actions);
    const desc = document.createElement("p");
    desc.className = "kcp-eb-muted";
    desc.textContent = data ? `${summary.detail}（当前已发现 ${modelsCount} 个 Kimi Code 模型）` : summary.detail;
    card.append(head, desc);
    if (snap.banner) {
      const banner = document.createElement("div");
      banner.className = "kcp-eb-banner";
      banner.dataset.tone = snap.banner.tone;
      banner.textContent = snap.banner.text;
      card.append(banner);
    }
    wrapper.replaceChildren(card);
  };
  const unsubscribe = store.subscribe(render);
  return () => {
    unsubscribe();
    unmountPanel?.();
    unmountPanel = null;
    wrapper.remove();
  };
}

// plugins/browser-ext-src/src/entry/renderer.js
var PLUGIN_ID = "kimicode-plus.browser-ext";
var COMMAND_REFRESH = "kimicode-plus.browser-ext.refresh";
async function activate(ctx) {
  const store = acquireExtBridge(ctx);
  const disposables = [];
  let disposed = false;
  const cleanup = () => {
    if (disposed) return;
    disposed = true;
    while (disposables.length > 0) {
      const item = disposables.pop();
      try {
        if (typeof item === "function") item();
        else item?.dispose?.();
      } catch {
      }
    }
    store.release();
  };
  ctx.onDispose?.(cleanup);
  try {
    const slot = ctx.ui?.mountSettingsSlot?.("general", (element) => {
      if (!disposed) return mountGeneralSlotCard(ctx, element, store);
    });
    if (slot) disposables.push(slot);
    if (typeof ctx.commands?.register === "function") {
      try {
        await ctx.commands.register(COMMAND_REFRESH, {
          title: "刷新浏览器扩展桥接状态",
          run: () => store.refresh()
        });
        const unregister = () => void Promise.resolve(ctx.commands?.unregister?.(COMMAND_REFRESH)).catch(() => {
        });
        if (disposed) unregister();
        else disposables.push(unregister);
      } catch {
      }
    }
  } catch (cause) {
    cleanup();
    throw cause;
  }
  return cleanup;
}
function renderSettings(ctx, element) {
  const store = acquireExtBridge(ctx);
  let unmount;
  try {
    unmount = mountExtBridgePanel(ctx, element, store);
  } catch (cause) {
    store.release();
    throw cause;
  }
  const cleanup = () => {
    if (!unmount) return;
    const dispose = unmount;
    unmount = null;
    try {
      dispose();
    } finally {
      store.release();
    }
  };
  ctx.onDispose?.(cleanup);
  return cleanup;
}
export {
  PLUGIN_ID,
  activate,
  renderSettings
};
