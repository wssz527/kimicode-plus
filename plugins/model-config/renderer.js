/* 由 plugins/model-config-src/build/bundle.mjs 生成 */

// plugins/model-config-src/src/model/token-size.js
var MAX_SAFE_TOKENS = 1e9;
var CONTEXT_PRESETS = [
  { label: "128K", value: 131072 },
  { label: "256K", value: 262144 },
  { label: "512K", value: 524288 },
  { label: "1M", value: 1048576 }
];
var OUTPUT_PRESETS = [
  { label: "8K", value: 8192 },
  { label: "16K", value: 16384 },
  { label: "32K", value: 32768 },
  { label: "64K", value: 65536 }
];
function formatTokenSize(size) {
  if (!Number.isSafeInteger(size) || size < 1) return "";
  if (size % 1e3 !== 0) {
    if (size % 1048576 === 0) return `${size / 1048576}M`;
    if (size % 1024 === 0) return `${size / 1024}K`;
  }
  return String(size);
}
var rangeError = "请输入 1 到 1,000,000,000 之间的 Token 数。";
function parseTokenSize(raw) {
  const text = String(raw ?? "").trim().replace(/[,\s_]/g, "");
  if (!text) return { value: null, error: "" };
  const match = /^(\d+)(?:\.(\d+))?([KM]B?)?$/i.exec(text);
  if (!match || match[2] && !match[3]) {
    return { value: null, error: "请输入整数或带 K / M 的数值，例如 128.5K、1.5M。" };
  }
  const [, whole, decimals = "", suffix] = match;
  const integer = whole.replace(/^0+(?=\d)/, "");
  if (integer.length > 10) return { value: null, error: rangeError };
  const fraction = decimals.replace(/0+$/, "");
  const unit = suffix?.[0].toUpperCase();
  const multiplier = unit === "M" ? 1048576n : unit === "K" ? 1024n : 1n;
  const fractionError = "换算后必须是整数。1 K = 1,024，1 M = 1,048,576。";
  if (fraction.length > 20) return { value: null, error: fractionError };
  const scale = 10n ** BigInt(fraction.length);
  const numerator = BigInt(integer + fraction) * multiplier;
  if (numerator < scale || numerator > BigInt(MAX_SAFE_TOKENS) * scale) {
    return { value: null, error: rangeError };
  }
  if (numerator % scale !== 0n) return { value: null, error: fractionError };
  return { value: Number(numerator / scale), error: "" };
}
function exactTokenCount(count) {
  return count.toLocaleString("zh-CN");
}
function tokenHint(value, max, emptyText) {
  const amount = value ? `${exactTokenCount(value)} Token` : emptyText;
  return `${amount} · 可填 1–${exactTokenCount(max)} Token`;
}

// plugins/model-config-src/src/model/models.js
var KNOWN_CAPABILITIES = [
  { key: "image_in", label: "图片输入", short: "图片" },
  { key: "video_in", label: "视频输入", short: "视频" },
  { key: "tool_use", label: "工具调用", short: "工具" }
];
var THINKING_MODES = [
  { key: "none", label: "关闭", hint: "不声明思考能力，也不发送思考力度" },
  { key: "toggle", label: "可切换", hint: "声明 thinking 能力，按思考力度决定本次请求是否思考" },
  { key: "always", label: "始终思考", hint: "声明 always_thinking，每次请求均启用思考" }
];
var STANDARD_EFFORTS = ["low", "medium", "high", "xhigh", "max"];
function cleanEfforts(raw) {
  const list = Array.isArray(raw) ? raw : [];
  const seen = /* @__PURE__ */ new Set();
  const out = [];
  for (const item of list) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim();
    if (!trimmed || trimmed.toLowerCase() === "no" || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
  }
  return out;
}
function splitModelKey(rawKey) {
  const text = String(rawKey ?? "").trim();
  const slash = text.indexOf("/");
  if (slash <= 0 || slash === text.length - 1) return { provider: "", model: text };
  return { provider: text.slice(0, slash), model: text.slice(slash + 1) };
}
function extractModelItems(response) {
  if (Array.isArray(response)) return response;
  if (response && Array.isArray(response.items)) return response.items;
  return [];
}
function readOptionalPositiveInt(obj, ...keys) {
  if (!obj || typeof obj !== "object") return void 0;
  for (const key of keys) {
    if (!Object.prototype.hasOwnProperty.call(obj, key)) continue;
    const val = obj[key];
    if (val === null) return null;
    if (typeof val === "number" && Number.isSafeInteger(val) && val > 0) return val;
  }
  return void 0;
}
function normalizeModelItem(raw, knownOutputs = null) {
  const id = String(raw?.id ?? "").trim();
  const split = splitModelKey(id);
  const provider = String(raw?.provider ?? "").trim() || split.provider;
  let modelId = String(raw?.model ?? "").trim() || split.model || id;
  if (provider && modelId.startsWith(`${provider}/`) && id !== `${provider}/${modelId}`) {
    modelId = modelId.slice(provider.length + 1);
  }
  const qualifiedKey = provider ? `${provider}/${modelId}` : id || modelId;
  const name = String(raw?.name ?? raw?.display_name ?? raw?.displayName ?? "").trim() || modelId || id;
  const rawCaps = Array.isArray(raw?.capabilities) ? raw.capabilities.filter((v) => typeof v === "string" && v.trim()) : [];
  const capSet = new Set(rawCaps.map((v) => v.trim()));
  const knownCapKeys = new Set(KNOWN_CAPABILITIES.map((c) => c.key));
  const knownCaps = KNOWN_CAPABILITIES.map((c) => c.key).filter((k) => capSet.has(k));
  const customCaps = [...capSet].filter((k) => !knownCapKeys.has(k) && k !== "thinking" && k !== "always_thinking");
  const supportEfforts = cleanEfforts(raw?.support_efforts ?? raw?.supportEfforts);
  const legacyThinking = (raw?.adaptive_thinking ?? raw?.adaptiveThinking) === true;
  const thinking = capSet.has("always_thinking") ? "always" : capSet.has("thinking") || legacyThinking || supportEfforts.length > 0 ? "toggle" : "none";
  const rawDefaultEffort = raw?.default_effort ?? raw?.defaultEffort;
  const defaultEffort = thinking !== "none" && typeof rawDefaultEffort === "string" ? rawDefaultEffort.trim() : "";
  const rawOffEffort = raw?.off_effort ?? raw?.offEffort;
  const offEffort = typeof rawOffEffort === "string" ? rawOffEffort.trim() : "";
  const maxContextRaw = Number(raw?.max_context_size ?? raw?.maxContextSize ?? 0);
  const maxContextSize = Number.isSafeInteger(maxContextRaw) && maxContextRaw > 0 ? maxContextRaw : 0;
  let maxOutputSize = readOptionalPositiveInt(raw, "max_output_size", "maxOutputSize");
  if (maxOutputSize === void 0 && !raw?.revision && knownOutputs && knownOutputs.has(qualifiedKey)) {
    maxOutputSize = knownOutputs.get(qualifiedKey);
  }
  const managed = provider.startsWith("managed:");
  const rawReadonly = typeof raw?.readonly === "boolean" ? raw.readonly : false;
  const rawReadonlyReason = typeof raw?.readonlyReason === "string" ? raw.readonlyReason.trim() : typeof raw?.readonly_reason === "string" ? raw.readonly_reason.trim() : "";
  const readonly = managed || !provider || rawReadonly;
  const readonlyReason = !readonly ? "" : rawReadonlyReason || (managed ? "内置订阅供应商由官方托管，模型能力与输出上限为只读。" : !provider ? "该模型缺少所属供应商信息，无法直接写入配置。" : "该模型由官方托管或来自内置目录（api.json），当前为只读。");
  const revision = typeof raw?.revision === "string" ? raw.revision.trim() : void 0;
  return {
    id: id || qualifiedKey,
    qualifiedKey,
    provider,
    modelId,
    name,
    knownCaps,
    customCaps,
    thinking,
    supportEfforts: thinking === "none" ? [] : supportEfforts,
    defaultEffort,
    offEffort,
    maxContextSize,
    maxOutputSize,
    managed,
    readonly,
    readonlyReason,
    revision
  };
}
function summarizeModelCapabilities(model, managed) {
  if (!model) return managed ? "只读" : "未保存";
  const parts = [];
  for (const cap of KNOWN_CAPABILITIES) {
    if (model.knownCaps.includes(cap.key)) parts.push(cap.short);
  }
  if (model.thinking === "always") parts.push("始终思考");
  else if (model.thinking === "toggle") parts.push("思考");
  if (model.customCaps.length) parts.push(`其他 ${model.customCaps.length} 项`);
  if (!parts.length) parts.push("默认");
  if (model.maxContextSize > 0) parts.push(formatTokenSize(model.maxContextSize));
  if (typeof model.maxOutputSize === "number" && model.maxOutputSize > 0) {
    parts.push(`输出 ${formatTokenSize(model.maxOutputSize)}`);
  }
  return parts.join(" · ");
}
function hasCustomModelConfig(model) {
  if (!model) return false;
  return model.knownCaps.length > 0 || model.thinking !== "none" || model.supportEfforts.length > 0 || typeof model.maxOutputSize === "number" && model.maxOutputSize > 0;
}

// plugins/model-config-src/src/services/providers.js
function buildModelIndex(rawItems, knownOutputs, onModel) {
  const models = [];
  const byKey = /* @__PURE__ */ new Map();
  const byProvider = /* @__PURE__ */ new Map();
  const providersById = /* @__PURE__ */ new Map();
  const exactRawKeys = /* @__PURE__ */ new Set();
  for (const raw of rawItems) {
    const model = normalizeModelItem(raw, knownOutputs);
    if (!model.qualifiedKey) continue;
    const { provider, modelId, qualifiedKey } = model;
    if (byKey.has(qualifiedKey)) continue;
    onModel?.(raw, model);
    models.push(model);
    byKey.set(qualifiedKey, model);
    if (!provider) continue;
    if (!byProvider.has(provider)) byProvider.set(provider, /* @__PURE__ */ new Map());
    byProvider.get(provider).set(modelId, model);
    if (!providersById.has(modelId)) providersById.set(modelId, /* @__PURE__ */ new Set());
    providersById.get(modelId).add(provider);
    if (raw?.id === qualifiedKey || raw?.model === modelId || raw?.model === qualifiedKey) {
      exactRawKeys.add(qualifiedKey);
    }
  }
  return { models, byKey, byProvider, providersById, exactRawKeys };
}
function createProviders(core) {
  return {
    async list(signal) {
      return extractModelItems(await core.request("models.list", void 0, { signal }));
    },
    save(providerId, entries, batch) {
      if (batch) return core.request("providers.updateModels", { providerId, models: entries });
      return core.request("providers.updateModel", { providerId, ...entries[0] });
    }
  };
}
function readSavedModels(result, provider, entries) {
  const requested = new Set(entries.map((item) => item.model));
  const readbacks = Array.isArray(result?.models) ? result.models : result?.model ? [{ key: result.key, model: result.model, revision: result.revision }] : [];
  const out = /* @__PURE__ */ new Map();
  for (const entry of readbacks) {
    if (!entry?.model || typeof entry.model !== "object") continue;
    if (entry.model.provider && entry.model.provider !== provider) continue;
    let key = String(entry.key || "");
    const canonical = entry.model.model && `${provider}/${entry.model.model}`;
    if (requested.has(canonical)) key = canonical;
    if (!requested.has(key) && requested.has(`${provider}/${key}`)) key = `${provider}/${key}`;
    if (!requested.has(key) && requested.size === 1 && !key) [key] = requested;
    if (!requested.has(key)) continue;
    out.set(key, { ...entry.model, ...entry.revision ? { revision: entry.revision } : {}, id: key, provider, model: entry.model.model || key.slice(provider.length + 1) });
  }
  return out;
}

// plugins/model-config-src/src/state/store.js
var OUTPUT_CACHE_LIMIT = 256;
var runtimes = globalThis[/* @__PURE__ */ Symbol.for("kimicode-plus.model-config.stores.v1")] ??= /* @__PURE__ */ new WeakMap();
function getModelStore(core) {
  let store = runtimes.get(core);
  if (!store) {
    store = createStore(core);
    runtimes.set(core, store);
  }
  return store;
}
function createStore(core) {
  const providers = createProviders(core);
  const listeners = /* @__PURE__ */ new Set();
  const busy = /* @__PURE__ */ new Set();
  const knownOutputs = /* @__PURE__ */ new Map();
  const receipts = /* @__PURE__ */ new Map();
  let generation = 0;
  let snapshot = { ...buildModelIndex([]), generation, loaded: false, error: null };
  let pending = null;
  let controller;
  let readTimeout;
  function remember(cache, key, value) {
    cache.delete(key);
    cache.set(key, value);
    if (cache.size > OUTPUT_CACHE_LIMIT) cache.delete(cache.keys().next().value);
  }
  function publish(change) {
    for (const listener of listeners) listener(change);
  }
  function cancelRefresh() {
    generation += 1;
    clearTimeout(readTimeout);
    controller?.abort();
    controller = null;
    pending = null;
  }
  function refresh({ force = false } = {}) {
    if (pending && !force) return pending;
    cancelRefresh();
    const sequence = generation;
    const requestController = new AbortController();
    controller = requestController;
    const timeout = readTimeout = setTimeout(() => requestController.abort(), 12e3);
    const task = providers.list(requestController.signal).then((raw) => {
      if (sequence !== generation || requestController.signal.aborted) return false;
      const index = buildModelIndex(raw, knownOutputs, (item, model) => {
        const output = readOptionalPositiveInt(item, "max_output_size", "maxOutputSize");
        if (output !== void 0) remember(knownOutputs, model.qualifiedKey, output);
      });
      for (const key of receipts.keys()) {
        if (index.byKey.has(key)) receipts.delete(key);
      }
      snapshot = { ...index, generation: sequence, loaded: true, error: null };
      publish({ type: "snapshot" });
      return true;
    }, (error) => {
      if (sequence !== generation) return false;
      snapshot = { ...snapshot, generation: sequence, error };
      publish({ type: "snapshot" });
      return false;
    }).finally(() => {
      clearTimeout(timeout);
      if (pending === task) {
        pending = null;
        controller = null;
      }
    });
    pending = task;
    return task;
  }
  return {
    get snapshot() {
      return snapshot;
    },
    knownOutputs,
    receipts,
    refresh,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
        if (!listeners.size) cancelRefresh();
      };
    },
    isBusy(keys) {
      return keys.some((key) => busy.has(key));
    },
    lock(keys) {
      if (!keys.length || keys.some((key) => busy.has(key))) return null;
      for (const key of keys) busy.add(key);
      publish({ type: "busy", keys });
      return () => {
        for (const key of keys) busy.delete(key);
        publish({ type: "busy", keys });
      };
    },
    async save(providerId, entries, batch = false) {
      const result = await providers.save(providerId, entries, batch);
      cancelRefresh();
      const records = /* @__PURE__ */ new Map();
      const edits = new Map(entries.map((item) => [item.model, item.edit]));
      for (const [key, raw] of readSavedModels(result, providerId, entries)) {
        const explicit = readOptionalPositiveInt(raw, "max_output_size", "maxOutputSize");
        const requested = edits.get(key);
        if (explicit !== void 0) remember(knownOutputs, key, explicit);
        else if (requested && Object.hasOwn(requested, "max_output_size")) {
          remember(knownOutputs, key, requested.max_output_size);
        }
        const record = normalizeModelItem(raw, knownOutputs);
        remember(receipts, key, record);
        records.set(key, record);
      }
      return records;
    }
  };
}

// plugins/model-config-src/src/state/sync.js
var SYNC_EVENT = "ekdp-mc:models-updated";
var FOCUS_EVENT = "ekdp-mc:focus-editor";
var events = [SYNC_EVENT, "ekd:config-saved", "ekd:official-config-changed"];
var windows = globalThis[/* @__PURE__ */ Symbol.for("kimicode-plus.model-config.sync.v1")] ??= /* @__PURE__ */ new WeakMap();
function createSync(win, store) {
  let queued;
  let refs = 0;
  const seen = /* @__PURE__ */ new Set();
  function queue() {
    queued ??= Promise.resolve().then(() => {
      queued = null;
      return refs > 0 ? store.refresh({ force: true }) : false;
    });
    return queued;
  }
  function receive(event) {
    const id = event.detail?.changeId;
    if (id != null) {
      if (seen.has(id)) return;
      seen.add(id);
      if (seen.size > 128) seen.delete(seen.values().next().value);
    }
    void queue();
  }
  return {
    retain() {
      if (++refs === 1) for (const event of events) win.addEventListener?.(event, receive);
      return () => {
        if (--refs === 0) {
          for (const event of events) win.removeEventListener?.(event, receive);
          seen.clear();
        }
      };
    },
    saved() {
      const detail = { source: "kimicode-plus.model-config", changeId: Symbol(SYNC_EVENT) };
      const EventCtor = win.CustomEvent ?? globalThis.CustomEvent;
      if (typeof EventCtor === "function") {
        for (const event of events.slice(0, 2)) win.dispatchEvent?.(new EventCtor(event, { detail }));
      }
      return queue();
    }
  };
}
function connectSync(win, store) {
  if (!win) return { release() {
  }, saved: () => store.refresh({ force: true }) };
  let stores = windows.get(win);
  if (!stores) {
    stores = /* @__PURE__ */ new WeakMap();
    windows.set(win, stores);
  }
  let sync = stores.get(store);
  if (!sync) {
    sync = createSync(win, store);
    stores.set(store, sync);
  }
  return { release: sync.retain(), saved: sync.saved };
}

// plugins/model-config-src/src/ui/dom.js
var SLIDERS_ICON_PATHS = [
  "M3.7 5.1h6.4a1 1 0 0 1 0 2H3.7a1 1 0 0 1 0-2Z",
  "M15.5 4.2a3.7 3.7 0 1 0 0 7.4 3.7 3.7 0 0 0 0-7.4Zm0 2a1.7 1.7 0 1 1 0 3.4 1.7 1.7 0 0 1 0-3.4Z",
  "M13.9 15.1h6.4a1 1 0 0 1 0 2h-6.4a1 1 0 0 1 0-2Z",
  "M8.5 12.4a3.7 3.7 0 1 0 0 7.4 3.7 3.7 0 0 0 0-7.4Zm0 2a1.7 1.7 0 1 1 0 3.4 1.7 1.7 0 0 1 0-3.4Z"
];
var CHEVRON_DOWN_PATHS = ["M6.7 9.3a1 1 0 0 1 1.4 0L12 13.2l3.9-3.9a1 1 0 1 1 1.4 1.4l-4.6 4.6a1 1 0 0 1-1.4 0l-4.6-4.6a1 1 0 0 1 0-1.4Z"];
function createNode(doc, tag, className, text) {
  const node = doc.createElement(tag);
  if (className) node.className = className;
  if (text !== void 0) node.textContent = text;
  return node;
}
function createSvgIcon(doc, paths, size = 12) {
  if (typeof doc.createElementNS !== "function") {
    const fallback = doc.createElement("span");
    fallback.setAttribute("aria-hidden", "true");
    return fallback;
  }
  const svg = doc.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "currentColor");
  svg.setAttribute("aria-hidden", "true");
  for (const d of paths) {
    const path = doc.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", d);
    svg.append(path);
  }
  return svg;
}
function insertBeforeNode(ref, node) {
  if (!ref) return;
  if (typeof ref.before === "function") ref.before(node);
  else ref.parentElement?.insertBefore?.(node, ref);
}
function insertAfterNode(ref, node) {
  if (!ref) return;
  if (typeof ref.after === "function") ref.after(node);
  else if (ref.parentElement) {
    if (ref.nextElementSibling && typeof ref.parentElement.insertBefore === "function") {
      ref.parentElement.insertBefore(node, ref.nextElementSibling);
    } else {
      ref.parentElement.append(node);
    }
  }
}
function prependChild(parent, child) {
  const first = parent.children?.[0];
  if (first) insertBeforeNode(first, child);
  else parent.append(child);
}
function setTextIfChanged(node, text) {
  if (node && node.textContent !== text) node.textContent = text;
}
function errorMessage(err, fallback = "操作失败，请重试。") {
  if (!err) return fallback;
  if (typeof err === "string" && err.trim()) return err.trim();
  if (typeof err.message === "string" && err.message.trim()) return err.message.trim();
  return fallback;
}

// plugins/model-config-src/src/model/draft.js
function createDraftFromModel(model) {
  return {
    caps: new Set(model.knownCaps),
    thinking: model.thinking,
    efforts: new Set(model.supportEfforts),
    offEffortText: model.offEffort || "",
    offEffortTouched: false,
    contextText: model.maxContextSize > 0 ? formatTokenSize(model.maxContextSize) : "",
    outputText: typeof model.maxOutputSize === "number" && model.maxOutputSize > 0 ? formatTokenSize(model.maxOutputSize) : "",
    outputTouched: false,
    outputCleared: false,
    suggestNote: ""
  };
}
function sameList(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}
function computeDraftPatch(model, draft) {
  const edit = {};
  const errors = { context: "", output: "", offEffort: "" };
  const nextCaps = KNOWN_CAPABILITIES.map((c) => c.key).filter((k) => draft.caps.has(k));
  if (!sameList(nextCaps, model.knownCaps)) {
    edit.capabilities = nextCaps;
  }
  if (draft.thinking !== model.thinking) {
    edit.thinking = draft.thinking;
  }
  if (draft.thinking === "none") {
    if (model.supportEfforts.length > 0) {
      edit.support_efforts = [];
    }
  } else {
    const effortOrder = [.../* @__PURE__ */ new Set([...model.supportEfforts, ...STANDARD_EFFORTS, ...draft.efforts])];
    const nextEfforts = effortOrder.filter((e) => draft.efforts.has(e));
    if (!sameList(nextEfforts, model.supportEfforts)) {
      edit.support_efforts = nextEfforts;
    }
  }
  const baseOffEffort = String(model.offEffort ?? "").trim();
  const nextOffEffort = String(draft.offEffortText ?? "").trim();
  if (draft.offEffortTouched || nextOffEffort !== baseOffEffort) {
    if (!nextOffEffort) {
      if (baseOffEffort) {
        errors.offEffort = "官方接口不支持清空已有的关闭档位（off_effort），请填入非空值或恢复原值。";
      }
    } else if (nextOffEffort !== baseOffEffort) {
      edit.off_effort = nextOffEffort;
    }
  }
  const baseContextText = model.maxContextSize > 0 ? formatTokenSize(model.maxContextSize) : "";
  const contextText = draft.contextText.trim();
  const contextTextChanged = contextText !== baseContextText;
  let effectiveContext = model.maxContextSize;
  if (contextTextChanged) {
    const parsedContext = parseTokenSize(contextText);
    if (parsedContext.error || parsedContext.value === null || !Number.isSafeInteger(parsedContext.value) || parsedContext.value <= 0) {
      errors.context = parsedContext.error || "上下文窗口必须为正整数。";
    } else {
      effectiveContext = parsedContext.value;
      if (parsedContext.value !== model.maxContextSize) {
        edit.max_context_size = parsedContext.value;
      }
    }
  }
  let effectiveOutput = model.maxOutputSize;
  const outputText = draft.outputText.trim();
  if (draft.outputTouched) {
    if (draft.outputCleared || !outputText) {
      effectiveOutput = null;
      if (draft.outputCleared || typeof model.maxOutputSize === "number") {
        edit.max_output_size = null;
      }
    } else {
      const parsedOutput = parseTokenSize(outputText);
      if (parsedOutput.error) {
        errors.output = parsedOutput.error;
      } else if (parsedOutput.value !== null) {
        if (!Number.isSafeInteger(parsedOutput.value) || parsedOutput.value <= 0) {
          errors.output = "最大输出上限必须为正整数。";
        } else {
          effectiveOutput = parsedOutput.value;
          if (effectiveContext > 0 && parsedOutput.value > effectiveContext) {
            errors.output = "最大输出上限不能超过上下文窗口。";
          } else if (parsedOutput.value !== model.maxOutputSize) {
            edit.max_output_size = parsedOutput.value;
          }
        }
      }
    }
  } else if (edit.max_context_size !== void 0 && typeof model.maxOutputSize === "number" && model.maxOutputSize > effectiveContext) {
    errors.output = "当前最大输出上限高于新上下文窗口，请同时调整或清除最大输出上限。";
  }
  const hasError = Boolean(errors.context || errors.output || errors.offEffort);
  const hasChanges = Object.keys(edit).length > 0;
  const dirty = hasChanges || hasError;
  return {
    edit,
    errors,
    hasError,
    hasChanges,
    dirty,
    effectiveContext,
    effectiveOutput
  };
}
function batchTemplate(draft) {
  const edit = {
    capabilities: KNOWN_CAPABILITIES.map((cap) => cap.key).filter((key) => draft.caps.has(key)),
    thinking: draft.thinking
  };
  if (draft.thinking === "none") edit.support_efforts = [];
  else edit.support_efforts = [...draft.efforts];
  const offEffort = String(draft.offEffortText ?? "").trim();
  if (draft.offEffortTouched && offEffort) edit.off_effort = offEffort;
  return { edit, errors: { context: "", output: "", offEffort: "" }, hasError: false, hasChanges: true, dirty: false };
}
function describeChanges(model, edit) {
  const caps = (values) => KNOWN_CAPABILITIES.filter((cap) => values.includes(cap.key)).map((cap) => cap.short).join("、") || "无";
  const modes = { none: "关闭", toggle: "可切换", always: "始终思考" };
  const count = (value) => value === null ? "默认" : value ? `${value.toLocaleString("zh-CN")} Token` : "未知";
  const efforts = (values) => values.join("、") || "未指定";
  const effortText = (value) => value || "未设置";
  const fields = {
    capabilities: ["输入与工具", model?.knownCaps, caps],
    thinking: ["思考模式", model?.thinking, (value) => modes[value]],
    support_efforts: ["思考强度", model?.supportEfforts, efforts],
    off_effort: ["关闭档位", model?.offEffort, effortText],
    max_context_size: ["上下文上限", model?.maxContextSize, count],
    max_output_size: ["输出上限", model?.maxOutputSize, count]
  };
  return Object.keys(edit).map((key) => {
    const [label, previous, format] = fields[key];
    const next = format(edit[key]);
    return model ? `${label} ${previous === void 0 ? "未知" : format(previous)} → ${next}` : `${label} ${next}`;
  });
}
function describeReadback(model) {
  const context = model.maxContextSize ? `${model.maxContextSize.toLocaleString("zh-CN")} Token` : "未知";
  const output = typeof model.maxOutputSize === "number" ? `${model.maxOutputSize.toLocaleString("zh-CN")} Token` : model.maxOutputSize === null ? "模型默认值" : "未知";
  const capabilities = KNOWN_CAPABILITIES.filter((cap) => model.knownCaps.includes(cap.key)).map((cap) => cap.short).join("、") || "无";
  const mode = { none: "关闭", toggle: "可切换", always: "始终思考" }[model.thinking];
  const efforts = model.supportEfforts.length ? `，思考强度 ${model.supportEfforts.join("、")}` : "";
  const defaultEffort = model.defaultEffort ? `，默认档位 ${model.defaultEffort}` : "";
  const offEffort = model.offEffort ? `，关闭档位 ${model.offEffort}` : "";
  return `读回：上下文 ${context}，输出上限 ${output}，输入与工具 ${capabilities}，思考${mode}${efforts}${defaultEffort}${offEffort}。下次使用此模型对话时采用这些设置。`;
}

