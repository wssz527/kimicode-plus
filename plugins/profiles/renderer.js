/* 由 plugins/profiles-src/build/bundle.mjs 生成 */

// plugins/build/shared/models.js
var CAPABILITY_LABELS = {
  image_in: "图片",
  video_in: "视频",
  tool_use: "工具",
  thinking: "思考",
  always_thinking: "始终思考"
};
function normalizeModelOptions(payload) {
  const items = Array.isArray(payload) ? payload : payload && typeof payload === "object" && Array.isArray(payload.items) ? payload.items : [];
  const out = [];
  const seen = /* @__PURE__ */ new Set();
  for (const raw of items) {
    if (!raw || typeof raw !== "object") continue;
    const full = String(raw.model || raw.id || "").trim();
    if (!full) continue;
    const declared = String(raw.provider || "").trim();
    const slashIdx = full.indexOf("/");
    const splitProvider = slashIdx > 0 && slashIdx < full.length - 1 ? full.slice(0, slashIdx).trim() : "";
    const splitModel = slashIdx > 0 && slashIdx < full.length - 1 ? full.slice(slashIdx + 1) : full;
    const provider = declared || splitProvider;
    const model = declared ? full.startsWith(`${declared}/`) ? full.slice(declared.length + 1).trim() : full : splitModel.trim();
    if (!model) continue;
    const key = provider ? `${provider}/${model}` : model;
    if (seen.has(key)) continue;
    seen.add(key);
    const displayName = String(raw.displayName || raw.display_name || raw.name || key).trim() || key;
    const rawCaps = Array.isArray(raw.capabilities) ? raw.capabilities : [];
    const capLabels = [];
    for (const cap of rawCaps) {
      if (typeof cap !== "string" || !cap) continue;
      const mapped = CAPABILITY_LABELS[cap] || cap;
      if (!capLabels.includes(mapped)) capLabels.push(mapped);
    }
    const labelParts = [displayName];
    if (provider) labelParts.push(provider);
    if (capLabels.length > 0) labelParts.push(capLabels.join(" · "));
    out.push({
      key,
      provider,
      model,
      displayName,
      label: labelParts.join(" · ")
    });
  }
  out.sort((a, b) => a.displayName.localeCompare(b.displayName, "zh-Hans-CN"));
  return out;
}
function resolveEffectiveDefaultModel(entries, preferredDefault) {
  const keys = entries.map((item) => item.key.trim()).filter(Boolean);
  if (keys.length === 0) return "";
  const trimmedDefault = String(preferredDefault ?? "").trim();
  if (trimmedDefault && keys.includes(trimmedDefault)) return trimmedDefault;
  return keys[0];
}

// plugins/profiles-src/src/model/identity.js
var PLUGIN_ID = "kimicode-plus.profiles";
var ENTRY_ID = "profiles-panel";
var COMMAND_OPEN = "kimicode-plus.profiles.open";
var COMMAND_CAPTURE = "kimicode-plus.profiles.captureCurrent";
var SYNC_EVENT = "ekdp-ac:state-changed";
var OFFICIAL_CONFIG_EVENT = "ekd:official-config-changed";
var ACTIVE_SESSION_EVENT = "ekd:active-session";
var uidSeq = 0;
function nextId(prefix = "pf") {
  uidSeq += 1;
  return `${prefix}-${Date.now().toString(36)}-${uidSeq.toString(36)}`;
}

// plugins/profiles-src/src/model/limits.js
var HISTORY_LIMIT = 20;
var STEPS_MIN = 1;
var STEPS_MAX = 5e3;
var EVAL_DEBOUNCE_MS = 280;

// plugins/profiles-src/src/model/path-match.js
function isWindowsPath(raw) {
  return /^[A-Za-z]:[\\/]|^[\\/]{2}[^\\/]/.test(String(raw ?? ""));
}
function normalizeDirectoryPath(raw) {
  const input = String(raw ?? "").trim();
  if (!input) return "";
  const unc = /^[\\/]{2}[^\\/]/.test(input);
  const windows = isWindowsPath(input);
  const path = windows ? input.replace(/[\\/]+/g, "/").toLowerCase() : input;
  let root = "";
  let rest = path;
  if (unc) {
    const [server, share, ...tail] = path.slice(1).split("/");
    if (!server || !share || [server, share].some((part) => part === "." || part === "..")) return "";
    root = `//${server}/${share}`;
    rest = tail.join("/");
  } else if (windows) {
    root = path.slice(0, 3);
    rest = path.slice(3);
  } else if (path.startsWith("/")) {
    root = "/";
    rest = path.slice(1);
  }
  const segments = [];
  for (const part of rest.split("/")) {
    if (!part || part === ".") continue;
    if (part !== "..") segments.push(part);
    else if (segments.length && segments.at(-1) !== "..") segments.pop();
    else if (!root) segments.push(part);
  }
  if (!root || !segments.length) return root || segments.join("/");
  return `${root}${root.endsWith("/") ? "" : "/"}${segments.join("/")}`;
}
function isDirectoryMatch(cwd, boundDir, matchMode = "prefix") {
  return matchNormalized(normalizeDirectoryPath(cwd), normalizeDirectoryPath(boundDir), matchMode);
}
function matchNormalized(cwd, directory, mode) {
  if (!cwd || !directory || cwd.startsWith("//") !== directory.startsWith("//")) return null;
  if (cwd === directory) return { kind: "exact", specificity: directory.length };
  const prefix = directory.endsWith("/") ? directory : `${directory}/`;
  return mode !== "exact" && cwd.startsWith(prefix) ? { kind: "prefix", specificity: directory.length } : null;
}
var directoryCache = /* @__PURE__ */ new WeakMap();
function matchProfileForDirectory(profiles, cwd) {
  const normCwd = normalizeDirectoryPath(cwd);
  if (!normCwd || !Array.isArray(profiles) || profiles.length === 0) return null;
  const candidates = [];
  for (const profile of profiles) {
    if (!profile || typeof profile !== "object") continue;
    let cached = directoryCache.get(profile);
    if (!cached || cached.raw !== profile.directory) {
      cached = { raw: profile.directory, value: normalizeDirectoryPath(profile.directory) };
      directoryCache.set(profile, cached);
    }
    const match = matchNormalized(normCwd, cached.value, profile.matchMode);
    if (!match) continue;
    candidates.push({
      profile,
      matchType: match.kind,
      modeExactRank: profile.matchMode === "exact" ? 1 : 0,
      specificity: match.specificity,
      updatedAt: Number(profile.updatedAt) || 0
    });
  }
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => {
    const kindDiff = (a.matchType === "exact" ? 0 : 1) - (b.matchType === "exact" ? 0 : 1);
    if (kindDiff !== 0) return kindDiff;
    if (a.matchType === "exact" && a.modeExactRank !== b.modeExactRank) {
      return b.modeExactRank - a.modeExactRank;
    }
    if (b.specificity !== a.specificity) return b.specificity - a.specificity;
    return b.updatedAt - a.updatedAt;
  });
  return {
    profile: candidates[0].profile,
    matchType: candidates[0].matchType
  };
}

// plugins/build/shared/timeout.js
var MIN_TIMEOUT_MS = 1e3;
var MAX_TIMEOUT_MS = 72e5;
var timeoutRange = "1–7200 秒（1000–7200000 毫秒，精确到 1 毫秒）";
function parseTimeout(raw, defaultUnit = "s") {
  const text = String(raw ?? "").trim();
  if (!text) return { value: null, error: null };
  const match = /^(\d+(?:\.\d+)?)\s*(ms|s|min)?$/i.exec(text);
  const unit = match?.[2]?.toLowerCase() ?? defaultUnit;
  const digits = unit === "ms" ? 0 : 3;
  const [whole = "", fraction = ""] = (match?.[1] ?? "").split(".");
  const precision = fraction.replace(/0+$/, "").length;
  const factor = { ms: 1, s: 1e3, min: 6e4 }[unit];
  const value = Math.round(Number(match?.[1]) * factor);
  if (!match || !whole || precision > digits || value < MIN_TIMEOUT_MS || value > MAX_TIMEOUT_MS) {
    return { value: null, error: `请输入 ${timeoutRange}，例如 1.5s 或 1501ms。` };
  }
  return { value, error: null };
}
function readTimeoutMs(pool) {
  if (!pool || pool.clearTimeout === true) return 0;
  const direct = pool.timeoutMs ?? pool.timeout_ms;
  if (direct != null && direct !== "") {
    const value2 = Number(direct);
    return Number.isSafeInteger(value2) && value2 > 0 ? value2 : 0;
  }
  const legacy = pool.timeoutSeconds == null ? Number(pool.timeoutMinutes) * 60 : Number(pool.timeoutSeconds);
  const value = Math.round(legacy * 1e3);
  return Number.isSafeInteger(value) && value > 0 ? value : 0;
}
function timeoutSecondsText(ms) {
  return ms > 0 ? String(ms / 1e3) : "";
}
function formatTimeout(ms, empty = "未设置") {
  return ms > 0 ? `${timeoutSecondsText(ms)} 秒` : empty;
}

