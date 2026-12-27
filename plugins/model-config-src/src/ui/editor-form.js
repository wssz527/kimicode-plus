import { KNOWN_CAPABILITIES, STANDARD_EFFORTS, THINKING_MODES } from "../model/models.js";
import { batchTemplate, computeDraftPatch, createDraftFromModel, describeChanges, describeReadback } from "../model/draft.js";
import { CONTEXT_PRESETS, MAX_SAFE_TOKENS, OUTPUT_PRESETS, parseTokenSize, tokenHint } from "../model/token-size.js";
import { applySuggestionToDraft, describeSuggestion, loadModelSuggestion } from "../services/suggestions.js";
import { createNode, errorMessage, setTextIfChanged } from "./dom.js";

export function button(doc, className, label, action, click) {
  const node = createNode(doc, "button", className, label);
  node.type = "button";
  if (action) node.setAttribute("data-ekdp-mc-action", action);
  if (click) node.addEventListener("click", click);
  return node;
}

function readExpectedRevision(model) {
  return typeof model?.revision === "string" && model.revision.trim() ? model.revision.trim() : undefined;
}

export function createEditorForm({ doc, core, store, model, keys, batch = false, stageOnly = false, valid, onSave, onChange = () => {}, onClose }) {
  let base = model;
  let draft = createDraftFromModel(base);
  if (batch) {
    draft.offEffortText = "";
    draft.offEffortTouched = false;
  }
  const initialRevisions = new Map();
  for (const key of keys) {
    const item = !batch && key === model?.qualifiedKey ? model : store?.snapshot?.byKey?.get?.(key);
    const rev = readExpectedRevision(item);
    if (rev !== undefined) initialRevisions.set(key, rev);
  }
  let patch;
  let revision = 0;
  let saving = false;
  let suggesting = false;
  let disposed = false;
  let pendingBase;
  let suggestionController;
  const composing = new Set();
  const node = createNode(doc, "div", "ekdp-mc-editor-form");
  const readonlyNotice = createNode(doc, "p", "ekdp-mc-d-meta ekdp-mc-readonly-reason");
  readonlyNotice.setAttribute("role", "status");
  node.append(readonlyNotice);
  const status = createNode(doc, "p", "ekdp-mc-d-status");
  status.setAttribute("role", "status");
  const preview = createNode(doc, "p", "ekdp-mc-d-meta ekdp-mc-change-preview");
  const source = createNode(doc, "p", "ekdp-mc-d-meta");
  source.setAttribute("role", "status");
  const readOnly = () => base.readonly;
  const editable = () => !readOnly() && !saving;
  const isCurrent = () => !disposed && node.isConnected && valid();
  const project = () => patch ??= batch ? batchTemplate(draft) : computeDraftPatch(base, draft);

  function report(text, tone = "") {
    setTextIfChanged(status, text);
    status.dataset.tone = tone;
  }

  function change(update) {
    if (!editable()) return;
    update();
    revision += 1;
    patch = null;
    if (suggesting) setTextIfChanged(source, "草稿已修改。本次目录结果不会覆盖编辑内容。");
    report("");
    render();
    onChange();
  }

  const controls = [];
  function pill(parent, label, attrs, selected, update, enabled = () => true) {
    const control = button(doc, "ekdp-mc-d-pill", label, "", () => {
      if (enabled()) change(update);
    });
    for (const [key, val] of Object.entries(attrs)) control.setAttribute(`data-${key}`, val);
    parent.append(control);
    controls.push({ control, selected, enabled });
    return control;
  }

  function group(label) {
    const row = createNode(doc, "div", "ekdp-mc-d-pills");
    row.setAttribute("role", "group");
    row.setAttribute("aria-label", label);
    return row;
  }

  const capTitle = "输入与调用能力";
  const capPills = group(capTitle);
  for (const cap of KNOWN_CAPABILITIES) {
    pill(capPills, cap.label, { kind: "capability", capability: cap.key }, () => draft.caps.has(cap.key), () => {
      if (draft.caps.has(cap.key)) draft.caps.delete(cap.key);
      else draft.caps.add(cap.key);
    });
  }
  const custom = createNode(doc, "p", "ekdp-mc-d-meta");
  const capSec = createNode(doc, "div", "ekdp-mc-d-sec");
  capSec.append(createNode(doc, "span", "ekdp-mc-d-label", capTitle), capPills,
    createNode(doc, "p", "ekdp-mc-d-meta", "开启图片输入后，此模型可读取对话里的图片。"), custom);

  const modes = group("思考模式");
  for (const mode of THINKING_MODES) {
    const control = pill(modes, mode.label, { kind: "mode", mode: mode.key }, () => draft.thinking === mode.key, () => {
      draft.thinking = mode.key;
    });
    control.title = mode.hint;
  }
  const efforts = group("支持的思考强度");
  const effortControls = new Set();
  function addEffortControls() {
    for (const effort of [...STANDARD_EFFORTS, ...base.supportEfforts, ...draft.efforts]) {
      if (effortControls.has(effort)) continue;
      effortControls.add(effort);
      pill(efforts, effort, { kind: "effort", effort }, () => draft.efforts.has(effort), () => {
        if (draft.efforts.has(effort)) draft.efforts.delete(effort);
        else draft.efforts.add(effort);
      }, () => draft.thinking !== "none");
    }
  }
  const defaultEffortInfo = createNode(doc, "p", "ekdp-mc-d-meta ekdp-mc-default-effort");
  defaultEffortInfo.setAttribute("data-ekdp-mc-info", "default-effort");
  const offEffortWrap = createNode(doc, "div", "ekdp-mc-d-off-effort");
  const offEffortLabel = createNode(doc, "span", "ekdp-mc-d-label", "关闭思考时使用的档位");
  const offEffortInput = createNode(doc, "input", "ekdp-mc-d-input");
  offEffortInput.type = "text";
  offEffortInput.placeholder = batch ? "留空保留各模型原有设置，如 none" : "非空自定义值，如 none";
  offEffortInput.setAttribute("autocomplete", "off");
  offEffortInput.setAttribute("spellcheck", "false");
  offEffortInput.setAttribute("aria-label", "关闭思考时使用的档位");
  offEffortInput.setAttribute("data-ekdp-mc-field", "off_effort");
  offEffortInput.addEventListener("compositionstart", () => {
    composing.add(offEffortInput);
    revision += 1;
    render();
  });
  offEffortInput.addEventListener("compositionend", () => {
    composing.delete(offEffortInput);
    change(() => {
      draft.offEffortText = offEffortInput.value;
      draft.offEffortTouched = true;
    });
    tryRebase();
  });
  offEffortInput.addEventListener("input", event => {
    if (!event.isComposing && !composing.has(offEffortInput)) {
      change(() => {
        draft.offEffortText = offEffortInput.value;
        draft.offEffortTouched = true;
      });
    }
  });
  const offEffortMeta = createNode(doc, "p", "ekdp-mc-d-meta");
  const offEffortIssue = createNode(doc, "p", "ekdp-mc-d-issue");
  offEffortIssue.setAttribute("role", "status");
  offEffortWrap.append(offEffortLabel, offEffortInput, offEffortMeta, offEffortIssue);
  const thinkSec = createNode(doc, "div", "ekdp-mc-d-sec");
  thinkSec.append(createNode(doc, "span", "ekdp-mc-d-label", "思考模式"), modes,
    createNode(doc, "p", "ekdp-mc-d-meta", "控制模型是否在回答前思考，以及能选哪些思考强度。"), efforts,
    defaultEffortInfo, offEffortWrap);
  const top = createNode(doc, "div", "ekdp-mc-d-top");
  top.append(capSec, thinkSec);
  node.append(top);

  const fields = [];
  function tokenField(parent, key, label, explanation, presets) {
    const section = createNode(doc, "div", "ekdp-mc-d-sec");
    const input = createNode(doc, "input", "ekdp-mc-d-input");
    input.type = "text";
    input.placeholder = key === "context" ? "如 128K、1.5M" : "如 16K、128.5K";
    input.setAttribute("autocomplete", "off");
    input.setAttribute("spellcheck", "false");
    input.setAttribute("aria-label", label);
    input.setAttribute("data-ekdp-mc-field", key);
    const read = () => draft[`${key}Text`];
    const write = (text, clear = false) => {
      draft[`${key}Text`] = text;
      if (key === "output") {
        draft.outputTouched = true;
        draft.outputCleared = clear;
      }
    };
    input.addEventListener("compositionstart", () => {
      composing.add(input);
      revision += 1;
      render();
    });
    input.addEventListener("compositionend", () => {
      composing.delete(input);
      change(() => write(input.value));
      tryRebase();
    });
    input.addEventListener("input", event => {
      if (!event.isComposing && !composing.has(input)) change(() => write(input.value));
    });
    const choices = createNode(doc, "div", "ekdp-mc-d-presets");
    const shortcuts = presets.map(({ label: size, value }) => ({ value,
      control: button(doc, "ekdp-mc-d-preset", size, "", () => change(() => write(size))),
    }));
    if (key === "output") shortcuts.push({ value: null,
      control: button(doc, "ekdp-mc-d-preset", "使用默认值", "", () => change(() => write("", true))),
    });
    choices.append(...shortcuts.map(({ control }) => control));
    const meta = createNode(doc, "p", "ekdp-mc-d-meta");
    const issue = createNode(doc, "p", "ekdp-mc-d-issue");
    issue.setAttribute("role", "status");
    section.append(createNode(doc, "span", "ekdp-mc-d-label", label),
      createNode(doc, "p", "ekdp-mc-d-meta", explanation), input, choices, meta, issue);
    parent.append(section);
    fields.push({ key, input, read, shortcuts, meta, issue });
  }
  if (!batch) {
    const limits = createNode(doc, "div", "ekdp-mc-d-limits");
    tokenField(limits, "context", "上下文上限", "一轮对话中模型能处理的总量，包括历史、当前消息和回答。", CONTEXT_PRESETS);
    tokenField(limits, "output", "输出上限", "单次回答最多生成多少内容。留空使用模型默认值。", OUTPUT_PRESETS);
    node.append(limits);
  }

  const actions = createNode(doc, "div", "ekdp-mc-d-actions");
  const foot = createNode(doc, "div", "ekdp-mc-d-foot");
  foot.append(status, actions);
  const discard = button(doc, "ekdp-mc-d-quiet", "放弃修改", "discard", () => {
    if (!editable()) return;
    if (onClose) onClose(true);
    else reset();
  });
  discard.hidden = true;
  const close = onClose && button(doc, "ekdp-mc-d-quiet", "收起", "close", () => onClose(false));
  const save = !readOnly() && button(doc, "ekdp-mc-d-primary", stageOnly ? (batch ? `暂存到 ${keys.length} 个模型` : "暂存") : (batch ? `保存到 ${keys.length} 个模型` : "保存"), "save", () => void saveForm());
  const suggest = !batch && !readOnly() && button(doc, "ekdp-mc-tb-btn", "填入目录建议", "suggest", () => void suggestForm());
  if (suggest) {
    const suggestionBar = createNode(doc, "div", "ekdp-mc-d-suggest");
    suggestionBar.append(suggest, source);
    node.append(suggestionBar);
  }
  actions.append(discard);
  if (close) actions.append(close);
  if (save) actions.append(save);
  node.append(preview, foot);
  node.addEventListener("focusout", () => queueMicrotask(() => { if (!disposed) tryRebase(); }));

  function render() {
    const next = project();
    const locked = store.isBusy(keys);
    const reason = readOnly() ? (base.readonlyReason || "当前模型为只读，无法直接写入配置。") : "";
    readonlyNotice.hidden = !reason;
    setTextIfChanged(readonlyNotice, reason);
    addEffortControls();
    for (const { control, selected, enabled } of controls) {
      const active = selected();
      control.setAttribute("aria-pressed", String(active));
      control.classList.toggle("is-active", active);
      control.disabled = !editable() || !enabled();
    }
    if (batch) {
      defaultEffortInfo.hidden = true;
    } else {
      defaultEffortInfo.hidden = false;
      setTextIfChanged(defaultEffortInfo, `当前官方默认档位：${base.defaultEffort || "未设置"}（只读，官方接口不支持直接修改）`);
    }
    const offValue = draft.offEffortText ?? "";
    if (!composing.has(offEffortInput) && offEffortInput.value !== offValue) {
      offEffortInput.value = offValue;
    }
    offEffortInput.readOnly = !editable();
    const offError = next.errors.offEffort || "";
    offEffortInput.setAttribute("aria-invalid", String(Boolean(offError)));
    setTextIfChanged(offEffortIssue, offError);
    offEffortIssue.hidden = !offError;
    setTextIfChanged(
      offEffortMeta,
      batch
        ? "仅非空值会批量写入；留空省略并保留各模型原有设置，不可用于清空已有值。"
        : `当前值：${base.offEffort || "未设置"}。仅非空值可写，省略保留原值${base.offEffort ? "，不可清空已有值" : ""}。`,
    );
    custom.hidden = !base.customCaps.length;
    setTextIfChanged(custom, base.customCaps.length ? `保留自定义能力：${base.customCaps.join("、")}` : "");
    for (const { key, input, read, shortcuts, meta, issue } of fields) {
      const value = read();
      if (!composing.has(input) && input.value !== value) input.value = value;
      input.readOnly = !editable();
      const { value: parsed } = parseTokenSize(value);
      const max = key === "output" && next.effectiveContext > 0 ? Math.min(MAX_SAFE_TOKENS, next.effectiveContext) : MAX_SAFE_TOKENS;
      const error = next.errors[key];
      input.setAttribute("aria-invalid", String(Boolean(error)));
      setTextIfChanged(issue, error);
      issue.hidden = !error;
      const empty = key === "output" && (draft.outputTouched || base.maxOutputSize === null) ? "模型默认值" : "当前值未知";
      setTextIfChanged(meta, tokenHint(parsed, max, empty));
      for (const shortcut of shortcuts) {
        shortcut.control.disabled = !editable();
        const selected = shortcut.value === null ? draft.outputTouched ? !value.trim() : base.maxOutputSize === null : shortcut.value === parsed;
        shortcut.control.setAttribute("aria-pressed", String(selected));
      }
    }
    const changes = describeChanges(batch ? null : base, next.edit);
    preview.hidden = !changes.length || readOnly();
    setTextIfChanged(preview, changes.length ? `将保存：${changes.join("；")}` : "");
    if (save) save.disabled = locked || !editable() || composing.size > 0 || next.hasError || !next.hasChanges;
    if (suggest) suggest.disabled = locked || !editable() || composing.size > 0;
    if (close) close.disabled = saving;
    discard.disabled = saving;
    if (!onClose) discard.hidden = !next.dirty;
  }

  function focused() {
    return node.contains(node.getRootNode?.()?.activeElement ?? doc.activeElement);
  }

  function tryRebase() {
    if (pendingBase && !project().dirty && !focused() && !composing.size && !saving && !suggesting) {
      reset(pendingBase);
    }
  }

  function reset(model = pendingBase ?? base) {
    pendingBase = null;
    base = model;
    draft = createDraftFromModel(model);
    if (batch) {
      draft.offEffortText = "";
      draft.offEffortTouched = false;
    } else {
      initialRevisions.clear();
      const rev = readExpectedRevision(model);
      if (rev !== undefined && model?.qualifiedKey) initialRevisions.set(model.qualifiedKey, rev);
    }
    revision += 1;
    patch = null;
    setTextIfChanged(source, "");
    report("");
    render();
    onChange();
  }

  function capture() {
    return {
      model: base,
      patch: project(),
      revision,
      draft,
      expectedRevision: readExpectedRevision(base),
      expectedRevisions: new Map(initialRevisions),
    };
  }

  function finish(saved, result) {
    if (!isCurrent()) return;
    const changed = saved.revision !== revision || saved.draft !== draft;
    if (!changed && result.model) reset(result.model);
    const text = result.model ? describeReadback(result.model) : "已写入。当前无法读回核对，可刷新模型列表。";
    report(changed ? `${text} 当前编辑内容已保留。` : text, "ok");
  }

  async function saveForm() {
    const saved = capture();
    if (!editable() || composing.size || saved.patch.hasError || !saved.patch.hasChanges) return;
    if (!isCurrent()) {
      if (node.isConnected) report("模型或表格已变化，草稿已保留。请核对当前模型后再保存。", "error");
      return;
    }
    saving = true;
    const release = store.lock(keys);
    if (!release) {
      saving = false;
      return;
    }
    report(stageOnly ? "正在暂存…" : "正在保存并核对…");
    render();
    try {
      const result = await onSave(saved.patch.edit, batch ? new Map(saved.expectedRevisions) : saved.expectedRevision);
      if (!isCurrent()) return;
      if (batch) onClose(true);
      else finish(saved, result);
    } catch (error) {
      if (isCurrent()) {
        const message = errorMessage(error);
        if (/已提交|保存后读不到/.test(message)) {
          report(`核心无法核对写入结果。草稿已保留，请刷新确认。${message}`, "error");
          await store.refresh({ force: true });
        } else report(`保存失败。草稿已保留，可重试。${message}`, "error");
      }
    } finally {
      saving = false;
      release();
      if (isCurrent()) render();
    }
  }

  async function suggestForm() {
    if (!isCurrent() || !editable() || composing.size) return;
    const release = store.lock(keys);
    if (!release) return;
    const requested = capture();
    const generation = store.snapshot.generation;
    suggesting = true;
    const controller = new AbortController();
    suggestionController = controller;
    const timeout = setTimeout(() => controller.abort(), 12_000);
    const stillCurrent = () => isCurrent() && draft === requested.draft && revision === requested.revision;
    setTextIfChanged(source, "正在读取 models.dev 公共模型目录…");
    try {
      const suggestion = await loadModelSuggestion(core, base, controller.signal);
      if (!stillCurrent() || controller.signal.aborted) return;
      if (generation !== store.snapshot.generation) {
        setTextIfChanged(source, "模型配置已刷新。请重新读取目录建议。");
        return;
      }
      const before = {
        ...base, knownCaps: [...draft.caps], thinking: draft.thinking,
        supportEfforts: [...draft.efforts],
        offEffort: String(draft.offEffortText ?? "").trim(),
        maxContextSize: parseTokenSize(draft.contextText).value ?? base.maxContextSize,
        maxOutputSize: requested.patch.effectiveOutput,
      };
      const applied = applySuggestionToDraft(base, draft, suggestion, null);
      if (!applied.applied.length && !applied.skippedOutput) {
        setTextIfChanged(source, "models.dev 公共模型目录暂无此模型的建议。");
        return;
      }
      patch = null;
      revision += 1;
      const comparison = computeDraftPatch(before, draft);
      setTextIfChanged(source, describeSuggestion(applied, describeChanges(before, comparison.edit)));
      onChange();
    } catch {
      if (stillCurrent()) setTextIfChanged(source, "目录暂时无法读取。草稿已保留，可重试。");
    } finally {
      clearTimeout(timeout);
      suggesting = false;
      suggestionController = null;
      release();
      if (isCurrent()) {
        render();
        tryRebase();
      }
    }
  }

  render();
  return {
    node,
    render,
    capture,
    finish,
    report,
    reset,
    get isComposing() { return composing.size > 0; },
    get isSaving() { return saving; },
    get isDirty() { return !readOnly() && project().dirty; },
    rebase(latest) {
      if (latest === base || batch) return;
      pendingBase = latest;
      tryRebase();
    },
    invalidateSuggestion() {
      if (suggesting) {
        revision += 1;
        setTextIfChanged(source, "");
        suggestionController?.abort();
      }
    },
    promptUnsaved() {
      report("有未保存的修改。可继续编辑，或点击「放弃修改」关闭。");
      discard.hidden = false;
      discard.focus?.();
    },
    dispose() {
      disposed = true;
      suggestionController?.abort();
    },
  };
}
