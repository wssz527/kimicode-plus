import previewCss from "../styles/preview.css";
import {
  CONFIG_KEYS,
  DEFAULT_CONFIG,
  configsEqual,
  evaluateConfigInput,
  isDefaultConfig,
} from "../model/css-plan.js";
import { sanitizeHex } from "../model/contrast.js";
import { detectHostSurfaceSupport } from "../services/host-style.js";
import { isRelevantStorageEvent, readConfigFromStorage, readSkinStateFromStorage } from "../services/settings-store.js";
import { findSkinById } from "../model/skin-presets.js";
import { COMMAND_OPEN, COMMAND_TOGGLE_SWITCHER, SKIN_STATE_EVENT, UPDATED_EVENT } from "../state/activation.js";
import { safeQuery } from "../utils/dom.js";

const PREVIEW_STYLE_ATTR = "data-ekdp-tweaks-preview";
const SUBMIT_SYNC_DELAYS_MS = Object.freeze([60, 100, 160, 240, 360, 500, 700]);

function findSchemaForm(element) {
  const parent = element?.parentElement;
  if (!parent) return null;
  return (
    safeQuery(parent, ".ekdp-schema-header form") ||
    safeQuery(parent, "form[data-ekdp-schema-form]") ||
    null
  );
}

function probeFormFields(form) {
  const bound = new Map();
  const missing = [];
  if (!form) {
    return { support: "degraded", bound, missing: [...CONFIG_KEYS] };
  }
  for (const key of CONFIG_KEYS) {
    const field = safeQuery(form, `[data-ekdp-field-key="${key}"]`);
    const toggle = field ? safeQuery(field, '[role="switch"]') : null;
    const input = field ? safeQuery(field, "input, select") : null;
    if (field && (toggle || input)) {
      bound.set(key, { field, toggle, input });
    } else {
      missing.push(key);
    }
  }
  if (bound.size === 0) {
    return { support: "degraded", bound, missing };
  }
  return {
    support: missing.length === 0 ? "full" : "partial",
    bound,
    missing,
  };
}

function readControlValue(binding, key) {
  if (!binding) return undefined;
  if (binding.toggle) {
    return binding.toggle.getAttribute?.("aria-checked") === "true";
  }
  const input = binding.input;
  if (!input) return undefined;
  if (key === "customAccentHex") {
    return input.value ?? "";
  }
  if (input.value !== undefined && input.value !== "" && input.validity?.valid !== false) {
    return input.value;
  }
  return undefined;
}

function writeControlValue(binding, savedValue) {
  if (!binding) return;
  if (binding.toggle) {
    const next = Boolean(savedValue);
    const switchHost = binding.toggle.parentElement;
    if (typeof switchHost?.setChecked === "function") {
      switchHost.setChecked(next);
    } else {
      binding.toggle.setAttribute?.("aria-checked", next ? "true" : "false");
      binding.toggle.setAttribute?.("data-checked", next ? "true" : "false");
      binding.toggle.classList?.toggle?.("is-checked", next);
    }
    return;
  }
  const input = binding.input;
  if (!input) return;
  const nextStr = savedValue == null ? "" : String(savedValue);
  input.value = nextStr;
  if (input.tagName?.toUpperCase?.() === "INPUT") {
    input.setAttribute?.("value", nextStr);
  }
}

