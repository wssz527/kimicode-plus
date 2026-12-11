import { createNode, flushDisposers } from "./common.js";

const SVG_NS = "http://www.w3.org/2000/svg";

function createArrowSvg(doc) {
  const svg = doc.createElementNS(SVG_NS, "svg");
  for (const [k, v] of Object.entries({
    class: "ekdp-acc-flow-arrow-svg",
    width: 14,
    height: 16,
    viewBox: "0 0 14 16",
    fill: "none",
    stroke: "currentColor",
    "stroke-width": 1.6,
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
    "aria-hidden": "true",
  })) {
    svg.setAttribute(k, String(v));
  }
  const stem = doc.createElementNS(SVG_NS, "path");
  stem.setAttribute("d", "M7 1v12M3.5 9.5 7 13l3.5-3.5");
  svg.append(stem);
  return svg;
}

function createFlowConnector(doc, label) {
  const row = createNode(doc, "div", "ekdp-acc-flow-connector");
  row.append(createArrowSvg(doc));
  if (label) row.append(createNode(doc, "span", "ekdp-acc-flow-edge", label));
  return row;
}

function createFlowNode(doc, { tag, title, desc, tone = "neutral" }) {
  const box = createNode(doc, "div", `ekdp-acc-flow-node is-${tone}`);
  const head = createNode(doc, "div", "ekdp-acc-flow-node-head");
  if (tag) head.append(createNode(doc, "span", `ekdp-acc-flow-tag is-${tone}`, tag));
  head.append(createNode(doc, "strong", "ekdp-acc-flow-node-title", title));
  box.append(head);
  if (desc) box.append(createNode(doc, "p", "ekdp-acc-flow-node-desc", desc));
  return box;
}

function buildSwitchFlow(doc) {
  const wrap = createNode(doc, "div", "ekdp-acc-flow");
  wrap.dataset.ekdpAccFlow = "accounts";

  wrap.append(
    createFlowNode(doc, {
      tag: "步骤 1",
      title: "系统钥匙串托管多个账号 + 多窗口额度核对",
      desc: "通过 macOS Keychain / Windows DPAPI 加密保存多个订阅凭据；统一对比 5 小时、每周（新套餐自动标「不适用」）、月度与按量钱包状态。",
      tone: "info",
    }),
    createFlowConnector(doc, "手动点击直切，或业务回合遇 429 撞限"),
    createFlowNode(doc, {
      tag: "步骤 2",
      title: "服务端候选排序 + 跨会话忙碌预检",
      desc: "核心按失败关闭原则筛除不可用账号并推荐最佳候补，同时扫描所有会话运行状态与待处理审批。",
      tone: "neutral",
    }),
  );

  const branches = createNode(doc, "div", "ekdp-acc-flow-branches is-three");
  branches.append(
    createFlowNode(doc, {
      tag: "全部空闲",
      title: "零中断原子直切",
      desc: "先备份原凭据再原子写入新号，不退出客户端，现有全部对话完整保留。",
      tone: "success",
    }),
    createFlowNode(doc, {
      tag: "有会话运行中",
      title: "默认排队 / 二次确认直切",
      desc: "主操作为「排队等空闲后自动切」；急需切号可经绑定会话周期的二次确认立即切号，状态变化由 409 自动拦截重检。",
      tone: "info",
    }),
    createFlowNode(doc, {
      tag: "全部暂不可用",
      title: "提示最早恢复等待目标",
      desc: "给出最早窗口重置的账号与预计恢复时刻，不盲切也不空耗额度。",
      tone: "warning",
    }),
  );

  wrap.append(
    branches,
    createFlowConnector(doc, "切号原子提交成功"),
    createFlowNode(doc, {
      tag: "步骤 3",
      title: "保留全部对话 + 单回合授权续跑",
      desc: "新账号立即接管后续请求；若由 429 撞限触发，可按用户授权只续跑当前单个失败业务回合。",
      tone: "success",
    }),
  );

  return wrap;
}

function buildKeepAliveLinkFlow(doc) {
  const wrap = createNode(doc, "div", "ekdp-acc-flow");
  wrap.dataset.ekdpAccFlow = "keepalive";

  wrap.append(
    createFlowNode(doc, {
      tag: "协同 1",
      title: "切号瞬间自动清理原账号保活，保留常驻标记",
      desc: "切换完成后自动清空原账号的保活任务与临时免确认通行证，防止跨账号串状态；你给重要会话打的「常驻标记」会保留，方便新号继续接管。",
      tone: "info",
    }),
    createFlowConnector(doc, "主任务遇到 429 限流暂停时"),
    createFlowNode(doc, {
      tag: "协同 2",
      title: "额度刷新优先续跑原任务，或直接切备用号",
      desc: "单账号等待额度刷新时，核心会自动暂停保活让路并优先续跑原任务；配置了多个账号时可直接一键切备用号接着跑当前失败回合。",
      tone: "neutral",
    }),
    createFlowConnector(doc, "在新账号上需要短离 1–8 小时"),
    createFlowNode(doc, {
      tag: "协同 3",
      title: "右侧面板「缓存保活」滚轮一键保活或标记常驻",
      desc: "切到新号后可在右侧「缓存保活」面板用 1–8 小时滚轮开启单次或常驻保活（L5 自动折叠），并可按需开启「临期趁热自动压缩」在保活尾声自动瘦身。",
      tone: "success",
    }),
  );

  return wrap;
}

