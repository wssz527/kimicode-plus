/* 由 plugins/kct-src/build/bundle.mjs 生成 */

// plugins/kct-src/src/model/language.js
var AUTO = "__auto__";

// plugins/kct-src/src/state/settings.js
var SETTINGS_KEY = "settings.v1";
var CREDENTIAL = "translator";
var DEFAULTS = {
  targetLanguage: AUTO,
  provider: "bing",
  autoTranslate: true,
  customEndpoint: "",
  customModel: "",
  useCredential: true
};
function messageOf(error) {
  const text = String(error?.message || error || "");
  return text.length > 200 ? text.slice(0, 200) + "…" : text;
}

// plugins/kct-src/src/services/cache-store.js
var CACHE_INDEX_KEY = "cache.index.v1";
var CACHE_ENTRY_PREFIX = "cache.e.v1:";
var CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1e3;
var ENTRY_BYTE_LIMIT = 28 * 1024;
var CACHE_EVENT = "ekdp-kct:cache";
async function emptyCacheStorage(storage) {
  await storage.set(CACHE_INDEX_KEY, { entries: [] });
  const keys = await storage.list(CACHE_ENTRY_PREFIX);
  await Promise.all([...keys, "cache.v1"].map((key) => storage.delete(key)));
}
async function clearTranslationCache(storage, source) {
  const detail = { source, clear: null };
  window.dispatchEvent(new CustomEvent(CACHE_EVENT, { detail }));
  if (detail.clear) return detail.clear;
  await emptyCacheStorage(storage);
}

// plugins/kct-src/src/services/providers.js
var LOCAL_ENDPOINT_HOSTS = /* @__PURE__ */ new Set(["127.0.0.1", "[::1]", "localhost"]);
function customEndpoint(settings) {
  const raw = String(settings.customEndpoint || "").trim();
  if (!raw) return "";
  let url;
  try {
    url = new URL(raw);
  } catch {
    return "";
  }
  if (url.username || url.password || url.hash) return "";
  if (url.protocol === "https:") return url.href;
  if (url.protocol === "http:" && LOCAL_ENDPOINT_HOSTS.has(url.hostname)) return url.href;
  return "";
}
function describeDestination(settings) {
  const endpoint = settings.provider === "custom" ? customEndpoint(settings) : settings.provider === "google" ? "https://translate.googleapis.com/translate_a/single" : "https://edge.microsoft.com/translate/translatetext";
  if (!endpoint) return "尚未配置自定义端点，翻译已暂停。";
  const address = new URL(endpoint);
  const local = LOCAL_ENDPOINT_HOSTS.has(address.hostname);
  const query = address.search ? "（含已配置的查询参数）" : "";
  return `${local ? "本机服务" : "外发至"} ${address.origin}${address.pathname}${query} · 仅发送需要翻译的思考文本，代码和链接保留在本机。`;
}

