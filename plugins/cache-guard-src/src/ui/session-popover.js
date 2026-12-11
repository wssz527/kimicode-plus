import { anchorSourceLabel, formatShortTime, leaseSourceLabel, mapKeepAliveToneToBadgeTone, stopReasonLabel, tokenLabel, walletStatusLabel } from "../model/formatters.js";
import { COMPACTION_HINT_THRESHOLD, DEFAULT_LEASE_DURATION_MINUTES, LEASE_DURATION_OPTIONS, parseIntInRange } from "../model/policy.js";
import { acquireStyles, bindTheme, createNode, disposeKitList, listen } from "./dom.js";

function positionPopover(menuEl, anchorEl, win) {
  const winW = win.innerWidth || 1024;
  const winH = win.innerHeight || 768;
  const menuW = Math.min(296, Math.max(220, winW - 24));
  const measuredH = menuEl.getBoundingClientRect().height || menuEl.offsetHeight || 0;
  const menuH = measuredH > 0 ? measuredH : 310;

  if (anchorEl && anchorEl.isConnected) {
    const rect = anchorEl.getBoundingClientRect();
    if (rect.width > 0 || rect.height > 0) {
      let left = rect.right - menuW;
      if (left < 12) left = Math.min(rect.left, Math.max(12, winW - menuW - 12));
      if (left + menuW > winW - 12) left = Math.max(12, winW - menuW - 12);

      let top = rect.top - menuH - 8;
      if (top < 12 && rect.bottom + 8 + menuH <= winH - 12) {
        top = rect.bottom + 8;
      }
      if (top < 12) top = 12;
      if (top + menuH > winH - 12) top = Math.max(12, winH - menuH - 12);

      menuEl.style.left = `${Math.round(left)}px`;
      menuEl.style.top = `${Math.round(top)}px`;
      return;
    }
  }

  const left = Math.max(12, Math.round((winW - menuW) / 2));
  const top = Math.max(12, Math.round((winH - menuH) / 2));
  menuEl.style.left = `${left}px`;
  menuEl.style.top = `${top}px`;
}

