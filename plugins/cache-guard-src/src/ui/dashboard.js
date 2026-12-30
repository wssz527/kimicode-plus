import {
  CACHE_NOT_REPORTED,
  HISTORY_RANGES,
  KIND_LABEL,
  RECEIPT_STATE,
  RECOVERY_STATUS,
  formatHoursLabel,
  formatShortTime,
  hitRateLabel,
  speedLabel,
  stopReasonLabel,
  tokenLabel,
  visiblePercent,
} from "../model/formatters.js";
import { parseIntInRange, parseRecoveryEntryTarget } from "../model/policy.js";
import { acquireStyles, bindTheme, createNode, disposeKitList, listen } from "./dom.js";
import { createOnboardingGuide } from "./guide.js";
import { createSessionLeaseCard } from "./session-card.js";

const PANEL_TABS = [
  { id: "main", label: "保活与续跑" },
  { id: "stats", label: "效果与记录" },
];

function plainReceiptNote(receipt) {
  if (!receipt || typeof receipt !== "object") return "";
  if (receipt.anomaly || receipt.anomalyReason) {
    const reason = stopReasonLabel(receipt.anomalyReason);
    return [receipt.note, reason || "已触发保护自动停止"].filter(Boolean).join(" · ");
  }
  const parts = [];
  if (receipt.note) parts.push(receipt.note);
  if (Number.isFinite(Number(receipt.savedTokens)) && Number(receipt.savedTokens) > 0) {
    parts.push(`本次省了约 ${tokenLabel(receipt.savedTokens)} Token`);
  } else if (Number.isFinite(Number(receipt.spentTokens)) && Number(receipt.spentTokens) > 0 && parts.length === 0) {
    parts.push(`消耗约 ${tokenLabel(receipt.spentTokens)} Token`);
  }
  if (parts.length === 0) {
    if (receipt.kind === "idle_keepalive") {
      if (receipt.state === "hit" || receipt.state === "verified") return "本次保活读取了前缀缓存";
      if (receipt.state === "miss" || receipt.state === "invalid") return "未命中前缀缓存";
    }
    if (receipt.kind === "compaction") return "临期趁热完成上下文压缩";
    if (receipt.kind === "recovery") return "额度刷新后已继续原任务";
  }
  return parts.join(" · ");
}

