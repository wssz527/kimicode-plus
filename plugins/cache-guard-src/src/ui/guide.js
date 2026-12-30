import { createNode, disposeKitList, listen } from "./dom.js";

const SVG_NS = "http://www.w3.org/2000/svg";

function createArrowSvg(doc) {
  const svg = doc.createElementNS(SVG_NS, "svg");
  for (const [k, v] of Object.entries({
    class: "ekdp-cg-flow-arrow-svg",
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
  const row = createNode(doc, "div", "ekdp-cg-flow-connector");
  row.append(createArrowSvg(doc));
  if (label) row.append(createNode(doc, "span", "ekdp-cg-flow-edge", label));
  return row;
}

function createFlowNode(doc, { tag, title, desc, tone = "neutral" }) {
  const box = createNode(doc, "div", `ekdp-cg-flow-node is-${tone}`);
  const head = createNode(doc, "div", "ekdp-cg-flow-node-head");
  if (tag) head.append(createNode(doc, "span", `ekdp-cg-flow-tag is-${tone}`, tag));
  head.append(createNode(doc, "strong", "ekdp-cg-flow-node-title", title));
  box.append(head);
  if (desc) box.append(createNode(doc, "p", "ekdp-cg-flow-node-desc", desc));
  return box;
}

function buildKeepAliveFlow(doc) {
  const wrap = createNode(doc, "div", "ekdp-cg-flow");
  wrap.dataset.ekdpFlow = "keepalive";

  wrap.append(
    createFlowNode(doc, {
      tag: "步骤 1",
      title: "单次选 1–8 小时，或标记为常驻会话",
      desc: "滑动滚轮选定保多久，不用填次数；标记常驻后聊完离开自动续保，未标记的临时任务绝不误保。",
      tone: "info",
    }),
    createFlowConnector(doc, "空闲达到保活间隔后"),
    createFlowNode(doc, {
      tag: "步骤 2",
      title: "核对额度后，发送一次短请求",
      desc: "官方 K3.2 Flash 使用临时副本，核实成功后自动清理。副本命中只代表这次保活读取了缓存，原会话以你下次提问时的结果为准。其他模型仍在原会话保活。每次请求都会消耗额度。",
      tone: "success",
    }),
    createFlowConnector(doc, "遇到收尾或低额度情况时"),
  );

  const branches = createNode(doc, "div", "ekdp-cg-flow-branches");
  branches.append(
    createFlowNode(doc, {
      tag: "保活临期结束",
      title: "可选：趁缓存还热自动压缩一次",
      desc: "仅对已标记且很重的会话生效，在最后几分钟缓存未凉时自动瘦身；缓存已凉绝不冷压。",
      tone: "neutral",
    }),
    createFlowNode(doc, {
      tag: "额度快见底",
      title: "立刻停保活，把额度留给主任务",
      desc: "低于低额度保护线或触发异常时立即停止保活，绝不把最后额度耗在保活上。",
      tone: "warning",
    }),
  );

  wrap.append(
    branches,
    createFlowConnector(doc, "若主任务仍遇 429 限流暂停"),
    createFlowNode(doc, {
      tag: "步骤 3",
      title: "额度一刷新优先续跑原任务（或一键切备用号）",
      desc: "续跑优先级永远高于保活，绝不让保活抢跑；配置了多账号时也可直接切备用号接着跑当前回合。",
      tone: "info",
    }),
  );

  return wrap;
}

function buildAccountsFlow(doc) {
  const wrap = createNode(doc, "div", "ekdp-cg-flow");
  wrap.dataset.ekdpFlow = "accounts";

  wrap.append(
    createFlowNode(doc, {
      tag: "步骤 1",
      title: "系统钥匙串托管多账号 + 多窗口对比",
      desc: "在「设置 → 账户」加密保存多个订阅账号，统一对比 5 小时、每周、月度与钱包余量，自动推荐最健康候补。",
      tone: "info",
    }),
    createFlowConnector(doc, "手动直切或主任务撞 429 限流"),
  );

  const branches = createNode(doc, "div", "ekdp-cg-flow-branches");
  branches.append(
    createFlowNode(doc, {
      tag: "全部空闲",
      title: "零中断原子直切",
      desc: "先备份原凭据再写入新号，不退出客户端，现有全部对话完整保留。",
      tone: "success",
    }),
    createFlowNode(doc, {
      tag: "有会话运行中",
      title: "默认排队 / 二次确认直切",
      desc: "主操作为等空闲自动切；急需切号也可经二次确认立即直切。",
      tone: "info",
    }),
  );

  wrap.append(
    branches,
    createFlowConnector(doc, "切号提交完成"),
    createFlowNode(doc, {
      tag: "步骤 2",
      title: "自动清理旧号保活状态 + 无痕续跑",
      desc: "切号瞬间自动清空旧账号的保活任务防止串号，保留常驻标记偏好，并按授权继续当前失败回合。",
      tone: "success",
    }),
  );

  return wrap;
}

function readStoredOpen(storageKey, fallback) {
  if (!storageKey) return fallback;
  try {
    const val = globalThis.localStorage?.getItem?.(storageKey);
    if (val === "open") return true;
    if (val === "closed" || val === "1") return false;
    return fallback;
  } catch {
    return fallback;
  }
}

function writeStoredOpen(storageKey, open) {
  if (!storageKey) return;
  try {
    globalThis.localStorage?.setItem?.(storageKey, open ? "open" : "closed");
  } catch {
    // ignore storage errors in restricted environments
  }
}

export function createOnboardingGuide(doc, { defaultFlow = "keepalive", initialOpen = false, storageKey = "ekdp:cg:guide-open" } = {}) {
  const disposers = [];
  let open = readStoredOpen(storageKey, Boolean(initialOpen));
  let activeFlow = defaultFlow === "accounts" ? "accounts" : "keepalive";

  const root = createNode(doc, "section", "ekdp-cg-fold-card ekdp-cg-guide-card");
  root.dataset.ekdpCgGuide = "true";

  const headBtn = createNode(doc, "button", "ekdp-cg-fold-head");
  headBtn.type = "button";
  const headCopy = createNode(doc, "span", "ekdp-cg-fold-head-copy");
  headCopy.append(
    createNode(doc, "span", "ekdp-cg-fold-title", "新手引导 · 工作原理图解"),
    createNode(doc, "small", "ekdp-cg-fold-sub", "一图看懂缓存保活、临期趁热压缩与多账号直切接力"),
  );
  const chevron = createNode(doc, "span", "ekdp-cg-fold-chevron", "展开图解 ▾");
  headBtn.append(headCopy, chevron);

  const body = createNode(doc, "div", "ekdp-cg-fold-body ekdp-cg-guide-body");
  const inner = createNode(doc, "div", "ekdp-cg-guide-inner");
  const switcher = createNode(doc, "div", "ekdp-cg-guide-tabs");
  switcher.setAttribute("role", "tablist");
  switcher.setAttribute("aria-label", "原理流程图切换");

  const keepAliveTab = createNode(doc, "button", "ekdp-cg-guide-tab", "保活 · 压缩 · 续跑");
  keepAliveTab.type = "button";
  keepAliveTab.setAttribute("role", "tab");

  const accountsTab = createNode(doc, "button", "ekdp-cg-guide-tab", "多账号直切接力");
  accountsTab.type = "button";
  accountsTab.setAttribute("role", "tab");

  switcher.append(keepAliveTab, accountsTab);

  const keepAlivePane = buildKeepAliveFlow(doc);
  const accountsPane = buildAccountsFlow(doc);
  inner.append(switcher, keepAlivePane, accountsPane);
  body.append(inner);

  root.append(headBtn, body);

  function render() {
    root.classList.toggle("is-open", open);
    body.hidden = !open;
    chevron.textContent = open ? "收起 ▴" : "展开图解 ▾";
    headBtn.setAttribute("aria-expanded", String(open));

    const isKeepAlive = activeFlow === "keepalive";
    keepAliveTab.classList.toggle("is-active", isKeepAlive);
    keepAliveTab.setAttribute("aria-selected", String(isKeepAlive));
    accountsTab.classList.toggle("is-active", !isKeepAlive);
    accountsTab.setAttribute("aria-selected", String(!isKeepAlive));
    keepAlivePane.hidden = !isKeepAlive;
    accountsPane.hidden = isKeepAlive;
  }

  function setOpen(next, persist = true) {
    open = Boolean(next);
    if (persist) writeStoredOpen(storageKey, open);
    render();
  }

  disposers.push(
    listen(headBtn, "click", () => setOpen(!open, true)),
    listen(keepAliveTab, "click", () => {
      activeFlow = "keepalive";
      if (!open) setOpen(true, true);
      else render();
    }),
    listen(accountsTab, "click", () => {
      activeFlow = "accounts";
      if (!open) setOpen(true, true);
      else render();
    }),
  );

  render();

  return {
    node: root,
    isOpen: () => open,
    setOpen,
    toggle() {
      setOpen(!open, true);
    },
    setFlow(flow) {
      activeFlow = flow === "accounts" ? "accounts" : "keepalive";
      setOpen(true, false);
    },
    dispose() {
      disposeKitList(disposers);
      root.remove();
    },
  };
}
