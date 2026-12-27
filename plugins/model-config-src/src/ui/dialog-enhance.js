import { STANDARD_EFFORTS } from "../model/models.js";
import { parseTokenSize } from "../model/token-size.js";
import { setNativeInputValue } from "../services/host-table.js";
import { loadModelSuggestion, suggestionToPendingEdit } from "../services/suggestions.js";
import { pendingScopeFor, setPendingModel, getPendingModel, deletePendingModel } from "../services/pending-drafts.js";
import { connectSync } from "../state/sync.js";
import { acquireStyles, observeTheme } from "../styles/styles.js";
import { createNode, errorMessage, setTextIfChanged } from "./dom.js";
import { button } from "./editor-form.js";

const PANEL_ATTR = "data-ekdp-mc-dialog-panel";
const EFFORT_PRESETS = [
  { label: "标准", values: ["low", "medium", "high"] },
  { label: "含 Max", values: ["low", "medium", "high", "max"] },
  { label: "精简", values: ["low", "high"] },
];

export function isVisible(node) {
  if (!node || node.isConnected === false) return false;
  const win = node.ownerDocument?.defaultView;
  for (let el = node; el; el = el.parentElement) {
    if (el.hidden || el.getAttribute?.("aria-hidden") === "true" || el.style?.display === "none"
      || win?.getComputedStyle?.(el)?.display === "none") return false;
  }
  return true;
}

function isSwitchOn(node) {
  if (!node) return false;
  if (node.getAttribute?.("role") === "switch") return node.getAttribute("aria-checked") === "true";
  if (node.getAttribute?.("aria-checked")) return node.getAttribute("aria-checked") === "true";
  return Boolean(node.checked) || node.classList?.contains?.("is-on") === true;
}

function setSwitchOn(node, target) {
  if (!node) return;
  if (isSwitchOn(node) !== Boolean(target) && typeof node.click === "function") node.click();
}

function inOwnPanel(node) {
  return Boolean(node?.closest?.(`[${PANEL_ATTR}]`));
}

function officialInputList(pmadRoot) {
  const all = [...(pmadRoot?.querySelectorAll?.("input.ui-input") ?? [])];
  return all.filter(input => !inOwnPanel(input) && !input.closest?.(".pmad-efforts"));
}

function officialEffortInputs(dialog) {
  return [...(dialog?.querySelectorAll?.(".pmad-efforts input.ui-input") ?? [])]
    .filter(input => !inOwnPanel(input));
}

function officialCapItems(dialog) {
  return [...(dialog?.querySelectorAll?.(".pmad-cap") ?? [])]
    .filter(node => !inOwnPanel(node));
}

function officialCapSwitches(dialog) {
  return [...(dialog?.querySelectorAll?.(".pmad [role=switch]") ?? [])]
    .filter(node => !inOwnPanel(node));
}

export function readOfficialDialogValues(panel) {
  const dialog = panel?.closest?.(".ui-dialog") || panel;
  const pmadRoot = panel?.querySelector?.(".pmad") || dialog?.querySelector?.(".pmad") || (panel?.classList?.contains?.("pmad") ? panel : null);
  const inputs = officialInputList(pmadRoot || dialog);
  const effortInputs = officialEffortInputs(dialog);
  const efforts = [];
  const seen = new Set();
  for (const input of effortInputs) {
    for (const part of String(input?.value ?? "").split(/[,，]/)) {
      const value = part.trim().toLowerCase();
      if (value && value !== "no" && !seen.has(value)) {
        seen.add(value);
        efforts.push(value);
      }
    }
  }
  return {
    model: String(inputs[0]?.value ?? "").trim(),
    contextText: String(inputs[1]?.value ?? "").trim(),
    outputText: String(inputs[2]?.value ?? "").trim(),
    efforts,
    capStates: readOfficialCapabilities(dialog),
    inputs,
    effortInputs,
    dialog,
    pmadRoot: pmadRoot || dialog,
  };
}

function capKeyForLabel(text, index) {
  const lower = String(text || "").toLowerCase();
  if (/读图|图片|图像|image/.test(lower)) return "image_in";
  if (/视频|video/.test(lower)) return "video_in";
  if (/动态|dynamic/.test(lower)) return "dynamically_loaded_tools";
  return ["image_in", "video_in", "dynamically_loaded_tools"][index] || "";
}

function readOfficialCapabilities(dialog) {
  const items = officialCapItems(dialog);
  const states = {};
  items.forEach((item, index) => {
    const sw = item.querySelector?.("[role=switch]") || item.querySelector?.("button");
    const key = capKeyForLabel(item.textContent, index);
    if (key && sw) states[key] = isSwitchOn(sw);
  });
  if (Object.keys(states).length === 0) {
    const switches = officialCapSwitches(dialog);
    ["image_in", "video_in", "dynamically_loaded_tools"].forEach((key, index) => {
      if (switches[index]) states[key] = isSwitchOn(switches[index]);
    });
  }
  return states;
}

// Adding an effort can focus its new input on the next Vue flush. Fill it
// before adding another one, otherwise blur removes the still-empty row.
async function writeOfficialEfforts(dialog, list, isLive) {
  const root = dialog.querySelector(".pmad-efforts");
  const fail = () => { throw new Error("官方思考等级未同步，请核对后重试。"); };
  const inputs = () => officialEffortInputs(dialog);
  const matches = () => {
    const rows = inputs();
    return rows.length === list.length && rows.every((row, i) => row.value === list[i]);
  };
  if (matches()) return;
  if (!root) fail();
  const deadline = Date.now() + 220;
  const waitFor = async predicate => {
    // Yield through a task boundary so Vue can commit queued input and focus work.
    do {
      await new Promise(resolve => setTimeout(resolve, 0));
      if (!isLive()) fail();
      if (predicate()) return;
    } while (Date.now() < deadline);
    fail();
  };
  while (inputs().length > list.length) {
    const count = inputs().length;
    const remove = [...root.querySelectorAll(".pmad-effort-remove")].at(-1);
    if (!remove) fail();
    remove.click();
    await waitFor(() => inputs().length < count);
  }
  for (let i = 0; i < list.length; i += 1) {
    if (inputs().length <= i) {
      const add = [...root.querySelectorAll("button")].find(btn =>
        !btn.classList.contains("pmad-effort-remove") && !inOwnPanel(btn));
      if (!add) fail();
      add.click();
      await waitFor(() => inputs().length > i);
    }
    setNativeInputValue(inputs()[i], list[i]);
  }
  await waitFor(matches);
}

function writeOfficialCapabilities(dialog, targets) {
  const items = officialCapItems(dialog);
  let matched = 0;
  items.forEach((item, index) => {
    const sw = item.querySelector?.("[role=switch]") || item.querySelector?.("button");
    const key = capKeyForLabel(item.textContent, index);
    if (key && Object.hasOwn(targets, key)) {
      setSwitchOn(sw, targets[key]);
      matched += 1;
    }
  });
  if (matched === 0) {
    const keys = ["image_in", "video_in", "dynamically_loaded_tools"];
    const switches = officialCapSwitches(dialog);
    keys.forEach((key, index) => {
      if (switches[index] && Object.hasOwn(targets, key)) setSwitchOn(switches[index], targets[key]);
    });
  }
}

function readModelRevision(model) {
  return typeof model?.revision === "string" && model.revision.trim() ? model.revision : undefined;
}

function hasInvalidExplicitRevision(model) {
  if (!model) return false;
  return model.revision === null || (typeof model.revision === "string" && !model.revision.trim());
}

function readModelRevisionPair(model) {
  const expectedRevision = readModelRevision(model);
  const originalModelId = typeof model?.modelId === "string" && model.modelId.trim()
    ? model.modelId.trim()
    : undefined;
  return expectedRevision !== undefined && originalModelId
    ? { expectedRevision, originalModelId }
    : null;
}

