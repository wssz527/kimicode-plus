export const PLUGIN_ID = "kimicode-plus.profiles";
export const ENTRY_ID = "profiles-panel";
export const COMMAND_OPEN = "kimicode-plus.profiles.open";
export const COMMAND_CAPTURE = "kimicode-plus.profiles.captureCurrent";

const STORAGE_PROFILES_KEY = "profiles.items";
const STORAGE_SETTINGS_KEY = "profiles.settings";
const STORAGE_HISTORY_KEY = "profiles.history";

const SYNC_EVENT = "ekdp-ac:state-changed";
const OFFICIAL_CONFIG_EVENT = "ekd:official-config-changed";
const ACTIVE_SESSION_EVENT = "ekd:active-session";

const HISTORY_LIMIT = 20;
const TIMEOUT_MIN_SECONDS = 60;
const TIMEOUT_MAX_SECONDS = 7200;
const TIMEOUT_MIN_MINUTES = 1;
const TIMEOUT_MAX_MINUTES = 120;
const STEPS_MIN = 1;
const STEPS_MAX = 5000;
const EVAL_DEBOUNCE_MS = 280;

const LAYERS_ICON_PATH = "M12 3 2 8l10 5 10-5-10-5ZM2 13l10 5 10-5M2 18l10 5 10-5";

const ICONS = Object.freeze({
  layers: [
    "M12 3 2 8l10 5 10-5-10-5Z",
    "M2 13l10 5 10-5",
    "M2 18l10 5 10-5",
  ],
  refresh: [
    "M20 11a8 8 0 0 0-14.5-4.6L4 8",
    "M4 4v4h4",
    "M4 13a8 8 0 0 0 14.5 4.6L20 16",
    "M20 20v-4h-4",
  ],
  plus: ["M12 5v14", "M5 12h14"],
  camera: [
    "M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z",
    "M12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z",
  ],
  folder: [
    "M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z",
  ],
  check: ["M20 6 9 17l-5-5"],
  close: ["M18 6 6 18", "M6 6l12 12"],
  alert: [
    "M10.3 3.9 2.2 18a2 2 0 0 0 1.7 3h16.2a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z",
    "M12 9v4",
    "M12 17h.01",
  ],
  back: ["M15 18l-6-6 6-6"],
  up: ["M18 15l-6-6-6 6"],
  down: ["M6 9l6 6 6-6"],
  trash: [
    "M3 6h18",
    "M8 6V4h8v2",
    "M6 6l1 14h10l1-14",
  ],
  copy: [
    "M9 9h11v11H9z",
    "M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1",
  ],
  diff: [
    "M12 3v18",
    "M5 8h4",
    "M7 6v4",
    "M15 16h4",
  ],
});

const DECISIONS = Object.freeze([
  { value: "allow", label: "允许" },
  { value: "ask", label: "询问" },
  { value: "deny", label: "拒绝" },
]);

const DECISION_LABELS = Object.freeze({
  allow: "允许",
  ask: "询问",
  deny: "拒绝",
});

const SCOPES = Object.freeze([
  { value: "user", label: "用户级" },
  { value: "project", label: "项目级" },
]);

const SCOPE_LABELS = Object.freeze({
  user: "用户级",
  project: "项目级",
});

const CAPABILITY_LABELS = Object.freeze({
  image_in: "图片",
  video_in: "视频",
  tool_use: "工具",
  thinking: "思考",
  always_thinking: "始终思考",
});

let uidSeq = 0;

function nextId(prefix = "pf") {
  uidSeq += 1;
  return `${prefix}-${Date.now().toString(36)}-${uidSeq.toString(36)}`;
}

function errorText(err) {
  if (!err) return "未知错误";
  if (typeof err === "string") return err.trim() || "未知错误";
  if (typeof err.message === "string" && err.message.trim()) return err.message.trim();
  return String(err);
}