export function createDashboardView(ctx, element, state, actions, options = {}) {
  const doc = element.ownerDocument || document;
  const kit = ctx.ui?.kit;
  const surface = options.surface === "right-panel" ? "right-panel" : "settings";
  const isPanel = surface === "right-panel";
  const sessionController = options.sessionController || null;
  const root = createNode(doc, "div", `ekdp-cg-root ${isPanel ? "ekdp-cg-root--panel" : "ekdp-cg-root--settings"} ekdp-p-root`);
  const stopTheme = bindTheme(ctx, root);
  element.replaceChildren(root);

  const sectionDisposers = {
    header: [],
    banners: [],
    recovery: [],
    pinned: [],
    overview: [],
    history: [],
    historyStatus: [],
    retention: [],
    receipts: [],
    receiptsStatus: [],
  };
  const permanentDisposers = [acquireStyles(element), stopTheme];
  const formDisposers = [];

  const guide = createOnboardingGuide(doc, {
    defaultFlow: "keepalive",
    initialOpen: false,
    storageKey: "ekdp:cg:guide-open",
  });
  permanentDisposers.push(guide);

  const sessionCard = isPanel && sessionController
    ? createSessionLeaseCard(ctx, doc, sessionController, {
        getSessionTitle(id) {
          if (!id) return "";
          return state.sessions.find(item => item.sessionId === id)?.title || "";
        },
      })
    : null;
  if (sessionCard) permanentDisposers.push(sessionCard);

  const headerSlot = doc.createElement("div");
  const tabsSlot = isPanel ? createNode(doc, "nav", "ekdp-cg-panel-tabs") : null;
  const tabButtons = new Map();
  if (tabsSlot) {
    tabsSlot.setAttribute("role", "tablist");
    tabsSlot.setAttribute("aria-label", "缓存保活功能分区");
    for (const tab of PANEL_TABS) {
      const btn = createNode(doc, "button", "ekdp-cg-panel-tab", tab.label);
      btn.type = "button";
      btn.setAttribute("role", "tab");
      btn.dataset.tab = tab.id;
      permanentDisposers.push(listen(btn, "click", () => actions.chooseTab?.(tab.id)));
      tabButtons.set(tab.id, btn);
      tabsSlot.append(btn);
    }
  }

  const bannersSlot = doc.createElement("div");
  const recoverySlot = doc.createElement("div");
  const policySlot = doc.createElement("div");
  const compactionSlot = doc.createElement("div");
  const advancedSlot = doc.createElement("div");
  const overviewSlot = doc.createElement("div");
  const historySlot = doc.createElement("div");
  const retentionSlot = doc.createElement("div");
  const receiptsSlot = doc.createElement("div");
  const toastEl = createNode(doc, "p", "ekdp-cg-status-toast");
  toastEl.setAttribute("role", "status");
  toastEl.hidden = true;

  let mainPane = null;
  let statsPane = null;

  if (isPanel) {
    const body = createNode(doc, "div", "ekdp-cg-panel-body");
    mainPane = createNode(doc, "div", "ekdp-cg-tab-pane");
    mainPane.dataset.pane = "main";
    mainPane.append(recoverySlot);
    if (sessionCard) mainPane.append(sessionCard.node);
    mainPane.append(policySlot, compactionSlot, advancedSlot, guide.node);

    statsPane = createNode(doc, "div", "ekdp-cg-tab-pane");
    statsPane.dataset.pane = "stats";
    statsPane.append(overviewSlot, historySlot, retentionSlot, receiptsSlot);

    body.append(bannersSlot, mainPane, statsPane, toastEl);
    root.append(headerSlot, tabsSlot, body);
  } else {
    root.append(
      headerSlot,
      bannersSlot,
      recoverySlot,
      policySlot,
      compactionSlot,
      advancedSlot,
      guide.node,
      overviewSlot,
      historySlot,
      retentionSlot,
      receiptsSlot,
      toastEl,
    );
  }

  function renderNotice() {
    toastEl.textContent = state.notice;
    toastEl.hidden = !state.notice;
  }

  function makeBadge(label, tone = "neutral") {
    if (kit?.createBadge) return kit.createBadge({ label, tone });
    return createNode(doc, "span", `ekdp-cg-badge ekdp-cg-badge--${tone}`, label);
  }

  function makeButton(opts) {
    if (kit?.createButton) return kit.createButton(opts);
    const variant = opts.variant || "secondary";
    const size = opts.size || "sm";
    const btn = createNode(
      doc,
      "button",
      `ekdp-cg-btn ekdp-cg-btn--${variant}${size === "lg" ? " ekdp-cg-btn--lg" : ""}`,
      opts.label,
    );
    btn.type = opts.type || "button";
    btn.disabled = Boolean(opts.disabled || opts.loading);
    if (opts.ariaLabel) btn.setAttribute("aria-label", opts.ariaLabel);
    if (opts.onClick) {
      btn.dispose = listen(btn, "click", event => {
        if (!btn.disabled) opts.onClick(event);
      });
    }
    return btn;
  }

  function makeEmpty(title, description) {
    if (kit?.createEmptyState) return kit.createEmptyState({ title, description });
    return createNode(doc, "div", "ekdp-cg-empty-box", description ? `${title}：${description}` : title);
  }

  function makeSwitch({ ariaLabel, onChange, disposers }) {
    const kitSwitch = kit?.createSwitch?.({ ariaLabel, onChange });
    if (kitSwitch?.setChecked && kitSwitch.button) {
      disposers.push(kitSwitch);
      return {
        node: kitSwitch,
        update(checked, disabled) {
          kitSwitch.setChecked(Boolean(checked));
          kitSwitch.button.disabled = Boolean(disabled);
        },
      };
    }
    if (kitSwitch?.dispose) disposers.push(kitSwitch);
    const btn = createNode(doc, "button", "ekdp-cg-switch");
    btn.type = "button";
    btn.setAttribute("role", "switch");
    btn.setAttribute("aria-label", ariaLabel);
    btn.setAttribute("aria-checked", "false");
    const thumb = createNode(doc, "span", "ekdp-cg-switch-thumb");
    btn.append(thumb);
    disposers.push(listen(btn, "click", () => {
      if (btn.disabled) return;
      onChange(btn.getAttribute("aria-checked") !== "true");
    }));
    return {
      node: btn,
      update(checked, disabled) {
        const on = Boolean(checked);
        btn.setAttribute("aria-checked", String(on));
        btn.classList.toggle("is-checked", on);
        btn.disabled = Boolean(disabled);
      },
    };
  }

  function createNumberControl({ label, range: [min, max], unit, disposers, onCommit }) {
    const wrap = createNode(doc, "div", "ekdp-cg-num-wrap");
    const group = createNode(doc, "div", "ekdp-cg-adv-unit-wrap");
    const issue = createNode(doc, "span", "ekdp-cg-field-issue");
    issue.setAttribute("role", "status");
    issue.hidden = true;
    const input = kit?.createInput?.({ type: "number", min, max, step: 1, ariaLabel: label })
      ?? createNode(doc, "input", "ekdp-cg-input-sm");
    input.type = "number";
    input.min = String(min);
    input.max = String(max);
    input.step = "1";
    input.setAttribute("aria-label", label);
    input.setAttribute("inputmode", "numeric");
    let focused = false;
    let pending = false;
    let value;

    function validate() {
      const parsed = parseIntInRange(input.value, min, max);
      const invalid = parsed === null;
      issue.textContent = invalid ? `须为 ${min}–${max} 之间的整数` : "";
      issue.hidden = !invalid;
      input.classList.toggle("is-invalid", invalid);
      if (invalid) input.setAttribute("aria-invalid", "true");
      else input.removeAttribute("aria-invalid");
      return parsed;
    }

    function update(next, pendingValue, ready) {
      const finished = pending && pendingValue === undefined;
      value = next;
      pending = pendingValue !== undefined;
      input.disabled = !ready;
      input.readOnly = pending;
      if (pending) input.setAttribute("aria-busy", "true");
      else input.removeAttribute("aria-busy");
      if (!focused || finished) {
        input.value = String(pendingValue ?? value);
        validate();
        issue.textContent = pending ? "保存中…" : "";
        issue.hidden = !pending;
      }
    }

    disposers.push(
      input,
      listen(input, "input", validate),
      listen(input, "focus", () => {
        if (focused) return;
        focused = true;
        actions.beginEdit();
      }),
      listen(input, "blur", () => {
        if (!focused) return;
        focused = false;
        if (!pending) {
          const parsed = validate();
          if (parsed !== null && parsed !== value) {
            update(value, parsed, true);
            void onCommit(parsed);
          } else {
            update(value, undefined, true);
          }
        }
        actions.endEdit();
      }),
      listen(input, "keydown", event => {
        if (event.isComposing || (event.key !== "Enter" && event.key !== "Escape")) return;
        event.preventDefault();
        if (event.key === "Escape" && !pending) input.value = String(value);
        input.blur();
      }),
    );
    group.append(input, createNode(doc, "span", "ekdp-cg-adv-unit", unit));
    wrap.append(group, issue);
    return { node: wrap, update };
  }

  function renderTabs() {
    if (!isPanel) return;
    const active = state.activeTab === "stats" ? "stats" : "main";
    for (const [id, btn] of tabButtons) {
      const selected = id === active;
      btn.classList.toggle("is-active", selected);
      btn.setAttribute("aria-selected", String(selected));
    }
    if (mainPane) mainPane.hidden = active !== "main";
    if (statsPane) statsPane.hidden = active !== "stats";
  }

  function renderHeader() {
    disposeKitList(sectionDisposers.header);
    headerSlot.replaceChildren();

    if (isPanel) {
      const head = createNode(doc, "header", "ekdp-cg-panel-head");
      const left = createNode(doc, "div", "ekdp-cg-panel-title-row");
      const summary = sessionController?.getSummary?.() ?? { text: "缓存保活", tone: "muted", title: "" };
      const dot = createNode(doc, "span", `ekdp-cg-panel-dot is-${summary.tone || "muted"}`);
      dot.setAttribute("aria-hidden", "true");
      const title = createNode(doc, "h2", "ekdp-cg-panel-title", "缓存保活");
      if (summary.title) title.title = summary.title;
      left.append(dot, title);

      const headerActions = createNode(doc, "div", "ekdp-cg-header-actions");
      const guideBtn = makeButton({
        label: "原理图解",
        variant: "ghost",
        size: "sm",
        onClick: () => {
          if (state.activeTab !== "main") {
            actions.chooseTab?.("main");
            guide.setOpen(true, true);
          } else {
            guide.toggle();
          }
          if (guide.isOpen()) guide.node.scrollIntoView?.({ behavior: "smooth", block: "nearest" });
        },
      });
      if (guideBtn.dispose) sectionDisposers.header.push(guideBtn);
      const refreshBtn = makeButton({
        label: state.refreshing ? "刷新中…" : "刷新",
        variant: "ghost",
        size: "sm",
        loading: state.refreshing,
        disabled: state.refreshing,
        onClick: () => actions.refresh(),
      });
      if (refreshBtn.dispose) sectionDisposers.header.push(refreshBtn);
      headerActions.append(guideBtn, refreshBtn);

      head.append(left, headerActions);
      headerSlot.append(head);
      return;
    }

    const head = createNode(doc, "div", "ekdp-cg-header");
    const copy = createNode(doc, "div", "ekdp-cg-header-copy");
    copy.append(
      createNode(doc, "h2", "ekdp-cg-title", "缓存保活与续跑"),
      createNode(doc, "p", "ekdp-cg-subtitle", "可在右侧面板「缓存保活」用 1–8 小时滚轮开启单次或常驻保活；这里提供全局开关与缓存统计。"),
    );
    const headerActions = createNode(doc, "div", "ekdp-cg-header-actions");
    const refreshBtn = makeButton({
      label: state.refreshing ? "刷新中…" : "刷新",
      variant: "secondary",
      size: "sm",
      loading: state.refreshing,
      disabled: state.refreshing,
      onClick: () => actions.refresh(),
    });
    if (refreshBtn.dispose) sectionDisposers.header.push(refreshBtn);
    headerActions.append(refreshBtn);
    head.append(copy, headerActions);
    headerSlot.append(head);
  }

  function renderBanners() {
    disposeKitList(sectionDisposers.banners);
    bannersSlot.replaceChildren();

    const stack = createNode(doc, "div", "ekdp-cg-banner-stack");
    const issues = Object.entries(state.readings)
      .filter(([key, reading]) => reading.status === "error" && key !== "history" && key !== "receipts")
      .map(([, reading]) => reading.error);
    if (state.error || issues.length) {
      const box = createNode(doc, "div", "ekdp-cg-banner ekdp-cg-banner--error");
      box.setAttribute("role", "alert");
      const copy = createNode(doc, "div", "ekdp-cg-banner-copy");
      copy.append(
        createNode(doc, "strong", "", "部分数据或策略操作暂不可用"),
        createNode(doc, "span", "", [state.error, ...issues].filter(Boolean).join(" · ")),
      );
      const retryBtn = makeButton({
        label: "重试",
        variant: "ghost",
        size: "sm",
        onClick: () => actions.refresh(),
      });
      if (retryBtn.dispose) sectionDisposers.banners.push(retryBtn);
      box.append(copy, retryBtn);
      stack.append(box);
    }

    if (state.keepAliveAlert) {
      const alertBox = createNode(doc, "div", "ekdp-cg-banner ekdp-cg-banner--warning");
      alertBox.setAttribute("role", "status");
      const copy = createNode(doc, "div", "ekdp-cg-banner-copy");
      copy.append(
        createNode(doc, "strong", "", "缓存保活提醒"),
        createNode(doc, "span", "", state.keepAliveAlert),
      );
      const dismissBtn = makeButton({
        label: "知道了",
        variant: "ghost",
        size: "sm",
        onClick: () => {
          state.keepAliveAlert = "";
          renderBanners();
        },
      });
      if (dismissBtn.dispose) sectionDisposers.banners.push(dismissBtn);
      alertBox.append(copy, dismissBtn);
      stack.append(alertBox);
    }

    if (stack.childNodes.length > 0) bannersSlot.append(stack);
  }

  // --- 1. Top Card: 撞限自动续跑 ---
  let recoveryCardRefs = null;
  function ensureRecoveryCard() {
    if (recoveryCardRefs) return recoveryCardRefs;
    const card = createNode(doc, "section", "ekdp-cg-card");
    card.dataset.ekdpCgRecovery = "true";
    const row = createNode(doc, "div", "ekdp-cg-card-row");
    const copy = createNode(doc, "div", "ekdp-cg-card-copy");
    const titleLine = createNode(doc, "div", "ekdp-cg-card-title-line");
    const title = createNode(doc, "h3", "ekdp-cg-card-title", "撞限自动续跑");
    const badgeSlot = createNode(doc, "span", "ekdp-cg-badge-slot");
    titleLine.append(title, badgeSlot);
    const desc = createNode(doc, "p", "ekdp-cg-card-desc", "遇 429 限流暂停时，额度一刷新优先接着跑原任务，绝不让保活抢跑。");
    copy.append(titleLine, desc);
    const sw = makeSwitch({
      ariaLabel: "启用撞限自动续跑",
      onChange: enabled => void actions.enqueuePolicyPatch(
        { recovery: { enabled } },
        enabled ? "已开启撞限自动续跑。" : "已关闭撞限自动续跑。",
        "recovery",
        enabled,
      ),
      disposers: formDisposers,
    });
    row.append(copy, sw.node);

    const queue = createNode(doc, "div", "ekdp-cg-recovery-queue");
    queue.hidden = true;
    card.append(row, queue);
    recoverySlot.append(card);
    recoveryCardRefs = { card, badgeSlot, sw, queue, signature: "" };
    return recoveryCardRefs;
  }

  function renderRecoverySection() {
    const refs = ensureRecoveryCard();
    const rec = state.policy.recovery;
    const pending = state.pendingFields.get("recovery");
    const enabled = Boolean(pending ?? rec.enabled);
    refs.sw.update(enabled, !state.policyReady || pending !== undefined);

    const entries = Array.isArray(rec.entries) ? rec.entries : [];
    const rateLimited = Array.isArray(rec.rateLimitedSessions) ? rec.rateLimitedSessions : [];
    const entrySessionIds = new Set(
      entries.map(parseRecoveryEntryTarget).filter(t => t.kind === "session").map(t => t.id),
    );
    const extraLimited = rateLimited.filter(item => item?.sessionId && !entrySessionIds.has(item.sessionId));
    const totalTasks = entries.length + extraLimited.length;
    const hasAlert = enabled && totalTasks > 0;

    refs.card.classList.toggle("ekdp-cg-card--alert", hasAlert);

    const sig = JSON.stringify([enabled, entries, extraLimited, state.checkingRecovery, state.recoveryBusyKey]);
    if (refs.signature === sig) return;
    refs.signature = sig;

    disposeKitList(sectionDisposers.recovery);
    refs.badgeSlot.replaceChildren();
    let badge;
    if (!enabled) {
      badge = makeBadge("已关闭", "neutral");
    } else if (totalTasks > 0) {
      badge = makeBadge(`${totalTasks} 个任务等待恢复`, "warning");
    } else {
      badge = makeBadge("待命中", "success");
    }
    if (badge.dispose) sectionDisposers.recovery.push(badge);
    refs.badgeSlot.append(badge);

    refs.queue.replaceChildren();
    refs.queue.hidden = totalTasks === 0;
    if (totalTasks === 0) return;

    for (const entry of entries) {
      const target = parseRecoveryEntryTarget(entry);
      const statusMeta = RECOVERY_STATUS[entry.status] || { label: "等待额度恢复", tone: "warning" };
      const itemBox = createNode(doc, "div", "ekdp-cg-recovery-task");
      itemBox.append(createNode(doc, "div", "ekdp-cg-recovery-task-title", entry.title || target.id.slice(0, 14) || "未命名会话"));
      const metaParts = [entry.note || statusMeta.label];
      if (entry.nextAt) {
        const t = formatShortTime(entry.nextAt);
        if (t) metaParts.push(`下次检查 ${t}`);
      }
      metaParts.push("期间已自动暂停保活让路");
      itemBox.append(createNode(doc, "div", "ekdp-cg-recovery-task-meta", metaParts.join(" · ")));

      const actRow = createNode(doc, "div", "ekdp-cg-recovery-task-actions");
      const relayBtn = makeButton({
        label: "切备用号直接续跑",
        variant: "primary",
        size: "sm",
        onClick: () => actions.openAccountSwitch(),
      });
      const checkBtn = makeButton({
        label: state.checkingRecovery ? "检查中…" : "立即检查",
        variant: "secondary",
        size: "sm",
        disabled: state.checkingRecovery || Boolean(state.recoveryBusyKey),
        onClick: () => actions.runRecoveryCheck(),
      });
      const entryKey = `${target.kind}:${target.id}`;
      const unwatchBtn = makeButton({
        label: "停止监听",
        variant: "ghost",
        size: "sm",
        disabled: state.recoveryBusyKey === entryKey || state.checkingRecovery,
        onClick: () => actions.toggleWatchSession(target.id, target.kind, false),
      });
      for (const b of [relayBtn, checkBtn, unwatchBtn]) {
        if (b.dispose) sectionDisposers.recovery.push(b);
      }
      actRow.append(relayBtn, checkBtn, unwatchBtn);
      itemBox.append(actRow);
      refs.queue.append(itemBox);
    }

    for (const rl of extraLimited) {
      const itemBox = createNode(doc, "div", "ekdp-cg-recovery-task");
      itemBox.append(createNode(doc, "div", "ekdp-cg-recovery-task-title", rl.title || rl.sessionId.slice(0, 14) || "未命名会话"));
      itemBox.append(createNode(doc, "div", "ekdp-cg-recovery-task-meta", rl.note || "遇到 429 限流暂停，等待额度刷新后优先续跑原任务"));
      const actRow = createNode(doc, "div", "ekdp-cg-recovery-task-actions");
      const relayBtn = makeButton({
        label: "切备用号直接续跑",
        variant: "primary",
        size: "sm",
        onClick: () => actions.openAccountSwitch(),
      });
      const checkBtn = makeButton({
        label: state.checkingRecovery ? "检查中…" : "立即检查",
        variant: "secondary",
        size: "sm",
        disabled: state.checkingRecovery || Boolean(state.recoveryBusyKey),
        onClick: () => actions.runRecoveryCheck(),
      });
      for (const b of [relayBtn, checkBtn]) {
        if (b.dispose) sectionDisposers.recovery.push(b);
      }
      actRow.append(relayBtn, checkBtn);
      itemBox.append(actRow);
      refs.queue.append(itemBox);
    }
  }

  // --- 3. 全局自动保活 & 已标记常驻会话 ---
  let policyCardRefs = null;
  function ensurePolicyCard() {
    if (policyCardRefs) return policyCardRefs;
    const card = createNode(doc, "section", "ekdp-cg-card");
    card.dataset.ekdpCgGlobal = "true";
    const row = createNode(doc, "div", "ekdp-cg-card-row");
    const copy = createNode(doc, "div", "ekdp-cg-card-copy");
    const titleLine = createNode(doc, "div", "ekdp-cg-card-title-line");
    const title = createNode(doc, "h3", "ekdp-cg-card-title", "全局自动保活");
    const badgeSlot = createNode(doc, "span", "ekdp-cg-badge-slot");
    titleLine.append(title, badgeSlot);
    const desc = createNode(doc, "p", "ekdp-cg-card-desc", "只守护已标记的常驻会话：聊完离开自动续保，未标记的临时任务绝不误保。");
    copy.append(titleLine, desc);
    const sw = makeSwitch({
      ariaLabel: "启用全局自动保活",
      onChange: enabled => void actions.enqueuePolicyPatch(
        { idleKeepAlive: { enabled, pinnedOnly: true } },
        enabled ? "已开启全局自动保活（仅守护已标记会话）。" : "已暂停全部常驻会话自动保活。",
        "idleKeepAlive",
        enabled,
      ),
      disposers: formDisposers,
    });
    row.append(copy, sw.node);

    const pinnedList = createNode(doc, "div", "ekdp-cg-pinned-list");
    card.append(row, pinnedList);
    policySlot.append(card);
    policyCardRefs = { card, badgeSlot, sw, pinnedList };
    return policyCardRefs;
  }

  function collectPinnedItems() {
    const raw = sessionController ? (sessionController.state.pinnedItems || []) : (state.settingsPinnedItems || []);
    const byId = new Map();
    for (const item of raw) {
      if (item && item.sessionId && item.pinned) byId.set(item.sessionId, item);
    }
    const curId = sessionController?.state?.id || "";
    const curView = sessionController?.state?.view;
    if (curId && curView?.pinned) {
      const existing = byId.get(curId) || {};
      const titleFromSessions = state.sessions.find(s => s.sessionId === curId)?.title || existing.title || "";
      byId.set(curId, {
        ...existing,
        sessionId: curId,
        title: titleFromSessions,
        pinned: true,
        active: Boolean(curView.inFlight || (curView.leaseId && curView.effectiveEnabled && curView.state !== "stopped")),
        pinnedDurationMinutes: curView.pinnedDurationMinutes || (sessionController.state.hoursDraft * 60),
        untilAt: curView.untilAt || existing.untilAt,
      });
    } else if (curId && curView && !curView.pinned) {
      byId.delete(curId);
    }
    return [...byId.values()];
  }

  function renderPolicySection() {
    const refs = ensurePolicyCard();
    const model = state.policy.idleKeepAlive;
    const pending = state.pendingFields.get("idleKeepAlive");
    const globalEnabled = Boolean(pending ?? model.enabled);
    refs.sw.update(globalEnabled, !state.policyReady || pending !== undefined);

    const items = collectPinnedItems();
    disposeKitList(sectionDisposers.pinned);
    refs.badgeSlot.replaceChildren();
    const countBadge = makeBadge(`${items.length} 个已标记`, items.length > 0 ? "info" : "neutral");
    if (countBadge.dispose) sectionDisposers.pinned.push(countBadge);
    refs.badgeSlot.append(countBadge);

    refs.pinnedList.replaceChildren();
    if (items.length === 0) {
      refs.pinnedList.append(
        createNode(doc, "div", "ekdp-cg-pinned-empty", "暂无已标记常驻会话。需要长期守护的对话可点击上方「标记常驻」。"),
      );
      return;
    }

    const activeId = sessionController?.state?.id || (ctx.activeSessionId?.() || "").trim();
    const unpinningId = sessionController?.state?.unpinningId || state.unpinningId || "";
    for (const item of items) {
      const row = createNode(doc, "div", "ekdp-cg-pinned-item");
      const meta = createNode(doc, "div", "ekdp-cg-pinned-meta");
      const baseTitle = item.title || state.sessions.find(s => s.sessionId === item.sessionId)?.title || `会话 ${item.sessionId.slice(0, 10)}`;
      const nameText = item.sessionId === activeId ? `${baseTitle}（当前）` : baseTitle;
      const nameEl = createNode(doc, "span", "ekdp-cg-pinned-name", nameText);
      nameEl.title = nameText;

      const durLabel = formatHoursLabel(item.pinnedDurationMinutes || 120);
      let subText;
      if (item.active && item.untilAt) {
        subText = `保活中 · 最多至 ${formatShortTime(item.untilAt) || durLabel}`;
      } else if (item.active) {
        subText = `保活中 · ${durLabel}`;
      } else if (globalEnabled) {
        subText = `聊完离开自动续保 · 默认 ${durLabel}`;
      } else {
        subText = "已暂停（全局开关已关闭）";
      }
      meta.append(nameEl, createNode(doc, "span", "ekdp-cg-pinned-sub", subText));

      const rmBtn = makeButton({
        label: unpinningId === item.sessionId ? "处理中…" : "取消标记",
        variant: "ghost",
        size: "sm",
        disabled: Boolean(unpinningId),
        onClick: () => void actions.unpinSession(item.sessionId),
      });
      if (rmBtn.dispose) sectionDisposers.pinned.push(rmBtn);
      row.append(meta, rmBtn);
      refs.pinnedList.append(row);
    }
  }

  // --- 4. 临期趁热自动压缩 ---
  let compactionRefs = null;
  function ensureCompactionCard() {
    if (compactionRefs) return compactionRefs;
    const card = createNode(doc, "section", "ekdp-cg-card");
    card.dataset.ekdpCgCompaction = "true";
    const row = createNode(doc, "div", "ekdp-cg-card-row");
    const copy = createNode(doc, "div", "ekdp-cg-card-copy");
    const titleLine = createNode(doc, "div", "ekdp-cg-card-title-line");
    const title = createNode(doc, "h3", "ekdp-cg-card-title", "临期趁热自动压缩");
    const badgeSlot = createNode(doc, "span", "ekdp-cg-badge-slot");
    titleLine.append(title, badgeSlot);
    const desc = createNode(
      doc,
      "p",
      "ekdp-cg-card-desc",
      "仅对已标记会话生效：保活到最后一次、缓存还热的最后几分钟，若对话已很重则趁热压缩一次；缓存已凉绝不冷压。",
    );
    copy.append(titleLine, desc);
    const sw = makeSwitch({
      ariaLabel: "启用临期趁热自动压缩",
      onChange: enabled => void actions.enqueuePolicyPatch(
        { compaction: { enabled, warmOnly: true, pinnedOnly: true, idleMinutes: 25, contextThreshold: 60 } },
        enabled ? "已开启临期趁热自动压缩。" : "已关闭临期趁热自动压缩。",
        "compaction",
        enabled,
      ),
      disposers: formDisposers,
    });
    row.append(copy, sw.node);
    card.append(row);
    compactionSlot.append(card);
    compactionRefs = { badgeSlot, sw, lastBadge: null };
    return compactionRefs;
  }

  function renderCompactionSection() {
    const refs = ensureCompactionCard();
    const model = state.policy.compaction;
    const pending = state.pendingFields.get("compaction");
    const enabled = Boolean(pending ?? model.enabled);
    refs.sw.update(enabled, !state.policyReady || pending !== undefined);
    const key = enabled ? "on" : "off";
    if (refs.lastBadge !== key) {
      refs.lastBadge = key;
      refs.badgeSlot.replaceChildren();
      const b = makeBadge(enabled ? "已开启" : "默认关", enabled ? "success" : "neutral");
      if (b.dispose) formDisposers.push(b);
      refs.badgeSlot.append(b);
    }
  }

  // --- 5. 更多保护设置（默认折叠） ---
  let advancedRefs = null;
  function ensureAdvancedCard() {
    if (advancedRefs) return advancedRefs;
    const card = createNode(doc, "section", "ekdp-cg-fold-card");
    card.dataset.ekdpCgAdvanced = "true";

    const headBtn = createNode(doc, "button", "ekdp-cg-fold-head");
    headBtn.type = "button";
    const headCopy = createNode(doc, "span", "ekdp-cg-fold-head-copy");
    headCopy.append(
      createNode(doc, "span", "ekdp-cg-fold-title", "更多保护设置"),
      createNode(doc, "small", "ekdp-cg-fold-sub", "默认已开启低额度保护与钱包锁，一般无需调整"),
    );
    const chevron = createNode(doc, "span", "ekdp-cg-fold-chevron", "展开 ▾");
    headBtn.append(headCopy, chevron);
    formDisposers.push(listen(headBtn, "click", () => actions.toggleAdvanced()));

    const body = createNode(doc, "div", "ekdp-cg-fold-body");

    const minQuotaCtrl = createNumberControl({
      label: "低额度自动暂停线",
      range: [0, 100],
      unit: "%",
      disposers: formDisposers,
      onCommit: next => actions.enqueuePolicyPatch(
        { idleKeepAlive: { minQuotaPercent: next } },
        "低额度自动暂停线已保存。",
        "idleKeepAlive.minQuotaPercent",
        next,
      ),
    });
    const minQuotaRow = createNode(doc, "div", "ekdp-cg-adv-row");
    const minQuotaCopy = createNode(doc, "div", "ekdp-cg-card-copy");
    minQuotaCopy.append(
      createNode(doc, "span", "ekdp-cg-adv-label", "低额度自动暂停线"),
      createNode(doc, "span", "ekdp-cg-card-desc", "5 小时剩余额度低于此值时暂停保活，把额度留给主任务"),
    );
    minQuotaRow.append(minQuotaCopy, minQuotaCtrl.node);

    let walletRow = null;
    let walletSw = null;
    if (sessionController) {
      walletSw = makeSwitch({
        ariaLabel: "允许本次保活使用按量钱包",
        onChange: next => sessionController.setAllowWallet(next),
        disposers: formDisposers,
      });
      walletRow = createNode(doc, "div", "ekdp-cg-adv-row");
      const walletCopy = createNode(doc, "div", "ekdp-cg-card-copy");
      walletCopy.append(
        createNode(doc, "span", "ekdp-cg-adv-label", "允许本次保活使用按量钱包"),
        createNode(doc, "span", "ekdp-cg-card-desc", "默认关闭，只用订阅额度，绝不偷偷扣额外钱包"),
      );
      walletRow.append(walletCopy, walletSw.node);
    }

    const intervalCtrl = createNumberControl({
      label: "撞限恢复检查频率",
      range: [15, 3600],
      unit: "秒",
      disposers: formDisposers,
      onCommit: next => actions.enqueuePolicyPatch(
        { recovery: { intervalSeconds: next } },
        "撞限恢复检查频率已保存。",
        "recovery.intervalSeconds",
        next,
      ),
    });
    const intervalRow = createNode(doc, "div", "ekdp-cg-adv-row");
    const intervalCopy = createNode(doc, "div", "ekdp-cg-card-copy");
    intervalCopy.append(
      createNode(doc, "span", "ekdp-cg-adv-label", "撞限恢复检查频率"),
      createNode(doc, "span", "ekdp-cg-card-desc", "等待额度刷新时的轮询间隔（15–3600 秒）"),
    );
    intervalRow.append(intervalCopy, intervalCtrl.node);

    body.append(minQuotaRow);
    if (walletRow) body.append(walletRow);
    body.append(intervalRow);
    card.append(headBtn, body);
    advancedSlot.append(card);

    advancedRefs = { card, headBtn, chevron, body, minQuotaCtrl, walletRow, walletSw, intervalCtrl };
    return advancedRefs;
  }

  function renderAdvancedSection() {
    const refs = ensureAdvancedCard();
    const open = Boolean(state.advancedOpen);
    refs.card.classList.toggle("is-open", open);
    refs.body.hidden = !open;
    refs.headBtn.setAttribute("aria-expanded", String(open));
    refs.chevron.textContent = open ? "收起 ▴" : "展开 ▾";

    refs.minQuotaCtrl.update(
      state.policy.idleKeepAlive.minQuotaPercent,
      state.pendingFields.get("idleKeepAlive.minQuotaPercent"),
      state.policyReady,
    );
    refs.intervalCtrl.update(
      state.policy.recovery.intervalSeconds,
      state.pendingFields.get("recovery.intervalSeconds"),
      state.policyReady,
    );
    if (refs.walletRow && refs.walletSw && sessionController) {
      const view = sessionController.state.view;
      refs.walletRow.hidden = view?.walletStatus === "not_applicable";
      refs.walletSw.update(Boolean(sessionController.state.allowWalletDraft), Boolean(sessionController.state.saving));
    }
  }

  // --- Tab 2: 效果与记录 ---
  function statsSection(title) {
    const section = createNode(doc, "section", "ekdp-cg-stats-sec");
    const top = createNode(doc, "div", "ekdp-cg-stats-top");
    top.append(createNode(doc, "h3", "ekdp-cg-stats-label", title));
    const card = createNode(doc, "div", "ekdp-cg-card");
    section.append(top, card);
    return { section, top, card };
  }

  function renderOverviewSection() {
    disposeKitList(sectionDisposers.overview);
    overviewSlot.replaceChildren();

    const { section, card } = statsSection("缓存效率");
    if ((!state.readings.summary || state.readings.summary.status === "loading") && !state.summary) {
      const loadingNode = kit?.createLoadingState
        ? kit.createLoadingState({ label: "正在读取缓存效率数据…" })
        : createNode(doc, "p", "ekdp-cg-note", "正在读取缓存效率数据…");
      if (loadingNode.dispose) sectionDisposers.overview.push(loadingNode);
      card.append(loadingNode);
      overviewSlot.append(section);
      return;
    }

    const summary = state.summary;
    const kpis = createNode(doc, "div", "ekdp-cg-kpis");
    const todayTotals = summary?.today;
    const hourTotals = summary?.hour;

    function addKpi(label, valueNodeOrText, noteText) {
      const kpi = createNode(doc, "div", "ekdp-cg-kpi");
      kpi.append(createNode(doc, "span", "ekdp-cg-kpi-label", label));
      const val = createNode(doc, "strong", "ekdp-cg-kpi-value");
      if (typeof valueNodeOrText === "string") val.textContent = valueNodeOrText;
      else val.append(valueNodeOrText);
      kpi.append(val, createNode(doc, "small", "ekdp-cg-kpi-note", noteText));
      kpis.append(kpi);
    }

    const todayNote = todayTotals?.reported === CACHE_NOT_REPORTED
      ? "供应商未上报缓存字段"
      : `复用 ${tokenLabel(todayTotals?.inputCacheRead ?? 0)} · 重算 ${tokenLabel(todayTotals?.inputOther ?? 0)}`;
    addKpi("今日命中率", hitRateLabel(todayTotals), todayNote);

    const hourNote = hourTotals?.reported === CACHE_NOT_REPORTED
      ? "供应商未上报缓存字段"
      : `复用 ${tokenLabel(hourTotals?.inputCacheRead ?? 0)} · ${hourTotals?.steps ?? 0} 步`;
    addKpi("近 1 小时命中率", hitRateLabel(hourTotals), hourNote);

    addKpi("平均生成速度", speedLabel(summary?.speed), "按服务端解码时长计算");

    const quotaState = summary?.quota?.state;
    const quotaTone = quotaState === "AVAILABLE" ? "success" : quotaState === "EXHAUSTED" ? "danger" : "neutral";
    const quotaLabel = quotaState === "AVAILABLE" ? "充足" : quotaState === "EXHAUSTED" ? "已用尽" : "未知";
    const quotaBadge = makeBadge(quotaLabel, quotaTone);
    if (quotaBadge.dispose) sectionDisposers.overview.push(quotaBadge);
    addKpi("当前额度", quotaBadge, summary?.quota?.note || summary?.quota?.source || "官方未返回额度");

    card.append(kpis);
    if (summary?.reportingNote) {
      card.append(createNode(doc, "p", "ekdp-cg-note", summary.reportingNote));
    }

    const allModels = Array.isArray(summary?.models) ? summary.models : [];
    const models = state.showAllModels ? allModels : allModels.slice(0, 6);
    if (models.length > 0) {
      const list = createNode(doc, "div", "ekdp-cg-models");
      for (const model of models) {
        const row = createNode(doc, "div", "ekdp-cg-model-row");
        const name = createNode(doc, "span", "ekdp-cg-model-name", !model.model || model.model === "UNKNOWN" ? "未关联模型" : model.model);
        name.title = model.model || "";
        const meter = createNode(doc, "span", "ekdp-cg-meter");
        meter.setAttribute("aria-hidden", "true");
        const fill = createNode(doc, "span", "ekdp-cg-meter-fill");
        fill.style.width = `${model.reported === CACHE_NOT_REPORTED ? 0 : visiblePercent(model.hitRate)}%`;
        meter.append(fill);
        row.append(
          name,
          meter,
          createNode(doc, "span", "ekdp-cg-model-rate", hitRateLabel(model)),
          createNode(doc, "span", "ekdp-cg-model-speed", speedLabel(model.speed)),
        );
        list.append(row);
      }
      if (allModels.length > 6) {
        const toggleBtn = makeButton({
          label: state.showAllModels ? "收起模型列表" : `展开其余 ${allModels.length - 6} 个模型`,
          variant: "ghost",
          size: "sm",
          onClick: () => {
            state.showAllModels = !state.showAllModels;
            renderOverviewSection();
          },
        });
        if (toggleBtn.dispose) sectionDisposers.overview.push(toggleBtn);
        list.append(toggleBtn);
      }
      card.append(list);
    }

    overviewSlot.append(section);
  }

  let historyFrame;
  let drawnHistory;
  function renderHistorySection() {
    if (!historyFrame) {
      const { section, top, card } = statsSection("缓存节省趋势");
      const segmented = createNode(doc, "div", "ekdp-cg-segmented");
      segmented.setAttribute("role", "group");
      segmented.setAttribute("aria-label", "统计时间区间");
      const tabs = new Map();
      for (const range of HISTORY_RANGES) {
        const tab = createNode(doc, "button", "ekdp-cg-seg-btn", range);
        tab.type = "button";
        permanentDisposers.push(listen(tab, "click", () => actions.chooseRange(range)));
        tabs.set(range, tab);
        segmented.append(tab);
      }
      top.append(segmented);
      const status = doc.createElement("div");
      const content = doc.createElement("div");
      card.append(status, content);
      historySlot.append(section);
      historyFrame = { tabs, status, content, card };
    }
    const { tabs, status, content: card } = historyFrame;
    disposeKitList(sectionDisposers.historyStatus);
    for (const [range, tab] of tabs) {
      const selected = range === state.range;
      tab.setAttribute("aria-pressed", String(selected));
      tab.classList.toggle("is-on", selected);
      tab.classList.toggle("is-active", selected);
    }
    renderReadingStatus(status, historyFrame.card, "history", "用量趋势", state.history ? `保留上次读取的 ${state.history.range} 数据。` : "");
    if (drawnHistory === state.history) return;
    drawnHistory = state.history;
    disposeKitList(sectionDisposers.history);
    card.replaceChildren();
    if (!state.history) return;

    const points = Array.isArray(state.history?.points) ? state.history.points : [];
    if (points.length === 0) {
      const empty = makeEmpty("这段时间还没有用量记录", "正常开始对话后，缓存帮你省下的用量趋势会显示在这里。");
      if (empty.dispose) sectionDisposers.history.push(empty);
      card.append(empty);
      return;
    }

    const peak = points.reduce((max, pt) => {
      const t = pt?.totals || {};
      const total = Number(t.inputOther || 0) + Number(t.inputCacheRead || 0) + Number(t.inputCacheCreation || 0);
      return Math.max(max, total);
    }, 0);

    const wrap = createNode(doc, "div", "ekdp-cg-spark-wrap");
    const spark = createNode(doc, "div", "ekdp-cg-spark");
    spark.setAttribute("aria-label", `${state.history?.range || state.range} 缓存读取与输入分布`);

    for (const pt of points) {
      const t = pt?.totals || {};
      const read = Number(t.inputCacheRead || 0);
      const creation = Number(t.inputCacheCreation || 0);
      const other = Number(t.inputOther || 0);
      const total = read + creation + other;
      const empty = total <= 0;

      const col = createNode(doc, "div", "ekdp-cg-spark-col");
      const bar = doc.createElement("div");
      bar.className = `ekdp-cg-spark-bar${empty ? " is-empty" : ""}`;
      bar.style.height = `${visiblePercent(total / peak, 4)}%`;
      bar.title = empty
        ? `${pt.bucket}：无记录`
        : `${pt.bucket}：命中率 ${hitRateLabel(t)} · 复用 ${tokenLabel(read)} · 新算 ${tokenLabel(creation + other)}`;

      if (!empty && read > 0) {
        const hit = createNode(doc, "span", "ekdp-cg-spark-hit");
        hit.style.height = `${visiblePercent(read / total, 6)}%`;
        bar.append(hit);
      }
      col.append(bar);
      spark.append(col);
    }

    const legendRow = createNode(doc, "div", "ekdp-cg-spark-legend");
    const legendItems = createNode(doc, "span", "ekdp-cg-legend-items");
    const hitLegend = doc.createElement("span");
    hitLegend.append(createNode(doc, "span", "ekdp-cg-legend-dot is-hit"), "命中复用");
    const otherLegend = doc.createElement("span");
    otherLegend.append(createNode(doc, "span", "ekdp-cg-legend-dot is-other"), "新算");
    legendItems.append(hitLegend, otherLegend);
    legendRow.append(legendItems);
    if (state.history?.totals) {
      legendRow.append(createNode(doc, "span", "ekdp-cg-legend-total", `总复用 ${tokenLabel(state.history.totals.inputCacheRead)}`));
    }
    wrap.append(spark, legendRow);
    card.append(wrap);
  }

  function renderRetentionSection() {
    disposeKitList(sectionDisposers.retention);
    retentionSlot.replaceChildren();

    const { section, card } = statsSection("缓存一般能留多久");
    const byModel = Array.isArray(state.retention?.byModel) ? state.retention.byModel : [];
    if (state.retentionModel && !byModel.some(item => item.model === state.retentionModel)) {
      state.retentionModel = "";
    }
    const activeModel = byModel.find(item => item.model === state.retentionModel);
    const buckets = activeModel?.idleBuckets || state.retention?.idleBuckets || [];

    const body = createNode(doc, "div", "ekdp-cg-ret-body");
    if (byModel.length > 0) {
      const topBar = createNode(doc, "div", "ekdp-cg-retention-head");
      topBar.append(createNode(doc, "span", "ekdp-cg-kpi-label", "按模型筛选"));
      const selectOptions = [
        { value: "", label: "全部模型" },
        ...byModel.map(item => ({
          value: item.model,
          label: `${item.model}${typeof item.samples === "number" && item.samples > 0 ? `（${item.samples} 次）` : ""}`,
        })),
      ];
      const selectEl = kit?.createSelect
        ? kit.createSelect({
            value: state.retentionModel,
            options: selectOptions,
            ariaLabel: "按模型筛选记录",
            onChange: value => {
              state.retentionModel = value;
              renderRetentionSection();
            },
          })
        : (() => {
            const el = createNode(doc, "select", "ekdp-kit-select");
            for (const opt of selectOptions) {
              const o = doc.createElement("option");
              o.value = opt.value;
              o.textContent = opt.label;
              el.append(o);
            }
            el.value = state.retentionModel;
            el.dispose = listen(el, "change", () => {
              state.retentionModel = el.value;
              renderRetentionSection();
            });
            return el;
          })();
      if (selectEl.dispose) sectionDisposers.retention.push(selectEl);
      topBar.append(selectEl);
      body.append(topBar);
    }

    if (buckets.length === 0) {
      const empty = makeEmpty("还没有足够的数据", "正常多聊几轮、中间隔几分钟再发消息，这里会自动统计缓存大约能留多久。");
      if (empty.dispose) sectionDisposers.retention.push(empty);
      body.append(empty);
    } else {
      const list = createNode(doc, "div", "ekdp-cg-ret-list");
      for (const bucket of buckets) {
        const bRow = createNode(doc, "div", "ekdp-cg-ret-row");
        const meter = createNode(doc, "span", "ekdp-cg-meter");
        meter.setAttribute("aria-hidden", "true");
        const fill = createNode(doc, "span", "ekdp-cg-meter-fill");
        fill.style.width = `${bucket.reported === CACHE_NOT_REPORTED ? 0 : visiblePercent(bucket.hitRate)}%`;
        meter.append(fill);
        const valText = bucket.reported === CACHE_NOT_REPORTED
          ? "未上报"
          : bucket.hitRate === null || bucket.hitRate === undefined
            ? "无样本"
            : `${(Number(bucket.hitRate) * 100).toFixed(0)}% · ${bucket.samples || 0} 次`;
        bRow.append(
          createNode(doc, "span", "ekdp-cg-ret-label", bucket.label || "--"),
          meter,
          createNode(doc, "span", "ekdp-cg-ret-val", valText),
        );
        list.append(bRow);
      }
      body.append(list);
    }

    card.append(body);
    retentionSlot.append(section);
  }

  function renderReadingStatus(slot, card, key, label, retainedNote) {
    const stateOfReading = state.readings[key] ?? { status: "loading" };
    slot.replaceChildren();
    card.setAttribute("aria-busy", String(stateOfReading.status === "loading"));
    if (stateOfReading.status === "ready") return;
    const status = createNode(doc, "div", "ekdp-cg-reading-status");
    const copy = createNode(
      doc,
      "span",
      "",
      stateOfReading.status === "loading"
        ? `正在读取${label}…`
        : [`${label}读取失败`, stateOfReading.error, retainedNote].filter(Boolean).join(" · "),
    );
    copy.setAttribute("role", stateOfReading.status === "error" ? "alert" : "status");
    status.append(copy);
    if (stateOfReading.status === "error") {
      const retry = makeButton({ label: "重试", ariaLabel: `重试读取${label}`, variant: "ghost", size: "sm", onClick: () => actions.retry(key) });
      sectionDisposers[`${key}Status`].push(retry);
      status.append(retry);
    }
    slot.append(status);
  }

  function renderReceiptsSection() {
    disposeKitList(sectionDisposers.receipts);
    disposeKitList(sectionDisposers.receiptsStatus);
    receiptsSlot.replaceChildren();

    const { section, card } = statsSection("最近动态");
    const status = doc.createElement("div");
    card.append(status);
    const readingStatus = state.readings.receipts?.status;
    renderReadingStatus(status, card, "receipts", "最近动态", state.receipts.length ? "保留上次读取的记录。" : "");
    if (state.receipts.length === 0 && readingStatus === "ready") {
      const empty = makeEmpty("还没有保活或续跑记录", "开启缓存保活或撞限自动续跑后，每次执行动态会实时显示在这里。");
      if (empty.dispose) sectionDisposers.receipts.push(empty);
      card.append(empty);
    } else if (state.receipts.length > 0) {
      const list = createNode(doc, "div", "ekdp-cg-receipts");
      for (const receipt of state.receipts) {
        const row = createNode(doc, "div", "ekdp-cg-receipt");
        const metaState = RECEIPT_STATE[receipt.state] || { label: receipt.state || "未知", tone: "neutral" };
        const kindLabel = KIND_LABEL[receipt.kind] || "";
        const badgeLabel = receipt.kind === "idle_keepalive" && (receipt.state === "hit" || receipt.state === "verified")
          ? (receipt.forkProbe ? "副本命中" : "保活命中")
          : (kindLabel ? `${kindLabel}·${metaState.label}` : metaState.label);
        const badge = makeBadge(badgeLabel, metaState.tone);
        if (badge.dispose) sectionDisposers.receipts.push(badge);

        const sessionLabel = receipt.sessionTitle || String(receipt.sessionId || "").slice(0, 12) || "--";
        const sessionEl = createNode(doc, "span", "ekdp-cg-receipt-session", sessionLabel);
        sessionEl.title = sessionLabel;
        const timeEl = createNode(doc, "span", "ekdp-cg-receipt-time", formatShortTime(receipt.at));
        const noteEl = createNode(doc, "span", `ekdp-cg-receipt-note${receipt.anomaly ? " is-anomaly" : ""}`, plainReceiptNote(receipt));

        row.append(badge, sessionEl, timeEl, noteEl);
        list.append(row);
      }
      card.append(list);
    }

    receiptsSlot.append(section);
  }

  function renderSessionsSync() {
    // Re-render session card & pinned list when session titles arrive
    sessionCard?.render?.();
    renderPolicySection();
  }

  const sections = {
    header: renderHeader,
    tabs: renderTabs,
    banners: renderBanners,
    recovery: renderRecoverySection,
    policy: renderPolicySection,
    compaction: renderCompactionSection,
    advanced: renderAdvancedSection,
    summary: renderOverviewSection,
    history: renderHistorySection,
    retention: renderRetentionSection,
    sessions: renderSessionsSync,
    receipts: renderReceiptsSection,
    notice: renderNotice,
  };

  return {
    root,
    focusSession: () => sessionCard?.focusPrimary?.(),
    render(keys) {
      for (const key of keys) sections[key]?.();
    },
    dispose() {
      for (const disposers of Object.values(sectionDisposers)) disposeKitList(disposers);
      disposeKitList(formDisposers);
      disposeKitList(permanentDisposers);
      root.remove();
    },
  };
}
