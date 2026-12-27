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
      title: "保存多个账号并查看额度",
      desc: "按账号查看 5 小时额度、月额度和按量钱包，以各账号实际提供的信息为准。",
      tone: "info",
    }),
    createFlowConnector(doc, "点击切换，或按设置接力"),
    createFlowNode(doc, {
      tag: "步骤 2",
      title: "后台检查当前会话状态",
      desc: "点击切换后自动核对账号和运行中的会话，优先选出可用账号。",
      tone: "neutral",
    }),
  );

  const branches = createNode(doc, "div", "ekdp-acc-flow-branches is-three");
  branches.append(
    createFlowNode(doc, {
      tag: "全部空闲",
      title: "空闲无影响时直接切换",
      desc: "确认全部空闲且无影响后直接完成切换，无需再次确认，现有对话完整保留。",
      tone: "success",
    }),
    createFlowNode(doc, {
      tag: "有会话运行中",
      title: "忙碌或有影响时再确认",
      desc: "可选择空闲后自动切换，或确认后立即切换。状态变化时会自动重新核对。",
      tone: "info",
    }),
    createFlowNode(doc, {
      tag: "全部暂不可用",
      title: "提示最早恢复的账号",
      desc: "展示最快恢复额度的账号和预计时间，避免盲目切换。",
      tone: "warning",
    }),
  );

  wrap.append(
    branches,
    createFlowConnector(doc, "切换完成"),
    createFlowNode(doc, {
      tag: "步骤 3",
      title: "保留全部对话并继续任务",
      desc: "新账号立即接管后续请求，因限额中断的任务可在确认后继续执行。",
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
      title: "切换后清理旧保活，保留常驻标记",
      desc: "切换后自动清理原账号的保活任务，避免串号，已标记常驻的会话会继续保留。",
      tone: "info",
    }),
    createFlowConnector(doc, "任务遇到限额暂停时"),
    createFlowNode(doc, {
      tag: "协同 2",
      title: "优先继续原任务，或切换备用号",
      desc: "单账号等待恢复时会自动暂停保活让路；有多个账号时可直接切换备用号继续任务。",
      tone: "neutral",
    }),
    createFlowConnector(doc, "短时间离开 1–8 小时"),
    createFlowNode(doc, {
      tag: "协同 3",
      title: "在右侧面板开启保活或常驻",
      desc: "切到新号后可在右侧保活面板设置 1–8 小时单次或常驻保活，也可按需开启自动压缩。",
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
    createNode(doc, "strong", "ekdp-acc-guide-title", "使用引导 · 多账号切换说明"),
    createNode(doc, "span", "ekdp-acc-guide-lead", "查看切换方式、限额接力与保活联动"),
  );
  const toggleBtn = createNode(doc, "button", "ekdp-kit-btn ekdp-kit-btn--ghost ekdp-kit-btn--sm ekdp-acc-guide-toggle");
  toggleBtn.type = "button";
  head.append(titleWrap, toggleBtn);

  const body = createNode(doc, "div", "ekdp-acc-guide-body");
  const switcher = createNode(doc, "div", "ekdp-acc-guide-tabs");
  switcher.setAttribute("role", "tablist");
  switcher.setAttribute("aria-label", "多账号流程图切换");

  const switchTab = createNode(doc, "button", "ekdp-acc-guide-tab", "切换流程");
  switchTab.type = "button";
  switchTab.setAttribute("role", "tab");

  const linkTab = createNode(doc, "button", "ekdp-acc-guide-tab", "保活联动");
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
