function createProviderEnhance({ request, officialOrigin, excludeOrigins, readOfficialConfig, retryDelayMs } = {}) {
  const HTTP_STATUS_TEXT = {
    200: 'OK',
    400: 'Bad Request',
    401: 'Unauthorized',
    403: 'Forbidden',
    404: 'Not Found',
    409: 'Conflict',
    422: 'Unprocessable Entity',
    500: 'Internal Server Error',
    502: 'Bad Gateway',
    503: 'Service Unavailable',
    504: 'Gateway Timeout',
  };
  const CATALOG_IMPORT_TTL_MS = 60000;
  const PENDING_MODELS_KEY = Symbol.for('ekd.providerPendingModels');
  const NEW_PROVIDER_SCOPE = '__new__';
  const KNOWN_CAP_TOKENS = new Set(['image_in', 'video_in', 'tool_use']);
  const THINKING_CAP_TOKENS = new Set(['thinking', 'always_thinking']);
  const FORM_SELECTOR = '.settings-dialog, .ui-dialog, [role="dialog"], .pf, .pmt';
  const DIALOG_SELECTOR = '.settings-dialog, .ui-dialog, [role="dialog"]';
  const openingModels = new Map();
  const recentCatalogImports = new Map();
  let enabled = false;
  let installed = false;
  let removed = false;
  let observer = null;
  let timer;
  let pendingFormOpen = null;
  let activeModelForm = null;
  let originalFetch = null;
  let wrappedFetch = null;
  let listenersAttached = false;
  let selfDispatching = false;
  let installExcludeOrigins = null;
  let installReadOfficialConfig = null;
  void retryDelayMs;

  function isHiddenNode(node, stopAt = null) {
    let current = node;
    while (current && current !== stopAt) {
      if (current.hidden) return true;
      if (typeof current.getAttribute === 'function' && current.getAttribute('hidden') !== null) return true;
      if (current.style?.display === 'none') return true;
      const styleAttr = typeof current.getAttribute === 'function' ? current.getAttribute('style') : '';
      if (styleAttr && /(?:^|;)\s*display\s*:\s*none\b/i.test(styleAttr)) return true;
      if (typeof globalThis.getComputedStyle === 'function') {
        try {
          if (globalThis.getComputedStyle(current)?.display === 'none') return true;
        } catch {}
      }
      current = current.parentElement;
    }
    return false;
  }

  function isEditForm(form) {
    if (!form || isHiddenNode(form, document.body)) return false;
    if (form.closest?.('.ap')) return false;
    return Boolean(form.querySelector('.pf-back, .pf-nav, .pf-head-sticky'));
  }

  function findForm() {
    if (typeof document === 'undefined' || typeof document.querySelectorAll !== 'function') return null;
    const candidates = [...document.querySelectorAll('.settings-dialog .pf, .ui-dialog .pf, [role="dialog"] .pf')]
      .filter(form => !isHiddenNode(form, document.body));
    return candidates.find(isEditForm) || candidates[0] || null;
  }

  function resolveModelEntryIdentity(key, item) {
    if (!item || typeof item !== 'object') return { owner: '', modelId: '' };
    const explicitProvider = typeof item.provider === 'string' ? item.provider.trim() : '';
    const explicitModel = typeof item.model === 'string' ? item.model.trim() : '';
    const slash = key.indexOf('/');
    const hasSlash = slash > 0 && slash < key.length - 1;
    const keyOwner = hasSlash ? key.slice(0, slash) : '';
    const keyModel = hasSlash ? key.slice(slash + 1) : '';
    if (explicitProvider) {
      const modelId = keyOwner === explicitProvider && (!explicitModel || explicitModel === key)
        ? keyModel
        : explicitModel || key.trim();
      return { owner: explicitProvider, modelId };
    }
    if (hasSlash) return { owner: keyOwner, modelId: keyModel };
    return { owner: '', modelId: explicitModel || key.trim() };
  }

  function formTextInputs(form) {
    return [...form.querySelectorAll('.pf-field input.ui-input')]
      .filter(input => input.type !== 'password' && !input.closest('.pf-key-wrap'));
  }

  function providerModels(config, providerId) {
    const result = new Map();
    const models = config?.models || {};
    const chosenKeys = new Map();
    for (const [key, item] of Object.entries(models)) {
      const { owner, modelId } = resolveModelEntryIdentity(key, item);
      if (owner !== providerId || !modelId) continue;
      const qualified = `${providerId}/${modelId}`;
      const prevKey = chosenKeys.get(modelId);
      if (!prevKey || key === qualified || (prevKey !== qualified && key < prevKey)) {
        chosenKeys.set(modelId, key);
        result.set(modelId, item);
      }
    }
    return result;
  }

  function resolveProvider(form, config) {
    const providers = config.providers || {};
    const inputs = formTextInputs(form);
    const name = inputs[0]?.value.trim();
    const url = inputs.find(input => /^https?:\/\//i.test(input.value.trim()))?.value.trim();
    if (name && Object.hasOwn(providers, name)) {
      const stored = providers[name].base_url ?? providers[name].baseUrl;
      return !url || url === stored ? name : '';
    }
    if (url) {
      const matching = Object.entries(providers).filter(([, provider]) => (provider.base_url ?? provider.baseUrl) === url);
      return matching.length === 1 ? matching[0][0] : '';
    }
    const rows = [...form.querySelectorAll('.pmt-grid')];
    const ids = new Set(rows.map(row => {
      const input = [...row.children].find(child => child.tagName === 'INPUT') || row.querySelector('input.ui-input');
      return input?.value.trim();
    }).filter(Boolean));
    const matching = Object.keys(providers).filter(providerId => {
      const owned = providerModels(config, providerId);
      return [...ids].some(id => owned.has(id));
    });
    return matching.length === 1 ? matching[0] : '';
  }

  function hasModelsRecord(config) {
    return Boolean(config && typeof config === 'object' && config.models && typeof config.models === 'object' && !Array.isArray(config.models));
  }

  function readOfficialConfigSnapshot() {
    const reader = typeof installReadOfficialConfig === 'function'
      ? installReadOfficialConfig
      : typeof readOfficialConfig === 'function'
        ? readOfficialConfig
        : null;
    if (!reader) return null;
    try {
      const config = reader();
      return hasModelsRecord(config) ? config : null;
    } catch {
      return null;
    }
  }

  function cloneOpeningConfig(config) {
    if (!hasModelsRecord(config)) return null;
    const providers = {};
    if (config.providers && typeof config.providers === 'object' && !Array.isArray(config.providers)) {
      for (const [id, provider] of Object.entries(config.providers)) {
        if (!provider || typeof provider !== 'object') continue;
        providers[id] = {
          base_url: provider.base_url ?? provider.baseUrl,
          baseUrl: provider.baseUrl ?? provider.base_url,
        };
      }
    }
    const models = {};
    for (const [key, model] of Object.entries(config.models)) {
      if (!model || typeof model !== 'object') continue;
      const copy = { ...model };
      if (Array.isArray(model.capabilities)) copy.capabilities = [...model.capabilities];
      if (Array.isArray(model.support_efforts)) copy.support_efforts = [...model.support_efforts];
      if (Array.isArray(model.supportEfforts)) copy.supportEfforts = [...model.supportEfforts];
      models[key] = copy;
    }
    return { providers, models };
  }

  function cleanStringList(raw) {
    if (!Array.isArray(raw)) return [];
    return raw.filter(value => typeof value === 'string').map(value => value.trim()).filter(Boolean);
  }

  function ownField(obj, primary, fallback) {
    if (Object.hasOwn(obj, primary)) return obj[primary];
    return fallback && Object.hasOwn(obj, fallback) ? obj[fallback] : undefined;
  }

  function wireCapabilitySnapshot(model = {}, recordMissingLimits = false) {
    const limit = (snake, camel) => {
      const raw = ownField(model, snake, camel);
      if (Number.isSafeInteger(raw)) return raw;
      return raw === null || (raw === undefined && recordMissingLimits) ? null : undefined;
    };
    const rawAdaptive = ownField(model, 'adaptive_thinking', 'adaptiveThinking');
    const rawDefault = ownField(model, 'default_effort', 'defaultEffort');
    const rawOff = ownField(model, 'off_effort', 'offEffort');
    return {
      ...(typeof model.protocol === 'string' ? {protocol: model.protocol} : {}),
      ...(model.overrides?.displayName || model.displayName || model.display_name ? {display_name: model.overrides?.displayName || model.displayName || model.display_name} : {}),
      capabilities: cleanStringList(ownField(model, 'capabilities')),
      support_efforts: cleanStringList(ownField(model, 'support_efforts', 'supportEfforts')),
      adaptive_thinking: typeof rawAdaptive === 'boolean' ? rawAdaptive : undefined,
      default_effort: typeof rawDefault === 'string' ? rawDefault.trim() : '',
      off_effort: typeof rawOff === 'string' ? rawOff.trim() : '',
      max_context_size: limit('max_context_size', 'maxContextSize'),
      max_output_size: limit('max_output_size', 'maxOutputSize'),
    };
  }

  function captureModelsFromConfig(config, providerId) {
    if (!providerId || providerId.startsWith('managed:')) return;
    if (!hasModelsRecord(config)) {
      openingModels.delete(providerId);
      return;
    }
    const models = new Map();
    for (const [modelId, model] of providerModels(config, providerId)) {
      models.set(modelId, { raw: wireCapabilitySnapshot(model, true), merged: null });
    }
    openingModels.set(providerId, models);
  }

  function captureOpeningModels(current, providerId) {
    if (!providerId || providerId.startsWith('managed:')) return;
    if (current.openingCaptured.has(providerId)) return;
    current.openingCaptured.add(providerId);
    if (!current.providerId) current.providerId = providerId;
    current.ownedScopes?.add(providerId);
    if (!current.openingConfig) {
      openingModels.delete(providerId);
      return;
    }
    captureModelsFromConfig(current.openingConfig, providerId);
  }

  function snapshotPendingStore() {
    const store = readPendingStore();
    const snapshot = new Map();
    if (!store) return snapshot;
    for (const [scope, bucket] of store.entries()) {
      if (!isMapLike(bucket)) continue;
      const copy = new Map();
      for (const [modelId, edit] of bucket.entries()) {
        copy.set(modelId, edit);
      }
      snapshot.set(scope, copy);
    }
    return snapshot;
  }

  function clearFormPendingEntries(session) {
    if (!session) return;
    const store = readPendingStore();
    if (!store) return;
    const initial = session.initialPending;
    const ownedScopes = new Set(session.ownedScopes || []);
    if (!session.isEdit) ownedScopes.add(NEW_PROVIDER_SCOPE);
    if (session.providerId) ownedScopes.add(session.providerId);
    if (session.form && typeof session.form.querySelectorAll === 'function') {
      const inputName = formTextInputs(session.form)[0]?.value?.trim();
      if (inputName && !inputName.startsWith('managed:')) {
        const hasConflict = Boolean(session.openingConfig?.providers && Object.hasOwn(session.openingConfig.providers, inputName) && inputName !== session.providerId);
        if (!hasConflict) ownedScopes.add(inputName);
      }
    }
    for (const [scope, bucket] of [...store.entries()]) {
      if (!isMapLike(bucket)) continue;
      const initialBucket = initial?.get(scope);
      for (const [modelId, edit] of [...bucket.entries()]) {
        const wasPreexisting = initialBucket && initialBucket.has(modelId) && initialBucket.get(modelId) === edit;
        if (ownedScopes.has(scope) && !wasPreexisting) {
          bucket.delete(modelId);
        }
      }
      if (!bucket.size) store.delete(scope);
    }
  }

  function capturePendingFormOpen() {
    const form = findForm();
    const table = form?.querySelector('.pmt');
    const hasModelForm = Boolean(form && table && !isHiddenNode(form, document.body));
    const isEdit = hasModelForm && isEditForm(form);
    if (!hasModelForm) {
      if (activeModelForm) {
        clearFormPendingEntries(activeModelForm);
        activeModelForm = null;
      }
      if (pendingFormOpen) {
        pendingFormOpen = null;
        openingModels.clear();
      }
      return;
    }
    if (activeModelForm?.form === form && activeModelForm.isEdit === isEdit) { activeModelForm.table = table; return; }
    if (activeModelForm) clearFormPendingEntries(activeModelForm);
    openingModels.clear();
    const openingOrigin = resolveOfficialBase()?.origin || '';
    const openingConfig = cloneOpeningConfig(readOfficialConfigSnapshot());
    const openProviderId = isEdit && openingConfig ? resolveProvider(form, openingConfig) : '';
    const providerId = openProviderId && !openProviderId.startsWith('managed:') ? openProviderId : '';
    const session = {
      form,
      table,
      isEdit,
      providerId,
      openingConfig,
      openingOrigin,
      openingCaptured: new Set(),
      ownedScopes: new Set(),
      initialPending: snapshotPendingStore(),
    };
    if (isEdit && providerId) session.ownedScopes.add(providerId);
    if (!isEdit) session.ownedScopes.add(NEW_PROVIDER_SCOPE);
    activeModelForm = session;
    if (isEdit) {
      pendingFormOpen = session;
      if (providerId) captureOpeningModels(pendingFormOpen, providerId);
    } else {
      pendingFormOpen = null;
    }
  }

  function ensureOpeningCapturedForProvider(providerId) {
    if (!providerId || providerId.startsWith('managed:')) return;
    if (!pendingFormOpen || !pendingFormOpen.form?.isConnected || !isEditForm(pendingFormOpen.form)) {
      capturePendingFormOpen();
    }
    if (pendingFormOpen) captureOpeningModels(pendingFormOpen, providerId);
  }

  function serializeOpeningModels(providerId) {
    const providerOpening = openingModels.get(providerId);
    if (!providerOpening || providerOpening.size === 0) return {};
    const out = {};
    for (const [modelId, entry] of providerOpening.entries()) {
      if (!entry || typeof entry !== 'object') continue;
      out[modelId] = { raw: entry.raw, merged: entry.merged || null };
    }
    return out;
  }

  function buildNextOpening(payload, mergedModels) {
    const nextOpening = new Map();
    const mergedMap = mergedModels && typeof mergedModels === 'object' && !Array.isArray(mergedModels) ? mergedModels : null;
    for (const item of payload.models) {
      if (!item || typeof item !== 'object') continue;
      const modelId = String(item.model || '').trim();
      if (!modelId) continue;
      const mergedEntry = mergedMap && Object.hasOwn(mergedMap, modelId) ? mergedMap[modelId] : null;
      nextOpening.set(modelId, {
        raw: wireCapabilitySnapshot(item),
        merged: mergedEntry && typeof mergedEntry === 'object' ? wireCapabilitySnapshot(mergedEntry) : null,
      });
    }
    return nextOpening;
  }

  function isLoopbackHost(hostname) {
    const host = String(hostname || '').toLowerCase();
    return host === '127.0.0.1' || host === 'localhost' || host === '[::1]' || host === '::1';
  }

  function urlText(raw) {
    if (typeof raw === 'string') return raw.trim();
    if (typeof URL === 'function' && raw instanceof URL) return raw.href;
    return '';
  }

  function readLocation() {
    try {
      return globalThis.location || (typeof window !== 'undefined' ? window.location : null);
    } catch {
      return null;
    }
  }

  function readQueryOrigin() {
    const loc = readLocation();
    try {
      let search = typeof loc?.search === 'string' ? loc.search : '';
      if (!search && typeof loc?.href === 'string') search = new URL(loc.href).search;
      if (!search) return '';
      if (typeof URLSearchParams === 'function') return new URLSearchParams(search).get('kimi_origin') || '';
      const qs = search.startsWith('?') ? search : `?${search}`;
      return new URL(`http://localhost/${qs}`).searchParams.get('kimi_origin') || '';
    } catch {
      return '';
    }
  }

  function readSessionStorageOrigin() {
    try {
      const storage = globalThis.sessionStorage || (typeof window !== 'undefined' ? window.sessionStorage : null);
      return storage?.getItem?.('kimi-desktop-server-origin') || '';
    } catch {
      return '';
    }
  }

  function parseOfficialBase(raw, originOnly = false) {
    const text = urlText(raw);
    if (!text) return null;
    let parsed;
    try {
      parsed = new URL(text);
    } catch {
      return null;
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    if (!isLoopbackHost(parsed.hostname)) return null;
    if (originOnly) return { origin: parsed.origin, basePath: '' };
    const basePath = parsed.pathname.replace(/\/v1\/?$/, '').replace(/\/$/, '');
    return { origin: parsed.origin, basePath };
  }

  function resolveOfficialBase() {
    if (officialOrigin !== undefined && officialOrigin !== null) {
      return parseOfficialBase(typeof officialOrigin === 'function' ? officialOrigin() : officialOrigin);
    }
    const queryOrigin = readQueryOrigin();
    if (queryOrigin && queryOrigin.trim()) return parseOfficialBase(queryOrigin);
    const storedOrigin = readSessionStorageOrigin();
    if (storedOrigin && storedOrigin.trim()) return parseOfficialBase(storedOrigin);
    const loc = readLocation();
    return parseOfficialBase(loc?.origin, true) || parseOfficialBase(loc?.href, true);
  }

  function resolveExcludedOrigins() {
    const excluded = new Set();
    for (const source of [excludeOrigins, installExcludeOrigins]) {
      const rawList = typeof source === 'function' ? source() : source;
      if (!rawList) continue;
      for (const item of rawList) {
        const text = urlText(item);
        if (!text) continue;
        try {
          const parsed = new URL(text);
          if (parsed.origin && parsed.origin !== 'null') excluded.add(parsed.origin);
        } catch {}
      }
    }
    return excluded;
  }

  function parseOfficialApiRequest(input, init, openingOrigin = '') {
    const method = String(init?.method ?? (input && typeof input === 'object' ? input.method : '') ?? 'GET').toUpperCase();
    const official = resolveOfficialBase();
    if (!official || official.basePath) return null;
    const rawUrl = urlText(input) || (typeof input?.url === 'string' ? input.url : '');
    if (!rawUrl) return null;
    let parsed;
    try {
      const loc = readLocation();
      const base = typeof loc?.href === 'string' && loc.href ? loc.href : undefined;
      try {
        parsed = base ? new URL(rawUrl, base) : new URL(rawUrl);
      } catch {
        parsed = new URL(rawUrl);
      }
    } catch {
      return null;
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    if (parsed.origin !== official.origin && parsed.origin !== openingOrigin) return null;
    if (resolveExcludedOrigins().has(parsed.origin)) return null;
    return { method, origin: parsed.origin, pathname: parsed.pathname };
  }

  function matchCatalogImportPost(input, init) {
    const parsed = parseOfficialApiRequest(input, init);
    if (!parsed || parsed.method !== 'POST' || parsed.pathname !== '/api/v1/providers:import_catalog') return null;
    return { origin: parsed.origin };
  }

  function recordCatalogImport(origin, providerId) {
    if (!origin || !providerId || providerId.startsWith('managed:')) return;
    recentCatalogImports.set(`${origin}\n${providerId}`, Date.now());
  }

  function hasRecentCatalogImport(origin, providerId) {
    const key = `${origin}\n${providerId}`;
    const timestamp = recentCatalogImports.get(key);
    if (timestamp === undefined) return false;
    if (Date.now() - timestamp > CATALOG_IMPORT_TTL_MS) {
      recentCatalogImports.delete(key);
      return false;
    }
    return true;
  }

  function matchProviderPost(input, init) {
    const parsed = parseOfficialApiRequest(input, init);
    if (!parsed || parsed.method !== 'POST' || parsed.pathname !== '/api/v1/providers') return null;
    return { origin: parsed.origin };
  }

  function isMapLike(value) {
    return Boolean(value && typeof value.get === 'function' && typeof value.delete === 'function' && typeof value.entries === 'function');
  }

  function readPendingStore() {
    const store = globalThis[PENDING_MODELS_KEY] ?? (typeof window !== 'undefined' ? window[PENDING_MODELS_KEY] : null);
    return isMapLike(store) ? store : null;
  }

  function consumePendingEntries(consumed) {
    if (!consumed || consumed.length === 0) return;
    const store = readPendingStore();
    if (!store) return;
    for (const { scope, modelId, edit } of consumed) {
      const bucket = store.get(scope);
      if (isMapLike(bucket) && bucket.get(modelId) === edit) {
        bucket.delete(modelId);
        if (!bucket.size) store.delete(scope);
      }
    }
  }

  function applyPendingEditToWireModel(item, pending, keepClears, { forPost = false } = {}) {
    // For a stored row the core fills omitted fields from the current config.
    // Preserve explicit clears until after its comparison with the opening row.
    const next = { ...item };
    const existingCaps = cleanStringList(ownField(item, 'capabilities'));
    const hasPendingCaps = Array.isArray(pending.capabilities);
    const hasPendingThinking = typeof pending.thinking === 'string' && (pending.thinking === 'none' || pending.thinking === 'toggle' || pending.thinking === 'always');
    if (hasPendingCaps || hasPendingThinking) {
      const customCaps = existingCaps.filter(c => !KNOWN_CAP_TOKENS.has(c) && !THINKING_CAP_TOKENS.has(c));
      const baseKnown = hasPendingCaps
        ? cleanStringList(pending.capabilities).filter(c => KNOWN_CAP_TOKENS.has(c))
        : existingCaps.filter(c => KNOWN_CAP_TOKENS.has(c));
      const thinkingTokens = hasPendingThinking
        ? (pending.thinking === 'always' ? ['always_thinking'] : pending.thinking === 'toggle' ? ['thinking'] : [])
        : existingCaps.filter(c => THINKING_CAP_TOKENS.has(c));
      const nextCustom = hasPendingCaps
        ? customCaps.filter(c => c !== 'dynamically_loaded_tools' || pending.capabilities.includes(c))
        : customCaps;
      const extraCustom = hasPendingCaps
        ? cleanStringList(pending.capabilities).filter(c => !KNOWN_CAP_TOKENS.has(c) && !THINKING_CAP_TOKENS.has(c))
        : [];
      const mergedCaps = [...new Set([...baseKnown, ...thinkingTokens, ...nextCustom, ...extraCustom])];
      if (mergedCaps.length > 0 || keepClears || forPost) next.capabilities = mergedCaps;
      else delete next.capabilities;
    }
    if (Array.isArray(pending.support_efforts)) {
      delete next.supportEfforts;
      next.support_efforts = cleanStringList(pending.support_efforts);
    }
    // Older plugin drafts may carry an explicit protocol choice. Current drafts
    // omit it. The core reconciles an existing row when its thinking mode changes.
    if (hasPendingThinking && pending.thinking !== 'toggle') {
      if (ownField(next, 'adaptive_thinking', 'adaptiveThinking') === true) {
        delete next.adaptiveThinking;
        delete next.adaptive_thinking;
      }
    } else if (typeof pending.adaptive_thinking === 'boolean') {
      delete next.adaptiveThinking;
      next.adaptive_thinking = pending.adaptive_thinking;
    }
    if (forPost) {
      delete next.defaultEffort;
      delete next.default_effort;
    }
    // The wire representation for disabled thinking can be separate from
    // the list of supported reasoning strengths.
    if (typeof pending.off_effort === 'string' && pending.off_effort.trim()) {
      delete next.offEffort;
      next.off_effort = pending.off_effort.trim();
    }
    if (Number.isSafeInteger(pending.max_context_size) && pending.max_context_size > 0) {
      delete next.maxContextSize;
      next.max_context_size = pending.max_context_size;
    }
    if (Object.hasOwn(pending, 'max_output_size')) {
      delete next.maxOutputSize;
      if (Number.isSafeInteger(pending.max_output_size) && pending.max_output_size > 0) {
        next.max_output_size = pending.max_output_size;
      } else if (pending.max_output_size === null) {
        if (keepClears) next.max_output_size = null;
        else delete next.max_output_size;
      }
    }
    return next;
  }

  function mergePendingIntoModels(models, scope, opening, options = {}) {
    const store = readPendingStore();
    if (!store) return { models, consumed: [] };
    const scopes = Array.isArray(scope) ? scope : [scope];
    const buckets = [];
    for (const s of scopes) {
      if (!s) continue;
      const bucket = store.get(s);
      if (isMapLike(bucket) && bucket.size) buckets.push({ scope: s, bucket });
    }
    if (buckets.length === 0) return { models, consumed: [] };
    const consumed = [];
    const nextModels = models.map(item => {
      if (!item || typeof item !== 'object') return item;
      const modelId = String(item.model || '').trim();
      if (!modelId) return item;
      let nextItem = item;
      let matched = false;
      for (const { scope: entryScope, bucket } of buckets) {
        const edit = bucket.get(modelId);
        if (!edit || typeof edit !== 'object') continue;
        matched = true;
        consumed.push({ scope: entryScope, modelId, edit });
        const keepClears = Boolean(!options.forPost && opening && Object.hasOwn(opening, modelId));
        nextItem = applyPendingEditToWireModel(nextItem, edit, keepClears, options);
      }
      return matched ? nextItem : item;
    });
    return { models: nextModels, consumed };
  }

  function isSameResponseOrigin(res, expectedOrigin) {
    if (!res?.url) return true;
    try {
      return new URL(res.url).origin === expectedOrigin;
    } catch {
      return false;
    }
  }

  function resolveCandidatePendingScopes(primaryScope, candidateId, openingConfig, excludeScope = '') {
    const scopes = [primaryScope];
    const trimmed = typeof candidateId === 'string' ? candidateId.trim() : '';
    const hasConflict = Boolean(
      trimmed
      && openingConfig?.providers
      && Object.hasOwn(openingConfig.providers, trimmed)
      && trimmed !== primaryScope,
    );
    if (trimmed && trimmed !== primaryScope && trimmed !== excludeScope && !trimmed.startsWith('managed:') && !hasConflict) {
      scopes.push(trimmed);
    }
    return scopes;
  }

  function matchProviderPut(input, init) {
    const openingOrigin = pendingFormOpen?.form?.isConnected ? pendingFormOpen.openingOrigin : '';
    const parsed = parseOfficialApiRequest(input, init, openingOrigin);
    if (!parsed || parsed.method !== 'PUT') return null;
    const match = /^\/api\/v1\/providers\/([^/?#]+)$/.exec(parsed.pathname);
    if (!match) return null;
    let providerId;
    try {
      providerId = decodeURIComponent(match[1]);
    } catch {
      return null;
    }
    if (!providerId || providerId.startsWith('managed:')) return null;
    return { providerId, origin: parsed.origin };
  }

  function abortReason(signal) {
    if (signal?.reason !== undefined) return signal.reason;
    if (typeof DOMException === 'function') return new DOMException('The operation was aborted.', 'AbortError');
    return Object.assign(new Error('The operation was aborted.'), { name: 'AbortError' });
  }

  function raceWithSignal(promise, signal) {
    if (!signal) return promise;
    if (signal.aborted) {
      Promise.resolve(promise).catch(() => {});
      return Promise.reject(abortReason(signal));
    }
    let onAbort;
    const abortPromise = new Promise((_, reject) => {
      onAbort = () => reject(abortReason(signal));
      signal.addEventListener('abort', onAbort, { once: true });
    });
    const guarded = Promise.resolve(promise);
    guarded.catch(() => {});
    return Promise.race([guarded, abortPromise]).finally(() => {
      signal.removeEventListener('abort', onAbort);
    });
  }

  function createDaemonJsonResponse(status, bodyObj) {
    const statusText = HTTP_STATUS_TEXT[status] || (status >= 200 && status < 300 ? 'OK' : 'Error');
    const bodyStr = JSON.stringify(bodyObj);
    if (typeof Response === 'function') {
      return new Response(bodyStr, {
        status,
        statusText,
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
      });
    }
    return {
      ok: status >= 200 && status < 300,
      status,
      statusText,
      headers: {
        get: key => (String(key).toLowerCase() === 'content-type' ? 'application/json; charset=utf-8' : null),
        [Symbol.iterator]: function* () {
          yield ['content-type', 'application/json; charset=utf-8'];
        },
      },
      clone() { return this; },
      text: async () => bodyStr,
      json: async () => JSON.parse(bodyStr),
    };
  }

  function createSaveErrorResponse(err) {
    const status = Number.isInteger(err?.status) && err.status >= 400 && err.status < 600 ? err.status : 503;
    const kapCode = Number.isInteger(err?.kapCode) ? err.kapCode : status === 409 ? 40900 : 50300;
    const msg = String(err?.message || '无法读取或合并最新增强模型配置，已中止保存，请重试。');
    return createDaemonJsonResponse(status, { code: kapCode, msg, data: null });
  }

  function dispatchOfficialConfigChanged() {
    if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return;
    const EventCtor = typeof CustomEvent === 'function' ? CustomEvent : (typeof Event === 'function' ? Event : null);
    if (!EventCtor) return;
    selfDispatching = true;
    try {
      window.dispatchEvent(new EventCtor('ekd:official-config-changed'));
    } catch {} finally {
      selfDispatching = false;
    }
  }

  async function forwardMergedProviderPut(providerId, expectedOrigin, payload, signal, { preserveCatalogImport = false } = {}) {
    if (signal?.aborted) throw abortReason(signal);
    if (!preserveCatalogImport) ensureOpeningCapturedForProvider(providerId);
    const captureFormSession = !preserveCatalogImport && pendingFormOpen?.form?.isConnected ? pendingFormOpen : null;
    const activeFormOrigin = pendingFormOpen?.form?.isConnected ? pendingFormOpen.openingOrigin : '';
    if (resolveOfficialBase()?.origin !== expectedOrigin || (!preserveCatalogImport && activeFormOrigin && activeFormOrigin !== expectedOrigin)) {
      return createDaemonJsonResponse(409, {
        code: 40900,
        msg: '当前窗口连接的官方服务实例已变化，请关闭表单后重新打开再保存。',
        data: null,
      });
    }
    if (preserveCatalogImport) openingModels.delete(providerId);
    const openingObj = preserveCatalogImport ? {} : serializeOpeningModels(providerId);
    const openingCfg = captureFormSession?.openingConfig || readOfficialConfigSnapshot();
    const putScopes = preserveCatalogImport ? [] : resolveCandidatePendingScopes(providerId, payload.new_id, openingCfg, NEW_PROVIDER_SCOPE);
    const { models: mergedPayloadModels, consumed: consumedPending } = mergePendingIntoModels(payload.models, putScopes, openingObj);
    const effectivePayload = consumedPending.length > 0 ? { ...payload, models: mergedPayloadModels } : payload;
    const requestPayload = {
      providerId,
      expectedOrigin,
      payload: effectivePayload,
      opening: openingObj,
    };
    const expectedModels = [];
    for (const { modelId, edit } of consumedPending) {
      if (typeof edit.expectedRevision !== 'string' || !edit.expectedRevision.trim()) continue;
      expectedModels.push({ modelId, originalModelId: edit.originalModelId, expectedRevision: edit.expectedRevision });
    }
    if (expectedModels.length) requestPayload.expectedModels = expectedModels;
    if (preserveCatalogImport) requestPayload.preserveCatalogImport = true;
    let result;
    try {
      result = await raceWithSignal(request('providers.saveOfficialForm', requestPayload, { signal }), signal);
    } catch (err) {
      if (signal?.aborted || err?.name === 'AbortError') {
        throw signal?.aborted ? abortReason(signal) : err;
      }
      return createSaveErrorResponse(err);
    }
    if (signal?.aborted) throw abortReason(signal);
    if (!result || typeof result !== 'object' || Array.isArray(result)) return createSaveErrorResponse(null);
    const sameOrigin = resolveOfficialBase()?.origin === expectedOrigin;
    const sameFormSession = captureFormSession
      ? pendingFormOpen === captureFormSession && Boolean(captureFormSession.form?.isConnected)
      : !pendingFormOpen;
    if (preserveCatalogImport && sameOrigin) recentCatalogImports.delete(`${expectedOrigin}\n${providerId}`);
    if (!sameOrigin || !sameFormSession) {
      return createDaemonJsonResponse(200, { code: 0, msg: '', data: result?.data ?? null });
    }
    consumePendingEntries(consumedPending);
    if (!removed && enabled) {
      const nextProviderId = typeof effectivePayload.new_id === 'string' && effectivePayload.new_id.trim() ? effectivePayload.new_id.trim() : providerId;
      if (nextProviderId !== providerId) {
        openingModels.delete(providerId);
        if (captureFormSession) {
          captureFormSession.ownedScopes?.add(nextProviderId);
          captureFormSession.providerId = nextProviderId;
        }
      }
      openingModels.set(nextProviderId, buildNextOpening(effectivePayload, result.mergedModels));
      if (pendingFormOpen?.openingCaptured) {
        pendingFormOpen.openingCaptured.delete(providerId);
        pendingFormOpen.openingCaptured.add(nextProviderId);
      }
      dispatchOfficialConfigChanged();
      scan();
    }
    return createDaemonJsonResponse(200, { code: 0, msg: '', data: result?.data ?? null });
  }

  async function readFetchJSON(input, init, signal) {
    if (signal?.aborted) throw abortReason(signal);
    try {
      if (typeof init?.body === 'string') return JSON.parse(init.body);
      if (init?.body == null && typeof Request === 'function' && input instanceof Request && input.body && !input.bodyUsed) {
        return await raceWithSignal(input.clone().json(), signal);
      }
    } catch (err) {
      if (signal?.aborted) throw abortReason(signal);
    }
    return null;
  }

  async function handleFetch(baseFetch, thisArg, input, init) {
    const signal = init?.signal !== undefined ? init.signal : (input && typeof input === 'object' ? input.signal : null);
    const catalogImport = matchCatalogImportPost(input, init);
    if (catalogImport) {
      const body = await readFetchJSON(input, init, signal);
      const candidate = body?.id || body?.catalog_id;
      const requestedId = typeof candidate === 'string' ? candidate.trim() : '';
      return Promise.resolve(baseFetch.call(thisArg, input, init)).then(async res => {
        if (res?.ok && !removed && enabled) {
          if (resolveOfficialBase()?.origin !== catalogImport.origin || !isSameResponseOrigin(res, catalogImport.origin)) {
            return res;
          }
          let importedId = requestedId;
          if (typeof res.clone === 'function') {
            try {
              const resBody = await res.clone().json();
              const resolved = resBody?.data?.provider?.id ?? resBody?.provider?.id;
              if (typeof resolved === 'string' && resolved.trim()) importedId = resolved.trim();
            } catch {}
          }
          if (!removed && enabled && resolveOfficialBase()?.origin === catalogImport.origin && importedId) {
            recordCatalogImport(catalogImport.origin, importedId);
            openingModels.delete(importedId);
            scan();
          }
        }
        return res;
      });
    }
    const providerPost = matchProviderPost(input, init);
    if (providerPost) {
      const pendingStore = readPendingStore();
      if (!pendingStore || pendingStore.size === 0) {
        return baseFetch.call(thisArg, input, init);
      }
      const captureFormSession = activeModelForm;
      const payload = await readFetchJSON(input, init, signal);
      if (!payload || typeof payload !== 'object' || !Array.isArray(payload.models)) {
        return baseFetch.call(thisArg, input, init);
      }
      if (resolveOfficialBase()?.origin !== providerPost.origin || (captureFormSession?.openingOrigin && captureFormSession.openingOrigin !== providerPost.origin)) {
        return createDaemonJsonResponse(409, {
          code: 40900,
          msg: '当前窗口连接的官方服务实例已变化，请关闭表单后重新打开再保存。',
          data: null,
        });
      }
      const openingCfg = captureFormSession?.openingConfig || readOfficialConfigSnapshot();
      const postScopes = resolveCandidatePendingScopes(NEW_PROVIDER_SCOPE, payload.id, openingCfg);
      const { models: mergedModels, consumed } = mergePendingIntoModels(payload.models, postScopes, null, { forPost: true });
      if (consumed.length === 0) {
        return baseFetch.call(thisArg, input, init);
      }
      if (signal?.aborted) throw abortReason(signal);
      const nextBody = JSON.stringify({ ...payload, models: mergedModels });
      let nextInput = input;
      let nextInit;
      if (init && typeof init === 'object') {
        nextInit = { ...init, body: nextBody };
      } else if (typeof Request === 'function' && input instanceof Request) {
        nextInput = input.url;
        nextInit = {
          method: input.method,
          headers: input.headers,
          credentials: input.credentials,
          mode: input.mode,
          cache: input.cache,
          redirect: input.redirect,
          referrer: input.referrer,
          referrerPolicy: input.referrerPolicy,
          integrity: input.integrity,
          signal: input.signal,
          body: nextBody,
        };
      } else {
        nextInit = { method: 'POST', body: nextBody };
      }
      return Promise.resolve(baseFetch.call(thisArg, nextInput, nextInit)).then(res => {
        if (res?.ok && !removed && enabled) {
          const sameOrigin = resolveOfficialBase()?.origin === providerPost.origin;
          const sameFormSession = activeModelForm === captureFormSession;
          if (sameOrigin && isSameResponseOrigin(res, providerPost.origin) && sameFormSession) {
            consumePendingEntries(consumed);
            dispatchOfficialConfigChanged();
            scan();
          }
        }
        return res;
      });
    }
    const matched = matchProviderPut(input, init);
    if (!matched) return baseFetch.call(thisArg, input, init);
    const payload = await readFetchJSON(input, init, signal);
    if (!payload || typeof payload !== 'object' || !Array.isArray(payload.models)) {
      return baseFetch.call(thisArg, input, init);
    }
    const preserveCatalogImport = !isEditForm(findForm()) && hasRecentCatalogImport(matched.origin, matched.providerId);
    return forwardMergedProviderPut(matched.providerId, matched.origin, payload, signal, { preserveCatalogImport });
  }

  function attachFetch() {
    if (wrappedFetch || typeof globalThis.fetch !== 'function') return;
    const baseFetch = globalThis.fetch;
    originalFetch = baseFetch;
    wrappedFetch = function ekdProviderEnhanceFetch(input, init) {
      if (!enabled || removed || wrappedFetch !== ekdProviderEnhanceFetch) {
        return baseFetch.call(this, input, init);
      }
      return handleFetch(baseFetch, this, input, init);
    };
    globalThis.fetch = wrappedFetch;
  }

  function detachFetch() {
    if (!wrappedFetch) return;
    if (globalThis.fetch === wrappedFetch) globalThis.fetch = originalFetch;
    wrappedFetch = null;
    originalFetch = null;
  }

  function isFormRelatedNode(node) {
    if (!node || node.nodeType !== 1) return false;
    if (typeof node.matches === 'function' && node.matches(FORM_SELECTOR)) return true;
    if (typeof node.querySelector === 'function' && node.querySelector(FORM_SELECTOR)) return true;
    return false;
  }

  function scheduleScan() {
    if (!enabled || removed || timer !== undefined) return;
    timer = setTimeout(() => {
      timer = undefined;
      if (!enabled || removed) return;
      capturePendingFormOpen();
    }, 0);
  }

  function scan() {
    if (!enabled || removed) return;
    clearTimeout(timer);
    timer = undefined;
    capturePendingFormOpen();
  }

  function invalidate() {
    if (selfDispatching || !enabled || removed) return;
    if (activeModelForm && (!activeModelForm.form?.isConnected || isHiddenNode(activeModelForm.form, document.body))) {
      clearFormPendingEntries(activeModelForm);
      activeModelForm = null;
    }
    if (!pendingFormOpen || !pendingFormOpen.form?.isConnected || !isEditForm(pendingFormOpen.form)) {
      pendingFormOpen = null;
      openingModels.clear();
    }
    scan();
  }

  function onMutations(records) {
    if (!enabled || removed) return;
    if (Array.isArray(records) && records.length > 0) {
      const relevant = records.some(record => {
        const target = record?.target;
        if (record.type === 'attributes') {
          return Boolean(target && typeof target.closest === 'function' && target.closest(DIALOG_SELECTOR));
        }
        if ((activeModelForm && !activeModelForm.form?.isConnected) || (pendingFormOpen && !pendingFormOpen.form?.isConnected)) return true;
        if (target && typeof target.closest === 'function' && target.closest(FORM_SELECTOR)) return true;
        const changed = [...(record.addedNodes || []), ...(record.removedNodes || [])];
        return changed.length === 0 || changed.some(isFormRelatedNode);
      });
      if (!relevant) return;
    }
    scheduleScan();
  }

  function observe() {
    if (typeof MutationObserver !== 'function' || typeof document === 'undefined' || !document.body) return;
    if (!observer) observer = new MutationObserver(onMutations);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['style', 'hidden'],
    });
  }

  function attachListeners() {
    if (listenersAttached || typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
    window.addEventListener('ekd:config-saved', invalidate);
    window.addEventListener('ekd:official-config-changed', invalidate);
    listenersAttached = true;
  }

  function detachListeners() {
    if (!listenersAttached) return;
    if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
      window.removeEventListener('ekd:config-saved', invalidate);
      window.removeEventListener('ekd:official-config-changed', invalidate);
    }
    listenersAttached = false;
  }

  function clearDecorations() {
    clearTimeout(timer);
    timer = undefined;
    if (activeModelForm) {
      clearFormPendingEntries(activeModelForm);
      activeModelForm = null;
    }
    pendingFormOpen = null;
    openingModels.clear();
    recentCatalogImports.clear();
  }

  function activate() {
    observe();
    attachListeners();
    attachFetch();
    scan();
  }

  function deactivate() {
    observer?.disconnect();
    detachListeners();
    detachFetch();
    clearDecorations();
  }

  function setEnabled(next) {
    if (removed) return;
    const target = Boolean(next);
    if (enabled === target) return;
    enabled = target;
    if (!installed) return;
    if (enabled) activate();
    else deactivate();
  }

  function install(installOpts) {
    if (removed) return;
    if (installOpts?.excludeOrigins !== undefined) installExcludeOrigins = installOpts.excludeOrigins;
    if (installOpts?.readOfficialConfig !== undefined) installReadOfficialConfig = installOpts.readOfficialConfig;
    installed = true;
    enabled = installOpts?.enabled !== undefined ? Boolean(installOpts.enabled) : enabled;
    if (enabled) activate();
    else deactivate();
  }

  function remove() {
    if (removed) return;
    enabled = false;
    deactivate();
    observer = null;
    installed = false;
    installExcludeOrigins = null;
    installReadOfficialConfig = null;
    removed = true;
  }

  return { install, remove, clearDecorations, setEnabled, scan };
}