function readPendingRevisionPair(pending) {
  if (!pending || typeof pending !== "object") return null;
  const expectedRevision = typeof pending.expectedRevision === "string" && pending.expectedRevision.trim()
    ? pending.expectedRevision
    : undefined;
  const originalModelId = typeof pending.originalModelId === "string" && pending.originalModelId.trim()
    ? pending.originalModelId.trim()
    : undefined;
  return expectedRevision !== undefined && originalModelId
    ? { expectedRevision, originalModelId }
    : null;
}

function readPendingOutputSize(pending) {
  if (!pending || typeof pending !== "object" || !Object.hasOwn(pending, "max_output_size")) return undefined;
  const val = pending.max_output_size;
  if (val === null) return null;
  if (typeof val === "number" && Number.isSafeInteger(val) && val > 0) return val;
  return undefined;
}

function isOfficialCancelButton(node) {
  if (!node || inOwnPanel(node)) return false;
  if (node.classList?.contains?.("ui-dialog__close")) return true;
  if (node.classList?.contains?.("ui-button--primary")) return false;
  return Boolean(node.closest?.(".ui-dialog__foot"))
    && /^(取消|关闭|Cancel|Close)$/i.test(String(node.textContent || "").trim());
}

function isOfficialCancelTarget(dialogEl, target) {
  if (!target || inOwnPanel(target)) return false;
  const closeBtn = dialogEl.querySelector?.(".ui-dialog__close");
  if (closeBtn && (target === closeBtn || target.closest?.(".ui-dialog__close") === closeBtn)) return true;
  const btn = target.closest?.("button") || (target.tagName === "BUTTON" ? target : null);
  return Boolean(btn && isOfficialCancelButton(btn));
}

function findOfficialCancelButtons(dialogEl) {
  const buttons = [];
  const closeBtn = dialogEl.querySelector?.(".ui-dialog__close");
  if (closeBtn && !inOwnPanel(closeBtn)) buttons.push(closeBtn);
  const foot = dialogEl.querySelector?.(".ui-dialog__foot");
  for (const btn of (foot?.querySelectorAll?.("button") ?? [])) {
    if (isOfficialCancelButton(btn) && !buttons.includes(btn)) buttons.push(btn);
  }
  return buttons;
}

function nativeFieldsSignature(vals) {
  return JSON.stringify({
    model: vals.model,
    contextText: vals.contextText,
    outputText: vals.outputText,
    efforts: vals.efforts,
    image_in: vals.capStates.image_in,
    video_in: vals.capStates.video_in,
    dynamically_loaded_tools: vals.capStates.dynamically_loaded_tools,
  });
}