function readPref(storageKey) {
  if (!storageKey) return null;
  try {
    return globalThis.localStorage?.getItem?.(storageKey) ?? null;
  } catch {
    return null;
  }
}

function writePref(storageKey, value) {
  if (!storageKey) return;
  try {
    globalThis.localStorage?.setItem?.(storageKey, value);
  } catch {
    // ignore storage errors in restricted environments
  }
}

export function createAccountsOnboardingGuide(doc, { storageKey = "ekdp:acc:guide-dismissed" } = {}) {
  const disposers = [];
  const stored = readPref(storageKey);
  let userTouched = stored === "1" || stored === "0";
  let open = stored === "0";
  let activeFlow = "accounts";

  const root = createNode(doc, "section", "ekdp-acc-guide-card");
  root.dataset.ekdpAccGuide = "true";

  const head = createNode(doc, "div", "ekdp-acc-guide-head");
  const titleWrap = createNode(doc, "div", "ekdp-acc-guide-title-wrap");
  titleWrap.append(
    createNode(doc, "strong", "ekdp-acc-guide-title", "新手引导 · 多账号直切与联动图解"),
    createNode(doc, "span", "ekdp-acc-guide-lead", "一图看懂零中断直切、429 撞限接力及与缓存保活的协同"),
  );
  const toggleBtn = createNode(doc, "button", "ekdp-kit-btn ekdp-kit-btn--ghost ekdp-kit-btn--sm ekdp-acc-guide-toggle");
  toggleBtn.type = "button";
  head.append(titleWrap, toggleBtn);

  const body = createNode(doc, "div", "ekdp-acc-guide-body");
  const switcher = createNode(doc, "div", "ekdp-acc-guide-tabs");
  switcher.setAttribute("role", "tablist");
  switcher.setAttribute("aria-label", "多账号流程图切换");

  const switchTab = createNode(doc, "button", "ekdp-acc-guide-tab", "多账号直切流程");
  switchTab.type = "button";
  switchTab.setAttribute("role", "tab");

  const linkTab = createNode(doc, "button", "ekdp-acc-guide-tab", "缓存保活联动");
  linkTab.type = "button";
  linkTab.setAttribute("role", "tab");

  switcher.append(switchTab, linkTab);

  const switchPane = buildSwitchFlow(doc);
  const linkPane = buildKeepAliveLinkFlow(doc);
  body.append(switcher, switchPane, linkPane);

  root.append(head, body);

  function render() {
    root.classList.toggle("is-open", open);
    body.hidden = !open;
    toggleBtn.textContent = open ? "收起引导" : "展开图解";
    toggleBtn.setAttribute("aria-expanded", String(open));

    const isSwitch = activeFlow === "accounts";
    switchTab.classList.toggle("is-active", isSwitch);
    switchTab.setAttribute("aria-selected", String(isSwitch));
    linkTab.classList.toggle("is-active", !isSwitch);
    linkTab.setAttribute("aria-selected", String(!isSwitch));
    switchPane.hidden = !isSwitch;
    linkPane.hidden = isSwitch;
  }

  function setOpen(next, persist = true) {
    open = Boolean(next);
    if (persist) {
      userTouched = true;
      writePref(storageKey, open ? "0" : "1");
    }
    render();
  }

  const onToggle = () => setOpen(!open, true);
  const onSwitchTab = () => {
    activeFlow = "accounts";
    if (!open) setOpen(true, true);
    else render();
  };
  const onLinkTab = () => {
    activeFlow = "keepalive";
    if (!open) setOpen(true, true);
    else render();
  };

  toggleBtn.addEventListener("click", onToggle);
  switchTab.addEventListener("click", onSwitchTab);
  linkTab.addEventListener("click", onLinkTab);
  disposers.push(
    () => toggleBtn.removeEventListener("click", onToggle),
    () => switchTab.removeEventListener("click", onSwitchTab),
    () => linkTab.removeEventListener("click", onLinkTab),
  );

  render();

  return {
    element: root,
    syncAccountCount(count) {
      if (userTouched) return;
      const shouldOpen = Number(count) <= 1;
      if (open !== shouldOpen) {
        open = shouldOpen;
        render();
      }
    },
    setOpen(next) {
      setOpen(next, true);
    },
    dispose() {
      flushDisposers(disposers);
      root.remove();
    },
  };
}