// plugins/model-config-src/src/services/suggestions.js
function normalizeThinkingMode(raw, fallbackAlways = false) {
  if (raw === "none" || raw === "toggle" || raw === "always") return raw;
  if (typeof raw === "boolean") {
    if (!raw) return "none";
    return fallbackAlways ? "always" : "toggle";
  }
  return "";
}
function cleanEfforts2(raw) {
  if (!Array.isArray(raw)) return [];
  const seen = /* @__PURE__ */ new Set();
  const out = [];
  for (const item of raw) {
    const val = String(item ?? "").trim();
    if (val && val.toLowerCase() !== "no" && !seen.has(val)) {
      seen.add(val);
      out.push(val);
    }
  }
  return out;
}
function applySuggestionToDraft(model, draft, suggestion, officialMatch) {
  const applied = [];
  let skippedOutput = false;
  const effectiveOfficial = officialMatch && officialMatch !== model && !(officialMatch.qualifiedKey && officialMatch.qualifiedKey === model?.qualifiedKey) ? officialMatch : null;
  const hasPublic = Boolean(suggestion && typeof suggestion === "object" && Object.keys(suggestion).length > 0);
  const fromOfficial = Boolean(
    effectiveOfficial && (effectiveOfficial.thinking !== "none" || effectiveOfficial.knownCaps.length > 0)
  );
  for (const cap of KNOWN_CAPABILITIES) {
    if (hasPublic && typeof suggestion[cap.key] === "boolean") {
      if (suggestion[cap.key]) draft.caps.add(cap.key);
      else draft.caps.delete(cap.key);
      applied.push(cap.short);
    } else if (effectiveOfficial && effectiveOfficial.knownCaps.includes(cap.key)) {
      draft.caps.add(cap.key);
      applied.push(cap.short);
    }
  }
  const suggestedThinking = hasPublic ? normalizeThinkingMode(suggestion.thinking, effectiveOfficial?.thinking === "always") : "";
  if (suggestedThinking) {
    draft.thinking = suggestedThinking;
    applied.push("思考模式");
  } else if (effectiveOfficial && effectiveOfficial.thinking !== "none") {
    draft.thinking = effectiveOfficial.thinking;
    applied.push("思考模式");
  }
  const suggestedEfforts = hasPublic ? cleanEfforts2(suggestion.support_efforts) : [];
  if (draft.thinking !== "none" && suggestedEfforts.length) {
    draft.efforts = new Set(suggestedEfforts);
    applied.push(`思考强度 ${suggestedEfforts.join("/")}`);
  } else if (draft.thinking !== "none" && effectiveOfficial?.supportEfforts?.length) {
    draft.efforts = new Set(effectiveOfficial.supportEfforts);
  }
  const suggestedContext = Number(suggestion?.max_context_size);
  if (Number.isSafeInteger(suggestedContext) && suggestedContext > 0 && suggestedContext <= MAX_SAFE_TOKENS) {
    draft.contextText = formatTokenSize(suggestedContext);
    applied.push(`上下文 ${formatTokenSize(suggestedContext)}`);
  }
  const parsedCurrentContext = parseTokenSize(draft.contextText).value ?? model.maxContextSize;
  const suggestedOutput = Number(suggestion?.max_output_size);
  if (Number.isSafeInteger(suggestedOutput) && suggestedOutput > 0 && suggestedOutput <= MAX_SAFE_TOKENS) {
    if (parsedCurrentContext > 0 && suggestedOutput > parsedCurrentContext) {
      skippedOutput = true;
    } else {
      draft.outputText = formatTokenSize(suggestedOutput);
      draft.outputTouched = true;
      draft.outputCleared = false;
      applied.push(`最大输出 ${formatTokenSize(suggestedOutput)}`);
    }
  }
  const sources = [];
  if (hasPublic) sources.push(suggestion._sourceLabel || "models.dev 公共模型目录");
  if (fromOfficial) sources.push("官方模型目录");
  return {
    applied,
    skippedOutput,
    sourceLabel: sources.join("、")
  };
}
function buildCatalogBackfillEdit(model, suggestion, { overwriteManual = true } = {}) {
  if (!model || !suggestion || typeof suggestion !== "object") return {};
  const edit = {};
  const currentCaps = KNOWN_CAPABILITIES.map((c) => c.key).filter((k) => model.knownCaps.includes(k));
  const nextCapSet = new Set(currentCaps);
  for (const cap of KNOWN_CAPABILITIES) {
    if (typeof suggestion[cap.key] === "boolean") {
      if (suggestion[cap.key]) nextCapSet.add(cap.key);
      else if (overwriteManual) nextCapSet.delete(cap.key);
    }
  }
  const nextCaps = KNOWN_CAPABILITIES.map((c) => c.key).filter((k) => nextCapSet.has(k));
  if (!sameList(nextCaps, currentCaps)) {
    edit.capabilities = nextCaps;
  }
  const targetThinking = normalizeThinkingMode(suggestion.thinking, model.thinking === "always");
  const hasThinking = model.thinking === "none" || model.thinking === "toggle" || model.thinking === "always";
  const effectiveThinking = (overwriteManual || !hasThinking) && targetThinking ? targetThinking : model.thinking;
  if (effectiveThinking && effectiveThinking !== model.thinking) {
    edit.thinking = effectiveThinking;
  }
  const suggestedEfforts = cleanEfforts2(suggestion.support_efforts);
  if (effectiveThinking !== "none" && suggestedEfforts.length) {
    const order = [.../* @__PURE__ */ new Set([...STANDARD_EFFORTS, ...suggestedEfforts])];
    const nextEfforts = order.filter((e) => suggestedEfforts.includes(e));
    if ((overwriteManual || !model.supportEfforts?.length) && !sameList(nextEfforts, model.supportEfforts ?? [])) {
      edit.support_efforts = nextEfforts;
    }
  }
  let targetContext = model.maxContextSize || 0;
  const suggestedContext = Number(suggestion.max_context_size);
  if (Number.isSafeInteger(suggestedContext) && suggestedContext > 0 && suggestedContext <= MAX_SAFE_TOKENS) {
    if (overwriteManual || targetContext <= 0) {
      targetContext = suggestedContext;
      if (targetContext !== model.maxContextSize) {
        edit.max_context_size = targetContext;
      }
    }
  }
  const suggestedOutput = Number(suggestion.max_output_size);
  if (Number.isSafeInteger(suggestedOutput) && suggestedOutput > 0 && suggestedOutput <= MAX_SAFE_TOKENS && (targetContext <= 0 || suggestedOutput <= targetContext)) {
    if ((overwriteManual || typeof model.maxOutputSize !== "number") && suggestedOutput !== model.maxOutputSize) {
      edit.max_output_size = suggestedOutput;
    }
  } else if (typeof model.maxOutputSize === "number" && targetContext > 0 && model.maxOutputSize > targetContext) {
    edit.max_output_size = null;
  }
  return edit;
}
function suggestionToPendingEdit(suggestion) {
  if (!suggestion || typeof suggestion !== "object") return {};
  const edit = {};
  const caps = [];
  let hasBoolCap = false;
  for (const cap of KNOWN_CAPABILITIES) {
    if (typeof suggestion[cap.key] === "boolean") {
      hasBoolCap = true;
      if (suggestion[cap.key]) caps.push(cap.key);
    }
  }
  if (hasBoolCap) edit.capabilities = caps;
  const thinking = normalizeThinkingMode(suggestion.thinking, false);
  if (thinking) edit.thinking = thinking;
  const efforts = cleanEfforts2(suggestion.support_efforts);
  if (thinking !== "none" && efforts.length) {
    edit.support_efforts = efforts;
  }
  if (typeof suggestion.default_effort === "string" && suggestion.default_effort.trim() && thinking !== "none") {
    edit.default_effort = suggestion.default_effort.trim();
  }
  const ctxSize = Number(suggestion.max_context_size);
  if (Number.isSafeInteger(ctxSize) && ctxSize > 0 && ctxSize <= MAX_SAFE_TOKENS) {
    edit.max_context_size = ctxSize;
  }
  const outSize = Number(suggestion.max_output_size);
  if (Number.isSafeInteger(outSize) && outSize > 0 && outSize <= MAX_SAFE_TOKENS && (!edit.max_context_size || outSize <= edit.max_context_size)) {
    edit.max_output_size = outSize;
  }
  return edit;
}
function formatSuggestionSummary(suggestion) {
  if (!suggestion || typeof suggestion !== "object") return "无能力数据";
  const parts = [];
  const ctxSize = Number(suggestion.max_context_size);
  if (Number.isSafeInteger(ctxSize) && ctxSize > 0) parts.push(`上下文 ${formatTokenSize(ctxSize)}`);
  const outSize = Number(suggestion.max_output_size);
  if (Number.isSafeInteger(outSize) && outSize > 0) parts.push(`输出 ${formatTokenSize(outSize)}`);
  for (const cap of KNOWN_CAPABILITIES) {
    if (suggestion[cap.key] === true) parts.push(cap.short);
  }
  const thinking = normalizeThinkingMode(suggestion.thinking, false);
  const efforts = cleanEfforts2(suggestion.support_efforts);
  if (thinking === "always") {
    parts.push(efforts.length ? `始终思考（${efforts.join("·")}）` : "始终思考");
  } else if (thinking === "toggle") {
    parts.push(efforts.length ? `思考（可切换 / ${efforts.join("·")}）` : "思考（可切换）");
  }
  return parts.length ? parts.join(" · ") : "基础文本模型";
}
function formatCatalogFreshness(status) {
  if (!status || typeof status !== "object") return "模型库 · 待同步";
  if (status.refreshing) return "模型库更新中…";
  const count = Number(status.modelCount) || 0;
  const ts = status.checkedAt || status.retrievedAt;
  if (!ts) return count ? `模型库 ${count} 项` : "模型库 · 待同步";
  const parsed = Date.parse(ts);
  if (!Number.isFinite(parsed)) return count ? `模型库 · ${count} 项` : "模型库已缓存";
  const diffMin = Math.max(0, Math.floor((Date.now() - parsed) / 6e4));
  let age = "刚刚更新";
  if (diffMin >= 1440) age = `${Math.floor(diffMin / 1440)}天前`;
  else if (diffMin >= 60) age = `${Math.floor(diffMin / 60)}小时前`;
  else if (diffMin >= 1) age = `${diffMin}分钟前`;
  return count ? `模型库 ${count} 项 · ${age}` : `模型库 · ${age}`;
}
async function loadModelSuggestion(core, model, signal) {
  let baseSuggestion = null;
  if (model?.provider && model?.qualifiedKey) {
    const response = await core.request("providers.modelSuggestion", {
      providerId: model.provider,
      model: model.qualifiedKey
    }, { signal });
    if (response?.suggestion && Object.keys(response.suggestion).length > 0) {
      baseSuggestion = response.suggestion;
    }
  }
  const needsSmart = !baseSuggestion || baseSuggestion.thinking === true && !Array.isArray(baseSuggestion.support_efforts);
  if (needsSmart) {
    try {
      const smart = await core.request("providers.resolveModelPreview", {
        providerId: model?.provider || "",
        modelId: model?.modelId || ""
      }, { signal });
      if (smart?.match?.suggestion && Object.keys(smart.match.suggestion).length > 0) {
        return {
          ...baseSuggestion,
          ...smart.match.suggestion,
          _sourceLabel: smart.match.sourceLabel || "多源公共模型库"
        };
      }
    } catch {
      if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
    }
  }
  return baseSuggestion ?? {};
}
async function loadCatalogSuggestions(core, providerId, models, signal, connection = null) {
  const bareIds = models.map((k) => providerId && k.startsWith(`${providerId}/`) ? k.slice(providerId.length + 1) : k);
  const out = {};
  if (providerId) {
    const response = await core.request("providers.modelSuggestion", { providerId, models }, { signal });
    const legacy = response?.suggestions ?? {};
    for (const [key, value] of Object.entries(legacy)) {
      if (value && typeof value === "object" && Object.keys(value).length > 0) {
        out[key] = value;
      }
    }
  }
  const missingIds = bareIds.filter((id) => !out[id] && !(providerId && out[`${providerId}/${id}`]));
  if (missingIds.length > 0) {
    try {
      const smart = await core.request("providers.resolveModelPreview", {
        providerId: providerId || "",
        baseUrl: connection?.baseUrl || "",
        protocol: connection?.type || "",
        models: missingIds
      }, { signal });
      if (smart?.matches && typeof smart.matches === "object") {
        for (const [id, candidate] of Object.entries(smart.matches)) {
          if (candidate?.suggestion && Object.keys(candidate.suggestion).length > 0) {
            out[id] = {
              ...candidate.suggestion,
              _sourceLabel: candidate.sourceLabel || "多源公共模型库",
              _displayName: candidate.displayName || ""
            };
          }
        }
      }
    } catch {
      if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
    }
  }
  return out;
}
async function loadModelPreviewCandidates(core, { providerId, baseUrl, protocol, modelId }, signal) {
  const response = await core.request("providers.resolveModelPreview", {
    providerId: providerId || "",
    baseUrl: baseUrl || "",
    protocol: protocol || "",
    modelId: String(modelId ?? "").trim()
  }, { signal });
  const candidates = Array.isArray(response?.candidates) ? response.candidates : [];
  return {
    match: response?.match ?? candidates[0] ?? null,
    candidates,
    catalogStatus: response?.catalogStatus ?? null
  };
}
async function discoverUpstreamModels(core, { providerId, type, baseUrl, apiKey }, signal) {
  return core.request("providers.discoverModels", {
    providerId: providerId || "",
    type: type || "",
    baseUrl: baseUrl || "",
    apiKey: apiKey || ""
  }, { signal });
}
async function refreshPublicCatalog(core, signal) {
  return core.request("providers.catalogRefresh", {}, { signal });
}
function describeSuggestion(applied, comparison) {
  const source = applied.sourceLabel || "models.dev 公共模型目录";
  const details = comparison.length ? comparison.join("；") : "建议与当前值一致";
  const limits = applied.skippedOutput ? "。建议的输出上限高于上下文，仍使用原值" : "";
  return `来源：${source}。${details}${limits}。`;
}

// plugins/build/shared/dom.js
function observeTheme(ctx, root, applyScheme = () => {
}) {
  const applyTheme = (theme) => {
    const scheme = theme?.scheme === "dark" ? "dark" : "light";
    root.dataset.ekdpScheme = scheme;
    root.dataset.colorScheme = scheme;
    applyScheme(scheme);
  };
  applyTheme(ctx.ui?.theme?.());
  const themeSub = ctx.ui?.onThemeChange?.(applyTheme);
  return () => themeSub?.dispose?.();
}