// plugins/build/shared/rules.js
var TOOL = /[\p{L}\p{N}_.:-]/u;
function parseRulePattern(pattern) {
  const text = String(pattern ?? "");
  const start = text.length - text.trimStart().length;
  const end = text.trimEnd().length;
  const fail = (position, message) => ({ error: { position, message } });
  let pos = start;
  while (pos < end && TOOL.test(text[pos])) pos += 1;
  const tool = text.slice(start, pos);
  if (!tool) return fail(pos, "请填写有效的工具名。");
  if (pos === end) return { tool, argument: null };
  if (text[pos] !== "(") return fail(pos, "工具名后只能跟参数括号。");
  const open = pos;
  const stack = [open];
  let quote = "";
  let quotePosition = 0;
  for (pos += 1; pos < end; pos += 1) {
    const char = text[pos];
    if (char === "\\") {
      if (pos + 1 >= end) return fail(pos, "转义符后缺少字符。");
      pos += 1;
    } else if (quote) {
      if (char === quote) quote = "";
    } else if (char === '"' || char === "'" || char === "`") {
      quote = char;
      quotePosition = pos;
    } else if (char === "(") {
      stack.push(pos);
    } else if (char === ")") {
      stack.pop();
      if (stack.length > 0) continue;
      const argument = text.slice(open + 1, pos).trim();
      if (!argument || /^(?:"\s*"|'\s*'|`\s*`)$/.test(argument)) return fail(open + 1, "参数模式不能为空。");
      if (pos + 1 < end) return fail(pos + 1, "参数括号后有多余字符。");
      return { tool, argument };
    }
  }
  return quote ? fail(quotePosition, "引号没有闭合。") : fail(stack.at(-1), "左括号没有闭合。");
}
function validateRulePattern(pattern) {
  const { error } = parseRulePattern(pattern);
  return error ? `第 ${error.position + 1} 个字符：${error.message}` : null;
}
function patternMatches(pattern, argument) {
  const escape = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  let expression = "";
  for (let i = 0; i < pattern.length; i += 1) {
    const char = pattern[i];
    if (char === "\\" && i + 1 < pattern.length) expression += escape(pattern[++i]);
    else if (char === "*") expression += ".*";
    else if (char === "?") expression += ".";
    else expression += escape(char);
  }
  return new RegExp(`^${expression}$`, "s").test(argument);
}
function simulateRules(rules, input, { project = true } = {}) {
  const text = String(input ?? "").trim();
  if (!text) return null;
  const call = /^[\p{L}\p{N}_.:-]+(?:\(|$)/u.test(text) ? parseRulePattern(text) : { tool: "bash", argument: text };
  if (call.error) return { error: call.error };
  for (const [index, rule] of rules.entries()) {
    if (rule.scope === "project" && !project) continue;
    const parsed = parseRulePattern(rule.pattern);
    if (parsed.tool === call.tool && (parsed.argument === null || call.argument !== null && patternMatches(parsed.argument, call.argument))) {
      return { index, decision: rule.decision };
    }
  }
  return { index: -1, decision: null };
}

// plugins/profiles-src/src/model/rules.js
function normalizeRuleItem(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const rest = { ...raw, ...raw.rest };
  delete rest.rowId;
  delete rest.rest;
  delete rest.decision;
  delete rest.scope;
  delete rest.pattern;
  delete rest.reason;
  const decision = raw.decision === "allow" || raw.decision === "deny" || raw.decision === "ask" ? raw.decision : "ask";
  const scope = raw.scope === "project" || raw.scope === "user" ? raw.scope : "user";
  const pattern = typeof raw.pattern === "string" ? raw.pattern : "";
  const reason = typeof raw.reason === "string" ? raw.reason : "";
  return {
    decision,
    scope,
    pattern,
    reason,
    ...Object.keys(rest).length > 0 ? { rest } : {}
  };
}
function serializeRuleForApi(rule) {
  const base = rule && typeof rule.rest === "object" && rule.rest && !Array.isArray(rule.rest) ? { ...rule.rest } : {};
  const payload = {
    ...base,
    decision: rule.decision === "allow" || rule.decision === "deny" || rule.decision === "ask" ? rule.decision : "ask",
    scope: rule.scope === "project" || rule.scope === "user" ? rule.scope : "user",
    pattern: String(rule.pattern ?? "").trim()
  };
  const reason = String(rule.reason ?? "").trim();
  if (reason) payload.reason = reason;
  else delete payload.reason;
  return payload;
}
function canonicalJSON(value) {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJSON).join(",")}]`;
  }
  const keys = Object.keys(value).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJSON(value[k])}`).join(",")}}`;
}

// plugins/profiles-src/src/model/profile-diff.js
function parseOptionalPositiveInt(raw) {
  if (raw === null || raw === void 0 || raw === "") return null;
  let num;
  if (typeof raw === "number") {
    num = raw;
  } else {
    const trimmed = String(raw).trim();
    if (!/^\d+$/.test(trimmed)) return null;
    num = Number(trimmed);
  }
  if (!Number.isFinite(num) || !Number.isInteger(num) || num <= 0) return null;
  return num;
}
function secondsToTimeoutMinutes(timeoutSeconds) {
  const seconds = Number(timeoutSeconds);
  return seconds > 0 && Number.isFinite(seconds) ? seconds / 60 : null;
}
function isPoolV2(pool) {
  return Number(pool?.poolVersion) === 2;
}
function normalizePoolProviders(rawProviders) {
  if (!Array.isArray(rawProviders)) return [];
  const seen = /* @__PURE__ */ new Set();
  const out = [];
  for (const item of rawProviders) {
    if (typeof item !== "string") continue;
    const value = item.trim();
    if (!value || seen.has(value)) continue;
    seen.add(value);
    out.push(value);
  }
  return out;
}
function samePoolProviders(a, b) {
  const left = normalizePoolProviders(a);
  const right = normalizePoolProviders(b);
  if (left.length !== right.length) return false;
  for (let i = 0; i < left.length; i += 1) {
    if (left[i] !== right[i]) return false;
  }
  return true;
}
function normalizePoolEntries(rawEntries) {
  if (!Array.isArray(rawEntries)) return [];
  const out = [];
  for (const item of rawEntries) {
    if (!item || typeof item !== "object") continue;
    const key = typeof item.key === "string" ? item.key.trim() : "";
    const desc = typeof item.desc === "string" ? item.desc.trim() : typeof item.description === "string" ? item.description.trim() : "";
    const hasEffort = typeof item.effort === "string";
    const effort = hasEffort ? item.effort.trim() : void 0;
    if (key || desc || hasEffort && effort) {
      out.push(hasEffort ? { key, desc, effort } : { key, desc });
    }
  }
  return out;
}
function detectProfilePoolV2(rawPool, hasRawPool) {
  if (!hasRawPool) return true;
  if (Number(rawPool.poolVersion) === 2) return true;
  if (Number(rawPool.poolVersion) === 1) return false;
  if (Array.isArray(rawPool.providers) || typeof rawPool.followMain === "boolean" || typeof rawPool.follow_main === "boolean" || typeof rawPool.rule === "string" || typeof rawPool.clearPool === "boolean") {
    return true;
  }
  if (Array.isArray(rawPool.entries) && rawPool.entries.some((e) => typeof e?.effort === "string")) {
    return true;
  }
  return false;
}
function resolvePoolTimeoutWrite(pool) {
  if (pool?.clearTimeout === true) return { clearTimeout: true };
  const value = readTimeoutMs(pool);
  return value >= MIN_TIMEOUT_MS && value <= MAX_TIMEOUT_MS ? { timeoutMs: value } : null;
}
function normalizeProfile(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  const hasRawPool = Boolean(src.agentPool && typeof src.agentPool === "object");
  const rawPool = hasRawPool ? src.agentPool : {};
  const applyAgentPool = Boolean(src.applyAgentPool);
  const isV2 = detectProfilePoolV2(rawPool, hasRawPool);
  const clearPool = isV2 && rawPool.clearPool === true;
  const hasRawEntries = Array.isArray(rawPool.entries);
  const normalizedEntries = hasRawEntries ? isV2 ? normalizePoolEntries(rawPool.entries) : normalizePoolEntries(rawPool.entries).map(({ key, desc }) => ({ key, desc })) : null;
  const hasExplicitEntries = !clearPool && hasRawEntries && normalizedEntries.length === rawPool.entries.length && normalizedEntries.every((entry) => entry.key);
  const hasProviders = Array.isArray(rawPool.providers);
  const hasFollowMain = typeof rawPool.followMain === "boolean" || typeof rawPool.follow_main === "boolean";
  const followMainRaw = typeof rawPool.followMain === "boolean" ? rawPool.followMain : rawPool.follow_main;
  const hasRule = typeof rawPool.rule === "string";
  const timeoutMs = readTimeoutMs(rawPool);
  const maxSteps = parseOptionalPositiveInt(rawPool.maxSteps ?? rawPool.maxStepsPerTurn);
  const rules = Array.isArray(src.rules) ? src.rules.map(normalizeRuleItem).filter(Boolean) : [];
  const now = Date.now();
  return {
    id: typeof src.id === "string" && src.id.trim() ? src.id.trim() : nextId("profile"),
    name: typeof src.name === "string" ? src.name.trim() : "",
    note: typeof src.note === "string" ? src.note.trim() : "",
    directory: typeof src.directory === "string" ? src.directory.trim() : "",
    matchMode: src.matchMode === "exact" ? "exact" : "prefix",
    applyDefaultModel: Boolean(src.applyDefaultModel),
    defaultModel: typeof src.defaultModel === "string" ? src.defaultModel.trim() : "",
    applyAgentPool,
    agentPool: isV2 ? {
      poolVersion: 2,
      ...clearPool ? { clearPool: true } : {
        ...hasExplicitEntries ? { entries: normalizedEntries } : {},
        ...hasProviders ? { providers: normalizePoolProviders(rawPool.providers) } : {},
        ...hasFollowMain ? { followMain: followMainRaw } : {},
        ...hasRule ? { rule: rawPool.rule.trim() } : {}
      },
      timeoutMs: timeoutMs || null,
      ...rawPool.clearTimeout === true ? { clearTimeout: true } : {},
      ...rawPool.clearMaxSteps === true ? { clearMaxSteps: true } : {},
      maxSteps
    } : {
      ...hasExplicitEntries ? { entries: normalizedEntries } : {},
      defaultModel: typeof rawPool.defaultModel === "string" ? rawPool.defaultModel.trim() : "",
      timeoutMs: timeoutMs || null,
      ...rawPool.clearTimeout === true ? { clearTimeout: true } : {},
      ...rawPool.clearMaxSteps === true ? { clearMaxSteps: true } : {},
      maxSteps
    },
    applyRules: Boolean(src.applyRules),
    dangerousCommandGuard: typeof src.dangerousCommandGuard === "boolean" ? src.dangerousCommandGuard : true,
    rules,
    createdAt: Number.isFinite(Number(src.createdAt)) && Number(src.createdAt) > 0 ? Number(src.createdAt) : now,
    updatedAt: Number.isFinite(Number(src.updatedAt)) && Number(src.updatedAt) > 0 ? Number(src.updatedAt) : now
  };
}
function validateProfile(profile) {
  const errors = [];
  if (!String(profile?.name ?? "").trim()) {
    errors.push("预设名称不能为空。");
  }
  const dir = String(profile?.directory ?? "").trim();
  if (!dir) {
    errors.push("请填写或选择绑定的项目目录路径。");
  } else if (!dir.startsWith("/") && !isWindowsPath(dir) || !normalizeDirectoryPath(dir)) {
    errors.push("绑定目录必须是绝对路径（例如 /Users/... 或 C:\\...）。");
  }
  if (!profile?.applyDefaultModel && !profile?.applyAgentPool && !profile?.applyRules) {
    errors.push("请至少勾选一项要套用的配置（默认模型、子代理模型池或权限规则）。");
  }
  if (profile?.applyDefaultModel && !String(profile?.defaultModel ?? "").trim()) {
    errors.push("已启用默认模型，请选择或填写目标模型。");
  }
  if (profile?.applyAgentPool) {
    const pool = profile.agentPool;
    const isClearingWholePool = isPoolV2(pool) && pool?.clearPool === true;
    if (!isClearingWholePool && pool?.entriesError) {
      errors.push(pool.entriesError);
    }
    const entries = isClearingWholePool ? [] : Array.isArray(pool?.entries) ? pool.entries : [];
    const seen = /* @__PURE__ */ new Set();
    for (let i = 0; i < entries.length; i += 1) {
      const key = String(entries[i]?.key ?? "").trim();
      if (!key) {
        errors.push(`子代理模型池第 ${i + 1} 行未选择模型。`);
      } else if (seen.has(key)) {
        errors.push(`子代理模型池存在重复模型：${key}。`);
      } else {
        seen.add(key);
      }
    }
    const precision = pool?.timeoutMs ?? pool?.timeout_ms;
    const rawTimeout = precision ?? pool?.timeoutSeconds ?? pool?.timeoutMinutes;
    if (pool?.timeoutError || rawTimeout != null && rawTimeout !== "" && !pool?.clearTimeout && !resolvePoolTimeoutWrite(pool)) {
      errors.push(pool?.timeoutError || `子代理超时范围为 ${timeoutRange}。`);
    }
    const rawSteps = pool?.maxSteps;
    if (rawSteps !== null && rawSteps !== void 0 && rawSteps !== "") {
      const n = Number(rawSteps);
      if (!Number.isFinite(n) || !Number.isInteger(n) || n < STEPS_MIN || n > STEPS_MAX) {
        errors.push(`单轮最大步数需填写 ${STEPS_MIN}–${STEPS_MAX} 之间的整数，或留空表示不修改。`);
      }
    }
  }
  if (profile?.applyRules) {
    const rules = Array.isArray(profile?.rules) ? profile.rules : [];
    for (let i = 0; i < rules.length; i += 1) {
      const issue = validateRulePattern(rules[i]?.pattern);
      if (issue) {
        errors.push(`权限规则第 ${i + 1} 行：${issue}`);
      }
    }
  }
  return errors;
}
function effectivePoolEntry(entry) {
  const key = String(entry?.key ?? "").trim();
  const desc = String(entry?.desc ?? entry?.description ?? "").trim() || key;
  const effort = typeof entry?.effort === "string" ? entry.effort.trim() : "";
  return { key, desc, effort };
}
function resolveEffectiveTargetEntries(targetEntries, baselineEntries = [], { v2 = true } = {}) {
  const baseEffortByKey = /* @__PURE__ */ new Map();
  if (v2 && Array.isArray(baselineEntries)) {
    for (const item of baselineEntries) {
      const key = String(item?.key ?? "").trim();
      if (!key) continue;
      const effort = typeof item?.effort === "string" ? item.effort.trim() : "";
      baseEffortByKey.set(key, effort);
    }
  }
  return normalizePoolEntries(targetEntries).filter((item) => item.key).map((item) => {
    if (!v2) {
      return { key: item.key, desc: item.desc };
    }
    const effort = typeof item.effort === "string" ? item.effort : baseEffortByKey.get(item.key) ?? "";
    return { key: item.key, desc: item.desc, effort };
  });
}
function sameEffectivePoolEntries(a, b) {
  const left = (Array.isArray(a) ? a : []).map(effectivePoolEntry).filter((item) => item.key);
  const right = (Array.isArray(b) ? b : []).map(effectivePoolEntry).filter((item) => item.key);
  if (left.length !== right.length) return false;
  for (let i = 0; i < left.length; i += 1) {
    if (left[i].key !== right[i].key || left[i].desc !== right[i].desc || left[i].effort !== right[i].effort) {
      return false;
    }
  }
  return true;
}
function resolveLivePool(liveOrOptions) {
  if (!liveOrOptions || typeof liveOrOptions !== "object") return null;
  if (liveOrOptions.pool && typeof liveOrOptions.pool === "object") return liveOrOptions.pool;
  if (liveOrOptions.livePool && typeof liveOrOptions.livePool === "object") return liveOrOptions.livePool;
  return liveOrOptions;
}
function buildAgentPoolSetPayload(profile, revision, liveOrOptions = null) {
  const pool = profile?.agentPool || {};
  const livePool = resolveLivePool(liveOrOptions);
  const targetV2 = livePool ? isPoolV2(livePool) : true;
  const profileV2 = isPoolV2(pool);
  const timeoutWrite = resolvePoolTimeoutWrite(pool);
  const stepsWrite = pool.clearMaxSteps === true ? { clearMaxSteps: true } : (() => {
    const maxSteps = parseOptionalPositiveInt(pool.maxSteps);
    return maxSteps !== null ? { maxStepsPerTurn: Math.max(STEPS_MIN, Math.min(STEPS_MAX, maxSteps)) } : null;
  })();
  const isClearingWholePool = profileV2 && pool.clearPool === true;
  const hasExplicitEntries = !isClearingWholePool && Array.isArray(pool.entries);
  const cleaned = hasExplicitEntries ? normalizePoolEntries(pool.entries).filter((e) => e.key).map((e) => targetV2 ? e : { key: e.key, desc: e.desc }) : [];
  if (hasExplicitEntries && cleaned.length !== pool.entries.length) {
    throw new Error("候选列表不完整，请检查后再套用。");
  }
  let onlyRuntimeLimitsChanged = false;
  let sendTimeout = Boolean(timeoutWrite);
  let sendSteps = Boolean(stepsWrite);
  if (livePool) {
    const currentEntries = normalizePoolEntries(livePool.entries).filter((e) => e.key);
    const currentTimeoutMs = readTimeoutMs(livePool);
    const targetTimeoutMs = timeoutWrite?.clearTimeout ? 0 : timeoutWrite?.timeoutMs ?? currentTimeoutMs;
    const timeoutChanged = targetTimeoutMs !== currentTimeoutMs;
    const currentMaxSteps = Number(livePool.maxStepsPerTurn) || 0;
    const stepsChanged = stepsWrite ? stepsWrite.clearMaxSteps ? currentMaxSteps !== 0 : currentMaxSteps !== stepsWrite.maxStepsPerTurn : false;
    if (timeoutChanged || stepsChanged) {
      if (targetV2) {
        const currentProviders = normalizePoolProviders(livePool.providers);
        const currentFollowMain = Boolean(livePool.followMain ?? livePool.follow_main);
        const currentRule = typeof livePool.rule === "string" ? livePool.rule.trim() : "";
        const targetEntries = isClearingWholePool ? [] : hasExplicitEntries ? resolveEffectiveTargetEntries(cleaned, currentEntries, { v2: true }) : resolveEffectiveTargetEntries(currentEntries, currentEntries, { v2: true });
        const targetProviders = isClearingWholePool ? [] : profileV2 && Array.isArray(pool.providers) ? normalizePoolProviders(pool.providers) : currentProviders;
        const targetFollowMain = isClearingWholePool ? false : profileV2 && typeof pool.followMain === "boolean" ? pool.followMain : currentFollowMain;
        const targetRule = isClearingWholePool ? "" : profileV2 && typeof pool.rule === "string" ? pool.rule.trim() : currentRule;
        const poolConfigChanged = !sameEffectivePoolEntries(currentEntries, targetEntries) || !samePoolProviders(currentProviders, targetProviders) || currentFollowMain !== targetFollowMain || currentRule !== targetRule;
        if (!poolConfigChanged) {
          onlyRuntimeLimitsChanged = true;
          sendTimeout = timeoutChanged;
          sendSteps = stepsChanged;
        }
      } else {
        const currentDefault = typeof livePool.defaultModel === "string" ? livePool.defaultModel.trim() : "";
        const targetEntries = isClearingWholePool ? [] : hasExplicitEntries ? cleaned : currentEntries;
        const targetDefault = !isClearingWholePool && !hasExplicitEntries ? currentDefault : targetEntries.length > 0 ? resolveEffectiveDefaultModel(targetEntries, profileV2 ? currentDefault : pool.defaultModel) : "";
        const poolConfigChanged = !sameEffectivePoolEntries(
          currentEntries.map(({ key, desc }) => ({ key, desc })),
          targetEntries.map(({ key, desc }) => ({ key, desc }))
        ) || currentDefault !== targetDefault;
        if (!poolConfigChanged) {
          onlyRuntimeLimitsChanged = true;
          sendTimeout = timeoutChanged;
          sendSteps = stepsChanged;
        }
      }
    }
  } else if (!isClearingWholePool && !hasExplicitEntries && !(profileV2 && (Array.isArray(pool.providers) || typeof pool.followMain === "boolean" || typeof pool.rule === "string")) && (timeoutWrite || stepsWrite)) {
    onlyRuntimeLimitsChanged = true;
  }
  let payload;
  if (onlyRuntimeLimitsChanged) {
    payload = targetV2 ? { revision: String(revision ?? ""), poolVersion: 2 } : { revision: String(revision ?? "") };
  } else if (targetV2) {
    if (isClearingWholePool) {
      payload = {
        revision: String(revision ?? ""),
        poolVersion: 2,
        clearPool: true
      };
    } else {
      payload = {
        revision: String(revision ?? ""),
        poolVersion: 2
      };
      if (hasExplicitEntries) {
        payload.entries = cleaned;
      }
      if (profileV2) {
        if (Array.isArray(pool.providers)) {
          payload.providers = normalizePoolProviders(pool.providers);
        }
        if (typeof pool.followMain === "boolean") {
          payload.followMain = pool.followMain;
        }
        if (typeof pool.rule === "string") {
          payload.rule = pool.rule.trim();
        }
      }
    }
  } else if (!isClearingWholePool && !hasExplicitEntries) {
    payload = { revision: String(revision ?? "") };
  } else {
    const isClearing = isClearingWholePool || cleaned.length === 0;
    payload = isClearing ? { revision: String(revision ?? ""), clearPool: true, entries: [] } : {
      revision: String(revision ?? ""),
      clearPool: false,
      entries: cleaned,
      defaultModel: resolveEffectiveDefaultModel(
        cleaned,
        profileV2 ? typeof livePool?.defaultModel === "string" ? livePool.defaultModel.trim() : "" : pool.defaultModel
      )
    };
  }
  if (sendTimeout && timeoutWrite) {
    if (timeoutWrite.clearTimeout) payload.clearTimeout = true;
    else if (timeoutWrite.timeoutMs !== void 0) payload.timeoutMs = timeoutWrite.timeoutMs;
  }
  if (sendSteps && stepsWrite) {
    if (stepsWrite.clearMaxSteps) payload.clearMaxSteps = true;
    else if (stepsWrite.maxStepsPerTurn !== void 0) payload.maxStepsPerTurn = stepsWrite.maxStepsPerTurn;
  }
  return payload;
}
function validateRollbackTarget(rollbackTarget) {
  const missing = [];
  if (!rollbackTarget || typeof rollbackTarget !== "object") {
    return { ok: false, missing: ["回退快照不存在"] };
  }
  if (rollbackTarget.applyDefaultModel && typeof rollbackTarget.defaultModel !== "string") {
    missing.push("默认模型原值缺失");
  }
  if (rollbackTarget.applyAgentPool) {
    const pool = rollbackTarget.agentPool || {};
    if (!Array.isArray(pool.entries)) missing.push("模型池条目缺失");
    if (isPoolV2(pool)) {
      if (!Array.isArray(pool.providers)) missing.push("模型池提供商列表缺失");
      if (typeof pool.followMain !== "boolean") missing.push("模型池跟随主模型原值缺失或未知");
      if (typeof pool.rule !== "string") missing.push("模型池调度规则原值缺失");
    } else if (typeof pool.defaultModel !== "string") {
      missing.push("模型池默认模型缺失");
    }
    if (typeof pool.expectedRevision !== "string" || !pool.expectedRevision.trim()) {
      missing.push("模型池回退基线 revision 缺失");
    }
  }
  if (rollbackTarget.applyRules) {
    if (!Array.isArray(rollbackTarget.rules)) missing.push("权限规则列表缺失");
    if (typeof rollbackTarget.dangerousCommandGuard !== "boolean") {
      missing.push("危险命令防护原值缺失或未知");
    }
    if (typeof rollbackTarget.rulesExpectedRevision !== "string" || !rollbackTarget.rulesExpectedRevision.trim()) {
      missing.push("权限规则回退基线 revision 缺失");
    }
  }
  return { ok: missing.length === 0, missing };
}
function buildAgentRulesSetPayload(profile, revision) {
  const serialized = (Array.isArray(profile?.rules) ? profile.rules : []).map(serializeRuleForApi);
  return {
    revision: String(revision ?? ""),
    dangerousCommandGuard: Boolean(profile?.dangerousCommandGuard),
    rules: serialized
  };
}
function computeProfileDiff(profile, live) {
  if (!profile || !live) {
    return {
      hasChanges: false,
      changedCount: 0,
      changedLabels: [],
      defaultModel: { enabled: false, changed: false, current: "", target: "" },
      agentPool: {
        enabled: false,
        changed: false,
        poolVersion: 2,
        profilePoolVersion: 2,
        clearPool: false,
        entriesSpecified: false,
        providersSpecified: false,
        followMainSpecified: false,
        ruleSpecified: false,
        poolConfigChanged: false,
        entriesChanged: false,
        providersChanged: false,
        followMainChanged: false,
        ruleChanged: false,
        defaultModelChanged: false,
        timeoutChanged: false,
        stepsChanged: false,
        currentEntries: [],
        targetEntries: [],
        currentProviders: [],
        targetProviders: [],
        currentFollowMain: false,
        targetFollowMain: false,
        currentRule: "",
        targetRule: "",
        currentDefault: "",
        targetDefault: "",
        currentTimeoutMs: 0,
        targetTimeoutMs: null,
        currentMaxSteps: 0,
        targetMaxSteps: null
      },
      rules: {
        enabled: false,
        changed: false,
        guardChanged: false,
        rulesChanged: false,
        currentGuard: true,
        targetGuard: true,
        currentRules: [],
        targetRules: [],
        addedCount: 0,
        removedCount: 0
      }
    };
  }
  const dmEnabled = Boolean(profile.applyDefaultModel) && Boolean(String(profile.defaultModel || "").trim());
  const dmCurrent = live.defaultModel || "";
  const dmTarget = String(profile.defaultModel || "").trim();
  const dmChanged = dmEnabled && dmCurrent !== dmTarget;
  const poolEnabled = Boolean(profile.applyAgentPool);
  const pool = profile.agentPool || {};
  const livePool = live.pool || {};
  const isLiveV2 = isPoolV2(livePool);
  const isProfileV2 = isPoolV2(pool);
  const isClearingWholePool = isProfileV2 && pool.clearPool === true;
  const entriesSpecified = !isClearingWholePool && Array.isArray(pool.entries);
  const providersSpecified = !isClearingWholePool && isProfileV2 && Array.isArray(pool.providers);
  const followMainSpecified = !isClearingWholePool && isProfileV2 && typeof pool.followMain === "boolean";
  const ruleSpecified = !isClearingWholePool && isProfileV2 && typeof pool.rule === "string";
  const currentEntries = normalizePoolEntries(livePool.entries).filter((e) => e.key);
  const targetEntries = isClearingWholePool ? [] : entriesSpecified ? resolveEffectiveTargetEntries(pool.entries, currentEntries, { v2: isLiveV2 }) : resolveEffectiveTargetEntries(currentEntries, currentEntries, { v2: isLiveV2 });
  const currentProviders = isLiveV2 ? normalizePoolProviders(livePool.providers) : [];
  const targetProviders = !isLiveV2 ? [] : isClearingWholePool ? [] : providersSpecified ? normalizePoolProviders(pool.providers) : currentProviders;
  const currentFollowMain = isLiveV2 ? Boolean(livePool.followMain ?? livePool.follow_main) : false;
  const targetFollowMain = !isLiveV2 ? false : isClearingWholePool ? false : followMainSpecified ? pool.followMain : currentFollowMain;
  const currentRule = isLiveV2 && typeof livePool.rule === "string" ? livePool.rule.trim() : "";
  const targetRule = !isLiveV2 ? "" : isClearingWholePool ? "" : ruleSpecified ? pool.rule.trim() : currentRule;
  const currentDefault = isLiveV2 ? "" : livePool.defaultModel || "";
  const targetDefault = isLiveV2 ? "" : !isClearingWholePool && !entriesSpecified ? currentDefault : targetEntries.length > 0 ? resolveEffectiveDefaultModel(targetEntries, isProfileV2 ? currentDefault : pool.defaultModel) : "";
  const timeoutWrite = resolvePoolTimeoutWrite(pool);
  const currentTimeoutMs = readTimeoutMs(livePool);
  const targetTimeoutMs = timeoutWrite?.clearTimeout ? 0 : timeoutWrite?.timeoutMs ?? currentTimeoutMs;
  const timeoutChanged = poolEnabled && targetTimeoutMs !== currentTimeoutMs;
  const currentMaxSteps = Number(livePool.maxStepsPerTurn) || 0;
  const targetMaxSteps = pool.clearMaxSteps === true ? 0 : parseOptionalPositiveInt(pool.maxSteps);
  const stepsChanged = poolEnabled && targetMaxSteps !== null && currentMaxSteps !== targetMaxSteps;
  const entriesChanged = poolEnabled && !sameEffectivePoolEntries(
    isLiveV2 ? currentEntries : currentEntries.map(({ key, desc }) => ({ key, desc })),
    targetEntries
  );
  const providersChanged = poolEnabled && isLiveV2 && !samePoolProviders(currentProviders, targetProviders);
  const followMainChanged = poolEnabled && isLiveV2 && currentFollowMain !== targetFollowMain;
  const ruleChanged = poolEnabled && isLiveV2 && currentRule !== targetRule;
  const defaultModelChanged = poolEnabled && !isLiveV2 && currentDefault !== targetDefault;
  const poolConfigChanged = entriesChanged || providersChanged || followMainChanged || ruleChanged || defaultModelChanged;
  const poolChanged = poolConfigChanged || timeoutChanged || stepsChanged;
  const rulesEnabled = Boolean(profile.applyRules);
  const currentGuard = Boolean(live.rules?.dangerousCommandGuard);
  const targetGuard = Boolean(profile.dangerousCommandGuard);
  const currentSerialized = (Array.isArray(live.rules?.rules) ? live.rules.rules : []).map(serializeRuleForApi);
  const targetSerialized = (Array.isArray(profile.rules) ? profile.rules : []).map(serializeRuleForApi);
  const guardChanged = rulesEnabled && currentGuard !== targetGuard;
  const currentSignatures = currentSerialized.map(canonicalJSON);
  const targetSignatures = targetSerialized.map(canonicalJSON);
  const rulesChanged = rulesEnabled && (currentSignatures.length !== targetSignatures.length || currentSignatures.some((signature, i) => signature !== targetSignatures[i]));
  const currentRuleKeys = /* @__PURE__ */ new Map();
  for (const k of currentSignatures) {
    currentRuleKeys.set(k, (currentRuleKeys.get(k) || 0) + 1);
  }
  const targetRuleKeys = /* @__PURE__ */ new Map();
  for (const k of targetSignatures) {
    targetRuleKeys.set(k, (targetRuleKeys.get(k) || 0) + 1);
  }
  let addedCount = 0;
  for (const [k, count] of targetRuleKeys.entries()) {
    const cur = currentRuleKeys.get(k) || 0;
    if (count > cur) addedCount += count - cur;
  }
  let removedCount = 0;
  for (const [k, count] of currentRuleKeys.entries()) {
    const tgt = targetRuleKeys.get(k) || 0;
    if (count > tgt) removedCount += count - tgt;
  }
  const changedLabels = [];
  if (dmChanged) changedLabels.push("默认模型");
  if (poolChanged) changedLabels.push("子代理模型池");
  if (guardChanged || rulesChanged) changedLabels.push("权限规则");
  return {
    hasChanges: changedLabels.length > 0,
    changedCount: changedLabels.length,
    changedLabels,
    defaultModel: {
      enabled: dmEnabled,
      changed: dmChanged,
      current: dmCurrent,
      target: dmTarget
    },
    agentPool: {
      enabled: poolEnabled,
      changed: poolChanged,
      poolVersion: isLiveV2 ? 2 : 1,
      profilePoolVersion: isProfileV2 ? 2 : 1,
      clearPool: isClearingWholePool,
      entriesSpecified,
      providersSpecified,
      followMainSpecified,
      ruleSpecified,
      poolConfigChanged,
      entriesChanged,
      providersChanged,
      followMainChanged,
      ruleChanged,
      defaultModelChanged,
      timeoutChanged,
      stepsChanged,
      currentEntries,
      targetEntries,
      currentProviders,
      targetProviders,
      currentFollowMain,
      targetFollowMain,
      currentRule,
      targetRule,
      currentDefault,
      targetDefault,
      currentTimeoutMs,
      targetTimeoutMs,
      currentMaxSteps,
      targetMaxSteps
    },
    rules: {
      enabled: rulesEnabled,
      changed: guardChanged || rulesChanged,
      guardChanged,
      rulesChanged,
      currentGuard,
      targetGuard,
      currentRules: currentSerialized,
      targetRules: targetSerialized,
      addedCount,
      removedCount
    }
  };
}

// plugins/profiles-src/src/services/config.js
function errorText(err) {
  if (!err) return "未知错误";
  if (typeof err === "string") return err.trim() || "未知错误";
  if (typeof err.message === "string" && err.message.trim()) return err.message.trim();
  return String(err);
}
function isConflictError(cause) {
  if (!cause || typeof cause !== "object") {
    return typeof cause === "string" && (/\b409\b/.test(cause) || /AGENT_CONFIG_CONFLICT|冲突|版本.*不一致|已更新|revision/i.test(cause));
  }
  if (cause.status === 409) return true;
  if (typeof cause.code === "string" && /AGENT_CONFIG_CONFLICT|CONFLICT|REVISION|STALE/i.test(cause.code)) return true;
  if (typeof cause.message === "string") {
    if (/\b409\b/.test(cause.message) || /AGENT_CONFIG_CONFLICT|冲突|版本.*不一致|已被其他|revision/i.test(cause.message)) {
      return true;
    }
  }
  if (cause.cause && cause.cause !== cause) {
    return isConflictError(cause.cause);
  }
  return false;
}
function normalizeLiveConfigSnapshot(configRaw, poolRaw, rulesRaw) {
  const cfg = configRaw && typeof configRaw === "object" ? configRaw : {};
  const defaultModel = typeof cfg.default_model === "string" && cfg.default_model.trim() ? cfg.default_model.trim() : typeof cfg.defaultModel === "string" ? cfg.defaultModel.trim() : "";
  const pool = poolRaw && typeof poolRaw === "object" ? poolRaw : {};
  const poolV2 = isPoolV2(pool);
  const poolEntries = poolV2 ? normalizePoolEntries(pool.entries) : normalizePoolEntries(pool.entries).map(({ key, desc }) => ({ key, desc }));
  const hasProviders = poolV2 && Array.isArray(pool.providers);
  const hasFollowMain = poolV2 && (typeof pool.followMain === "boolean" || typeof pool.follow_main === "boolean");
  const followMain = typeof pool.followMain === "boolean" ? pool.followMain : pool.follow_main;
  const hasRule = poolV2 && typeof pool.rule === "string";
  const timeoutMs = readTimeoutMs(pool);
  const maxStepsPerTurn = Number.isFinite(Number(pool.maxStepsPerTurn)) && Number(pool.maxStepsPerTurn) > 0 ? Math.round(Number(pool.maxStepsPerTurn)) : 0;
  const rulesObj = rulesRaw && typeof rulesRaw === "object" ? rulesRaw : {};
  const rules = Array.isArray(rulesObj.rules) ? rulesObj.rules.map(normalizeRuleItem).filter(Boolean) : [];
  return {
    loadedAt: Date.now(),
    defaultModel,
    pool: {
      poolVersion: poolV2 ? 2 : 1,
      revision: typeof pool.revision === "string" ? pool.revision : "",
      entries: poolEntries,
      ...poolV2 ? {
        ...hasProviders ? { providers: normalizePoolProviders(pool.providers) } : {},
        ...hasFollowMain ? { followMain } : {},
        ...hasRule ? { rule: pool.rule.trim() } : {}
      } : {},
      defaultModel: poolV2 ? "" : typeof pool.defaultModel === "string" ? pool.defaultModel.trim() : "",
      timeoutMs,
      maxStepsPerTurn
    },
    rules: {
      revision: typeof rulesObj.revision === "string" ? rulesObj.revision : "",
      dangerousCommandGuard: typeof rulesObj.dangerousCommandGuard === "boolean" ? rulesObj.dangerousCommandGuard : true,
      rules
    }
  };
}
function getActiveSessionId(ctx, eventDetail = null) {
  if (typeof eventDetail === "string" && eventDetail.trim()) {
    return eventDetail.trim();
  }
  if (eventDetail && typeof eventDetail === "object") {
    const fromObj = eventDetail.id || eventDetail.sessionId || eventDetail.session_id;
    if (typeof fromObj === "string" && fromObj.trim()) return fromObj.trim();
  }
  try {
    const id = typeof ctx?.activeSessionId === "function" ? ctx.activeSessionId() : typeof ctx?.sessions?.activeId === "function" ? ctx.sessions.activeId() : "";
    return typeof id === "string" ? id.trim() : "";
  } catch {
    return "";
  }
}
function extractSessionCwd(item) {
  if (!item || typeof item !== "object") return "";
  const candidates = [
    item.cwd,
    item.workspace_root,
    item.workspaceRoot,
    item.metadata?.cwd,
    item.session?.cwd,
    item.session?.workspace_root,
    item.session?.workspaceRoot,
    item.session?.metadata?.cwd
  ];
  for (const val of candidates) {
    if (typeof val === "string" && val.trim()) return val.trim();
  }
  return "";
}
var BROADCAST_ORIGIN_ID = `pf-${globalThis.crypto?.randomUUID?.() ?? `${Math.random().toString(36).slice(2)}-${Date.now().toString(36)}`}`;
function broadcastConfigEvents(poolRes, rulesRes, anyChanged) {
  const target = typeof window !== "undefined" ? window : globalThis;
  if ((poolRes || rulesRes || anyChanged) && typeof window !== "undefined" && typeof window.BroadcastChannel === "function") {
    const channel = new window.BroadcastChannel("kimicode-plus.config-refresh");
    channel.postMessage({ sourceId: PLUGIN_ID, originId: BROADCAST_ORIGIN_ID });
    channel.close();
  }
  if (!target || typeof target.dispatchEvent !== "function" || typeof CustomEvent !== "function") return;
  try {
    if (poolRes) {
      target.dispatchEvent(new CustomEvent(SYNC_EVENT, {
        detail: { scope: "pool", sourceId: PLUGIN_ID }
      }));
    }
    if (rulesRes) {
      target.dispatchEvent(new CustomEvent(SYNC_EVENT, {
        detail: { scope: "rules", sourceId: PLUGIN_ID }
      }));
    }
    if (anyChanged) {
      target.dispatchEvent(new CustomEvent(OFFICIAL_CONFIG_EVENT, {
        detail: { sourceId: PLUGIN_ID }
      }));
    }
  } catch {
  }
}

// plugins/profiles-src/src/services/storage.js
var LEGACY_KEY = "profiles.items";
var INDEX_KEY = "profiles.index.v2";
var SETTINGS_KEY = "profiles.settings";
var HISTORY_KEY = "profiles.history";
var STORAGE_BUDGET = 28 * 1024;
var encoder = new TextEncoder();
function serializedBytes(value) {
  return encoder.encode(JSON.stringify(value)).length;
}
function checkBudget(value, label) {
  if (serializedBytes(value) > STORAGE_BUDGET) throw new Error(`${label}超过 28 KiB，缩短说明或减少规则后重试。`);
}
function createProfileStorage(storage, normalize, alive = () => true) {
  let queue = Promise.resolve();
  const ensureLive = () => {
    if (!alive()) throw new Error("插件已停用");
  };
  const enqueue = (operation) => {
    const result = queue.then(() => {
      ensureLive();
      return operation();
    });
    queue = result.catch(() => {
    });
    return result;
  };
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const obsolete = (keys) => Promise.allSettled(keys.map((key) => storage.delete?.(key)));
  async function readIndex(index) {
    if (!index || !Array.isArray(index.records)) throw new Error("项目方案索引无法读取");
    const profiles = await Promise.all(index.records.map((record) => storage.get(record.key)));
    ensureLive();
    if (profiles.some((value, i) => value?.id !== index.records[i].id)) throw new Error("项目方案记录不完整，请重试读取");
    return profiles.map(normalize);
  }
  async function publish(previous, before, profiles) {
    const original = new Map((previous?.records ?? []).map((record, index) => [record.id, [record, before[index]]]));
    const pending = [];
    const records = profiles.map((profile) => {
      const old = original.get(profile.id);
      if (old && same(old[1], profile)) return old[0];
      checkBudget(profile, `方案《${profile.name}》`);
      const nonce = globalThis.crypto.getRandomValues(new Uint32Array(4)).join("-");
      const record = { id: profile.id, key: `profiles.item.${nonce}` };
      pending.push({ record, profile });
      return record;
    });
    const next = { records };
    checkBudget(next, "方案索引");
    let committed = false;
    let publishing = false;
    try {
      for (const { record, profile } of pending) {
        await storage.set(record.key, profile);
        ensureLive();
        if (!same(await storage.get(record.key), profile)) throw new Error("方案记录读回不一致");
        ensureLive();
      }
      publishing = true;
      if (storage.compareAndSet) {
        if (!(await storage.compareAndSet(INDEX_KEY, previous, next)).swapped) {
          publishing = false;
          throw new Error("另一窗口更新了项目方案，请刷新后重试");
        }
      } else {
        if (!same(await storage.get(INDEX_KEY), previous)) {
          publishing = false;
          throw new Error("另一窗口更新了项目方案，请刷新后重试");
        }
        ensureLive();
        await storage.set(INDEX_KEY, next);
      }
      if (!same(await storage.get(INDEX_KEY), next)) throw new Error("方案索引读回不一致，请刷新核对");
      committed = true;
    } finally {
      if (!committed && !publishing && alive()) await obsolete(pending.map((item) => item.record.key));
    }
    const keep = new Set(records.map((record) => record.key));
    if (alive()) await obsolete((previous?.records ?? []).map((record) => record.key).filter((key) => !keep.has(key)));
    return profiles;
  }
  async function load() {
    let index = await storage.get(INDEX_KEY);
    ensureLive();
    for (let attempt = 0; index !== void 0 && attempt < 2; attempt += 1) {
      try {
        return { index, profiles: await readIndex(index) };
      } catch (error) {
        const latest = await storage.get(INDEX_KEY);
        ensureLive();
        if (attempt || same(latest, index)) throw error;
        index = latest;
      }
    }
    const legacy = await storage.get(LEGACY_KEY);
    ensureLive();
    const profiles = Array.isArray(legacy) ? legacy.map(normalize) : [];
    if (!Array.isArray(legacy)) return { index: void 0, profiles };
    try {
      await publish(void 0, [], profiles);
    } catch (error) {
      ensureLive();
      return { index: void 0, profiles, migrationError: error };
    }
    ensureLive();
    await obsolete([LEGACY_KEY]);
    return { index: await storage.get(INDEX_KEY), profiles };
  }
  return {
    load: () => enqueue(load),
    update: (change) => enqueue(async () => {
      const { index, profiles, migrationError } = await load();
      ensureLive();
      if (migrationError) throw migrationError;
      const next = change(profiles);
      return same(next, profiles) ? profiles : publish(index, profiles, next);
    }),
    saveSetting: (settings) => enqueue(() => storage.set(SETTINGS_KEY, settings)),
    saveHistory: (history) => enqueue(() => {
      const retained = history.slice();
      while (retained.length && serializedBytes(retained) > STORAGE_BUDGET) retained.pop();
      return storage.set(HISTORY_KEY, retained);
    })
  };
}

// plugins/profiles-src/src/state/apply-transaction.js
function conflict(message) {
  return Object.assign(new Error(message), { status: 409 });
}
function samePoolBaseline(actual, baseline) {
  if (!actual || !baseline) return false;
  const actualV2 = isPoolV2(actual);
  const baselineV2 = isPoolV2(baseline);
  if (actualV2 !== baselineV2) return false;
  if (!sameEffectivePoolEntries(
    actualV2 ? actual.entries : actual.entries.map(({ key, desc }) => ({ key, desc })),
    baselineV2 ? baseline.entries : baseline.entries.map(({ key, desc }) => ({ key, desc }))
  )) {
    return false;
  }
  if (actualV2) {
    if (!samePoolProviders(actual.providers, baseline.providers)) return false;
    if (Boolean(actual.followMain) !== Boolean(baseline.followMain)) return false;
    if (String(actual.rule ?? "").trim() !== String(baseline.rule ?? "").trim()) return false;
  } else if (String(actual.defaultModel ?? "").trim() !== String(baseline.defaultModel ?? "").trim()) {
    return false;
  }
  if ((Number(actual.timeoutMs) || 0) !== (Number(baseline.timeoutMs) || 0)) return false;
  if ((Number(actual.maxStepsPerTurn) || 0) !== (Number(baseline.maxStepsPerTurn) || 0)) return false;
  return true;
}
function domainFor(key, profile, preview, capture, run) {
  if (key === "defaultModel") {
    const target = String(profile.defaultModel ?? "").trim();
    return {
      read: "config.get",
      write: "config.save",
      check(raw, { preserveCapture = false } = {}) {
        if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw conflict("宿主未返回默认模型，无法核对预览基线。");
        const current = normalizeLiveConfigSnapshot(raw).defaultModel;
        if (current !== preview.defaultModelBaseline) throw conflict("默认模型在预览后被修改。");
        if (!run.isRollback && !preserveCapture) Object.assign(capture, { applyDefaultModel: true, defaultModel: current });
        return { patch: { default_model: target }, expectedDefaultModel: current };
      },
      matchesCapture(raw) {
        if (!capture.applyDefaultModel || !raw || typeof raw !== "object" || Array.isArray(raw)) return false;
        return normalizeLiveConfigSnapshot(raw).defaultModel === capture.defaultModel;
      },
      verify(raw) {
        if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
        if (normalizeLiveConfigSnapshot(raw).defaultModel !== target) return null;
        run.appliedDefaultModel = target;
        return target ? `默认模型已切换为 ${target}。` : "默认模型已清空。";
      }
    };
  }
  if (key === "agentPool") {
    const revision2 = preview.poolRevision;
    let beforePool = null;
    return {
      read: "agents.pool.get",
      write: "agents.pool.set",
      getBeforePool: () => beforePool,
      check(raw, { preserveCapture = false } = {}) {
        if (!revision2 || raw?.revision !== revision2) throw conflict("子代理模型池在预览后被修改，或缺少可核对的版本。");
        if (!raw || typeof raw !== "object" || Array.isArray(raw) || !Array.isArray(raw.entries)) {
          throw conflict("子代理模型池读回不完整，无法核对预览基线。");
        }
        const rawV2 = isPoolV2(raw);
        if (rawV2 && (!Array.isArray(raw.providers) || typeof raw.followMain !== "boolean" || typeof raw.rule !== "string")) {
          throw conflict("子代理模型池读回不完整，无法核对预览基线。");
        }
        if (preview.poolVersion && preview.poolVersion !== (rawV2 ? 2 : 1)) {
          throw conflict("子代理模型池协议版本在预览后发生变化。");
        }
        const current = normalizeLiveConfigSnapshot(null, raw, null).pool;
        if (run.isRollback && preview.appliedPoolBaseline && !samePoolBaseline(current, preview.appliedPoolBaseline)) {
          throw conflict("子代理模型池在套用后被修改，无法安全回退。");
        }
        beforePool = current;
        const payload = buildAgentPoolSetPayload(profile, revision2, current);
        if (!run.isRollback && !preserveCapture) {
          const touchesTimeout = Boolean(payload.clearTimeout || payload.timeoutMs);
          const touchesSteps = Boolean(payload.clearMaxSteps || payload.maxStepsPerTurn);
          const touchesPool = Boolean(
            payload.clearPool || Array.isArray(payload.entries) || Array.isArray(payload.providers) || typeof payload.followMain === "boolean" || typeof payload.rule === "string"
          );
          capture.applyAgentPool = true;
          capture.agentPool = current.poolVersion === 2 ? {
            poolVersion: 2,
            entries: current.entries.map((e) => ({
              key: e.key,
              desc: e.desc,
              effort: typeof e.effort === "string" ? e.effort : ""
            })),
            providers: Array.isArray(current.providers) ? [...current.providers] : [],
            followMain: Boolean(current.followMain),
            rule: typeof current.rule === "string" ? current.rule : "",
            timeoutMs: touchesTimeout ? current.timeoutMs || null : null,
            maxSteps: touchesSteps ? current.maxStepsPerTurn || null : null,
            clearTimeout: touchesTimeout && !current.timeoutMs,
            clearMaxSteps: touchesSteps && !current.maxStepsPerTurn,
            ...touchesPool ? {} : { timeoutOnly: true }
          } : {
            entries: current.entries.map((e) => ({ key: e.key, desc: e.desc })),
            defaultModel: current.defaultModel,
            timeoutMs: touchesTimeout ? current.timeoutMs || null : null,
            maxSteps: touchesSteps ? current.maxStepsPerTurn || null : null,
            clearTimeout: touchesTimeout && !current.timeoutMs,
            clearMaxSteps: touchesSteps && !current.maxStepsPerTurn,
            ...touchesPool ? {} : { timeoutOnly: true }
          };
        }
        return payload;
      },
      matchesCapture(raw) {
        if (!capture.applyAgentPool || !raw || typeof raw !== "object" || Array.isArray(raw) || !Array.isArray(raw.entries)) return false;
        const rawV2 = isPoolV2(raw);
        if (rawV2 && (!Array.isArray(raw.providers) || typeof raw.followMain !== "boolean" || typeof raw.rule !== "string")) return false;
        const current = normalizeLiveConfigSnapshot(null, raw, null).pool;
        const cap = capture.agentPool || {};
        const capV2 = isPoolV2(cap);
        if (rawV2 !== capV2) return false;
        if (!sameEffectivePoolEntries(
          rawV2 ? current.entries : current.entries.map(({ key: key2, desc }) => ({ key: key2, desc })),
          capV2 ? cap.entries : (cap.entries || []).map(({ key: key2, desc }) => ({ key: key2, desc }))
        )) return false;
        if (rawV2) {
          if (!samePoolProviders(current.providers, cap.providers)) return false;
          if (Boolean(current.followMain) !== Boolean(cap.followMain)) return false;
          if (String(current.rule ?? "").trim() !== String(cap.rule ?? "").trim()) return false;
        } else if (String(current.defaultModel ?? "").trim() !== String(cap.defaultModel ?? "").trim()) {
          return false;
        }
        if ((cap.timeoutMs || cap.clearTimeout) && (Number(current.timeoutMs) || 0) !== (Number(cap.timeoutMs) || 0)) return false;
        if ((cap.maxSteps || cap.clearMaxSteps) && (Number(current.maxStepsPerTurn) || 0) !== (Number(cap.maxSteps) || 0)) return false;
        return true;
      },
      verify(raw, payload, beforePoolOverride = beforePool) {
        const basePool = beforePoolOverride || beforePool;
        if (!raw || typeof raw !== "object" || Array.isArray(raw) || !Array.isArray(raw.entries) || !raw.revision) return null;
        const expectV2 = isPoolV2(payload) || isPoolV2(basePool);
        if (expectV2) {
          if (!isPoolV2(raw) || !Array.isArray(raw.providers) || typeof raw.followMain !== "boolean" || typeof raw.rule !== "string") {
            return null;
          }
        }
        const actual = normalizeLiveConfigSnapshot(null, raw, null).pool;
        if (payload.clearPool === true) {
          if (actual.entries.length !== 0) return null;
          if (expectV2) {
            if (actual.providers.length !== 0 || actual.followMain !== false || actual.rule !== "") return null;
          } else if (actual.defaultModel !== "") {
            return null;
          }
        } else {
          if (Array.isArray(payload.entries)) {
            const expectedEntries = resolveEffectiveTargetEntries(payload.entries, basePool?.entries, { v2: expectV2 });
            if (!sameEffectivePoolEntries(
              expectV2 ? actual.entries : actual.entries.map(({ key: key2, desc }) => ({ key: key2, desc })),
              expectedEntries
            )) {
              return null;
            }
            if (!expectV2 && actual.defaultModel !== (payload.defaultModel || "")) return null;
          } else {
            const expectedEntries = resolveEffectiveTargetEntries(basePool?.entries, basePool?.entries, { v2: expectV2 });
            if (!sameEffectivePoolEntries(
              expectV2 ? actual.entries : actual.entries.map(({ key: key2, desc }) => ({ key: key2, desc })),
              expectedEntries
            )) {
              return null;
            }
            if (!expectV2 && actual.defaultModel !== (basePool?.defaultModel || "")) return null;
          }
          if (expectV2) {
            const expectedProviders = Array.isArray(payload.providers) ? normalizePoolProviders(payload.providers) : basePool?.providers || [];
            if (!samePoolProviders(actual.providers, expectedProviders)) return null;
            const expectedFollowMain = typeof payload.followMain === "boolean" ? payload.followMain : Boolean(basePool?.followMain);
            if (actual.followMain !== expectedFollowMain) return null;
            const expectedRule = typeof payload.rule === "string" ? payload.rule.trim() : basePool?.rule || "";
            if (actual.rule !== expectedRule) return null;
          }
        }
        if (payload.clearTimeout || payload.timeoutMs) {
          const hasTimeout = raw.timeoutMs != null || raw.timeout_ms != null || raw.timeoutMinutes != null || raw.timeoutSeconds != null;
          if (!hasTimeout || readTimeoutMs(raw) !== (payload.timeoutMs || 0)) return null;
        }
        if ((payload.clearMaxSteps || payload.maxStepsPerTurn) && actual.maxStepsPerTurn !== (payload.maxStepsPerTurn || 0)) return null;
        run.poolSyncRes = raw;
        const timeout = payload.clearTimeout ? "，超时已清除" : payload.timeoutMs ? `，超时 ${formatTimeout(payload.timeoutMs)}` : "";
        const steps = payload.clearMaxSteps ? "，步数上限已清除" : payload.maxStepsPerTurn ? `，步数上限 ${payload.maxStepsPerTurn}` : "";
        if (payload.clearPool === true) {
          return `已清空模型池${timeout}${steps}。`;
        }
        const touchedPool = Array.isArray(payload.entries) || Array.isArray(payload.providers) || typeof payload.followMain === "boolean" || typeof payload.rule === "string";
        if (!touchedPool) {
          const parts = [];
          if (payload.clearTimeout) parts.push("超时已清除");
          else if (payload.timeoutMs) parts.push(`超时 ${formatTimeout(payload.timeoutMs)}`);
          if (payload.clearMaxSteps) parts.push("步数上限已清除");
          else if (payload.maxStepsPerTurn) parts.push(`步数上限 ${payload.maxStepsPerTurn}`);
          return `已核对${parts.join("，") || "运行上限"}（模型池未改动）。`;
        }
        if (expectV2) {
          const extras = [];
          if (actual.providers.length > 0) extras.push(`${actual.providers.length} 个提供商`);
          if (actual.followMain) extras.push("跟随主模型");
          if (actual.rule) extras.push("含调度规则");
          const extraText = extras.length ? `（${extras.join("、")}）` : "";
          return `已核对 ${actual.entries.length} 个模型${extraText}${timeout}${steps}。`;
        }
        return `已核对 ${actual.entries.length} 个模型${timeout}${steps}。`;
      }
    };
  }
  const revision = preview.rulesRevision;
  return {
    read: "agents.rules.get",
    write: "agents.rules.set",
    check(raw, { preserveCapture = false } = {}) {
      if (!revision || raw?.revision !== revision) throw conflict("权限规则在预览后被修改，或缺少可核对的版本。");
      if (!run.isRollback && !preserveCapture) {
        if (!Array.isArray(raw.rules) || typeof raw.dangerousCommandGuard !== "boolean") throw conflict("权限规则读回不完整，无法核对预览基线。");
        const current = normalizeLiveConfigSnapshot(null, null, raw).rules;
        Object.assign(capture, { applyRules: true, dangerousCommandGuard: current.dangerousCommandGuard, rules: current.rules });
      }
      return buildAgentRulesSetPayload(profile, revision);
    },
    matchesCapture(raw) {
      if (!capture.applyRules || !raw || typeof raw !== "object" || !Array.isArray(raw.rules) || typeof raw.dangerousCommandGuard !== "boolean") return false;
      if (raw.dangerousCommandGuard !== capture.dangerousCommandGuard) return false;
      const actual = normalizeLiveConfigSnapshot(null, null, raw).rules.rules.map(serializeRuleForApi);
      const expected = (Array.isArray(capture.rules) ? capture.rules : []).map(serializeRuleForApi);
      return canonicalJSON(actual) === canonicalJSON(expected);
    },
    verify(raw, payload) {
      if (!Array.isArray(raw?.rules) || !raw.revision || raw.dangerousCommandGuard !== payload.dangerousCommandGuard) return null;
      const actual = normalizeLiveConfigSnapshot(null, null, raw).rules.rules.map(serializeRuleForApi);
      if (canonicalJSON(actual) !== canonicalJSON(payload.rules)) return null;
      run.rulesSyncRes = raw;
      return `已核对 ${payload.rules.length} 条规则，危险命令防护${payload.dangerousCommandGuard ? "已开启" : "已关闭"}。`;
    }
  };
}
async function runApplySteps({ request, alive, progress, run, profile, preview, capture }) {
  for (const [index, step] of run.steps.entries()) {
    if (!alive()) return;
    if (step.status === "ok") continue;
    Object.assign(step, { status: "running", conflict: false, readbackWarning: false, detail: "正在检查预览时的配置版本…" });
    progress();
    const domain = domainFor(step.key, profile, preview, capture, run);
    let wrote = Boolean(step.writeAttempted);
    try {
      const before = await request(domain.read);
      if (!alive()) return;
      if (step.writeAttempted && step.pendingPayload) {
        if (step.savedRevision && before?.revision && before.revision !== step.savedRevision) {
          throw conflict("写入后配置又被修改，无法确认此前结果。");
        }
        const verified = domain.verify(before, step.pendingPayload, step.pendingBeforePool);
        if (verified) {
          step.status = "ok";
          step.detail = verified;
          delete step.pendingPayload;
          delete step.pendingBeforePool;
          delete step.savedOk;
          delete step.savedRevision;
          progress();
          continue;
        }
        if (step.savedOk) {
          step.status = "failed";
          step.detail = "写入已返回，但读回未能确认生效。";
          progress();
          continue;
        }
        if (!run.isRollback && !domain.matchesCapture(before)) {
          throw conflict("上次写入结果未知，且当前配置已不同于首次套用前快照。");
        }
      }
      const payload = domain.check(before, { preserveCapture: Boolean(step.writeAttempted) });
      step.detail = "正在写入…";
      progress();
      wrote = true;
      step.writeAttempted = true;
      step.savedOk = false;
      step.savedRevision = "";
      step.pendingPayload = payload;
      step.pendingBeforePool = domain.getBeforePool?.() ?? null;
      const saved = await request(domain.write, payload);
      if (!alive()) return;
      step.savedOk = true;
      step.savedRevision = typeof saved?.revision === "string" ? saved.revision : "";
      step.detail = "正在读回核对…";
      progress();
      const actual = await request(domain.read);
      if (!alive()) return;
      if (saved?.revision && actual?.revision && actual.revision !== saved.revision) throw conflict("写入后配置又被修改，无法确认此前结果。");
      const detail = saved?.readbackMatched === false ? null : domain.verify(actual, payload);
      step.status = detail ? "ok" : "failed";
      step.detail = detail ?? "写入已返回，但读回未能确认生效。";
      if (detail) {
        delete step.pendingPayload;
        delete step.pendingBeforePool;
        delete step.savedOk;
        delete step.savedRevision;
      }
    } catch (error) {
      if (!alive()) return;
      step.conflict = isConflictError(error);
      step.status = step.conflict ? "conflict" : "error";
      step.detail = `${step.conflict ? "版本冲突" : wrote ? "写入结果待核对" : "未写入"}：${errorText(error)}`;
    }
    if (step.conflict) {
      for (const later of run.steps.slice(index + 1)) {
        if (later.status === "pending") Object.assign(later, { status: "skipped", detail: "前一项发生冲突，未写入。" });
      }
      progress();
      return;
    }
    progress();
  }
}

// plugins/profiles-src/src/state/editor.js
function cloneProfileToDraft(profile) {
  const norm = normalizeProfile(profile);
  const isV2 = isPoolV2(norm.agentPool);
  const isClearPool = isV2 && norm.agentPool.clearPool === true;
  const hasExplicitEntries = !isClearPool && Array.isArray(norm.agentPool.entries);
  const entriesMode = !hasExplicitEntries ? "keep" : norm.agentPool.entries.length === 0 ? "clear" : "replace";
  const mappedEntries = hasExplicitEntries ? norm.agentPool.entries.map((e) => ({
    rowId: nextId("pool"),
    key: e.key,
    desc: e.desc,
    ...isV2 && typeof e.effort === "string" ? { effort: e.effort } : {}
  })) : [];
  return {
    id: norm.id,
    name: norm.name,
    note: norm.note,
    directory: norm.directory,
    matchMode: norm.matchMode,
    applyDefaultModel: norm.applyDefaultModel,
    defaultModel: norm.defaultModel,
    applyAgentPool: norm.applyAgentPool,
    agentPool: {
      ...isV2 ? { poolVersion: 2, entriesMode } : {},
      ...isV2 || hasExplicitEntries ? { entries: mappedEntries } : {},
      ...isV2 ? {
        ...Array.isArray(norm.agentPool.providers) ? { providers: [...norm.agentPool.providers] } : {},
        ...typeof norm.agentPool.followMain === "boolean" ? { followMain: norm.agentPool.followMain } : {},
        ...typeof norm.agentPool.rule === "string" ? { rule: norm.agentPool.rule } : {},
        ...isClearPool ? { clearPool: true } : {}
      } : {
        defaultModel: norm.agentPool.defaultModel
      },
      // M2：初始展示文本按精确毫秒换算（90000 → "90"，90500 → "90.5"），
      // 仅含 timeoutMs 的预设打开编辑器时输入框不再为空。
      timeoutText: timeoutSecondsText(readTimeoutMs(norm.agentPool)),
      clearTimeout: norm.agentPool.clearTimeout === true,
      timeoutTextAtOpen: timeoutSecondsText(readTimeoutMs(norm.agentPool)),
      maxStepsText: norm.agentPool.maxSteps ? String(norm.agentPool.maxSteps) : ""
    },
    applyRules: norm.applyRules,
    dangerousCommandGuard: norm.dangerousCommandGuard,
    rules: norm.rules.map((r) => ({
      rowId: nextId("rule"),
      decision: r.decision,
      scope: r.scope,
      pattern: r.pattern,
      reason: r.reason || "",
      rest: r.rest ? { ...r.rest } : {}
    })),
    createdAt: norm.createdAt
  };
}
function draftToProfile(draft) {
  const rawPool = draft.agentPool || {};
  const isV2 = isPoolV2(rawPool) || Array.isArray(rawPool.providers) || typeof rawPool.providersText === "string" || typeof rawPool.followMain === "boolean" || typeof rawPool.follow_main === "boolean" || typeof rawPool.rule === "string" || typeof rawPool.clearPool === "boolean" || Array.isArray(rawPool.entries) && rawPool.entries.some((e) => typeof e?.effort === "string");
  const clearPool = isV2 && rawPool.clearPool === true;
  const hasFollowMain = typeof rawPool.followMain === "boolean" || typeof rawPool.follow_main === "boolean";
  const followMainVal = typeof rawPool.followMain === "boolean" ? rawPool.followMain : rawPool.follow_main;
  const timeoutRaw = String(rawPool.timeoutText ?? "").trim();
  const stepsRaw = String(rawPool.maxStepsText ?? "").trim();
  const timeout = parseTimeout(timeoutRaw);
  const clearTimeout2 = !timeoutRaw && (rawPool.clearTimeout || Boolean(rawPool.timeoutTextAtOpen));
  const stepsParsed = stepsRaw === "" ? null : Number(stepsRaw);
  const hasExplicitV2Entries = isV2 && !clearPool && (rawPool.entriesMode === "replace" || rawPool.entriesMode === "clear" || rawPool.entriesMode !== "keep" && Array.isArray(rawPool.entries));
  const hasExplicitV1Entries = !isV2 && Array.isArray(rawPool.entries);
  const mapEntries = (list) => (list || []).map((e) => {
    const item = {
      key: String(e?.key ?? "").trim(),
      desc: String(e?.desc ?? "").trim()
    };
    if (isV2 && typeof e?.effort === "string") {
      item.effort = e.effort.trim();
    }
    return item;
  });
  const entries = clearPool ? void 0 : isV2 ? rawPool.entriesMode === "clear" ? [] : hasExplicitV2Entries ? mapEntries(rawPool.entries) : void 0 : hasExplicitV1Entries ? mapEntries(rawPool.entries) : void 0;
  const entriesError = isV2 && !clearPool && rawPool.entriesMode === "replace" && (!entries || entries.length === 0) ? "已选替换候选，请至少添加一项，或改选保持当前或清空现有候选。" : null;
  const hasProviders = Array.isArray(rawPool.providers) || typeof rawPool.providersText === "string";
  const providers = clearPool ? void 0 : Array.isArray(rawPool.providers) ? normalizePoolProviders(rawPool.providers) : typeof rawPool.providersText === "string" ? normalizePoolProviders(rawPool.providersText.split(/[\n,]/)) : void 0;
  const hasRule = typeof rawPool.rule === "string";
  const rules = (draft.rules || []).map((r) => ({
    decision: r.decision,
    scope: r.scope,
    pattern: String(r.pattern ?? "").trim(),
    reason: String(r.reason ?? "").trim(),
    ...r.rest && Object.keys(r.rest).length > 0 ? { rest: { ...r.rest } } : {}
  }));
  return {
    id: draft.id || nextId("profile"),
    name: String(draft.name ?? "").trim(),
    note: String(draft.note ?? "").trim(),
    directory: String(draft.directory ?? "").trim(),
    matchMode: draft.matchMode === "exact" ? "exact" : "prefix",
    applyDefaultModel: Boolean(draft.applyDefaultModel),
    defaultModel: String(draft.defaultModel ?? "").trim(),
    applyAgentPool: Boolean(draft.applyAgentPool),
    agentPool: isV2 ? {
      poolVersion: 2,
      ...clearPool ? { clearPool: true } : {
        ...entries !== void 0 ? { entries } : {},
        ...entriesError ? { entriesError } : {},
        ...hasProviders ? { providers } : {},
        ...hasFollowMain ? { followMain: followMainVal } : {},
        ...hasRule ? { rule: rawPool.rule.trim() } : {}
      },
      timeoutMs: timeout.value,
      clearTimeout: clearTimeout2,
      timeoutError: timeout.error,
      maxSteps: stepsRaw === "" ? null : stepsParsed
    } : {
      ...entries !== void 0 ? { entries } : {},
      defaultModel: entries !== void 0 ? resolveEffectiveDefaultModel(entries, rawPool.defaultModel) : String(rawPool.defaultModel ?? "").trim(),
      timeoutMs: timeout.value,
      clearTimeout: clearTimeout2,
      timeoutError: timeout.error,
      maxSteps: stepsRaw === "" ? null : stepsParsed
    },
    applyRules: Boolean(draft.applyRules),
    dangerousCommandGuard: Boolean(draft.dangerousCommandGuard),
    rules,
    createdAt: draft.createdAt || Date.now(),
    updatedAt: Date.now()
  };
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
function surfaceClasses(mapping, value) {
  const classes = String(value);
  const names = classes.split(/\s+/);
  const shared = names.map((name) => Object.hasOwn(mapping, name) ? mapping[name] : "").filter(Boolean);
  if (shared.some((name) => name.startsWith("ekdp-p-btn "))) {
    if (names.some((name) => /(?:^|--|is-)primary$/.test(name))) shared.push("ekdp-p-btn-primary");
    else if (names.some((name) => /(?:^|--|is-)danger$/.test(name))) shared.push("ekdp-p-btn-danger");
    else if (names.some((name) => /(?:^|--|is-)(?:ghost|quiet)$/.test(name))) shared.push("ekdp-p-btn-ghost");
  }
  return shared.length ? classes + " " + shared.join(" ") : classes;
}
function drawIcon(doc, paths, size, stroke = "1.9") {
  const create = (tag) => typeof doc.createElementNS === "function" ? doc.createElementNS("http://www.w3.org/2000/svg", tag) : doc.createElement(tag);
  const svg = create("svg");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", stroke);
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  for (const d of paths) {
    const path = create("path");
    path.setAttribute("d", d);
    if (typeof svg.append === "function") svg.append(path);
    else svg.appendChild(path);
  }
  return svg;
}

// plugins/profiles-src/src/ui/common.js
var LAYERS_ICON_PATH = "M12 3 2 8l10 5 10-5-10-5ZM2 13l10 5 10-5M2 18l10 5 10-5";
var ICONS = Object.freeze({
  layers: [
    "M12 3 2 8l10 5 10-5-10-5Z",
    "M2 13l10 5 10-5",
    "M2 18l10 5 10-5"
  ],
  refresh: [
    "M20 11a8 8 0 0 0-14.5-4.6L4 8",
    "M4 4v4h4",
    "M4 13a8 8 0 0 0 14.5 4.6L20 16",
    "M20 20v-4h-4"
  ],
  plus: ["M12 5v14", "M5 12h14"],
  camera: [
    "M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z",
    "M12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z"
  ],
  folder: [
    "M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z"
  ],
  check: ["M20 6 9 17l-5-5"],
  close: ["M18 6 6 18", "M6 6l12 12"],
  alert: [
    "M10.3 3.9 2.2 18a2 2 0 0 0 1.7 3h16.2a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z",
    "M12 9v4",
    "M12 17h.01"
  ],
  back: ["M15 18l-6-6 6-6"],
  up: ["M18 15l-6-6-6 6"],
  down: ["M6 9l6 6 6-6"],
  trash: [
    "M3 6h18",
    "M8 6V4h8v2",
    "M6 6l1 14h10l1-14"
  ],
  copy: [
    "M9 9h11v11H9z",
    "M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"
  ],
  diff: [
    "M12 3v18",
    "M5 8h4",
    "M7 6v4",
    "M15 16h4"
  ]
});
var DECISIONS = Object.freeze([
  { value: "allow", label: "允许" },
  { value: "ask", label: "询问" },
  { value: "deny", label: "拒绝" }
]);
var DECISION_LABELS = Object.freeze({
  allow: "允许",
  ask: "询问",
  deny: "拒绝"
});
var SCOPES = Object.freeze([
  { value: "user", label: "用户级" },
  { value: "project", label: "项目级" }
]);
var SCOPE_LABELS = Object.freeze({
  user: "用户级",
  project: "项目级"
});
function displayBasename(rawPath) {
  const trimmed = String(rawPath ?? "").trim().replace(/[\\/]+$/, "");
  if (!trimmed) return "";
  const parts = trimmed.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] || trimmed;
}
function truncateText(text, maxLen = 120) {
  const clean = String(text ?? "").replace(/\s+/g, " ").trim();
  if (!clean) return "";
  return clean.length > maxLen ? `${clean.slice(0, maxLen - 1)}…` : clean;
}
function formatDateTime(ts) {
  const num = Number(ts);
  if (!Number.isFinite(num) || num <= 0) return "--";
  const d = new Date(num);
  const pad = (v) => String(v).padStart(2, "0");
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}
var SHARED_CLASSES = {
  "pf-title": "ekdp-p-title",
  "pf-btn": "ekdp-p-btn ekdp-p-btn-sm",
  "pf-icon-btn": "ekdp-kit-icon-btn",
  "pf-card": "ekdp-p-card",
  "pf-mono": "ekdp-p-mono",
  "pf-empty": "ekdp-p-empty",
  "pf-input": "ekdp-p-input",
  "pf-select": "ekdp-p-select",
  "pf-textarea": "ekdp-p-textarea",
  "pf-f-btn": "ekdp-p-btn ekdp-p-btn-sm"
};
var surfaceClasses2 = (value) => surfaceClasses(SHARED_CLASSES, value);
function el(doc, tag, attrs = {}, children = []) {
  const node = doc.createElement(tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value === void 0 || value === null || value === false) continue;
    if (key === "class") {
      node.className = surfaceClasses2(value);
    } else if (key === "text") {
      node.textContent = String(value);
    } else if (key === "disabled") {
      node.disabled = Boolean(value);
    } else if (key === "checked") {
      node.checked = Boolean(value);
    } else if (key === "value") {
      node.value = String(value);
    } else if (key === "open") {
      node.open = Boolean(value);
    } else if (key.startsWith("on") && typeof value === "function") {
      node.addEventListener(key.slice(2).toLowerCase(), value);
    } else {
      node.setAttribute(key, value === true ? "" : String(value));
    }
  }
  const list = Array.isArray(children) ? children : [children];
  for (const child of list) {
    if (child === null || child === void 0 || child === false) continue;
    if (typeof child === "string" || typeof child === "number") {
      node.append(doc.createTextNode(String(child)));
    } else {
      node.append(child);
    }
  }
  return node;
}
function createSvg(doc, paths, size = 15) {
  const svg = drawIcon(doc, paths, size, "1.75");
  svg.setAttribute("focusable", "false");
  return svg;
}
function createSwitchButton(doc, kit, options) {
  if (kit?.createSwitch) {
    const control = kit.createSwitch(options);
    control.dataset.pfKitSwitch = "true";
    return control;
  }
  const { checked, label, description, disabled = false, onChange } = options;
  const wrap = el(doc, "div", { class: "pf-switch-row" });
  const copy = el(doc, "div", { class: "pf-switch-copy" }, [
    el(doc, "span", { class: "pf-switch-label", text: label }),
    description ? el(doc, "span", { class: "pf-switch-desc", text: description }) : null
  ]);
  const btn = el(doc, "button", {
    type: "button",
    role: "switch",
    class: `pf-switch${checked ? " is-on" : ""}`,
    "aria-checked": checked ? "true" : "false",
    "aria-label": label,
    disabled,
    onClick: () => {
      if (disabled) return;
      onChange?.(!checked);
    }
  }, [el(doc, "span", { class: "pf-switch-thumb" })]);
  wrap.append(copy, btn);
  return wrap;
}

// plugins/profiles-src/src/styles/banner.css
var banner_default = '.ekdp-profiles-banner { all: initial; position: fixed; bottom: 72px; right: 16px; z-index: var(--ekdp-z-banner, 9100); max-width: min(390px, calc(100vw - 32px)); pointer-events: none; color-scheme: light; font: 12.5px/1.45 var(--ekdp-font-ui); color: var(--ekdp-text); }\n.ekdp-profiles-banner:is([data-ekdp-scheme="dark"], [data-color-scheme="dark"]) { color-scheme: dark; }\n:where(.ekdp-profiles-banner) * { box-sizing: border-box; }\n:where(.ekdp-profiles-banner) .pf-float-card { pointer-events: auto; display: flex; flex-direction: column; gap: 7px; padding: 10px 12px; border-radius: 8px; border: 1px solid color-mix(in srgb, var(--ekdp-accent) 40%, var(--ekdp-border)); border-color: color-mix(in srgb, var(--ekdp-accent) 42%, var(--ekdp-line)); background: var(--ekdp-bg); color: var(--ekdp-text); box-shadow: 0 6px 20px rgba(0, 0, 0, 0.16); -webkit-app-region: no-drag; }\n:where(.ekdp-profiles-banner) .pf-float-top { display: flex; align-items: center; justify-content: space-between; gap: 8px; }\n:where(.ekdp-profiles-banner) .pf-float-head { display: flex; align-items: center; gap: 6px; min-width: 0; font-weight: 600; font-size: 12.5px; }\n:where(.ekdp-profiles-banner) .pf-float-icon { display: inline-flex; color: var(--ekdp-accent); flex-shrink: 0; }\n:where(.ekdp-profiles-banner) .pf-float-title { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }\n:where(.ekdp-profiles-banner) .pf-float-sub { margin: 0; font-size: 11.5px; color: var(--ekdp-text-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }\n:where(.ekdp-profiles-banner) .pf-float-chips { display: flex; align-items: center; gap: 5px; flex-wrap: wrap; }\n:where(.ekdp-profiles-banner) .pf-float-chip { padding: 1px 6px; border-radius: var(--ekdp-radius-sm); background: var(--ekdp-bg-secondary); color: var(--ekdp-text); font-size: 11px; }\n:where(.ekdp-profiles-banner) .pf-float-actions { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; padding-top: 1px; }\n:where(.ekdp-profiles-banner) button { -webkit-app-region: no-drag; font-family: inherit; cursor: pointer; }\n:where(.ekdp-profiles-banner) button:focus-visible { outline: 2px solid var(--ekdp-accent); outline-offset: 1px; }\n:where(.ekdp-profiles-banner) .pf-f-btn { display: inline-flex; align-items: center; justify-content: center; height: 25px; padding: 0 9px; white-space: nowrap; }\n:where(.ekdp-profiles-banner) .pf-f-btn.is-primary { border-color: var(--ekdp-accent); }\n:where(.ekdp-profiles-banner) .pf-f-btn.is-primary:hover:not(:disabled) { filter: brightness(0.95); }\n:where(.ekdp-profiles-banner) .pf-f-btn.is-ghost { border-color: transparent; padding: 0 7px; }\n:where(.ekdp-profiles-banner) .pf-f-close { display: inline-flex; align-items: center; justify-content: center; width: 22px; height: 22px; border: 0; border-radius: var(--ekdp-radius-sm); background: transparent; color: var(--ekdp-text-muted); flex-shrink: 0; }\n:where(.ekdp-profiles-banner) .pf-f-close:hover { background: var(--ekdp-hover); color: var(--ekdp-text); }\n';

// plugins/profiles-src/src/ui/banner.js
function mountProfileBanner(ctx, container, { alive, showProfile, ignorePrompt, dismiss }) {
  const doc = container.ownerDocument || document;
  container.style.pointerEvents = "none";
  const host = doc.createElement("div");
  host.setAttribute("data-ekdp-profiles-banner", "true");
  host.classList.add("ekdp-profiles-banner");
  const style = doc.createElement("style");
  style.textContent = banner_default;
  const card = doc.createElement("div");
  card.className = "pf-float-card";
  card.setAttribute("role", "status");
  card.setAttribute("aria-live", "polite");
  host.append(style, card);
  container.append(host);
  const stopTheme = observeTheme(ctx, host);
  const render = (data) => {
    if (!alive() || !data) return;
    const { profile, matchType, diff: currentDiff, cwd, sessionId } = data;
    const dirName = displayBasename(cwd) || cwd;
    const modeHint = matchType === "exact" ? "精确匹配目录" : "目录及子目录匹配";
    const topRow = el(doc, "div", { class: "pf-float-top" }, [
      el(doc, "div", { class: "pf-float-head" }, [
        el(doc, "span", { class: "pf-float-icon" }, [createSvg(doc, ICONS.layers, 14)]),
        el(doc, "span", {
          class: "pf-float-title",
          text: `检测到项目配置方案《${profile.name}》`,
          title: `检测到项目配置方案《${profile.name}》`
        })
      ]),
      el(doc, "button", {
        type: "button",
        class: "pf-f-close",
        "aria-label": "忽略本次方案提示",
        title: "本次忽略",
        onClick: () => {
          ignorePrompt(profile.id, sessionId, cwd);
          dismiss();
        }
      }, [createSvg(doc, ICONS.close, 13)])
    ]);
    const sub = el(doc, "p", {
      class: "pf-float-sub",
      text: `${dirName} · ${modeHint} · ${currentDiff.changedCount} 项配置存在差异`,
      title: cwd
    });
    const chips = el(doc, "div", { class: "pf-float-chips" }, currentDiff.changedLabels.map(
      (label) => el(doc, "span", { class: "pf-float-chip", text: label })
    ));
    const actions = el(doc, "div", { class: "pf-float-actions" }, [
      el(doc, "button", {
        type: "button",
        class: "pf-f-btn is-primary",
        text: "一键套用",
        onClick: () => {
          showProfile(profile.id, "apply");
        }
      }),
      el(doc, "button", {
        type: "button",
        class: "pf-f-btn",
        text: "查看差异",
        onClick: () => {
          showProfile(profile.id, "diff");
        }
      }),
      el(doc, "button", {
        type: "button",
        class: "pf-f-btn is-ghost",
        text: "本次忽略",
        onClick: () => {
          ignorePrompt(profile.id, sessionId, cwd);
          dismiss();
        }
      })
    ]);
    card.replaceChildren(topRow, sub, chips, actions);
  };
  return { render, dispose() {
    stopTheme();
    host.remove();
  } };
}

// plugins/profiles-src/src/ui/preview.js
function createPreview({
  state,
  renderListView,
  formatModelLabel,
  notifyUI,
  evaluateWorkspace,
  executeProfileApply,
  retryWithLatestBaseline,
  openEditEditor
}) {
  function sameOrderedStrings(a, b) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i += 1) {
      if (a[i] !== b[i]) return false;
    }
    return true;
  }
  function entryDesc(entry) {
    if (!entry || typeof entry !== "object") return "";
    if (typeof entry.desc === "string") return entry.desc;
    if (typeof entry.description === "string") return entry.description;
    return "";
  }
  function entryEffort(entry) {
    return typeof entry?.effort === "string" && entry.effort !== "" ? entry.effort : "";
  }
  function formatProviderList(list) {
    if (!Array.isArray(list)) return "未提供";
    return list.length === 0 ? "空" : list.join(", ");
  }
  function formatFollowMain(val) {
    if (val === true) return "开启";
    if (val === false) return "关闭";
    return "未提供";
  }
  function buildV2PoolDiffModel(agentPool, profilePool, currentPool) {
    const rawCurrentEntries = Array.isArray(agentPool.currentEntries) ? agentPool.currentEntries : Array.isArray(currentPool.entries) ? currentPool.entries : [];
    const rawProfileEntries = Array.isArray(profilePool.entries) ? profilePool.entries : null;
    const isClearPool = profilePool.clearPool === true || agentPool.clearPool === true;
    const isProfileV2 = profilePool.poolVersion === 2 || agentPool.profilePoolVersion === 2;
    const entriesSpecified = !isClearPool && (typeof agentPool.entriesSpecified === "boolean" ? agentPool.entriesSpecified : rawProfileEntries !== null);
    const rawTargetEntries = Array.isArray(agentPool.targetEntries) ? agentPool.targetEntries : isClearPool ? [] : entriesSpecified ? rawProfileEntries : rawCurrentEntries;
    const currentEntries = rawCurrentEntries.filter((e) => e && typeof e.key === "string" && e.key.trim());
    const targetEntries = rawTargetEntries.filter((e) => e && typeof e.key === "string" && e.key.trim());
    const profileEntryMap = /* @__PURE__ */ new Map();
    if (entriesSpecified && rawProfileEntries) {
      for (const item of rawProfileEntries) {
        if (item && typeof item.key === "string" && item.key.trim()) {
          profileEntryMap.set(item.key.trim(), item);
        }
      }
    }
    const currentMap = /* @__PURE__ */ new Map();
    currentEntries.forEach((e, idx) => currentMap.set(e.key.trim(), { entry: e, idx }));
    const targetKeys = /* @__PURE__ */ new Set();
    const entryDiffs = [];
    let entriesChanged = Boolean(agentPool.entriesChanged);
    if (isClearPool || entriesSpecified) {
      targetEntries.forEach((target, idx) => {
        const key = target.key.trim();
        targetKeys.add(key);
        const curInfo = currentMap.get(key);
        const cur = curInfo?.entry || null;
        const intentEntry = profileEntryMap.get(key);
        const hasIntentEntry = rawProfileEntries !== null && Boolean(intentEntry);
        const curDesc = cur ? entryDesc(cur).trim() : "";
        const tgtDesc = entryDesc(target).trim();
        const curEffort = cur ? entryEffort(cur) : "";
        const effortSource = hasIntentEntry ? intentEntry : rawProfileEntries === null ? null : target;
        const effortProvided = Boolean(effortSource) && typeof effortSource.effort === "string";
        const effortVal = effortProvided ? effortSource.effort.trim() : "";
        const effortClear = effortProvided && effortVal === "";
        const tgtEffort = effortProvided ? effortVal : curEffort;
        const added = !cur;
        const moved = Boolean(curInfo) && curInfo.idx !== idx;
        const descChanged = Boolean(cur) && curDesc !== tgtDesc;
        const effortChanged = effortClear ? Boolean(curEffort) : effortProvided && curEffort !== tgtEffort;
        const changed = added || moved || descChanged || effortChanged;
        if (changed) entriesChanged = true;
        entryDiffs.push({
          kind: added ? "added" : changed ? "changed" : "same",
          key,
          index: idx + 1,
          prevIndex: curInfo ? curInfo.idx + 1 : null,
          moved,
          curDesc,
          tgtDesc,
          descChanged,
          curEffort,
          tgtEffort,
          effortProvided,
          effortClear,
          effortChanged
        });
      });
      currentEntries.forEach((cur, idx) => {
        const key = cur.key.trim();
        if (targetKeys.has(key)) return;
        entriesChanged = true;
        entryDiffs.push({
          kind: "removed",
          key,
          index: null,
          prevIndex: idx + 1,
          moved: false,
          curDesc: entryDesc(cur).trim(),
          tgtDesc: "",
          descChanged: false,
          curEffort: entryEffort(cur),
          tgtEffort: "",
          effortProvided: false,
          effortClear: false,
          effortChanged: false
        });
      });
    }
    const followSpecified = !isClearPool && (typeof agentPool.followMainSpecified === "boolean" ? agentPool.followMainSpecified : isProfileV2 && typeof profilePool.followMain === "boolean");
    const curFollow = typeof agentPool.currentFollowMain === "boolean" ? agentPool.currentFollowMain : typeof currentPool.followMain === "boolean" ? currentPool.followMain : void 0;
    const tgtFollow = followSpecified ? typeof agentPool.targetFollowMain === "boolean" ? agentPool.targetFollowMain : profilePool.followMain : void 0;
    const followChanged = isClearPool ? curFollow === true : followSpecified && typeof tgtFollow === "boolean" && curFollow !== tgtFollow;
    const providersSpecified = !isClearPool && (typeof agentPool.providersSpecified === "boolean" ? agentPool.providersSpecified : isProfileV2 && Array.isArray(profilePool.providers));
    const curProviders = Array.isArray(agentPool.currentProviders) ? agentPool.currentProviders : Array.isArray(currentPool.providers) ? currentPool.providers : void 0;
    const tgtProviders = providersSpecified ? Array.isArray(agentPool.targetProviders) ? agentPool.targetProviders : profilePool.providers : void 0;
    const providersChanged = isClearPool ? Boolean(curProviders && curProviders.length > 0) : providersSpecified && Array.isArray(tgtProviders) && !sameOrderedStrings(curProviders ?? [], tgtProviders);
    const ruleSpecified = !isClearPool && (typeof agentPool.ruleSpecified === "boolean" ? agentPool.ruleSpecified : isProfileV2 && typeof profilePool.rule === "string");
    const curRule = typeof agentPool.currentRule === "string" ? agentPool.currentRule : typeof currentPool.rule === "string" ? currentPool.rule : void 0;
    const tgtRule = ruleSpecified ? typeof agentPool.targetRule === "string" ? agentPool.targetRule : profilePool.rule : void 0;
    const ruleChanged = isClearPool ? Boolean(curRule) : ruleSpecified && typeof tgtRule === "string" && (curRule ?? "") !== tgtRule;
    const curTimeoutMs = Number(agentPool.currentTimeoutMs ?? currentPool.timeoutMs) || 0;
    const clearTimeout2 = profilePool.clearTimeout === true || agentPool.clearTimeout === true;
    const tgtTimeoutMs = clearTimeout2 ? 0 : agentPool.targetTimeoutMs ?? curTimeoutMs;
    const timeoutChanged = Boolean(agentPool.timeoutChanged) || (clearTimeout2 ? curTimeoutMs > 0 : tgtTimeoutMs !== curTimeoutMs);
    const curMaxSteps = Number(agentPool.currentMaxSteps ?? currentPool.maxStepsPerTurn ?? currentPool.maxSteps) || 0;
    const clearMaxSteps = profilePool.clearMaxSteps === true || agentPool.clearMaxSteps === true;
    const tgtMaxSteps = clearMaxSteps ? 0 : agentPool.targetMaxSteps ?? null;
    const stepsChanged = Boolean(agentPool.stepsChanged) || (clearMaxSteps ? curMaxSteps > 0 : tgtMaxSteps !== null && curMaxSteps !== tgtMaxSteps);
    const clearPoolChangesAnything = isClearPool && (currentEntries.length > 0 || curFollow === true || Boolean(curProviders && curProviders.length > 0) || Boolean(curRule));
    const anyChanged = clearPoolChangesAnything || entriesChanged || followChanged || providersChanged || ruleChanged || timeoutChanged || stepsChanged;
    return {
      isProfileV2,
      isClearPool,
      entriesSpecified,
      currentEntries,
      targetEntries,
      entryDiffs,
      entriesChanged,
      curFollow,
      tgtFollow,
      followChanged,
      curProviders,
      tgtProviders,
      providersChanged,
      curRule,
      tgtRule,
      ruleChanged,
      curTimeoutMs,
      tgtTimeoutMs,
      clearTimeout: clearTimeout2,
      timeoutChanged,
      curMaxSteps,
      tgtMaxSteps,
      clearMaxSteps,
      stepsChanged,
      anyChanged
    };
  }
  function renderV2PoolContents(doc, row, hint, v2) {
    const nodes = [];
    if (v2.isClearPool) {
      nodes.push(row("清空范围", "清空整个模型池，含候选列表与全局设置"));
    } else if (!v2.entriesSpecified) {
      nodes.push(row("候选模型", v2.currentEntries.length > 0 ? `保持当前，共 ${v2.currentEntries.length} 个` : "保持当前，目前为空"));
    } else if (v2.targetEntries.length === 0) {
      nodes.push(row("候选模型", v2.currentEntries.length > 0 ? `将清空 ${v2.currentEntries.length} 个候选，不影响全局设置` : "清空候选列表，当前已为空"));
    } else if (v2.targetEntries.length === 1) {
      nodes.push(hint("只设一个候选时会自动选用该模型"));
    }
    if (v2.entryDiffs.length > 0) {
      const list = el(doc, "div", { class: "pf-diff-list" });
      for (const item of v2.entryDiffs) {
        const tone = item.kind === "added" ? "is-ok" : item.kind === "removed" ? "is-danger" : item.kind === "changed" ? "is-warn" : "";
        const pillText = item.kind === "added" ? "将新增" : item.kind === "removed" ? "将移除" : item.kind === "changed" ? "将修改" : "已一致";
        const posText = item.kind === "removed" ? `原 #${item.prevIndex}` : item.moved ? `#${item.prevIndex} → #${item.index}` : `#${item.index}`;
        const card = el(doc, "div", { class: `pf-diff-entry${item.kind !== "same" ? ` is-${item.kind}` : ""}` }, [
          el(doc, "div", { class: "pf-diff-entry-head" }, [
            el(doc, "span", { class: "pf-diff-entry-key", text: `${posText} ${item.key}` }),
            el(doc, "span", { class: `pf-pill ${tone}`, text: pillText })
          ])
        ]);
        if (item.kind === "removed") {
          const meta = [];
          if (item.curDesc) meta.push(`用途：${item.curDesc}`);
          if (item.curEffort) meta.push(`思考档：${item.curEffort}`);
          if (meta.length > 0) card.append(el(doc, "span", { class: "pf-diff-meta", text: meta.join(" · ") }));
        } else if (item.kind === "added") {
          card.append(el(doc, "span", { class: "pf-diff-meta", text: `用途：${item.tgtDesc || "未填"}` }));
          const effortText = !item.effortProvided ? "未设置" : item.effortClear ? "清除档位" : item.tgtEffort;
          card.append(el(doc, "span", { class: "pf-diff-meta", text: `思考档：${effortText}` }));
        } else {
          if (item.descChanged) {
            card.append(el(doc, "span", { class: "pf-diff-meta", text: `用途：${item.curDesc || "未填"} → ${item.tgtDesc || "未填"}` }));
          } else if (item.tgtDesc) {
            card.append(el(doc, "span", { class: "pf-diff-meta", text: `用途：${item.tgtDesc}（未变）` }));
          }
          let effortText;
          if (!item.effortProvided) {
            effortText = item.curEffort ? `沿用当前（${item.curEffort}）` : "沿用当前（未设置）";
          } else if (item.effortClear) {
            effortText = item.curEffort ? `清除（当前：${item.curEffort}）` : "清除（当前未设置）";
          } else if (item.effortChanged) {
            effortText = `${item.curEffort || "未设置"} → ${item.tgtEffort}`;
          } else {
            effortText = `${item.tgtEffort}（未变）`;
          }
          card.append(el(doc, "span", { class: "pf-diff-meta", text: `思考档：${effortText}` }));
        }
        list.append(card);
      }
      nodes.push(list);
    }
    const followText = v2.isClearPool ? v2.followChanged ? `${formatFollowMain(v2.curFollow)} → 关闭` : `${formatFollowMain(v2.curFollow)}（未变）` : typeof v2.tgtFollow !== "boolean" ? `保持当前，当前${formatFollowMain(v2.curFollow)}` : v2.followChanged ? `${formatFollowMain(v2.curFollow)} → ${formatFollowMain(v2.tgtFollow)}` : `${formatFollowMain(v2.curFollow)}（未变）`;
    nodes.push(row("跟随主模型", followText));
    const providersText = v2.isClearPool ? v2.providersChanged ? `${formatProviderList(v2.curProviders)} → 空` : `${formatProviderList(v2.curProviders)}（未变）` : !Array.isArray(v2.tgtProviders) ? `保持当前，当前${formatProviderList(v2.curProviders)}` : v2.providersChanged ? `${formatProviderList(v2.curProviders)} → ${formatProviderList(v2.tgtProviders)}` : `${formatProviderList(v2.curProviders)}（未变）`;
    nodes.push(row("服务商", providersText, true));
    if (v2.isClearPool) {
      nodes.push(row("路由规则", v2.ruleChanged ? "将清空" : "空（未变）"));
      if (v2.ruleChanged && v2.curRule) {
        nodes.push(el(doc, "span", { class: "pf-diff-meta", text: "当前规则，将被清空" }));
        nodes.push(el(doc, "pre", { class: "pf-diff-pre", text: v2.curRule }));
      }
    } else if (typeof v2.tgtRule !== "string") {
      nodes.push(row("路由规则", `保持当前，当前${v2.curRule ? "已设置" : "为空"}`));
    } else if (v2.tgtRule === "") {
      nodes.push(row("路由规则", v2.curRule ? "将清空" : "空（未变）"));
      if (v2.curRule) {
        nodes.push(el(doc, "span", { class: "pf-diff-meta", text: "当前规则，将被清空" }));
        nodes.push(el(doc, "pre", { class: "pf-diff-pre", text: v2.curRule }));
      }
    } else if (!v2.ruleChanged) {
      nodes.push(row("路由规则", v2.curRule ? "已一致" : "空（未变）"));
    } else {
      nodes.push(row("路由规则", "将修改"));
      nodes.push(el(doc, "span", { class: "pf-diff-meta", text: "当前规则" }));
      nodes.push(el(doc, "pre", { class: "pf-diff-pre", text: v2.curRule || "（空）" }));
      nodes.push(el(doc, "span", { class: "pf-diff-meta", text: "目标规则" }));
      nodes.push(el(doc, "pre", { class: "pf-diff-pre", text: v2.tgtRule }));
    }
    const curToText = v2.curTimeoutMs > 0 ? formatTimeout(v2.curTimeoutMs) : "未设置";
    const tgtToText = v2.clearTimeout ? "清除" : v2.tgtTimeoutMs > 0 ? formatTimeout(v2.tgtTimeoutMs) : "未设置";
    nodes.push(row("超时", v2.timeoutChanged ? `${curToText} → ${tgtToText}` : `${curToText}（未变）`));
    const curStepsText = v2.curMaxSteps > 0 ? `${v2.curMaxSteps} 步` : "未设置";
    const tgtStepsText = v2.clearMaxSteps ? "清除" : v2.tgtMaxSteps ? `${v2.tgtMaxSteps} 步` : "未改";
    nodes.push(row("最大步数", v2.stepsChanged ? `${curStepsText} → ${tgtStepsText}` : `${curStepsText}（未变）`));
    if (!v2.isProfileV2) {
      nodes.push(hint("此旧方案只同步候选列表与运行上限，不改动其他全局设置"));
    }
    nodes.push(hint("模型池、思考档位与超时于下次派生子代理生效；最大步数于下一轮生效。"));
    return nodes;
  }
  function renderPoolSummaryText(entries, defaultModel, timeoutMs, maxSteps, { includeDefault = true, keepEntries = false } = {}) {
    const parts = [];
    if (keepEntries) {
      parts.push("保持当前模型池");
    } else if (!entries || entries.length === 0) {
      parts.push(includeDefault ? "空池（子代理跟随调用方模型）" : "空列表（显式项为空）");
    } else {
      const list = entries.map((e, i) => {
        const desc = entryDesc(e);
        const eff = !includeDefault && entryEffort(e) ? ` [${entryEffort(e)}]` : "";
        return `${i + 1}. ${e.key}${desc && desc !== e.key ? ` (${desc})` : ""}${eff}`;
      }).join("，");
      parts.push(`${entries.length} 个模型：${list}`);
      if (includeDefault && defaultModel) parts.push(`默认：${defaultModel}`);
    }
    if (timeoutMs > 0) parts.push(`超时：${formatTimeout(timeoutMs)}`);
    if (maxSteps && maxSteps > 0) parts.push(`单轮上限：${maxSteps} 步`);
    return parts.join(" · ");
  }
  function renderDomainDiffs(doc, { defaultModel, agentPool, rules }, { profile = null, currentPool = {} } = {}) {
    const row = (label, text, mono = false) => el(doc, "div", { class: "pf-diff-row" }, [
      el(doc, "span", { class: "pf-diff-k", text: label }),
      el(doc, "span", { class: mono ? "pf-diff-v pf-mono" : "pf-diff-v", text })
    ]);
    const hint = (text) => el(doc, "span", { class: "pf-hint", text });
    const card = (title, domain, disabledHint, contents, overrideChanged = null) => {
      const changed = overrideChanged === null ? domain.changed : overrideChanged;
      return el(doc, "div", { class: "pf-card" }, [
        el(doc, "div", { class: "pf-card-head" }, [
          el(doc, "h4", { class: "pf-card-title", text: title }),
          el(doc, "span", {
            class: `pf-pill${domain.enabled ? changed ? " is-warn" : " is-ok" : ""}`,
            text: domain.enabled ? changed ? "将修改" : "已一致" : "本预设未启用"
          })
        ]),
        domain.enabled ? el(doc, "div", { class: "pf-diff-box" }, contents()) : el(doc, "p", { class: "pf-hint", text: disabledHint })
      ]);
    };
    const profilePool = profile?.agentPool && typeof profile.agentPool === "object" ? profile.agentPool : {};
    const isTargetV2 = profilePool.poolVersion === 2 || agentPool.poolVersion === 2;
    const isCurrentV2 = currentPool?.poolVersion === 2 || agentPool.poolVersion === 2;
    const v2Diff = isTargetV2 && agentPool.enabled ? buildV2PoolDiffModel(agentPool, profilePool, currentPool) : null;
    const keepTargetEntries = agentPool.clearPool !== true && (typeof agentPool.entriesSpecified === "boolean" ? !agentPool.entriesSpecified : !Array.isArray(profilePool.entries));
    const poolSummary = (phase) => renderPoolSummaryText(
      agentPool[`${phase}Entries`],
      agentPool[`${phase}Default`],
      agentPool[`${phase}TimeoutMs`],
      agentPool[`${phase}MaxSteps`],
      {
        includeDefault: !isCurrentV2,
        keepEntries: phase === "target" && keepTargetEntries
      }
    );
    return [
      card("默认模型", defaultModel, "未勾选此项，套用时保持本机默认模型不变。", () => [
        row("本机当前", formatModelLabel(defaultModel.current), true),
        row("预设目标", formatModelLabel(defaultModel.target), true)
      ]),
      card("子代理模型池与上限", agentPool, "未勾选此项，套用时保持子代理模型池与上限不变。", () => {
        if (v2Diff) return renderV2PoolContents(doc, row, hint, v2Diff);
        const nodes = [row("本机当前", poolSummary("current")), row("预设目标", poolSummary("target"))];
        if (isCurrentV2) {
          nodes.push(el(doc, "span", {
            class: "pf-diff-meta",
            text: `本机其余设置保持不变：跟随主模型 ${formatFollowMain(currentPool.followMain)} · 服务商 ${formatProviderList(currentPool.providers)} · 规则 ${currentPool.rule ? "已设置" : "空"}`
          }));
          nodes.push(hint("当前为新版模型池，此旧预设不会改动其余全局设置。"));
        }
        nodes.push(hint("模型池与超时于下次派生子代理生效；最大步数于下一轮生效。"));
        return nodes;
      }, v2Diff ? v2Diff.anyChanged : null),
      card("权限规则与危险命令防护", rules, "未勾选此项，套用时保持权限规则不变。", () => {
        const ruleRows = rules.targetRules.slice(0, 8).map((rule) => {
          const tone = rule.decision === "deny" ? "is-danger" : rule.decision === "allow" ? "is-ok" : "is-warn";
          return el(doc, "div", { class: "pf-rule-preview" }, [
            el(doc, "span", { class: `pf-pill ${tone}`, text: DECISION_LABELS[rule.decision] || rule.decision }),
            el(doc, "span", { class: "pf-pill", text: SCOPE_LABELS[rule.scope] || rule.scope }),
            el(doc, "span", { class: "pf-mono", text: rule.pattern }),
            rule.reason ? hint(`· ${rule.reason}`) : null
          ]);
        });
        if (rules.targetRules.length > 8) ruleRows.push(hint(`其余 ${rules.targetRules.length - 8} 条规则将在套用时一并写入。`));
        const ruleDelta = rules.rulesChanged ? `（+${rules.addedCount} / -${rules.removedCount}）` : "（内容一致）";
        return [
          row("危险防护", `${rules.currentGuard ? "当前开启" : "当前关闭"} → ${rules.targetGuard ? "目标开启" : "目标关闭"}`),
          row("规则数量", `本机 ${rules.currentRules.length} 条 → 预设 ${rules.targetRules.length} 条${ruleDelta}`),
          ruleRows.length ? el(doc, "div", { class: "pf-sub-list" }, ruleRows) : null,
          hint("权限规则与危险命令防护在下一次权限判定立即生效。")
        ];
      })
    ];
  }
  function renderInspectView(doc, container, footer) {
    const profile = state.previewSnapshot?.profile ?? state.profiles.find((p) => p.id === state.inspectProfileId);
    if (!profile) {
      state.view = "list";
      renderListView(doc, container);
      return;
    }
    const diff = state.previewSnapshot?.profileId === profile.id ? state.previewSnapshot.diff : null;
    const activeRun = state.applyRun && state.applyRun.profileId === profile.id ? state.applyRun : null;
    const isRunning = Boolean(activeRun?.running);
    container.append(
      el(doc, "div", { class: "pf-card-head" }, [
        el(doc, "button", {
          type: "button",
          class: "pf-btn is-xs is-ghost",
          disabled: isRunning,
          onClick: () => {
            state.view = "list";
            state.inspectProfileId = null;
            state.applyRun = null;
            state.previewSnapshot = null;
            notifyUI();
          }
        }, [createSvg(doc, ICONS.back, 13), doc.createTextNode("返回列表")]),
        el(doc, "span", {
          class: "pf-card-title",
          text: state.inspectMode === "apply" ? "确认套用预设" : "配置差异预览"
        }),
        el(doc, "button", {
          type: "button",
          class: "pf-btn is-xs",
          disabled: isRunning || state.liveLoading,
          text: state.liveLoading ? "刷新中…" : "刷新本机",
          onClick: () => void evaluateWorkspace({ refreshLive: true, silent: false })
        })
      ])
    );
    const summaryCard = el(doc, "div", { class: "pf-card is-sunken" }, [
      el(doc, "div", { class: "pf-card-head" }, [
        el(doc, "h4", { class: "pf-card-title", text: profile.name }),
        diff ? el(doc, "span", {
          class: `pf-pill ${diff.hasChanges ? "is-warn" : "is-ok"}`,
          text: diff.hasChanges ? `${diff.changedCount} 项将变更` : "与本机一致"
        }) : el(doc, "span", { class: "pf-pill", text: "读取中…" })
      ]),
      el(doc, "div", { class: "pf-path-line" }, [
        createSvg(doc, ICONS.folder, 12),
        el(doc, "span", { class: "pf-path-text", text: profile.directory, title: profile.directory })
      ]),
      profile.note ? el(doc, "p", { class: "pf-note", text: profile.note }) : null
    ]);
    summaryCard.append(el(doc, "p", { class: "pf-hint", text: "套用会修改本机全局配置。只有启用的项目会写入，切换项目不会自动还原。" }));
    container.append(summaryCard);
    if (state.liveError) {
      container.append(
        el(doc, "div", { class: "pf-banner is-danger", role: "alert" }, [
          el(doc, "div", { class: "pf-banner-head" }, [
            el(doc, "span", { text: "无法读取本机当前配置" }),
            el(doc, "button", {
              type: "button",
              class: "pf-btn is-xs",
              text: "重试读取",
              onClick: () => void evaluateWorkspace({ refreshLive: true, silent: false })
            })
          ]),
          el(doc, "p", { class: "pf-banner-msg", text: state.liveError })
        ])
      );
    }
    const availableRollback = state.lastRollback && state.lastRollback.id === profile.id ? state.lastRollback : null;
    if (activeRun) {
      const retryOpts = activeRun.isRollback ? { retryFailedOnly: true, rollbackTarget: activeRun.rollbackTarget } : { retryFailedOnly: true };
      if (activeRun.hasConflict) {
        container.append(
          el(doc, "div", { class: "pf-banner is-danger", role: "alert" }, [
            el(doc, "div", { class: "pf-banner-head" }, [
              el(doc, "span", { text: "检测到配置版本冲突（409）" })
            ]),
            el(doc, "p", {
              class: "pf-banner-msg",
              text: "本机配置在预览后发生变更，后续步骤已停止。可刷新预览，再决定是否重试未完成步骤。"
            }),
            el(doc, "div", { class: "pf-actions" }, [
              el(doc, "button", {
                type: "button",
                class: "pf-btn is-xs is-danger",
                disabled: activeRun.running,
                text: "重新获取最新版本并重试",
                onClick: () => void retryWithLatestBaseline(profile.id, retryOpts)
              })
            ])
          ])
        );
      } else if (activeRun.finished && activeRun.hasError) {
        container.append(
          el(doc, "div", { class: "pf-banner is-danger", role: "alert" }, [
            el(doc, "div", { class: "pf-banner-head", text: activeRun.isRollback ? "部分回退步骤执行失败" : "部分步骤执行失败" }),
            el(doc, "div", { class: "pf-actions" }, [
              el(doc, "button", {
                type: "button",
                class: "pf-btn is-xs is-primary",
                disabled: activeRun.running,
                text: "重试失败步骤",
                onClick: () => void executeProfileApply(profile.id, retryOpts)
              })
            ])
          ])
        );
      } else if (activeRun.finished) {
        container.append(
          el(doc, "div", { class: "pf-banner is-ok", role: "status" }, [
            el(doc, "div", { class: "pf-banner-head", text: activeRun.isRollback ? "已恢复到切换前的设置" : "项目方案已套用" }),
            el(doc, "p", {
              class: "pf-banner-msg",
              text: activeRun.isRollback ? "已恢复到切换前的设置并核对生效。" : "所有勾选的设置均已按顺序生效。"
            })
          ])
        );
      }
      const runCard = el(doc, "div", { class: "pf-card" }, [
        el(doc, "h4", { class: "pf-card-title", text: activeRun.isRollback ? "撤销进度与结果" : "套用进度与结果" }),
        ...activeRun.steps.map((step) => {
          const badgeTone = step.status === "ok" ? step.readbackWarning ? "is-warn" : "is-ok" : step.status === "running" ? "is-accent" : step.status === "conflict" || step.status === "error" || step.status === "failed" ? "is-danger" : "";
          const badgeText = step.status === "ok" ? step.readbackWarning ? "复核提醒" : "已生效" : step.status === "running" ? "执行中…" : step.status === "conflict" ? "配置已变化" : step.status === "error" || step.status === "failed" ? "失败" : step.status === "skipped" ? "未写入" : "待执行";
          return el(doc, "div", { class: "pf-step-row" }, [
            el(doc, "div", { class: "pf-step-top" }, [
              el(doc, "span", { text: step.label }),
              el(doc, "span", { class: `pf-pill ${badgeTone}`, text: badgeText })
            ]),
            el(doc, "div", { class: "pf-step-detail", text: step.detail })
          ]);
        })
      ]);
      container.append(runCard);
    }
    if (availableRollback && !isRunning) {
      const rollbackParts = [];
      if (availableRollback.applyDefaultModel) rollbackParts.push(`默认模型 → ${availableRollback.defaultModel}`);
      if (availableRollback.applyAgentPool) {
        const rbPool = availableRollback.agentPool || {};
        const rbCount = Array.isArray(rbPool.entries) ? rbPool.entries.length : 0;
        rollbackParts.push(rbPool.timeoutOnly ? "子代理运行上限 → 恢复套用前设置" : rbPool.poolVersion === 2 ? `子代理模型池 → ${rbCount} 个候选` : `子助手模型 → ${rbCount} 个`);
      }
      if (availableRollback.applyRules) rollbackParts.push(`工具权限 → ${availableRollback.dangerousCommandGuard ? "拦截开" : "拦截关"} / ${availableRollback.rules.length} 条`);
      if (rollbackParts.length > 0) {
        container.append(
          el(doc, "div", { class: "pf-banner is-warn", role: "status" }, [
            el(doc, "div", { class: "pf-banner-head" }, [
              el(doc, "span", { text: `已备份切换前的设置（${formatDateTime(availableRollback.capturedAt)}）` })
            ]),
            el(doc, "p", { class: "pf-banner-msg", text: rollbackParts.join("；") }),
            state.confirmRollback ? el(doc, "div", { class: "pf-actions" }, [
              el(doc, "button", {
                type: "button",
                class: "pf-btn is-xs is-danger",
                text: "确认撤销这次切换",
                onClick: () => void executeProfileApply(profile.id, { rollbackTarget: availableRollback })
              }),
              el(doc, "button", {
                type: "button",
                class: "pf-btn is-xs",
                text: "取消",
                onClick: () => {
                  state.confirmRollback = false;
                  notifyUI();
                }
              })
            ]) : el(doc, "div", { class: "pf-actions" }, [
              el(doc, "button", {
                type: "button",
                class: "pf-btn is-xs",
                text: "撤销这次切换",
                onClick: () => {
                  state.confirmRollback = true;
                  notifyUI();
                }
              })
            ])
          ])
        );
      }
    }
    if (diff) {
      const currentPool = state.previewSnapshot?.profileId === profile.id ? {
        poolVersion: state.previewSnapshot.poolVersion,
        entries: state.previewSnapshot.poolEntries,
        providers: state.previewSnapshot.poolProviders,
        followMain: state.previewSnapshot.poolFollowMain,
        rule: state.previewSnapshot.poolRule,
        defaultModel: state.previewSnapshot.poolDefaultModel,
        timeoutMs: state.previewSnapshot.poolTimeoutMs,
        maxStepsPerTurn: state.previewSnapshot.poolMaxStepsPerTurn
      } : state.live?.pool ?? {};
      container.append(...renderDomainDiffs(doc, diff, { profile, currentPool }));
    }
    const validationErrors = validateProfile(profile);
    if (validationErrors.length > 0) {
      container.append(
        el(doc, "div", { class: "pf-banner is-danger", role: "alert" }, [
          el(doc, "div", { class: "pf-banner-head", text: "预设存在无效字段，暂不可套用" }),
          ...validationErrors.map((msg) => el(doc, "div", { class: "pf-banner-msg", text: `· ${msg}` }))
        ])
      );
    }
    const canApply = Boolean(diff) && !isRunning && !state.liveLoading && !state.liveError && validationErrors.length === 0;
    footer.append(
      el(doc, "button", {
        type: "button",
        class: "pf-btn",
        disabled: isRunning,
        text: "编辑预设",
        onClick: () => openEditEditor(profile.id)
      }),
      el(doc, "button", {
        type: "button",
        class: "pf-btn is-primary",
        disabled: !canApply,
        text: isRunning ? "正在安全套用…" : diff && !diff.hasChanges ? "再次确认套用" : "确认套用预设",
        onClick: () => void executeProfileApply(profile.id, { retryFailedOnly: false })
      })
    );
  }
  return { renderInspectView };
}