function createSamplePane(doc, titleText, badgeText, roleAttr) {
  const pane = doc.createElement("div");
  pane.className = "ekdp-tweaks-preview__pane";
  pane.setAttribute("data-ekdp-tweaks-pane", roleAttr);

  const labelRow = doc.createElement("div");
  labelRow.className = "ekdp-tweaks-preview__pane-label";
  const label = doc.createElement("span");
  label.textContent = titleText;
  const badge = doc.createElement("span");
  badge.className = "ekdp-p-badge";
  badge.textContent = badgeText;
  labelRow.append(label, badge);

  const sample = doc.createElement("div");
  sample.className = "ekdp-tweaks-preview__sample";

  const heading = doc.createElement("h4");
  heading.className = "ekdp-tweaks-preview__sample-h";
  heading.textContent = "标题示例 · 响应方案";

  const paragraph = doc.createElement("p");
  paragraph.className = "ekdp-tweaks-preview__sample-p";
  paragraph.textContent = "正文与行内代码 ";
  const inlineCode = doc.createElement("code");
  inlineCode.className = "ekdp-p-mono";
  inlineCode.textContent = "chatMaxWidth";
  paragraph.append(inlineCode);

  const table = doc.createElement("table");
  table.className = "ekdp-tweaks-preview__sample-table";
  const thead = doc.createElement("thead");
  const headRow = doc.createElement("tr");
  const th1 = doc.createElement("th");
  th1.textContent = "项";
  const th2 = doc.createElement("th");
  th2.textContent = "当前值";
  headRow.append(th1, th2);
  thead.append(headRow);
  const tbody = doc.createElement("tbody");
  const bodyRow = doc.createElement("tr");
  const td1 = doc.createElement("td");
  td1.textContent = "阅读宽度";
  const td2 = doc.createElement("td");
  td2.textContent = "官方默认";
  bodyRow.append(td1, td2);
  tbody.append(bodyRow);
  table.append(thead, tbody);

  const pre = doc.createElement("pre");
  pre.className = "ekdp-tweaks-preview__sample-pre";
  pre.textContent = "const layout = { width: 1160 };";

  const actions = doc.createElement("div");
  actions.className = "ekdp-tweaks-preview__sample-actions";
  const cta = doc.createElement("span");
  cta.className = "ekdp-tweaks-preview__cta";
  cta.setAttribute("data-ekdp-tweaks-cta", roleAttr);
  cta.textContent = "强调色按钮";
  const contrastNote = doc.createElement("small");
  contrastNote.className = "ekdp-p-muted";
  contrastNote.setAttribute("data-ekdp-tweaks-contrast", roleAttr);
  actions.append(cta, contrastNote);

  sample.append(heading, paragraph, table, pre, actions);
  pane.append(labelRow, sample);

  return { pane, badge, sample, heading, paragraph, inlineCode, table, td2, pre, cta, contrastNote };
}

function createSurfaceBadge(doc, label, ok) {
  const pill = doc.createElement("span");
  pill.className = "ekdp-p-badge";
  pill.setAttribute("data-tone", ok ? "success" : "warning");
  pill.textContent = `${label}：${ok ? "已命中" : "当前页未挂载"}`;
  return pill;
}