// plugins/model-config-src/src/styles/models.css
var models_default = '.ekdp-mc-root {\n  --ekdp-bg: var(--color-bg, #ffffff);\n  --ekdp-bg-secondary: var(--color-bg-secondary, var(--panel, #f5f5f5));\n  --ekdp-surface: var(--color-surface, #ffffff);\n  --ekdp-text: var(--color-text, rgba(0, 0, 0, 0.9));\n  --ekdp-text-secondary: var(--color-text-secondary, #626262);\n  --ekdp-text-muted: var(--color-text-muted, #686868);\n  --ekdp-line: var(--color-line, rgba(0, 0, 0, 0.12));\n  --ekdp-border: var(--color-border, var(--color-line, rgba(0, 0, 0, 0.16)));\n  --ekdp-hover: var(--color-hover, rgba(0, 0, 0, 0.05));\n  --ekdp-accent: var(--color-accent, var(--blue, #1783ff));\n  --ekdp-success: var(--color-success, #27865a);\n  --ekdp-warning: var(--color-warning, #b4761f);\n  --ekdp-danger: var(--color-danger, #c64b52);\n  --ekdp-radius-sm: var(--radius-sm, 6px);\n  --ekdp-radius-md: var(--radius-md, 8px);\n  --ekdp-radius-lg: var(--radius-lg, 12px);\n  --ekdp-font-ui: var(--font-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, "PingFang SC", sans-serif);\n  --ekdp-font-mono: var(--font-mono, ui-monospace, "SF Mono", Menlo, Consolas, monospace);\n  --ekdp-text-xs: var(--text-xs, 11.5px);\n  --ekdp-text-sm: var(--text-sm, 12.5px);\n  --ekdp-text-md: var(--text-md, 14px);\n  --ekdp-space-1: var(--space-1, 4px);\n  --ekdp-space-2: var(--space-2, 8px);\n  --ekdp-space-3: var(--space-3, 12px);\n  color: var(--ekdp-text); font-family: var(--ekdp-font-ui); font-size: var(--ekdp-text-sm); line-height: 1.5;\n  display: flex; flex-direction: column; gap: var(--ekdp-space-3); box-sizing: border-box; width: 100%;\n  outline: none;\n}\n.ekdp-mc-root:is([data-ekdp-scheme="dark"], [data-color-scheme="dark"]),\n:is(html[data-color-scheme="dark"], [data-color-scheme="dark"], [data-ekdp-scheme="dark"]) .ekdp-mc-root {\n  --ekdp-bg: var(--color-bg, #121212);\n  --ekdp-bg-secondary: var(--color-bg-secondary, var(--panel2, #1a1a1a));\n  --ekdp-surface: var(--color-surface, var(--panel, #1b1b1b));\n  --ekdp-text: var(--color-text, rgba(255, 255, 255, 0.9));\n  --ekdp-text-secondary: var(--color-text-secondary, #b4b4b4);\n  --ekdp-text-muted: var(--color-text-muted, #8f8f8f);\n  --ekdp-line: var(--color-line, rgba(255, 255, 255, 0.12));\n  --ekdp-border: var(--color-border, var(--color-line, rgba(255, 255, 255, 0.16)));\n  --ekdp-hover: var(--color-hover, rgba(255, 255, 255, 0.06));\n  --ekdp-accent: var(--color-accent, var(--blue, #4da3ff));\n  --ekdp-success: var(--color-success, #67ca8c);\n  --ekdp-warning: var(--color-warning, #e3b654);\n  --ekdp-danger: var(--color-danger, #ff8a8c);\n}\n.ekdp-mc-root *, .ekdp-mc-root *::before, .ekdp-mc-root *::after { box-sizing: border-box; }\n.ekdp-mc-root .ekdp-p-btn {\n  display: inline-flex; align-items: center; justify-content: center; gap: 5px;\n  min-height: 28px; padding: 0 10px; border-radius: var(--ekdp-radius-sm, 6px);\n  border: 1px solid var(--ekdp-border); background: var(--ekdp-surface); color: var(--ekdp-text);\n  font-family: var(--ekdp-font-ui); font-size: var(--ekdp-text-xs); font-weight: 500; line-height: 1;\n  white-space: nowrap; flex-shrink: 0; cursor: pointer;\n  transition: background-color 0.12s ease, border-color 0.12s ease, color 0.12s ease, opacity 0.12s ease;\n}\n.ekdp-mc-root .ekdp-p-btn:hover:not(:disabled) {\n  background: var(--ekdp-hover);\n  border-color: color-mix(in srgb, var(--ekdp-text) 22%, transparent);\n}\n.ekdp-mc-root .ekdp-p-btn.ekdp-p-btn-primary { border-color: transparent; background: var(--ekdp-accent); color: #ffffff; }\n.ekdp-mc-root .ekdp-p-btn.ekdp-p-btn-primary:hover:not(:disabled) { border-color: transparent; background: color-mix(in srgb, var(--ekdp-accent) 88%, #000000); color: #ffffff; }\n.ekdp-mc-root .ekdp-p-btn.ekdp-p-btn-ghost { border-color: transparent; background: transparent; color: var(--ekdp-text-secondary); }\n.ekdp-mc-root .ekdp-p-btn.ekdp-p-btn-ghost:hover:not(:disabled) { border-color: transparent; background: var(--ekdp-hover); color: var(--ekdp-text); }\n.ekdp-mc-root.is-focused { box-shadow: 0 0 0 2px var(--ekdp-accent); border-radius: var(--ekdp-radius-lg); }\n.ekdp-mc-header { display: flex; align-items: flex-start; gap: var(--ekdp-space-3); }\n.ekdp-mc-header-actions { display: flex; align-items: center; gap: var(--ekdp-space-2); flex-shrink: 0; }\n.ekdp-mc-heading { gap: 3px; min-width: 0; flex: 1 1 220px; }\n.ekdp-mc-title-row { gap: var(--ekdp-space-2); }\n.ekdp-mc-title { margin: 0; font-size: var(--ekdp-text-md); font-weight: 600; color: var(--ekdp-text); }\n.ekdp-mc-subtitle { margin: 0; font-size: var(--ekdp-text-xs); color: var(--ekdp-text-secondary); }\n.ekdp-mc-toolbar { gap: var(--ekdp-space-2); }\n.ekdp-mc-search-wrap { flex: 1 1 200px; min-width: 160px; }\n.ekdp-mc-filter-wrap { flex: 0 1 180px; min-width: 136px; }\n.ekdp-mc-toolbar-actions { gap: var(--ekdp-space-2); flex-shrink: 0; }\n.ekdp-mc-banner { gap: var(--ekdp-space-2); border: 1px solid var(--ekdp-border); font-size: var(--ekdp-text-xs); }\n.ekdp-mc-banner--dirty { border-color: var(--ekdp-warning); }\n.ekdp-mc-banner--error { border-color: var(--ekdp-danger); }\n.ekdp-mc-banner--success { border-color: var(--ekdp-success); }\n.ekdp-mc-banner-copy { gap: var(--ekdp-space-2); min-width: 0; flex: 1 1 200px; }\n.ekdp-mc-banner-actions { gap: var(--ekdp-space-2); flex-shrink: 0; }\n.ekdp-mc-groups { gap: var(--ekdp-space-3); }\n.ekdp-mc-group.ekdp-p-card { overflow: hidden; padding: 0; }\n.ekdp-mc-group-head {\n  gap: var(--ekdp-space-2); padding: 9px 12px; background: var(--ekdp-bg-secondary);\n  border-bottom: 1px solid var(--ekdp-line);\n}\n.ekdp-mc-group-title { gap: var(--ekdp-space-2); min-width: 0; }\n.ekdp-mc-provider-name {\n  font-family: var(--ekdp-font-mono); font-size: var(--ekdp-text-sm); font-weight: 600; color: var(--ekdp-text);\n  word-break: break-all;\n}\n.ekdp-mc-group-meta { gap: 6px; }\n.ekdp-mc-item { border-top: 1px solid var(--ekdp-line); }\n.ekdp-mc-item:first-child { border-top: 0; }\n.ekdp-mc-item.is-expanded > .ekdp-mc-item-row { background: var(--ekdp-bg-secondary); }\n.ekdp-mc-item-row {\n  width: 100%; gap: var(--ekdp-space-2); padding: 10px 12px; border: 0; background: transparent; color: inherit;\n  font: inherit; text-align: left; cursor: pointer; transition: background-color 0.12s ease;\n}\n.ekdp-mc-item-row:hover { background: var(--ekdp-hover); }\n.ekdp-mc-item-row:focus-visible { outline: 2px solid var(--ekdp-accent); outline-offset: -2px; }\n.ekdp-mc-item-main { gap: 2px; min-width: 0; flex: 1 1 180px; }\n.ekdp-mc-item-name-line { gap: 6px; min-width: 0; }\n.ekdp-mc-item-name { font-weight: 600; color: var(--ekdp-text); word-break: break-word; }\n.ekdp-mc-item-id {\n  font-family: var(--ekdp-font-mono); font-size: var(--ekdp-text-xs); color: var(--ekdp-text-muted);\n  word-break: break-all;\n}\n.ekdp-mc-dirty-dot { width: 7px; height: 7px; border-radius: 999px; background: var(--ekdp-warning); flex-shrink: 0; }\n.ekdp-mc-item-summary { gap: 6px; justify-content: flex-end; flex-shrink: 0; max-width: 55%; }\n.ekdp-mc-tag { line-height: 1.35; border: 1px solid var(--ekdp-line); font-variant-numeric: tabular-nums; white-space: nowrap; }\n.ekdp-mc-tag--accent { border-color: color-mix(in srgb, var(--ekdp-accent) 35%, transparent); }\n.ekdp-mc-chevron {\n  display: inline-flex; align-items: center; justify-content: center; width: 18px; height: 18px;\n  color: var(--ekdp-text-muted); transition: transform 0.14s ease; flex-shrink: 0;\n}\n.ekdp-mc-item.is-expanded .ekdp-mc-chevron { transform: rotate(180deg); }\n.ekdp-mc-editor { padding: 12px 14px 14px; border-top: 1px dashed var(--ekdp-line); background: var(--ekdp-bg); gap: 12px; }\n.ekdp-mc-quick-card { gap: var(--ekdp-space-3); }\n.ekdp-mc-quick-copy { gap: 2px; min-width: 0; flex: 1 1 200px; }\n.ekdp-mc-quick-title { font-weight: 600; font-size: var(--ekdp-text-sm); color: var(--ekdp-text); }\n.ekdp-mc-quick-meta { font-size: var(--ekdp-text-xs); color: var(--ekdp-text-secondary); }\n\n/* Provider table and shared editor */\n.pf .pmt[data-ekdp-mc-table="1"]:not([data-ekdp-mc-native-grid="1"]) :is(.pmt-grid.pmt-head, .pmt-grid[data-ekdp-mc-row="1"]),\n:is(.settings-dialog, .ui-dialog, [role="dialog"]) .pf .pmt[data-ekdp-mc-table="1"]:not([data-ekdp-mc-native-grid="1"]) :is(.pmt-grid.pmt-head, .pmt-grid[data-ekdp-mc-row="1"]) {\n  grid-template-columns: minmax(0, 1.32fr) minmax(0, .66fr) minmax(0, .96fr) 26px 120px;\n  row-gap: 8px;\n  align-items: center;\n}\n.pf .pmt[data-ekdp-mc-table="1"]:not([data-ekdp-mc-native-grid="1"])[data-ekdp-mc-selecting="1"] :is(.pmt-grid.pmt-head, .pmt-grid[data-ekdp-mc-row="1"]),\n:is(.settings-dialog, .ui-dialog, [role="dialog"]) .pf .pmt[data-ekdp-mc-table="1"]:not([data-ekdp-mc-native-grid="1"])[data-ekdp-mc-selecting="1"] :is(.pmt-grid.pmt-head, .pmt-grid[data-ekdp-mc-row="1"]) {\n  grid-template-columns: 22px minmax(0, 1.32fr) minmax(0, .66fr) minmax(0, .96fr) 26px 120px;\n}\n.pf .pmt[data-ekdp-mc-table="1"]:not([data-ekdp-mc-native-grid="1"])[data-ekdp-mc-cols="3"] :is(.pmt-grid.pmt-head, .pmt-grid[data-ekdp-mc-row="1"]),\n:is(.settings-dialog, .ui-dialog, [role="dialog"]) .pf .pmt[data-ekdp-mc-table="1"]:not([data-ekdp-mc-native-grid="1"])[data-ekdp-mc-cols="3"] :is(.pmt-grid.pmt-head, .pmt-grid[data-ekdp-mc-row="1"]) {\n  grid-template-columns: minmax(0, 1.45fr) minmax(0, .82fr) 26px 120px;\n}\n.pf .pmt[data-ekdp-mc-table="1"]:not([data-ekdp-mc-native-grid="1"])[data-ekdp-mc-cols="3"][data-ekdp-mc-selecting="1"] :is(.pmt-grid.pmt-head, .pmt-grid[data-ekdp-mc-row="1"]),\n:is(.settings-dialog, .ui-dialog, [role="dialog"]) .pf .pmt[data-ekdp-mc-table="1"]:not([data-ekdp-mc-native-grid="1"])[data-ekdp-mc-cols="3"][data-ekdp-mc-selecting="1"] :is(.pmt-grid.pmt-head, .pmt-grid[data-ekdp-mc-row="1"]) {\n  grid-template-columns: 22px minmax(0, 1.45fr) minmax(0, .82fr) 26px 120px;\n}\n@media (max-width: 720px) {\n  .pf .pmt[data-ekdp-mc-table="1"]:not([data-ekdp-mc-native-grid="1"]) :is(.pmt-grid.pmt-head, .pmt-grid[data-ekdp-mc-row="1"]),\n  :is(.settings-dialog, .ui-dialog, [role="dialog"]) .pf .pmt[data-ekdp-mc-table="1"]:not([data-ekdp-mc-native-grid="1"]) :is(.pmt-grid.pmt-head, .pmt-grid[data-ekdp-mc-row="1"]) {\n    grid-template-columns: minmax(0, 1.15fr) minmax(0, .6fr) minmax(0, .85fr) 26px 104px;\n  }\n  .pf .pmt[data-ekdp-mc-table="1"]:not([data-ekdp-mc-native-grid="1"])[data-ekdp-mc-selecting="1"] :is(.pmt-grid.pmt-head, .pmt-grid[data-ekdp-mc-row="1"]),\n  :is(.settings-dialog, .ui-dialog, [role="dialog"]) .pf .pmt[data-ekdp-mc-table="1"]:not([data-ekdp-mc-native-grid="1"])[data-ekdp-mc-selecting="1"] :is(.pmt-grid.pmt-head, .pmt-grid[data-ekdp-mc-row="1"]) {\n    grid-template-columns: 22px minmax(0, 1.15fr) minmax(0, .6fr) minmax(0, .85fr) 26px 104px;\n  }\n}\n@media (max-width: 600px) {\n  .pf .pmt[data-ekdp-mc-table="1"]:not([data-ekdp-mc-native-grid="1"]) :is(.pmt-grid.pmt-head, .pmt-grid[data-ekdp-mc-row="1"]),\n  :is(.settings-dialog, .ui-dialog, [role="dialog"]) .pf .pmt[data-ekdp-mc-table="1"]:not([data-ekdp-mc-native-grid="1"]) :is(.pmt-grid.pmt-head, .pmt-grid[data-ekdp-mc-row="1"]) {\n    grid-template-columns: minmax(0, 1fr) auto;\n  }\n  .ekdp-mc-head-col, .ekdp-mc-head-sel { display: none !important; }\n}\n[data-ekdp-mc-mount][hidden], [data-ekdp-mc-mount] [hidden] { display: none !important; }\n.ekdp-mc-table-toolbar, .ekdp-mc-drawer, .ekdp-mc-row-btn, .ekdp-mc-row-readonly, .ekdp-mc-head-col, .ekdp-mc-sel, .ekdp-mc-dialog-enhance {\n  --mc-text: var(--color-text, var(--ekdp-text, rgba(0, 0, 0, 0.9)));\n  --mc-muted: var(--color-text-muted, var(--ekdp-text-muted, #666666));\n  --mc-surface: var(--color-surface, var(--ekdp-surface, #f8f9fa));\n  --mc-bg: var(--color-bg, var(--ekdp-bg, #ffffff));\n  --mc-border: var(--color-border, var(--color-line, rgba(0, 0, 0, 0.16)));\n  --mc-border-soft: var(--color-line, rgba(0, 0, 0, 0.1));\n  --mc-hover: var(--color-hover, rgba(0, 0, 0, 0.05));\n  --mc-accent: var(--color-accent, var(--ekdp-accent, #1783ff));\n  --mc-accent-text: var(--color-accent, #1783ff);\n  --mc-accent-soft: color-mix(in srgb, var(--mc-accent) 13%, transparent);\n  --mc-success: var(--color-success, #0e7a38);\n  --mc-warning: var(--color-warning, #b4761f);\n  --mc-warning-bg: color-mix(in srgb, var(--mc-warning) 11%, transparent);\n  --mc-danger: var(--color-danger, #c64b52);\n  --mc-font: var(--font-ui, var(--ekdp-font-ui, system-ui, -apple-system, sans-serif));\n  --mc-mono: var(--font-mono, var(--ekdp-font-mono, ui-monospace, Menlo, monospace));\n  box-sizing: border-box;\n  font-family: var(--mc-font);\n}\n:is(html[data-color-scheme="dark"], [data-color-scheme="dark"], [data-ekdp-scheme="dark"]) :is(.ekdp-mc-table-toolbar, .ekdp-mc-drawer, .ekdp-mc-row-btn, .ekdp-mc-row-readonly, .ekdp-mc-head-col, .ekdp-mc-sel, .ekdp-mc-dialog-enhance),\n:is(.ekdp-mc-table-toolbar, .ekdp-mc-drawer, .ekdp-mc-row-btn, .ekdp-mc-row-readonly, .ekdp-mc-head-col, .ekdp-mc-sel, .ekdp-mc-dialog-enhance):is([data-ekdp-scheme="dark"], [data-color-scheme="dark"]) {\n  --mc-text: var(--color-text, var(--ekdp-text, rgba(255, 255, 255, 0.9)));\n  --mc-muted: var(--color-text-muted, var(--ekdp-text-muted, #9a9a9a));\n  --mc-surface: var(--color-surface, var(--ekdp-surface, #1d1f23));\n  --mc-bg: var(--color-bg, var(--ekdp-bg, #131518));\n  --mc-border: var(--color-border, var(--color-line, rgba(255, 255, 255, 0.16)));\n  --mc-border-soft: var(--color-line, rgba(255, 255, 255, 0.1));\n  --mc-hover: var(--color-hover, rgba(255, 255, 255, 0.07));\n  --mc-accent: var(--color-accent, #2e8eff);\n  --mc-accent-text: #6eb2ff;\n  --mc-accent-soft: color-mix(in srgb, var(--mc-accent) 18%, transparent);\n  --mc-success: var(--color-success, #67ca8c);\n  --mc-warning: var(--color-warning, #e3b654);\n  --mc-warning-bg: color-mix(in srgb, var(--mc-warning) 14%, transparent);\n  --mc-danger: var(--color-danger, #ff8a8c);\n}\n.ekdp-mc-drawer *, .ekdp-mc-drawer *::before, .ekdp-mc-drawer *::after { box-sizing: border-box; }\n.ekdp-mc-head-sel { display: inline-block; width: 22px; height: 1px; pointer-events: none; }\n.ekdp-mc-head-col {\n  display: inline-flex; align-items: center; justify-content: flex-start; min-width: 0;\n  font-size: 11.5px; font-weight: 500; color: var(--mc-muted); white-space: nowrap;\n  overflow: hidden; text-overflow: ellipsis; padding-left: 2px;\n}\n.ekdp-mc-table-toolbar {\n  display: flex; align-items: center; justify-content: flex-end; gap: 6px; flex-wrap: wrap;\n  margin: 0 0 8px; color: var(--mc-text); -webkit-app-region: no-drag;\n}\n.ekdp-mc-tb-status { margin-right: auto; font-size: 12px; color: var(--mc-muted); min-width: 0; overflow-wrap: anywhere; }\n.ekdp-mc-tb-status[data-tone="ok"] { color: var(--mc-success); }\n.ekdp-mc-tb-status[data-tone="error"] { color: var(--mc-danger); }\n.ekdp-mc-sel { display: inline-flex; align-items: center; justify-content: center; width: 22px; height: 28px; cursor: pointer; flex: none; }\n.ekdp-mc-sel[data-empty="1"] { visibility: hidden; pointer-events: none; }\n.ekdp-mc-sel-input {\n  appearance: none; -webkit-appearance: none; width: 16px; height: 16px; margin: 0; padding: 0;\n  border: 1px solid var(--mc-border); border-radius: 5px; background: var(--mc-bg);\n  cursor: pointer; position: relative; flex: none; transition: border-color .12s ease, background .12s ease;\n}\n.ekdp-mc-sel-input:hover:not(:disabled) { border-color: var(--mc-accent); }\n.ekdp-mc-sel-input:checked { border-color: var(--mc-accent); background: var(--mc-accent); }\n.ekdp-mc-sel-input:checked::after {\n  content: ""; position: absolute; left: 4px; top: 1px; width: 5px; height: 9px;\n  border: solid #fff; border-width: 0 1.8px 1.8px 0; transform: rotate(42deg);\n}\n.ekdp-mc-sel-input:focus-visible { outline: 2px solid var(--mc-accent); outline-offset: 2px; }\n.ekdp-mc-tb-btn, .ekdp-mc-row-btn {\n  display: inline-flex; align-items: center; justify-content: center; gap: 4px; flex: none;\n  height: 28px; padding: 0 9px; border: 1px solid var(--mc-border); border-radius: 7px;\n  background: var(--mc-surface); color: var(--mc-text); font-family: var(--mc-font);\n  font-size: 12px; font-weight: 500; line-height: 1; white-space: nowrap; cursor: pointer;\n  -webkit-app-region: no-drag; transition: border-color .14s ease, background .14s ease, color .14s ease;\n}\n.ekdp-mc-tb-btn:hover:not(:disabled), .ekdp-mc-row-btn:hover:not(:disabled) {\n  border-color: color-mix(in srgb, var(--mc-accent) 65%, transparent);\n  background: var(--mc-accent-soft); color: var(--mc-accent-text);\n}\n.ekdp-mc-tb-btn[aria-expanded="true"], .ekdp-mc-row-btn[aria-expanded="true"] {\n  border-color: var(--mc-accent); background: var(--mc-accent-soft); color: var(--mc-accent-text);\n}\n.ekdp-mc-tb-btn:disabled, .ekdp-mc-row-btn:disabled { opacity: .48; cursor: not-allowed; }\n.ekdp-mc-tb-btn:focus-visible, .ekdp-mc-row-btn:focus-visible { outline: 2px solid var(--mc-accent); outline-offset: 2px; }\n.ekdp-mc-tb-btn--compact { height: 25px; padding: 0 8px; font-size: 11.5px; }\n.ekdp-mc-row-btn { height: 32px; width: 100%; min-width: 0; padding: 0 8px; overflow: hidden; }\n.ekdp-mc-row-btn-label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }\n.ekdp-mc-row-dot { width: 6px; height: 6px; border-radius: 999px; background: var(--mc-accent); flex: none; }\n.ekdp-mc-row-caret { display: inline-flex; flex: none; transition: transform .16s ease; }\n.ekdp-mc-row-btn[aria-expanded="true"] .ekdp-mc-row-caret { transform: rotate(180deg); }\n.ekdp-mc-row-readonly {\n  display: inline-flex; align-items: center; justify-content: center; height: 32px; width: 100%;\n  min-width: 0; padding: 0 8px; border: 1px dashed var(--mc-border-soft); border-radius: 7px;\n  background: transparent; color: var(--mc-muted); font-size: 11.5px; white-space: nowrap;\n  overflow: hidden; text-overflow: ellipsis; user-select: none;\n}\n.ekdp-mc-drawer {\n  grid-column: 1 / -1; display: flex; flex-direction: column; gap: 12px;\n  margin: 2px 0 6px; padding: 13px 14px; border: 1px solid var(--mc-border); border-radius: 10px;\n  background: var(--mc-surface); color: var(--mc-text); font-size: 12.5px; line-height: 1.5;\n  cursor: default; -webkit-app-region: no-drag; min-width: 0;\n}\n.ekdp-mc-drawer[data-ekdp-mc-batch="1"] {\n  margin: 0 0 10px; max-height: min(38vh, 360px); overflow-y: auto;\n  scroll-padding-block: 10px; scrollbar-gutter: stable;\n}\n.ekdp-mc-drawer[data-ekdp-mc-batch="1"] > * { flex-shrink: 0; }\n.ekdp-mc-d-head {\n  display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap;\n  padding-bottom: 9px; border-bottom: 1px solid var(--mc-border-soft);\n}\n.ekdp-mc-d-title { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; min-width: 0; }\n.ekdp-mc-d-name { font-size: 12.5px; font-weight: 600; color: var(--mc-text); }\n.ekdp-mc-d-id { font-family: var(--mc-mono); font-size: 11.5px; color: var(--mc-muted); overflow-wrap: anywhere; }\n.ekdp-mc-d-suggest { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }\n.ekdp-mc-d-body { display: flex; flex-direction: column; gap: 12px; min-width: 0; }\n.ekdp-mc-d-top { display: grid; grid-template-columns: minmax(0, auto) minmax(0, 1fr); gap: 12px 18px; align-items: start; }\n@media (max-width: 620px) { .ekdp-mc-d-top { grid-template-columns: 1fr; } }\n.ekdp-mc-d-sec { display: flex; flex-direction: column; gap: 6px; min-width: 0; }\n.ekdp-mc-d-label { font-size: 11.5px; font-weight: 600; color: var(--mc-muted); }\n.ekdp-mc-d-pills { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }\n.ekdp-mc-d-pill {\n  display: inline-flex; align-items: center; gap: 6px; height: 27px; padding: 0 10px;\n  border: 1px solid var(--mc-border); border-radius: 7px; background: var(--mc-bg);\n  color: var(--mc-text); font: inherit; font-size: 12px; font-weight: 500; line-height: 1;\n  white-space: nowrap; flex-shrink: 0; cursor: pointer;\n  transition: border-color .12s ease, background .12s ease, color .12s ease;\n}\n.ekdp-mc-d-pill:hover:not(:disabled) { border-color: color-mix(in srgb, var(--mc-accent) 55%, transparent); background: var(--mc-hover); }\n.ekdp-mc-d-pill[aria-pressed="true"] {\n  border-color: var(--mc-accent); background: var(--mc-accent-soft); color: var(--mc-accent-text); font-weight: 600;\n}\n.ekdp-mc-d-pill[data-kind="mode"][data-mode="none"][aria-pressed="true"] {\n  border-color: var(--mc-border); background: var(--mc-hover); color: var(--mc-text);\n}\n.ekdp-mc-d-pill:disabled { opacity: .45; cursor: not-allowed; }\n.ekdp-mc-d-pill:focus-visible { outline: 2px solid var(--mc-accent); outline-offset: 2px; }\n.ekdp-mc-d-dot { width: 6px; height: 6px; border-radius: 50%; background: color-mix(in srgb, currentColor 32%, transparent); }\n.ekdp-mc-d-pill[aria-pressed="true"] .ekdp-mc-d-dot { background: currentColor; }\n.ekdp-mc-d-div { width: 1px; height: 16px; margin: 0 2px; background: var(--mc-border-soft); }\n.ekdp-mc-d-limits { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; align-items: start; }\n@media (max-width: 560px) { .ekdp-mc-d-limits { grid-template-columns: 1fr; } }\n.ekdp-mc-d-input {\n  width: 100%; min-width: 0; height: 30px; padding: 0 10px; border: 1px solid var(--mc-border);\n  border-radius: 7px; background: var(--mc-bg); color: var(--mc-text); font: inherit;\n  font-size: 12.5px; font-variant-numeric: tabular-nums; outline: none;\n  transition: border-color .12s ease, box-shadow .12s ease;\n}\n.ekdp-mc-d-input:focus { border-color: var(--mc-accent); box-shadow: 0 0 0 2px var(--mc-accent-soft); }\n.ekdp-mc-d-input[aria-invalid="true"] { border-color: var(--mc-danger); }\n.ekdp-mc-d-input:disabled { opacity: .5; cursor: not-allowed; }\n.ekdp-mc-d-presets { display: flex; flex-wrap: wrap; gap: 5px; align-items: center; }\n.ekdp-mc-d-preset {\n  height: 22px; padding: 0 8px; border: 1px solid var(--mc-border); border-radius: 999px;\n  background: transparent; color: var(--mc-muted); font: inherit; font-size: 11px; font-weight: 500;\n  font-variant-numeric: tabular-nums; white-space: nowrap; flex-shrink: 0; cursor: pointer;\n  transition: border-color .12s ease, background .12s ease, color .12s ease;\n}\n.ekdp-mc-d-preset:hover:not(:disabled) { border-color: var(--mc-accent); color: var(--mc-text); }\n.ekdp-mc-d-preset[aria-pressed="true"] {\n  border-color: var(--mc-accent); background: var(--mc-accent-soft); color: var(--mc-accent-text); font-weight: 600;\n}\n.ekdp-mc-d-preset:disabled { opacity: .45; cursor: not-allowed; }\n.ekdp-mc-d-meta { font-size: 11.5px; line-height: 1.4; margin: 0; color: var(--mc-muted); }\n.ekdp-mc-d-issue { font-size: 11.5px; line-height: 1.4; margin: 0; color: var(--mc-danger); }\n.ekdp-mc-d-notice {\n  padding: 8px 10px; border-radius: 7px; border: 1px solid var(--mc-border);\n  background: var(--mc-bg); color: var(--mc-muted); font-size: 12px; margin: 0;\n}\n.ekdp-mc-d-notice--warn {\n  border-color: color-mix(in srgb, var(--mc-warning) 50%, transparent);\n  background: var(--mc-warning-bg); color: var(--mc-text);\n}\n.ekdp-mc-d-foot {\n  display: flex; flex-wrap: wrap; gap: 8px; align-items: center;\n  padding-top: 9px; border-top: 1px solid var(--mc-border-soft);\n}\n.ekdp-mc-d-status { margin-right: auto; font-size: 12px; color: var(--mc-muted); overflow-wrap: anywhere; }\n.ekdp-mc-d-status[data-tone="ok"] { color: var(--mc-success); }\n.ekdp-mc-d-status[data-tone="error"] { color: var(--mc-danger); }\n.ekdp-mc-d-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }\n.ekdp-mc-d-primary {\n  display: inline-flex; align-items: center; justify-content: center; gap: 4px;\n  height: 28px; padding: 0 13px; border: 0; border-radius: 7px; background: var(--mc-accent);\n  color: #fff; font-family: var(--mc-font); font-size: 12.5px; font-weight: 500;\n  white-space: nowrap; flex-shrink: 0; cursor: pointer;\n}\n.ekdp-mc-d-primary:hover:not(:disabled) { filter: brightness(0.95); }\n.ekdp-mc-d-primary:disabled { opacity: .48; cursor: not-allowed; }\n.ekdp-mc-d-quiet {\n  display: inline-flex; align-items: center; justify-content: center; gap: 4px;\n  height: 28px; padding: 0 11px; border: 1px solid var(--mc-border); border-radius: 7px;\n  background: transparent; color: var(--mc-text); font-family: var(--mc-font);\n  font-size: 12.5px; white-space: nowrap; flex-shrink: 0; cursor: pointer;\n}\n.ekdp-mc-d-quiet:hover:not(:disabled) { background: var(--mc-hover); }\n.ekdp-mc-d-quiet:disabled { opacity: .48; cursor: not-allowed; }\n@media (prefers-reduced-motion: reduce) {\n  .ekdp-mc-tb-btn, .ekdp-mc-row-btn, .ekdp-mc-row-caret, .ekdp-mc-d-pill, .ekdp-mc-d-input, .ekdp-mc-d-preset, .ekdp-mc-sel-input { transition: none; }\n}\n\n.ekdp-mc-root [hidden] { display: none !important; }\n.ekdp-mc-header { flex-wrap: wrap; justify-content: space-between; }\n.ekdp-mc-header-actions, .ekdp-mc-toolbar, .ekdp-mc-quick-card { display: flex; flex-wrap: wrap; align-items: center; }\n.ekdp-mc-header-actions { flex-shrink: 1; }\n.ekdp-mc-toolbar input, .ekdp-mc-toolbar select {\n  min-width: 0; min-height: 29px; padding: 3px 8px; border: 1px solid var(--ekdp-border);\n  border-radius: var(--ekdp-radius-sm); background: var(--ekdp-surface); color: var(--ekdp-text); font: inherit;\n}\n.ekdp-mc-toolbar input { flex: 1 1 170px; }\n.ekdp-mc-toolbar select { flex: 0 1 165px; max-width: 100%; }\n.ekdp-mc-root :is(.ekdp-p-btn, .ekdp-mc-toolbar input, .ekdp-mc-toolbar select):focus-visible {\n  outline: 2px solid var(--ekdp-accent); outline-offset: 2px;\n}\n.ekdp-mc-groups { display: grid; }\n.ekdp-mc-group { border: 1px solid var(--ekdp-line); border-radius: var(--ekdp-radius-md); }\n.ekdp-mc-group-head { margin: 0; }\n.ekdp-mc-item-row { display: flex; align-items: center; justify-content: space-between; }\n.ekdp-mc-item-main { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 8px; }\n.ekdp-mc-item-summary { color: var(--ekdp-text-secondary); font-variant-numeric: tabular-nums; text-align: right; }\n.ekdp-mc-quick-meta { margin: 0; }\n.ekdp-mc-subtitle[data-tone="error"] { color: var(--ekdp-danger); }\n.ekdp-mc-editor-form { display: grid; gap: 12px; min-width: 0; }\n.ekdp-mc-change-preview { padding: 7px 0; border-block: 1px solid var(--mc-border-soft); }\n.ekdp-mc-catalog-preview { flex: 1 1 100%; }\n.ekdp-mc-catalog-changes { margin: 0; padding-inline-start: 20px; color: var(--mc-text); overflow-wrap: anywhere; }\n.ekdp-mc-d-status { margin: 0 auto 0 0; }\n.ekdp-mc-d-input, .ekdp-mc-change-preview { font-variant-numeric: tabular-nums; }\n.ekdp-mc-tb-btn--primary {\n  border-color: color-mix(in srgb, var(--mc-accent) 48%, var(--mc-border));\n  background: var(--mc-accent-soft); color: var(--mc-accent-text); font-weight: 600;\n}\n.ekdp-mc-tb-btn--primary:hover:not(:disabled) {\n  border-color: var(--mc-accent);\n  background: color-mix(in srgb, var(--mc-accent) 18%, var(--mc-bg));\n}\n.ekdp-mc-catalog-age {\n  font-size: 11px; color: var(--mc-muted); white-space: nowrap; font-variant-numeric: tabular-nums;\n}\n.ekdp-mc-row-readonly[data-ekdp-mc-pending="1"] {\n  color: var(--mc-accent-text); font-weight: 600;\n}\n.ekdp-mc-source-badge {\n  display: inline-flex; align-items: center; height: 18px; padding: 0 6px; border-radius: 999px;\n  font-size: 10.5px; font-weight: 600; line-height: 1; white-space: nowrap; flex-shrink: 0;\n  border: 1px solid var(--mc-border); background: var(--mc-bg); color: var(--mc-muted);\n}\n.ekdp-mc-source-badge[data-level="L1_upstream"],\n.ekdp-mc-source-badge[data-level="L2_official_exact"] {\n  border-color: color-mix(in srgb, var(--mc-success) 42%, transparent);\n  background: color-mix(in srgb, var(--mc-success) 12%, transparent);\n  color: var(--mc-success);\n}\n.ekdp-mc-source-badge[data-level="L3_name_match"] {\n  border-color: color-mix(in srgb, var(--mc-accent) 42%, transparent);\n  background: var(--mc-accent-soft);\n  color: var(--mc-accent-text);\n}\n.ekdp-mc-source-badge[data-level="L4_family_heuristic"] {\n  border-color: color-mix(in srgb, var(--mc-warning) 48%, transparent);\n  background: var(--mc-warning-bg);\n  color: var(--mc-text);\n}\n.ekdp-mc-discover-drawer { flex: 1 1 100%; }\n.ekdp-mc-discover-sec { display: flex; flex-direction: column; gap: 8px; min-width: 0; }\n.ekdp-mc-discover-sec + .ekdp-mc-discover-sec {\n  padding-top: 10px; border-top: 1px solid var(--mc-border-soft);\n}\n.ekdp-mc-discover-sec-head {\n  display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap;\n}\n.ekdp-mc-discover-filter { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }\n.ekdp-mc-discover-search { flex: 1 1 180px; }\n.ekdp-mc-discover-list {\n  display: flex; flex-direction: column; gap: 4px; max-height: 240px; overflow-y: auto;\n  padding: 6px; border: 1px solid var(--mc-border-soft); border-radius: 8px; background: var(--mc-bg);\n}\n.ekdp-mc-discover-item {\n  display: flex; align-items: flex-start; gap: 8px; padding: 6px 8px; border-radius: 6px;\n  cursor: pointer; transition: background .12s ease;\n}\n.ekdp-mc-discover-item:hover { background: var(--mc-hover); }\n.ekdp-mc-discover-item input[type="checkbox"] { margin-top: 3px; flex-shrink: 0; accent-color: var(--mc-accent); }\n.ekdp-mc-discover-item-body { display: flex; flex-direction: column; gap: 2px; min-width: 0; flex: 1; }\n.ekdp-mc-discover-item-head { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; min-width: 0; }\n.ekdp-mc-discover-item-id { font-family: var(--mc-mono); font-size: 12px; font-weight: 600; color: var(--mc-text); overflow-wrap: anywhere; }\n.ekdp-mc-discover-item-name { font-size: 11.5px; color: var(--mc-muted); }\n.ekdp-mc-discover-diff-item { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; margin: 3px 0; }\n.ekdp-mc-inline-suggest {\n  grid-column: 1 / -1; display: flex; flex-direction: column; gap: 7px;\n  margin: 2px 0 6px; padding: 10px 12px; border: 1px solid color-mix(in srgb, var(--mc-accent) 34%, var(--mc-border));\n  border-radius: 9px; background: var(--mc-surface); color: var(--mc-text); font-size: 12px;\n  min-width: 0; cursor: default; -webkit-app-region: no-drag;\n}\n.ekdp-mc-inline-candidates { display: flex; flex-wrap: wrap; gap: 5px; }\n.ekdp-mc-inline-chip {\n  height: 22px; padding: 0 8px; border: 1px solid var(--mc-border); border-radius: 999px;\n  background: var(--mc-bg); color: var(--mc-muted); font: inherit; font-size: 11px; cursor: pointer;\n}\n.ekdp-mc-inline-chip.is-active {\n  border-color: var(--mc-accent); background: var(--mc-accent-soft); color: var(--mc-accent-text); font-weight: 600;\n}\n.ekdp-mc-inline-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }\n.ekdp-mc-inline-title-wrap { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }\n.ekdp-mc-inline-title { font-weight: 600; color: var(--mc-text); font-size: 12px; }\n.ekdp-mc-inline-summary { margin: 0; font-size: 11.5px; color: var(--mc-muted); font-variant-numeric: tabular-nums; }\n.ekdp-mc-inline-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; }\n.ekdp-mc-inline-check {\n  display: inline-flex; align-items: center; gap: 5px; font-size: 11.5px; color: var(--mc-muted);\n  cursor: pointer; user-select: none; margin-right: auto;\n}\n.ekdp-mc-inline-check input[type="checkbox"] { accent-color: var(--mc-accent); }\n@media (max-width: 500px) {\n  .ekdp-mc-item-row { align-items: flex-start; flex-direction: column; }\n  .ekdp-mc-item-main, .ekdp-mc-item-summary { flex: initial; max-width: 100%; text-align: left; }\n}\n\n.ekdp-mc-dialog-enhance {\n  display: flex; flex-direction: column; gap: 10px;\n  margin-top: 12px; padding: 0;\n  color: var(--mc-text);\n  font-family: var(--mc-font); font-size: 12.5px;\n  box-sizing: border-box; width: 100%;\n}\n.ekdp-mc-dialog-enhance *, .ekdp-mc-dialog-enhance *::before, .ekdp-mc-dialog-enhance *::after { box-sizing: border-box; }\n.ekdp-mc-de-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }\n.ekdp-mc-de-title { font-weight: 600; font-size: 12.5px; color: var(--mc-text); }\n.ekdp-mc-de-row { display: flex; flex-direction: column; gap: 5px; }\n.ekdp-mc-de-label { font-size: 12px; color: var(--mc-muted); font-weight: 500; }\n.ekdp-mc-de-pills { display: flex; flex-wrap: wrap; gap: 5px; align-items: center; }\n\n.ekdp-mc-de-row:has(> .ekdp-mc-de-switch), .ekdp-mc-de-row:has(> .ekdp-mc-de-modes) {\n  flex-direction: row; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px;\n}\n.ekdp-mc-de-row:has(> .ekdp-mc-de-switch) {\n  min-height: 40px; padding: 0 12px; background: var(--mc-hover); border-radius: var(--radius-md, 8px);\n}\n.ekdp-mc-de-row > .ekdp-mc-de-label { font-size: var(--text-sm, 13px); color: var(--mc-text); font-weight: 400; }\n.ekdp-mc-de-modes {\n  gap: 0; padding: 2px; border: 1px solid var(--mc-border); border-radius: var(--radius-md, 8px);\n  background: var(--mc-bg); max-width: 100%;\n}\n.ekdp-mc-de-pill, .ekdp-mc-de-chip {\n  border: 0; color: var(--mc-text); font: 500 var(--text-sm, 13px)/1 var(--mc-font); cursor: pointer;\n}\n.ekdp-mc-de-pill { padding: 5px 12px; background: transparent; border-radius: var(--radius-sm, 6px); }\n.ekdp-mc-de-pill[aria-pressed="true"] { background: var(--color-surface-raised, var(--ekdp-active)); }\n.ekdp-mc-de-chip { min-height: 28px; padding: 0 10px; border-radius: var(--radius-md, 8px); background: var(--mc-hover); }\n.ekdp-mc-de-chip:hover:not(:disabled), .ekdp-mc-de-pill[aria-pressed="false"]:hover:not(:disabled) { background: var(--ekdp-active); }\n.ekdp-mc-de-chip:disabled, .ekdp-mc-de-pill:disabled, .ekdp-mc-de-switch:disabled { opacity: .5; cursor: not-allowed; }\n.ekdp-mc-de-tokens { flex: 1 1 100%; }\n.ekdp-mc-de-chip--token { padding: 0 8px; font-family: var(--mc-mono); font-size: 12px; }\n.ekdp-mc-de-switch {\n  position: relative; flex: none; width: 32px; height: 18px; padding: 0; border-radius: 999px; border: 0;\n  background: color-mix(in srgb, var(--mc-text) 17%, transparent); cursor: pointer; font-size: 0;\n}\n.ekdp-mc-de-switch::after {\n  content: ""; position: absolute; top: 2px; left: 2px; width: 14px; height: 14px; border-radius: 50%; background: white;\n}\n.ekdp-mc-de-switch[aria-checked="true"] { background: var(--mc-accent); }\n.ekdp-mc-de-switch[aria-checked="true"]::after { transform: translateX(14px); }\n.ekdp-mc-dialog-enhance button:focus-visible { outline: 2px solid var(--mc-accent); outline-offset: 2px; }\n@media (forced-colors: active) {\n  .ekdp-mc-de-switch { border: 1px solid ButtonText; }\n  .ekdp-mc-de-switch::after { background: ButtonText; top: 1px; left: 1px; }\n}\n.ekdp-mc-de-actions .ekdp-mc-d-primary { height: 32px; padding: 0 10px; border-radius: var(--radius-button, 10px); font-size: var(--text-md, 14px); }\n.ekdp-mc-de-grid2 { display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 8px; }\n.ekdp-mc-de-field { display: flex; flex-direction: column; gap: 4px; min-width: 0; }\n.ekdp-mc-de-input {\n  width: 100%; min-width: 0; height: 32px; padding: 0 10px;\n  border-radius: var(--radius-sm, 6px); border: 1px solid var(--color-line-strong, var(--mc-border));\n  background: var(--color-surface-overlay, var(--mc-hover)); color: var(--mc-text); font: inherit;\n}\n.ekdp-mc-de-input:disabled { opacity: .65; }\n.ekdp-mc-de-input:focus-visible { outline: 2px solid var(--mc-accent); outline-offset: 1px; }\n.ekdp-mc-de-status { margin: 0; font-size: 12px; color: var(--mc-muted); overflow-wrap: anywhere; }\n.ekdp-mc-de-status:empty { display: none; }\n.ekdp-mc-de-status[data-tone="ok"] { color: var(--mc-success); }\n.ekdp-mc-de-status[data-tone="error"] { color: var(--mc-danger); }\n.ekdp-mc-de-actions { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }\n.ekdp-mc-de-hint { font-size: 11.5px; color: var(--mc-muted); }\n';

// plugins/model-config-src/src/styles/styles.js
var STYLE_ATTR = "data-ekdp-mc-styles";
var stylesByContainer = /* @__PURE__ */ new WeakMap();
var [PANEL_STYLES, TABLE_STYLES] = models_default.split("/* Provider table and shared editor */");
function resolveStyleContainer(targetEl) {
  const isDoc = targetEl && targetEl.nodeType === 9;
  const doc = isDoc ? targetEl : targetEl?.ownerDocument || (typeof document !== "undefined" ? document : null);
  if (!doc) return null;
  const rootNode = !isDoc && typeof targetEl?.getRootNode === "function" ? targetEl.getRootNode() : doc;
  const isShadow = Boolean(
    rootNode && rootNode !== doc && (typeof ShadowRoot !== "undefined" && rootNode instanceof ShadowRoot || rootNode.nodeType === 11 && "host" in rootNode)
  );
  if (isShadow) {
    return { doc, container: rootNode };
  }
  const container = doc.head || doc.documentElement || doc.body;
  return container ? { doc, container } : null;
}
function acquireStyles(targetEl, scope = "panel") {
  const resolved = resolveStyleContainer(targetEl);
  if (!resolved) return () => {
  };
  const { doc, container } = resolved;
  let scopedMap = stylesByContainer.get(container);
  if (!scopedMap) {
    scopedMap = /* @__PURE__ */ new Map();
    stylesByContainer.set(container, scopedMap);
  }
  let entry = scopedMap.get(scope);
  if (!entry || entry.style.isConnected === false) {
    const style = doc.createElement("style");
    style.setAttribute(STYLE_ATTR, scope);
    style.textContent = scope === "table" ? TABLE_STYLES : PANEL_STYLES + TABLE_STYLES.slice(TABLE_STYLES.indexOf("[data-ekdp-mc-mount][hidden]"));
    container.append(style);
    entry = { style, refs: 0 };
    scopedMap.set(scope, entry);
  }
  entry.refs += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    entry.refs -= 1;
    if (entry.refs <= 0) {
      entry.style.remove?.();
      scopedMap.delete(scope);
      if (scopedMap.size === 0) stylesByContainer.delete(container);
    }
  };
}

