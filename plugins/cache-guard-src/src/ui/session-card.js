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

function getViewHours(view) {
  if (!view || typeof view !== "object") return null;
  if (view.pinned && Number(view.pinnedDurationMinutes) > 0) {
    return clampLeaseHours(Math.round(Number(view.pinnedDurationMinutes) / 60));
  }
  if (view.untilAt) {
    const ms = new Date(view.untilAt).getTime() - Date.now();
    if (Number.isFinite(ms) && ms > 0) {
      return clampLeaseHours(Math.round(ms / 3_600_000));
    }
  }
  if (Number(view.durationMinutes) > 0) {
    return clampLeaseHours(Math.round(Number(view.durationMinutes) / 60));
  }
  return null;
}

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
        if (state.saving) return;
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
  disposers.push(listen(retryBtn, "click", () => {
    if (state.saving || state.loading || !state.id) return;
    void controller.load(true);
  }));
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
    const hasView = Boolean(
      hasSession
      && view
      && typeof view === "object"
      && view.sessionId === state.id
      && typeof view.effectiveEnabled === "boolean",
    );
    const isUnconfirmed = Boolean(state.saveUnconfirmed);
    const isReadFailed = Boolean(state.readFailed);
    const hasReliableView = hasSession && hasView && !isReadFailed && !isUnconfirmed;
    const canMutate = hasReliableView && !state.saving && !state.loading;
    const isRunning = hasReliableView && Boolean(view.inFlight || (view.leaseId && view.effectiveEnabled && view.state !== "stopped"));
    const isPinned = hasReliableView && Boolean(view.pinned);
    const stopAlert = hasReliableView ? friendlyStopAlert(view.stoppedReason, view.stoppedDetail) : "";
    const activeHours = isRunning ? getViewHours(view) : null;
    const atMaxHours = (activeHours !== null ? activeHours : hours) >= MAX_LEASE_HOURS;

    const sessionTitle = options.getSessionTitle?.(state.id)
      || state.pinnedItems?.find?.(item => item.sessionId === state.id)?.title
      || "";
    subtitleEl.textContent = !hasSession
      ? "请先打开一个对话，再在这里开启保活或标记常驻。"
      : (sessionTitle || "单次保活到期自动结束；标记常驻后聊完离开自动续保。");

    if (!hasSession) {
      renderBadge("未打开会话", "neutral");
    } else if (state.saving) {
      renderBadge("保存中…", "neutral");
    } else if (state.loading && !hasView) {
      renderBadge("读取中…", "neutral");
    } else if (state.loading) {
      renderBadge("刷新中…", "neutral");
    } else if (isUnconfirmed) {
      renderBadge("状态待确认", "warning");
    } else if (isReadFailed) {
      renderBadge("读取失败", "warning");
    } else if (!hasView) {
      renderBadge("状态未知", "warning");
    } else if (isRunning) {
      const modeLabel = isPinned ? "常驻保活中" : "单次保活中";
      renderBadge(activeHours !== null ? `${modeLabel} · ${activeHours} 小时` : modeLabel, "success");
    } else if (isPinned) {
      renderBadge(view.globalEnabled ? "离开后自动续保" : "已标记（全局已停）", view.globalEnabled ? "info" : "neutral");
    } else if (stopAlert) {
      renderBadge("保活已暂停", "warning");
    } else {
      renderBadge("未开启", "neutral");
    }

    pinBtn.hidden = !hasSession;
    pinBtn.classList.toggle("is-pinned", isPinned);
    pinBtn.setAttribute("aria-pressed", hasReliableView ? String(isPinned) : "mixed");
    pinBtn.textContent = !hasReliableView
      ? (state.loading ? "常驻状态读取中" : "常驻状态未知")
      : (isPinned ? "★ 已标记常驻" : "☆ 标记常驻");
    pinBtn.disabled = !canMutate;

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

    const untilShort = isRunning && view.untilAt ? formatShortTime(view.untilAt) : "";
    if (state.loading && !hasView) {
      wheelHint.textContent = "正在读取状态，确认后可操作";
    } else if (state.loading) {
      wheelHint.textContent = "正在刷新状态";
    } else if (isUnconfirmed) {
      wheelHint.textContent = "上次结果未确认，不会自动重试，请刷新核对";
    } else if (isReadFailed) {
      wheelHint.textContent = "读取失败，请重试后再操作";
    } else if (!hasView) {
      wheelHint.textContent = "状态未知，请刷新核对";
    } else {
      wheelHint.textContent = untilShort
        ? `约每 25 分钟静默续一次 · 本轮最多保活至 ${untilShort}`
        : `约每 25 分钟静默续一次 · 最多保活至 ${formatEndClock(hours * 60)}`;
    }

    actionStopped.hidden = isRunning;
    actionRunning.hidden = !isRunning;
    startBtn.disabled = !canMutate;
    startBtn.textContent = state.saving
      ? "保存中…"
      : (state.loading
        ? "读取中…"
        : (!hasReliableView
          ? "等待状态确认"
          : (isPinned ? `开始常驻保活（每次 ${hours} 小时）` : `单次保活 ${hours} 小时`)));
    extendBtn.disabled = !canMutate || atMaxHours;
    extendBtn.textContent = atMaxHours ? "已达最长 8 小时" : "延长 1 小时";
    stopBtn.disabled = !canMutate;

    statusLine.textContent = state.loading && !hasView
      ? "正在读取状态"
      : (state.loading
        ? "正在刷新状态"
        : (hasReliableView ? state.message : ""));
    statusLine.hidden = !statusLine.textContent;

    alertBox.textContent = stopAlert;
    alertBox.hidden = !stopAlert;

    const needsRefresh = hasSession && (isReadFailed || isUnconfirmed || (!state.loading && !hasView));
    const fallbackUnknownText = needsRefresh && !state.error
      ? (isUnconfirmed
        ? "上次提交未确认，请刷新核对"
        : "状态暂不可用，请刷新核对")
      : "";
    const showRefresh = needsRefresh || (hasSession && Boolean(state.error));
    errorTextEl.textContent = state.error || fallbackUnknownText;
    retryBtn.textContent = isReadFailed && !isUnconfirmed ? "重试读取" : "刷新状态";
    retryBtn.hidden = !showRefresh;
    retryBtn.disabled = state.saving || state.loading || !hasSession;
    errorBox.hidden = !errorTextEl.textContent && !showRefresh;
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
