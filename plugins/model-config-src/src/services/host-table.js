import { buildModelIndex } from "./providers.js";
import { parseTokenSize } from "../model/token-size.js";

export const TABLE_MOUNT_ATTR = "data-ekdp-mc-mount";
export const TABLE_MOUNT_SELECTOR = `[${TABLE_MOUNT_ATTR}]`;

function stripFirstSlashSegment(value) {
  const text = String(value ?? "").trim();
  const idx = text.indexOf("/");
  return idx > 0 && idx < text.length - 1 ? text.slice(idx + 1) : text;
}

export function setNativeInputValue(input, nextValue) {
  if (!input) return false;
  const str = String(nextValue);
  if (input.value === str) return false;
  const win = input.ownerDocument?.defaultView || (typeof window !== "undefined" ? window : globalThis);
  const proto = win?.HTMLInputElement?.prototype
    || (typeof HTMLInputElement !== "undefined" ? HTMLInputElement.prototype : null);
  const nativeSetter = proto ? Object.getOwnPropertyDescriptor(proto, "value")?.set : null;
  if (typeof nativeSetter === "function") {
    try {
      nativeSetter.call(input, str);
    } catch {
      input.value = str;
    }
  } else {
    input.value = str;
  }
  if (typeof input.dispatchEvent === "function") {
    const EventCtor = win?.Event || (typeof Event !== "undefined" ? Event : null);
    if (EventCtor) {
      input.dispatchEvent(new EventCtor("input", { bubbles: true }));
      input.dispatchEvent(new EventCtor("change", { bubbles: true }));
    } else {
      input.dispatchEvent({ type: "input", bubbles: true });
      input.dispatchEvent({ type: "change", bubbles: true });
    }
  }
  return true;
}

const MODEL_TABLE = ".pmt, [data-model-table]";
const MODEL_ROW = ".pmt-grid, [data-model-row]";
const HEADER = ".pmt-head, [data-model-header]";

function visible(node, boundary) {
  for (let current = node; current && current !== boundary; current = current.parentElement) {
    if (current.hidden || current.hasAttribute?.("hidden") || current.getAttribute?.("aria-hidden") === "true"
      || current.style?.display === "none") return false;
  }
  return true;
}

export function findHostTable(container, scope) {
  const ownForm = container.closest?.(".pf");
  const forms = ownForm ? [ownForm] : [...(scope?.querySelectorAll?.(".pf") ?? [])];
  const candidates = [];
  for (const form of forms) {
    if (!visible(form, scope?.parentElement)) continue;
    for (const table of form.querySelectorAll(MODEL_TABLE)) {
      if (table.closest?.(".pf") === form && visible(table, form)) candidates.push({ form, table });
    }
  }
  return candidates.length === 1 ? candidates[0] : null;
}

function hostChildren(node) {
  return [...node.children].filter(child => !child.hasAttribute(TABLE_MOUNT_ATTR));
}

function columnName(text) {
  const label = String(text ?? "").normalize("NFKC").trim().toLowerCase().replace(/[\s_*\-]+/g, "");
  if (/^(?:id|model(?:id|identifier|name)?|模型(?:id|标识|名称)?|モデルid|모델id)$/.test(label)) return "id";
  if (/^(?:context(?:size|length|window|tokens)?|maxcontext(?:size|length|window)?|上下文(?:长度|窗口|大小|上限)?|コンテキスト(?:長|サイズ)?|컨텍스트(?:길이|크기)?)$/.test(label)) return "context";
  if (/^(?:display(?:name|title)|显示名(?:称)?|展示名称|表示名|표시이름)$/.test(label)) return "name";
  if (/^(?:actions?|remove|操作|删除|移除)$/.test(label) || !label) return "action";
  return "unknown";
}

function fieldRole(node) {
  const marker = node.getAttribute("data-model-field") || node.getAttribute("data-field") || node.getAttribute("aria-label");
  return marker ? columnName(marker) : null;
}

export function inspectHostTable(table) {
  const grids = [...table.querySelectorAll(`${MODEL_ROW}, ${HEADER}`)].filter(node => node.closest(MODEL_TABLE) === table);
  const heads = grids.filter(node => node.matches(HEADER));
  if (heads.length !== 1) return null;
  const head = heads[0];
  const columns = hostChildren(head).map(node => fieldRole(node) ?? columnName(node.textContent));
  const hasName = columns.length === 4;
  const expected = hasName ? ["id", "context", "name", "action"] : ["id", "context", "action"];
  if (columns.length !== expected.length || !expected.every((role, index) => columns[index] === role)) return null;
  const fields = new Map();
  let nativeReadonly;
  for (const row of grids) {
    if (row === head) continue;
    const controls = inspectHostRow(row, hasName);
    if (!controls || (nativeReadonly !== undefined && controls.readonly !== nativeReadonly)) return null;
    nativeReadonly = controls.readonly;
    fields.set(row, controls);
  }
  return { head, hasName, fields, nativeReadonly: Boolean(nativeReadonly) };
}

