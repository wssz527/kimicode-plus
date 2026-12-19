import cssText from "../styles/browser-ext.css";
import { cleanModelDisplayName } from "../services/extbridge.js";

const STYLE_ID = "kcp-browser-ext-styles";

export function hasOwnSystemProxyResidue(sp) {
  if (sp?.ownService) return true;
  if (!sp || sp.siblingOwner || sp.conflictPac) return false;
  const configuredUrl = String(sp.configuredUrl || "");
  return Boolean(sp.active || /^http:\/\/(?:127\.0\.0\.1|localhost):\d+\/kcp-extbridge\.pac$/i.test(configuredUrl));
}

export function ensureStyles(el) {
  const root = el?.getRootNode?.();
  const target = root && typeof root.querySelector === "function" && root !== document
    ? root
    : document.head;
  if (!target || target.querySelector(`#${STYLE_ID}`)) return;
  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.textContent = cssText;
  target.appendChild(style);
}

export function handlePrimary(store, summary, data) {
  const handover = Boolean(data?.runtime?.systemProxy?.siblingOwner);
  return store.takeover(summary.primaryAction === "takeover-off" ? { enabled: false } : {
    enabled: true,
    allowHandover: handover,
    autoSystemProxy: handover || data?.autoSystemProxy !== false,
    injectModels: data?.injectModels !== false,
  });
}

export function deriveModelSyncNotice(data) {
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
      text: "浏览器扩展已同步最新模型列表（后续修改将在约 5 秒内自动刷新，无需刷新网页或重载扩展）。",
    };
  }
  if (syncAt > 0 && syncRev < cfgRev) {
    return {
      tone: "info",
      text: "配置已保存，正等待浏览器扩展自动刷新（约 5 秒内生效，无需刷新网页或重载扩展）。",
    };
  }
  return {
    tone: "info",
    text: "已开启接入，正等待浏览器扩展同步模型列表（若开启前刚打开过扩展，官方本地缓存到期后会自动刷新，之后每次改动约 5 秒内生效；无需手动重载扩展）。",
  };
}

export function deriveStatusSummary(data) {
  if (!data) {
    return {
      badge: "加载中…",
      tone: "neutral",
      primaryLabel: "一键开启接入",
      primaryStyle: "primary",
      primaryAction: "takeover-on",
      detail: "正在读取浏览器扩展桥接状态…",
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
      detail: sp.ownService ? "还原仅清理 KimiCode+ 负责的接口。切回会接替另一款应用的分流。" : `当前浏览器扩展分流正由 ${sibName} 负责，点击「切回 KimiCode+ 代理」会启用自动分流并接替它，原有代理设置将保留。`,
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
        detail: "浏览器扩展桥接已关闭，但 KimiCode+ 的系统分流配置仍在系统中。点击「还原系统分流」即可恢复原有代理设置。",
      };
    }
    const chainHint = sp.chainedProxy
      ? `（已检测到现有代理 ${sp.chainedProxy}，开启后会自动串联，不冲突）`
      : "（兼容无代理与 TUN 模式，关闭即自动还原）";
    return {
      badge: "未开启",
      tone: "neutral",
      primaryLabel: "一键开启接入",
      primaryStyle: "primary",
      primaryAction: "takeover-on",
      detail: `把 Kimi Code 已配置的全部模型接入 Chrome / Edge 的 Kimi 官方浏览器扩展${chainHint}。`,
    };
  }
  if (!rt.running) {
    return {
      badge: "未监听（检查端口）",
      tone: "bad",
      primaryLabel: "重新启动接入",
      primaryStyle: "primary",
      primaryAction: "takeover-on",
      detail: `本地端口 127.0.0.1:${port} 启动失败或被占用，请在下方「高级与手动分流」调整端口。`,
    };
  }
  if (!cert.trusted) {
    return {
      badge: "待安装证书",
      tone: "warn",
      primaryLabel: "安装证书并生效",
      primaryStyle: "primary",
      primaryAction: "takeover-on",
      detail: "尚未信任仅限 agent-gw.kimi.com 的本机专用证书；点击按钮确认一次系统提示即可生效。",
    };
  }
  if (sp.conflictPac) {
    return {
      badge: `运行中 · 手动分流 :${port}`,
      tone: "warn",
      primaryLabel: "关闭接入",
      primaryStyle: "outline",
      primaryAction: "takeover-off",
      detail: `检测到系统正在使用其他 PAC（${sp.conflictPacUrl || "已配置"}），未覆盖原规则；请展开下方「高级与手动分流」复制手动分流规则。`,
    };
  }
  if (sp.active) {
    const detail = sp.chainedProxy
      ? `系统自动分流已生效（仅分流 agent-gw.kimi.com，其余网站已自动串联现有代理 ${sp.chainedProxy}）。`
      : "系统自动分流已生效（仅分流 agent-gw.kimi.com，其余网站直连或继续走 TUN）。";
    return {
      badge: "已一键接入",
      tone: "ok",
      primaryLabel: "关闭接入",
      primaryStyle: "outline",
      primaryAction: "takeover-off",
      detail,
    };
  }
  if (autoSys) {
    return {
      badge: "待启用系统分流",
      tone: "warn",
      primaryLabel: "开启系统分流",
      primaryStyle: "primary",
      primaryAction: "takeover-on",
      detail: "本机代理与证书已就绪，但系统自动分流当前未生效（可能被代理软件重设）；点击开启或恢复系统分流。",
    };
  }
  return {
    badge: `运行中 · 手动分流 :${port}`,
    tone: "ok",
    primaryLabel: "关闭接入",
    primaryStyle: "outline",
    primaryAction: "takeover-off",
    detail: `手动分流模式已就绪（127.0.0.1:${port}），可在下方复制 PAC 或代理软件分流规则。`,
  };
}

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === "className") node.className = v;
    else if (k === "text") node.textContent = String(v);
    else if (k === "dataset") {
      for (const [dk, dv] of Object.entries(v)) {
        if (dv !== undefined && dv !== null) node.dataset[dk] = String(dv);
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
    if (child === null || child === undefined || child === false) continue;
    node.appendChild(typeof child === "string" ? document.createTextNode(child) : child);
  }
  return node;
}

