import {
  formatEndClock,
  formatShortTime,
  friendlyStopAlert,
} from "../model/formatters.js";
import {
  HOUR_OPTIONS,
  MAX_LEASE_HOURS,
  PRESET_HOURS,
  clampLeaseHours,
} from "../model/policy.js";
import { createNode, disposeKitList, listen } from "./dom.js";

const WHEEL_ITEM_HEIGHT = 36;

export function createSessionLeaseCard(ctx, doc, controller, options = {}) {
  const { state } = controller;
  const kit = ctx.ui?.kit;
  const disposers = [];
  const badgeDisposers = [];

  const card = createNode(doc, "section", "ekdp-cg-card ekdp-cg-session-card");
  card.dataset.ekdpCgSessionCard = "true";

  // Top header row: 当前会话 + badge + subtitle + ☆ 标记常驻
  const headRow = createNode(doc, "div", "ekdp-cg-card-row");
  const headCopy = createNode(doc, "div", "ekdp-cg-card-copy");
  const titleLine = createNode(doc, "div", "ekdp-cg-card-title-line");
  const titleEl = createNode(doc, "h3", "ekdp-cg-card-title", "当前会话");
  const badgeSlot = createNode(doc, "span", "ekdp-cg-badge-slot");
  titleLine.append(titleEl, badgeSlot);
  const subtitleEl = createNode(doc, "p", "ekdp-cg-card-desc", "");
  headCopy.append(titleLine, subtitleEl);

  const pinBtn = createNode(doc, "button", "ekdp-cg-pin-btn", "☆ 标记常驻");
  pinBtn.type = "button";
  pinBtn.dataset.ekdpCgPin = "true";
  pinBtn.setAttribute("aria-pressed", "false");
  disposers.push(listen(pinBtn, "click", () => {
    if (state.saving || !state.id) return;
    void controller.togglePin();
  }));
  headRow.append(headCopy, pinBtn);

  // Single-column hour wheel section (1-8 hours, NO minute column, NO count input)
  const wheelSection = createNode(doc, "div", "ekdp-cg-wheel-section");

  const wheelHeader = createNode(doc, "div", "ekdp-cg-wheel-header");
  wheelHeader.append(createNode(doc, "span", "ekdp-cg-wheel-label", "保活时长（最长 8 小时）"));
  const wheelReadout = createNode(doc, "span", "ekdp-cg-wheel-readout", "2 小时");
  wheelHeader.append(wheelReadout);

  const wheelFrame = createNode(doc, "div", "ekdp-cg-wheel-frame");
  wheelFrame.setAttribute("aria-label", "保活时长轮盘选择器");
  const wheelHighlight = createNode(doc, "div", "ekdp-cg-wheel-highlight");
  wheelHighlight.setAttribute("aria-hidden", "true");
  const wheelCol = createNode(doc, "div", "ekdp-cg-wheel-col");
  wheelCol.setAttribute("role", "listbox");
  wheelCol.setAttribute("aria-label", "保活小时数");
  wheelCol.tabIndex = 0;

  let snapTimer;
  let ignoreScrollUntil = 0;
  function scrollWheelToIndex(index, smooth = true) {
    const top = Math.max(0, Math.min(HOUR_OPTIONS.length - 1, index)) * WHEEL_ITEM_HEIGHT;
    ignoreScrollUntil = Date.now() + (smooth ? 260 : 80);
    if (typeof wheelCol.scrollTo === "function") {
      try {
        wheelCol.scrollTo({ top, behavior: smooth ? "smooth" : "auto" });
        return;
      } catch {
        // fallback for environments where scrollTo(options) is unsupported
      }
    }
    wheelCol.scrollTop = top;
  }

  const wheelItems = new Map();
  HOUR_OPTIONS.forEach((hours, idx) => {
    const item = createNode(doc, "button", "ekdp-cg-wheel-item", `${hours} 小时`);
    item.type = "button";
    item.setAttribute("role", "option");
    item.dataset.hours = String(hours);
    disposers.push(listen(item, "click", () => {
      if (state.saving) return;
      controller.setHours(hours);
      scrollWheelToIndex(idx, true);
    }));
    wheelItems.set(hours, item);
    wheelCol.append(item);
  });

  disposers.push(
    listen(wheelCol, "scroll", () => {
      if (Date.now() < ignoreScrollUntil) return;
      clearTimeout(snapTimer);
      snapTimer = setTimeout(() => {
        const idx = Math.max(0, Math.min(HOUR_OPTIONS.length - 1, Math.round((wheelCol.scrollTop || 0) / WHEEL_ITEM_HEIGHT)));
        const h = HOUR_OPTIONS[idx];
        if (h !== state.hoursDraft) controller.setHours(h);
      }, 65);
    }),
    listen(wheelCol, "keydown", event => {
      if (state.saving) return;
      if (event.key === "ArrowUp" || event.key === "ArrowLeft") {
        event.preventDefault();
        const next = clampLeaseHours(state.hoursDraft - 1);
        controller.setHours(next);
        scrollWheelToIndex(HOUR_OPTIONS.indexOf(next), true);
      } else if (event.key === "ArrowDown" || event.key === "ArrowRight") {
        event.preventDefault();
        const next = clampLeaseHours(state.hoursDraft + 1);
        controller.setHours(next);
        scrollWheelToIndex(HOUR_OPTIONS.indexOf(next), true);
      }
    }),
    () => clearTimeout(snapTimer),
  );

  wheelFrame.append(wheelHighlight, wheelCol);

  const presetRow = createNode(doc, "div", "ekdp-cg-preset-row");
  presetRow.setAttribute("role", "group");
  presetRow.setAttribute("aria-label", "快捷时长");
  const presetBtns = new Map();
  for (const hours of PRESET_HOURS) {
    const btn = createNode(doc, "button", "ekdp-cg-preset-btn", `${hours} 小时`);
    btn.type = "button";
    btn.dataset.presetHours = String(hours);
    disposers.push(listen(btn, "click", () => {
      if (state.saving) return;
      controller.setHours(hours);
      scrollWheelToIndex(HOUR_OPTIONS.indexOf(hours), true);
    }));
    presetBtns.set(hours, btn);
    presetRow.append(btn);
  }

  const wheelHint = createNode(doc, "p", "ekdp-cg-wheel-hint", "");

  const actionStopped = createNode(doc, "div", "ekdp-cg-action-row");
  const startBtn = createNode(doc, "button", "ekdp-cg-btn ekdp-cg-btn--lg ekdp-cg-btn--primary ekdp-cg-btn--grow", "单次保活 2 小时");
  startBtn.type = "button";
  startBtn.dataset.ekdpCgStart = "true";
  disposers.push(listen(startBtn, "click", () => {
    if (state.saving || !state.id) return;
    void controller.start();
  }));
  actionStopped.append(startBtn);

  const actionRunning = createNode(doc, "div", "ekdp-cg-action-row");
  actionRunning.hidden = true;
  const extendBtn = createNode(doc, "button", "ekdp-cg-btn ekdp-cg-btn--lg ekdp-cg-btn--grow", "延长 1 小时");
  extendBtn.type = "button";
  extendBtn.dataset.ekdpCgExtend = "true";
  disposers.push(listen(extendBtn, "click", () => {
    if (state.saving || !state.id) return;
    void controller.extendOneHour();
  }));
  const stopBtn = createNode(doc, "button", "ekdp-cg-btn ekdp-cg-btn--lg ekdp-cg-btn--danger-ghost", "停止保活");
  stopBtn.type = "button";
  stopBtn.dataset.ekdpCgStop = "true";
  disposers.push(listen(stopBtn, "click", () => {
    if (state.saving || !state.id) return;
    void controller.stop();
  }));
  actionRunning.append(extendBtn, stopBtn);

  const statusLine = createNode(doc, "p", "ekdp-cg-session-status");
  statusLine.setAttribute("role", "status");
  statusLine.hidden = true;

  const alertBox = createNode(doc, "div", "ekdp-cg-session-alert");
  alertBox.setAttribute("role", "status");
  alertBox.hidden = true;

  const errorBox = createNode(doc, "div", "ekdp-cg-session-error");
  const errorTextEl = createNode(doc, "p", "ekdp-cg-session-error-text");
  errorTextEl.setAttribute("role", "alert");
  const retryBtn = createNode(doc, "button", "ekdp-cg-btn ekdp-cg-btn--ghost", "重试读取");
  retryBtn.type = "button";
  disposers.push(listen(retryBtn, "click", () => void controller.load(true)));
  errorBox.append(errorTextEl, retryBtn);
  errorBox.hidden = true;

  wheelSection.append(wheelHeader, wheelFrame, presetRow, wheelHint, actionStopped, actionRunning, statusLine, alertBox, errorBox);
  card.append(headRow, wheelSection);

  function renderBadge(label, tone) {
    disposeKitList(badgeDisposers);
    badgeSlot.replaceChildren();
    if (kit?.createBadge) {
      const badge = kit.createBadge({ label, tone });
      badgeDisposers.push(badge);
      badgeSlot.append(badge);
      return;
    }
    badgeSlot.append(createNode(doc, "span", `ekdp-cg-badge ekdp-cg-badge--${tone}`, label));
  }

  let lastWheelHours = null;
  let wheelSynced = false;
  function render() {
    const view = state.view;
    const hours = clampLeaseHours(state.hoursDraft);
    const hasSession = Boolean(state.id);
    const isRunning = Boolean(view?.inFlight || (view?.leaseId && view.effectiveEnabled && view.state !== "stopped"));
    const isPinned = Boolean(view?.pinned);
    const stopAlert = friendlyStopAlert(view?.stoppedReason, view?.stoppedDetail);

    const sessionTitle = options.getSessionTitle?.(state.id)
      || state.pinnedItems?.find?.(item => item.sessionId === state.id)?.title
      || "";
    subtitleEl.textContent = !hasSession
      ? "请先打开一个对话，再在这里开启保活或标记常驻。"
      : (sessionTitle || "单次保活到期自动结束；标记常驻后聊完离开自动续保。");

    if (!hasSession) {
      renderBadge("未打开会话", "neutral");
    } else if (state.loading && !view) {
      renderBadge("读取中…", "neutral");
    } else if (isRunning) {
      renderBadge(`${isPinned ? "常驻保活中" : "单次保活中"} · ${hours} 小时`, "success");
    } else if (isPinned) {
      renderBadge(view?.globalEnabled ? "离开后自动续保" : "已标记（全局已停）", view?.globalEnabled ? "info" : "neutral");
    } else if (stopAlert) {
      renderBadge("保活已暂停", "warning");
    } else {
      renderBadge("未开启", "neutral");
    }

    pinBtn.hidden = !hasSession;
    pinBtn.classList.toggle("is-pinned", isPinned);
    pinBtn.setAttribute("aria-pressed", String(isPinned));
    pinBtn.textContent = isPinned ? "★ 已标记常驻" : "☆ 标记常驻";
    pinBtn.disabled = state.saving || !hasSession;

    wheelSection.hidden = !hasSession;
    wheelReadout.textContent = `${hours} 小时`;

    for (const [h, item] of wheelItems) {
      const selected = h === hours;
      item.classList.toggle("is-selected", selected);
      item.setAttribute("aria-selected", String(selected));
      item.disabled = state.saving;
    }
    if (lastWheelHours !== hours || !wheelSynced) {
      lastWheelHours = hours;
      if (wheelCol.isConnected) {
        wheelSynced = true;
        scrollWheelToIndex(HOUR_OPTIONS.indexOf(hours), false);
      } else {
        const raf = doc.defaultView?.requestAnimationFrame ?? globalThis.requestAnimationFrame;
        if (typeof raf === "function") {
          raf(() => {
            if (wheelCol.isConnected) {
              wheelSynced = true;
              scrollWheelToIndex(HOUR_OPTIONS.indexOf(clampLeaseHours(state.hoursDraft)), false);
            }
          });
        }
      }
    }

    for (const [h, btn] of presetBtns) {
      const active = h === hours;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-pressed", String(active));
      btn.disabled = state.saving;
    }

    const untilShort = isRunning && view?.untilAt ? formatShortTime(view.untilAt) : "";
    wheelHint.textContent = untilShort
      ? `约每 25 分钟静默续一次 · 本轮最多保活至 ${untilShort}`
      : `约每 25 分钟静默续一次 · 最多保活至 ${formatEndClock(hours * 60)}`;

    actionStopped.hidden = isRunning;
    actionRunning.hidden = !isRunning;
    startBtn.disabled = state.saving || !hasSession;
    startBtn.textContent = state.saving
      ? "保存中…"
      : (isPinned ? `开始常驻保活（每次 ${hours} 小时）` : `单次保活 ${hours} 小时`);
    extendBtn.disabled = state.saving || !hasSession || hours >= MAX_LEASE_HOURS;
    extendBtn.textContent = hours >= MAX_LEASE_HOURS ? "已达最长 8 小时" : "延长 1 小时";
    stopBtn.disabled = state.saving || !hasSession;

    statusLine.textContent = state.loading && !view ? "正在读取当前会话保活状态…" : state.message;
    statusLine.hidden = !statusLine.textContent;

    alertBox.textContent = stopAlert;
    alertBox.hidden = !stopAlert;

    errorTextEl.textContent = state.error;
    retryBtn.hidden = !state.readFailed;
    errorBox.hidden = !state.error;
  }

  const unsubscribe = controller.subscribe(render);
  disposers.push(unsubscribe);
  render();

  return {
    node: card,
    render,
    focusPrimary() {
      if (!actionStopped.hidden) startBtn.focus?.();
      else if (!actionRunning.hidden) extendBtn.focus?.();
      else pinBtn.focus?.();
    },
    dispose() {
      disposeKitList(badgeDisposers);
      disposeKitList(disposers);
      card.remove();
    },
  };
}