export function mountSessionPopover(ctx, container, state, actions) {
  const doc = container.ownerDocument || document;
  const win = doc.defaultView ?? globalThis;
  const kit = ctx.ui?.kit;
  const disposers = [];
  const detailDisposers = [];
  const menu = createNode(doc, "div", "ekdp-cg-popover ekdp-p-col");
  menu.setAttribute("role", "dialog");
  menu.setAttribute("aria-label", "当前会话缓存保活设置");
  menu.tabIndex = -1;
  disposers.push(acquireStyles(container), bindTheme(ctx, menu));

  function button(label, className, onClick) {
    const node = createNode(doc, "button", className, label);
    node.type = "button";
    if (onClick) disposers.push(listen(node, "click", onClick));
    return node;
  }

  const header = createNode(doc, "div", "ekdp-cg-pop-head ekdp-p-row ekdp-p-between");
  const title = createNode(doc, "div", "ekdp-cg-pop-head-left");
  const badgeSlot = doc.createElement("span");
  title.append(createNode(doc, "strong", "ekdp-cg-pop-title", "缓存保活"), badgeSlot);
  const close = button("×", "ekdp-cg-pop-close", () => actions.close(true));
  close.setAttribute("aria-label", "关闭弹窗");
  header.append(title, close);
  const intro = createNode(doc, "p", "ekdp-cg-pop-note ekdp-cg-pop-intro");
  const status = createNode(doc, "p", "ekdp-cg-pop-note ekdp-cg-pop-intro");
  status.setAttribute("role", "status");

  const options = createNode(doc, "div", "ekdp-cg-pop-options ekdp-p-col");
  options.setAttribute("role", "group");
  options.setAttribute("aria-label", "会话保活策略");
  const choices = {};
  for (const [mode, label] of [["default", "跟随全局"], ["off", "关闭此会话"], ["count", "指定次数"]]) {
    const node = button(undefined, "ekdp-cg-pop-item ekdp-p-row ekdp-p-between", () => {
      if (state.saving) return;
      if (mode !== "count") {
        actions.applyMode(mode);
        return;
      }
      if (!state.customizing) {
        state.countDraft = String(state.view.mode === "count" ? state.view.targetCount : state.view.globalCount || 2);
        state.durationDraft = String(DEFAULT_LEASE_DURATION_MINUTES);
        state.allowWalletDraft = false;
      }
      state.customizing = !state.customizing;
      state.error = "";
      state.message = "";
      render();
      if (state.customizing) count.focus?.();
    });
    const detail = doc.createElement("small");
    node.append(createNode(doc, "span", "", label), detail);
    options.append(node);
    choices[mode] = { node, detail };
  }

  const form = createNode(doc, "form", "ekdp-cg-pop-form ekdp-p-col");
  form.noValidate = true;
  const countRow = createNode(doc, "div", "ekdp-cg-pop-form-row ekdp-p-row");
  const label = createNode(doc, "label", "", "保活次数");
  const count = kit?.createInput?.({ type: "number", min: 1, max: 20, step: 1, ariaLabel: "保活次数" }) ?? createNode(doc, "input", "ekdp-kit-input");
  count.type = "number";
  count.min = "1";
  count.max = "20";
  count.step = "1";
  count.setAttribute("inputmode", "numeric");
  count.setAttribute("aria-label", "保活次数");
  const save = button("保存", "ekdp-kit-btn ekdp-kit-btn--primary ekdp-kit-btn--sm");
  save.type = "submit";
  label.append(count);
  countRow.append(label, save);

  const durationRow = createNode(doc, "div", "ekdp-cg-pop-form-row ekdp-p-row");
  const durationLabel = createNode(doc, "label", "", "租约时长");
  const durationOptions = LEASE_DURATION_OPTIONS.map(mins => ({
    value: String(mins),
    label: mins >= 60 && mins % 60 === 0 ? `${mins / 60} 小时（${mins} 分钟）` : `${mins} 分钟`,
  }));
  const duration = createNode(doc, "select", "ekdp-kit-select");
  duration.setAttribute("aria-label", "保活时长");
  for (const opt of durationOptions) {
    const o = doc.createElement("option");
    o.value = opt.value;
    o.textContent = opt.label;
    duration.append(o);
  }
  durationLabel.append(duration);
  durationRow.append(durationLabel);

  const walletRow = createNode(doc, "div", "ekdp-cg-pop-form-row ekdp-p-row ekdp-p-between");
  const walletLabel = createNode(doc, "span", "ekdp-cg-pop-wallet-label", "允许动用额外钱包额度");
  const walletSwitch = button("未授权", "ekdp-kit-btn ekdp-kit-btn--ghost ekdp-kit-btn--sm", () => {
    if (state.saving) return;
    state.allowWalletDraft = !state.allowWalletDraft;
    render();
  });
  walletSwitch.setAttribute("role", "switch");
  walletSwitch.setAttribute("aria-label", "允许动用额外钱包额度");
  walletSwitch.setAttribute("aria-checked", "false");
  walletRow.append(walletLabel, walletSwitch);

  form.append(countRow, durationRow, walletRow);
  options.append(form);
  disposers.push(
    count,
    duration,
    listen(count, "input", () => { state.countDraft = count.value; }),
    listen(duration, "change", () => { state.durationDraft = duration.value; }),
    listen(form, "submit", event => {
      event.preventDefault();
      if (state.saving || !state.customizing) return;
      const parsed = parseIntInRange(state.countDraft, 1, 20);
      if (parsed === null) {
        state.error = "保活次数须为 1–20 次";
        render();
        count.focus?.();
        return;
      }
      const parsedDuration = parseIntInRange(state.durationDraft, 1, 1440) ?? DEFAULT_LEASE_DURATION_MINUTES;
      actions.applyMode("count", {
        targetCount: parsed,
        durationMinutes: parsedDuration,
        allowWallet: Boolean(state.allowWalletDraft),
      });
    }),
  );

  const compactionBox = createNode(doc, "div", "ekdp-cg-pop-compaction ekdp-p-col");
  const compactionHint = createNode(
    doc,
    "p",
    "ekdp-cg-pop-note",
    "重上下文长离或切号前，可先手动压缩以降低冷启动与后续读缓存消耗",
  );
  const compactionMeta = createNode(doc, "p", "ekdp-cg-pop-note");
  const compactBtn = button("手动压缩上下文", "ekdp-kit-btn ekdp-kit-btn--secondary ekdp-kit-btn--sm", () => {
    if (state.compacting || state.saving || state.view?.inFlight) return;
    actions.compact?.();
  });
  compactionBox.append(compactionHint, compactionMeta, compactBtn);
  compactionBox.hidden = true;

  const footer = createNode(doc, "div", "ekdp-cg-pop-footer ekdp-p-col");
  const alert = createNode(doc, "div", "ekdp-cg-pop-error");
  const error = createNode(doc, "p", "ekdp-cg-pop-note");
  error.setAttribute("role", "alert");
  const retry = button("重试读取", "ekdp-kit-btn ekdp-kit-btn--ghost ekdp-kit-btn--sm", actions.retry);
  alert.append(error, retry);
  menu.append(header, intro, status, options, compactionBox, footer, alert);
  container.append(menu);

  function reposition() {
    if (menu.isConnected) positionPopover(menu, state.anchor, win);
  }

  function renderDetails(view) {
    disposeKitList(detailDisposers);
    badgeSlot.replaceChildren();
    footer.replaceChildren();
    footer.hidden = !view;
    if (!view) return;
    const badge = kit?.createBadge?.({ label: view.statusLabel || "未启用", tone: mapKeepAliveToneToBadgeTone(view.statusTone) })
      ?? createNode(doc, "span", "ekdp-kit-badge", view.statusLabel || "未启用");
    detailDisposers.push(badge);
    badgeSlot.append(badge);

    const stopText = stopReasonLabel(view.stoppedReason);
    if (view.stoppedReason === "quota_low") {
      footer.append(createNode(doc, "p", "ekdp-cg-pop-note", `暂无可用于保活的额度。${view.stoppedDetail || stopText || "额度恢复后会重新检查。"}`));
    } else if (view.stoppedReason || view.stoppedDetail) {
      const text = view.stoppedDetail && stopText && !view.stoppedDetail.includes(stopText)
        ? `${stopText} · ${view.stoppedDetail}`
        : (view.stoppedDetail || stopText);
      footer.append(createNode(doc, "p", `ekdp-cg-pop-note${view.anomaly ? " is-anomaly" : ""}`, text));
    }
    if (!view.globalEnabled && view.mode === "default" && !view.stoppedReason) {
      footer.append(createNode(doc, "p", "ekdp-cg-pop-note", "当前跟随全局（全局自动保活已关闭）；可直接选择「指定次数」独立开启本会话保活租约，不依赖全局开关。"));
    }

    const hasMetrics = Boolean(
      view.effectiveEnabled || view.leaseId || view.untilAt || view.anchorSource
      || view.walletStatus || view.stoppedReason
      || (view.lastCoverage !== null && view.lastCoverage !== undefined)
      || (view.lastOutputTokens !== null && view.lastOutputTokens !== undefined),
    );
    if (hasMetrics) {
      const metrics = createNode(doc, "dl", "ekdp-cg-pop-metrics");
      const addMetric = (labelText, value) => {
        const row = createNode(doc, "div", "ekdp-cg-pop-meta-row ekdp-p-between");
        row.append(createNode(doc, "dt", "", labelText), createNode(doc, "dd", "", value));
        metrics.append(row);
      };
      if (view.leaseId) addMetric("租约 ID", view.leaseId);
      if (view.leaseSource) addMetric("租约来源", leaseSourceLabel(view.leaseSource));
      if (view.untilAt) addMetric("租约截止", formatShortTime(view.untilAt) || view.untilAt);
      if (view.effectiveEnabled) {
        const remaining = view.remainingCount ?? Math.max(0, (view.effectiveLimit ?? 0) - (view.usedCount ?? 0));
        addMetric("剩余次数", `${remaining} / ${view.effectiveLimit ?? 0} 次`);
        const interval = view.policy?.intervalMinutes;
        const nextCheck = formatShortTime(view.nextAt);
        if (view.inFlight) addMetric("下次检查", "正在核对本次请求");
        else if (nextCheck) addMetric("下次检查", nextCheck);
        else if (view.state !== "stopped" && interval > 0) addMetric("下次检查", `空闲后检查 · 保活间隔 ${interval} 分钟`);
        else if (view.stoppedReason === "quota_low") addMetric("下次检查", "等待额度恢复");
      }
      if (view.anchorSource) addMetric("时间锚点", anchorSourceLabel(view.anchorSource));
      if (view.walletStatus) addMetric("钱包状态", walletStatusLabel(view.walletStatus, view.allowWallet));
      if (view.lastCoverage !== null && view.lastCoverage !== undefined && Number.isFinite(Number(view.lastCoverage))) {
        addMetric("最近探针覆盖率", `${(Number(view.lastCoverage) * 100).toFixed(1)}%`);
      }
      if (view.lastOutputTokens !== null && view.lastOutputTokens !== undefined && Number.isFinite(Number(view.lastOutputTokens))) {
        addMetric("最近探针输出", `${tokenLabel(view.lastOutputTokens)} Token`);
      }
      addMetric("每次估算", view.estimatedTokens > 0 ? `${tokenLabel(view.estimatedTokens)} Token` : "暂无用量记录");
      if (Number(view.contextTokens) > 0 || Number(view.contextLimit) > 0) {
        addMetric("上下文 / 模型上限", `${tokenLabel(view.contextTokens)} / ${tokenLabel(view.contextLimit ?? view.budgetTokens)} Token`);
      } else {
        addMetric("本轮观测 / 上限", `${tokenLabel(view.spentTokens)} / ${tokenLabel(view.budgetTokens)} Token`);
      }
      footer.append(metrics);
    }
    const latest = view.lastResultLabel || view.lastResult;
    const details = [latest, formatShortTime(view.lastKeepAliveAt), view.lastNote].filter(Boolean);
    if (details.length) footer.append(createNode(doc, "p", "ekdp-cg-pop-note", `最新回执 · ${details.join(" · ")}`));
    footer.hidden = footer.childNodes.length === 0;
  }

  let renderedView;
  function render() {
    const view = state.view;
    intro.textContent = state.id
      ? "可为当前会话单独开启有时限、有限次的只追加保活租约，无需先开启全局自动保活。短请求会消耗额度。"
      : "请先打开会话，再为它设置缓存保活。";
    status.textContent = state.loading ? "正在读取会话保活状态…" : state.message;
    status.hidden = !status.textContent;
    options.hidden = !view;
    for (const [mode, { node, detail }] of Object.entries(choices)) {
      node.setAttribute("aria-pressed", String(view?.mode === mode));
      node.disabled = state.saving;
      if (mode === "default") detail.textContent = view?.globalEnabled ? `${view.globalCount} 次` : "全局已关闭";
      if (mode === "count") detail.textContent = view?.mode === "count" ? `${view.targetCount} 次 · 独立` : "独立租约";
    }
    choices.count.node.setAttribute("aria-expanded", String(state.customizing));
    form.hidden = !state.customizing;
    if (count.value !== state.countDraft) count.value = state.countDraft;
    count.readOnly = state.saving;
    if (duration.value !== state.durationDraft) duration.value = state.durationDraft;
    duration.disabled = state.saving;
    walletRow.hidden = view?.walletStatus === "not_applicable";
    walletSwitch.setAttribute("aria-checked", String(Boolean(state.allowWalletDraft)));
    walletSwitch.textContent = state.allowWalletDraft ? "已授权本租约" : "未授权";
    walletSwitch.disabled = state.saving;
    save.disabled = state.saving;
    save.textContent = state.saving ? "保存中…" : "保存";
    const threshold = Number(view?.compactionHintThreshold) > 0 ? Number(view.compactionHintThreshold) : COMPACTION_HINT_THRESHOLD;
    const showCompaction = Boolean(view && (view.suggestManualCompaction || (Number.isFinite(Number(view.contextTokens)) && Number(view.contextTokens) >= threshold)));
    compactionBox.hidden = !showCompaction;
    if (showCompaction) {
      const ctxText = Number(view.contextTokens) > 0 ? `当前上下文约 ${tokenLabel(view.contextTokens)} Token` : "当前上下文已达重上下文提示线";
      compactionMeta.textContent = view.contextLimit ? `${ctxText}（模型上限 ${tokenLabel(view.contextLimit)}）` : ctxText;
      compactBtn.disabled = Boolean(state.compacting || state.saving || view?.inFlight);
      compactBtn.textContent = state.compacting ? "压缩中…" : "手动压缩上下文";
    }
    error.textContent = state.error;
    retry.hidden = !state.readFailed;
    alert.hidden = !state.error;
    if (renderedView !== view) {
      renderedView = view;
      renderDetails(view);
    }
    reposition();
  }

  disposers.push(listen(win, "keydown", event => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    actions.close(true);
  }), listen(win, "resize", reposition), listen(doc, "pointerdown", event => {
    const path = event.composedPath?.() ?? [];
    if ([menu, state.anchor].some(node => node && (path.includes(node) || node.contains(event.target)))) return;
    actions.close(false);
  }, true));
  const Observer = win.ResizeObserver ?? globalThis.ResizeObserver;
  if (Observer) {
    const observer = new Observer(reposition);
    observer.observe(menu);
    disposers.push(() => observer.disconnect());
  }

  footer.hidden = true;
  return { render, focus: () => menu.focus?.(), dispose() {
    disposeKitList(detailDisposers);
    disposeKitList(disposers);
    menu.remove();
  } };
}