// plugins/profiles-src/src/styles/profiles.css
var profiles_default = '.ekdp-profiles-panel { display: flex; flex-direction: column; flex: 1 1 auto; min-width: 0; min-height: 0; height: 100%; color-scheme: light; color: var(--ekdp-text); font: 13px/1.5 var(--ekdp-font-ui); }\n.ekdp-profiles-panel:is([data-ekdp-scheme="dark"], [data-color-scheme="dark"]) { color-scheme: dark; }\n:where(.ekdp-profiles-panel) * { box-sizing: border-box; }\n:where(.ekdp-profiles-panel) .pf-shell { display: flex; flex-direction: column; flex: 1 1 auto; min-width: 0; min-height: 0; background: var(--ekdp-bg); -webkit-app-region: no-drag; container-type: inline-size; }\n:where(.ekdp-profiles-panel) button, :where(.ekdp-profiles-panel) input, :where(.ekdp-profiles-panel) select, :where(.ekdp-profiles-panel) textarea, :where(.ekdp-profiles-panel) summary { -webkit-app-region: no-drag; font-family: inherit; }\n:where(.ekdp-profiles-panel) button:focus-visible, :where(.ekdp-profiles-panel) input:focus-visible, :where(.ekdp-profiles-panel) select:focus-visible, :where(.ekdp-profiles-panel) textarea:focus-visible, :where(.ekdp-profiles-panel) summary:focus-visible { outline: 2px solid var(--ekdp-accent); outline-offset: 1px; }\n:where(.ekdp-profiles-panel) .pf-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; padding: 12px 14px 10px; border-bottom: 1px solid var(--ekdp-line); background: var(--ekdp-bg); flex-shrink: 0; }\n:where(.ekdp-profiles-panel) .pf-head-left { display: flex; align-items: center; gap: 8px; min-width: 0; }\n:where(.ekdp-profiles-panel) .pf-head-icon { display: inline-flex; align-items: center; justify-content: center; color: var(--ekdp-accent); flex-shrink: 0; }\n:where(.ekdp-profiles-panel) .pf-title-wrap { display: flex; flex-direction: column; min-width: 0; }\n:where(.ekdp-profiles-panel) .pf-title { line-height: 1.3; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }\n:where(.ekdp-profiles-panel) .pf-sub { font-size: 11.5px; color: var(--ekdp-text-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }\n:where(.ekdp-profiles-panel) .pf-head-actions { display: flex; align-items: center; gap: 6px; flex-shrink: 0; }\n:where(.ekdp-profiles-panel) .pf-scroll { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: 12px 14px 18px; display: flex; flex-direction: column; gap: 10px; }\n:where(.ekdp-profiles-panel) .pf-btn { min-height: 32px; padding: 4px 12px; border-radius: var(--radius-button, 10px); font-weight: 500; }\n:where(.ekdp-profiles-panel) .pf-btn:where(:not(.is-primary):not(.is-danger):not(.is-ghost):not(.is-ghost-danger)) { background: var(--ekdp-hover); border-color: transparent; color: var(--ekdp-text); }\n:where(.ekdp-profiles-panel) .pf-btn:where(:not(.is-primary):not(.is-danger):not(.is-ghost):not(.is-ghost-danger)):hover:not(:disabled) { background: color-mix(in srgb, var(--ekdp-text) 10%, var(--ekdp-hover)); }\n:where(.ekdp-profiles-panel) .pf-btn.is-xs { min-height: 28px; padding: 3px 10px; border-radius: 8px; font-size: 12px; line-height: 1.25; }\n:where(.ekdp-profiles-panel) .pf-btn:disabled { opacity: 0.45; cursor: not-allowed; }\n:where(.ekdp-profiles-panel) .pf-btn.is-primary { border-color: transparent; }\n:where(.ekdp-profiles-panel) .pf-btn.is-primary:hover:not(:disabled) { filter: brightness(0.95); }\n:where(.ekdp-profiles-panel) .pf-btn.is-danger { border-color: transparent; }\n:where(.ekdp-profiles-panel) .pf-btn.is-danger:hover:not(:disabled) { filter: brightness(0.94); }\n:where(.ekdp-profiles-panel) .pf-btn.is-ghost { background: transparent; border-color: transparent; }\n:where(.ekdp-profiles-panel) .pf-btn.is-ghost:hover:not(:disabled) { background: var(--ekdp-hover); }\n:where(.ekdp-profiles-panel) .pf-btn.is-ghost-danger { background: transparent; border-color: transparent; }\n:where(.ekdp-profiles-panel) .pf-btn.is-ghost-danger:hover:not(:disabled) { background: color-mix(in srgb, var(--ekdp-danger) 12%, transparent); }\n:where(.ekdp-profiles-panel) .pf-icon-btn { display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px; padding: 0; border-radius: 8px; border-color: transparent; background: transparent; flex-shrink: 0; }\n:where(.ekdp-profiles-panel) .pf-icon-btn:hover:not(:disabled) { background: var(--ekdp-hover); }\n:where(.ekdp-profiles-panel) .pf-icon-btn:disabled { opacity: 0.45; cursor: not-allowed; }\n:where(.ekdp-profiles-panel) .pf-icon-btn.is-danger:hover:not(:disabled) { background: color-mix(in srgb, var(--ekdp-danger) 12%, transparent); color: var(--ekdp-danger); border-color: transparent; }\n:where(.ekdp-profiles-panel) .pf-card { padding: 12px 14px; display: flex; flex-direction: column; gap: 10px; background: var(--ekdp-surface); border: 0; border-radius: var(--radius-xl, 16px); }\n:where(.ekdp-profiles-panel) .pf-card.is-matched { box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--ekdp-accent) 40%, transparent); }\n:where(.ekdp-profiles-panel) .pf-card.is-sunken { background: var(--ekdp-surface); }\n:where(.ekdp-profiles-panel) .pf-card-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; flex-wrap: wrap; }\n:where(.ekdp-profiles-panel) .pf-card-title-group { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; min-width: 0; }\n:where(.ekdp-profiles-panel) .pf-card-title { margin: 0; font-size: 13px; font-weight: 600; color: var(--ekdp-text); word-break: break-word; }\n:where(.ekdp-profiles-panel) .pf-pill { display: inline-flex; align-items: center; gap: 4px; padding: 1px 7px; border-radius: 999px; font-size: 11px; font-weight: 500; white-space: nowrap; background: var(--ekdp-bg-secondary); color: var(--ekdp-text-muted); border: 0; }\n:where(.ekdp-profiles-panel) .pf-pill.is-accent { background: color-mix(in srgb, var(--ekdp-accent) 13%, transparent); color: var(--ekdp-accent); }\n:where(.ekdp-profiles-panel) .pf-pill.is-ok { background: color-mix(in srgb, var(--ekdp-success) 13%, transparent); color: var(--ekdp-success); }\n:where(.ekdp-profiles-panel) .pf-pill.is-warn { background: color-mix(in srgb, var(--ekdp-warning) 14%, transparent); color: var(--ekdp-warning); }\n:where(.ekdp-profiles-panel) .pf-pill.is-danger { background: color-mix(in srgb, var(--ekdp-danger) 14%, transparent); color: var(--ekdp-danger); }\n:where(.ekdp-profiles-panel) .pf-mono { font-family: var(--ekdp-font-mono); font-size: 11.5px; word-break: break-all; }\n:where(.ekdp-profiles-panel) .pf-path-line { display: flex; align-items: center; gap: 6px; color: var(--ekdp-text-muted); font-size: 11.5px; min-width: 0; }\n:where(.ekdp-profiles-panel) .pf-path-text { font-family: var(--ekdp-font-mono); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; flex: 1 1 auto; }\n:where(.ekdp-profiles-panel) .pf-note { margin: 0; font-size: 12px; color: var(--ekdp-text-muted); word-break: break-word; }\n:where(.ekdp-profiles-panel) .pf-chips { display: flex; flex-wrap: wrap; gap: 5px; }\n:where(.ekdp-profiles-panel) .pf-chip { display: inline-flex; align-items: center; gap: 4px; padding: 2px 7px; border-radius: 6px; background: var(--ekdp-bg-secondary); color: var(--ekdp-text); font-size: 11.5px; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }\n:where(.ekdp-profiles-panel) .pf-chip-label { color: var(--ekdp-text-muted); }\n:where(.ekdp-profiles-panel) .pf-actions { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; padding-top: 2px; }\n:where(.ekdp-profiles-panel) .pf-spacer { flex: 1 1 auto; }\n:where(.ekdp-profiles-panel) .pf-banner { display: flex; flex-direction: column; gap: 6px; padding: 10px 12px; border-radius: var(--radius-button, 10px); border: 1px solid transparent; background: var(--ekdp-bg-secondary); font-size: 12px; }\n:where(.ekdp-profiles-panel) .pf-banner.is-ok { border-color: color-mix(in srgb, var(--ekdp-success) 24%, transparent); background: color-mix(in srgb, var(--ekdp-success) 9%, var(--ekdp-surface)); }\n:where(.ekdp-profiles-panel) .pf-banner.is-warn { border-color: color-mix(in srgb, var(--ekdp-warning) 26%, transparent); background: color-mix(in srgb, var(--ekdp-warning) 10%, var(--ekdp-surface)); }\n:where(.ekdp-profiles-panel) .pf-banner.is-danger { border-color: color-mix(in srgb, var(--ekdp-danger) 28%, transparent); background: color-mix(in srgb, var(--ekdp-danger) 10%, var(--ekdp-surface)); }\n:where(.ekdp-profiles-panel) .pf-banner-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-weight: 600; }\n:where(.ekdp-profiles-panel) .pf-banner-msg { margin: 0; color: var(--ekdp-text); word-break: break-word; }\n:where(.ekdp-profiles-panel) .pf-switch-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; min-width: 0; }\n:where(.ekdp-profiles-panel) .pf-card > .pf-switch-row + .pf-switch-row { padding-top: 10px; border-top: 1px solid var(--ekdp-line); }\n:where(.ekdp-profiles-panel) .pf-switch-copy { display: flex; flex-direction: column; gap: 2px; flex: 1 1 auto; min-width: 0; }\n:where(.ekdp-profiles-panel) .pf-switch-label { font-size: 12.5px; font-weight: 500; color: var(--ekdp-text); overflow-wrap: anywhere; }\n:where(.ekdp-profiles-panel) .pf-switch-desc { font-size: 11.5px; color: var(--ekdp-text-muted); line-height: 1.4; overflow-wrap: anywhere; }\n:where(.ekdp-profiles-panel) .pf-switch { position: relative; width: 32px; height: 18px; padding: 2px; border: 0; border-radius: 999px; background: color-mix(in srgb, var(--ekdp-text) 17%, transparent); cursor: pointer; flex-shrink: 0; transition: background-color 140ms ease; }\n:where(.ekdp-profiles-panel) .pf-switch.is-on { background: var(--ekdp-accent); }\n:where(.ekdp-profiles-panel) .pf-switch:disabled { opacity: 0.45; cursor: not-allowed; }\n:where(.ekdp-profiles-panel) .pf-switch-thumb { display: block; width: 14px; height: 14px; border-radius: 999px; background: #ffffff; transform: translateX(0); transition: transform 140ms ease; }\n:where(.ekdp-profiles-panel) .pf-switch.is-on .pf-switch-thumb { transform: translateX(14px); }\n:where(.ekdp-profiles-panel) .pf-empty { padding: 22px 16px; text-align: center; display: flex; flex-direction: column; align-items: center; gap: 8px; }\n:where(.ekdp-profiles-panel) .pf-empty-title { margin: 0; font-size: 13.5px; font-weight: 600; }\n:where(.ekdp-profiles-panel) .pf-empty-desc { margin: 0; font-size: 12px; color: var(--ekdp-text-muted); max-width: 320px; }\n:where(.ekdp-profiles-panel) .pf-field { display: flex; flex-direction: column; gap: 4px; min-width: 0; }\n:where(.ekdp-profiles-panel) .pf-label { font-size: 11.5px; font-weight: 500; color: var(--ekdp-text-muted); }\n:where(.ekdp-profiles-panel) .pf-hint { font-size: 11px; color: var(--ekdp-text-muted); line-height: 1.4; }\n:where(.ekdp-profiles-panel) .pf-error-text { font-size: 11.5px; color: var(--ekdp-danger); }\n:where(.ekdp-profiles-panel) .pf-input, :where(.ekdp-profiles-panel) .pf-select, :where(.ekdp-profiles-panel) .pf-textarea { width: 100%; min-width: 0; padding: 5px 10px; }\n:where(.ekdp-profiles-panel) .pf-input, :where(.ekdp-profiles-panel) .pf-select { height: 32px; }\n:where(.ekdp-profiles-panel) .pf-textarea { min-height: 54px; resize: vertical; }\n:where(.ekdp-profiles-panel) .pf-input.is-invalid { border-color: var(--ekdp-danger); }\n:where(.ekdp-profiles-panel) .pf-input-row { display: flex; align-items: center; gap: 6px; }\n:where(.ekdp-profiles-panel) .pf-grid-2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }\n:where(.ekdp-profiles-panel) .pf-sub-list { display: flex; flex-direction: column; gap: 6px; }\n:where(.ekdp-profiles-panel) .pf-sub-item { border: 0; border-radius: 10px; background: var(--ekdp-bg); padding: 10px; display: flex; flex-direction: column; gap: 8px; }\n:where(.ekdp-profiles-panel) .pf-sub-item-head { display: flex; align-items: center; justify-content: space-between; gap: 6px; flex-wrap: wrap; }\n:where(.ekdp-profiles-panel) .pf-rank { display: inline-flex; align-items: center; justify-content: center; min-width: 22px; height: 20px; padding: 0 6px; border-radius: 6px; background: var(--ekdp-hover); border: 0; font-family: var(--ekdp-font-mono); font-size: 11px; font-weight: 600; font-variant-numeric: tabular-nums; }\n:where(.ekdp-profiles-panel) .pf-diff-box { display: flex; flex-direction: column; gap: 8px; padding: 10px; border-radius: 10px; background: var(--ekdp-bg); font-size: 12px; }\n:where(.ekdp-profiles-panel) .pf-diff-row { display: grid; grid-template-columns: 74px minmax(0, 1fr); gap: 6px; align-items: baseline; }\n:where(.ekdp-profiles-panel) .pf-diff-k { color: var(--ekdp-text-muted); font-size: 11.5px; }\n:where(.ekdp-profiles-panel) .pf-diff-v { color: var(--ekdp-text); word-break: break-word; overflow-wrap: anywhere; }\n:where(.ekdp-profiles-panel) .pf-rule-preview { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; padding: 5px 8px; border-radius: 8px; background: var(--ekdp-surface); border: 0; font-size: 11.5px; }\n:where(.ekdp-profiles-panel) .pf-step-row { display: flex; flex-direction: column; gap: 3px; padding: 8px 0; border-radius: 0; border: 0; background: transparent; }\n:where(.ekdp-profiles-panel) .pf-step-row + .pf-step-row { border-top: 1px solid var(--ekdp-line); }\n:where(.ekdp-profiles-panel) .pf-step-top { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; font-size: 12.5px; font-weight: 500; }\n:where(.ekdp-profiles-panel) .pf-step-detail { font-size: 11.5px; color: var(--ekdp-text-muted); word-break: break-word; }\n:where(.ekdp-profiles-panel) .pf-details { border: 0; border-radius: var(--radius-xl, 16px); background: var(--ekdp-surface); overflow: hidden; }\n:where(.ekdp-profiles-panel) .pf-details > summary { list-style: none; cursor: pointer; padding: 11px 14px; display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 13px; font-weight: 500; background: transparent; user-select: none; }\n:where(.ekdp-profiles-panel) .pf-details > summary:hover { background: var(--ekdp-hover); }\n:where(.ekdp-profiles-panel) .pf-details > summary::-webkit-details-marker { display: none; }\n:where(.ekdp-profiles-panel) .pf-details-body { padding: 10px 14px 12px; display: flex; flex-direction: column; gap: 8px; border-top: 1px solid var(--ekdp-line); }\n:where(.ekdp-profiles-panel) .pf-history-item { display: flex; flex-direction: column; gap: 4px; padding: 8px 0; border-radius: 0; background: transparent; font-size: 11.5px; }\n:where(.ekdp-profiles-panel) .pf-history-item + .pf-history-item { border-top: 1px solid var(--ekdp-line); }\n:where(.ekdp-profiles-panel) .pf-history-top { display: flex; align-items: center; justify-content: space-between; gap: 6px; }\n:where(.ekdp-profiles-panel) .pf-footer { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; padding: 10px 14px; border-top: 1px solid var(--ekdp-line); background: var(--ekdp-bg); flex-shrink: 0; }\n@media (prefers-reduced-motion: reduce) {\n  :where(.ekdp-profiles-panel) .pf-btn, :where(.ekdp-profiles-panel) .pf-switch, :where(.ekdp-profiles-panel) .pf-switch-thumb { transition: none; }\n}\n\n:where(.ekdp-profiles-panel) .pf-notice-host:not(:empty) { padding: 8px 14px 0; flex-shrink: 0; }\n:where(.ekdp-profiles-panel) .pf-sub-item.is-rule-match { outline: 1px solid var(--ekdp-accent); outline-offset: 2px; }\n:where(.ekdp-profiles-panel) .pf-input-row { flex-wrap: wrap; }\n:where(.ekdp-profiles-panel) .pf-head .pf-hint { margin: 4px 0 0; }\n:where(.ekdp-profiles-panel) .pf-sub-section { border-top: 1px solid var(--ekdp-line); padding-top: 8px; display: flex; flex-direction: column; gap: 8px; }\n:where(.ekdp-profiles-panel) .pf-inline-head { display: flex; align-items: center; justify-content: space-between; gap: 6px; flex-wrap: wrap; }\n:where(.ekdp-profiles-panel) .pf-effort-row { display: grid; grid-template-columns: 112px minmax(0, 1fr); gap: 6px; align-items: center; }\n:where(.ekdp-profiles-panel) .pf-effort-row.is-single { grid-template-columns: minmax(0, 1fr); }\n:where(.ekdp-profiles-panel) .pf-provider-row { display: flex; align-items: center; gap: 5px; flex-wrap: nowrap; min-width: 0; }\n:where(.ekdp-profiles-panel) .pf-provider-row .pf-input { flex: 1 1 auto; }\n:where(.ekdp-profiles-panel) .pf-diff-list { display: flex; flex-direction: column; gap: 5px; }\n:where(.ekdp-profiles-panel) .pf-diff-entry { display: flex; flex-direction: column; gap: 3px; padding: 7px 9px; border-radius: 8px; background: var(--ekdp-surface); border: 0; font-size: 11.5px; min-width: 0; }\n:where(.ekdp-profiles-panel) .pf-diff-entry.is-changed { background: color-mix(in srgb, var(--ekdp-warning) 8%, var(--ekdp-surface)); }\n:where(.ekdp-profiles-panel) .pf-diff-entry.is-added { background: color-mix(in srgb, var(--ekdp-success) 8%, var(--ekdp-surface)); }\n:where(.ekdp-profiles-panel) .pf-diff-entry.is-removed { background: color-mix(in srgb, var(--ekdp-danger) 8%, var(--ekdp-surface)); }\n:where(.ekdp-profiles-panel) .pf-diff-entry-head { display: flex; align-items: center; justify-content: space-between; gap: 6px; flex-wrap: wrap; min-width: 0; }\n:where(.ekdp-profiles-panel) .pf-diff-entry-key { font-family: var(--ekdp-font-mono); word-break: break-all; overflow-wrap: anywhere; min-width: 0; }\n:where(.ekdp-profiles-panel) .pf-diff-meta { color: var(--ekdp-text-muted); font-size: 11px; word-break: break-word; overflow-wrap: anywhere; }\n:where(.ekdp-profiles-panel) .pf-diff-pre { margin: 0; padding: 8px 10px; border-radius: 8px; background: var(--ekdp-surface); border: 0; font-family: var(--ekdp-font-mono); font-size: 11px; line-height: 1.45; white-space: pre-wrap; word-break: break-word; overflow-wrap: anywhere; max-height: 160px; overflow-y: auto; }\n@container (max-width: 340px) {\n  :where(.ekdp-profiles-panel) .pf-grid-2, :where(.ekdp-profiles-panel) .pf-diff-row, :where(.ekdp-profiles-panel) .pf-effort-row { grid-template-columns: minmax(0, 1fr); }\n  :where(.ekdp-profiles-panel) .pf-provider-row { flex-wrap: wrap; }\n  :where(.ekdp-profiles-panel) .pf-provider-row .pf-input { flex: 1 1 120px; }\n}\n@media (max-width: 380px) {\n  :where(.ekdp-profiles-panel) .pf-grid-2, :where(.ekdp-profiles-panel) .pf-diff-row, :where(.ekdp-profiles-panel) .pf-effort-row { grid-template-columns: minmax(0, 1fr); }\n  :where(.ekdp-profiles-panel) .pf-provider-row { flex-wrap: wrap; }\n  :where(.ekdp-profiles-panel) .pf-provider-row .pf-input { flex: 1 1 120px; }\n}\n';