// plugins/kct-src/src/ui/settings-panel.js
var LANGUAGES = [
  ["__auto__", "跟随界面语言"],
  ["zh", "简体中文"],
  ["en", "English"],
  ["ja", "日本語"],
  ["ko", "한국어"],
  ["es", "Español"],
  ["fr", "Français"],
  ["de", "Deutsch"],
  ["ru", "Русский"]
];
var SERVICES = [
  ["bing", "Bing 翻译", "公共端点，无需密钥"],
  ["google", "Google 翻译", "公共端点，无需密钥"],
  ["custom", "自定义服务", "OpenAI 兼容端点：远程 HTTPS 或本机 HTTP，密钥由核心托管注入"]
];
async function renderSettings(ctx, element) {
  let disposed = false;
  let card = null;
  let onExternalChange = null;
  let onCacheChanged = null;
  let themeSub;
  let wipeCredential = () => {
  };
  const dirty = /* @__PURE__ */ new Set();
  let readRevision = 0;
  const cleanup = () => {
    if (disposed) return;
    disposed = true;
    if (onExternalChange) window.removeEventListener("ekdp-kct:settings", onExternalChange);
    if (onCacheChanged) window.removeEventListener("ekdp-kct:cache", onCacheChanged);
    themeSub?.dispose?.();
    wipeCredential();
    card?.remove();
  };
  ctx.onDispose?.(cleanup);
  if (disposed) return cleanup;
  const stored = await ctx.storage.get(SETTINGS_KEY).catch(() => void 0);
  if (disposed) return cleanup;
  const settings = {
    ...DEFAULTS,
    ...stored && typeof stored === "object" ? stored : {}
  };
  card = document.createElement("section");
  card.className = "ekdp-settings";
  const applyTheme = (theme) => {
    const scheme = theme?.scheme === "dark" ? "dark" : "light";
    card.dataset.ekdpScheme = scheme;
    card.dataset.colorScheme = scheme;
  };
  applyTheme(ctx.ui?.theme?.());
  themeSub = ctx.ui?.onThemeChange?.(applyTheme);
  const intro = createNode("p", "ekdp-intro", "在思考段落点翻译，随时看原文。展开英文等外语思考段落即可使用，代码与链接保持原样。");
  const primaryGroup = createNode("div", "ekdp-group");
  const languageSelect = createSelect("目标语言", LANGUAGES, settings.targetLanguage);
  const languageRow = settingRow("目标语言", "跟随界面语言时读取宿主当前语言。", languageSelect);
  const serviceSelect = createSelect("翻译服务", SERVICES, settings.provider);
  const serviceHint = createNode("small", "ekdp-hint");
  const serviceRow = settingRow("翻译服务", serviceHint, serviceSelect);
  let autoChecked = settings.autoTranslate !== false;
  const autoSwitch = createSwitch("展开后自动翻译", autoChecked, (next) => {
    autoChecked = next;
    dirty.add("autoTranslate");
  });
  const autoRow = settingRow("展开后自动翻译", "关闭后只在点击思考块上的「翻译」时请求。", autoSwitch);
  primaryGroup.append(languageRow, serviceRow, autoRow);
  const customGroup = createNode("div", "ekdp-group ekdp-subcard");
  const endpointInput = document.createElement("input");
  endpointInput.type = "url";
  endpointInput.className = "ekdp-input";
  endpointInput.placeholder = "https://…/v1/chat/completions";
  endpointInput.value = settings.customEndpoint || "";
  const endpointField = stackedField(
    "自定义端点",
    "OpenAI 兼容地址。远程端点必须使用 HTTPS；本机服务可用 http://127.0.0.1 或 http://localhost。",
    endpointInput
  );
  const modelInput = document.createElement("input");
  modelInput.type = "text";
  modelInput.className = "ekdp-input";
  modelInput.placeholder = "例如 gpt-4o-mini / llama3.1（可留空）";
  modelInput.value = settings.customModel || "";
  const modelField = stackedField("模型名", "自定义端点需要的模型标识，不要求时可留空。", modelInput);
  const credentialState = createNode("small", "ekdp-hint");
  const credentialInput = document.createElement("input");
  credentialInput.type = "password";
  credentialInput.className = "ekdp-input";
  credentialInput.autocomplete = "off";
  wipeCredential = () => {
    credentialInput.value = "";
  };
  credentialInput.placeholder = "粘贴 API 密钥后保存";
  const credentialSave = document.createElement("button");
  credentialSave.type = "button";
  credentialSave.className = "ekdp-button";
  credentialSave.textContent = "保存密钥";
  const credentialClear = document.createElement("button");
  credentialClear.type = "button";
  credentialClear.className = "ekdp-button ekdp-button-quiet";
  credentialClear.textContent = "清除";
  const credentialBar = createNode("div", "ekdp-input-row");
  credentialBar.append(credentialInput, credentialSave, credentialClear);
  const credentialField = stackedField("API 密钥（translator）", credentialState, credentialBar);
  let useCredentialChecked = settings.useCredential !== false;
  const credentialUseSwitch = createSwitch("请求时由核心注入凭据", useCredentialChecked, (next) => {
    useCredentialChecked = next;
    dirty.add("useCredential");
  });
  const credentialUseRow = settingRow(
    "请求时注入凭据",
    "明文保存在系统加密凭据库中，插件只引用名称 translator。",
    credentialUseSwitch
  );
  customGroup.append(endpointField, modelField, credentialField, credentialUseRow);
  const cacheGroup = createNode("div", "ekdp-group");
  const cacheState = createNode("small", "ekdp-hint", "正在检查缓存…");
  const cacheClear = document.createElement("button");
  cacheClear.type = "button";
  cacheClear.className = "ekdp-button ekdp-button-quiet";
  cacheClear.textContent = "清除翻译缓存";
  const cacheRow = settingRow("翻译缓存", cacheState, cacheClear);
  cacheGroup.append(cacheRow);
  const footer = createNode("div", "ekdp-footer");
  const status = createNode("p", "ekdp-status");
  status.setAttribute("aria-live", "polite");
  const save = document.createElement("button");
  save.type = "button";
  save.className = "ekdp-button ekdp-button-primary";
  save.textContent = "保存设置";
  footer.append(status, save);
  const diagnostics = createNode("p", "ekdp-diag");
  diagnostics.setAttribute("aria-live", "polite");
  let credentialSummary = "凭据未检查";
  let cacheSummary = "缓存未检查";
  card.append(intro, primaryGroup, customGroup, cacheGroup, footer, diagnostics);
  element.append(card);
  function setStatus(text, tone = "neutral") {
    status.textContent = text;
    status.dataset.tone = tone;
  }
  function providerLabel() {
    return SERVICES.find(([value]) => value === serviceSelect.value)?.[1] ?? serviceSelect.value;
  }
  function updateDiagnostics() {
    const languageLabel = languageSelect.options[languageSelect.selectedIndex]?.textContent ?? languageSelect.value;
    diagnostics.textContent = `${providerLabel()} · ${languageLabel} · ${cacheSummary} · ${credentialSummary} · v${ctx.plugin.version}`;
  }
  function syncVisibility() {
    const customOn = serviceSelect.value === "custom";
    customGroup.hidden = !customOn;
    serviceHint.textContent = describeDestination({ provider: serviceSelect.value, customEndpoint: endpointInput.value });
    updateDiagnostics();
  }
  serviceSelect.addEventListener("change", () => {
    dirty.add("provider");
    syncVisibility();
  });
  languageSelect.addEventListener("change", () => {
    dirty.add("targetLanguage");
    updateDiagnostics();
  });
  endpointInput.addEventListener("input", () => {
    dirty.add("customEndpoint");
    syncVisibility();
  });
  modelInput.addEventListener("input", () => dirty.add("customModel"));
  syncVisibility();
  function syncControls(next) {
    Object.assign(settings, next);
    if (!dirty.has("targetLanguage") && next.targetLanguage !== void 0) languageSelect.value = next.targetLanguage;
    if (!dirty.has("provider") && next.provider !== void 0) serviceSelect.value = next.provider;
    if (!dirty.has("autoTranslate") && next.autoTranslate !== void 0) {
      autoChecked = next.autoTranslate !== false;
      setSwitchState(autoSwitch, autoChecked);
    }
    if (!dirty.has("customEndpoint") && next.customEndpoint !== void 0) endpointInput.value = next.customEndpoint;
    if (!dirty.has("customModel") && next.customModel !== void 0) modelInput.value = next.customModel;
    if (!dirty.has("useCredential") && next.useCredential !== void 0) {
      useCredentialChecked = next.useCredential !== false;
      setSwitchState(credentialUseSwitch, useCredentialChecked);
    }
    syncVisibility();
  }
  onExternalChange = async () => {
    if (disposed) return;
    const revision = ++readRevision;
    const next = await ctx.storage.get(SETTINGS_KEY).catch(() => void 0);
    if (disposed || revision !== readRevision || !next || typeof next !== "object") return;
    syncControls({ ...settings, ...next });
  };
  window.addEventListener("ekdp-kct:settings", onExternalChange);
  async function refreshCredential() {
    if (disposed) return;
    try {
      const result = await ctx.core.request("credentials.list");
      if (disposed) return;
      const entry = Array.isArray(result?.items) ? result.items.find((item) => item?.name === CREDENTIAL) : null;
      credentialState.textContent = entry?.stored ? entry.unlocked ? "已保存密钥，请求时可自动注入。" : "已保存密钥，但凭据库处于锁定状态；解锁后才能带上它。" : "尚未保存密钥。";
      credentialSummary = entry?.stored ? entry.unlocked ? "凭据已保存" : "凭据已锁定" : "未保存凭据";
      credentialClear.disabled = !entry?.stored;
      credentialUseSwitch.disabled = !entry?.stored;
    } catch (error) {
      if (disposed) return;
      credentialState.textContent = `无法读取凭据状态：${messageOf(error)}`;
      credentialSummary = "凭据状态不可读";
      credentialClear.disabled = true;
    }
    updateDiagnostics();
  }
  async function saveSettings() {
    const draft = {
      targetLanguage: languageSelect.value,
      provider: serviceSelect.value,
      autoTranslate: autoChecked,
      customEndpoint: endpointInput.value.trim(),
      customModel: modelInput.value.trim(),
      useCredential: useCredentialChecked
    };
    if (draft.provider === "custom" && !validEndpoint(draft.customEndpoint)) {
      setStatus(
        draft.customEndpoint ? "自定义端点无效：远程端点必须使用 HTTPS；本机地址可用 http://127.0.0.1、http://[::1] 或 http://localhost。" : "请填写自定义端点地址，例如 https://…/v1/chat/completions。",
        "error"
      );
      return;
    }
    save.disabled = true;
    try {
      const submitted = [...dirty].filter((key) => draft.provider === "custom" || !["customEndpoint", "customModel", "useCredential"].includes(key));
      const latest = await ctx.storage.get(SETTINGS_KEY);
      if (disposed) return;
      const next = { ...DEFAULTS, ...latest };
      delete next.endpointConfirmed;
      for (const key of submitted) next[key] = draft[key];
      if (next.provider === "custom") {
        if (!validEndpoint(next.customEndpoint) || next.customEndpoint !== draft.customEndpoint) {
          setStatus("自定义端点已变更，请核对地址后重新保存。", "error");
          return;
        }
        next.customEndpoint = new URL(next.customEndpoint).href;
        next.endpointConfirmed = true;
      }
      await ctx.storage.set(SETTINGS_KEY, next);
      const values = {
        targetLanguage: languageSelect.value,
        provider: serviceSelect.value,
        autoTranslate: autoChecked,
        customEndpoint: endpointInput.value.trim(),
        customModel: modelInput.value.trim(),
        useCredential: useCredentialChecked
      };
      for (const key of submitted) if (values[key] === draft[key]) dirty.delete(key);
      syncControls(next);
      setStatus("已保存。已展开的思考块会按新设置重新翻译。", "ok");
      window.dispatchEvent(new Event("ekdp-kct:settings"));
    } catch (error) {
      setStatus(`保存失败：${messageOf(error)}`, "error");
    } finally {
      save.disabled = false;
    }
  }
  save.addEventListener("click", () => void saveSettings());
  credentialSave.addEventListener("click", async () => {
    const value = credentialInput.value.trim();
    if (!value) {
      setStatus("请先粘贴密钥。", "error");
      return;
    }
    credentialSave.disabled = true;
    try {
      await ctx.core.request("credentials.save", { name: CREDENTIAL, value });
      credentialInput.value = "";
      setStatus("密钥已写入凭据库，插件不再接触明文。", "ok");
      await refreshCredential();
    } catch (error) {
      setStatus(`保存密钥失败：${messageOf(error)}`, "error");
    } finally {
      credentialSave.disabled = false;
    }
  });
  credentialClear.addEventListener("click", async () => {
    credentialClear.disabled = true;
    try {
      await ctx.core.request("credentials.delete", { name: CREDENTIAL });
      setStatus("已清除密钥引用。", "neutral");
      await refreshCredential();
    } catch (error) {
      setStatus(`清除失败：${messageOf(error)}`, "error");
    } finally {
      credentialClear.disabled = false;
    }
  });
  async function refreshCache() {
    if (disposed) return;
    try {
      const index = await ctx.storage.get(CACHE_INDEX_KEY);
      const entries = Array.isArray(index) ? index : index?.entries || [];
      if (disposed) return;
      cacheState.textContent = entries.length ? `已缓存 ${entries.length} 个段落，命中时直接复用译文。` : "暂无缓存段落。";
      cacheSummary = entries.length ? `缓存 ${entries.length} 段` : "无缓存";
    } catch {
      if (disposed) return;
      cacheState.textContent = "无法读取缓存状态。";
      cacheSummary = "缓存状态不可读";
    }
    updateDiagnostics();
  }
  cacheClear.addEventListener("click", async () => {
    cacheClear.disabled = true;
    try {
      await clearTranslationCache(ctx.storage, "settings");
      if (disposed) return;
      setStatus("翻译缓存已清除。", "ok");
      await refreshCache();
    } catch (error) {
      if (disposed) return;
      setStatus(`清除缓存失败：${messageOf(error)}`, "error");
    } finally {
      cacheClear.disabled = false;
    }
  });
  await refreshCredential().catch(() => {
  });
  if (disposed) return cleanup;
  await refreshCache().catch(() => {
  });
  if (disposed) return cleanup;
  onCacheChanged = (event) => {
    if (disposed || event.detail?.source === "settings") return;
    queueMicrotask(() => void Promise.resolve(event.detail?.clear).then(refreshCache, refreshCache));
  };
  window.addEventListener("ekdp-kct:cache", onCacheChanged);
  return cleanup;
}
function createNode(tag, className, text) {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== void 0) node.textContent = text;
  return node;
}
function createSelect(label, options, value) {
  const select = createNode("select", "ekdp-select");
  select.setAttribute("aria-label", label);
  for (const [key, name] of options) {
    const option = document.createElement("option");
    option.value = key;
    option.textContent = name;
    select.append(option);
  }
  select.value = value;
  return select;
}
function fieldCopy(label, hint) {
  return [
    createNode("strong", "ekdp-label", label),
    typeof hint === "string" ? createNode("small", "ekdp-hint", hint) : hint
  ].filter(Boolean);
}
function settingRow(label, hint, control) {
  const row = createNode("div", "ekdp-setting-row");
  const copy = createNode("div", "ekdp-setting-copy");
  const slot = createNode("div", "ekdp-setting-control");
  copy.append(...fieldCopy(label, hint));
  slot.append(control);
  row.append(copy, slot);
  return row;
}
function stackedField(label, hint, control) {
  const wrapper = createNode("div", "ekdp-field");
  wrapper.append(...fieldCopy(label, hint), control);
  return wrapper;
}
function setSwitchState(button, checked) {
  button.setAttribute("aria-checked", String(Boolean(checked)));
  button.dataset.checked = checked ? "true" : "false";
}
function createSwitch(label, initial, onChange) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "ekdp-switch";
  button.setAttribute("role", "switch");
  button.setAttribute("aria-label", label);
  setSwitchState(button, initial);
  button.addEventListener("click", () => {
    if (button.disabled) return;
    const next = button.getAttribute("aria-checked") !== "true";
    setSwitchState(button, next);
    onChange(next);
  });
  return button;
}
function validEndpoint(raw) {
  return Boolean(customEndpoint({ customEndpoint: raw }));
}
export {
  renderSettings
};