export function mountExtBridgePanel(ctx, container, store) {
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
      // Clipboard may be unavailable in headless tests
    }
  };

  const render = snap => {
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

    // 1. Main Status & One-Click Takeover Card
    const primaryBtn = el("button", {
      type: "button",
      className: `kcp-eb-btn ${summary.primaryStyle === "primary" ? "kcp-eb-btn--primary" : ""}`,
      disabled: busy || snap.loading,
      text: snap.busy === "takeover" ? "正在处理…" : summary.primaryLabel,
      onClick: () => handlePrimary(store, summary, data),
    });

    const showRecoverSysProxy = Boolean(
      data?.enabled && rt.running && cert.trusted && !sp.active && !sp.conflictPac && !sib && sp.supported !== false,
    );
    const showRestoreSysProxy = Boolean((!data?.enabled || sib || sp.conflictPac) && hasOwnSystemProxyResidue(sp));
    const recoverBtn = showRecoverSysProxy
      ? el("button", {
          type: "button",
          className: "kcp-eb-btn",
          disabled: busy,
          text: snap.busy === "sysproxy" ? "正在恢复…" : "恢复系统分流",
          onClick: () => void store.applySysProxy(),
        })
      : null;
    const restoreSysProxyBtn = showRestoreSysProxy
      ? el("button", {
          type: "button",
          className: "kcp-eb-btn",
          disabled: busy,
          text: snap.busy === "sysproxy" ? "正在还原…" : "还原系统分流",
          onClick: () => void store.restoreSysProxy(),
        })
      : null;

    const refreshBtn = el("button", {
      type: "button",
      className: "kcp-eb-btn",
      disabled: busy,
      text: "刷新",
      onClick: () => void store.refresh(),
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
          el("span", { className: "kcp-eb-badge", dataset: { tone: summary.tone }, text: summary.badge }),
        ),
        el("div", { className: "kcp-eb-actions" }, primaryBtn, recoverBtn, restoreSysProxyBtn, refreshBtn),
      ),
      el("p", { className: "kcp-eb-muted", text: summary.detail }),
      snap.banner
        ? el("div", { className: "kcp-eb-banner", dataset: { tone: snap.banner.tone }, text: snap.banner.text })
        : null,
    );
    children.push(statusCard);

    if (data) {
      // 2. Model Injection & Quick-Action Replacement Card
      const injectEnabled = data.injectModels !== false;
      const syncMode = data.modelSyncMode === "selected" ? "selected" : "all";
      const savedSelectedIds = Array.isArray(data.selectedModelIds)
        ? data.selectedModelIds.filter(id => typeof id === "string" && id.trim())
        : [];
      const availableIds = new Set(models.map(m => m.id));
      const selectedSet = new Set(savedSelectedIds.filter(id => availableIds.has(id)));
      const activeInjectedCount = !injectEnabled
        ? 0
        : (syncMode === "selected" ? selectedSet.size : models.length);

      const injectCheck = el("input", {
        type: "checkbox",
        checked: injectEnabled,
        disabled: busy,
        onChange: e => void store.save({ injectModels: Boolean(e.target.checked) }),
      });

      const hideOfficialCheck = injectEnabled
        ? el(
            "label",
            { className: "kcp-eb-check" },
            el("input", {
              type: "checkbox",
              checked: Boolean(data.hideOfficialModels),
              disabled: busy,
              onChange: e => void store.save({ hideOfficialModels: Boolean(e.target.checked) }),
            }),
            "隐藏官方模型（仅显示 Kimi Code 导入的模型；不隐藏时官方模型在前，导入模型在后）",
          )
        : null;

      const modeAllRadio = el("input", {
        type: "radio",
        name: "kcp-eb-sync-mode",
        value: "all",
        checked: syncMode === "all",
        disabled: busy,
        onChange: () => {
          if (syncMode !== "all") void store.save({ modelSyncMode: "all" });
        },
      });
      const modeSelectedRadio = el("input", {
        type: "radio",
        name: "kcp-eb-sync-mode",
        value: "selected",
        checked: syncMode === "selected",
        disabled: busy,
        onChange: () => {
          if (syncMode !== "selected") {
            const initial = selectedSet.size > 0 ? [...selectedSet] : models.map(m => m.id);
            void store.save({ modelSyncMode: "selected", selectedModelIds: initial });
          }
        },
      });

      let modelPickerNode = null;
      if (injectEnabled && syncMode === "selected") {
        const selectAllBtn = el("button", {
          type: "button",
          className: "kcp-eb-btn kcp-eb-btn--xs",
          disabled: busy || models.length === 0 || selectedSet.size === models.length,
          text: "全选",
          onClick: () => void store.save({ modelSyncMode: "selected", selectedModelIds: models.map(m => m.id) }),
        });
        const clearAllBtn = el("button", {
          type: "button",
          className: "kcp-eb-btn kcp-eb-btn--xs",
          disabled: busy || selectedSet.size === 0,
          text: "清空",
          onClick: () => void store.save({ modelSyncMode: "selected", selectedModelIds: [] }),
        });
        const grid = el(
          "div",
          { className: "kcp-eb-model-grid" },
          ...models.map(m => {
            const clean = cleanModelDisplayName(m);
            const checked = selectedSet.has(m.id);
            return el(
              "label",
              { className: "kcp-eb-model-item", title: m.providerLabel ? `${clean} · ${m.providerLabel}` : clean },
              el("input", {
                type: "checkbox",
                checked,
                disabled: busy,
                onChange: e => {
                  const next = new Set(selectedSet);
                  if (e.target.checked) next.add(m.id);
                  else next.delete(m.id);
                  void store.save({ modelSyncMode: "selected", selectedModelIds: [...next] });
                },
              }),
              el("span", { className: "kcp-eb-model-name", text: clean }),
              m.providerLabel ? el("span", { className: "kcp-eb-model-prov", text: m.providerLabel }) : null,
            );
          }),
        );
        modelPickerNode = el(
          "div",
          { className: "kcp-eb-model-picker" },
          el(
            "div",
            { className: "kcp-eb-row" },
            el("span", {
              className: "kcp-eb-muted",
              text: models.length > 0
                ? `已勾选 ${selectedSet.size} / ${models.length} 个模型导入浏览器扩展侧边栏`
                : "暂未发现可用的 Kimi Code 模型",
            }),
            el("div", { className: "kcp-eb-actions" }, selectAllBtn, clearAllBtn),
          ),
          models.length > 0 ? grid : null,
          models.length > 0 && selectedSet.size === 0
            ? el("p", { className: "kcp-eb-muted", text: "未勾选任何模型时，侧边栏下拉框将仅保留官方模型。" })
            : null,
        );
      }

      const modeSection = injectEnabled
        ? el(
            "div",
            { className: "kcp-eb-mode-group" },
            el("span", { className: "kcp-eb-label", text: "模型导入方式" }),
            el(
              "div",
              { className: "kcp-eb-mode-options" },
              el("label", { className: "kcp-eb-check" }, modeAllRadio, `同步全部 Kimi Code 模型（与当前配置保持一致，共 ${models.length} 个）`),
              el("label", { className: "kcp-eb-check" }, modeSelectedRadio, "仅导入选定模型"),
            ),
            modelPickerNode,
          )
        : null;

      const currentTarget = data.overrideQuickActions || data.overrideOfficial ? (data.targetModelId || "") : "";
      const selectEl = el("select", {
        className: "kcp-eb-select",
        disabled: busy,
        onChange: e => {
          const val = e.target.value;
          if (!val) {
            void store.save({ targetModelId: "", overrideQuickActions: false, overrideOfficial: false });
          } else {
            void store.save({ targetModelId: val, overrideQuickActions: true });
          }
        },
      });
      selectEl.appendChild(el("option", {
        value: "",
        selected: !currentTarget,
        text: "官方默认（不替换网页划词，侧边栏仍可自由选择 kcp/ 模型）",
      }));
      for (const m of models) {
        const clean = cleanModelDisplayName(m);
        const recTag = m.id === data.recommendedModelId ? " · 推荐" : "";
        const prov = m.providerLabel ? ` · ${m.providerLabel}` : "";
        const proto = m.protocol && m.protocol !== "openai" ? ` [${m.protocol}]` : "";
        selectEl.appendChild(el("option", {
          value: m.id,
          selected: currentTarget === m.id,
          text: `${clean}${prov}${proto}${recTag}`,
        }));
      }
      if (currentTarget && !models.some(m => m.id === currentTarget)) {
        selectEl.appendChild(el("option", {
          value: currentTarget,
          selected: true,
          text: `${currentTarget}（已从 Kimi Code 移除）`,
        }));
      }

      const activeTarget = data.activeTargetModel;
      const unavailableBanner = (data.overrideQuickActions || data.overrideOfficial) && activeTarget && activeTarget.available === false
        ? el("div", {
            className: "kcp-eb-banner",
            dataset: { tone: "error" },
            text: `已选模型「${activeTarget.id}」当前不可用：划词/替换请求会直接报错，绝不静默回退扣官方额度，请改选其他模型或切回「官方默认」。`,
          })
        : null;

      const overrideOfficialCheck = currentTarget
        ? el(
            "label",
            { className: "kcp-eb-check" },
            el("input", {
              type: "checkbox",
              checked: Boolean(data.overrideOfficial),
              disabled: busy,
              onChange: e => void store.save({ overrideOfficial: Boolean(e.target.checked), targetModelId: currentTarget }),
            }),
            "同时设为浏览器扩展默认模型（覆盖官方默认模型）",
          )
        : null;

      const modelSyncNotice = deriveModelSyncNotice(data);
      const modelSyncBanner = modelSyncNotice
        ? el("div", {
            className: "kcp-eb-banner",
            dataset: { tone: modelSyncNotice.tone, ebSyncNotice: "true" },
            text: modelSyncNotice.text,
          })
        : null;

      const modelsCard = el(
        "div",
        { className: "kcp-eb-card" },
        el(
          "div",
          { className: "kcp-eb-head" },
          el("h4", {
            className: "kcp-eb-title",
            text: syncMode === "selected" && injectEnabled
              ? `Kimi Code 模型映射（已选 ${activeInjectedCount} / ${models.length} 个模型）`
              : `Kimi Code 模型映射（已发现 ${models.length} 个模型）`,
          }),
          el("span", { className: "kcp-eb-muted", text: "零重复录 Key · 关窗常驻在线" }),
        ),
        el(
          "label",
          { className: "kcp-eb-check" },
          injectCheck,
          "向浏览器扩展侧边栏下拉框注入 Kimi Code 模型（kcp/ 前缀）",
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
            text: "支持 OpenAI / Kimi Code / Anthropic / OpenAI Responses / Gemini 全协议流式转发；kcp/managed:kimi-code 自动跟随多账号切换。",
          }),
        ),
        overrideOfficialCheck,
        unavailableBanner,
      );
      children.push(modelsCard);

      // 3. Telemetry & Self-Test Card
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
        const okText = tr.ok
          ? `自检通过（${tr.durationMs || 0} ms）：本机代理 ${tr.listenAddr} 正常、证书已受信任、TLS 握手成功、已注入 ${tr.injectedModelCount || 0} 个 kcp/ 模型。`
          : `自检未完全通过（${tr.durationMs || 0} ms）：代理=${tr.proxyRunning ? "正常" : "未运行"} · 证书信任=${tr.certTrusted ? "已信任" : "未信任"} · TLS=${tr.tlsHandshakeOk ? "成功" : "失败"} · 模型接口=${tr.modelsEndpointOk ? "正常" : "异常"}${tr.error ? `（${tr.error}）` : ""}`;
        testBanner = el("div", {
          className: "kcp-eb-banner",
          dataset: { tone: tr.ok ? "ok" : "warn" },
          text: okText,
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
            onClick: () => void store.runSelfTest(),
          }),
        ),
        testBanner,
      );
      children.push(diagCard);

      // 4. Collapsible Advanced & Manual Routing
      const portInput = el("input", {
        type: "number",
        min: "1024",
        max: "65535",
        value: portDraft,
        className: "kcp-eb-input kcp-eb-input--port",
        disabled: busy,
        onInput: e => { portDraft = e.target.value; },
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
        },
      });

      const autoSysCheck = el("input", {
        type: "checkbox",
        checked: data.autoSystemProxy !== false,
        disabled: busy,
        onChange: e => void store.save({ autoSystemProxy: Boolean(e.target.checked) }),
      });

      const canRestore = hasOwnSystemProxyResidue(sp);
      const restoreBtn = canRestore
        ? el("button", {
            type: "button",
            className: "kcp-eb-btn",
            disabled: busy,
            text: snap.busy === "sysproxy" ? "正在还原…" : "还原系统分流",
            onClick: () => void store.restoreSysProxy(),
          })
        : null;

      const certMeta = cert.exists
        ? `KimiCode+ Local Extension CA（仅限 agent-gw.kimi.com） · 指纹 ${(cert.fingerprintSha256 || "").slice(0, 16)}…${cert.expiresAt ? ` · 有效期至 ${cert.expiresAt.slice(0, 10)}` : ""}`
        : "尚未生成本机专用证书（首次开启接入时自动生成）。";

      const pacUrl = `http://127.0.0.1:${port}/kcp-extbridge.pac`;
      const clashRule = `DOMAIN,agent-gw.kimi.com,KimiCodeExtBridge  # HTTP 代理 127.0.0.1:${port}`;

      const details = el(
        "details",
        {
          className: "kcp-eb-details",
          open: advancedOpen,
          onToggle: e => { advancedOpen = Boolean(e.target.open); },
        },
        el("summary", { text: "高级与手动分流（端口 / 证书 / PAC 与代理软件规则）" }),
        el(
          "div",
          { className: "kcp-eb-details-body" },
          el(
            "div",
            { className: "kcp-eb-row" },
            el("label", { className: "kcp-eb-check" }, autoSysCheck, "自动配置系统分流（PAC，推荐）"),
            restoreBtn,
          ),
          el(
            "div",
            { className: "kcp-eb-row" },
            el("div", { className: "kcp-eb-actions" }, el("span", { className: "kcp-eb-label", text: "本地监听端口：" }), portInput, savePortBtn),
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
                  dataset: { tone: cert.trusted ? "ok" : (cert.exists ? "warn" : "neutral") },
                  text: cert.trusted ? "已受信任" : (cert.exists ? "未信任" : "未生成"),
                }),
              ),
              el("p", { className: "kcp-eb-muted", text: certMeta }),
            ),
            el(
              "div",
              { className: "kcp-eb-actions" },
              !cert.trusted
                ? el("button", {
                    type: "button",
                    className: "kcp-eb-btn",
                    disabled: busy,
                    text: snap.busy === "cert" ? "正在安装…" : "安装证书",
                    onClick: () => void store.installCert(),
                  })
                : null,
              cert.exists
                ? el("button", {
                    type: "button",
                    className: "kcp-eb-btn kcp-eb-btn--danger",
                    disabled: busy,
                    text: snap.busy === "cert" ? "正在卸载…" : "卸载证书",
                    onClick: () => void store.uninstallCert(),
                  })
                : null,
            ),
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
                onClick: () => void copyText(pacUrl, "PAC 地址"),
              }),
            ),
            el("code", { className: "kcp-eb-code", text: pacUrl }),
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
                onClick: () => void copyText(clashRule, "手动分流规则"),
              }),
            ),
            el("code", { className: "kcp-eb-code", text: clashRule }),
          ),
        ),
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