export function inspectHostRow(row, hasName) {
  const children = hostChildren(row);
  const [id, context, name] = children;
  const action = children.at(-1);
  const textInput = (node, role, types) => node?.tagName === "INPUT"
    && types.includes(node.getAttribute("type") || node.type || "text")
    && (fieldRole(node) === null || fieldRole(node) === role);
  const readonly = !children.some(child => child?.classList?.contains?.("pmt-actions"))
    && action?.tagName === "SPAN" && !action.textContent.trim()
    && [id, context, ...(hasName ? [name] : [])].every(node => node?.disabled || node?.hasAttribute("disabled"));
  const actionButtons = action && action.tagName !== "BUTTON"
    ? [...(action.querySelectorAll?.("button") ?? [])].filter(btn => !btn.closest?.(TABLE_MOUNT_SELECTOR))
    : [];
  const removeBtn = action?.tagName === "BUTTON"
    ? action
    : actionButtons.at(-1) ?? null;
  const advancedBtn = actionButtons.length > 1
    ? findOfficialAdvancedButton(action)
    : null;
  if (children.length !== (hasName ? 4 : 3)
    || !(action?.tagName === "BUTTON" || action?.tagName === "SPAN" || readonly)
    || (actionButtons.length > 0 && !removeBtn)
    || !textInput(id, "id", ["text"])
    || !textInput(context, "context", ["text", "number"])
    || (hasName && !textInput(name, "name", ["text"]))) return null;
  return { id, context, name: hasName ? name : null, action, removeAction: removeBtn, advancedAction: advancedBtn, readonly };
}

export function findOfficialAdvancedButton(container) {
  if (!container) return null;
  const buttons = [...(container.querySelectorAll?.("button") ?? [])].filter(btn => !btn.closest?.(TABLE_MOUNT_SELECTOR));
  for (const btn of buttons) {
    const label = `${btn.getAttribute?.("aria-label") || ""} ${btn.getAttribute?.("title") || ""}`.trim().toLowerCase();
    if (/高级|advanced|model settings/.test(label)) return btn;
  }
  if (buttons.length >= 2) return buttons[0];
  return null;
}

export function readFormConnectionInfo(form) {
  if (!form) return { type: "", baseUrl: "", apiKey: "" };
  const fieldInputs = [...form.querySelectorAll(".pf-field input")];
  const allInputs = fieldInputs.length ? fieldInputs : [...form.querySelectorAll("input")];
  let baseUrl = "";
  let apiKey = "";
  for (const input of allInputs) {
    if (input.closest?.(`${MODEL_TABLE}, ${TABLE_MOUNT_SELECTOR}`)) continue;
    const rawVal = String(input.value ?? "").trim();
    const inputType = String(input.getAttribute?.("type") || input.type || "text").toLowerCase();
    if (inputType === "password" || input.closest?.(".pf-key-wrap")) {
      if (!apiKey && rawVal) apiKey = rawVal;
      continue;
    }
    if (inputType === "checkbox" || inputType === "hidden" || inputType === "radio") continue;
    if (!baseUrl && /^https?:\/\//i.test(rawVal)) {
      baseUrl = rawVal;
    }
  }
  let type = "";
  const select = [...form.querySelectorAll("select")].find(el => !el.closest?.(`${MODEL_TABLE}, ${TABLE_MOUNT_SELECTOR}`));
  if (select?.value) {
    type = String(select.value).trim();
  }
  if (!type) {
    const activeProtocol = form.querySelector?.('[data-provider-type], [aria-selected="true"], .pf-type-active');
    const hintText = String(activeProtocol?.getAttribute?.("data-provider-type") || activeProtocol?.textContent || "").toLowerCase();
    if (hintText.includes("anthropic")) type = "anthropic";
    else if (hintText.includes("gemini") || hintText.includes("google")) type = "gemini";
    else if (hintText.includes("responses")) type = "openai_responses";
    else if (hintText.includes("kimi")) type = "kimi";
    else if (hintText.includes("openai")) type = "openai";
  }
  return { type, baseUrl, apiKey };
}

export function findAddModelButton(table) {
  if (!table) return null;
  const buttons = [...table.querySelectorAll("button")].filter(btn =>
    !btn.closest?.(TABLE_MOUNT_SELECTOR) && !btn.closest?.(MODEL_ROW) && !btn.disabled,
  );
  return buttons.find(btn => /添加模型|新增模型|add\s*model|\+/i.test(String(btn.textContent || btn.getAttribute?.("aria-label") || "")))
    ?? buttons[buttons.length - 1]
    ?? null;
}