// plugins/model-config-src/src/ui/editor-form.js
function button(doc, className, label, action, click) {
  const node = createNode(doc, "button", className, label);
  node.type = "button";
  if (action) node.setAttribute("data-ekdp-mc-action", action);
  if (click) node.addEventListener("click", click);
  return node;
}
function readExpectedRevision(model) {
  return typeof model?.revision === "string" && model.revision.trim() ? model.revision.trim() : void 0;
}
function createEditorForm({ doc, core, store, model, keys, batch = false, stageOnly = false, valid, onSave, onChange = () => {
}, onClose }) {
  let base = model;
  let draft = createDraftFromModel(base);
  if (batch) {
    draft.offEffortText = "";
    draft.offEffortTouched = false;
  }
  const initialRevisions = /* @__PURE__ */ new Map();
  for (const key of keys) {
    const item = !batch && key === model?.qualifiedKey ? model : store?.snapshot?.byKey?.get?.(key);
    const rev = readExpectedRevision(item);
    if (rev !== void 0) initialRevisions.set(key, rev);
  }
  let patch;
  let revision = 0;
  let saving = false;
  let suggesting = false;
  let disposed = false;
  let pendingBase;
  let suggestionController;
  const composing = /* @__PURE__ */ new Set();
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
  capSec.append(
    createNode(doc, "span", "ekdp-mc-d-label", capTitle),
    capPills,
    createNode(doc, "p", "ekdp-mc-d-meta", "开启图片输入后，此模型可读取对话里的图片。"),
    custom
  );
  const modes = group("思考模式");
  for (const mode of THINKING_MODES) {
    const control = pill(modes, mode.label, { kind: "mode", mode: mode.key }, () => draft.thinking === mode.key, () => {
      draft.thinking = mode.key;
    });
    control.title = mode.hint;
  }
  const efforts = group("支持的思考强度");
  const effortControls = /* @__PURE__ */ new Set();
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
  offEffortInput.addEventListener("input", (event) => {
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
  thinkSec.append(
    createNode(doc, "span", "ekdp-mc-d-label", "思考模式"),
    modes,
    createNode(doc, "p", "ekdp-mc-d-meta", "控制模型是否在回答前思考，以及能选哪些思考强度。"),
    efforts,
    defaultEffortInfo,
    offEffortWrap
  );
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
    input.addEventListener("input", (event) => {
      if (!event.isComposing && !composing.has(input)) change(() => write(input.value));
    });
    const choices = createNode(doc, "div", "ekdp-mc-d-presets");
    const shortcuts = presets.map(({ label: size, value }) => ({
      value,
      control: button(doc, "ekdp-mc-d-preset", size, "", () => change(() => write(size)))
    }));
    if (key === "output") shortcuts.push({
      value: null,
      control: button(doc, "ekdp-mc-d-preset", "使用默认值", "", () => change(() => write("", true)))
    });
    choices.append(...shortcuts.map(({ control }) => control));
    const meta = createNode(doc, "p", "ekdp-mc-d-meta");
    const issue = createNode(doc, "p", "ekdp-mc-d-issue");
    issue.setAttribute("role", "status");
    section.append(
      createNode(doc, "span", "ekdp-mc-d-label", label),
      createNode(doc, "p", "ekdp-mc-d-meta", explanation),
      input,
      choices,
      meta,
      issue
    );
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
  const save = !readOnly() && button(doc, "ekdp-mc-d-primary", stageOnly ? batch ? `暂存到 ${keys.length} 个模型` : "暂存" : batch ? `保存到 ${keys.length} 个模型` : "保存", "save", () => void saveForm());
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
  node.addEventListener("focusout", () => queueMicrotask(() => {
    if (!disposed) tryRebase();
  }));
  function render() {
    const next = project();
    const locked = store.isBusy(keys);
    const reason = readOnly() ? base.readonlyReason || "当前模型为只读，无法直接写入配置。" : "";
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
      batch ? "仅非空值会批量写入；留空省略并保留各模型原有设置，不可用于清空已有值。" : `当前值：${base.offEffort || "未设置"}。仅非空值可写，省略保留原值${base.offEffort ? "，不可清空已有值" : ""}。`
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
  function reset(model2 = pendingBase ?? base) {
    pendingBase = null;
    base = model2;
    draft = createDraftFromModel(model2);
    if (batch) {
      draft.offEffortText = "";
      draft.offEffortTouched = false;
    } else {
      initialRevisions.clear();
      const rev = readExpectedRevision(model2);
      if (rev !== void 0 && model2?.qualifiedKey) initialRevisions.set(model2.qualifiedKey, rev);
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
      expectedRevisions: new Map(initialRevisions)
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
    const timeout = setTimeout(() => controller.abort(), 12e3);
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
        ...base,
        knownCaps: [...draft.caps],
        thinking: draft.thinking,
        supportEfforts: [...draft.efforts],
        offEffort: String(draft.offEffortText ?? "").trim(),
        maxContextSize: parseTokenSize(draft.contextText).value ?? base.maxContextSize,
        maxOutputSize: requested.patch.effectiveOutput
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
    get isComposing() {
      return composing.size > 0;
    },
    get isSaving() {
      return saving;
    },
    get isDirty() {
      return !readOnly() && project().dirty;
    },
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
    }
  };
}

// plugins/model-config-src/src/ui/overview.js
function mountOverview(ctx, container, store) {
  const doc = container.ownerDocument || document;
  const win = doc.defaultView || globalThis.window;
  const releaseStyles = acquireStyles(container);
  const root = createNode(doc, "section", "ekdp-mc-root");
  root.tabIndex = -1;
  root.setAttribute("aria-label", "模型能力总览与快捷配置");
  const stopTheme = observeTheme(ctx, root);
  const sync = connectSync(win, store);
  const rows = /* @__PURE__ */ new Map();
  const groups = /* @__PURE__ */ new Map();
  const dirty = /* @__PURE__ */ new Set();
  let activeKey = "";
  let disposed = false;
  let refreshing = false;
  let batchSaving = false;
  let applyingSnapshot = false;
  const header = createNode(doc, "div", "ekdp-mc-header");
  const heading = createNode(doc, "div", "ekdp-mc-heading");
  heading.append(
    createNode(doc, "h2", "ekdp-mc-title", "模型能力总览"),
    createNode(doc, "p", "ekdp-mc-subtitle", "看这个模型能否看图、思考，以及能读多少内容。")
  );
  const providers = button(doc, "ekdp-p-btn", "前往提供商设置", "", async () => {
    try {
      if (ctx.ui?.openSettings) await ctx.ui.openSettings("providers");
      else await ctx.host?.openSettings?.("providers");
    } catch (error) {
      setTextIfChanged(feedback, errorMessage(error));
    }
  });
  providers.setAttribute("data-ekdp-mc-open-providers", "1");
  let catalogRefreshing = false;
  const catalogRefreshBtn = button(doc, "ekdp-p-btn", "更新模型库", "refresh-catalog", async () => {
    if (disposed || catalogRefreshing) return;
    catalogRefreshing = true;
    catalogRefreshBtn.disabled = true;
    setTextIfChanged(feedback, "正在更新公共模型库（models.dev + OpenRouter）…");
    try {
      const status = await refreshPublicCatalog(ctx.core);
      if (!disposed) {
        setTextIfChanged(feedback, `公共模型库已更新：${formatCatalogFreshness(status)}。`);
      }
    } catch (error) {
      if (!disposed) setTextIfChanged(feedback, `更新模型库失败（已保留旧缓存）：${errorMessage(error)}`);
    } finally {
      catalogRefreshing = false;
      if (!disposed) catalogRefreshBtn.disabled = false;
    }
  });
  const refresh = button(doc, "ekdp-p-btn", "刷新", "refresh", () => void reload(true));
  const headerActions = createNode(doc, "div", "ekdp-mc-header-actions");
  headerActions.append(providers, catalogRefreshBtn, refresh);
  header.append(heading, headerActions);
  const toolbar = createNode(doc, "div", "ekdp-mc-toolbar");
  const search = createNode(doc, "input", "ekdp-mc-search");
  search.type = "search";
  search.placeholder = "搜索模型名称或 ID";
  search.setAttribute("aria-label", "搜索模型");
  const filter = createNode(doc, "select", "ekdp-mc-filter");
  filter.setAttribute("aria-label", "按供应商筛选");
  const saveAll = button(doc, "ekdp-p-btn ekdp-p-btn-primary", "保存全部修改", "save-all", () => void saveDirty());
  const discardAll = button(doc, "ekdp-p-btn", "放弃全部修改", "discard-all", () => {
    for (const view of [...dirty]) view.editor.reset(store.snapshot.byKey.get(view.key));
    setTextIfChanged(feedback, "已放弃未保存的修改。");
  });
  const notice = createNode(doc, "p", "ekdp-mc-subtitle");
  notice.setAttribute("role", "status");
  const feedback = createNode(doc, "p", "ekdp-mc-subtitle");
  feedback.setAttribute("role", "status");
  toolbar.append(search, filter, saveAll, discardAll);
  const pending = createNode(doc, "details", "ekdp-mc-pending");
  const pendingTitle = createNode(doc, "summary", "ekdp-mc-subtitle");
  const pendingList = createNode(doc, "ul", "ekdp-mc-catalog-changes");
  pending.append(pendingTitle, pendingList);
  const list = createNode(doc, "div", "ekdp-mc-groups");
  root.append(header, toolbar, notice, feedback, pending, list);
  container.append(root);
  function updateStatus() {
    const { loaded, error, models } = store.snapshot;
    const message = error ? `读取模型失败。已保留当前页面和草稿，可点击刷新重试。${errorMessage(error)}` : !loaded ? "正在读取已保存的模型…" : !models.length ? "还没有已保存的模型。请前往提供商设置，添加并保存模型。" : ![...groups.values()].some((group) => !group.node.hidden) ? "没有符合搜索条件的模型。" : "";
    setTextIfChanged(notice, message);
    notice.hidden = !message;
    notice.dataset.tone = error ? "error" : "";
    refresh.disabled = refreshing;
  }
  function updateActions() {
    saveAll.hidden = discardAll.hidden = !dirty.size;
    saveAll.disabled = batchSaving || [...dirty].some((row) => store.isBusy([row.key]));
    discardAll.disabled = saveAll.disabled;
    setTextIfChanged(saveAll, `保存 ${dirty.size} 项修改`);
    pending.hidden = !dirty.size;
    setTextIfChanged(pendingTitle, `查看 ${dirty.size} 个模型的待保存修改`);
  }
  function projectRow(view) {
    const draft = view.editor?.capture();
    if (view.editor?.isDirty) {
      if (!dirty.has(view)) pendingList.append(view.pending);
      dirty.add(view);
      const changes = describeChanges(draft.model, draft.patch.edit);
      if (draft.patch.hasError) changes.push(draft.patch.errors.context || draft.patch.errors.output || draft.patch.errors.offEffort);
      setTextIfChanged(view.pending, `${view.key}：${changes.join("；")}`);
    } else if (dirty.delete(view)) view.pending.remove();
    view.node.classList.toggle("is-dirty", dirty.has(view));
    view.dot.hidden = !dirty.has(view);
    const current = view.model;
    const preview = draft ? {
      ...current,
      knownCaps: [...draft.draft.caps],
      thinking: draft.draft.thinking,
      supportEfforts: draft.draft.thinking === "none" ? [] : [...draft.draft.efforts],
      maxContextSize: draft.patch.effectiveContext,
      maxOutputSize: draft.patch.effectiveOutput
    } : current;
    const summaryText = summarizeModelCapabilities(preview, current.managed || current.readonly);
    setTextIfChanged(view.summary, current.readonly ? `只读 · ${summaryText}` : summaryText);
    if (current.readonly && current.readonlyReason) view.trigger.title = current.readonlyReason;
    else view.trigger.removeAttribute("title");
    if (!applyingSnapshot) updateActions();
  }
  function groupFor(provider) {
    if (groups.has(provider)) return groups.get(provider);
    const node = createNode(doc, "section", "ekdp-mc-group ekdp-p-card");
    const label = provider ? `${provider}${provider.startsWith("managed:") ? " · 官方托管只读" : ""}` : "未关联供应商";
    const heading2 = createNode(doc, "h3", "ekdp-mc-group-head ekdp-mc-provider-name", label);
    const body = createNode(doc, "div", "ekdp-mc-list");
    node.append(heading2, body);
    list.append(node);
    const group = { node, body };
    groups.set(provider, group);
    return group;
  }
  function createRow(model) {
    const key = model.qualifiedKey;
    const node = createNode(doc, "div", "ekdp-mc-item");
    const title = createNode(doc, "span", "ekdp-mc-item-name", model.name);
    const dot = createNode(doc, "span", "ekdp-mc-dirty-dot");
    dot.setAttribute("aria-label", "有待保存的修改");
    const detail = createNode(doc, "span", "ekdp-mc-item-id", model.modelId);
    const main = createNode(doc, "span", "ekdp-mc-item-main");
    main.append(title, dot, detail);
    const summary = createNode(doc, "span", "ekdp-mc-item-summary");
    const trigger = button(doc, "ekdp-mc-item-row", void 0, "model-toggle", () => toggle(view));
    trigger.setAttribute("aria-expanded", "false");
    trigger.append(main, summary);
    const holder = createNode(doc, "div", "ekdp-mc-editor");
    holder.hidden = true;
    const missing = createNode(doc, "p", "ekdp-mc-d-issue", "核心列表暂时找不到此模型。当前草稿已保留，模型重新出现后可继续保存。");
    missing.hidden = true;
    holder.append(missing);
    node.append(trigger, holder);
    const view = { key, model, node, title, dot, summary, trigger, holder, missing, pending: createNode(doc, "li"), editor: null };
    rows.set(key, view);
    groupFor(model.provider).body.append(node);
    return view;
  }
  function show(view, open) {
    view.holder.hidden = !open;
    view.trigger.setAttribute("aria-expanded", String(open));
    view.node.classList.toggle("is-expanded", open);
    if (!open) view.editor?.invalidateSuggestion();
  }
  function toggle(view) {
    const previous = rows.get(activeKey);
    if (previous) show(previous, false);
    if (previous === view) {
      activeKey = "";
      return;
    }
    activeKey = view.key;
    if (!view.editor) {
      const valid = () => !disposed && rows.get(view.key) === view && store.snapshot.byKey.has(view.key);
      view.editor = createEditorForm({
        doc,
        core: ctx.core,
        store,
        model: view.model,
        keys: [view.key],
        valid,
        onChange: () => projectRow(view),
        onSave: async (edit, expectedRevision) => {
          const entry = expectedRevision !== void 0 ? { model: view.key, edit, expectedRevision } : { model: view.key, edit };
          const provider = view.editor.capture().model.provider || view.model.provider;
          const receipts = await store.save(provider, [entry]);
          const refreshed = await sync.saved();
          return { model: receipts.get(view.key) ?? (refreshed ? store.snapshot.byKey.get(view.key) : null) };
        }
      });
      view.holder.append(view.editor.node);
    }
    show(view, true);
  }
  function applyFilters() {
    const query = String(search.value ?? "").trim().toLowerCase();
    const provider = filter.value || "";
    const visible2 = /* @__PURE__ */ new Set();
    for (const view of rows.values()) {
      const model = view.model;
      view.node.hidden = Boolean(provider && provider !== model.provider || query && !`${model.name} ${view.key}`.toLowerCase().includes(query));
      if (!view.node.hidden) visible2.add(model.provider);
    }
    for (const [key, group] of groups) group.node.hidden = !visible2.has(key);
    updateStatus();
  }
  search.addEventListener("input", applyFilters);
  filter.addEventListener("change", applyFilters);
  function applySnapshot() {
    const { models, byKey } = store.snapshot;
    applyingSnapshot = true;
    for (const view of rows.values()) {
      const missing = !byKey.has(view.key);
      view.missing.hidden = !missing;
      if (!missing || view.editor?.isDirty || view.editor?.isComposing || activeKey === view.key) continue;
      view.editor?.dispose();
      view.node.remove();
      rows.delete(view.key);
    }
    for (const model of models) {
      const view = rows.get(model.qualifiedKey) ?? createRow(model);
      view.model = model;
      setTextIfChanged(view.title, model.name);
      view.editor?.rebase(model);
      projectRow(view);
    }
    const providers2 = [...new Set(models.map((model) => model.provider).filter(Boolean))].sort();
    const value = filter.value;
    const options = [["", "全部供应商"], ...providers2.map((provider) => [provider, provider])];
    if (options.length !== filter.children.length || options.some(([id], index) => filter.children[index]?.value !== id)) {
      filter.replaceChildren(...options.map(([id, label]) => {
        const option = createNode(doc, "option", "", label);
        option.value = id;
        return option;
      }));
      filter.value = providers2.includes(value) ? value : "";
    }
    applyingSnapshot = false;
    updateActions();
    applyFilters();
  }
  async function saveDirty() {
    const views = [...dirty];
    if (disposed || !views.length) return;
    const candidates = views.map((view) => ({ view, saved: view.editor.capture() }));
    const invalid = candidates.find(({ view, saved }) => view.editor.isComposing || saved.patch.hasError || !store.snapshot.byKey.has(view.key));
    if (invalid) {
      const { view, saved } = invalid;
      if (activeKey !== view.key) toggle(view);
      view.editor.report(saved.patch.errors.context || saved.patch.errors.output || saved.patch.errors.offEffort || "请确认模型仍存在并完成当前输入后重试。", "error");
      return;
    }
    const release = store.lock(views.map((view) => view.key));
    if (!release) return;
    batchSaving = true;
    updateActions();
    setTextIfChanged(feedback, "正在保存并核对…");
    const byProvider = /* @__PURE__ */ new Map();
    for (const candidate of candidates) {
      const provider = candidate.saved.model.provider;
      if (!byProvider.has(provider)) byProvider.set(provider, []);
      byProvider.get(provider).push(candidate);
    }
    const succeeded = [];
    const failed = [];
    try {
      for (const [provider, items] of byProvider) {
        if (disposed) break;
        try {
          const entries = items.map(({ view, saved }) => saved.expectedRevision !== void 0 ? { model: view.key, edit: saved.patch.edit, expectedRevision: saved.expectedRevision } : { model: view.key, edit: saved.patch.edit });
          const receipts = await store.save(provider, entries, true);
          for (const item of items) succeeded.push({ ...item, receipt: receipts.get(item.view.key) });
        } catch (error) {
          failed.push(provider);
          for (const { view } of items) view.editor.report(`保存失败。草稿已保留，可重试。${errorMessage(error)}`, "error");
        }
      }
      if (succeeded.length) {
        const refreshed = await sync.saved();
        if (disposed) return;
        for (const { saved, view, receipt } of succeeded) {
          view.editor.finish(saved, { model: receipt ?? (refreshed ? store.snapshot.byKey.get(view.key) : null) });
        }
      }
      if (!disposed) setTextIfChanged(feedback, failed.length ? `已保存 ${succeeded.length} 个模型。${failed.join("、")} 保存失败，草稿已保留，可重试。` : `已保存 ${succeeded.length} 个模型。下次对话按所用模型的新设置运行。`);
    } finally {
      batchSaving = false;
      release();
      if (!disposed) updateActions();
    }
  }
  async function reload(force = false) {
    refreshing = true;
    updateStatus();
    await store.refresh({ force });
    if (!disposed) {
      refreshing = false;
      updateStatus();
    }
  }
  const unsubscribe = store.subscribe((change) => {
    if (change.type === "snapshot") applySnapshot();
    else {
      for (const key of change.keys) rows.get(key)?.editor?.render();
      updateActions();
    }
  });
  const focus = () => {
    root.scrollIntoView?.({ block: "start" });
    root.focus?.();
  };
  win?.addEventListener?.(FOCUS_EVENT, focus);
  applySnapshot();
  if (!store.snapshot.loaded) void reload();
  return () => {
    if (disposed) return;
    disposed = true;
    unsubscribe();
    sync.release();
    win?.removeEventListener?.(FOCUS_EVENT, focus);
    for (const view of rows.values()) view.editor?.dispose();
    stopTheme();
    releaseStyles();
    root.remove();
  };
}

// plugins/model-config-src/src/services/host-table.js
var TABLE_MOUNT_ATTR = "data-ekdp-mc-mount";
var TABLE_MOUNT_SELECTOR = `[${TABLE_MOUNT_ATTR}]`;
function stripFirstSlashSegment(value) {
  const text = String(value ?? "").trim();
  const idx = text.indexOf("/");
  return idx > 0 && idx < text.length - 1 ? text.slice(idx + 1) : text;
}
function setNativeInputValue(input, nextValue) {
  if (!input) return false;
  const str = String(nextValue);
  if (input.value === str) return false;
  const win = input.ownerDocument?.defaultView || (typeof window !== "undefined" ? window : globalThis);
  const proto = win?.HTMLInputElement?.prototype || (typeof HTMLInputElement !== "undefined" ? HTMLInputElement.prototype : null);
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
var MODEL_TABLE = ".pmt, [data-model-table]";
var MODEL_ROW = ".pmt-grid, [data-model-row]";
var HEADER = ".pmt-head, [data-model-header]";
function visible(node, boundary) {
  for (let current = node; current && current !== boundary; current = current.parentElement) {
    if (current.hidden || current.hasAttribute?.("hidden") || current.getAttribute?.("aria-hidden") === "true" || current.style?.display === "none") return false;
  }
  return true;
}
function findHostTable(container, scope) {
  const ownForm = container.closest?.(".pf");
  const forms = ownForm ? [ownForm] : [...scope?.querySelectorAll?.(".pf") ?? []];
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
  return [...node.children].filter((child) => !child.hasAttribute(TABLE_MOUNT_ATTR));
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
function inspectHostTable(table) {
  const grids = [...table.querySelectorAll(`${MODEL_ROW}, ${HEADER}`)].filter((node) => node.closest(MODEL_TABLE) === table);
  const heads = grids.filter((node) => node.matches(HEADER));
  if (heads.length !== 1) return null;
  const head = heads[0];
  const columns = hostChildren(head).map((node) => fieldRole(node) ?? columnName(node.textContent));
  const hasName = columns.length === 4;
  const expected = hasName ? ["id", "context", "name", "action"] : ["id", "context", "action"];
  if (columns.length !== expected.length || !expected.every((role, index) => columns[index] === role)) return null;
  const fields = /* @__PURE__ */ new Map();
  let nativeReadonly;
  for (const row of grids) {
    if (row === head) continue;
    const controls = inspectHostRow(row, hasName);
    if (!controls || nativeReadonly !== void 0 && controls.readonly !== nativeReadonly) return null;
    nativeReadonly = controls.readonly;
    fields.set(row, controls);
  }
  return { head, hasName, fields, nativeReadonly: Boolean(nativeReadonly) };
}
function inspectHostRow(row, hasName) {
  const children = hostChildren(row);
  const [id, context, name] = children;
  const action = children.at(-1);
  const textInput = (node, role, types) => node?.tagName === "INPUT" && types.includes(node.getAttribute("type") || node.type || "text") && (fieldRole(node) === null || fieldRole(node) === role);
  const readonly = !children.some((child) => child?.classList?.contains?.("pmt-actions")) && action?.tagName === "SPAN" && !action.textContent.trim() && [id, context, ...hasName ? [name] : []].every((node) => node?.disabled || node?.hasAttribute("disabled"));
  const actionButtons = action && action.tagName !== "BUTTON" ? [...action.querySelectorAll?.("button") ?? []].filter((btn) => !btn.closest?.(TABLE_MOUNT_SELECTOR)) : [];
  const removeBtn = action?.tagName === "BUTTON" ? action : actionButtons.at(-1) ?? null;
  const advancedBtn = actionButtons.length > 1 ? findOfficialAdvancedButton(action) : null;
  if (children.length !== (hasName ? 4 : 3) || !(action?.tagName === "BUTTON" || action?.tagName === "SPAN" || readonly) || actionButtons.length > 0 && !removeBtn || !textInput(id, "id", ["text"]) || !textInput(context, "context", ["text", "number"]) || hasName && !textInput(name, "name", ["text"])) return null;
  return { id, context, name: hasName ? name : null, action, removeAction: removeBtn, advancedAction: advancedBtn, readonly };
}
function findOfficialAdvancedButton(container) {
  if (!container) return null;
  const buttons = [...container.querySelectorAll?.("button") ?? []].filter((btn) => !btn.closest?.(TABLE_MOUNT_SELECTOR));
  for (const btn of buttons) {
    const label = `${btn.getAttribute?.("aria-label") || ""} ${btn.getAttribute?.("title") || ""}`.trim().toLowerCase();
    if (/高级|advanced|model settings/.test(label)) return btn;
  }
  if (buttons.length >= 2) return buttons[0];
  return null;
}
function readFormConnectionInfo(form) {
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
  const select = [...form.querySelectorAll("select")].find((el) => !el.closest?.(`${MODEL_TABLE}, ${TABLE_MOUNT_SELECTOR}`));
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
function findAddModelButton(table) {
  if (!table) return null;
  const buttons = [...table.querySelectorAll("button")].filter(
    (btn) => !btn.closest?.(TABLE_MOUNT_SELECTOR) && !btn.closest?.(MODEL_ROW) && !btn.disabled
  );
  return buttons.find((btn) => /添加模型|新增模型|add\s*model|\+/i.test(String(btn.textContent || btn.getAttribute?.("aria-label") || ""))) ?? buttons[buttons.length - 1] ?? null;
}
function providerIdentity(form) {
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
  const candidate = candidates.find((item) => !["password", "checkbox", "hidden"].includes(item.type) && !item.closest(`.pf-key-wrap, ${MODEL_TABLE}, ${TABLE_MOUNT_SELECTOR}`) && !/^https?:\/\//i.test(String(item.value ?? "").trim())) ?? null;
  return { name: String(candidate?.value ?? "").trim(), input: candidate, explicit: false };
}
function resolveTableProviderId(form, normalizedItems, rowModelIds = [], options = {}) {
  const readonly = (status, reason) => ({ providerId: "", status, readonly: true, managed: false, reason });
  if (!form) return readonly("missing", "未检测到官方供应商表单。");
  if (form.closest?.(".ap")) return readonly("new-form", "新建供应商尚未保存，保存后再配置模型能力与限制。");
  const index = options.index || buildModelIndex(normalizedItems.map((item) => ({
    id: item.id,
    provider: item.provider,
    model: item.modelId
  })));
  const { name, explicit } = options.identity ?? providerIdentity(form);
  const matches = /* @__PURE__ */ new Set();
  for (const id of rowModelIds) {
    const rowId = String(id ?? "").trim();
    for (const provider of index.providersById.get(rowId) ?? []) matches.add(provider);
    if (!options.hostSupportsSlashKey && rowId.includes("/")) {
      for (const provider of index.providersById.get(stripFirstSlashSegment(rowId)) ?? []) matches.add(provider);
    }
  }
  const namedProvider = index.byProvider.has(name);
  if (namedProvider && matches.size && !matches.has(name) || !explicit && matches.size > 1) {
    return readonly("ambiguous", "供应商与模型表无法唯一匹配。请在模型能力总览中编辑。");
  }
  const providerId = namedProvider ? name : !explicit && matches.size === 1 ? matches.values().next().value : "";
  if (!providerId) return readonly("unmatched", "未匹配到已保存的供应商，请先点击官方表单「保存」。");
  const managed = providerId.startsWith("managed:");
  return {
    providerId,
    status: managed ? "managed" : "ready",
    readonly: managed,
    managed,
    reason: managed ? "内置订阅供应商由官方托管，模型能力与限制为只读。" : ""
  };
}
function rowAlias(id) {
  return stripFirstSlashSegment(id);
}
function resolveRowModelRecord({
  providerId,
  rowModelId,
  rawItems = [],
  normalizedItems = [],
  rowContextText = "",
  hostSupportsSlashKey = false,
  sessionSavedModels,
  knownOutputs,
  allRowModelIds = [],
  rowIds,
  aliases,
  index = buildModelIndex(rawItems, knownOutputs)
}) {
  const cleanId = String(rowModelId ?? "").trim();
  const writeKey = providerId && cleanId ? `${providerId}/${cleanId}` : "";
  const unavailable = { saved: false, writeKey, model: null, slashReadbackLimited: false };
  if (!writeKey) return unavailable;
  const count = rowIds?.get(cleanId)?.size ?? allRowModelIds.filter((id) => id === cleanId).length;
  if (count > 1) return { ...unavailable, reason: "模型 ID 重复，无法安全编辑。请在总览中选择已保存模型。" };
  const alias = rowAlias(cleanId);
  const aliasCount = aliases?.get(alias)?.size ?? allRowModelIds.filter((id) => rowAlias(id) === alias).length;
  const hasCollision = !hostSupportsSlashKey && aliasCount > 1;
  const exact = index.byKey.get(writeKey) ?? normalizedItems.find((item) => item.qualifiedKey === writeKey);
  if (hasCollision) return { ...unavailable, reason: "此核心版本无法区分这些带斜杠的模型 ID。" };
  if (exact && (!cleanId.includes("/") || index.exactRawKeys.has(writeKey))) {
    return { saved: true, writeKey, model: exact, slashReadbackLimited: false };
  }
  if (hostSupportsSlashKey || alias === cleanId) return unavailable;
  const saved = sessionSavedModels?.get(writeKey);
  if (!saved && !index.byProvider.get(providerId)?.has(alias) && !normalizedItems.some((item) => item.provider === providerId && item.modelId === alias)) return unavailable;
  const managed = providerId.startsWith("managed:");
  const model = saved ?? {
    id: writeKey,
    qualifiedKey: writeKey,
    provider: providerId,
    modelId: cleanId,
    name: cleanId,
    knownCaps: [],
    customCaps: [],
    thinking: "none",
    supportEfforts: [],
    maxContextSize: parseTokenSize(rowContextText).value || 0,
    maxOutputSize: knownOutputs?.get(writeKey),
    managed,
    readonly: managed,
    readonlyReason: ""
  };
  return { saved: true, writeKey, model, slashReadbackLimited: true, hasSessionSnapshot: Boolean(saved) };
}

// plugins/model-config-src/src/services/pending-drafts.js
var PENDING_MODELS_KEY = /* @__PURE__ */ Symbol.for("ekd.providerPendingModels");
var NEW_PROVIDER_SCOPE = "__new__";
function getPendingStore(create = false) {
  let store = globalThis[PENDING_MODELS_KEY];
  if (store instanceof Map) return store;
  if (!create) return null;
  store = /* @__PURE__ */ new Map();
  globalThis[PENDING_MODELS_KEY] = store;
  return store;
}
function pendingScopeFor(providerId) {
  const id = String(providerId ?? "").trim();
  return id || NEW_PROVIDER_SCOPE;
}
function setPendingModel(scope, modelId, edit) {
  const cleanScope = pendingScopeFor(scope);
  const cleanId = String(modelId ?? "").trim();
  if (!cleanId || !edit || typeof edit !== "object") return;
  const store = getPendingStore(true);
  let bucket = store.get(cleanScope);
  if (!(bucket instanceof Map)) {
    bucket = /* @__PURE__ */ new Map();
    store.set(cleanScope, bucket);
  }
  bucket.set(cleanId, { ...edit });
}
function getPendingModel(scope, modelId) {
  const cleanScope = pendingScopeFor(scope);
  const cleanId = String(modelId ?? "").trim();
  if (!cleanId) return null;
  const store = getPendingStore(false);
  return store?.get(cleanScope)?.get(cleanId) ?? null;
}
function deletePendingModel(scope, modelId) {
  const cleanScope = pendingScopeFor(scope);
  const cleanId = String(modelId ?? "").trim();
  if (!cleanId) return;
  const store = getPendingStore(false);
  const bucket = store?.get(cleanScope);
  if (bucket instanceof Map) {
    bucket.delete(cleanId);
    if (bucket.size === 0) store.delete(cleanScope);
  }
}
function renamePendingModel(scope, oldId, newId) {
  const cleanScope = pendingScopeFor(scope);
  const from = String(oldId ?? "").trim();
  const to = String(newId ?? "").trim();
  if (!from || !to || from === to) return;
  const existing = getPendingModel(cleanScope, from);
  if (!existing) return;
  deletePendingModel(cleanScope, from);
  setPendingModel(cleanScope, to, existing);
}
function clearPendingScope(scope) {
  const cleanScope = pendingScopeFor(scope);
  const store = getPendingStore(false);
  store?.delete(cleanScope);
}

// plugins/model-config-src/src/ui/table-drawer.js
var FALLBACK_DELAY_MS = 1500;
var INLINE_SUGGEST_DEBOUNCE_MS = 350;
var UNKNOWN_TABLE = "无法确认官方模型表的列或模型 ID，已停用行内编辑。请打开模型能力总览。";
var activeDrawerIds = /* @__PURE__ */ new WeakMap();
var nextDrawer = 0;
function takeDrawerId(doc) {
  let ids = activeDrawerIds.get(doc);
  if (!ids) {
    ids = /* @__PURE__ */ new Set();
    activeDrawerIds.set(doc, ids);
  }
  let id = "ekdp-mc-drawer";
  while (ids.has(id) || doc.querySelector?.(`#${id}`)) id = `ekdp-mc-drawer-${++nextDrawer}`;
  ids.add(id);
  return { id, release: () => ids.delete(id) };
}
function mountFallback(ctx, container, onOpen, reason, store) {
  const doc = container.ownerDocument;
  const root = createNode(doc, "div", "ekdp-mc-root");
  root.setAttribute("data-ekdp-mc-fallback", "1");
  root.setAttribute(TABLE_MOUNT_ATTR, "1");
  const releaseStyles = acquireStyles(container);
  const releaseTheme = observeTheme(ctx, root);
  const inner = createNode(doc, "div", "ekdp-mc-quick-card");
  const copy = createNode(doc, "p", "ekdp-mc-quick-meta", reason);
  let overview;
  const open = button(doc, "ekdp-p-btn", "打开模型能力总览", "", () => {
    if (!store) {
      void onOpen();
      return;
    }
    if (overview) {
      overview();
      overview = null;
    } else overview = mountOverview(ctx, root, store);
    open.setAttribute("aria-expanded", String(Boolean(overview)));
    setTextIfChanged(open, overview ? "收起模型能力总览" : "打开模型能力总览");
  });
  if (store) open.setAttribute("aria-expanded", "false");
  open.setAttribute("data-ekdp-mc-fallback-open", "1");
  inner.append(copy, open);
  root.append(inner);
  container.append(root);
  return {
    get isOpen() {
      return Boolean(overview);
    },
    setReason: (text) => setTextIfChanged(copy, text),
    dispose() {
      overview?.();
      releaseTheme();
      releaseStyles();
      root.remove();
    }
  };
}
function indexRow(index, id, row, remove = false) {
  if (!id) return;
  if (remove) {
    const rows = index.get(id);
    rows?.delete(row);
    if (!rows?.size) index.delete(id);
  } else {
    if (!index.has(id)) index.set(id, /* @__PURE__ */ new Set());
    index.get(id).add(row);
  }
}
function createSourceBadge(doc, matchLevel, sourceLabel) {
  const badge = createNode(doc, "span", "ekdp-mc-source-badge", sourceLabel || "目录匹配");
  if (matchLevel) badge.dataset.level = matchLevel;
  return badge;
}
function normalizeRevisionValue(rev) {
  return typeof rev === "string" && rev.trim().length > 0 ? rev.trim() : void 0;
}
function normalizeRevision(model) {
  return normalizeRevisionValue(model?.revision);
}
function readOriginalModelId(model) {
  const id = typeof model?.modelId === "string" ? model.modelId.trim() : "";
  return id || void 0;
}
function hasPendingMetadataPair(obj) {
  return Boolean(
    obj && normalizeRevisionValue(obj.expectedRevision) !== void 0 && typeof obj.originalModelId === "string" && obj.originalModelId.trim().length > 0
  );
}
function hasPendingEditFields(pending) {
  if (!pending || typeof pending !== "object") return false;
  return Object.keys(pending).some((key) => key !== "expectedRevision" && key !== "originalModelId");
}
function sanitizeModelEdit(rawEdit, model = null, { preserveExistingOffEffort = false } = {}) {
  if (!rawEdit || typeof rawEdit !== "object") return {};
  const edit = { ...rawEdit };
  delete edit.default_effort;
  delete edit.defaultEffort;
  if (Object.hasOwn(edit, "offEffort")) {
    if (!Object.hasOwn(edit, "off_effort")) edit.off_effort = edit.offEffort;
    delete edit.offEffort;
  }
  if (Object.hasOwn(edit, "off_effort")) {
    const val = edit.off_effort;
    const trimmed = typeof val === "string" ? val.trim() : "";
    const hasExistingOff = typeof model?.offEffort === "string" && model.offEffort.trim().length > 0;
    if (!trimmed || preserveExistingOffEffort && hasExistingOff) delete edit.off_effort;
    else edit.off_effort = trimmed;
  }
  return edit;
}
function formatEditChanges(model, edit) {
  const known = {};
  for (const key of ["capabilities", "thinking", "support_efforts", "max_context_size", "max_output_size"]) {
    if (Object.hasOwn(edit, key)) known[key] = edit[key];
  }
  const lines = Object.keys(known).length ? describeChanges(model, known) : [];
  if (Object.hasOwn(edit, "off_effort")) {
    lines.push(model ? `关闭思考档位 ${model.offEffort || "未设置"} → ${edit.off_effort}` : `关闭思考档位 ${edit.off_effort}`);
  }
  return lines;
}
function mountProviderFormEntry(ctx, container, store, onOpen) {
  const doc = container.ownerDocument ?? document;
  const win = doc.defaultView ?? globalThis.window;
  const slashKeys = ctx.host?.features?.includes("models.slashKey") ?? false;
  const scope = container.closest(".pf")?.parentElement ?? container.parentElement ?? container;
  const sync = connectSync(win, store);
  let table;
  let opened;
  let fallback;
  let fallbackReason;
  let fallbackTimer;
  let scanTimer;
  let disposed = false;
  let scheme = ctx.ui?.theme?.()?.scheme === "dark" ? "dark" : "light";
  const officialCompositions = /* @__PURE__ */ new WeakSet();
  function paint(node) {
    if (node) node.dataset.ekdpScheme = scheme;
  }
  const theme = ctx.ui?.onThemeChange?.((value) => {
    scheme = value?.scheme === "dark" ? "dark" : "light";
    if (table) {
      for (const node of [
        table.toolbar,
        table.preview,
        table.discoverDrawer,
        table.headCol,
        ...[...table.rows.values()].flatMap((row) => [row.tail, row.suggestBar])
      ]) paint(node);
    }
    paint(opened?.node);
  });
  function close(force = false) {
    if (!opened) return true;
    if (!force && (opened.editor?.isSaving || opened.editor?.isComposing)) return false;
    if (!force && opened.editor?.isDirty) {
      opened.editor.promptUnsaved();
      return false;
    }
    const drawer = opened;
    opened = null;
    drawer.editor?.dispose();
    drawer.trigger.setAttribute("aria-expanded", "false");
    drawer.trigger.removeAttribute("aria-controls");
    drawer.node.remove();
    drawer.releaseId();
    if (!force && drawer.trigger.isConnected) drawer.trigger.focus?.();
    return true;
  }
  function mountDrawer(ts, trigger, row, batch) {
    const identity = takeDrawerId(doc);
    const node = createNode(doc, "div", "ekdp-mc-drawer");
    node.id = identity.id;
    node.setAttribute("role", "region");
    node.setAttribute("aria-label", batch ? "批量能力模板" : "能力与限制");
    node.setAttribute(TABLE_MOUNT_ATTR, "1");
    if (batch) node.setAttribute("data-ekdp-mc-batch", "1");
    for (const event of ["input", "change"]) node.addEventListener(event, (e) => e.stopPropagation?.());
    paint(node);
    trigger.setAttribute("aria-expanded", "true");
    trigger.setAttribute("aria-controls", identity.id);
    if (row) row.node.append(node);
    else insertAfterNode(ts.toolbar, node);
    opened = { node, trigger, row, batch, releaseId: identity.release };
    return opened;
  }
  function openInfo(ts, row, text) {
    const drawer = mountDrawer(ts, row.tail, row, false);
    drawer.node.append(
      createNode(doc, "p", "ekdp-mc-d-notice", text),
      button(doc, "ekdp-mc-d-quiet", "打开模型能力总览", "", () => void onOpen()),
      button(doc, "ekdp-mc-d-quiet", "收起", "close", () => close())
    );
  }
  function stillMounted(ts) {
    return !disposed && table === ts && ts.table.isConnected && ts.form.isConnected && ts.form.contains(ts.table);
  }
  function isNewForm(ts) {
    return ts.statusCode === "new-form";
  }
  function canUseSmartTools(ts) {
    return !ts.managed && (!ts.readonly || isNewForm(ts));
  }
  function isFocused(node) {
    if (!node) return false;
    const active = node.getRootNode?.()?.activeElement ?? doc.activeElement;
    return active === node;
  }
  function hasAliasConflict(ts, row) {
    if (!row?.id) return false;
    if ((ts.byId.get(row.id)?.size ?? 0) > 1) return true;
    const alias = rowAlias(row.id);
    return Boolean(alias && (ts.aliases.get(alias)?.size ?? 0) > 1);
  }
  function applyPendingContext(fields, edit) {
    const contextSize = edit?.max_context_size;
    if (!Number.isSafeInteger(contextSize) || contextSize <= 0 || !fields?.context) {
      return { applied: false, skipped: false };
    }
    if (officialCompositions.has(fields.context) || isFocused(fields.context)) {
      return { applied: false, skipped: true };
    }
    setNativeInputValue(fields.context, contextSize);
    return { applied: true, skipped: false };
  }
  function stagePendingModel(scopeKey, modelId, rawEdit, { row = null, fields = row?.fields ?? null, model = null, saved = false, expectedRevision, originalModelId, preserveExistingOffEffort = false } = {}) {
    const cleanId = String(modelId ?? "").trim();
    if (!cleanId) return { staged: false, pending: null, contextApplied: false, contextSkipped: false };
    const existingRaw = getPendingModel(scopeKey, cleanId);
    const existing = existingRaw && typeof existingRaw === "object" ? { ...existingRaw } : {};
    const existingPair = hasPendingMetadataPair(existing) ? { expectedRevision: normalizeRevisionValue(existing.expectedRevision), originalModelId: existing.originalModelId.trim() } : null;
    const cleanExisting = sanitizeModelEdit(existing, model, { preserveExistingOffEffort: false });
    delete cleanExisting.max_context_size;
    delete cleanExisting.maxContextSize;
    delete cleanExisting.expectedRevision;
    delete cleanExisting.originalModelId;
    const cleanIncoming = sanitizeModelEdit(rawEdit, model, { preserveExistingOffEffort });
    if (preserveExistingOffEffort && typeof cleanExisting.off_effort === "string" && cleanExisting.off_effort.trim()) {
      delete cleanIncoming.off_effort;
    }
    const contextResult = applyPendingContext(fields, cleanIncoming);
    delete cleanIncoming.max_context_size;
    delete cleanIncoming.maxContextSize;
    delete cleanIncoming.expectedRevision;
    delete cleanIncoming.originalModelId;
    const merged = { ...cleanExisting, ...cleanIncoming };
    if (!hasPendingEditFields(merged)) {
      if (existingRaw && !hasPendingEditFields(cleanExisting)) {
        deletePendingModel(scopeKey, cleanId);
      }
      return {
        staged: false,
        pending: null,
        contextApplied: contextResult.applied,
        contextSkipped: contextResult.skipped
      };
    }
    if (existingPair) {
      merged.expectedRevision = existingPair.expectedRevision;
      merged.originalModelId = existingPair.originalModelId;
    } else if (saved) {
      const rev = expectedRevision !== void 0 ? normalizeRevisionValue(expectedRevision) : normalizeRevision(model);
      const origId = typeof originalModelId === "string" && originalModelId.trim() ? originalModelId.trim() : readOriginalModelId(model);
      if (rev !== void 0 && origId) {
        merged.expectedRevision = rev;
        merged.originalModelId = origId;
      }
    }
    setPendingModel(scopeKey, cleanId, merged);
    return {
      staged: true,
      pending: merged,
      contextApplied: contextResult.applied,
      contextSkipped: contextResult.skipped
    };
  }
  function resolution(ts, ids = ts.byId.keys(), identity = providerIdentity(ts.form)) {
    return resolveTableProviderId(ts.form, [], ids, { index: store.snapshot, hostSupportsSlashKey: slashKeys, identity });
  }
  function recordFor(ts, row) {
    return resolveRowModelRecord({
      providerId: ts.providerId,
      rowModelId: row.id,
      rowContextText: row.fields.context.value,
      hostSupportsSlashKey: slashKeys,
      sessionSavedModels: store.receipts,
      knownOutputs: store.knownOutputs,
      rowIds: ts.byId,
      aliases: ts.aliases,
      index: store.snapshot
    });
  }
  function liveTargets(ts, providerId, ids, writable = true) {
    if (!stillMounted(ts)) return null;
    const candidate = findHostTable(container, scope);
    if (candidate?.table !== ts.table) return null;
    const shape = inspectHostTable(ts.table);
    if (!shape || shape.head !== ts.head || shape.hasName !== ts.hasName || writable && shape.nativeReadonly) return null;
    const live = /* @__PURE__ */ new Map();
    const byId = /* @__PURE__ */ new Map();
    const aliases = /* @__PURE__ */ new Map();
    for (const [node, fields] of shape.fields) {
      const id = String(fields.id.value ?? "").trim();
      if (id) {
        const item = { node, fields, id };
        live.set(id, item);
        indexRow(byId, id, item);
        indexRow(aliases, rowAlias(id), item);
      }
    }
    const probed = resolution(ts, byId.keys());
    if (probed.providerId !== providerId || writable && probed.readonly) return null;
    const records = /* @__PURE__ */ new Map();
    for (const id of ids) {
      if (!id) return null;
      const item = live.get(id);
      if (!item || !item.node.isConnected) return null;
      if (byId.get(id)?.size !== 1) return null;
      const alias = rowAlias(id);
      if (alias && (aliases.get(alias)?.size ?? 0) > 1) return null;
      const record = recordFor({ providerId, byId, aliases }, item);
      if (!record.saved || writable && record.model?.readonly) return null;
      records.set(id, { ...item, record });
    }
    return records;
  }
  async function write(ts, providerId, ids, edits, batch, expectedRevisions) {
    if (ts.nativeGrid) throw new Error("原生表单模式仅支持暂存，请点击官方表单「保存」提交。");
    if (!ids.length) throw new Error(UNKNOWN_TABLE);
    const targets = liveTargets(ts, providerId, ids, true);
    if (!targets) throw new Error(UNKNOWN_TABLE);
    const entries = [];
    const sanitizedEdits = /* @__PURE__ */ new Map();
    for (const id of ids) {
      const target = targets.get(id);
      const edit = sanitizeModelEdit(edits.get(id), target.record.model);
      if (!Object.keys(edit).length) continue;
      sanitizedEdits.set(id, edit);
      const entry = { model: `${providerId}/${id}`, edit };
      const expectedRevision = expectedRevisions instanceof Map && expectedRevisions.has(id) ? expectedRevisions.get(id) : normalizeRevision(target.record.model);
      if (expectedRevision !== void 0) entry.expectedRevision = expectedRevision;
      entries.push(entry);
    }
    if (!entries.length) {
      return { receipt: /* @__PURE__ */ new Map(), refreshed: false, validRows: targets };
    }
    const writeIds = [...sanitizedEdits.keys()];
    const before = new Map(writeIds.map((id) => [id, {
      node: targets.get(id).node,
      context: String(targets.get(id).fields.context.value ?? "")
    }]));
    const receipt = await store.save(providerId, entries, batch);
    const after = liveTargets(ts, providerId, writeIds, true);
    if (after) {
      for (const [id, row] of after) {
        const prev = before.get(id);
        const patch = sanitizedEdits.get(id);
        if (!prev || !stillMounted(ts) || !row.node.isConnected || !ts.table.contains(row.node)) continue;
        const fields = inspectHostRow(row.node, ts.hasName);
        if (fields?.context !== row.fields.context || String(fields.id.value ?? "").trim() !== id) continue;
        if (!Object.hasOwn(patch, "max_context_size") || officialCompositions.has(row.fields.context) || isFocused(row.fields.context) || String(row.fields.context.value ?? "") !== prev.context) continue;
        const actual = receipt.get(row.record.writeKey)?.maxContextSize || patch.max_context_size;
        setNativeInputValue(row.fields.context, actual);
      }
    }
    const refreshed = await sync.saved();
    return { receipt, refreshed, validRows: liveTargets(ts, providerId, writeIds, true) };
  }
  function openEditor(ts, trigger, row, ids, batch = false) {
    const previous = opened?.trigger;
    if (!close() || previous === trigger || !stillMounted(ts)) return;
    const providerId = ts.providerId;
    const allowReadonlyInspect = !batch && (ts.managed || !ts.readonly && Boolean(row?.record?.model?.readonly));
    let latest = liveTargets(ts, providerId, ids, !allowReadonlyInspect);
    if (latest && allowReadonlyInspect && !ts.managed && !latest.get(ids[0])?.record.model?.readonly) {
      latest = liveTargets(ts, providerId, ids, true);
    }
    if (!latest) {
      if (row) {
        const pending = getPendingModel(pendingScopeFor(ts.providerId), row.id);
        const hint = row.record?.model?.readonly ? row.record.model.readonlyReason || "该模型为只读，无法直接写入配置。" : pending ? "已为该未保存模型准备好推荐能力，点击官方表单「保存」即可写入生效。" : row.record?.reason || "请先保存模型并确认模型 ID。也可在模型能力总览中编辑已保存的模型。";
        openInfo(ts, row, hint);
      }
      return;
    }
    const first = latest.get(ids[0]);
    const model = batch ? normalizeModelItem({ id: `${providerId}/${ids[0]}` }) : first.record.model;
    const expectedRevisions = new Map(ids.map((id) => [id, normalizeRevision(latest.get(id)?.record.model)]));
    const readonlyInspect = !batch && Boolean(ts.managed || model.readonly);
    const drawer = mountDrawer(ts, trigger, row, batch);
    const title = createNode(doc, "div", "ekdp-mc-d-head");
    title.append(
      createNode(doc, "span", "ekdp-mc-d-name", batch ? "批量能力模板" : "能力与限制"),
      createNode(doc, "span", "ekdp-mc-d-id", batch ? `${providerId} · ${ids.length} 个模型` : `${providerId} / ${ids[0]}`)
    );
    drawer.node.append(title);
    if (batch) {
      drawer.node.append(
        createNode(doc, "p", "ekdp-mc-d-meta", "套用输入、工具和思考配置，保留各自的上下文及输出上限。"),
        createNode(doc, "p", "ekdp-mc-d-id", ids.join("、"))
      );
    } else if (model.readonly) drawer.node.append(createNode(doc, "p", "ekdp-mc-d-notice", model.readonlyReason || "该模型为只读，无法直接写入配置。"));
    else if (first.record.slashReadbackLimited) {
      const note = createNode(doc, "p", "ekdp-mc-d-notice ekdp-mc-d-notice--warn", first.record.hasSessionSnapshot ? "当前核心版本无法回显已存值。此处显示本次会话保存时的读回值。" : "当前核心版本无法回显已存值，保存后会直接写入生效。");
      note.setAttribute("data-ekdp-mc-slash-notice", "1");
      drawer.node.append(note);
    }
    drawer.ts = ts;
    drawer.providerId = providerId;
    drawer.ids = ids;
    drawer.keys = ids.map((id) => `${providerId}/${id}`);
    drawer.expectedRevisions = expectedRevisions;
    drawer.readonlyInspect = readonlyInspect;
    if (ts.nativeGrid && !model.readonly) {
      drawer.node.append(createNode(doc, "p", "ekdp-mc-d-meta", "变更将先暂存，点击官方表单「保存」后统一生效。"));
    }
    drawer.editor = createEditorForm({
      doc,
      core: ctx.core,
      store,
      model,
      keys: drawer.keys,
      batch,
      stageOnly: ts.nativeGrid,
      valid: () => opened === drawer && stillMounted(ts) && (!row || row.node.isConnected && ts.rows.get(row.node) === row && String(row.fields.id.value ?? "").trim() === ids[0]) && Boolean(liveTargets(ts, providerId, ids, !drawer.readonlyInspect)),
      onClose: close,
      onSave: async (edit, ...revisionArgs) => {
        const hasRevisionArg = revisionArgs.length > 0;
        const revisionOrMap = revisionArgs[0];
        const nextExpectedRevisions = batch ? revisionOrMap instanceof Map ? new Map(ids.map((id) => [id, normalizeRevisionValue(revisionOrMap.get(`${providerId}/${id}`))])) : hasRevisionArg ? new Map(ids.map((id) => [id, void 0])) : drawer.expectedRevisions : /* @__PURE__ */ new Map([[ids[0], hasRevisionArg ? normalizeRevisionValue(revisionOrMap) : drawer.expectedRevisions.get(ids[0])]]);
        if (ts.nativeGrid) {
          const targets = liveTargets(ts, providerId, ids, true);
          if (!targets || opened !== drawer) throw new Error(UNKNOWN_TABLE);
          const scopeKey = pendingScopeFor(isNewForm(ts) ? "" : providerId);
          if (batch) {
            let stagedCount = 0;
            for (const id of ids) {
              const target2 = targets.get(id);
              const result2 = stagePendingModel(scopeKey, id, edit, {
                row: target2,
                model: target2.record.model,
                saved: target2.record.saved,
                expectedRevision: nextExpectedRevisions.get(id),
                originalModelId: readOriginalModelId(target2.record.model)
              });
              if (result2.staged || result2.contextApplied) stagedCount++;
            }
            ts.selecting = false;
            ts.selected.clear();
            feedback(ts, `已暂存 ${stagedCount} 个模型的修改，点击官方表单「保存」后生效。`, "ok");
            paintSelection(ts);
            return {};
          }
          const target = targets.get(ids[0]);
          const result = stagePendingModel(scopeKey, ids[0], edit, {
            row: target,
            model: target.record.model,
            saved: target.record.saved,
            expectedRevision: nextExpectedRevisions.get(ids[0]),
            originalModelId: readOriginalModelId(target.record.model)
          });
          if (!result.staged && result.contextSkipped) {
            throw new Error("上下文输入框正在编辑或组合中，请完成后再暂存。");
          }
          if (result.contextSkipped) {
            feedback(ts, "已暂存能力修改，上下文输入框正在编辑未覆盖。请确认后点击官方表单「保存」生效。", "ok");
          } else if (result.staged) {
            feedback(ts, `已暂存 ${ids[0]} 的修改，点击官方表单「保存」后生效。`, "ok");
          } else if (result.contextApplied) {
            feedback(ts, `已更新 ${ids[0]} 的上下文上限，点击官方表单「保存」后生效。`, "ok");
          } else {
            feedback(ts, "没有可暂存的新变更。", "ok");
          }
          projectRow(ts, row);
          close(true);
          return {};
        }
        const { receipt, refreshed, validRows } = await write(ts, providerId, ids, new Map(ids.map((id) => [id, edit])), batch, nextExpectedRevisions);
        if (!validRows || opened !== drawer) return {};
        if (batch) {
          ts.selecting = false;
          ts.selected.clear();
          const models = [...validRows.values()].slice(0, 3).map((item) => {
            const actual = receipt.get(item.record.writeKey) ?? (refreshed ? item.record.model : null);
            return actual ? `${actual.name} ${describeReadback(actual)}` : "";
          }).filter(Boolean);
          feedback(ts, `已保存 ${ids.length} 个模型。${models.join(" ") || "当前无法读回核对，可刷新后查看。"}`, "ok");
          paintSelection(ts);
        }
        return { model: receipt.get(drawer.keys[0]) ?? (refreshed ? validRows.get(ids[0])?.record.model : null) };
      }
    });
    drawer.node.append(drawer.editor.node);
  }
  function feedback(ts, text, tone = "") {
    setTextIfChanged(ts.status, text);
    ts.status.dataset.tone = tone;
  }
  function updateCatalogAge(ts, status) {
    if (!ts?.catalogAge || !status) return;
    setTextIfChanged(ts.catalogAge, formatCatalogFreshness(status));
    ts.catalogAge.hidden = false;
  }
  function paintSelection(ts) {
    for (const row of ts.rows.values()) paintCheckbox(ts, row);
    paintToolbar(ts);
  }
  function nonEmptyRows(ts) {
    return [...ts.rows.values()].filter((row) => Boolean(row.id));
  }
  function paintToolbar(ts) {
    const newFormMode = isNewForm(ts);
    if (ts.selecting && !newFormMode) ts.table.setAttribute("data-ekdp-mc-selecting", "1");
    else ts.table.removeAttribute("data-ekdp-mc-selecting");
    if (ts.nativeGrid) ts.table.setAttribute("data-ekdp-mc-native-grid", "1");
    if (ts.headSel) ts.headSel.hidden = Boolean(ts.nativeGrid) || !ts.selecting || newFormMode;
    ts.batchToggle.hidden = newFormMode;
    ts.selectAll.hidden = ts.batchEdit.hidden = !ts.selecting || newFormMode;
    const selected = ts.selected.size;
    const affected = newFormMode ? nonEmptyRows(ts).filter((row) => !hasAliasConflict(ts, row)) : ts.selecting ? [...ts.selected] : [...ts.eligible];
    const busy = ts.selecting ? ts.busySelected : ts.busyEligible;
    const catalogBusy = Boolean(ts.catalog || ts.discovering || ts.refreshingCatalog);
    ts.discoverBtn.disabled = catalogBusy || !canUseSmartTools(ts);
    ts.refreshCatalogBtn.disabled = catalogBusy || !canUseSmartTools(ts);
    ts.backfill.disabled = ts.previewCatalog.disabled = catalogBusy || !affected.length || Boolean(busy.size);
    ts.applyCatalog.disabled = catalogBusy || Boolean(busy.size);
    ts.batchEdit.disabled = !selected || catalogBusy || Boolean(ts.busySelected.size);
    ts.selectAll.disabled = !ts.eligible.size || catalogBusy;
    ts.batchToggle.disabled = catalogBusy;
    setTextIfChanged(ts.batchToggle, ts.selecting ? "退出批量配置" : "批量配置");
    setTextIfChanged(ts.selectionCount, ts.selecting && !newFormMode ? `已选 ${selected} 个模型` : "");
  }
  function paintCheckbox(ts, row) {
    const busy = ts.eligible.has(row) && store.isBusy([row.record.writeKey]);
    if (busy) ts.busyEligible.add(row);
    else ts.busyEligible.delete(row);
    if (busy && ts.selected.has(row)) ts.busySelected.add(row);
    else ts.busySelected.delete(row);
    if (!row.selection || !row.select) {
      const on = Boolean(ts.selecting && ts.selected.has(row));
      row.node.classList.toggle("is-ekdp-mc-selected", on);
      if (on) row.node.setAttribute("data-ekdp-mc-selected", "1");
      else row.node.removeAttribute("data-ekdp-mc-selected");
      return;
    }
    row.selection.hidden = !ts.selecting || isNewForm(ts);
    row.select.disabled = !ts.eligible.has(row) || Boolean(ts.catalog);
    row.select.checked = ts.selected.has(row);
    if (ts.eligible.has(row)) row.selection.removeAttribute("data-empty");
    else row.selection.setAttribute("data-empty", "1");
  }
  function setCatalogPreview(ts, plan) {
    ts.plan = plan;
    ts.preview.hidden = !plan;
    ts.previewList.replaceChildren(...(plan?.changes ?? []).map((change) => createNode(doc, "li", "", change)));
  }
  function removeRowSuggestBar(row) {
    if (row.suggestBar) {
      row.suggestBar.remove();
      row.suggestBar = null;
    }
    row.candidates = [];
    row.activeCandidateIdx = 0;
  }
  function cancelRowSuggest(row) {
    if (row.suggestTimer) {
      clearTimeout(row.suggestTimer);
      row.suggestTimer = null;
    }
    if (row.suggestAbort) {
      row.suggestAbort.abort();
      row.suggestAbort = null;
    }
  }
  function scheduleRowSuggest(ts, row, delay = INLINE_SUGGEST_DEBOUNCE_MS) {
    cancelRowSuggest(row);
    row.suggestTimer = setTimeout(() => {
      row.suggestTimer = null;
      void runRowSuggest(ts, row);
    }, delay);
  }
  async function applyInlineCandidate(ts, row, candidate, { updateDisplayName = false, replaceModelId = false } = {}) {
    if (!stillMounted(ts) || !row.node.isConnected || !candidate?.suggestion || !canUseSmartTools(ts) || row.composingId) return;
    const providerId = ts.providerId;
    const typedId = String(row.fields.id.value ?? "").trim();
    if (!typedId) return;
    const initialRecord = recordFor(ts, row);
    if (initialRecord.model?.readonly || initialRecord.saved && ts.readonly || hasAliasConflict(ts, row)) {
      feedback(ts, initialRecord.model?.readonlyReason || "当前模型为只读或存在别名冲突，已跳过修改。", "error");
      removeRowSuggestBar(row);
      return;
    }
    let effectiveId = typedId;
    const scopeKey = pendingScopeFor(isNewForm(ts) ? "" : providerId);
    if (replaceModelId && candidate.canonicalId && candidate.canonicalId !== typedId) {
      const targetAlias = rowAlias(candidate.canonicalId);
      const idConflict = [...ts.byId.get(candidate.canonicalId) ?? []].some((item) => item !== row);
      const aliasConflict = targetAlias && [...ts.aliases.get(targetAlias) ?? []].some((item) => item !== row);
      if (idConflict || aliasConflict) {
        feedback(ts, `目标模型 ID (${candidate.canonicalId}) 与当前表已有模型冲突，已取消替换。`, "error");
        return;
      }
      setNativeInputValue(row.fields.id, candidate.canonicalId);
      renamePendingModel(scopeKey, typedId, candidate.canonicalId);
      effectiveId = candidate.canonicalId;
      handleRowInput(ts, row, true);
    }
    if (updateDisplayName && row.fields.name && candidate.displayName && !isFocused(row.fields.name)) {
      setNativeInputValue(row.fields.name, candidate.displayName);
    }
    const latestRecord = recordFor(ts, row);
    if (latestRecord.model?.readonly || hasAliasConflict(ts, row)) {
      feedback(ts, latestRecord.model?.readonlyReason || "当前模型为只读或存在别名冲突，已跳过修改。", "error");
      removeRowSuggestBar(row);
      return;
    }
    const canDirectSave = Boolean(!ts.nativeGrid && latestRecord.saved && !ts.readonly && !ts.managed && effectiveId === typedId);
    if (canDirectSave) {
      const edit = sanitizeModelEdit(
        buildCatalogBackfillEdit(latestRecord.model, candidate.suggestion, { overwriteManual: true }),
        latestRecord.model,
        { preserveExistingOffEffort: true }
      );
      if (Object.keys(edit).length > 0) {
        const expectedRevisions = /* @__PURE__ */ new Map([[effectiveId, normalizeRevision(latestRecord.model)]]);
        const release = store.lock([latestRecord.writeKey]);
        if (!release) {
          feedback(ts, "该模型正在保存中，请稍后再试。", "error");
          return;
        }
        try {
          await write(ts, providerId, [effectiveId], /* @__PURE__ */ new Map([[effectiveId, edit]]), false, expectedRevisions);
          if (stillMounted(ts) && ts.providerId === providerId) {
            feedback(ts, `已为 ${effectiveId} 应用推荐能力（${candidate.sourceLabel || "模型库"}）。`, "ok");
          }
        } catch (err) {
          if (stillMounted(ts) && ts.providerId === providerId) {
            feedback(ts, `应用推荐能力失败：${errorMessage(err)}`, "error");
          }
          return;
        } finally {
          release();
        }
      }
    } else if (!ts.readonly || isNewForm(ts)) {
      const renamedFromSaved = Boolean(replaceModelId && effectiveId !== typedId && initialRecord.saved);
      const baselineRecord = latestRecord.saved ? latestRecord : renamedFromSaved ? initialRecord : null;
      const rawPending = baselineRecord && latestRecord.saved && effectiveId === typedId ? buildCatalogBackfillEdit(baselineRecord.model, candidate.suggestion, { overwriteManual: true }) : suggestionToPendingEdit(candidate.suggestion);
      const staged = stagePendingModel(scopeKey, effectiveId, rawPending, {
        row,
        model: baselineRecord?.model ?? null,
        saved: Boolean(baselineRecord?.saved),
        expectedRevision: baselineRecord ? normalizeRevision(baselineRecord.model) : void 0,
        originalModelId: baselineRecord ? readOriginalModelId(baselineRecord.model) : void 0,
        preserveExistingOffEffort: true
      });
      if (!staged.staged && !staged.contextApplied) {
        feedback(
          ts,
          staged.contextSkipped ? `上下文输入框正在编辑，未覆盖 ${effectiveId} 的上下文上限。` : `未获取到可写入 ${effectiveId} 的推荐能力。`,
          staged.contextSkipped ? "error" : "ok"
        );
        return;
      }
      projectRow(ts, row);
      feedback(
        ts,
        staged.contextSkipped ? `已为 ${effectiveId} 暂存推荐能力（上下文正在编辑未覆盖），点击官方表单「保存」生效。` : `已为 ${effectiveId} 暂存推荐能力，点击官方表单「保存」生效。`,
        "ok"
      );
    } else {
      feedback(ts, "当前表单为只读，无法写入推荐能力。", "error");
      return;
    }
    row.dismissedId = effectiveId;
    removeRowSuggestBar(row);
  }
  function renderRowSuggestBar(ts, row, typedId) {
    if (!stillMounted(ts) || !row.node.isConnected || !row.candidates?.length) {
      removeRowSuggestBar(row);
      return;
    }
    const active = row.candidates[row.activeCandidateIdx] ?? row.candidates[0];
    if (!active) {
      removeRowSuggestBar(row);
      return;
    }
    if (!row.suggestBar) {
      const bar2 = createNode(doc, "div", "ekdp-mc-inline-suggest");
      bar2.setAttribute(TABLE_MOUNT_ATTR, "1");
      bar2.setAttribute("data-ekdp-mc-inline-suggest", "1");
      bar2.setAttribute("role", "region");
      bar2.setAttribute("aria-label", "模型能力自动推荐");
      for (const ev of ["input", "change"]) bar2.addEventListener(ev, (e) => e.stopPropagation?.());
      paint(bar2);
      row.suggestBar = bar2;
      row.node.append(bar2);
    }
    const bar = row.suggestBar;
    bar.replaceChildren();
    if (row.candidates.length > 1) {
      const chips = createNode(doc, "div", "ekdp-mc-inline-candidates");
      row.candidates.forEach((cand, idx) => {
        const chip = button(
          doc,
          `ekdp-mc-inline-chip${idx === row.activeCandidateIdx ? " is-active" : ""}`,
          cand.displayName || cand.canonicalId,
          "",
          (ev) => {
            ev.stopPropagation?.();
            row.activeCandidateIdx = idx;
            renderRowSuggestBar(ts, row, typedId);
          }
        );
        chip.setAttribute("data-ekdp-mc-candidate-idx", String(idx));
        chip.setAttribute("aria-pressed", String(idx === row.activeCandidateIdx));
        chips.append(chip);
      });
      bar.append(chips);
    }
    const head = createNode(doc, "div", "ekdp-mc-inline-head");
    const titleWrap = createNode(doc, "div", "ekdp-mc-inline-title-wrap");
    titleWrap.append(
      createNode(doc, "span", "ekdp-mc-inline-title", `匹配推荐：${active.displayName || active.canonicalId}`),
      createSourceBadge(doc, active.matchLevel, active.sourceLabel)
    );
    head.append(titleWrap);
    bar.append(head);
    const summary = createNode(doc, "p", "ekdp-mc-inline-summary", formatSuggestionSummary(active.suggestion));
    bar.append(summary);
    const actions = createNode(doc, "div", "ekdp-mc-inline-actions");
    let replaceCheck = null;
    if (active.canonicalId && active.canonicalId !== typedId) {
      const checkLabel = createNode(doc, "label", "ekdp-mc-inline-check");
      replaceCheck = createNode(doc, "input");
      replaceCheck.type = "checkbox";
      replaceCheck.checked = false;
      replaceCheck.setAttribute("data-ekdp-mc-replace-id", "1");
      checkLabel.append(replaceCheck, createNode(doc, "span", "", `同时替换为标准 ID (${active.canonicalId})`));
      actions.append(checkLabel);
    }
    const btnCaps = button(doc, "ekdp-mc-d-primary", "仅填能力", "inline-apply-caps", (ev) => {
      ev.stopPropagation?.();
      void applyInlineCandidate(ts, row, active, { updateDisplayName: false, replaceModelId: false });
    });
    const btnWithName = button(doc, "ekdp-mc-tb-btn", "填能力并更新显示名", "inline-apply-name", (ev) => {
      ev.stopPropagation?.();
      void applyInlineCandidate(ts, row, active, {
        updateDisplayName: true,
        replaceModelId: Boolean(replaceCheck?.checked)
      });
    });
    const btnDismiss = button(doc, "ekdp-mc-d-quiet", "忽略", "inline-dismiss", (ev) => {
      ev.stopPropagation?.();
      row.dismissedId = typedId;
      removeRowSuggestBar(row);
    });
    actions.append(btnCaps, btnWithName, btnDismiss);
    bar.append(actions);
  }
  async function runRowSuggest(ts, row) {
    if (!stillMounted(ts) || !row.node.isConnected || !canUseSmartTools(ts) || row.record?.model?.readonly || hasAliasConflict(ts, row)) {
      removeRowSuggestBar(row);
      return;
    }
    const providerId = ts.providerId;
    const typedId = String(row.fields.id.value ?? "").trim();
    if (typedId.length < 2 || typedId === row.dismissedId) {
      removeRowSuggestBar(row);
      return;
    }
    cancelRowSuggest(row);
    const seq = ++row.suggestSeq;
    row.lastQueriedId = typedId;
    const controller = new AbortController();
    row.suggestAbort = controller;
    try {
      const conn = readFormConnectionInfo(ts.form);
      const res = await loadModelPreviewCandidates(ctx.core, {
        providerId,
        baseUrl: conn.baseUrl,
        protocol: conn.type,
        modelId: typedId
      }, controller.signal);
      if (controller.signal.aborted || !stillMounted(ts) || ts.providerId !== providerId || !row.node.isConnected || row.suggestSeq !== seq) return;
      if (String(row.fields.id.value ?? "").trim() !== typedId) return;
      if (row.record?.model?.readonly || hasAliasConflict(ts, row)) {
        removeRowSuggestBar(row);
        return;
      }
      if (res.catalogStatus) updateCatalogAge(ts, res.catalogStatus);
      const candidates = res.candidates.filter((c) => c?.suggestion && Object.keys(c.suggestion).length > 0);
      if (!candidates.length) {
        removeRowSuggestBar(row);
        return;
      }
      row.candidates = candidates;
      row.activeCandidateIdx = 0;
      renderRowSuggestBar(ts, row, typedId);
    } catch {
    } finally {
      if (row.suggestAbort === controller) row.suggestAbort = null;
    }
  }
  function closeDiscoverDrawer(ts) {
    if (!ts?.discoverDrawer) return;
    ts.discoverData = null;
    ts.discoverSelected = /* @__PURE__ */ new Set();
    ts.discoverDrawer.hidden = true;
    ts.discoverDrawer.replaceChildren();
  }
  async function waitForAddedRow(ts, previousNodes, timeoutMs = 400) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const shape = inspectHostTable(ts.table);
      if (shape) {
        for (const [node, fields] of shape.fields) {
          if (!previousNodes.has(node)) return { node, fields };
        }
      }
      await new Promise((resolve) => setTimeout(resolve, 15));
    }
    return null;
  }
  async function importSelectedDiscoveredModels(ts, selectedItems) {
    if (!stillMounted(ts) || !canUseSmartTools(ts) || !selectedItems.length) return;
    const providerId = ts.providerId;
    const scopeKey = pendingScopeFor(isNewForm(ts) ? "" : providerId);
    const addBtn = findAddModelButton(ts.table);
    let imported = 0;
    const fallbackIds = [];
    for (const item of selectedItems) {
      if (!stillMounted(ts) || ts.providerId !== providerId || !canUseSmartTools(ts)) break;
      const alias = rowAlias(item.id);
      if (ts.byId.has(item.id) || alias && ts.aliases.has(alias)) continue;
      const shape = inspectHostTable(ts.table);
      if (!shape) break;
      let targetFields = null;
      for (const [, fields] of shape.fields) {
        if (!String(fields.id.value ?? "").trim() && !isFocused(fields.id)) {
          targetFields = fields;
          break;
        }
      }
      if (!targetFields) {
        if (!addBtn) {
          fallbackIds.push(item.id);
          continue;
        }
        const before = new Set(shape.fields.keys());
        addBtn.click();
        const added = await waitForAddedRow(ts, before);
        if (!added || !stillMounted(ts) || ts.providerId !== providerId) {
          fallbackIds.push(item.id);
          continue;
        }
        targetFields = added.fields;
      }
      setNativeInputValue(targetFields.id, item.id);
      if (targetFields.name && item.displayName && !isFocused(targetFields.name)) {
        setNativeInputValue(targetFields.name, item.displayName);
      }
      stagePendingModel(scopeKey, item.id, suggestionToPendingEdit(item.suggestion), {
        fields: targetFields,
        saved: false,
        preserveExistingOffEffort: true
      });
      imported++;
    }
    const latestShape = inspectHostTable(ts.table);
    if (latestShape) {
      reindex(ts, latestShape);
      projectTable(ts);
    }
    if (fallbackIds.length > 0 && imported === 0) {
      feedback(ts, `未找到官方「添加模型」按钮，请手动添加以下模型 ID：${fallbackIds.slice(0, 5).join("、")}`, "error");
      return;
    }
    closeDiscoverDrawer(ts);
    feedback(
      ts,
      fallbackIds.length > 0 ? `已导入 ${imported} 个模型并填入能力（另有 ${fallbackIds.length} 个需手动添加）。请点击官方表单「保存」生效。` : `已导入 ${imported} 个模型并填入推荐能力，请点击官方表单「保存」一次性生效。`,
      "ok"
    );
  }
  function renderDiscoverDrawer(ts) {
    const data = ts.discoverData;
    const drawer = ts.discoverDrawer;
    if (!data || !drawer) return;
    drawer.replaceChildren();
    drawer.hidden = false;
    const head = createNode(doc, "div", "ekdp-mc-d-head");
    const titleWrap = createNode(doc, "div", "ekdp-mc-d-title");
    titleWrap.append(
      createNode(doc, "span", "ekdp-mc-d-name", `拉取到 ${data.total} 个上游模型`),
      createNode(doc, "span", "ekdp-mc-d-id", data.baseUrl || "")
    );
    const closeBtn = button(doc, "ekdp-mc-d-quiet", "收起", "discover-close", () => closeDiscoverDrawer(ts));
    head.append(titleWrap, closeBtn);
    drawer.append(head);
    const existingModels = [];
    const newModels = [];
    for (const item of data.models) {
      if (ts.byId.has(item.id)) existingModels.push(item);
      else newModels.push(item);
    }
    if (existingModels.length > 0) {
      const sec1 = createNode(doc, "div", "ekdp-mc-discover-sec");
      const secHead = createNode(doc, "div", "ekdp-mc-discover-sec-head");
      secHead.append(createNode(doc, "span", "ekdp-mc-d-label", `当前列表可补全模型（${existingModels.length}）`));
      const overwriteLabel = createNode(doc, "label", "ekdp-mc-inline-check");
      const overwriteCheck = createNode(doc, "input");
      overwriteCheck.type = "checkbox";
      overwriteCheck.checked = Boolean(ts.discoverOverwrite);
      overwriteCheck.setAttribute("data-ekdp-mc-discover-overwrite", "1");
      overwriteCheck.addEventListener("change", () => {
        ts.discoverOverwrite = overwriteCheck.checked;
        renderDiscoverDrawer(ts);
      });
      overwriteLabel.append(overwriteCheck, createNode(doc, "span", "", "覆盖已有手动配置"));
      secHead.append(overwriteLabel);
      sec1.append(secHead);
      const diffList = createNode(doc, "ul", "ekdp-mc-catalog-changes");
      const actionable = [];
      const providerId = ts.providerId;
      for (const item of existingModels) {
        const rows = [...ts.byId.get(item.id) ?? []];
        if (rows.length !== 1) continue;
        const row = rows[0];
        if (!row || hasAliasConflict(ts, row)) continue;
        const rec = recordFor(ts, row);
        if (rec.model?.readonly) continue;
        if (rec.saved && (ts.readonly || ts.managed || ts.nativeReadonly)) continue;
        if (!rec.saved && ts.readonly && !isNewForm(ts)) continue;
        const edit = sanitizeModelEdit(
          rec.saved ? buildCatalogBackfillEdit(rec.model, item.suggestion, { overwriteManual: Boolean(ts.discoverOverwrite) }) : suggestionToPendingEdit(item.suggestion),
          rec.model,
          { preserveExistingOffEffort: true }
        );
        if (!Object.keys(edit).length) continue;
        actionable.push({
          item,
          row,
          rec,
          edit,
          expectedRevision: normalizeRevision(rec.model),
          originalModelId: readOriginalModelId(rec.model)
        });
        const li = createNode(doc, "li", "ekdp-mc-discover-diff-item");
        const desc = rec.saved ? formatEditChanges(rec.model, edit).join("、") : formatSuggestionSummary(item.suggestion);
        li.append(
          createNode(doc, "strong", "", item.id),
          createSourceBadge(doc, item.matchLevel, item.sourceLabel),
          createNode(doc, "span", "", ` ${desc}`)
        );
        diffList.append(li);
      }
      if (actionable.length > 0) {
        sec1.append(diffList);
        const applyBtn = button(doc, "ekdp-mc-d-primary", `应用到当前模型（${actionable.length}）`, "discover-apply-existing", async () => {
          if (!stillMounted(ts) || ts.providerId !== providerId || ts.discoverData !== data || !canUseSmartTools(ts)) return;
          const savedEdits = /* @__PURE__ */ new Map();
          const expectedRevisions = /* @__PURE__ */ new Map();
          const stagedEntries = [];
          const scopeKey = pendingScopeFor(isNewForm(ts) ? "" : providerId);
          for (const entry of actionable) {
            if (!ts.nativeGrid && entry.rec.saved && !ts.readonly && !ts.managed && !ts.nativeReadonly) {
              savedEdits.set(entry.item.id, entry.edit);
              expectedRevisions.set(entry.item.id, entry.expectedRevision);
            } else if (ts.nativeGrid && entry.rec.saved && !ts.readonly && !ts.managed && !ts.nativeReadonly || !entry.rec.saved && (!ts.readonly || isNewForm(ts))) {
              stagedEntries.push(entry);
            }
          }
          if (savedEdits.size > 0) {
            const ids = [...savedEdits.keys()];
            const release = store.lock(ids.map((id) => `${providerId}/${id}`));
            if (!release) {
              feedback(ts, "所选模型正在保存中，请稍后再试。", "error");
              return;
            }
            try {
              await write(ts, providerId, ids, savedEdits, true, expectedRevisions);
            } catch (err) {
              if (stillMounted(ts) && ts.providerId === providerId) {
                feedback(ts, `补全已有模型失败：${errorMessage(err)}`, "error");
              }
              return;
            } finally {
              release();
            }
          }
          let stagedCount = 0;
          let contextSkippedCount = 0;
          if (stillMounted(ts) && ts.providerId === providerId && canUseSmartTools(ts)) {
            for (const { item, row, rec, edit, expectedRevision, originalModelId } of stagedEntries) {
              if (!row.node.isConnected || String(row.fields.id.value ?? "").trim() !== item.id || hasAliasConflict(ts, row)) continue;
              const staged = stagePendingModel(scopeKey, item.id, edit, {
                row,
                model: rec.model,
                saved: rec.saved,
                expectedRevision,
                originalModelId,
                preserveExistingOffEffort: true
              });
              if (staged.contextSkipped) contextSkippedCount++;
              projectRow(ts, row);
              if (staged.staged || staged.contextApplied) stagedCount++;
            }
          }
          if (!stillMounted(ts) || ts.providerId !== providerId) return;
          const skipNote = contextSkippedCount ? `（${contextSkippedCount} 个上下文输入框正在编辑未覆盖）` : "";
          feedback(
            ts,
            savedEdits.size && stagedCount ? `已更新 ${savedEdits.size} 个已保存模型，并为 ${stagedCount} 个模型暂存能力${skipNote}（点保存生效）。` : savedEdits.size ? `已按上游拉取与模型库更新 ${savedEdits.size} 个模型的配置。` : `已为 ${stagedCount} 个模型暂存推荐能力${skipNote}，点击官方表单「保存」生效。`,
            "ok"
          );
          if (ts.discoverData === data) renderDiscoverDrawer(ts);
        });
        const actRow = createNode(doc, "div", "ekdp-mc-d-actions");
        actRow.append(applyBtn);
        sec1.append(actRow);
      } else {
        sec1.append(createNode(doc, "p", "ekdp-mc-d-meta", "当前列表中的模型能力已与匹配结果一致（勾选「覆盖已有手动配置」可强制重填）。"));
      }
      drawer.append(sec1);
    }
    const sec2 = createNode(doc, "div", "ekdp-mc-discover-sec");
    const sec2Head = createNode(doc, "div", "ekdp-mc-discover-sec-head");
    sec2Head.append(createNode(doc, "span", "ekdp-mc-d-label", `上游新增可用模型（${newModels.length}）`));
    sec2.append(sec2Head);
    if (newModels.length === 0) {
      sec2.append(createNode(doc, "p", "ekdp-mc-d-meta", "上游返回的模型都已在当前表单中。"));
    } else {
      const filterBar = createNode(doc, "div", "ekdp-mc-discover-filter");
      const searchInput = createNode(doc, "input", "ekdp-mc-d-input ekdp-mc-discover-search");
      searchInput.type = "search";
      searchInput.placeholder = "搜索上游模型 ID 或名称…";
      searchInput.value = ts.discoverQuery || "";
      searchInput.setAttribute("data-ekdp-mc-discover-search", "1");
      const listEl = createNode(doc, "div", "ekdp-mc-discover-list");
      const importBtn = button(doc, "ekdp-mc-d-primary", "导入所选模型并填入能力", "discover-import-selected", () => {
        const picked = newModels.filter((m) => ts.discoverSelected.has(m.id));
        void importSelectedDiscoveredModels(ts, picked);
      });
      const getFiltered = () => {
        const q = String(ts.discoverQuery || "").trim().toLowerCase();
        if (!q) return newModels;
        return newModels.filter(
          (m) => m.id.toLowerCase().includes(q) || String(m.displayName || "").toLowerCase().includes(q)
        );
      };
      const renderList = () => {
        const filtered = getFiltered();
        listEl.replaceChildren();
        const capped = filtered.slice(0, 120);
        for (const item of capped) {
          const rowLabel = createNode(doc, "label", "ekdp-mc-discover-item");
          const cb = createNode(doc, "input");
          cb.type = "checkbox";
          cb.checked = ts.discoverSelected.has(item.id);
          cb.setAttribute("data-ekdp-mc-discover-id", item.id);
          cb.addEventListener("change", () => {
            if (cb.checked) ts.discoverSelected.add(item.id);
            else ts.discoverSelected.delete(item.id);
            updateImportBtn();
          });
          const body = createNode(doc, "div", "ekdp-mc-discover-item-body");
          const line1 = createNode(doc, "div", "ekdp-mc-discover-item-head");
          line1.append(
            createNode(doc, "span", "ekdp-mc-discover-item-id", item.id),
            item.displayName && item.displayName !== item.id ? createNode(doc, "span", "ekdp-mc-discover-item-name", item.displayName) : createNode(doc, "span", ""),
            createSourceBadge(doc, item.matchLevel, item.sourceLabel)
          );
          const line2 = createNode(doc, "span", "ekdp-mc-d-meta", formatSuggestionSummary(item.suggestion));
          body.append(line1, line2);
          rowLabel.append(cb, body);
          listEl.append(rowLabel);
        }
        if (filtered.length > capped.length) {
          listEl.append(createNode(doc, "p", "ekdp-mc-d-meta", `仅展示前 ${capped.length} 项（共 ${filtered.length} 项），请输入关键词进一步筛选。`));
        }
        if (!filtered.length) {
          listEl.append(createNode(doc, "p", "ekdp-mc-d-meta", "没有匹配搜索条件的模型。"));
        }
        updateImportBtn();
      };
      const updateImportBtn = () => {
        const count = ts.discoverSelected.size;
        setTextIfChanged(importBtn, count ? `导入所选模型（${count}）并填入能力` : "勾选要导入的模型");
        importBtn.disabled = count === 0;
      };
      searchInput.addEventListener("input", () => {
        ts.discoverQuery = searchInput.value;
        renderList();
      });
      const selFilteredBtn = button(doc, "ekdp-mc-tb-btn", "全选筛选结果", "discover-select-filtered", () => {
        for (const item of getFiltered().slice(0, 50)) ts.discoverSelected.add(item.id);
        renderList();
      });
      const clearSelBtn = button(doc, "ekdp-mc-d-quiet", "清空选择", "discover-clear-selection", () => {
        ts.discoverSelected.clear();
        renderList();
      });
      filterBar.append(searchInput, selFilteredBtn, clearSelBtn);
      sec2.append(filterBar, listEl);
      const foot = createNode(doc, "div", "ekdp-mc-d-actions");
      foot.append(importBtn);
      sec2.append(foot);
      renderList();
    }
    drawer.append(sec2);
  }
  async function runDiscoverModels(ts) {
    if (!stillMounted(ts) || ts.discovering || !canUseSmartTools(ts)) return;
    if (!close()) return;
    const providerId = ts.providerId;
    setCatalogPreview(ts, null);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 18e3);
    ts.discovering = controller;
    paintToolbar(ts);
    ts.discoverBtn.setAttribute("aria-busy", "true");
    feedback(ts, "正在从上游接口拉取模型列表并自动匹配能力…");
    try {
      const conn = readFormConnectionInfo(ts.form);
      const result = await discoverUpstreamModels(ctx.core, {
        providerId,
        type: conn.type,
        baseUrl: conn.baseUrl,
        apiKey: conn.apiKey
      }, controller.signal);
      if (!stillMounted(ts) || ts.providerId !== providerId || controller.signal.aborted) return;
      if (result?.catalogStatus) updateCatalogAge(ts, result.catalogStatus);
      const models = Array.isArray(result?.models) ? result.models : [];
      if (!models.length) {
        closeDiscoverDrawer(ts);
        feedback(ts, "上游接口未返回可用模型，可在下方手动输入模型 ID 获取自动匹配推荐。", "ok");
        return;
      }
      ts.discoverData = { ...result, models };
      ts.discoverSelected = /* @__PURE__ */ new Set();
      ts.discoverQuery = "";
      ts.discoverOverwrite = false;
      renderDiscoverDrawer(ts);
      feedback(ts, `已拉取 ${models.length} 个模型，请按需应用补全或勾选导入。`, "ok");
    } catch (error) {
      if (stillMounted(ts)) {
        feedback(ts, `拉取上游模型失败：${errorMessage(error)}`, "error");
      }
    } finally {
      clearTimeout(timeout);
      ts.discovering = null;
      if (stillMounted(ts)) {
        ts.discoverBtn.removeAttribute("aria-busy");
        paintToolbar(ts);
      }
    }
  }
  async function runRefreshCatalog(ts) {
    if (!stillMounted(ts) || ts.refreshingCatalog) return;
    const controller = new AbortController();
    ts.refreshingCatalog = controller;
    paintToolbar(ts);
    feedback(ts, "正在更新公共模型库（models.dev + OpenRouter）…");
    try {
      const status = await refreshPublicCatalog(ctx.core, controller.signal);
      if (!stillMounted(ts)) return;
      updateCatalogAge(ts, status);
      feedback(ts, `公共模型库已更新（共收录 ${status?.modelCount ?? 0} 个规范模型）。`, "ok");
    } catch (error) {
      if (stillMounted(ts)) {
        feedback(ts, `更新模型库失败（已保留旧缓存）：${errorMessage(error)}`, "error");
      }
    } finally {
      ts.refreshingCatalog = null;
      if (stillMounted(ts)) paintToolbar(ts);
    }
  }
  async function catalogBackfill(ts, previewOnly = false, plan = null) {
    if (!stillMounted(ts) || ts.catalog || !canUseSmartTools(ts) || !close()) return;
    const newFormMode = isNewForm(ts);
    const stageOnly = newFormMode || Boolean(ts.nativeGrid);
    const rows = (newFormMode ? nonEmptyRows(ts) : [...ts.selecting ? ts.selected : ts.eligible]).filter((row) => !hasAliasConflict(ts, row) && !row.record?.model?.readonly && (newFormMode || ts.eligible.has(row)));
    const ids = rows.map((row) => row.id);
    const requested = new Set(ids);
    const providerId = ts.providerId;
    if (plan && (!newFormMode && plan.generation !== store.snapshot.generation || plan.providerId !== providerId || plan.ids.length !== ids.length || plan.ids.some((id) => !requested.has(id)))) {
      setCatalogPreview(ts, null);
      feedback(ts, "模型或所选范围已变化。请重新预览目录建议。", "error");
      return;
    }
    if (!ids.length) return;
    if (!newFormMode && !liveTargets(ts, providerId, ids, true)) return;
    const release = stageOnly ? () => {
    } : store.lock(ids.map((id) => `${providerId}/${id}`));
    if (!release) {
      feedback(ts, "所选模型正在保存中，请稍后再试。", "error");
      return;
    }
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12e3);
    ts.catalog = controller;
    if (!plan) setCatalogPreview(ts, null);
    paintSelection(ts);
    ts.backfill.setAttribute("aria-busy", "true");
    if (!plan) feedback(ts, "正在匹配公共模型库建议…");
    try {
      let edits = plan?.edits;
      let expectedRevisions = plan?.expectedRevisions;
      let originalModelIds = plan?.originalModelIds;
      let models = plan?.models;
      if (!edits) {
        const conn = readFormConnectionInfo(ts.form);
        const suggestions = await loadCatalogSuggestions(
          ctx.core,
          providerId,
          ids.map((id) => providerId ? `${providerId}/${id}` : id),
          controller.signal,
          conn
        );
        if (!stillMounted(ts) || ts.providerId !== providerId || controller.signal.aborted) return;
        edits = /* @__PURE__ */ new Map();
        expectedRevisions = /* @__PURE__ */ new Map();
        originalModelIds = /* @__PURE__ */ new Map();
        models = /* @__PURE__ */ new Map();
        const changes = [];
        if (newFormMode) {
          for (const row of rows) {
            const suggestion = suggestions[row.id];
            const edit = sanitizeModelEdit(suggestionToPendingEdit(suggestion), null, { preserveExistingOffEffort: true });
            if (Object.keys(edit).length) {
              edits.set(row.id, edit);
              changes.push(`${row.id}：${formatSuggestionSummary(suggestion)}`);
            }
          }
        } else {
          const current = liveTargets(ts, providerId, ids, true);
          if (!current) return;
          for (const [id, { record }] of current) {
            const suggestion = Object.hasOwn(suggestions, id) ? suggestions[id] : suggestions[record.writeKey];
            const edit = sanitizeModelEdit(
              buildCatalogBackfillEdit(record.model, suggestion),
              record.model,
              { preserveExistingOffEffort: true }
            );
            if (Object.keys(edit).length) {
              edits.set(id, edit);
              expectedRevisions.set(id, normalizeRevision(record.model));
              originalModelIds.set(id, readOriginalModelId(record.model));
              models.set(id, record.model);
              changes.push(`${id}：${formatEditChanges(record.model, edit).join("、")}`);
            }
          }
        }
        if (previewOnly && edits.size) {
          setCatalogPreview(ts, { ids, providerId, edits, expectedRevisions, originalModelIds, models, changes, generation: store.snapshot.generation });
          feedback(ts, `可预览 ${edits.size} 个模型的目录建议。`);
          return;
        }
      }
      if (!edits.size) {
        feedback(ts, "公共模型库没有可套用的新建议。", "ok");
        return;
      }
      if (stageOnly) {
        const scopeKey = pendingScopeFor(newFormMode ? "" : providerId);
        let stagedCount = 0;
        let contextSkippedCount = 0;
        for (const row of rows) {
          if (!row.node.isConnected || String(row.fields.id.value ?? "").trim() !== row.id || hasAliasConflict(ts, row)) continue;
          const edit = edits.get(row.id);
          if (!edit) continue;
          const targetModel = newFormMode ? null : models?.get(row.id) ?? row.record?.model ?? null;
          const staged = stagePendingModel(scopeKey, row.id, edit, {
            row,
            model: targetModel,
            saved: !newFormMode,
            expectedRevision: newFormMode ? void 0 : expectedRevisions?.get(row.id),
            originalModelId: newFormMode ? void 0 : originalModelIds?.get(row.id) ?? readOriginalModelId(targetModel),
            preserveExistingOffEffort: true
          });
          if (staged.contextSkipped) contextSkippedCount++;
          projectRow(ts, row);
          if (staged.staged || staged.contextApplied) stagedCount++;
        }
        ts.selecting = false;
        ts.selected.clear();
        setCatalogPreview(ts, null);
        const skipNote = contextSkippedCount ? `（${contextSkippedCount} 个上下文输入框正在编辑未覆盖）` : "";
        feedback(ts, `已为 ${stagedCount} 个模型暂存推荐能力${skipNote}，点击官方表单「保存」生效。`, "ok");
        return;
      }
      feedback(ts, `来源：models.dev 公共模型目录。正在套用 ${edits.size} 个模型的建议。`);
      const result = await write(ts, providerId, [...edits.keys()], edits, true, expectedRevisions);
      if (!result.validRows) return;
      const summaries = [...result.validRows].slice(0, 3).map(([id, { record }]) => {
        const saved = result.receipt.get(record.writeKey) ?? (result.refreshed ? record.model : null);
        return saved ? `${id} ${describeReadback(saved)}` : "";
      }).filter(Boolean);
      ts.selecting = false;
      ts.selected.clear();
      setCatalogPreview(ts, null);
      feedback(ts, `已按公共模型目录补全 ${edits.size} 个模型。${summaries.join(" ") || "当前无法读回核对，可刷新后查看。"}`, "ok");
    } catch (error) {
      if (stillMounted(ts)) feedback(ts, `按目录补全失败。保留现有选择，可重试。${errorMessage(error)}`, "error");
    } finally {
      clearTimeout(timeout);
      ts.catalog = null;
      release();
      if (stillMounted(ts)) {
        ts.backfill.removeAttribute("aria-busy");
        paintSelection(ts);
      }
    }
  }
  function createToolbar(ts) {
    ts.status = createNode(doc, "span", "ekdp-mc-tb-status");
    ts.status.setAttribute("role", "status");
    ts.selectionCount = createNode(doc, "span", "ekdp-mc-d-meta");
    ts.catalogAge = createNode(doc, "span", "ekdp-mc-catalog-age");
    ts.catalogAge.hidden = true;
    ts.discoverBtn = button(doc, "ekdp-mc-tb-btn ekdp-mc-tb-btn--primary", "拉取并匹配模型", "discover", () => void runDiscoverModels(ts));
    ts.previewCatalog = button(doc, "ekdp-mc-tb-btn", "预览目录建议", "preview-backfill", () => void catalogBackfill(ts, true));
    ts.backfill = button(doc, "ekdp-mc-tb-btn", "直接按目录补全", "backfill", () => void catalogBackfill(ts));
    ts.refreshCatalogBtn = button(doc, "ekdp-mc-tb-btn", "更新模型库", "refresh-catalog", () => void runRefreshCatalog(ts));
    ts.batchToggle = button(doc, "ekdp-mc-tb-btn", "批量配置", "batch-toggle", () => {
      if (opened?.batch && !close()) return;
      setCatalogPreview(ts, null);
      closeDiscoverDrawer(ts);
      ts.selecting = !ts.selecting;
      if (!ts.selecting) ts.selected.clear();
      paintSelection(ts);
    });
    ts.selectAll = button(doc, "ekdp-mc-tb-btn", "全选已保存", "select-all", () => {
      setCatalogPreview(ts, null);
      ts.selected = new Set(ts.eligible);
      paintSelection(ts);
    });
    ts.batchEdit = button(doc, "ekdp-mc-d-primary", "编辑能力模板", "batch-edit", () => {
      if (!ts.selecting || !ts.selected.size) return;
      const ids = [...ts.selected].filter((row) => ts.eligible.has(row) && !row.record?.model?.readonly && !hasAliasConflict(ts, row)).map((row) => row.id);
      if (!ids.length) return;
      openEditor(ts, ts.batchEdit, null, ids, true);
    });
    ts.batchEdit.setAttribute("aria-expanded", "false");
    const toolbar = createNode(doc, "div", "ekdp-mc-table-toolbar");
    toolbar.setAttribute(TABLE_MOUNT_ATTR, "1");
    toolbar.setAttribute("role", "group");
    toolbar.setAttribute("aria-label", "模型能力与批量配置");
    paint(toolbar);
    toolbar.append(
      ts.status,
      ts.selectionCount,
      ts.discoverBtn,
      ts.previewCatalog,
      ts.backfill,
      ts.batchToggle,
      ts.selectAll,
      ts.batchEdit,
      ts.refreshCatalogBtn,
      ts.catalogAge
    );
    insertBeforeNode(ts.table, toolbar);
    ts.toolbar = toolbar;
    ts.preview = createNode(doc, "section", "ekdp-mc-drawer ekdp-mc-catalog-preview");
    ts.preview.setAttribute(TABLE_MOUNT_ATTR, "1");
    ts.preview.hidden = true;
    paint(ts.preview);
    ts.previewList = createNode(doc, "ul", "ekdp-mc-catalog-changes");
    const buttons = createNode(doc, "div", "ekdp-mc-d-actions");
    ts.applyCatalog = button(doc, "ekdp-mc-d-primary", "应用目录建议", "apply-backfill", () => {
      if (ts.plan) void catalogBackfill(ts, false, ts.plan);
    });
    buttons.append(ts.applyCatalog, button(doc, "ekdp-mc-d-quiet", "关闭预览", "", () => setCatalogPreview(ts, null)));
    ts.preview.append(createNode(doc, "p", "ekdp-mc-d-meta", "来源：models.dev 公共模型目录 / OpenRouter"), ts.previewList, buttons);
    ts.toolbar.append(ts.preview);
    ts.discoverDrawer = createNode(doc, "section", "ekdp-mc-drawer ekdp-mc-discover-drawer");
    ts.discoverDrawer.setAttribute(TABLE_MOUNT_ATTR, "1");
    ts.discoverDrawer.setAttribute("data-ekdp-mc-discover-drawer", "1");
    ts.discoverDrawer.hidden = true;
    for (const ev of ["input", "change"]) ts.discoverDrawer.addEventListener(ev, (e) => e.stopPropagation?.());
    paint(ts.discoverDrawer);
    ts.toolbar.append(ts.discoverDrawer);
  }
  function createTail(ts, row, passive) {
    const node = row.node;
    const tail = passive ? createNode(doc, "span", "ekdp-mc-row-readonly") : button(doc, "ekdp-mc-row-btn", void 0, "", (event) => {
      event.stopPropagation?.();
      const current = ts.rows.get(node);
      if (!current || !stillMounted(ts)) return;
      openEditor(ts, tail, current, [current.id]);
    });
    tail.setAttribute(TABLE_MOUNT_ATTR, "1");
    const label = passive ? tail : createNode(doc, "span", "ekdp-mc-row-btn-label");
    let dot;
    if (passive) tail.setAttribute("data-ekdp-mc-readonly", "1");
    else {
      tail.setAttribute("data-ekdp-mc-trigger", "1");
      tail.setAttribute("aria-expanded", "false");
      const caret = createNode(doc, "span", "ekdp-mc-row-caret");
      caret.append(createSvgIcon(doc, CHEVRON_DOWN_PATHS));
      dot = createNode(doc, "span", "ekdp-mc-row-dot");
      dot.setAttribute("aria-hidden", "true");
      tail.append(createSvgIcon(doc, SLIDERS_ICON_PATHS), label, dot, caret);
    }
    paint(tail);
    insertAfterNode(row.fields.action, tail);
    Object.assign(row, { tail, label, dot, passive });
  }
  function projectRow(ts, row) {
    if (ts.nativeGrid) {
      row.record = recordFor(ts, row);
      const readonlyRow2 = Boolean(ts.managed || row.record.model?.readonly);
      const conflict2 = hasAliasConflict(ts, row);
      if (row.record.saved && !ts.readonly && !readonlyRow2 && !conflict2) ts.eligible.add(row);
      else {
        ts.eligible.delete(row);
        ts.selected.delete(row);
      }
      if (readonlyRow2 || conflict2 || !canUseSmartTools(ts)) {
        cancelRowSuggest(row);
        removeRowSuggestBar(row);
      }
      paintCheckbox(ts, row);
      return;
    }
    const passive = ts.readonly && !ts.managed;
    if (!row.tail || row.passive !== passive) {
      if (opened?.row === row) close(true);
      row.tail?.remove();
      createTail(ts, row, passive);
    }
    row.record = recordFor(ts, row);
    const readonlyRow = Boolean(ts.managed || row.record.model?.readonly);
    const conflict = hasAliasConflict(ts, row);
    if (row.record.saved && !ts.readonly && !readonlyRow && !conflict) ts.eligible.add(row);
    else {
      ts.eligible.delete(row);
      ts.selected.delete(row);
    }
    if (readonlyRow || conflict || !canUseSmartTools(ts)) {
      cancelRowSuggest(row);
      removeRowSuggestBar(row);
    }
    const pending = row.id ? getPendingModel(pendingScopeFor(ts.providerId), row.id) : null;
    if (passive) {
      if (ts.statusCode === "new-form" && pending) {
        setTextIfChanged(row.label, "已配能力 · 待保存");
        row.tail.setAttribute("data-ekdp-mc-pending", "1");
        row.tail.title = `待随表单保存写入：${formatSuggestionSummary(pending)}`;
      } else {
        setTextIfChanged(row.label, ts.statusCode === "ambiguous" ? "只读（未唯一匹配）" : "保存后配置");
        row.tail.removeAttribute("data-ekdp-mc-pending");
        row.tail.title = ts.reason;
      }
      row.tail.setAttribute("data-ekdp-mc-readonly-status", ts.statusCode);
    } else {
      const summary = !row.record.saved && pending ? `待随保存写入：${formatSuggestionSummary(pending)}` : row.record.reason || (readonlyRow && row.record.model?.readonlyReason ? row.record.model.readonlyReason : row.record.slashReadbackLimited ? "含 / 模型（可写入）" : summarizeModelCapabilities(row.record.model, readonlyRow));
      setTextIfChanged(row.label, readonlyRow ? "只读" : !row.record.saved && pending ? "已配 · 待保存" : "能力与限制");
      row.tail.setAttribute("data-ekdp-mc-summary", summary);
      row.tail.setAttribute("aria-label", `${row.id || "新模型"}的能力与限制，${summary}`);
      row.tail.title = summary;
      row.dot.hidden = readonlyRow || !pending && !hasCustomModelConfig(row.record.model);
    }
    row.select.setAttribute("aria-label", `选择模型 ${row.id}`);
    paintCheckbox(ts, row);
  }
  function handleRowInput(ts, row, identityMayChange) {
    if (!stillMounted(ts)) return;
    if (!identityMayChange) {
      projectRow(ts, row);
      return;
    }
    const id = String(row.fields.id.value ?? "").trim();
    if (id === row.id) return;
    const scope2 = pendingScopeFor(isNewForm(ts) ? "" : ts.providerId);
    if (row.id && !hasAliasConflict(ts, row)) {
      const draft = getPendingModel(scope2, row.id);
      if (draft) {
        row.renamedDraft = draft;
        deletePendingModel(scope2, row.id);
      }
    }
    if (id && row.renamedDraft && !ts.byId.has(id) && !getPendingModel(scope2, id)) {
      const targetAlias = rowAlias(id);
      const aliasConflict = targetAlias && [...ts.aliases.get(targetAlias) ?? []].some((item) => item !== row);
      if (!aliasConflict) {
        setPendingModel(scope2, id, row.renamedDraft);
        row.renamedDraft = null;
      }
    }
    const priorAlias = rowAlias(row.id);
    const nextAlias = rowAlias(id);
    if (opened?.row === row || opened?.ids?.includes(row.id)) close(true);
    if (row.dismissedId && row.dismissedId !== id) row.dismissedId = "";
    indexRow(ts.byId, row.id, row, true);
    indexRow(ts.aliases, priorAlias, row, true);
    row.id = id;
    ts.selected.delete(row);
    indexRow(ts.byId, id, row);
    indexRow(ts.aliases, nextAlias, row);
    const affected = /* @__PURE__ */ new Set([row, ...ts.aliases.get(priorAlias) ?? [], ...ts.aliases.get(nextAlias) ?? []]);
    for (const item of affected) projectRow(ts, item);
    paintToolbar(ts);
  }
  function addRow(ts, node, fields) {
    if (ts.nativeGrid) {
      let projectAfterIdentityChange2 = function(event) {
        idInput2(event);
        if (stillMounted(ts)) projectTable(ts);
      };
      node.setAttribute("data-ekdp-mc-row", "1");
      const rowClick = (event) => {
        if (!ts.selecting || isNewForm(ts) || ts.catalog) return;
        if (event.target?.closest?.("input, button, select, textarea, label, a, [data-ekdp-mc-mount]")) return;
        const targetRow = ts.rows.get(node);
        if (!targetRow || !ts.eligible.has(targetRow)) return;
        event.preventDefault?.();
        setCatalogPreview(ts, null);
        if (ts.selected.has(targetRow)) ts.selected.delete(targetRow);
        else ts.selected.add(targetRow);
        paintSelection(ts);
      };
      node.addEventListener("click", rowClick);
      const id2 = String(fields.id.value ?? "").trim();
      const row2 = {
        node,
        id: id2,
        fields,
        rowClick,
        nativeOnly: true,
        composingId: false,
        suggestTimer: null,
        suggestAbort: null,
        suggestSeq: 0,
        lastQueriedId: id2,
        dismissedId: "",
        suggestBar: null,
        candidates: [],
        activeCandidateIdx: 0
      };
      const startIdComposition2 = () => {
        row2.composingId = true;
      };
      const endIdComposition2 = () => {
        row2.composingId = false;
        handleRowInput(ts, row2, true);
        if (canUseSmartTools(ts) && !row2.record?.model?.readonly && !hasAliasConflict(ts, row2)) {
          scheduleRowSuggest(ts, row2, INLINE_SUGGEST_DEBOUNCE_MS);
        }
      };
      const idInput2 = (event) => {
        if (event.isComposing || row2.composingId) return;
        handleRowInput(ts, row2, true);
        if (canUseSmartTools(ts) && !row2.record?.model?.readonly && !hasAliasConflict(ts, row2)) {
          const nextId = String(row2.fields.id.value ?? "").trim();
          if (nextId.length < 2) {
            cancelRowSuggest(row2);
            removeRowSuggestBar(row2);
          } else if (nextId !== row2.dismissedId) {
            scheduleRowSuggest(ts, row2, INLINE_SUGGEST_DEBOUNCE_MS);
          }
        } else {
          cancelRowSuggest(row2);
          removeRowSuggestBar(row2);
        }
      };
      const idBlur2 = () => {
        if (row2.composingId || !canUseSmartTools(ts) || row2.record?.model?.readonly || hasAliasConflict(ts, row2)) return;
        const nextId = String(row2.fields.id.value ?? "").trim();
        if (nextId.length >= 2 && nextId !== row2.lastQueriedId && nextId !== row2.dismissedId) void runRowSuggest(ts, row2);
      };
      const contextInput2 = (event) => {
        if (!event.isComposing) handleRowInput(ts, row2, false);
      };
      const startComposition2 = () => officialCompositions.add(fields.context);
      const endComposition2 = (event) => {
        officialCompositions.delete(fields.context);
        contextInput2(event);
      };
      fields.id.addEventListener("input", idInput2);
      fields.id.addEventListener("compositionstart", startIdComposition2);
      fields.id.addEventListener("compositionend", endIdComposition2);
      fields.id.addEventListener("blur", idBlur2);
      fields.id.addEventListener("change", projectAfterIdentityChange2);
      fields.context.addEventListener("input", contextInput2);
      fields.context.addEventListener("compositionstart", startComposition2);
      fields.context.addEventListener("compositionend", endComposition2);
      row2.dispose = () => {
        cancelRowSuggest(row2);
        removeRowSuggestBar(row2);
        node.removeEventListener("click", rowClick);
        fields.id.removeEventListener("input", idInput2);
        fields.id.removeEventListener("compositionstart", startIdComposition2);
        fields.id.removeEventListener("compositionend", endIdComposition2);
        fields.id.removeEventListener("blur", idBlur2);
        fields.id.removeEventListener("change", projectAfterIdentityChange2);
        fields.context.removeEventListener("input", contextInput2);
        fields.context.removeEventListener("compositionstart", startComposition2);
        fields.context.removeEventListener("compositionend", endComposition2);
        node.removeAttribute("data-ekdp-mc-row");
        node.removeAttribute("data-ekdp-mc-selected");
      };
      ts.rows.set(node, row2);
      indexRow(ts.byId, id2, row2);
      indexRow(ts.aliases, rowAlias(id2), row2);
      return;
    }
    const selection = createNode(doc, "label", "ekdp-mc-sel");
    const select = createNode(doc, "input", "ekdp-mc-sel-input");
    select.type = "checkbox";
    selection.setAttribute(TABLE_MOUNT_ATTR, "1");
    selection.append(select);
    prependChild(node, selection);
    node.setAttribute("data-ekdp-mc-row", "1");
    const id = String(fields.id.value ?? "").trim();
    const row = {
      node,
      id,
      fields,
      selection,
      select,
      composingId: false,
      suggestTimer: null,
      suggestAbort: null,
      suggestSeq: 0,
      lastQueriedId: id,
      dismissedId: "",
      suggestBar: null,
      candidates: [],
      activeCandidateIdx: 0
    };
    const startIdComposition = () => {
      row.composingId = true;
    };
    const endIdComposition = (event) => {
      row.composingId = false;
      handleRowInput(ts, row, true);
      if (canUseSmartTools(ts) && !row.record?.model?.readonly && !hasAliasConflict(ts, row)) {
        scheduleRowSuggest(ts, row, INLINE_SUGGEST_DEBOUNCE_MS);
      }
      void event;
    };
    const idInput = (event) => {
      if (event.isComposing || row.composingId) return;
      handleRowInput(ts, row, true);
      if (canUseSmartTools(ts) && !row.record?.model?.readonly && !hasAliasConflict(ts, row)) {
        const nextId = String(row.fields.id.value ?? "").trim();
        if (nextId.length < 2) {
          cancelRowSuggest(row);
          removeRowSuggestBar(row);
        } else if (nextId !== row.dismissedId) {
          scheduleRowSuggest(ts, row, INLINE_SUGGEST_DEBOUNCE_MS);
        }
      } else {
        cancelRowSuggest(row);
        removeRowSuggestBar(row);
      }
    };
    const idBlur = () => {
      if (row.composingId || !canUseSmartTools(ts) || row.record?.model?.readonly || hasAliasConflict(ts, row)) return;
      const nextId = String(row.fields.id.value ?? "").trim();
      if (nextId.length >= 2 && nextId !== row.lastQueriedId && nextId !== row.dismissedId) {
        void runRowSuggest(ts, row);
      }
    };
    const contextInput = (event) => {
      if (!event.isComposing) handleRowInput(ts, row, false);
    };
    select.addEventListener("input", (event) => event.stopPropagation?.());
    select.addEventListener("change", (event) => {
      event.stopPropagation?.();
      setCatalogPreview(ts, null);
      if (select.checked && ts.eligible.has(row)) ts.selected.add(row);
      else ts.selected.delete(row);
      paintCheckbox(ts, row);
      paintToolbar(ts);
    });
    fields.id.addEventListener("input", idInput);
    fields.id.addEventListener("compositionstart", startIdComposition);
    fields.id.addEventListener("compositionend", endIdComposition);
    fields.id.addEventListener("blur", idBlur);
    fields.id.addEventListener("change", projectAfterIdentityChange);
    const startComposition = () => officialCompositions.add(fields.context);
    const endComposition = (event) => {
      officialCompositions.delete(fields.context);
      contextInput(event);
    };
    fields.context.addEventListener("input", contextInput);
    fields.context.addEventListener("compositionstart", startComposition);
    fields.context.addEventListener("compositionend", endComposition);
    function projectAfterIdentityChange(event) {
      idInput(event);
      if (stillMounted(ts)) projectTable(ts);
    }
    row.dispose = () => {
      cancelRowSuggest(row);
      removeRowSuggestBar(row);
      fields.id.removeEventListener("input", idInput);
      fields.id.removeEventListener("compositionstart", startIdComposition);
      fields.id.removeEventListener("compositionend", endIdComposition);
      fields.id.removeEventListener("blur", idBlur);
      fields.id.removeEventListener("change", projectAfterIdentityChange);
      fields.context.removeEventListener("input", contextInput);
      fields.context.removeEventListener("compositionstart", startComposition);
      fields.context.removeEventListener("compositionend", endComposition);
      row.selection.remove();
      row.tail?.remove();
      node.removeAttribute("data-ekdp-mc-row");
    };
    ts.rows.set(node, row);
    indexRow(ts.byId, id, row);
    indexRow(ts.aliases, rowAlias(id), row);
  }
  function reindex(ts, shape) {
    for (const [node, row] of ts.rows) {
      const current = shape.fields.get(node);
      if (current?.id === row.fields.id && current?.context === row.fields.context && current?.action === row.fields.action) continue;
      if (opened?.row === row) close(true);
      indexRow(ts.byId, row.id, row, true);
      indexRow(ts.aliases, rowAlias(row.id), row, true);
      ts.eligible.delete(row);
      ts.selected.delete(row);
      ts.busyEligible.delete(row);
      ts.busySelected.delete(row);
      if (row.id && ![...shape.fields.values()].some((fields) => String(fields.id.value ?? "").trim() === row.id)) {
        deletePendingModel(pendingScopeFor(isNewForm(ts) ? "" : ts.providerId), row.id);
      }
      row.dispose();
      ts.rows.delete(node);
    }
    for (const [node, fields] of shape.fields) {
      const row = ts.rows.get(node);
      if (!row) addRow(ts, node, fields);
      else handleRowInput(ts, row, true);
    }
  }
  function projectTable(ts) {
    if (!stillMounted(ts)) return;
    const next = resolution(ts);
    if (ts.nativeReadonly && !next.managed) {
      Object.assign(next, { readonly: true, status: "ambiguous", reason: UNKNOWN_TABLE });
    }
    if (ts.providerId !== next.providerId) {
      close(true);
      closeDiscoverDrawer(ts);
      setCatalogPreview(ts, null);
      ts.catalog?.abort();
      ts.discovering?.abort();
      ts.selecting = false;
      ts.selected.clear();
      for (const row of ts.rows.values()) {
        cancelRowSuggest(row);
        removeRowSuggestBar(row);
        row.renamedDraft = null;
        row.dismissedId = "";
        row.lastQueriedId = "";
      }
    }
    Object.assign(ts, {
      providerId: next.providerId,
      managed: next.managed,
      readonly: next.readonly,
      statusCode: next.status,
      reason: next.reason
    });
    ts.toolbar.hidden = next.readonly && next.status !== "new-form";
    for (const row of ts.rows.values()) projectRow(ts, row);
    paintToolbar(ts);
    if (opened?.editor && opened.ts === ts && !opened.batch && opened.row?.record?.saved) {
      opened.editor.rebase(opened.row.record.model);
    }
    if (next.status === "ambiguous" || next.status === "unmatched" && store.snapshot.loaded) showFallback(next.reason);
    else clearFallback();
  }
  function clearFallback(force = false) {
    if (fallbackTimer) clearTimeout(fallbackTimer);
    fallbackTimer = null;
    if (fallback?.isOpen && !force) return;
    fallback?.dispose();
    fallback = null;
    fallbackReason = null;
  }
  function showFallback(reason) {
    if (disposed || fallbackReason === reason) return;
    if (fallback?.isOpen) {
      fallback.setReason(reason);
      fallbackReason = reason;
      return;
    }
    clearFallback();
    fallbackReason = reason;
    fallback = mountFallback(ctx, container, onOpen, reason, table || reason === UNKNOWN_TABLE ? store : null);
  }
  function detach() {
    if (!table) return;
    const ts = table;
    if ((disposed || !ts.form.isConnected) && (ts.providerId || isNewForm(ts))) {
      clearPendingScope(pendingScopeFor(ts.providerId));
    }
    table = null;
    close(true);
    ts.catalog?.abort();
    ts.discovering?.abort();
    ts.refreshingCatalog?.abort();
    ts.nameInput?.removeEventListener("change", ts.nameChange);
    for (const name of ["data-ekdp-mc-table", "data-ekdp-mc-native-grid", "data-ekdp-mc-selecting", "data-ekdp-mc-cols"]) ts.table.removeAttribute(name);
    ts.toolbar.remove();
    ts.preview.remove();
    ts.discoverDrawer?.remove();
    ts.headSel?.remove();
    ts.headCol?.remove();
    for (const row of ts.rows.values()) row.dispose();
    ts.releaseStyles();
    if (!disposed) observeTable();
  }
  function rescan() {
    if (disposed) return;
    const target = findHostTable(container, scope);
    if (!target) {
      detach();
      if (!fallbackTimer && !fallback) fallbackTimer = setTimeout(() => {
        fallbackTimer = null;
        if (findHostTable(container, scope)) rescan();
        else showFallback("未检测到可用的官方模型表。可在模型能力总览中编辑已保存的模型。");
      }, FALLBACK_DELAY_MS);
      return;
    }
    const shape = inspectHostTable(target.table);
    if (!shape) {
      detach();
      showFallback(UNKNOWN_TABLE);
      return;
    }
    const nativeGrid = [...shape.fields.values()].some((f) => f.advancedAction || f.action?.classList?.contains?.("pmt-actions") || shape.nativeReadonly && shape.hasName && f.id.classList.contains("ui-input") && target.form.querySelector(".pf-head-sticky"));
    if (table?.table !== target.table || table.head !== shape.head || table.hasName !== shape.hasName || table.nativeReadonly !== shape.nativeReadonly || Boolean(table.nativeGrid) !== nativeGrid) {
      detach();
      table = {
        ...target,
        head: shape.head,
        hasName: shape.hasName,
        nativeReadonly: shape.nativeReadonly,
        rows: /* @__PURE__ */ new Map(),
        byId: /* @__PURE__ */ new Map(),
        aliases: /* @__PURE__ */ new Map(),
        eligible: /* @__PURE__ */ new Set(),
        selected: /* @__PURE__ */ new Set(),
        busyEligible: /* @__PURE__ */ new Set(),
        busySelected: /* @__PURE__ */ new Set(),
        providerId: "",
        selecting: false,
        discoverSelected: /* @__PURE__ */ new Set(),
        discoverQuery: "",
        discoverOverwrite: false,
        releaseStyles: acquireStyles(target.table, "table")
      };
      table.nativeGrid = nativeGrid;
      table.table.setAttribute("data-ekdp-mc-table", "1");
      if (nativeGrid) table.table.setAttribute("data-ekdp-mc-native-grid", "1");
      else {
        if (!table.hasName) table.table.setAttribute("data-ekdp-mc-cols", "3");
        table.headSel = createNode(doc, "span", "ekdp-mc-head-sel");
        table.headSel.setAttribute("aria-hidden", "true");
        table.headSel.setAttribute(TABLE_MOUNT_ATTR, "1");
        prependChild(table.head, table.headSel);
        table.headCol = createNode(doc, "span", "ekdp-mc-head-col", "能力与限制");
        table.headCol.setAttribute(TABLE_MOUNT_ATTR, "1");
        table.headCol.setAttribute("data-ekdp-mc-head", "1");
        paint(table.headCol);
        table.head.append(table.headCol);
      }
      createToolbar(table);
      table.nameChange = () => {
        if (table) projectTable(table);
      };
      observeTable(table);
    }
    const { input: name } = providerIdentity(table.form);
    if (name !== table.nameInput) {
      table.nameInput?.removeEventListener("change", table.nameChange);
      table.nameInput = name;
      name?.addEventListener("change", table.nameChange);
    }
    reindex(table, shape);
    projectTable(table);
  }
  function own(node) {
    return node?.nodeType === 1 && node.closest(TABLE_MOUNT_SELECTOR);
  }
  const Observer = win?.MutationObserver ?? globalThis.MutationObserver;
  const observer = Observer && new Observer((records) => {
    if (disposed) return;
    if (records.length && !records.some((record) => {
      if (own(record.target)) return false;
      const changes = [...record.addedNodes ?? [], ...record.removedNodes ?? []];
      return !changes.length || !changes.every(own);
    })) return;
    if (!scanTimer) scanTimer = setTimeout(() => {
      scanTimer = null;
      rescan();
    }, 0);
  });
  function observeTable(ts) {
    if (!observer) return;
    observer.disconnect();
    observer.observe(scope, { childList: true, subtree: true });
    if (!ts) return;
    const attrs = { attributes: true, attributeFilter: ["style", "hidden", "aria-hidden", "class"] };
    observer.observe(ts.form, attrs);
    observer.observe(ts.table, attrs);
    observer.observe(ts.head, { childList: true, subtree: true, characterData: true });
  }
  observeTable();
  const unsubscribe = store.subscribe((change) => {
    if (!table || !stillMounted(table)) return;
    if (change.type === "snapshot") projectTable(table);
    else {
      if (opened?.keys?.some((key) => change.keys.includes(key))) opened.editor?.render();
      const prefix = `${table.providerId}/`;
      for (const key of change.keys) {
        if (!key.startsWith(prefix)) continue;
        for (const row of table.byId.get(key.slice(prefix.length)) ?? []) paintCheckbox(table, row);
      }
      paintToolbar(table);
    }
  });
  const keydown = (event) => {
    if (!opened || event.key !== "Escape" || event.isComposing) return;
    event.preventDefault?.();
    event.stopImmediatePropagation?.();
    close();
  };
  scope.addEventListener?.("keydown", keydown);
  rescan();
  if (!store.snapshot.loaded) void store.refresh();
  return () => {
    if (disposed) return;
    disposed = true;
    observer?.disconnect();
    if (scanTimer) clearTimeout(scanTimer);
    clearFallback(true);
    detach();
    unsubscribe();
    sync.release();
    theme?.dispose?.();
    scope.removeEventListener?.("keydown", keydown);
  };
}

// plugins/model-config-src/src/ui/dialog-enhance.js
var PANEL_ATTR = "data-ekdp-mc-dialog-panel";
var EFFORT_PRESETS = [
  { label: "标准", values: ["low", "medium", "high"] },
  { label: "含 Max", values: ["low", "medium", "high", "max"] },
  { label: "精简", values: ["low", "high"] }
];
function isVisible(node) {
  if (!node || node.isConnected === false) return false;
  const win = node.ownerDocument?.defaultView;
  for (let el = node; el; el = el.parentElement) {
    if (el.hidden || el.getAttribute?.("aria-hidden") === "true" || el.style?.display === "none" || win?.getComputedStyle?.(el)?.display === "none") return false;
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
  const all = [...pmadRoot?.querySelectorAll?.("input.ui-input") ?? []];
  return all.filter((input) => !inOwnPanel(input) && !input.closest?.(".pmad-efforts"));
}
function officialEffortInputs(dialog) {
  return [...dialog?.querySelectorAll?.(".pmad-efforts input.ui-input") ?? []].filter((input) => !inOwnPanel(input));
}
function officialCapItems(dialog) {
  return [...dialog?.querySelectorAll?.(".pmad-cap") ?? []].filter((node) => !inOwnPanel(node));
}
function officialCapSwitches(dialog) {
  return [...dialog?.querySelectorAll?.(".pmad [role=switch]") ?? []].filter((node) => !inOwnPanel(node));
}
function readOfficialDialogValues(panel) {
  const dialog = panel?.closest?.(".ui-dialog") || panel;
  const pmadRoot = panel?.querySelector?.(".pmad") || dialog?.querySelector?.(".pmad") || (panel?.classList?.contains?.("pmad") ? panel : null);
  const inputs = officialInputList(pmadRoot || dialog);
  const effortInputs = officialEffortInputs(dialog);
  const efforts = [];
  const seen = /* @__PURE__ */ new Set();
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
    pmadRoot: pmadRoot || dialog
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
async function writeOfficialEfforts(dialog, list, isLive) {
  const root = dialog.querySelector(".pmad-efforts");
  const fail = () => {
    throw new Error("官方思考等级未同步，请核对后重试。");
  };
  const inputs = () => officialEffortInputs(dialog);
  const matches = () => {
    const rows = inputs();
    return rows.length === list.length && rows.every((row, i) => row.value === list[i]);
  };
  if (matches()) return;
  if (!root) fail();
  const deadline = Date.now() + 220;
  const waitFor = async (predicate) => {
    do {
      await new Promise((resolve) => setTimeout(resolve, 0));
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
      const add = [...root.querySelectorAll("button")].find((btn) => !btn.classList.contains("pmad-effort-remove") && !inOwnPanel(btn));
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
  return typeof model?.revision === "string" && model.revision.trim() ? model.revision : void 0;
}
function hasInvalidExplicitRevision(model) {
  if (!model) return false;
  return model.revision === null || typeof model.revision === "string" && !model.revision.trim();
}
function readModelRevisionPair(model) {
  const expectedRevision = readModelRevision(model);
  const originalModelId = typeof model?.modelId === "string" && model.modelId.trim() ? model.modelId.trim() : void 0;
  return expectedRevision !== void 0 && originalModelId ? { expectedRevision, originalModelId } : null;
}
function readPendingRevisionPair(pending) {
  if (!pending || typeof pending !== "object") return null;
  const expectedRevision = typeof pending.expectedRevision === "string" && pending.expectedRevision.trim() ? pending.expectedRevision : void 0;
  const originalModelId = typeof pending.originalModelId === "string" && pending.originalModelId.trim() ? pending.originalModelId.trim() : void 0;
  return expectedRevision !== void 0 && originalModelId ? { expectedRevision, originalModelId } : null;
}
function readPendingOutputSize(pending) {
  if (!pending || typeof pending !== "object" || !Object.hasOwn(pending, "max_output_size")) return void 0;
  const val = pending.max_output_size;
  if (val === null) return null;
  if (typeof val === "number" && Number.isSafeInteger(val) && val > 0) return val;
  return void 0;
}
function isOfficialCancelButton(node) {
  if (!node || inOwnPanel(node)) return false;
  if (node.classList?.contains?.("ui-dialog__close")) return true;
  if (node.classList?.contains?.("ui-button--primary")) return false;
  return Boolean(node.closest?.(".ui-dialog__foot")) && /^(取消|关闭|Cancel|Close)$/i.test(String(node.textContent || "").trim());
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
  for (const btn of foot?.querySelectorAll?.("button") ?? []) {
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
    dynamically_loaded_tools: vals.capStates.dynamically_loaded_tools
  });
}
function mountOfficialDialogPanel(ctx, dialogEl, options = {}) {
  const doc = dialogEl?.ownerDocument || globalThis.document;
  const store = options.store;
  if (!dialogEl || !doc || !store || dialogEl.querySelector?.(`[${PANEL_ATTR}]`)) return null;
  const initial = readOfficialDialogValues(dialogEl);
  if (!initial.pmadRoot || initial.inputs.length < 3) return null;
  const managed = Boolean(options.managed) || options.readonlyReason === "managed";
  if (!managed && options.providerId && String(options.providerId).startsWith("managed:")) return null;
  const providerId = managed ? "" : String(options.providerId || "").trim();
  const optionsReadonly = managed || Boolean(options.readonly) || options.readonlyReason === "registry" || Boolean(options.readonlyReason);
  const scopeKey = optionsReadonly ? "" : options.newForm ? pendingScopeFor("") : pendingScopeFor(providerId);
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
  const handledClickEvents = /* @__PURE__ */ new WeakSet();
  const initialNativeSig = nativeFieldsSignature(initial);
  const sync = connectSync(doc.defaultView, store);
  disposers.push(sync.release);
  const root = createNode(doc, "section", "ekdp-mc-dialog-enhance");
  const live = () => !disposed && root.isConnected && dialogEl.isConnected !== false && dialogEl.querySelector?.(`[${PANEL_ATTR}]`) === root && isVisible(dialogEl);
  const rowValid = (modelId) => {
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
      const next = cur.includes(token) ? cur.filter((v) => v !== token) : [...cur, token];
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
    currentEfforts: null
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
        if (readModelRevision(item) !== void 0 || hasInvalidExplicitRevision(item)) return true;
      }
    }
    if (store.receipts && typeof store.receipts.values === "function") {
      for (const item of store.receipts.values()) {
        if (readModelRevision(item) !== void 0 || hasInvalidExplicitRevision(item)) return true;
      }
    }
    return false;
  }
  function isMissingRevision(model) {
    if (!model) return false;
    return readModelRevision(model) === void 0 && (hasInvalidExplicitRevision(model) || snapshotHasRevisions());
  }
  function hasWriteBaseline() {
    if (hasSavedBaseline || hadInitialPending) return true;
    if (openingRevision !== void 0 || pendingRevisionPair !== null) return true;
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
    return !autoRetriedBaseline && !optionsReadonly && !options.newForm && Boolean(providerId) && typeof store.refresh === "function" && live() && !saving && !recovering && !currentReadonly() && !hasWriteBaseline() && !hasStartedEditing() && rowValid(initial.model);
  }
  function canOfferRecovery() {
    return needsBaselineRecovery && !optionsReadonly && !options.newForm && Boolean(providerId) && typeof store.refresh === "function" && !currentReadonly() && !hasWriteBaseline() && readOfficialDialogValues(dialogEl).model === initial.model;
  }
  function seedFromRecord(model, { isLate = false } = {}) {
    openingModel = model;
    const pending = scopeKey ? getPendingModel(scopeKey, currentModelId()) : null;
    const pendingPair = readPendingRevisionPair(pending);
    const sameOriginalPendingPair = pendingPair && pendingPair.originalModelId === initial.model ? pendingPair : null;
    const modelRevision = readModelRevision(model);
    openingRevision = sameOriginalPendingPair ? sameOriginalPendingPair.expectedRevision : modelRevision;
    openingHasInvalidRevision = sameOriginalPendingPair ? false : hasInvalidExplicitRevision(model);
    openingBaselineLimits = model ? {
      max_context_size: model.maxContextSize || void 0,
      max_output_size: model.maxOutputSize ?? null
    } : null;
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
    const clean = [...new Set(values.map((v) => String(v).trim().toLowerCase()).filter((v) => v && v !== "no"))];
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
  const onEffortInput = (event) => {
    if (!state.effortsOverride && !saving && event.target?.closest?.(".pmad-efforts")) effortError = null;
  };
  const onNativeFieldChange = (event) => {
    if (inOwnPanel(event?.target) || saving || recovering || state.effortsOverride) return;
    if (event?.target?.closest?.("input.ui-input, .pmad-efforts")) {
      nativeTouched = true;
      const currentInputs = officialInputList(dialogEl.querySelector?.(".pmad") || dialogEl);
      if (currentInputs[2] && event.target === currentInputs[2]) outputTouched = true;
      if (needsBaselineRecovery) renderState();
    }
  };
  const onNativeControlClick = (event) => {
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
    saveBtn.textContent = saving ? "保存中…" : readOnly ? "只读模型仅作预览" : isKnownSaved ? "保存能力并关闭弹窗" : "暂存并关闭";
    saveBtn.hidden = readOnly;
    if (!readOnly) setTextIfChanged(hintEl, showRecover ? "先点重新读取配置，再保存当前修改" : isKnownSaved ? "确认后保存模型能力。" : "点「暂存并关闭」或「确定」后，还需在供应商表单中点「保存」。");
    if (readOnly) {
      hintEl.textContent = currentReadonlyText() || "该模型为只读，能力只读";
      setTextIfChanged(statusEl, hintEl.textContent);
    }
  }
  function buildEditFromDialog() {
    const vals = readOfficialDialogValues(dialogEl);
    const modelId = vals.model;
    if (!modelId) return { error: "模型 ID 不能为空。" };
    if (!rowValid(modelId) || modelId !== initial.model && findModel(modelId)) {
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
    } else if (basePendingMaxOutput !== void 0) {
      output = basePendingMaxOutput;
    } else if (openingModel?.maxOutputSize !== void 0) {
      output = openingModel.maxOutputSize;
    }
    if (typeof output === "number" && output > context) {
      return { error: "最大输出长度不能超过上下文长度。" };
    }
    const efforts = state.thinking === "none" ? [] : [...new Set(state.currentEfforts().map((v) => v.trim().toLowerCase()).filter((v) => v && v !== "no"))];
    const model = openingModel;
    const customCaps = (model?.customCaps || []).filter((cap) => !["image_in", "video_in", "dynamically_loaded_tools", "tool_use"].includes(cap));
    const caps = [];
    const dynTarget = vals.capStates.dynamically_loaded_tools !== void 0 ? vals.capStates.dynamically_loaded_tools : model?.customCaps?.includes("dynamically_loaded_tools");
    if (vals.capStates.image_in !== void 0 ? vals.capStates.image_in : model?.knownCaps?.includes("image_in")) caps.push("image_in");
    if (vals.capStates.video_in !== void 0 ? vals.capStates.video_in : model?.knownCaps?.includes("video_in")) caps.push("video_in");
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
      capabilities: [.../* @__PURE__ */ new Set([...caps, ...customCaps])],
      thinking: state.thinking,
      support_efforts: efforts,
      max_context_size: context
    };
    if (output !== void 0) edit.max_output_size = output;
    if (offEffort) edit.off_effort = offEffort;
    return { modelId, edit };
  }
  function findOfficialConfirm() {
    const foot = dialogEl.querySelector?.(".ui-dialog__foot");
    if (!foot) return null;
    const buttons = [...foot.querySelectorAll?.("button") ?? []];
    return buttons.find((btn) => btn.classList?.contains?.("ui-button--primary")) || buttons.find((btn) => /^(确定|确认|保存|Confirm|OK)$/i.test(String(btn.textContent || "").trim())) || (() => {
      const last = buttons[buttons.length - 1];
      return last && !/^(取消|关闭|Cancel|Close)$/i.test(String(last.textContent || "").trim()) ? last : null;
    })() || null;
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
      const directMissingLateRevision = allowDirectFlow && !known && latest && (readModelRevision(latest) !== void 0 || hasInvalidExplicitRevision(latest) || snapshotHasRevisions());
      const directMissingInitialLoad = allowDirectFlow && !known && !latest && (baselineLoadFailed || refreshingBaseline && !store.snapshot?.loaded);
      const direct = allowDirectFlow && Boolean(known) && !known.readonly && !known.managed;
      const requiresRevision = direct && (openingHasInvalidRevision || readModelRevision(latest) !== void 0 || hasInvalidExplicitRevision(latest) || snapshotHasRevisions());
      const directMissingOpeningRevision = direct && requiresRevision && openingRevision === void 0;
      if (directMissingLateRevision || directMissingInitialLoad || directMissingOpeningRevision) {
        if (!hasWriteBaseline()) {
          needsBaselineRecovery = true;
          setTextIfChanged(
            statusEl,
            typeof store.refresh === "function" ? "暂未读到当前配置，内容已保留，请先点重新读取配置再保存" : "暂未读到当前配置，内容已保留，请刷新后再试"
          );
        } else {
          setTextIfChanged(
            statusEl,
            hadInitialPending ? "已有旧修改记录，不能直接覆盖，请核对后再保存" : "当前配置状态不完整，内容已保留，请刷新后再试"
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
      const vals = readOfficialDialogValues(dialogEl);
      const outputEdited = outputTouched || vals.outputText !== initial.outputText;
      setNativeInputValue(vals.inputs[1], edit.max_context_size);
      if (edit.max_output_size !== void 0 && (outputEdited || initial.outputText)) {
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
          max_context_size: openingModel?.maxContextSize || void 0,
          max_output_size: openingModel?.maxOutputSize ?? null
        };
        const entry = { model: key, edit: directEdit, expectedLimits };
        if (openingRevision !== void 0) entry.expectedRevision = openingRevision;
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
        if (nextRevision !== void 0) {
          openingRevision = nextRevision;
          openingHasInvalidRevision = false;
        } else if (openingRevision !== void 0 || hasInvalidExplicitRevision(savedRecord)) {
          openingRevision = void 0;
          openingHasInvalidRevision = true;
        }
        openingBaselineLimits = {
          max_context_size: savedRecord.maxContextSize || void 0,
          max_output_size: savedRecord.maxOutputSize ?? null
        };
        pendingRevisionPair = readModelRevisionPair(savedRecord);
        basePendingMaxOutput = void 0;
        hasSavedBaseline = true;
        baselineLoadFailed = false;
        needsBaselineRecovery = false;
        deletePendingModel(scopeKey, modelId);
        if (store.refresh) void sync.saved();
        if (!rowValid(modelId) || !unchanged()) throw new Error("保存时表单已变化，请重新确认。");
        setTextIfChanged(statusEl, "已保存并读回核对，下次使用此模型对话时生效。");
      } else {
        if (modelId !== initial.model) deletePendingModel(scopeKey, initial.model);
        const pending = { ...edit };
        delete pending.max_context_size;
        if (outputEdited) {
          if (vals.outputText) delete pending.max_output_size;
          else pending.max_output_size = null;
        } else if (initial.outputText) {
          delete pending.max_output_size;
        } else if (basePendingMaxOutput !== void 0) {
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
        qualifiedKey: providerId ? `${providerId}/${modelId}` : modelId
      });
      if (!live() || saving || recovering || currentReadonly() || modelId !== currentModelId() || !rowValid(modelId)) return;
      if (!suggestion || Object.keys(suggestion).length === 0) {
        setTextIfChanged(statusEl, "模型库暂未收录该模型，可手动选择下方思考等级或能力。");
        return;
      }
      const patch = suggestionToPendingEdit(suggestion);
      const currentVals = readOfficialDialogValues(dialogEl);
      if (patch.max_context_size && currentVals.inputs[1]) setNativeInputValue(currentVals.inputs[1], patch.max_context_size);
      if (patch.max_output_size !== void 0 && currentVals.inputs[2]) {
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
          dynamically_loaded_tools: typeof suggestion.dynamically_loaded_tools === "boolean" ? suggestion.dynamically_loaded_tools : currentCaps.dynamically_loaded_tools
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
      if (!hasWriteBaseline() && (readModelRevision(refreshed) !== void 0 || hasInvalidExplicitRevision(refreshed) || snapshotHasRevisions())) {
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
    if (nextRevision === void 0 && (hasInvalidExplicitRevision(refreshed) || snapshotHasRevisions())) {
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
        max_context_size: refreshed.maxContextSize || void 0,
        max_output_size: refreshed.maxOutputSize ?? null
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
      edited ? "已读回当前配置，编辑内容已保留，核对后再点保存" : "已读回当前配置，可继续编辑并保存"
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
    openingRevision = void 0;
    openingHasInvalidRevision = false;
    openingBaselineLimits = null;
    pendingRevisionPair = null;
    basePendingMaxOutput = void 0;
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
      try {
        dispose?.();
      } catch {
      }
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
  const onDialogClickCapture = (event) => {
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
    get disposed() {
      return disposed;
    },
    get isRenamed() {
      return readOfficialDialogValues(dialogEl).model !== initial.model;
    },
    get dirty() {
      return state.dirty;
    },
    get isSaving() {
      return saving;
    },
    get isRecovering() {
      return recovering;
    },
    syncFooterBindings,
    buildEdit: buildEditFromDialog,
    recoverBaseline,
    save,
    dispose: disposePanel
  };
}
function isOfficialModelDialog(node) {
  if (!node || node.nodeType !== 1) return false;
  if (node.getAttribute?.("data-ekdp-mc-ignore") === "1") return false;
  return Boolean(node.querySelector?.(".pmad"));
}
function mountModelDialogWatcher(ctx, store, resolveProviderIdForDialog) {
  const doc = globalThis.document;
  if (!doc || typeof doc.querySelectorAll !== "function") return () => {
  };
  const active = /* @__PURE__ */ new Map();
  let timer = null;
  let disposed = false;
  function scan() {
    if (disposed) return;
    const panels = /* @__PURE__ */ new Set();
    const dialogNodes = doc.querySelectorAll(".ui-dialog");
    for (const dialogEl of dialogNodes) {
      if (!isOfficialModelDialog(dialogEl) || !isVisible(dialogEl)) continue;
      const title = dialogEl.querySelector?.(".ui-dialog__title")?.textContent || "";
      if (!/模型配置|模型设置|Model settings|Model configuration/i.test(title) && !dialogEl.classList?.contains?.("pmad-panel")) continue;
      panels.add(dialogEl);
    }
    for (const [el, handle] of [...active.entries()]) {
      const baseStale = !panels.has(el) || handle.disposed || !handle.node.isConnected || Boolean(handle.rowContextInput && handle.rowContextInput.isConnected === false);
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
      const infoManaged = info ? Boolean(info.managed) || info.readonlyReason === "managed" : false;
      const infoProviderId = infoManaged ? "" : String(info?.providerId || "").trim();
      const infoReadonly = info ? infoManaged || Boolean(info.readonly) || info.readonlyReason === "registry" || Boolean(info.readonlyReason) : false;
      const stale = !info || info.skip || infoProviderId !== handle.providerId || infoManaged !== handle.managed || infoReadonly !== handle.readonly || String(info.readonlyReason || "") !== handle.readonlyReason || Boolean(info.newForm) !== handle.newForm || info.rowContextInput && handle.rowContextInput && info.rowContextInput !== handle.rowContextInput;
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
    const relevant = (node) => node?.nodeType === 1 && (node.matches?.(selector) || node.querySelector?.(selector));
    observer = new Observer((records) => {
      if (records.some((record) => {
        if (record.type === "attributes") return relevant(record.target);
        if (inOwnPanel(record.target)) return false;
        if (record.target?.closest?.(".ui-dialog, .pf")) return true;
        return [...record.addedNodes, ...record.removedNodes].some(relevant);
      })) scheduleScan();
    });
    observer.observe(doc.body || doc, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["hidden", "aria-hidden", "style"]
    });
  }
  const onClick = (event) => {
    if (!event.target || event.target.closest?.(".pmt-actions, .ui-dialog__foot, .ui-dialog__close")) scheduleScan();
  };
  const unsubscribe = store?.subscribe?.((change) => {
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

// plugins/model-config-src/src/entry/renderer.js
var PLUGIN_ID = "kimicode-plus.model-config";
var OPEN_COMMAND_ID = `${PLUGIN_ID}.open`;
async function activate(ctx) {
  let disposed = false;
  const disposers = [];
  let pendingFocusTimer;
  const retain = (dispose) => {
    if (disposed) dispose();
    else disposers.push(dispose);
  };
  const cleanup = () => {
    if (disposed) return;
    disposed = true;
    clearTimeout(pendingFocusTimer);
    for (const dispose of disposers.splice(0)) {
      try {
        dispose();
      } catch (error) {
        ctx.log?.("warn", errorMessage(error));
      }
    }
  };
  ctx.onDispose?.(cleanup);
  if (disposed || ctx.plugin?.surface === "popout") return cleanup;
  const store = getModelStore(ctx.core);
  const focus = () => {
    if (!disposed && typeof globalThis.CustomEvent === "function") {
      globalThis.window?.dispatchEvent(new CustomEvent(FOCUS_EVENT));
    }
  };
  const openModelConfig = async () => {
    if (disposed) return;
    const ui = ctx.ui?.openSettings ? ctx.ui : ctx.host;
    if (ui?.openSettings) {
      for (const tab of ["plugins-ekd", "plugins", "kimicode-plus"]) {
        if (disposed) return;
        try {
          await ui.openSettings(tab);
          break;
        } catch (error) {
          ctx.log?.("warn", errorMessage(error));
        }
      }
    }
    if (disposed) return;
    focus();
    clearTimeout(pendingFocusTimer);
    pendingFocusTimer = setTimeout(focus, 120);
  };
  const slashKeys = ctx.host?.features?.includes("models.slashKey") ?? false;
  const resolveDialogInfo = (dialogEl) => {
    const doc = dialogEl?.ownerDocument || globalThis.document;
    if (!doc) return { skip: true };
    const valsInputs = [...dialogEl.querySelectorAll?.("input.ui-input") ?? []].filter((input) => !input.closest?.(".pmad-efforts") && !input.closest?.("[data-ekdp-mc-dialog-panel]"));
    const modelId = String(valsInputs[0]?.value ?? "").trim();
    const matches = [];
    for (const form of doc.querySelectorAll(".pf")) {
      if (!isVisible(form)) continue;
      const table = form.querySelector?.(".pmt");
      if (!table || !isVisible(table)) continue;
      const shape = inspectHostTable(table);
      if (!shape) continue;
      for (const fields of shape.fields.values()) {
        if (String(fields.id.value ?? "").trim() === modelId) matches.push({ form, table, shape, fields });
      }
    }
    if (matches.length !== 1) return { skip: true };
    const [matched] = matches;
    const originalProvider = providerIdentity(matched.form).name;
    const row = {
      rowContextInput: matched.fields.context,
      validateRow(nextId) {
        if (!matched.table.isConnected || !isVisible(matched.form) || providerIdentity(matched.form).name !== originalProvider) return false;
        const current = inspectHostTable(matched.table);
        if (!current) return false;
        let found = false;
        for (const fields of current.fields.values()) {
          const id = String(fields.id.value ?? "").trim();
          if (fields.id === matched.fields.id) {
            found = id === modelId && fields.context === matched.fields.context && !fields.readonly;
          } else if (id === nextId || id === modelId) return false;
        }
        return found;
      }
    };
    const rowIds = [...matched.shape.fields.values()].map((f) => String(f.id.value ?? "").trim()).filter(Boolean);
    const resolved = resolveTableProviderId(matched.form, store.snapshot.models, rowIds, {
      index: store.snapshot,
      hostSupportsSlashKey: slashKeys
    });
    if (matched.fields.readonly || resolved.managed || resolved.providerId?.startsWith?.("managed:")) {
      return { managed: true, readonly: true, providerId: "" };
    }
    if (resolved.status === "ambiguous") return { skip: true };
    if (resolved.status === "new-form") {
      return { ...row, providerId: "", pendingOnly: true, newForm: true };
    }
    if (resolved.providerId && resolved.status === "ready") {
      return { ...row, providerId: resolved.providerId, pendingOnly: true };
    }
    const draftIdentity = providerIdentity(matched.form);
    const draftProviderId = String(draftIdentity.name || "").trim();
    if (!draftProviderId || draftProviderId.startsWith("managed:")) return { skip: true };
    return { ...row, providerId: draftProviderId, pendingOnly: true };
  };
  try {
    const handle = ctx.ui?.mount?.("provider-form", (el) => {
      if (!disposed) return mountProviderFormEntry(ctx, el, store, openModelConfig);
    });
    if (handle) retain(() => handle.dispose?.());
  } catch (error) {
    ctx.log?.("warn", `挂载供应商表单失败：${errorMessage(error)}`);
  }
  try {
    retain(mountModelDialogWatcher(ctx, store, resolveDialogInfo));
  } catch (error) {
    ctx.log?.("warn", `挂载模型弹窗扩展失败：${errorMessage(error)}`);
  }
  if (!disposed && ctx.commands?.register) {
    try {
      await ctx.commands.register(OPEN_COMMAND_ID, { title: "配置模型能力与上限", run: openModelConfig });
      retain(() => {
        void Promise.resolve(ctx.commands.unregister?.(OPEN_COMMAND_ID)).catch(() => {
        });
      });
    } catch (error) {
      ctx.log?.("warn", `注册命令失败：${errorMessage(error)}`);
    }
  }
  return cleanup;
}
function renderSettings(ctx, element) {
  const cleanup = mountOverview(ctx, element, getModelStore(ctx.core));
  ctx.onDispose?.(cleanup);
  return cleanup;
}
export {
  KNOWN_CAPABILITIES,
  OPEN_COMMAND_ID,
  PLUGIN_ID,
  STANDARD_EFFORTS,
  THINKING_MODES,
  activate,
  applySuggestionToDraft,
  buildCatalogBackfillEdit,
  computeDraftPatch,
  createDraftFromModel,
  formatTokenSize,
  inspectHostRow,
  inspectHostTable,
  mountOfficialDialogPanel,
  normalizeModelItem,
  parseTokenSize,
  renderSettings,
  resolveRowModelRecord,
  resolveTableProviderId,
  setNativeInputValue
};