export function renderTweaksSettings(ctx, element) {
  if (!element) return;
  const doc = element.ownerDocument || globalThis.document;
  if (!doc) return;

  const form = findSchemaForm(element);
  const probe = probeFormFields(form);
  const owner = Symbol("tweaks-settings");

  const root = doc.createElement("section");
  root.className = "ekdp-p-card ekdp-p-col ekdp-tweaks-preview";
  root.setAttribute("data-ekdp-tweaks-preview-root", "1");
  root.setAttribute("data-ekdp-managed", "1");

  const styleEl = doc.createElement("style");
  styleEl.setAttribute(PREVIEW_STYLE_ATTR, "1");
  styleEl.textContent = previewCss;
  root.append(styleEl);

  const head = doc.createElement("div");
  head.className = "ekdp-tweaks-preview__head";
  const lead = doc.createElement("div");
  lead.className = "ekdp-tweaks-preview__lead";
  const headline = doc.createElement("strong");
  headline.className = "ekdp-tweaks-preview__headline";
  headline.textContent = "聊天更宽、字更大、间距更舒服";
  const sub = doc.createElement("small");
  sub.className = "ekdp-tweaks-preview__sub";
  sub.textContent = "左侧为官方默认，右侧实时展示当前调整效果；仅改外观，不碰对话数据。";
  lead.append(headline, sub);

  const statusRow = doc.createElement("div");
  statusRow.className = "ekdp-tweaks-preview__status-row";
  const statusBadge = doc.createElement("span");
  statusBadge.className = "ekdp-p-badge";
  statusBadge.setAttribute("data-ekdp-tweaks-status", "saved");
  statusBadge.textContent = "已保存生效";

  const discardBtn = doc.createElement("button");
  discardBtn.type = "button";
  discardBtn.className = "ekdp-p-btn ekdp-p-btn-sm ekdp-p-btn-ghost";
  discardBtn.setAttribute("data-ekdp-tweaks-discard-preview", "true");
  discardBtn.textContent = "放弃预览";
  discardBtn.hidden = true;
  statusRow.append(statusBadge, discardBtn);
  head.append(lead, statusRow);

  const summaryCode = doc.createElement("code");
  summaryCode.className = "ekdp-p-mono ekdp-tweaks-preview__summary";

  const noticesEl = doc.createElement("div");
  noticesEl.className = "ekdp-tweaks-preview__notices";

  const compare = doc.createElement("div");
  compare.className = "ekdp-tweaks-preview__compare";
  const baselinePane = createSamplePane(doc, "官方默认", "100% · 默认", "baseline");
  const activePane = createSamplePane(doc, "当前效果", "实时同步", "active");
  baselinePane.cta.style.background = "var(--ekdp-accent, #1783ff)";
  baselinePane.cta.style.color = "#ffffff";
  baselinePane.contrastNote.textContent = "官方默认强调色";
  compare.append(baselinePane.pane, activePane.pane);

  const surfaceBox = doc.createElement("div");
  surfaceBox.className = "ekdp-tweaks-preview__surface-list";
  surfaceBox.setAttribute("data-ekdp-tweaks-surface", "1");

  const footer = doc.createElement("small");
  footer.className = "ekdp-tweaks-preview__footer";
  footer.textContent = "修改后会立即预览，点击上方「保存设置」持久化；这些排版与强调色选项也可在右侧「外观与皮肤」→「排版」中直接调整并实时生效。";

  const studioBar = doc.createElement("div");
  studioBar.className = "ekdp-tweaks-preview__status-row";
  studioBar.setAttribute("data-ekdp-tweaks-studio-shortcut", "1");
  const activeSkinBadge = doc.createElement("span");
  activeSkinBadge.className = "ekdp-p-badge";
  activeSkinBadge.textContent = "当前皮肤：官方原版";
  const openStudioBtn = doc.createElement("button");
  openStudioBtn.type = "button";
  openStudioBtn.className = "ekdp-p-btn ekdp-p-btn-sm ekdp-p-btn-primary";
  openStudioBtn.textContent = "打开皮肤工坊";
  openStudioBtn.hidden = !ctx?.commands?.invoke;
  openStudioBtn.addEventListener("click", () => {
    void ctx?.commands?.invoke?.(COMMAND_OPEN, {});
  });
  const toggleSwitcherBtn = doc.createElement("button");
  toggleSwitcherBtn.type = "button";
  toggleSwitcherBtn.className = "ekdp-p-btn ekdp-p-btn-sm ekdp-p-btn-ghost";
  toggleSwitcherBtn.setAttribute("data-ekdp-tweaks-toggle-switcher", "1");
  toggleSwitcherBtn.textContent = "显示/隐藏悬浮换肤钮";
  toggleSwitcherBtn.hidden = !ctx?.commands?.invoke;
  toggleSwitcherBtn.addEventListener("click", () => {
    void ctx?.commands?.invoke?.(COMMAND_TOGGLE_SWITCHER, {});
  });
  studioBar.append(activeSkinBadge, openStudioBtn, toggleSwitcherBtn);

  root.append(head, studioBar, summaryCode, noticesEl, compare, surfaceBox, footer);
  element.append(root);

  let currentScheme = "light";
  const applyTheme = (theme) => {
    currentScheme = theme?.scheme === "dark" ? "dark" : "light";
    root.dataset.ekdpScheme = currentScheme;
    root.dataset.colorScheme = currentScheme;
  };
  applyTheme(ctx?.ui?.theme?.());

  let disposed = false;
  let changed = false;
  let savedConfig = { ...DEFAULT_CONFIG };
  let lastValidCustomHex = "";
  let submitCheckTimer = null;
  let submitSyncSeq = 0;
  let pendingSubmitExpected = null;
  const seenEvents = typeof WeakSet === "function" ? new WeakSet() : null;

  function cancelSubmitSync() {
    submitSyncSeq += 1;
    pendingSubmitExpected = null;
    if (submitCheckTimer) {
      clearTimeout(submitCheckTimer);
      submitCheckTimer = null;
    }
  }

  function restoreFormControlsToSaved() {
    for (const [key, binding] of probe.bound) {
      if (Object.prototype.hasOwnProperty.call(savedConfig, key)) {
        writeControlValue(binding, savedConfig[key]);
      }
    }
  }

  function makeNotice(tone, attrName, attrVal, message, actionBtn) {
    const banner = doc.createElement("div");
    banner.className = "ekdp-p-banner ekdp-tweaks-preview__notice";
    banner.setAttribute("data-tone", tone);
    if (attrName) banner.setAttribute(attrName, attrVal);
    if (actionBtn) {
      const text = doc.createElement("span");
      text.textContent = message;
      banner.append(text, actionBtn);
    } else {
      banner.textContent = message;
    }
    return banner;
  }

  function resetAccentToDefault() {
    const presetBinding = probe.bound.get("accentPreset");
    const hexBinding = probe.bound.get("customAccentHex");
    if (presetBinding?.input) {
      presetBinding.input.value = "default";
    }
    if (hexBinding?.input) {
      hexBinding.input.value = "";
      hexBinding.input.setAttribute?.("value", "");
    }
    lastValidCustomHex = "";
    changed = true;
    renderCurrent(true);
  }

  function discardPreview() {
    cancelSubmitSync();
    changed = false;
    restoreFormControlsToSaved();
    globalThis.dispatchEvent?.(new CustomEvent(UPDATED_EVENT, { detail: { owner } }));
    renderFromConfig(savedConfig, {
      hexInspection: { status: "empty", valid: false, normalized: "", reason: "" },
      usedFallbackHex: false,
    });
  }

  function collectDraftValues() {
    const values = { ...savedConfig };
    for (const [key, binding] of probe.bound) {
      const val = readControlValue(binding, key);
      if (val !== undefined) values[key] = val;
    }
    return values;
  }

  function renderNotices(evaluation, surface) {
    noticesEl.replaceChildren();

    if (probe.support === "degraded") {
      noticesEl.append(
        makeNotice(
          "warning",
          "data-ekdp-tweaks-form-degraded",
          "full",
          "未检测到宿主设置表单结构，已停止实时表单预览并保留当前已生效配置；如需恢复官方默认，可在表单恢复后点击「恢复默认」或停用本插件。",
        ),
      );
    } else if (probe.support === "partial") {
      noticesEl.append(
        makeNotice(
          "warning",
          "data-ekdp-tweaks-form-degraded",
          "partial",
          `当前宿主表单缺少 ${probe.missing.length} 项字段入口，缺失字段已停止 DOM 预览并保留已保存生效值（不影响现有外观）。`,
        ),
      );
    }

    const { config, hexInspection, usedFallbackHex, densityPlan } = evaluation;

    if (hexInspection.status === "invalid") {
      const resetBtn = doc.createElement("button");
      resetBtn.type = "button";
      resetBtn.className = "ekdp-p-btn ekdp-p-btn-sm";
      resetBtn.setAttribute("data-ekdp-tweaks-reset-accent", "true");
      resetBtn.textContent = "一键重置为默认色";
      resetBtn.addEventListener("click", resetAccentToDefault);
      const fallbackNote = usedFallbackHex
        ? `已保留上次有效自定义色（${config.customAccentHex}），不会变白。`
        : "当前继续沿用官方默认强调色。";
      noticesEl.append(
        makeNotice(
          "danger",
          "data-ekdp-tweaks-hex-error",
          "true",
          `自定义颜色「${hexInspection.raw || ""}」无效：${hexInspection.reason}。${fallbackNote}`,
          resetBtn,
        ),
      );
    } else if (config.accentPreset === "custom" && hexInspection.status === "empty" && !config.customAccentHex) {
      noticesEl.append(
        makeNotice(
          "info",
          "data-ekdp-tweaks-hex-hint",
          "true",
          "已选择「自定义颜色」，请填入 6 位颜色代码（如 #1783ff）；未填写前沿用官方默认色。",
        ),
      );
    }

    if (densityPlan.overriddenLegacyCompact) {
      noticesEl.append(
        makeNotice(
          "info",
          "data-ekdp-tweaks-density-notice",
          "true",
          "当前以「对话间距：舒展」为准（gap 18px），已自动忽略旧开关「紧凑排版」，不会互相覆盖。",
        ),
      );
    }

    if (surface.monitorSidebarTidyActive) {
      noticesEl.append(
        makeNotice(
          "warning",
          "data-ekdp-tweaks-monitor-notice",
          "true",
          "Monitor 状态监控当前也开启了侧栏整理，关闭此处后仍会保持精简，如需完全恢复请同时关闭 Monitor 开关。",
        ),
      );
    }
  }

  function renderSurfaceSupport(surface, config) {
    surfaceBox.replaceChildren();
    const label = doc.createElement("small");
    label.className = "ekdp-p-muted";
    label.textContent = "当前页面命中：";
    surfaceBox.append(
      label,
      createSurfaceBadge(doc, "对话区", surface.widescreenSupported),
      createSurfaceBadge(doc, "输入框", surface.composer),
      createSurfaceBadge(doc, "左侧栏", surface.sidebarTidySupported),
    );
    const missingNotes = [];
    if (!surface.hostDomObserverReady && surface.missingReasons.hostDomObserver) {
      missingNotes.push(surface.missingReasons.hostDomObserver);
    }
    if (config.widescreen && !surface.widescreenSupported && surface.missingReasons.widescreen) {
      missingNotes.push(surface.missingReasons.widescreen);
    }
    if (config.sidebarTidy && !surface.sidebarTidyServiceReady && surface.missingReasons.sidebarTidyService) {
      missingNotes.push(surface.missingReasons.sidebarTidyService);
    }
    if (config.sidebarTidy && !surface.sidebarTidySupported && surface.missingReasons.sidebarTidy) {
      missingNotes.push(surface.missingReasons.sidebarTidy);
    }
    if (missingNotes.length > 0) {
      const note = doc.createElement("small");
      note.className = "ekdp-p-muted";
      note.setAttribute("data-ekdp-tweaks-surface-note", "1");
      note.textContent = missingNotes.join("；");
      surfaceBox.append(note);
    }
  }

  function renderFromConfig(rawInput, overrideMeta = null) {
    const evaluation = overrideMeta
      ? {
          ...evaluateConfigInput(rawInput, { lastValidCustomHex }),
          hexInspection: overrideMeta.hexInspection,
          usedFallbackHex: overrideMeta.usedFallbackHex,
        }
      : evaluateConfigInput(rawInput, { lastValidCustomHex });

    const { config, hexInspection, densityPlan, palette } = evaluation;
    if (hexInspection.valid) {
      lastValidCustomHex = hexInspection.normalized;
    } else if (sanitizeHex(config.customAccentHex)) {
      lastValidCustomHex = sanitizeHex(config.customAccentHex);
    }

    const activeTokens = palette ? (currentScheme === "dark" ? palette.dark : palette.light) : null;
    const widthDesc = config.widescreen ? `宽屏 ${config.chatMaxWidth}px` : "默认宽度";
    const cornerDesc = config.cornerStyle === "soft" ? "柔和圆角 18px" : config.cornerStyle === "square" ? "利落圆角 4px" : "默认圆角";

    summaryCode.textContent = `正文 ${config.bodyFontScale}% · 代码 ${config.subtleCodeFontScale}% · ${densityPlan.label} · ${widthDesc} · ${cornerDesc}`;
    summaryCode.style.fontSize = `${config.bodyFontScale}%`;
    summaryCode.style.color = activeTokens ? activeTokens.ink : "";

    const bodyFactor = config.bodyFontScale / 100;
    const codeFactor = (config.bodyFontScale * config.subtleCodeFontScale) / 10000;
    const sampleGap = densityPlan.effective === "airy" ? "14px" : densityPlan.effective === "compact" ? "4px" : "8px";
    const sampleLineHeight = densityPlan.lineHeight || "1.55";
    const sampleRadius = config.cornerStyle === "soft" ? "18px" : config.cornerStyle === "square" ? "4px" : "8px";

    activePane.badge.textContent = `${config.bodyFontScale}% · ${densityPlan.label}`;
    activePane.sample.style.gap = sampleGap;
    activePane.heading.style.fontSize = `${Math.round(14 * bodyFactor * 1.18)}px`;
    activePane.paragraph.style.fontSize = `${Math.round(14 * bodyFactor)}px`;
    activePane.paragraph.style.lineHeight = sampleLineHeight;
    activePane.inlineCode.style.fontSize = `${(0.88 * (config.subtleCodeFontScale / 100)).toFixed(2)}em`;
    activePane.table.style.fontSize = `${Math.round(14 * bodyFactor * 0.94)}px`;
    activePane.td2.textContent = widthDesc;
    activePane.pre.style.fontSize = `${Math.round(13 * codeFactor)}px`;
    activePane.pre.style.borderRadius = sampleRadius;

    if (activeTokens) {
      activePane.cta.style.background = activeTokens.accent;
      activePane.cta.style.color = activeTokens.onAccent;
      const adjustedSuffix = activeTokens.contrast.adjusted ? "（已微调明度）" : "";
      activePane.contrastNote.textContent = `对比度 ${activeTokens.contrast.ratio}:1 · ${activeTokens.contrast.passesAA ? "WCAG AA 达标" : "需提高对比"}${adjustedSuffix}`;
    } else {
      activePane.cta.style.background = "var(--ekdp-accent, #1783ff)";
      activePane.cta.style.color = "#ffffff";
      activePane.contrastNote.textContent = "跟随官方默认色";
    }

    const isPreviewing = probe.support !== "degraded" && changed && !configsEqual(config, savedConfig);
    if (probe.support === "degraded") {
      statusBadge.setAttribute("data-ekdp-tweaks-status", "degraded");
      statusBadge.setAttribute("data-tone", "warning");
      statusBadge.textContent = "仅展示已生效配置";
      discardBtn.hidden = true;
    } else if (isPreviewing) {
      statusBadge.setAttribute("data-ekdp-tweaks-status", "preview");
      statusBadge.setAttribute("data-tone", "info");
      statusBadge.textContent = "正在预览（未保存）";
      discardBtn.hidden = false;
    } else {
      statusBadge.setAttribute("data-ekdp-tweaks-status", "saved");
      statusBadge.setAttribute("data-tone", "success");
      statusBadge.textContent = isDefaultConfig(config) ? "官方默认生效" : "已保存生效";
      discardBtn.hidden = true;
    }

    const surface = detectHostSurfaceSupport(doc);
    renderNotices(evaluation, surface);
    renderSurfaceSupport(surface, config);

    return evaluation;
  }

  function renderCurrent(dispatchDraft) {
    if (disposed) return;
    if (probe.support === "degraded") {
      renderFromConfig(savedConfig);
      return;
    }
    const rawValues = collectDraftValues();
    const evaluation = renderFromConfig(rawValues);
    if (dispatchDraft) {
      globalThis.dispatchEvent?.(new CustomEvent(UPDATED_EVENT, { detail: { owner, config: evaluation.config } }));
    }
  }

  function handleFormSubmitClick(event) {
    if (disposed) return;
    const target = event?.target;
    const submitBtn = target?.closest?.('button[type="submit"], input[type="submit"]')
      || (target?.matches?.('button[type="submit"], input[type="submit"]') ? target : null);
    if (!submitBtn) return;
    if (event && seenEvents) {
      if (seenEvents.has(event)) return;
      seenEvents.add(event);
    }
    if (event?.eventPhase === 1 && (submitBtn.disabled || submitBtn.getAttribute?.("aria-disabled") === "true")) {
      return;
    }
    handleFormSubmit();
  }

  function handleFormEvent(event) {
    if (disposed) return;
    if (event && seenEvents) {
      if (seenEvents.has(event)) return;
      seenEvents.add(event);
    }
    if (event && event.type === "click") {
      const target = event.target;
      if (target?.closest?.('button[type="submit"], input[type="submit"]')) {
        handleFormSubmit();
        return;
      }
      if (!target?.closest?.('[role="switch"], .ekdp-kit-schema-actions button[type="button"]')) {
        return;
      }
    }
    cancelSubmitSync();
    changed = true;
    renderCurrent(true);
  }

  async function refreshSavedFromStorage(expectedConfig = null) {
    const loaded = await readConfigFromStorage(ctx, { fallbackCustomAccentHex: lastValidCustomHex });
    if (disposed) return false;
    savedConfig = loaded.config;
    if (sanitizeHex(savedConfig.customAccentHex)) {
      lastValidCustomHex = sanitizeHex(savedConfig.customAccentHex);
    }
    const matched = expectedConfig ? configsEqual(savedConfig, expectedConfig) : false;
    if (matched) {
      const currentEval = evaluateConfigInput(collectDraftValues(), { lastValidCustomHex });
      if (configsEqual(currentEval.config, savedConfig)) {
        changed = false;
        globalThis.dispatchEvent?.(new CustomEvent(UPDATED_EVENT, { detail: { owner } }));
      }
    }
    renderCurrent(false);
    return matched;
  }

  function handleFormSubmit() {
    if (disposed) return;
    cancelSubmitSync();
    const seq = submitSyncSeq;
    const expectedConfig = evaluateConfigInput(collectDraftValues(), { lastValidCustomHex }).config;
    pendingSubmitExpected = expectedConfig;

    const runAttempt = (attemptIndex) => {
      if (disposed || seq !== submitSyncSeq) return;
      const delayMs = SUBMIT_SYNC_DELAYS_MS[attemptIndex];
      if (delayMs === undefined) {
        pendingSubmitExpected = null;
        return;
      }
      submitCheckTimer = setTimeout(async () => {
        submitCheckTimer = null;
        if (disposed || seq !== submitSyncSeq) return;
        const matched = await refreshSavedFromStorage(expectedConfig);
        if (disposed || seq !== submitSyncSeq) return;
        if (matched) {
          pendingSubmitExpected = null;
          return;
        }
        runAttempt(attemptIndex + 1);
      }, delayMs);
    };

    runAttempt(0);
  }

  function handleWindowStorage(event) {
    if (disposed || !isRelevantStorageEvent(event)) return;
    if (!pendingSubmitExpected && changed) return;
    const expected = pendingSubmitExpected;
    const seq = submitSyncSeq;
    void refreshSavedFromStorage(expected).then((matched) => {
      if (matched && seq === submitSyncSeq) {
        cancelSubmitSync();
      }
    });
  }

  const themeSub = ctx?.ui?.onThemeChange?.((theme) => {
    applyTheme(theme);
    renderCurrent(false);
  });

  function syncSwitcherBtn(mode) {
    toggleSwitcherBtn.textContent = mode === "hidden" ? "恢复悬浮换肤钮" : "隐藏悬浮换肤钮";
  }

  function onSkinStateChanged(event) {
    if (disposed) return;
    const name = event?.detail?.skinName;
    if (name) {
      activeSkinBadge.textContent = `当前皮肤：${name}`;
    }
    if (typeof event?.detail?.quickSwitcherMode === "string") {
      syncSwitcherBtn(event.detail.quickSwitcherMode);
    }
  }

  discardBtn.addEventListener("click", discardPreview);
  globalThis.addEventListener?.("storage", handleWindowStorage);
  globalThis.addEventListener?.(SKIN_STATE_EVENT, onSkinStateChanged);

  const formEvents = ["input", "change", "click"];
  const controlListeners = [];
  if (form && probe.support !== "degraded") {
    form.addEventListener("click", handleFormSubmitClick, true);
    for (const ev of formEvents) form.addEventListener(ev, handleFormEvent);
    form.addEventListener("submit", handleFormSubmit);
    const submitBtns = typeof form.querySelectorAll === "function"
      ? form.querySelectorAll('button[type="submit"], input[type="submit"]')
      : [];
    for (const btn of submitBtns) {
      if (!btn || typeof btn.addEventListener !== "function") continue;
      btn.addEventListener("click", handleFormSubmitClick);
      controlListeners.push({ target: btn, ev: "click", fn: handleFormSubmitClick });
    }
    for (const [, binding] of probe.bound) {
      const target = binding.input || binding.toggle;
      if (!target || typeof target.addEventListener !== "function") continue;
      for (const ev of ["input", "change"]) {
        target.addEventListener(ev, handleFormEvent);
        controlListeners.push({ target, ev, fn: handleFormEvent });
      }
    }
  }

  renderCurrent(false);

  if (ctx?.storage?.get) {
    void Promise.all([
      readConfigFromStorage(ctx),
      readSkinStateFromStorage(ctx),
    ]).then(([loaded, skinState]) => {
      if (disposed) return;
      savedConfig = loaded.config;
      if (sanitizeHex(savedConfig.customAccentHex)) {
        lastValidCustomHex = sanitizeHex(savedConfig.customAccentHex);
      }
      const activeSkin = findSkinById(skinState.activeSkinId, skinState.customSkins);
      activeSkinBadge.textContent = `当前皮肤：${activeSkin.name}`;
      syncSwitcherBtn(skinState.preferences?.quickSwitcherMode);
      renderCurrent(false);
    });
  }

  const cleanup = () => {
    if (disposed) return;
    disposed = true;
    cancelSubmitSync();
    globalThis.removeEventListener?.("storage", handleWindowStorage);
    globalThis.removeEventListener?.(SKIN_STATE_EVENT, onSkinStateChanged);
    discardBtn.removeEventListener("click", discardPreview);
    if (form && probe.support !== "degraded") {
      form.removeEventListener("click", handleFormSubmitClick, true);
      for (const ev of formEvents) form.removeEventListener(ev, handleFormEvent);
      form.removeEventListener("submit", handleFormSubmit);
      for (const { target, ev, fn } of controlListeners) {
        target.removeEventListener?.(ev, fn);
      }
    }
    themeSub?.dispose?.();
    root.remove();
    if (changed) {
      globalThis.dispatchEvent?.(new CustomEvent(UPDATED_EVENT, { detail: { owner } }));
    }
  };

  ctx?.onDispose?.(cleanup);
  return cleanup;
}
