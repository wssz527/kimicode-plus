import { CACHE_NOT_REPORTED, HISTORY_RANGES, KIND_LABEL, RECEIPT_STATE, RECOVERY_STATUS,
  errorText, formatShortTime, hitRateLabel, idleLabel, receiptUsage, speedLabel, stopReasonLabel, tokenLabel, visiblePercent } from "../model/formatters.js";
import { parseIntInRange, parseRecoveryEntryTarget } from "../model/policy.js";
import { acquireStyles, bindTheme, createNode, disposeKitList, listen } from "./dom.js";

export function createDashboardView(ctx, element, state, actions) {
  const doc = element.ownerDocument || document;
  const kit = ctx.ui?.kit;
  const root = createNode(doc, "div", "ekdp-cg-root ekdp-p-root");
  const stopTheme = bindTheme(ctx, root);
  element.replaceChildren(root);

  const sectionDisposers = {
    header: [],
    banners: [],
    overview: [],
    history: [],
    historyStatus: [],
    retention: [],
    sessions: [],
    recovery: [],
    receipts: [],
    receiptsStatus: [],
  };

  const permanentDisposers = [acquireStyles(element), stopTheme];

  const headerSlot = doc.createElement("div");
  const bannersSlot = doc.createElement("div");
  const overviewSlot = doc.createElement("div");
  const historySlot = doc.createElement("div");
  const retentionSlot = doc.createElement("div");
  const sessionsSlot = doc.createElement("div");
  const policySlot = doc.createElement("div");
  const recoverySlot = doc.createElement("div");
  const receiptsSlot = doc.createElement("div");
  const toastEl = createNode(doc, "p", "ekdp-cg-status-toast");
  toastEl.setAttribute("role", "status");
  toastEl.hidden = true;

  root.append(
    headerSlot,
    bannersSlot,
    overviewSlot,
    historySlot,
    policySlot,
    recoverySlot,
    retentionSlot,
    sessionsSlot,
    receiptsSlot,
    toastEl,
  );

  function renderNotice() {
    toastEl.textContent = state.notice;
    toastEl.hidden = !state.notice;
  }
  function makeBadge(label, tone = "neutral") {
    if (kit?.createBadge) {
      return kit.createBadge({ label, tone });
    }
    const span = doc.createElement("span");
    span.className = `ekdp-kit-badge ekdp-kit-badge--${tone}`;
    span.textContent = label;
    return span;
  }

  function makeButton(options) {
    if (kit?.createButton) {
      return kit.createButton(options);
    }
    const btn = doc.createElement("button");
    btn.type = options.type || "button";
    btn.className = `ekdp-kit-btn ekdp-kit-btn--${options.variant || "secondary"} ekdp-kit-btn--${options.size || "md"}`;
    btn.textContent = options.label;
    btn.disabled = Boolean(options.disabled || options.loading);
    if (options.ariaLabel) btn.setAttribute("aria-label", options.ariaLabel);
    if (options.onClick) btn.dispose = listen(btn, "click", event => {
      if (!btn.disabled) options.onClick(event);
    });
    return btn;
  }

  function makeEmpty(title, description) {
    if (kit?.createEmptyState) {
      return kit.createEmptyState({ title, description });
    }
    const box = createNode(doc, "div", "ekdp-cg-empty-box", description ? `${title}：${description}` : title);
    return box;
  }

  function createNumberControl({ label, range: [min, max], unit, disposers, onCommit }) {
    const wrap = createNode(doc, "div", "ekdp-cg-num-wrap ekdp-p-col");
    const group = createNode(doc, "div", "ekdp-cg-num-group");
    const issue = createNode(doc, "span", "ekdp-cg-field-issue");
    issue.setAttribute("role", "status");
    issue.hidden = true;
    const input = kit?.createInput?.({ type: "number", min, max, step: 1, ariaLabel: label })
      ?? createNode(doc, "input", "ekdp-kit-input");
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

    disposers.push(input, listen(input, "input", validate), listen(input, "focus", () => {
      if (focused) return;
      focused = true;
      actions.beginEdit();
    }), listen(input, "blur", () => {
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
    }), listen(input, "keydown", event => {
      if (event.isComposing || (event.key !== "Enter" && event.key !== "Escape")) return;
      event.preventDefault();
      if (event.key === "Escape" && !pending) input.value = String(value);
      input.blur();
    }));
    group.append(input, createNode(doc, "span", "ekdp-cg-unit", unit));
    wrap.append(group, issue);
    return { node: wrap, update };
  }

  function renderHeader() {
    disposeKitList(sectionDisposers.header);
    headerSlot.replaceChildren();

    const head = createNode(doc, "div", "ekdp-cg-header ekdp-p-wrap ekdp-p-between");

    const copy = createNode(doc, "div", "ekdp-cg-header-copy ekdp-p-col");
    const title = createNode(doc, "h2", "ekdp-cg-title", "缓存保活与续跑");
    const sub = createNode(doc, "p", "ekdp-cg-subtitle", "空闲时保留可复用的对话内容，下次接着问。打开输入框旁的「缓存保活」，可以查看或设置当前会话的保活次数和预计用量。");
    copy.append(title, sub);

    const headerActions = createNode(doc, "div", "ekdp-cg-header-actions");
    const refreshBtn = makeButton({
      label: state.refreshing ? "刷新中…" : "刷新数据",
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

    const stack = createNode(doc, "div", "ekdp-cg-banner-stack ekdp-p-col");

    const issues = Object.entries(state.readings)
      .filter(([key, reading]) => reading.status === "error" && key !== "history" && key !== "receipts")
      .map(([, reading]) => reading.error);
    if (state.error || issues.length) {
      const box = createNode(doc, "div", "ekdp-cg-banner ekdp-cg-banner--error");
      box.setAttribute("role", "alert");
      const copy = createNode(doc, "div", "ekdp-cg-banner-copy ekdp-p-col");
      const strong = doc.createElement("strong");
      strong.textContent = "部分数据或策略操作暂不可用";
      const text = doc.createElement("span");
      text.textContent = [state.error, ...issues].filter(Boolean).join(" · ");
      copy.append(strong, text);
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
      const copy = createNode(doc, "div", "ekdp-cg-banner-copy ekdp-p-col");
      const strong = doc.createElement("strong");
      strong.textContent = "缓存保活状态提醒";
      const text = doc.createElement("span");
      text.textContent = state.keepAliveAlert;
      copy.append(strong, text);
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

    if (stack.childNodes.length > 0) {
      bannersSlot.append(stack);
    }
  }

  function dashboardSection(title, description) {
    const section = createNode(doc, "section", "ekdp-cg-section ekdp-p-col");
    const head = createNode(doc, "div", "ekdp-cg-section-head ekdp-p-row ekdp-p-wrap ekdp-p-between");
    const meta = createNode(doc, "div", "ekdp-cg-section-meta ekdp-p-col");
    const titleNode = createNode(doc, "h3", "ekdp-cg-section-title", title);
    const hint = createNode(doc, "p", "ekdp-cg-section-hint", description);
    meta.append(titleNode, hint);
    const card = createNode(doc, "div", "ekdp-cg-card ekdp-p-col ekdp-p-card");
    head.append(meta);
    section.append(head, card);
    return { section, head, card };
  }

  function policyRow(label, description, control, secondary = false) {
    const row = doc.createElement("div");
    row.className = `ekdp-cg-row ekdp-p-row ekdp-p-between${secondary ? " is-sub" : ""}`;
    const copy = createNode(doc, "div", "ekdp-cg-row-label ekdp-p-col");
    const title = doc.createElement("strong");
    title.textContent = label;
    const hint = doc.createElement("small");
    hint.textContent = description;
    copy.append(title, hint);
    row.append(copy, control);
    return row;
  }

  function policyToggle({ key, label, message, disposers }) {
    const onChange = enabled => void actions.enqueuePolicyPatch({ [key]: { enabled } }, `${message}已${enabled ? "开启" : "关闭"}。`, key, enabled);
    const kitSwitch = kit?.createSwitch?.({ ariaLabel: label, onChange });
    if (kitSwitch?.setChecked && kitSwitch.button) {
      disposers.push(kitSwitch);
      return { node: kitSwitch, update(checked, disabled) {
        kitSwitch.setChecked(checked);
        kitSwitch.button.disabled = disabled;
      } };
    }
    if (kitSwitch?.dispose) disposers.push(kitSwitch);
    const node = makeButton({ label: "", ariaLabel: label, onClick: () => onChange(node.getAttribute("aria-checked") !== "true") });
    const text = node.querySelector(".ekdp-kit-btn-label") ?? node;
    node.setAttribute("role", "switch");
    disposers.push(node);
    return { node, update(checked, disabled) {
      node.setAttribute("aria-checked", String(checked));
      text.textContent = checked ? "已开启" : "已关闭";
      node.disabled = disabled;
    } };
  }

  function renderOverviewSection() {
    disposeKitList(sectionDisposers.overview);
    overviewSlot.replaceChildren();

    const { section, card } = dashboardSection(
      "缓存效率总览",
      "数据来自本机会话记录，只读展示，不改动官方会话文件。",
    );


    if ((!state.readings.summary || state.readings.summary.status === "loading") && !state.summary) {
      const loadingNode = kit?.createLoadingState
        ? kit.createLoadingState({ label: "正在读取缓存效率与策略数据…" })
        : (() => {
            const p = createNode(doc, "p", "ekdp-cg-note", "正在读取缓存效率与策略数据…");
            return p;
          })();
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
      const kpi = createNode(doc, "div", "ekdp-cg-kpi ekdp-p-col");
      const lbl = createNode(doc, "span", "ekdp-cg-kpi-label", label);
      const val = createNode(doc, "strong", "ekdp-cg-kpi-value ekdp-p-row");
      if (typeof valueNodeOrText === "string") {
        val.textContent = valueNodeOrText;
      } else {
        val.append(valueNodeOrText);
      }
      const note = createNode(doc, "small", "ekdp-cg-kpi-note", noteText);
      kpi.append(lbl, val, note);
      kpis.append(kpi);
    }

    const todayNote = todayTotals?.reported === CACHE_NOT_REPORTED
      ? "供应商未上报缓存字段"
      : `复用缓存 ${tokenLabel(todayTotals?.inputCacheRead ?? 0)} · 新存 ${tokenLabel(todayTotals?.inputCacheCreation ?? 0)} · 重算 ${tokenLabel(todayTotals?.inputOther ?? 0)}`;
    addKpi("今日缓存命中率", hitRateLabel(todayTotals), todayNote);

    const hourNote = hourTotals?.reported === CACHE_NOT_REPORTED
      ? "供应商未上报缓存字段"
      : `复用 ${tokenLabel(hourTotals?.inputCacheRead ?? 0)} · ${hourTotals?.steps ?? 0} 步`;
    addKpi("近 1 小时命中率", hitRateLabel(hourTotals), hourNote);

    addKpi("平均生成速度", speedLabel(summary?.speed), "按服务端解码时长计算");

    const quotaState = summary?.quota?.state;
    const quotaTone = quotaState === "AVAILABLE" ? "success" : quotaState === "EXHAUSTED" ? "danger" : "neutral";
    const quotaLabel = quotaState === "AVAILABLE" ? "可用" : quotaState === "EXHAUSTED" ? "已用尽" : "未知";
    const quotaBadge = makeBadge(quotaLabel, quotaTone);
    if (quotaBadge.dispose) sectionDisposers.overview.push(quotaBadge);
    addKpi("当前额度", quotaBadge, summary?.quota?.note || summary?.quota?.source || "官方未返回额度");

    card.append(kpis);

    if (summary?.reportingNote) {
      const note = createNode(doc, "p", "ekdp-cg-note", summary.reportingNote);
      card.append(note);
    }

    const allModels = Array.isArray(summary?.models) ? summary.models : [];
    const models = state.showAllModels ? allModels : allModels.slice(0, 6);
    if (models.length > 0) {
      const list = createNode(doc, "div", "ekdp-cg-models ekdp-p-col");
      for (const model of models) {
        const row = createNode(doc, "div", "ekdp-cg-model-row");

        const name = createNode(doc, "span", "ekdp-cg-model-name");
        name.title = model.model || "";
        name.textContent = !model.model || model.model === "UNKNOWN" ? "未关联模型" : model.model;

        const meter = createNode(doc, "span", "ekdp-cg-meter");
        meter.setAttribute("aria-hidden", "true");
        const fill = createNode(doc, "span", "ekdp-cg-meter-fill");
        const pct = model.reported === CACHE_NOT_REPORTED ? 0 : visiblePercent(model.hitRate);
        fill.style.width = `${pct}%`;
        meter.append(fill);

        const rate = createNode(doc, "span", "ekdp-cg-model-rate", hitRateLabel(model));

        const spd = createNode(doc, "span", "ekdp-cg-model-speed", speedLabel(model.speed));

        row.append(name, meter, rate, spd);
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
      const { section, head, card } = dashboardSection(
        "缓存节省与用量趋势",
        "深色表示已复用的 Token。浅色表示新建缓存或重新计算的 Token。",
      );
      const segmented = createNode(doc, "div", "ekdp-cg-segmented ekdp-p-tabs");
      segmented.setAttribute("role", "group");
      segmented.setAttribute("aria-label", "统计时间区间");
      const tabs = new Map();
      for (const range of HISTORY_RANGES) {
        const tab = createNode(doc, "button", "ekdp-cg-seg-btn ekdp-p-tab", range);
        tab.type = "button";
        permanentDisposers.push(listen(tab, "click", () => actions.chooseRange(range)));
        tabs.set(range, tab);
        segmented.append(tab);
      }
      const status = doc.createElement("div");
      const content = doc.createElement("div");
      head.append(segmented);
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
    } else {
      const peak = points.reduce((max, pt) => {
        const t = pt?.totals || {};
        const total = Number(t.inputOther || 0) + Number(t.inputCacheRead || 0) + Number(t.inputCacheCreation || 0);
        return Math.max(max, total);
      }, 0);

      const wrap = createNode(doc, "div", "ekdp-cg-spark-wrap ekdp-p-col");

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
          : `${pt.bucket}：命中率 ${hitRateLabel(t)} · 复用缓存 ${tokenLabel(read)} · 新存 ${tokenLabel(creation)} · 重算 ${tokenLabel(other)}`;

        if (!empty && read > 0) {
          const hit = createNode(doc, "span", "ekdp-cg-spark-hit");
          hit.style.height = `${visiblePercent(read / total, 6)}%`;
          bar.append(hit);
        }

        col.append(bar);
        spark.append(col);
      }

      const legendRow = createNode(doc, "div", "ekdp-cg-spark-legend ekdp-p-row ekdp-p-wrap ekdp-p-between");
      const legendItems = createNode(doc, "span", "ekdp-cg-legend-items");

      const hitLegend = doc.createElement("span");
      const hitDot = createNode(doc, "span", "ekdp-cg-legend-dot is-hit");
      hitLegend.append(hitDot, "缓存命中读取");

      const otherLegend = doc.createElement("span");
      const otherDot = createNode(doc, "span", "ekdp-cg-legend-dot is-other");
      otherLegend.append(otherDot, "新建 / 未命中");

      legendItems.append(hitLegend, otherLegend);
      legendRow.append(legendItems);

      wrap.append(spark, legendRow);

      if (state.history?.totals) {
        const totals = state.history.totals;
        const totalsBar = createNode(doc, "div", "ekdp-cg-totals ekdp-p-wrap");
        const pairs = [
          ["区间命中率", hitRateLabel(totals)],
          ["缓存读取", tokenLabel(totals.inputCacheRead)],
          ["缓存新建", tokenLabel(totals.inputCacheCreation)],
          ["未命中", tokenLabel(totals.inputOther)],
          ["输出", tokenLabel(totals.output)],
        ];
        for (const [k, v] of pairs) {
          const item = doc.createElement("span");
          item.append(`${k} `);
          const strong = doc.createElement("strong");
          strong.textContent = v;
          item.append(strong);
          totalsBar.append(item);
        }
        wrap.append(totalsBar);
      }

      card.append(wrap);
    }

  }

  const policyForms = new Map();
  const formDisposers = [];
  const policyFields = {
    idleKeepAlive: [
      { field: "defaultCount", label: "默认保活次数", description: "单会话手动保活默认次数（1–20 次）；开启受限自动保活时受下方单轮次数上限（≤ 2 次）约束。", range: [1, 20], unit: "次" },
      { field: "minQuotaPercent", label: "最低剩余额度门槛", description: "任一适用订阅窗口剩余额度低于该比例时拒绝自动保活（默认 10%，且不自动动用额外钱包额度）。", range: [0, 100], unit: "%" },
      { field: "autoMinContextTokens", label: "自动保活上下文门槛", description: "仅当会话上下文达到该 Token 数时才允许自动创建受限保活租约（≥ 80000，默认 80000）。", range: [80_000, 2_000_000], unit: "Token" },
      { field: "autoMaxCount", label: "自动保活单轮次数上限", description: "单轮自动保活租约最多发送的探针次数（严格限制 1–2 次，默认 2 次）。", range: [1, 2], unit: "次" },
      { field: "autoMaxDurationMinutes", label: "自动保活最长时长", description: "单轮自动保活租约的最长有效期（严格限制 1–60 分钟，默认 60 分钟）。", range: [1, 60], unit: "分钟" },
      { field: "autoMaxSessions", label: "同时自动保活会话数上限", description: "仅保护最活跃重上下文的 Top-1 或 Top-2 会话（严格限制 1–2 个，默认 1 个）。", range: [1, 2], unit: "个" },
    ],
    recovery: [
      { field: "intervalSeconds", label: "额度检测间隔", description: "等待恢复的会话按该间隔检测额度（15–3600 秒）。", range: [15, 3600], unit: "秒" },
    ],
  };

  function policyForm(key, { title, hint, label, description }) {
    const { section, head, card } = dashboardSection(title, hint);
    const toggle = policyToggle({ key, label, message: title, disposers: formDisposers });
    const fields = createNode(doc, "div", "ekdp-cg-policy-fields");
    card.append(policyRow(label, description, toggle.node), fields);
    const controls = new Map();
    for (const config of policyFields[key]) {
      const fieldKey = `${key}.${config.field}`;
      const control = createNumberControl({ ...config, disposers: formDisposers, onCommit: next => actions.enqueuePolicyPatch(
        { [key]: { [config.field]: next } }, `${config.label}已保存。`, fieldKey, next,
      ) });
      controls.set(config.field, control);
      fields.append(policyRow(config.label, config.description, control.node, true));
    }
    const form = { section, head, card, toggle, fields, controls };
    policyForms.set(key, form);
    return form;
  }

  function updatePolicyForm(key, form) {
    const model = state.policy[key];
    const pending = state.pendingFields.get(key);
    form.toggle.update(Boolean(pending ?? model.enabled), !state.policyReady || pending !== undefined);
    form.fields.hidden = !model.enabled;
    for (const [field, control] of form.controls) {
      control.update(model[field], state.pendingFields.get(`${key}.${field}`), state.policyReady);
    }
  }

  function renderPolicySection() {
    let form = policyForms.get("idleKeepAlive");
    if (!form) {
      form = policyForm("idleKeepAlive", {
        title: "可选受限自动保活策略（默认关闭）",
        hint: "单会话保活可在输入框工具栏独立开启手动租约，不依赖此开关。会话在运行或等待后台子代理时不会发送探针。",
        label: "启用全局空闲缓存保活",
        description: "默认关闭。开启后仅为满足上下文门槛的重会话自动创建单次受限租约（≤2 次、≤60 分钟、Top-1/2、按固定 25 分钟间隔），探针或异常停止均不自动续租。",
      });
      const walletLockBadge = makeBadge("已禁止自动动用", "neutral");
      if (walletLockBadge.dispose) formDisposers.push(walletLockBadge);
      form.fields.append(
        policyRow(
          "额外钱包额度边界",
          "受限自动保活恒不自动动用额外钱包额度（autoAllowWallet 始终关闭）；仅手动单会话租约可按次显式授权。",
          walletLockBadge,
          true,
        ),
        createNode(doc, "p", "ekdp-cg-note", "保活探针为只追加短请求（不撤回、不回滚），不再以 400K 累计用量拦截长上下文。首次确认缓存覆盖率低于 50%、输出超 512 Token、触发工具调用或遇到 429 时立即永久停止本轮保活。"),
      );
      policySlot.append(form.section);
    }
    updatePolicyForm("idleKeepAlive", form);
  }

  function renderRecoverySection() {
    let form = policyForms.get("recovery");
    if (!form) {
      form = policyForm("recovery", {
        title: "限流后自动续跑",
        hint: "对话遇到限流或额度不足停住时，等额度恢复后自动接着跑。",
        label: "启用限流后自动续跑",
        description: "官方对话在额度恢复后自动继续，自定义服务会按设定间隔重试。",
      });
      form.check = makeButton({ label: "立即检查", variant: "secondary", size: "sm", onClick: actions.runRecoveryCheck });
      form.checkLabel = form.check.querySelector(".ekdp-kit-btn-label") ?? form.check;
      formDisposers.push(form.check);
      form.head.append(form.check);
      form.details = doc.createElement("div");
      form.card.append(form.details);
      recoverySlot.append(form.section);
    }
    updatePolicyForm("recovery", form);
    form.checkLabel.textContent = state.checkingRecovery ? "检查中…" : "立即检查";
    form.check.disabled = state.checkingRecovery || Boolean(state.recoveryBusyKey);
    const signature = JSON.stringify([ctx.activeSessionId?.(), state.policy.recovery.entries, state.checkingRecovery, state.recoveryBusyKey]);
    if (form.signature === signature) return;
    form.signature = signature;
    disposeKitList(sectionDisposers.recovery);
    const card = form.details;
    card.replaceChildren();
    const recovery = state.policy.recovery;
    const activeId = (ctx.activeSessionId?.() || "").trim();
    const entries = Array.isArray(recovery.entries) ? recovery.entries : [];
    const activeWatched = activeId
      ? entries.find(entry => {
          const target = parseRecoveryEntryTarget(entry);
          return target.kind === "session" && target.id === activeId;
        })
      : null;

    if (activeId) {
      const description = activeWatched
        ? `已在续跑监听队列中（${RECOVERY_STATUS[activeWatched.status]?.label || activeWatched.status}）`
        : `会话 ${activeId.slice(0, 16)} 尚未加入 429 自动续跑监听。`;

      const busyKey = `session:${activeId}`;
      const isBusy = state.recoveryBusyKey === busyKey;
      const actionBtn = makeButton({
        label: activeWatched ? "停止监听" : "监听当前会话",
        variant: activeWatched ? "ghost" : "secondary",
        size: "sm",
        loading: isBusy,
        disabled: isBusy || state.checkingRecovery,
        onClick: () => actions.toggleWatchSession(activeId, "session", !activeWatched),
      });
      if (actionBtn.dispose) sectionDisposers.recovery.push(actionBtn);
      card.append(policyRow("当前活跃会话", description, actionBtn, true));
    }

    if (entries.length === 0) {
      const empty = makeEmpty("还没有开启自动续跑的对话", "可以点上方添加当前对话，或在下方列表给指定对话开启限流续跑，遇到限流暂停后就会自动接着跑。");
      if (empty.dispose) sectionDisposers.recovery.push(empty);
      card.append(empty);
    } else {
      for (const entry of entries) {
        const target = parseRecoveryEntryTarget(entry);
        const statusMeta = RECOVERY_STATUS[entry.status] || { label: entry.status || "未知状态", tone: "neutral" };
        const row = createNode(doc, "div", "ekdp-cg-recovery-entry ekdp-p-row ekdp-p-between");

        const main = createNode(doc, "div", "ekdp-cg-recovery-main ekdp-p-col");

        const titleLine = createNode(doc, "div", "ekdp-cg-recovery-title-line ekdp-p-row ekdp-p-wrap");
        const strong = doc.createElement("strong");
        strong.textContent = entry.title || target.id.slice(0, 14) || "未命名会话";
        const kindBadge = makeBadge(target.kind === "planner" ? "规划线程" : "原生会话", "neutral");
        const statusBadge = makeBadge(statusMeta.label, statusMeta.tone);
        if (kindBadge.dispose) sectionDisposers.recovery.push(kindBadge);
        if (statusBadge.dispose) sectionDisposers.recovery.push(statusBadge);
        titleLine.append(strong, kindBadge, statusBadge);

        const detailParts = [];
        if (entry.note) detailParts.push(entry.note);
        if (entry.nextAt) {
          const nextTime = formatShortTime(entry.nextAt);
          if (nextTime) detailParts.push(`下次检测 ${nextTime}`);
        }
        const metaEl = createNode(doc, "span", "ekdp-cg-recovery-meta", detailParts.join(" · ") || "等待下一次额度状态检测");
        main.append(titleLine, metaEl);

        const entryActions = createNode(doc, "div", "ekdp-cg-recovery-actions");
        const entryKey = `${target.kind}:${target.id}`;
        const unwatchBtn = makeButton({
          label: "停止监听",
          variant: "ghost",
          size: "sm",
          loading: state.recoveryBusyKey === entryKey,
          disabled: state.recoveryBusyKey === entryKey || state.checkingRecovery,
          onClick: () => actions.toggleWatchSession(target.id, target.kind, false),
        });
        if (unwatchBtn.dispose) sectionDisposers.recovery.push(unwatchBtn);
        entryActions.append(unwatchBtn);

        row.append(main, entryActions);
        card.append(row);
      }
    }

  }

  function renderRetentionSection() {
    disposeKitList(sectionDisposers.retention);
    retentionSlot.replaceChildren();

    const { section, card } = dashboardSection(
      "缓存有效期参考",
      state.retention?.note || "记录隔多久再发消息时缓存还在，用来参考设置自动保活间隔。",
    );


    const byModel = Array.isArray(state.retention?.byModel) ? state.retention.byModel : [];
    if (state.retentionModel && !byModel.some(item => item.model === state.retentionModel)) {
      state.retentionModel = "";
    }
    const activeModel = byModel.find(item => item.model === state.retentionModel);
    const buckets = activeModel?.idleBuckets || state.retention?.idleBuckets || [];

    const row = createNode(doc, "div", "ekdp-cg-row ekdp-p-col is-stacked");

    if (byModel.length > 0) {
      const topBar = createNode(doc, "div", "ekdp-cg-retention-head ekdp-p-row ekdp-p-wrap ekdp-p-between");
      const lbl = createNode(doc, "span", "ekdp-cg-kpi-label", "按模型筛选记录");
      const selectWrap = createNode(doc, "div", "ekdp-cg-retention-select");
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
      selectWrap.append(selectEl);
      topBar.append(lbl, selectWrap);
      row.append(topBar);
    }

    if (buckets.length === 0) {
      const empty = makeEmpty("还没有足够的数据", "正常多聊几轮、中间隔几分钟再发消息，这里会自动统计缓存大约能保留多久。");
      if (empty.dispose) sectionDisposers.retention.push(empty);
      row.append(empty);
    } else {
      const list = createNode(doc, "div", "ekdp-cg-retention-list ekdp-p-col");
      for (const bucket of buckets) {
        const bRow = createNode(doc, "div", "ekdp-cg-retention-row");

        const bLabel = createNode(doc, "span", "ekdp-cg-retention-label", bucket.label || "--");

        const meter = createNode(doc, "span", "ekdp-cg-meter");
        meter.setAttribute("aria-hidden", "true");
        const fill = createNode(doc, "span", "ekdp-cg-meter-fill");
        const widthPct = bucket.reported === CACHE_NOT_REPORTED ? 0 : visiblePercent(bucket.hitRate);
        fill.style.width = `${widthPct}%`;
        meter.append(fill);

        const bVal = createNode(doc, "span", "ekdp-cg-retention-val", bucket.reported === CACHE_NOT_REPORTED
          ? "未上报"
          : bucket.hitRate === null || bucket.hitRate === undefined
            ? "无样本"
            : `${(Number(bucket.hitRate) * 100).toFixed(0)}%（${bucket.samples || 0} 次）`);

        bRow.append(bLabel, meter, bVal);
        list.append(bRow);
      }
      row.append(list);
    }

    card.append(row);
    retentionSlot.append(section);
  }

  function renderSessionsSection() {
    disposeKitList(sectionDisposers.sessions);
    sessionsSlot.replaceChildren();

    const { section, card } = dashboardSection(
      "活跃会话缓存状态",
      "“距上次请求”仅统计主代理模型请求，子代理活动不会重置空闲时长。",
    );


    if (state.sessions.length === 0) {
      const empty = makeEmpty("还没有对话缓存记录", "正常开始一段对话后，每个对话的缓存命中和空闲时长就会显示在这里。");
      if (empty.dispose) sectionDisposers.sessions.push(empty);
      card.append(empty);
      sessionsSlot.append(section);
      return;
    }

    const watchedIds = new Set(
      (state.policy.recovery.entries || [])
        .map(parseRecoveryEntryTarget)
        .filter(item => item.kind === "session")
        .map(item => item.id),
    );

    const table = createNode(doc, "div", "ekdp-cg-table ekdp-p-col");
    table.setAttribute("role", "table");
    table.setAttribute("aria-label", "活跃会话缓存状态");

    const headRow = createNode(doc, "div", "ekdp-cg-table-head");
    headRow.setAttribute("role", "row");
    for (const colTitle of ["会话", "命中率", "距上次请求", "状态", "429 监听"]) {
      const cell = doc.createElement("span");
      cell.setAttribute("role", "columnheader");
      cell.textContent = colTitle;
      headRow.append(cell);
    }
    table.append(headRow);

    for (const row of state.sessions) {
      const tr = createNode(doc, "div", "ekdp-cg-table-row");
      tr.setAttribute("role", "row");

      const main = createNode(doc, "span", "ekdp-cg-cell-main ekdp-p-col");
      main.setAttribute("role", "cell");
      const name = doc.createElement("strong");
      name.textContent = row.title || "未命名会话";
      const model = doc.createElement("small");
      model.title = row.model || "";
      model.textContent = !row.model || row.model === "UNKNOWN" ? "模型未关联" : row.model;
      main.append(name, model);

      const rate = createNode(doc, "span", "ekdp-cg-cell-num");
      rate.setAttribute("role", "cell");
      rate.textContent = hitRateLabel(row.recent);

      const idle = createNode(doc, "span", "ekdp-cg-cell-idle");
      idle.setAttribute("role", "cell");
      idle.textContent = idleLabel(row.idleMinutes);

      const stateCell = doc.createElement("span");
      stateCell.setAttribute("role", "cell");
      const badge = row.blocked
        ? makeBadge("阻塞等待中", "warning")
        : row.openBackground > 0
          ? makeBadge(`${row.openBackground} 个后台子代理`, "info")
          : makeBadge("空闲", "neutral");
      if (badge.dispose) sectionDisposers.sessions.push(badge);
      stateCell.append(badge);

      const actionCell = doc.createElement("span");
      actionCell.setAttribute("role", "cell");
      const isWatched = watchedIds.has(row.sessionId);
      const key = `session:${row.sessionId}`;
      const busy = state.recoveryBusyKey === key;
      const watchBtn = makeButton({
        label: isWatched ? "取消监听" : "监听 429",
        variant: isWatched ? "ghost" : "secondary",
        size: "sm",
        loading: busy,
        disabled: busy || state.checkingRecovery,
        onClick: () => actions.toggleWatchSession(row.sessionId, "session", !isWatched),
      });
      if (watchBtn.dispose) sectionDisposers.sessions.push(watchBtn);
      actionCell.append(watchBtn);

      tr.append(main, rate, idle, stateCell, actionCell);
      table.append(tr);
    }

    card.append(table);
    sessionsSlot.append(section);
  }

  function renderReadingStatus(slot, card, key, label, retainedNote) {
    const stateOfReading = state.readings[key] ?? { status: "loading" };
    slot.replaceChildren();
    card.setAttribute("aria-busy", String(stateOfReading.status === "loading"));
    if (stateOfReading.status === "ready") return;
    const status = createNode(doc, "div", "ekdp-cg-reading-status ekdp-p-row ekdp-p-wrap ekdp-p-between");
    const copy = createNode(doc, "span", "", stateOfReading.status === "loading"
      ? `正在读取${label}…`
      : [`${label}读取失败`, stateOfReading.error, retainedNote].filter(Boolean).join(" · "));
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

    const { section, card } = dashboardSection(
      "保活与续跑记录",
      "记录每次自动保活是否保住缓存，以及限流恢复后自动续跑的执行结果。",
    );


    const status = doc.createElement("div");
    card.append(status);
    const readingStatus = state.readings.receipts?.status;
    renderReadingStatus(status, card, "receipts", "保活与续跑记录", state.receipts.length ? "保留上次读取的记录。" : "");
    if (state.receipts.length === 0 && readingStatus === "ready") {
      const empty = makeEmpty("还没有保活或续跑记录", "开启上面的缓存保活或限流后自动续跑，每次自动执行的结果会实时显示在这里。");
      if (empty.dispose) sectionDisposers.receipts.push(empty);
      card.append(empty);
    } else if (state.receipts.length > 0) {
      const list = createNode(doc, "div", "ekdp-cg-receipts ekdp-p-col");
      for (const receipt of state.receipts) {
        const row = createNode(doc, "div", "ekdp-cg-receipt");

        const metaState = RECEIPT_STATE[receipt.state] || { label: receipt.state || "未知", tone: "neutral" };
        const badge = makeBadge(metaState.label, metaState.tone);
        if (badge.dispose) sectionDisposers.receipts.push(badge);

        const kindEl = createNode(doc, "span", "ekdp-cg-receipt-kind", KIND_LABEL[receipt.kind] || receipt.kind || "未知");

        const sessionEl = createNode(doc, "span", "ekdp-cg-receipt-session");
        const label = receipt.sessionTitle || String(receipt.sessionId || "").slice(0, 12) || "--";
        sessionEl.title = label;
        sessionEl.textContent = label;

        const detailText = [
          receipt.note,
          receiptUsage(receipt),
          receipt.anomaly && !receipt.anomalyReason ? "异常标记" : "",
          receipt.turnId ? `Turn ${String(receipt.turnId).slice(0, 12)}` : "",
        ].filter(Boolean).join(" · ");
        const noteEl = createNode(doc, "span", `ekdp-cg-receipt-note${receipt.anomaly ? " is-anomaly" : ""}`, detailText);

        const timeEl = createNode(doc, "span", "ekdp-cg-receipt-time", formatShortTime(receipt.at));

        row.append(badge, kindEl, sessionEl, noteEl, timeEl);
        if (receipt.anomaly) {
          const anomalyLabel = stopReasonLabel(receipt.anomalyReason);
          if (anomalyLabel && !detailText.includes(anomalyLabel)) {
            noteEl.textContent = [detailText, `异常：${anomalyLabel}`].filter(Boolean).join(" · ");
          }
        }
        list.append(row);
      }
      card.append(list);
    }

    receiptsSlot.append(section);
  }

  const sections = {
    header: renderHeader, banners: renderBanners, summary: renderOverviewSection,
    history: renderHistorySection, policy: renderPolicySection, recovery: renderRecoverySection,
    retention: renderRetentionSection, sessions: renderSessionsSection, receipts: renderReceiptsSection, notice: renderNotice,
  };
  return {
    root,
    render(keys) {
      for (const key of keys) sections[key]();
    },
    dispose() {
      for (const disposers of Object.values(sectionDisposers)) disposeKitList(disposers);
      disposeKitList(formDisposers);
      disposeKitList(permanentDisposers);
      root.remove();
    },
  };
}