// plugins/profiles-src/src/ui/panel.js
function createPanel({
  ctx,
  state,
  panelRenderers,
  alive,
  notifyUI,
  setNotice,
  cachedDiff,
  evaluateWorkspace,
  openInspectView,
  openNewEditor,
  openEditEditor,
  captureCurrentConfigToEditor,
  saveDraftProfile,
  deleteProfile,
  duplicateProfile,
  savePromptSetting,
  saveHistoryToStorage,
  executeProfileApply,
  retryWithLatestBaseline
}) {
  const customEffortEntries = /* @__PURE__ */ new WeakSet();
  let v2EntryFocus = null;
  let providerFocus = null;
  function formatModelLabel(key) {
    if (!key) return "未设置";
    const found = state.modelIndex.get(key);
    return found ? `${found.displayName} (${found.key})` : key;
  }
  function renderProfileChips(doc, profile) {
    const chips = [];
    if (profile.applyDefaultModel) {
      chips.push(el(doc, "span", { class: "pf-chip", title: profile.defaultModel }, [
        el(doc, "span", { class: "pf-chip-label", text: "模型:" }),
        doc.createTextNode(profile.defaultModel || "未选")
      ]));
    }
    if (profile.applyAgentPool) {
      const pool = profile.agentPool || {};
      const isV2 = pool.poolVersion === 2;
      const hasEntries = Array.isArray(pool.entries);
      const count = hasEntries ? pool.entries.length : 0;
      const parts = [];
      if (isV2 && pool.clearPool === true) {
        parts.push("清空整个模型池");
      } else {
        if (!hasEntries) parts.push("保持当前候选");
        else parts.push(count === 0 ? isV2 ? "清空候选列表" : "清空池" : `${count} 个模型`);
        if (isV2) {
          if (pool.followMain === true) parts.push("跟随主模型");
          else if (pool.followMain === false) parts.push("不跟随主模型");
          if (Array.isArray(pool.providers) && pool.providers.length > 0) parts.push(`${pool.providers.length} 个服务商`);
          else if (Array.isArray(pool.providers)) parts.push("清空服务商");
          if (typeof pool.rule === "string") parts.push(pool.rule.trim() ? "含规则" : "清空规则");
          const effortCount = (hasEntries ? pool.entries : []).filter((e) => typeof e?.effort === "string").length;
          if (effortCount > 0) parts.push(`${effortCount} 项档位`);
        }
      }
      const timeout = readTimeoutMs(pool);
      if (timeout) parts.push(formatTimeout(timeout));
      else if (pool.clearTimeout) parts.push("清除超时");
      if (pool.maxSteps) parts.push(`${pool.maxSteps}步`);
      chips.push(el(doc, "span", { class: "pf-chip" }, [
        el(doc, "span", { class: "pf-chip-label", text: "子代理:" }),
        doc.createTextNode(parts.join(" · "))
      ]));
    }
    if (profile.applyRules) {
      chips.push(el(doc, "span", { class: "pf-chip" }, [
        el(doc, "span", { class: "pf-chip-label", text: "规则:" }),
        doc.createTextNode(`${profile.dangerousCommandGuard ? "防护开" : "防护关"} · ${profile.rules.length} 条`)
      ]));
    }
    return el(doc, "div", { class: "pf-chips" }, chips);
  }
  function renderListView(doc, container) {
    const workspaceCard = el(doc, "div", { class: "pf-card is-sunken" });
    const cwdLine = el(doc, "div", { class: "pf-path-line" }, [
      createSvg(doc, ICONS.folder, 13),
      el(doc, "span", {
        class: "pf-path-text",
        text: state.activeCwd || "未检测到当前会话工作目录",
        title: state.activeCwd || ""
      })
    ]);
    const statusHead = el(doc, "div", { class: "pf-card-head" }, [
      el(doc, "div", { class: "pf-card-title-group" }, [
        el(doc, "span", { class: "pf-card-title", text: "当前工作区状态" }),
        state.matched ? el(doc, "span", {
          class: "pf-pill is-accent",
          text: state.matched.matchType === "exact" ? "精确匹配" : "前缀匹配"
        }) : el(doc, "span", { class: "pf-pill", text: "无绑定预设" })
      ])
    ]);
    workspaceCard.append(statusHead, cwdLine);
    if (state.matched) {
      const mProfile = state.matched.profile;
      const mDiff = state.matchedDiff;
      const statusText = !state.live ? `已匹配《${mProfile.name}》（正在读取本机配置…）` : mDiff?.hasChanges ? `匹配《${mProfile.name}》· ${mDiff.changedCount} 项配置待同步（${mDiff.changedLabels.join("、")}）` : `匹配《${mProfile.name}》· 本机配置已与预设一致`;
      workspaceCard.append(
        el(doc, "p", { class: "pf-note", text: statusText }),
        el(doc, "div", { class: "pf-actions" }, [
          el(doc, "button", {
            type: "button",
            class: `pf-btn is-xs${mDiff?.hasChanges ? " is-primary" : ""}`,
            text: mDiff?.hasChanges ? "去套用预设" : "查看预设",
            onClick: () => openInspectView(mProfile.id, mDiff?.hasChanges ? "apply" : "diff")
          }),
          el(doc, "button", {
            type: "button",
            class: "pf-btn is-xs",
            text: "查看差异",
            onClick: () => openInspectView(mProfile.id, "diff")
          })
        ])
      );
    }
    workspaceCard.append(
      createSwitchButton(doc, ctx.ui?.kit, {
        checked: state.settings.autoPrompt,
        label: "切项目自动提示",
        description: "切换项目或新建会话命中预设且与本机配置存在差异时，在右上角弹出轻提示。",
        disabled: state.settingsSaving,
        onChange: (next) => void savePromptSetting(next)
      })
    );
    container.append(workspaceCard);
    if (state.liveError) {
      container.append(
        el(doc, "div", { class: "pf-banner is-danger", role: "alert" }, [
          el(doc, "div", { class: "pf-banner-head" }, [
            el(doc, "span", { text: "暂时无法比较当前配置" }),
            el(doc, "button", {
              type: "button",
              class: "pf-btn is-xs",
              text: "重试",
              onClick: () => void evaluateWorkspace({ refreshLive: true, silent: false })
            })
          ]),
          el(doc, "p", { class: "pf-banner-msg", text: "仍可查看和编辑已保存的方案。" })
        ])
      );
    }
    if (state.profiles.length === 0) {
      container.append(
        el(doc, "div", { class: "pf-empty" }, [
          el(doc, "p", { class: "pf-empty-title", text: "还没有项目配置方案" }),
          el(doc, "p", {
            class: "pf-empty-desc",
            text: "按项目文件夹记住各自常用的模型、子助手顺序和权限规则。切到对应项目时会自动提示，点一下就能切换。"
          }),
          el(doc, "div", { class: "pf-actions" }, [
            el(doc, "button", {
              type: "button",
              class: "pf-btn is-primary",
              disabled: state.capturing,
              onClick: () => void captureCurrentConfigToEditor()
            }, [createSvg(doc, ICONS.camera, 13), doc.createTextNode(state.capturing ? "读取中…" : "把当前设置存为方案")]),
            el(doc, "button", {
              type: "button",
              class: "pf-btn",
              onClick: () => openNewEditor()
            }, [createSvg(doc, ICONS.plus, 13), doc.createTextNode("手动新建")])
          ])
        ])
      );
    } else {
      for (const profile of state.profiles) {
        const isCurrentMatch = state.matched?.profile?.id === profile.id;
        const diff = state.previewSnapshot?.profileId === profile.id ? state.previewSnapshot.diff : typeof cachedDiff === "function" ? cachedDiff(profile, state.live) : null;
        const confirmingDelete = state.confirmDeleteId === profile.id;
        const badges = [];
        if (isCurrentMatch) {
          badges.push(el(doc, "span", { class: "pf-pill is-accent", text: "当前匹配" }));
        }
        if (diff) {
          if (diff.hasChanges) {
            badges.push(el(doc, "span", { class: "pf-pill is-warn", text: `${diff.changedCount} 项差异` }));
          } else {
            badges.push(el(doc, "span", { class: "pf-pill is-ok", text: "已一致" }));
          }
        }
        const card = el(doc, "div", { class: `pf-card${isCurrentMatch ? " is-matched" : ""}` }, [
          el(doc, "div", { class: "pf-card-head" }, [
            el(doc, "div", { class: "pf-card-title-group" }, [
              el(doc, "h4", { class: "pf-card-title", text: profile.name || "未命名预设" }),
              ...badges
            ]),
            el(doc, "span", {
              class: "pf-pill",
              text: profile.matchMode === "exact" ? "精确目录" : "目录及子目录"
            })
          ]),
          el(doc, "div", { class: "pf-path-line" }, [
            createSvg(doc, ICONS.folder, 12),
            el(doc, "span", { class: "pf-path-text", text: profile.directory || "未绑定目录", title: profile.directory })
          ]),
          profile.note ? el(doc, "p", { class: "pf-note", text: profile.note }) : null,
          renderProfileChips(doc, profile)
        ]);
        if (confirmingDelete) {
          card.append(
            el(doc, "div", { class: "pf-actions" }, [
              el(doc, "span", { class: "pf-error-text", text: "确认删除该预设？" }),
              el(doc, "span", { class: "pf-spacer" }),
              el(doc, "button", {
                type: "button",
                class: "pf-btn is-xs is-danger",
                text: "确认删除",
                onClick: () => void deleteProfile(profile.id)
              }),
              el(doc, "button", {
                type: "button",
                class: "pf-btn is-xs",
                text: "取消",
                onClick: () => {
                  state.confirmDeleteId = null;
                  notifyUI();
                }
              })
            ])
          );
        } else {
          card.append(
            el(doc, "div", { class: "pf-actions" }, [
              el(doc, "button", {
                type: "button",
                class: "pf-btn is-xs is-primary",
                text: "立即套用",
                onClick: () => openInspectView(profile.id, "apply")
              }),
              el(doc, "button", {
                type: "button",
                class: "pf-btn is-xs",
                text: "查看差异",
                onClick: () => openInspectView(profile.id, "diff")
              }),
              el(doc, "button", {
                type: "button",
                class: "pf-btn is-xs",
                text: "编辑",
                onClick: () => openEditEditor(profile.id)
              }),
              el(doc, "button", {
                type: "button",
                class: "pf-btn is-xs is-ghost",
                text: "复制",
                onClick: () => void duplicateProfile(profile.id)
              }),
              el(doc, "button", {
                type: "button",
                class: "pf-btn is-xs is-ghost-danger",
                text: "删除",
                onClick: () => {
                  state.confirmDeleteId = profile.id;
                  notifyUI();
                }
              })
            ])
          );
        }
        container.append(card);
      }
    }
    const historyDetails = el(doc, "details", { class: "pf-details" }, [
      el(doc, "summary", {}, [
        el(doc, "span", { text: `最近套用记录 (${state.history.length})` }),
        el(doc, "span", { class: "pf-hint", text: "展开查看" })
      ])
    ]);
    const historyBody = el(doc, "div", { class: "pf-details-body" });
    if (state.history.length === 0) {
      historyBody.append(el(doc, "p", { class: "pf-note", text: "尚未执行过预设套用。" }));
    } else {
      for (const item of state.history) {
        const tone = item.status === "ok" ? "is-ok" : item.status === "partial" ? "is-warn" : "is-danger";
        const statusLabel = item.status === "ok" ? "全部成功" : item.status === "conflict" ? "配置已变更，请重新比较" : item.status === "partial" ? "部分成功" : "执行失败";
        const row = el(doc, "div", { class: "pf-history-item" }, [
          el(doc, "div", { class: "pf-history-top" }, [
            el(doc, "strong", { text: item.profileName }),
            el(doc, "span", { class: `pf-pill ${tone}`, text: statusLabel })
          ]),
          el(doc, "div", { class: "pf-hint", text: `${formatDateTime(item.at)}${item.directory ? ` · ${displayBasename(item.directory)}` : ""}` })
        ]);
        if (Array.isArray(item.steps)) {
          for (const step of item.steps) {
            row.append(el(doc, "div", { class: "pf-hint", text: `· ${step.label}：${step.detail}` }));
          }
        }
        historyBody.append(row);
      }
      historyBody.append(
        el(doc, "div", { class: "pf-actions" }, [
          el(doc, "button", {
            type: "button",
            class: "pf-btn is-xs is-ghost",
            text: "清空记录",
            onClick: () => {
              state.history = [];
              void saveHistoryToStorage();
              notifyUI();
            }
          })
        ])
      );
    }
    historyDetails.append(historyBody);
    container.append(historyDetails);
  }
  function paintOptions(doc, select, options, value, placeholder) {
    if (!select.isConnected) return;
    const nodes = [el(doc, "option", { value: "", text: placeholder })];
    if (value && !state.modelIndex.has(value)) nodes.push(el(doc, "option", { value, text: `${value}（模型缺失）` }));
    for (const option of options) nodes.push(el(doc, "option", { value: option.key, text: option.label }));
    select.replaceChildren(...nodes);
    select.value = value;
  }
  function renderEditorView(doc, container, footer, observers) {
    const draft = state.draft;
    if (!draft) {
      state.view = "list";
      renderListView(doc, container);
      return;
    }
    const titleMap = {
      new: "新建工作区预设",
      edit: "编辑工作区预设",
      capture: "保存当前配置为预设"
    };
    container.append(
      el(doc, "div", { class: "pf-card-head" }, [
        el(doc, "button", {
          type: "button",
          class: "pf-btn is-xs is-ghost",
          onClick: () => {
            state.view = "list";
            state.draft = null;
            state.draftErrors = [];
            notifyUI();
          }
        }, [createSvg(doc, ICONS.back, 13), doc.createTextNode("返回列表")]),
        el(doc, "span", { class: "pf-card-title", text: titleMap[state.editorSource] || "编辑预设" }),
        el(doc, "button", {
          type: "button",
          class: "pf-btn is-xs",
          disabled: state.capturing,
          text: state.capturing ? "采集中…" : "重新采集",
          onClick: () => void captureCurrentConfigToEditor({ preserveIdentity: Boolean(state.editingId) })
        })
      ])
    );
    if (state.draftErrors.length > 0) {
      container.append(
        el(doc, "div", { class: "pf-banner is-danger", role: "alert" }, [
          el(doc, "div", { class: "pf-banner-head", text: "保存前请修正以下问题" }),
          ...state.draftErrors.map((msg) => el(doc, "div", { class: "pf-banner-msg", text: `· ${msg}` }))
        ])
      );
    }
    const basicCard = el(doc, "div", { class: "pf-card" });
    basicCard.append(el(doc, "h4", { class: "pf-card-title", text: "基本信息与目录绑定" }));
    const nameInput = el(doc, "input", {
      type: "text",
      class: "pf-input",
      value: draft.name,
      placeholder: "例如：Go 后端工程 / 前端 UI 项目",
      "aria-label": "预设名称",
      onInput: (e) => {
        draft.name = e.target.value;
      }
    });
    basicCard.append(el(doc, "div", { class: "pf-field" }, [
      el(doc, "label", { class: "pf-label", text: "预设名称 *" }),
      nameInput
    ]));
    const noteInput = el(doc, "textarea", {
      class: "pf-textarea",
      placeholder: "可选备注，说明适用场景或注意事项",
      "aria-label": "备注",
      onInput: (e) => {
        draft.note = e.target.value;
      }
    });
    noteInput.value = draft.note;
    basicCard.append(el(doc, "div", { class: "pf-field" }, [
      el(doc, "label", { class: "pf-label", text: "备注" }),
      noteInput
    ]));
    const dirInput = el(doc, "input", {
      type: "text",
      class: "pf-input pf-mono",
      value: draft.directory,
      placeholder: "/path/to/project",
      "aria-label": "绑定项目目录",
      onInput: (e) => {
        draft.directory = e.target.value;
      }
    });
    const dirActions = [
      el(doc, "button", {
        type: "button",
        class: "pf-btn is-xs",
        onClick: async () => {
          if (typeof ctx?.ui?.pickDirectory !== "function") {
            setNotice("warn", "当前宿主暂不支持系统目录选择器，请手动输入目录绝对路径。");
            return;
          }
          try {
            const picked = await ctx.ui.pickDirectory({
              title: "选择预设绑定的项目目录",
              defaultPath: draft.directory || state.activeCwd || void 0
            });
            if (!alive() || !picked || state.draft !== draft) return;
            draft.directory = picked;
            if (!draft.name.trim()) {
              const base = displayBasename(picked);
              if (base) draft.name = `${base} 预设`;
            }
            notifyUI();
          } catch (err) {
            if (alive()) setNotice("danger", `选择目录失败：${errorText(err)}`);
          }
        }
      }, [createSvg(doc, ICONS.folder, 12), doc.createTextNode("选择目录")])
    ];
    if (state.activeCwd) {
      dirActions.push(
        el(doc, "button", {
          type: "button",
          class: "pf-btn is-xs",
          text: "填入当前会话目录",
          title: state.activeCwd,
          onClick: () => {
            draft.directory = state.activeCwd;
            if (!draft.name.trim()) {
              const base = displayBasename(state.activeCwd);
              if (base) draft.name = `${base} 预设`;
            }
            notifyUI();
          }
        })
      );
    }
    basicCard.append(el(doc, "div", { class: "pf-field" }, [
      el(doc, "label", { class: "pf-label", text: "绑定项目目录（绝对路径）*" }),
      dirInput,
      el(doc, "div", { class: "pf-actions" }, dirActions)
    ]));
    const modeSelect = el(doc, "select", {
      class: "pf-select",
      "aria-label": "目录匹配模式",
      onChange: (e) => {
        draft.matchMode = e.target.value === "exact" ? "exact" : "prefix";
      }
    }, [
      el(doc, "option", { value: "prefix", text: "目录及子目录（prefix，最长前缀优先）" }),
      el(doc, "option", { value: "exact", text: "仅精确匹配该目录（exact，最高优先级）" })
    ]);
    modeSelect.value = draft.matchMode;
    basicCard.append(el(doc, "div", { class: "pf-field" }, [
      el(doc, "label", { class: "pf-label", text: "匹配方式" }),
      modeSelect
    ]));
    container.append(basicCard);
    const dmCard = el(doc, "div", { class: "pf-card" });
    dmCard.append(createSwitchButton(doc, ctx.ui?.kit, {
      checked: draft.applyDefaultModel,
      label: "套用默认模型",
      description: "切到这个项目时，同步切换默认主模型。",
      onChange: (checked) => {
        draft.applyDefaultModel = checked;
        if (checked && !draft.defaultModel) {
          draft.defaultModel = state.live?.defaultModel || state.models[0]?.key || "";
        }
        notifyUI();
      }
    }));
    if (draft.applyDefaultModel) {
      if (state.models.length > 0) {
        const opts = [el(doc, "option", { value: "", text: "请选择默认模型" })];
        const known = state.modelIndex.has(draft.defaultModel);
        if (draft.defaultModel && !known) {
          opts.push(el(doc, "option", {
            value: draft.defaultModel,
            text: `${draft.defaultModel}（当前模型目录未列出）`
          }));
        }
        for (const m of state.models) {
          opts.push(el(doc, "option", { value: m.key, text: m.label }));
        }
        const dmSelect = el(doc, "select", {
          class: "pf-select",
          "aria-label": "默认模型",
          onChange: (e) => {
            draft.defaultModel = e.target.value;
          }
        }, opts);
        const updateChoices = () => paintOptions(doc, dmSelect, state.models, draft.defaultModel, "请选择默认模型");
        observers.add(updateChoices);
        dmSelect.value = draft.defaultModel;
        dmCard.append(el(doc, "div", { class: "pf-field" }, [
          el(doc, "label", { class: "pf-label", text: "目标默认模型" }),
          dmSelect
        ]));
      } else {
        const dmInput = el(doc, "input", {
          type: "text",
          class: "pf-input pf-mono",
          value: draft.defaultModel,
          placeholder: "provider/model",
          "aria-label": "默认模型标识",
          onInput: (e) => {
            draft.defaultModel = e.target.value;
          }
        });
        dmCard.append(el(doc, "div", { class: "pf-field" }, [
          el(doc, "label", { class: "pf-label", text: "目标默认模型（模型目录未加载，可手填）" }),
          dmInput,
          state.modelsError ? el(doc, "span", { class: "pf-hint", text: `目录读取提示：${state.modelsError}` }) : null
        ]));
      }
    }
    container.append(dmCard);
    const isPoolV22 = draft.agentPool?.poolVersion === 2;
    const poolCard = el(doc, "div", { class: "pf-card" });
    poolCard.append(createSwitchButton(doc, ctx.ui?.kit, {
      checked: draft.applyAgentPool,
      label: "套用子助手模型与运行上限",
      description: isPoolV22 ? "按需调整候选模型、全局设置或运行上限，未改动的项目保持本机当前状态" : "同步候选模型与运行上限，不改动新版全局设置",
      onChange: (checked) => {
        draft.applyAgentPool = checked;
        notifyUI();
      }
    }));
    if (draft.applyAgentPool && isPoolV22) {
      const hadExplicitEntries = Array.isArray(draft.agentPool.entries);
      const entries = hadExplicitEntries ? draft.agentPool.entries : draft.agentPool.entries = [];
      const entriesMode = draft.agentPool.entriesMode === "replace" || draft.agentPool.entriesMode === "clear" || draft.agentPool.entriesMode === "keep" ? draft.agentPool.entriesMode : hadExplicitEntries ? entries.length === 0 ? "clear" : "replace" : "keep";
      draft.agentPool.entriesMode = entriesMode;
      const isClearPool = draft.agentPool.clearPool === true;
      poolCard.append(createSwitchButton(doc, ctx.ui?.kit, {
        checked: isClearPool,
        label: "清空整个模型池",
        description: "同时清空候选列表、跟随主模型、服务商列表和路由规则，不影响下方运行上限",
        onChange: (checked) => {
          draft.agentPool.clearPool = Boolean(checked);
          notifyUI();
        }
      }));
      if (isClearPool) {
        poolCard.append(el(doc, "p", {
          class: "pf-hint",
          text: "套用时会清空整个模型池，下方超时和最大步数仍可单独设置"
        }));
      } else {
        let syncRuleState = function() {
          const val = draft.agentPool.rule;
          if (typeof val !== "string") {
            rulePill.className = "pf-pill";
            rulePill.textContent = "保持当前";
            ruleHint.textContent = "不修改本机当前规则。";
            ruleClearBtn.style.display = "";
            ruleKeepBtn.style.display = "none";
          } else if (val === "") {
            rulePill.className = "pf-pill is-warn";
            rulePill.textContent = "将清除";
            ruleHint.textContent = "套用时将清空本机当前规则；点「保持当前」可不修改。";
            ruleClearBtn.style.display = "none";
            ruleKeepBtn.style.display = "";
          } else {
            rulePill.className = "pf-pill is-accent";
            rulePill.textContent = "将覆盖";
            ruleHint.textContent = "套用时将更新该规则。";
            ruleClearBtn.style.display = "";
            ruleKeepBtn.style.display = "";
          }
        };
        const modeSelect2 = el(doc, "select", {
          class: "pf-select",
          "aria-label": "候选模型处理方式",
          onChange: (e) => {
            const nextMode = e.target.value;
            draft.agentPool.entriesMode = nextMode;
            if (nextMode === "replace" && entries.length === 0) {
              const firstOpt = state.models[0];
              entries.push({
                rowId: nextId("pool"),
                key: firstOpt ? firstOpt.key : "",
                desc: ""
              });
            }
            notifyUI();
          }
        }, [
          el(doc, "option", { value: "keep", text: "保持当前候选" }),
          el(doc, "option", { value: "replace", text: "替换为下方候选" }),
          el(doc, "option", { value: "clear", text: "清空现有候选" })
        ]);
        modeSelect2.value = entriesMode;
        const entriesModeHint = entriesMode === "keep" ? "不改动本机当前候选列表，可单独调整下方设置和运行上限" : entriesMode === "clear" ? "套用时只清空本机候选列表，不影响跟随主模型、服务商列表和路由规则" : entries.length === 0 ? "请至少添加一个候选模型，或改选保持当前或清空现有候选" : entries.length === 1 ? "只设一个候选时会自动选用该模型" : "套用时会按下方顺序替换本机候选列表";
        poolCard.append(el(doc, "div", { class: "pf-field" }, [
          el(doc, "div", { class: "pf-inline-head" }, [
            el(doc, "span", {
              class: "pf-label",
              text: entriesMode === "replace" ? `候选模型（共 ${entries.length} 个）` : "候选模型"
            }),
            entriesMode === "replace" ? el(doc, "div", { class: "pf-actions" }, [
              el(doc, "button", {
                type: "button",
                class: "pf-btn is-xs",
                onClick: () => {
                  const used = new Set(entries.map((e) => String(e.key ?? "").trim()).filter(Boolean));
                  const nextOpt = state.models.find((m) => !used.has(m.key));
                  entries.push({
                    rowId: nextId("pool"),
                    key: nextOpt ? nextOpt.key : "",
                    desc: ""
                  });
                  notifyUI();
                }
              }, [createSvg(doc, ICONS.plus, 12), doc.createTextNode("添加候选")])
            ]) : null
          ]),
          modeSelect2,
          el(doc, "span", { class: "pf-hint", text: entriesModeHint })
        ]));
        if (entriesMode === "replace" && entries.length > 0) {
          const list = el(doc, "div", { class: "pf-sub-list" });
          entries.forEach((entry, index) => {
            const item = el(doc, "div", { class: "pf-sub-item" });
            const rowKey = entry.rowId || `${index}`;
            const moveBtns = [[-1, ICONS.up, "上移"], [1, ICONS.down, "下移"]].map(([offset, icon, label]) => {
              const btn = el(doc, "button", {
                type: "button",
                class: "pf-icon-btn",
                disabled: !entries[index + offset],
                "aria-label": `${label}候选 ${index + 1}`,
                title: label,
                onClick: () => {
                  const other = index + offset;
                  if (!entries[other]) return;
                  [entries[index], entries[other]] = [entries[other], entries[index]];
                  v2EntryFocus = { row: rowKey, offset: entries[other + offset] ? offset : -offset };
                  notifyUI();
                }
              }, [createSvg(doc, icon, 12)]);
              if (v2EntryFocus?.row === rowKey && v2EntryFocus.offset === offset) {
                v2EntryFocus = null;
                queueMicrotask(() => {
                  if (btn.isConnected) btn.focus();
                });
              }
              return btn;
            });
            const head = el(doc, "div", { class: "pf-sub-item-head" }, [
              el(doc, "div", { class: "pf-card-title-group" }, [
                el(doc, "span", { class: "pf-rank", text: `#${index + 1}` }),
                el(doc, "span", { class: "pf-hint", text: "无全局档位，思考档仅作用于此项" })
              ]),
              el(doc, "div", { class: "pf-actions" }, [
                ...moveBtns,
                el(doc, "button", {
                  type: "button",
                  class: "pf-icon-btn is-danger",
                  "aria-label": `移除候选 ${index + 1}`,
                  title: "移除",
                  onClick: () => {
                    customEffortEntries.delete(entry);
                    entries.splice(index, 1);
                    notifyUI();
                  }
                }, [createSvg(doc, ICONS.trash, 12)])
              ])
            ]);
            item.append(head);
            if (state.models.length > 0) {
              const opts = [el(doc, "option", { value: "", text: "选择模型" })];
              const known = state.modelIndex.has(entry.key);
              if (entry.key && !known) {
                opts.push(el(doc, "option", { value: entry.key, text: `${entry.key}（目录未列出）` }));
              }
              for (const m of state.models) {
                opts.push(el(doc, "option", { value: m.key, text: m.label }));
              }
              const sel = el(doc, "select", {
                class: "pf-select",
                "aria-label": `第 ${index + 1} 个子代理候选`,
                onChange: (e) => {
                  entry.key = e.target.value;
                }
              }, opts);
              observers.add(() => paintOptions(doc, sel, state.models, entry.key, "选择模型"));
              sel.value = entry.key;
              item.append(sel);
            } else {
              item.append(el(doc, "input", {
                type: "text",
                class: "pf-input pf-mono",
                value: entry.key,
                placeholder: "模型标识（如 provider/model）",
                "aria-label": `第 ${index + 1} 个子代理候选`,
                onInput: (e) => {
                  entry.key = e.target.value;
                }
              }));
            }
            item.append(el(doc, "input", {
              type: "text",
              class: "pf-input",
              value: entry.desc,
              placeholder: "用途说明（例如：代码审查 / 日常实现）",
              "aria-label": `第 ${index + 1} 个候选用途说明`,
              onInput: (e) => {
                entry.desc = e.target.value;
              }
            }));
            const effortMode = typeof entry.effort !== "string" ? "inherit" : entry.effort === "" && !customEffortEntries.has(entry) ? "clear" : "custom";
            const effortHint = el(doc, "span", { class: "pf-hint" });
            const syncEffortHint = (mode) => {
              if (mode === "inherit") effortHint.textContent = "沿用该模型当前档位。";
              else if (mode === "clear") effortHint.textContent = "套用时清除该项思考档位。";
              else effortHint.textContent = String(entry.effort ?? "").trim() ? "套用时设为指定档位（仅作用于此项）。" : "留空将清除该项思考档位。";
            };
            syncEffortHint(effortMode);
            const effortInput = el(doc, "input", {
              type: "text",
              class: "pf-input pf-mono",
              value: typeof entry.effort === "string" ? entry.effort : "",
              placeholder: "如 low / medium / high / 自定义",
              "aria-label": `第 ${index + 1} 个候选思考档位`,
              onInput: (e) => {
                entry.effort = e.target.value;
                syncEffortHint("custom");
              }
            });
            const effortModeSelect = el(doc, "select", {
              class: "pf-select",
              "aria-label": `第 ${index + 1} 个候选思考档位策略`,
              onChange: (e) => {
                const mode = e.target.value;
                if (mode === "inherit") {
                  customEffortEntries.delete(entry);
                  delete entry.effort;
                } else if (mode === "clear") {
                  customEffortEntries.delete(entry);
                  entry.effort = "";
                } else {
                  customEffortEntries.add(entry);
                  if (typeof entry.effort !== "string") entry.effort = "";
                  v2EntryFocus = { row: rowKey, effortInput: true };
                }
                notifyUI();
              }
            }, [
              el(doc, "option", { value: "inherit", text: "沿用当前" }),
              el(doc, "option", { value: "clear", text: "清除档位" }),
              el(doc, "option", { value: "custom", text: "指定档位" })
            ]);
            effortModeSelect.value = effortMode;
            if (v2EntryFocus?.row === rowKey && v2EntryFocus.effortInput && effortMode === "custom") {
              v2EntryFocus = null;
              queueMicrotask(() => {
                if (effortInput.isConnected) effortInput.focus();
              });
            }
            const effortRow = el(doc, "div", {
              class: `pf-effort-row${effortMode === "custom" ? "" : " is-single"}`
            }, effortMode === "custom" ? [effortModeSelect, effortInput] : [effortModeSelect]);
            item.append(el(doc, "div", { class: "pf-field" }, [
              el(doc, "span", { class: "pf-label", text: "思考档位（单项）" }),
              effortRow,
              effortHint
            ]));
            list.append(item);
          });
          poolCard.append(list);
        }
        const globals = el(doc, "div", { class: "pf-sub-section" });
        const followHint = el(doc, "span", { class: "pf-hint" });
        const syncFollowHint = () => {
          if (typeof draft.agentPool.followMain !== "boolean") followHint.textContent = "不修改本机当前设置。";
          else if (draft.agentPool.followMain) followHint.textContent = "套用时将开启跟随主模型。";
          else followHint.textContent = "套用时将关闭跟随主模型。";
        };
        syncFollowHint();
        const followSelect = el(doc, "select", {
          class: "pf-select",
          "aria-label": "跟随主模型",
          onChange: (e) => {
            if (e.target.value === "true") {
              draft.agentPool.followMain = true;
            } else if (e.target.value === "false") {
              draft.agentPool.followMain = false;
            } else {
              delete draft.agentPool.followMain;
            }
            syncFollowHint();
          }
        }, [
          el(doc, "option", { value: "", text: "保持当前（不修改）" }),
          el(doc, "option", { value: "true", text: "开启" }),
          el(doc, "option", { value: "false", text: "关闭" })
        ]);
        followSelect.value = typeof draft.agentPool.followMain === "boolean" ? String(draft.agentPool.followMain) : "";
        globals.append(el(doc, "div", { class: "pf-field" }, [
          el(doc, "label", { class: "pf-label", text: "跟随主模型" }),
          followSelect,
          followHint
        ]));
        const providersVal = draft.agentPool.providers;
        const hasProviders = Array.isArray(providersVal);
        const providersLabel = !hasProviders ? "服务商列表（保持当前）" : providersVal.length === 0 ? "服务商列表（将清空）" : `服务商列表（共 ${providersVal.length} 项，有序）`;
        const providerActions = [
          el(doc, "button", {
            type: "button",
            class: "pf-btn is-xs",
            onClick: () => {
              if (!Array.isArray(draft.agentPool.providers)) draft.agentPool.providers = [];
              draft.agentPool.providers.push("");
              notifyUI();
            }
          }, [createSvg(doc, ICONS.plus, 12), doc.createTextNode("添加")])
        ];
        if (!hasProviders || providersVal.length > 0) {
          providerActions.push(el(doc, "button", {
            type: "button",
            class: "pf-btn is-xs is-ghost-danger",
            text: hasProviders ? "清空" : "清空列表",
            onClick: () => {
              draft.agentPool.providers = [];
              notifyUI();
            }
          }));
        }
        if (hasProviders) {
          providerActions.push(el(doc, "button", {
            type: "button",
            class: "pf-btn is-xs is-ghost",
            text: "保持当前",
            onClick: () => {
              delete draft.agentPool.providers;
              notifyUI();
            }
          }));
        }
        const providersWrap = el(doc, "div", { class: "pf-field" }, [
          el(doc, "div", { class: "pf-inline-head" }, [
            el(doc, "span", { class: "pf-label", text: providersLabel }),
            el(doc, "div", { class: "pf-actions" }, providerActions)
          ])
        ]);
        if (hasProviders && providersVal.length > 0) {
          const providerList = el(doc, "div", { class: "pf-sub-list" });
          providersVal.forEach((pid, idx) => {
            const pInput = el(doc, "input", {
              type: "text",
              class: "pf-input pf-mono",
              value: typeof pid === "string" ? pid : "",
              placeholder: "服务商 ID",
              "aria-label": `服务商第 ${idx + 1} 项`,
              onInput: (e) => {
                providersVal[idx] = e.target.value;
              }
            });
            const pMoveBtns = [[-1, ICONS.up, "上移"], [1, ICONS.down, "下移"]].map(([offset, icon, label]) => {
              const btn = el(doc, "button", {
                type: "button",
                class: "pf-icon-btn",
                disabled: idx + offset < 0 || idx + offset >= providersVal.length,
                "aria-label": `${label}服务商 ${idx + 1}`,
                title: label,
                onClick: () => {
                  const other = idx + offset;
                  if (other < 0 || other >= providersVal.length) return;
                  [providersVal[idx], providersVal[other]] = [providersVal[other], providersVal[idx]];
                  providerFocus = { idx: other, offset: other + offset >= 0 && other + offset < providersVal.length ? offset : -offset };
                  notifyUI();
                }
              }, [createSvg(doc, icon, 12)]);
              if (providerFocus?.idx === idx && providerFocus.offset === offset) {
                providerFocus = null;
                queueMicrotask(() => {
                  if (btn.isConnected) btn.focus();
                });
              }
              return btn;
            });
            providerList.append(el(doc, "div", { class: "pf-provider-row" }, [
              el(doc, "span", { class: "pf-rank", text: `#${idx + 1}` }),
              pInput,
              ...pMoveBtns,
              el(doc, "button", {
                type: "button",
                class: "pf-icon-btn is-danger",
                "aria-label": `移除服务商 ${idx + 1}`,
                title: "移除",
                onClick: () => {
                  providersVal.splice(idx, 1);
                  notifyUI();
                }
              }, [createSvg(doc, ICONS.trash, 12)])
            ]));
          });
          providersWrap.append(providerList);
        } else {
          providersWrap.append(el(doc, "span", {
            class: "pf-hint",
            text: hasProviders ? "套用时将清空本机服务商列表。" : "不修改本机当前服务商列表。"
          }));
        }
        globals.append(providersWrap);
        const rulePill = el(doc, "span", { class: "pf-pill" });
        const ruleHint = el(doc, "span", { class: "pf-hint" });
        const ruleClearBtn = el(doc, "button", { type: "button", class: "pf-btn is-xs is-ghost-danger", text: "清空规则" });
        const ruleKeepBtn = el(doc, "button", { type: "button", class: "pf-btn is-xs is-ghost", text: "保持当前" });
        const ruleInput = el(doc, "textarea", {
          class: "pf-textarea pf-mono",
          rows: "2",
          placeholder: "留空不改；输入即替换",
          "aria-label": "子代理路由规则",
          onInput: (e) => {
            draft.agentPool.rule = e.target.value;
            syncRuleState();
          }
        });
        ruleInput.value = typeof draft.agentPool.rule === "string" ? draft.agentPool.rule : "";
        ruleClearBtn.addEventListener("click", () => {
          draft.agentPool.rule = "";
          ruleInput.value = "";
          syncRuleState();
        });
        ruleKeepBtn.addEventListener("click", () => {
          delete draft.agentPool.rule;
          ruleInput.value = "";
          syncRuleState();
        });
        syncRuleState();
        globals.append(el(doc, "div", { class: "pf-field" }, [
          el(doc, "div", { class: "pf-inline-head" }, [
            el(doc, "div", { class: "pf-card-title-group" }, [
              el(doc, "span", { class: "pf-label", text: "路由规则" }),
              rulePill
            ]),
            el(doc, "div", { class: "pf-actions" }, [ruleClearBtn, ruleKeepBtn])
          ]),
          ruleInput,
          ruleHint
        ]));
        poolCard.append(globals);
      }
    } else if (draft.applyAgentPool) {
      const hasV1Entries = Array.isArray(draft.agentPool.entries);
      const entries = hasV1Entries ? draft.agentPool.entries : [];
      const effectiveDefault = resolveEffectiveDefaultModel(entries, draft.agentPool.defaultModel);
      poolCard.append(
        el(doc, "div", { class: "pf-card-head" }, [
          el(doc, "span", {
            class: "pf-label",
            text: !hasV1Entries ? "未包含候选列表，保持本机当前设置不变" : entries.length === 0 ? "候选列表为空，套用时将清空候选" : `候选列表（共 ${entries.length} 个模型）`
          }),
          el(doc, "div", { class: "pf-actions" }, [
            el(doc, "button", {
              type: "button",
              class: "pf-btn is-xs",
              onClick: () => {
                const targetEntries = Array.isArray(draft.agentPool.entries) ? draft.agentPool.entries : draft.agentPool.entries = [];
                const used = new Set(targetEntries.map((e) => e.key.trim()).filter(Boolean));
                const nextOpt = state.models.find((m) => !used.has(m.key));
                targetEntries.push({
                  rowId: nextId("pool"),
                  key: nextOpt ? nextOpt.key : "",
                  desc: ""
                });
                if (!draft.agentPool.defaultModel && nextOpt) {
                  draft.agentPool.defaultModel = nextOpt.key;
                }
                notifyUI();
              }
            }, [createSvg(doc, ICONS.plus, 12), doc.createTextNode("添加模型")]),
            hasV1Entries && entries.length > 0 ? el(doc, "button", {
              type: "button",
              class: "pf-btn is-xs is-ghost-danger",
              text: "清空",
              onClick: () => {
                draft.agentPool.entries = [];
                draft.agentPool.defaultModel = "";
                notifyUI();
              }
            }) : null
          ])
        ])
      );
      if (entries.length > 0) {
        const list = el(doc, "div", { class: "pf-sub-list" });
        entries.forEach((entry, index) => {
          const isDef = Boolean(entry.key.trim()) && entry.key.trim() === effectiveDefault;
          const item = el(doc, "div", { class: "pf-sub-item" });
          const head = el(doc, "div", { class: "pf-sub-item-head" }, [
            el(doc, "div", { class: "pf-card-title-group" }, [
              el(doc, "span", { class: "pf-rank", text: `#${index + 1}` }),
              isDef ? el(doc, "span", { class: "pf-pill is-accent", text: "默认子代理" }) : el(doc, "button", {
                type: "button",
                class: "pf-btn is-xs is-ghost",
                disabled: !entry.key.trim(),
                text: "设为默认",
                onClick: () => {
                  draft.agentPool.defaultModel = entry.key.trim();
                  notifyUI();
                }
              })
            ]),
            el(doc, "div", { class: "pf-actions" }, [
              el(doc, "button", {
                type: "button",
                class: "pf-icon-btn",
                disabled: index === 0,
                "aria-label": "上移优先级",
                title: "上移",
                onClick: () => {
                  if (index === 0) return;
                  const tmp = entries[index - 1];
                  entries[index - 1] = entries[index];
                  entries[index] = tmp;
                  notifyUI();
                }
              }, [createSvg(doc, ICONS.up, 12)]),
              el(doc, "button", {
                type: "button",
                class: "pf-icon-btn",
                disabled: index === entries.length - 1,
                "aria-label": "下移优先级",
                title: "下移",
                onClick: () => {
                  if (index >= entries.length - 1) return;
                  const tmp = entries[index + 1];
                  entries[index + 1] = entries[index];
                  entries[index] = tmp;
                  notifyUI();
                }
              }, [createSvg(doc, ICONS.down, 12)]),
              el(doc, "button", {
                type: "button",
                class: "pf-icon-btn is-danger",
                "aria-label": "移除模型",
                title: "移除",
                onClick: () => {
                  entries.splice(index, 1);
                  if (draft.agentPool.defaultModel === entry.key.trim()) {
                    draft.agentPool.defaultModel = entries[0]?.key?.trim() || "";
                  }
                  notifyUI();
                }
              }, [createSvg(doc, ICONS.trash, 12)])
            ])
          ]);
          item.append(head);
          if (state.models.length > 0) {
            const opts = [el(doc, "option", { value: "", text: "选择模型" })];
            const known = state.modelIndex.has(entry.key);
            if (entry.key && !known) {
              opts.push(el(doc, "option", { value: entry.key, text: `${entry.key}（目录未列出）` }));
            }
            for (const m of state.models) {
              opts.push(el(doc, "option", { value: m.key, text: m.label }));
            }
            const sel = el(doc, "select", {
              class: "pf-select",
              "aria-label": `第 ${index + 1} 位子代理模型`,
              onChange: (e) => {
                const wasDef = entry.key.trim() && entry.key.trim() === effectiveDefault;
                entry.key = e.target.value;
                if (wasDef) draft.agentPool.defaultModel = entry.key.trim();
                notifyUI();
              }
            }, opts);
            observers.add(() => paintOptions(doc, sel, state.models, entry.key, "选择模型"));
            sel.value = entry.key;
            item.append(sel);
          } else {
            item.append(el(doc, "input", {
              type: "text",
              class: "pf-input pf-mono",
              value: entry.key,
              placeholder: "provider/model",
              "aria-label": `第 ${index + 1} 位子代理模型`,
              onInput: (e) => {
                entry.key = e.target.value;
              }
            }));
          }
          item.append(el(doc, "input", {
            type: "text",
            class: "pf-input",
            value: entry.desc,
            placeholder: "用途说明（例如：代码审查 / 日常实现）",
            "aria-label": "模型用途说明",
            onInput: (e) => {
              entry.desc = e.target.value;
            }
          }));
          list.append(item);
        });
        poolCard.append(list);
      }
    }
    if (draft.applyAgentPool) {
      const timeoutHintEl = el(doc, "span", { class: "pf-hint" });
      const updateTimeoutHint = () => {
        const parsed = parseTimeout(draft.agentPool.timeoutText);
        const clear = draft.agentPool.clearTimeout || draft.agentPool.timeoutTextAtOpen;
        timeoutHintEl.textContent = parsed.error ?? (parsed.value ? `将设为 ${formatTimeout(parsed.value)}（${parsed.value} 毫秒）。` : clear ? "套用时将清除当前超时设置。" : "留空时保留当前超时设置。");
      };
      updateTimeoutHint();
      const timeoutInput = el(doc, "input", {
        type: "text",
        class: "pf-input",
        value: draft.agentPool.timeoutText,
        placeholder: "例如 1.5s 或 1501ms",
        "aria-label": "子代理超时",
        onInput: (e) => {
          draft.agentPool.timeoutText = e.target.value;
          updateTimeoutHint();
        }
      });
      const timeoutRangeHint = el(doc, "span", { class: "pf-hint", text: timeoutRange });
      const stepsInput = el(doc, "input", {
        type: "number",
        class: "pf-input",
        min: String(STEPS_MIN),
        max: String(STEPS_MAX),
        step: "1",
        value: draft.agentPool.maxStepsText,
        placeholder: "如 200（留空不改）",
        "aria-label": "单轮最大步数",
        onInput: (e) => {
          draft.agentPool.maxStepsText = e.target.value;
        }
      });
      poolCard.append(el(doc, "div", { class: "pf-grid-2" }, [
        el(doc, "div", { class: "pf-field" }, [
          el(doc, "label", { class: "pf-label", text: "子代理超时（秒）" }),
          timeoutInput,
          timeoutRangeHint,
          timeoutHintEl
        ]),
        el(doc, "div", { class: "pf-field" }, [
          el(doc, "label", { class: "pf-label", text: "单轮最大步数" }),
          stepsInput,
          el(doc, "span", { class: "pf-hint", text: `范围 ${STEPS_MIN}–${STEPS_MAX} 步，留空不改。` })
        ])
      ]));
    }
    container.append(poolCard);
    const rulesCard = el(doc, "div", { class: "pf-card" });
    rulesCard.append(createSwitchButton(doc, ctx.ui?.kit, {
      checked: draft.applyRules,
      label: "套用工具权限与危险命令拦截",
      description: "同步切换工具权限和危险命令拦截。",
      onChange: (checked) => {
        draft.applyRules = checked;
        notifyUI();
      }
    }));
    if (draft.applyRules) {
      let updateSimulation = function() {
        const match = simulateRules(draft.rules, state.ruleSimulation);
        simulationRows.forEach((row, index) => row.classList.toggle("is-rule-match", match?.index === index));
        simulationMessage.textContent = !match ? "从上往下，先匹配的规则生效。" : match.error ? `第 ${match.error.position + 1} 个字符：${match.error.message}` : match.index < 0 ? "未命中，交由宿主权限流程。" : `命中第 ${match.index + 1} 条 · ${{ allow: "放行", ask: "确认", deny: "拦截" }[match.decision]}`;
      };
      rulesCard.append(createSwitchButton(doc, ctx.ui?.kit, {
        checked: draft.dangerousCommandGuard,
        label: "启用危险命令防护",
        description: "对高危 Shell 命令先拦截询问，不静默放行。",
        onChange: (checked) => {
          draft.dangerousCommandGuard = checked;
          notifyUI();
        }
      }));
      rulesCard.append(el(doc, "div", { class: "pf-card-head" }, [
        el(doc, "span", { class: "pf-label", text: `权限规则列表（${draft.rules.length} 条）` }),
        el(doc, "button", {
          type: "button",
          class: "pf-btn is-xs",
          onClick: () => {
            draft.rules.push({
              rowId: nextId("rule"),
              decision: "ask",
              scope: "project",
              pattern: "",
              reason: "",
              rest: {}
            });
            notifyUI();
          }
        }, [createSvg(doc, ICONS.plus, 12), doc.createTextNode("添加规则")])
      ]));
      const simulationMessage = el(doc, "p", { class: "pf-hint", role: "status" });
      const simulationRows = [];
      if (draft.rules.length === 0) {
        rulesCard.append(el(doc, "p", { class: "pf-hint", text: "规则列表为空（套用时将清空自定义规则，仅保留防护开关设置）。" }));
      } else {
        const rulesList = el(doc, "div", { class: "pf-sub-list" });
        draft.rules.forEach((rule, idx) => {
          const row = el(doc, "div", { class: "pf-sub-item" });
          simulationRows.push(row);
          const decSelect = el(doc, "select", {
            class: "pf-select",
            "aria-label": `规则 ${idx + 1} 决策`,
            onChange: (e) => {
              rule.decision = e.target.value;
              updateSimulation();
            }
          }, DECISIONS.map((d) => el(doc, "option", { value: d.value, text: d.label })));
          decSelect.value = rule.decision;
          const scopeSelect = el(doc, "select", {
            class: "pf-select",
            "aria-label": `规则 ${idx + 1} 作用域`,
            onChange: (e) => {
              rule.scope = e.target.value;
              updateSimulation();
            }
          }, SCOPES.map((s) => el(doc, "option", { value: s.value, text: s.label })));
          scopeSelect.value = rule.scope;
          const topControls = el(doc, "div", { class: "pf-input-row" }, [
            decSelect,
            scopeSelect,
            ...[[-1, "上移"], [1, "下移"]].map(([offset, label]) => {
              const button = el(doc, "button", {
                type: "button",
                class: "pf-btn is-xs",
                text: label,
                "aria-label": `${label}规则 ${idx + 1}`,
                disabled: !draft.rules[idx + offset],
                onClick: () => {
                  const other = idx + offset;
                  [draft.rules[idx], draft.rules[other]] = [draft.rules[other], draft.rules[idx]];
                  state.ruleFocus = { row: rule.rowId, offset: draft.rules[other + offset] ? offset : -offset };
                  notifyUI();
                }
              });
              if (state.ruleFocus?.row === rule.rowId && state.ruleFocus.offset === offset) {
                state.ruleFocus = null;
                queueMicrotask(() => {
                  if (button.isConnected) button.focus();
                });
              }
              return button;
            }),
            el(doc, "button", {
              type: "button",
              class: "pf-icon-btn is-danger",
              "aria-label": "删除规则",
              title: "删除规则",
              onClick: () => {
                draft.rules.splice(idx, 1);
                notifyUI();
              }
            }, [createSvg(doc, ICONS.trash, 12)])
          ]);
          const patternErrEl = el(doc, "span", { class: "pf-error-text" });
          const syncPatternErr = () => {
            const issue = rule.pattern.trim() ? validateRulePattern(rule.pattern) : "";
            patternErrEl.textContent = issue || "";
            patternErrEl.style.display = issue ? "" : "none";
          };
          syncPatternErr();
          const patternInput = el(doc, "input", {
            type: "text",
            class: "pf-input pf-mono",
            value: rule.pattern,
            placeholder: "工具名或匹配式，如 Shell(git push*)",
            "aria-label": `规则 ${idx + 1} 匹配模式`,
            onInput: (e) => {
              rule.pattern = e.target.value;
              syncPatternErr();
              updateSimulation();
            }
          });
          const reasonInput = el(doc, "input", {
            type: "text",
            class: "pf-input",
            value: rule.reason,
            placeholder: "原因说明（可选）",
            "aria-label": `规则 ${idx + 1} 原因`,
            onInput: (e) => {
              rule.reason = e.target.value;
            }
          });
          row.append(topControls, patternInput, patternErrEl, reasonInput);
          rulesList.append(row);
        });
        rulesCard.append(rulesList);
      }
      rulesCard.append(el(doc, "label", { class: "pf-field" }, [
        el(doc, "span", { class: "pf-label", text: "试一试权限规则" }),
        el(doc, "input", {
          type: "text",
          class: "pf-input",
          value: state.ruleSimulation || "",
          placeholder: "例如 write(src/index.js)",
          "aria-label": "模拟命令或工具调用",
          onInput: (event) => {
            state.ruleSimulation = event.target.value;
            updateSimulation();
          }
        }),
        simulationMessage
      ]));
      updateSimulation();
    }
    container.append(rulesCard);
    footer.append(
      el(doc, "button", {
        type: "button",
        class: "pf-btn",
        text: "取消",
        onClick: () => {
          state.view = "list";
          state.draft = null;
          state.draftErrors = [];
          notifyUI();
        }
      }),
      el(doc, "button", {
        type: "button",
        class: "pf-btn is-primary",
        text: state.savingDraft === draft ? "保存中…" : state.editingId ? "保存修改" : "保存预设",
        "data-pf-save": "true",
        disabled: state.savingDraft === draft,
        onClick: () => void saveDraftProfile()
      })
    );
  }
  const { renderInspectView } = createPreview({
    state,
    renderListView,
    formatModelLabel,
    notifyUI,
    evaluateWorkspace,
    executeProfileApply,
    retryWithLatestBaseline,
    openEditEditor
  });
  function renderRightPanel(container) {
    const doc = container.ownerDocument || document;
    const host = doc.createElement("div");
    host.setAttribute("data-ekdp-profiles-panel", "true");
    host.style.display = "flex";
    host.style.flexDirection = "column";
    host.style.flex = "1 1 auto";
    host.style.minHeight = "0";
    host.style.height = "100%";
    host.classList.add("ekdp-profiles-panel");
    const style = doc.createElement("style");
    style.textContent = profiles_default;
    const shell = doc.createElement("div");
    shell.className = "pf-shell ekdp-p-root";
    const head = doc.createElement("header");
    head.className = "pf-head";
    const scroll = doc.createElement("div");
    scroll.className = "pf-scroll";
    const footer = doc.createElement("footer");
    footer.className = "pf-footer";
    const noticeHost = el(doc, "div", { class: "pf-notice-host" });
    shell.append(head, noticeHost, scroll, footer);
    host.append(style, shell);
    container.append(host);
    const stopTheme = observeTheme(ctx, host);
    const modelObservers = /* @__PURE__ */ new Set();
    const refreshChoices = () => {
      for (const update of modelObservers) update();
    };
    state.modelChoiceObservers.add(refreshChoices);
    let renderedView;
    let renderedDraft;
    let historyOpen = false;
    function clearRenderedControls() {
      for (const control of scroll.querySelectorAll("[data-pf-kit-switch]")) control.dispose?.();
      modelObservers.clear();
    }
    function draw(reason) {
      if (!alive()) return;
      if (reason === "notice" || reason === void 0) paintNotice();
      if (reason === "notice") return;
      if (reason === "background" && state.view === "edit" && renderedView === "edit" && renderedDraft === state.draft) {
        const save = footer.querySelector("[data-pf-save]");
        if (save) {
          save.disabled = state.savingDraft === state.draft;
          save.textContent = save.disabled ? "保存中…" : state.editingId ? "保存修改" : "保存预设";
        }
        return;
      }
      clearRenderedControls();
      const scrollTop = renderedView === state.view ? scroll.scrollTop : 0;
      const oldHistory = scroll.querySelector(".pf-details");
      if (oldHistory) historyOpen = oldHistory.open;
      renderedView = state.view;
      renderedDraft = state.draft;
      const subText = state.activeCwd ? `当前：${displayBasename(state.activeCwd)}` : `${state.profiles.length} 个项目方案`;
      const headLeft = el(doc, "div", { class: "pf-head-left" }, [
        el(doc, "span", { class: "pf-head-icon" }, [createSvg(doc, ICONS.layers, 16)]),
        el(doc, "div", { class: "pf-title-wrap" }, [
          el(doc, "h3", { class: "pf-title", text: "项目配置方案" }),
          el(doc, "span", { class: "pf-sub", text: subText, title: state.activeCwd || "" }),
          el(doc, "p", { class: "pf-hint", text: "把这套模型和权限存给这个项目，下次打开可一键恢复。" })
        ])
      ]);
      const headActions = el(doc, "div", { class: "pf-head-actions" }, [
        el(doc, "button", {
          type: "button",
          class: "pf-icon-btn",
          title: "刷新当前项目与本机设置",
          "aria-label": "刷新当前项目与本机设置",
          disabled: state.liveLoading,
          onClick: () => void evaluateWorkspace({ refreshLive: true, silent: false })
        }, [createSvg(doc, ICONS.refresh, 13)]),
        state.view === "list" ? el(doc, "button", {
          type: "button",
          class: "pf-btn is-xs",
          disabled: state.capturing,
          title: "把当前设置存为新方案",
          onClick: () => void captureCurrentConfigToEditor()
        }, [createSvg(doc, ICONS.camera, 12), doc.createTextNode(state.capturing ? "读取中…" : "存当前设置")]) : null,
        state.view === "list" ? el(doc, "button", {
          type: "button",
          class: "pf-btn is-xs is-primary",
          onClick: () => openNewEditor()
        }, [createSvg(doc, ICONS.plus, 12), doc.createTextNode("新建")]) : null
      ]);
      head.replaceChildren(headLeft, headActions);
      scroll.replaceChildren();
      footer.replaceChildren();
      if (state.view === "edit") {
        renderEditorView(doc, scroll, footer, modelObservers);
      } else if (state.view === "inspect") {
        renderInspectView(doc, scroll, footer);
      } else {
        renderListView(doc, scroll);
      }
      footer.style.display = footer.childNodes.length > 0 ? "" : "none";
      const history = scroll.querySelector(".pf-details");
      if (history) history.open = historyOpen;
      scroll.scrollTop = scrollTop;
    }
    function paintNotice() {
      noticeHost.replaceChildren();
      if (state.notice) {
        const toneClass = state.notice.tone === "ok" ? "is-ok" : state.notice.tone === "warn" ? "is-warn" : "is-danger";
        noticeHost.append(
          el(doc, "div", { class: `pf-banner ${toneClass}`, role: state.notice.tone === "danger" ? "alert" : "status" }, [
            el(doc, "div", { class: "pf-banner-head" }, [
              el(doc, "span", { text: state.notice.text }),
              el(doc, "button", {
                type: "button",
                class: "pf-icon-btn",
                "aria-label": "关闭提示",
                onClick: () => {
                  state.notice = null;
                  notifyUI("notice");
                }
              }, [createSvg(doc, ICONS.close, 12)])
            ])
          ])
        );
      }
    }
    panelRenderers.add(draw);
    draw();
    return () => {
      clearRenderedControls();
      panelRenderers.delete(draw);
      state.modelChoiceObservers.delete(refreshChoices);
      stopTheme();
      host.remove();
    };
  }
  return { renderRightPanel };
}