export function mountOfficialDialogPanel(ctx, dialogEl, options = {}) {
  const doc = dialogEl?.ownerDocument || globalThis.document;
  const store = options.store;
  if (!dialogEl || !doc || !store || dialogEl.querySelector?.(`[${PANEL_ATTR}]`)) return null;
  const initial = readOfficialDialogValues(dialogEl);
  if (!initial.pmadRoot || initial.inputs.length < 3) return null;

  const managed = Boolean(options.managed) || options.readonlyReason === "managed";
  if (!managed && options.providerId && String(options.providerId).startsWith("managed:")) return null;
  const providerId = managed ? "" : String(options.providerId || "").trim();
  const optionsReadonly = managed
    || Boolean(options.readonly)
    || options.readonlyReason === "registry"
    || Boolean(options.readonlyReason);
  const scopeKey = optionsReadonly ? "" : (options.newForm ? pendingScopeFor("") : pendingScopeFor(providerId));
  const disposers = [];
  const releaseStyles = acquireStyles(dialogEl, "dialog");
  disposers.push(releaseStyles);
  let disposed = false;
  let saving = false;
  let recovering = false;
  let refreshingBaseline = false;
  let autoRetriedBaseline = false;
  let baselineLoadFailed = false;
  let needsBaselineRecovery = false;
  let hadInitialPending = false;
  let hasSavedBaseline = false;
  let refreshEpoch = 0;
  let replayingOfficialConfirm = false;
  let effortWrite = Promise.resolve();
  let effortError = null;
  let lateReadonly = false;
  let lateReadonlyReason = "";
  let nativeTouched = false;
  let outputTouched = false;
  let pendingRevisionPair = null;
  let basePendingMaxOutput;
  let boundConfirm = null;
  let boundCancelButtons = [];
  const handledClickEvents = new WeakSet();
  const initialNativeSig = nativeFieldsSignature(initial);
  const sync = connectSync(doc.defaultView, store);
  disposers.push(sync.release);

  const root = createNode(doc, "section", "ekdp-mc-dialog-enhance");
  const live = () => !disposed
    && root.isConnected
    && dialogEl.isConnected !== false
    && dialogEl.querySelector?.(`[${PANEL_ATTR}]`) === root
    && isVisible(dialogEl);
  const rowValid = modelId => {
    if (options.rowContextInput && options.rowContextInput.isConnected === false) return false;
    if (typeof options.validateRow === "function" && !options.validateRow(modelId)) return false;
    return true;
  };
  let openingModel = null;
  let openingRevision;
  let openingHasInvalidRevision = false;
  let openingBaselineLimits = null;
  const currentReadonly = () => optionsReadonly || lateReadonly || Boolean(openingModel?.managed || openingModel?.readonly);
  const currentReadonlyText = () => {
    if (managed || openingModel?.managed || options.readonlyReason === "managed") {
      return "内置订阅供应商由官方托管，能力只读";
    }
    if (options.readonlyReason === "registry") {
      return "注册表（api.json）模型为只读，无法直接修改";
    }
    if (options.readonlyReason) return String(options.readonlyReason);
    if (lateReadonlyReason) return lateReadonlyReason;
    if (openingModel?.readonlyReason) return openingModel.readonlyReason;
    if (openingModel?.readonly || options.readonly) return "该模型为只读，无法直接修改";
    return "";
  };
  root.setAttribute(PANEL_ATTR, "1");
  root.setAttribute("aria-label", "扩展模型能力");
  const theme = ctx.ui?.theme?.()?.scheme === "dark" ? "dark" : "light";
  root.dataset.ekdpScheme = theme;
  disposers.push(observeTheme(ctx, root));

  const titleRow = createNode(doc, "div", "ekdp-mc-de-head");
  const heading = createNode(doc, "span", "ekdp-mc-de-title", "扩展能力与推荐（KimiCode+）");
  const presetBtn = button(doc, "ekdp-mc-de-chip", "按目录推荐填充", "fill-suggestion", () => void fillSuggestion());
  titleRow.append(heading, presetBtn);

  const thinkingRow = createNode(doc, "div", "ekdp-mc-de-row");
  thinkingRow.append(createNode(doc, "span", "ekdp-mc-de-label", "思考模式"));
  const thinkingPills = createNode(doc, "div", "ekdp-mc-de-pills");
  thinkingPills.classList.add("ekdp-mc-de-modes");
  thinkingPills.setAttribute("role", "group");
  thinkingPills.setAttribute("aria-label", "思考模式");
  const thinkingButtons = {};
  for (const [mode, label] of [["none", "关闭思考"], ["toggle", "可切换"], ["always", "始终思考"]]) {
    const btn = button(doc, "ekdp-mc-de-pill", label, `thinking-${mode}`, () => {
      if (currentReadonly() || saving || recovering) return;
      state.thinking = mode;
      state.dirty = true;
      if (mode !== "none" && state.currentEfforts().length === 0) {
        void applyEfforts(["low", "medium", "high"]);
      }
      renderState();
    });
    btn.setAttribute("data-ekdp-mc-thinking", mode);
    thinkingButtons[mode] = btn;
    thinkingPills.append(btn);
  }
  thinkingRow.append(thinkingPills);

  const effortRow = createNode(doc, "div", "ekdp-mc-de-row");
  effortRow.append(createNode(doc, "span", "ekdp-mc-de-label", "思考等级快捷预设"));
  const presetRow = createNode(doc, "div", "ekdp-mc-de-pills");
  for (const preset of EFFORT_PRESETS) {
    presetRow.append(button(doc, "ekdp-mc-de-chip", preset.label, `effort-preset-${preset.label}`, () => {
      if (!currentReadonly()) void applyEfforts(preset.values);
    }));
  }
  const tokenRow = createNode(doc, "div", "ekdp-mc-de-pills ekdp-mc-de-tokens");
  tokenRow.setAttribute("role", "group");
  tokenRow.setAttribute("aria-label", "逐项增减思考档位");
  presetRow.append(tokenRow);
  for (const token of STANDARD_EFFORTS) {
    const chip = button(doc, "ekdp-mc-de-chip ekdp-mc-de-chip--token", token, `effort-token-${token}`, () => {
      if (currentReadonly()) return;
      const cur = state.currentEfforts();
      const next = cur.includes(token) ? cur.filter(v => v !== token) : [...cur, token];
      void applyEfforts(next);
    });
    chip.setAttribute("data-ekdp-mc-effort-token", token);
    tokenRow.append(chip);
  }
  effortRow.append(presetRow);

  const effortInputsGrid = createNode(doc, "div", "ekdp-mc-de-grid2");
  const defaultWrap = createNode(doc, "div", "ekdp-mc-de-field");
  const defaultLabel = createNode(doc, "label", "ekdp-mc-de-label", "默认思考强度（只读）");
  const defaultInput = createNode(doc, "input", "ui-input ekdp-mc-de-input");
  defaultInput.type = "text";
  defaultInput.readOnly = true;
  defaultInput.disabled = true;
  defaultInput.setAttribute("aria-readonly", "true");
  defaultInput.placeholder = "未设置";
  defaultInput.setAttribute("aria-label", defaultLabel.textContent);
  defaultInput.setAttribute("data-ekdp-mc-default-effort", "1");
  defaultWrap.append(defaultLabel, defaultInput);

  const offWrap = createNode(doc, "div", "ekdp-mc-de-field");
  const offLabel = createNode(doc, "label", "ekdp-mc-de-label", "关闭思考强度值");
  const offInput = createNode(doc, "input", "ui-input ekdp-mc-de-input");
  offInput.type = "text";
  offInput.setAttribute("aria-label", offLabel.textContent);
  offInput.placeholder = "可选，例如 none / minimal";
  offInput.setAttribute("data-ekdp-mc-off-effort", "1");
  offInput.addEventListener("input", () => {
    if (currentReadonly() || saving || recovering) return;
    state.offEffort = offInput.value;
    state.dirty = true;
  });
  offWrap.append(offLabel, offInput);
  effortInputsGrid.append(defaultWrap, offWrap);

  const toolRow = createNode(doc, "div", "ekdp-mc-de-row");
  toolRow.append(createNode(doc, "span", "ekdp-mc-de-label", "工具调用"));
  const toolBtn = button(doc, "ekdp-mc-de-switch", "", "tool-use-toggle", () => {
    if (currentReadonly() || saving || recovering) return;
    state.toolUse = !state.toolUse;
    state.dirty = true;
    renderState();
  });
  toolBtn.setAttribute("role", "switch");
  toolBtn.setAttribute("aria-label", "工具调用");
  toolBtn.setAttribute("data-ekdp-mc-tool-use", "1");
  toolRow.append(toolBtn);

  const statusEl = createNode(doc, "p", "ekdp-mc-de-status");
  statusEl.setAttribute("role", "status");
  statusEl.setAttribute("data-ekdp-mc-dialog-status", "1");
  const actions = createNode(doc, "div", "ekdp-mc-de-actions");
  const saveBtn = button(doc, "ekdp-mc-d-primary", "保存能力并关闭弹窗", "save-dialog", () => void save({ closeAfter: true }));
  const recoverBtn = button(doc, "ekdp-mc-de-chip", "重新读取配置", "recover-baseline", () => void recoverBaseline());
  recoverBtn.hidden = true;
  recoverBtn.setAttribute("data-ekdp-mc-recover-baseline", "1");
  const hintEl = createNode(doc, "span", "ekdp-mc-de-hint", "点下方「保存」或官方「确定」会一并写入扩展字段");
  actions.append(saveBtn, recoverBtn, hintEl);

  root.append(titleRow, thinkingRow, effortRow, effortInputsGrid, toolRow, statusEl, actions);
  const body = dialogEl.querySelector?.(".ui-dialog__body") || initial.pmadRoot;
  body.append(root);

  const state = {
    thinking: "toggle",
    defaultEffort: "",
    offEffort: "",
    toolUse: true,
    dirty: false,
    effortsOverride: null,
    currentEfforts: null,
  };
  state.currentEfforts = () => {
    if (state.effortsOverride) return state.effortsOverride;
    return readOfficialDialogValues(dialogEl).efforts;
  };

  function currentModelId() {
    const vals = readOfficialDialogValues(dialogEl);
    return vals.model || initial.model;
  }

  function findModel(modelId = currentModelId()) {
    if (managed || !providerId || options.newForm) return null;
    const key = `${providerId}/${modelId}`;
    return store.receipts?.get?.(key) || store.snapshot?.byKey?.get?.(key) || null;
  }

  function snapshotHasRevisions() {
    const byKey = store.snapshot?.byKey;
    if (byKey && typeof byKey.values === "function") {
      for (const item of byKey.values()) {
        if (readModelRevision(item) !== undefined || hasInvalidExplicitRevision(item)) return true;
      }
    }
    if (store.receipts && typeof store.receipts.values === "function") {
      for (const item of store.receipts.values()) {
        if (readModelRevision(item) !== undefined || hasInvalidExplicitRevision(item)) return true;
      }
    }
    return false;
  }

  function isMissingRevision(model) {
    if (!model) return false;
    return readModelRevision(model) === undefined
      && (hasInvalidExplicitRevision(model) || snapshotHasRevisions());
  }

  function hasWriteBaseline() {
    if (hasSavedBaseline || hadInitialPending) return true;
    if (openingRevision !== undefined || pendingRevisionPair !== null) return true;
    if (openingModel && !openingHasInvalidRevision && !snapshotHasRevisions()) return true;
    return false;
  }

  function hasStartedEditing() {
    if (state.dirty || nativeTouched || outputTouched || state.effortsOverride !== null) return true;
    if (String(offInput.value ?? "") !== state.offEffort) return true;
    const vals = readOfficialDialogValues(dialogEl);
    if (vals.model !== initial.model) return true;
    if (nativeFieldsSignature(vals) !== initialNativeSig) return true;
    return false;
  }

  function canAutoRetryBaseline() {
    return !autoRetriedBaseline
      && !optionsReadonly
      && !options.newForm
      && Boolean(providerId)
      && typeof store.refresh === "function"
      && live()
      && !saving
      && !recovering
      && !currentReadonly()
      && !hasWriteBaseline()
      && !hasStartedEditing()
      && rowValid(initial.model);
  }

  function canOfferRecovery() {
    return needsBaselineRecovery
      && !optionsReadonly
      && !options.newForm
      && Boolean(providerId)
      && typeof store.refresh === "function"
      && !currentReadonly()
      && !hasWriteBaseline()
      && readOfficialDialogValues(dialogEl).model === initial.model;
  }

  function seedFromRecord(model, { isLate = false } = {}) {
    openingModel = model;
    const pending = scopeKey ? getPendingModel(scopeKey, currentModelId()) : null;
    const pendingPair = readPendingRevisionPair(pending);
    const sameOriginalPendingPair = pendingPair && pendingPair.originalModelId === initial.model ? pendingPair : null;
    const modelRevision = readModelRevision(model);
    openingRevision = sameOriginalPendingPair ? sameOriginalPendingPair.expectedRevision : modelRevision;
    openingHasInvalidRevision = sameOriginalPendingPair ? false : hasInvalidExplicitRevision(model);
    openingBaselineLimits = model
      ? {
          max_context_size: model.maxContextSize || undefined,
          max_output_size: model.maxOutputSize ?? null,
        }
      : null;
    pendingRevisionPair = pendingPair || readModelRevisionPair(model);
    basePendingMaxOutput = readPendingOutputSize(pending);
    const base = model || {};
    const nativeEffortsNow = readOfficialDialogValues(dialogEl).efforts;
    state.thinking = base.thinking || "toggle";
    if (isLate && nativeEffortsNow.length > 0 && state.thinking === "none") {
      state.thinking = "toggle";
    }
    state.defaultEffort = typeof base.defaultEffort === "string" ? base.defaultEffort : "";
    const baseOff = typeof base.offEffort === "string" ? base.offEffort.trim() : "";
    state.offEffort = baseOff;
    state.toolUse = base.knownCaps ? base.knownCaps.includes("tool_use") : true;
    if (pending) {
      if (pending.thinking) state.thinking = pending.thinking;
      if (typeof pending.off_effort === "string" && pending.off_effort.trim()) state.offEffort = pending.off_effort.trim();
      if (Array.isArray(pending.capabilities)) state.toolUse = pending.capabilities.includes("tool_use");
    }
    defaultInput.value = state.defaultEffort;
    offInput.value = state.offEffort;
    offInput.title = baseOff ? "已有关闭思考强度值不支持清空，仅可修改为非空值" : "";
  }

  hadInitialPending = Boolean(scopeKey ? getPendingModel(scopeKey, initial.model) : null);
  seedFromRecord(findModel());

  function applyEfforts(values) {
    if (disposed || saving || recovering || currentReadonly()) return;
    const clean = [...new Set(values.map(v => String(v).trim().toLowerCase()).filter(v => v && v !== "no"))];
    if (clean.length && state.thinking === "none") state.thinking = "toggle";
    state.effortsOverride = clean;
    state.dirty = true;
    renderState();
    const isActiveWrite = () => live() && !currentReadonly();
    effortWrite = effortWrite.then(async () => {
      if (!isActiveWrite() || state.effortsOverride !== clean) return;
      effortError = null;
      try {
        await writeOfficialEfforts(dialogEl, clean, isActiveWrite);
      } catch (error) {
        effortError = error;
        if (live()) {
          setTextIfChanged(statusEl, errorMessage(error));
          statusEl.dataset.tone = "error";
        }
      } finally {
        if (state.effortsOverride === clean) state.effortsOverride = null;
        if (live()) renderState();
      }
    });
    return effortWrite;
  }

  const onEffortInput = event => {
    if (!state.effortsOverride && !saving && event.target?.closest?.(".pmad-efforts")) effortError = null;
  };
  const onNativeFieldChange = event => {
    if (inOwnPanel(event?.target) || saving || recovering || state.effortsOverride) return;
    if (event?.target?.closest?.("input.ui-input, .pmad-efforts")) {
      nativeTouched = true;
      const currentInputs = officialInputList(dialogEl.querySelector?.(".pmad") || dialogEl);
      if (currentInputs[2] && event.target === currentInputs[2]) outputTouched = true;
      if (needsBaselineRecovery) renderState();
    }
  };
  const onNativeControlClick = event => {
    if (inOwnPanel(event?.target) || saving || recovering || state.effortsOverride) return;
    if (event?.target?.closest?.(".pmad-cap, [role=switch], .pmad-effort-remove, .pmad-efforts button")) {
      nativeTouched = true;
    }
  };
  initial.pmadRoot.addEventListener("input", onEffortInput);
  initial.pmadRoot.addEventListener("input", onNativeFieldChange, true);
  initial.pmadRoot.addEventListener("change", onNativeFieldChange, true);
  initial.pmadRoot.addEventListener("click", onNativeControlClick, true);
  disposers.push(() => {
    initial.pmadRoot.removeEventListener("input", onEffortInput);
    initial.pmadRoot.removeEventListener("input", onNativeFieldChange, true);
    initial.pmadRoot.removeEventListener("change", onNativeFieldChange, true);
    initial.pmadRoot.removeEventListener("click", onNativeControlClick, true);
  });

  function renderState() {
    const readOnly = currentReadonly();
    const busy = saving || recovering;
    for (const [mode, btn] of Object.entries(thinkingButtons)) {
      const selected = state.thinking === mode;
      btn.classList.toggle("is-selected", selected);
      btn.setAttribute("aria-pressed", String(selected));
      btn.disabled = readOnly || busy;
    }
    defaultInput.readOnly = true;
    defaultInput.disabled = true;
    offInput.disabled = readOnly || busy;
    toolBtn.setAttribute("aria-checked", String(Boolean(state.toolUse)));
    toolBtn.classList.toggle("is-on", Boolean(state.toolUse));
    toolBtn.textContent = state.toolUse ? "开启" : "关闭";
    toolBtn.disabled = readOnly || busy;
    presetBtn.disabled = readOnly || busy;
    for (const chip of presetRow.querySelectorAll("button")) chip.disabled = readOnly || busy;
    const isKnownSaved = !options.pendingOnly && !options.newForm && currentModelId() === initial.model && Boolean(openingModel || findModel());
    const showRecover = canOfferRecovery();
    recoverBtn.hidden = !showRecover;
    recoverBtn.disabled = !showRecover || busy || refreshingBaseline;
    recoverBtn.textContent = recovering ? "读取中…" : "重新读取配置";
    saveBtn.disabled = busy || readOnly;
    saveBtn.textContent = saving
      ? "保存中…"
      : (readOnly ? "只读模型仅作预览" : (isKnownSaved ? "保存能力并关闭弹窗" : "暂存并关闭"));
    saveBtn.hidden = readOnly;
    if (!readOnly) setTextIfChanged(hintEl, showRecover
      ? "先点重新读取配置，再保存当前修改"
      : (isKnownSaved
          ? "确认后保存模型能力。"
          : "点「暂存并关闭」或「确定」后，还需在供应商表单中点「保存」。"));
    if (readOnly) {
      hintEl.textContent = currentReadonlyText() || "该模型为只读，能力只读";
      setTextIfChanged(statusEl, hintEl.textContent);
    }
  }

  function buildEditFromDialog() {
    const vals = readOfficialDialogValues(dialogEl);
    const modelId = vals.model;
    if (!modelId) return { error: "模型 ID 不能为空。" };
    if (!rowValid(modelId) || (modelId !== initial.model && findModel(modelId))) {
      return { error: "模型 ID 重复或原表格行已变化，请重新核对。" };
    }
    const ctxParsed = parseTokenSize(vals.contextText);
    if (ctxParsed.error || ctxParsed.value === null || !Number.isSafeInteger(ctxParsed.value) || ctxParsed.value <= 0) {
      return { error: ctxParsed.error || "上下文长度需要为正整数。" };
    }
    const context = ctxParsed.value;
    const outputTrimmed = vals.outputText;
    const outputEdited = outputTouched || outputTrimmed !== initial.outputText;
    let output;
    if (outputEdited) {
      if (!outputTrimmed) {
        output = null;
      } else {
        const outParsed = parseTokenSize(outputTrimmed);
        if (outParsed.error || outParsed.value === null || !Number.isSafeInteger(outParsed.value) || outParsed.value <= 0) {
          return { error: outParsed.error || "最大输出长度需要为正整数，或留空。" };
        }
        output = outParsed.value;
      }
    } else if (outputTrimmed) {
      const outParsed = parseTokenSize(outputTrimmed);
      if (outParsed.error || outParsed.value === null || !Number.isSafeInteger(outParsed.value) || outParsed.value <= 0) {
        return { error: outParsed.error || "最大输出长度需要为正整数，或留空。" };
      }
      output = outParsed.value;
    } else if (basePendingMaxOutput !== undefined) {
      output = basePendingMaxOutput;
    } else if (openingModel?.maxOutputSize !== undefined) {
      output = openingModel.maxOutputSize;
    }
    if (typeof output === "number" && output > context) {
      return { error: "最大输出长度不能超过上下文长度。" };
    }
    const efforts = state.thinking === "none"
      ? []
      : [...new Set(state.currentEfforts().map(v => v.trim().toLowerCase()).filter(v => v && v !== "no"))];
    const model = openingModel;
    const customCaps = (model?.customCaps || []).filter(cap => !["image_in", "video_in", "dynamically_loaded_tools", "tool_use"].includes(cap));
    const caps = [];
    const dynTarget = vals.capStates.dynamically_loaded_tools !== undefined
      ? vals.capStates.dynamically_loaded_tools
      : model?.customCaps?.includes("dynamically_loaded_tools");
    if (vals.capStates.image_in !== undefined ? vals.capStates.image_in : model?.knownCaps?.includes("image_in")) caps.push("image_in");
    if (vals.capStates.video_in !== undefined ? vals.capStates.video_in : model?.knownCaps?.includes("video_in")) caps.push("video_in");
    if (dynTarget) customCaps.push("dynamically_loaded_tools");
    if (state.toolUse) caps.push("tool_use");
    if (state.thinking === "toggle") caps.push("thinking");
    if (state.thinking === "always") caps.push("always_thinking");
    const sameModelRecord = modelId === initial.model ? openingModel : null;
    const baseOffEffort = typeof sameModelRecord?.offEffort === "string" ? sameModelRecord.offEffort.trim() : "";
    const offEffort = state.offEffort.trim();
    if (baseOffEffort && !offEffort) {
      return { error: "已有的关闭思考强度值不支持清空，请保留或填写新的非空值。" };
    }
    const edit = {
      capabilities: [...new Set([...caps, ...customCaps])],
      thinking: state.thinking,
      support_efforts: efforts,
      max_context_size: context,
    };
    if (output !== undefined) edit.max_output_size = output;
    if (offEffort) edit.off_effort = offEffort;
    return { modelId, edit };
  }

  function findOfficialConfirm() {
    const foot = dialogEl.querySelector?.(".ui-dialog__foot");
    if (!foot) return null;
    const buttons = [...(foot.querySelectorAll?.("button") ?? [])];
    return buttons.find(btn => btn.classList?.contains?.("ui-button--primary"))
      || buttons.find(btn => /^(确定|确认|保存|Confirm|OK)$/i.test(String(btn.textContent || "").trim()))
      || (() => {
        const last = buttons[buttons.length - 1];
        return last && !/^(取消|关闭|Cancel|Close)$/i.test(String(last.textContent || "").trim()) ? last : null;
      })()
      || null;
  }

  function closeDialog({ syncOfficial = true } = {}) {
    if (typeof options.closeDialog === "function") {
      options.closeDialog({ syncOfficial });
      return;
    }
    const officialConfirm = syncOfficial ? findOfficialConfirm() : null;
    if (officialConfirm) {
      replayingOfficialConfirm = true;
      try {
        officialConfirm.click?.();
      } finally {
        replayingOfficialConfirm = false;
      }
      return;
    }
    dialogEl.querySelector?.(".ui-dialog__close")?.click?.();
  }

  function syncRowFields(edit) {
    if (options.rowContextInput && String(options.rowContextInput.value ?? "") !== String(edit.max_context_size)) {
      setNativeInputValue(options.rowContextInput, edit.max_context_size);
    }
  }

  async function save({ closeAfter = false } = {}) {
    if (saving || recovering || !live() || currentReadonly()) return false;
    saving = true;
    renderState();
    setTextIfChanged(statusEl, "");
    statusEl.dataset.tone = "neutral";
    let release;
    try {
      await effortWrite;
      if (!live() || currentReadonly()) return false;
      if (effortError && state.thinking !== "none") throw effortError;
      const built = buildEditFromDialog();
      if (built.error) throw new Error(built.error);
      const { modelId, edit } = built;
      const sameModel = modelId === initial.model;
      const known = sameModel ? openingModel : null;
      const latest = findModel(modelId);
      if (sameModel && (known?.readonly || known?.managed || latest?.readonly || latest?.managed)) {
        if (latest?.readonly || latest?.managed) {
          lateReadonly = true;
          lateReadonlyReason = latest.readonlyReason || (latest.managed ? "内置订阅供应商由官方托管，能力只读" : "该模型为只读，无法直接修改");
        }
        throw new Error(currentReadonlyText() || "该模型为只读，无法直接修改。");
      }
      const allowDirectFlow = !options.pendingOnly && !options.newForm && Boolean(providerId) && sameModel;
      const directMissingLateRevision = allowDirectFlow && !known && latest
        && (readModelRevision(latest) !== undefined || hasInvalidExplicitRevision(latest) || snapshotHasRevisions());
      const directMissingInitialLoad = allowDirectFlow && !known && !latest
        && (baselineLoadFailed || (refreshingBaseline && !store.snapshot?.loaded));
      const direct = allowDirectFlow && Boolean(known) && !known.readonly && !known.managed;
      const requiresRevision = direct && (openingHasInvalidRevision
        || readModelRevision(latest) !== undefined
        || hasInvalidExplicitRevision(latest)
        || snapshotHasRevisions());
      const directMissingOpeningRevision = direct && requiresRevision && openingRevision === undefined;
      if (directMissingLateRevision || directMissingInitialLoad || directMissingOpeningRevision) {
        if (!hasWriteBaseline()) {
          needsBaselineRecovery = true;
          setTextIfChanged(
            statusEl,
            typeof store.refresh === "function"
              ? "暂未读到当前配置，内容已保留，请先点重新读取配置再保存"
              : "暂未读到当前配置，内容已保留，请刷新后再试",
          );
        } else {
          setTextIfChanged(
            statusEl,
            hadInitialPending
              ? "已有旧修改记录，不能直接覆盖，请核对后再保存"
              : "当前配置状态不完整，内容已保留，请刷新后再试",
          );
        }
        statusEl.dataset.tone = "error";
        return false;
      }
      const key = `${providerId}/${modelId}`;
      if (direct && store.lock) {
        release = store.lock([key]);
        if (!release) throw new Error("该模型正在保存，请稍后重试。");
      }

      // Disabling thinking clears the effort list.
      // Keep the native row in sync even when no preset was clicked.
      const vals = readOfficialDialogValues(dialogEl);
      const outputEdited = outputTouched || vals.outputText !== initial.outputText;
      setNativeInputValue(vals.inputs[1], edit.max_context_size);
      if (edit.max_output_size !== undefined && (outputEdited || initial.outputText)) {
        setNativeInputValue(vals.inputs[2], edit.max_output_size ?? "");
      }
      await writeOfficialEfforts(dialogEl, edit.support_efforts, () => live() && !currentReadonly());
      if (!live() || currentReadonly()) return false;
      if (!rowValid(modelId)) throw new Error("原表格行已变化，请重新核对。");
      const unchanged = () => {
        const current = buildEditFromDialog();
        return !current.error && current.modelId === modelId && JSON.stringify(current.edit) === JSON.stringify(edit);
      };
      if (!unchanged()) throw new Error("模型信息已变化，请重新确认。");
      if (direct) {
        const latestAfterWrite = findModel(modelId);
        if (latestAfterWrite?.readonly || latestAfterWrite?.managed) {
          lateReadonly = true;
          lateReadonlyReason = latestAfterWrite.readonlyReason || "该模型为只读，无法直接修改";
          throw new Error(currentReadonlyText());
        }
        const directEdit = { ...edit, dynamic_tools: edit.capabilities.includes("dynamically_loaded_tools") };
        const expectedLimits = openingBaselineLimits || {
          max_context_size: openingModel?.maxContextSize || undefined,
          max_output_size: openingModel?.maxOutputSize ?? null,
        };
        const entry = { model: key, edit: directEdit, expectedLimits };
        if (openingRevision !== undefined) entry.expectedRevision = openingRevision;
        const saved = await store.save(providerId, [entry], false);
        const savedRecord = saved?.get?.(key);
        if (!savedRecord) {
          throw new Error("未读回已保存的模型记录，请刷新核对后重试。");
        }
        if (!live()) {
          if (store.refresh) void sync.saved();
          return false;
        }
        openingModel = savedRecord;
        const nextRevision = readModelRevision(savedRecord);
        if (nextRevision !== undefined) {
          openingRevision = nextRevision;
          openingHasInvalidRevision = false;
        } else if (openingRevision !== undefined || hasInvalidExplicitRevision(savedRecord)) {
          openingRevision = undefined;
          openingHasInvalidRevision = true;
        }
        openingBaselineLimits = {
          max_context_size: savedRecord.maxContextSize || undefined,
          max_output_size: savedRecord.maxOutputSize ?? null,
        };
        pendingRevisionPair = readModelRevisionPair(savedRecord);
        basePendingMaxOutput = undefined;
        hasSavedBaseline = true;
        baselineLoadFailed = false;
        needsBaselineRecovery = false;
        deletePendingModel(scopeKey, modelId);
        if (store.refresh) void sync.saved();
        if (!rowValid(modelId) || !unchanged()) throw new Error("保存时表单已变化，请重新确认。");
        setTextIfChanged(statusEl, "已保存并读回核对，下次使用此模型对话时生效。");
      } else {
        if (modelId !== initial.model) deletePendingModel(scopeKey, initial.model);
        // Positive limits are already committed by Vue's confirm handler.
        // Never replay their old values over a later edit in the outer form.
        const pending = { ...edit };
        delete pending.max_context_size;
        if (outputEdited) {
          if (vals.outputText) delete pending.max_output_size;
          else pending.max_output_size = null;
        } else if (initial.outputText) {
          delete pending.max_output_size;
        } else if (basePendingMaxOutput !== undefined) {
          pending.max_output_size = basePendingMaxOutput;
        } else {
          delete pending.max_output_size;
        }
        if (pendingRevisionPair) {
          pending.expectedRevision = pendingRevisionPair.expectedRevision;
          pending.originalModelId = pendingRevisionPair.originalModelId;
        } else {
          delete pending.expectedRevision;
          delete pending.originalModelId;
        }
        if (!initial.efforts.length && !edit.support_efforts.length && !state.dirty && !openingModel?.supportEfforts?.length) delete pending.support_efforts;
        setPendingModel(scopeKey, modelId, pending);
        hasSavedBaseline = true;
        baselineLoadFailed = false;
        needsBaselineRecovery = false;
        options.onPendingApplied?.(edit, modelId);
        setTextIfChanged(statusEl, "已备好该模型能力，将随供应商表单「保存」一并生效。");
      }
      syncRowFields(edit);
      statusEl.dataset.tone = "ok";
      state.dirty = false;
      if (closeAfter) closeDialog({ syncOfficial: true });
      return true;
    } catch (cause) {
      if (!disposed) {
        setTextIfChanged(statusEl, `保存失败：${errorMessage(cause)}`);
        statusEl.dataset.tone = "error";
      }
      return false;
    } finally {
      release?.();
      saving = false;
      if (!disposed) renderState();
    }
  }

  async function fillSuggestion() {
    if (saving || recovering || disposed || currentReadonly()) return;
    const modelId = currentModelId();
    if (!modelId) return;
    presetBtn.disabled = true;
    setTextIfChanged(statusEl, "正在查询模型库推荐…");
    statusEl.dataset.tone = "neutral";
    try {
      const suggestion = await loadModelSuggestion(ctx.core, {
        provider: providerId,
        modelId,
        qualifiedKey: providerId ? `${providerId}/${modelId}` : modelId,
      });
      if (!live() || saving || recovering || currentReadonly() || modelId !== currentModelId() || !rowValid(modelId)) return;
      if (!suggestion || Object.keys(suggestion).length === 0) {
        setTextIfChanged(statusEl, "模型库暂未收录该模型，可手动选择下方思考等级或能力。");
        return;
      }
      const patch = suggestionToPendingEdit(suggestion);
      const currentVals = readOfficialDialogValues(dialogEl);
      if (patch.max_context_size && currentVals.inputs[1]) setNativeInputValue(currentVals.inputs[1], patch.max_context_size);
      if (patch.max_output_size !== undefined && currentVals.inputs[2]) {
        const nextOutput = patch.max_output_size || "";
        if (String(currentVals.inputs[2].value ?? "") !== String(nextOutput)) outputTouched = true;
        setNativeInputValue(currentVals.inputs[2], nextOutput);
      }
      if (patch.thinking) state.thinking = patch.thinking;
      if (typeof suggestion.image_in === "boolean" || typeof suggestion.video_in === "boolean" || typeof suggestion.dynamically_loaded_tools === "boolean") {
        const currentCaps = readOfficialCapabilities(dialogEl);
        writeOfficialCapabilities(dialogEl, {
          image_in: typeof suggestion.image_in === "boolean" ? suggestion.image_in : currentCaps.image_in,
          video_in: typeof suggestion.video_in === "boolean" ? suggestion.video_in : currentCaps.video_in,
          dynamically_loaded_tools: typeof suggestion.dynamically_loaded_tools === "boolean" ? suggestion.dynamically_loaded_tools : currentCaps.dynamically_loaded_tools,
        });
      }
      if (typeof suggestion.tool_use === "boolean") {
        state.toolUse = suggestion.tool_use;
      }
      if (Array.isArray(patch.support_efforts) && state.thinking !== "none") {
        await applyEfforts(patch.support_efforts);
      } else if (state.thinking === "none") {
        await applyEfforts([]);
      }
      if (!live() || currentReadonly() || effortError || saving || recovering || modelId !== currentModelId() || !rowValid(modelId)) return;
      state.dirty = true;
      renderState();
      setTextIfChanged(statusEl, `已填入${suggestion._sourceLabel || "模型库"}的建议，请核对后确认。`);
      statusEl.dataset.tone = "ok";
    } catch (cause) {
      if (!disposed) {
        setTextIfChanged(statusEl, `查询推荐失败：${errorMessage(cause)}`);
        statusEl.dataset.tone = "error";
      }
    } finally {
      if (!disposed) presetBtn.disabled = currentReadonly() || saving || recovering;
    }
  }

  async function runInitialBaselineLoad({ isRetry = false } = {}) {
    if (refreshingBaseline || recovering || !live() || saving || currentReadonly()) return;
    const epoch = ++refreshEpoch;
    refreshingBaseline = true;
    renderState();
    let failed = false;
    try {
      failed = await store.refresh() === false || Boolean(store.snapshot?.error);
    } catch {
      failed = true;
    } finally {
      if (epoch === refreshEpoch) refreshingBaseline = false;
    }
    if (disposed || epoch !== refreshEpoch || !live() || saving || currentReadonly()) return;
    if (readOfficialDialogValues(dialogEl).model !== initial.model || !rowValid(initial.model)) {
      renderState();
      return;
    }

    const refreshed = findModel(initial.model);
    if (refreshed?.readonly || refreshed?.managed) {
      lateReadonly = true;
      lateReadonlyReason = refreshed.readonlyReason || (refreshed.managed ? "内置订阅供应商由官方托管，能力只读" : "该模型为只读，无法直接修改");
      baselineLoadFailed = false;
      needsBaselineRecovery = false;
      renderState();
      return;
    }

    const missingRev = isMissingRevision(refreshed);
    const unresolvedSnapshot = failed || !store.snapshot?.loaded;
    const missingDirectModel = !refreshed && !options.pendingOnly;
    const incomplete = unresolvedSnapshot || missingRev || missingDirectModel;

    if (!incomplete && refreshed) {
      baselineLoadFailed = false;
      if (!hasWriteBaseline() && !hasStartedEditing()) {
        seedFromRecord(refreshed, { isLate: true });
        needsBaselineRecovery = false;
        renderState();
        return;
      }
      if (!hasWriteBaseline() && (readModelRevision(refreshed) !== undefined || hasInvalidExplicitRevision(refreshed) || snapshotHasRevisions())) {
        needsBaselineRecovery = true;
      }
      renderState();
      return;
    }

    if (!incomplete && !refreshed) {
      baselineLoadFailed = false;
      needsBaselineRecovery = false;
      renderState();
      return;
    }

    if (!isRetry && canAutoRetryBaseline()) {
      autoRetriedBaseline = true;
      void runInitialBaselineLoad({ isRetry: true });
      return;
    }

    if (unresolvedSnapshot) {
      baselineLoadFailed = true;
      if (!hasWriteBaseline()) needsBaselineRecovery = true;
    } else if (missingRev) {
      if (!hasWriteBaseline()) needsBaselineRecovery = true;
    } else {
      baselineLoadFailed = false;
      needsBaselineRecovery = false;
    }
    if (canOfferRecovery() && !statusEl.textContent) {
      setTextIfChanged(statusEl, "暂未读到当前配置，内容已保留，点重新读取配置后再保存");
      statusEl.dataset.tone = "error";
    }
    renderState();
  }

  async function recoverBaseline() {
    if (recovering || refreshingBaseline || saving || !live() || currentReadonly()) return false;
    if (!canOfferRecovery()) return false;
    const epoch = ++refreshEpoch;
    recovering = true;
    renderState();
    setTextIfChanged(statusEl, "正在重新读取配置…");
    statusEl.dataset.tone = "neutral";
    let failed = false;
    try {
      failed = await store.refresh() === false || Boolean(store.snapshot?.error);
    } catch {
      failed = true;
    } finally {
      if (epoch === refreshEpoch) recovering = false;
    }
    if (disposed || epoch !== refreshEpoch || !live() || saving || currentReadonly()) return false;
    if (readOfficialDialogValues(dialogEl).model !== initial.model || !rowValid(initial.model)) {
      renderState();
      return false;
    }
    if (hasWriteBaseline()) {
      needsBaselineRecovery = false;
      renderState();
      return false;
    }
    if (failed) {
      baselineLoadFailed = true;
      needsBaselineRecovery = true;
      setTextIfChanged(statusEl, "重新读取失败，编辑内容已保留，请稍后再试");
      statusEl.dataset.tone = "error";
      renderState();
      return false;
    }
    const refreshed = findModel(initial.model);
    if (!refreshed) {
      if (!store.snapshot?.loaded) {
        baselineLoadFailed = true;
        needsBaselineRecovery = true;
        setTextIfChanged(statusEl, "仍未读到当前配置，编辑内容已保留，请稍后再试");
        statusEl.dataset.tone = "error";
      } else {
        baselineLoadFailed = false;
        needsBaselineRecovery = false;
        setTextIfChanged(statusEl, "当前模型尚未保存，编辑内容已保留，可继续暂存");
        statusEl.dataset.tone = "neutral";
      }
      renderState();
      return false;
    }
    if (refreshed.readonly || refreshed.managed) {
      lateReadonly = true;
      lateReadonlyReason = refreshed.readonlyReason || (refreshed.managed ? "内置订阅供应商由官方托管，能力只读" : "该模型为只读，无法直接修改");
      baselineLoadFailed = false;
      needsBaselineRecovery = false;
      renderState();
      return false;
    }
    const nextRevision = readModelRevision(refreshed);
    if (nextRevision === undefined && (hasInvalidExplicitRevision(refreshed) || snapshotHasRevisions())) {
      needsBaselineRecovery = true;
      setTextIfChanged(statusEl, "仍未读到最新配置，编辑内容已保留，请稍后再试");
      statusEl.dataset.tone = "error";
      renderState();
      return false;
    }
    const edited = hasStartedEditing();
    if (!edited) {
      seedFromRecord(refreshed, { isLate: true });
    } else {
      openingModel = refreshed;
      openingRevision = nextRevision;
      openingHasInvalidRevision = hasInvalidExplicitRevision(refreshed);
      openingBaselineLimits = {
        max_context_size: refreshed.maxContextSize || undefined,
        max_output_size: refreshed.maxOutputSize ?? null,
      };
      if (!pendingRevisionPair && !hadInitialPending) {
        pendingRevisionPair = readModelRevisionPair(refreshed);
      }
      state.defaultEffort = typeof refreshed.defaultEffort === "string" ? refreshed.defaultEffort : "";
      defaultInput.value = state.defaultEffort;
      const baseOff = typeof refreshed.offEffort === "string" ? refreshed.offEffort.trim() : "";
      offInput.title = baseOff ? "已有关闭思考强度值不支持清空，仅可修改为非空值" : "";
    }
    baselineLoadFailed = false;
    needsBaselineRecovery = false;
    setTextIfChanged(
      statusEl,
      edited ? "已读回当前配置，编辑内容已保留，核对后再点保存" : "已读回当前配置，可继续编辑并保存",
    );
    statusEl.dataset.tone = "ok";
    renderState();
    return true;
  }

  function markEventHandled(event) {
    if (!event || typeof event !== "object") return false;
    if (handledClickEvents.has(event)) return true;
    handledClickEvents.add(event);
    return false;
  }

  function disposePanel() {
    if (disposed) return;
    disposed = true;
    refreshEpoch += 1;
    recovering = false;
    refreshingBaseline = false;
    autoRetriedBaseline = false;
    baselineLoadFailed = false;
    needsBaselineRecovery = false;
    hadInitialPending = false;
    hasSavedBaseline = false;
    state.dirty = false;
    state.effortsOverride = null;
    effortError = null;
    openingModel = null;
    openingRevision = undefined;
    openingHasInvalidRevision = false;
    openingBaselineLimits = null;
    pendingRevisionPair = null;
    basePendingMaxOutput = undefined;
    outputTouched = false;
    nativeTouched = false;
    lateReadonly = false;
    lateReadonlyReason = "";
    if (boundConfirm) {
      boundConfirm.removeEventListener?.("click", onOfficialConfirm, true);
      boundConfirm = null;
    }
    for (const btn of boundCancelButtons.splice(0)) {
      btn.removeEventListener?.("click", onOfficialCancel, true);
    }
    for (const dispose of disposers.splice(0)) {
      try { dispose?.(); } catch { /* ignore */ }
    }
    root.remove();
  }

  function onOfficialCancel() {
    if (replayingOfficialConfirm || disposed) return;
    disposePanel();
  }

  function onOfficialConfirm(event) {
    if (replayingOfficialConfirm || !live() || currentReadonly()) return;
    if (markEventHandled(event)) return;
    const currentVals = readOfficialDialogValues(dialogEl);
    const renamed = currentVals.model !== initial.model;
    const changedNative = options.pendingOnly && nativeFieldsSignature(currentVals) !== initialNativeSig;
    if (!saving && !recovering && !state.dirty && state.effortsOverride === null && !changedNative && !renamed) return;
    event.preventDefault?.();
    event.stopImmediatePropagation?.();
    void save({ closeAfter: true });
  }

  function syncFooterBindings() {
    const nextConfirm = findOfficialConfirm();
    if (nextConfirm !== boundConfirm) {
      boundConfirm?.removeEventListener?.("click", onOfficialConfirm, true);
      boundConfirm = nextConfirm;
      boundConfirm?.addEventListener?.("click", onOfficialConfirm, true);
    }
    const nextCancelButtons = findOfficialCancelButtons(dialogEl);
    for (const btn of boundCancelButtons) {
      if (!nextCancelButtons.includes(btn)) btn.removeEventListener?.("click", onOfficialCancel, true);
    }
    for (const btn of nextCancelButtons) {
      if (!boundCancelButtons.includes(btn)) btn.addEventListener?.("click", onOfficialCancel, true);
    }
    boundCancelButtons = nextCancelButtons;
  }

  const onDialogClickCapture = event => {
    if (replayingOfficialConfirm || disposed || inOwnPanel(event?.target)) return;
    if (isOfficialCancelTarget(dialogEl, event?.target)) {
      onOfficialCancel();
      return;
    }
    const confirmBtn = findOfficialConfirm();
    if (confirmBtn && (event?.target === confirmBtn || event?.target?.closest?.("button") === confirmBtn)) {
      onOfficialConfirm(event);
    }
  };
  dialogEl.addEventListener?.("click", onDialogClickCapture, true);
  disposers.push(() => dialogEl.removeEventListener?.("click", onDialogClickCapture, true));
  syncFooterBindings();

  renderState();
  const canBaselineRefresh = !optionsReadonly && !options.newForm && Boolean(providerId) && typeof store.refresh === "function";
  if (canBaselineRefresh) {
    if (!store.snapshot?.loaded) {
      void runInitialBaselineLoad({ isRetry: false });
    } else if (isMissingRevision(openingModel) && canAutoRetryBaseline()) {
      autoRetriedBaseline = true;
      void runInitialBaselineLoad({ isRetry: true });
    }
  }

  return {
    node: root,
    providerId,
    managed,
    readonly: optionsReadonly,
    readonlyReason: String(options.readonlyReason || ""),
    newForm: Boolean(options.newForm),
    rowContextInput: options.rowContextInput || null,
    get disposed() { return disposed; },
    get isRenamed() { return readOfficialDialogValues(dialogEl).model !== initial.model; },
    get dirty() { return state.dirty; },
    get isSaving() { return saving; },
    get isRecovering() { return recovering; },
    syncFooterBindings,
    buildEdit: buildEditFromDialog,
    recoverBaseline,
    save,
    dispose: disposePanel,
  };
}

