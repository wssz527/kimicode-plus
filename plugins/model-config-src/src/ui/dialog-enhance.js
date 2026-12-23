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

export function mountOfficialDialogPanel(ctx, dialogEl, options = {}) {
  const doc = dialogEl?.ownerDocument || globalThis.document;
  const store = options.store;
  if (!dialogEl || !doc || !store || dialogEl.querySelector?.(`[${PANEL_ATTR}]`)) return null;
  const initial = readOfficialDialogValues(dialogEl);
  if (!initial.pmadRoot || initial.inputs.length < 3) return null;

  const managed = Boolean(options.managed) || options.readonlyReason === "managed";
  if (!managed && options.providerId && String(options.providerId).startsWith("managed:")) return null;
  const providerId = managed ? "" : String(options.providerId || "").trim();
  const scopeKey = managed ? "" : (options.newForm ? pendingScopeFor("") : pendingScopeFor(providerId));
  const disposers = [];
  const releaseStyles = acquireStyles(dialogEl, "dialog");
  disposers.push(releaseStyles);
  let disposed = false;
  let saving = false;
  let replayingOfficialConfirm = false;
  let effortWrite = Promise.resolve();
  let effortError = null;
  const sync = connectSync(doc.defaultView, store);
  disposers.push(sync.release);

  const root = createNode(doc, "section", "ekdp-mc-dialog-enhance");
  const live = () => !disposed && root.isConnected && isVisible(dialogEl);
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
  thinkingPills.setAttribute("role", "group");
  thinkingPills.setAttribute("aria-label", "思考模式");
  const thinkingButtons = {};
  for (const [mode, label] of [["none", "关闭思考"], ["toggle", "可切换"], ["always", "始终思考"]]) {
    const btn = button(doc, "ekdp-mc-de-pill", label, `thinking-${mode}`, () => {
      if (managed) return;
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

  const adaptiveRow = createNode(doc, "div", "ekdp-mc-de-row");
  adaptiveRow.append(createNode(doc, "span", "ekdp-mc-de-label", "自适应思考"));
  const adaptiveBtn = button(doc, "ekdp-mc-de-switch", "", "adaptive-toggle", () => {
    if (managed) return;
    state.adaptiveThinking = !state.adaptiveThinking;
    state.dirty = true;
    renderState();
  });
  adaptiveBtn.setAttribute("role", "switch");
  adaptiveBtn.setAttribute("data-ekdp-mc-adaptive", "1");
  adaptiveRow.append(adaptiveBtn);

  const effortRow = createNode(doc, "div", "ekdp-mc-de-row");
  effortRow.append(createNode(doc, "span", "ekdp-mc-de-label", "思考等级快捷预设"));
  const presetRow = createNode(doc, "div", "ekdp-mc-de-pills");
  for (const preset of EFFORT_PRESETS) {
    presetRow.append(button(doc, "ekdp-mc-de-chip", preset.label, `effort-preset-${preset.label}`, () => {
      if (!managed) void applyEfforts(preset.values);
    }));
  }
  for (const token of STANDARD_EFFORTS) {
    const chip = button(doc, "ekdp-mc-de-chip ekdp-mc-de-chip--token", token, `effort-token-${token}`, () => {
      if (managed) return;
      const cur = state.currentEfforts();
      const next = cur.includes(token) ? cur.filter(v => v !== token) : [...cur, token];
      void applyEfforts(next);
    });
    chip.setAttribute("data-ekdp-mc-effort-token", token);
    presetRow.append(chip);
  }
  effortRow.append(presetRow);

  const effortInputsGrid = createNode(doc, "div", "ekdp-mc-de-grid2");
  const defaultWrap = createNode(doc, "div", "ekdp-mc-de-field");
  const defaultLabel = createNode(doc, "label", "ekdp-mc-de-label", "默认思考强度");
  const defaultInput = createNode(doc, "input", "ui-input ekdp-mc-de-input");
  defaultInput.type = "text";
  defaultInput.placeholder = "可选，例如 high";
  defaultInput.setAttribute("data-ekdp-mc-default-effort", "1");
  defaultInput.addEventListener("input", () => {
    state.defaultEffort = defaultInput.value;
    state.dirty = true;
  });
  defaultWrap.append(defaultLabel, defaultInput);

  const offWrap = createNode(doc, "div", "ekdp-mc-de-field");
  const offLabel = createNode(doc, "label", "ekdp-mc-de-label", "关闭思考强度值");
  const offInput = createNode(doc, "input", "ui-input ekdp-mc-de-input");
  offInput.type = "text";
  offInput.placeholder = "可选，例如 none / minimal";
  offInput.setAttribute("data-ekdp-mc-off-effort", "1");
  offInput.addEventListener("input", () => {
    state.offEffort = offInput.value;
    state.dirty = true;
  });
  offWrap.append(offLabel, offInput);
  effortInputsGrid.append(defaultWrap, offWrap);

  const toolRow = createNode(doc, "div", "ekdp-mc-de-row");
  toolRow.append(createNode(doc, "span", "ekdp-mc-de-label", "工具调用 tool_use"));
  const toolBtn = button(doc, "ekdp-mc-de-switch", "", "tool-use-toggle", () => {
    if (managed) return;
    state.toolUse = !state.toolUse;
    state.dirty = true;
    renderState();
  });
  toolBtn.setAttribute("role", "switch");
  toolBtn.setAttribute("data-ekdp-mc-tool-use", "1");
  toolRow.append(toolBtn);

  const statusEl = createNode(doc, "p", "ekdp-mc-de-status");
  statusEl.setAttribute("role", "status");
  statusEl.setAttribute("data-ekdp-mc-dialog-status", "1");
  const actions = createNode(doc, "div", "ekdp-mc-de-actions");
  const saveBtn = button(doc, "ekdp-mc-d-primary", "保存能力并关闭弹窗", "save-dialog", () => void save({ closeAfter: true }));
  const hintEl = createNode(doc, "span", "ekdp-mc-de-hint", "点下方「保存」或官方「确定」会一并写入扩展字段");
  actions.append(saveBtn, hintEl);

  root.append(titleRow, thinkingRow, adaptiveRow, effortRow, effortInputsGrid, toolRow, statusEl, actions);
  const body = dialogEl.querySelector?.(".ui-dialog__body") || initial.pmadRoot;
  body.append(root);

  const state = {
    thinking: "toggle",
    adaptiveThinking: false,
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

  let openingModel;
  function seedFromRecord(model) {
    openingModel = model;
    const pending = scopeKey ? getPendingModel(scopeKey, currentModelId()) : null;
    const base = model || {};
    state.thinking = base.thinking || "toggle";
    state.adaptiveThinking = Boolean(base.adaptiveThinking);
    state.defaultEffort = typeof base.defaultEffort === "string" ? base.defaultEffort : "";
    state.offEffort = typeof base.offEffort === "string" ? base.offEffort : "";
    state.toolUse = base.knownCaps ? base.knownCaps.includes("tool_use") : true;
    if (pending) {
      if (pending.thinking) state.thinking = pending.thinking;
      if (typeof pending.adaptive_thinking === "boolean") state.adaptiveThinking = pending.adaptive_thinking;
      if (typeof pending.default_effort === "string") state.defaultEffort = pending.default_effort;
      if (typeof pending.off_effort === "string") state.offEffort = pending.off_effort;
      if (Array.isArray(pending.capabilities)) state.toolUse = pending.capabilities.includes("tool_use");
    }
    defaultInput.value = state.defaultEffort;
    offInput.value = state.offEffort;
  }

  seedFromRecord(findModel());

  function applyEfforts(values) {
    if (disposed || saving || managed) return;
    const clean = [...new Set(values.map(v => String(v).trim().toLowerCase()).filter(v => v && v !== "no"))];
    if (clean.length && state.thinking === "none") state.thinking = "toggle";
    state.effortsOverride = clean;
    state.dirty = true;
    renderState();
    effortWrite = effortWrite.then(async () => {
      if (!live() || state.effortsOverride !== clean) return;
      effortError = null;
      try {
        await writeOfficialEfforts(dialogEl, clean, live);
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
  initial.pmadRoot.addEventListener("input", onEffortInput);
  disposers.push(() => initial.pmadRoot.removeEventListener("input", onEffortInput));

  function renderState() {
    for (const [mode, btn] of Object.entries(thinkingButtons)) {
      const selected = state.thinking === mode;
      btn.classList.toggle("is-selected", selected);
      btn.setAttribute("aria-pressed", String(selected));
      btn.disabled = managed || saving;
    }
    adaptiveBtn.setAttribute("aria-checked", String(Boolean(state.adaptiveThinking)));
    adaptiveBtn.classList.toggle("is-on", Boolean(state.adaptiveThinking));
    adaptiveBtn.textContent = state.adaptiveThinking ? "开启" : "关闭";
    const adaptiveEnabled = !managed && state.thinking === "toggle";
    adaptiveBtn.disabled = !adaptiveEnabled || saving;
    adaptiveBtn.classList.toggle("is-disabled", !adaptiveEnabled);
    defaultInput.disabled = managed || saving;
    offInput.disabled = managed || saving;
    toolBtn.setAttribute("aria-checked", String(Boolean(state.toolUse)));
    toolBtn.classList.toggle("is-on", Boolean(state.toolUse));
    toolBtn.textContent = state.toolUse ? "开启" : "关闭";
    toolBtn.disabled = managed || saving;
    presetBtn.disabled = managed || saving;
    for (const chip of presetRow.querySelectorAll("button")) chip.disabled = managed || saving;
    saveBtn.disabled = saving;
    saveBtn.textContent = saving
      ? "保存中…"
      : (managed ? "官方托管模型仅作预览" : (findModel() ? "保存能力并关闭弹窗" : "暂存能力并关闭弹窗（随表单保存）"));
    saveBtn.hidden = managed;
    if (managed) {
      hintEl.textContent = "内置订阅供应商由官方托管，能力只读";
      setTextIfChanged(statusEl, hintEl.textContent);
    }
  }

  function buildEditFromDialog() {
    const vals = readOfficialDialogValues(dialogEl);
    const modelId = vals.model;
    if (!modelId) return { error: "模型 ID 不能为空。" };
    if ((options.validateRow && !options.validateRow(modelId)) || (modelId !== initial.model && findModel(modelId))) {
      return { error: "模型 ID 重复或原表格行已变化，请重新核对。" };
    }
    const ctxParsed = parseTokenSize(vals.contextText);
    if (ctxParsed.error || ctxParsed.value === null || !Number.isSafeInteger(ctxParsed.value) || ctxParsed.value <= 0) {
      return { error: ctxParsed.error || "上下文长度需要为正整数。" };
    }
    const context = ctxParsed.value;
    let output = null;
    if (vals.outputText) {
      const outParsed = parseTokenSize(vals.outputText);
      if (outParsed.error || outParsed.value === null || !Number.isSafeInteger(outParsed.value) || outParsed.value <= 0) {
        return { error: outParsed.error || "最大输出长度需要为正整数，或留空。" };
      }
      output = outParsed.value;
    }
    if (output !== null && output > context) {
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
    const defaultEffort = state.thinking === "none" ? "" : state.defaultEffort.trim().toLowerCase();
    if (defaultEffort && !efforts.includes(defaultEffort)) {
      efforts.push(defaultEffort);
    }
    const edit = {
      capabilities: [...new Set([...caps, ...customCaps])],
      thinking: state.thinking,
      support_efforts: efforts,
      max_context_size: context,
      max_output_size: output,
      default_effort: defaultEffort,
      off_effort: state.offEffort.trim(),
    };
    if (state.thinking === "toggle") edit.adaptive_thinking = Boolean(state.adaptiveThinking);
    return { modelId, edit };
  }

  function findOfficialConfirm() {
    const foot = dialogEl.querySelector?.(".ui-dialog__foot");
    if (!foot) return null;
    const buttons = [...(foot.querySelectorAll?.("button") ?? [])];
    return buttons.find(btn => btn.classList?.contains?.("ui-button--primary"))
      || buttons.find(btn => /^(确定|确认|保存|Confirm|OK)$/i.test(String(btn.textContent || "").trim()))
      || buttons[buttons.length - 1]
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
    if (saving || !live() || managed) return false;
    saving = true;
    renderState();
    setTextIfChanged(statusEl, "");
    statusEl.dataset.tone = "neutral";
    let release;
    try {
      await effortWrite;
      if (!live()) return false;
      if (effortError && state.thinking !== "none") throw effortError;
      const built = buildEditFromDialog();
      if (built.error) throw new Error(built.error);
      const { modelId, edit } = built;
      const known = modelId === initial.model && openingModel;
      const direct = !options.pendingOnly && !options.newForm && known && !known.readonly;
      const key = `${providerId}/${modelId}`;
      if (direct && store.lock) {
        release = store.lock([key]);
        if (!release) throw new Error("该模型正在保存，请稍后重试。");
      }

      // Default effort can extend the list, and disabling thinking clears it.
      // Keep the native row in sync even when no preset was clicked.
      const vals = readOfficialDialogValues(dialogEl);
      setNativeInputValue(vals.inputs[1], edit.max_context_size);
      setNativeInputValue(vals.inputs[2], edit.max_output_size ?? "");
      await writeOfficialEfforts(dialogEl, edit.support_efforts, live);
      if (!live()) return false;
      const unchanged = () => {
        const current = buildEditFromDialog();
        return current.modelId === modelId && JSON.stringify(current.edit) === JSON.stringify(edit);
      };
      if (!unchanged()) throw new Error("模型信息已变化，请重新确认。");
      if (direct) {
        const directEdit = { ...edit, dynamic_tools: edit.capabilities.includes("dynamically_loaded_tools") };
        const expectedLimits = {
          max_context_size: openingModel?.maxContextSize || undefined,
          max_output_size: openingModel?.maxOutputSize ?? null,
        };
        const saved = await store.save(providerId, [{ model: key, edit: directEdit, expectedLimits }], false);
        openingModel = saved?.get(key) ?? openingModel;
        deletePendingModel(scopeKey, modelId);
        if (store.refresh) void sync.saved();
        if (!live()) return false;
        if (!unchanged()) throw new Error("保存时表单已变化，请重新确认。");
        setTextIfChanged(statusEl, "已保存并读回核对，下次使用此模型对话时生效。");
      } else {
        if (modelId !== initial.model) deletePendingModel(scopeKey, initial.model);
        setPendingModel(scopeKey, modelId, edit);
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
    if (saving || disposed || managed) return;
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
      if (!live() || saving || modelId !== currentModelId()) return;
      if (!suggestion || Object.keys(suggestion).length === 0) {
        setTextIfChanged(statusEl, "模型库暂未收录该模型，可手动选择下方思考等级或能力。");
        return;
      }
      const patch = suggestionToPendingEdit(suggestion);
      if (patch.max_context_size && initial.inputs[1]) setNativeInputValue(initial.inputs[1], patch.max_context_size);
      if (patch.max_output_size !== undefined && initial.inputs[2]) setNativeInputValue(initial.inputs[2], patch.max_output_size || "");
      if (patch.thinking) state.thinking = patch.thinking;
      if (patch.adaptive_thinking !== undefined) state.adaptiveThinking = Boolean(patch.adaptive_thinking);
      if (typeof patch.default_effort === "string") {
        state.defaultEffort = patch.default_effort;
        defaultInput.value = patch.default_effort;
      }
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
      if (!live() || effortError || saving) return;
      state.dirty = true;
      renderState();
      setTextIfChanged(statusEl, `已按推荐填入（${suggestion._sourceLabel || "模型库"}），点「保存」或官方「确定」即可生效。`);
      statusEl.dataset.tone = "ok";
    } catch (cause) {
      if (!disposed) {
        setTextIfChanged(statusEl, `查询推荐失败：${errorMessage(cause)}`);
        statusEl.dataset.tone = "error";
      }
    } finally {
      if (!disposed) presetBtn.disabled = false;
    }
  }

  const officialConfirm = findOfficialConfirm();
  const onOfficialConfirm = event => {
    if (replayingOfficialConfirm || !live() || managed) return;
    if (!saving && !state.dirty && state.effortsOverride === null) return;
    event.preventDefault?.();
    event.stopImmediatePropagation?.();
    void save({ closeAfter: true });
  };
  if (officialConfirm) {
    officialConfirm.addEventListener("click", onOfficialConfirm, true);
    disposers.push(() => officialConfirm.removeEventListener("click", onOfficialConfirm, true));
  }

  renderState();
  if (!managed && !store.snapshot?.loaded && typeof store.refresh === "function") {
    void store.refresh().then(() => {
      if (!disposed && !state.dirty) {
        seedFromRecord(findModel());
        renderState();
      }
    }).catch(() => {});
  }

  return {
    node: root,
    get dirty() { return state.dirty; },
    get isSaving() { return saving; },
    buildEdit: buildEditFromDialog,
    save,
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const dispose of disposers.splice(0)) {
        try { dispose?.(); } catch { /* ignore */ }
      }
      root.remove();
    },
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
      if (!panels.has(el) || !handle.node.isConnected) {
        handle.dispose();
        active.delete(el);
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