export function providerIdentity(form) {
  const field = form.querySelector(".pid, [data-provider-identity]");
  const label = field?.querySelector(".pid-label");
  const input = field?.querySelector("input.pid-input, input[data-provider-id]");
  const code = field?.querySelector("code.pid-value, [data-provider-id]");
  const declared = field?.hasAttribute("data-provider-identity");
  if ((label || declared) && (input || code)) {
    const value = input ? input.value : code.textContent;
    return { name: String(value ?? "").trim(), input, explicit: true };
  }
  const inputs = [...form.querySelectorAll(".pf-field input")];
  const candidates = inputs.length ? inputs : [...form.querySelectorAll("input")];
  const candidate = candidates.find(item => !["password", "checkbox", "hidden"].includes(item.type)
    && !item.closest(`.pf-key-wrap, ${MODEL_TABLE}, ${TABLE_MOUNT_SELECTOR}`)
    && !/^https?:\/\//i.test(String(item.value ?? "").trim())) ?? null;
  return { name: String(candidate?.value ?? "").trim(), input: candidate, explicit: false };
}

export function resolveTableProviderId(form, normalizedItems, rowModelIds = [], options = {}) {
  const readonly = (status, reason) => ({ providerId: "", status, readonly: true, managed: false, reason });
  if (!form) return readonly("missing", "未检测到官方供应商表单。");
  if (form.closest?.(".ap")) return readonly("new-form", "新建供应商尚未保存，保存后再配置模型能力与限制。");
  const index = options.index || buildModelIndex(normalizedItems.map(item => ({
    id: item.id, provider: item.provider, model: item.modelId,
  })));
  const { name, explicit } = options.identity ?? providerIdentity(form);
  const matches = new Set();
  for (const id of rowModelIds) {
    const rowId = String(id ?? "").trim();
    for (const provider of index.providersById.get(rowId) ?? []) matches.add(provider);
    if (!options.hostSupportsSlashKey && rowId.includes("/")) {
      for (const provider of index.providersById.get(stripFirstSlashSegment(rowId)) ?? []) matches.add(provider);
    }
  }
  const namedProvider = index.byProvider.has(name);
  if ((namedProvider && matches.size && !matches.has(name)) || (!explicit && matches.size > 1)) {
    return readonly("ambiguous", "供应商与模型表无法唯一匹配。请在模型能力总览中编辑。");
  }
  const providerId = namedProvider ? name : !explicit && matches.size === 1 ? matches.values().next().value : "";
  if (!providerId) return readonly("unmatched", "未匹配到已保存的供应商，请先点击官方表单「保存」。");
  const managed = providerId.startsWith("managed:");
  return { providerId, status: managed ? "managed" : "ready", readonly: managed, managed,
    reason: managed ? "内置订阅供应商由官方托管，模型能力与限制为只读。" : "" };
}

export function rowAlias(id) {
  return stripFirstSlashSegment(id);
}

export function resolveRowModelRecord({ providerId, rowModelId, rawItems = [], normalizedItems = [],
  rowContextText = "", hostSupportsSlashKey = false, sessionSavedModels, knownOutputs,
  allRowModelIds = [], rowIds, aliases, index = buildModelIndex(rawItems, knownOutputs) }) {
  const cleanId = String(rowModelId ?? "").trim();
  const writeKey = providerId && cleanId ? `${providerId}/${cleanId}` : "";
  const unavailable = { saved: false, writeKey, model: null, slashReadbackLimited: false };
  if (!writeKey) return unavailable;
  const count = rowIds?.get(cleanId)?.size ?? allRowModelIds.filter(id => id === cleanId).length;
  if (count > 1) return { ...unavailable, reason: "模型 ID 重复，无法安全编辑。请在总览中选择已保存模型。" };
  const alias = rowAlias(cleanId);
  const aliasCount = aliases?.get(alias)?.size ?? allRowModelIds.filter(id => rowAlias(id) === alias).length;
  const hasCollision = !hostSupportsSlashKey && aliasCount > 1;
  const exact = index.byKey.get(writeKey) ?? normalizedItems.find(item => item.qualifiedKey === writeKey);
  if (hasCollision) return { ...unavailable, reason: "此核心版本无法区分这些带斜杠的模型 ID。" };
  if (exact && (!cleanId.includes("/") || index.exactRawKeys.has(writeKey))) {
    return { saved: true, writeKey, model: exact, slashReadbackLimited: false };
  }
  if (hostSupportsSlashKey || alias === cleanId) return unavailable;
  const saved = sessionSavedModels?.get(writeKey);
  if (!saved && !index.byProvider.get(providerId)?.has(alias)
    && !normalizedItems.some(item => item.provider === providerId && item.modelId === alias)) return unavailable;
  const managed = providerId.startsWith("managed:");
  const model = saved ?? {
    id: writeKey, qualifiedKey: writeKey, provider: providerId, modelId: cleanId, name: cleanId,
    knownCaps: [], customCaps: [], thinking: "none", adaptiveThinking: false, supportEfforts: [],
    maxContextSize: parseTokenSize(rowContextText).value || 0, maxOutputSize: knownOutputs?.get(writeKey),
    managed, readonly: managed, readonlyReason: "",
  };
  return { saved: true, writeKey, model, slashReadbackLimited: true, hasSessionSnapshot: Boolean(saved) };
}