export function isConflictError(cause) {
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

function isWindowsPath(raw) {
  return /^[A-Za-z]:[\\/]/.test(String(raw ?? "")) || String(raw ?? "").startsWith("\\\\");
}

// POSIX 路径只按 "/" 分段（文件名中的 "\" 是合法字符）且区分大小写；
// Windows 路径按 [\\/] 分段并整条转换为小写后规范盘符（Windows 文件系统
// 大小写不敏感，C:\Users\Work 与 c:\users\work 是同一目录），两者都完整
// 解析 "." 与 ".." 段后再做目录前缀匹配。
export function normalizeDirectoryPath(raw) {
  const trimmed = String(raw ?? "").trim();
  if (!trimmed) return "";

  if (trimmed.startsWith("\\\\")) {
    const unified = `//${trimmed.slice(2).replace(/[\\/]+/g, "/").toLowerCase()}`;
    const segments = unified.split("/");
    const stack = [];
    for (const seg of segments) {
      if (!seg || seg === ".") continue;
      if (seg === "..") {
        if (stack.length > 2) stack.pop();
        continue;
      }
      stack.push(seg);
    }
    return stack.length >= 2 ? `${stack.join("/")}` : "//";
  }

  const win = isWindowsPath(trimmed);
  const unified = win ? trimmed.replace(/[\\/]+/g, "/").toLowerCase() : trimmed;

  let prefix = "";
  let rest = unified;
  if (win) {
    prefix = `${unified[0].toLowerCase()}:/`;
    rest = unified.slice(3);
  } else if (unified.startsWith("/")) {
    prefix = "/";
    rest = unified.slice(1);
  }

  const stack = [];
  for (const seg of rest.split("/")) {
    if (!seg || seg === ".") continue;
    if (seg === "..") {
      if (stack.length > 0) {
        stack.pop();
      } else if (!prefix) {
        stack.push("..");
      }
      continue;
    }
    stack.push(seg);
  }

  if (win) {
    return stack.length > 0 ? `${prefix}${stack.join("/")}` : prefix;
  }
  if (prefix === "/") {
    return stack.length > 0 ? `/${stack.join("/")}` : "/";
  }
  return stack.length > 0 ? stack.join("/") : "";
}

function hasParentTraversal(raw) {
  const trimmed = String(raw ?? "").trim();
  if (!trimmed) return false;
  if (isWindowsPath(trimmed)) {
    return trimmed.replace(/[\\/]+/g, "/").split("/").some(seg => seg === "..");
  }
  return trimmed.split("/").some(seg => seg === "..");
}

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
  const pad = v => String(v).padStart(2, "0");
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export function isDirectoryMatch(cwd, boundDir, matchMode = "prefix") {
  const normCwd = normalizeDirectoryPath(cwd);
  const normDir = normalizeDirectoryPath(boundDir);
  if (!normCwd || !normDir) return null;
  if (normCwd === normDir) {
    return { kind: "exact", specificity: normDir.length };
  }
  if (matchMode === "exact") return null;
  if (normDir === "/") {
    if (normCwd.startsWith("/")) {
      return { kind: "prefix", specificity: 1 };
    }
    return null;
  }
  if (/^[a-z]:\/$/.test(normDir)) {
    if (normCwd.startsWith(normDir)) {
      return { kind: "prefix", specificity: normDir.length };
    }
    return null;
  }
  if (normCwd.startsWith(`${normDir}/`)) {
    return { kind: "prefix", specificity: normDir.length };
  }
  return null;
}

export function matchProfileForDirectory(profiles, cwd) {
  const normCwd = normalizeDirectoryPath(cwd);
  if (!normCwd || !Array.isArray(profiles) || profiles.length === 0) return null;
  const candidates = [];
  for (const profile of profiles) {
    if (!profile || typeof profile !== "object") continue;
    const match = isDirectoryMatch(normCwd, profile.directory, profile.matchMode);
    if (!match) continue;
    candidates.push({
      profile,
      matchType: match.kind,
      modeExactRank: profile.matchMode === "exact" ? 1 : 0,
      specificity: match.specificity,
      updatedAt: Number(profile.updatedAt) || 0,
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
    matchType: candidates[0].matchType,
  };
}

function parseOptionalPositiveInt(raw) {
  if (raw === null || raw === undefined || raw === "") return null;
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

export function secondsToTimeoutMinutes(timeoutSeconds) {
  const sec = parseOptionalPositiveInt(timeoutSeconds);
  if (sec === null) return null;
  return Math.max(TIMEOUT_MIN_MINUTES, Math.min(TIMEOUT_MAX_MINUTES, Math.round(sec / 60)));
}

function normalizeRuleItem(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const rest = { ...raw };
  delete rest.rowId;
  delete rest.rest;
  delete rest.decision;
  delete rest.scope;
  delete rest.pattern;
  delete rest.reason;
  const decision = raw.decision === "allow" || raw.decision === "deny" || raw.decision === "ask"
    ? raw.decision
    : "ask";
  const scope = raw.scope === "project" || raw.scope === "user" ? raw.scope : "user";
  const pattern = typeof raw.pattern === "string" ? raw.pattern : "";
  const reason = typeof raw.reason === "string" ? raw.reason : "";
  return {
    decision,
    scope,
    pattern,
    reason,
    ...(Object.keys(rest).length > 0 ? { rest } : {}),
  };
}

function serializeRuleForApi(rule) {
  const base = rule && typeof rule.rest === "object" && rule.rest && !Array.isArray(rule.rest)
    ? { ...rule.rest }
    : {};
  const payload = {
    ...base,
    decision: rule.decision === "allow" || rule.decision === "deny" || rule.decision === "ask" ? rule.decision : "ask",
    scope: rule.scope === "project" || rule.scope === "user" ? rule.scope : "user",
    pattern: String(rule.pattern ?? "").trim(),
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
  return `{${keys.map(k => `${JSON.stringify(k)}:${canonicalJSON(value[k])}`).join(",")}}`;
}

function normalizePoolEntries(rawEntries) {
  if (!Array.isArray(rawEntries)) return [];
  const out = [];
  for (const item of rawEntries) {
    if (!item || typeof item !== "object") continue;
    const key = typeof item.key === "string" ? item.key.trim() : "";
    const desc = typeof item.desc === "string"
      ? item.desc.trim()
      : (typeof item.description === "string" ? item.description.trim() : "");
    if (key || desc) {
      out.push({ key, desc });
    }
  }
  return out;
}

// 宿主 agents.pool.get 现返回精确毫秒字段 timeoutMs（0 = 未设置），
// agents.pool.set 也接受 timeoutMs（1000..7200000，与 timeoutMinutes/clearTimeout
// 互斥）并在 revision 计算中使用毫秒。非整分钟值（如 90000ms）必须走 timeoutMs
// 原样写回，绝不截断成分钟丢失精度。
const TIMEOUT_MS_MIN = 1000;
const TIMEOUT_MS_MAX = 120 * 60000;

export function resolvePoolTimeoutWrite(pool) {
  if (!pool || typeof pool !== "object") return null;
  if (pool.clearTimeout === true) return { clearTimeout: true };
  const rawMs = pool.timeoutMs ?? pool.timeout_ms;
  const ms = parseOptionalPositiveInt(rawMs);
  if (ms !== null && ms >= TIMEOUT_MS_MIN && ms <= TIMEOUT_MS_MAX) {
    return { timeoutMs: ms };
  }
  const minutes = secondsToTimeoutMinutes(pool.timeoutSeconds);
  if (minutes !== null) {
    return { timeoutMinutes: minutes };
  }
  return null;
}

// 毫秒精度读取：优先精确 timeoutMs，其次秒/分钟换算。预览 diff、采集、
// 表单回填与保存全链路用它，60000 vs 90000 这类非整分钟差异必须被检出。
export function resolvePoolTimeoutMs(pool) {
  if (!pool || typeof pool !== "object") return 0;
  const direct = Number(pool.timeoutMs ?? pool.timeout_ms);
  if (Number.isFinite(direct) && direct > 0) return Math.round(direct);
  const seconds = Number(pool.timeoutSeconds);
  if (Number.isFinite(seconds) && seconds > 0) return Math.round(seconds * 1000);
  const minutes = Number(pool.timeoutMinutes);
  if (Number.isFinite(minutes) && minutes > 0) return Math.round(minutes * 60000);
  return 0;
}

// M2：精确毫秒 → 编辑器初始展示秒文本（90000 → "90"，90500 → "90.5"）。
function formatTimeoutSecondsText(ms) {
  if (!Number.isFinite(Number(ms)) || Number(ms) <= 0) return "";
  const seconds = Number(ms) / 1000;
  return Number.isInteger(seconds) ? String(seconds) : String(Math.round(seconds * 10) / 10);
}

export function resolveEffectiveDefaultModel(entries, preferredDefault) {
  const keys = (Array.isArray(entries) ? entries : [])
    .map(item => String(item?.key ?? "").trim())
    .filter(Boolean);
  if (keys.length === 0) return "";
  const preferred = String(preferredDefault ?? "").trim();
  if (preferred && keys.includes(preferred)) return preferred;
  return keys[0];
}

export function normalizeProfile(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  const rawPool = src.agentPool && typeof src.agentPool === "object" ? src.agentPool : {};
  const entries = normalizePoolEntries(rawPool.entries);
  const timeoutSeconds = parseOptionalPositiveInt(
    rawPool.timeoutSeconds ?? (rawPool.timeoutMinutes > 0 ? rawPool.timeoutMinutes * 60 : null),
  );
  const timeoutMs = parseOptionalPositiveInt(rawPool.timeoutMs ?? rawPool.timeout_ms);
  const maxSteps = parseOptionalPositiveInt(rawPool.maxSteps ?? rawPool.maxStepsPerTurn);
  const rules = Array.isArray(src.rules)
    ? src.rules.map(normalizeRuleItem).filter(Boolean)
    : [];
  const now = Date.now();
  return {
    id: typeof src.id === "string" && src.id.trim() ? src.id.trim() : nextId("profile"),
    name: typeof src.name === "string" ? src.name.trim() : "",
    note: typeof src.note === "string" ? src.note.trim() : "",
    directory: typeof src.directory === "string" ? src.directory.trim() : "",
    matchMode: src.matchMode === "exact" ? "exact" : "prefix",
    applyDefaultModel: Boolean(src.applyDefaultModel),
    defaultModel: typeof src.defaultModel === "string" ? src.defaultModel.trim() : "",
    applyAgentPool: Boolean(src.applyAgentPool),
    agentPool: {
      entries,
      defaultModel: typeof rawPool.defaultModel === "string" ? rawPool.defaultModel.trim() : "",
      timeoutSeconds,
      timeoutMs: timeoutMs !== null ? timeoutMs : null,
      maxSteps,
    },
    applyRules: Boolean(src.applyRules),
    dangerousCommandGuard: typeof src.dangerousCommandGuard === "boolean" ? src.dangerousCommandGuard : true,
    rules,
    createdAt: Number.isFinite(Number(src.createdAt)) && Number(src.createdAt) > 0 ? Number(src.createdAt) : now,
    updatedAt: Number.isFinite(Number(src.updatedAt)) && Number(src.updatedAt) > 0 ? Number(src.updatedAt) : now,
  };
}

function validateRulePattern(pattern) {
  const trimmed = String(pattern ?? "").trim();
  if (!trimmed) return "请填写工具名或匹配表达式。";
  const open = trimmed.indexOf("(");
  const close = trimmed.indexOf(")");
  if (open === -1) {
    if (close !== -1) return "存在未配对的右括号。";
    if (/\s/.test(trimmed)) return "不带参数的工具名不能包含空格；如需匹配参数请使用 工具名(参数模式) 格式。";
    return null;
  }
  if (open === 0) return "左括号前必须填写工具名。";
  if (/\s/.test(trimmed.slice(0, open))) return "左括号前的工具名不能包含空格。";
  if (!trimmed.endsWith(")")) return "括号未闭合。";
  return null;
}

export function validateProfile(profile) {
  const errors = [];
  if (!String(profile?.name ?? "").trim()) {
    errors.push("预设名称不能为空。");
  }
  const dir = String(profile?.directory ?? "").trim();
  if (!dir) {
    errors.push("请填写或选择绑定的项目目录路径。");
  } else if (!dir.startsWith("/") && !isWindowsPath(dir)) {
    errors.push("绑定目录必须是绝对路径（例如 /Users/... 或 C:\\...）。");
  }
  if (!profile?.applyDefaultModel && !profile?.applyAgentPool && !profile?.applyRules) {
    errors.push("请至少勾选一项要套用的配置（默认模型、子代理模型池或权限规则）。");
  }
  if (profile?.applyDefaultModel && !String(profile?.defaultModel ?? "").trim()) {
    errors.push("已启用默认模型，请选择或填写目标模型。");
  }
  if (profile?.applyAgentPool) {
    const entries = Array.isArray(profile?.agentPool?.entries) ? profile.agentPool.entries : [];
    const seen = new Set();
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
    const rawTimeout = profile?.agentPool?.timeoutSeconds;
    if (rawTimeout !== null && rawTimeout !== undefined && rawTimeout !== "") {
      const n = Number(rawTimeout);
      // M2：允许正数秒（含小数秒 90.5 → 90500ms），仅要求落在宿主毫秒区间。
      const ms = Math.round(n * 1000);
      if (!Number.isFinite(n) || n <= 0 || ms < TIMEOUT_MS_MIN || ms > TIMEOUT_MS_MAX) {
        errors.push(`子代理超时需填写 ${TIMEOUT_MIN_SECONDS}–${TIMEOUT_MAX_SECONDS} 秒之间的正数（支持精确到秒/毫秒，如 90.5），或留空表示不修改。`);
      }
    }
    const rawSteps = profile?.agentPool?.maxSteps;
    if (rawSteps !== null && rawSteps !== undefined && rawSteps !== "") {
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

function normalizeModelOptions(payload) {
  const items = Array.isArray(payload)
    ? payload
    : payload && typeof payload === "object" && Array.isArray(payload.items)
      ? payload.items
      : [];
  const out = [];
  const seen = new Set();
  for (const raw of items) {
    if (!raw || typeof raw !== "object") continue;
    const full = String(raw.model || raw.id || "").trim();
    if (!full) continue;
    const declared = String(raw.provider || "").trim();
    const slashIdx = full.indexOf("/");
    const splitProvider = slashIdx > 0 && slashIdx < full.length - 1 ? full.slice(0, slashIdx) : "";
    const splitModel = slashIdx > 0 && slashIdx < full.length - 1 ? full.slice(slashIdx + 1) : full;
    const provider = declared || splitProvider;
    const model = declared && full.startsWith(`${declared}/`) ? full.slice(declared.length + 1) : splitModel;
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
      label: labelParts.join(" · "),
    });
  }
  out.sort((a, b) => a.displayName.localeCompare(b.displayName, "zh-Hans-CN"));
  return out;
}

function normalizeLiveConfigSnapshot(configRaw, poolRaw, rulesRaw) {
  const cfg = configRaw && typeof configRaw === "object" ? configRaw : {};
  const defaultModel = typeof cfg.default_model === "string" && cfg.default_model.trim()
    ? cfg.default_model.trim()
    : (typeof cfg.defaultModel === "string" ? cfg.defaultModel.trim() : "");

  const pool = poolRaw && typeof poolRaw === "object" ? poolRaw : {};
  const poolEntries = normalizePoolEntries(pool.entries);
  const timeoutMs = Number.isFinite(Number(pool.timeoutMs ?? pool.timeout_ms)) && Number(pool.timeoutMs ?? pool.timeout_ms) > 0
    ? Math.round(Number(pool.timeoutMs ?? pool.timeout_ms))
    : 0;
  const timeoutMinutes = Number.isFinite(Number(pool.timeoutMinutes)) && Number(pool.timeoutMinutes) > 0
    ? Math.round(Number(pool.timeoutMinutes))
    : 0;
  const maxStepsPerTurn = Number.isFinite(Number(pool.maxStepsPerTurn)) && Number(pool.maxStepsPerTurn) > 0
    ? Math.round(Number(pool.maxStepsPerTurn))
    : 0;

  const rulesObj = rulesRaw && typeof rulesRaw === "object" ? rulesRaw : {};
  const rules = Array.isArray(rulesObj.rules)
    ? rulesObj.rules.map(normalizeRuleItem).filter(Boolean)
    : [];

  return {
    loadedAt: Date.now(),
    defaultModel,
    pool: {
      revision: typeof pool.revision === "string" ? pool.revision : "",
      entries: poolEntries,
      defaultModel: typeof pool.defaultModel === "string" ? pool.defaultModel.trim() : "",
      timeoutMs: timeoutMs > 0 ? timeoutMs : (timeoutMinutes > 0 ? timeoutMinutes * 60000 : 0),
      timeoutMinutes,
      timeoutSeconds: timeoutMinutes > 0 ? timeoutMinutes * 60 : null,
      maxStepsPerTurn,
    },
    rules: {
      revision: typeof rulesObj.revision === "string" ? rulesObj.revision : "",
      dangerousCommandGuard: typeof rulesObj.dangerousCommandGuard === "boolean" ? rulesObj.dangerousCommandGuard : true,
      rules,
    },
  };
}

function effectivePoolEntryPair(entry) {
  const key = String(entry?.key ?? "").trim();
  const desc = String(entry?.desc ?? "").trim() || key;
  return { key, desc };
}

function sameEffectivePoolEntries(a, b) {
  const left = (Array.isArray(a) ? a : []).map(effectivePoolEntryPair).filter(item => item.key);
  const right = (Array.isArray(b) ? b : []).map(effectivePoolEntryPair).filter(item => item.key);
  if (left.length !== right.length) return false;
  for (let i = 0; i < left.length; i += 1) {
    if (left[i].key !== right[i].key || left[i].desc !== right[i].desc) return false;
  }
  return true;
}

export function buildAgentPoolSetPayload(profile, revision) {
  const pool = profile?.agentPool || {};
  const cleaned = normalizePoolEntries(pool.entries).filter(e => e.key);
  const isClearing = cleaned.length === 0;
  const payload = isClearing
    ? { revision: String(revision ?? ""), clearPool: true, entries: [] }
    : {
      revision: String(revision ?? ""),
      clearPool: false,
      entries: cleaned,
      defaultModel: resolveEffectiveDefaultModel(cleaned, pool.defaultModel),
    };
  const timeoutWrite = resolvePoolTimeoutWrite(pool);
  if (timeoutWrite) {
    if (timeoutWrite.clearTimeout) payload.clearTimeout = true;
    else if (timeoutWrite.timeoutMs !== undefined) payload.timeoutMs = timeoutWrite.timeoutMs;
    else if (timeoutWrite.timeoutMinutes !== undefined) payload.timeoutMinutes = timeoutWrite.timeoutMinutes;
  }
  if (pool.clearMaxSteps === true) {
    payload.clearMaxSteps = true;
  } else {
    const maxSteps = parseOptionalPositiveInt(pool.maxSteps);
    if (maxSteps !== null) {
      payload.maxStepsPerTurn = Math.max(STEPS_MIN, Math.min(STEPS_MAX, maxSteps));
    }
  }
  return payload;
}

// 回退目标必须完整可回放：凡勾选回退的域，其原值与写入返回的最新 revision
// 都必须真实存在。缺失即拒绝破坏性覆写，绝不用默填 false / 旧 revision 谎报成功。
export function validateRollbackTarget(rollbackTarget) {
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
    if (typeof pool.defaultModel !== "string") missing.push("模型池默认模型缺失");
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

export function buildAgentRulesSetPayload(profile, revision) {
  const serialized = (Array.isArray(profile?.rules) ? profile.rules : []).map(serializeRuleForApi);
  return {
    revision: String(revision ?? ""),
    dangerousCommandGuard: Boolean(profile?.dangerousCommandGuard),
    rules: serialized,
  };
}

export function computeProfileDiff(profile, live) {
  if (!profile || !live) {
    return {
      hasChanges: false,
      changedCount: 0,
      changedLabels: [],
      defaultModel: { enabled: false, changed: false, current: "", target: "" },
      agentPool: {
        enabled: false,
        changed: false,
        entriesChanged: false,
        defaultModelChanged: false,
        timeoutChanged: false,
        stepsChanged: false,
        currentEntries: [],
        targetEntries: [],
        currentDefault: "",
        targetDefault: "",
        currentTimeoutMinutes: 0,
        targetTimeoutMinutes: null,
        currentMaxSteps: 0,
        targetMaxSteps: null,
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
        removedCount: 0,
      },
    };
  }

  const dmEnabled = Boolean(profile.applyDefaultModel) && Boolean(String(profile.defaultModel || "").trim());
  const dmCurrent = live.defaultModel || "";
  const dmTarget = String(profile.defaultModel || "").trim();
  const dmChanged = dmEnabled && dmCurrent !== dmTarget;

  const poolEnabled = Boolean(profile.applyAgentPool);
  const targetEntries = normalizePoolEntries(profile.agentPool?.entries).filter(e => e.key);
  const currentEntries = Array.isArray(live.pool?.entries) ? live.pool.entries : [];
  const targetDefault = targetEntries.length > 0
    ? resolveEffectiveDefaultModel(targetEntries, profile.agentPool?.defaultModel)
    : "";
  const currentDefault = live.pool?.defaultModel || "";
  const targetTimeoutMinutes = secondsToTimeoutMinutes(profile.agentPool?.timeoutSeconds);
  const currentTimeoutMinutes = Number(live.pool?.timeoutMinutes) || 0;
  // M2：差异判定用精确毫秒。预设带精确 timeoutMs 时按毫秒比较（60000 vs
  // 90000 必须检出）；预设只有分钟值时才退化到分钟比较。
  const targetTimeoutMs = resolvePoolTimeoutMs(profile.agentPool);
  const currentTimeoutMs = resolvePoolTimeoutMs(live.pool);
  const timeoutChanged = poolEnabled
    && (targetTimeoutMs > 0
      ? currentTimeoutMs !== targetTimeoutMs
      : (targetTimeoutMinutes !== null && currentTimeoutMinutes !== targetTimeoutMinutes));
  const targetMaxSteps = parseOptionalPositiveInt(profile.agentPool?.maxSteps);
  const currentMaxSteps = Number(live.pool?.maxStepsPerTurn) || 0;

  const entriesChanged = poolEnabled && !sameEffectivePoolEntries(currentEntries, targetEntries);
  const defaultModelChanged = poolEnabled && currentDefault !== targetDefault;
  const stepsChanged = poolEnabled && targetMaxSteps !== null && currentMaxSteps !== targetMaxSteps;
  const poolChanged = entriesChanged || defaultModelChanged || timeoutChanged || stepsChanged;

  const rulesEnabled = Boolean(profile.applyRules);
  const currentGuard = Boolean(live.rules?.dangerousCommandGuard);
  const targetGuard = Boolean(profile.dangerousCommandGuard);
  const currentSerialized = (Array.isArray(live.rules?.rules) ? live.rules.rules : []).map(serializeRuleForApi);
  const targetSerialized = (Array.isArray(profile.rules) ? profile.rules : []).map(serializeRuleForApi);
  const guardChanged = rulesEnabled && currentGuard !== targetGuard;
  const rulesChanged = rulesEnabled && canonicalJSON(currentSerialized) !== canonicalJSON(targetSerialized);

  const currentRuleKeys = new Map();
  for (const r of currentSerialized) {
    const k = canonicalJSON(r);
    currentRuleKeys.set(k, (currentRuleKeys.get(k) || 0) + 1);
  }
  const targetRuleKeys = new Map();
  for (const r of targetSerialized) {
    const k = canonicalJSON(r);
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
      target: dmTarget,
    },
    agentPool: {
      enabled: poolEnabled,
      changed: poolChanged,
      entriesChanged,
      defaultModelChanged,
      timeoutChanged,
      stepsChanged,
      currentEntries,
      targetEntries,
      currentDefault,
      targetDefault,
      currentTimeoutMinutes,
      targetTimeoutMinutes,
      currentMaxSteps,
      targetMaxSteps,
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
      removedCount,
    },
  };
}

function el(doc, tag, attrs = {}, children = []) {
  const node = doc.createElement(tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value === undefined || value === null || value === false) continue;
    if (key === "class") {
      node.className = String(value);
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
    if (child === null || child === undefined || child === false) continue;
    if (typeof child === "string" || typeof child === "number") {
      node.append(doc.createTextNode(String(child)));
    } else {
      node.append(child);
    }
  }
  return node;
}

function createSvg(doc, paths, size = 15) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = doc.createElementNS(ns, "svg");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.75");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  for (const d of paths) {
    const path = doc.createElementNS(ns, "path");
    path.setAttribute("d", d);
    svg.append(path);
  }
  return svg;
}

function detectColorScheme(ctx, doc) {
  try {
    const scheme = ctx?.ui?.theme?.()?.scheme;
    if (scheme === "dark" || scheme === "light") return scheme;
  } catch {
    // ignore theme read errors
  }
  const htmlScheme =
    doc?.documentElement?.getAttribute?.("data-color-scheme")
    || doc?.documentElement?.getAttribute?.("data-theme")
    || doc?.querySelector?.(".ekd-root")?.getAttribute?.("data-color-scheme");
  if (htmlScheme === "dark" || htmlScheme === "light") return htmlScheme;
  if (typeof globalThis.matchMedia === "function" && globalThis.matchMedia("(prefers-color-scheme: dark)").matches) {
    return "dark";
  }
  return "light";
}

function observeHostTheme(ctx, doc, applyScheme) {
  const sync = () => applyScheme(detectColorScheme(ctx, doc));
  sync();
  const cleanups = [];
  if (typeof MutationObserver === "function" && doc?.documentElement) {
    const observer = new MutationObserver(sync);
    observer.observe(doc.documentElement, {
      attributes: true,
      attributeFilter: ["data-color-scheme", "data-theme", "class"],
    });
    const ekdRoot = doc.querySelector?.(".ekd-root");
    if (ekdRoot) {
      observer.observe(ekdRoot, {
        attributes: true,
        attributeFilter: ["data-color-scheme", "data-theme", "class"],
      });
    }
    cleanups.push(() => observer.disconnect());
  }
  if (typeof globalThis.matchMedia === "function") {
    const mq = globalThis.matchMedia("(prefers-color-scheme: dark)");
    if (typeof mq.addEventListener === "function") {
      mq.addEventListener("change", sync);
      cleanups.push(() => mq.removeEventListener("change", sync));
    }
  }
  return () => {
    for (const fn of cleanups) {
      try { fn(); } catch {}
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
    const id = typeof ctx?.activeSessionId === "function"
      ? ctx.activeSessionId()
      : (typeof ctx?.sessions?.activeId === "function" ? ctx.sessions.activeId() : "");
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
    item.session?.metadata?.cwd,
  ];
  for (const val of candidates) {
    if (typeof val === "string" && val.trim()) return val.trim();
  }
  return "";
}

function safeSubscribe(ctx, scope, handler) {
  if (!ctx?.events?.on) return { dispose() {} };
  try {
    const sub = ctx.events.on(scope, handler);
    if (sub && typeof sub.dispose === "function") return sub;
    if (typeof sub === "function") return { dispose: sub };
  } catch {
    // scope not granted or unavailable
  }
  return { dispose() {} };
}

function broadcastConfigEvents(poolRes, rulesRes, anyChanged) {
  const target = typeof window !== "undefined" ? window : globalThis;
  if (!target || typeof target.dispatchEvent !== "function" || typeof CustomEvent !== "function") return;
  try {
    if (poolRes) {
      target.dispatchEvent(new CustomEvent(SYNC_EVENT, {
        detail: { scope: "pool", sourceId: PLUGIN_ID, data: poolRes },
      }));
    }
    if (rulesRes) {
      target.dispatchEvent(new CustomEvent(SYNC_EVENT, {
        detail: { scope: "rules", sourceId: PLUGIN_ID, data: rulesRes },
      }));
    }
    if (anyChanged) {
      target.dispatchEvent(new CustomEvent(OFFICIAL_CONFIG_EVENT, {
        detail: { sourceId: PLUGIN_ID },
      }));
    }
  } catch {
    // ignore headless dispatch issues
  }
}

function createSwitchButton(doc, { checked, label, description, disabled = false, onChange }) {
  const wrap = el(doc, "div", { class: "pf-switch-row" });
  const copy = el(doc, "div", { class: "pf-switch-copy" }, [
    el(doc, "span", { class: "pf-switch-label", text: label }),
    description ? el(doc, "span", { class: "pf-switch-desc", text: description }) : null,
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
    },
  }, [el(doc, "span", { class: "pf-switch-thumb" })]);
  wrap.append(copy, btn);
  return wrap;
}

const RIGHT_PANEL_CSS = `
:host {
  display: flex;
  flex-direction: column;
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
  height: 100%;
  color-scheme: light;
  --pf-bg: var(--color-bg, #ffffff);
  --pf-surface: var(--color-surface, #ffffff);
  --pf-surface-2: var(--color-bg-secondary, #f5f5f5);
  --pf-text: var(--color-text, rgba(0, 0, 0, 0.9));
  --pf-muted: var(--color-text-muted, #626262);
  --pf-line: var(--color-line, rgba(0, 0, 0, 0.1));
  --pf-border: var(--color-border, rgba(0, 0, 0, 0.14));
  --pf-hover: var(--color-hover, rgba(0, 0, 0, 0.05));
  --pf-accent: var(--blue, var(--color-accent, #1783ff));
  --pf-ok: var(--color-success, #16a34a);
  --pf-warn: var(--color-warning, #d97706);
  --pf-danger: var(--color-danger, #dc2626);
  --pf-font: var(--font-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, "PingFang SC", sans-serif);
  --pf-mono: var(--font-mono, ui-monospace, "SF Mono", Menlo, Consolas, monospace);
  color: var(--pf-text);
  font: 13px/1.5 var(--pf-font);
}

:host([data-scheme="dark"]) {
  color-scheme: dark;
  --pf-bg: var(--color-bg, #121212);
  --pf-surface: var(--color-surface, #1f1f1f);
  --pf-surface-2: var(--color-bg-secondary, #1a1a1a);
  --pf-text: var(--color-text, rgba(255, 255, 255, 0.84));
  --pf-muted: var(--color-text-muted, #9a9a9a);
  --pf-line: var(--color-line, rgba(255, 255, 255, 0.12));
  --pf-border: var(--color-border, rgba(255, 255, 255, 0.16));
  --pf-hover: var(--color-hover, rgba(255, 255, 255, 0.06));
  --pf-accent: var(--blue, var(--color-accent, #1a88ff));
  --pf-ok: var(--color-success, #4ade80);
  --pf-warn: var(--color-warning, #fbbf24);
  --pf-danger: var(--color-danger, #f87171);
}

* { box-sizing: border-box; }

.pf-shell {
  display: flex;
  flex-direction: column;
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
  background: var(--pf-bg);
  -webkit-app-region: no-drag;
}

button, input, select, textarea, summary {
  -webkit-app-region: no-drag;
  font-family: inherit;
}

button:focus-visible, input:focus-visible, select:focus-visible, textarea:focus-visible, summary:focus-visible {
  outline: 2px solid var(--pf-accent);
  outline-offset: 1px;
}

.pf-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 12px 14px 10px;
  border-bottom: 1px solid var(--pf-line);
  background: var(--pf-bg);
  flex-shrink: 0;
}

.pf-head-left {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.pf-head-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--pf-accent);
  flex-shrink: 0;
}

.pf-title-wrap {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.pf-title {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  line-height: 1.3;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.pf-sub {
  font-size: 11.5px;
  color: var(--pf-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.pf-head-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

.pf-scroll {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  padding: 12px 14px 18px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.pf-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  height: 28px;
  padding: 0 10px;
  border: 1px solid var(--pf-border);
  border-radius: 6px;
  background: var(--pf-surface);
  color: var(--pf-text);
  font-size: 12px;
  font-weight: 500;
  line-height: 1;
  cursor: pointer;
  white-space: nowrap;
  transition: background-color 120ms ease, border-color 120ms ease;
}

.pf-btn:hover:not(:disabled) {
  background: var(--pf-hover);
}

.pf-btn:disabled {
  opacity: 0.52;
  cursor: not-allowed;
}

.pf-btn.is-primary {
  border-color: var(--pf-accent);
  background: var(--pf-accent);
  color: #ffffff;
}

.pf-btn.is-primary:hover:not(:disabled) {
  background: var(--pf-accent);
  filter: brightness(0.95);
}

.pf-btn.is-danger {
  border-color: var(--pf-danger);
  background: var(--pf-danger);
  color: #ffffff;
}

.pf-btn.is-danger:hover:not(:disabled) {
  background: var(--pf-danger);
  filter: brightness(0.94);
}

.pf-btn.is-ghost {
  border-color: transparent;
  background: transparent;
  color: var(--pf-muted);
  padding: 0 7px;
}

.pf-btn.is-ghost:hover:not(:disabled) {
  background: var(--pf-hover);
  color: var(--pf-text);
}

.pf-btn.is-ghost-danger {
  border-color: transparent;
  background: transparent;
  color: var(--pf-danger);
  padding: 0 7px;
}

.pf-btn.is-ghost-danger:hover:not(:disabled) {
  background: color-mix(in srgb, var(--pf-danger) 12%, transparent);
}

.pf-btn.is-xs {
  height: 24px;
  padding: 0 8px;
  font-size: 11.5px;
}

.pf-icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  padding: 0;
  border: 1px solid var(--pf-border);
  border-radius: 6px;
  background: var(--pf-surface);
  color: var(--pf-muted);
  cursor: pointer;
  flex-shrink: 0;
}

.pf-icon-btn:hover:not(:disabled) {
  background: var(--pf-hover);
  color: var(--pf-text);
}

.pf-icon-btn:disabled {
  opacity: 0.42;
  cursor: not-allowed;
}

.pf-icon-btn.is-danger:hover:not(:disabled) {
  color: var(--pf-danger);
  border-color: color-mix(in srgb, var(--pf-danger) 45%, var(--pf-border));
}

.pf-card {
  border: 1px solid var(--pf-line);
  border-radius: 8px;
  background: var(--pf-surface);
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.pf-card.is-matched {
  border-color: color-mix(in srgb, var(--pf-accent) 48%, var(--pf-line));
}

.pf-card.is-sunken {
  background: var(--pf-surface-2);
}

.pf-card-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
}

.pf-card-title-group {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  min-width: 0;
}

.pf-card-title {
  margin: 0;
  font-size: 13px;
  font-weight: 600;
  color: var(--pf-text);
  word-break: break-word;
}

.pf-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 1px 7px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 500;
  white-space: nowrap;
  background: var(--pf-surface-2);
  color: var(--pf-muted);
  border: 1px solid var(--pf-line);
}

.pf-pill.is-accent {
  background: color-mix(in srgb, var(--pf-accent) 13%, transparent);
  color: var(--pf-accent);
  border-color: color-mix(in srgb, var(--pf-accent) 30%, transparent);
}

.pf-pill.is-ok {
  background: color-mix(in srgb, var(--pf-ok) 13%, transparent);
  color: var(--pf-ok);
  border-color: color-mix(in srgb, var(--pf-ok) 30%, transparent);
}

.pf-pill.is-warn {
  background: color-mix(in srgb, var(--pf-warn) 14%, transparent);
  color: var(--pf-warn);
  border-color: color-mix(in srgb, var(--pf-warn) 32%, transparent);
}

.pf-pill.is-danger {
  background: color-mix(in srgb, var(--pf-danger) 14%, transparent);
  color: var(--pf-danger);
  border-color: color-mix(in srgb, var(--pf-danger) 32%, transparent);
}

.pf-mono {
  font-family: var(--pf-mono);
  font-size: 11.5px;
  word-break: break-all;
}

.pf-path-line {
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--pf-muted);
  font-size: 11.5px;
  min-width: 0;
}

.pf-path-text {
  font-family: var(--pf-mono);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  min-width: 0;
  flex: 1 1 auto;
}

.pf-note {
  margin: 0;
  font-size: 12px;
  color: var(--pf-muted);
  word-break: break-word;
}

.pf-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}

.pf-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 7px;
  border-radius: 6px;
  background: var(--pf-surface-2);
  color: var(--pf-text);
  font-size: 11.5px;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.pf-chip-label {
  color: var(--pf-muted);
}

.pf-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  padding-top: 2px;
}

.pf-spacer {
  flex: 1 1 auto;
}

.pf-banner {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 9px 11px;
  border-radius: 8px;
  border: 1px solid var(--pf-line);
  background: var(--pf-surface-2);
  font-size: 12px;
}

.pf-banner.is-ok {
  border-color: color-mix(in srgb, var(--pf-ok) 40%, var(--pf-line));
  background: color-mix(in srgb, var(--pf-ok) 9%, var(--pf-surface));
}

.pf-banner.is-warn {
  border-color: color-mix(in srgb, var(--pf-warn) 45%, var(--pf-line));
  background: color-mix(in srgb, var(--pf-warn) 10%, var(--pf-surface));
}

.pf-banner.is-danger {
  border-color: color-mix(in srgb, var(--pf-danger) 48%, var(--pf-line));
  background: color-mix(in srgb, var(--pf-danger) 10%, var(--pf-surface));
}

.pf-banner-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-weight: 600;
}

.pf-banner-msg {
  margin: 0;
  color: var(--pf-text);
  word-break: break-word;
}

.pf-switch-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.pf-switch-copy {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.pf-switch-label {
  font-size: 12.5px;
  font-weight: 500;
  color: var(--pf-text);
}

.pf-switch-desc {
  font-size: 11.5px;
  color: var(--pf-muted);
  line-height: 1.4;
}

.pf-switch {
  position: relative;
  width: 34px;
  height: 20px;
  padding: 2px;
  border: 0;
  border-radius: 999px;
  background: var(--pf-border);
  cursor: pointer;
  flex-shrink: 0;
  transition: background-color 140ms ease;
}

.pf-switch.is-on {
  background: var(--pf-accent);
}

.pf-switch:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.pf-switch-thumb {
  display: block;
  width: 16px;
  height: 16px;
  border-radius: 999px;
  background: #ffffff;
  transform: translateX(0);
  transition: transform 140ms ease;
}

.pf-switch.is-on .pf-switch-thumb {
  transform: translateX(14px);
}

.pf-empty {
  border: 1px dashed var(--pf-border);
  border-radius: 8px;
  padding: 22px 16px;
  text-align: center;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  background: var(--pf-surface-2);
}

.pf-empty-title {
  margin: 0;
  font-size: 13.5px;
  font-weight: 600;
}

.pf-empty-desc {
  margin: 0;
  font-size: 12px;
  color: var(--pf-muted);
  max-width: 320px;
}

.pf-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}

.pf-label {
  font-size: 11.5px;
  font-weight: 500;
  color: var(--pf-muted);
}

.pf-hint {
  font-size: 11px;
  color: var(--pf-muted);
  line-height: 1.4;
}

.pf-error-text {
  font-size: 11.5px;
  color: var(--pf-danger);
}

.pf-input, .pf-select, .pf-textarea {
  width: 100%;
  min-width: 0;
  border: 1px solid var(--pf-border);
  border-radius: 6px;
  background: var(--pf-bg);
  color: var(--pf-text);
  font-size: 12.5px;
  padding: 5px 8px;
}

.pf-input, .pf-select {
  height: 30px;
}

.pf-textarea {
  min-height: 54px;
  resize: vertical;
  line-height: 1.45;
}

.pf-input.is-invalid {
  border-color: var(--pf-danger);
}

.pf-input-row {
  display: flex;
  align-items: center;
  gap: 6px;
}

.pf-grid-2 {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.pf-sub-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.pf-sub-item {
  border: 1px solid var(--pf-line);
  border-radius: 6px;
  background: var(--pf-surface-2);
  padding: 8px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.pf-sub-item-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.pf-rank {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 22px;
  height: 20px;
  padding: 0 6px;
  border-radius: 5px;
  background: var(--pf-surface);
  border: 1px solid var(--pf-line);
  font-family: var(--pf-mono);
  font-size: 11px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.pf-diff-box {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px 10px;
  border-radius: 6px;
  background: var(--pf-surface-2);
  font-size: 12px;
}

.pf-diff-row {
  display: grid;
  grid-template-columns: 74px minmax(0, 1fr);
  gap: 6px;
  align-items: baseline;
}

.pf-diff-k {
  color: var(--pf-muted);
  font-size: 11.5px;
}

.pf-diff-v {
  color: var(--pf-text);
  word-break: break-word;
}

.pf-rule-preview {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  padding: 4px 6px;
  border-radius: 5px;
  background: var(--pf-surface);
  border: 1px solid var(--pf-line);
  font-size: 11.5px;
}

.pf-step-row {
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 8px 10px;
  border-radius: 6px;
  border: 1px solid var(--pf-line);
  background: var(--pf-surface-2);
}

.pf-step-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 12.5px;
  font-weight: 500;
}

.pf-step-detail {
  font-size: 11.5px;
  color: var(--pf-muted);
  word-break: break-word;
}

.pf-details {
  border: 1px solid var(--pf-line);
  border-radius: 8px;
  background: var(--pf-surface);
  overflow: hidden;
}

.pf-details > summary {
  list-style: none;
  cursor: pointer;
  padding: 9px 11px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 12.5px;
  font-weight: 600;
  background: var(--pf-surface-2);
  user-select: none;
}

.pf-details > summary::-webkit-details-marker {
  display: none;
}

.pf-details-body {
  padding: 10px 11px;
  display: flex;
  flex-direction: column;
  gap: 7px;
  border-top: 1px solid var(--pf-line);
}

.pf-history-item {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 7px 9px;
  border-radius: 6px;
  background: var(--pf-surface-2);
  font-size: 11.5px;
}

.pf-history-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.pf-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
  padding: 10px 14px;
  border-top: 1px solid var(--pf-line);
  background: var(--pf-bg);
  flex-shrink: 0;
}

@media (prefers-reduced-motion: reduce) {
  .pf-btn, .pf-switch, .pf-switch-thumb {
    transition: none !important;
  }
}
`;

const FLOATING_PROMPT_CSS = `
:host {
  all: initial;
  position: fixed;
  top: 52px;
  right: 16px;
  z-index: 2147482900;
  max-width: min(390px, calc(100vw - 32px));
  pointer-events: none;
  color-scheme: light;
  --pf-bg: var(--color-surface, #ffffff);
  --pf-surface-2: var(--color-bg-secondary, #f5f5f5);
  --pf-text: var(--color-text, rgba(0, 0, 0, 0.9));
  --pf-muted: var(--color-text-muted, #626262);
  --pf-border: var(--color-border, rgba(0, 0, 0, 0.14));
  --pf-hover: var(--color-hover, rgba(0, 0, 0, 0.05));
  --pf-accent: var(--blue, var(--color-accent, #1783ff));
  --pf-font: var(--font-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, "PingFang SC", sans-serif);
  --pf-mono: var(--font-mono, ui-monospace, "SF Mono", Menlo, Consolas, monospace);
  font: 12.5px/1.45 var(--pf-font);
  color: var(--pf-text);
}

:host([data-scheme="dark"]) {
  color-scheme: dark;
  --pf-bg: var(--color-surface, #1f1f1f);
  --pf-surface-2: var(--color-bg-secondary, #2a2a2a);
  --pf-text: var(--color-text, rgba(255, 255, 255, 0.88));
  --pf-muted: var(--color-text-muted, #a3a3a3);
  --pf-border: var(--color-border, rgba(255, 255, 255, 0.16));
  --pf-hover: var(--color-hover, rgba(255, 255, 255, 0.08));
  --pf-accent: var(--blue, var(--color-accent, #1a88ff));
}

* { box-sizing: border-box; }

.pf-float-card {
  pointer-events: auto;
  display: flex;
  flex-direction: column;
  gap: 7px;
  padding: 10px 12px;
  border-radius: 8px;
  border: 1px solid color-mix(in srgb, var(--pf-accent) 40%, var(--pf-border));
  border-left: 3px solid var(--pf-accent);
  background: var(--pf-bg);
  color: var(--pf-text);
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.16);
  -webkit-app-region: no-drag;
}

.pf-float-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.pf-float-head {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  font-weight: 600;
  font-size: 12.5px;
}

.pf-float-icon {
  display: inline-flex;
  color: var(--pf-accent);
  flex-shrink: 0;
}

.pf-float-title {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.pf-float-sub {
  margin: 0;
  font-size: 11.5px;
  color: var(--pf-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.pf-float-chips {
  display: flex;
  align-items: center;
  gap: 5px;
  flex-wrap: wrap;
}

.pf-float-chip {
  padding: 1px 6px;
  border-radius: 5px;
  background: var(--pf-surface-2);
  color: var(--pf-text);
  font-size: 11px;
}

.pf-float-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  padding-top: 1px;
}

button {
  -webkit-app-region: no-drag;
  font-family: inherit;
  cursor: pointer;
}

button:focus-visible {
  outline: 2px solid var(--pf-accent);
  outline-offset: 1px;
}

.pf-f-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 25px;
  padding: 0 9px;
  border-radius: 6px;
  border: 1px solid var(--pf-border);
  background: transparent;
  color: var(--pf-text);
  font-size: 11.5px;
  font-weight: 500;
  white-space: nowrap;
}

.pf-f-btn:hover:not(:disabled) {
  background: var(--pf-hover);
}

.pf-f-btn.is-primary {
  border-color: var(--pf-accent);
  background: var(--pf-accent);
  color: #ffffff;
}

.pf-f-btn.is-primary:hover:not(:disabled) {
  background: var(--pf-accent);
  filter: brightness(0.95);
}

.pf-f-btn.is-ghost {
  border-color: transparent;
  color: var(--pf-muted);
  padding: 0 7px;
}

.pf-f-btn.is-ghost:hover:not(:disabled) {
  color: var(--pf-text);
  background: var(--pf-hover);
}

.pf-f-close {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  border: 0;
  border-radius: 5px;
  background: transparent;
  color: var(--pf-muted);
  flex-shrink: 0;
}

.pf-f-close:hover {
  background: var(--pf-hover);
  color: var(--pf-text);
}
`;

export async function activate(ctx) {
  let disposed = false;
  let panelHandle = null;
  let floatingHandle = null;
  let floatingRender = null;
  let evalTimer = null;
  let noticeTimer = null;
  let evalSeq = 0;
  let liveFetchSeq = 0;

  const panelRenderers = new Set();
  const subscriptions = [];
  const registeredCommands = [];
  const ignoredSessionKeys = new Set();
  const ignoredDirKeys = new Map();

  const state = {
    profiles: [],
    settings: { autoPrompt: true },
    history: [],
    models: [],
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
    capturing: false,
  };

  function setNotice(tone, text, ttlMs = 4500) {
    if (noticeTimer) {
      clearTimeout(noticeTimer);
      noticeTimer = null;
    }
    state.notice = text ? { tone, text } : null;
    notifyUI();
    if (text && ttlMs > 0) {
      noticeTimer = setTimeout(() => {
        noticeTimer = null;
        if (disposed) return;
        state.notice = null;
        notifyUI();
      }, ttlMs);
    }
  }

  async function loadStorage() {
    if (disposed || !ctx?.storage?.get) return;
    try {
      const [rawProfiles, rawSettings, rawHistory] = await Promise.all([
        ctx.storage.get(STORAGE_PROFILES_KEY).catch(() => undefined),
        ctx.storage.get(STORAGE_SETTINGS_KEY).catch(() => undefined),
        ctx.storage.get(STORAGE_HISTORY_KEY).catch(() => undefined),
      ]);
      if (disposed) return;
      if (Array.isArray(rawProfiles)) {
        state.profiles = rawProfiles.map(normalizeProfile);
      }
      if (rawSettings && typeof rawSettings === "object") {
        state.settings = {
          autoPrompt: typeof rawSettings.autoPrompt === "boolean" ? rawSettings.autoPrompt : true,
        };
      }
      if (Array.isArray(rawHistory)) {
        state.history = rawHistory
          .filter(item => item && typeof item === "object" && typeof item.profileName === "string")
          .slice(0, HISTORY_LIMIT);
      }
    } catch (err) {
      ctx?.log?.("warn", `读取工作区预设存储失败：${errorText(err)}`);
    }
  }

  async function saveProfilesToStorage() {
    if (disposed || !ctx?.storage?.set) {
      throw new Error("宿主存储不可用或插件已停用");
    }
    try {
      await ctx.storage.set(STORAGE_PROFILES_KEY, state.profiles);
    } catch (err) {
      ctx?.log?.("error", `保存工作区预设失败：${errorText(err)}`);
      throw err;
    }
  }

  async function saveSettingsToStorage() {
    if (disposed || !ctx?.storage?.set) {
      throw new Error("宿主存储不可用或插件已停用");
    }
    await ctx.storage.set(STORAGE_SETTINGS_KEY, state.settings);
  }

  async function saveHistoryToStorage() {
    if (disposed || !ctx?.storage?.set) {
      return;
    }
    try {
      await ctx.storage.set(STORAGE_HISTORY_KEY, state.history.slice(0, HISTORY_LIMIT));
    } catch (err) {
      ctx?.log?.("warn", `保存套用记录失败：${errorText(err)}`);
    }
  }

  function appendApplyHistory(record) {
    state.history = [record, ...state.history].slice(0, HISTORY_LIMIT);
    void saveHistoryToStorage();
  }

  async function fetchModels() {
    if (disposed) return state.models;
    try {
      const raw = typeof ctx?.models?.list === "function"
        ? await ctx.models.list()
        : await ctx.core.request("models.list");
      if (disposed) return state.models;
      state.models = normalizeModelOptions(raw);
      state.modelsError = null;
    } catch (err) {
      if (disposed) return state.models;
      state.modelsError = errorText(err);
    }
    return state.models;
  }

  async function fetchLiveConfig({ silent = false } = {}) {
    if (disposed) return state.live;
    const seq = ++liveFetchSeq;
    const targetCwd = state.activeCwd;
    if (!silent) {
      state.liveLoading = true;
      notifyUI();
    }
    try {
      const [cfgRaw, poolRaw, rulesRaw] = await Promise.all([
        ctx.core.request("config.get"),
        ctx.core.request("agents.pool.get"),
        ctx.core.request("agents.rules.get"),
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
        const items = Array.isArray(listRes) ? listRes : (Array.isArray(listRes?.items) ? listRes.items : []);
        const activeItems = items.filter(item => !item?.archived);
        if (activeItems.length === 1) {
          return extractSessionCwd(activeItems[0]);
        }
      } catch {
        // ignore
      }
      return "";
    }
    try {
      const listRes = await ctx.core.request("sessions.list");
      const items = Array.isArray(listRes) ? listRes : (Array.isArray(listRes?.items) ? listRes.items : []);
      const found = items.find(s => String(s?.id || s?.sessionId || s?.session_id || "").trim() === activeId);
      const fromList = extractSessionCwd(found);
      if (fromList) return fromList;
    } catch {
      // fall through to sessions.view
    }
    try {
      const viewRes = await ctx.core.request("sessions.view", { id: activeId });
      const fromView = extractSessionCwd(viewRes);
      if (fromView) return fromView;
    } catch {
      // ignore view failure
    }
    return "";
  }

  function isPromptIgnored(profileId, sessionId, cwd) {
    const normCwd = normalizeDirectoryPath(cwd);
    if (sessionId && ignoredSessionKeys.has(`${sessionId}::${profileId}`)) return true;
    // 仅在会话 ID 缺失时使用带时限的目录级兜底，避免同一目录新建会话被误屏蔽。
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
      return;
    }
    const normCwd = normalizeDirectoryPath(cwd);
    if (normCwd) {
      ignoredDirKeys.set(`${normCwd}::${profileId}`, { until: Date.now() + 5 * 60 * 1000 });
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
    state.matchedDiff = matched && state.live ? computeProfileDiff(matched.profile, state.live) : null;
  }

  async function evaluateWorkspace({ sessionIdHint = "", refreshLive = true, silent = true, refreshPreview = false } = {}) {
    if (disposed) return;
    const seq = ++evalSeq;
    const cwd = await resolveActiveSessionCwd(sessionIdHint);
    if (disposed || seq !== evalSeq) return;
    state.activeCwd = cwd;

    const matched = cwd ? matchProfileForDirectory(state.profiles, cwd) : null;
    if (refreshLive && (matched || !state.live || panelRenderers.size > 0)) {
      await fetchLiveConfig({ silent });
      if (disposed || seq !== evalSeq) return;
      // 仅用户显式刷新（!silent || refreshPreview）才重建已打开确认预览的 CAS 基线；
      // 会话/配置事件触发的后台静默刷新严禁静默覆盖 previewSnapshot，避免把并发外改
      // 当成预期基线而静默覆写。
      if (!silent || refreshPreview) {
        const inspectId = state.inspectProfileId;
        if (inspectId && state.view === "inspect") {
          const inspectProfile = state.profiles.find(p => p.id === inspectId);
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
    notifyUI();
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
      try { handle.dispose(); } catch {}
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
      state.settings.autoPrompt
      && matched
      && diff
      && diff.hasChanges
      && !panelOpen
      && !inspectingMatched
      && !isPromptIgnored(matched.profile.id, state.activeSessionId, state.activeCwd)
      && !(state.applyRun && state.applyRun.profileId === matched.profile.id && state.applyRun.running),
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
      sessionId: state.activeSessionId,
    };
    if (floatingHandle && floatingRender) {
      floatingRender(payload);
      return;
    }
    if (typeof ctx?.ui?.mount !== "function") return;

    floatingHandle = ctx.ui.mount("floating", container => {
      const doc = container.ownerDocument || document;
      container.style.pointerEvents = "none";

      const host = doc.createElement("div");
      host.setAttribute("data-ekdp-profiles-banner", "true");
      const shadow = host.attachShadow({ mode: "open" });
      const style = doc.createElement("style");
      style.textContent = FLOATING_PROMPT_CSS;
      const card = doc.createElement("div");
      card.className = "pf-float-card";
      card.setAttribute("role", "status");
      card.setAttribute("aria-live", "polite");
      shadow.append(style, card);
      container.append(host);

      const stopTheme = observeHostTheme(ctx, doc, scheme => {
        host.setAttribute("data-scheme", scheme);
      });

      const render = data => {
        if (disposed || !data) return;
        const { profile, matchType, diff: currentDiff, cwd, sessionId } = data;
        const dirName = displayBasename(cwd) || cwd;
        const modeHint = matchType === "exact" ? "精确匹配目录" : "目录前缀匹配";

        const topRow = el(doc, "div", { class: "pf-float-top" }, [
          el(doc, "div", { class: "pf-float-head" }, [
            el(doc, "span", { class: "pf-float-icon" }, [createSvg(doc, ICONS.layers, 14)]),
            el(doc, "span", {
              class: "pf-float-title",
              text: `检测到工作区匹配预设《${profile.name}》`,
              title: `检测到工作区匹配预设《${profile.name}》`,
            }),
          ]),
          el(doc, "button", {
            type: "button",
            class: "pf-f-close",
            "aria-label": "忽略本次预设提示",
            title: "本次忽略",
            onClick: () => {
              ignorePrompt(profile.id, sessionId, cwd);
              disposeFloatingPrompt();
            },
          }, [createSvg(doc, ICONS.close, 13)]),
        ]);

        const sub = el(doc, "p", {
          class: "pf-float-sub",
          text: `${dirName} · ${modeHint} · ${currentDiff.changedCount} 项配置存在差异`,
          title: cwd,
        });

        const chips = el(doc, "div", { class: "pf-float-chips" }, currentDiff.changedLabels.map(label =>
          el(doc, "span", { class: "pf-float-chip", text: label }),
        ));

        const actions = el(doc, "div", { class: "pf-float-actions" }, [
          el(doc, "button", {
            type: "button",
            class: "pf-f-btn is-primary",
            text: "一键套用",
            onClick: () => {
              panelHandle?.open?.();
              openInspectView(profile.id, "apply");
            },
          }),
          el(doc, "button", {
            type: "button",
            class: "pf-f-btn",
            text: "查看差异",
            onClick: () => {
              panelHandle?.open?.();
              openInspectView(profile.id, "diff");
            },
          }),
          el(doc, "button", {
            type: "button",
            class: "pf-f-btn is-ghost",
            text: "本次忽略",
            onClick: () => {
              ignorePrompt(profile.id, sessionId, cwd);
              disposeFloatingPrompt();
            },
          }),
        ]);

        card.replaceChildren(topRow, sub, chips, actions);
      };

      floatingRender = render;
      render(payload);

      return () => {
        stopTheme();
        if (floatingRender === render) floatingRender = null;
        host.remove();
      };
    });
  }

  function notifyUI() {
    if (disposed) return;
    for (const render of panelRenderers) {
      try { render(); } catch {}
    }
    syncFloatingPrompt();
  }

  function cloneProfileToDraft(profile) {
    const norm = normalizeProfile(profile);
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
        entries: norm.agentPool.entries.map(e => ({ rowId: nextId("pool"), key: e.key, desc: e.desc })),
        defaultModel: norm.agentPool.defaultModel,
        // M2：初始展示文本按精确毫秒换算（90000 → "90"，90500 → "90.5"），
        // 仅含 timeoutMs 的预设打开编辑器时输入框不再为空。
        timeoutText: formatTimeoutSecondsText(resolvePoolTimeoutMs(norm.agentPool)),
        timeoutMs: norm.agentPool.timeoutMs ?? null,
        timeoutTextAtOpen: formatTimeoutSecondsText(resolvePoolTimeoutMs(norm.agentPool)),
        timeoutMsAtOpen: resolvePoolTimeoutMs(norm.agentPool) || null,
        maxStepsText: norm.agentPool.maxSteps ? String(norm.agentPool.maxSteps) : "",
      },
      applyRules: norm.applyRules,
      dangerousCommandGuard: norm.dangerousCommandGuard,
      rules: norm.rules.map(r => ({
        rowId: nextId("rule"),
        decision: r.decision,
        scope: r.scope,
        pattern: r.pattern,
        reason: r.reason || "",
        rest: r.rest ? { ...r.rest } : {},
      })),
      createdAt: norm.createdAt,
    };
  }

  function draftToProfile(draft) {
    const timeoutRaw = String(draft.agentPool.timeoutText ?? "").trim();
    const stepsRaw = String(draft.agentPool.maxStepsText ?? "").trim();
    const timeoutParsed = timeoutRaw === "" ? null : Number(timeoutRaw);
    const stepsParsed = stepsRaw === "" ? null : Number(stepsRaw);
    // M2：未改动（与打开时快照一致）→ 原样保留精确 timeoutMs（绝不清除）；
    // 用户清空输入框 → 返回 null；用户改成新的正数秒（含小数秒 90.5）→
    // Math.round(sec * 1000) 转为精确毫秒。
    const timeoutTextAtOpen = String(draft.agentPool.timeoutTextAtOpen ?? "");
    const timeoutMsAtOpen = draft.agentPool.timeoutMsAtOpen ?? null;
    const timeoutEdited = timeoutRaw !== timeoutTextAtOpen.trim();
    let timeoutMs;
    let timeoutSeconds;
    if (!timeoutEdited) {
      timeoutMs = timeoutMsAtOpen;
      timeoutSeconds = timeoutRaw === "" ? null : timeoutParsed;
    } else if (timeoutRaw === "") {
      timeoutMs = null;
      timeoutSeconds = null;
    } else if (Number.isFinite(timeoutParsed) && timeoutParsed > 0) {
      timeoutMs = Math.round(timeoutParsed * 1000);
      timeoutSeconds = Math.round(timeoutParsed);
    } else {
      timeoutMs = null;
      timeoutSeconds = timeoutRaw === "" ? null : timeoutParsed;
    }
    const entries = (draft.agentPool.entries || []).map(e => ({
      key: String(e.key ?? "").trim(),
      desc: String(e.desc ?? "").trim(),
    }));
    const rules = (draft.rules || []).map(r => ({
      decision: r.decision,
      scope: r.scope,
      pattern: String(r.pattern ?? "").trim(),
      reason: String(r.reason ?? "").trim(),
      ...(r.rest && Object.keys(r.rest).length > 0 ? { rest: { ...r.rest } } : {}),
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
      agentPool: {
        entries,
        defaultModel: resolveEffectiveDefaultModel(entries, draft.agentPool.defaultModel),
        timeoutSeconds,
        timeoutMs,
        maxSteps: stepsRaw === "" ? null : stepsParsed,
      },
      applyRules: Boolean(draft.applyRules),
      dangerousCommandGuard: Boolean(draft.dangerousCommandGuard),
      rules,
      createdAt: draft.createdAt || Date.now(),
      updatedAt: Date.now(),
    };
  }

  function openNewEditor() {
    if (state.applyRun?.running) {
      setNotice("warn", "预设正在套用中，请等待执行完成后再新建或编辑，以免丢失套用结果。", 5000);
      return;
    }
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
      agentPool: { entries: [], defaultModel: "", timeoutSeconds: null, maxSteps: null },
      applyRules: false,
      dangerousCommandGuard: true,
      rules: [],
    });
    notifyUI();
    void fetchModels().then(() => notifyUI());
  }

  function openEditEditor(profileId) {
    if (state.applyRun?.running) {
      setNotice("warn", "预设正在套用中，请等待执行完成后再编辑，以免丢失套用结果。", 5000);
      return;
    }
    const target = state.profiles.find(p => p.id === profileId);
    if (!target) return;
    state.view = "edit";
    state.editingId = target.id;
    state.editorSource = "edit";
    state.draftErrors = [];
    state.confirmDeleteId = null;
    state.applyRun = null;
    state.previewSnapshot = null;
    state.draft = cloneProfileToDraft(target);
    notifyUI();
    void fetchModels().then(() => notifyUI());
  }

  async function captureCurrentConfigToEditor({ preserveIdentity = false } = {}) {
    if (disposed || state.capturing) return;
    if (state.applyRun?.running) {
      setNotice("warn", "预设正在套用中，请等待执行完成后再采集或新建，以免丢失套用结果。", 5000);
      return;
    }
    state.capturing = true;
    notifyUI();
    try {
      const captureSeq = ++liveFetchSeq;
      const [cfgRaw, poolRaw, rulesRaw, cwd] = await Promise.all([
        ctx.core.request("config.get"),
        ctx.core.request("agents.pool.get"),
        ctx.core.request("agents.rules.get"),
        resolveActiveSessionCwd(),
        fetchModels(),
      ]);
      if (disposed) return;
      if (captureSeq !== liveFetchSeq) return;
      state.activeCwd = cwd || state.activeCwd;
      const live = normalizeLiveConfigSnapshot(cfgRaw, poolRaw, rulesRaw);
      state.live = live;
      state.liveFetchCwd = state.activeCwd;
      state.liveError = null;
      recomputeMatchFromState();

      const folderName = displayBasename(state.activeCwd);
      const keepDraft = preserveIdentity && state.draft;
      state.view = "edit";
      if (!keepDraft) {
        state.editingId = null;
        state.editorSource = "capture";
      }
      state.draftErrors = [];
      state.confirmDeleteId = null;
      state.confirmRollback = false;
      state.applyRun = null;
      state.draft = cloneProfileToDraft({
        id: keepDraft ? keepDraft.id : nextId("profile"),
        name: keepDraft ? keepDraft.name : (folderName ? `${folderName} 预设` : "当前配置预设"),
        note: keepDraft ? keepDraft.note : `采集自 ${formatDateTime(Date.now())}`,
        directory: keepDraft ? (keepDraft.directory || state.activeCwd || "") : (state.activeCwd || ""),
        matchMode: keepDraft ? keepDraft.matchMode : "prefix",
        applyDefaultModel: Boolean(live.defaultModel),
        defaultModel: live.defaultModel,
        applyAgentPool: true,
        agentPool: {
          entries: live.pool.entries,
          defaultModel: live.pool.defaultModel,
          timeoutSeconds: live.pool.timeoutMs > 0 ? Math.round(live.pool.timeoutMs / 1000) : live.pool.timeoutSeconds,
          timeoutMs: live.pool.timeoutMs > 0 ? live.pool.timeoutMs : null,
          maxSteps: live.pool.maxStepsPerTurn > 0 ? live.pool.maxStepsPerTurn : null,
        },
        applyRules: true,
        dangerousCommandGuard: live.rules.dangerousCommandGuard,
        rules: live.rules.rules,
        createdAt: keepDraft ? keepDraft.createdAt : Date.now(),
      });
      setNotice("ok", keepDraft
        ? "已将本机当前配置重新填入表单（保留预设名称与目录绑定），确认后保存即可。"
        : "已采集当前默认模型、子代理模型池、权限规则与会话目录，确认后保存即可。");
    } catch (err) {
      if (disposed) return;
      setNotice("danger", `采集当前配置失败：${errorText(err)}`, 6000);
    } finally {
      if (!disposed) {
        state.capturing = false;
        notifyUI();
      }
    }
  }

  async function saveDraftProfile() {
    if (!state.draft) return;
    const candidate = draftToProfile(state.draft);
    const errors = validateProfile(candidate);
    if (errors.length > 0) {
      state.draftErrors = errors;
      notifyUI();
      return;
    }
    const normalized = normalizeProfile(candidate);
    const idx = state.editingId ? state.profiles.findIndex(p => p.id === state.editingId) : -1;
    const prevProfiles = state.profiles;
    const prevProfile = idx >= 0 ? state.profiles[idx] : null;
    if (idx >= 0) {
      normalized.createdAt = prevProfile.createdAt;
      state.profiles = state.profiles.map((p, i) => (i === idx ? normalized : p));
      clearIgnoredForProfile(normalized.id);
    } else {
      state.profiles = [normalized, ...state.profiles];
    }
    try {
      await saveProfilesToStorage();
    } catch (err) {
      state.profiles = prevProfiles;
      if (prevProfile) state.profiles[idx] = prevProfile;
      state.draftErrors = [`持久化失败：${errorText(err)}`];
      setNotice("danger", `保存失败，预设未持久化：${errorText(err)}`, 7000);
      notifyUI();
      return;
    }
    if (disposed) return;
    state.view = "list";
    state.editingId = null;
    state.draft = null;
    state.draftErrors = [];
    recomputeMatchFromState();
    setNotice("ok", idx >= 0 ? `已更新预设《${normalized.name}》。` : `已保存新预设《${normalized.name}》。`);
  }

  async function duplicateProfile(profileId) {
    const source = state.profiles.find(p => p.id === profileId);
    if (!source) return;
    const copy = normalizeProfile({
      ...source,
      id: nextId("profile"),
      name: `${source.name} (副本)`,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });
    const idx = state.profiles.findIndex(p => p.id === profileId);
    const prevProfiles = state.profiles;
    const next = state.profiles.slice();
    next.splice(idx + 1, 0, copy);
    state.profiles = next;
    try {
      await saveProfilesToStorage();
    } catch (err) {
      state.profiles = prevProfiles;
      setNotice("danger", `复制失败，预设未持久化：${errorText(err)}`, 7000);
      notifyUI();
      return;
    }
    if (disposed) return;
    recomputeMatchFromState();
    setNotice("ok", `已复制预设为《${copy.name}》。`);
  }

  async function deleteProfile(profileId) {
    const target = state.profiles.find(p => p.id === profileId);
    if (!target) return;
    const prevProfiles = state.profiles;
    const prevInspectId = state.inspectProfileId;
    const prevView = state.view;
    state.profiles = state.profiles.filter(p => p.id !== profileId);
    state.confirmDeleteId = null;
    clearIgnoredForProfile(profileId);
    if (state.inspectProfileId === profileId) {
      state.inspectProfileId = null;
      state.view = "list";
      state.applyRun = null;
    }
    try {
      await saveProfilesToStorage();
    } catch (err) {
      state.profiles = prevProfiles;
      state.inspectProfileId = prevInspectId;
      state.view = prevView;
      setNotice("danger", `删除失败，预设未持久化：${errorText(err)}`, 7000);
      notifyUI();
      return;
    }
    if (disposed) return;
    recomputeMatchFromState();
    setNotice("ok", `已删除预设《${target.name}》。`);
  }

  function openInspectView(profileId, mode = "diff") {
    const target = state.profiles.find(p => p.id === profileId);
    if (!target) return;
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
      if (state.view === "inspect" && state.inspectProfileId === target.id) {
        state.previewSnapshot = freezePreviewSnapshot(target, state.live, state.activeCwd);
      }
      notifyUI();
    });
  }

  // 打开确认预览时冻结不可变快照：套用全程只读该快照的基线与 revision，
  // 不中途读取可能被后台刷新覆盖的 state.live。
  function freezePreviewSnapshot(profile, live, cwd) {
    const snap = live || { defaultModel: "", pool: {}, rules: {} };
    return {
      profileId: profile.id,
      directory: profile.directory || "",
      cwd: cwd || "",
      defaultModelBaseline: String(snap.defaultModel ?? ""),
      poolRevision: typeof snap.pool?.revision === "string" ? snap.pool.revision : "",
      rulesRevision: typeof snap.rules?.revision === "string" ? snap.rules.revision : "",
      poolEntries: (Array.isArray(snap.pool?.entries) ? snap.pool.entries : []).map(e => ({ key: e.key, desc: e.desc })),
      poolDefaultModel: typeof snap.pool?.defaultModel === "string" ? snap.pool.defaultModel : "",
      poolTimeoutMs: Number.isFinite(Number(snap.pool?.timeoutMs)) && Number(snap.pool?.timeoutMs) > 0
        ? Math.round(Number(snap.pool?.timeoutMs))
        : 0,
      poolTimeoutMinutes: Number.isFinite(snap.pool?.timeoutMinutes) ? snap.pool.timeoutMinutes : 0,
      poolMaxStepsPerTurn: Number.isFinite(snap.pool?.maxStepsPerTurn) ? snap.pool.maxStepsPerTurn : 0,
      dangerousCommandGuard: typeof snap.rules?.dangerousCommandGuard === "boolean" ? snap.rules.dangerousCommandGuard : null,
      rules: (Array.isArray(snap.rules?.rules) ? snap.rules.rules : []).map(r => ({
        ...r,
        ...(r.rest ? { rest: { ...r.rest } } : {}),
      })),
      frozenAt: Date.now(),
    };
  }

  function buildInitialApplySteps(profile, { isRollback = false } = {}) {
    const steps = [];
    const hasDefaultModelStep = Boolean(
      profile.applyDefaultModel
      && (isRollback ? typeof profile.defaultModel === "string" : Boolean(String(profile.defaultModel || "").trim())),
    );
    if (hasDefaultModelStep) {
      const targetText = String(profile.defaultModel || "").trim();
      steps.push({
        key: "defaultModel",
        label: "默认模型",
        status: "pending",
        detail: targetText ? `目标：${targetText}` : "目标：清空默认模型（恢复套用前未设置状态）",
        conflict: false,
        readbackWarning: false,
      });
    }
    if (profile.applyAgentPool) {
      const count = profile.agentPool?.entries?.length || 0;
      steps.push({
        key: "agentPool",
        label: "子代理模型池",
        status: "pending",
        detail: count === 0 ? "清空模型池（子代理跟随主模型）" : `写入 ${count} 个模型并核对读回`,
        conflict: false,
        readbackWarning: false,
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
        readbackWarning: false,
      });
    }
    return steps;
  }

  async function executeProfileApply(profileId, { retryFailedOnly = false, rollbackTarget = null } = {}) {
    if (disposed) return;
    const isRollback = Boolean(rollbackTarget);
    const profile = isRollback ? rollbackTarget : state.profiles.find(p => p.id === profileId);
    if (!profile) return;
    if (state.applyRun?.running) return;

    if (isRollback) {
      // 回退前先校验快照完整性：关键原字段缺失或未知时拒绝执行，
      // 不默填 false 写回，也不谎报回退成功。
      const rollbackCheck = validateRollbackTarget(rollbackTarget);
      if (!rollbackCheck.ok) {
        setNotice("danger", `回退快照不完整，已拒绝回退以避免破坏性覆写：${rollbackCheck.missing.join("；")}`, 8000);
        return;
      }
    } else {
      const validationErrors = validateProfile(profile);
      if (validationErrors.length > 0) {
        setNotice("danger", `预设校验未通过：${validationErrors[0]}`, 6000);
        return;
      }
    }

    // 局部引用贯穿全部步骤：界面切换清空 state.applyRun 不影响执行中的 run，
    // 历史记录与回退信息全部落盘完成后才结束。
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
      steps: [],
    };
    // 回退执行时把 rollbackTarget 合成为等效预览快照：defaultModelBaseline
    // 取套用前原值、revision 取套用成功后刷新的新基线（rulesExpectedRevision /
    // agentPool.expectedRevision），首次回退直接用新基线提交，不再撞 409。
    let previewSnapshot = isRollback
      ? {
        profileId: profile.id,
        directory: profile.directory || "",
        cwd: "",
        defaultModelBaseline: typeof profile.appliedDefaultModel === "string" ? profile.appliedDefaultModel : "",
        poolRevision: typeof profile.agentPool?.expectedRevision === "string" ? profile.agentPool.expectedRevision : "",
        rulesRevision: typeof profile.rulesExpectedRevision === "string" ? profile.rulesExpectedRevision : "",
        poolEntries: Array.isArray(profile.agentPool?.entries)
          ? profile.agentPool.entries.map(e => ({ key: e.key, desc: e.desc }))
          : [],
        poolDefaultModel: typeof profile.agentPool?.defaultModel === "string" ? profile.agentPool.defaultModel : "",
        poolTimeoutMs: parseOptionalPositiveInt(profile.agentPool?.timeoutMs ?? profile.agentPool?.timeout_ms) || 0,
        poolTimeoutMinutes: secondsToTimeoutMinutes(profile.agentPool?.timeoutSeconds) || 0,
        poolMaxStepsPerTurn: parseOptionalPositiveInt(profile.agentPool?.maxSteps) || 0,
        dangerousCommandGuard: typeof profile.dangerousCommandGuard === "boolean" ? profile.dangerousCommandGuard : null,
        rules: Array.isArray(profile.rules) ? profile.rules.map(r => ({ ...r })) : [],
        frozenAt: Date.now(),
      }
      : state.previewSnapshot;
    let steps;
    const prevRun = (retryFailedOnly && state.applyRun && state.applyRun.profileId === profile.id && Boolean(state.applyRun.isRollback) === isRollback)
      ? state.applyRun
      : null;
    const prevRollbackCapture = (!isRollback && prevRun?.preApplyCapture) ? prevRun.preApplyCapture : null;

    if (prevRun) {
      steps = prevRun.steps.map(step => (
        step.status === "ok"
          ? step
          : { ...step, status: "pending", conflict: false, readbackWarning: false, detail: "等待重试…" }
      ));
    } else {
      steps = buildInitialApplySteps(profile, { isRollback });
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
        expectedRevision: "",
      },
      applyRules: false,
      // 危险命令防护的原始布尔值可能为 false：绝不用 Boolean() 序列化或
      // 默认填 true/false 丢掉真实值，回退时原样写回。
      dangerousCommandGuard: null,
      rules: [],
      rulesExpectedRevision: "",
    };

    // M1：普通「重试失败步骤」沿用上一轮快照时，若检测到外部已改动目标域
    // （revision 与上轮失败时的基线不同），先按最新真实基线刷新预览快照，
    // 提示用户后按刷新后的快照重试；未成功步骤的回退目标会在执行时记录为
    // 该次提交前的实际基线值。
    if (retryFailedOnly && !isRollback && previewSnapshot && state.live) {
      const externalChanges = [];
      if (steps.some(s => s.key === "agentPool" && s.status !== "ok")
        && typeof state.live.pool?.revision === "string" && state.live.pool.revision
        && previewSnapshot.poolRevision
        && state.live.pool.revision !== previewSnapshot.poolRevision) {
        externalChanges.push("子代理模型池");
      }
      if (steps.some(s => s.key === "rules" && s.status !== "ok")
        && typeof state.live.rules?.revision === "string" && state.live.rules.revision
        && previewSnapshot.rulesRevision
        && state.live.rules.revision !== previewSnapshot.rulesRevision) {
        externalChanges.push("权限规则");
      }
      if (externalChanges.length > 0) {
        setNotice("warn", `检测到${externalChanges.join("、")}已被外部修改，已按最新配置刷新基线后重试，回退目标将记录为本次提交前的实际值。`, 6000);
        state.previewSnapshot = freezePreviewSnapshot(profile, state.live, state.activeCwd);
        previewSnapshot = state.previewSnapshot;
      }
    }

    let appliedDefaultModel = (!isRollback && typeof prevRun?.appliedDefaultModel === "string")
      ? prevRun.appliedDefaultModel
      : "";
    let poolSyncRes = (!isRollback && prevRun?.poolSyncRes) ? prevRun.poolSyncRes : null;
    let rulesSyncRes = (!isRollback && prevRun?.rulesSyncRes) ? prevRun.rulesSyncRes : null;
    let anySucceeded = steps.some(s => s.status === "ok");
    // M1：已成功步骤的回退基线在首次成功时锁定。任何重试都不得改写它。
    let defaultModelEverSucceeded = steps.some(s => s.key === "defaultModel" && s.status === "ok");

    run.preApplyCapture = preApplyCapture;
    run.appliedDefaultModel = appliedDefaultModel;
    run.poolSyncRes = poolSyncRes;
    run.rulesSyncRes = rulesSyncRes;

    state.confirmRollback = false;
    state.applyRun = run;
    run.steps = steps;
    notifyUI();

    for (const step of run.steps) {
      if (disposed) return;
      if (step.status === "ok") continue;

      step.status = "running";
      step.conflict = false;
      step.readbackWarning = false;
      step.detail = "正在获取最新配置并提交…";
      notifyUI();

      try {
        if (step.key === "defaultModel") {
          // M1：区分已成功与未成功步骤的回退基线。
          // - 首次进入该步骤（未捕获过）：读最新配置捕获原值，作为回退基线；
          // - 上一轮已成功（applyDefaultModel 已置位）：保留首次写入前捕获的
          //   原值，不因重试改写；
          // - 上一轮未成功（冲突/失败后重试）：本次提交所用 revision 对应的
          //   实际原值刷新回退基线，绝不用过期的首次失败捕获值覆写外部更新。
          if (!isRollback && !preApplyCapture.applyDefaultModel) {
            let beforeModel = previewSnapshot?.defaultModelBaseline || state.live?.defaultModel || "";
            try {
              const latestCfg = await ctx.core.request("config.get");
              if (disposed) return;
              const liveSnap = normalizeLiveConfigSnapshot(latestCfg, null, null);
              beforeModel = liveSnap.defaultModel;
            } catch {
              // 读取失败时退回预览快照基线
            }
            // 无论默认模型当前是有值还是被外部清空为 ""，都按真实状态记录
            // 回退快照，不漏记也不默填。
            preApplyCapture.applyDefaultModel = true;
            preApplyCapture.defaultModel = beforeModel;
          }
          // 提交前重新读取最新配置，核对默认模型是否仍与预览基线一致；
          // 不一致（包括已被外部清空为 ""）立即中止写入报冲突，绝不静默覆写。
          // 预览快照尚未冻结（openInspect 异步 freeze 未落地）时，以刚才
          // preApplyCapture 读取的真实值作基线，同样不允许静默覆写。
          // M1：defaultModel 成功过（含之前轮次）后，回退基线锁定为首次
          // 写入前捕获的原值，重试绝不改写；仅在从未成功的重试路径上，
          // 以本次提交核对通过的真实基线刷新回退目标。
          if (!isRollback) {
            try {
              const confirmCfg = await ctx.core.request("config.get");
              if (disposed) return;
              const confirmSnap = normalizeLiveConfigSnapshot(confirmCfg, null, null);
              const baseline = previewSnapshot
                ? previewSnapshot.defaultModelBaseline
                : preApplyCapture.applyDefaultModel
                  ? preApplyCapture.defaultModel
                  : confirmSnap.defaultModel;
              const currentModel = confirmSnap.defaultModel;
              if (currentModel !== baseline) {
                step.status = "conflict";
                step.conflict = true;
                step.detail = currentModel
                  ? `默认模型在预览后被并发修改为 ${currentModel}（预览基线 ${baseline}），已中止套用，请重新预览。`
                  : `默认模型已被外部清空（预览基线 ${baseline || "空"}），已中止套用，请重新预览。`;
                notifyUI();
                break;
              }
              if (preApplyCapture.applyDefaultModel && !defaultModelEverSucceeded) {
                preApplyCapture.defaultModel = currentModel;
              }
            } catch (confirmErr) {
              // 提交前重读配置失败：无法确认基线仍成立，中止写入报冲突，
              // 绝不带着未知基线继续覆盖。
              step.status = "conflict";
              step.conflict = true;
              step.detail = `提交前重读默认模型失败（${errorText(confirmErr)}），无法确认基线未被并发修改，已中止套用，请刷新后重试。`;
              notifyUI();
              break;
            }
          }
          const targetModel = String(profile.defaultModel || "").trim();
          const expectedBaseline = isRollback
            ? (typeof profile.appliedDefaultModel === "string" ? profile.appliedDefaultModel : undefined)
            : (previewSnapshot
              ? previewSnapshot.defaultModelBaseline
              : (preApplyCapture.applyDefaultModel ? preApplyCapture.defaultModel : ""));
          const savePayload = { patch: { default_model: targetModel } };
          if (typeof expectedBaseline === "string") {
            savePayload.expectedDefaultModel = expectedBaseline;
          }
          const saved = await ctx.core.request("config.save", savePayload);
          if (disposed) return;
          const hasDefaultField = Boolean(saved && typeof saved === "object" && ("default_model" in saved || "defaultModel" in saved));
          const actual = typeof saved?.default_model === "string"
            ? saved.default_model.trim()
            : (typeof saved?.defaultModel === "string" ? saved.defaultModel.trim() : "");
          if (actual !== targetModel && (hasDefaultField || actual !== "")) {
            step.status = "failed";
            step.detail = targetModel
              ? `读回校验失败：已提交 ${targetModel}，但宿主返回 ${actual || "空"}，配置未按预期生效。`
              : `读回校验失败：尝试清空默认模型，但宿主仍返回 ${actual}，未能恢复为空。`;
          } else if (!hasDefaultField && !actual) {
            step.status = "ok";
            step.readbackWarning = true;
            step.detail = targetModel
              ? `已提交 ${targetModel}，宿主未返回读回值，请手动核对。`
              : "已提交清空默认模型请求，宿主未返回读回值，请手动核对。";
            appliedDefaultModel = targetModel;
            run.appliedDefaultModel = appliedDefaultModel;
          } else {
            step.status = "ok";
            step.detail = targetModel ? `默认模型已切换为 ${targetModel}。` : "默认模型已清空（恢复套用前未设置状态）。";
            appliedDefaultModel = actual;
            run.appliedDefaultModel = appliedDefaultModel;
          }
          if (step.status === "ok") {
            anySucceeded = true;
            defaultModelEverSucceeded = true;
          }
        } else if (step.key === "agentPool") {
          // M1：回退执行（含回退的「重试失败步骤」）锁定套用完成后记录的
          // expectedRevision（= appliedPoolRevision），绝不拉最新 revision
          // 盲写覆盖套用后外部修改的配置。非回退路径（套用）重试未成功
          // 步骤时仍按最新 revision 刷新基线为实际写入所用原值。
          const previewPoolRev = (!retryFailedOnly || isRollback) && previewSnapshot?.poolRevision
            ? previewSnapshot.poolRevision
            : "";
          let targetRev = previewPoolRev;
          let captureSnap = previewSnapshot?.poolEntries && previewSnapshot.poolRevision
            ? {
              entries: previewSnapshot.poolEntries,
              defaultModel: typeof previewSnapshot.poolDefaultModel === "string" ? previewSnapshot.poolDefaultModel : "",
              timeoutMs: Number.isFinite(Number(previewSnapshot.poolTimeoutMs)) && Number(previewSnapshot.poolTimeoutMs) > 0
                ? Math.round(Number(previewSnapshot.poolTimeoutMs))
                : 0,
              timeoutMinutes: Number.isFinite(previewSnapshot.poolTimeoutMinutes) ? previewSnapshot.poolTimeoutMinutes : 0,
              maxStepsPerTurn: Number.isFinite(previewSnapshot.poolMaxStepsPerTurn) ? previewSnapshot.poolMaxStepsPerTurn : 0,
            }
            : null;
          if (!targetRev || !captureSnap) {
            const latestPool = await ctx.core.request("agents.pool.get");
            if (disposed) return;
            captureSnap = normalizeLiveConfigSnapshot(null, latestPool, null).pool;
            targetRev = typeof latestPool?.revision === "string" ? latestPool.revision : "";
          }
          const capturePoolFromSnap = snap => {
            const touchedTimeout = resolvePoolTimeoutWrite(profile.agentPool) !== null;
            const touchedSteps = parseOptionalPositiveInt(profile.agentPool?.maxSteps) !== null;
            return {
              entries: snap.entries.map(e => ({ key: e.key, desc: e.desc })),
              defaultModel: snap.defaultModel || "",
              timeoutMs: touchedTimeout && snap.timeoutMs > 0 ? snap.timeoutMs : null,
              timeoutSeconds: touchedTimeout && snap.timeoutMinutes > 0 ? snap.timeoutMinutes * 60 : null,
              maxSteps: touchedSteps && snap.maxStepsPerTurn > 0 ? snap.maxStepsPerTurn : null,
              clearTimeout: touchedTimeout && !(snap.timeoutMs > 0),
              clearMaxSteps: touchedSteps && !(snap.maxStepsPerTurn > 0),
              expectedRevision: typeof targetRev === "string" ? targetRev : "",
            };
          };
          if (!isRollback && !preApplyCapture.applyAgentPool && captureSnap) {
            preApplyCapture.applyAgentPool = true;
            preApplyCapture.agentPool = capturePoolFromSnap(captureSnap);
          } else if (!isRollback && preApplyCapture.applyAgentPool && captureSnap) {
            // M1：该步骤上一轮未成功（冲突或失败后重试）。若外部已改动目标域
            // （revision 与上轮失败时的基线不同），回退基线同步刷新为本次提交
            // 所用 revision 对应的真实原值，绝不用过期的首次捕获值覆写外部更新。
            if (typeof targetRev === "string" && targetRev
              && targetRev !== preApplyCapture.agentPool.expectedRevision) {
              preApplyCapture.agentPool = capturePoolFromSnap(captureSnap);
            }
          }
          const payload = buildAgentPoolSetPayload(profile, targetRev);
          const res = await ctx.core.request("agents.pool.set", payload);
          if (disposed) return;
          poolSyncRes = res;
          run.poolSyncRes = poolSyncRes;
          const timeoutClearFailed = Boolean(payload.clearTimeout && Number(res?.timeoutMinutes) > 0);
          const stepsClearFailed = Boolean(payload.clearMaxSteps && Number(res?.maxStepsPerTurn) > 0);
          if ((res && res.readbackMatched === false) || timeoutClearFailed || stepsClearFailed) {
            step.status = "failed";
            step.detail = timeoutClearFailed || stepsClearFailed
              ? "校验不通过：未能清除套用前未设置的超时或单轮步数参数，请刷新核对后重试。"
              : "校验不通过：已提交子代理池配置，但读回校验不一致，配置可能未正确生效，请刷新核对后重试。";
          } else {
            const count = payload.entries.length;
            const extra = [];
            if (payload.clearTimeout) extra.push("清除超时限制");
            else if (payload.timeoutMs) extra.push(`超时 ${payload.timeoutMs} 毫秒`);
            else if (payload.timeoutMinutes) extra.push(`超时 ${payload.timeoutMinutes} 分钟`);
            if (payload.clearMaxSteps) extra.push("清除步数上限");
            else if (payload.maxStepsPerTurn) extra.push(`上限 ${payload.maxStepsPerTurn} 步`);
            const suffix = extra.length > 0 ? `（${extra.join(" · ")}）` : "";
            step.status = "ok";
            step.detail = count === 0
              ? `已清空子代理模型池并读回核对${suffix}。`
              : `已写入 ${count} 个模型（默认：${payload.defaultModel}）并读回核对${suffix}。`;
          }
          if (step.status === "ok") {
            anySucceeded = true;
            if (step.key === "defaultModel") defaultModelEverSucceeded = true;
          }
        } else if (step.key === "rules") {
          // M1：与 agentPool 一致——回退锁定 expectedRevision；套用重试仍按
          // 最新 revision 刷新基线。
          const previewRulesRev = (!retryFailedOnly || isRollback) && previewSnapshot?.rulesRevision
            ? previewSnapshot.rulesRevision
            : "";
          let targetRev = previewRulesRev;
          let captureSnap = previewSnapshot?.rules && previewSnapshot.rulesRevision && typeof previewSnapshot.dangerousCommandGuard === "boolean"
            ? {
              dangerousCommandGuard: previewSnapshot.dangerousCommandGuard,
              rules: previewSnapshot.rules,
            }
            : null;
          if (!targetRev || !captureSnap) {
            const latestRules = await ctx.core.request("agents.rules.get");
            if (disposed) return;
            captureSnap = normalizeLiveConfigSnapshot(null, null, latestRules).rules;
            targetRev = typeof latestRules?.revision === "string" ? latestRules.revision : "";
          }
          if (!isRollback && !preApplyCapture.applyRules && captureSnap) {
            preApplyCapture.applyRules = true;
            preApplyCapture.dangerousCommandGuard = captureSnap.dangerousCommandGuard;
            preApplyCapture.rules = captureSnap.rules.map(r => ({
              ...r,
              ...(r.rest ? { rest: { ...r.rest } } : {}),
            }));
            preApplyCapture.rulesExpectedRevision = typeof targetRev === "string" ? targetRev : "";
          } else if (!isRollback && preApplyCapture.applyRules && captureSnap) {
            // M1：该步骤上一轮未成功（失败/冲突后重试）。外部已改动规则域时
            // （revision 与上轮失败基线不同），回退基线刷新为本次提交所用
            // revision 对应的真实原值。
            if (typeof targetRev === "string" && targetRev
              && targetRev !== preApplyCapture.rulesExpectedRevision) {
              preApplyCapture.dangerousCommandGuard = captureSnap.dangerousCommandGuard;
              preApplyCapture.rules = captureSnap.rules.map(r => ({
                ...r,
                ...(r.rest ? { rest: { ...r.rest } } : {}),
              }));
              preApplyCapture.rulesExpectedRevision = typeof targetRev === "string" ? targetRev : "";
            }
          }
          const payload = buildAgentRulesSetPayload(profile, targetRev);
          const res = await ctx.core.request("agents.rules.set", payload);
          if (disposed) return;
          rulesSyncRes = res;
          run.rulesSyncRes = rulesSyncRes;
          if (res && res.readbackMatched === false) {
            step.status = "failed";
            step.detail = "校验不通过：已提交权限规则，但读回校验不一致，配置可能未正确生效，请刷新核对后重试。";
          } else {
            step.status = "ok";
            step.detail = `危险命令防护已设为${payload.dangerousCommandGuard ? "开启" : "关闭"}，已写入 ${payload.rules.length} 条权限规则并读回核对。`;
          }
          if (step.status === "ok") anySucceeded = true;
        }
      } catch (err) {
        if (disposed) return;
        const conflict = isConflictError(err);
        step.status = conflict ? "conflict" : "error";
        step.conflict = conflict;
        step.detail = conflict
          ? `版本冲突（409）：${errorText(err)}`
          : `执行失败：${errorText(err)}`;
      }
      notifyUI();
    }

    if (disposed) return;
    const finalSteps = run.steps;
    const hasConflict = finalSteps.some(s => s.status === "conflict");
    const hasError = finalSteps.some(s => s.status === "error" || s.status === "conflict" || s.status === "failed");
    const allOk = finalSteps.every(s => s.status === "ok") && finalSteps.length > 0 && !hasError;

    if (state.applyRun === run) {
      run.running = false;
      run.finished = true;
      run.hasConflict = hasConflict;
      run.hasError = hasError;
    }

    if (!isRollback && anySucceeded) {
      const hasRollbackDomains =
        preApplyCapture.applyDefaultModel
        || preApplyCapture.applyAgentPool
        || preApplyCapture.applyRules;
      if (hasRollbackDomains) {
        // 套用成功后用写入返回的最新 revision 刷新回退基线，首次点击回退
        // 直接用新基线提交，不再因沿用套用前旧 revision 撞 409。
        const rollbackTarget = {
          id: profile.id,
          name: profile.name,
          directory: profile.directory || "",
          capturedAt: preApplyCapture.capturedAt,
          applyDefaultModel: finalSteps.some(s => s.key === "defaultModel" && s.status === "ok") && preApplyCapture.applyDefaultModel,
          defaultModel: preApplyCapture.defaultModel,
          appliedDefaultModel,
          applyAgentPool: finalSteps.some(s => s.key === "agentPool" && s.status === "ok") && preApplyCapture.applyAgentPool,
          agentPool: {
            ...preApplyCapture.agentPool,
            expectedRevision: poolSyncRes && typeof poolSyncRes.revision === "string" && poolSyncRes.revision
              ? poolSyncRes.revision
              : preApplyCapture.agentPool.expectedRevision,
          },
          applyRules: finalSteps.some(s => s.key === "rules" && s.status === "ok") && preApplyCapture.applyRules,
          dangerousCommandGuard: preApplyCapture.dangerousCommandGuard,
          rules: preApplyCapture.rules,
          rulesExpectedRevision: rulesSyncRes && typeof rulesSyncRes.revision === "string" && rulesSyncRes.revision
            ? rulesSyncRes.revision
            : preApplyCapture.rulesExpectedRevision,
        };
        // M1：锁定套用完成后宿主返回的最新 revision（appliedRevision）。
        // 回退失败的「重试失败步骤」必须继续用该 revision 提交；套用与回退
        // 重试之间外部若已再改动配置，CAS 会如实报 409，绝不拉最新 revision
        // 盲写覆盖外部修改。
        if (poolSyncRes && typeof poolSyncRes.revision === "string" && poolSyncRes.revision) {
          rollbackTarget.appliedPoolRevision = poolSyncRes.revision;
        }
        if (rulesSyncRes && typeof rulesSyncRes.revision === "string" && rulesSyncRes.revision) {
          rollbackTarget.appliedRulesRevision = rulesSyncRes.revision;
        }
        state.lastRollback = rollbackTarget;
      }
    } else if (isRollback && allOk) {
      state.lastRollback = null;
    }

    broadcastConfigEvents(poolSyncRes, rulesSyncRes, anySucceeded);
    await fetchLiveConfig({ silent: true });
    if (disposed) return;
    recomputeMatchFromState();

    appendApplyHistory({
      id: nextId("hist"),
      at: Date.now(),
      profileId: profile.id,
      profileName: isRollback ? `回退《${profile.name}》套用前配置` : profile.name,
      directory: profile.directory,
      status: allOk ? "ok" : (hasConflict ? "conflict" : (anySucceeded ? "partial" : "error")),
      steps: finalSteps.map(s => ({
        key: s.key,
        label: s.label,
        status: s.status,
        detail: truncateText(s.detail, 140),
      })),
    });

    if (allOk) {
      setNotice("ok", isRollback
        ? `已回退至套用《${profile.name}》前的配置快照并完成读回校验。`
        : `预设《${profile.name}》已安全套用并完成读回校验。`);
    } else if (hasConflict) {
      setNotice("danger", "执行过程中发生乐观锁版本冲突（409），请点击「重新获取最新版本并重试」。", 7000);
    } else if (hasError) {
      setNotice("danger", isRollback
        ? "部分配置回退失败或读回校验不通过，请查看各步骤详情并重试。"
        : "部分配置套用失败或读回校验不通过，请查看各步骤详情并重试。", 7000);
    }
    notifyUI();
  }

  async function retryWithLatestBaseline(profileId, retryOpts) {
    if (disposed || state.applyRun?.running) return;
    await fetchLiveConfig({ silent: false });
    if (disposed) return;
    const isRollback = Boolean(retryOpts?.rollbackTarget);
    if (isRollback && state.live) {
      // M1：回退重试绝不把 expectedRevision 刷新为最新 revision——套用完成后
      // 记录的 appliedRevision 是回退 CAS 的唯一期望值。外部若已再改动配置，
      // 提交会如实撞 409，由用户显式确认，绝不静默覆盖。
      const target = retryOpts.rollbackTarget;
      if (target.agentPool && typeof target.appliedPoolRevision === "string" && target.appliedPoolRevision) {
        target.agentPool.expectedRevision = target.appliedPoolRevision;
      }
      if (typeof target.appliedRulesRevision === "string" && target.appliedRulesRevision) {
        target.rulesExpectedRevision = target.appliedRulesRevision;
      }
    } else {
      const profile = state.profiles.find(p => p.id === profileId);
      if (profile && state.live) {
        // 「重新获取最新版本并重试」显式刷新：以最新真实状态重建预览基线，
        // 未成功步骤在执行时会按新 revision 的实际原值刷新回退基线（M1）。
        state.previewSnapshot = freezePreviewSnapshot(profile, state.live, state.activeCwd);
      }
    }
    recomputeMatchFromState();
    notifyUI();
    await executeProfileApply(profileId, retryOpts);
  }

  function formatModelLabel(key) {
    if (!key) return "未设置";
    const found = state.models.find(m => m.key === key);
    return found ? `${found.displayName} (${found.key})` : key;
  }

  function renderProfileChips(doc, profile) {
    const chips = [];
    if (profile.applyDefaultModel) {
      chips.push(el(doc, "span", { class: "pf-chip", title: profile.defaultModel }, [
        el(doc, "span", { class: "pf-chip-label", text: "模型:" }),
        doc.createTextNode(profile.defaultModel || "未选"),
      ]));
    }
    if (profile.applyAgentPool) {
      const count = profile.agentPool?.entries?.length || 0;
      const parts = [count === 0 ? "清空池" : `${count} 个模型`];
      const mins = secondsToTimeoutMinutes(profile.agentPool?.timeoutSeconds);
      if (mins) parts.push(`${mins}m`);
      if (profile.agentPool?.maxSteps) parts.push(`${profile.agentPool.maxSteps}步`);
      chips.push(el(doc, "span", { class: "pf-chip" }, [
        el(doc, "span", { class: "pf-chip-label", text: "子代理:" }),
        doc.createTextNode(parts.join(" · ")),
      ]));
    }
    if (profile.applyRules) {
      chips.push(el(doc, "span", { class: "pf-chip" }, [
        el(doc, "span", { class: "pf-chip-label", text: "规则:" }),
        doc.createTextNode(`${profile.dangerousCommandGuard ? "防护开" : "防护关"} · ${profile.rules.length} 条`),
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
        title: state.activeCwd || "",
      }),
    ]);

    const statusHead = el(doc, "div", { class: "pf-card-head" }, [
      el(doc, "div", { class: "pf-card-title-group" }, [
        el(doc, "span", { class: "pf-card-title", text: "当前工作区状态" }),
        state.matched
          ? el(doc, "span", {
            class: "pf-pill is-accent",
            text: state.matched.matchType === "exact" ? "精确匹配" : "前缀匹配",
          })
          : el(doc, "span", { class: "pf-pill", text: "无绑定预设" }),
      ]),
    ]);
    workspaceCard.append(statusHead, cwdLine);

    if (state.matched) {
      const mProfile = state.matched.profile;
      const mDiff = state.matchedDiff;
      const statusText = !state.live
        ? `已匹配《${mProfile.name}》（正在读取本机配置…）`
        : mDiff?.hasChanges
          ? `匹配《${mProfile.name}》· ${mDiff.changedCount} 项配置待同步（${mDiff.changedLabels.join("、")}）`
          : `匹配《${mProfile.name}》· 本机配置已与预设一致`;
      workspaceCard.append(
        el(doc, "p", { class: "pf-note", text: statusText }),
        el(doc, "div", { class: "pf-actions" }, [
          el(doc, "button", {
            type: "button",
            class: `pf-btn is-xs${mDiff?.hasChanges ? " is-primary" : ""}`,
            text: mDiff?.hasChanges ? "去套用预设" : "查看预设",
            onClick: () => openInspectView(mProfile.id, mDiff?.hasChanges ? "apply" : "diff"),
          }),
          el(doc, "button", {
            type: "button",
            class: "pf-btn is-xs",
            text: "查看差异",
            onClick: () => openInspectView(mProfile.id, "diff"),
          }),
        ]),
      );
    }

    workspaceCard.append(
      createSwitchButton(doc, {
        checked: state.settings.autoPrompt,
        label: "切项目自动提示",
        description: "切换项目或新建会话命中预设且与本机配置存在差异时，在右上角弹出轻提示。",
        onChange: next => {
          state.settings = { ...state.settings, autoPrompt: Boolean(next) };
          void saveSettingsToStorage();
          notifyUI();
          if (next) {
            void evaluateWorkspace({ refreshLive: true, silent: true });
          }
        },
      }),
    );

    container.append(workspaceCard);

    if (state.liveError) {
      container.append(
        el(doc, "div", { class: "pf-banner is-danger", role: "alert" }, [
          el(doc, "div", { class: "pf-banner-head" }, [
            el(doc, "span", { text: "读取本机当前配置失败" }),
            el(doc, "button", {
              type: "button",
              class: "pf-btn is-xs",
              text: "重试",
              onClick: () => void evaluateWorkspace({ refreshLive: true, silent: false }),
            }),
          ]),
          el(doc, "p", { class: "pf-banner-msg", text: state.liveError }),
        ]),
      );
    }

    if (state.profiles.length === 0) {
      container.append(
        el(doc, "div", { class: "pf-empty" }, [
          el(doc, "p", { class: "pf-empty-title", text: "还没有工作区配置预设" }),
          el(doc, "p", {
            class: "pf-empty-desc",
            text: "按项目目录保存默认模型、子代理模型池与权限规则。切换项目或新建会话时自动匹配，经你确认后一键套用。",
          }),
          el(doc, "div", { class: "pf-actions" }, [
            el(doc, "button", {
              type: "button",
              class: "pf-btn is-primary",
              disabled: state.capturing,
              onClick: () => void captureCurrentConfigToEditor(),
            }, [createSvg(doc, ICONS.camera, 13), doc.createTextNode(state.capturing ? "采集中…" : "从当前配置一键采集")]),
            el(doc, "button", {
              type: "button",
              class: "pf-btn",
              onClick: () => openNewEditor(),
            }, [createSvg(doc, ICONS.plus, 13), doc.createTextNode("手动新建")]),
          ]),
        ]),
      );
    } else {
      for (const profile of state.profiles) {
        const isCurrentMatch = state.matched?.profile?.id === profile.id;
        const diff = state.live ? computeProfileDiff(profile, state.live) : null;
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
              ...badges,
            ]),
            el(doc, "span", {
              class: "pf-pill",
              text: profile.matchMode === "exact" ? "精确目录" : "目录及子目录",
            }),
          ]),
          el(doc, "div", { class: "pf-path-line" }, [
            createSvg(doc, ICONS.folder, 12),
            el(doc, "span", { class: "pf-path-text", text: profile.directory || "未绑定目录", title: profile.directory }),
          ]),
          profile.note ? el(doc, "p", { class: "pf-note", text: profile.note }) : null,
          renderProfileChips(doc, profile),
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
                onClick: () => void deleteProfile(profile.id),
              }),
              el(doc, "button", {
                type: "button",
                class: "pf-btn is-xs",
                text: "取消",
                onClick: () => {
                  state.confirmDeleteId = null;
                  notifyUI();
                },
              }),
            ]),
          );
        } else {
          card.append(
            el(doc, "div", { class: "pf-actions" }, [
              el(doc, "button", {
                type: "button",
                class: "pf-btn is-xs is-primary",
                text: "立即套用",
                onClick: () => openInspectView(profile.id, "apply"),
              }),
              el(doc, "button", {
                type: "button",
                class: "pf-btn is-xs",
                text: "查看差异",
                onClick: () => openInspectView(profile.id, "diff"),
              }),
              el(doc, "button", {
                type: "button",
                class: "pf-btn is-xs",
                text: "编辑",
                onClick: () => openEditEditor(profile.id),
              }),
              el(doc, "button", {
                type: "button",
                class: "pf-btn is-xs is-ghost",
                text: "复制",
                onClick: () => void duplicateProfile(profile.id),
              }),
              el(doc, "button", {
                type: "button",
                class: "pf-btn is-xs is-ghost-danger",
                text: "删除",
                onClick: () => {
                  state.confirmDeleteId = profile.id;
                  notifyUI();
                },
              }),
            ]),
          );
        }

        container.append(card);
      }
    }

    const historyDetails = el(doc, "details", { class: "pf-details" }, [
      el(doc, "summary", {}, [
        el(doc, "span", { text: `最近套用记录 (${state.history.length})` }),
        el(doc, "span", { class: "pf-hint", text: "展开查看" }),
      ]),
    ]);
    const historyBody = el(doc, "div", { class: "pf-details-body" });
    if (state.history.length === 0) {
      historyBody.append(el(doc, "p", { class: "pf-note", text: "尚未执行过预设套用。" }));
    } else {
      for (const item of state.history) {
        const tone = item.status === "ok"
          ? "is-ok"
          : (item.status === "partial" ? "is-warn" : "is-danger");
        const statusLabel = item.status === "ok"
          ? "全部成功"
          : (item.status === "conflict" ? "版本冲突 (409)" : (item.status === "partial" ? "部分成功" : "执行失败"));
        const row = el(doc, "div", { class: "pf-history-item" }, [
          el(doc, "div", { class: "pf-history-top" }, [
            el(doc, "strong", { text: item.profileName }),
            el(doc, "span", { class: `pf-pill ${tone}`, text: statusLabel }),
          ]),
          el(doc, "div", { class: "pf-hint", text: `${formatDateTime(item.at)}${item.directory ? ` · ${displayBasename(item.directory)}` : ""}` }),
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
            },
          }),
        ]),
      );
    }
    historyDetails.append(historyBody);
    container.append(historyDetails);
  }

  function renderEditorView(doc, container, footer) {
    const draft = state.draft;
    if (!draft) {
      state.view = "list";
      renderListView(doc, container);
      return;
    }

    const titleMap = {
      new: "新建工作区预设",
      edit: "编辑工作区预设",
      capture: "保存当前配置为预设",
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
          },
        }, [createSvg(doc, ICONS.back, 13), doc.createTextNode("返回列表")]),
        el(doc, "span", { class: "pf-card-title", text: titleMap[state.editorSource] || "编辑预设" }),
        el(doc, "button", {
          type: "button",
          class: "pf-btn is-xs",
          disabled: state.capturing,
          text: state.capturing ? "采集中…" : "重新采集",
          onClick: () => void captureCurrentConfigToEditor({ preserveIdentity: Boolean(state.editingId) }),
        }),
      ]),
    );

    if (state.draftErrors.length > 0) {
      container.append(
        el(doc, "div", { class: "pf-banner is-danger", role: "alert" }, [
          el(doc, "div", { class: "pf-banner-head", text: "保存前请修正以下问题" }),
          ...state.draftErrors.map(msg => el(doc, "div", { class: "pf-banner-msg", text: `· ${msg}` })),
        ]),
      );
    }

    // Section 1: Basic info & directory binding
    const basicCard = el(doc, "div", { class: "pf-card" });
    basicCard.append(el(doc, "h4", { class: "pf-card-title", text: "基本信息与目录绑定" }));

    const nameInput = el(doc, "input", {
      type: "text",
      class: "pf-input",
      value: draft.name,
      placeholder: "例如：Go 后端工程 / 前端 UI 项目",
      "aria-label": "预设名称",
      onInput: e => {
        draft.name = e.target.value;
      },
    });
    basicCard.append(el(doc, "div", { class: "pf-field" }, [
      el(doc, "label", { class: "pf-label", text: "预设名称 *" }),
      nameInput,
    ]));

    const noteInput = el(doc, "textarea", {
      class: "pf-textarea",
      placeholder: "可选备注，说明适用场景或注意事项",
      "aria-label": "备注",
      onInput: e => {
        draft.note = e.target.value;
      },
    });
    noteInput.value = draft.note;
    basicCard.append(el(doc, "div", { class: "pf-field" }, [
      el(doc, "label", { class: "pf-label", text: "备注" }),
      noteInput,
    ]));

    const dirInput = el(doc, "input", {
      type: "text",
      class: "pf-input pf-mono",
      value: draft.directory,
      placeholder: "/path/to/project",
      "aria-label": "绑定项目目录",
      onInput: e => {
        draft.directory = e.target.value;
      },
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
              defaultPath: draft.directory || state.activeCwd || undefined,
            });
            if (disposed || !picked) return;
            draft.directory = picked;
            if (!draft.name.trim()) {
              const base = displayBasename(picked);
              if (base) draft.name = `${base} 预设`;
            }
            notifyUI();
          } catch (err) {
            if (!disposed) setNotice("danger", `选择目录失败：${errorText(err)}`);
          }
        },
      }, [createSvg(doc, ICONS.folder, 12), doc.createTextNode("选择目录")]),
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
          },
        }),
      );
    }
    basicCard.append(el(doc, "div", { class: "pf-field" }, [
      el(doc, "label", { class: "pf-label", text: "绑定项目目录（绝对路径）*" }),
      dirInput,
      el(doc, "div", { class: "pf-actions" }, dirActions),
    ]));

    const modeSelect = el(doc, "select", {
      class: "pf-select",
      "aria-label": "目录匹配模式",
      onChange: e => {
        draft.matchMode = e.target.value === "exact" ? "exact" : "prefix";
      },
    }, [
      el(doc, "option", { value: "prefix", text: "目录及子目录（prefix，最长前缀优先）" }),
      el(doc, "option", { value: "exact", text: "仅精确匹配该目录（exact，最高优先级）" }),
    ]);
    modeSelect.value = draft.matchMode;
    basicCard.append(el(doc, "div", { class: "pf-field" }, [
      el(doc, "label", { class: "pf-label", text: "匹配方式" }),
      modeSelect,
    ]));

    container.append(basicCard);

    // Section 2: Default Model
    const dmCard = el(doc, "div", { class: "pf-card" });
    dmCard.append(createSwitchButton(doc, {
      checked: draft.applyDefaultModel,
      label: "套用默认模型",
      description: "套用时通过 config.save 更新 default_model。",
      onChange: checked => {
        draft.applyDefaultModel = checked;
        if (checked && !draft.defaultModel) {
          draft.defaultModel = state.live?.defaultModel || state.models[0]?.key || "";
        }
        notifyUI();
      },
    }));

    if (draft.applyDefaultModel) {
      if (state.models.length > 0) {
        const opts = [el(doc, "option", { value: "", text: "请选择默认模型" })];
        const known = state.models.some(m => m.key === draft.defaultModel);
        if (draft.defaultModel && !known) {
          opts.push(el(doc, "option", {
            value: draft.defaultModel,
            text: `${draft.defaultModel}（当前模型目录未列出）`,
          }));
        }
        for (const m of state.models) {
          opts.push(el(doc, "option", { value: m.key, text: m.label }));
        }
        const dmSelect = el(doc, "select", {
          class: "pf-select",
          "aria-label": "默认模型",
          onChange: e => {
            draft.defaultModel = e.target.value;
          },
        }, opts);
        dmSelect.value = draft.defaultModel;
        dmCard.append(el(doc, "div", { class: "pf-field" }, [
          el(doc, "label", { class: "pf-label", text: "目标默认模型" }),
          dmSelect,
        ]));
      } else {
        const dmInput = el(doc, "input", {
          type: "text",
          class: "pf-input pf-mono",
          value: draft.defaultModel,
          placeholder: "provider/model",
          "aria-label": "默认模型标识",
          onInput: e => {
            draft.defaultModel = e.target.value;
          },
        });
        dmCard.append(el(doc, "div", { class: "pf-field" }, [
          el(doc, "label", { class: "pf-label", text: "目标默认模型（模型目录未加载，可手填）" }),
          dmInput,
          state.modelsError ? el(doc, "span", { class: "pf-hint", text: `目录读取提示：${state.modelsError}` }) : null,
        ]));
      }
    }
    container.append(dmCard);

    // Section 3: Agent Pool
    const poolCard = el(doc, "div", { class: "pf-card" });
    poolCard.append(createSwitchButton(doc, {
      checked: draft.applyAgentPool,
      label: "套用子代理模型池与运行上限",
      description: "套用时通过 agents.pool.set 原子写入优先级顺位、默认子代理模型与超时/步数。",
      onChange: checked => {
        draft.applyAgentPool = checked;
        notifyUI();
      },
    }));

    if (draft.applyAgentPool) {
      const entries = draft.agentPool.entries;
      const effectiveDefault = resolveEffectiveDefaultModel(entries, draft.agentPool.defaultModel);

      poolCard.append(
        el(doc, "div", { class: "pf-card-head" }, [
          el(doc, "span", {
            class: "pf-label",
            text: entries.length === 0 ? "模型池为空（套用时将清空模型池）" : `优先级列表（共 ${entries.length} 个模型）`,
          }),
          el(doc, "div", { class: "pf-actions" }, [
            el(doc, "button", {
              type: "button",
              class: "pf-btn is-xs",
              onClick: () => {
                const used = new Set(entries.map(e => e.key.trim()).filter(Boolean));
                const nextOpt = state.models.find(m => !used.has(m.key));
                entries.push({
                  rowId: nextId("pool"),
                  key: nextOpt ? nextOpt.key : "",
                  desc: "",
                });
                if (!draft.agentPool.defaultModel && nextOpt) {
                  draft.agentPool.defaultModel = nextOpt.key;
                }
                notifyUI();
              },
            }, [createSvg(doc, ICONS.plus, 12), doc.createTextNode("添加模型")]),
            entries.length > 0
              ? el(doc, "button", {
                type: "button",
                class: "pf-btn is-xs is-ghost-danger",
                text: "清空",
                onClick: () => {
                  draft.agentPool.entries = [];
                  draft.agentPool.defaultModel = "";
                  notifyUI();
                },
              })
              : null,
          ]),
        ]),
      );

      if (entries.length > 0) {
        const list = el(doc, "div", { class: "pf-sub-list" });
        entries.forEach((entry, index) => {
          const isDef = Boolean(entry.key.trim()) && entry.key.trim() === effectiveDefault;
          const item = el(doc, "div", { class: "pf-sub-item" });

          const head = el(doc, "div", { class: "pf-sub-item-head" }, [
            el(doc, "div", { class: "pf-card-title-group" }, [
              el(doc, "span", { class: "pf-rank", text: `#${index + 1}` }),
              isDef
                ? el(doc, "span", { class: "pf-pill is-accent", text: "默认子代理" })
                : el(doc, "button", {
                  type: "button",
                  class: "pf-btn is-xs is-ghost",
                  disabled: !entry.key.trim(),
                  text: "设为默认",
                  onClick: () => {
                    draft.agentPool.defaultModel = entry.key.trim();
                    notifyUI();
                  },
                }),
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
                },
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
                },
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
                },
              }, [createSvg(doc, ICONS.trash, 12)]),
            ]),
          ]);
          item.append(head);

          if (state.models.length > 0) {
            const opts = [el(doc, "option", { value: "", text: "选择模型" })];
            const known = state.models.some(m => m.key === entry.key);
            if (entry.key && !known) {
              opts.push(el(doc, "option", { value: entry.key, text: `${entry.key}（目录未列出）` }));
            }
            for (const m of state.models) {
              opts.push(el(doc, "option", { value: m.key, text: m.label }));
            }
            const sel = el(doc, "select", {
              class: "pf-select",
              "aria-label": `第 ${index + 1} 位子代理模型`,
              onChange: e => {
                const wasDef = entry.key.trim() && entry.key.trim() === effectiveDefault;
                entry.key = e.target.value;
                if (wasDef) draft.agentPool.defaultModel = entry.key.trim();
                notifyUI();
              },
            }, opts);
            sel.value = entry.key;
            item.append(sel);
          } else {
            item.append(el(doc, "input", {
              type: "text",
              class: "pf-input pf-mono",
              value: entry.key,
              placeholder: "provider/model",
              "aria-label": `第 ${index + 1} 位子代理模型`,
              onInput: e => {
                entry.key = e.target.value;
              },
            }));
          }

          item.append(el(doc, "input", {
            type: "text",
            class: "pf-input",
            value: entry.desc,
            placeholder: "用途说明（例如：代码审查 / 日常实现）",
            "aria-label": "模型用途说明",
            onInput: e => {
              entry.desc = e.target.value;
            },
          }));

          list.append(item);
        });
        poolCard.append(list);
      }

      const timeoutHintEl = el(doc, "span", { class: "pf-hint" });
      const updateTimeoutHint = () => {
        const raw = String(draft.agentPool.timeoutText ?? "").trim();
        if (!raw) {
          timeoutHintEl.textContent = "留空表示不修改当前超时设置（60–7200 秒，支持精确到秒）。";
          return;
        }
        const n = Number(raw);
        if (!Number.isFinite(n) || n < TIMEOUT_MIN_SECONDS || n > TIMEOUT_MAX_SECONDS) {
          timeoutHintEl.textContent = `需填写 ${TIMEOUT_MIN_SECONDS}–${TIMEOUT_MAX_SECONDS} 之间的秒数。`;
          return;
        }
        const ms = Math.round(n * 1000);
        timeoutHintEl.textContent = `将按 ${ms} 毫秒（${n} 秒）精确提交至官方配置。`;
      };
      updateTimeoutHint();

      const timeoutInput = el(doc, "input", {
        type: "number",
        class: "pf-input",
        min: String(TIMEOUT_MIN_SECONDS),
        max: String(TIMEOUT_MAX_SECONDS),
        step: "0.1",
        value: draft.agentPool.timeoutText,
        placeholder: "如 600（留空不改）",
        "aria-label": "子代理超时秒数",
        onInput: e => {
          draft.agentPool.timeoutText = e.target.value;
          updateTimeoutHint();
        },
      });

      const stepsInput = el(doc, "input", {
        type: "number",
        class: "pf-input",
        min: String(STEPS_MIN),
        max: String(STEPS_MAX),
        step: "1",
        value: draft.agentPool.maxStepsText,
        placeholder: "如 200（留空不改）",
        "aria-label": "单轮最大步数",
        onInput: e => {
          draft.agentPool.maxStepsText = e.target.value;
        },
      });

      poolCard.append(el(doc, "div", { class: "pf-grid-2" }, [
        el(doc, "div", { class: "pf-field" }, [
          el(doc, "label", { class: "pf-label", text: "子代理超时（秒）" }),
          timeoutInput,
          timeoutHintEl,
        ]),
        el(doc, "div", { class: "pf-field" }, [
          el(doc, "label", { class: "pf-label", text: "单轮最大步数" }),
          stepsInput,
          el(doc, "span", { class: "pf-hint", text: `范围 ${STEPS_MIN}–${STEPS_MAX} 步，留空不改。` }),
        ]),
      ]));
    }
    container.append(poolCard);

    // Section 4: Permission Rules
    const rulesCard = el(doc, "div", { class: "pf-card" });
    rulesCard.append(createSwitchButton(doc, {
      checked: draft.applyRules,
      label: "套用权限规则与危险命令防护",
      description: "套用时通过 agents.rules.set 写入危险命令防护与工具权限规则列表。",
      onChange: checked => {
        draft.applyRules = checked;
        notifyUI();
      },
    }));

    if (draft.applyRules) {
      rulesCard.append(createSwitchButton(doc, {
        checked: draft.dangerousCommandGuard,
        label: "启用危险命令防护",
        description: "对高危 Shell 命令先拦截询问，不静默放行。",
        onChange: checked => {
          draft.dangerousCommandGuard = checked;
          notifyUI();
        },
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
              rest: {},
            });
            notifyUI();
          },
        }, [createSvg(doc, ICONS.plus, 12), doc.createTextNode("添加规则")]),
      ]));

      if (draft.rules.length === 0) {
        rulesCard.append(el(doc, "p", { class: "pf-hint", text: "规则列表为空（套用时将清空自定义规则，仅保留防护开关设置）。" }));
      } else {
        const rulesList = el(doc, "div", { class: "pf-sub-list" });
        draft.rules.forEach((rule, idx) => {
          const row = el(doc, "div", { class: "pf-sub-item" });

          const decSelect = el(doc, "select", {
            class: "pf-select",
            "aria-label": `规则 ${idx + 1} 决策`,
            onChange: e => {
              rule.decision = e.target.value;
            },
          }, DECISIONS.map(d => el(doc, "option", { value: d.value, text: d.label })));
          decSelect.value = rule.decision;

          const scopeSelect = el(doc, "select", {
            class: "pf-select",
            "aria-label": `规则 ${idx + 1} 作用域`,
            onChange: e => {
              rule.scope = e.target.value;
            },
          }, SCOPES.map(s => el(doc, "option", { value: s.value, text: s.label })));
          scopeSelect.value = rule.scope;

          const topControls = el(doc, "div", { class: "pf-input-row" }, [
            decSelect,
            scopeSelect,
            el(doc, "button", {
              type: "button",
              class: "pf-icon-btn is-danger",
              "aria-label": "删除规则",
              title: "删除规则",
              onClick: () => {
                draft.rules.splice(idx, 1);
                notifyUI();
              },
            }, [createSvg(doc, ICONS.trash, 12)]),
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
            onInput: e => {
              rule.pattern = e.target.value;
              syncPatternErr();
            },
          });

          const reasonInput = el(doc, "input", {
            type: "text",
            class: "pf-input",
            value: rule.reason,
            placeholder: "原因说明（可选）",
            "aria-label": `规则 ${idx + 1} 原因`,
            onInput: e => {
              rule.reason = e.target.value;
            },
          });

          row.append(topControls, patternInput, patternErrEl, reasonInput);
          rulesList.append(row);
        });
        rulesCard.append(rulesList);
      }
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
        },
      }),
      el(doc, "button", {
        type: "button",
        class: "pf-btn is-primary",
        text: state.editingId ? "保存修改" : "保存预设",
        onClick: () => void saveDraftProfile(),
      }),
    );
  }

  function renderPoolSummaryText(entries, defaultModel, timeoutMinutes, maxSteps) {
    const parts = [];
    if (!entries || entries.length === 0) {
      parts.push("空池（子代理跟随调用方模型）");
    } else {
      const list = entries.map((e, i) => `${i + 1}. ${e.key}${e.desc && e.desc !== e.key ? ` (${e.desc})` : ""}`).join("，");
      parts.push(`${entries.length} 个模型：${list}`);
      if (defaultModel) parts.push(`默认：${defaultModel}`);
    }
    if (timeoutMinutes && timeoutMinutes > 0) parts.push(`超时：${timeoutMinutes} 分钟 (${timeoutMinutes * 60} 秒)`);
    if (maxSteps && maxSteps > 0) parts.push(`单轮上限：${maxSteps} 步`);
    return parts.join(" · ");
  }

  function renderInspectView(doc, container, footer) {
    const profile = state.profiles.find(p => p.id === state.inspectProfileId);
    if (!profile) {
      state.view = "list";
      renderListView(doc, container);
      return;
    }

    const diff = state.live ? computeProfileDiff(profile, state.live) : null;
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
          },
        }, [createSvg(doc, ICONS.back, 13), doc.createTextNode("返回列表")]),
        el(doc, "span", {
          class: "pf-card-title",
          text: state.inspectMode === "apply" ? "确认套用预设" : "配置差异预览",
        }),
        el(doc, "button", {
          type: "button",
          class: "pf-btn is-xs",
          disabled: isRunning || state.liveLoading,
          text: state.liveLoading ? "刷新中…" : "刷新本机",
          onClick: () => void evaluateWorkspace({ refreshLive: true, silent: false }),
        }),
      ]),
    );

    // Profile summary header card
    const summaryCard = el(doc, "div", { class: "pf-card is-sunken" }, [
      el(doc, "div", { class: "pf-card-head" }, [
        el(doc, "h4", { class: "pf-card-title", text: profile.name }),
        diff
          ? el(doc, "span", {
            class: `pf-pill ${diff.hasChanges ? "is-warn" : "is-ok"}`,
            text: diff.hasChanges ? `${diff.changedCount} 项将变更` : "与本机一致",
          })
          : el(doc, "span", { class: "pf-pill", text: "读取中…" }),
      ]),
      el(doc, "div", { class: "pf-path-line" }, [
        createSvg(doc, ICONS.folder, 12),
        el(doc, "span", { class: "pf-path-text", text: profile.directory, title: profile.directory }),
      ]),
      profile.note ? el(doc, "p", { class: "pf-note", text: profile.note }) : null,
    ]);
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
              onClick: () => void evaluateWorkspace({ refreshLive: true, silent: false }),
            }),
          ]),
          el(doc, "p", { class: "pf-banner-msg", text: state.liveError }),
        ]),
      );
    }

    // Conflict or execution steps progress card
    const availableRollback = state.lastRollback && state.lastRollback.id === profile.id
      ? state.lastRollback
      : null;

    if (activeRun) {
      const retryOpts = activeRun.isRollback
        ? { retryFailedOnly: true, rollbackTarget: activeRun.rollbackTarget }
        : { retryFailedOnly: true };
      if (activeRun.hasConflict) {
        container.append(
          el(doc, "div", { class: "pf-banner is-danger", role: "alert" }, [
            el(doc, "div", { class: "pf-banner-head" }, [
              el(doc, "span", { text: "检测到配置版本冲突（409）" }),
            ]),
            el(doc, "p", {
              class: "pf-banner-msg",
              text: "本机配置在读取与提交之间已被其他窗口或设置页更新，已拒绝覆盖。可重新拉取最新版本（revision）并重试未完成步骤。",
            }),
            el(doc, "div", { class: "pf-actions" }, [
              el(doc, "button", {
                type: "button",
                class: "pf-btn is-xs is-danger",
                disabled: activeRun.running,
                text: "重新获取最新版本并重试",
                onClick: () => void retryWithLatestBaseline(profile.id, retryOpts),
              }),
            ]),
          ]),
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
                onClick: () => void executeProfileApply(profile.id, retryOpts),
              }),
            ]),
          ]),
        );
      } else if (activeRun.finished) {
        container.append(
          el(doc, "div", { class: "pf-banner is-ok", role: "status" }, [
            el(doc, "div", { class: "pf-banner-head", text: activeRun.isRollback ? "已回退至套用前配置" : "预设已安全套用" }),
            el(doc, "p", {
              class: "pf-banner-msg",
              text: activeRun.isRollback
                ? "已按套用前快照安全恢复并完成读回校验。"
                : "所有已启用的配置项均已按顺序提交并核对读回结果。",
            }),
          ]),
        );
      }

      const runCard = el(doc, "div", { class: "pf-card" }, [
        el(doc, "h4", { class: "pf-card-title", text: activeRun.isRollback ? "回退执行进度与结果" : "套用执行进度与结果" }),
        ...activeRun.steps.map(step => {
          const badgeTone = step.status === "ok"
            ? (step.readbackWarning ? "is-warn" : "is-ok")
            : step.status === "running"
              ? "is-accent"
              : step.status === "conflict" || step.status === "error"
                ? "is-danger"
                : "";
          const badgeText = step.status === "ok"
            ? (step.readbackWarning ? "读回提醒" : "已生效")
            : step.status === "running"
              ? "执行中…"
              : step.status === "conflict"
                ? "版本冲突 409"
                : step.status === "error"
                  ? "失败"
                  : "待执行";
          return el(doc, "div", { class: "pf-step-row" }, [
            el(doc, "div", { class: "pf-step-top" }, [
              el(doc, "span", { text: step.label }),
              el(doc, "span", { class: `pf-pill ${badgeTone}`, text: badgeText }),
            ]),
            el(doc, "div", { class: "pf-step-detail", text: step.detail }),
          ]);
        }),
      ]);
      container.append(runCard);
    }

    if (availableRollback && !isRunning) {
      const rollbackParts = [];
      if (availableRollback.applyDefaultModel) rollbackParts.push(`默认模型 → ${availableRollback.defaultModel}`);
      if (availableRollback.applyAgentPool) rollbackParts.push(`子代理池 → ${availableRollback.agentPool.entries.length} 个模型`);
      if (availableRollback.applyRules) rollbackParts.push(`权限规则 → ${availableRollback.dangerousCommandGuard ? "防护开" : "防护关"} / ${availableRollback.rules.length} 条`);
      if (rollbackParts.length > 0) {
        container.append(
          el(doc, "div", { class: "pf-banner is-warn", role: "status" }, [
            el(doc, "div", { class: "pf-banner-head" }, [
              el(doc, "span", { text: `保留了套用前快照（${formatDateTime(availableRollback.capturedAt)}）` }),
            ]),
            el(doc, "p", { class: "pf-banner-msg", text: rollbackParts.join("；") }),
            state.confirmRollback
              ? el(doc, "div", { class: "pf-actions" }, [
                el(doc, "button", {
                  type: "button",
                  class: "pf-btn is-xs is-danger",
                  text: "确认回退到套用前配置",
                  onClick: () => void executeProfileApply(profile.id, { rollbackTarget: availableRollback }),
                }),
                el(doc, "button", {
                  type: "button",
                  class: "pf-btn is-xs",
                  text: "取消",
                  onClick: () => {
                    state.confirmRollback = false;
                    notifyUI();
                  },
                }),
              ])
              : el(doc, "div", { class: "pf-actions" }, [
                el(doc, "button", {
                  type: "button",
                  class: "pf-btn is-xs",
                  text: "回退套用前配置",
                  onClick: () => {
                    state.confirmRollback = true;
                    notifyUI();
                  },
                }),
              ]),
          ]),
        );
      }
    }

    // Diff cards for each of the 3 managed domains
    if (diff) {
      // 1. Default Model Diff
      const dmBadge = !diff.defaultModel.enabled
        ? el(doc, "span", { class: "pf-pill", text: "本预设未启用" })
        : diff.defaultModel.changed
          ? el(doc, "span", { class: "pf-pill is-warn", text: "将修改" })
          : el(doc, "span", { class: "pf-pill is-ok", text: "已一致" });
      const dmCard = el(doc, "div", { class: "pf-card" }, [
        el(doc, "div", { class: "pf-card-head" }, [
          el(doc, "h4", { class: "pf-card-title", text: "1. 默认模型 (default_model)" }),
          dmBadge,
        ]),
        diff.defaultModel.enabled
          ? el(doc, "div", { class: "pf-diff-box" }, [
            el(doc, "div", { class: "pf-diff-row" }, [
              el(doc, "span", { class: "pf-diff-k", text: "本机当前" }),
              el(doc, "span", { class: "pf-diff-v pf-mono", text: formatModelLabel(diff.defaultModel.current) }),
            ]),
            el(doc, "div", { class: "pf-diff-row" }, [
              el(doc, "span", { class: "pf-diff-k", text: "预设目标" }),
              el(doc, "span", { class: "pf-diff-v pf-mono", text: formatModelLabel(diff.defaultModel.target) }),
            ]),
          ])
          : el(doc, "p", { class: "pf-hint", text: "未勾选此项，套用时保持本机默认模型不变。" }),
      ]);
      container.append(dmCard);

      // 2. Agent Pool Diff
      const poolBadge = !diff.agentPool.enabled
        ? el(doc, "span", { class: "pf-pill", text: "本预设未启用" })
        : diff.agentPool.changed
          ? el(doc, "span", { class: "pf-pill is-warn", text: "将修改" })
          : el(doc, "span", { class: "pf-pill is-ok", text: "已一致" });
      const poolCard = el(doc, "div", { class: "pf-card" }, [
        el(doc, "div", { class: "pf-card-head" }, [
          el(doc, "h4", { class: "pf-card-title", text: "2. 子代理模型池与上限" }),
          poolBadge,
        ]),
        diff.agentPool.enabled
          ? el(doc, "div", { class: "pf-diff-box" }, [
            el(doc, "div", { class: "pf-diff-row" }, [
              el(doc, "span", { class: "pf-diff-k", text: "本机当前" }),
              el(doc, "span", {
                class: "pf-diff-v",
                text: renderPoolSummaryText(
                  diff.agentPool.currentEntries,
                  diff.agentPool.currentDefault,
                  diff.agentPool.currentTimeoutMinutes,
                  diff.agentPool.currentMaxSteps,
                ),
              }),
            ]),
            el(doc, "div", { class: "pf-diff-row" }, [
              el(doc, "span", { class: "pf-diff-k", text: "预设目标" }),
              el(doc, "span", {
                class: "pf-diff-v",
                text: renderPoolSummaryText(
                  diff.agentPool.targetEntries,
                  diff.agentPool.targetDefault,
                  diff.agentPool.targetTimeoutMinutes,
                  diff.agentPool.targetMaxSteps,
                ),
              }),
            ]),
            el(doc, "span", { class: "pf-hint", text: "模型池与超时于下次派生子代理生效；最大步数于下一轮生效。" }),
          ])
          : el(doc, "p", { class: "pf-hint", text: "未勾选此项，套用时保持子代理模型池与上限不变。" }),
      ]);
      container.append(poolCard);

      // 3. Permission Rules Diff
      const rulesBadge = !diff.rules.enabled
        ? el(doc, "span", { class: "pf-pill", text: "本预设未启用" })
        : diff.rules.changed
          ? el(doc, "span", { class: "pf-pill is-warn", text: "将修改" })
          : el(doc, "span", { class: "pf-pill is-ok", text: "已一致" });
      const rulesCard = el(doc, "div", { class: "pf-card" }, [
        el(doc, "div", { class: "pf-card-head" }, [
          el(doc, "h4", { class: "pf-card-title", text: "3. 权限规则与危险命令防护" }),
          rulesBadge,
        ]),
      ]);
      if (diff.rules.enabled) {
        const diffBox = el(doc, "div", { class: "pf-diff-box" }, [
          el(doc, "div", { class: "pf-diff-row" }, [
            el(doc, "span", { class: "pf-diff-k", text: "危险防护" }),
            el(doc, "span", {
              class: "pf-diff-v",
              text: `${diff.rules.currentGuard ? "当前开启" : "当前关闭"} → ${diff.rules.targetGuard ? "目标开启" : "目标关闭"}`,
            }),
          ]),
          el(doc, "div", { class: "pf-diff-row" }, [
            el(doc, "span", { class: "pf-diff-k", text: "规则数量" }),
            el(doc, "span", {
              class: "pf-diff-v",
              text: `本机 ${diff.rules.currentRules.length} 条 → 预设 ${diff.rules.targetRules.length} 条${diff.rules.rulesChanged ? `（+${diff.rules.addedCount} / -${diff.rules.removedCount}）` : "（内容一致）"}`,
            }),
          ]),
        ]);
        if (diff.rules.targetRules.length > 0) {
          const previewList = el(doc, "div", { class: "pf-sub-list" });
          for (const rule of diff.rules.targetRules.slice(0, 8)) {
            const decTone = rule.decision === "deny" ? "is-danger" : (rule.decision === "allow" ? "is-ok" : "is-warn");
            previewList.append(el(doc, "div", { class: "pf-rule-preview" }, [
              el(doc, "span", { class: `pf-pill ${decTone}`, text: DECISION_LABELS[rule.decision] || rule.decision }),
              el(doc, "span", { class: "pf-pill", text: SCOPE_LABELS[rule.scope] || rule.scope }),
              el(doc, "span", { class: "pf-mono", text: rule.pattern }),
              rule.reason ? el(doc, "span", { class: "pf-hint", text: `· ${rule.reason}` }) : null,
            ]));
          }
          if (diff.rules.targetRules.length > 8) {
            previewList.append(el(doc, "span", {
              class: "pf-hint",
              text: `其余 ${diff.rules.targetRules.length - 8} 条规则将在套用时一并写入。`,
            }));
          }
          diffBox.append(previewList);
        }
        diffBox.append(el(doc, "span", { class: "pf-hint", text: "权限规则与危险命令防护在下一次权限判定立即生效。" }));
        rulesCard.append(diffBox);
      } else {
        rulesCard.append(el(doc, "p", { class: "pf-hint", text: "未勾选此项，套用时保持权限规则不变。" }));
      }
      container.append(rulesCard);
    }

    const validationErrors = validateProfile(profile);
    if (validationErrors.length > 0) {
      container.append(
        el(doc, "div", { class: "pf-banner is-danger", role: "alert" }, [
          el(doc, "div", { class: "pf-banner-head", text: "预设存在无效字段，暂不可套用" }),
          ...validationErrors.map(msg => el(doc, "div", { class: "pf-banner-msg", text: `· ${msg}` })),
        ]),
      );
    }

    const canApply = !isRunning && !state.liveLoading && !state.liveError && validationErrors.length === 0;
    footer.append(
      el(doc, "button", {
        type: "button",
        class: "pf-btn",
        disabled: isRunning,
        text: "编辑预设",
        onClick: () => openEditEditor(profile.id),
      }),
      el(doc, "button", {
        type: "button",
        class: "pf-btn is-primary",
        disabled: !canApply,
        text: isRunning
          ? "正在安全套用…"
          : (diff && !diff.hasChanges ? "再次确认套用" : "确认套用预设"),
        onClick: () => void executeProfileApply(profile.id, { retryFailedOnly: false }),
      }),
    );
  }

  function renderRightPanel(container) {
    const doc = container.ownerDocument || document;
    const host = doc.createElement("div");
    host.setAttribute("data-ekdp-profiles-panel", "true");
    host.style.display = "flex";
    host.style.flexDirection = "column";
    host.style.flex = "1 1 auto";
    host.style.minHeight = "0";
    host.style.height = "100%";

    const shadow = host.attachShadow({ mode: "open" });
    const style = doc.createElement("style");
    style.textContent = RIGHT_PANEL_CSS;

    const shell = doc.createElement("div");
    shell.className = "pf-shell";
    const head = doc.createElement("header");
    head.className = "pf-head";
    const scroll = doc.createElement("div");
    scroll.className = "pf-scroll";
    const footer = doc.createElement("footer");
    footer.className = "pf-footer";

    shell.append(head, scroll, footer);
    shadow.append(style, shell);
    container.append(host);

    const stopTheme = observeHostTheme(ctx, doc, scheme => {
      host.setAttribute("data-scheme", scheme);
    });

    function draw() {
      if (disposed) return;

      const subText = state.activeCwd
        ? `当前：${displayBasename(state.activeCwd)}`
        : `${state.profiles.length} 个工作区预设`;

      const headLeft = el(doc, "div", { class: "pf-head-left" }, [
        el(doc, "span", { class: "pf-head-icon" }, [createSvg(doc, ICONS.layers, 16)]),
        el(doc, "div", { class: "pf-title-wrap" }, [
          el(doc, "h3", { class: "pf-title", text: "工作区配置预设" }),
          el(doc, "span", { class: "pf-sub", text: subText, title: state.activeCwd || "" }),
        ]),
      ]);

      const headActions = el(doc, "div", { class: "pf-head-actions" }, [
        el(doc, "button", {
          type: "button",
          class: "pf-icon-btn",
          title: "刷新工作区与本机配置",
          "aria-label": "刷新工作区与本机配置",
          disabled: state.liveLoading,
          onClick: () => void evaluateWorkspace({ refreshLive: true, silent: false }),
        }, [createSvg(doc, ICONS.refresh, 13)]),
        state.view === "list"
          ? el(doc, "button", {
            type: "button",
            class: "pf-btn is-xs",
            disabled: state.capturing,
            title: "从本机当前配置一键采集为新预设",
            onClick: () => void captureCurrentConfigToEditor(),
          }, [createSvg(doc, ICONS.camera, 12), doc.createTextNode(state.capturing ? "采集中…" : "一键采集")])
          : null,
        state.view === "list"
          ? el(doc, "button", {
            type: "button",
            class: "pf-btn is-xs is-primary",
            onClick: () => openNewEditor(),
          }, [createSvg(doc, ICONS.plus, 12), doc.createTextNode("新建")])
          : null,
      ]);

      head.replaceChildren(headLeft, headActions);
      scroll.replaceChildren();
      footer.replaceChildren();

      if (state.notice) {
        const toneClass = state.notice.tone === "ok"
          ? "is-ok"
          : (state.notice.tone === "warn" ? "is-warn" : "is-danger");
        scroll.append(
          el(doc, "div", { class: `pf-banner ${toneClass}`, role: state.notice.tone === "danger" ? "alert" : "status" }, [
            el(doc, "div", { class: "pf-banner-head" }, [
              el(doc, "span", { text: state.notice.text }),
              el(doc, "button", {
                type: "button",
                class: "pf-icon-btn",
                "aria-label": "关闭提示",
                onClick: () => {
                  state.notice = null;
                  notifyUI();
                },
              }, [createSvg(doc, ICONS.close, 12)]),
            ]),
          ]),
        );
      }

      if (state.view === "edit") {
        renderEditorView(doc, scroll, footer);
      } else if (state.view === "inspect") {
        renderInspectView(doc, scroll, footer);
      } else {
        renderListView(doc, scroll);
      }

      footer.style.display = footer.childNodes.length > 0 ? "" : "none";
    }

    panelRenderers.add(draw);
    draw();

    return () => {
      panelRenderers.delete(draw);
      stopTheme();
      host.remove();
    };
  }

  await loadStorage();
  if (disposed) return { status: "disposed", dispose() {} };

  if (ctx?.rightPanel?.mount) {
    panelHandle = ctx.rightPanel.mount({
      title: "工作区预设",
      render: renderRightPanel,
    });
    if (ctx?.plugin?.surface === "popout") {
      panelHandle.open?.();
    } else if (ctx?.entry?.add) {
      subscriptions.push(
        ctx.entry.add({
          id: ENTRY_ID,
          title: "工作区预设",
          icon: LAYERS_ICON_PATH,
          open: () => {
            panelHandle?.open?.();
            void Promise.all([
              evaluateWorkspace({ refreshLive: true, silent: false }),
              fetchModels(),
            ]).then(() => notifyUI());
          },
        }),
      );
    }
  }

  if (ctx?.commands?.register) {
    try {
      await ctx.commands.register(COMMAND_OPEN, {
        title: "打开工作区配置预设",
        run: () => {
          panelHandle?.open?.();
          void Promise.all([
            evaluateWorkspace({ refreshLive: true, silent: false }),
            fetchModels(),
          ]).then(() => notifyUI());
          return { opened: Boolean(panelHandle) };
        },
      });
      registeredCommands.push(COMMAND_OPEN);
    } catch (err) {
      ctx?.log?.("warn", `注册命令 ${COMMAND_OPEN} 失败：${errorText(err)}`);
    }

    try {
      await ctx.commands.register(COMMAND_CAPTURE, {
        title: "将当前配置保存为工作区预设",
        run: async () => {
          panelHandle?.open?.();
          await captureCurrentConfigToEditor();
          return { captured: state.view === "edit" };
        },
      });
      registeredCommands.push(COMMAND_CAPTURE);
    } catch (err) {
      ctx?.log?.("warn", `注册命令 ${COMMAND_CAPTURE} 失败：${errorText(err)}`);
    }
  }

  // 宿主仅向持有 metrics:read 的插件投递 activity 事件（capability.go eventScopeCapability），
  // 本插件未申请该能力，订阅恒被拒；改用会话切换事件（ACTIVE_SESSION_EVENT）与官方配置变更事件驱动评估。
  const onActiveSession = event => {
    if (disposed) return;
    const nextId = getActiveSessionId(ctx, event?.detail);
    scheduleEvaluate(nextId, EVAL_DEBOUNCE_MS);
  };

  const onConfigChanged = event => {
    if (disposed) return;
    if (event?.detail?.sourceId === PLUGIN_ID) return;
    scheduleEvaluate("", 350);
  };

  globalThis.addEventListener?.(ACTIVE_SESSION_EVENT, onActiveSession);
  globalThis.addEventListener?.(OFFICIAL_CONFIG_EVENT, onConfigChanged);
  globalThis.addEventListener?.(SYNC_EVENT, onConfigChanged);

  void Promise.all([
    fetchModels(),
    evaluateWorkspace({ refreshLive: true, silent: true }),
  ]);

  function dispose() {
    if (disposed) return;
    disposed = true;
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
    for (const sub of subscriptions.splice(0, subscriptions.length)) {
      try { sub?.dispose?.(); } catch {}
    }
    disposeFloatingPrompt();
    if (panelHandle) {
      const handle = panelHandle;
      panelHandle = null;
      try { handle.dispose(); } catch {}
    }
    for (const cmd of registeredCommands.splice(0, registeredCommands.length)) {
      try {
        void ctx?.commands?.unregister?.(cmd)?.catch?.(() => {});
      } catch {}
    }
    panelRenderers.clear();
    ignoredSessionKeys.clear();
    ignoredDirKeys.clear();
    state.lastRollback = null;
  }

  ctx?.onDispose?.(dispose);

  return { status: "active", dispose };
}