export function isOfficialModelDialog(node) {
  if (!node || node.nodeType !== 1) return false;
  if (node.getAttribute?.("data-ekdp-mc-ignore") === "1") return false;
  return Boolean(node.querySelector?.(".pmad"));
}

export function mountModelDialogWatcher(ctx, store, resolveProviderIdForDialog) {
  const doc = globalThis.document;
  if (!doc || typeof doc.querySelectorAll !== "function") return () => {};
  const active = new Map();
  let timer = null;
  let disposed = false;

  function scan() {
    if (disposed) return;
    const panels = new Set();
    const dialogNodes = doc.querySelectorAll(".ui-dialog");
    for (const dialogEl of dialogNodes) {
      if (!isOfficialModelDialog(dialogEl) || !isVisible(dialogEl)) continue;
      const title = dialogEl.querySelector?.(".ui-dialog__title")?.textContent || "";
      if (!/模型配置|模型设置|Model settings|Model configuration/i.test(title) && !dialogEl.classList?.contains?.("pmad-panel")) continue;
      panels.add(dialogEl);
    }
    for (const [el, handle] of [...active.entries()]) {
      const baseStale = !panels.has(el)
        || handle.disposed
        || !handle.node.isConnected
        || Boolean(handle.rowContextInput && handle.rowContextInput.isConnected === false);
      if (baseStale) {
        handle.dispose();
        active.delete(el);
        continue;
      }
      if (handle.isRenamed) {
        handle.syncFooterBindings?.();
        continue;
      }
      const info = resolveProviderIdForDialog?.(el);
      const infoManaged = info ? (Boolean(info.managed) || info.readonlyReason === "managed") : false;
      const infoProviderId = infoManaged ? "" : String(info?.providerId || "").trim();
      const infoReadonly = info ? (infoManaged || Boolean(info.readonly) || info.readonlyReason === "registry" || Boolean(info.readonlyReason)) : false;
      const stale = !info
        || info.skip
        || infoProviderId !== handle.providerId
        || infoManaged !== handle.managed
        || infoReadonly !== handle.readonly
        || String(info.readonlyReason || "") !== handle.readonlyReason
        || Boolean(info.newForm) !== handle.newForm
        || (info.rowContextInput && handle.rowContextInput && info.rowContextInput !== handle.rowContextInput);
      if (stale) {
        handle.dispose();
        active.delete(el);
      } else {
        handle.syncFooterBindings?.();
      }
    }
    for (const el of panels) {
      if (active.has(el)) continue;
      const info = resolveProviderIdForDialog?.(el);
      if (!info || info.skip) continue;
      const handle = mountOfficialDialogPanel(ctx, el, { store, ...info });
      if (handle) active.set(el, handle);
    }
  }

  function scheduleScan() {
    if (disposed || timer !== null) return;
    timer = setTimeout(() => {
      timer = null;
      scan();
    }, 0);
  }

  const win = globalThis.window;
  const Observer = win?.MutationObserver || globalThis.MutationObserver;
  let observer = null;
  if (typeof Observer === "function" && (doc.body || doc)) {
    const selector = ".ui-dialog, .pmad, .pf, .pmt";
    const relevant = node => node?.nodeType === 1 && (node.matches?.(selector) || node.querySelector?.(selector));
    observer = new Observer(records => {
      if (records.some(record => {
        if (record.type === "attributes") return relevant(record.target);
        if (inOwnPanel(record.target)) return false;
        if (record.target?.closest?.(".ui-dialog, .pf")) return true;
        return [...record.addedNodes, ...record.removedNodes].some(relevant);
      })) scheduleScan();
    });
    observer.observe(doc.body || doc, { childList: true, subtree: true, attributes: true,
      attributeFilter: ["hidden", "aria-hidden", "style"] });
  }
  const onClick = event => {
    if (!event.target || event.target.closest?.(".pmt-actions, .ui-dialog__foot, .ui-dialog__close")) scheduleScan();
  };
  const unsubscribe = store?.subscribe?.(change => {
    if (change?.type === "snapshot") scheduleScan();
  });
  doc.addEventListener?.("click", onClick, true);
  scheduleScan();

  return () => {
    disposed = true;
    if (timer !== null) clearTimeout(timer);
    timer = null;
    unsubscribe?.();
    observer?.disconnect?.();
    doc.removeEventListener?.("click", onClick, true);
    for (const handle of active.values()) handle.dispose();
    active.clear();
  };
}