// plugins/profiles-src/src/entry/renderer.js
async function activate(ctx) {
  let disposed = false;
  let panelHandle = null;
  let floatingHandle = null;
  let floatingRender = null;
  let evalTimer = null;
  let noticeTimer = null;
  let evalSeq = 0;
  let liveFetchSeq = 0;
  let modelFetchSeq = 0;
  let draftEpoch = 0;
  let inspectEpoch = 0;
  let liveRead = null;
  const panelRenderers = /* @__PURE__ */ new Set();
  const subscriptions = [];
  let configChannel;
  const registeredCommands = [];
  const ignoredSessionKeys = /* @__PURE__ */ new Set();
  const ignoredDirKeys = /* @__PURE__ */ new Map();
  const state = {
    profiles: [],
    settings: { autoPrompt: true },
    history: [],
    models: [],
    modelIndex: /* @__PURE__ */ new Map(),
    modelChoiceObservers: /* @__PURE__ */ new Set(),
    settingsSaving: false,
    modelsError: null,
    live: null,
    liveLoading: false,
    liveError: null,
    liveFetchCwd: "",
    activeSessionId: getActiveSessionId(ctx),
    activeCwd: "",
    matched: null,
    matchedDiff: null,
    view: "list",
    editingId: null,
    editorSource: "new",
    draft: null,
    draftErrors: [],
    confirmDeleteId: null,
    inspectProfileId: null,
    inspectMode: "diff",
    previewSnapshot: null,
    applyRun: null,
    lastRollback: null,
    confirmRollback: false,
    notice: null,
    capturing: false
  };
  const storage = createProfileStorage(ctx.storage, normalizeProfile, () => !disposed);
  const diffByProfile = /* @__PURE__ */ new WeakMap();
  function cachedDiff(profile, live) {
    if (!profile || !live) return null;
    const revision = JSON.stringify([live.defaultModel, live.pool?.poolVersion, live.pool?.revision, live.rules?.revision]);
    const previous = diffByProfile.get(profile);
    if (previous && (previous.live === live || live.pool?.revision && live.rules?.revision && previous.revision === revision)) return previous.diff;
    const diff = computeProfileDiff(profile, live);
    diffByProfile.set(profile, { live, revision, diff });
    return diff;
  }
  function setNotice(tone, text, ttlMs = 4500) {
    if (noticeTimer) {
      clearTimeout(noticeTimer);
      noticeTimer = null;
    }
    state.notice = text ? { tone, text } : null;
    notifyUI("notice");
    if (text && ttlMs > 0) {
      noticeTimer = setTimeout(() => {
        noticeTimer = null;
        if (disposed) return;
        state.notice = null;
        notifyUI("notice");
      }, ttlMs);
    }
  }
  async function loadStorage() {
    if (disposed || !ctx.storage?.get) return;
    const [profiles, settings, history] = await Promise.allSettled([
      storage.load(),
      ctx.storage.get(SETTINGS_KEY),
      ctx.storage.get(HISTORY_KEY)
    ]);
    if (disposed) return;
    if (profiles.status === "fulfilled") {
      state.profiles = profiles.value.profiles;
      if (profiles.value.migrationError) setNotice("warn", `旧方案仍可读取，迁移尚未完成：${errorText(profiles.value.migrationError)}`, 0);
    } else setNotice("danger", `读取项目方案失败：${errorText(profiles.reason)}`, 0);
    if (typeof settings.value?.autoPrompt === "boolean") state.settings = { autoPrompt: settings.value.autoPrompt };
    if (Array.isArray(history.value)) {
      state.history = history.value.filter((item) => item && typeof item.profileName === "string").slice(0, HISTORY_LIMIT);
    }
  }
  async function savePromptSetting(next) {
    if (disposed || state.settingsSaving) return;
    const previous = state.settings;
    state.settings = { ...previous, autoPrompt: Boolean(next) };
    state.settingsSaving = true;
    notifyUI();
    try {
      await storage.saveSetting(state.settings);
      if (!disposed && next) void evaluateWorkspace({ refreshLive: true, silent: true });
    } catch (err) {
      if (disposed) return;
      state.settings = previous;
      setNotice("danger", `开关保存失败，已恢复为${previous.autoPrompt ? "开启" : "关闭"}：${errorText(err)}`);
    } finally {
      if (!disposed) {
        state.settingsSaving = false;
        notifyUI();
      }
    }
  }
  async function saveHistoryToStorage() {
    try {
      await storage.saveHistory(state.history.slice(0, HISTORY_LIMIT));
    } catch (err) {
      if (!disposed) ctx.log?.("warn", `保存套用记录失败：${errorText(err)}`);
    }
  }
  function appendApplyHistory(record) {
    state.history = [record, ...state.history].slice(0, HISTORY_LIMIT);
    void saveHistoryToStorage();
  }
  async function fetchModels() {
    if (disposed) return state.models;
    const seq = ++modelFetchSeq;
    try {
      const raw = typeof ctx?.models?.list === "function" ? await ctx.models.list() : await ctx.core.request("models.list");
      if (disposed || seq !== modelFetchSeq) return state.models;
      state.models = normalizeModelOptions(raw);
      state.modelIndex = new Map(state.models.map((model) => [model.key, model]));
      for (const update of state.modelChoiceObservers) update();
      state.modelsError = null;
    } catch (err) {
      if (disposed || seq !== modelFetchSeq) return state.models;
      state.modelsError = errorText(err);
    }
    return state.models;
  }
  async function fetchLiveConfig({ silent = false } = {}) {
    if (disposed) return state.live;
    const seq = ++liveFetchSeq;
    liveRead?.abort();
    const read = new AbortController();
    liveRead = read;
    const options = { signal: read.signal };
    const targetCwd = state.activeCwd;
    if (!silent) {
      state.liveLoading = true;
      notifyUI("background");
    }
    try {
      const [cfgRaw, poolRaw, rulesRaw] = await Promise.all([
        ctx.core.request("config.get", void 0, options),
        ctx.core.request("agents.pool.get", void 0, options),
        ctx.core.request("agents.rules.get", void 0, options)
      ]);
      if (disposed) return state.live;
      if (seq !== liveFetchSeq) return state.live;
      state.live = normalizeLiveConfigSnapshot(cfgRaw, poolRaw, rulesRaw);
      state.liveFetchCwd = targetCwd;
      state.liveError = null;
    } catch (err) {
      if (disposed) return state.live;
      if (seq !== liveFetchSeq) return state.live;
      state.liveError = errorText(err);
    } finally {
      if (!disposed && seq === liveFetchSeq) {
        state.liveLoading = false;
        if (liveRead === read) liveRead = null;
      }
    }
    return state.live;
  }
  async function resolveActiveSessionCwd(sessionIdHint = "") {
    const activeId = sessionIdHint || getActiveSessionId(ctx);
    state.activeSessionId = activeId;
    if (!activeId) {
      try {
        const listRes = await ctx.core.request("sessions.list");
        if (disposed) return "";
        const items = Array.isArray(listRes) ? listRes : Array.isArray(listRes?.items) ? listRes.items : [];
        const activeItems = items.filter((item) => !item?.archived);
        if (activeItems.length === 1) {
          return extractSessionCwd(activeItems[0]);
        }
      } catch {
      }
      return "";
    }
    try {
      const listRes = await ctx.core.request("sessions.list");
      if (disposed) return "";
      const items = Array.isArray(listRes) ? listRes : Array.isArray(listRes?.items) ? listRes.items : [];
      const found = items.find((s) => String(s?.id || s?.sessionId || s?.session_id || "").trim() === activeId);
      const fromList = extractSessionCwd(found);
      if (fromList) return fromList;
    } catch {
    }
    try {
      const viewRes = await ctx.core.request("sessions.view", { id: activeId });
      if (disposed) return "";
      const fromView = extractSessionCwd(viewRes);
      if (fromView) return fromView;
    } catch {
    }
    return "";
  }
  function isPromptIgnored(profileId, sessionId, cwd) {
    const normCwd = normalizeDirectoryPath(cwd);
    if (sessionId && ignoredSessionKeys.has(`${sessionId}::${profileId}`)) return true;
    if (!sessionId && normCwd) {
      const entry = ignoredDirKeys.get(`${normCwd}::${profileId}`);
      if (entry && Date.now() < entry.until) return true;
      if (entry) ignoredDirKeys.delete(`${normCwd}::${profileId}`);
    }
    return false;
  }
  function ignorePrompt(profileId, sessionId, cwd) {
    if (sessionId) {
      ignoredSessionKeys.add(`${sessionId}::${profileId}`);
      if (ignoredSessionKeys.size > 128) ignoredSessionKeys.delete(ignoredSessionKeys.values().next().value);
      return;
    }
    const normCwd = normalizeDirectoryPath(cwd);
    if (normCwd) {
      ignoredDirKeys.set(`${normCwd}::${profileId}`, { until: Date.now() + 5 * 60 * 1e3 });
      if (ignoredDirKeys.size > 64) ignoredDirKeys.delete(ignoredDirKeys.keys().next().value);
    }
  }
  function clearIgnoredForProfile(profileId) {
    const suffix = `::${profileId}`;
    for (const k of Array.from(ignoredSessionKeys)) {
      if (k.endsWith(suffix)) ignoredSessionKeys.delete(k);
    }
    for (const k of Array.from(ignoredDirKeys.keys())) {
      if (k.endsWith(suffix)) ignoredDirKeys.delete(k);
    }
  }
  function recomputeMatchFromState() {
    if (!state.activeCwd) {
      state.matched = null;
      state.matchedDiff = null;
      return;
    }
    const matched = matchProfileForDirectory(state.profiles, state.activeCwd);
    state.matched = matched;
    state.matchedDiff = matched && state.live ? cachedDiff(matched.profile, state.live) : null;
  }
  async function evaluateWorkspace({ sessionIdHint = "", refreshLive = true, silent = true, refreshPreview = false } = {}) {
    if (disposed || state.applyRun?.running) return;
    const seq = ++evalSeq;
    const cwd = await resolveActiveSessionCwd(sessionIdHint);
    if (disposed || seq !== evalSeq || state.applyRun?.running) return;
    state.activeCwd = cwd;
    const matched = cwd ? matchProfileForDirectory(state.profiles, cwd) : null;
    if (refreshLive && (matched || !state.live || panelRenderers.size > 0)) {
      await fetchLiveConfig({ silent });
      if (disposed || seq !== evalSeq || state.applyRun?.running) return;
      if (!silent || refreshPreview) {
        const inspectId = state.inspectProfileId;
        if (inspectId && state.view === "inspect") {
          const inspectProfile = state.profiles.find((p) => p.id === inspectId);
          if (inspectProfile) {
            state.previewSnapshot = freezePreviewSnapshot(inspectProfile, state.live, state.activeCwd);
            if (state.applyRun && state.applyRun.profileId === inspectId && !state.applyRun.running) {
              for (const step of state.applyRun.steps) {
                if (step.status === "conflict") {
                  step.status = "pending";
                  step.conflict = false;
                  step.detail = "已刷新基线，等待重试…";
                }
              }
            }
          }
        }
      }
    }
    recomputeMatchFromState();
    notifyUI("background");
  }
  function scheduleEvaluate(sessionIdHint = "", delayMs = EVAL_DEBOUNCE_MS) {
    if (disposed) return;
    if (evalTimer) clearTimeout(evalTimer);
    evalTimer = setTimeout(() => {
      evalTimer = null;
      void evaluateWorkspace({ sessionIdHint, refreshLive: true, silent: true });
    }, delayMs);
  }
  function disposeFloatingPrompt() {
    if (floatingHandle) {
      const handle = floatingHandle;
      floatingHandle = null;
      floatingRender = null;
      try {
        handle.dispose();
      } catch {
      }
    }
  }
  function syncFloatingPrompt() {
    if (disposed) {
      disposeFloatingPrompt();
      return;
    }
    const matched = state.matched;
    const diff = state.matchedDiff;
    const panelOpen = Boolean(panelHandle?.open_);
    const inspectingMatched = state.view === "inspect" && state.inspectProfileId === matched?.profile?.id;
    const shouldShow = Boolean(
      state.settings.autoPrompt && matched && diff && diff.hasChanges && !panelOpen && !inspectingMatched && !isPromptIgnored(matched.profile.id, state.activeSessionId, state.activeCwd) && !(state.applyRun && state.applyRun.profileId === matched.profile.id && state.applyRun.running)
    );
    if (!shouldShow) {
      disposeFloatingPrompt();
      return;
    }
    const payload = {
      profile: matched.profile,
      matchType: matched.matchType,
      diff,
      cwd: state.activeCwd,
      sessionId: state.activeSessionId
    };
    if (floatingHandle && floatingRender) {
      floatingRender(payload);
      return;
    }
    if (typeof ctx?.ui?.mount !== "function") return;
    const handle = ctx.ui.mount("floating", (container) => {
      if (disposed) return;
      const banner = mountProfileBanner(ctx, container, {
        alive: () => !disposed,
        showProfile(id, mode) {
          panelHandle?.open?.();
          openInspectView(id, mode);
        },
        ignorePrompt,
        dismiss: disposeFloatingPrompt
      });
      floatingRender = banner.render;
      banner.render(payload);
      return () => {
        if (floatingRender === banner.render) floatingRender = null;
        banner.dispose();
      };
    });
    if (disposed) handle?.dispose?.();
    else floatingHandle = handle;
  }
  function notifyUI(reason) {
    if (disposed) return;
    for (const render of panelRenderers) render(reason);
    syncFloatingPrompt();
  }
  function openNewEditor() {
    if (state.applyRun?.running) {
      setNotice("warn", "预设正在套用中，请等待执行完成后再新建或编辑，以免丢失套用结果。", 5e3);
      return;
    }
    draftEpoch += 1;
    inspectEpoch += 1;
    state.view = "edit";
    state.editingId = null;
    state.editorSource = "new";
    state.draftErrors = [];
    state.confirmDeleteId = null;
    state.applyRun = null;
    state.previewSnapshot = null;
    const cwd = state.activeCwd || "";
    const folderName = displayBasename(cwd);
    state.draft = cloneProfileToDraft({
      id: nextId("profile"),
      name: folderName ? `${folderName} 预设` : "",
      note: "",
      directory: cwd,
      matchMode: "prefix",
      applyDefaultModel: Boolean(state.live?.defaultModel || state.models[0]?.key),
      defaultModel: state.live?.defaultModel || state.models[0]?.key || "",
      applyAgentPool: false,
      agentPool: {
        poolVersion: 2,
        timeoutMs: null,
        maxSteps: null
      },
      applyRules: false,
      dangerousCommandGuard: true,
      rules: []
    });
    notifyUI();
    void fetchModels().then(() => notifyUI("background"));
  }
  function openEditEditor(profileId) {
    if (state.applyRun?.running) {
      setNotice("warn", "预设正在套用中，请等待执行完成后再编辑，以免丢失套用结果。", 5e3);
      return;
    }
    const target = state.profiles.find((p) => p.id === profileId);
    if (!target) return;
    draftEpoch += 1;
    inspectEpoch += 1;
    state.view = "edit";
    state.editingId = target.id;
    state.editorSource = "edit";
    state.draftErrors = [];
    state.confirmDeleteId = null;
    state.applyRun = null;
    state.previewSnapshot = null;
    state.draft = cloneProfileToDraft(target);
    notifyUI();
    void fetchModels().then(() => notifyUI("background"));
  }
  async function captureCurrentConfigToEditor({ preserveIdentity = false } = {}) {
    if (disposed || state.capturing) return;
    if (state.applyRun?.running) {
      setNotice("warn", "预设正在套用中，请等待执行完成后再采集或新建，以免丢失套用结果。", 5e3);
      return;
    }
    state.capturing = true;
    const captureDraft = state.draft;
    const captureEditingId = state.editingId;
    const captureView = state.view;
    const captureEpoch = draftEpoch;
    notifyUI();
    try {
      const captureSeq = ++liveFetchSeq;
      const [cfgRaw, poolRaw, rulesRaw, cwd] = await Promise.all([
        ctx.core.request("config.get"),
        ctx.core.request("agents.pool.get"),
        ctx.core.request("agents.rules.get"),
        resolveActiveSessionCwd(),
        fetchModels()
      ]);
      if (disposed) return;
      if (captureSeq !== liveFetchSeq) return;
      state.activeCwd = cwd || state.activeCwd;
      const live = normalizeLiveConfigSnapshot(cfgRaw, poolRaw, rulesRaw);
      state.live = live;
      state.liveFetchCwd = state.activeCwd;
      state.liveError = null;
      recomputeMatchFromState();
      if (captureEpoch !== draftEpoch || state.draft !== captureDraft || state.editingId !== captureEditingId || preserveIdentity && state.view !== "edit" || !preserveIdentity && state.view !== captureView) {
        return;
      }
      const folderName = displayBasename(state.activeCwd);
      const keepDraft = preserveIdentity && state.draft;
      draftEpoch += 1;
      inspectEpoch += 1;
      state.view = "edit";
      if (!keepDraft) {
        state.editingId = null;
        state.editorSource = "capture";
      }
      state.draftErrors = [];
      state.confirmDeleteId = null;
      state.confirmRollback = false;
      state.applyRun = null;
      const hasPoolEntries = Array.isArray(poolRaw?.entries);
      state.draft = cloneProfileToDraft({
        id: keepDraft ? keepDraft.id : nextId("profile"),
        name: keepDraft ? keepDraft.name : folderName ? `${folderName} 预设` : "当前配置预设",
        note: keepDraft ? keepDraft.note : `采集自 ${formatDateTime(Date.now())}`,
        directory: keepDraft ? keepDraft.directory || state.activeCwd || "" : state.activeCwd || "",
        matchMode: keepDraft ? keepDraft.matchMode : "prefix",
        applyDefaultModel: Boolean(live.defaultModel),
        defaultModel: live.defaultModel,
        applyAgentPool: true,
        agentPool: live.pool.poolVersion === 2 ? {
          poolVersion: 2,
          ...hasPoolEntries ? {
            entries: live.pool.entries.map((e) => ({
              key: e.key,
              desc: e.desc,
              effort: typeof e.effort === "string" ? e.effort : ""
            }))
          } : {},
          ...Array.isArray(live.pool.providers) ? { providers: [...live.pool.providers] } : {},
          ...typeof live.pool.followMain === "boolean" ? { followMain: live.pool.followMain } : {},
          ...typeof live.pool.rule === "string" ? { rule: live.pool.rule } : {},
          timeoutMs: live.pool.timeoutMs > 0 ? live.pool.timeoutMs : null,
          maxSteps: live.pool.maxStepsPerTurn > 0 ? live.pool.maxStepsPerTurn : null
        } : {
          ...hasPoolEntries ? { entries: live.pool.entries.map((e) => ({ key: e.key, desc: e.desc })) } : {},
          defaultModel: live.pool.defaultModel,
          timeoutMs: live.pool.timeoutMs > 0 ? live.pool.timeoutMs : null,
          maxSteps: live.pool.maxStepsPerTurn > 0 ? live.pool.maxStepsPerTurn : null
        },
        applyRules: true,
        dangerousCommandGuard: live.rules.dangerousCommandGuard,
        rules: live.rules.rules,
        createdAt: keepDraft ? keepDraft.createdAt : Date.now()
      });
      setNotice("ok", keepDraft ? "已将本机当前配置重新填入表单（保留预设名称与目录绑定），确认后保存即可。" : "已采集当前默认模型、子代理模型池、权限规则与会话目录，确认后保存即可。");
    } catch (err) {
      if (disposed) return;
      setNotice("danger", `采集当前配置失败：${errorText(err)}`, 6e3);
    } finally {
      if (!disposed) {
        state.capturing = false;
        notifyUI();
      }
    }
  }
  async function saveDraftProfile() {
    const draft = state.draft;
    const editingId = state.editingId;
    if (disposed || !draft || state.savingDraft === draft) return;
    const candidate = draftToProfile(draft);
    const errors = validateProfile(candidate);
    if (errors.length) {
      state.draftErrors = errors;
      notifyUI();
      return;
    }
    const normalized = normalizeProfile(candidate);
    state.savingDraft = draft;
    notifyUI("background");
    try {
      const saved = await storage.update((profiles) => {
        if (!editingId) return [normalized, ...profiles];
        if (!profiles.some((item) => item.id === editingId)) throw new Error("此方案已被删除，请另存为新方案");
        return profiles.map((item) => item.id === editingId ? normalized : item);
      });
      if (disposed) return;
      state.profiles = saved;
      clearIgnoredForProfile(normalized.id);
      if (state.draft === draft && JSON.stringify(draftToProfile(draft), (key, value) => key === "updatedAt" ? void 0 : value) === JSON.stringify(candidate, (key, value) => key === "updatedAt" ? void 0 : value)) {
        draftEpoch += 1;
        state.view = "list";
        state.editingId = null;
        state.draft = null;
        state.draftErrors = [];
      } else if (state.draft === draft) {
        draftEpoch += 1;
        state.editingId = normalized.id;
      }
      recomputeMatchFromState();
      setNotice("ok", `已保存方案《${normalized.name}》。`);
      notifyUI("background");
    } catch (err) {
      if (!disposed) setNotice("danger", `保存失败，草稿仍在：${errorText(err)}`, 7e3);
    } finally {
      if (state.savingDraft === draft) state.savingDraft = null;
      if (!disposed) notifyUI("background");
    }
  }
  async function duplicateProfile(profileId) {
    try {
      let copy;
      const saved = await storage.update((profiles) => {
        const index = profiles.findIndex((item) => item.id === profileId);
        if (index < 0) throw new Error("方案已被删除");
        const source = profiles[index];
        copy = normalizeProfile({ ...source, id: nextId("profile"), name: `${source.name} (副本)`, createdAt: Date.now(), updatedAt: Date.now() });
        return [...profiles.slice(0, index + 1), copy, ...profiles.slice(index + 1)];
      });
      if (disposed) return;
      state.profiles = saved;
      recomputeMatchFromState();
      setNotice("ok", `已复制方案《${copy.name}》。`);
      notifyUI("background");
    } catch (err) {
      if (!disposed) setNotice("danger", `复制失败：${errorText(err)}`, 7e3);
    }
  }
  async function deleteProfile(profileId) {
    if (disposed) return;
    try {
      const saved = await storage.update((profiles) => profiles.filter((item) => item.id !== profileId));
      if (disposed) return;
      state.profiles = saved;
      state.confirmDeleteId = null;
      clearIgnoredForProfile(profileId);
      if (state.inspectProfileId === profileId && !state.applyRun?.running) {
        inspectEpoch += 1;
        state.inspectProfileId = null;
        state.view = "list";
        state.applyRun = null;
      }
      recomputeMatchFromState();
      setNotice("ok", "已删除项目方案。");
      notifyUI("background");
    } catch (err) {
      if (!disposed) setNotice("danger", `删除失败：${errorText(err)}`, 7e3);
    }
  }
  function openInspectView(profileId, mode = "diff") {
    const target = state.profiles.find((p) => p.id === profileId);
    if (!target || state.applyRun?.running) return;
    draftEpoch += 1;
    inspectEpoch += 1;
    const openEpoch = inspectEpoch;
    state.view = "inspect";
    state.inspectProfileId = target.id;
    state.inspectMode = mode;
    state.confirmDeleteId = null;
    state.confirmRollback = false;
    if (!state.applyRun || state.applyRun.profileId !== target.id) {
      state.applyRun = null;
      state.previewSnapshot = null;
    }
    notifyUI();
    void Promise.all([fetchLiveConfig({ silent: false }), fetchModels()]).then(() => {
      if (disposed) return;
      recomputeMatchFromState();
      if (inspectEpoch === openEpoch && state.view === "inspect" && state.inspectProfileId === target.id && !state.applyRun?.running) {
        state.previewSnapshot = freezePreviewSnapshot(target, state.live, state.activeCwd);
      }
      notifyUI("background");
    });
  }
  function freezePreviewSnapshot(profile, live, cwd) {
    if (!live || state.liveError) return null;
    const snap = live;
    return {
      profileId: profile.id,
      profile: structuredClone(profile),
      diff: cachedDiff(profile, snap),
      directory: profile.directory || "",
      cwd: cwd || "",
      defaultModelBaseline: String(snap.defaultModel ?? ""),
      poolVersion: snap.pool?.poolVersion === 2 ? 2 : 1,
      poolRevision: typeof snap.pool?.revision === "string" ? snap.pool.revision : "",
      rulesRevision: typeof snap.rules?.revision === "string" ? snap.rules.revision : "",
      poolEntries: (Array.isArray(snap.pool?.entries) ? snap.pool.entries : []).map((e) => ({
        key: e.key,
        desc: e.desc,
        ...typeof e.effort === "string" ? { effort: e.effort } : {}
      })),
      poolProviders: Array.isArray(snap.pool?.providers) ? [...snap.pool.providers] : [],
      poolFollowMain: typeof snap.pool?.followMain === "boolean" ? snap.pool.followMain : false,
      poolRule: typeof snap.pool?.rule === "string" ? snap.pool.rule : "",
      poolDefaultModel: snap.pool?.poolVersion === 2 ? "" : typeof snap.pool?.defaultModel === "string" ? snap.pool.defaultModel : "",
      poolTimeoutMs: Number.isFinite(Number(snap.pool?.timeoutMs)) && Number(snap.pool?.timeoutMs) > 0 ? Math.round(Number(snap.pool?.timeoutMs)) : 0,
      poolMaxStepsPerTurn: Number.isFinite(snap.pool?.maxStepsPerTurn) ? snap.pool.maxStepsPerTurn : 0,
      dangerousCommandGuard: typeof snap.rules?.dangerousCommandGuard === "boolean" ? snap.rules.dangerousCommandGuard : null,
      rules: (Array.isArray(snap.rules?.rules) ? snap.rules.rules : []).map((r) => ({
        ...r,
        ...r.rest ? { rest: { ...r.rest } } : {}
      })),
      frozenAt: Date.now()
    };
  }
  function buildInitialApplySteps(profile, { isRollback = false, diff = null } = {}) {
    const steps = [];
    const hasDefaultModelStep = Boolean(
      profile.applyDefaultModel && (isRollback ? typeof profile.defaultModel === "string" : Boolean(String(profile.defaultModel || "").trim()))
    );
    if (hasDefaultModelStep) {
      const targetText = String(profile.defaultModel || "").trim();
      steps.push({
        key: "defaultModel",
        label: "默认模型",
        status: "pending",
        detail: targetText ? `目标：${targetText}` : "目标：清空默认模型（恢复套用前未设置状态）",
        conflict: false,
        readbackWarning: false
      });
    }
    if (profile.applyAgentPool) {
      const pool = profile.agentPool || {};
      const hasEntries = Array.isArray(pool.entries);
      const count = hasEntries ? pool.entries.length : 0;
      const hasGlobalPoolWrite = isPoolV2(pool) && (Array.isArray(pool.providers) || typeof pool.followMain === "boolean" || typeof pool.rule === "string");
      const timeoutOnly = isRollback ? Boolean(pool.timeoutOnly) : Boolean(diff?.agentPool && !diff.agentPool.poolConfigChanged && (diff.agentPool.timeoutChanged || diff.agentPool.stepsChanged));
      let detail;
      if (timeoutOnly) {
        detail = isRollback ? "仅恢复运行上限，不改动模型池" : "仅更新运行上限，不改动模型池";
      } else if (isPoolV2(pool) && pool.clearPool === true) {
        detail = "清空整个模型池";
      } else if (isPoolV2(pool)) {
        detail = !hasEntries ? hasGlobalPoolWrite ? "保持当前候选并更新全局设置" : "仅更新运行上限，不改动模型池" : count === 0 ? "清空现有候选并更新其余设置" : `写入 ${count} 个候选并核对读回`;
      } else if (diff?.agentPool?.poolVersion === 2) {
        detail = !hasEntries ? "保持当前候选，不改动全局设置" : count === 0 ? "清空现有候选，不改动全局设置" : `写入 ${count} 个候选并核对读回`;
      } else {
        detail = !hasEntries ? "保持当前模型池" : count === 0 ? "清空模型池" : `写入 ${count} 个模型并核对读回`;
      }
      steps.push({
        key: "agentPool",
        label: "子代理模型池",
        status: "pending",
        detail,
        conflict: false,
        readbackWarning: false
      });
    }
    if (profile.applyRules) {
      const count = profile.rules?.length || 0;
      steps.push({
        key: "rules",
        label: "权限规则与防护",
        status: "pending",
        detail: `危险命令防护：${profile.dangerousCommandGuard ? "开启" : "关闭"} · ${count} 条规则`,
        conflict: false,
        readbackWarning: false
      });
    }
    return steps;
  }
  async function executeProfileApply(profileId, { retryFailedOnly = false, rollbackTarget = null } = {}) {
    if (disposed) return;
    const isRollback = Boolean(rollbackTarget);
    const frozen = state.previewSnapshot;
    const selected = isRollback ? rollbackTarget : frozen?.profileId === profileId ? frozen.profile : null;
    if (!selected) {
      setNotice("warn", "请先刷新并检查配置差异，再确认套用。");
      return;
    }
    const profile = structuredClone(selected);
    if (!profile) return;
    if (state.applyRun?.running) return;
    if (isRollback) {
      const rollbackCheck = validateRollbackTarget(rollbackTarget);
      if (!rollbackCheck.ok) {
        setNotice("danger", `回退快照不完整，已拒绝回退以避免破坏性覆写：${rollbackCheck.missing.join("；")}`, 8e3);
        return;
      }
    } else {
      const validationErrors = validateProfile(profile);
      if (validationErrors.length > 0) {
        setNotice("danger", `预设校验未通过：${validationErrors[0]}`, 6e3);
        return;
      }
    }
    const run = {
      profileId: profile.id,
      profileName: profile.name,
      isRollback,
      rollbackTarget: isRollback ? rollbackTarget : null,
      running: true,
      finished: false,
      hasConflict: false,
      hasError: false,
      startedAt: Date.now(),
      steps: []
    };
    const rollbackPoolBaseline = isRollback ? profile.appliedAgentPool || null : null;
    const rollbackPoolSource = rollbackPoolBaseline || profile.agentPool || {};
    const previewSnapshot = isRollback ? {
      profileId: profile.id,
      directory: profile.directory || "",
      cwd: "",
      defaultModelBaseline: typeof profile.appliedDefaultModel === "string" ? profile.appliedDefaultModel : "",
      poolVersion: isPoolV2(rollbackPoolSource) ? 2 : 1,
      poolRevision: typeof profile.agentPool?.expectedRevision === "string" ? profile.agentPool.expectedRevision : "",
      rulesRevision: typeof profile.rulesExpectedRevision === "string" ? profile.rulesExpectedRevision : "",
      appliedPoolBaseline: rollbackPoolBaseline ? structuredClone(rollbackPoolBaseline) : null,
      poolEntries: Array.isArray(rollbackPoolSource.entries) ? rollbackPoolSource.entries.map((e) => ({
        key: e.key,
        desc: e.desc,
        ...typeof e.effort === "string" ? { effort: e.effort } : {}
      })) : [],
      poolProviders: Array.isArray(rollbackPoolSource.providers) ? [...rollbackPoolSource.providers] : [],
      poolFollowMain: typeof rollbackPoolSource.followMain === "boolean" ? rollbackPoolSource.followMain : false,
      poolRule: typeof rollbackPoolSource.rule === "string" ? rollbackPoolSource.rule : "",
      poolDefaultModel: isPoolV2(rollbackPoolSource) ? "" : typeof rollbackPoolSource.defaultModel === "string" ? rollbackPoolSource.defaultModel : "",
      poolTimeoutMs: parseOptionalPositiveInt(rollbackPoolSource.timeoutMs ?? rollbackPoolSource.timeout_ms) || 0,
      poolMaxStepsPerTurn: parseOptionalPositiveInt(rollbackPoolSource.maxStepsPerTurn ?? rollbackPoolSource.maxSteps) || 0,
      dangerousCommandGuard: typeof profile.dangerousCommandGuard === "boolean" ? profile.dangerousCommandGuard : null,
      rules: Array.isArray(profile.rules) ? profile.rules.map((r) => ({ ...r })) : [],
      frozenAt: Date.now()
    } : state.previewSnapshot;
    let steps;
    const prevRun = retryFailedOnly && state.applyRun && state.applyRun.profileId === profile.id && Boolean(state.applyRun.isRollback) === isRollback ? state.applyRun : null;
    const prevRollbackCapture = !isRollback && prevRun?.preApplyCapture ? prevRun.preApplyCapture : null;
    if (prevRun) {
      steps = prevRun.steps.map((step) => step.status === "ok" ? step : {
        ...step,
        status: "pending",
        conflict: false,
        readbackWarning: false,
        detail: "等待重试…"
      });
    } else {
      steps = buildInitialApplySteps(profile, { isRollback, diff: isRollback ? null : previewSnapshot?.diff });
    }
    if (steps.length === 0) {
      setNotice("warn", isRollback ? "没有可回退的套用前配置项。" : "该预设未勾选任何可执行的配置项。");
      return;
    }
    const preApplyCapture = prevRollbackCapture || {
      profileId: profile.id,
      profileName: profile.name,
      directory: profile.directory || "",
      capturedAt: Date.now(),
      applyDefaultModel: false,
      defaultModel: "",
      defaultModelBaselineRevision: "",
      applyAgentPool: false,
      agentPool: {
        entries: [],
        defaultModel: "",
        timeoutMs: null,
        timeoutSeconds: null,
        maxSteps: null,
        clearTimeout: false,
        clearMaxSteps: false,
        expectedRevision: ""
      },
      applyRules: false,
      // 危险命令防护的原始布尔值可能为 false：绝不用 Boolean() 序列化或
      // 默认填 true/false 丢掉真实值，回退时原样写回。
      dangerousCommandGuard: null,
      rules: [],
      rulesExpectedRevision: ""
    };
    let appliedDefaultModel = !isRollback && typeof prevRun?.appliedDefaultModel === "string" ? prevRun.appliedDefaultModel : "";
    let poolSyncRes = !isRollback && prevRun?.poolSyncRes ? prevRun.poolSyncRes : null;
    let rulesSyncRes = !isRollback && prevRun?.rulesSyncRes ? prevRun.rulesSyncRes : null;
    run.preApplyCapture = preApplyCapture;
    run.appliedDefaultModel = appliedDefaultModel;
    run.poolSyncRes = poolSyncRes;
    run.rulesSyncRes = rulesSyncRes;
    state.confirmRollback = false;
    state.applyRun = run;
    liveFetchSeq += 1;
    liveRead?.abort();
    liveRead = null;
    state.liveLoading = false;
    run.steps = steps;
    notifyUI();
    await runApplySteps({
      request: (...args) => ctx.core.request(...args),
      alive: () => !disposed,
      progress: notifyUI,
      run,
      profile,
      preview: previewSnapshot,
      capture: preApplyCapture
    });
    if (disposed) return;
    ({ appliedDefaultModel, poolSyncRes, rulesSyncRes } = run);
    if (disposed) return;
    const finalSteps = run.steps;
    const anySucceeded = finalSteps.some((step) => step.status === "ok");
    const hasConflict = finalSteps.some((s) => s.status === "conflict");
    const hasError = finalSteps.some((s) => s.status === "error" || s.status === "conflict" || s.status === "failed");
    const allOk = finalSteps.every((s) => s.status === "ok") && finalSteps.length > 0 && !hasError;
    if (state.applyRun === run) {
      run.hasConflict = hasConflict;
      run.hasError = hasError;
    }
    if (!isRollback && anySucceeded) {
      const hasRollbackDomains = preApplyCapture.applyDefaultModel || preApplyCapture.applyAgentPool || preApplyCapture.applyRules;
      if (hasRollbackDomains) {
        const rollbackTarget2 = {
          id: profile.id,
          name: profile.name,
          directory: profile.directory || "",
          capturedAt: preApplyCapture.capturedAt,
          applyDefaultModel: finalSteps.some((s) => s.key === "defaultModel" && s.status === "ok") && preApplyCapture.applyDefaultModel,
          defaultModel: preApplyCapture.defaultModel,
          appliedDefaultModel,
          applyAgentPool: finalSteps.some((s) => s.key === "agentPool" && s.status === "ok") && preApplyCapture.applyAgentPool,
          agentPool: {
            ...preApplyCapture.agentPool,
            expectedRevision: poolSyncRes && typeof poolSyncRes.revision === "string" && poolSyncRes.revision ? poolSyncRes.revision : preApplyCapture.agentPool.expectedRevision
          },
          applyRules: finalSteps.some((s) => s.key === "rules" && s.status === "ok") && preApplyCapture.applyRules,
          dangerousCommandGuard: preApplyCapture.dangerousCommandGuard,
          rules: preApplyCapture.rules,
          rulesExpectedRevision: rulesSyncRes && typeof rulesSyncRes.revision === "string" && rulesSyncRes.revision ? rulesSyncRes.revision : preApplyCapture.rulesExpectedRevision
        };
        if (poolSyncRes && typeof poolSyncRes.revision === "string" && poolSyncRes.revision) {
          rollbackTarget2.appliedPoolRevision = poolSyncRes.revision;
          rollbackTarget2.appliedAgentPool = normalizeLiveConfigSnapshot(null, poolSyncRes, null).pool;
        }
        if (rulesSyncRes && typeof rulesSyncRes.revision === "string" && rulesSyncRes.revision) {
          rollbackTarget2.appliedRulesRevision = rulesSyncRes.revision;
        }
        state.lastRollback = rollbackTarget2;
      }
    } else if (isRollback && allOk) {
      state.lastRollback = null;
    }
    broadcastConfigEvents(poolSyncRes, rulesSyncRes, anySucceeded);
    await fetchLiveConfig({ silent: true });
    if (disposed) return;
    run.running = false;
    run.finished = true;
    recomputeMatchFromState();
    appendApplyHistory({
      id: nextId("hist"),
      at: Date.now(),
      profileId: profile.id,
      profileName: isRollback ? `回退《${profile.name}》套用前配置` : profile.name,
      directory: profile.directory,
      status: allOk ? "ok" : anySucceeded ? "partial" : hasConflict ? "conflict" : "error",
      steps: finalSteps.map((s) => ({
        key: s.key,
        label: s.label,
        status: s.status,
        detail: truncateText(s.detail, 140)
      }))
    });
    if (allOk) {
      setNotice("ok", isRollback ? `已回退至套用《${profile.name}》前的配置快照并完成读回校验。` : `预设《${profile.name}》已安全套用并完成读回校验。`);
    } else if (hasConflict) {
      const applied = finalSteps.filter((step) => step.status === "ok").map((step) => step.label).join("、");
      const stopped = finalSteps.filter((step) => step.status !== "ok").map((step) => step.label).join("、");
      setNotice("danger", `配置冲突，已停止后续写入。已核实生效：${applied || "无"}。未确认生效：${stopped}。`, 7e3);
    } else if (hasError) {
      setNotice("danger", isRollback ? "部分配置回退失败或读回校验不通过，请查看各步骤详情并重试。" : "部分配置套用失败或读回校验不通过，请查看各步骤详情并重试。", 7e3);
    }
    notifyUI();
  }
  async function retryWithLatestBaseline(profileId, retryOpts) {
    if (disposed || state.applyRun?.running) return;
    const startView = state.view;
    const startInspectId = state.inspectProfileId;
    const startRun = state.applyRun;
    const startEpoch = inspectEpoch;
    const isRollback = Boolean(retryOpts?.rollbackTarget);
    const effectiveRetryOpts = !isRollback && retryOpts?.retryFailedOnly === void 0 && startRun && startRun.profileId === profileId && !startRun.isRollback && startRun.steps.some((step) => step.status === "ok" || step.writeAttempted) ? { ...retryOpts, retryFailedOnly: true } : retryOpts;
    await fetchLiveConfig({ silent: false });
    if (disposed || state.applyRun?.running || state.view !== startView || state.inspectProfileId !== startInspectId || inspectEpoch !== startEpoch || state.applyRun !== startRun) {
      return;
    }
    if (state.liveError || !state.live) {
      setNotice("danger", `刷新最新配置失败，已取消重试写入：${state.liveError || "未读取到配置"}`, 6e3);
      notifyUI();
      return;
    }
    if (isRollback && state.live) {
      const target = effectiveRetryOpts.rollbackTarget;
      if (target.agentPool && typeof target.appliedPoolRevision === "string" && target.appliedPoolRevision) {
        target.agentPool.expectedRevision = target.appliedPoolRevision;
      }
      if (typeof target.appliedRulesRevision === "string" && target.appliedRulesRevision) {
        target.rulesExpectedRevision = target.appliedRulesRevision;
      }
    } else {
      const profile = state.profiles.find((p) => p.id === profileId);
      if (!profile) return;
      if (state.live) {
        state.previewSnapshot = freezePreviewSnapshot(profile, state.live, state.activeCwd);
      }
    }
    recomputeMatchFromState();
    notifyUI();
    await executeProfileApply(profileId, effectiveRetryOpts);
  }
  const { renderRightPanel } = createPanel({
    ctx,
    state,
    panelRenderers,
    alive: () => !disposed,
    notifyUI,
    setNotice,
    cachedDiff,
    evaluateWorkspace,
    openInspectView,
    openNewEditor,
    openEditEditor,
    captureCurrentConfigToEditor,
    saveDraftProfile,
    deleteProfile,
    duplicateProfile,
    savePromptSetting,
    saveHistoryToStorage,
    executeProfileApply,
    retryWithLatestBaseline
  });
  ctx?.onDispose?.(dispose);
  if (disposed) return { status: "disposed", dispose };
  await loadStorage();
  if (disposed) return { status: "disposed", dispose };
  if (ctx?.rightPanel?.mount) {
    const mounted = ctx.rightPanel.mount({
      title: "项目配置方案",
      render: (container) => disposed ? void 0 : renderRightPanel(container)
    });
    if (disposed) {
      mounted?.dispose?.();
      return { status: "disposed", dispose };
    }
    panelHandle = mounted;
    if (ctx?.plugin?.surface === "popout") {
      panelHandle.open?.();
    } else if (ctx?.entry?.add) {
      const entry = ctx.entry.add({
        id: ENTRY_ID,
        title: "项目配置方案",
        icon: LAYERS_ICON_PATH,
        open: () => {
          panelHandle?.open?.();
          void Promise.all([
            evaluateWorkspace({ refreshLive: true, silent: false }),
            fetchModels()
          ]).then(() => {
            if (!disposed) notifyUI("background");
          });
        }
      });
      if (disposed) entry?.dispose?.();
      else subscriptions.push(entry);
    }
  }
  if (disposed) return { status: "disposed", dispose };
  if (ctx?.commands?.register) {
    try {
      await ctx.commands.register(COMMAND_OPEN, {
        title: "打开项目配置方案",
        run: () => {
          panelHandle?.open?.();
          void Promise.all([
            evaluateWorkspace({ refreshLive: true, silent: false }),
            fetchModels()
          ]).then(() => {
            if (!disposed) notifyUI("background");
          });
          return { opened: Boolean(panelHandle) };
        }
      });
      if (disposed) {
        void ctx.commands.unregister?.(COMMAND_OPEN)?.catch?.(() => {
        });
        return { status: "disposed", dispose };
      }
      registeredCommands.push(COMMAND_OPEN);
    } catch (err) {
      ctx?.log?.("warn", `注册命令 ${COMMAND_OPEN} 失败：${errorText(err)}`);
    }
    if (disposed) return { status: "disposed", dispose };
    try {
      await ctx.commands.register(COMMAND_CAPTURE, {
        title: "把当前设置存为项目方案",
        run: async () => {
          if (disposed) return { captured: false };
          panelHandle?.open?.();
          await captureCurrentConfigToEditor();
          return { captured: !disposed && state.view === "edit" };
        }
      });
      if (disposed) {
        void ctx.commands.unregister?.(COMMAND_CAPTURE)?.catch?.(() => {
        });
        return { status: "disposed", dispose };
      }
      registeredCommands.push(COMMAND_CAPTURE);
    } catch (err) {
      ctx?.log?.("warn", `注册命令 ${COMMAND_CAPTURE} 失败：${errorText(err)}`);
    }
  }
  function onActiveSession(event) {
    if (disposed) return;
    const nextId2 = getActiveSessionId(ctx, event?.detail);
    scheduleEvaluate(nextId2, EVAL_DEBOUNCE_MS);
  }
  function onConfigChanged(event) {
    if (disposed) return;
    if (event?.detail?.sourceId === PLUGIN_ID) return;
    if (event?.data?.originId && event.data.originId === BROADCAST_ORIGIN_ID) return;
    scheduleEvaluate("", 350);
  }
  if (disposed) return { status: "disposed", dispose };
  globalThis.addEventListener?.(ACTIVE_SESSION_EVENT, onActiveSession);
  globalThis.addEventListener?.(OFFICIAL_CONFIG_EVENT, onConfigChanged);
  globalThis.addEventListener?.(SYNC_EVENT, onConfigChanged);
  if (typeof window !== "undefined" && typeof window.BroadcastChannel === "function") {
    configChannel = new window.BroadcastChannel("kimicode-plus.config-refresh");
    configChannel.onmessage = onConfigChanged;
  }
  void Promise.all([
    fetchModels(),
    evaluateWorkspace({ refreshLive: true, silent: true })
  ]);
  function dispose() {
    if (disposed) return;
    disposed = true;
    liveRead?.abort();
    liveRead = null;
    if (evalTimer) {
      clearTimeout(evalTimer);
      evalTimer = null;
    }
    if (noticeTimer) {
      clearTimeout(noticeTimer);
      noticeTimer = null;
    }
    globalThis.removeEventListener?.(ACTIVE_SESSION_EVENT, onActiveSession);
    globalThis.removeEventListener?.(OFFICIAL_CONFIG_EVENT, onConfigChanged);
    globalThis.removeEventListener?.(SYNC_EVENT, onConfigChanged);
    configChannel?.close();
    for (const sub of subscriptions.splice(0, subscriptions.length)) {
      try {
        sub?.dispose?.();
      } catch {
      }
    }
    disposeFloatingPrompt();
    if (panelHandle) {
      const handle = panelHandle;
      panelHandle = null;
      try {
        handle.dispose();
      } catch {
      }
    }
    for (const cmd of registeredCommands.splice(0, registeredCommands.length)) {
      try {
        void ctx?.commands?.unregister?.(cmd)?.catch?.(() => {
        });
      } catch {
      }
    }
    panelRenderers.clear();
    ignoredSessionKeys.clear();
    ignoredDirKeys.clear();
    state.lastRollback = null;
  }
  return { status: "active", dispose };
}
export {
  COMMAND_CAPTURE,
  COMMAND_OPEN,
  ENTRY_ID,
  PLUGIN_ID,
  activate,
  buildAgentPoolSetPayload,
  buildAgentRulesSetPayload,
  computeProfileDiff,
  isConflictError,
  isDirectoryMatch,
  isPoolV2,
  matchProfileForDirectory,
  normalizeDirectoryPath,
  normalizePoolProviders,
  normalizeProfile,
  resolveEffectiveDefaultModel,
  readTimeoutMs as resolvePoolTimeoutMs,
  resolvePoolTimeoutWrite,
  samePoolProviders,
  secondsToTimeoutMinutes,
  validateProfile,
  validateRollbackTarget
};
